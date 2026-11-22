import { Server, Socket } from 'socket.io';
import {
  AbilityTriggerPayload,
  BuyUpgradePayload,
  CardinalDir,
  CastDeckVotePayload,
  CombatFloatingEvent,
  DeckThemeId,
  EnemyState,
  EnemyType,
  GroundTelegraphState,
  HERO_ROSTER,
  HeroAnimState,
  HeroId,
  LobbyUpdatePayload,
  LootState,
  LootType,
  MAX_MAP_TILES,
  MatchBannerEvent,
  MatchPhase,
  MatchSuperlative,
  MinibossStatus,
  ObstacleData,
  OpenExitSlot,
  OpeningDraftState,
  PickTalentPayload,
  PlaceTilePayload,
  PlayCardPayload,
  PlayerInputState,
  PlayerState,
  ProjectileState,
  ResourceNodeState,
  RotateDraftPayload,
  SelectDraftOptionPayload,
  ShrineHazardState,
  SpawnerState,
  TILE_WORLD_SIZE,
  TileCardDefinition,
  TileData,
  UPGRADE_COSTS,
  WorldSnapshot,
  ZeppelinStatus,
  cardCanAttachToSlot,
  normalizeRotation,
  oppositeDir,
} from '../../shared/protocol.js';
import { cardToDraftOption, getCardById } from '../../shared/themedDecks.js';
import { DeckSessionManager } from './DeckSessionManager.js';
import { EventCardDeck } from './EventCardDeck.js';
import { AbilityInputHandler, CombatContext } from './game/inputHandler.js';
import { PlayerPhysics } from './game/playerPhysics.js';
import { ReplayabilityPlacer } from './ReplayabilityPlacer.js';
import { TileGenerator } from './TileGenerator.js';

interface InternalPlayer {
  state: PlayerState;
  input: PlayerInputState;
  socketId: string | null;
  botTargetAngle: number;
  botMoveTimer: number;
  prevInteract: boolean;
  nextShotEmpowered: boolean;
  secondsSinceDamage: number;
  animLockTimer: number;
  lockedAnimState: HeroAnimState;
  forcedResilienceTimer: number;
}

interface InternalSpawner extends SpawnerState {
  spawnTimer: number;
}

interface InternalEnemy extends EnemyState {
  stunTimer: number;
  burnTimer: number;
  burnOwnerId: string | null;
  chillTimer: number;
  slowTimer: number;
  attackCooldown: number;
  moveSpeed: number;
  contactDamage: number;
}

interface InternalProjectile extends ProjectileState {
  damage: number;
  isEnemy: boolean;
  aoeRadius: number;
  stunDuration: number;
  knockback: number;
  pierceLeft: number;
  appliesBurn: boolean;
  appliesChill: boolean;
  bossMultiplier: number;
  hitIds: Set<string>;
}

interface InternalTelegraph extends GroundTelegraphState {
  tickTimer: number;
  triggered: boolean;
}

// 2x-scaled spawn ring around the Central Sanctum Fountain (48x48 tile)
const SPAWN_OFFSETS: [number, number][] = [
  [0, 7.6], // Slot 0: South of fountain
  [0, -7.6], // Slot 1: North of fountain
  [7.6, 0], // Slot 2: East of fountain
  [-7.6, 0], // Slot 3: West of fountain
];

const HERO_ORDER: HeroId[] = ['garrik', 'vaelen', 'lyra', 'mirella'];

const STARTING_CROSS_ARMS: { gridX: number; gridZ: number; label: string }[] = [
  { gridX: 0, gridZ: -1, label: 'North Cross Arm' },
  { gridX: 1, gridZ: 0, label: 'East Cross Arm' },
  { gridX: 0, gridZ: 1, label: 'South Cross Arm' },
  { gridX: -1, gridZ: 0, label: 'West Cross Arm' },
];

export class GameRoom {
  public readonly roomCode: string;
  private io: Server;
  private players: Map<string, InternalPlayer> = new Map();
  private tiles: Map<string, TileData> = new Map();
  private resources: Map<string, ResourceNodeState> = new Map();
  private shrines: Map<string, ShrineHazardState> = new Map();
  private spawners: Map<string, InternalSpawner> = new Map();
  private enemies: Map<string, InternalEnemy> = new Map();
  private projectiles: Map<string, InternalProjectile> = new Map();
  private telegraphs: Map<string, InternalTelegraph> = new Map();
  private loot: Map<string, LootState> = new Map();
  private floatingEvents: CombatFloatingEvent[] = [];

  private deckManager = new DeckSessionManager();
  private replayabilityPlacer = new ReplayabilityPlacer();

  private openingTurnQueue: string[] = [];
  private openingHandCards: TileCardDefinition[] = [];
  private openingDraft: OpeningDraftState = this.createIdleOpeningDraftState();

  private phase: MatchPhase = 'lobby';
  private countdownSeconds = 0;
  private matchElapsedSeconds = 0;
  private fountainChestCooldown = 0;
  private hazardTickTimer = 1.0;
  private burnTickTimer = 0.5;
  private entityCounter = 1;
  private autoFillBotsOnLaunch = true;

  private miniboss: MinibossStatus = {
    spawned: false,
    defeated: false,
    bossId: null,
    name: 'Grommak the Ironhide Ogre',
    title: 'Warlord of the Sunken Frontier',
    hp: 0,
    maxHp: 1250,
    x: 0,
    z: 0,
  };

  private zeppelin: ZeppelinStatus = {
    arrived: false,
    tileGridX: 0,
    tileGridZ: 0,
    worldX: 0,
    worldZ: 0,
    countdownSeconds: 150,
    corruptedRingRadius: 99,
    extractedPlayerIds: [],
  };

  private banner: MatchBannerEvent | null = null;
  private tickInterval: NodeJS.Timeout | null = null;
  private lastTickTime = Date.now();

  constructor(io: Server, roomCode = 'ABYS') {
    this.io = io;
    this.roomCode = roomCode.toUpperCase();
    this.initFountainTile();
    this.startLoop();
  }

  private createIdleOpeningDraftState(): OpeningDraftState {
    return {
      active: false,
      secondsRemaining: 60,
      totalPicks: 5,
      completedPicks: 0,
      currentTurnIndex: 0,
      currentPickerId: null,
      currentPickerName: '',
      awaitingAiFifth: false,
      aiRevealSeconds: 0,
      hand: [],
      selectedHandIndex: 0,
      rotation: 0,
      aiDecision: null,
      placedOrder: [],
    };
  }

  private nextId(prefix: string): string {
    return `${prefix}_${this.entityCounter++}`;
  }

  private tileKey(gridX: number, gridZ: number): string {
    return `${gridX},${gridZ}`;
  }

  private clearWorldEntities(): void {
    this.tiles.clear();
    this.resources.clear();
    this.shrines.clear();
    this.spawners.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.telegraphs.clear();
    this.loot.clear();
    this.floatingEvents = [];
  }

  private initFountainTile(): void {
    this.clearWorldEntities();
    const fountainTile = TileGenerator.buildFountainTile();
    this.tiles.set(this.tileKey(0, 0), fountainTile);
  }

