import './styles/design-system.css';
import './styles/combat-hud-extras.css';
import './styles/field-guide.css';
import './styles/vault-panel.css';
import { EnemyModels } from './three/EnemyModels';
import { setMatchDeckId } from './art/GroundSurfaces';
import { PropModels } from './three/PropModels';
import { io, Socket } from 'socket.io-client';
import {
  DeckThemeId,
  GameAudioEvent,
  HERO_ROSTER,
  HeroId,
  OpenExitSlot,
  PlayerState,
  ShopResultPayload,
  SkillNodeResultPayload,
  TILE_WORLD_SIZE,
  TILES_SYNC_EVENT,
  TilesSyncPayload,
  UpgradeType,
  WorldSnapshot,
  WorldSnapshotWire,
} from '../../shared/protocol';
import { getWorldBossById } from '../../shared/worldBosses';
import { unspentSkillPoints } from '../../shared/skillTrees';
import {
  ACT2_START_SEC,
  ACT3_START_SEC,
  MATCH_HARD_CAP_SEC,
  OBJECTIVE_TELEGRAPH_SEC,
} from '../../shared/balance/pacing';
import { getTeamFountainWorldPos } from '../../shared/balance/world';
import {
  buildActionSlotViewModels,
  buildActionSockets,
  formatEventCardKeycap,
  slotInputHint,
  socketCooldown,
  type ActionSlot,
  type ActionSlotViewModel,
} from './ui/actionBarSlots';
import {
  HybridCastController,
  mountCastModeControl,
  resolveEffectiveCastMode,
  type AimTriggerSource,
  type CastableSlot,
} from './input/CastModeController';
import {
  DisconnectBannerController,
  SkillbarTooltipController,
} from './ui/CombatHudExtras';
import {
  resolvePriorityInteractPrompt,
  type ResolvedInteractPrompt,
} from './ui/interactPrompt';
import {
  FOUNTAIN_SHOP_RANGE,
  SHOPS,
  TILE_SHOP_PROMPT_RANGE,
  TILE_SHOP_RANGE,
  getTileShopAnchor,
  getTileShopId,
  isForwardUpgradeShopTile,
  isTileShopOpenFor,
  type ShopId,
} from '../../shared/shopCatalog';
import { SoundEffects } from './audio/SoundEffects';
import { ContraptionAudioTracker } from './audio/ContraptionAudioTracker';
import { VoiceCategory, VoiceSystem } from './audio/VoiceSystem';
import { SpeechArbiter } from './audio/SpeechArbiter';
import { InputManager } from './input/InputManager';
import {
  getSharedKeybindStore,
  type KeybindStore,
  type RebindableAction,
} from './input/KeybindStore';
import { MovementPredictor } from './input/MovementPredictor';
import {
  attachInputResetListeners,
  computeIsometricMoveVector,
  createZeroedCombatInput,
} from './input/inputHygiene';
import { DungeonScene } from './scene/DungeonScene';
import { DeckVoteOverlay } from './ui/DeckVoteOverlay';
import { FloatingCombatText } from './ui/FloatingCombatText';
import {
  HERO_MASTERY_TITLES,
  getEquippedRelic,
  getEquippedTitle,
  loadMetaProfile,
  recordMatchPayout,
} from './ui/MetaProgressionStore';
import { VaultPanel } from './ui/VaultPanel';
import { MinimapWidget } from './ui/MinimapWidget';
import { HeroPreviewStage } from './ui/HeroPreviewStage';
import { PortraitCache, VICTORIAN_PORTRAIT_FRAME_CLASS } from './ui/PortraitCache';
import {
  copyTelemetryJsonToClipboard,
  downloadTelemetryJsonFile,
  getLatestTelemetryReport,
  loadStoredTelemetryReports,
  saveTelemetryReportToLocalStorage,
} from './ui/TelemetryClientStore';
import { TilePlacementOverlay } from './ui/TilePlacementOverlay';
import { ShopPanel } from './ui/ShopPanel';
import { SkillTreePanel } from './ui/SkillTreePanel';
import { DeathOverlay } from './ui/DeathOverlay';
import { FieldGuideModal, isDevTelemetryEnabled } from './ui/FieldGuideModal';
import { TileSyncCache } from './scene/TileSyncCache';
import { NarratorToast, mountNarratorControls } from './ui/NarratorToast';
import { KeybindDrawer, mountKeybindTriggers } from './ui/KeybindDrawer';
import {
  ensurePlaceArrivalBannerStyles,
  formatPlaceArrivalBanner,
} from './ui/PlaceArrivalBanner';
import {
  DirtySignatureGuard,
  buildEventCardsDockSignature,
  buildFinalScoreboardSignature,
  buildLobbyPartySlotsSignature,
} from './ui/domHygiene';
import { NarratorManager } from './audio/NarratorManager';
import { NARRATOR_CUE_EVENT, type NarratorCuePacket } from '../../shared/narratorTypes';
import { LEVEL_SCALING_CONFIG } from '../../shared/balanceConfig';
import type { MatchTelemetryReport } from '../../shared/telemetry';
import {
  AbilityTargetSlot,
  getSkillBadge,
  getSkillNodeSlot,
  nextLearnableOnPath,
} from './ui/TalentEvolutionHelper';

class GameClient {
  private socket: Socket;
  private dungeonScene: DungeonScene;
  private inputManager: InputManager;
  private deckVoteOverlay: DeckVoteOverlay;
  private tilePlacementOverlay: TilePlacementOverlay;
  private floatingCombatText: FloatingCombatText;
  private minimapWidget: MinimapWidget;
  private voiceSystem: VoiceSystem;

  private localPlayerId: string | null = null;
  private hostPlayerId: string | null = null;
  private readonly isDevBuild = Boolean(
    (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
  );
  private latestSnapshot: WorldSnapshot | null = null;
  private lastBannerId: string | null = null;
  private lastCountdownInt = -1;
  private currentRoomCode = 'ABYS';

  private readonly seenSoundIds = new Set<string>();
  private readonly seenSoundQueue: string[] = [];
  private readonly contraptionAudio = new ContraptionAudioTracker();
  private voiceToastTimer: number | null = null;
  private prevCooldowns = { q: 0, w: 0, e: 0, r: 0 };
  private lastLocalLevel = 1;
  private lastChosenTalentCount = 0;
  private matchPayoutRecorded = false;
  private activeLobbyTab: 'play' | 'vault' = 'play';

  // Input tracking
  private keysPressed: Set<string> = new Set();
  private mouseButtonsPressed: Set<number> = new Set();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private keybindStore: KeybindStore = getSharedKeybindStore();
  private keybindDrawer!: KeybindDrawer;
  private inputSeq = 0;
  private lastGamepadMoveX = 0;
  private lastGamepadMoveZ = 0;
  private movementPredictor = new MovementPredictor();
  /** Static tiles / tileFeatures by revision (Wave 4 tiles_sync) */
  private tileCache = new TileSyncCache();
  private latestGamepadAim: { aimAngle: number; aimWorldX: number; aimWorldZ: number } | null =
    null;
  private readonly castController = new HybridCastController();
  private skillbarTooltip!: SkillbarTooltipController;
  private disconnectBanner!: DisconnectBannerController;
  private hoveredSkillSlot: ActionSlot | null = null;
  private latestSlotViewModels = new Map<ActionSlot, ActionSlotViewModel>();
  private lastPlayfieldAim: { aimAngle: number; aimWorldX: number; aimWorldZ: number } | null =
    null;
  private isPointerOverHud = false;
  private activeInteractPrompt: ResolvedInteractPrompt | null = null;
  private lastInteractPromptSig = '';

  // UI Elements
  private lobbyOverlay = document.getElementById('lobby-overlay')!;
  private hudOverlay = document.getElementById('hud-overlay')!;
  private scoreboardOverlay = document.getElementById('scoreboard-overlay')!;
  private worldCountdownOverlay = document.getElementById('world-countdown-overlay')!;
  private worldCountdownDeck = document.getElementById('world-countdown-deck')!;
  private worldCountdownNumber = document.getElementById('world-countdown-number')!;
  private worldCountdownSub = document.getElementById('world-countdown-sub')!;
  private floatingLayer = document.getElementById('floating-combat-layer')!;
  private damageVignette = document.getElementById('damage-vignette');

  private lobbyRoomCode = document.getElementById('lobby-room-code')!;
  private hudRoomCode = document.getElementById('hud-room-code')!;
  private postRoomCode = document.getElementById('post-room-code')!;
  private btnCopyRoomLink = document.getElementById('btn-copy-room-link') as HTMLButtonElement;
  private btnCreateRoom = document.getElementById('btn-create-room') as HTMLButtonElement;
  private joinRoomInput = document.getElementById('join-room-input') as HTMLInputElement;
  private btnJoinRoom = document.getElementById('btn-join-room') as HTMLButtonElement;

  private heroNameInput = document.getElementById('hero-name-input') as HTMLInputElement;
  private classCardsContainer = document.getElementById('class-cards-container')!;
  private heroSpotlightPanel = document.getElementById('hero-spotlight-panel')!;
  private lobbyKitTooltip = document.getElementById('lobby-kit-tooltip')!;
  private heroPreviewStage: HeroPreviewStage;
  private partySlotsContainer = document.getElementById('party-slots-container')!;
  private partyCountLabel = document.getElementById('party-count-label')!;
  private connectionIndicator = document.getElementById('connection-indicator')!;
  private btnReadyToggle = document.getElementById('btn-ready-toggle') as HTMLButtonElement;
  private btnAddBot = document.getElementById('btn-add-bot') as HTMLButtonElement;
  private btnClearBots = document.getElementById('btn-clear-bots') as HTMLButtonElement;
  private tabPlayExpedition = document.getElementById('tab-play-expedition') as HTMLButtonElement;
  private tabSanctumVault = document.getElementById('tab-sanctum-vault') as HTMLButtonElement;
  private lobbyPlayView = document.getElementById('lobby-play-view')!;
  private lobbyVaultView = document.getElementById('lobby-vault-view')!;
  private lobbyCrownCount = document.getElementById('lobby-crown-count')!;
  private lobbyEquippedTitle = document.getElementById('lobby-equipped-title')!;
  private btnEquippedRelicChip = document.getElementById('btn-equipped-relic-chip') as HTMLButtonElement;
  private lobbyEquippedRelicName = document.getElementById('lobby-equipped-relic-name')!;
  private btnRoomPopover = document.getElementById('btn-room-popover') as HTMLButtonElement;
  private roomPopover = document.getElementById('room-popover')!;
  private vaultPanelRoot = document.getElementById('vault-panel-root')!;
  private vaultPanel: VaultPanel;
  private metaPayoutCard = document.getElementById('meta-payout-card')!;
  private btnReturnLobby = document.getElementById('btn-return-lobby') as HTMLButtonElement;
  private btnResetRoom = document.getElementById('btn-reset-room') as HTMLButtonElement | null;
  private btnTriggerBoss = document.getElementById('btn-trigger-boss') as HTMLButtonElement;
  private btnTriggerZeppelin = document.getElementById('btn-trigger-zeppelin') as HTMLButtonElement;
  private btnPlayAgain = document.getElementById('btn-play-again') as HTMLButtonElement;
  private btnExportMatchTelemetry = document.getElementById(
    'btn-export-match-telemetry'
  ) as HTMLButtonElement | null;
  private btnLobbyExportTelemetry = document.getElementById(
    'btn-lobby-export-telemetry'
  ) as HTMLButtonElement | null;
  private btnHudExportTelemetry = document.getElementById(
    'btn-hud-export-telemetry'
  ) as HTMLButtonElement | null;
  private btnLobbyFieldGuide = document.getElementById(
    'btn-lobby-field-guide'
  ) as HTMLButtonElement | null;
  private btnHudFieldGuide = document.getElementById(
    'btn-hud-field-guide'
  ) as HTMLButtonElement | null;
  private lobbyTelemetryCount = document.getElementById('lobby-telemetry-count');
  private latestTelemetryReport: MatchTelemetryReport | null = null;
  private countdownBanner = document.getElementById('countdown-banner')!;
  private btnTeamCrimson = document.getElementById('lobby-team-crimson') as HTMLButtonElement;
  private btnTeamCobalt = document.getElementById('lobby-team-cobalt') as HTMLButtonElement;

  // In-game HUD elements (Unified Golden-Ratio Top Command Banner)
  private hudTimer = document.getElementById('hud-timer')!;
  private mobaCrimsonScore = document.getElementById('moba-crimson-score')!;
  private mobaCrimsonTiles = document.getElementById('moba-crimson-tiles')!;
  private mobaCrimsonKills = document.getElementById('moba-crimson-kills')!;
  private mobaCobaltScore = document.getElementById('moba-cobalt-score')!;
  private mobaCobaltTiles = document.getElementById('moba-cobalt-tiles')!;
  private mobaCobaltKills = document.getElementById('moba-cobalt-kills')!;
  private mobaActBadge = document.getElementById('moba-act-badge')!;
  private mobaNextEvent = document.getElementById('moba-next-event')!;
  private hudFocalTicker = document.getElementById('hud-focal-ticker')!;
  private hudFocalTag = document.getElementById('hud-focal-tag')!;
  private hudFocalTitle = document.getElementById('hud-focal-title')!;
  private hudFocalSub = document.getElementById('hud-focal-sub')!;
  private hudFocalBarTrack = document.getElementById('hud-focal-bar-track')!;
  private hudFocalBarFill = document.getElementById('hud-focal-bar-fill')!;
  private victoryTeamBanner = document.getElementById('victory-team-banner')!;
  private hudPartyRoster = document.getElementById('hud-party-roster')!;
  private btnOpenChest = document.getElementById('btn-open-chest') as HTMLButtonElement;
  private btnUtilityMenu = document.getElementById('btn-utility-menu') as HTMLButtonElement;
  private hudUtilityDrawer = document.getElementById('hud-utility-drawer')!;
  private btnToggleSfx = document.getElementById('btn-toggle-sfx') as HTMLButtonElement;
  private btnToggleVoice = document.getElementById('btn-toggle-voice') as HTMLButtonElement;
  private voiceCalloutToast = document.getElementById('voice-callout-toast')!;

  // Shops: one panel for the Fountain Shop and the landmark tile shops
  private shopPanel!: ShopPanel;
  private skillTreePanel!: SkillTreePanel;
  private deathOverlay!: DeathOverlay;
  private fieldGuideModal!: FieldGuideModal;
  /** Commentary booth (Alistair & Cecil): plays server narrator cues as audio + subtitles */
  private narrator!: NarratorManager;
  private btnOpenSkills = document.getElementById('btn-open-skills') as HTMLButtonElement;
  private skillHudBadge = document.getElementById('skill-hud-badge') as HTMLElement;
  private lastSkillPoints = 0;
  private tierBanner = document.getElementById('tier-banner') as HTMLElement;
  private hudWorldEchoStrip = document.getElementById('hud-world-echo-strip') as HTMLElement | null;
  private lastWorldEchoSig = '';
  private hudBossIntelCard = document.getElementById('hud-boss-intel-card') as HTMLElement | null;
  private hudBossIntelName = document.getElementById('hud-boss-intel-name') as HTMLElement | null;
  private hudBossIntelElem = document.getElementById('hud-boss-intel-elem') as HTMLElement | null;
  private hudBossIntelTooltip = document.getElementById('hud-boss-intel-tooltip') as HTMLElement | null;
  private lastBossIntelSig = '';
  private tierSeen = new Set<string>();
  private lastTierTileId: string | null = null;
  private tierBannerTimer: number | null = null;
  private shopPrompt = document.getElementById('shop-prompt') as HTMLButtonElement;
  private btnOpenShop = document.getElementById('btn-open-shop') as HTMLButtonElement;
  /** What the [B]/[F] prompt pill would open right now. */
  private shopPromptTarget: { shopId: ShopId; tileId?: string; forwardShop?: boolean } | null = null;
  /** Nearest open tile shop within prompt range (F opens it when no chest prompt shows). */
  private nearTileShop: { shopId: ShopId; tileId: string; forwardShop: boolean } | null = null;
  private shopPromptKey = '';
  /** The hero has been near the open shop since opening, so walking far away closes it. */
  private shopWasNear = false;

  // Self Hero Vitals, Talent Banner, 4-Button Skillbar & Cards
  private hudSelfPortrait = document.getElementById('hud-self-portrait') as HTMLImageElement | null;
  private hudSelfPortraitWrap = document.getElementById('hud-self-portrait-wrap');
  private hudSelfName = document.getElementById('hud-self-name')!;
  private hudSelfLevel = document.getElementById('hud-self-level')!;
  private hudSelfHpFill = document.getElementById('hud-self-hp-fill')!;
  private hudSelfXpFill = document.getElementById('hud-self-xp-fill')!;
  private hudSelfGold = document.getElementById('hud-self-gold')!;
  private hudSelfScore = document.getElementById('hud-self-score')!;
  private hudSelfDmg = document.getElementById('hud-self-dmg')!;
  private hudSelfBuffs = document.getElementById('hud-self-buffs')!;
  private mobaSkillbarContainer = document.getElementById('moba-skillbar-container')!;
  private hudCardsDock = document.getElementById('hud-cards-dock')!;
  private superlativesContainer = document.getElementById('superlatives-container')!;
  private scoreboardTbody = document.getElementById('scoreboard-tbody')!;

  private selectedClass: HeroId = 'garrik';
  private spotlightViewMode: 'portrait' | '3d' = '3d';
  private isReady = false;
  private fastMatch = new URLSearchParams(window.location.search).get('fastMatch') === '1';
  private lastFrameTime = performance.now();
  private lastSkillbarSig = '';
  private lastPartyRosterSig = '';
  private readonly eventCardsDockGuard = new DirtySignatureGuard();
  private readonly lobbyPartySlotsGuard = new DirtySignatureGuard();
  private readonly finalScoreboardGuard = new DirtySignatureGuard();

  constructor() {
    PortraitCache.preloadAll().catch(() => {});
    this.currentRoomCode = this.extractRoomCodeFromUrl();
    this.syncUrlToRoomCode(this.currentRoomCode);

    const container = document.getElementById('game-canvas-container')!;
    PropModels.preloadAll();
    EnemyModels.preloadAll();
    this.dungeonScene = new DungeonScene(container);
    if (this.isDevBuild) {
      // Developer aid: inspect the live game from the browser console as `__procedura`
      (window as unknown as { __procedura: unknown }).__procedura = this;
    }
    this.inputManager = new InputManager();
    this.floatingCombatText = new FloatingCombatText(this.floatingLayer, this.damageVignette);
    this.minimapWidget = new MinimapWidget();
    SpeechArbiter.configureShared({
      acquireDuck: (level, attackSec, releaseSec) =>
        SoundEffects.acquireDuck(level, attackSec, releaseSec),
    });
    this.voiceSystem = VoiceSystem.getInstance();
    this.voiceSystem.setArbiter(SpeechArbiter.getShared());
    this.voiceSystem.setOnCallout((payload) => {
      this.voiceCalloutToast.style.borderColor = payload.accentColor;
      this.voiceCalloutToast.innerHTML = `<strong style="color:${payload.accentColor}">${this.escapeHtml(
        payload.heroName
      )}:</strong> "${this.escapeHtml(payload.line)}"`;
      this.voiceCalloutToast.classList.remove('hidden');
      if (this.voiceToastTimer !== null) {
        window.clearTimeout(this.voiceToastTimer);
      }
      this.voiceToastTimer = window.setTimeout(() => {
        this.voiceCalloutToast.classList.add('hidden');
        this.voiceToastTimer = null;
      }, 4500);
    });
    this.voiceSystem.setOnCalloutDismiss(() => {
      if (this.voiceToastTimer !== null) {
        window.clearTimeout(this.voiceToastTimer);
        this.voiceToastTimer = null;
      }
      this.voiceCalloutToast.classList.add('hidden');
    });

    this.vaultPanel = new VaultPanel({
      container: this.vaultPanelRoot,
      onProfileChange: (profile) => {
        this.syncLobbyPrestigeChips();
        this.socket.emit('lobby_update', { relicId: profile.equippedRelicId });
      },
      onPlayAudio: (kind) => {
        if (kind === 'unlock_keepsake') {
          SoundEffects.playChestOpen();
        } else if (kind === 'unlock_title') {
          SoundEffects.playLevelUp();
        }
      },
    });

    this.deckVoteOverlay = new DeckVoteOverlay({
      onVote: (deckId: DeckThemeId, lock: boolean) => {
        if (lock) SoundEffects.playChestOpen();
        this.socket.emit('cast_deck_vote', { deckId, lock });
      },
      onBackToLobby: () => {
        const othersPresent = this.hasOtherHumansInRoom();
        const promptMsg = othersPresent
          ? 'Leave this room and return to Heroes? Other players will stay in the current room.'
          : 'Return to Heroes and leave the deck vote?';
        if (!window.confirm(promptMsg)) return;
        this.socket.emit('leave_room');
      },
    });

    this.tilePlacementOverlay = new TilePlacementOverlay({
      onSelectCard: (optionIndex: number) => {
        this.socket.emit('select_draft_option', { optionIndex });
      },
      onRotate: (delta: 1 | -1) => {
        SoundEffects.playTileRotate();
        this.socket.emit('rotate_draft', { delta });
      },
      onPlaceTile: (gridX: number, gridZ: number, rotation: number) => {
        const sceneCtx = this.tilePlacementOverlay.getSceneContext(
          this.latestSnapshot,
          this.localPlayerId
        );
        const opt = sceneCtx?.option;
        const role =
          opt && opt.baseExits.length === 1 && opt.forceDangerTier === 3
            ? 'vault'
            : opt?.pokerRole;
        SoundEffects.playTilePlaced(role, this.latestSnapshot?.lockedDeckId ?? undefined);
        this.socket.emit('place_tile', { gridX, gridZ, rotation });
      },
      onAiAssistOrSkip: () => {
        const sceneCtx = this.tilePlacementOverlay.getSceneContext(
          this.latestSnapshot,
          this.localPlayerId
        );
        const opt = sceneCtx?.option;
        const role =
          opt && opt.baseExits.length === 1 && opt.forceDangerTier === 3
            ? 'vault'
            : opt?.pokerRole;
        SoundEffects.playTilePlaced(role, this.latestSnapshot?.lockedDeckId ?? undefined);
        this.socket.emit('opening_draft_ai_assist');
      },
      onCenterMap: () => {
        this.dungeonScene.resetPlacementPan();
      },
    });

    this.dungeonScene.onFrontierSlotHovered = (slot: OpenExitSlot | null) => {
      if (slot) SoundEffects.playTileHover();
      this.tilePlacementOverlay.setHoveredSlotFromScene(slot);
    };
    this.dungeonScene.onFrontierTileClicked = (slot: OpenExitSlot) => {
      this.tilePlacementOverlay.placeAtSlotFromScene(slot);
    };
    this.dungeonScene.onPlacementRotateRequested = (delta: 1 | -1) => {
      SoundEffects.playTileRotate();
      this.socket.emit('rotate_draft', { delta });
    };

    const serverUrl =
      window.location.port === '5173'
        ? `http://${window.location.hostname || 'localhost'}:3001`
        : window.location.origin;
    this.socket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      query: {
        room: this.currentRoomCode,
        fastMatch: this.fastMatch ? '1' : '0',
      },
    });

