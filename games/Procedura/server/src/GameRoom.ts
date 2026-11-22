import { Server, Socket } from 'socket.io';
import {
  AbilityTriggerPayload,
  BuyUpgradePayload,
  CardinalDir,
  CombatFloatingEvent,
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
  PickTalentPayload,
  PlaceTilePayload,
  PlayCardPayload,
  PlayerInputState,
  PlayerState,
  ProjectileState,
  SelectDraftOptionPayload,
  SpawnerState,
  TILE_WORLD_SIZE,
  TileData,
  UPGRADE_COSTS,
  WorldSnapshot,
  ZeppelinStatus,
  oppositeDir,
} from '../../shared/protocol.js';
import { EventCardDeck } from './EventCardDeck.js';
import { AbilityInputHandler, CombatContext } from './game/inputHandler.js';
import { EnemyLike, PlayerPhysics } from './game/playerPhysics.js';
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

const SPAWN_OFFSETS: [number, number][] = [
  [0, 4.8], // Slot 0: South of fountain
  [0, -4.8], // Slot 1: North of fountain
  [4.8, 0], // Slot 2: East of fountain
  [-4.8, 0], // Slot 3: West of fountain
];

const HERO_ORDER: HeroId[] = ['garrik', 'vaelen', 'lyra', 'mirella'];