  private startLoop(): void {
    this.lastTickTime = Date.now();
    this.tickInterval = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - this.lastTickTime) / 1000);
      this.lastTickTime = now;
      this.update(dt);
    }, 1000 / 30);
  }

  private createFreshPlayerState(
    id: string,
    name: string,
    heroClass: HeroId,
    slotIndex: number,
    isBot: boolean
  ): PlayerState {
    const meta = HERO_ROSTER[heroClass] || HERO_ROSTER.garrik;
    const [spawnX, spawnZ] = SPAWN_OFFSETS[slotIndex % SPAWN_OFFSETS.length];

    return {
      id,
      name,
      heroClass,
      ready: isBot || (this.phase !== 'lobby' && this.phase !== 'deck_vote' && this.phase !== 'countdown'),
      connected: true,
      isBot,
      slotIndex,
      x: spawnX,
      z: spawnZ,
      vx: 0,
      vz: 0,
      aimAngle: Math.atan2(-spawnX, -spawnZ),
      animState: 'idle',
      isPlacingTile: false,
      hp: meta.maxHp,
      maxHp: meta.maxHp,
      armorStacks: 0,
      level: 1,
      xp: 0,
      xpToNext: 90,
      gold: 35,
      bankedScore: 0,
      // Slightly tuned for spacious 2x (48x48) tile traversal
      moveSpeed: Number((meta.moveSpeed * 1.15).toFixed(2)),
      attackDamage: meta.baseDamage,
      respawnTimer: 0,
      cooldowns: {
        lmb: 0,
        q: 0,
        e: 0,
        r: 0,
      },
      activeBuffs: {
        speed: 0,
        damage: 0,
        shield: 0,
        chilled: 0,
        burning: 0,
      },
      chosenTalents: [],
      pendingTalentLevel: null,
      upgrades: {
        damageTier: 0,
        maxHpTier: 0,
        speedTier: 0,
      },
      cards: [EventCardDeck.drawCard()],
      pendingDraft: null,
      extracted: false,
      extractionOrder: 0,
      currentKillStreak: 0,
      score: {
        mobKills: 0,
        killStreakBest: 0,
        spawnerKills: 0,
        farmingScore: 0,
        tilesExplored: 0,
        levelsGained: 0,
        minibossDamage: 0,
        minibossKillBonus: 0,
        bossHunterScore: 0,
        sabotagePlays: 0,
        sabotagedCount: 0,
        sabotageScore: 0,
        extractionBonus: 0,
        totalScore: 0,
      },
    };
  }

  public addPlayer(socket: Socket): PlayerState | null {
    if (this.players.size >= 4) {
      const botEntry = Array.from(this.players.entries()).find(([, p]) => p.state.isBot);
      if (botEntry) {
        this.players.delete(botEntry[0]);
      } else {
        return null;
      }
    }

    const usedSlots = new Set(Array.from(this.players.values()).map((p) => p.state.slotIndex));
    let slotIndex = 0;
    while (usedSlots.has(slotIndex) && slotIndex < 4) {
      slotIndex++;
    }

    const heroClass = HERO_ORDER[slotIndex % HERO_ORDER.length];
    const meta = HERO_ROSTER[heroClass];
    const state = this.createFreshPlayerState(
      socket.id,
      meta.name,
      heroClass,
      slotIndex,
      false
    );

    socket.join(this.roomCode);

    this.players.set(socket.id, {
      state,
      socketId: socket.id,
      input: {
        moveX: 0,
        moveZ: 0,
        aimAngle: state.aimAngle,
        aimWorldX: 0,
        aimWorldZ: -6,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      botTargetAngle: 0,
      botMoveTimer: 0,
      prevInteract: false,
      nextShotEmpowered: false,
      secondsSinceDamage: 10,
      animLockTimer: 0,
      lockedAnimState: 'idle',
      forcedResilienceTimer: 0,
    });

    this.broadcastSnapshot();
    return state;
  }

  public addBot(): void {
    if (this.players.size >= 4) return;
    const usedSlots = new Set(Array.from(this.players.values()).map((p) => p.state.slotIndex));
    let slotIndex = 0;
    while (usedSlots.has(slotIndex) && slotIndex < 4) {
      slotIndex++;
    }

    const usedHeroes = new Set(Array.from(this.players.values()).map((p) => p.state.heroClass));
    const heroClass =
      HERO_ORDER.find((h) => !usedHeroes.has(h)) ||
      HERO_ORDER[slotIndex % HERO_ORDER.length];
    const meta = HERO_ROSTER[heroClass];

    const botId = `bot_${Date.now()}_${slotIndex}`;
    const state = this.createFreshPlayerState(
      botId,
      `${meta.name} (AI)`,
      heroClass,
      slotIndex,
      true
    );

    this.players.set(botId, {
      state,
      socketId: null,
      input: {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      botTargetAngle: (slotIndex * Math.PI) / 2,
      botMoveTimer: 1.2,
      prevInteract: false,
      nextShotEmpowered: false,
      secondsSinceDamage: 10,
      animLockTimer: 0,
      lockedAnimState: 'idle',
      forcedResilienceTimer: 0,
    });

    this.checkLobbyReadyTransition();
    this.broadcastSnapshot();
  }

  public removeBots(): void {
    this.autoFillBotsOnLaunch = false;
    for (const [id, p] of this.players.entries()) {
      if (p.state.isBot) {
        this.players.delete(id);
      }
    }
    this.checkLobbyReadyTransition();
    this.broadcastSnapshot();
  }

  public removePlayer(socketId: string): void {
    this.players.delete(socketId);
    const hasHumans = Array.from(this.players.values()).some((p) => !p.state.isBot);
    if (!hasHumans) {
      this.players.clear();
      this.resetToLobby();
    } else {
      this.checkLobbyReadyTransition();
    }
    this.broadcastSnapshot();
  }

  public resetToLobby(): void {
    this.phase = 'lobby';
    this.countdownSeconds = 0;
    this.matchElapsedSeconds = 0;
    this.fountainChestCooldown = 0;
    this.autoFillBotsOnLaunch = true;
    this.deckManager.reset();
    this.openingDraft = this.createIdleOpeningDraftState();
    this.openingTurnQueue = [];
    this.openingHandCards = [];

    this.miniboss = {
      spawned: false,
      defeated: false,
      bossId: null,
      name: 'Grommak the Ironhide Ogre',
      title: 'Warlord of the Sunken Frontier',
      hp: 0,
      maxHp: 1250,
      x: 0,
      z: 0,
    };
    this.zeppelin = {
      arrived: false,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: 150,
      corruptedRingRadius: 99,
      extractedPlayerIds: [],
    };
    this.banner = null;
    this.initFountainTile();

    for (const p of this.players.values()) {
      const fresh = this.createFreshPlayerState(
        p.state.id,
        p.state.name,
        p.state.heroClass,
        p.state.slotIndex,
        Boolean(p.state.isBot)
      );
      fresh.ready = Boolean(p.state.isBot);
      p.state = fresh;
      p.nextShotEmpowered = false;
    }
    this.broadcastSnapshot();
  }

  public handleLobbyUpdate(socketId: string, payload: LobbyUpdatePayload): void {
    const p = this.players.get(socketId);
    if (!p) return;

    if (typeof payload.name === 'string') {
      const trimmed = payload.name.trim().slice(0, 18);
      if (trimmed.length > 0) {
        p.state.name = trimmed;
      }
    }

    if (payload.heroClass && HERO_ROSTER[payload.heroClass]) {
      p.state.heroClass = payload.heroClass;
      if (
        p.state.name.startsWith('Hero ') ||
        HERO_ORDER.some((h) => p.state.name === HERO_ROSTER[h].name)
      ) {
        p.state.name = HERO_ROSTER[payload.heroClass].name;
      }
      this.recalculatePlayerStats(p.state, true);
    }

    if (typeof payload.ready === 'boolean') {
      p.state.ready = payload.ready;
    }

    this.checkLobbyReadyTransition();
    this.broadcastSnapshot();
  }

  private getHumanPlayers(): InternalPlayer[] {
    return Array.from(this.players.values())
      .filter((p) => !p.state.isBot)
      .sort((a, b) => a.state.slotIndex - b.state.slotIndex);
  }

  private checkLobbyReadyTransition(): void {
    if (this.phase !== 'lobby') return;

    const allPlayers = Array.from(this.players.values());
    const humans = allPlayers.filter((p) => !p.state.isBot);

    if (humans.length > 0 && allPlayers.every((p) => p.state.ready)) {
      if (this.autoFillBotsOnLaunch) {
        while (this.players.size < 4) {
          this.addBot();
        }
      }
      this.startDeckVotePhase();
    }
  }

  // ===========================================================================
  // PHASE 1: PRE-MATCH THEMED DECK VOTING (36 Fixed Cards per Deck)
  // ===========================================================================
  private startDeckVotePhase(): void {
    const humanIds = this.getHumanPlayers().map((p) => p.state.id);
    const botIds = Array.from(this.players.values())
      .filter((p) => p.state.isBot)
      .map((p) => p.state.id);

    this.phase = 'deck_vote';
    this.deckManager.startVotePhase(this.roomCode, humanIds, botIds, 25);
    this.broadcastSnapshot();
  }

  public handleCastDeckVote(socketId: string, payload: CastDeckVotePayload): void {
    if (this.phase !== 'deck_vote') return;
    const p = this.players.get(socketId);
    if (!p || p.state.isBot) return;

    const ok = this.deckManager.castVote(socketId, payload.deckId, Boolean(payload.lock));
    if (!ok) return;

    const humanIds = this.getHumanPlayers().map((h) => h.state.id);
    if (this.deckManager.areAllHumansLocked(humanIds)) {
      this.finalizeDeckVoteAndBeginDraft();
      return;
    }

    this.broadcastSnapshot();
  }

  private finalizeDeckVoteAndBeginDraft(): void {
    const humanIds = this.getHumanPlayers().map((h) => h.state.id);
    const winningDeck: DeckThemeId = this.deckManager.finalizeVoteAndLockDeck(humanIds);
    this.startOpeningDraft(winningDeck);
  }

  // ===========================================================================
  // PHASE 2: 60-SECOND OPENING DRAFT + STARTING 5-TILE CROSS + 5TH AI CARD
  // ===========================================================================
  private startOpeningDraft(_deckId: DeckThemeId): void {
    this.clearWorldEntities();
    this.phase = 'opening_draft';
    this.matchElapsedSeconds = 0;

    // 1. Place Starting 5-Tile Orthogonal Cross: Fountain (0,0) + N, E, S, W Arms
    const fountainTile = TileGenerator.buildFountainTile();
    this.tiles.set(this.tileKey(0, 0), fountainTile);

    const armCards = this.deckManager.drawStartingCrossArms();
    STARTING_CROSS_ARMS.forEach((arm, idx) => {
      const card = armCards[idx];
      if (!card) return;
      const bundle = TileGenerator.buildTileFromCard(
        card,
        arm.gridX,
        arm.gridZ,
        0,
        'Starting Cross',
        {
          isStartingCross: true,
          forceOpenExits: ['N', 'E', 'S', 'W'],
        }
      );
      this.mountBuiltTileBundle(bundle, false);
    });

    // 2. Build 4-pick human turn queue (round-robin if <4 humans so solo & duo players can chain!)
    const humans = this.getHumanPlayers();
    this.openingTurnQueue = [];
    for (let i = 0; i < 4; i++) {
      if (humans.length > 0) {
        this.openingTurnQueue.push(humans[i % humans.length].state.id);
      }
    }

    this.openingDraft = {
      active: true,
      secondsRemaining: 60.0,
      totalPicks: 5,
      completedPicks: 0,
      currentTurnIndex: 0,
      currentPickerId: null,
      currentPickerName: '',
      awaitingAiFifth: false,
      aiRevealSeconds: 0,
      hand: [],
      selectedHandIndex: 0,
      rotation: 0,
      aiDecision: null,
      placedOrder: [],
    };

    this.dealNextOpeningDraftTurn();
    this.broadcastSnapshot();
  }

  private dealNextOpeningDraftTurn(): void {
    if (this.openingDraft.completedPicks >= 4) {
      this.executeAiFifthCardPlacement();
      return;
    }

    const turnIdx = this.openingDraft.completedPicks;
    const pickerId = this.openingTurnQueue[turnIdx] || null;
    const picker = pickerId ? this.players.get(pickerId) : undefined;

    this.openingHandCards = this.deckManager.drawHand(3);
    this.openingDraft.currentTurnIndex = turnIdx;
    this.openingDraft.currentPickerId = pickerId;
    this.openingDraft.currentPickerName = picker ? picker.state.name : 'Expedition Leader';
    this.openingDraft.hand = this.openingHandCards.map((c, idx) =>
      cardToDraftOption(c, `open_${turnIdx}_${idx}`)
    );
    this.openingDraft.selectedHandIndex = 0;
    this.openingDraft.rotation = 0;
  }

  public handleOpeningDraftSelect(socketId: string, payload: SelectDraftOptionPayload): void {
    if (this.phase !== 'opening_draft' || this.openingDraft.awaitingAiFifth) return;
    if (this.openingDraft.currentPickerId !== socketId) return;

    const idx = Math.floor(Number(payload.optionIndex));
    if (idx >= 0 && idx < this.openingDraft.hand.length) {
      this.openingDraft.selectedHandIndex = idx;
      this.broadcastSnapshot();
    }
  }

  public handleOpeningDraftRotate(socketId: string, payload?: RotateDraftPayload): void {
    if (this.phase !== 'opening_draft' || this.openingDraft.awaitingAiFifth) return;
    if (this.openingDraft.currentPickerId !== socketId) return;

    const delta = payload?.delta === -1 ? -1 : 1;
    this.openingDraft.rotation = normalizeRotation(this.openingDraft.rotation + delta);
    this.broadcastSnapshot();
  }

  public handleOpeningDraftPlace(socketId: string, payload: PlaceTilePayload): void {
    if (this.phase !== 'opening_draft' || this.openingDraft.awaitingAiFifth) return;
    if (this.openingDraft.currentPickerId !== socketId) return;

    const selectedCard =
      this.openingHandCards[this.openingDraft.selectedHandIndex] || this.openingHandCards[0];
    if (!selectedCard) return;

    const { gridX, gridZ } = payload;
    const rot = normalizeRotation(payload.rotation);
    const key = this.tileKey(gridX, gridZ);
    if (this.tiles.has(key)) return;

    const openSlots = this.computeOpenExits();
    const slot = openSlots.find((s) => s.gridX === gridX && s.gridZ === gridZ);
    if (!slot) return;
    if (!cardCanAttachToSlot(selectedCard.baseExits, rot, slot)) return;

    const picker = this.players.get(socketId);
    const pickerName = picker ? picker.state.name : 'Hero';

    // Return unpicked hand cards to bottom of deterministic deck
    const unused = this.openingHandCards.filter((c) => c.id !== selectedCard.id);
    this.deckManager.returnUnusedCards(unused);
    this.openingHandCards = [];

    const bundle = TileGenerator.buildTileFromCard(
      selectedCard,
      gridX,
      gridZ,
      rot,
      pickerName
    );
    this.mountBuiltTileBundle(bundle, false);

    this.openingDraft.completedPicks += 1;
    this.openingDraft.placedOrder.push({
      pickNumber: this.openingDraft.completedPicks,
      gridX,
      gridZ,
      cardId: selectedCard.id,
      cardNumber: selectedCard.cardNumber,
      cardName: selectedCard.name,
      biome: selectedCard.biome,
      placedBy: pickerName,
      isAiFifth: false,
      flankLabel: slot.flankTag || slot.label,
    });

    if (picker) {
      picker.state.score.tilesExplored += 1;
      this.recomputeScore(picker.state);
    }

    this.dealNextOpeningDraftTurn();
    this.broadcastSnapshot();
  }

  /**
   * Lets a player optionally ask the AI to place the current draft turn (or auto-completes on 60s expiry).
   */
  public handleOpeningDraftAiAssist(socketId: string): void {
    if (this.phase !== 'opening_draft') return;
    if (this.openingDraft.awaitingAiFifth) {
      // Allow skipping the remaining 2.5s AI reveal preview right into the 5-to-1 countdown
      this.enterFiveSecondCountdown();
      return;
    }
    if (this.openingDraft.currentPickerId !== socketId) return;
    this.autoPlaceCurrentOpeningTurn();
    this.broadcastSnapshot();
  }

  private autoPlaceCurrentOpeningTurn(): void {
    const selectedCard =
      this.openingHandCards[this.openingDraft.selectedHandIndex] || this.openingHandCards[0];
    if (!selectedCard) return;

    const openSlots = this.computeOpenExits();
    const decision = this.replayabilityPlacer.chooseBestPlacement(
      selectedCard,
      this.tiles,
      openSlots,
      this.deckManager.getVoteState().deckSeed + this.openingDraft.completedPicks * 97
    );
    if (!decision) return;

    const unused = this.openingHandCards.filter((c) => c.id !== selectedCard.id);
    this.deckManager.returnUnusedCards(unused);
    this.openingHandCards = [];

    const pickerName = `${this.openingDraft.currentPickerName} (Auto)`;
    const slot = openSlots.find(
      (s) => s.gridX === decision.gridX && s.gridZ === decision.gridZ
    );

    const bundle = TileGenerator.buildTileFromCard(
      selectedCard,
      decision.gridX,
      decision.gridZ,
      decision.rotation,
      pickerName
    );
    this.mountBuiltTileBundle(bundle, false);

    this.openingDraft.completedPicks += 1;
    this.openingDraft.placedOrder.push({
      pickNumber: this.openingDraft.completedPicks,
      gridX: decision.gridX,
      gridZ: decision.gridZ,
      cardId: selectedCard.id,
      cardNumber: selectedCard.cardNumber,
      cardName: selectedCard.name,
      biome: selectedCard.biome,
      placedBy: pickerName,
      isAiFifth: false,
      flankLabel: slot?.flankTag || slot?.label || `(${decision.gridX}, ${decision.gridZ})`,
    });

    this.dealNextOpeningDraftTurn();
  }

  /**
   * Draws the 5th card from the top of the locked deck and places it via the AI Replayability Algorithm.
   */
  private executeAiFifthCardPlacement(): void {
    const fifthCard = this.deckManager.drawTopCard();
    if (!fifthCard) {
      this.enterFiveSecondCountdown();
      return;
    }

    const openSlots = this.computeOpenExits();
    const decision = this.replayabilityPlacer.chooseBestPlacement(
      fifthCard,
      this.tiles,
      openSlots,
      this.deckManager.getVoteState().deckSeed + 5555
    );

    if (decision) {
      const slot = openSlots.find(
        (s) => s.gridX === decision.gridX && s.gridZ === decision.gridZ
      );
      const bundle = TileGenerator.buildTileFromCard(
        fifthCard,
        decision.gridX,
        decision.gridZ,
        decision.rotation,
        'AI Replayability Director',
        { isAiFifth: true }
      );
      this.mountBuiltTileBundle(bundle, false);

      this.openingDraft.completedPicks = 5;
      this.openingDraft.currentTurnIndex = 4;
      this.openingDraft.currentPickerId = null;
      this.openingDraft.currentPickerName = 'AI Replayability Director';
      this.openingDraft.awaitingAiFifth = true;
      this.openingDraft.aiRevealSeconds = 2.8;
      this.openingDraft.hand = [cardToDraftOption(fifthCard, 'ai_fifth')];
      this.openingDraft.selectedHandIndex = 0;
      this.openingDraft.rotation = decision.rotation;
      this.openingDraft.aiDecision = decision;
      this.openingDraft.placedOrder.push({
        pickNumber: 5,
        gridX: decision.gridX,
        gridZ: decision.gridZ,
        cardId: fifthCard.id,
        cardNumber: fifthCard.cardNumber,
        cardName: fifthCard.name,
        biome: fifthCard.biome,
        placedBy: 'AI Replayability Director',
        isAiFifth: true,
        flankLabel: slot?.flankTag || slot?.label || `(${decision.gridX}, ${decision.gridZ})`,
      });

      // Record opening footprint in rolling match history for future match variety!
      this.replayabilityPlacer.recordMatchOpening(this.tiles.values());
    } else {
      this.enterFiveSecondCountdown();
    }
  }

  // ===========================================================================
  // PHASE 3: 3D WORLD READY -> 5-TO-1 COUNTDOWN -> ACTIVE PLAY
  // ===========================================================================
  private enterFiveSecondCountdown(): void {
    this.openingDraft.active = false;
    this.openingDraft.awaitingAiFifth = false;
    this.openingDraft.aiRevealSeconds = 0;
    this.phase = 'countdown';
    this.countdownSeconds = 5.0;

    for (const p of this.players.values()) {
      const [spawnX, spawnZ] = SPAWN_OFFSETS[p.state.slotIndex % SPAWN_OFFSETS.length];
      p.state.x = spawnX;
      p.state.z = spawnZ;
      p.state.vx = 0;
      p.state.vz = 0;
      p.state.isPlacingTile = false;
      p.state.pendingDraft = null;
      p.state.animState = 'idle';
    }

    this.setBanner(
      `${this.deckManager.getLockedDeckName()} — World Forged!`,
      '10 opening tiles placed (5-Tile Cross + 4 Hero Drafts + AI 5th Card). Prepare to embark!',
      'gold'
    );
    this.broadcastSnapshot();
  }

  private launchMatch(): void {
    this.phase = 'playing';
    this.countdownSeconds = 0;
    this.matchElapsedSeconds = 0;

    for (const p of this.players.values()) {
      const [spawnX, spawnZ] = SPAWN_OFFSETS[p.state.slotIndex % SPAWN_OFFSETS.length];
      p.state.x = spawnX;
      p.state.z = spawnZ;
      p.state.vx = 0;
      p.state.vz = 0;
      p.state.animState = 'idle';
      p.state.isPlacingTile = false;
    }

    this.setBanner(
      'EXPEDITION RELEASED — PART THE LIVING MIST!',
      `Harvest resources, open Waystone Chests [F] or collect Map Scrolls to expand (${this.tiles.size}/${MAX_MAP_TILES} Tiles). Zeppelin returns at Minute 10!`,
      'gold'
    );
  }

  private mountBuiltTileBundle(
    bundle: ReturnType<typeof TileGenerator.buildTileFromCard>,
    spawnInitialGuards: boolean
  ): void {
    const key = this.tileKey(bundle.tile.gridX, bundle.tile.gridZ);
    this.tiles.set(key, bundle.tile);

    for (const sp of bundle.spawners) {
      this.spawners.set(sp.id, {
        ...sp,
        spawnTimer: spawnInitialGuards ? 1.0 : 2.5 + Math.random() * 2.5,
      });
    }
    for (const res of bundle.resources) {
      this.resources.set(res.id, res);
    }
    if (bundle.shrine) {
      this.shrines.set(bundle.shrine.id, bundle.shrine);
    }
  }

  // ===========================================================================
  // PLAYER INPUT, ABILITIES & INVINCIBLE FROZEN IN-GAME TILE PLACEMENT
  // ===========================================================================
  public handleInput(socketId: string, input: PlayerInputState): void {
    const p = this.players.get(socketId);
    if (!p) return;

    p.input = {
      moveX: Math.max(-1, Math.min(1, Number(input.moveX) || 0)),
      moveZ: Math.max(-1, Math.min(1, Number(input.moveZ) || 0)),
      aimAngle: Number(input.aimAngle) || 0,
      aimWorldX: Number(input.aimWorldX) || 0,
      aimWorldZ: Number(input.aimWorldZ) || 0,
      primaryAttack: Boolean(input.primaryAttack),
      abilityQ: Boolean(input.abilityQ),
      abilityW: Boolean(input.abilityW),
      abilityE: Boolean(input.abilityE),
      abilityR: Boolean(input.abilityR),
      interact: Boolean(input.interact),
    };
  }

  public handleAbilityTrigger(socketId: string, payload: AbilityTriggerPayload): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return;
    if (
      this.phase === 'lobby' ||
      this.phase === 'deck_vote' ||
      this.phase === 'opening_draft' ||
      this.phase === 'countdown' ||
      this.phase === 'gameover'
    ) {
      return;
    }

    const empoweredRef = { value: p.nextShotEmpowered };
    AbilityInputHandler.handleDiscreteTrigger(
      p.state,
      payload,
      empoweredRef,
      this.createCombatContext()
    );
    p.nextShotEmpowered = empoweredRef.value;
    this.broadcastSnapshot();
  }

  private triggerFrozenTilePlacement(
    p: InternalPlayer,
    source: 'chest' | 'scroll',
    originX: number,
    originZ: number
  ): boolean {
    if (p.state.pendingDraft || p.state.isPlacingTile) return false;
    if (this.tiles.size >= MAX_MAP_TILES || this.computeOpenExits().length === 0) {
      return false;
    }

    const drawnCards = this.deckManager.drawHand(2);
    if (drawnCards.length === 0) return false;

    const draft = TileGenerator.createDraftFromCards(p.state.id, drawnCards, source);
    p.state.pendingDraft = draft;
    // INVINCIBLE FROZEN CHARACTER STATE while placing!
    p.state.isPlacingTile = true;
    p.state.vx = 0;
    p.state.vz = 0;
    p.state.animState = 'idle';

    this.pushFloatingEvent(
      originX,
      originZ,
      source === 'scroll'
        ? 'Map Scroll Claimed! Stasis Shield Active — Place Tile!'
        : 'Waystone Opened! Stasis Shield Active — Place Tile!',
      '#38bdf8',
      'loot'
    );
    return true;
  }

  public handleOpenChest(socketId: string): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return;
    if (p.state.pendingDraft) return;
    if (this.phase !== 'playing' && this.phase !== 'miniboss' && this.phase !== 'extraction') return;

    let targetTile: TileData | null = null;
    let bestDist = Infinity;

    for (const tile of this.tiles.values()) {
      if (!tile.chestId || tile.chestOpened) continue;
      const worldChestX = tile.gridX * TILE_WORLD_SIZE + tile.chestX;
      const worldChestZ = tile.gridZ * TILE_WORLD_SIZE + tile.chestZ;
      const dist = Math.hypot(p.state.x - worldChestX, p.state.z - worldChestZ);
      if (dist <= 5.8 && dist < bestDist) {
        bestDist = dist;
        targetTile = tile;
      }
    }

    if (!targetTile) return;

    targetTile.chestOpened = true;
    if (targetTile.biome === 'fountain') {
      this.fountainChestCooldown = 8.0;
    }

    const cx = targetTile.gridX * TILE_WORLD_SIZE + targetTile.chestX;
    const cz = targetTile.gridZ * TILE_WORLD_SIZE + targetTile.chestZ;

    p.state.gold += 25;
    this.grantXp(p.state, 40);
    this.giveCardToPlayer(p.state);

    const startedPlacement = this.triggerFrozenTilePlacement(p, 'chest', cx, cz);
    if (!startedPlacement) {
      p.state.gold += 60;
      this.grantXp(p.state, 80);
      this.pushFloatingEvent(
        cx,
        cz,
        `Frontier Full (${MAX_MAP_TILES}) Relic Cache: +85 Gold & +120 XP!`,
        '#fde047',
        'loot'
      );
    }

    this.recomputeScore(p.state);
    this.broadcastSnapshot();
  }

  public handleSelectDraftOption(socketId: string, payload: SelectDraftOptionPayload): void {
    if (this.phase === 'opening_draft') {
      this.handleOpeningDraftSelect(socketId, payload);
      return;
    }
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    const idx = Math.floor(Number(payload.optionIndex));
    if (idx >= 0 && idx < p.state.pendingDraft.options.length) {
      p.state.pendingDraft.selectedIndex = idx;
      this.broadcastSnapshot();
    }
  }

  public handleRotateDraft(socketId: string, payload?: RotateDraftPayload): void {
    if (this.phase === 'opening_draft') {
      this.handleOpeningDraftRotate(socketId, payload);
      return;
    }
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    const delta = payload?.delta === -1 ? -1 : 1;
    p.state.pendingDraft.rotation = normalizeRotation(p.state.pendingDraft.rotation + delta);
    this.broadcastSnapshot();
  }

  public handlePlaceTile(socketId: string, payload: PlaceTilePayload): void {
    if (this.phase === 'opening_draft') {
      this.handleOpeningDraftPlace(socketId, payload);
      return;
    }

    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;

    if (this.tiles.size >= MAX_MAP_TILES) {
      p.state.pendingDraft = null;
      p.state.isPlacingTile = false;
      this.broadcastSnapshot();
      return;
    }

    const { gridX, gridZ } = payload;
    const rot = normalizeRotation(payload.rotation);
    const key = this.tileKey(gridX, gridZ);
    if (this.tiles.has(key)) return;

    const openSlots = this.computeOpenExits();
    const matchingSlot = openSlots.find((s) => s.gridX === gridX && s.gridZ === gridZ);
    if (!matchingSlot) return;

    const chosenOption =
      p.state.pendingDraft.options[p.state.pendingDraft.selectedIndex] ||
      p.state.pendingDraft.options[0];
    if (!chosenOption) return;

    if (!cardCanAttachToSlot(chosenOption.baseExits, rot, matchingSlot)) {
      return;
    }

    // Return unpicked card(s) to bottom of locked themed deck
    const unusedCards: TileCardDefinition[] = [];
    for (const opt of p.state.pendingDraft.options) {
      if (opt.cardId !== chosenOption.cardId) {
        const def = getCardById(opt.cardId);
        if (def) unusedCards.push(def);
      }
    }
    this.deckManager.returnUnusedCards(unusedCards);

    const bundle = TileGenerator.buildTileFromDraftOption(
      chosenOption,
      gridX,
      gridZ,
      rot,
      p.state.name
    );
    this.mountBuiltTileBundle(bundle, true);

    // Immediately snap player out of invincible frozen mode back into live combat control!
    p.state.pendingDraft = null;
    p.state.isPlacingTile = false;
    p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 1.6);

    p.state.score.tilesExplored += 1;
    p.state.gold += chosenOption.bonusGoldCache;
    this.grantXp(p.state, 50);
    this.recomputeScore(p.state);

    const wx = gridX * TILE_WORLD_SIZE;
    const wz = gridZ * TILE_WORLD_SIZE;
    this.pushFloatingEvent(
      wx,
      wz,
      `#${String(chosenOption.cardNumber).padStart(2, '0')} ${bundle.tile.name} Revealed! (+${chosenOption.bonusGoldCache}g)`,
      '#4ade80',
      'level'
    );

    this.setBanner(
      `${bundle.tile.name} Unveiled (${this.tiles.size}/${MAX_MAP_TILES} Tiles)!`,
      `${p.state.name} parted the mist at (${gridX}, ${gridZ}) — [${bundle.tile.strategicTag}].`,
      'emerald'
    );

    // Pacing triggers beyond the 10 opening tiles: Miniboss at 14 tiles (or Minute 7), Zeppelin at 18 tiles (or Minute 10)
    if (!this.miniboss.spawned && this.tiles.size >= 14) {
      this.spawnMiniboss(wx, wz);
    } else if (this.miniboss.spawned && !this.zeppelin.arrived && this.tiles.size >= 18) {
      this.triggerZeppelinArrival();
    }

    this.broadcastSnapshot();
  }

  public handlePickTalent(socketId: string, payload: PickTalentPayload): void {
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingTalentLevel) return;

    const tier = p.state.pendingTalentLevel;
    const heroMeta = HERO_ROSTER[p.state.heroClass];
    const pair = heroMeta.talents[tier];
    if (!pair) return;

    const chosen = payload.branch === 'A' ? pair[0] : pair[1];
    if (!p.state.chosenTalents.includes(chosen.id)) {
      p.state.chosenTalents.push(chosen.id);
    }

    const nextLevels: (2 | 4 | 6)[] = [2, 4, 6];
    let nextPending: 2 | 4 | 6 | null = null;
    for (const lvl of nextLevels) {
      if (
        p.state.level >= lvl &&
        !p.state.chosenTalents.some((id) => id.includes(`_${lvl}`))
      ) {
        nextPending = lvl;
        break;
      }
    }
    p.state.pendingTalentLevel = nextPending;

    this.recalculatePlayerStats(p.state, true);
    this.pushFloatingEvent(
      p.state.x,
      p.state.z,
      `Talent Unlocked: ${chosen.name}!`,
      '#fde047',
      'level'
    );
    this.broadcastSnapshot();
  }

  public handlePlayCard(socketId: string, payload: PlayCardPayload): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return;

    const idx = p.state.cards.findIndex((c) => c.id === payload.cardId);
    if (idx === -1) return;

    const [card] = p.state.cards.splice(idx, 1);
    p.state.score.sabotagePlays += 1;

    if (p.state.chosenTalents.includes('garrik_4b')) {
      p.state.activeBuffs.speed = Math.max(p.state.activeBuffs.speed, 4.5);
      p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 4.5);
      p.forcedResilienceTimer = Math.max(p.forcedResilienceTimer, 5.0);
    }
    if (p.state.chosenTalents.includes('vaelen_4b')) {
      for (const en of this.enemies.values()) {
        en.burnTimer = 4.5;
        en.burning = true;
        en.burnOwnerId = p.state.id;
      }
    }
    if (p.state.chosenTalents.includes('mirella_4b')) {
      p.state.score.sabotagePlays += 1;
      for (const other of this.players.values()) {
        if (other.state.id !== p.state.id && !other.state.isPlacingTile) {
          other.state.activeBuffs.chilled = 3.5;
        }
      }
    }

    if (card.kind === 'ambush') {
      const rivals = Array.from(this.players.values()).filter(
        (other) =>
          other.state.id !== p.state.id &&
          other.state.respawnTimer <= 0 &&
          !other.state.extracted &&
          !other.state.isPlacingTile
      );
      let targetX = p.state.x + Math.sin(p.state.aimAngle) * 8;
      let targetZ = p.state.z + Math.cos(p.state.aimAngle) * 8;
      let targetLabel = 'the frontier';

      if (rivals.length > 0) {
        rivals.sort((a, b) => b.state.score.totalScore - a.state.score.totalScore);
        targetX = rivals[0].state.x;
        targetZ = rivals[0].state.z;
        targetLabel = rivals[0].state.name;
        rivals[0].state.score.sabotagedCount += 1;
      }

      for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI * 2) / 3;
        this.spawnEnemy('goblin', targetX + Math.cos(ang) * 3.0, targetZ + Math.sin(ang) * 3.0);
      }

      this.setBanner(
        `GOTCHA! ${p.state.name} played AMBUSH!`,
        `A pack of frenzied Goblins springs from the mist around ${targetLabel}! (+120 Sabotage Score)`,
        'crimson'
      );
    } else if (card.kind === 'barricade') {
      this.placeTemporaryObstacle(
        p.state.x - Math.sin(p.state.aimAngle) * 2.2,
        p.state.z - Math.cos(p.state.aimAngle) * 2.2,
        'barricade',
        1.5,
        18000
      );
      this.pushFloatingEvent(p.state.x, p.state.z, 'Barricade Erected (18s)!', '#f59e0b', 'card');
    } else if (card.kind === 'second_wind') {
      const heal = Math.round(p.state.maxHp * 0.65);
      p.state.hp = Math.min(p.state.maxHp, p.state.hp + heal);
      p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 5);
      this.pushFloatingEvent(p.state.x, p.state.z, `+${heal} HP Second Wind!`, '#4ade80', 'heal');
    } else if (card.kind === 'greed') {
      let stolen = 0;
      for (const other of this.players.values()) {
        if (other.state.id !== p.state.id && other.state.gold > 0 && !other.state.isPlacingTile) {
          const take = Math.min(15, other.state.gold);
          other.state.gold -= take;
          other.state.score.sabotagedCount += 1;
          stolen += take;
        }
      }
      const totalGain = 35 + stolen;
      p.state.gold += totalGain;
      p.state.activeBuffs.damage = Math.max(p.state.activeBuffs.damage, 8);
      this.pushFloatingEvent(
        p.state.x,
        p.state.z,
        `Greed’s Tithe: +${totalGain} Gold & Might!`,
        '#fbbf24',
        'card'
      );
    } else if (card.kind === 'haste_banner') {
      p.state.activeBuffs.speed = Math.max(p.state.activeBuffs.speed, 12);
      this.pushFloatingEvent(p.state.x, p.state.z, 'Banner of Haste (+40% Speed)!', '#2dd4bf', 'card');
    } else if (card.kind === 'thunder_scroll') {
      this.spawnVisualEffect(p.state.id, 'frost_nova', p.state.x, p.state.z, 0, 9.0, '#c084fc');
      for (const enemy of this.enemies.values()) {
        if (Math.hypot(enemy.x - p.state.x, enemy.z - p.state.z) <= 9.5) {
          this.damageEnemy(enemy, 95, p.state);
          enemy.state = 'stunned';
          enemy.stunTimer = 2.2;
        }
      }
      this.pushFloatingEvent(p.state.x, p.state.z, 'Scroll of Thunder!', '#c084fc', 'card');
    }

    this.recomputeScore(p.state);
    this.broadcastSnapshot();
  }

  public handleBuyUpgrade(socketId: string, payload: BuyUpgradePayload): void {
    const p = this.players.get(socketId);
    if (!p || p.state.isPlacingTile) return;

    const distToFountain = Math.hypot(p.state.x, p.state.z);
    if (distToFountain > 13.0) return;

    const { upgradeType } = payload;
    const tierKey =
      upgradeType === 'damage'
        ? 'damageTier'
        : upgradeType === 'maxHp'
          ? 'maxHpTier'
          : 'speedTier';

    const currentTier = p.state.upgrades[tierKey];
    const costTable = UPGRADE_COSTS[upgradeType];
    if (!costTable || currentTier >= costTable.length) return;

    const cost = costTable[currentTier];
    if (p.state.gold < cost) return;

    p.state.gold -= cost;
    p.state.bankedScore += cost * 5;
    p.state.upgrades[tierKey] = currentTier + 1;

    this.recalculatePlayerStats(p.state, upgradeType === 'maxHp');
    this.recomputeScore(p.state);

    this.pushFloatingEvent(
      p.state.x,
      p.state.z,
      `Upgraded ${upgradeType.toUpperCase()} Tier ${currentTier + 1}!`,
      '#fbbf24',
      'level'
    );
    this.broadcastSnapshot();
  }

  public triggerDirectorEvent(kind: 'miniboss' | 'zeppelin'): void {
    if (
      this.phase === 'lobby' ||
      this.phase === 'deck_vote' ||
      this.phase === 'opening_draft' ||
      this.phase === 'countdown'
    ) {
      return;
    }
    if (kind === 'miniboss' && !this.miniboss.spawned) {
      const tilesList = Array.from(this.tiles.values());
      const furthest = [...tilesList].sort(
        (a, b) => Math.hypot(b.gridX, b.gridZ) - Math.hypot(a.gridX, a.gridZ)
      )[0];
      this.spawnMiniboss(furthest.gridX * TILE_WORLD_SIZE, furthest.gridZ * TILE_WORLD_SIZE);
    } else if (kind === 'zeppelin' && !this.zeppelin.arrived) {
      this.triggerZeppelinArrival();
    }
    this.broadcastSnapshot();
  }

  private recalculatePlayerStats(state: PlayerState, healBonus = false): void {
    const meta = HERO_ROSTER[state.heroClass] || HERO_ROSTER.garrik;
    const levelBonusHp = (state.level - 1) * 18;
    const upgradeHp = state.upgrades.maxHpTier * 32;
    const talentHp = state.chosenTalents.includes('garrik_6a') ? 65 : 0;
    const oldMax = state.maxHp;
    state.maxHp = meta.maxHp + levelBonusHp + upgradeHp + talentHp;

    if (healBonus) {
      state.hp = Math.min(state.maxHp, state.hp + Math.max(32, state.maxHp - oldMax));
    }

    const levelDmg = (state.level - 1) * 4;
    let upgradeMult = 1 + state.upgrades.damageTier * 0.18;
    if (state.chosenTalents.includes('vaelen_6a')) upgradeMult += 0.3;
    if (state.chosenTalents.includes('lyra_6a')) upgradeMult += 0.25;
    state.attackDamage = Math.round((meta.baseDamage + levelDmg) * upgradeMult);

    state.moveSpeed = Number(
      (meta.moveSpeed * 1.15 + state.upgrades.speedTier * 0.85).toFixed(2)
    );
  }

  private giveCardToPlayer(state: PlayerState): void {
    if (state.cards.length >= 2) return;
    state.cards.push(EventCardDeck.drawCard());
  }

  private grantXp(state: PlayerState, rawAmount: number): void {
    let mult = 1.0;
    if (state.chosenTalents.includes('garrik_2a')) mult += 0.2;
    if (state.chosenTalents.includes('vaelen_6a')) mult += 0.25;
    const amount = Math.round(rawAmount * mult);

    state.xp += amount;
    while (state.xp >= state.xpToNext) {
      state.xp -= state.xpToNext;
      state.level += 1;
      state.xpToNext = Math.round(state.xpToNext * 1.28);
      state.score.levelsGained += 1;
      this.recalculatePlayerStats(state, true);
      state.hp = state.maxHp;

      if (
        (state.level === 2 || state.level === 4 || state.level === 6) &&
        !state.pendingTalentLevel
      ) {
        state.pendingTalentLevel = state.level;
      }

      const ultUnlocked = state.level === 5 ? ' — ULTIMATE [R] UNLOCKED!' : '';
      this.pushFloatingEvent(
        state.x,
        state.z,
        `LEVEL UP! (Lv.${state.level})${ultUnlocked}`,
        '#fde047',
        'level'
      );
    }
    this.recomputeScore(state);
  }

  private recomputeScore(state: PlayerState): void {
    const s = state.score;
    s.farmingScore =
      s.mobKills * 35 + s.killStreakBest * 25 + s.spawnerKills * 180 + s.tilesExplored * 110;
    s.bossHunterScore = s.minibossDamage * 3 + s.minibossKillBonus;
    s.sabotageScore = s.sabotagePlays * 120;

    s.totalScore =
      s.farmingScore +
      s.levelsGained * 140 +
      s.bossHunterScore +
      s.sabotageScore +
      s.extractionBonus +
      state.bankedScore +
      state.gold * 2;
  }

  private pushFloatingEvent(
    x: number,
    z: number,
    text: string,
    color: string,
    kind: CombatFloatingEvent['kind']
  ): void {
    this.floatingEvents.push({
      id: this.nextId('flt'),
      x,
      z,
      text,
      color,
      kind,
    });
    if (this.floatingEvents.length > 20) {
      this.floatingEvents.shift();
    }
  }

  private setBanner(
    title: string,
    subtitle: string,
    tone: MatchBannerEvent['tone']
  ): void {
    this.banner = {
      id: this.nextId('banner'),
      title,
      subtitle,
      tone,
      createdAt: Date.now(),
    };
  }

  private spawnMiniboss(wx: number, wz: number): void {
    if (this.miniboss.spawned) return;
    const bossId = this.nextId('boss');
    const maxHp = 1250;

    const boss: InternalEnemy = {
      id: bossId,
      kind: 'miniboss_ogre',
      name: 'Grommak the Ironhide Ogre',
      x: wx,
      z: wz,
      aimAngle: 0,
      hp: maxHp,
      maxHp,
      scale: 1.9,
      state: 'chase',
      isBoss: true,
      channeling: false,
      stunTimer: 0,
      burnTimer: 0,
      burnOwnerId: null,
      chillTimer: 0,
      slowTimer: 0,
      attackCooldown: 1.5,
      moveSpeed: 5.4,
      contactDamage: 28,
    };

    this.enemies.set(bossId, boss);
    this.miniboss = {
      spawned: true,
      defeated: false,
      bossId,
      name: boss.name,
      title: 'Warlord of the Sunken Frontier',
      hp: maxHp,
      maxHp,
      x: wx,
      z: wz,
    };
    if (this.phase === 'playing') {
      this.phase = 'miniboss';
    }

    this.setBanner(
      'MINUTE 7 MINIBOSS: Grommak the Ironhide Ogre!',
      'Hunt the Frontier Warlord for +3 pts per Damage and a +650 Slayer Bounty!',
      'crimson'
    );
  }

  private triggerZeppelinArrival(): void {
    if (this.zeppelin.arrived) return;

    this.zeppelin = {
      arrived: true,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: 150, // 2m30s extraction push across larger 2x tiles (10-15 min cadence)
      corruptedRingRadius: 2,
      extractedPlayerIds: [],
    };
    this.phase = 'extraction';

    this.updateOuterTileCorruption();

    this.setBanner(
      'EXTRACTION HORN: ZEPPELIN OVER CENTRAL FOUNTAIN!',
      'Outer tiles are collapsing in Abyssal Mist! Fight back to the Sanctum Fountain (0, 0) boarding ring! 1st Aboard: +1,500 pts!',
      'cyan'
    );
  }

  private updateOuterTileCorruption(): void {
    if (!this.zeppelin.arrived) return;
    const threshold = this.zeppelin.countdownSeconds <= 65 ? 1 : 2;
    this.zeppelin.corruptedRingRadius = threshold;

    for (const tile of this.tiles.values()) {
      if (tile.gridX === 0 && tile.gridZ === 0) {
        tile.corrupted = false;
      } else {
        const manhattan = Math.abs(tile.gridX) + Math.abs(tile.gridZ);
        tile.corrupted = manhattan >= threshold;
      }
    }
  }

  // ===========================================================================
  // MAIN 30HZ SIMULATION LOOP
  // ===========================================================================
  private update(dt: number): void {
    if (this.phase === 'deck_vote') {
      const expired = this.deckManager.tickVote(dt);
      if (expired) {
        this.finalizeDeckVoteAndBeginDraft();
      } else {
        this.broadcastSnapshot();
      }
      return;
    }

    if (this.phase === 'opening_draft') {
      if (this.openingDraft.awaitingAiFifth) {
        this.openingDraft.aiRevealSeconds = Math.max(0, this.openingDraft.aiRevealSeconds - dt);
        if (this.openingDraft.aiRevealSeconds <= 0) {
          this.enterFiveSecondCountdown();
          return;
        }
      } else {
        this.openingDraft.secondsRemaining = Math.max(0, this.openingDraft.secondsRemaining - dt);
        if (this.openingDraft.secondsRemaining <= 0) {
          // Complete any remaining picks cleanly with AI replayability placement
          while (this.openingDraft.completedPicks < 4) {
            this.autoPlaceCurrentOpeningTurn();
          }
          if (!this.openingDraft.awaitingAiFifth && this.openingDraft.completedPicks < 5) {
            this.executeAiFifthCardPlacement();
          }
        }
      }
      this.broadcastSnapshot();
      return;
    }

    if (this.phase === 'countdown') {
      this.countdownSeconds -= dt;
      if (this.countdownSeconds <= 0) {
        this.launchMatch();
      }
      this.broadcastSnapshot();
      return;
    }

    if (this.phase === 'lobby' || this.phase === 'gameover') {
      return;
    }

    this.matchElapsedSeconds += dt;
    this.floatingEvents = [];

    // 10-15 minute match milestones (Miniboss @ 7m, Zeppelin @ 10m)
    if (!this.miniboss.spawned && this.matchElapsedSeconds >= 420) {
      const furthest = Array.from(this.tiles.values()).sort(
        (a, b) => Math.hypot(b.gridX, b.gridZ) - Math.hypot(a.gridX, a.gridZ)
      )[0];
      if (furthest) {
        this.spawnMiniboss(furthest.gridX * TILE_WORLD_SIZE, furthest.gridZ * TILE_WORLD_SIZE);
      }
    }
    if (!this.zeppelin.arrived && this.matchElapsedSeconds >= 600) {
      this.triggerZeppelinArrival();
    }

    // Recharge Fountain Waystone Chest while under MAX_MAP_TILES
    const fountainTile = this.tiles.get('0,0');
    if (fountainTile && fountainTile.chestOpened && this.tiles.size < MAX_MAP_TILES) {
      this.fountainChestCooldown -= dt;
      if (this.fountainChestCooldown <= 0) {
        fountainTile.chestOpened = false;
      }
    }

    // Expire temporary obstacles
    const now = Date.now();
    for (const tile of this.tiles.values()) {
      tile.obstacles = tile.obstacles.filter((obs) => !obs.expiresAt || obs.expiresAt > now);
    }

    // Extraction Zeppelin Countdown & Abyssal Mist Collapse
    if (this.zeppelin.arrived) {
      this.zeppelin.countdownSeconds = Math.max(0, this.zeppelin.countdownSeconds - dt);
      this.updateOuterTileCorruption();

      this.hazardTickTimer -= dt;
      if (this.hazardTickTimer <= 0) {
        this.hazardTickTimer = 1.25;
        for (const p of this.players.values()) {
          if (p.state.extracted || p.state.respawnTimer > 0 || p.state.isPlacingTile) continue;
          const gx = Math.round(p.state.x / TILE_WORLD_SIZE);
          const gz = Math.round(p.state.z / TILE_WORLD_SIZE);
          const curTile = this.tiles.get(this.tileKey(gx, gz));
          if (curTile && curTile.corrupted) {
            this.damagePlayer(p.state, 9);
            this.pushFloatingEvent(
              p.state.x,
              p.state.z,
              'Abyssal Mist Hazard! Retreat to Fountain!',
              '#c084fc',
              'damage'
            );
          }
        }
      }

      // Check players boarding Central Fountain Zeppelin Ring (2x scaled radius 7.2 around 0,0)
      for (const p of this.players.values()) {
        if (p.state.extracted || p.state.respawnTimer > 0 || p.state.isPlacingTile) continue;
        const dist = Math.hypot(
          p.state.x - this.zeppelin.worldX,
          p.state.z - this.zeppelin.worldZ
        );
        if (dist <= 7.2) {
          p.state.extracted = true;
          p.state.animState = 'extracted';
          this.zeppelin.extractedPlayerIds.push(p.state.id);
          p.state.extractionOrder = this.zeppelin.extractedPlayerIds.length;

          const isFirst = p.state.extractionOrder === 1;
          const bonus = isFirst ? 1500 : 1000;
          p.state.score.extractionBonus = bonus;
          this.recomputeScore(p.state);

          this.setBanner(
            `${p.state.name} Boarded the Zeppelin at the Fountain!`,
            isFirst
              ? `FIRST ABOARD MULTIPLIER (1.5x)! +${bonus} Extraction Points!`
              : `Extracted from the Sanctum! +${bonus} Extraction Points!`,
            'cyan'
          );
        }
      }

      const activePlayers = Array.from(this.players.values());
      const allExtracted =
        activePlayers.length > 0 && activePlayers.every((p) => p.state.extracted);

      if (allExtracted || this.zeppelin.countdownSeconds <= 0) {
        this.phase = 'gameover';
        this.setBanner(
          'EXPEDITION COMPLETE!',
          'The Sky-Zeppelin ascends above the Sanctum Fountain. Review Match Superlatives & Run It Back!',
          'gold'
        );
        this.broadcastSnapshot();
        return;
      }
    }

    this.updateGroundTelegraphs(dt);
    this.updateResourcesAndShrines(dt);

    for (const p of this.players.values()) {
      this.updatePlayerLifecycle(p, dt);
    }

    // Player-to-player soft separation (skip frozen placing players)
    const playerList = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted && !p.state.isPlacingTile
    );
    for (let i = 0; i < playerList.length; i++) {
      for (let j = i + 1; j < playerList.length; j++) {
        const a = playerList[i].state;
        const b = playerList[j].state;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        const minSep = 1.15;
        if (distSq > 0.0001 && distSq < minSep * minSep) {
          const dist = Math.sqrt(distSq);
          const overlap = (minSep - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          if (this.isPointWalkable(a.x - nx * overlap, a.z - nz * overlap)) {
            a.x -= nx * overlap;
            a.z -= nz * overlap;
          }
          if (this.isPointWalkable(b.x + nx * overlap, b.z + nz * overlap)) {
            b.x += nx * overlap;
            b.z += nz * overlap;
          }
        }
      }
    }

    this.updateSpawners(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateLootCollection();

    this.broadcastSnapshot();
  }

  private updateResourcesAndShrines(dt: number): void {
    // 1. Harvestable Resource Nodes
    for (const res of this.resources.values()) {
      if (res.collected) continue;
      for (const p of this.players.values()) {
        const s = p.state;
        if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (Math.hypot(s.x - res.x, s.z - res.z) <= 2.75) {
          res.collected = true;
          if (res.kind === 'mithril_ore') {
            s.gold += res.value;
            this.grantXp(s, 30);
            this.pushFloatingEvent(res.x, res.z, `+${res.value}g Mithril Ore!`, '#fbbf24', 'loot');
          } else if (res.kind === 'sunpetal_herb') {
            s.hp = Math.min(s.maxHp, s.hp + res.value);
            this.grantXp(s, 25);
            this.pushFloatingEvent(res.x, res.z, `+${res.value} HP Sunpetal Herb!`, '#4ade80', 'heal');
          } else if (res.kind === 'relic_cache') {
            s.gold += res.value;
            s.bankedScore += 60;
            this.grantXp(s, 35);
            this.pushFloatingEvent(res.x, res.z, `+${res.value}g Imperial Relic!`, '#fde047', 'loot');
          } else {
            this.grantXp(s, res.value);
            s.cooldowns.q = Math.max(0, s.cooldowns.q - 2.5);
            s.cooldowns.e = Math.max(0, s.cooldowns.e - 2.5);
            s.cooldowns.r = Math.max(0, s.cooldowns.r - 4.0);
            this.pushFloatingEvent(res.x, res.z, `+${res.value} XP Arcane Crystal!`, '#38bdf8', 'level');
          }
          this.recomputeScore(s);
          break;
        }
      }
    }

    // 2. Shrines & Environmental Hazards
    for (const sh of this.shrines.values()) {
      if (sh.cooldown > 0) {
        sh.cooldown = Math.max(0, sh.cooldown - dt);
      }

      if (sh.kind === 'briar_thorns') {
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - sh.x, en.z - sh.z) <= sh.radius) {
            en.slowTimer = Math.max(en.slowTimer, 1.5);
            en.slowed = true;
          }
        }
        for (const p of this.players.values()) {
          if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
          if (Math.hypot(p.state.x - sh.x, p.state.z - sh.z) <= sh.radius) {
            p.state.activeBuffs.chilled = Math.max(p.state.activeBuffs.chilled, 1.2);
          }
        }
        continue;
      }

      if (sh.cooldown > 0) continue;

      if (sh.kind === 'cinder_vent') {
        let triggered = false;
        for (const p of this.players.values()) {
          if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
          if (Math.hypot(p.state.x - sh.x, p.state.z - sh.z) <= sh.radius) {
            triggered = true;
            break;
          }
        }
        if (!triggered) {
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - sh.x, en.z - sh.z) <= sh.radius) {
              triggered = true;
              break;
            }
          }
        }
        if (triggered) {
          sh.cooldown = 6.5;
          this.spawnVisualEffect('env', 'cinder_nova', sh.x, sh.z, 0, sh.radius, '#f97316', 0.45);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - sh.x, p.state.z - sh.z) <= sh.radius) {
              this.damagePlayer(p.state, 14);
            }
          }
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - sh.x, en.z - sh.z) <= sh.radius) {
              en.hp -= 45;
              en.burning = true;
              en.burnTimer = 3.0;
            }
          }
          this.pushFloatingEvent(sh.x, sh.z, 'Cinder Vent Eruption!', '#fb923c', 'damage');
        }
      } else {
        // Beneficial Shrine
        for (const p of this.players.values()) {
          const s = p.state;
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - sh.x, s.z - sh.z) <= sh.radius) {
            if (sh.kind === 'healing_shrine') {
              sh.cooldown = 18.0;
              s.hp = Math.min(s.maxHp, s.hp + 55);
              s.activeBuffs.chilled = 0;
              this.pushFloatingEvent(sh.x, sh.z, 'Spring of Renewal: +55 HP!', '#4ade80', 'heal');
            } else if (sh.kind === 'war_drum_shrine') {
              sh.cooldown = 22.0;
              s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 10.0);
              s.activeBuffs.damage = Math.max(s.activeBuffs.damage, 10.0);
              this.pushFloatingEvent(sh.x, sh.z, 'Ancestor War-Drum: Haste & Might!', '#f59e0b', 'card');
            } else if (sh.kind === 'arcane_obelisk') {
              sh.cooldown = 20.0;
              this.grantXp(s, 40);
              s.cooldowns.q = 0;
              s.cooldowns.e = 0;
              s.cooldowns.r = Math.max(0, s.cooldowns.r - 8);
              this.pushFloatingEvent(sh.x, sh.z, 'Runic Obelisk: Cooldowns Surged!', '#38bdf8', 'level');
            }
            break;
          }
        }
      }
    }
  }

  private updateGroundTelegraphs(dt: number): void {
    for (const [id, tg] of this.telegraphs.entries()) {
      tg.ttl -= dt;
      tg.tickTimer -= dt;

      const owner = this.players.get(tg.ownerId)?.state;

      if (tg.kind === 'meteor') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          this.spawnVisualEffect(tg.ownerId, 'cinder_nova', tg.x, tg.z, 0, tg.radius, '#ef4444');
          if (owner) {
            const dmg = Math.round(140 + owner.attackDamage * 1.55);
            const stuns = owner.chosenTalents.includes('vaelen_6b');
            for (const en of this.enemies.values()) {
              if (Math.hypot(en.x - tg.x, en.z - tg.z) <= tg.radius + 0.5) {
                en.burnTimer = 4.5;
                en.burning = true;
                en.burnOwnerId = owner.id;
                if (stuns) {
                  en.state = 'stunned';
                  en.stunTimer = 1.8;
                }
                this.damageEnemy(en, dmg, owner);
              }
            }
            for (const sp of this.spawners.values()) {
              if (Math.hypot(sp.x - tg.x, sp.z - tg.z) <= tg.radius + 0.8) {
                this.damageSpawner(sp, dmg, owner);
              }
            }
            this.pushFloatingEvent(tg.x, tg.z, 'METEOR IMPACT!', '#f97316', 'crit');
          }
        }
      } else if (tg.kind === 'boss_smash') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) bossEn.channeling = false;
          this.miniboss.channeling = false;
          this.spawnVisualEffect('boss', 'earthquake_slam', tg.x, tg.z, 0, tg.radius, '#dc2626');
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) <= tg.radius) {
              this.damagePlayer(p.state, 36);
            }
          }
        }
      } else if (tg.kind === 'blizzard' && tg.tickTimer <= 0) {
        tg.tickTimer = 0.65;
        if (owner) {
          const tickDmg = Math.round(24 + owner.attackDamage * 0.45);
          const freezeCenter = owner.chosenTalents.includes('mirella_6b');
          for (const en of this.enemies.values()) {
            const d = Math.hypot(en.x - tg.x, en.z - tg.z);
            if (d <= tg.radius) {
              en.chillTimer = 3.5;
              en.chilled = true;
              if (freezeCenter && d <= tg.radius * 0.5) {
                en.state = 'stunned';
                en.stunTimer = 1.2;
              }
              this.damageEnemy(en, tickDmg, owner);
            }
          }
          for (const other of this.players.values()) {
            if (
              other.state.id !== owner.id &&
              !other.state.isPlacingTile &&
              Math.hypot(other.state.x - tg.x, other.state.z - tg.z) <= tg.radius
            ) {
              other.state.activeBuffs.chilled = 1.5;
            }
          }
        }
      } else if (tg.kind === 'flame_wall' && tg.tickTimer <= 0) {
        tg.tickTimer = 0.6;
        if (owner) {
          const tickDmg = Math.round(18 + owner.attackDamage * 0.35);
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - tg.x, en.z - tg.z) <= tg.radius + 0.5) {
              en.burnTimer = 4.0;
              en.burning = true;
              en.burnOwnerId = owner.id;
              this.damageEnemy(en, tickDmg, owner);
            }
          }
        }
      } else if (tg.kind === 'iron_banner' && tg.tickTimer <= 0) {
        tg.tickTimer = 0.8;
        if (owner && Math.hypot(owner.x - tg.x, owner.z - tg.z) <= tg.radius) {
          owner.activeBuffs.damage = Math.max(owner.activeBuffs.damage, 1.2);
          owner.activeBuffs.shield = Math.max(owner.activeBuffs.shield, 1.2);
          if (owner.chosenTalents.includes('garrik_4a')) {
            owner.hp = Math.min(owner.maxHp, owner.hp + 10);
          }
        }
      }

      if (tg.ttl <= 0) {
        this.telegraphs.delete(id);
      }
    }
  }

  private updatePlayerLifecycle(p: InternalPlayer, dt: number): void {
    const s = p.state;
    if (s.extracted) return;

    // INVINCIBLE FROZEN STASIS MODE while placing a tile during gameplay!
    if (s.isPlacingTile) {
      s.vx = 0;
      s.vz = 0;
      s.animState = 'idle';
      if (s.isBot && s.pendingDraft) {
        this.autoPlaceBotInGameDraft(p);
      }
      return;
    }

    const cdrRate =
      1 +
      (s.activeBuffs.speed > 0 ? 0.25 : 0) +
      (s.chosenTalents.includes('mirella_6a') ? 0.25 : 0);

    s.cooldowns.lmb = Math.max(0, s.cooldowns.lmb - dt * cdrRate);
    s.cooldowns.q = Math.max(0, s.cooldowns.q - dt * cdrRate);
    s.cooldowns.e = Math.max(0, s.cooldowns.e - dt * cdrRate);
    s.cooldowns.r = Math.max(0, s.cooldowns.r - dt * cdrRate);

    s.activeBuffs.speed = Math.max(0, s.activeBuffs.speed - dt);
    s.activeBuffs.damage = Math.max(0, s.activeBuffs.damage - dt);
    s.activeBuffs.shield = Math.max(0, s.activeBuffs.shield - dt);
    s.activeBuffs.chilled = Math.max(0, s.activeBuffs.chilled - dt);
    s.activeBuffs.burning = Math.max(0, s.activeBuffs.burning - dt);

    p.forcedResilienceTimer = Math.max(0, p.forcedResilienceTimer - dt);
    p.secondsSinceDamage += dt;
    p.animLockTimer = Math.max(0, p.animLockTimer - dt);

    const allPlayerStates = Array.from(this.players.values()).map((pl) => pl.state);
    s.armorStacks = PlayerPhysics.computeResilienceStacks(
      s,
      this.enemies.values(),
      allPlayerStates,
      p.forcedResilienceTimer > 0 ? 5 : 0
    );

    if (s.respawnTimer > 0) {
      s.respawnTimer = Math.max(0, s.respawnTimer - dt);
      s.animState = s.respawnTimer > 4.0 ? 'die' : 'dead';
      s.currentKillStreak = 0;
      if (s.respawnTimer <= 0) {
        const [spawnX, spawnZ] = SPAWN_OFFSETS[s.slotIndex % SPAWN_OFFSETS.length];
        s.x = spawnX;
        s.z = spawnZ;
        s.hp = s.maxHp;
        s.activeBuffs.shield = 3.5;
        s.animState = 'idle';
        this.pushFloatingEvent(
          s.x,
          s.z,
          `${s.name} Reborn at the Sanctum Fountain!`,
          '#38bdf8',
          'heal'
        );
      }
      return;
    }

    PlayerPhysics.applyOutOfCombatRegen(s, p.secondsSinceDamage, dt);

    if (s.isBot) {
      this.updateBotAI(p, dt);
    }

    if (p.input.interact && !p.prevInteract) {
      this.handleOpenChest(s.id);
    }
    p.prevInteract = p.input.interact;

    const isMoving = PlayerPhysics.integrateMovement(
      s,
      p.input,
      this.enemies.values(),
      (wx, wz, r) => this.isPointWalkable(wx, wz, r),
      dt
    );

    const empoweredRef = { value: p.nextShotEmpowered };
    AbilityInputHandler.evaluateCombatInput(
      s,
      p.input,
      empoweredRef,
      this.createCombatContext()
    );
    p.nextShotEmpowered = empoweredRef.value;

    if (p.animLockTimer > 0) {
      s.animState = p.lockedAnimState;
    } else if (isMoving) {
      s.animState = 'run';
    } else {
      s.animState = 'idle';
    }
  }

  private autoPlaceBotInGameDraft(p: InternalPlayer): void {
    const draft = p.state.pendingDraft;
    if (!draft) return;
    const opt = draft.options[draft.selectedIndex] || draft.options[0];
    const card = opt ? getCardById(opt.cardId) : undefined;
    const openSlots = this.computeOpenExits();
    if (card && openSlots.length > 0) {
      const decision = this.replayabilityPlacer.chooseBestPlacement(
        card,
        this.tiles,
        openSlots,
        this.deckManager.getVoteState().deckSeed + this.tiles.size * 31
      );
      if (decision) {
        this.handlePlaceTile(p.state.id, {
          gridX: decision.gridX,
          gridZ: decision.gridZ,
          rotation: decision.rotation,
        });
        return;
      }
    }
    p.state.pendingDraft = null;
    p.state.isPlacingTile = false;
  }

  private createCombatContext(): CombatContext {
    return {
      enemies: this.enemies.values(),
      spawners: this.spawners.values(),
      otherPlayers: Array.from(this.players.values())
        .map((pl) => pl.state)
        .filter((st) => !st.isPlacingTile),
      isWalkable: (wx, wz, r = 0.55) => this.isPointWalkable(wx, wz, r),
      damageEnemy: (enemy, amount, attacker) => {
        const internal = this.enemies.get(enemy.id);
        if (internal) this.damageEnemy(internal, amount, attacker);
      },
      damageSpawner: (spawner, amount, attacker) => {
        const internal = this.spawners.get(spawner.id);
        if (internal) this.damageSpawner(internal, amount, attacker);
      },
      spawnProjectile: (opts) => {
        const id = this.nextId('proj');
        this.projectiles.set(id, {
          id,
          ownerId: opts.ownerId,
          kind: opts.kind,
          x: opts.x,
          z: opts.z,
          vx: opts.vx,
          vz: opts.vz,
          aimAngle: opts.aimAngle,
          radius: opts.radius,
          ttl: opts.ttl,
          maxTtl: opts.ttl,
          color: opts.color,
          damage: opts.damage,
          isEnemy: false,
          aoeRadius: opts.aoeRadius || 0,
          stunDuration: opts.stunDuration || 0,
          knockback: opts.knockback || 0,
          pierceLeft: opts.pierceLeft ?? 1,
          appliesBurn: Boolean(opts.appliesBurn),
          appliesChill: Boolean(opts.appliesChill),
          bossMultiplier: opts.bossMultiplier ?? 1,
          hitIds: new Set(),
        });
      },
      spawnVisualEffect: (ownerId, kind, x, z, aimAngle, radius, color, ttl = 0.28) => {
        this.spawnVisualEffect(ownerId, kind, x, z, aimAngle, radius, color, ttl);
      },
      spawnTelegraph: (opts) => {
        const id = this.nextId('tg');
        this.telegraphs.set(id, {
          id,
          ownerId: opts.ownerId,
          kind: opts.kind,
          x: opts.x,
          z: opts.z,
          radius: opts.radius,
          ttl: opts.ttl,
          maxTtl: opts.ttl,
          color: opts.color,
          tickTimer: 0.1,
          triggered: false,
        });
      },
      placeTemporaryObstacle: (wx, wz, kind, radius, durationMs) => {
        this.placeTemporaryObstacle(wx, wz, kind, radius, durationMs);
      },
      interruptBossChanneling: (attacker, cx, cz, radius) => {
        let interrupted = false;
        for (const [tgId, tg] of this.telegraphs.entries()) {
          if (tg.kind === 'boss_smash') {
            const bossEn = this.enemies.get(tg.ownerId);
            if (bossEn && Math.hypot(bossEn.x - cx, bossEn.z - cz) <= radius) {
              this.telegraphs.delete(tgId);
              bossEn.channeling = false;
              this.miniboss.channeling = false;
              attacker.score.sabotagePlays += 2;
              this.recomputeScore(attacker);
              interrupted = true;
            }
          }
        }
        return interrupted;
      },
      pushFloatingEvent: (x, z, text, color, kind) => {
        this.pushFloatingEvent(x, z, text, color, kind);
      },
      setPlayerAnimLock: (playerId, anim, duration) => {
        const target = this.players.get(playerId);
        if (target) {
          target.lockedAnimState = anim;
          target.animLockTimer = Math.max(target.animLockTimer, duration);
          target.state.animState = anim;
        }
      },
    };
  }

  private updateBotAI(p: InternalPlayer, dt: number): void {
    const s = p.state;
    p.botMoveTimer -= dt;

    if (s.pendingTalentLevel) {
      this.handlePickTalent(s.id, { branch: Math.random() < 0.5 ? 'A' : 'B' });
    }

    if (this.zeppelin.arrived) {
      p.botTargetAngle = Math.atan2(this.zeppelin.worldX - s.x, this.zeppelin.worldZ - s.z);
    } else {
      let nearestEnemy: InternalEnemy | null = null;
      let bestDist = 22.0; // scaled for 2x tiles
      for (const en of this.enemies.values()) {
        const d = Math.hypot(en.x - s.x, en.z - s.z);
        if (d < bestDist) {
          bestDist = d;
          nearestEnemy = en;
        }
      }

      if (nearestEnemy) {
        const ang = Math.atan2(nearestEnemy.x - s.x, nearestEnemy.z - s.z);
        p.input.aimAngle = ang;
        p.input.aimWorldX = nearestEnemy.x;
        p.input.aimWorldZ = nearestEnemy.z;
        p.input.primaryAttack = true;
        p.input.abilityQ = s.cooldowns.q <= 0 && bestDist < 8.5;
        p.input.abilityE = s.cooldowns.e <= 0 && bestDist < 7.5;
        p.input.abilityR = (s.heroClass === 'garrik' || s.level >= 5) && s.cooldowns.r <= 0 && bestDist < 7.5;

        const desiredDist = s.heroClass === 'garrik' ? 2.0 : 7.0;
        if (bestDist > desiredDist) {
          p.botTargetAngle = ang;
        } else if (bestDist < desiredDist - 1.5) {
          p.botTargetAngle = ang + Math.PI;
        }
      } else {
        p.input.primaryAttack = false;
        p.input.abilityQ = false;
        p.input.abilityE = false;
        p.input.abilityR = false;
        if (p.botMoveTimer <= 0) {
          p.botMoveTimer = 2.0 + Math.random() * 1.8;
          const tilesList = Array.from(this.tiles.values());
          const targetTile = tilesList[Math.floor(Math.random() * tilesList.length)];
          const tx = targetTile.gridX * TILE_WORLD_SIZE;
          const tz = targetTile.gridZ * TILE_WORLD_SIZE;
          p.botTargetAngle = Math.atan2(tx - s.x, tz - s.z);
        }
      }
    }

    const mx = Math.sin(p.botTargetAngle);
    const mz = Math.cos(p.botTargetAngle);
    if (!this.isPointWalkable(s.x + mx * 1.6, s.z + mz * 1.6)) {
      p.botTargetAngle += Math.PI * 0.55;
    }

    p.input.moveX = Math.sin(p.botTargetAngle);
    p.input.moveZ = Math.cos(p.botTargetAngle);
    if (!p.input.primaryAttack) {
      p.input.aimAngle = p.botTargetAngle;
    }
  }

  private placeTemporaryObstacle(
    worldX: number,
    worldZ: number,
    kind: ObstacleData['kind'],
    radius: number,
    durationMs: number
  ): void {
    const gridX = Math.round(worldX / TILE_WORLD_SIZE);
    const gridZ = Math.round(worldZ / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile) return;

    tile.obstacles.push({
      id: this.nextId(kind),
      x: worldX - gridX * TILE_WORLD_SIZE,
      z: worldZ - gridZ * TILE_WORLD_SIZE,
      radius,
      kind,
      scale: 1,
      expiresAt: Date.now() + durationMs,
    });
  }

  private spawnVisualEffect(
    ownerId: string,
    kind: ProjectileState['kind'],
    x: number,
    z: number,
    aimAngle: number,
    radius: number,
    color: string,
    ttl = 0.26
  ): void {
    const id = this.nextId('vfx');
    this.projectiles.set(id, {
      id,
      ownerId,
      kind,
      x,
      z,
      vx: 0,
      vz: 0,
      aimAngle,
      radius,
      ttl,
      maxTtl: ttl,
      color,
      damage: 0,
      isEnemy: false,
      aoeRadius: 0,
      stunDuration: 0,
      knockback: 0,
      pierceLeft: 0,
      appliesBurn: false,
      appliesChill: false,
      bossMultiplier: 1,
      hitIds: new Set(),
    });
  }

  private updateSpawners(dt: number): void {
    // Slightly higher cap for spacious 4x-area tiles
    const maxEnemies = this.zeppelin.arrived ? 34 : 24;
    const interval = this.zeppelin.arrived ? 3.8 : 5.8;

    for (const sp of this.spawners.values()) {
      sp.spawnTimer -= dt;
      if (sp.spawnTimer <= 0) {
        sp.spawnTimer = interval + Math.random() * 1.6;
        if (this.enemies.size >= maxEnemies) continue;

        let kind: EnemyType = 'goblin';
        if (this.zeppelin.arrived && Math.random() < 0.45) {
          kind = 'orc';
        } else if (sp.kind === 'crypt_mound') {
          kind = Math.random() < 0.7 ? 'skeleton' : 'orc';
        } else if (sp.kind === 'cult_portal') {
          kind = Math.random() < 0.65 ? 'cultist' : 'orc';
        } else {
          kind = Math.random() < 0.75 ? 'goblin' : 'orc';
        }

        const ang = Math.random() * Math.PI * 2;
        this.spawnEnemy(kind, sp.x + Math.cos(ang) * 2.4, sp.z + Math.sin(ang) * 2.4);
      }
    }
  }

  private spawnEnemy(kind: EnemyType, x: number, z: number): void {
    const id = this.nextId('mob');
    const configs: Record<
      EnemyType,
      { name: string; hp: number; speed: number; dmg: number; scale: number }
    > = {
      goblin: { name: 'Goblin Cutthroat', hp: 58, speed: 5.8, dmg: 11, scale: 1.0 },
      skeleton: { name: 'Risen Skeleton', hp: 75, speed: 5.1, dmg: 14, scale: 1.05 },
      cultist: { name: 'Abyssal Cultist', hp: 65, speed: 4.7, dmg: 15, scale: 1.05 },
      orc: { name: 'Ironjaw Orc', hp: 135, speed: 4.6, dmg: 20, scale: 1.32 },
      miniboss_ogre: {
        name: 'Grommak the Ironhide Ogre',
        hp: 1250,
        speed: 5.4,
        dmg: 28,
        scale: 1.9,
      },
    };

    const cfg = configs[kind];
    this.enemies.set(id, {
      id,
      kind,
      name: cfg.name,
      x,
      z,
      aimAngle: Math.random() * Math.PI * 2,
      hp: cfg.hp,
      maxHp: cfg.hp,
      scale: cfg.scale,
      state: 'chase',
      burning: false,
      chilled: false,
      slowed: false,
      channeling: false,
      stunTimer: 0,
      burnTimer: 0,
      burnOwnerId: null,
      chillTimer: 0,
      slowTimer: 0,
      attackCooldown: 0.6,
      moveSpeed: cfg.speed,
      contactDamage: cfg.dmg,
    });
  }

  private updateEnemies(dt: number): void {
    this.burnTickTimer -= dt;
    const triggerBurnTick = this.burnTickTimer <= 0;
    if (triggerBurnTick) {
      this.burnTickTimer = 0.6;
    }

    // Enemies ignore invincible frozen players who are placing tiles!
    const activeTargetPlayers = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted && !p.state.isPlacingTile
    );

    for (const en of this.enemies.values()) {
      if (en.isBoss) {
        this.miniboss.hp = en.hp;
        this.miniboss.x = en.x;
        this.miniboss.z = en.z;
      }

      en.attackCooldown = Math.max(0, en.attackCooldown - dt);

      if (en.burnTimer > 0) {
        en.burnTimer = Math.max(0, en.burnTimer - dt);
        en.burning = en.burnTimer > 0;
        if (triggerBurnTick && en.burnOwnerId) {
          const burner = this.players.get(en.burnOwnerId)?.state;
          if (burner) {
            this.damageEnemy(en, 8, burner);
            if (!this.enemies.has(en.id)) continue;
          }
        }
      } else {
        en.burning = false;
      }

      if (en.chillTimer > 0) {
        en.chillTimer = Math.max(0, en.chillTimer - dt);
        en.chilled = en.chillTimer > 0;
      } else {
        en.chilled = false;
      }

      if (en.slowTimer > 0) {
        en.slowTimer = Math.max(0, en.slowTimer - dt);
        en.slowed = en.slowTimer > 0;
      } else {
        en.slowed = false;
      }

      if (en.stunTimer > 0) {
        en.stunTimer = Math.max(0, en.stunTimer - dt);
        en.state = en.stunTimer > 0 ? 'stunned' : 'chase';
        continue;
      }

      if (activeTargetPlayers.length === 0) continue;

      let target = activeTargetPlayers[0].state;
      let bestDist = Math.hypot(target.x - en.x, target.z - en.z);
      for (let i = 1; i < activeTargetPlayers.length; i++) {
        const candidate = activeTargetPlayers[i].state;
        const d = Math.hypot(candidate.x - en.x, candidate.z - en.z);
        if (d < bestDist) {
          bestDist = d;
          target = candidate;
        }
      }

      // Soft aggro leash on 2x tiles so far-side mobs don't stampede all the way across 5 tiles immediately
      if (!en.isBoss && !this.zeppelin.arrived && bestDist > 42) {
        continue;
      }

      en.aimAngle = Math.atan2(target.x - en.x, target.z - en.z);

      if (en.isBoss && bestDist <= 6.2 && en.attackCooldown <= 0) {
        en.attackCooldown = 5.0;
        en.channeling = true;
        this.miniboss.channeling = true;
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: en.id,
          kind: 'boss_smash',
          x: target.x,
          z: target.z,
          radius: 4.5,
          ttl: 1.8,
          maxTtl: 1.8,
          color: '#dc2626',
          tickTimer: 1.8,
          triggered: false,
        });
        this.pushFloatingEvent(en.x, en.z, 'BOSS CHANNELING SMASH!', '#f87171', 'crit');
        continue;
      }

      if (en.kind === 'cultist' && bestDist <= 10.5 && bestDist >= 3.2) {
        if (en.attackCooldown <= 0) {
          en.attackCooldown = 2.1;
          const projId = this.nextId('eproj');
          const speed = 11.2;
          this.projectiles.set(projId, {
            id: projId,
            ownerId: en.id,
            kind: 'cult_bolt',
            x: en.x,
            z: en.z,
            vx: Math.sin(en.aimAngle) * speed,
            vz: Math.cos(en.aimAngle) * speed,
            aimAngle: en.aimAngle,
            radius: 0.34,
            ttl: 1.5,
            maxTtl: 1.5,
            color: '#d946ef',
            damage: en.contactDamage,
            isEnemy: true,
            aoeRadius: 0,
            stunDuration: 0,
            knockback: 0,
            pierceLeft: 1,
            appliesBurn: false,
            appliesChill: false,
            bossMultiplier: 1,
            hitIds: new Set(),
          });
        }
      } else {
        const attackRange = en.isBoss ? 2.3 : 1.45;
        if (bestDist > attackRange) {
          let speedMult = 1.0;
          if (en.chilled) speedMult *= 0.65;
          if (en.slowed) speedMult *= 0.85;
          const vx = Math.sin(en.aimAngle) * en.moveSpeed * speedMult;
          const vz = Math.cos(en.aimAngle) * en.moveSpeed * speedMult;
          const nx = en.x + vx * dt;
          const nz = en.z + vz * dt;
          if (this.isPointWalkable(nx, en.z, 0.45)) en.x = nx;
          if (this.isPointWalkable(en.x, nz, 0.45)) en.z = nz;
        } else if (en.attackCooldown <= 0) {
          en.attackCooldown = 1.15;
          this.damagePlayer(target, en.contactDamage);
        }
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (const [id, proj] of this.projectiles.entries()) {
      proj.ttl -= dt;
      if (proj.ttl <= 0) {
        this.projectiles.delete(id);
        continue;
      }

      if (proj.vx === 0 && proj.vz === 0) continue;

      proj.x += proj.vx * dt;
      proj.z += proj.vz * dt;

      if (!this.isPointWalkable(proj.x, proj.z, 0.2)) {
        if (proj.aoeRadius > 0) {
          this.detonateProjectileAoE(proj);
        }
        this.projectiles.delete(id);
        continue;
      }

      if (proj.isEnemy) {
        for (const p of this.players.values()) {
          if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
          if (Math.hypot(p.state.x - proj.x, p.state.z - proj.z) <= proj.radius + 0.55) {
            this.damagePlayer(p.state, proj.damage);
            this.projectiles.delete(id);
            break;
          }
        }
      } else {
        const attacker = this.players.get(proj.ownerId)?.state;
        if (!attacker) continue;

        let consumed = false;
        for (const en of this.enemies.values()) {
          if (proj.hitIds.has(en.id)) continue;
          const hitR = proj.radius + 0.55 * en.scale;
          if (Math.hypot(en.x - proj.x, en.z - proj.z) <= hitR) {
            proj.hitIds.add(en.id);
            if (proj.appliesBurn) {
              en.burnTimer = 4.5;
              en.burning = true;
              en.burnOwnerId = attacker.id;
            }
            if (proj.appliesChill) {
              en.chillTimer = 3.8;
              en.chilled = true;
            }
            if (proj.stunDuration > 0) {
              en.state = 'stunned';
              en.stunTimer = Math.max(en.stunTimer, proj.stunDuration);
            }

            if (proj.aoeRadius > 0) {
              this.detonateProjectileAoE(proj);
              consumed = true;
              break;
            } else {
              const mult = en.isBoss || en.kind === 'orc' ? proj.bossMultiplier : 1.0;
              this.damageEnemy(en, Math.round(proj.damage * mult), attacker);
              proj.pierceLeft -= 1;
              if (proj.pierceLeft <= 0) {
                consumed = true;
                break;
              }
            }
          }
        }

        if (!consumed) {
          for (const sp of this.spawners.values()) {
            if (proj.hitIds.has(sp.id)) continue;
            if (Math.hypot(sp.x - proj.x, sp.z - proj.z) <= proj.radius + 1.2) {
              proj.hitIds.add(sp.id);
              if (proj.aoeRadius > 0) {
                this.detonateProjectileAoE(proj);
                consumed = true;
                break;
              } else {
                this.damageSpawner(sp, proj.damage, attacker);
                proj.pierceLeft -= 1;
                if (proj.pierceLeft <= 0) {
                  consumed = true;
                  break;
                }
              }
            }
          }
        }

        if (consumed) {
          this.projectiles.delete(id);
        }
      }
    }
  }

  private detonateProjectileAoE(proj: InternalProjectile): void {
    const attacker = this.players.get(proj.ownerId)?.state;
    if (!attacker) return;

    this.spawnVisualEffect(
      proj.ownerId,
      proj.appliesChill ? 'frost_nova' : 'cinder_nova',
      proj.x,
      proj.z,
      0,
      proj.aoeRadius,
      proj.color
    );

    for (const en of this.enemies.values()) {
      if (Math.hypot(en.x - proj.x, en.z - proj.z) <= proj.aoeRadius + 0.5) {
        if (proj.appliesBurn) {
          en.burnTimer = 4.5;
          en.burning = true;
          en.burnOwnerId = attacker.id;
        }
        if (proj.appliesChill) {
          en.chillTimer = 3.8;
          en.chilled = true;
        }
        this.damageEnemy(en, proj.damage, attacker);
      }
    }
    for (const sp of this.spawners.values()) {
      if (Math.hypot(sp.x - proj.x, sp.z - proj.z) <= proj.aoeRadius + 0.8) {
        this.damageSpawner(sp, proj.damage, attacker);
      }
    }
  }

  private damageEnemy(enemy: InternalEnemy, rawAmount: number, attacker: PlayerState): void {
    let mult = 1.0;
    if (enemy.burning) mult += 0.2;
    if (enemy.chilled && attacker.chosenTalents.includes('mirella_2a')) mult += 0.35;
    if ((enemy.isBoss || enemy.kind === 'orc') && attacker.chosenTalents.includes('lyra_2a')) {
      mult += 0.35;
    }

    const amount = Math.round(rawAmount * mult);
    enemy.hp -= amount;

    if (enemy.isBoss) {
      attacker.score.minibossDamage += amount;
      this.recomputeScore(attacker);
    }

    this.pushFloatingEvent(enemy.x, enemy.z, `-${amount}`, '#fca5a5', 'damage');

    if (enemy.hp <= 0) {
      const wasBurning = enemy.burning;
      const ex = enemy.x;
      const ez = enemy.z;
      this.enemies.delete(enemy.id);

      attacker.score.mobKills += 1;
      attacker.currentKillStreak += 1;
      if (attacker.currentKillStreak > attacker.score.killStreakBest) {
        attacker.score.killStreakBest = attacker.currentKillStreak;
      }

      if (attacker.heroClass === 'lyra') {
        attacker.activeBuffs.speed = Math.max(attacker.activeBuffs.speed, 3.5);
        if (attacker.chosenTalents.includes('lyra_4a')) {
          attacker.gold += 8;
          attacker.hp = Math.min(attacker.maxHp, attacker.hp + 12);
        }
        if (attacker.chosenTalents.includes('lyra_6b')) {
          this.giveCardToPlayer(attacker);
        }
      }

      if (attacker.chosenTalents.includes('vaelen_2a')) {
        attacker.cooldowns.q = Math.max(0, attacker.cooldowns.q - 1.2);
      }

      if (wasBurning) {
        const expRadius = attacker.chosenTalents.includes('vaelen_4a') ? 3.8 : 2.8;
        const expDmg = attacker.chosenTalents.includes('vaelen_4a') ? 42 : 28;
        this.spawnVisualEffect(attacker.id, 'cinder_nova', ex, ez, 0, expRadius, '#fb923c');
        for (const otherEn of this.enemies.values()) {
          if (Math.hypot(otherEn.x - ex, otherEn.z - ez) <= expRadius) {
            otherEn.hp -= expDmg;
          }
        }
      }

      if (enemy.isBoss) {
        this.miniboss.defeated = true;
        this.miniboss.hp = 0;
        attacker.score.minibossKillBonus += 650;
        this.grantXp(attacker, 180);
        this.giveCardToPlayer(attacker);

        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI * 2) / 6;
          this.spawnLoot(
            i % 2 === 0 ? 'gold_pile' : 'power_damage',
            ex + Math.cos(ang) * 2.0,
            ez + Math.sin(ang) * 2.0,
            35
          );
        }

        this.setBanner(
          `${attacker.name} Slew ${enemy.name}!`,
          '+650 Boss Slayer Bounty! The Extraction Zeppelin now descends over the Central Fountain (0, 0)!',
          'gold'
        );

        this.triggerZeppelinArrival();
      } else {
        this.spawnLoot('xp_orb', ex + 0.4, ez, 32);
        const goldExtra = attacker.chosenTalents.includes('garrik_4a') ? 20 : 15;
        const roll = Math.random();
        if (roll < 0.48) {
          this.spawnLoot('gold_pile', ex - 0.4, ez + 0.3, goldExtra);
        } else if (roll < 0.74) {
          this.spawnLoot('health_food', ex - 0.3, ez - 0.4, 38);
        } else if (roll < 0.93) {
          const buffs: LootType[] = ['power_speed', 'power_damage', 'power_shield'];
          const buff = buffs[Math.floor(Math.random() * buffs.length)];
          this.spawnLoot(buff, ex, ez + 0.4, 12);
        }
        if (enemy.kind === 'orc') {
          this.giveCardToPlayer(attacker);
        }
      }

      this.recomputeScore(attacker);
    }
  }

  private damageSpawner(spawner: InternalSpawner, amount: number, attacker: PlayerState): void {
    spawner.hp -= amount;
    this.pushFloatingEvent(spawner.x, spawner.z, `-${amount}`, '#fdba74', 'damage');

    if (spawner.hp <= 0) {
      this.spawners.delete(spawner.id);
      attacker.score.spawnerKills += 1;
      this.grantXp(attacker, 75);
      this.giveCardToPlayer(attacker);

      this.spawnLoot('gold_pile', spawner.x + 0.7, spawner.z, 30);
      this.spawnLoot('xp_orb', spawner.x - 0.7, spawner.z, 55);
      this.spawnLoot('health_food', spawner.x, spawner.z + 0.7, 45);

      // Spawners drop a glowing Map Scroll so players can also pick up tile placements in the field!
      if (this.tiles.size < MAX_MAP_TILES) {
        this.spawnLoot('tile_scroll', spawner.x, spawner.z - 0.9, 1);
      }

      this.pushFloatingEvent(
        spawner.x,
        spawner.z,
        `${spawner.name} Destroyed! +180 Farming Score`,
        '#fde047',
        'crit'
      );
      this.recomputeScore(attacker);
    }
  }

  private damagePlayer(player: PlayerState, rawDamage: number): void {
    // 100% INVINCIBLE during Frozen Tile Placement mode!
    if (player.respawnTimer > 0 || player.extracted || player.isPlacingTile) return;

    const internalPlayer = this.players.get(player.id);
    if (internalPlayer) {
      internalPlayer.secondsSinceDamage = 0;
    }

    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    let reduction = meta.baseArmor + player.armorStacks * 0.1;
    if (player.activeBuffs.shield > 0) reduction = Math.max(reduction, 0.55);

    const dmg = Math.max(1, Math.round(rawDamage * (1 - reduction)));
    player.hp = Math.max(0, player.hp - dmg);
    this.pushFloatingEvent(player.x, player.z, `-${dmg} HP`, '#ef4444', 'damage');

    if (player.hp > 0 && internalPlayer && dmg >= 14) {
      internalPlayer.lockedAnimState = 'knockback';
      internalPlayer.animLockTimer = Math.max(internalPlayer.animLockTimer, 0.28);
      player.animState = 'knockback';
    }

    if (player.hp <= 0) {
      const lostGold = Math.floor(player.gold * 0.25);
      player.gold = Math.max(0, player.gold - lostGold);
      if (lostGold > 0) {
        this.spawnLoot('gold_pile', player.x, player.z, lostGold);
      }
      player.respawnTimer = 5.0;
      player.animState = 'die';
      player.currentKillStreak = 0;
      this.recomputeScore(player);

      this.pushFloatingEvent(
        player.x,
        player.z,
        `${player.name} Fallen! Respawning at Fountain in 5s...`,
        '#f87171',
        'crit'
      );
    }
  }

  private spawnLoot(kind: LootType, x: number, z: number, value: number): void {
    const id = this.nextId('loot');
    this.loot.set(id, { id, kind, x, z, value });
  }

  private updateLootCollection(): void {
    for (const [id, item] of this.loot.entries()) {
      for (const p of this.players.values()) {
        const s = p.state;
        if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (Math.hypot(s.x - item.x, s.z - item.z) <= 1.75) {
          if (item.kind === 'tile_scroll') {
            if (s.pendingDraft) continue; // Let another hero pick it up or wait
            const opened = this.triggerFrozenTilePlacement(p, 'scroll', item.x, item.z);
            if (!opened) {
              s.gold += 35;
              this.pushFloatingEvent(s.x, s.z, '+35g Ancient Map Fragment', '#fbbf24', 'loot');
            }
          } else if (item.kind === 'xp_orb') {
            this.grantXp(s, item.value);
          } else if (item.kind === 'health_food') {
            s.hp = Math.min(s.maxHp, s.hp + item.value);
            this.pushFloatingEvent(s.x, s.z, `+${item.value} HP Roast Food`, '#4ade80', 'heal');
          } else if (item.kind === 'gold_pile') {
            s.gold += item.value;
            this.recomputeScore(s);
            this.pushFloatingEvent(s.x, s.z, `+${item.value} Gold`, '#fbbf24', 'loot');
          } else if (item.kind === 'power_speed') {
            s.activeBuffs.speed = 12;
            this.pushFloatingEvent(s.x, s.z, 'Haste Power-Up (12s)!', '#34d399', 'loot');
          } else if (item.kind === 'power_damage') {
            s.activeBuffs.damage = 12;
            this.pushFloatingEvent(s.x, s.z, 'Might Power-Up (12s)!', '#f97316', 'loot');
          } else if (item.kind === 'power_shield') {
            s.activeBuffs.shield = 12;
            this.pushFloatingEvent(s.x, s.z, 'Aegis Shield (12s)!', '#c084fc', 'loot');
          }
          this.loot.delete(id);
          break;
        }
      }
    }
  }

  // ===========================================================================
  // 2X TILE WALKABILITY & WIDE ORGANIC SEAM TRANSITIONS (48x48 Footprint)
  // ===========================================================================
  public isPointWalkable(wx: number, wz: number, entityRadius = 0.55): boolean {
    const gridX = Math.round(wx / TILE_WORLD_SIZE);
    const gridZ = Math.round(wz / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile) return false;

    const localX = wx - gridX * TILE_WORLD_SIZE;
    const localZ = wz - gridZ * TILE_WORLD_SIZE;
    const halfTile = TILE_WORLD_SIZE / 2; // 24.0
    const borderMargin = halfTile - 1.75 - entityRadius; // ~21.7 playable interior half-extent
    const passageHalfWidth = 9.5 - entityRadius; // Wide 19-unit natural opening between connected tiles

    if (tile.biome === 'fountain') {
      const inCenterPlaza = Math.abs(localX) <= 15.2 && Math.abs(localZ) <= 15.2;
      const inNorthSouthArm =
        Math.abs(localX) <= passageHalfWidth && Math.abs(localZ) <= borderMargin;
      const inEastWestArm =
        Math.abs(localZ) <= passageHalfWidth && Math.abs(localX) <= borderMargin;

      const crossingNorth =
        localZ < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingSouth =
        localZ > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingEast =
        localX > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
        Math.abs(localZ) <= passageHalfWidth;
      const crossingWest =
        localX < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
        Math.abs(localZ) <= passageHalfWidth;

      if (
        !inCenterPlaza &&
        !inNorthSouthArm &&
        !inEastWestArm &&
        !crossingNorth &&
        !crossingSouth &&
        !crossingEast &&
        !crossingWest
      ) {
        return false;
      }
    } else {
      if (Math.abs(localX) > borderMargin || Math.abs(localZ) > borderMargin) {
        const crossingNorth =
          localZ < -borderMargin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
          Math.abs(localX) <= passageHalfWidth;
        const crossingSouth =
          localZ > borderMargin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
          Math.abs(localX) <= passageHalfWidth;
        const crossingEast =
          localX > borderMargin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
          Math.abs(localZ) <= passageHalfWidth;
        const crossingWest =
          localX < -borderMargin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
          Math.abs(localZ) <= passageHalfWidth;
        if (!crossingNorth && !crossingSouth && !crossingEast && !crossingWest) {
          return false;
        }
      }
    }

    for (const obs of tile.obstacles) {
      if (obs.kind === 'iron_banner') continue;
      const dx = localX - obs.x;
      const dz = localZ - obs.z;
      const minR = obs.radius + entityRadius;
      if (dx * dx + dz * dz < minR * minR) {
        return false;
      }
    }

    return true;
  }

  private hasConnectedNeighbor(gridX: number, gridZ: number, dir: CardinalDir): boolean {
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile || !tile.exits.includes(dir)) return false;

    const offsets: Record<CardinalDir, [number, number, CardinalDir]> = {
      N: [0, -1, 'S'],
      S: [0, 1, 'N'],
      E: [1, 0, 'W'],
      W: [-1, 0, 'E'],
    };
    const [dx, dz, opposite] = offsets[dir];
    const neighbor = this.tiles.get(this.tileKey(gridX + dx, gridZ + dz));
    return Boolean(neighbor && neighbor.exits.includes(opposite));
  }

  public computeOpenExits(): OpenExitSlot[] {
    if (this.tiles.size >= MAX_MAP_TILES) return [];

    const slotsMap = new Map<string, OpenExitSlot>();
    const offsets: Record<CardinalDir, [number, number]> = {
      N: [0, -1],
      S: [0, 1],
      E: [1, 0],
      W: [-1, 0],
    };

    const classifySlot = (
      gx: number,
      gz: number,
      chainedFrom?: string
    ): { label: string; flankTag: string } => {
      if (gx === 1 && gz === -1) return { label: 'NE Flank (1, -1)', flankTag: 'NE Flank' };
      if (gx === -1 && gz === 1) return { label: 'SW Flank (-1, 1)', flankTag: 'SW Flank' };
      if (gx === -1 && gz === -1) return { label: 'NW Flank (-1, -1)', flankTag: 'NW Flank' };
      if (gx === 1 && gz === 1) return { label: 'SE Flank (1, 1)', flankTag: 'SE Flank' };
      if (chainedFrom) {
        const quad =
          gx > 0 && gz < 0
            ? 'NE'
            : gx < 0 && gz > 0
              ? 'SW'
              : gx < 0 && gz < 0
                ? 'NW'
                : gx > 0 && gz > 0
                  ? 'SE'
                  : 'Outer';
        return {
          label: `${quad} Chain (${gx}, ${gz})`,
          flankTag: `Chained off ${chainedFrom}`,
        };
      }
      if (gx === 0 && gz < 0) return { label: `North Wing (${gx}, ${gz})`, flankTag: 'North Outward' };
      if (gx === 0 && gz > 0) return { label: `South Wing (${gx}, ${gz})`, flankTag: 'South Outward' };
      if (gx > 0 && gz === 0) return { label: `East Wing (${gx}, ${gz})`, flankTag: 'East Outward' };
      if (gx < 0 && gz === 0) return { label: `West Wing (${gx}, ${gz})`, flankTag: 'West Outward' };
      return { label: `Frontier (${gx}, ${gz})`, flankTag: 'Outer Flank' };
    };

    for (const tile of this.tiles.values()) {
      for (const dir of tile.exits) {
        const [dx, dz] = offsets[dir];
        const targetX = tile.gridX + dx;
        const targetZ = tile.gridZ + dz;
        const key = this.tileKey(targetX, targetZ);
        if (this.tiles.has(key)) continue;

        const reqExit = oppositeDir(dir);
        const chainedName = !tile.isStartingCross ? tile.name : undefined;
        const existing = slotsMap.get(key);
        if (existing) {
          if (!existing.requiredExits.includes(reqExit)) {
            existing.requiredExits.push(reqExit);
            existing.adjacentCount = existing.requiredExits.length;
          }
          if (chainedName && !existing.chainedFrom) {
            existing.chainedFrom = chainedName;
            const info = classifySlot(targetX, targetZ, chainedName);
            existing.label = info.label;
            existing.flankTag = info.flankTag;
          }
        } else {
          const info = classifySlot(targetX, targetZ, chainedName);
          slotsMap.set(key, {
            gridX: targetX,
            gridZ: targetZ,
            requiredExits: [reqExit],
            fromDir: dir,
            label: info.label,
            flankTag: info.flankTag,
            adjacentCount: 1,
            chainedFrom: chainedName,
          });
        }
      }
    }

    return Array.from(slotsMap.values()).sort((a, b) => {
      // Prioritize NE & SW flanks + chained loop slots nicely in lists
      const score = (s: OpenExitSlot) => {
        if (s.gridX === 1 && s.gridZ === -1) return 100;
        if (s.gridX === -1 && s.gridZ === 1) return 95;
        if (s.chainedFrom) return 85 + s.adjacentCount * 5;
        return s.adjacentCount * 10 - Math.hypot(s.gridX, s.gridZ);
      };
      return score(b) - score(a);
    });
  }

  private computeSuperlatives(): MatchSuperlative[] {
    const players = Array.from(this.players.values()).map((p) => p.state);
    if (players.length === 0) return [];

    const superlatives: MatchSuperlative[] = [];

    const firstAboard =
      players.find((p) => p.extractionOrder === 1) ||
      [...players].sort((a, b) => b.score.extractionBonus - a.score.extractionBonus)[0];
    if (firstAboard) {
      superlatives.push({
        title: 'Zeppelin Thief',
        subtitle: 'First Aboard the Central Fountain Airship',
        heroName: firstAboard.name,
        heroId: firstAboard.heroClass,
        valueText: firstAboard.extracted
          ? `+${firstAboard.score.extractionBonus} pts (#${firstAboard.extractionOrder})`
          : 'Contested the Ramp',
        accentColor: '#38bdf8',
      });
    }

    const topFarmer = [...players].sort(
      (a, b) => b.score.farmingScore - a.score.farmingScore
    )[0];
    if (topFarmer) {
      superlatives.push({
        title: 'Spawner Wrecker',
        subtitle: 'Master of the Horde & Tile Economy',
        heroName: topFarmer.name,
        heroId: topFarmer.heroClass,
        valueText: `${topFarmer.score.spawnerKills} Spawners • ${topFarmer.score.mobKills} Mobs`,
        accentColor: '#4ade80',
      });
    }

    const topBoss = [...players].sort(
      (a, b) => b.score.bossHunterScore - a.score.bossHunterScore
    )[0];
    if (topBoss) {
      superlatives.push({
        title: 'Boss Slayer',
        subtitle: 'Bane of Grommak the Ironhide Ogre',
        heroName: topBoss.name,
        heroId: topBoss.heroClass,
        valueText: `${topBoss.score.minibossDamage} Boss Dmg (+${topBoss.score.minibossKillBonus} Kill)`,
        accentColor: '#f87171',
      });
    }

    const topSaboteur = [...players].sort(
      (a, b) => b.score.sabotagePlays - a.score.sabotagePlays
    )[0];
    if (topSaboteur) {
      superlatives.push({
        title: 'Master Saboteur',
        subtitle: 'Tactical Gotcha & Chokepoint Menace',
        heroName: topSaboteur.name,
        heroId: topSaboteur.heroClass,
        valueText: `${topSaboteur.score.sabotagePlays} Disruptions (+${topSaboteur.score.sabotageScore} pts)`,
        accentColor: '#c084fc',
      });
    }

    return superlatives;
  }

  public getSnapshot(): WorldSnapshot {
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      countdownSeconds: Math.max(0, Number(this.countdownSeconds.toFixed(1))),
      matchElapsedSeconds: Math.floor(this.matchElapsedSeconds),
      maxMapTiles: MAX_MAP_TILES,
      lockedDeckId: this.deckManager.getLockedDeckId(),
      lockedDeckName: this.deckManager.getLockedDeckName(),
      deckRemainingCount: this.deckManager.getRemainingCount(),
      deckTotalCount: this.deckManager.getTotalCount(),
      deckVote: this.deckManager.getVoteState(),
      openingDraft: {
        ...this.openingDraft,
        secondsRemaining: Math.max(0, Number(this.openingDraft.secondsRemaining.toFixed(1))),
        aiRevealSeconds: Math.max(0, Number(this.openingDraft.aiRevealSeconds.toFixed(1))),
      },
      players: Array.from(this.players.values()).map((p) => p.state),
      tiles: Array.from(this.tiles.values()),
      openExits: this.computeOpenExits(),
      resources: Array.from(this.resources.values()),
      shrines: Array.from(this.shrines.values()),
      spawners: Array.from(this.spawners.values()).map((s) => ({
        id: s.id,
        tileId: s.tileId,
        kind: s.kind,
        name: s.name,
        x: s.x,
        z: s.z,
        hp: s.hp,
        maxHp: s.maxHp,
      })),
      enemies: Array.from(this.enemies.values()).map((e) => ({
        id: e.id,
        kind: e.kind,
        name: e.name,
        x: e.x,
        z: e.z,
        aimAngle: e.aimAngle,
        hp: e.hp,
        maxHp: e.maxHp,
        scale: e.scale,
        state: e.state,
        burning: e.burning,
        chilled: e.chilled,
        slowed: e.slowed,
        channeling: e.channeling,
        isBoss: e.isBoss,
      })),
      projectiles: Array.from(this.projectiles.values()).map((p) => ({
        id: p.id,
        ownerId: p.ownerId,
        kind: p.kind,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        aimAngle: p.aimAngle,
        radius: p.radius,
        ttl: p.ttl,
        maxTtl: p.maxTtl,
        color: p.color,
      })),
      telegraphs: Array.from(this.telegraphs.values()).map((t) => ({
        id: t.id,
        ownerId: t.ownerId,
        kind: t.kind,
        x: t.x,
        z: t.z,
        radius: t.radius,
        ttl: t.ttl,
        maxTtl: t.maxTtl,
        color: t.color,
      })),
      loot: Array.from(this.loot.values()),
      floatingEvents: this.floatingEvents,
      miniboss: this.miniboss,
      zeppelin: this.zeppelin,
      banner: this.banner,
      superlatives: this.computeSuperlatives(),
    };
  }

  public broadcastSnapshot(): void {
    this.io.to(this.roomCode).emit('world_snapshot', this.getSnapshot());
  }
}