    this.heroPreviewStage = new HeroPreviewStage();
    this.initClassCards();
    this.renderVaultUI();
    this.bindUIEvents();
    this.bindInputEvents();
    this.bindSocketEvents();

    window.addEventListener('gamepadconnected', () => this.renderHeroSpotlight());
    window.addEventListener('gamepaddisconnected', () => this.renderHeroSpotlight());

    requestAnimationFrame((now) => this.animate(now));
  }

  private extractRoomCodeFromUrl(): string {
    const match = window.location.pathname.match(/\/room\/([A-Za-z0-9]{4})/);
    if (match && match[1]) {
      return match[1].toUpperCase();
    }
    const params = new URLSearchParams(window.location.search);
    const qRoom = params.get('room');
    if (qRoom && qRoom.trim().length > 0) {
      return qRoom.trim().toUpperCase().slice(0, 4);
    }
    return 'ABYS';
  }

  private syncUrlToRoomCode(code: string): void {
    this.currentRoomCode = code.toUpperCase();
    this.lobbyRoomCode.textContent = this.currentRoomCode;
    this.hudRoomCode.textContent = this.currentRoomCode;
    this.postRoomCode.textContent = this.currentRoomCode;

    const targetPath = `/room/${this.currentRoomCode}`;
    const targetUrl = `${targetPath}${window.location.search}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState({}, '', targetUrl);
    }
  }

  private generateRandomRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  private getLocalPlayer(): PlayerState | undefined {
    if (!this.latestSnapshot || !this.localPlayerId) return undefined;
    return this.latestSnapshot.players.find((p) => p.id === this.localPlayerId);
  }

  private isPlacementOverlayActive(): boolean {
    return this.tilePlacementOverlay.isActive(this.latestSnapshot, this.localPlayerId);
  }

  private isCombatPhaseActive(): boolean {
    if (!this.latestSnapshot) return false;
    const p = this.latestSnapshot.phase;
    return p === 'playing' || p === 'miniboss' || p === 'extraction';
  }

  private buildHeroComedyFxHtml(heroId: HeroId): string {
    const theme = PortraitCache.getTheme(heroId);
    if (heroId === 'vaelen') {
      return `
        <div class="hero-fx-layer ${theme.comedyFxClass}" aria-hidden="true">
          <span class="fx-ember e1"></span>
          <span class="fx-ember e2"></span>
          <span class="fx-ember e3"></span>
          <span class="fx-ember e4"></span>
          <span class="fx-ember e5"></span>
          <span class="fx-ember e6"></span>
        </div>
      `;
    }
    if (heroId === 'lyra') {
      return `
        <div class="hero-fx-layer ${theme.comedyFxClass}" aria-hidden="true">
          <span class="fx-moss m1"></span>
          <span class="fx-moss m2"></span>
          <span class="fx-moss m3"></span>
          <span class="fx-moss m4"></span>
          <span class="fx-moss m5"></span>
          <span class="fx-moss-haze"></span>
        </div>
      `;
    }
    if (heroId === 'mirella') {
      return `
        <div class="hero-fx-layer ${theme.comedyFxClass}" aria-hidden="true">
          <span class="fx-frost f1"></span>
          <span class="fx-frost f2"></span>
          <span class="fx-frost f3"></span>
          <span class="fx-frost f4"></span>
          <span class="fx-frost f5"></span>
        </div>
      `;
    }
    if (heroId === 'bedpania') {
      return `
        <div class="hero-fx-layer ${theme.comedyFxClass}" aria-hidden="true">
          <span class="fx-bubble b1"></span>
          <span class="fx-bubble b2"></span>
          <span class="fx-bubble b3"></span>
          <span class="fx-bubble b4"></span>
        </div>
      `;
    }
    return `
      <div class="hero-fx-layer ${theme.comedyFxClass}" aria-hidden="true">
        <span class="fx-metal-shimmer"></span>
        <span class="fx-spark s1"></span>
        <span class="fx-spark s2"></span>
        <span class="fx-spark s3"></span>
      </div>
    `;
  }

  private initClassCards(): void {
    this.classCardsContainer.innerHTML = '';
    const heroes: HeroId[] = [
      'garrik',
      'vaelen',
      'lyra',
      'mirella',
      'bedpania',
      'sneaksworth',
      'barnaby',
      'reginald',
    ];

    for (const heroId of heroes) {
      const meta = HERO_ROSTER[heroId];
      const theme = PortraitCache.getTheme(heroId);
      const card = document.createElement('div');
      card.className = `hero-selector-card class-card ${heroId === this.selectedClass ? 'selected' : ''}`;
      card.dataset.heroId = heroId;
      card.dataset.classId = heroId;
      card.style.setProperty('--hero-accent', meta.accentColor);
      card.innerHTML = `
        <div class="${VICTORIAN_PORTRAIT_FRAME_CLASS} hero-frame-bezel">
          <img src="${meta.portraitPath}" class="hero-portrait-thumb" alt="${this.escapeHtml(meta.name)}" />
          ${this.buildHeroComedyFxHtml(heroId)}
          <div class="hero-picker-chips"></div>
          <div class="hero-stats-peek">
            <span>HP ${meta.maxHp}</span>
            <span>SPD ${meta.moveSpeed}</span>
            <span>DMG ${meta.baseDamage}</span>
          </div>
          <div class="hero-picking-pill">PICKING</div>
          <div class="lock-stamp">
            <span class="lock-stamp-label">LOCKED</span>
            <span class="lock-stamp-player"></span>
          </div>
          <div class="hero-glow-border"></div>
        </div>
        <div class="hero-card-footer">
          <div class="hero-card-name">${this.escapeHtml(meta.name)}</div>
          <div class="hero-card-badge">${this.escapeHtml(meta.shortRole)}</div>
        </div>
      `;

      card.addEventListener('click', () => {
        this.selectedClass = heroId;
        if (theme.shiverOnSelect) {
          card.classList.remove('shiver-burst');
          void card.offsetWidth;
          card.classList.add('shiver-burst');
        }
        this.updateClassCardSelection();
        this.socket.emit('lobby_update', { heroClass: heroId });
      });

      this.classCardsContainer.appendChild(card);
    }

    this.syncClassCardStates(this.latestSnapshot);
    this.renderHeroSpotlight();
  }

  private hideLobbyTooltip(): void {
    this.lobbyKitTooltip.classList.add('hidden');
  }

  private showLobbyTooltip(
    targetEl: HTMLElement,
    title: string,
    bindLabel: string,
    chips: string[],
    bodyText: string
  ): void {
    const chipsHtml = chips
      .filter((c) => c.trim().length > 0)
      .map((c) => `<span class="tooltip-chip">${this.escapeHtml(c)}</span>`)
      .join('');

    this.lobbyKitTooltip.innerHTML = `
      <div class="tooltip-head">
        <span class="tooltip-title">${this.escapeHtml(title)}</span>
        <span class="tooltip-bind-pill">${this.escapeHtml(bindLabel)}</span>
      </div>
      ${chipsHtml ? `<div class="tooltip-stat-chips">${chipsHtml}</div>` : ''}
      <div class="tooltip-body">${this.escapeHtml(bodyText)}</div>
    `;
    this.lobbyKitTooltip.classList.remove('hidden');

    const pad = 12;
    const targetRect = targetEl.getBoundingClientRect();
    const tipRect = this.lobbyKitTooltip.getBoundingClientRect();

    let left = targetRect.left + targetRect.width / 2 - tipRect.width / 2;
    left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, left));

    let top = targetRect.top - tipRect.height - 10;
    if (top < pad) {
      top = targetRect.bottom + 10;
    }
    top = Math.max(pad, Math.min(window.innerHeight - tipRect.height - pad, top));

    this.lobbyKitTooltip.style.left = `${Math.round(left)}px`;
    this.lobbyKitTooltip.style.top = `${Math.round(top)}px`;
  }

  private getSatiricalSlotInfo(
    heroId: HeroId,
    slotKey: ActionSlot,
    gamepadBind: string
  ): { thematicLabel: string; invokeControl: string } {
    const keycaps = this.keybindStore.getActionBarKeycaps();
    const hints = this.keybindStore.getActionBarHints();
    const press =
      slotKey === 'r'
        ? `Press: ${keycaps.r} Key (Lv.${LEVEL_SCALING_CONFIG.ultimateUnlockLevel})`
        : `Press: ${slotInputHint(slotKey, hints)}`;
    let thematicLabel = 'Trick 2';
    if (slotKey === 'lmb') thematicLabel = 'Bread & Butter';
    else if (slotKey === 'q') thematicLabel = 'Trick 1';
    else if (slotKey === 'e') {
      thematicLabel =
        heroId === 'vaelen' ? 'Panic Remedy' : heroId === 'bedpania' ? 'Peel & Discipline' : 'Trick 3';
    } else if (slotKey === 'r') thematicLabel = 'Grand Finale';
    return { thematicLabel, invokeControl: `${press} • Gamepad ${gamepadBind}` };
  }

  private renderHeroSpotlight(): void {
    const meta = HERO_ROSTER[this.selectedClass] || HERO_ROSTER.garrik;
    const theme = PortraitCache.getTheme(meta.id);
    const hpPct = Math.round((meta.maxHp / 195) * 100);
    const spdPct = Math.round((meta.moveSpeed / 9.2) * 100);
    const dmgPct = Math.round((meta.baseDamage / 42) * 100);

    const hpTier = meta.maxHp >= 175 ? 'Fortress' : meta.maxHp >= 134 ? 'Sturdy' : 'Glass';
    const spdTier = meta.moveSpeed >= 8.6 ? 'Swift' : meta.moveSpeed >= 7.8 ? 'Nimble' : 'Steady';
    const dmgTier = meta.baseDamage >= 40 ? 'Heavy' : meta.baseDamage >= 34 ? 'High' : 'Sharp';

    const is3DMode = this.spotlightViewMode === '3d';
    this.hideLobbyTooltip();

    if (this.heroPreviewStage.element.parentElement) {
      this.heroPreviewStage.element.remove();
    }

    const kitSockets = buildActionSockets(
      meta.abilities,
      this.keybindStore.getActionBarKeycaps()
    );
    const kitCardsHtml = kitSockets
      .map((sock) => {
        const slotKey = sock.slot;
        const ab = sock.ability;
        if (!ab) {
          return `
          <div class="kit-item kit-item--empty" data-kit-socket="${slotKey}" aria-hidden="true">
            <div class="kit-item-header"><span class="kit-keycap">${sock.keycap}</span></div>
          </div>
        `;
        }
        const slotInfo = this.getSatiricalSlotInfo(meta.id, slotKey, ab.gamepadBind);
        const isUlt = slotKey === 'r';
        const isReheal = meta.id === 'vaelen' && slotKey === 'e';
        const extraClass = isUlt ? ' kit-item--ult' : isReheal ? ' kit-item--reheal' : '';
        return `
          <div class="kit-item${extraClass}" data-kit-slot="${slotKey}" tabindex="0">
            <div class="kit-item-header">
              <span class="kit-keycap">${sock.keycap}</span>
              <span class="kit-slot-tag">${this.escapeHtml(slotInfo.thematicLabel)}</span>
            </div>
            <div class="kit-name">${this.escapeHtml(ab.name)}</div>
            <div class="kit-desc">${this.escapeHtml(ab.shortSummary)}</div>
          </div>
        `;
      })
      .join('');

    this.heroSpotlightPanel.style.borderColor = `${meta.accentColor}77`;
    this.heroSpotlightPanel.innerHTML = `
      <div class="spotlight-stage-top">
        <div id="hero-preview-host" class="${VICTORIAN_PORTRAIT_FRAME_CLASS} hero-preview-host ${is3DMode ? 'mode-3d' : 'mode-portrait'} ${theme.shiverOnSelect ? 'mirella-shiver' : ''}" data-hero-id="${meta.id}">
          <div class="spotlight-portrait-showcase">
            <img src="${meta.portraitPath}" class="spotlight-portrait-img" alt="${this.escapeHtml(meta.name)} Portrait" />
            <div class="spotlight-torch-flicker" aria-hidden="true"></div>
            ${this.buildHeroComedyFxHtml(meta.id)}
          </div>
          <div id="hero-3d-stage-slot" class="hero-3d-stage-slot ${is3DMode ? '' : 'hidden'}"></div>
          <button id="btn-toggle-hero-view" class="spotlight-view-toggle" type="button" title="Toggle between 2D painted portrait and 3D turntable">
            ${is3DMode ? '2D Portrait' : '3D Model'}
          </button>
          <div class="portrait-comedy-badge tone-${theme.badgeTone}">
            ${this.escapeHtml(meta.badge)}
          </div>
        </div>
      </div>

      <div class="spotlight-info-bottom">
        <div class="spotlight-identity">
          <div style="min-width:0;">
            <div class="spotlight-identity-head">
              <h2 class="spotlight-hero-name">${this.escapeHtml(meta.name)}</h2>
              <span class="spotlight-role-pill" style="color: ${meta.accentColor}; border-color: ${meta.accentColor}66;">
                ${this.escapeHtml(meta.shortRole)}
              </span>
            </div>
            <p class="spotlight-desc">${this.escapeHtml(meta.description)}</p>
          </div>

          <div class="spotlight-stats">
            <div class="stat-bar-row">
              <div class="stat-bar-meta"><span>Vitality</span><span class="stat-bar-tier">${hpTier}</span></div>
              <div class="stat-bar-track"><div class="stat-bar-fill" style="width: ${hpPct}%; background: #D93829;"></div></div>
            </div>
            <div class="stat-bar-row">
              <div class="stat-bar-meta"><span>Mobility</span><span class="stat-bar-tier">${spdTier}</span></div>
              <div class="stat-bar-track"><div class="stat-bar-fill" style="width: ${spdPct}%; background: #4ade80;"></div></div>
            </div>
            <div class="stat-bar-row">
              <div class="stat-bar-meta"><span>Power</span><span class="stat-bar-tier">${dmgTier}</span></div>
              <div class="stat-bar-track"><div class="stat-bar-fill" style="width: ${dmgPct}%; background: #f59e0b;"></div></div>
            </div>
          </div>
        </div>

        <div class="spotlight-passive" style="border-left-color: ${meta.accentColor};" tabindex="0">
          <div class="spotlight-passive-text">
            <span class="spotlight-passive-title">${this.escapeHtml(meta.passiveName)}:</span>
            <span>${this.escapeHtml(meta.passiveSummary)}</span>
          </div>
          <span class="tooltip-hint-pill" aria-hidden="true">i</span>
        </div>

        <div class="spotlight-kit-grid spotlight-kit-grid--five">
          ${kitCardsHtml}
        </div>
      </div>
    `;

    const stageSlot = document.getElementById('hero-3d-stage-slot');
    if (stageSlot) {
      stageSlot.appendChild(this.heroPreviewStage.element);
      this.heroPreviewStage.setHero(meta.id);
      this.heroPreviewStage.setActive(
        is3DMode &&
          this.activeLobbyTab === 'play' &&
          !this.lobbyOverlay.classList.contains('hidden')
      );
    }

    const toggleViewBtn = document.getElementById('btn-toggle-hero-view');
    if (toggleViewBtn) {
      toggleViewBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.spotlightViewMode = this.spotlightViewMode === 'portrait' ? '3d' : 'portrait';
        this.renderHeroSpotlight();
      });
    }

    const passiveEl = this.heroSpotlightPanel.querySelector('.spotlight-passive') as HTMLElement | null;
    if (passiveEl) {
      const openPassiveTip = () =>
        this.showLobbyTooltip(
          passiveEl,
          meta.passiveName,
          'Passive Trait',
          [
            `${meta.maxHp} Max HP`,
            `+${meta.outOfCombatRegen} HP/s Regen`,
            `Speed ${meta.moveSpeed}`,
          ],
          meta.passiveTooltip
        );
      passiveEl.addEventListener('mouseenter', openPassiveTip);
      passiveEl.addEventListener('focusin', openPassiveTip);
      passiveEl.addEventListener('mouseleave', () => this.hideLobbyTooltip());
      passiveEl.addEventListener('focusout', () => this.hideLobbyTooltip());
    }

    const kitEls = this.heroSpotlightPanel.querySelectorAll('.kit-item');
    kitEls.forEach((el) => {
      const cardEl = el as HTMLElement;
      const slotKey = cardEl.dataset.kitSlot as ActionSlot | undefined;
      if (!slotKey) return;
      const ab = buildActionSockets(meta.abilities).find((sk) => sk.slot === slotKey)?.ability;
      if (!ab) return;
      const chips: string[] = [
        ab.damage > 0 ? `${ab.damage} Base Dmg` : 'Reheal / Cleanse',
        `${ab.cooldown < 1 ? ab.cooldown.toFixed(2) : ab.cooldown.toFixed(1)}s CD`,
      ];
      if (ab.range > 0) {
        chips.push(`${ab.range.toFixed(1)}m Range`);
      }
      if (ab.radius > 1 && ab.radius !== ab.range) {
        chips.push(`${ab.radius.toFixed(1)}m Radius`);
      }
      if (ab.arcDegrees) {
        chips.push(`${ab.arcDegrees}° Arc`);
      }

      const slotInfo = this.getSatiricalSlotInfo(meta.id, slotKey, ab.gamepadBind);
      const openKitTip = () =>
        this.showLobbyTooltip(
          cardEl,
          `${ab.name} (${slotInfo.thematicLabel})`,
          slotInfo.invokeControl,
          chips,
          ab.tooltipDetails
        );

      cardEl.addEventListener('mouseenter', openKitTip);
      cardEl.addEventListener('focusin', openKitTip);
      cardEl.addEventListener('mouseleave', () => this.hideLobbyTooltip());
      cardEl.addEventListener('focusout', () => this.hideLobbyTooltip());
    });
  }

  private syncClassCardStates(snapshot?: WorldSnapshot | null): void {
    const players = snapshot?.players || [];
    const localPlayer = players.find((p) => p.id === this.localPlayerId);
    const localTeam: 'crimson' | 'cobalt' = localPlayer?.team || 'crimson';
    const localLocked = localPlayer ? Boolean(localPlayer.ready) : this.isReady;

    const cards = this.classCardsContainer.querySelectorAll('.hero-selector-card');
    cards.forEach((el) => {
      const cardEl = el as HTMLElement;
      const heroId = cardEl.dataset.heroId as HeroId | undefined;
      if (!heroId) return;

      const isLocalSelected = heroId === this.selectedClass;
      const pickers = players.filter((p) => p.heroClass === heroId);
      const lockedPicker =
        (isLocalSelected && localLocked
          ? localPlayer || {
              id: this.localPlayerId || 'local',
              name: this.heroNameInput.value.trim() || 'You',
              team: localTeam,
              ready: true,
            }
          : null) || pickers.find((p) => p.ready);

      const isLocked = Boolean(lockedPicker);
      const activeTeam: 'crimson' | 'cobalt' | null = isLocalSelected
        ? localTeam
        : pickers[0]?.team || null;

      cardEl.classList.toggle('selected', isLocalSelected);
      cardEl.classList.toggle('is-picking', isLocalSelected && !isLocked);
      cardEl.classList.toggle('is-locked', isLocked);
      cardEl.classList.toggle('team-crimson', activeTeam === 'crimson' && (isLocalSelected || pickers.length > 0));
      cardEl.classList.toggle('team-cobalt', activeTeam === 'cobalt' && (isLocalSelected || pickers.length > 0));
      cardEl.classList.toggle('has-other-picker', pickers.some((p) => p.id !== this.localPlayerId));

      const lockPlayerEl = cardEl.querySelector('.lock-stamp-player');
      if (lockPlayerEl) {
        lockPlayerEl.textContent = lockedPicker
          ? lockedPicker.id === this.localPlayerId
            ? `${lockedPicker.name} (You)`
            : lockedPicker.name
          : '';
      }

      const chipsEl = cardEl.querySelector('.hero-picker-chips');
      if (chipsEl) {
        const otherPickers = pickers.filter((p) => p.id !== this.localPlayerId);
        chipsEl.innerHTML = otherPickers
          .slice(0, 2)
          .map((p) => {
            const teamCls = p.team === 'cobalt' ? 'cobalt' : 'crimson';
            const stateTag = p.ready ? 'LOCKED' : 'PICKING';
            return `<span class="hero-picker-chip ${teamCls}">${this.escapeHtml(p.name)} &bull; ${stateTag}</span>`;
          })
          .join('');
      }
    });
  }

  private updateClassCardSelection(): void {
    this.syncClassCardStates(this.latestSnapshot);
    this.renderHeroSpotlight();
  }

  private bindUIEvents(): void {
    this.btnCreateRoom.addEventListener('click', () => {
      const newCode = this.generateRandomRoomCode();
      this.syncUrlToRoomCode(newCode);
      this.roomPopover.classList.add('hidden');
      this.socket.emit('join_room', { roomCode: newCode, fastMatch: this.fastMatch });
    });

    this.btnJoinRoom.addEventListener('click', () => {
      const code = this.joinRoomInput.value.trim().toUpperCase();
      if (code.length >= 2) {
        this.syncUrlToRoomCode(code);
        this.roomPopover.classList.add('hidden');
        this.socket.emit('join_room', { roomCode: code, fastMatch: this.fastMatch });
      }
    });

    this.btnTeamCrimson.addEventListener('click', () => {
      this.socket.emit('lobby_update', { team: 'crimson' });
    });
    this.btnTeamCobalt.addEventListener('click', () => {
      this.socket.emit('lobby_update', { team: 'cobalt' });
    });

    this.btnRoomPopover.addEventListener('click', (e) => {
      e.stopPropagation();
      this.roomPopover.classList.toggle('hidden');
    });

    this.tabPlayExpedition.addEventListener('click', () => this.switchLobbyTab('play'));
    this.tabSanctumVault.addEventListener('click', () => this.switchLobbyTab('vault'));
    this.btnEquippedRelicChip.addEventListener('click', () => {
      this.vaultPanel.setTab('keepsakes');
      this.switchLobbyTab('vault');
    });

    this.btnCopyRoomLink.addEventListener('click', () => {
      const url = `${window.location.origin}/room/${this.currentRoomCode}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      this.btnCopyRoomLink.textContent = 'Copied Link!';
      setTimeout(() => {
        this.btnCopyRoomLink.textContent = 'Copy Link';
      }, 1800);
    });

    this.heroNameInput.addEventListener('input', () => {
      this.socket.emit('lobby_update', { name: this.heroNameInput.value });
    });

    this.btnReadyToggle.addEventListener('click', () => {
      this.isReady = !this.isReady;
      this.syncClassCardStates(this.latestSnapshot);
      this.socket.emit('lobby_update', {
        name: this.heroNameInput.value || undefined,
        heroClass: this.selectedClass,
        relicId: loadMetaProfile().equippedRelicId,
        ready: this.isReady,
      });
    });

    this.btnAddBot.addEventListener('click', () => {
      this.socket.emit('lobby_add_bot');
    });

    this.btnClearBots.addEventListener('click', () => {
      this.socket.emit('lobby_clear_bots');
    });

    this.btnReturnLobby.addEventListener('click', () => {
      const othersPresent = this.hasOtherHumansInRoom();
      const promptMsg = othersPresent
        ? 'Leave the current match and return to a solo lobby? Other players will continue playing.'
        : 'Leave the current match and return to the lobby?';
      if (!window.confirm(promptMsg)) return;
      this.hudUtilityDrawer.classList.add('hidden');
      this.socket.emit('leave_room');
    });

    if (this.btnResetRoom) {
      this.btnResetRoom.addEventListener('click', () => {
        if (!this.isLocalHost()) return;
        if (
          !window.confirm(
            'Reset the entire room back to the lobby for ALL players? This ends the current match for everyone.'
          )
        ) {
          return;
        }
        this.hudUtilityDrawer.classList.add('hidden');
        this.socket.emit('reset_lobby');
      });
    }

    this.btnPlayAgain.addEventListener('click', () => {
      this.socket.emit(this.isLocalHost() ? 'reset_lobby' : 'leave_room');
    });

    if (this.btnExportMatchTelemetry) {
      this.btnExportMatchTelemetry.addEventListener('click', () => {
        void this.handleExportTelemetry(this.btnExportMatchTelemetry!, false);
      });
    }

    if (this.btnLobbyExportTelemetry) {
      const showDevTelemetry = isDevTelemetryEnabled(window.location.search);
      this.btnLobbyExportTelemetry.classList.toggle('hidden', !showDevTelemetry);
      this.btnLobbyExportTelemetry.addEventListener('click', () => {
        void this.handleExportTelemetry(this.btnLobbyExportTelemetry!, true);
      });
    }
    if (this.btnHudExportTelemetry) {
      this.btnHudExportTelemetry.addEventListener('click', () => {
        void this.handleExportTelemetry(this.btnHudExportTelemetry!, true);
      });
    }
    this.refreshLobbyTelemetryBadge();

    this.fieldGuideModal = new FieldGuideModal(document.body);
    if (this.btnLobbyFieldGuide) {
      this.btnLobbyFieldGuide.addEventListener('click', () => {
        this.fieldGuideModal.toggle();
      });
    }
    if (this.btnHudFieldGuide) {
      this.btnHudFieldGuide.addEventListener('click', () => {
        this.hudUtilityDrawer.classList.add('hidden');
        this.fieldGuideModal.open();
      });
    }

    if (this.isDevBuild) {
      this.btnTriggerBoss.classList.remove('hidden');
      this.btnTriggerZeppelin.classList.remove('hidden');
      this.btnTriggerBoss.addEventListener('click', () => {
        this.socket.emit('director_trigger', { kind: 'miniboss' });
      });

      this.btnTriggerZeppelin.addEventListener('click', () => {
        this.socket.emit('director_trigger', { kind: 'zeppelin' });
      });
    } else {
      this.btnTriggerBoss.classList.add('hidden');
      this.btnTriggerZeppelin.classList.add('hidden');
    }

    this.btnOpenChest.addEventListener('click', () => {
      this.executePriorityInteract(true);
    });

    this.btnUtilityMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hudUtilityDrawer.classList.toggle('hidden');
    });
    window.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('.hud-utility-wrap')) {
        this.hudUtilityDrawer.classList.add('hidden');
      }
      if (target && !target.closest('.room-popover-wrap')) {
        this.roomPopover.classList.add('hidden');
      }
    });

    this.btnToggleSfx.addEventListener('click', () => {
      SoundEffects.sfxEnabled = !SoundEffects.sfxEnabled;
      this.btnToggleSfx.textContent = `SFX: ${SoundEffects.sfxEnabled ? 'ON' : 'OFF'}`;
    });

    this.btnToggleVoice.addEventListener('click', () => {
      SoundEffects.voiceEnabled = !SoundEffects.voiceEnabled;
      if (!SoundEffects.voiceEnabled) {
        SpeechArbiter.getShared().stopSource('voice');
      }
      this.btnToggleVoice.textContent = `Hero Callouts: ${SoundEffects.voiceEnabled ? 'ON' : 'OFF'}`;
    });

    this.shopPanel = new ShopPanel(document.getElementById('shop-panel')!, {
      onBuyUpgrade: (upgradeType: UpgradeType) => {
        this.socket.emit('buy_upgrade', { upgradeType });
      },
      onBuyItem: (itemId: string, tileId?: string) => {
        this.socket.emit('buy_shop_item', tileId ? { itemId, tileId } : { itemId });
      },
      onClose: () => {
        this.shopWasNear = false;
        this.refreshShopUi();
      },
    });
    this.shopPrompt.addEventListener('click', () => {
      const target = this.shopPromptTarget;
      if (target) this.openShop(target.shopId, target.tileId, target.forwardShop);
    });
    this.btnOpenShop.addEventListener('click', () => this.toggleFountainShop());

    this.skillTreePanel = new SkillTreePanel(document.getElementById('skill-panel')!, {
      onUnlock: (nodeId: string) => {
        this.socket.emit('unlock_skill_node', { nodeId });
      },
      onClose: () => {
        if (this.latestSnapshot) this.renderUI(this.latestSnapshot);
      },
    });
    this.btnOpenSkills.addEventListener('click', () => this.toggleSkillTree());
    this.deathOverlay = new DeathOverlay(document.getElementById('death-overlay')!, {
      onSkills: () => this.toggleSkillTree(),
      onShop: () => this.toggleFountainShop(),
    });
    this.narrator = new NarratorManager(new NarratorToast(document.body));
    mountNarratorControls(document.getElementById('hud-utility-drawer')!, this.narrator);
    mountCastModeControl(document.getElementById('hud-utility-drawer'), this.castController);
    this.castController.onPreferenceChange((mode) => {
      if (this.keybindStore.getCastMode() !== mode) {
        this.keybindStore.setCastMode(mode);
      }
      const me = this.getLocalPlayer();
      if (me && this.isCombatPhaseActive()) {
        this.renderMobaSkillbar(me);
      }
    });
    this.skillbarTooltip = new SkillbarTooltipController(document.body);
    this.disconnectBanner = new DisconnectBannerController(document.body);
    this.bindSkillbarInteractions();
    this.keybindDrawer = new KeybindDrawer(this.keybindStore, document.body);
    mountKeybindTriggers(this.keybindDrawer, this.hudUtilityDrawer);
    this.keybindStore.subscribe(() => this.onKeybindsChanged());
    this.onKeybindsChanged();
    ensurePlaceArrivalBannerStyles();
  }

  private static readonly HUD_CHROME_SELECTOR =
    '.hud-top-command-banner, .hud-party-strip, .hud-card, .side-modal, .cards-dock, .lobby-frame, .talent-banner, .moba-action-row, .minimap-card, .hud-utility-drawer, #live-placement-hud, .shop-prompt, .shop-tooltip, .skill-panel, .death-actions, .skillbar-ability-tooltip, .ws-disconnect-banner, .hud-bottom-bar, .keybind-drawer, .keybind-drawer-backdrop, .field-guide-backdrop, .field-guide-modal';

  private onKeybindsChanged(): void {
    const storeCastMode = this.keybindStore.getCastMode();
    if (this.castController.getPreference() !== storeCastMode) {
      this.castController.setPreference(storeCastMode);
    }
    const interactKey = this.keybindStore.getInteractKeycap();
    this.btnOpenShop.title = `Fountain Shop [B] (buy at your fountain; [${interactKey}] opens a claimed landmark's shop)`;
    this.lastSkillbarSig = '';
    this.lastPartyRosterSig = '';
    this.lastInteractPromptSig = '';
    this.shopPromptKey = '';
    this.eventCardsDockGuard.reset();
    if (!this.lobbyOverlay.classList.contains('hidden')) {
      this.renderHeroSpotlight();
    }
    if (this.latestSnapshot && this.isCombatPhaseActive()) {
      this.renderInGameHUD(this.latestSnapshot);
      this.refreshShopUi();
    }
  }

  private bindSkillbarInteractions(): void {
    this.mobaSkillbarContainer.addEventListener('mouseover', (e) => {
      const slotEl = (e.target as HTMLElement | null)?.closest('.ability-slot') as HTMLElement | null;
      if (!slotEl || slotEl.classList.contains('ability-slot--empty')) return;
      const slot = slotEl.dataset.slot as ActionSlot | undefined;
      if (!slot) return;
      this.hoveredSkillSlot = slot;
      const vm = this.latestSlotViewModels.get(slot);
      if (vm?.tooltip) {
        this.skillbarTooltip.show(vm.tooltip, slotEl);
      }
    });

    this.mobaSkillbarContainer.addEventListener('mouseleave', () => {
      this.hoveredSkillSlot = null;
      this.skillbarTooltip.hide();
    });

    this.mobaSkillbarContainer.addEventListener('click', (e) => {
      e.stopPropagation();
      const slotEl = (e.target as HTMLElement | null)?.closest('.ability-slot') as HTMLElement | null;
      if (!slotEl || slotEl.classList.contains('ability-slot--empty')) return;
      const slot = slotEl.dataset.slot as ActionSlot | undefined;
      if (!slot || slot === 'lmb') return;
      this.handleSlotPress(slot, 'skillbar_click');
    });
  }

  private getSlotMetadata(me: PlayerState, slot: CastableSlot) {
    const heroMeta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;
    const sock = buildActionSockets(heroMeta.abilities).find((s) => s.slot === slot);
    const ability = sock?.ability ?? null;
    const cooldownRemaining = sock ? socketCooldown(sock, me.cooldowns) : 0;
    const unlocked = !(slot === 'r' && me.level < LEVEL_SCALING_CONFIG.ultimateUnlockLevel);
    return { ability, cooldownRemaining, unlocked };
  }

  private handleSlotPress(slot: CastableSlot, source: AimTriggerSource, code?: string): void {
    const me = this.getPredictedLocalPlayer() ?? this.getLocalPlayer();
    if (!me || me.isPlacingTile || !this.isCombatPhaseActive() || me.respawnTimer > 0 || me.extracted) {
      return;
    }
    const { ability, cooldownRemaining, unlocked } = this.getSlotMetadata(me, slot);
    const res = this.castController.beginSlotPress({
      slot,
      ability,
      cooldownRemaining,
      unlocked,
      nowMs: performance.now(),
      source,
      code,
    });
    if (res.action === 'cast' && res.triggerKey) {
      this.triggerAbilityKey(res.triggerKey, source === 'skillbar_click');
    }
    this.renderMobaSkillbar(me);
  }

  private handleSlotRelease(slot: CastableSlot, code?: string): void {
    const me = this.getPredictedLocalPlayer() ?? this.getLocalPlayer();
    if (!me || me.isPlacingTile || !this.isCombatPhaseActive() || me.respawnTimer > 0 || me.extracted) {
      this.castController.cancelAim();
      return;
    }
    const { cooldownRemaining, unlocked } = this.getSlotMetadata(me, slot);
    const res = this.castController.endSlotPress({
      slot,
      cooldownRemaining,
      unlocked,
      nowMs: performance.now(),
      code,
    });
    if (res.action === 'cast' && res.triggerKey) {
      this.triggerAbilityKey(res.triggerKey);
    }
    this.renderMobaSkillbar(me);
  }

  private executePriorityInteract(allowShopToggle: boolean): void {
    const prompt = this.activeInteractPrompt;
    if (!prompt || prompt.disabled) {
      this.socket.emit('open_chest');
      return;
    }
    if (prompt.kind === 'waystone_chest' || prompt.kind === 'set_piece') {
      this.socket.emit('open_chest');
      return;
    }
    if (prompt.kind === 'landmark_shop' && allowShopToggle && prompt.shopId) {
      if (this.shopPanel.openShopId === prompt.shopId && this.shopPanel.openTileId === prompt.tileId) {
        this.shopPanel.close();
      } else {
        this.openShop(prompt.shopId, prompt.tileId, Boolean(prompt.forwardShop));
      }
    }
  }

  private boundActionToCastSlot(action: RebindableAction): CastableSlot | null {
    switch (action) {
      case 'ability2':
        return 'w';
      case 'ability3':
        return 'e';
      case 'ultimate':
        return 'r';
      default:
        return null;
    }
  }

  private executeBoundAction(
    action: RebindableAction,
    me: PlayerState,
    isRepeat: boolean,
    event?: Event,
    source: AimTriggerSource = 'key',
    code?: string
  ): void {
    const castSlot = this.boundActionToCastSlot(action);
    if (castSlot) {
      if (!isRepeat) {
        this.handleSlotPress(castSlot, source, code);
      }
    } else if (action === 'interact') {
      this.executePriorityInteract(!isRepeat);
    } else if (action === 'eventCard1') {
      if (!isRepeat && me.cards[0]) {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: me.cards[0].id });
      }
    } else if (action === 'eventCard2') {
      if (!isRepeat && me.cards[1]) {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: me.cards[1].id });
      }
    }
    if (event && event instanceof KeyboardEvent && event.code === 'Space') {
      event.preventDefault();
    }
  }

  private toggleSkillTree(): void {
    const me = this.getLocalPlayer();
    if (!me || !this.isCombatPhaseActive() || me.isPlacingTile) return;
    this.skillTreePanel.toggle(me);
    if (this.latestSnapshot) this.renderUI(this.latestSnapshot);
  }

  private bindInputEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (this.keybindDrawer?.isCapturing()) return;
      if (
        document.activeElement === this.heroNameInput ||
        document.activeElement === this.joinRoomInput
      ) {
        return;
      }
      this.keysPressed.add(e.code);

      if (e.code === 'Escape' && this.keybindDrawer?.isOpen()) {
        e.preventDefault();
        this.keybindDrawer.close();
        return;
      }
      if (e.code === 'Escape' && this.fieldGuideModal.isOpen()) {
        e.preventDefault();
        this.fieldGuideModal.close();
        return;
      }
      if (e.key === '?' && !e.repeat) {
        e.preventDefault();
        this.fieldGuideModal.toggle();
        return;
      }
      if (e.code === 'Escape' && this.shopPanel.isOpen()) {
        e.preventDefault();
        this.shopPanel.close();
        return;
      }
      if (e.code === 'Escape' && this.skillTreePanel.isOpen()) {
        e.preventDefault();
        this.skillTreePanel.close();
        return;
      }
      if (e.code === 'Escape' && this.castController.cancelAim()) {
        e.preventDefault();
        const meNow = this.getLocalPlayer();
        if (meNow) this.renderMobaSkillbar(meNow);
        return;
      }

      if (!this.latestSnapshot) return;

      // 1. Pre-Match Deck Vote keyboard shortcuts
      if (this.latestSnapshot.phase === 'deck_vote') {
        const nav = {
          moveDirX: (e.code === 'ArrowRight' || e.code === 'KeyD'
            ? 1
            : e.code === 'ArrowLeft' || e.code === 'KeyA'
              ? -1
              : 0) as -1 | 0 | 1,
          moveDirZ: 0 as const,
          rotateDelta: 0 as const,
          cycleCardDelta: 0 as const,
          confirm: e.code === 'Enter' || e.code === 'Space',
        };
        if (nav.moveDirX !== 0 || nav.confirm) {
          e.preventDefault();
          this.deckVoteOverlay.handleOverlayNav(nav, this.latestSnapshot, this.localPlayerId);
        }
        return;
      }

      // 2. Live 3D Overhead Tile Placement (Opening Draft OR In-Game Invincible Frozen Placement)
      if (this.isPlacementOverlayActive()) {
        if (e.code === 'KeyC') {
          e.preventDefault();
          this.dungeonScene.resetPlacementPan();
          return;
        }
        if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
          const idx = e.code === 'Digit1' ? 0 : e.code === 'Digit2' ? 1 : 2;
          this.socket.emit('select_draft_option', { optionIndex: idx });
          return;
        }
        const nav = {
          moveDirX: (e.code === 'ArrowRight' || e.code === 'KeyD'
            ? 1
            : e.code === 'ArrowLeft' || e.code === 'KeyA'
              ? -1
              : 0) as -1 | 0 | 1,
          moveDirZ: (e.code === 'ArrowDown' || e.code === 'KeyS'
            ? 1
            : e.code === 'ArrowUp' || e.code === 'KeyW'
              ? -1
              : 0) as -1 | 0 | 1,
          rotateDelta: (e.code === 'KeyT'
            ? 1
            : e.code === 'KeyQ'
              ? -1
              : 0) as -1 | 0 | 1,
          cycleCardDelta: 0 as const,
          confirm: e.code === 'Enter' || e.code === 'Space',
        };
        if (
          nav.moveDirX !== 0 ||
          nav.moveDirZ !== 0 ||
          nav.rotateDelta !== 0 ||
          nav.confirm
        ) {
          e.preventDefault();
          this.tilePlacementOverlay.handleOverlayNav(
            nav,
            this.latestSnapshot,
            this.localPlayerId
          );
        }
        return;
      }

      // 3. Active Gameplay Combat & Interact shortcuts
      if (!this.isCombatPhaseActive()) return;
      const me = this.getLocalPlayer();
      if (!me || me.isPlacingTile) return;

      const boundAction = this.keybindStore.resolveActionForKey(e.code);
      if (boundAction) {
        this.executeBoundAction(boundAction, me, e.repeat, e, 'key', e.code);
      } else if (e.code === 'KeyQ') {
        if (!e.repeat) this.handleSlotPress('q', 'key', e.code);
      } else if (e.code === 'KeyB') {
        if (!e.repeat) this.toggleFountainShop();
      } else if (e.code === 'KeyK') {
        if (!e.repeat) this.toggleSkillTree();
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        this.minimapWidget.toggleExpanded();
      } else if (e.code === 'Digit1' || e.code === 'Digit2') {
        if (!e.repeat) {
          const pathId = e.code === 'Digit1' ? 'A' : 'B';
          const nextNode = nextLearnableOnPath(me, pathId);
          if (nextNode) {
            this.socket.emit('unlock_skill_node', { nodeId: nextNode.id });
          } else if (unspentSkillPoints(me) > 0) {
            SoundEffects.playShopDenied();
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysPressed.delete(e.code);
      const boundAction = this.keybindStore.resolveActionForKey(e.code);
      const boundSlot = boundAction ? this.boundActionToCastSlot(boundAction) : null;
      if (boundSlot) {
        this.handleSlotRelease(boundSlot, e.code);
      } else if (e.code === 'KeyQ') {
        this.handleSlotRelease('q', e.code);
      }
    });

    window.addEventListener('mousemove', (e) => {
      const target = e.target;
      const overHud = Boolean(
        target instanceof Element && target.closest(GameClient.HUD_CHROME_SELECTOR)
      );
      this.isPointerOverHud = overHud;
      this.dungeonScene.setPointerOverHud(overHud);
      if (!overHud && this.isCombatPhaseActive() && !this.isPlacementOverlayActive()) {
        const me = this.getPredictedLocalPlayer() ?? this.getLocalPlayer();
        if (me && !me.isPlacingTile && me.respawnTimer <= 0) {
          this.lastPlayfieldAim = this.dungeonScene.getAimRayForPlayer(me);
        }
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (this.keybindDrawer?.isCapturing()) return;
      if (this.isPlacementOverlayActive() || !this.isCombatPhaseActive()) return;
      const target = e.target;
      if (target instanceof Element && target.closest(GameClient.HUD_CHROME_SELECTOR)) {
        return;
      }
      const me = this.getLocalPlayer();
      if (!me || me.isPlacingTile) return;

      this.mouseButtonsPressed.add(e.button);
      if (e.button === 0) {
        if (this.castController.isClickArmedIndicator()) {
          const armedSlot = this.castController.getAimingSlot();
          if (armedSlot) {
            const { cooldownRemaining, unlocked } = this.getSlotMetadata(me, armedSlot);
            const res = this.castController.confirmArmedIndicator(
              cooldownRemaining,
              unlocked,
              performance.now()
            );
            if (res?.action === 'cast' && res.triggerKey) {
              this.triggerAbilityKey(res.triggerKey);
            }
            this.renderMobaSkillbar(me);
          }
          return;
        }
        if (this.castController.cancelAim()) {
          // Opposite mouse button cancels active indicator without accidentally firing LMB
          this.renderMobaSkillbar(me);
          return;
        }
        this.mouseDownLeft = true;
      }
      if (e.button === 2) {
        if (this.castController.isAiming() && this.castController.getAimSource() !== 'rmb') {
          // Opposite mouse button cancels active keyboard/skillbar indicator without firing RMB
          this.castController.cancelAim();
          this.renderMobaSkillbar(me);
          return;
        }
        this.mouseDownRight = true;
      }
      const mouseAction = this.keybindStore.resolveActionForMouseButton(e.button);
      if (mouseAction) {
        if (e.button >= 3) e.preventDefault();
        this.executeBoundAction(
          mouseAction,
          me,
          false,
          e,
          e.button === 2 ? 'rmb' : 'key',
          `Mouse${e.button}`
        );
      }
    });

    window.addEventListener('mouseup', (e) => {
      this.mouseButtonsPressed.delete(e.button);
      if (e.button === 0) this.mouseDownLeft = false;
      if (e.button === 2) this.mouseDownRight = false;
      const mouseAction = this.keybindStore.resolveActionForMouseButton(e.button);
      const boundSlot = mouseAction ? this.boundActionToCastSlot(mouseAction) : null;
      if (boundSlot) {
        this.handleSlotRelease(boundSlot, `Mouse${e.button}`);
      }
    });

    window.addEventListener('auxclick', (e) => {
      if (e.button >= 3 && this.keybindStore.resolveActionForMouseButton(e.button)) {
        e.preventDefault();
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
    attachInputResetListeners(window, document, () => this.resetStuckInputs());

    setInterval(() => this.pollAndSendInput(), 1000 / 30);
  }

  private getPredictedLocalPlayer(): PlayerState | undefined {
    const me = this.getLocalPlayer();
    if (!me) return undefined;
    return this.movementPredictor.applyToPlayerState(me);
  }

  private resetStuckInputs(): void {
    this.keysPressed.clear();
    this.mouseButtonsPressed.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.latestGamepadAim = null;
    this.lastGamepadMoveX = 0;
    this.lastGamepadMoveZ = 0;
    this.castController.clearAll();
    this.hoveredSkillSlot = null;
    this.skillbarTooltip?.hide();

    if (!this.latestSnapshot || !this.localPlayerId || !this.isCombatPhaseActive()) return;
    const me = this.getPredictedLocalPlayer() ?? this.getLocalPlayer();
    if (!me || me.isPlacingTile || me.respawnTimer > 0 || me.extracted) return;

    const aimRay = this.dungeonScene.getAimRayForPlayer(me);
    const zeroPayload = createZeroedCombatInput(++this.inputSeq, aimRay);
    this.movementPredictor.recordInput(zeroPayload, this.latestSnapshot, this.localPlayerId);
    this.socket.emit('player_input', zeroPayload);
  }

  private triggerAbilityKey(
    key: 'KeyQ' | 'KeyW' | 'KeyE' | 'KeyR',
    fromSkillbarClick = false
  ): void {
    const me = this.getPredictedLocalPlayer() ?? this.getLocalPlayer();
    if (!me || me.isPlacingTile || !this.isCombatPhaseActive()) return;
    let aimRay = this.latestGamepadAim || this.dungeonScene.getAimRayForPlayer(me);
    // Mis-aim guard: when triggered by clicking the bottom skillbar, use last valid playfield aim
    // (or hero facing) instead of firing straight toward the bottom of the screen.
    if (fromSkillbarClick || this.isPointerOverHud) {
      aimRay = this.latestGamepadAim ||
        this.lastPlayfieldAim || {
          aimAngle: me.aimAngle,
          aimWorldX: Number((me.x + Math.sin(me.aimAngle) * 6).toFixed(2)),
          aimWorldZ: Number((me.z + Math.cos(me.aimAngle) * 6).toFixed(2)),
        };
    }
    const kbMove = computeIsometricMoveVector(this.keysPressed);
    const kbMoving = Math.hypot(kbMove.moveX, kbMove.moveZ) > 0.05;
    const moveX = kbMoving ? kbMove.moveX : this.lastGamepadMoveX;
    const moveZ = kbMoving ? kbMove.moveZ : this.lastGamepadMoveZ;
    this.socket.emit('ability_trigger', {
      key,
      aimAngle: aimRay.aimAngle,
      aimWorldX: aimRay.aimWorldX,
      aimWorldZ: aimRay.aimWorldZ,
      moveX,
      moveZ,
    });
  }

  private pollAndSendInput(): void {
    if (!this.latestSnapshot) return;
    const nowMs = performance.now();

    // 1. Gamepad polling for Pre-Match Deck Vote
    if (this.latestSnapshot.phase === 'deck_vote') {
      const nav = this.inputManager.pollOverlayActions(nowMs);
      this.deckVoteOverlay.handleOverlayNav(nav, this.latestSnapshot, this.localPlayerId);
      return;
    }

    // 2. Gamepad polling for Split-Screen Tile Placement (Opening Draft OR In-Game Frozen)
    if (this.isPlacementOverlayActive()) {
      const nav = this.inputManager.pollOverlayActions(nowMs);
      this.tilePlacementOverlay.handleOverlayNav(
        nav,
        this.latestSnapshot,
        this.localPlayerId
      );
      return;
    }

    if (!this.isCombatPhaseActive()) return;

    const localPlayer = this.getLocalPlayer();
    if (!localPlayer || localPlayer.isPlacingTile) return;
    const predictedPlayer = this.getPredictedLocalPlayer() ?? localPlayer;

    // Screen-relative WASD mapped cleanly onto the 45° isometric diamond camera basis:
    //   Screen-Right (+D) -> (+1/√2, +1/√2), Screen-Up (+W) -> (+1/√2, -1/√2)
    const { moveX, moveZ } = computeIsometricMoveVector(this.keysPressed);

    const gp = this.inputManager.pollCombatGamepad(predictedPlayer);
    this.lastGamepadMoveX = gp.active ? gp.moveX : 0;
    this.lastGamepadMoveZ = gp.active ? gp.moveZ : 0;
    const mouseAim = this.dungeonScene.getAimRayForPlayer(predictedPlayer);
    this.latestGamepadAim = gp.active && gp.hasAimStick
      ? { aimAngle: gp.aimAngle, aimWorldX: gp.aimWorldX, aimWorldZ: gp.aimWorldZ }
      : null;

    // Gamepad discrete triggers (Talents / Event Cards / Priority [F] Interact)
    if (gp.justPressedInteract) {
      this.executePriorityInteract(true);
    }
    if (gp.justPressedDpadLeft) {
      if (localPlayer.cards[0]) {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: localPlayer.cards[0].id });
      }
    }
    if (gp.justPressedDpadRight) {
      if (localPlayer.cards[1]) {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: localPlayer.cards[1].id });
      }
    }

    // Flush 100ms cooldown-tail input buffer as soon as ability comes off cooldown
    const bufferedTrigger = this.castController.consumeBufferedCast(
      predictedPlayer.cooldowns,
      predictedPlayer.level,
      LEVEL_SCALING_CONFIG.ultimateUnlockLevel,
      nowMs
    );
    if (bufferedTrigger) {
      this.triggerAbilityKey(bufferedTrigger);
    }

    const canHoldCast = (slot: CastableSlot): boolean => {
      if (this.castController.isAiming()) return false;
      const { ability } = this.getSlotMetadata(predictedPlayer, slot);
      return resolveEffectiveCastMode(ability, this.castController.getPreference()) === 'instant';
    };

    const payload = this.inputManager.mergeCombatInput(
      moveX,
      moveZ,
      mouseAim,
      {
        primaryAttack: this.mouseDownLeft && !this.isPointerOverHud && !this.castController.isAiming(),
        abilityQ: this.keysPressed.has('KeyQ') && canHoldCast('q'),
        abilityW:
          this.keybindStore.isActionHeld('ability2', this.keysPressed, this.mouseButtonsPressed) &&
          canHoldCast('w'),
        abilityE:
          this.keybindStore.isActionHeld('ability3', this.keysPressed, this.mouseButtonsPressed) &&
          canHoldCast('e'),
        abilityR:
          this.keybindStore.isActionHeld('ultimate', this.keysPressed, this.mouseButtonsPressed) &&
          canHoldCast('r'),
        interact:
          this.keybindStore.isActionHeld('interact', this.keysPressed, this.mouseButtonsPressed) &&
          this.activeInteractPrompt?.kind !== 'landmark_shop',
      },
      gp
    );
    payload.seq = ++this.inputSeq;

    if (this.localPlayerId) {
      this.movementPredictor.recordInput(payload, this.latestSnapshot, this.localPlayerId);
    }
    this.socket.emit('player_input', payload);
  }

  private bindSocketEvents(): void {
    this.socket.on('connect', () => {
      this.connectionIndicator.textContent = `Connected • Room ${this.currentRoomCode}`;
      this.connectionIndicator.style.color = '#8ee094';
      this.disconnectBanner.showReconnected();
    });

    this.socket.on('disconnect', (reason: string) => {
      this.connectionIndicator.textContent = 'Disconnected';
      this.connectionIndicator.style.color = '#e35d44';
      this.disconnectBanner.showDisconnected(reason);
      this.keysPressed.clear();
      this.mouseButtonsPressed.clear();
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.latestGamepadAim = null;
      this.lastGamepadMoveX = 0;
      this.lastGamepadMoveZ = 0;
      this.castController.clearAll();
      this.hoveredSkillSlot = null;
      this.skillbarTooltip?.hide();
      this.movementPredictor.reset();
    });

    this.socket.io.on('reconnect_attempt', (attempt: number) => {
      this.disconnectBanner.updateReconnectAttempt(attempt);
    });

    this.socket.on('connect_error', (err: Error) => {
      if (err && err.message === 'UNAUTHORIZED') {
        const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login?next=${nextUrl}`;
      }
    });

    this.socket.on(
      'welcome',
      (data: {
        playerId: string;
        roomCode: string;
        hostPlayerId?: string | null;
        snapshot: WorldSnapshot;
      }) => {
        this.localPlayerId = data.playerId;
        this.hostPlayerId = data.hostPlayerId ?? null;
        this.disconnectBanner.showReconnected();
        this.tileCache.resolve(data.snapshot);
        this.latestSnapshot = data.snapshot;
        this.movementPredictor.reset();
        this.movementPredictor.reconcile(data.snapshot, this.localPlayerId, performance.now());
        if (data.roomCode) {
          this.syncUrlToRoomCode(data.roomCode);
        }

        const me = data.snapshot.players.find((p) => p.id === this.localPlayerId);
        if (me) {
          this.heroNameInput.value = me.name;
          this.selectedClass = me.heroClass;
          this.isReady = me.ready;
          this.updateClassCardSelection();
        }
        this.syncHostControls();
        this.socket.emit('lobby_update', { relicId: loadMetaProfile().equippedRelicId });
        this.renderUI(data.snapshot);
      }
    );

    this.socket.on('room_host_changed', (data: { hostPlayerId?: string | null }) => {
      this.hostPlayerId = data?.hostPlayerId ?? null;
      this.syncHostControls();
    });

    this.socket.on(TILES_SYNC_EVENT, (payload: TilesSyncPayload) => {
      this.tileCache.applySync(payload);
      // Point the snapshot we already hold at the new tiles so the map updates without waiting a tick.
      // (Not resolve(): that would read the held snapshot's old tile array as fresh data.)
      if (this.latestSnapshot) {
        this.tileCache.refresh(this.latestSnapshot);
        const meNow =
          this.latestSnapshot.players.find((pl) => pl.id === this.localPlayerId) ?? null;
        this.contraptionAudio.sync(this.latestSnapshot, meNow);
      }
    });

    this.socket.on('world_snapshot', (wire: WorldSnapshotWire) => {
      setMatchDeckId(wire.lockedDeckId ?? null);
      // Static tiles come from tiles_sync; the cache fills them in and applies this tick's live fields
      const snapshot = this.tileCache.resolve(wire);
      this.latestSnapshot = snapshot;
      if (this.localPlayerId) {
        this.movementPredictor.reconcile(snapshot, this.localPlayerId, performance.now());
      }
      this.narrator?.setPhase(snapshot.phase);
      if (snapshot.roomCode && snapshot.roomCode !== this.currentRoomCode) {
        this.syncUrlToRoomCode(snapshot.roomCode);
      }
      const me = snapshot.players.find((p) => p.id === this.localPlayerId);
      if (me) {
        this.isReady = me.ready;
        if (
          document.activeElement !== this.heroNameInput &&
          this.heroNameInput.value !== me.name
        ) {
          this.heroNameInput.value = me.name;
        }
      }
      const meForFx = snapshot.players.find((pl) => pl.id === this.localPlayerId) ?? null;
      this.floatingCombatText.spawnFromSnapshot(
        snapshot.floatingEvents,
        this.dungeonScene.camera,
        this.localPlayerId,
        meForFx ? { x: meForFx.x, z: meForFx.z } : null
      );
      this.contraptionAudio.sync(snapshot, meForFx);
      if (snapshot.soundEvents && snapshot.soundEvents.length > 0) {
        this.processSnapshotAudio(snapshot);
      }
      this.renderUI(snapshot);
    });

    this.socket.on(NARRATOR_CUE_EVENT, (packet: NarratorCuePacket) => this.narrator.handleCue(packet));

    this.socket.on('shop_result', (res: ShopResultPayload) => {
      if (!res || !res.itemId) return;
      this.shopPanel.handleResult(res);
    });

    this.socket.on('skill_result', (res: SkillNodeResultPayload) => {
      if (!res || !res.nodeId) return;
      this.skillTreePanel.handleResult(res);
    });

    this.socket.on('match:telemetry', (report: MatchTelemetryReport) => {
      if (!report || !report.matchId) return;
      this.latestTelemetryReport = report;
      saveTelemetryReportToLocalStorage(report);
      this.refreshLobbyTelemetryBadge();
    });
  }

  private refreshLobbyTelemetryBadge(): void {
    const stored = loadStoredTelemetryReports();
    if (this.lobbyTelemetryCount) {
      this.lobbyTelemetryCount.textContent = `${stored.length}`;
    }
  }

  private async handleExportTelemetry(
    buttonEl: HTMLButtonElement,
    isLobbyButton: boolean
  ): Promise<void> {
    const originalHtml = buttonEl.innerHTML;
    let payload: MatchTelemetryReport | MatchTelemetryReport[] | null = isLobbyButton
      ? loadStoredTelemetryReports()
      : this.latestTelemetryReport || getLatestTelemetryReport();

    if (!payload || (Array.isArray(payload) && payload.length === 0)) {
      try {
        const res = await fetch('/api/telemetry/matches?limit=20');
        if (res.ok) {
          const data = await res.json();
          if (data?.matches?.length > 0) {
            const firstId = data.matches[0].matchId;
            const fullRes = await fetch(`/api/telemetry/matches/${encodeURIComponent(firstId)}`);
            if (fullRes.ok) {
              const fullReport = (await fullRes.json()) as MatchTelemetryReport;
              saveTelemetryReportToLocalStorage(fullReport);
              this.latestTelemetryReport = fullReport;
              this.refreshLobbyTelemetryBadge();
              payload = isLobbyButton ? loadStoredTelemetryReports() : fullReport;
            }
          }
        }
      } catch {
        // Ignore network fallback failure
      }
    }

    if (!payload || (Array.isArray(payload) && payload.length === 0)) {
      buttonEl.textContent = 'No Match Telemetry Yet';
      setTimeout(() => {
        buttonEl.innerHTML = originalHtml;
      }, 1800);
      return;
    }

    await copyTelemetryJsonToClipboard(payload);
    const fname = Array.isArray(payload)
      ? `procedura_telemetry_history_${payload.length}.json`
      : `${payload.matchId}.json`;
    downloadTelemetryJsonFile(payload, fname);

    buttonEl.textContent = 'Copied & Exported JSON!';
    setTimeout(() => {
      buttonEl.innerHTML = originalHtml;
      this.refreshLobbyTelemetryBadge();
    }, 1800);
  }

  private handleAudioEvent(ev: GameAudioEvent, isLocalEv: boolean, isNear: boolean, fallbackHero: HeroId): void {
    const heroClass = ev.heroId || fallbackHero;
    switch (ev.kind) {
      case 'attack':
        if (isNear) SoundEffects.playAttack(heroClass);
        break;
      case 'ability_q':
        if (isNear) SoundEffects.playAbility(heroClass, 'q');
        break;
      case 'ability_w':
        if (isNear) SoundEffects.playAbility(heroClass, 'w');
        break;
      case 'ability_e':
        if (isNear) SoundEffects.playAbility(heroClass, 'e');
        break;
      case 'ability_r':
        if (isNear) SoundEffects.playAbility(heroClass, 'r');
        break;
      case 'tonic_hiccup':
        if (isLocalEv || isNear) SoundEffects.playTonicHiccup();
        break;
      case 'self_burn':
        if (isLocalEv || isNear) SoundEffects.playSelfBurn();
        break;
      case 'boot_jingle':
        if (isLocalEv || isNear) SoundEffects.playBootJingle();
        break;
      case 'labor_strike':
        if (isLocalEv || isNear) SoundEffects.playLaborStrike();
        break;
      case 'luggage_creak':
        if (isLocalEv || isNear) SoundEffects.playLuggageCreak();
        break;
      case 'hit_enemy':
        if (isLocalEv || !ev.playerId || isNear) SoundEffects.playHitConfirm(false);
        break;
      case 'hit_crit':
        if (isLocalEv || !ev.playerId || isNear) SoundEffects.playHitConfirm(true);
        break;
      case 'hit_player':
        if (isLocalEv) SoundEffects.playPlayerHurt(ev.text === 'heavy');
        break;
      case 'enemy_death':
        if (isLocalEv || isNear) SoundEffects.playEnemyDeath(ev.text === 'boss');
        break;
      case 'enemy_ranged':
        if (isNear) SoundEffects.playEnemyRangedCast();
        break;
      case 'spawner_destroy':
        if (isNear) SoundEffects.playSpawnerDestroy();
        break;
      case 'heal':
        if (isLocalEv || isNear) SoundEffects.playHeal();
        break;
      case 'loot':
        if (isLocalEv) SoundEffects.playLoot(ev.text);
        break;
      case 'level_up':
        if (isLocalEv) SoundEffects.playLevelUp();
        break;
      case 'chest_spawn':
        SoundEffects.playChestSpawn();
        break;
      case 'chest_locked':
        if (isLocalEv || isNear) SoundEffects.playChestWardLocked();
        break;
      case 'chest_unlocked':
        SoundEffects.playChestWardBroken();
        break;
      case 'chest_channel':
        if (isLocalEv) SoundEffects.playChestChannel();
        break;
      case 'chest_interrupt':
        if (isLocalEv) SoundEffects.playChestInterrupt();
        break;
      case 'chest_open':
        SoundEffects.playChestOpen();
        break;
      case 'tile_placed': {
        const [role, deck] = (ev.text ?? '').split('|');
        const resolvedDeck =
          (deck as DeckThemeId) || this.latestSnapshot?.lockedDeckId || undefined;
        SoundEffects.playTilePlaced(role || undefined, resolvedDeck);
        break;
      }
      case 'landmark_awaken':
        SoundEffects.playLandmarkAwaken();
        break;
      case 'war_drum':
        if (isLocalEv || isNear) SoundEffects.playWarDrum();
        break;
      case 'arcane_obelisk':
        if (isLocalEv || isNear) SoundEffects.playArcaneObelisk();
        break;
      case 'cinder_vent':
        if (isNear) SoundEffects.playCinderVentErupt();
        break;
      case 'briar_snare':
        if (isNear) SoundEffects.playBriarSnare();
        break;
      case 'fog_corrupt':
        SoundEffects.playFogCorrupt();
        break;
      case 'fog_cleared':
        SoundEffects.playFogCleared();
        break;
      case 'fog_burn':
        if (isLocalEv) SoundEffects.playFogBurn();
        break;
      case 'boss_spawn':
        SoundEffects.playBossSpawn();
        break;
      case 'drawbridge_horn':
        SoundEffects.playDrawbridgeHorn();
        break;
      case 'extraction_horn':
        SoundEffects.playExtractionHorn();
        break;
      case 'zeppelin_horn':
        SoundEffects.playZeppelinHorn();
        break;
      case 'card_cast':
        if (isNear) SoundEffects.playCardCast();
        break;
      case 'hero_voice':
        break;
      case 'shop_buy':
        // The local buyer already hears it from 'shop_result'
        if (!isLocalEv && isNear) SoundEffects.playShopBuy();
        break;
      case 'shop_denied':
        if (!isLocalEv && isNear) SoundEffects.playShopDenied();
        break;
      case 'turret_lock':
        // Only the hero the ballista locked onto hears the warning
        if (isLocalEv || (this.localPlayerId !== null && ev.text === this.localPlayerId)) {
          SoundEffects.playTurretLock();
        }
        break;
    }
  }

  private processSnapshotAudio(snapshot: WorldSnapshot): void {
    const events = snapshot.soundEvents;
    if (!events || events.length === 0) return;
    const me = this.getLocalPlayer();
    const fallbackHero: HeroId = me?.heroClass || this.selectedClass;

    for (const ev of events) {
      if (this.seenSoundIds.has(ev.id)) continue;
      this.seenSoundIds.add(ev.id);
      this.seenSoundQueue.push(ev.id);
      if (this.seenSoundQueue.length > 300) {
        const oldest = this.seenSoundQueue.shift();
        if (oldest) this.seenSoundIds.delete(oldest);
      }

      const isLocalEv = Boolean(me && ev.playerId === me.id);
      const isNear = isLocalEv || !me || Math.hypot(ev.x - me.x, ev.z - me.z) <= 32;

      this.handleAudioEvent(ev, isLocalEv, isNear, fallbackHero);

      // Other heroes' voices play ONLY if nearby (<= 22m) AND visible on screen
      const voiceAllowed =
        isLocalEv ||
        !ev.playerId ||
        (Boolean(me) &&
          Math.hypot(ev.x - me!.x, ev.z - me!.z) <= 22 &&
          this.dungeonScene.isWorldPointOnScreen(ev.x, ev.z));

      if (ev.voiceCategory && voiceAllowed) {
        this.voiceSystem.speak(
          ev.heroId || fallbackHero,
          ev.voiceCategory as VoiceCategory,
          ev.priority ?? 'med',
          ev.kind === 'hero_voice' ? ev.text : undefined
        );
      }
    }
  }

  private renderUI(snapshot: WorldSnapshot): void {
    const inLobby = snapshot.phase === 'lobby';
    const inDeckVote = snapshot.phase === 'deck_vote';
    const inOpeningDraft = snapshot.phase === 'opening_draft';
    const inCountdown = snapshot.phase === 'countdown';
    const isGameOver = snapshot.phase === 'gameover';
    const inActivePlay =
      snapshot.phase === 'playing' ||
      snapshot.phase === 'miniboss' ||
      snapshot.phase === 'extraction';

    this.lobbyOverlay.classList.toggle('hidden', !inLobby);
    this.hudOverlay.classList.toggle('hidden', !inActivePlay);
    this.scoreboardOverlay.classList.toggle('hidden', !isGameOver);
    if (!inActivePlay) {
      this.hoveredSkillSlot = null;
      this.castController.clearAll();
      this.skillbarTooltip.hide();
    }
    this.worldCountdownOverlay.classList.toggle('hidden', !inCountdown);
    this.heroPreviewStage.setActive(
      inLobby && this.activeLobbyTab === 'play' && this.spotlightViewMode === '3d'
    );
    if (!inLobby) {
      this.hideLobbyTooltip();
    }

    this.deckVoteOverlay.sync(snapshot, this.localPlayerId);
    this.tilePlacementOverlay.sync(
      snapshot,
      this.localPlayerId,
      this.inputManager.getGamepadLabel()
    );

    if (inLobby) {
      this.lastCountdownInt = -1;
      this.lastLocalLevel = 1;
      this.lastChosenTalentCount = 0;
      this.tierSeen.clear();
      this.lastTierTileId = null;
      this.contraptionAudio.reset();
      this.matchPayoutRecorded = false;
      this.eventCardsDockGuard.reset();
      this.finalScoreboardGuard.reset();
      this.metaPayoutCard.classList.add('hidden');
      this.prevCooldowns = { q: 0, w: 0, e: 0, r: 0 };
      this.floatingCombatText.updateHealthVignette(1, false);
      this.renderLobbyUI(snapshot);
    } else if (inCountdown) {
      this.floatingCombatText.updateHealthVignette(1, false);
      this.renderWorldCountdown(snapshot);
    } else if (isGameOver) {
      this.floatingCombatText.updateHealthVignette(1, false);
      this.renderFinalScoreboard(snapshot);
    } else if (inActivePlay) {
      if (this.lastCountdownInt !== 0) {
        this.lastCountdownInt = 0;
        SoundEffects.playCountdownTick(true);
      }
      this.renderInGameHUD(snapshot);
    } else if (inDeckVote || inOpeningDraft) {
      this.lastCountdownInt = -1;
      this.floatingCombatText.updateHealthVignette(1, false);
    }
    if (!inActivePlay) {
      this.deathOverlay.update(undefined);
      this.skillTreePanel.close();
    }

    this.syncHostControls();

    // Runs after the HUD so it can see whether the chest prompt is showing
    this.updateShopUi(snapshot, inActivePlay ? this.getLocalPlayer() : undefined);
  }

  private hasOtherHumansInRoom(): boolean {
    const snap = this.latestSnapshot;
    if (!snap) return false;
    const roster = snap.teamRoster && snap.teamRoster.length > 0 ? snap.teamRoster : snap.players;
    return roster.some((p) => !p.isBot && p.id !== this.localPlayerId);
  }

  private isLocalHost(): boolean {
    if (!this.localPlayerId) return false;
    if (this.hostPlayerId) return this.hostPlayerId === this.localPlayerId;
    const snap = this.latestSnapshot;
    if (!snap) return false;
    const roster = snap.teamRoster && snap.teamRoster.length > 0 ? snap.teamRoster : snap.players;
    const firstHuman = roster.find((p) => !p.isBot);
    return Boolean(firstHuman && firstHuman.id === this.localPlayerId);
  }

  private syncHostControls(): void {
    if (!this.btnResetRoom) return;
    const showReset = this.isLocalHost() && this.hasOtherHumansInRoom();
    this.btnResetRoom.classList.toggle('hidden', !showReset);
  }

  private switchLobbyTab(tab: 'play' | 'vault'): void {
    this.activeLobbyTab = tab;
    this.hideLobbyTooltip();
    this.tabPlayExpedition.classList.toggle('active', tab === 'play');
    this.tabSanctumVault.classList.toggle('active', tab === 'vault');
    this.lobbyPlayView.classList.toggle('hidden', tab !== 'play');
    this.lobbyVaultView.classList.toggle('hidden', tab !== 'vault');
    this.heroPreviewStage.setActive(
      tab === 'play' &&
        this.spotlightViewMode === '3d' &&
        !this.lobbyOverlay.classList.contains('hidden')
    );
    if (tab === 'vault') {
      this.renderVaultUI();
    }
  }

  private syncLobbyPrestigeChips(): void {
    const profile = loadMetaProfile();
    const eqRelic = getEquippedRelic();
    const eqTitle = getEquippedTitle();
    this.lobbyCrownCount.textContent = `${profile.crowns}`;
    this.lobbyEquippedRelicName.textContent = eqRelic.name;
    this.lobbyEquippedTitle.textContent = eqTitle.name;
    this.lobbyEquippedTitle.style.color = eqTitle.badgeColor;
  }

  private renderVaultUI(): void {
    this.syncLobbyPrestigeChips();
    this.vaultPanel.render();
  }

  private renderWorldCountdown(snapshot: WorldSnapshot): void {
    const countInt = Math.max(1, Math.min(5, Math.ceil(snapshot.countdownSeconds)));
    if (countInt !== this.lastCountdownInt) {
      this.lastCountdownInt = countInt;
      SoundEffects.playCountdownTick(false);
    }
    this.worldCountdownDeck.textContent = `${snapshot.lockedDeckName.toUpperCase()} • ${snapshot.tiles.length} OPENING TILES FORGED`;
    this.worldCountdownNumber.textContent = `${countInt}`;
    this.worldCountdownSub.textContent =
      countInt === 1
        ? 'RELEASING HEROES INTO THE LIVING MIST!'
        : 'PART THE MIST • COLLECT RESOURCES • SURVIVE TO EXTRACT';
  }

  private renderLobbyUI(snapshot: WorldSnapshot): void {
    this.syncLobbyPrestigeChips();
    const eqTitle = getEquippedTitle();

    const localHero = this.getLocalPlayer();
    const myTeam = localHero?.team || 'crimson';
    this.btnTeamCrimson.classList.toggle('active', myTeam === 'crimson');
    this.btnTeamCobalt.classList.toggle('active', myTeam === 'cobalt');
    this.syncClassCardStates(snapshot);

    this.partyCountLabel.textContent = `${snapshot.players.length} / 4 (2v2)`;
    const partySlotsSig = `${buildLobbyPartySlotsSignature(snapshot.players, this.localPlayerId)}|${eqTitle.id}`;
    if (this.lobbyPartySlotsGuard.shouldRender(partySlotsSig)) {
      this.partySlotsContainer.innerHTML = '';

      for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
        const p = snapshot.players.find((pl) => pl.slotIndex === slotIdx);
        const slotEl = document.createElement('div');
        const slotTeam = p ? p.team : slotIdx < 2 ? 'crimson' : 'cobalt';
        const teamColor = slotTeam === 'crimson' ? '#D93829' : '#2B7CE9';
        const teamLabel = slotTeam === 'crimson' ? 'CRIMSON' : 'COBALT';

        if (p) {
          const isMe = p.id === this.localPlayerId;
          const meta = HERO_ROSTER[p.heroClass] || HERO_ROSTER.garrik;
          slotEl.className = `party-slot ${p.ready ? 'is-locked' : ''}`;
          slotEl.style.setProperty('--slot-accent', teamColor);
          slotEl.innerHTML = `
            <div class="slot-player-lead">
              <div class="${VICTORIAN_PORTRAIT_FRAME_CLASS} slot-portrait-thumb ${p.ready ? 'is-locked' : ''}" style="border-color: ${teamColor};">
                <img src="${PortraitCache.getUrl(p.heroClass)}" alt="${this.escapeHtml(meta.name)}" />
              </div>
              <div class="slot-player-info">
                <span class="slot-player-name">${this.escapeHtml(p.name)} ${isMe ? '<span style="color:#d4a857;font-size:0.74rem;">(You)</span>' : ''} <span style="color:${teamColor};font-size:0.68rem;font-weight:800;margin-left:4px;">[${teamLabel}]</span>${isMe ? `<span class="prestige-title-tag" style="color:${eqTitle.badgeColor};">${this.escapeHtml(eqTitle.name)}</span>` : ''}</span>
                <span class="slot-player-class" style="color: ${meta.accentColor};">${meta.shortName} &bull; ${meta.shortRole}</span>
              </div>
            </div>
            <span class="slot-status-badge ${p.ready ? 'ready' : 'waiting'}">
              ${p.ready ? 'Locked' : 'Picking'}
            </span>
          `;
        } else {
          slotEl.className = 'party-slot empty';
          slotEl.style.setProperty('--slot-accent', teamColor);
          slotEl.innerHTML = `
            <div class="slot-player-info">
              <span class="slot-player-name">Open ${teamLabel} Slot</span>
              <span class="slot-player-class">Auto-fills with AI Hero Bot on launch</span>
            </div>
            <span class="slot-status-badge waiting">Auto-Bot</span>
          `;
        }
        this.partySlotsContainer.appendChild(slotEl);
      }
    }

    this.btnReadyToggle.classList.toggle('is-ready', this.isReady);
    this.btnReadyToggle.textContent = this.isReady ? 'READY! (CANCEL)' : 'READY & VOTE ON DECK';

    this.countdownBanner.classList.remove('active');
    this.countdownBanner.classList.add('hidden');
    this.countdownBanner.textContent = '';
  }

  private renderInGameHUD(snapshot: WorldSnapshot): void {
    const mins = Math.floor(snapshot.matchElapsedSeconds / 60)
      .toString()
      .padStart(2, '0');
    const secs = (snapshot.matchElapsedSeconds % 60).toString().padStart(2, '0');
    this.hudTimer.textContent = `${mins}:${secs}`;

    const me = this.getLocalPlayer();
    let curTile = undefined as WorldSnapshot['tiles'][number] | undefined;

    if (me) {
      const curGridX = Math.round(me.x / TILE_WORLD_SIZE);
      const curGridZ = Math.round(me.z / TILE_WORLD_SIZE);
      curTile = snapshot.tiles.find((t) => t.gridX === curGridX && t.gridZ === curGridZ);
      this.updateTierBanner(me, curTile);

      // Visual & audio celebration when hero levels up or locks in a Kit Evolution talent
      if (me.level > this.lastLocalLevel) {
        this.lastLocalLevel = me.level;
        SoundEffects.playLevelUp();
        this.dungeonScene.spawnLevelUpBurst(me.x, me.z, 0xfde047);
      } else if (me.skillNodes.length > this.lastChosenTalentCount) {
        this.lastChosenTalentCount = me.skillNodes.length;
        this.dungeonScene.spawnLevelUpBurst(me.x, me.z, 0x38bdf8);
      }

      // Progressive graduated health blood vignette (0% above 50% HP; 50% / 25% / 10% tiers)
      const hpRatio = me.hp / Math.max(1, me.maxHp);
      this.floatingCombatText.updateHealthVignette(
        hpRatio,
        !me.isPlacingTile && me.respawnTimer <= 0 && !me.extracted
      );

      // Cooldown-ready audio chimes & low-health heartbeat pulse
      if (!me.isPlacingTile && me.respawnTimer <= 0 && !me.extracted) {
        const readyNow =
          (this.prevCooldowns.q > 0.05 && me.cooldowns.q <= 0.05) ||
          (this.prevCooldowns.w > 0.05 && (me.cooldowns.w ?? 0) <= 0.05) ||
          (this.prevCooldowns.e > 0.05 && me.cooldowns.e <= 0.05) ||
          (this.prevCooldowns.r > 0.05 && me.cooldowns.r <= 0.05);
        if (readyNow) SoundEffects.playCooldownReady();
        if (me.hp > 0 && me.hp / Math.max(1, me.maxHp) < 0.28) {
          SoundEffects.playLowHealthPulse();
        }
      }
      this.prevCooldowns.q = me.cooldowns.q;
      this.prevCooldowns.w = me.cooldowns.w ?? 0;
      this.prevCooldowns.e = me.cooldowns.e;
      this.prevCooldowns.r = me.cooldowns.r;

      if (me.respawnTimer > 0 || me.isPlacingTile || me.extracted) {
        this.castController.clearAll();
        this.hoveredSkillSlot = null;
        this.skillbarTooltip.hide();
      } else {
        const bufferedOnSnap = this.castController.consumeBufferedCast(
          me.cooldowns,
          me.level,
          LEVEL_SCALING_CONFIG.ultimateUnlockLevel,
          performance.now()
        );
        if (bufferedOnSnap) {
          this.triggerAbilityKey(bufferedOnSnap);
        }
      }

      // Priority-resolved [F] world interaction badge: Waystone Chest > Landmark Shop > Set-Piece
      const interactPrompt = resolvePriorityInteractPrompt({
        player: me,
        tiles: snapshot.tiles,
        tileFeatures: snapshot.tileFeatures || [],
        openShopId: this.shopPanel.openShopId,
        openShopTileId: this.shopPanel.openTileId,
      });
      this.activeInteractPrompt = interactPrompt;
      const interactKey = this.keybindStore.getInteractKeycap();
      const interactSig = interactPrompt
        ? `${interactPrompt.kind}:${interactPrompt.label}:${interactPrompt.disabled ? 1 : 0}:${interactPrompt.accent}:${interactKey}`
        : '';
      if (interactSig !== this.lastInteractPromptSig) {
        this.lastInteractPromptSig = interactSig;
        this.btnOpenChest.classList.toggle('hidden', !interactPrompt);
        this.btnOpenChest.classList.toggle(
          'interact-prompt--setpiece',
          interactPrompt?.kind === 'set_piece'
        );
        if (interactPrompt) {
          this.btnOpenChest.disabled = interactPrompt.disabled;
          this.btnOpenChest.style.setProperty('--shop-accent', interactPrompt.accent);
          this.btnOpenChest.innerHTML = `<span class="key-badge">${this.escapeHtml(interactKey)}</span><span>${this.escapeHtml(interactPrompt.label)}</span>`;
        }
      }

      const heroMeta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;
      const selfTeamColor = me.team === 'cobalt' ? '#2B7CE9' : '#D93829';
      if (this.hudSelfPortrait) {
        const portraitUrl = PortraitCache.getUrl(me.heroClass);
        if (this.hudSelfPortrait.getAttribute('src') !== portraitUrl) {
          this.hudSelfPortrait.src = portraitUrl;
        }
        this.hudSelfPortrait.alt = `${heroMeta.name} Portrait`;
      }
      if (this.hudSelfPortraitWrap) {
        this.hudSelfPortraitWrap.style.borderColor = selfTeamColor;
        this.hudSelfPortraitWrap.classList.toggle('is-dead', me.respawnTimer > 0);
      }
      this.hudSelfName.textContent = me.isPlacingTile
        ? `${me.name} (INVINCIBLE STASIS — PLACING TILE)`
        : me.respawnTimer > 0
          ? `${me.name} (Respawning at Fountain in ${me.respawnTimer.toFixed(1)}s...)`
          : me.extracted
            ? `${me.name} (Extracted Aboard Zeppelin!)`
            : me.name;
      // The plate is narrow, so the full name and title live in the hover tooltip
      this.hudSelfName.title = `${heroMeta.name} • ${heroMeta.title}`;

      const maxLevel = me.xpToNext <= 0;
      this.hudSelfLevel.textContent = maxLevel
        ? `Lv.${me.level} • MAX`
        : `Lv.${me.level} • ${me.xp} / ${me.xpToNext} XP`;
      this.hudSelfHpFill.style.width = `${Math.max(0, Math.min(100, (me.hp / me.maxHp) * 100))}%`;
      this.hudSelfXpFill.style.width = maxLevel
        ? '100%'
        : `${Math.max(0, Math.min(100, (me.xp / me.xpToNext) * 100))}%`;
      this.hudSelfGold.textContent = `${me.gold}`;
      this.hudSelfScore.textContent = `${me.score.totalScore}`;
      this.hudSelfDmg.textContent = `${me.attackDamage}`;

      const activeBuffLabels: string[] = [];
      const hudKeycaps = this.keybindStore.getActionBarKeycaps();
      if (me.isPlacingTile) activeBuffLabels.push('INVINCIBLE STASIS');
      if (me.heroClass === 'vaelen') {
        const stacks = me.selfBurnStacks ?? 0;
        if (stacks > 0) {
          activeBuffLabels.push(
            `SELF-BURN ${stacks}/3 (-${stacks * 8} HP/s) • [${hudKeycaps.e}] Salve!`
          );
        }
        if ((me.rehealTimer ?? 0) > 0) {
          activeBuffLabels.push(`Cooling Salve (+15% Speed • ${(me.rehealTimer ?? 0).toFixed(1)}s)`);
        }
      }
      if (me.heroClass === 'mirella' && (me.selfChillTimer ?? 0) > 0) {
        activeBuffLabels.push(`Poor Circulation (${(me.selfChillTimer ?? 0).toFixed(1)}s)`);
      }
      if (me.heroClass === 'bedpania') {
        const hStacks = me.hiccupStacks ?? 0;
        const pips = '●'.repeat(Math.min(3, hStacks)) + '○'.repeat(Math.max(0, 3 - hStacks));
        if ((me.rootTimer ?? 0) > 0) {
          activeBuffLabels.push(`TONIC HICCUPS [${pips}] ROOTED (${(me.rootTimer ?? 0).toFixed(1)}s)`);
        } else if (hStacks > 0) {
          activeBuffLabels.push(`Hiccups [${pips}] ${hStacks}/3`);
        } else {
          activeBuffLabels.push(`Triage Aura (+6 HP/s • +12% Haste)`);
        }
        if ((me.hiccupVulnerableTimer ?? 0) > 0) {
          activeBuffLabels.push(`−12% Armor (${(me.hiccupVulnerableTimer ?? 0).toFixed(1)}s)`);
        }
      }
      if (me.heroClass === 'sneaksworth') {
        if ((me.bootJingleTimer ?? 0) > 0) {
          activeBuffLabels.push(
            `BOOT JINGLE! Revealed & −12% Speed (${(me.bootJingleTimer ?? 0).toFixed(1)}s)`
          );
        } else if ((me.stealthTimer ?? 0) > 0) {
          const buildSec = me.bootJingleBuildSec ?? 0;
          activeBuffLabels.push(
            buildSec > 0.05
              ? `Stealth (${(me.stealthTimer ?? 0).toFixed(1)}s) • Boots ${buildSec.toFixed(1)}/1.8s`
              : `Stealth (${(me.stealthTimer ?? 0).toFixed(1)}s)`
          );
        }
      }
      if (me.heroClass === 'barnaby') {
        const interns = me.internStacks ?? 0;
        if ((me.auditStrikeTimer ?? 0) > 0) {
          activeBuffLabels.push(
            `LABOR STRIKE! Interns Picket (${(me.auditStrikeTimer ?? 0).toFixed(1)}s) • [${hudKeycaps.w}] Form 12-B!`
          );
        } else {
          activeBuffLabels.push(`Skeleton Interns ${interns} (+${interns * 6} Bolt Dmg)`);
        }
      }
      if (me.heroClass === 'reginald') {
        const hoard = Math.min(4, me.hoardStacks ?? 0);
        const slowPct = Math.round((me.hoardSpeedPenalty ?? hoard * 0.04) * 100);
        if (hoard > 0) {
          activeBuffLabels.push(
            `Hoard ${hoard}/4 (+${hoard * 6}% Armor • +${hoard * 5}% Trunk${slowPct > 0 ? ` • −${slowPct}% Speed` : ''})`
          );
        } else {
          activeBuffLabels.push('Hoard 0/4 (250g/stack)');
        }
      }
      if ((me.shieldHp ?? 0) > 0) {
        activeBuffLabels.push(
          `Bandage Shield (${Math.round(me.shieldHp ?? 0)} HP • ${(me.shieldTimer ?? 0).toFixed(1)}s)`
        );
      }
      if ((me.wardImmortalTimer ?? 0) > 0) {
        activeBuffLabels.push('EMERGENCY WARD (1 HP FLOOR)');
      }
      if (me.heroClass === 'garrik') {
        activeBuffLabels.push(
          `Resilience ${me.armorStacks}/5 (+${me.armorStacks * 10}% Armor & Atk Spd)`
        );
      } else if (me.armorStacks > 0) {
        activeBuffLabels.push(`Bulwark (+${me.armorStacks * 10}% Armor)`);
      }
      if (me.buddyAura) activeBuffLabels.push('Buddy Aura (−15% mob dmg)');
      if (me.activeBuffs.speed > 0)
        activeBuffLabels.push(`Haste (${me.activeBuffs.speed.toFixed(0)}s)`);
      if (me.activeBuffs.damage > 0)
        activeBuffLabels.push(`Might (${me.activeBuffs.damage.toFixed(0)}s)`);
      if (me.activeBuffs.shield > 0)
        activeBuffLabels.push(`Aegis (${me.activeBuffs.shield.toFixed(0)}s)`);
      if (me.activeBuffs.chilled > 0)
        activeBuffLabels.push(`Chilled (${me.activeBuffs.chilled.toFixed(0)}s)`);
      this.hudSelfBuffs.textContent =
        activeBuffLabels.length > 0 ? activeBuffLabels.join(' • ') : `Passive: ${heroMeta.passiveName}`;

      this.renderSkillHud(me);
      this.renderMobaSkillbar(me);

      this.renderEventCardsDock(me);
    }

    // 2v2 Top Scoreboard + Key Timers
    const ms = snapshot.matchState;
    if (ms) {
      this.mobaCrimsonScore.textContent = `${ms.teams.crimson.score}`;
      this.mobaCrimsonTiles.textContent = `${ms.teams.crimson.tilesOwned}`;
      this.mobaCrimsonKills.textContent = `${ms.teams.crimson.kills}`;
      this.mobaCobaltScore.textContent = `${ms.teams.cobalt.score}`;
      this.mobaCobaltTiles.textContent = `${ms.teams.cobalt.tilesOwned}`;
      this.mobaCobaltKills.textContent = `${ms.teams.cobalt.kills}`;

      const actLabels: Record<string, string> = {
        ACT1_LAND_GRAB: 'ACT 1',
        ACT2_TURF_WAR: 'ACT 2',
        ACT3_EXTRACTION: 'ACT 3',
        FINISHED: 'FINAL',
      };
      this.mobaActBadge.textContent = actLabels[ms.phase] || 'ACT 1';

      const fmtSec = (sec: number) =>
        `${Math.floor(sec / 60).toString().padStart(2, '0')}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
      const bridgeIn = Math.max(0, ACT2_START_SEC - ms.elapsedSec);
      const act3Target = ms.act3ScheduledSec ?? ACT3_START_SEC;
      const act3In = Math.max(0, act3Target - ms.elapsedSec);
      const capIn = Math.max(0, (ms.matchHardCapSec ?? MATCH_HARD_CAP_SEC) - ms.elapsedSec);
      this.mobaNextEvent.textContent =
        ms.phase === 'ACT1_LAND_GRAB'
          ? `Bridge ${fmtSec(bridgeIn)}`
          : ms.phase === 'ACT2_TURF_WAR'
            ? ms.earlyCrucibleIgnited
              ? `IGNITE ${Math.ceil(act3In)}s`
              : `Crucible ${fmtSec(act3In)}`
            : ms.phase === 'ACT3_EXTRACTION'
              ? `End ${fmtSec(capIn)}`
              : 'Complete';
    }

    // Compact Team Roster Strip (FoW-safe via snapshot.teamRoster when enemy heroes are hidden)
    const playerById = new Map(snapshot.players.map((p) => [p.id, p]));
    type RosterEntry = {
      id: string;
      name: string;
      team: 'crimson' | 'cobalt';
      heroClass: HeroId;
      level: number;
      kills: number;
      deaths: number;
      respawnTimer: number;
      extracted: boolean;
      full: typeof snapshot.players[number] | undefined;
    };
    const mergedRoster: RosterEntry[] = [];
    if (snapshot.teamRoster && snapshot.teamRoster.length > 0) {
      for (const stub of snapshot.teamRoster) {
        const full = playerById.get(stub.id);
        mergedRoster.push({
          id: stub.id,
          name: full?.name ?? stub.name,
          team: full?.team ?? stub.team,
          heroClass: full?.heroClass ?? stub.heroClass,
          level: full?.level ?? stub.level,
          kills: full?.kills ?? stub.kills,
          deaths: full?.deaths ?? stub.deaths,
          respawnTimer: full?.respawnTimer ?? stub.respawnTimer,
          extracted: full?.extracted ?? stub.extracted,
          full,
        });
      }
      for (const p of snapshot.players) {
        if (!mergedRoster.some((r) => r.id === p.id)) {
          mergedRoster.push({
            id: p.id,
            name: p.name,
            team: p.team,
            heroClass: p.heroClass,
            level: p.level,
            kills: p.kills,
            deaths: p.deaths,
            respawnTimer: p.respawnTimer,
            extracted: p.extracted,
            full: p,
          });
        }
      }
    } else {
      for (const p of snapshot.players) {
        mergedRoster.push({
          id: p.id,
          name: p.name,
          team: p.team,
          heroClass: p.heroClass,
          level: p.level,
          kills: p.kills,
          deaths: p.deaths,
          respawnTimer: p.respawnTimer,
          extracted: p.extracted,
          full: p,
        });
      }
    }

    const sortedRoster = mergedRoster.sort((a, b) => {
      const sa = a.full ? a.full.score.totalScore : -1;
      const sb = b.full ? b.full.score.totalScore : -1;
      if (sa !== sb) return sb - sa;
      return b.kills - b.deaths - (a.kills - a.deaths);
    });
    const rosterRows = sortedRoster.map((entry) => {
      const p = entry.full;
      const isMe = entry.id === this.localPlayerId;
      const hpPct = p
        ? Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100)).toFixed(1)
        : '0.0';
      const heroMeta = HERO_ROSTER[entry.heroClass] || HERO_ROSTER.garrik;
      const teamCol = entry.team === 'cobalt' ? '#2B7CE9' : '#D93829';
      const statusText = entry.extracted
        ? 'EXT'
        : p?.isPlacingTile
          ? 'STASIS'
          : entry.respawnTimer > 0
            ? `${entry.respawnTimer.toFixed(0)}s`
            : `${entry.kills}/${entry.deaths}`;

      const ultUnlocked = entry.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel;
      const ultReady = Boolean(p && ultUnlocked && p.cooldowns.r <= 0.05);
      const ultClass = !p ? 'locked' : ultReady ? 'ready' : ultUnlocked ? 'cooldown' : 'locked';
      const ultKey = this.keybindStore.getActionBarKeycaps().r;
      const ultLabel = !p
        ? 'FOG'
        : ultReady
          ? 'ULT'
          : ultUnlocked
            ? `${ultKey} ${Math.ceil(p.cooldowns.r)}s`
            : `${ultKey} Lv${LEVEL_SCALING_CONFIG.ultimateUnlockLevel}`;
      const scoreText = p ? `${p.score.totalScore}` : '—';
      const goldText = p ? `${p.gold}g` : 'FOG';
      const sig = `${entry.id}:${entry.heroClass}:${entry.team}:${entry.name}:${entry.level}:${scoreText}:${goldText}:${hpPct}:${entry.respawnTimer > 0 ? 1 : 0}:${p?.isPlacingTile ? 1 : 0}:${statusText}:${ultClass}:${ultLabel}`;
      return { entry, p, isMe, hpPct, heroMeta, teamCol, statusText, ultClass, ultLabel, scoreText, goldText, sig };
    });

    const rosterSig = rosterRows.map((r) => r.sig).join('|');
    if (rosterSig !== this.lastPartyRosterSig) {
      this.lastPartyRosterSig = rosterSig;
      this.hudPartyRoster.innerHTML = '';
      for (const row of rosterRows) {
        const { entry, p, isMe, hpPct, heroMeta, teamCol, statusText, ultClass, ultLabel, scoreText, goldText } = row;
        const pill = document.createElement('div');
        pill.className = `hud-player-pill ${isMe ? 'self' : ''} ${entry.team === 'cobalt' ? 'team-cobalt' : 'team-crimson'}`;
        pill.style.borderLeft = `3px solid ${teamCol}`;
        pill.innerHTML = `
          <div class="hud-pill-frame">
            <div class="${VICTORIAN_PORTRAIT_FRAME_CLASS} hud-pill-portrait ${entry.respawnTimer > 0 ? 'is-dead' : ''}" style="border-color: ${teamCol};">
              <img src="${PortraitCache.getUrl(entry.heroClass)}" alt="${this.escapeHtml(heroMeta.name)}" />
              <span class="hud-pill-lv">${entry.level}</span>
            </div>
            <div class="hud-pill-body">
              <div class="hud-pill-top">
                <span class="hud-pill-name">${this.escapeHtml(entry.name)}</span>
                <span style="color: #fbbf24;">${scoreText}</span>
              </div>
              <div class="hud-pill-sub">
                <span class="hud-pill-gold" title="${p ? 'Gold' : 'Hidden in Fog of War'}">${goldText}</span>
                <span class="hud-ult-pip ${ultClass}" title="Ultimate Status">${ultLabel}</span>
                <span style="color: ${p?.isPlacingTile ? '#38bdf8' : 'inherit'};">${statusText}</span>
              </div>
              <div class="hud-hp-bar">
                <div class="hud-hp-fill" style="width: ${hpPct}%; background: ${teamCol};"></div>
              </div>
            </div>
          </div>
        `;
        this.hudPartyRoster.appendChild(pill);
      }
    }

    // Center Golden-Ratio Focal Slot — Single Priority Signal (Pareto / Selective Attention)
    if (snapshot.banner && snapshot.banner.id !== this.lastBannerId) {
      this.lastBannerId = snapshot.banner.id;
      SoundEffects.playHornAnnouncement();
    }

    const mb = snapshot.miniboss;
    const zep = snapshot.zeppelin;
    const obj = ms?.activeObjective;
    const wayTile = snapshot.activeWaystoneTileId
      ? snapshot.tiles.find((t) => t.id === snapshot.activeWaystoneTileId)
      : undefined;
    const hasFreshEventBanner = Boolean(snapshot.banner && Date.now() - snapshot.banner.createdAt < 5500);
    const inCollapse = Boolean(curTile && curTile.fogState === 'extraction_collapse');
    const inCorruptedFog = Boolean(
      curTile && (curTile.fogState === 'corrupted' || curTile.corrupted)
    );

    let focalState = 'state-ambient';
    let focalTag = 'FRONTIER';
    let focalTitle = curTile
      ? `${curTile.tier === 'landmark' ? '\u2605 ' : ''}${curTile.name} (${curTile.gridX}, ${curTile.gridZ})`
      : 'Frontier';
    let focalSub = `Tiles ${snapshot.tiles.length}/${snapshot.maxMapTiles}`;
    let focalBarPct: number | null = null;
    let focalBarGradient = 'linear-gradient(90deg, #d97706, #fde047)';

    if (ms?.zeppelin.active && ms.zeppelin.channelingHeroId) {
      const chHero =
        snapshot.players.find((pl) => pl.id === ms.zeppelin.channelingHeroId) ??
        snapshot.teamRoster?.find((pl) => pl.id === ms.zeppelin.channelingHeroId);
      const teamTag = ms.zeppelin.channelingTeam === 'cobalt' ? 'COBALT' : 'CRIMSON';
      focalState = 'state-zeppelin';
      focalTag = 'EXTRACT';
      focalTitle = `${teamTag} BOARDING (${chHero?.name || 'Hero'})`;
      focalSub = `${ms.zeppelin.progress.toFixed(1)}s / ${ms.zeppelin.duration.toFixed(1)}s`;
      focalBarPct = Math.min(100, (ms.zeppelin.progress / Math.max(0.1, ms.zeppelin.duration)) * 100);
      focalBarGradient =
        ms.zeppelin.channelingTeam === 'cobalt'
          ? 'linear-gradient(90deg, #2B7CE9, #7dd3fc)'
          : 'linear-gradient(90deg, #D93829, #fde047)';
    } else if (hasFreshEventBanner && snapshot.banner) {
      focalState = 'state-event';
      focalTag = 'DISPATCH';
      focalTitle = snapshot.banner.title;
      focalSub = snapshot.banner.subtitle;
    } else if (mb && mb.spawned && !mb.defeated) {
      focalState = 'state-boss';
      focalTag = 'BOSS';
      focalTitle = `${mb.name}`;
      focalSub = `${Math.max(0, mb.hp)} / ${mb.maxHp} HP`;
      focalBarPct = Math.max(0, Math.min(100, (mb.hp / Math.max(1, mb.maxHp)) * 100));
      focalBarGradient = 'linear-gradient(90deg, #b91c1c, #f59e0b)';
    } else if (obj) {
      focalState = 'state-objective';
      focalTag = 'OBJECTIVE';
      focalTitle = `${obj.name} (${obj.gridX}, ${obj.gridZ})`;
      if (obj.status === 'countdown') {
        focalSub = `In ${Math.ceil(obj.countdownSeconds)}s`;
        focalBarPct = Math.max(
          0,
          Math.min(100, (1 - obj.countdownSeconds / OBJECTIVE_TELEGRAPH_SEC) * 100)
        );
      } else {
        focalSub = `${obj.hp} / ${obj.maxHp} HP`;
        focalBarPct = Math.max(0, Math.min(100, (obj.hp / Math.max(1, obj.maxHp)) * 100));
      }
    } else if (wayTile && wayTile.chestChannelPlayerId) {
      const pct = Math.max(0, Math.min(100, Math.round((wayTile.chestChannelProgress ?? 0) * 100)));
      focalState = 'state-objective';
      focalTag = 'WAYSTONE';
      focalTitle = `Unsealing ${wayTile.name} (${wayTile.gridX}, ${wayTile.gridZ})`;
      focalSub = `${pct}%`;
      focalBarPct = pct;
      focalBarGradient = 'linear-gradient(90deg, #34d399, #fde047)';
    } else if (inCollapse) {
      focalState = 'state-alert';
      focalTag = 'COLLAPSE';
      focalTitle = 'Retreat to Central Crucible (0, 0)!';
      focalSub = zep?.arrived
        ? `${Math.floor(zep.countdownSeconds / 60).toString().padStart(2, '0')}:${Math.floor(zep.countdownSeconds % 60).toString().padStart(2, '0')}`
        : 'Danger';
    } else if (inCorruptedFog && curTile) {
      const anchorCount =
        snapshot.spawners.filter((sp) => sp.isFogAnchor && sp.tileId === curTile.id).length ||
        (curTile.fogAnchorSpawnerIds?.length ?? 1);
      focalState = 'state-alert';
      focalTag = 'FOG HAZARD';
      focalTitle = `Destroy ${anchorCount} Violet Anchor${anchorCount === 1 ? '' : 's'} to Banish Fog`;
      focalSub = '+65g / +150 pts';
    } else if (zep && zep.arrived) {
      const zMin = Math.floor(zep.countdownSeconds / 60).toString().padStart(2, '0');
      const zSec = Math.floor(zep.countdownSeconds % 60).toString().padStart(2, '0');
      const distText = me ? `${Math.hypot(zep.worldX - me.x, zep.worldZ - me.z).toFixed(0)}m` : '';
      const windowSec = ms?.boardingWindowSec ?? 0;
      focalState = 'state-zeppelin';
      focalTag = windowSec > 0 ? `20s WINDOW` : 'ZEPPELIN';
      focalTitle =
        windowSec > 0
          ? `Sky-Zeppelin at Crucible (0, 0) \u2022 Fast-Board ${Math.ceil(windowSec)}s`
          : `Zeppelin Docked at Crucible (0, 0) ${distText ? `\u2022 ${distText}` : ''}`;
      focalSub = `${zMin}:${zSec}`;
    } else if (wayTile && wayTile.chestActive && !wayTile.chestOpened) {
      focalSub = wayTile.chestLocked
        ? `Waystone (${wayTile.gridX},${wayTile.gridZ}) \u2022 ${wayTile.chestGuardsRemaining ?? 0} Guards`
        : `Waystone (${wayTile.gridX},${wayTile.gridZ}) \u2022 [${this.keybindStore.getInteractKeycap()}]`;
    } else if (snapshot.tiles.length < snapshot.maxMapTiles) {
      focalSub = `Chest ${Math.max(0, Math.ceil(snapshot.nextWaystoneSeconds))}s \u2022 ${snapshot.tiles.length}/${snapshot.maxMapTiles}`;
    }

    this.hudFocalTicker.className = `tcb-center-focal ${focalState}`;
    this.hudFocalTag.textContent = focalTag;
    this.hudFocalTitle.textContent = focalTitle;
    this.hudFocalSub.textContent = focalSub;
    if (focalBarPct !== null) {
      this.hudFocalBarTrack.classList.remove('hidden');
      this.hudFocalBarFill.style.width = `${focalBarPct}%`;
      this.hudFocalBarFill.style.background = focalBarGradient;
    } else {
      this.hudFocalBarTrack.classList.add('hidden');
    }

    // Render Active World Boss Intel Card & 2-Line Tactical Preview (from 0:00 through Act 3)
    if (this.hudBossIntelCard && this.hudBossIntelName && this.hudBossIntelElem && this.hudBossIntelTooltip) {
      const inMatch =
        snapshot.phase === 'playing' ||
        snapshot.phase === 'miniboss' ||
        snapshot.phase === 'extraction';
      if (!inMatch) {
        this.hudBossIntelCard.classList.add('hidden');
        this.hudBossIntelCard.classList.remove('is-expanded');
        this.lastBossIntelSig = '';
      } else {
        this.hudBossIntelCard.classList.remove('hidden');
        const bossDef = getWorldBossById(snapshot.activeBossId ?? ms?.activeBossId);
        // Auto-expand tactical preview during opening 8 seconds (0:00 - 0:08) so teams plan keystones/buys
        this.hudBossIntelCard.classList.toggle('is-expanded', snapshot.matchElapsedSeconds <= 8);
        const crackedTag = mb?.ironhideCracked ? ' • IRONHIDE CRACKED' : '';
        const novaTag =
          bossDef.id === 'balgorath' && (mb?.novaRampStacks ?? 0) > 0
            ? ` • NOVA x${(mb?.novaRampStacks ?? 0) + 1}`
            : '';
        const sig = `${bossDef.id}|${crackedTag}|${novaTag}`;
        if (sig !== this.lastBossIntelSig) {
          this.lastBossIntelSig = sig;
          this.hudBossIntelCard.style.setProperty('--boss-accent', bossDef.accentColor);
          this.hudBossIntelName.textContent = `${bossDef.name}${crackedTag}${novaTag}`;
          this.hudBossIntelElem.textContent = `${bossDef.element} • ${bossDef.archetype}`;
          const movesHtml = bossDef.abilities
            .map(
              (ab) =>
                `<div><strong>${this.escapeHtml(ab.name)}:</strong> ${this.escapeHtml(ab.summary)}</div>`
            )
            .join('');
          this.hudBossIntelTooltip.innerHTML = `
            <div class="boss-intel-tip-head">${this.escapeHtml(bossDef.name)}</div>
            <div class="boss-intel-tip-sub">${this.escapeHtml(bossDef.title)} &bull; ${this.escapeHtml(bossDef.element)} &bull; ${this.escapeHtml(bossDef.archetype)}</div>
            <div class="boss-intel-tip-lines">
              <p>${this.escapeHtml(bossDef.tacticalPreview[0])}</p>
              <p>${this.escapeHtml(bossDef.tacticalPreview[1])}</p>
            </div>
            <div class="boss-intel-tip-moves">${movesHtml}</div>
          `;
        }
      }
    }

    // Render placed Ace World Echoes directly beneath the Active Boss Intel / Focal Bar
    if (this.hudWorldEchoStrip) {
      const echoes = ms?.worldEchoes ?? [];
      if (echoes.length === 0) {
        if (this.lastWorldEchoSig !== '') {
          this.lastWorldEchoSig = '';
          this.hudWorldEchoStrip.innerHTML = '';
        }
        this.hudWorldEchoStrip.classList.add('hidden');
      } else {
        this.hudWorldEchoStrip.classList.remove('hidden');
        const sig = echoes
          .map((e) => `${e.id}:${e.owner}:${e.active ? 1 : 0}:${e.gridX},${e.gridZ}`)
          .join('|');
        if (sig !== this.lastWorldEchoSig) {
          this.lastWorldEchoSig = sig;
          this.hudWorldEchoStrip.innerHTML = echoes
            .map((e) => {
              const ownerTag =
                e.owner === 'crimson' ? 'Crimson' : e.owner === 'cobalt' ? 'Cobalt' : 'Unclaimed';
              const stateTag = e.active ? 'ACTIVE ECHO' : 'Dormant until Act 3';
              const tip = `${e.name} (${e.gridX}, ${e.gridZ}) — ${ownerTag} [${stateTag}]: ${e.effectSummary}`;
              const icon = e.icon || '&#9733;';
              const accent = e.accentColor ? `style="--echo-accent:${e.accentColor};"` : '';
              return `<div class="world-echo-pill owner-${e.owner} ${e.active ? 'is-active' : ''}" ${accent} title="${this.escapeHtml(tip)}">
                <span class="world-echo-owner-dot"></span>
                <span class="world-echo-icon">${icon}</span>
                <span>${this.escapeHtml(e.shortLabel)}</span>
              </div>`;
            })
            .join('');
        }
      }
    }
  }

  /**
   * 2-Line Place Arrival Banner (once per tile per life):
   * Line 1: [I / II / III] · Evocative Place Name
   * Line 2: Tactical Tag · Special Spot · Specialist
   */
  private updateTierBanner(me: PlayerState, tile: WorldSnapshot['tiles'][number] | undefined): void {
    if (me.respawnTimer > 0) {
      this.tierSeen.clear();
      this.lastTierTileId = null;
      return;
    }
    if (!tile || tile.id === this.lastTierTileId) return;
    this.lastTierTileId = tile.id;
    if (!tile.dangerTier || this.tierSeen.has(tile.id)) return;
    this.tierSeen.add(tile.id);

    const arrival = formatPlaceArrivalBanner(tile, this.latestSnapshot?.lockedDeckId);
    if (!arrival) return;

    ensurePlaceArrivalBannerStyles();
    this.tierBanner.classList.add('place-arrival-banner');
    this.tierBanner.style.setProperty('--tier-color', arrival.tierColor);

    const line2Chips: string[] = [];
    if (arrival.tacticalTag) {
      line2Chips.push(`<span class="place-arrival-chip-tag">${this.escapeHtml(arrival.tacticalTag)}</span>`);
    }
    if (arrival.specialSpot) {
      line2Chips.push(`<span class="place-arrival-chip-spot">${this.escapeHtml(arrival.specialSpot)}</span>`);
    }
    if (arrival.specialist) {
      line2Chips.push(`<span class="place-arrival-chip-specialist">${this.escapeHtml(arrival.specialist)}</span>`);
    }

    this.tierBanner.innerHTML = `
      <div class="place-arrival-line1">
        <span class="tier-banner-badge">${arrival.tierNumeral}</span>
        <span class="place-arrival-sep" aria-hidden="true">&middot;</span>
        <span class="tier-banner-name">${arrival.isLandmark ? '&#9733; ' : ''}${this.escapeHtml(arrival.placeName)}</span>
      </div>
      <div class="place-arrival-line2">
        ${line2Chips.join('<span class="place-arrival-dot" aria-hidden="true">&middot;</span>')}
      </div>
    `;
    this.tierBanner.classList.remove('hidden');
    this.tierBanner.style.animation = 'none';
    void this.tierBanner.offsetWidth;
    this.tierBanner.style.animation = '';
    if (this.tierBannerTimer !== null) window.clearTimeout(this.tierBannerTimer);
    this.tierBannerTimer = window.setTimeout(() => this.tierBanner.classList.add('hidden'), 3200);
  }

  /** Skills button badge, skill panel refresh and the death overlay (every snapshot). */
  private renderSkillHud(me: PlayerState): void {
    const pts = unspentSkillPoints(me);
    this.skillHudBadge.textContent = String(pts);
    this.skillHudBadge.classList.toggle('hidden', pts <= 0);
    this.btnOpenSkills.classList.toggle('has-points', pts > 0);
    if (pts > this.lastSkillPoints) {
      // Fresh point: re-trigger the badge pop
      this.skillHudBadge.classList.remove('is-new');
      void this.skillHudBadge.offsetWidth;
      this.skillHudBadge.classList.add('is-new');
    }
    this.lastSkillPoints = pts;
    if (me.isPlacingTile) this.skillTreePanel.close();
    this.skillTreePanel.update(me);
    this.deathOverlay.update(me);
  }

  private renderMobaSkillbar(me: PlayerState): void {
    const heroMeta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;

    // Determine which ability slots have active evolutions vs pending upgrades
    const pipsBySlot: Record<'lmb' | 'q' | 'w' | 'e' | 'r', string[]> = {
      lmb: [],
      q: [],
      w: [],
      e: [],
      r: [],
    };
    for (const nid of me.skillNodes) {
      const meta = getSkillBadge(nid);
      if (!meta) continue;
      if (meta.slot === 'passive') {
        pipsBySlot.lmb.push(meta.badge);
      } else {
        pipsBySlot[meta.slot].push(meta.badge);
      }
    }

    const pendingSlots = new Set<AbilityTargetSlot>();
    if (unspentSkillPoints(me) > 0) {
      for (const pid of ['A', 'B'] as const) {
        const next = nextLearnableOnPath(me, pid);
        if (next) pendingSlots.add(getSkillNodeSlot(next));
      }
    }

    const nowMs = performance.now();
    const castModePref = this.castController.getPreference();
    const aimingSlot = this.castController.getAimingSlot();
    const bufferedSlot = this.castController.getBufferedSlot(nowMs);
    const vms = buildActionSlotViewModels({
      abilities: heroMeta.abilities,
      cooldowns: me.cooldowns,
      level: me.level,
      ultUnlockLevel: LEVEL_SCALING_CONFIG.ultimateUnlockLevel,
      castModePreference: castModePref,
      aimingSlot,
      hoveredSlot: this.hoveredSkillSlot,
      bufferedSlot,
      keycapOverrides: this.keybindStore.getActionBarKeycaps(),
      inputHintOverrides: this.keybindStore.getActionBarHints(),
    });

    this.latestSlotViewModels.clear();
    for (const vm of vms) {
      this.latestSlotViewModels.set(vm.slot, vm);
    }

    const skillbarSig = [
      me.heroClass,
      me.level,
      castModePref,
      aimingSlot ?? '-',
      bufferedSlot ?? '-',
      ...vms.map((vm) => {
        const cdStr = vm.empty
          ? 'X'
          : vm.locked
            ? 'L'
            : vm.cooldownRemaining > 0.05
              ? `${vm.cooldownRemaining.toFixed(1)}:${vm.cooldownSweepPct}`
              : 'R';
        const evo =
          pendingSlots.has(vm.dataKey) || (vm.slot === 'lmb' && pendingSlots.has('passive')) ? 1 : 0;
        const pips = pipsBySlot[vm.dataKey].slice(-2).join(',');
        return `${vm.slot}:${vm.keycap}:${vm.socket.ability?.name ?? ''}:${vm.castModeShortBadge}:${cdStr}:${evo}:${pips}`;
      }),
    ].join('|');

    if (skillbarSig === this.lastSkillbarSig) return;
    this.lastSkillbarSig = skillbarSig;

    this.mobaSkillbarContainer.innerHTML = '';
    for (const vm of vms) {
      const div = document.createElement('div');
      div.dataset.slot = vm.slot;
      if (vm.empty || !vm.socket.ability) {
        div.className = 'ability-slot ability-slot--empty';
        div.setAttribute('aria-hidden', 'true');
        div.innerHTML = `
          <div class="ability-slot-head">
            <span class="ability-key">${vm.keycap}</span>
          </div>
          <div class="ability-name">&nbsp;</div>
        `;
        this.mobaSkillbarContainer.appendChild(div);
        continue;
      }
      const isEvolving =
        pendingSlots.has(vm.dataKey) || (vm.slot === 'lmb' && pendingSlots.has('passive'));

      div.className = [
        'ability-slot',
        vm.ready ? 'ready' : '',
        vm.locked ? 'locked' : '',
        isEvolving ? 'ability-slot--evolving' : '',
        vm.isAiming ? 'ability-slot--aiming' : '',
        vm.isBuffered ? 'ability-slot--buffered' : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (vm.slot !== 'lmb' && !vm.locked) {
        div.style.cursor = 'pointer';
      }

      const pips = pipsBySlot[vm.dataKey]
        .slice(-2)
        .map((badge) => `<span class="ability-evo-pip" title="${this.escapeHtml(badge)}">\u2726 ${this.escapeHtml(badge)}</span>`)
        .join('');

      const castBadgeHtml = vm.castModeShortBadge
        ? `<span class="ability-cast-badge ${vm.effectiveCastMode === 'indicator' ? 'is-indicator' : 'is-instant'}">${vm.castModeShortBadge}</span>`
        : '';
      const sweepHtml =
        vm.cooldownSweepPct > 0
          ? `<div class="ability-cd-sweep" style="--cd-sweep-pct: ${vm.cooldownSweepPct}%;" aria-hidden="true"></div>`
          : '';
      const cdText = vm.locked
        ? `Lv.${LEVEL_SCALING_CONFIG.ultimateUnlockLevel}`
        : vm.cooldownRemaining > 0.05
          ? `${vm.cooldownRemaining.toFixed(1)}s`
          : 'READY';

      div.innerHTML = `
        ${sweepHtml}
        <div class="ability-slot-head">
          <span class="ability-slot-keys">
            <span class="ability-key">${vm.keycap}</span>
            ${castBadgeHtml}
          </span>
          <span class="ability-cd">${cdText}</span>
        </div>
        <div class="ability-name">${this.escapeHtml(vm.socket.ability.name)}</div>
        ${pips ? `<div class="ability-evo-pips">${pips}</div>` : ''}
      `;
      this.mobaSkillbarContainer.appendChild(div);
    }
  }

  // ---------------------------------------------------------------------------
  // Shops: Fountain Shop (B anywhere, buy within FOUNTAIN_SHOP_RANGE) and landmark tile shops (F)
  // ---------------------------------------------------------------------------

  /** World position of a team's home fountain from shared canonical coords (-2,-2 crimson, +2,+2 cobalt). */
  private getTeamFountainPos(team: string): { x: number; z: number } {
    return getTeamFountainWorldPos(team === 'cobalt' ? 'cobalt' : 'crimson');
  }

  private openShop(shopId: ShopId, tileId?: string, forwardShop = false): void {
    if (!this.isCombatPhaseActive() || this.isPlacementOverlayActive()) return;
    const me = this.getLocalPlayer();
    if (!me || me.isPlacingTile) return;
    this.shopWasNear = false;
    this.shopPanel.open(shopId, tileId, forwardShop);
    this.refreshShopUi();
  }

  private toggleFountainShop(): void {
    if (this.shopPanel.openShopId === 'fountain') {
      this.shopPanel.close();
    } else {
      this.openShop('fountain');
    }
  }

  /** F: open the nearby tile shop, unless a chest prompt is showing (F channels the chest then). */
  private tryOpenNearTileShop(): void {
    const target = this.nearTileShop;
    if (!target || !this.btnOpenChest.classList.contains('hidden')) return;
    if (this.shopPanel.openShopId === target.shopId && this.shopPanel.openTileId === target.tileId) {
      this.shopPanel.close();
    } else {
      this.openShop(target.shopId, target.tileId, target.forwardShop);
    }
  }

  private refreshShopUi(): void {
    if (!this.latestSnapshot) return;
    this.updateShopUi(
      this.latestSnapshot,
      this.isCombatPhaseActive() ? this.getLocalPlayer() : undefined
    );
  }

  /** Prompt pill, range locks and auto-close. Called on every snapshot. */
  private updateShopUi(snapshot: WorldSnapshot, me: PlayerState | undefined): void {
    if (!me || me.isPlacingTile || this.isPlacementOverlayActive()) {
      this.nearTileShop = null;
      this.setShopPrompt(null);
      this.shopPanel.close();
      return;
    }

    const fountain = this.getTeamFountainPos(me.team);
    const fountainDist = Math.hypot(me.x - fountain.x, me.z - fountain.z);

    // Nearest tile shop this team can use
    let nearTile: { shopId: ShopId; tileId: string; forwardShop: boolean } | null = null;
    let bestDist = Infinity;
    for (const tile of snapshot.tiles) {
      if (!isTileShopOpenFor(tile, me.team)) continue;
      const shopId = getTileShopId(tile);
      if (!shopId) continue;
      const a = getTileShopAnchor(tile);
      const d = Math.hypot(me.x - a.x, me.z - a.z);
      if (d <= TILE_SHOP_PROMPT_RANGE && d < bestDist) {
        bestDist = d;
        nearTile = { shopId, tileId: tile.id, forwardShop: isForwardUpgradeShopTile(tile) };
      }
    }
    this.nearTileShop = nearTile;

    // Keep the open panel honest: buy range, walking away, lost tiles
    const openId = this.shopPanel.openShopId;
    if (openId === 'fountain') {
      if (fountainDist <= FOUNTAIN_SHOP_RANGE * 2) {
        this.shopWasNear = true;
      } else if (this.shopWasNear) {
        // Walked away from the fountain (browsing from afar with B stays open)
        this.shopPanel.close();
      }
      // Heroes who are down can buy upgrades from anywhere (they respawn at the fountain)
      if (this.shopPanel.isOpen()) {
        this.shopPanel.update(me, fountainDist <= FOUNTAIN_SHOP_RANGE || me.respawnTimer > 0);
      }
    } else if (openId) {
      const tile = snapshot.tiles.find((t) => t.id === this.shopPanel.openTileId);
      if (!tile || !isTileShopOpenFor(tile, me.team)) {
        this.shopPanel.close();
      } else {
        const a = getTileShopAnchor(tile);
        const d = Math.hypot(me.x - a.x, me.z - a.z);
        if (d > TILE_SHOP_RANGE * 2) {
          this.shopPanel.close();
        } else {
          this.shopPanel.update(me, d <= TILE_SHOP_RANGE);
        }
      }
    }

    // Fountain Shop [B] prompt pill (Landmark Shop / Waystone Chest / Set-Piece share priority [F] badge)
    const nowOpen = this.shopPanel.openShopId;
    if (fountainDist <= FOUNTAIN_SHOP_RANGE && nowOpen !== 'fountain') {
      this.setShopPrompt({ shopId: 'fountain' });
    } else {
      this.setShopPrompt(null);
    }
  }

  private setShopPrompt(target: { shopId: ShopId; tileId?: string; forwardShop?: boolean } | null): void {
    this.shopPromptTarget = target;
    const interactKey = this.keybindStore.getInteractKeycap();
    const key = target ? `${target.shopId}:${target.tileId ?? ''}:${interactKey}` : '';
    if (key === this.shopPromptKey) return;
    this.shopPromptKey = key;
    this.shopPrompt.classList.toggle('hidden', !target);
    if (!target) return;
    const isFountain = target.shopId === 'fountain';
    const label = isFountain ? 'Fountain Shop' : SHOPS[target.shopId].title;
    this.shopPrompt.style.setProperty('--shop-accent', SHOPS[target.shopId].accent);
    this.shopPrompt.innerHTML = `<span class="key-badge">${isFountain ? 'B' : interactKey}</span><span>${this.escapeHtml(label)}</span>`;
  }

  private renderEventCardsDock(me: PlayerState): void {
    const cardKeys = this.keybindStore.getEventCardKeycaps();
    const cardsSig = `${buildEventCardsDockSignature(me.cards)}|${cardKeys.join(',')}`;
    if (!this.eventCardsDockGuard.shouldRender(cardsSig)) return;

    this.hudCardsDock.innerHTML = '';
    for (let i = 0; i < me.cards.length; i++) {
      const card = me.cards[i];
      const defaultKeycap = formatEventCardKeycap(i);
      const customPrimary = cardKeys[i] || defaultKeycap.primary;
      const showDefaultAlt = customPrimary === defaultKeycap.primary && Boolean(defaultKeycap.alt);
      const keycapBadgeHtml = showDefaultAlt
        ? `${this.escapeHtml(customPrimary)}<span class="key-badge-alt">/${this.escapeHtml(defaultKeycap.alt)}</span>`
        : this.escapeHtml(customPrimary);
      const keycapTitle = showDefaultAlt ? defaultKeycap.combined : customPrimary;
      const cardEl = document.createElement('div');
      cardEl.className = 'event-card-item';
      cardEl.style.borderColor = card.accentColor;
      cardEl.title = `Cast ${card.name} (${keycapTitle})`;
      cardEl.innerHTML = `
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.8rem; font-weight: bold; color: #fff2d6;">${this.escapeHtml(card.name)}</span>
            <span class="key-badge event-card-keycap">${keycapBadgeHtml}</span>
          </div>
          <div style="font-size: 0.65rem; color: var(--bronze-bright);">${this.escapeHtml(card.subtitle)}</div>
          <div style="font-size: 0.68rem; color: var(--muted-text); margin-top: 2px;">${this.escapeHtml(card.description)}</div>
        </div>
      `;
      cardEl.addEventListener('click', () => {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: card.id });
      });
      this.hudCardsDock.appendChild(cardEl);
    }
  }

  private renderFinalScoreboard(snapshot: WorldSnapshot): void {
    const ms = snapshot.matchState;
    const me = this.getLocalPlayer();
    if (me && !this.matchPayoutRecorded) {
      this.matchPayoutRecorded = true;
      const won = ms?.winnerTeam ? ms.winnerTeam === me.team : Boolean(me.extracted);
      const payout = recordMatchPayout(me, snapshot.tiles, {
        deckId: snapshot.lockedDeckId ?? undefined,
        won,
        winReason: ms?.winReason ?? undefined,
      });
      this.renderVaultUI();
      const unlockedNames = (payout.newlyUnlockedTitles || [])
        .map((id) => HERO_MASTERY_TITLES.find((t) => t.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      this.metaPayoutCard.classList.remove('hidden');
      this.metaPayoutCard.innerHTML = `
        <div>
          <div style="font-size:0.68rem;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:var(--gold-primary);">
            Sanctum Vault Payout Earned
          </div>
          <div style="font-family:var(--font-display);font-size:1.15rem;font-weight:700;color:var(--gold-bright);margin-top:2px;">
            +\u265B ${payout.totalEarned} Abyssal Crowns
          </div>
          <div class="tabular" style="font-size:0.74rem;color:var(--parchment);margin-top:3px;">
            Score (+${payout.scoreCrowns}) &bull; Unspent Gold (+${payout.goldCrowns}) &bull; Extraction (+${payout.extractionCrowns})${
              payout.newlyDiscoveredCount > 0
                ? ` &bull; <span style="color:#4ade80;">+${payout.newlyDiscoveredCount} New Card(s) Mastered!</span>`
                : ''
            }${
              unlockedNames.length > 0
                ? ` &bull; <span style="color:#f3cf83;font-weight:700;">Title Unlocked: ${this.escapeHtml(unlockedNames.join(', '))}!</span>`
                : ''
            }
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="crown-balance-pill">Vault: \u265B ${payout.newCrownsBalance}</span>
          <button id="btn-open-vault-postmatch" class="btn-secondary" type="button">Spend in Vault &rarr;</button>
        </div>
      `;
      const vaultBtn = document.getElementById('btn-open-vault-postmatch');
      if (vaultBtn) {
        vaultBtn.addEventListener('click', () => {
          this.switchLobbyTab('vault');
          this.socket.emit(this.isLocalHost() ? 'reset_lobby' : 'leave_room');
        });
      }
    }

    const scoreboardSig = buildFinalScoreboardSignature(snapshot, this.localPlayerId);
    if (!this.finalScoreboardGuard.shouldRender(scoreboardSig)) return;

    if (ms && ms.winnerTeam) {
      const wTeam = ms.winnerTeam;
      const wName = wTeam === 'crimson' ? 'TEAM CRIMSON VICTORY!' : 'TEAM COBALT VICTORY!';
      const reasonText =
        ms.winReason === 'extraction'
          ? 'Completed uninterrupted Crucible Sky-Zeppelin Extraction!'
          : '15:00 Match Clock Expired — Won on Highest Manifest Score!';
      this.victoryTeamBanner.className = `victory-team-banner ${wTeam}`;
      this.victoryTeamBanner.innerHTML = `
        <div>
          <div style="font-family:var(--font-display);font-size:1.3rem;font-weight:900;color:${wTeam === 'crimson' ? '#fca5a5' : '#93c5fd'};">
            ${wName}
          </div>
          <div style="font-size:0.8rem;color:#e2e8f0;margin-top:2px;">${reasonText}</div>
        </div>
        <div class="tabular" style="text-align:right;font-size:0.82rem;color:#fde68a;">
          <div><strong style="color:#fca5a5;">Crimson:</strong> ${ms.teams.crimson.score} pts (${ms.teams.crimson.kills}K, ${ms.teams.crimson.tilesOwned} Turf)</div>
          <div><strong style="color:#93c5fd;">Cobalt:</strong> ${ms.teams.cobalt.score} pts (${ms.teams.cobalt.kills}K, ${ms.teams.cobalt.tilesOwned} Turf)</div>
        </div>
      `;
    } else {
      this.victoryTeamBanner.className = 'victory-team-banner hidden';
    }

    this.superlativesContainer.innerHTML = '';
    for (const sup of snapshot.superlatives || []) {
      const winner =
        snapshot.players.find((pl) => pl.id === sup.heroId || pl.name === sup.heroName) ??
        snapshot.teamRoster?.find((pl) => pl.id === sup.heroId || pl.name === sup.heroName);
      const winnerClass: HeroId = winner?.heroClass || 'garrik';
      const winnerMeta = HERO_ROSTER[winnerClass] || HERO_ROSTER.garrik;
      const winnerTeamColor = winner?.team === 'cobalt' ? '#2B7CE9' : '#D93829';
      const card = document.createElement('div');
      card.className = 'superlative-card';
      card.style.borderColor = sup.accentColor;
      card.innerHTML = `
        <div class="superlative-head">
          <div class="${VICTORIAN_PORTRAIT_FRAME_CLASS} superlative-portrait-frame" style="border-color: ${winnerTeamColor};">
            <img src="${PortraitCache.getUrl(winnerClass)}" alt="${this.escapeHtml(winnerMeta.name)}" />
          </div>
          <div class="superlative-head-text">
            <div style="font-size: 0.66rem; text-transform: uppercase; letter-spacing: 0.12em; color: ${sup.accentColor}; font-weight: 800;">
              ${this.escapeHtml(sup.title)}
            </div>
            <div style="font-size: 1.02rem; font-weight: bold; color: #fff2d6; margin: 2px 0;">
              ${this.escapeHtml(sup.heroName)}
            </div>
            <div style="font-size: 0.76rem; color: #fde047; font-weight: bold;">
              ${this.escapeHtml(sup.valueText)}
            </div>
          </div>
        </div>
        <div style="font-size: 0.68rem; color: var(--muted-text); margin-top: 6px;">
          ${this.escapeHtml(sup.subtitle)}
        </div>
      `;
      this.superlativesContainer.appendChild(card);
    }

    this.scoreboardTbody.innerHTML = '';
    const sbPlayerById = new Map(snapshot.players.map((p) => [p.id, p]));
    type ScoreboardEntry = {
      id: string;
      name: string;
      team: 'crimson' | 'cobalt';
      heroClass: HeroId;
      level: number;
      kills: number;
      deaths: number;
      extracted: boolean;
      full: typeof snapshot.players[number] | undefined;
    };
    const scoreboardEntries: ScoreboardEntry[] = [];
    if (snapshot.teamRoster && snapshot.teamRoster.length > 0) {
      for (const stub of snapshot.teamRoster) {
        const full = sbPlayerById.get(stub.id);
        scoreboardEntries.push({
          id: stub.id,
          name: full?.name ?? stub.name,
          team: full?.team ?? stub.team,
          heroClass: full?.heroClass ?? stub.heroClass,
          level: full?.level ?? stub.level,
          kills: full?.kills ?? stub.kills,
          deaths: full?.deaths ?? stub.deaths,
          extracted: full?.extracted ?? stub.extracted,
          full,
        });
      }
      for (const p of snapshot.players) {
        if (!scoreboardEntries.some((e) => e.id === p.id)) {
          scoreboardEntries.push({
            id: p.id,
            name: p.name,
            team: p.team,
            heroClass: p.heroClass,
            level: p.level,
            kills: p.kills,
            deaths: p.deaths,
            extracted: p.extracted,
            full: p,
          });
        }
      }
    } else {
      for (const p of snapshot.players) {
        scoreboardEntries.push({
          id: p.id,
          name: p.name,
          team: p.team,
          heroClass: p.heroClass,
          level: p.level,
          kills: p.kills,
          deaths: p.deaths,
          extracted: p.extracted,
          full: p,
        });
      }
    }

    const sorted = scoreboardEntries.sort((a, b) => {
      const sa = a.full ? a.full.score.totalScore : -1;
      const sb = b.full ? b.full.score.totalScore : -1;
      if (sa !== sb) return sb - sa;
      return b.kills - b.deaths - (a.kills - a.deaths);
    });

    const equippedScoreboardTitle = getEquippedTitle();
    sorted.forEach((entry, idx) => {
      const p = entry.full;
      const tr = document.createElement('tr');
      const isMe = entry.id === this.localPlayerId;
      const meta = HERO_ROSTER[entry.heroClass] || HERO_ROSTER.garrik;
      const teamCol = entry.team === 'cobalt' ? '#2B7CE9' : '#D93829';
      if (isMe) {
        tr.style.background = 'rgba(240, 156, 50, 0.14)';
      }
      const farmingText = p
        ? `${p.score.farmingScore} pts (${p.score.spawnerKills} Spawners / ${p.score.mobKills} Mobs)`
        : 'Hidden in Mist';
      const bossText = p
        ? `${p.score.bossHunterScore} pts (${p.score.minibossDamage} Dmg)`
        : '—';
      const sabotageText = p
        ? `${p.score.sabotageScore} pts (${p.score.sabotagePlays} Plays)`
        : '—';
      const extractionHtml = entry.extracted
        ? p
          ? `<span style="color: #4ade80; font-weight: bold;">+${p.score.extractionBonus} pts (#${p.extractionOrder})</span>`
          : '<span style="color: #4ade80; font-weight: bold;">Extracted</span>'
        : '<span style="color: #f87171;">Left in Mist</span>';
      const totalScoreText = p ? `${p.score.totalScore}` : '—';

      tr.innerHTML = `
        <td>
          <div class="scoreboard-hero-cell">
            <span class="${VICTORIAN_PORTRAIT_FRAME_CLASS} scoreboard-portrait-frame" style="border-color: ${teamCol};">
              <img src="${PortraitCache.getUrl(entry.heroClass)}" alt="${this.escapeHtml(meta.name)}" />
            </span>
            <div>
              <strong>#${idx + 1} ${this.escapeHtml(entry.name)}</strong>
              <span style="color:${entry.team === 'cobalt' ? '#2B7CE9' : '#D93829'};font-size:0.7rem;font-weight:800;margin-left:3px;">[${entry.team === 'cobalt' ? 'COBALT' : 'CRIMSON'}]</span>
              ${isMe ? `<span style="color:#fde047;font-size:0.7rem;font-weight:700;">(You)</span><span class="prestige-title-tag" style="color:${equippedScoreboardTitle.badgeColor};">${this.escapeHtml(equippedScoreboardTitle.name)}</span>` : ''}
            </div>
          </div>
        </td>
        <td>${meta.shortName} (Lv.${entry.level}) \u2022 ${entry.kills}/${entry.deaths}</td>
        <td>${farmingText}</td>
        <td>${bossText}</td>
        <td>${sabotageText}</td>
        <td>${extractionHtml}</td>
        <td style="font-size: 1.05rem; font-weight: bold; color: #fde047;">${totalScoreText}</td>
      `;
      this.scoreboardTbody.appendChild(tr);
    });
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (ch) => {
      const map: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return map[ch] || ch;
    });
  }

  private animate(now: number): void {
    const dt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (this.latestSnapshot) {
      this.dungeonScene.setPlacementContext(
        this.tilePlacementOverlay.getSceneContext(this.latestSnapshot, this.localPlayerId)
      );
      let localPredicted: PlayerState | null = null;
      if (this.localPlayerId) {
        const rawMe = this.getLocalPlayer();
        if (
          rawMe &&
          this.isCombatPhaseActive() &&
          !rawMe.isPlacingTile &&
          rawMe.respawnTimer <= 0 &&
          !rawMe.extracted
        ) {
          const kbMove = computeIsometricMoveVector(this.keysPressed);
          const kbMoving = Math.hypot(kbMove.moveX, kbMove.moveZ) > 0.05;
          const moveX = kbMoving ? kbMove.moveX : this.lastGamepadMoveX;
          const moveZ = kbMoving ? kbMove.moveZ : this.lastGamepadMoveZ;
          const aimRef = this.movementPredictor.applyToPlayerState(rawMe);
          const aimRay = this.latestGamepadAim || this.dungeonScene.getAimRayForPlayer(aimRef);
          this.movementPredictor.stepFrame(
            dt,
            { moveX, moveZ, aimAngle: aimRay.aimAngle },
            this.latestSnapshot,
            this.localPlayerId
          );
          localPredicted = this.movementPredictor.applyToPlayerState(rawMe);
        } else if (rawMe) {
          this.movementPredictor.stepFrame(
            dt,
            { moveX: 0, moveZ: 0, aimAngle: rawMe.aimAngle },
            this.latestSnapshot,
            this.localPlayerId
          );
        }
      }
      const activeAimSlot =
        this.castController.getAimingSlot() ?? this.hoveredSkillSlot ?? 'lmb';
      this.dungeonScene.syncSnapshot(
        this.latestSnapshot,
        this.localPlayerId,
        dt,
        this.latestGamepadAim,
        localPredicted,
        activeAimSlot
      );
    } else {
      this.dungeonScene.setPlacementContext(null);
    }
    this.dungeonScene.render();
    this.minimapWidget.render(this.latestSnapshot, this.localPlayerId, now * 0.001);

    requestAnimationFrame((t) => this.animate(t));
  }
}

new GameClient();