export class GameRoom {
  public readonly roomCode: string;
  private io: Server;
  private players: Map<string, InternalPlayer> = new Map();
  private tiles: Map<string, TileData> = new Map();
  private spawners: Map<string, InternalSpawner> = new Map();
  private enemies: Map<string, InternalEnemy> = new Map();
  private projectiles: Map<string, InternalProjectile> = new Map();
  private telegraphs: Map<string, InternalTelegraph> = new Map();
  private loot: Map<string, LootState> = new Map();
  private floatingEvents: CombatFloatingEvent[] = [];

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
    maxHp: 1100,
    x: 0,
    z: 0,
  };

  private zeppelin: ZeppelinStatus = {
    arrived: false,
    tileGridX: 0,
    tileGridZ: 0,
    worldX: 0,
    worldZ: 0,
    countdownSeconds: 120,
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

  private nextId(prefix: string): string {
    return `${prefix}_${this.entityCounter++}`;
  }

  private tileKey(gridX: number, gridZ: number): string {
    return `${gridX},${gridZ}`;
  }

  private initFountainTile(): void {
    this.tiles.clear();
    this.spawners.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.telegraphs.clear();
    this.loot.clear();
    this.floatingEvents = [];

    const obstacles: ObstacleData[] = [
      {
        id: 'fountain_center',
        x: 0,
        z: 0,
        radius: 2.35,
        kind: 'fountain_basin',
        scale: 1,
      },
      { id: 'brazier_nw', x: -4.4, z: -4.4, radius: 0.75, kind: 'brazier', scale: 1 },
      { id: 'brazier_ne', x: 4.4, z: -4.4, radius: 0.75, kind: 'brazier', scale: 1 },
      { id: 'brazier_sw', x: -4.4, z: 4.4, radius: 0.75, kind: 'brazier', scale: 1 },
      { id: 'brazier_se', x: 4.4, z: 4.4, radius: 0.75, kind: 'brazier', scale: 1 },
    ];

    const fountainTile: TileData = {
      id: 'tile_0_0',
      gridX: 0,
      gridZ: 0,
      biome: 'fountain',
      name: 'The Sanctum Fountain',
      strategicTag: 'Central Extraction Hub & Upgrade Shrine',
      exits: ['N', 'E', 'S', 'W'],
      rotation: 0,
      obstacles,
      chestId: 'chest_0_0',
      chestX: 0,
      chestZ: -7.2,
      chestOpened: false,
      corrupted: false,
      discoveredBy: null,
      placedAt: Date.now(),
    };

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
      ready: isBot || (this.phase !== 'lobby' && this.phase !== 'countdown'),
      connected: true,
      isBot,
      slotIndex,
      x: spawnX,
      z: spawnZ,
      vx: 0,
      vz: 0,
      aimAngle: Math.atan2(-spawnX, -spawnZ),
      animState: 'idle',
      hp: meta.maxHp,
      maxHp: meta.maxHp,
      armorStacks: 0,
      level: 1,
      xp: 0,
      xpToNext: 90,
      gold: 30,
      bankedScore: 0,
      moveSpeed: meta.moveSpeed,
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
        aimWorldZ: -4,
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

    // Pick a hero not yet in the party if possible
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

    this.checkLobbyCountdown();
    this.broadcastSnapshot();
  }

  public removeBots(): void {
    this.autoFillBotsOnLaunch = false;
    for (const [id, p] of this.players.entries()) {
      if (p.state.isBot) {
        this.players.delete(id);
      }
    }
    this.checkLobbyCountdown();
    this.broadcastSnapshot();
  }

  public removePlayer(socketId: string): void {
    this.players.delete(socketId);
    const hasHumans = Array.from(this.players.values()).some((p) => !p.state.isBot);
    if (!hasHumans) {
      this.players.clear();
      this.resetToLobby();
    } else {
      this.checkLobbyCountdown();
    }
    this.broadcastSnapshot();
  }

  public hasHumanPlayers(): boolean {
    return Array.from(this.players.values()).some((p) => !p.state.isBot);
  }

  public resetToLobby(): void {
    this.phase = 'lobby';
    this.countdownSeconds = 0;
    this.matchElapsedSeconds = 0;
    this.fountainChestCooldown = 0;
    this.autoFillBotsOnLaunch = true;
    this.miniboss = {
      spawned: false,
      defeated: false,
      bossId: null,
      name: 'Grommak the Ironhide Ogre',
      title: 'Warlord of the Sunken Frontier',
      hp: 0,
      maxHp: 1100,
      x: 0,
      z: 0,
    };
    this.zeppelin = {
      arrived: false,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: 120,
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
      if (p.state.name.startsWith('Hero ') || HERO_ORDER.some((h) => p.state.name === HERO_ROSTER[h].name)) {
        p.state.name = HERO_ROSTER[payload.heroClass].name;
      }
      this.recalculatePlayerStats(p.state, true);
    }

    if (typeof payload.ready === 'boolean') {
      p.state.ready = payload.ready;
    }

    this.checkLobbyCountdown();
    this.broadcastSnapshot();
  }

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
    if (!p || p.state.respawnTimer > 0 || p.state.extracted) return;
    if (this.phase === 'lobby' || this.phase === 'countdown' || this.phase === 'gameover') return;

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

  public handleOpenChest(socketId: string): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted) return;
    if (p.state.pendingDraft) return;

    let targetTile: TileData | null = null;
    let bestDist = Infinity;

    for (const tile of this.tiles.values()) {
      if (!tile.chestId || tile.chestOpened) continue;
      const worldChestX = tile.gridX * TILE_WORLD_SIZE + tile.chestX;
      const worldChestZ = tile.gridZ * TILE_WORLD_SIZE + tile.chestZ;
      const dist = Math.hypot(p.state.x - worldChestX, p.state.z - worldChestZ);
      if (dist <= 4.5 && dist < bestDist) {
        bestDist = dist;
        targetTile = tile;
      }
    }

    if (!targetTile) return;

    targetTile.chestOpened = true;
    if (targetTile.biome === 'fountain') {
      this.fountainChestCooldown = 3.5;
    }

    const cx = targetTile.gridX * TILE_WORLD_SIZE + targetTile.chestX;
    const cz = targetTile.gridZ * TILE_WORLD_SIZE + targetTile.chestZ;

    // Enforce Hard Map Cap (MAX_MAP_TILES = 14)
    if (this.tiles.size >= MAX_MAP_TILES || this.computeOpenExits().length === 0) {
      p.state.gold += 60;
      this.grantXp(p.state, 90);
      this.giveCardToPlayer(p.state);
      this.pushFloatingEvent(
        cx,
        cz,
        `Map Cap (${MAX_MAP_TILES}) Relic Cache: +60 Gold & +90 XP!`,
        '#fde047',
        'loot'
      );
      this.recomputeScore(p.state);
      this.broadcastSnapshot();
      return;
    }

    // 2-Tile Strategic Draft!
    const draft = TileGenerator.createStrategicDraft(p.state.id);
    p.state.pendingDraft = draft;
    p.state.gold += 20;
    this.grantXp(p.state, 35);
    this.giveCardToPlayer(p.state);

    this.pushFloatingEvent(
      cx,
      cz,
      `Waystone Opened! Choose 1 of 2 Strategic Tiles!`,
      '#fbbf24',
      'loot'
    );
    this.recomputeScore(p.state);
    this.broadcastSnapshot();
  }

  public handleSelectDraftOption(socketId: string, payload: SelectDraftOptionPayload): void {
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    if (payload.optionIndex === 0 || payload.optionIndex === 1) {
      p.state.pendingDraft.selectedIndex = payload.optionIndex;
      this.broadcastSnapshot();
    }
  }

  public handleRotateDraft(socketId: string): void {
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    p.state.pendingDraft.rotation = (p.state.pendingDraft.rotation + 1) % 4;
    this.broadcastSnapshot();
  }

  public handlePlaceTile(socketId: string, payload: PlaceTilePayload): void {
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    if (this.tiles.size >= MAX_MAP_TILES) {
      p.state.pendingDraft = null;
      this.broadcastSnapshot();
      return;
    }

    const { gridX, gridZ, rotation } = payload;
    const key = this.tileKey(gridX, gridZ);
    if (this.tiles.has(key)) return;

    const openSlots = this.computeOpenExits();
    const matchingSlot = openSlots.find((s) => s.gridX === gridX && s.gridZ === gridZ);
    if (!matchingSlot) return;

    const chosenOption =
      p.state.pendingDraft.options[p.state.pendingDraft.selectedIndex] ||
      p.state.pendingDraft.options[0];

    const { tile, spawners } = TileGenerator.buildTileFromDraftOption(
      chosenOption,
      gridX,
      gridZ,
      rotation,
      matchingSlot.requiredExits,
      p.state.name
    );

    this.tiles.set(key, tile);
    for (const sp of spawners) {
      this.spawners.set(sp.id, {
        ...sp,
        spawnTimer: 1.1,
      });
    }

    p.state.pendingDraft = null;
    p.state.score.tilesExplored += 1;
    p.state.gold += chosenOption.bonusGoldCache;
    this.grantXp(p.state, 45);
    this.recomputeScore(p.state);

    const wx = gridX * TILE_WORLD_SIZE;
    const wz = gridZ * TILE_WORLD_SIZE;
    this.pushFloatingEvent(
      wx,
      wz,
      `${tile.name} Placed! (+${chosenOption.bonusGoldCache}g)`,
      '#4ade80',
      'level'
    );

    this.setBanner(
      `${tile.name} Placed (${this.tiles.size}/${MAX_MAP_TILES} Tiles)!`,
      `${p.state.name} drafted [${tile.strategicTag}] at (${gridX}, ${gridZ}).`,
      'emerald'
    );

    // Pacing triggers: Miniboss at 4 frontier tiles (or Minute 7), Reverse-Dungeon Zeppelin at 8 tiles (or Minute 10)
    const frontierTilesCount = this.tiles.size - 1;
    if (!this.miniboss.spawned && frontierTilesCount >= 4) {
      this.spawnMiniboss(wx, wz);
    } else if (this.miniboss.spawned && !this.zeppelin.arrived && frontierTilesCount >= 8) {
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

    // Check if another talent tier is queued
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
    if (!p || p.state.respawnTimer > 0 || p.state.extracted) return;

    const idx = p.state.cards.findIndex((c) => c.id === payload.cardId);
    if (idx === -1) return;

    const [card] = p.state.cards.splice(idx, 1);
    p.state.score.sabotagePlays += 1;

    // Talent synergies on Gotcha card cast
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
      p.state.score.sabotagePlays += 1; // double sabotage credit
      for (const other of this.players.values()) {
        if (other.state.id !== p.state.id) {
          other.state.activeBuffs.chilled = 3.5;
        }
      }
    }

    if (card.kind === 'ambush') {
      const rivals = Array.from(this.players.values()).filter(
        (other) =>
          other.state.id !== p.state.id &&
          other.state.respawnTimer <= 0 &&
          !other.state.extracted
      );
      let targetX = p.state.x + Math.sin(p.state.aimAngle) * 7;
      let targetZ = p.state.z + Math.cos(p.state.aimAngle) * 7;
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
        const sx = targetX + Math.cos(ang) * 2.4;
        const sz = targetZ + Math.sin(ang) * 2.4;
        this.spawnEnemy('goblin', sx, sz);
      }

      this.setBanner(
        `GOTCHA! ${p.state.name} played AMBUSH!`,
        `A pack of frenzied Goblins springs from the shadows around ${targetLabel}! (+120 Sabotage Score)`,
        'crimson'
      );
    } else if (card.kind === 'barricade') {
      const gridX = Math.round(p.state.x / TILE_WORLD_SIZE);
      const gridZ = Math.round(p.state.z / TILE_WORLD_SIZE);
      const tile = this.tiles.get(this.tileKey(gridX, gridZ));
      if (tile) {
        const bx = p.state.x - Math.sin(p.state.aimAngle) * 1.8 - gridX * TILE_WORLD_SIZE;
        const bz = p.state.z - Math.cos(p.state.aimAngle) * 1.8 - gridZ * TILE_WORLD_SIZE;
        tile.obstacles.push({
          id: this.nextId('barricade'),
          x: bx,
          z: bz,
          radius: 1.25,
          kind: 'barricade',
          scale: 1,
          expiresAt: Date.now() + 18000,
        });
      }
      this.pushFloatingEvent(p.state.x, p.state.z, 'Barricade Erected (18s)!', '#f59e0b', 'card');
    } else if (card.kind === 'second_wind') {
      const heal = Math.round(p.state.maxHp * 0.65);
      p.state.hp = Math.min(p.state.maxHp, p.state.hp + heal);
      p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 5);
      this.pushFloatingEvent(p.state.x, p.state.z, `+${heal} HP Second Wind!`, '#4ade80', 'heal');
    } else if (card.kind === 'greed') {
      let stolen = 0;
      for (const other of this.players.values()) {
        if (other.state.id !== p.state.id && other.state.gold > 0) {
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
      this.spawnVisualEffect(p.state.id, 'frost_nova', p.state.x, p.state.z, 0, 7.5, '#c084fc');
      for (const enemy of this.enemies.values()) {
        const dist = Math.hypot(enemy.x - p.state.x, enemy.z - p.state.z);
        if (dist <= 8.5) {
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
    if (!p) return;

    const distToFountain = Math.hypot(p.state.x, p.state.z);
    if (distToFountain > 7.5) return;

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
    if (this.phase === 'lobby' || this.phase === 'countdown') return;
    if (kind === 'miniboss' && !this.miniboss.spawned) {
      const tilesList = Array.from(this.tiles.values());
      const lastTile = tilesList[tilesList.length - 1];
      this.spawnMiniboss(lastTile.gridX * TILE_WORLD_SIZE, lastTile.gridZ * TILE_WORLD_SIZE);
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

    state.moveSpeed = Number((meta.moveSpeed + state.upgrades.speedTier * 0.75).toFixed(2));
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

      // Queue Non-Pausing Talent Choice at Levels 2, 4, and 6!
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
    if (this.floatingEvents.length > 18) {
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

  private checkLobbyCountdown(): void {
    if (this.phase !== 'lobby' && this.phase !== 'countdown') return;

    const allPlayers = Array.from(this.players.values());
    const humans = allPlayers.filter((p) => !p.state.isBot);

    if (humans.length > 0 && allPlayers.every((p) => p.state.ready)) {
      if (this.phase === 'lobby') {
        // Smart Bot Fill: automatically fill empty slots up to 4 heroes unless user explicitly cleared bots
        if (this.autoFillBotsOnLaunch) {
          while (this.players.size < 4) {
            this.addBot();
          }
        }
        this.phase = 'countdown';
        this.countdownSeconds = 3.0;
      }
    } else if (this.phase === 'countdown') {
      this.phase = 'lobby';
      this.countdownSeconds = 0;
    }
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
    }

    this.setBanner(
      'The Sanctum Gates Open!',
      `Open Waystone Chests [F] to draft 1 of 2 Strategic Tiles (Max ${MAX_MAP_TILES} Tiles). At Minute 10, the Zeppelin descends over the Central Fountain!`,
      'gold'
    );
  }

  private spawnMiniboss(wx: number, wz: number): void {
    if (this.miniboss.spawned) return;
    const bossId = this.nextId('boss');
    const maxHp = 1100;

    const boss: InternalEnemy = {
      id: bossId,
      kind: 'miniboss_ogre',
      name: 'Grommak the Ironhide Ogre',
      x: wx,
      z: wz,
      aimAngle: 0,
      hp: maxHp,
      maxHp,
      scale: 1.75,
      state: 'chase',
      isBoss: true,
      channeling: false,
      stunTimer: 0,
      burnTimer: 0,
      burnOwnerId: null,
      chillTimer: 0,
      slowTimer: 0,
      attackCooldown: 1.5,
      moveSpeed: 4.9,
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

  /**
   * Reverse-Dungeon Extraction:
   * At Minute 10 (or when triggered), the Zeppelin descends directly over the Central Fountain (0, 0).
   * Outer tiles collapse with Abyssal Hazard Fog and surge with elite mobs to drive players back to center!
   */
  private triggerZeppelinArrival(): void {
    if (this.zeppelin.arrived) return;

    this.zeppelin = {
      arrived: true,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: 120, // 2-minute King-of-the-Hill extraction countdown
      corruptedRingRadius: 2,
      extractedPlayerIds: [],
    };
    this.phase = 'extraction';

    this.updateOuterTileCorruption();

    this.setBanner(
      'REVERSE-DUNGEON EXTRACTION: ZEPPELIN AT CENTRAL FOUNTAIN!',
      'Outer tiles are collapsing in Abyssal Fog! Fight back through your dungeon maze to the Central Fountain (0, 0)! 1st Aboard: +1,500 pts!',
      'cyan'
    );
  }

  private updateOuterTileCorruption(): void {
    if (!this.zeppelin.arrived) return;
    // At 120..60s remaining, tiles with Manhattan distance >= 2 are corrupted; below 60s, all outer tiles (>= 1) are corrupted!
    const threshold = this.zeppelin.countdownSeconds <= 60 ? 1 : 2;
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

  private update(dt: number): void {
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

    // Time-based milestones (Minute 7 Miniboss, Minute 10 Central Fountain Zeppelin)
    if (!this.miniboss.spawned && this.matchElapsedSeconds >= 420) {
      const tilesList = Array.from(this.tiles.values());
      const last = tilesList[tilesList.length - 1];
      this.spawnMiniboss(last.gridX * TILE_WORLD_SIZE, last.gridZ * TILE_WORLD_SIZE);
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

    // Expire temporary obstacles (Barricade, Glacial Pillar, Flame Wall, Iron Banner)
    const now = Date.now();
    for (const tile of this.tiles.values()) {
      tile.obstacles = tile.obstacles.filter((obs) => !obs.expiresAt || obs.expiresAt > now);
    }

    // Update Reverse-Dungeon Zeppelin Extraction Countdown & Outer Tile Collapse
    if (this.zeppelin.arrived) {
      this.zeppelin.countdownSeconds = Math.max(0, this.zeppelin.countdownSeconds - dt);
      this.updateOuterTileCorruption();

      // Hazard Fog damage tick on corrupted outer tiles
      this.hazardTickTimer -= dt;
      if (this.hazardTickTimer <= 0) {
        this.hazardTickTimer = 1.2;
        for (const p of this.players.values()) {
          if (p.state.extracted || p.state.respawnTimer > 0) continue;
          const gx = Math.round(p.state.x / TILE_WORLD_SIZE);
          const gz = Math.round(p.state.z / TILE_WORLD_SIZE);
          const curTile = this.tiles.get(this.tileKey(gx, gz));
          if (curTile && curTile.corrupted) {
            this.damagePlayer(p.state, 9);
            this.pushFloatingEvent(
              p.state.x,
              p.state.z,
              'Abyssal Fog Hazard! Retreat to Fountain!',
              '#c084fc',
              'damage'
            );
          }
        }
      }

      // Check players entering the Central Fountain Zeppelin Boarding Zone (radius 4.35 around 0,0)
      for (const p of this.players.values()) {
        if (p.state.extracted || p.state.respawnTimer > 0) continue;
        const dist = Math.hypot(
          p.state.x - this.zeppelin.worldX,
          p.state.z - this.zeppelin.worldZ
        );
        // Require a brief contest/approach to the glowing boarding ring around the Fountain
        if (dist <= 4.35) {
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

    // Update Authoritative Ground Telegraphs (Meteor Call, Blizzard, Iron Banner, Flame Wall, Boss Smash)
    this.updateGroundTelegraphs(dt);

    // Update Players & Bots
    for (const p of this.players.values()) {
      this.updatePlayerLifecycle(p, dt);
    }

    // Player-to-player soft separation
    const playerList = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted
    );
    for (let i = 0; i < playerList.length; i++) {
      for (let j = i + 1; j < playerList.length; j++) {
        const a = playerList[i].state;
        const b = playerList[j].state;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        const minSep = 1.05;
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

  private updateGroundTelegraphs(dt: number): void {
    for (const [id, tg] of this.telegraphs.entries()) {
      tg.ttl -= dt;
      tg.tickTimer -= dt;

      const owner = this.players.get(tg.ownerId)?.state;

      if (tg.kind === 'meteor') {
        // Delayed Meteor Call detonates when ttl hits 0
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          this.spawnVisualEffect(
            tg.ownerId,
            'cinder_nova',
            tg.x,
            tg.z,
            0,
            tg.radius,
            '#ef4444'
          );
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
            if (p.state.respawnTimer > 0 || p.state.extracted) continue;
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
          // Slow rival heroes inside Blizzard!
          for (const other of this.players.values()) {
            if (other.state.id !== owner.id && Math.hypot(other.state.x - tg.x, other.state.z - tg.z) <= tg.radius) {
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

    // Cooldown reduction from MirellaLv6 talent or Haste buff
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

    // Passive 1: Thane Garrik — "Overconfident Resilience" (enemies within 6m, up to 5x stacks)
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

    // Fountain Respawn Timer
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

    // Fast Out-Of-Combat HP Regeneration (Garrik Trophy Inversion: +14 HP/s)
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

  private createCombatContext(): CombatContext {
    return {
      enemies: this.enemies.values(),
      spawners: this.spawners.values(),
      otherPlayers: Array.from(this.players.values()).map((pl) => pl.state),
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

    // Auto-pick talent if bot has a pending talent
    if (s.pendingTalentLevel) {
      this.handlePickTalent(s.id, { branch: Math.random() < 0.5 ? 'A' : 'B' });
    }

    // Auto-place tile if bot opened a chest and has a pending draft
    if (s.pendingDraft) {
      const openSlots = this.computeOpenExits();
      if (openSlots.length > 0) {
        const slot = openSlots[Math.floor(Math.random() * openSlots.length)];
        this.handlePlaceTile(s.id, {
          gridX: slot.gridX,
          gridZ: slot.gridZ,
          rotation: 0,
        });
      }
    }

    // 1. Reverse-Dungeon Extraction: When Zeppelin descends over Central Fountain (0, 0), race back to (0, 0)!
    if (this.zeppelin.arrived) {
      const ang = Math.atan2(this.zeppelin.worldX - s.x, this.zeppelin.worldZ - s.z);
      p.botTargetAngle = ang;
    } else {
      // 2. Fight nearby enemies or Miniboss
      let nearestEnemy: InternalEnemy | null = null;
      let bestDist = 12.0;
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
        p.input.abilityQ = s.cooldowns.q <= 0 && bestDist < 7.0;
        p.input.abilityE = s.cooldowns.e <= 0 && bestDist < 6.0;
        p.input.abilityR = s.level >= 5 && s.cooldowns.r <= 0 && bestDist < 6.5;

        const desiredDist = s.heroClass === 'garrik' ? 1.8 : 6.2;
        if (bestDist > desiredDist) {
          p.botTargetAngle = ang;
        } else if (bestDist < desiredDist - 1.2) {
          p.botTargetAngle = ang + Math.PI;
        }
      } else {
        p.input.primaryAttack = false;
        p.input.abilityQ = false;
        p.input.abilityE = false;
        p.input.abilityR = false;
        if (p.botMoveTimer <= 0) {
          p.botMoveTimer = 1.6 + Math.random() * 1.5;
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
    if (!this.isPointWalkable(s.x + mx * 1.3, s.z + mz * 1.3)) {
      p.botTargetAngle += Math.PI * 0.55;
    }

    p.input.moveX = Math.sin(p.botTargetAngle);
    p.input.moveZ = Math.cos(p.botTargetAngle);
    if (!p.input.primaryAttack) {
      p.input.aimAngle = p.botTargetAngle;
    }
  }

  private updatePlayerMovement(p: InternalPlayer, dt: number): void {
    const s = p.state;
    let { moveX, moveZ } = p.input;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    let speedMult = s.activeBuffs.speed > 0 ? 1.35 : 1.0;
    if (s.activeBuffs.chilled > 0) speedMult *= 0.68;

    // Passive 3: Lyra — Windrunner's Stride (+20% move speed when kiting away from nearby enemies)
    if (s.heroClass === 'lyra' && len > 0.1) {
      for (const en of this.enemies.values()) {
        const dx = s.x - en.x;
        const dz = s.z - en.z;
        const d = Math.hypot(dx, dz);
        if (d < 6.5 && d > 0.1) {
          const movingAwayDot = (dx / d) * moveX + (dz / d) * moveZ;
          if (movingAwayDot > 0.25) {
            speedMult = Math.max(speedMult, 1.24);
            break;
          }
        }
      }
    }

    const speed = s.moveSpeed * speedMult;
    const vx = moveX * speed;
    const vz = moveZ * speed;

    const targetX = s.x + vx * dt;
    const targetZ = s.z + vz * dt;

    if (this.isPointWalkable(targetX, s.z)) {
      s.x = targetX;
      s.vx = vx;
    } else {
      s.vx = 0;
    }

    if (this.isPointWalkable(s.x, targetZ)) {
      s.z = targetZ;
      s.vz = vz;
    } else {
      s.vz = 0;
    }

    s.aimAngle = p.input.aimAngle;
    if (p.input.primaryAttack || s.cooldowns.lmb > 0.25) {
      s.animState = 'attack';
    } else if (len > 0.08) {
      s.animState = 'run';
    } else {
      s.animState = 'idle';
    }
  }

  private getClampedTargetCoords(
    player: PlayerState,
    aimWorldX: number,
    aimWorldZ: number,
    maxRange: number
  ): [number, number] {
    const dx = aimWorldX - player.x;
    const dz = aimWorldZ - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.01) {
      return [
        player.x + Math.sin(player.aimAngle) * Math.min(4, maxRange),
        player.z + Math.cos(player.aimAngle) * Math.min(4, maxRange),
      ];
    }
    const clamped = Math.min(dist, maxRange);
    return [player.x + (dx / dist) * clamped, player.z + (dz / dist) * clamped];
  }

  private updatePlayerCombat(p: InternalPlayer): void {
    const s = p.state;
    const heroMeta = HERO_ROSTER[s.heroClass] || HERO_ROSTER.garrik;
    let dmgMult = s.activeBuffs.damage > 0 ? 1.38 : 1.0;
    if (p.nextShotEmpowered) {
      dmgMult *= 1.35;
    }
    const baseDmg = Math.round(s.attackDamage * dmgMult);

    // 1. PRIMARY ATTACK (LMB)
    if (p.input.primaryAttack && s.cooldowns.lmb <= 0) {
      s.cooldowns.lmb = heroMeta.abilities.lmb.cooldown;
      p.nextShotEmpowered = false;

      if (s.heroClass === 'garrik') {
        // Sundering Cleave
        const slashX = s.x + Math.sin(s.aimAngle) * 1.4;
        const slashZ = s.z + Math.cos(s.aimAngle) * 1.4;
        const radius = s.chosenTalents.includes('garrik_6a') ? 3.2 : 2.6;
        this.spawnVisualEffect(
          s.id,
          'cleave_slash',
          slashX,
          slashZ,
          s.aimAngle,
          radius,
          '#f59e0b'
        );
        this.applyMeleeArcDamage(s, 3.45, Math.PI * 0.72, baseDmg, 0, 0.8);
      } else if (s.heroClass === 'vaelen') {
        // Firebolt (Applies Cinderbrand Burn)
        const speed = 18.5;
        const projId = this.nextId('proj');
        this.projectiles.set(projId, {
          id: projId,
          ownerId: s.id,
          kind: 'fireball',
          x: s.x + Math.sin(s.aimAngle) * 0.9,
          z: s.z + Math.cos(s.aimAngle) * 0.9,
          vx: Math.sin(s.aimAngle) * speed,
          vz: Math.cos(s.aimAngle) * speed,
          aimAngle: s.aimAngle,
          radius: 0.38,
          ttl: 1.2,
          maxTtl: 1.2,
          color: '#f97316',
          damage: baseDmg,
          isEnemy: false,
          aoeRadius: 2.1,
          stunDuration: 0,
          knockback: 0.6,
          pierceLeft: 1,
          appliesBurn: true,
          appliesChill: false,
          bossMultiplier: 1.0,
          hitIds: new Set(),
        });
      } else if (s.heroClass === 'lyra') {
        // Piercing Volley
        const speed = s.chosenTalents.includes('lyra_6a') ? 26.5 : 22.5;
        const projId = this.nextId('proj');
        this.projectiles.set(projId, {
          id: projId,
          ownerId: s.id,
          kind: 'arrow',
          x: s.x + Math.sin(s.aimAngle) * 0.85,
          z: s.z + Math.cos(s.aimAngle) * 0.85,
          vx: Math.sin(s.aimAngle) * speed,
          vz: Math.cos(s.aimAngle) * speed,
          aimAngle: s.aimAngle,
          radius: 0.35,
          ttl: 1.15,
          maxTtl: 1.15,
          color: '#a3e635',
          damage: baseDmg,
          isEnemy: false,
          aoeRadius: 0,
          stunDuration: 0,
          knockback: 0.35,
          pierceLeft: 3,
          appliesBurn: false,
          appliesChill: false,
          bossMultiplier: s.chosenTalents.includes('lyra_2a') ? 1.35 : 1.0,
          hitIds: new Set(),
        });
      } else {
        // Mirella — Ice Shard (Applies Permafrost Chill)
        const speed = 20.0;
        const projId = this.nextId('proj');
        this.projectiles.set(projId, {
          id: projId,
          ownerId: s.id,
          kind: 'ice_shard',
          x: s.x + Math.sin(s.aimAngle) * 0.85,
          z: s.z + Math.cos(s.aimAngle) * 0.85,
          vx: Math.sin(s.aimAngle) * speed,
          vz: Math.cos(s.aimAngle) * speed,
          aimAngle: s.aimAngle,
          radius: 0.38,
          ttl: 1.2,
          maxTtl: 1.2,
          color: '#38bdf8',
          damage: baseDmg,
          isEnemy: false,
          aoeRadius: 1.8,
          stunDuration: 0,
          knockback: 0.3,
          pierceLeft: 1,
          appliesBurn: false,
          appliesChill: true,
          bossMultiplier: 1.0,
          hitIds: new Set(),
        });
      }
    }

    // 2. ABILITY Q (Q or RMB)
    if (p.input.abilityQ && s.cooldowns.q <= 0) {
      let qCd = heroMeta.abilities.q.cooldown;
      if (s.heroClass === 'garrik' && s.chosenTalents.includes('garrik_2b')) qCd -= 1.2;
      s.cooldowns.q = qCd;

      if (s.heroClass === 'garrik') {
        // Shield Charge (Dashes forward, knocks back & stuns; bonus wall-slam damage)
        for (let step = 1; step <= 6; step++) {
          const nx = s.x + Math.sin(s.aimAngle) * 0.72;
          const nz = s.z + Math.cos(s.aimAngle) * 0.72;
          if (this.isPointWalkable(nx, nz)) {
            s.x = nx;
            s.z = nz;
          }
        }
        const bashX = s.x + Math.sin(s.aimAngle) * 1.2;
        const bashZ = s.z + Math.cos(s.aimAngle) * 1.2;
        this.spawnVisualEffect(s.id, 'shield_bash', bashX, bashZ, s.aimAngle, 3.1, '#ef4444');
        this.applyMeleeArcDamage(s, 3.6, Math.PI * 0.85, Math.round(baseDmg * 1.3), 2.0, 2.8);
        this.pushFloatingEvent(s.x, s.z, 'Shield Charge!', '#f87171', 'crit');
      } else if (s.heroClass === 'vaelen') {
        // Cinder Nova (Ground targeted AoE at cursor — melts Spawners!)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 9.0);
        this.spawnVisualEffect(s.id, 'cinder_nova', tx, tz, 0, 3.4, '#f97316');
        const novaDmg = Math.round(baseDmg * 1.35);
        const spawnerMult = s.chosenTalents.includes('vaelen_2a') ? 2.25 : 1.75;

        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - tx, en.z - tz) <= 3.5) {
            en.burnTimer = 4.5;
            en.burning = true;
            en.burnOwnerId = s.id;
            this.damageEnemy(en, novaDmg, s);
          }
        }
        for (const sp of this.spawners.values()) {
          if (Math.hypot(sp.x - tx, sp.z - tz) <= 3.7) {
            this.damageSpawner(sp, Math.round(novaDmg * spawnerMult), s);
          }
        }
        this.pushFloatingEvent(tx, tz, 'Cinder Nova!', '#fb923c', 'crit');
      } else if (s.heroClass === 'lyra') {
        // Briar Snare Trap (Ground targeted root/stun trap)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 8.5);
        const radius = s.chosenTalents.includes('lyra_2b') ? 3.8 : 3.2;
        this.spawnVisualEffect(s.id, 'caltrop_trap', tx, tz, 0, radius, '#4ade80');
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - tx, en.z - tz) <= radius) {
            this.damageEnemy(en, Math.round(baseDmg * 1.2), s);
            en.state = 'stunned';
            en.stunTimer = 2.2;
          }
        }
        for (const other of this.players.values()) {
          if (other.state.id !== s.id && Math.hypot(other.state.x - tx, other.state.z - tz) <= radius) {
            other.state.activeBuffs.chilled = 2.4;
            s.score.sabotagePlays += 1;
          }
        }
        if (s.chosenTalents.includes('lyra_2b')) {
          s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 3.0);
        }
        this.pushFloatingEvent(tx, tz, 'Briar Snare!', '#4ade80', 'crit');
      } else {
        // Mirella — Frost Ring (Self-ring AoE Freeze)
        const ringDmg = Math.round(
          baseDmg * (s.chosenTalents.includes('mirella_6a') ? 1.65 : 1.25)
        );
        this.spawnVisualEffect(s.id, 'frost_nova', s.x, s.z, 0, 4.2, '#38bdf8');
        let frozeCount = 0;
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - s.x, en.z - s.z) <= 4.3) {
            en.chillTimer = 4.0;
            en.chilled = true;
            en.state = 'stunned';
            en.stunTimer = 2.0;
            frozeCount++;
            this.damageEnemy(en, ringDmg, s);
          }
        }
        if (frozeCount > 0 && s.chosenTalents.includes('mirella_4a')) {
          s.hp = Math.min(s.maxHp, s.hp + 25);
          this.grantXp(s, 20);
        }
        this.pushFloatingEvent(s.x, s.z, 'Frost Ring!', '#38bdf8', 'crit');
      }
    }

    // 3. ABILITY E (E or Shift)
    if (p.input.abilityE && s.cooldowns.e <= 0) {
      let eCd = heroMeta.abilities.e.cooldown;
      if (s.heroClass === 'lyra' && s.chosenTalents.includes('lyra_4b')) eCd -= 1.3;
      s.cooldowns.e = eCd;

      if (s.heroClass === 'garrik') {
        // Iron Banner (Plants War Banner zone for 8s)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 5.5);
        this.placeTemporaryObstacle(tx, tz, 'iron_banner', 0.85, 8000);
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: s.id,
          kind: 'iron_banner',
          x: tx,
          z: tz,
          radius: 3.8,
          ttl: 8.0,
          maxTtl: 8.0,
          color: '#f59e0b',
          tickTimer: 0.1,
          triggered: false,
        });
        this.pushFloatingEvent(tx, tz, 'Iron Banner Planted!', '#fbbf24', 'card');
      } else if (s.heroClass === 'vaelen') {
        // Flame Wall (Blocks & burns choke point for 6s)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 8.5);
        this.placeTemporaryObstacle(tx, tz, 'flame_wall', 1.35, 6000);
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: s.id,
          kind: 'flame_wall',
          x: tx,
          z: tz,
          radius: 2.7,
          ttl: 6.0,
          maxTtl: 6.0,
          color: '#f97316',
          tickTimer: 0.2,
          triggered: false,
        });
        if (s.chosenTalents.includes('vaelen_2b')) {
          s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 4.0);
        }
        this.pushFloatingEvent(tx, tz, 'Flame Wall!', '#f97316', 'card');
      } else if (s.heroClass === 'lyra') {
        // Vault Dash (Acrobatic dash + empowers next shot)
        const oldX = s.x;
        const oldZ = s.z;
        for (let step = 1; step <= 7; step++) {
          const nx = s.x + Math.sin(s.aimAngle) * 0.68;
          const nz = s.z + Math.cos(s.aimAngle) * 0.68;
          if (this.isPointWalkable(nx, nz)) {
            s.x = nx;
            s.z = nz;
          }
        }
        s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 2.8);
        p.nextShotEmpowered = true;
        if (s.chosenTalents.includes('lyra_4b')) {
          this.spawnVisualEffect(s.id, 'caltrop_trap', oldX, oldZ, 0, 2.6, '#4ade80');
        }
        this.pushFloatingEvent(s.x, s.z, 'Vault Dash!', '#4ade80', 'crit');
      } else {
        // Mirella — Glacial Pillar (Solid ice spire obstacle at cursor)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 8.5);
        const durationMs = s.chosenTalents.includes('mirella_2b') ? 12000 : 8000;
        this.placeTemporaryObstacle(tx, tz, 'glacial_pillar', 1.35, durationMs);
        this.spawnVisualEffect(s.id, 'frost_nova', tx, tz, 0, 2.8, '#7dd3fc');
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - tx, en.z - tz) <= 3.0) {
            en.chillTimer = 4.0;
            en.chilled = true;
            if (s.chosenTalents.includes('mirella_2b')) {
              this.damageEnemy(en, Math.round(baseDmg * 1.15), s);
            }
          }
        }
        this.pushFloatingEvent(tx, tz, 'Glacial Pillar!', '#7dd3fc', 'card');
      }
    }

    // 4. ULTIMATE ABILITY R (Unlocked at Level 5!)
    if (p.input.abilityR && s.level >= 5 && s.cooldowns.r <= 0) {
      s.cooldowns.r = heroMeta.abilities.r.cooldown;

      if (s.heroClass === 'garrik') {
        // Earthquake Slam (Massive AoE Stun around Garrik)
        const radius = s.chosenTalents.includes('garrik_6b') ? 7.6 : 6.2;
        this.spawnVisualEffect(s.id, 'earthquake_slam', s.x, s.z, 0, radius, '#ef4444');
        const ultDmg = Math.round(115 + baseDmg * 1.45);
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - s.x, en.z - s.z) <= radius) {
            en.state = 'stunned';
            en.stunTimer = 2.6;
            this.damageEnemy(en, ultDmg, s);
          }
        }
        for (const sp of this.spawners.values()) {
          if (Math.hypot(sp.x - s.x, sp.z - s.z) <= radius) {
            this.damageSpawner(sp, ultDmg, s);
          }
        }
        for (const other of this.players.values()) {
          if (other.state.id !== s.id && Math.hypot(other.state.x - s.x, other.state.z - s.z) <= radius) {
            other.state.activeBuffs.chilled = 2.6;
            s.score.sabotagePlays += 1;
          }
        }
        this.pushFloatingEvent(s.x, s.z, 'ULTIMATE: EARTHQUAKE SLAM!', '#ef4444', 'crit');
      } else if (s.heroClass === 'vaelen') {
        // Meteor Call (1.0s delayed ground telegraph at cursor -> cataclysmic impact)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 11.5);
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: s.id,
          kind: 'meteor',
          x: tx,
          z: tz,
          radius: 5.2,
          ttl: 1.0,
          maxTtl: 1.0,
          color: '#ef4444',
          tickTimer: 1.0,
          triggered: false,
        });
        this.pushFloatingEvent(tx, tz, 'ULTIMATE: METEOR CALL INCOMING!', '#f97316', 'crit');
      } else if (s.heroClass === 'lyra') {
        // Hunter's Mark (High-caliber boss-slaying deadeye bolt — 2.2x damage vs Miniboss & Elites)
        const speed = 30.0;
        const projId = this.nextId('proj');
        this.projectiles.set(projId, {
          id: projId,
          ownerId: s.id,
          kind: 'hunters_mark',
          x: s.x + Math.sin(s.aimAngle) * 0.9,
          z: s.z + Math.cos(s.aimAngle) * 0.9,
          vx: Math.sin(s.aimAngle) * speed,
          vz: Math.cos(s.aimAngle) * speed,
          aimAngle: s.aimAngle,
          radius: 0.65,
          ttl: 1.2,
          maxTtl: 1.2,
          color: '#fde047',
          damage: Math.round(115 + baseDmg * 1.4),
          isEnemy: false,
          aoeRadius: 0,
          stunDuration: 1.5,
          knockback: 1.2,
          pierceLeft: 4,
          appliesBurn: false,
          appliesChill: false,
          bossMultiplier: 2.2,
          hitIds: new Set(),
        });
        if (s.chosenTalents.includes('lyra_6b')) {
          s.cooldowns.e = 0;
        }
        this.pushFloatingEvent(s.x, s.z, 'ULTIMATE: HUNTER’S MARK!', '#fde047', 'crit');
      } else {
        // Mirella — Blizzard (6.0m freezing storm zone at cursor for 5.0s)
        const [tx, tz] = this.getClampedTargetCoords(s, p.input.aimWorldX, p.input.aimWorldZ, 10.5);
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: s.id,
          kind: 'blizzard',
          x: tx,
          z: tz,
          radius: 6.0,
          ttl: 5.0,
          maxTtl: 5.0,
          color: '#38bdf8',
          tickTimer: 0.1,
          triggered: false,
        });
        if (s.chosenTalents.includes('mirella_6b')) {
          s.activeBuffs.shield = Math.max(s.activeBuffs.shield, 5.0);
        }
        this.pushFloatingEvent(tx, tz, 'ULTIMATE: BLIZZARD TEMPEST!', '#38bdf8', 'crit');
      }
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

  private applyMeleeArcDamage(
    attacker: PlayerState,
    range: number,
    arcRadians: number,
    damage: number,
    stunDuration: number,
    knockback: number
  ): void {
    const dirX = Math.sin(attacker.aimAngle);
    const dirZ = Math.cos(attacker.aimAngle);
    const cosHalfArc = Math.cos(arcRadians / 2);

    for (const en of this.enemies.values()) {
      const dx = en.x - attacker.x;
      const dz = en.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.55 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.2) {
          let finalDmg = damage;
          let finalStun = stunDuration;

          if (knockback > 0) {
            const kx = en.x + (dx / dist) * knockback;
            const kz = en.z + (dz / dist) * knockback;
            if (this.isPointWalkable(kx, kz, 0.45)) {
              en.x = kx;
              en.z = kz;
            } else if (stunDuration > 0) {
              // Wall-slam bonus from Garrik's Shield Charge!
              finalDmg = Math.round(finalDmg * 1.45);
              finalStun += 0.7;
              this.pushFloatingEvent(en.x, en.z, 'WALL SLAM!', '#fde047', 'crit');
            }
          }

          this.damageEnemy(en, finalDmg, attacker);
          if (finalStun > 0) {
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, finalStun);
          }
        }
      }
    }

    const spawnerMult = attacker.chosenTalents.includes('garrik_2a') ? 1.35 : 1.0;
    for (const sp of this.spawners.values()) {
      const dx = sp.x - attacker.x;
      const dz = sp.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.9 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.5) {
          this.damageSpawner(sp, Math.round(damage * spawnerMult), attacker);
        }
      }
    }
  }

  private updateSpawners(dt: number): void {
    const maxEnemies = this.zeppelin.arrived ? 28 : 18;
    const interval = this.zeppelin.arrived ? 3.5 : 5.4;

    for (const sp of this.spawners.values()) {
      sp.spawnTimer -= dt;
      if (sp.spawnTimer <= 0) {
        sp.spawnTimer = interval + Math.random() * 1.3;
        if (this.enemies.size >= maxEnemies) continue;

        let kind: EnemyType = 'goblin';
        if (this.zeppelin.arrived && Math.random() < 0.45) {
          kind = 'orc'; // Elite surge during Reverse-Dungeon Extraction!
        } else if (sp.kind === 'crypt_mound') {
          kind = Math.random() < 0.7 ? 'skeleton' : 'orc';
        } else if (sp.kind === 'cult_portal') {
          kind = Math.random() < 0.65 ? 'cultist' : 'orc';
        } else {
          kind = Math.random() < 0.75 ? 'goblin' : 'orc';
        }

        const ang = Math.random() * Math.PI * 2;
        const sx = sp.x + Math.cos(ang) * 1.8;
        const sz = sp.z + Math.sin(ang) * 1.8;
        this.spawnEnemy(kind, sx, sz);
      }
    }
  }

  private spawnEnemy(kind: EnemyType, x: number, z: number): void {
    const id = this.nextId('mob');
    const configs: Record<
      EnemyType,
      { name: string; hp: number; speed: number; dmg: number; scale: number }
    > = {
      goblin: { name: 'Goblin Cutthroat', hp: 58, speed: 5.5, dmg: 11, scale: 0.95 },
      skeleton: { name: 'Risen Skeleton', hp: 75, speed: 4.8, dmg: 14, scale: 1.0 },
      cultist: { name: 'Abyssal Cultist', hp: 65, speed: 4.4, dmg: 15, scale: 1.0 },
      orc: { name: 'Ironjaw Orc', hp: 135, speed: 4.3, dmg: 20, scale: 1.25 },
      miniboss_ogre: {
        name: 'Grommak the Ironhide Ogre',
        hp: 1100,
        speed: 4.9,
        dmg: 28,
        scale: 1.75,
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

    const livingPlayers = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted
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

      if (livingPlayers.length === 0) continue;

      let target = livingPlayers[0].state;
      let bestDist = Math.hypot(target.x - en.x, target.z - en.z);
      for (let i = 1; i < livingPlayers.length; i++) {
        const candidate = livingPlayers[i].state;
        const d = Math.hypot(candidate.x - en.x, candidate.z - en.z);
        if (d < bestDist) {
          bestDist = d;
          target = candidate;
        }
      }

      en.aimAngle = Math.atan2(target.x - en.x, target.z - en.z);

      // Miniboss Channeled Ground Smash (1.8s channel — interruptible by Garrik's Earthquake Slam!)
      if (en.isBoss && bestDist <= 5.5 && en.attackCooldown <= 0) {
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
          radius: 4.0,
          ttl: 1.8,
          maxTtl: 1.8,
          color: '#dc2626',
          tickTimer: 1.8,
          triggered: false,
        });
        this.pushFloatingEvent(en.x, en.z, 'BOSS CHANNELING SMASH!', '#f87171', 'crit');
        continue;
      }

      if (en.kind === 'cultist' && bestDist <= 8.5 && bestDist >= 3.0) {
        if (en.attackCooldown <= 0) {
          en.attackCooldown = 2.1;
          const projId = this.nextId('eproj');
          const speed = 10.5;
          this.projectiles.set(projId, {
            id: projId,
            ownerId: en.id,
            kind: 'cult_bolt',
            x: en.x,
            z: en.z,
            vx: Math.sin(en.aimAngle) * speed,
            vz: Math.cos(en.aimAngle) * speed,
            aimAngle: en.aimAngle,
            radius: 0.32,
            ttl: 1.4,
            maxTtl: 1.4,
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
        const attackRange = en.isBoss ? 2.1 : 1.35;
        if (bestDist > attackRange) {
          let speedMult = 1.0;
          if (en.chilled) speedMult *= 0.65;
          if (en.slowed) speedMult *= 0.85; // 15% slow from The Unburdened Cleave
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
          if (p.state.respawnTimer > 0 || p.state.extracted) continue;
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
              const mult =
                en.isBoss || en.kind === 'orc' ? proj.bossMultiplier : 1.0;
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
            if (Math.hypot(sp.x - proj.x, sp.z - proj.z) <= proj.radius + 1.1) {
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
    // Passive 2: Vaelen — Cinderbrand (+20% damage to burning targets)
    if (enemy.burning) mult += 0.2;
    // Talent: Mirella — Shatterfrost (+35% damage to chilled targets)
    if (enemy.chilled && attacker.chosenTalents.includes('mirella_2a')) mult += 0.35;
    // Talent: Lyra — Giant Slayer (+35% vs Boss/Orcs)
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

      // Passive 3: Lyra — Windrunner's Stride (+25% move speed on kill)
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

      // Talent: Vaelen — Pyre Architect refunds 1.2s on Q
      if (attacker.chosenTalents.includes('vaelen_2a')) {
        attacker.cooldowns.q = Math.max(0, attacker.cooldowns.q - 1.2);
      }

      // Passive 2: Vaelen — Cinderbrand Death Explosion!
      if (wasBurning) {
        const expRadius = attacker.chosenTalents.includes('vaelen_4a') ? 3.4 : 2.5;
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
            ex + Math.cos(ang) * 1.6,
            ez + Math.sin(ang) * 1.6,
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
        this.spawnLoot('xp_orb', ex + 0.3, ez, 32);
        const goldExtra = attacker.chosenTalents.includes('garrik_4a') ? 20 : 15;
        const roll = Math.random();
        if (roll < 0.48) {
          this.spawnLoot('gold_pile', ex - 0.3, ez + 0.2, goldExtra);
        } else if (roll < 0.74) {
          this.spawnLoot('health_food', ex - 0.2, ez - 0.3, 38);
        } else if (roll < 0.93) {
          const buffs: LootType[] = ['power_speed', 'power_damage', 'power_shield'];
          const buff = buffs[Math.floor(Math.random() * buffs.length)];
          this.spawnLoot(buff, ex, ez + 0.3, 12);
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

      this.spawnLoot('gold_pile', spawner.x + 0.5, spawner.z, 30);
      this.spawnLoot('xp_orb', spawner.x - 0.5, spawner.z, 55);
      this.spawnLoot('health_food', spawner.x, spawner.z + 0.5, 45);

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
    if (player.respawnTimer > 0 || player.extracted) return;

    const internalPlayer = this.players.get(player.id);
    if (internalPlayer) {
      internalPlayer.secondsSinceDamage = 0;
    }

    // Trophy Inversion Paradox: Garrik has -15% base torso armor when alone,
    // compensated by +10% Armor per "Overconfident Resilience" stack (up to 5x = +35% net armor!)
    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    let reduction = meta.baseArmor + player.armorStacks * 0.1;
    if (player.activeBuffs.shield > 0) reduction = Math.max(reduction, 0.55);

    const dmg = Math.max(1, Math.round(rawDamage * (1 - reduction)));
    player.hp = Math.max(0, player.hp - dmg);
    this.pushFloatingEvent(player.x, player.z, `-${dmg} HP`, '#ef4444', 'damage');

    if (player.hp > 0 && internalPlayer && dmg >= 14) {
      // Bare-chested "ouch!" knockback reaction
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
        if (s.respawnTimer > 0 || s.extracted) continue;
        if (Math.hypot(s.x - item.x, s.z - item.z) <= 1.45) {
          if (item.kind === 'xp_orb') {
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

  public isPointWalkable(wx: number, wz: number, entityRadius = 0.55): boolean {
    const gridX = Math.round(wx / TILE_WORLD_SIZE);
    const gridZ = Math.round(wz / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile) return false;

    const localX = wx - gridX * TILE_WORLD_SIZE;
    const localZ = wz - gridZ * TILE_WORLD_SIZE;
    const halfTile = TILE_WORLD_SIZE / 2;
    const margin = halfTile - entityRadius;
    const armHalfWidth = 4.2 - entityRadius;

    if (tile.biome === 'fountain') {
      const inCenterPlaza = Math.abs(localX) <= 5.4 && Math.abs(localZ) <= 5.4;
      const inNorthSouthArm = Math.abs(localX) <= armHalfWidth && Math.abs(localZ) <= margin;
      const inEastWestArm = Math.abs(localZ) <= armHalfWidth && Math.abs(localX) <= margin;

      const crossingNorth =
        localZ < -margin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
        Math.abs(localX) <= armHalfWidth;
      const crossingSouth =
        localZ > margin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
        Math.abs(localX) <= armHalfWidth;
      const crossingEast =
        localX > margin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
        Math.abs(localZ) <= armHalfWidth;
      const crossingWest =
        localX < -margin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
        Math.abs(localZ) <= armHalfWidth;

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
      if (Math.abs(localX) > margin || Math.abs(localZ) > margin) {
        const crossingNorth =
          localZ < -margin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
          Math.abs(localX) <= armHalfWidth;
        const crossingSouth =
          localZ > margin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
          Math.abs(localX) <= armHalfWidth;
        const crossingEast =
          localX > margin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
          Math.abs(localZ) <= armHalfWidth;
        const crossingWest =
          localX < -margin &&
          this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
          Math.abs(localZ) <= armHalfWidth;
        if (!crossingNorth && !crossingSouth && !crossingEast && !crossingWest) {
          return false;
        }
      }
    }

    for (const obs of tile.obstacles) {
      if (obs.kind === 'iron_banner') continue; // Banner doesn't block movement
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

  private computeOpenExits(): OpenExitSlot[] {
    if (this.tiles.size >= MAX_MAP_TILES) return [];

    const slotsMap = new Map<string, OpenExitSlot>();
    const offsets: Record<CardinalDir, [number, number]> = {
      N: [0, -1],
      S: [0, 1],
      E: [1, 0],
      W: [-1, 0],
    };

    for (const tile of this.tiles.values()) {
      for (const dir of tile.exits) {
        const [dx, dz] = offsets[dir];
        const targetX = tile.gridX + dx;
        const targetZ = tile.gridZ + dz;
        const key = this.tileKey(targetX, targetZ);
        if (this.tiles.has(key)) continue;

        const reqExit = oppositeDir(dir);
        const existing = slotsMap.get(key);
        if (existing) {
          if (!existing.requiredExits.includes(reqExit)) {
            existing.requiredExits.push(reqExit);
          }
        } else {
          slotsMap.set(key, {
            gridX: targetX,
            gridZ: targetZ,
            requiredExits: [reqExit],
            fromDir: dir,
          });
        }
      }
    }

    return Array.from(slotsMap.values());
  }

  private computeSuperlatives(): MatchSuperlative[] {
    const players = Array.from(this.players.values()).map((p) => p.state);
    if (players.length === 0) return [];

    const superlatives: MatchSuperlative[] = [];

    // 1. Zeppelin Thief (First Aboard)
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

    // 2. Spawner Wrecker (Top Farmer)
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

    // 3. Boss Slayer (Top Miniboss Hunter)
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

    // 4. Master Saboteur (Most Gotcha Cards & CC Disruptions)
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
      players: Array.from(this.players.values()).map((p) => p.state),
      tiles: Array.from(this.tiles.values()),
      openExits: this.computeOpenExits(),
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
