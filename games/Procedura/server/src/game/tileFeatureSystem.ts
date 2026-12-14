import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type CombatFloatingEvent,
  type DeathCause,
  type GameAudioEvent,
  type LootType,
  type ObstacleData,
  type PlayerState,
  type TeamId,
  type TileData,
  type TileFeatureKind,
  type TileFeatureState,
  type WorldBossId,
} from '../../../shared/protocol.js';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures.js';
import {
  pointToSegmentDistSq,
  type CompiledTileTopology,
} from '../../../shared/tileTopology.js';
import { applyClampedKnockback, clampSpawnPointWalkable } from './playerPhysics.js';
import { canHeroDamageHero } from './teamRules.js';

/** Default body radii used by walkability / crush checks when a hero has no override. */
export const FEATURE_HERO_BODY_RADIUS = 0.55;
export const FEATURE_MOB_BODY_RADIUS = 0.45;

/** Directions a statue tries to fall, as turns away from "straight away from the attacker". */
export const STATUE_FALL_TURNS: readonly number[] = [
  0,
  Math.PI / 4,
  -Math.PI / 4,
  Math.PI / 2,
  -Math.PI / 2,
  (3 * Math.PI) / 4,
  -(3 * Math.PI) / 4,
  Math.PI,
];

/** Server-only bookkeeping for a tile set-piece (the snapshot only carries `state`). */
export interface InternalTileFeature {
  state: TileFeatureState;
  /** How close a hero's hit must land (0 for brush, which cannot be hit). */
  hitRadius: number;
  /** Countdown to the next puddle tick while a brazier / vat is active. */
  tickTimer: number;
  /** Hero who set it off (gets the credit for monsters a brazier burns). */
  ownerId: string | null;
  /** Ids of the temporary wall chunks a toppled statue laid down. */
  wallObstacleIds: string[];
  /** Pending terrain_gizmo launch target during the 0.6s landing telegraph. */
  pendingLaunchHeroId?: string | null;
  pendingLaunchX?: number;
  pendingLaunchZ?: number;
}

interface RhythmicHazardRuntime {
  stage: 'idle' | 'warning' | 'erupting';
  stageTimer: number;
  tickTimer: number;
  damperActorId: string | null;
}

/** Lightweight target descriptor exposed to hero abilities (`CombatContext.features`). */
export interface HittableFeatureTarget {
  id: string;
  x: number;
  z: number;
  hitRadius: number;
}

/** Minimal enemy shape required by tile feature interactions and ticks. */
export interface TileFeatureEnemyLike {
  id: string;
  x: number;
  z: number;
  hp: number;
  isBoss?: boolean;
  worldBossId?: WorldBossId;
  ironhideCracked?: boolean;
  burning?: boolean;
  burnTimer: number;
  slowed?: boolean;
  slowTimer: number;
  chilled?: boolean;
  chillTimer?: number;
  stunTimer?: number;
  pacifiedTimer?: number;
  provoked?: boolean;
  state?: string;
  tier?: 1 | 2 | 3;
  isTileChampion?: boolean;
}

/**
 * Narrow host adapter between `TileFeatureSystem` and `GameRoom` (or a test double).
 */
export interface TileFeatureHost<TEnemy extends TileFeatureEnemyLike = TileFeatureEnemyLike> {
  getPlayers: () => Iterable<PlayerState>;
  getPlayerById: (playerId: string) => PlayerState | undefined;
  getEnemies: () => Iterable<TEnemy>;
  getTileById: (tileId: string) => TileData | undefined;
  isPvpDamageEnabled: () => boolean;
  isPointWalkable: (
    worldX: number,
    worldZ: number,
    entityRadius?: number,
    ignoreObstacleId?: string
  ) => boolean;
  placeTemporaryObstacle: (
    worldX: number,
    worldZ: number,
    kind: ObstacleData['kind'],
    radius: number,
    durationMs: number
  ) => string | null;
  spawnLoot: (kind: LootType, x: number, z: number, value: number) => void;
  applyPlayerHeal: (hero: PlayerState, rawAmount: number) => number;
  damagePlayer: (
    player: PlayerState,
    rawDamage: number,
    source: 'enemy' | 'fog' | 'self_burn',
    attacker?: PlayerState,
    cause?: DeathCause
  ) => void;
  damageEnemy: (enemy: TEnemy, rawAmount: number, attacker: PlayerState, isCrit?: boolean) => void;
  chillEnemy: (enemy: TEnemy, attacker: PlayerState, seconds: number) => void;
  /** Removes an enemy killed by unowned environmental damage (e.g. brazier with no owner). */
  killUnownedEnemy: (enemy: TEnemy) => void;
  crackBossIronhide: (boss: TEnemy, reason: string) => void;
  pushHeroDirectional: (hero: PlayerState, dirX: number, dirZ: number, rawDistance: number) => void;
  pushHeroRadial: (
    hero: PlayerState,
    originX: number,
    originZ: number,
    rawDistance: number,
    pullInward?: boolean
  ) => void;
  pushFloatingEvent: (
    x: number,
    z: number,
    text: string,
    color: string,
    kind: CombatFloatingEvent['kind'],
    meta?: { targetId?: string; sourceId?: string; amount?: number; isCritical?: boolean }
  ) => void;
  emitSoundEvent: (ev: Omit<GameAudioEvent, 'id'>) => void;
  /** Wave B topology/FoW/slipstream/highlight hooks (optional for backward-compatible test doubles). */
  setTopologyFeatureOpen?: (tileId: string, featureId: string, isOpen: boolean) => void;
  setTopologyFeatureClosed?: (tileId: string, featureId: string, isClosed: boolean) => void;
  setTileSlipstreamReversed?: (tileId: string, reversed: boolean) => void;
  getCompiledTileTopology?: (tile: TileData) => CompiledTileTopology | null;
  addTempReveal?: (
    team: TeamId,
    x: number,
    z: number,
    radius: number,
    durationSec: number
  ) => void;
  onContraptionHighlight?: (
    actor: PlayerState,
    victim: PlayerState,
    feature: TileFeatureState,
    callout: string
  ) => void;
  /** Optional RNG override for deterministic tests (defaults to `Math.random`). */
  random?: () => number;
}

/**
 * Per-kind behavior descriptor for interactive and passive tile features.
 * Wave B authored Special Spot archetypes (`choke_switch`, `rhythmic_hazard`, `terrain_gizmo`,
 * `scout_bell`, `bargain_kiosk`, `destructible_barricade`, `directional_vane`) plug directly
 * into this registry without expanding `GameRoom.ts`.
 */
export interface TileFeatureBehavior<TEnemy extends TileFeatureEnemyLike = TileFeatureEnemyLike> {
  /** If true, the feature does not tick through phase transitions once spent (e.g. `breakable_stall`). */
  permanentOnceSpent?: boolean;
  /** Called when a hero damages/triggers this feature while it is hittable. */
  onHit?: (
    sys: TileFeatureSystem<TEnemy>,
    f: InternalTileFeature,
    amount: number,
    attacker: PlayerState
  ) => void;
  /** Called each tick while `phase === 'ready'` (e.g. proximity triggers or rhythmic timers). */
  onReadyTick?: (sys: TileFeatureSystem<TEnemy>, f: InternalTileFeature, dt: number) => void;
  /** Called each tick while `phase === 'active'` and `timer > 0`. */
  onActiveTick?: (sys: TileFeatureSystem<TEnemy>, f: InternalTileFeature, dt: number) => void;
  /** Called on `active -> spent`; performs cleanup and returns the cooldown duration in seconds. */
  onActiveExpired?: (sys: TileFeatureSystem<TEnemy>, f: InternalTileFeature) => number;
  /** Called each tick for every mounted feature of this kind regardless of phase (passive auras/patches). */
  onPassiveTick?: (sys: TileFeatureSystem<TEnemy>, feat: TileFeatureState, dt: number) => void;
}

/** Returns true when a set-piece can currently accept a hero hit. */
export function isFeatureHittable(feat: TileFeatureState): boolean {
  if (feat.phase !== 'ready') return false;
  if (
    feat.kind === 'breakable_stall' ||
    feat.kind === 'destructible_barricade' ||
    feat.kind === 'colonnade'
  ) {
    return feat.hp > 0;
  }
  return true;
}

/** Feature kinds that respond to `[F]` direct interaction in addition to hits. */
const INTERACTABLE_FEATURE_KINDS: ReadonlySet<TileFeatureKind> = new Set<TileFeatureKind>([
  'choke_switch',
  'terrain_gizmo',
  'scout_bell',
  'bargain_kiosk',
  'directional_vane',
]);

/** Computes the melee/projectile hit radius for a hittable feature kind (0 for non-hittable features). */
export function computeFeatureHitRadius(kind: TileFeatureKind): number {
  const C = TILE_FEATURE_CONFIG;
  switch (kind) {
    case 'glowcap_brush':
    case 'ice_sheet':
    case 'rhythmic_hazard':
      return 0;
    case 'colonnade':
      return C.colonnadeRadius;
    case 'tippable_brazier':
      return C.brazierHitRadius;
    case 'alchemy_vat':
      return C.vatHitRadius;
    case 'breakable_stall':
      return C.stallHitRadius;
    case 'slag_crucible':
      return C.slagCrucibleObstacleRadius + 0.35;
    case 'steam_vent':
      return C.steamVentObstacleRadius + 0.35;
    case 'signal_beacon':
      return C.signalBeaconObstacleRadius + 0.35;
    case 'tidal_sluice':
      return C.tidalSluiceObstacleRadius + 0.35;
    case 'toppling_statue':
      return C.statueHitRadius;
    case 'choke_switch':
      return C.chokeSwitchHitRadius;
    case 'terrain_gizmo':
      return C.terrainGizmoRadius;
    case 'scout_bell':
      return C.scoutBellHitRadius;
    case 'bargain_kiosk':
      return C.bargainKioskHitRadius;
    case 'destructible_barricade':
      return C.barricadeHitRadius;
    case 'directional_vane':
      return C.directionalVaneHitRadius;
  }
}

function filterInPlace<T>(arr: T[], predicate: (item: T) => boolean): void {
  let write = 0;
  for (let read = 0; read < arr.length; read++) {
    if (predicate(arr[read])) {
      arr[write++] = arr[read];
    }
  }
  arr.length = write;
}

function createDefaultBehaviors<TEnemy extends TileFeatureEnemyLike>(): Record<
  TileFeatureKind,
  TileFeatureBehavior<TEnemy>
> {
  const C = TILE_FEATURE_CONFIG;

  const tipPuddle = (
    sys: TileFeatureSystem<TEnemy>,
    f: InternalTileFeature,
    attacker: PlayerState
  ): void => {
    const feat = f.state;
    const isBrazier = feat.kind === 'tippable_brazier' || feat.kind === 'slag_crucible';
    const offset = isBrazier ? C.brazierPuddleOffset : C.vatPuddleOffset;
    // The puddle spills directly away from whoever hit it
    const dx = feat.x - attacker.x;
    const dz = feat.z - attacker.z;
    const dist = Math.hypot(dx, dz);
    feat.fxX = dist > 0.001 ? feat.x + (dx / dist) * offset : feat.x;
    feat.fxZ = dist > 0.001 ? feat.z + (dz / dist) * offset : feat.z;
    feat.phase = 'active';
    feat.timer = isBrazier ? C.brazierBurnSec : C.vatSlowSec;
    f.tickTimer = 0;
    f.ownerId = attacker.id;
    sys.host.pushFloatingEvent(
      feat.x,
      feat.z,
      feat.kind === 'slag_crucible'
        ? 'Slag Crucible Tipped!'
        : feat.kind === 'tippable_brazier'
          ? 'Brazier Tipped!'
          : 'Vat Spilled!',
      isBrazier ? '#fb923c' : '#a3e635',
      'status'
    );
    sys.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
  };

  const brazierBehavior: TileFeatureBehavior<TEnemy> = {
    onHit: (sys, f, _amount, attacker) => tipPuddle(sys, f, attacker),
    onActiveTick: (sys, f, dt) => {
      f.tickTimer -= dt;
      if (f.tickTimer <= 0) {
        f.tickTimer += C.brazierTickSec;
        sys.applyBrazierTick(f);
      }
    },
    onActiveExpired: () => C.brazierRelightSec,
  };

  // Wave B parity polish: Slag Crucible spills molten crust (lighter DoT + canonical CHILL_SLOW_MULT)
  const slagCrucibleBehavior: TileFeatureBehavior<TEnemy> = {
    onHit: (sys, f, _amount, attacker) => tipPuddle(sys, f, attacker),
    onActiveTick: (sys, f, dt) => {
      f.tickTimer -= dt;
      if (f.tickTimer <= 0) {
        f.tickTimer += C.brazierTickSec;
        sys.applySlagCrucibleTick(f);
      }
    },
    onActiveExpired: () => C.brazierRelightSec,
  };

  return {
    glowcap_brush: {},
    colonnade: {
      permanentOnceSpent: true,
      onHit: (sys, f, amount, attacker) => {
        const feat = f.state;
        if (feat.maxHp <= 0) {
          feat.maxHp = 160;
          feat.hp = 160;
        }
        feat.hp = Math.max(0, feat.hp - amount);
        sys.host.pushFloatingEvent(feat.x, feat.z, `-${amount}`, '#cbd5e1', 'enemy_hit', {
          targetId: feat.id,
          sourceId: attacker.id,
          amount,
        });
        sys.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
        if (feat.hp <= 0) {
          const tile = sys.host.getTileById(feat.tileId);
          if (tile && feat.obstacleId) {
            tile.obstacles = tile.obstacles.filter((obs) => obs.id !== feat.obstacleId);
          }
          if (feat.linkedWallId) {
            sys.host.setTopologyFeatureOpen?.(feat.tileId, feat.linkedWallId, true);
          }
          feat.phase = 'spent';
          feat.timer = 0;
          feat.flags = (feat.flags ?? 0) | 1;
          sys.host.pushFloatingEvent(feat.x, feat.z, 'Colonnade Crumbled!', '#e2e8f0', 'status');
          sys.host.emitSoundEvent({
            kind: 'spawner_destroy',
            x: feat.x,
            z: feat.z,
            playerId: attacker.id,
          });
        }
      },
    },
    ice_sheet: {
      onPassiveTick: (sys, feat) => {
        for (const s of sys.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - feat.x, s.z - feat.z) <= C.iceSheetRadius) {
            s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 0.35);
          }
        }
        for (const en of sys.host.getEnemies()) {
          if (Math.hypot(en.x - feat.x, en.z - feat.z) <= C.iceSheetRadius) {
            en.slowTimer = Math.max(en.slowTimer, 0.35);
            en.slowed = true;
          }
        }
      },
    },
    breakable_stall: {
      permanentOnceSpent: true,
      onHit: (sys, f, amount, attacker) => {
        const feat = f.state;
        feat.hp = Math.max(0, feat.hp - amount);
        sys.host.pushFloatingEvent(feat.x, feat.z, `-${amount}`, '#fdba74', 'enemy_hit', {
          targetId: feat.id,
          sourceId: attacker.id,
          amount,
        });
        sys.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
        if (feat.hp <= 0) {
          // Smashed for good: the stall stops blocking movement and shots, and leaves a little gold
          const tile = sys.host.getTileById(feat.tileId);
          if (tile && feat.obstacleId) {
            tile.obstacles = tile.obstacles.filter((obs) => obs.id !== feat.obstacleId);
          }
          const rand = sys.host.random ? sys.host.random() : Math.random();
          const gold = C.stallGoldMin + Math.floor(rand * (C.stallGoldMax - C.stallGoldMin + 1));
          sys.host.spawnLoot('gold_pile', feat.x, feat.z, gold);
          feat.phase = 'spent';
          feat.timer = 0;
          sys.host.pushFloatingEvent(feat.x, feat.z, 'Stall Smashed!', '#fbbf24', 'status');
          sys.host.emitSoundEvent({
            kind: 'spawner_destroy',
            x: feat.x,
            z: feat.z,
            playerId: attacker.id,
          });
        }
      },
    },
    toppling_statue: {
      onHit: (sys, f, _amount, attacker) => sys.toppleStatue(f, attacker),
      onActiveExpired: (sys, f) => {
        // The wall chunks also carry `expiresAt`; this clears whatever is left when the match clock says so
        if (f.wallObstacleIds.length > 0) {
          const tile = sys.host.getTileById(f.state.tileId);
          if (tile) {
            tile.obstacles = tile.obstacles.filter((obs) => !f.wallObstacleIds.includes(obs.id));
          }
          f.wallObstacleIds = [];
        }
        return C.statueResetSec;
      },
    },
    tippable_brazier: brazierBehavior,
    slag_crucible: slagCrucibleBehavior,
    alchemy_vat: {
      onHit: (sys, f, _amount, attacker) => tipPuddle(sys, f, attacker),
      onActiveTick: (sys, f, dt) => {
        f.tickTimer -= dt;
        if (f.tickTimer <= 0) {
          f.tickTimer += C.vatTickSec;
          sys.applyVatTick(f.state);
        }
      },
      onActiveExpired: () => C.vatRefillSec,
    },
    steam_vent: {
      onHit: (sys, f, _amount, attacker) => sys.triggerSteamVentEruption(f, attacker),
      onReadyTick: (sys, f) => {
        const feat = f.state;
        for (const s of sys.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - feat.x, s.z - feat.z) <= C.steamVentObstacleRadius + 0.75) {
            sys.triggerSteamVentEruption(f);
            break;
          }
        }
      },
      onActiveExpired: () => 14.0,
    },
    signal_beacon: {
      onHit: (sys, f, _amount, attacker) => {
        const feat = f.state;
        feat.phase = 'active';
        feat.timer = 8.0;
        f.tickTimer = 0;
        f.ownerId = attacker.id;
        for (const s of sys.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - feat.x, s.z - feat.z) <= C.signalBeaconRadius) {
            s.activeBuffs.chilled = 0;
            s.rootTimer = 0;
            if (s.team === attacker.team) {
              sys.host.applyPlayerHeal(s, 18);
            }
          }
        }
        sys.host.pushFloatingEvent(feat.x, feat.z, 'Signal Beacon Lit!', '#38bdf8', 'status');
        sys.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
      },
      onActiveTick: (sys, f, dt) => {
        if (!f.ownerId) return;
        const ownerTeam = sys.host.getPlayerById(f.ownerId)?.team;
        if (!ownerTeam) return;
        const feat = f.state;
        for (const s of sys.host.getPlayers()) {
          if (s.team !== ownerTeam || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - feat.x, s.z - feat.z) <= C.signalBeaconRadius) {
            sys.host.applyPlayerHeal(s, 6 * dt);
          }
        }
      },
      onActiveExpired: () => 14.0,
      onPassiveTick: (sys, feat) => {
        for (const s of sys.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - feat.x, s.z - feat.z) <= C.signalBeaconRadius) {
            s.activeBuffs.chilled = 0;
          }
        }
      },
    },
    tidal_sluice: {
      onHit: (sys, f, _amount, attacker) => {
        const feat = f.state;
        const dx = feat.x - attacker.x;
        const dz = feat.z - attacker.z;
        const len = Math.hypot(dx, dz);
        const dirX = len > 0.001 ? dx / len : Math.sin(attacker.aimAngle);
        const dirZ = len > 0.001 ? dz / len : Math.cos(attacker.aimAngle);
        feat.fxX = feat.x + dirX * 2.0;
        feat.fxZ = feat.z + dirZ * 2.0;
        feat.phase = 'active';
        feat.timer = 2.5;
        f.tickTimer = 0;
        f.ownerId = attacker.id;
        for (const en of sys.host.getEnemies()) {
          if (Math.hypot(en.x - feat.fxX, en.z - feat.fxZ) <= C.tidalSluiceRadius) {
            sys.host.chillEnemy(en, attacker, 2.0);
            sys.host.damageEnemy(en, 24, attacker, false);
            applyClampedKnockback(
              en,
              dirX,
              dirZ,
              3.5,
              FEATURE_MOB_BODY_RADIUS,
              (wx, wz, r) => sys.host.isPointWalkable(wx, wz, r)
            );
          }
        }
        const pvpEnabled = sys.host.isPvpDamageEnabled();
        for (const s of sys.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (!canHeroDamageHero(attacker, s, pvpEnabled)) continue;
          if (Math.hypot(s.x - feat.fxX, s.z - feat.fxZ) <= C.tidalSluiceRadius) {
            sys.host.damagePlayer(s, 24, 'enemy', attacker);
            s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, 2.0);
            sys.host.pushHeroDirectional(s, dirX, dirZ, 4.8);
          }
        }
        sys.host.pushFloatingEvent(feat.x, feat.z, 'Tidal Sluice Surge!', '#2dd4bf', 'status');
        sys.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
      },
      onActiveExpired: () => 14.0,
    },
    choke_switch: {
      onHit: (sys, f, _amount, attacker) => sys.triggerChokeSwitch(f, attacker),
      onActiveExpired: (sys, f) => sys.expireChokeSwitch(f),
    },
    rhythmic_hazard: {
      onPassiveTick: (sys, feat, dt) => sys.tickRhythmicHazard(feat, dt),
    },
    terrain_gizmo: {
      onHit: (sys, f, _amount, attacker) => sys.triggerTerrainGizmo(f, attacker),
      onReadyTick: (sys, f) => {
        const feat = f.state;
        for (const s of sys.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - feat.x, s.z - feat.z) <= 1.15) {
            sys.triggerTerrainGizmo(f, s);
            break;
          }
        }
      },
      onActiveExpired: (sys, f) => sys.completeTerrainGizmoLaunch(f),
    },
    scout_bell: {
      onHit: (sys, f, _amount, attacker) => sys.triggerScoutBell(f, attacker),
      onActiveExpired: () => C.scoutBellCooldownSec,
    },
    bargain_kiosk: {
      onHit: (sys, f, _amount, attacker) => sys.triggerBargainKiosk(f, attacker),
      onActiveExpired: () => C.bargainKioskCooldownSec,
    },
    destructible_barricade: {
      permanentOnceSpent: true,
      onHit: (sys, f, amount, attacker) => sys.damageBarricade(f, amount, attacker),
    },
    directional_vane: {
      onHit: (sys, f, _amount, attacker) => sys.triggerDirectionalVane(f, attacker),
      onActiveExpired: (sys, f) => {
        const feat = f.state;
        feat.flags = (feat.flags ?? 0) & ~1;
        sys.host.setTileSlipstreamReversed?.(feat.tileId, false);
        return 14.0;
      },
    },
  };
}

/**
 * Manages interactive tile set-pieces, passive tile feature patches/auras, and Glowcap Brush
 * stealth timers. Extracted from `GameRoom` so tile feature lifecycles and Wave B Special Spot
 * archetypes stay isolated and directly unit-testable.
 */
export class TileFeatureSystem<TEnemy extends TileFeatureEnemyLike = TileFeatureEnemyLike> {
  public readonly host: TileFeatureHost<TEnemy>;
  public readonly tileFeatures = new Map<string, TileFeatureState>();
  /** Set-pieces a hero can hit (everything except brush/passive patches), kept flat for tick loops. */
  public readonly hittableFeatures: InternalTileFeature[] = [];
  public readonly brushFeatures: TileFeatureState[] = [];
  /** What hero abilities see of `hittableFeatures` (same order): position and hit radius. */
  public readonly hittableFeatureTargets: HittableFeatureTarget[] = [];
  /** Seconds each hero stays visible after attacking from Glowcap Brush (playerId -> seconds left). */
  public readonly brushRevealTimers = new Map<string, number>();

  private readonly behaviors: Record<TileFeatureKind, TileFeatureBehavior<TEnemy>>;
  private readonly rhythmicRuntimes = new Map<string, RhythmicHazardRuntime>();
  private readonly vaultBullionClaimedTiles = new Set<string>();

  constructor(host: TileFeatureHost<TEnemy>) {
    this.host = host;
    this.behaviors = createDefaultBehaviors<TEnemy>();
  }

  public clear(): void {
    this.tileFeatures.clear();
    this.hittableFeatures.length = 0;
    this.brushFeatures.length = 0;
    this.hittableFeatureTargets.length = 0;
    this.brushRevealTimers.clear();
    this.rhythmicRuntimes.clear();
    this.vaultBullionClaimedTiles.clear();
  }

  /** Mounts a temporary standalone Glowcap Brush patch (e.g. Emerald Weald FoW Briar Barricade). */
  public addTemporaryBrush(feat: TileFeatureState): void {
    this.tileFeatures.set(feat.id, feat);
    if (!this.brushFeatures.some((b) => b.id === feat.id)) {
      this.brushFeatures.push(feat);
    }
  }

  /** Removes a previously mounted temporary Glowcap Brush patch. */
  public removeTemporaryBrush(featId: string): void {
    this.tileFeatures.delete(featId);
    filterInPlace(this.brushFeatures, (b) => b.id !== featId);
  }

  /**
   * Replaces all mounted set-pieces belonging to `tileId` with `features`, rebuilding the flat
   * hittable, brush, and combat target lists in-place.
   */
  public mountTileFeatures(tileId: string, features: readonly TileFeatureState[]): void {
    for (const [featId, feat] of this.tileFeatures.entries()) {
      if (feat.tileId === tileId) {
        this.tileFeatures.delete(featId);
        this.rhythmicRuntimes.delete(featId);
      }
    }
    filterInPlace(this.hittableFeatures, (f) => f.state.tileId !== tileId);
    filterInPlace(this.brushFeatures, (f) => f.tileId !== tileId);

    for (const feat of features) {
      this.tileFeatures.set(feat.id, feat);
      if (feat.kind === 'glowcap_brush') {
        this.brushFeatures.push(feat);
        continue;
      }
      if (feat.kind === 'rhythmic_hazard') {
        const C = TILE_FEATURE_CONFIG;
        const period = feat.cycleSec ?? C.rhythmicHazardCycleSec;
        const idleSec = Math.max(1.0, period - C.rhythmicHazardTelegraphSec - C.rhythmicHazardEruptSec);
        this.rhythmicRuntimes.set(feat.id, {
          stage: 'idle',
          stageTimer: idleSec,
          tickTimer: 0,
          damperActorId: null,
        });
        continue;
      }
      const hitRadius = computeFeatureHitRadius(feat.kind);
      if (hitRadius <= 0) {
        continue;
      }
      this.hittableFeatures.push({
        state: feat,
        hitRadius,
        tickTimer: 0,
        ownerId: null,
        wallObstacleIds: [],
      });
    }

    this.syncHittableFeatureTargets();
  }

  public syncHittableFeatureTargets(): void {
    this.hittableFeatureTargets.length = 0;
    for (const f of this.hittableFeatures) {
      this.hittableFeatureTargets.push({
        id: f.state.id,
        x: f.state.x,
        z: f.state.z,
        hitRadius: f.hitRadius,
      });
    }
  }

  public isFeatureHittable(feat: TileFeatureState): boolean {
    if (!isFeatureHittable(feat)) return false;
    if (feat.kind === 'choke_switch' && this.isTileCollapsing(feat.tileId)) return false;
    return true;
  }

  /** True when the tile owning `tileId` is in Act 3 Collapse Warning (12 HP/s) or Collapsed. */
  public isTileCollapsing(tileId: string): boolean {
    const tile = this.host.getTileById(tileId);
    return Boolean(tile && (tile.collapseState === 'warning' || tile.collapseState === 'collapsed'));
  }

  /** Direct `[F]` interaction with the nearest ready Wave B Special Spot in range. */
  public interactNearestFeature(hero: PlayerState, maxRange = 3.8): boolean {
    if (hero.respawnTimer > 0 || hero.extracted || hero.isPlacingTile) return false;
    let best: InternalTileFeature | null = null;
    let bestDist = Infinity;
    for (const f of this.hittableFeatures) {
      const feat = f.state;
      if (!INTERACTABLE_FEATURE_KINDS.has(feat.kind)) continue;
      if (!this.isFeatureHittable(feat)) continue;
      const reach = Math.max(maxRange, f.hitRadius + 1.8);
      const dist = Math.hypot(hero.x - feat.x, hero.z - feat.z);
      if (dist <= reach && dist < bestDist) {
        bestDist = dist;
        best = f;
      }
    }
    if (!best) return false;
    this.damageFeature(best, 1, hero);
    return true;
  }

  /** Allows a specialist enemy (e.g. Foreman Fizz) to kick/tip a ready brazier with symmetric friendly fire. */
  public tipBrazierByEnemy(
    featureId: string,
    originX: number,
    originZ: number,
    aimTargetX?: number,
    aimTargetZ?: number
  ): boolean {
    const f = this.hittableFeatures.find((hf) => hf.state.id === featureId);
    if (!f) return false;
    const feat = f.state;
    if (feat.phase !== 'ready') return false;
    if (feat.kind !== 'tippable_brazier' && feat.kind !== 'slag_crucible') return false;
    const C = TILE_FEATURE_CONFIG;
    const dx = aimTargetX !== undefined ? aimTargetX - feat.x : feat.x - originX;
    const dz = aimTargetZ !== undefined ? aimTargetZ - feat.z : feat.z - originZ;
    const dist = Math.hypot(dx, dz);
    feat.fxX = dist > 0.001 ? feat.x + (dx / dist) * C.brazierPuddleOffset : feat.x;
    feat.fxZ = dist > 0.001 ? feat.z + (dz / dist) * C.brazierPuddleOffset : feat.z;
    feat.phase = 'active';
    feat.timer = C.brazierBurnSec;
    f.tickTimer = 0;
    f.ownerId = null;
    this.host.pushFloatingEvent(feat.x, feat.z, 'BRAZIER KICKED!', '#f97316', 'status');
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z });
    return true;
  }

  /** Look up a mounted hittable feature by ID and apply a hero hit to it. */
  public damageFeatureById(featureId: string, amount: number, attacker: PlayerState): void {
    for (const f of this.hittableFeatures) {
      if (f.state.id === featureId) {
        this.damageFeature(f, amount, attacker);
        break;
      }
    }
  }

  /** A hero's hit landed on a set-piece. Hits on anything not ready (or on brush) do nothing. */
  public damageFeature(f: InternalTileFeature, amount: number, attacker: PlayerState): void {
    const feat = f.state;
    if (!this.isFeatureHittable(feat)) return;
    const behavior = this.behaviors[feat.kind];
    behavior?.onHit?.(this, f, amount, attacker);
  }

  /** Runs every set-piece's timers, puddles, deck features, statue walls, and passive patches. */
  public update(dt: number): void {
    for (const f of this.hittableFeatures) {
      const feat = f.state;
      const behavior = this.behaviors[feat.kind];
      if (behavior?.permanentOnceSpent) continue;

      // CRITICAL Guardrail: Auto-open and disable all choke_switch / dynamic_gate locks
      // whenever their tile enters Act 3 Collapse Warning (12 HP/s) or Collapsed!
      if (feat.kind === 'choke_switch' && this.isTileCollapsing(feat.tileId)) {
        if (feat.phase !== 'spent' || ((feat.flags ?? 0) & 1) !== 0) {
          if (feat.linkedWallId && feat.variantTag !== 'chimney_damper') {
            this.host.setTopologyFeatureClosed?.(feat.tileId, feat.linkedWallId, false);
          }
          feat.flags = (feat.flags ?? 0) & ~1;
          feat.phase = 'spent';
          feat.timer = 0;
          f.ownerId = null;
        }
        continue;
      }

      if (feat.phase === 'ready') {
        behavior?.onReadyTick?.(this, f, dt);
        continue;
      }

      feat.timer = Math.max(0, feat.timer - dt);

      // Puddles / auras only tick while their active timer is still running
      if (feat.phase === 'active' && feat.timer > 0) {
        behavior?.onActiveTick?.(this, f, dt);
      }

      if (feat.timer > 0) continue;

      if (feat.phase === 'active') {
        feat.phase = 'spent';
        feat.timer = behavior?.onActiveExpired ? behavior.onActiveExpired(this, f) : 0;
      } else {
        // spent -> ready again
        feat.phase = 'ready';
        feat.timer = 0;
        feat.fxX = feat.x;
        feat.fxZ = feat.z;
        if (feat.kind === 'toppling_statue') {
          feat.angle = 0;
        }
        f.ownerId = null;
      }
    }

    // Passive patch/aura features: ice_sheet speed patch, signal_beacon chill-cleanse aura, rhythmic_hazard cycle
    for (const feat of this.tileFeatures.values()) {
      this.behaviors[feat.kind]?.onPassiveTick?.(this, feat, dt);
    }
  }

  /**
   * Topples a statue into a short-lived wall, away from the attacker. If the wall would not fit
   * that way (off the tile's playable interior, or onto something solid) it tries the neighbouring
   * directions; if nothing fits the statue stays up.
   */
  public toppleStatue(f: InternalTileFeature, attacker: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    const tile = this.host.getTileById(feat.tileId);
    if (!tile) return;
    const tileCx = tile.gridX * TILE_WORLD_SIZE;
    const tileCz = tile.gridZ * TILE_WORLD_SIZE;
    const ignoreId = feat.obstacleId ?? undefined;

    const baseAngle = Math.atan2(feat.x - attacker.x, feat.z - attacker.z);
    let fallAngle: number | null = null;
    for (const turn of STATUE_FALL_TURNS) {
      const ang = baseAngle + turn;
      const dirX = Math.sin(ang);
      const dirZ = Math.cos(ang);
      let fits = true;
      for (let i = 0; i < C.statueWallSegments; i++) {
        const along = C.statueWallFirstOffset + i * C.statueWallSpacing;
        const sx = feat.x + dirX * along;
        const sz = feat.z + dirZ * along;
        if (
          Math.abs(sx - tileCx) > C.statueWallMaxLocal ||
          Math.abs(sz - tileCz) > C.statueWallMaxLocal ||
          !this.host.isPointWalkable(sx, sz, C.statueWallSegmentRadius, ignoreId)
        ) {
          fits = false;
          break;
        }
      }
      if (fits) {
        fallAngle = ang;
        break;
      }
    }
    if (fallAngle === null) return;

    const dirX = Math.sin(fallAngle);
    const dirZ = Math.cos(fallAngle);
    f.wallObstacleIds = [];
    let lastX = feat.x;
    let lastZ = feat.z;
    for (let i = 0; i < C.statueWallSegments; i++) {
      const along = C.statueWallFirstOffset + i * C.statueWallSpacing;
      lastX = feat.x + dirX * along;
      lastZ = feat.z + dirZ * along;
      const obsId = this.host.placeTemporaryObstacle(
        lastX,
        lastZ,
        'fallen_statue',
        C.statueWallSegmentRadius,
        C.statueWallSec * 1000
      );
      if (obsId) f.wallObstacleIds.push(obsId);
    }

    feat.phase = 'active';
    feat.timer = C.statueWallSec;
    feat.angle = fallAngle;
    feat.fxX = lastX;
    feat.fxZ = lastZ;
    f.ownerId = attacker.id;
    this.host.pushFloatingEvent(feat.x, feat.z, 'Statue Toppled!', '#e2e8f0', 'status');
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });

    // Crush: anything under a wall chunk takes damage and is slid out sideways, because an entity
    // left inside a solid circle cannot move at all
    const isUnderWall = (x: number, z: number, entityRadius: number): boolean => {
      const minR = C.statueWallSegmentRadius + entityRadius;
      for (let i = 0; i < C.statueWallSegments; i++) {
        const along = C.statueWallFirstOffset + i * C.statueWallSpacing;
        const ddx = x - (feat.x + dirX * along);
        const ddz = z - (feat.z + dirZ * along);
        if (ddx * ddx + ddz * ddz < minR * minR) return true;
      }
      return false;
    };
    // Perpendicular to the fall line
    const perpX = dirZ;
    const perpZ = -dirX;

    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      // Use the hero's real body size (the one movement uses), or a wide hero would stay wedged
      const bodyR = (HERO_ROSTER[s.heroClass] || HERO_ROSTER.garrik).collisionRadius || FEATURE_HERO_BODY_RADIUS;
      if (!isUnderWall(s.x, s.z, bodyR)) continue;
      this.host.damagePlayer(s, C.statueCrushDamage, 'enemy', undefined, {
        kind: 'hazard',
        name: 'a Toppled Statue',
      });
      this.pushOutOfSolid(s, bodyR, perpX, perpZ, feat.x, feat.z);
    }
    for (const en of this.host.getEnemies()) {
      if (!isUnderWall(en.x, en.z, FEATURE_MOB_BODY_RADIUS)) continue;
      this.pushOutOfSolid(en, FEATURE_MOB_BODY_RADIUS, perpX, perpZ, feat.x, feat.z);
      this.host.damageEnemy(en, C.statueCrushDamage, attacker);
    }
  }

  /**
   * Slides an entity standing inside something solid to the nearest walkable point: first sideways
   * along `(perpX, perpZ)`, growing outward on both sides (its own side of the line first), then,
   * if that fails, any direction.
   */
  public pushOutOfSolid(
    ent: { x: number; z: number },
    entityRadius: number,
    perpX: number,
    perpZ: number,
    lineX: number,
    lineZ: number
  ): void {
    if (this.host.isPointWalkable(ent.x, ent.z, entityRadius)) return;
    const C = TILE_FEATURE_CONFIG;
    const side = (ent.x - lineX) * perpX + (ent.z - lineZ) * perpZ >= 0 ? 1 : -1;
    for (let off = C.statuePushOutStep; off <= C.statuePushOutMaxDist; off += C.statuePushOutStep) {
      for (const sgn of [side, -side]) {
        const nx = ent.x + perpX * off * sgn;
        const nz = ent.z + perpZ * off * sgn;
        if (this.host.isPointWalkable(nx, nz, entityRadius)) {
          ent.x = nx;
          ent.z = nz;
          return;
        }
      }
    }
    for (let off = C.statuePushOutStep; off <= C.statuePushOutMaxDist; off += C.statuePushOutStep) {
      for (const turn of STATUE_FALL_TURNS) {
        const nx = ent.x + Math.sin(turn) * off;
        const nz = ent.z + Math.cos(turn) * off;
        if (this.host.isPointWalkable(nx, nz, entityRadius)) {
          ent.x = nx;
          ent.z = nz;
          return;
        }
      }
    }
  }

  public triggerSteamVentEruption(f: InternalTileFeature, attacker?: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    feat.phase = 'active';
    feat.timer = 3.0;
    f.tickTimer = 0;
    f.ownerId = attacker?.id ?? null;
    for (const en of this.host.getEnemies()) {
      if (Math.hypot(en.x - feat.x, en.z - feat.z) <= C.steamVentRadius) {
        en.slowTimer = Math.max(en.slowTimer, 1.8);
        en.slowed = true;
        if (attacker) {
          this.host.damageEnemy(en, 20, attacker, false);
        } else {
          en.hp = en.isBoss ? Math.max(1, en.hp - 20) : en.hp - 20;
        }
      }
    }
    const pvpEnabled = this.host.isPvpDamageEnabled();
    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      if (Math.hypot(s.x - feat.x, s.z - feat.z) <= C.steamVentRadius) {
        if (!attacker || canHeroDamageHero(attacker, s, pvpEnabled)) {
          this.host.damagePlayer(s, 20, 'enemy', attacker, { kind: 'hazard', name: 'a Steam Vent' });
        }
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, 1.5);
        this.host.pushHeroRadial(s, feat.x, feat.z, 4.2, false);
      }
    }
    this.host.pushFloatingEvent(feat.x, feat.z, 'Steam Vent Erupted!', '#cbd5e1', 'status');
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker?.id });
  }

  public applyBrazierTick(f: InternalTileFeature): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      if (Math.hypot(s.x - feat.fxX, s.z - feat.fxZ) <= C.brazierPuddleRadius) {
        this.host.damagePlayer(s, C.brazierHeroTickDamage, 'enemy', undefined, {
          kind: 'hazard',
          name: 'a Burning Brazier',
        });
      }
    }
    const owner = f.ownerId ? this.host.getPlayerById(f.ownerId) : undefined;
    for (const en of this.host.getEnemies()) {
      if (Math.hypot(en.x - feat.fxX, en.z - feat.fxZ) > C.brazierPuddleRadius) continue;
      en.burning = true;
      en.burnTimer = Math.max(en.burnTimer, C.brazierMobBurnSec);
      if (en.isBoss && en.worldBossId === 'grommak' && !en.ironhideCracked) {
        this.host.crackBossIronhide(en, 'Brazier');
      }
      if (owner) {
        // Normal damage path, so kills pay the hero who tipped it
        this.host.damageEnemy(en, C.brazierMobTickDamage, owner);
      } else {
        // Nobody to credit: plain environmental damage, which never lands the killing blow on a boss
        const dmg = C.brazierMobTickDamage;
        en.hp = en.isBoss ? Math.max(1, en.hp - dmg) : en.hp - dmg;
        this.host.pushFloatingEvent(en.x, en.z, `-${dmg}`, '#fb923c', 'enemy_hit', {
          targetId: en.id,
          amount: dmg,
        });
        if (en.hp <= 0) {
          this.host.killUnownedEnemy(en);
        }
      }
    }
  }

  public applyVatTick(feat: TileFeatureState): void {
    const C = TILE_FEATURE_CONFIG;
    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      if (Math.hypot(s.x - feat.fxX, s.z - feat.fxZ) <= C.vatPuddleRadius) {
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, C.vatHeroSlowRefreshSec);
      }
    }
    for (const en of this.host.getEnemies()) {
      if (Math.hypot(en.x - feat.fxX, en.z - feat.fxZ) <= C.vatPuddleRadius) {
        en.slowTimer = Math.max(en.slowTimer, C.vatMobSlowRefreshSec);
        en.slowed = true;
        if (en.isBoss && en.worldBossId === 'grommak' && !en.ironhideCracked) {
          this.host.crackBossIronhide(en, 'Alchemy Vat');
        }
      }
    }
  }

  /** A hero who attacks (or is caught by Fungalina's trap) is visible for `seconds`, even inside brush. */
  public revealHero(playerId: string, seconds: number): void {
    const p = this.host.getPlayerById(playerId);
    if (!p) return;
    this.brushRevealTimers.set(playerId, Math.max(this.brushRevealTimers.get(playerId) ?? 0, seconds));
    p.concealed = false;
  }

  /** Glowcap Brush stealth: works out `concealed` for every hero each tick. */
  public updateBrushConcealment(dt: number): void {
    for (const [playerId, left] of this.brushRevealTimers.entries()) {
      if (left - dt <= 0) this.brushRevealTimers.delete(playerId);
      else this.brushRevealTimers.set(playerId, left - dt);
    }

    const revealRange = TILE_FEATURE_CONFIG.brushProximityReveal;
    const players = Array.from(this.host.getPlayers());
    for (const s of players) {
      let concealed = false;
      if (
        this.brushFeatures.length > 0 &&
        s.respawnTimer <= 0 &&
        !s.extracted &&
        !s.isPlacingTile &&
        !this.brushRevealTimers.has(s.id)
      ) {
        for (const brush of this.brushFeatures) {
          if (Math.hypot(s.x - brush.x, s.z - brush.z) <= brush.radius) {
            concealed = true;
            break;
          }
        }
        if (concealed) {
          for (const o of players) {
            if (o.team === s.team || o.respawnTimer > 0 || o.extracted) continue;
            if (Math.hypot(o.x - s.x, o.z - s.z) <= revealRange) {
              concealed = false;
              break;
            }
          }
        }
      }
      s.concealed = concealed;
    }
  }

  /** Slag Crucible: molten crust applies lighter burn DoT + canonical CHILL_SLOW_MULT. */
  public applySlagCrucibleTick(f: InternalTileFeature): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    const heroDmg = Math.max(1, Math.round(C.brazierHeroTickDamage * 0.65));
    const mobDmg = Math.max(1, Math.round(C.brazierMobTickDamage * 0.72));
    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      if (Math.hypot(s.x - feat.fxX, s.z - feat.fxZ) <= C.slagCrucibleRadius) {
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, C.vatHeroSlowRefreshSec);
        this.host.damagePlayer(s, heroDmg, 'enemy', undefined, {
          kind: 'hazard',
          name: 'a Molten Slag Crust',
        });
      }
    }
    const owner = f.ownerId ? this.host.getPlayerById(f.ownerId) : undefined;
    for (const en of this.host.getEnemies()) {
      if (Math.hypot(en.x - feat.fxX, en.z - feat.fxZ) > C.slagCrucibleRadius) continue;
      en.burning = true;
      en.burnTimer = Math.max(en.burnTimer, C.brazierMobBurnSec);
      en.chilled = true;
      en.chillTimer = Math.max(en.chillTimer ?? 0, C.vatMobSlowRefreshSec);
      en.slowed = true;
      en.slowTimer = Math.max(en.slowTimer, C.vatMobSlowRefreshSec);
      if (en.isBoss && en.worldBossId === 'grommak' && !en.ironhideCracked) {
        this.host.crackBossIronhide(en, 'Slag Crucible');
      }
      if (owner) {
        this.host.damageEnemy(en, mobDmg, owner);
      } else {
        en.hp = en.isBoss ? Math.max(1, en.hp - mobDmg) : en.hp - mobDmg;
        if (en.hp <= 0) this.host.killUnownedEnemy(en);
      }
    }
  }

  // ---- Wave B Composable Special Spot Implementations ---------------------------------------

  public triggerChokeSwitch(f: InternalTileFeature, attacker: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    if (this.isTileCollapsing(feat.tileId)) return;

    feat.phase = 'active';
    feat.timer = C.chokeSwitchActiveSec;
    f.ownerId = attacker.id;

    // Variant 1: Chimney-Warden Damper flips rhythmic_hazard lane bit on the same tile
    if (feat.variantTag === 'chimney_damper') {
      feat.flags = (feat.flags ?? 0) ^ 1;
      for (const other of this.tileFeatures.values()) {
        if (other.tileId === feat.tileId && other.kind === 'rhythmic_hazard') {
          other.flags = (other.flags ?? 0) ^ 1;
          const [nx, nz] = this.computeRhythmicVentPos(other);
          other.fxX = nx;
          other.fxZ = nz;
          const rt = this.rhythmicRuntimes.get(other.id);
          if (rt) rt.damperActorId = attacker.id;
        }
      }
      this.host.pushFloatingEvent(feat.x, feat.z, 'DAMPER FLIPPED!', '#fb923c', 'status');
      this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
      return;
    }

    // Variant 2: Linked dynamic gate (Toll-Boom / Vault Grate Latch)
    if (feat.linkedWallId) {
      feat.flags = (feat.flags ?? 0) | 1;
      this.host.setTopologyFeatureClosed?.(feat.tileId, feat.linkedWallId, true);

      // Push & stun any entity caught inside the slamming gate throat
      const tile = this.host.getTileById(feat.tileId);
      const compiled = tile ? this.host.getCompiledTileTopology?.(tile) ?? null : null;
      const wall = compiled?.walls.find((w) => w.linkedFeatureId === feat.linkedWallId);
      if (tile && wall) {
        const tileCx = tile.gridX * TILE_WORLD_SIZE;
        const tileCz = tile.gridZ * TILE_WORLD_SIZE;
        const wax = tileCx + wall.ax;
        const waz = tileCz + wall.az;
        const wbx = tileCx + wall.bx;
        const wbz = tileCz + wall.bz;
        const wdx = wbx - wax;
        const wdz = wbz - waz;
        const wLen = Math.hypot(wdx, wdz) || 1;
        const perpX = -wdz / wLen;
        const perpZ = wdx / wLen;
        const midX = (wax + wbx) * 0.5;
        const midZ = (waz + wbz) * 0.5;

        for (const s of this.host.getPlayers()) {
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          const bodyR =
            (HERO_ROSTER[s.heroClass] || HERO_ROSTER.garrik).collisionRadius ||
            FEATURE_HERO_BODY_RADIUS;
          const catchR = wall.halfWidth + bodyR + 0.6;
          if (pointToSegmentDistSq(s.x, s.z, wax, waz, wbx, wbz) >= catchR * catchR) continue;
          this.pushOutOfSolid(s, bodyR, perpX, perpZ, midX, midZ);
          const side = (s.x - midX) * perpX + (s.z - midZ) * perpZ >= 0 ? 1 : -1;
          applyClampedKnockback(s, perpX * side, perpZ * side, 1.8, bodyR, (wx, wz, r) =>
            this.host.isPointWalkable(wx, wz, r)
          );
          if (s.team !== attacker.team) {
            s.rootTimer = Math.max(s.rootTimer ?? 0, 1.0);
            s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, 1.5);
            this.host.pushFloatingEvent(s.x, s.z, 'TOLL COLLECTED!', '#f59e0b', 'crit');
            this.host.onContraptionHighlight?.(attacker, s, feat, 'TOLL COLLECTED!');
          }
        }
        for (const en of this.host.getEnemies()) {
          const catchR = wall.halfWidth + FEATURE_MOB_BODY_RADIUS + 0.6;
          if (pointToSegmentDistSq(en.x, en.z, wax, waz, wbx, wbz) >= catchR * catchR) continue;
          this.pushOutOfSolid(en, FEATURE_MOB_BODY_RADIUS, perpX, perpZ, midX, midZ);
          en.stunTimer = Math.max(en.stunTimer ?? 0, 1.0);
          en.state = 'stunned';
        }
      }

      // Vault Grate Latch: ONE-TIME per tile bullion bonus (no ground pickup clusters, never repeatable)
      if (feat.variantTag === 'vault_grate_latch' && !this.vaultBullionClaimedTiles.has(feat.tileId)) {
        this.vaultBullionClaimedTiles.add(feat.tileId);
        feat.flags = (feat.flags ?? 0) | 4;
        attacker.gold += 35;
        this.host.pushFloatingEvent(feat.x, feat.z, '+35g Vault Bullion!', '#facc15', 'loot', {
          sourceId: attacker.id,
          amount: 35,
        });
      }

      this.host.pushFloatingEvent(
        feat.x,
        feat.z,
        feat.variantTag === 'vault_grate_latch' ? 'VAULT GRATE SLAMMED!' : 'TOLL-BOOM DROPPED!',
        '#f59e0b',
        'status'
      );
      this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
      return;
    }

    // Variant 3: Unlinked switch (e.g. Survey Plumb-Bob) — radial knockback + stun + brief reveal
    feat.flags = (feat.flags ?? 0) | 1;
    this.host.addTempReveal?.(attacker.team, feat.x, feat.z, 10.0, 3.0);
    for (const en of this.host.getEnemies()) {
      if (Math.hypot(en.x - feat.x, en.z - feat.z) <= 4.2) {
        const dx = en.x - feat.x;
        const dz = en.z - feat.z;
        const len = Math.hypot(dx, dz) || 1;
        applyClampedKnockback(en, dx / len, dz / len, 2.8, FEATURE_MOB_BODY_RADIUS, (wx, wz, r) =>
          this.host.isPointWalkable(wx, wz, r)
        );
        en.stunTimer = Math.max(en.stunTimer ?? 0, 1.0);
        en.state = 'stunned';
      }
    }
    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile || s.team === attacker.team) continue;
      if (Math.hypot(s.x - feat.x, s.z - feat.z) <= 4.2) {
        this.host.pushHeroRadial(s, feat.x, feat.z, 3.2, false);
        s.rootTimer = Math.max(s.rootTimer ?? 0, 1.0);
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, 1.5);
        this.host.pushFloatingEvent(s.x, s.z, 'TOLL COLLECTED!', '#f59e0b', 'crit');
        this.host.onContraptionHighlight?.(attacker, s, feat, 'TOLL COLLECTED!');
      }
    }
    this.host.pushFloatingEvent(feat.x, feat.z, 'SURVEY PLUMB-BOB!', '#f59e0b', 'status');
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
  }

  public expireChokeSwitch(f: InternalTileFeature): number {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    if (feat.variantTag === 'chimney_damper') {
      return 14.0;
    }
    if (feat.linkedWallId) {
      this.host.setTopologyFeatureClosed?.(feat.tileId, feat.linkedWallId, false);
    }
    feat.flags = (feat.flags ?? 0) & ~1;
    return C.chokeSwitchCooldownSec;
  }

  private computeRhythmicVentPos(feat: TileFeatureState): [number, number] {
    const flipped = ((feat.flags ?? 0) & 1) === 1;
    if (!flipped) return [feat.x, feat.z];
    return clampSpawnPointWalkable(
      feat.x,
      feat.z,
      feat.x - 6.5,
      feat.z,
      0.8,
      (wx, wz, r) => this.host.isPointWalkable(wx, wz, r)
    );
  }

  public tickRhythmicHazard(feat: TileFeatureState, dt: number): void {
    const C = TILE_FEATURE_CONFIG;
    const period = feat.cycleSec ?? C.rhythmicHazardCycleSec;
    const telegraphSec = C.rhythmicHazardTelegraphSec;
    const eruptSec = C.rhythmicHazardEruptSec;
    const idleSec = Math.max(1.0, period - telegraphSec - eruptSec);

    let rt = this.rhythmicRuntimes.get(feat.id);
    if (!rt) {
      rt = { stage: 'idle', stageTimer: idleSec, tickTimer: 0, damperActorId: null };
      this.rhythmicRuntimes.set(feat.id, rt);
    }

    rt.stageTimer -= dt;
    const [vx, vz] = this.computeRhythmicVentPos(feat);
    feat.fxX = vx;
    feat.fxZ = vz;

    if (rt.stage === 'idle') {
      feat.phase = 'ready';
      feat.flags = (feat.flags ?? 0) & ~2;
      if (rt.stageTimer <= 0) {
        rt.stage = 'warning';
        rt.stageTimer = telegraphSec;
        feat.flags = (feat.flags ?? 0) | 2;
        feat.timer = telegraphSec;
        this.host.pushFloatingEvent(vx, vz, 'KETTLE WHISTLE!', '#fdba74', 'status');
      } else {
        feat.timer = Math.max(0, rt.stageTimer);
      }
      return;
    }

    if (rt.stage === 'warning') {
      feat.phase = 'ready';
      feat.flags = (feat.flags ?? 0) | 2;
      if (rt.stageTimer <= 0) {
        rt.stage = 'erupting';
        rt.stageTimer = eruptSec;
        rt.tickTimer = 0.5;
        feat.phase = 'active';
        feat.flags = (feat.flags ?? 0) & ~2;
        feat.timer = eruptSec;
        this.applyRhythmicHazardBurst(feat, rt);
      } else {
        feat.timer = Math.max(0, rt.stageTimer);
      }
      return;
    }

    // stage === 'erupting'
    feat.phase = 'active';
    feat.flags = (feat.flags ?? 0) & ~2;
    rt.tickTimer -= dt;
    if (rt.tickTimer <= 0 && rt.stageTimer > 0) {
      rt.tickTimer += 0.5;
      this.applyRhythmicHazardBurst(feat, rt);
    }
    if (rt.stageTimer <= 0) {
      rt.stage = 'idle';
      rt.stageTimer = idleSec;
      rt.damperActorId = null;
      feat.phase = 'ready';
      feat.timer = idleSec;
    } else {
      feat.timer = Math.max(0, rt.stageTimer);
    }
  }

  private applyRhythmicHazardBurst(feat: TileFeatureState, rt: RhythmicHazardRuntime): void {
    const radius = feat.radius || TILE_FEATURE_CONFIG.rhythmicHazardRadius;
    const vx = feat.fxX;
    const vz = feat.fxZ;
    const damperActor = rt.damperActorId ? this.host.getPlayerById(rt.damperActorId) : undefined;

    for (const s of this.host.getPlayers()) {
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      if (Math.hypot(s.x - vx, s.z - vz) > radius) continue;
      this.host.damagePlayer(s, 14, 'enemy', undefined, {
        kind: 'hazard',
        name: 'a Boiler Vent',
      });
      s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, 1.5);
      this.host.pushHeroRadial(s, vx, vz, 3.2, false);
      if (damperActor && s.team !== damperActor.team) {
        this.host.pushFloatingEvent(s.x, s.z, 'TOLL COLLECTED!', '#fb923c', 'crit');
        this.host.onContraptionHighlight?.(damperActor, s, feat, 'TOLL COLLECTED!');
      }
    }

    for (const en of this.host.getEnemies()) {
      if (Math.hypot(en.x - vx, en.z - vz) > radius) continue;
      en.chilled = true;
      en.chillTimer = Math.max(en.chillTimer ?? 0, 1.5);
      en.slowed = true;
      en.slowTimer = Math.max(en.slowTimer, 1.5);
      if (en.isBoss && en.worldBossId === 'grommak' && !en.ironhideCracked) {
        this.host.crackBossIronhide(en, 'Boiler Vent');
      }
      const dx = en.x - vx;
      const dz = en.z - vz;
      const len = Math.hypot(dx, dz) || 1;
      applyClampedKnockback(en, dx / len, dz / len, 2.6, FEATURE_MOB_BODY_RADIUS, (wx, wz, r) =>
        this.host.isPointWalkable(wx, wz, r)
      );
      if (damperActor) {
        this.host.damageEnemy(en, 24, damperActor, false);
      } else {
        en.hp = en.isBoss ? Math.max(1, en.hp - 24) : en.hp - 24;
        this.host.pushFloatingEvent(en.x, en.z, '-24', '#fb923c', 'enemy_hit', {
          targetId: en.id,
          amount: 24,
        });
        if (en.hp <= 0) this.host.killUnownedEnemy(en);
      }
    }
    this.host.emitSoundEvent({ kind: 'cinder_vent', x: vx, z: vz });
  }

  public triggerTerrainGizmo(f: InternalTileFeature, hero: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    const bodyR =
      (HERO_ROSTER[hero.heroClass] || HERO_ROSTER.garrik).collisionRadius ||
      FEATURE_HERO_BODY_RADIUS;
    const rawTargetX = feat.targetX ?? feat.x;
    const rawTargetZ = feat.targetZ ?? feat.z;
    const [landX, landZ] = clampSpawnPointWalkable(
      feat.x,
      feat.z,
      rawTargetX,
      rawTargetZ,
      bodyR,
      (wx, wz, r) => this.host.isPointWalkable(wx, wz, r)
    );

    feat.fxX = landX;
    feat.fxZ = landZ;
    feat.phase = 'active';
    feat.timer = C.terrainGizmoTelegraphSec; // 0.6s landing telegraph
    f.ownerId = hero.id;
    f.pendingLaunchHeroId = hero.id;
    f.pendingLaunchX = landX;
    f.pendingLaunchZ = landZ;

    // Loud bell/whoosh reveal for 2.0s to both teams
    this.host.addTempReveal?.('crimson', feat.x, feat.z, 12.0, 2.0);
    this.host.addTempReveal?.('cobalt', feat.x, feat.z, 12.0, 2.0);
    this.host.addTempReveal?.('crimson', landX, landZ, 10.0, 2.0);
    this.host.addTempReveal?.('cobalt', landX, landZ, 10.0, 2.0);

    this.host.pushFloatingEvent(
      feat.x,
      feat.z,
      feat.label ? `${feat.label.toUpperCase()}!` : 'CHUTE LAUNCH!',
      '#38bdf8',
      'status'
    );
    this.host.emitSoundEvent({ kind: 'war_drum', x: feat.x, z: feat.z, playerId: hero.id });
  }

  public completeTerrainGizmoLaunch(f: InternalTileFeature): number {
    const feat = f.state;
    const hero = f.pendingLaunchHeroId ? this.host.getPlayerById(f.pendingLaunchHeroId) : undefined;
    if (hero && hero.respawnTimer <= 0 && !hero.extracted && !hero.isPlacingTile) {
      const bodyR =
        (HERO_ROSTER[hero.heroClass] || HERO_ROSTER.garrik).collisionRadius ||
        FEATURE_HERO_BODY_RADIUS;
      const [landX, landZ] = clampSpawnPointWalkable(
        feat.x,
        feat.z,
        f.pendingLaunchX ?? feat.fxX,
        f.pendingLaunchZ ?? feat.fxZ,
        bodyR,
        (wx, wz, r) => this.host.isPointWalkable(wx, wz, r)
      );
      hero.x = landX;
      hero.z = landZ;
      this.host.addTempReveal?.('crimson', landX, landZ, 10.0, 2.0);
      this.host.addTempReveal?.('cobalt', landX, landZ, 10.0, 2.0);
      this.host.pushFloatingEvent(landX, landZ, 'CHUTE LANDING!', '#38bdf8', 'status');
    }
    f.pendingLaunchHeroId = null;
    return 18.0;
  }

  public triggerScoutBell(f: InternalTileFeature, attacker: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    feat.phase = 'active';
    feat.timer = C.scoutBellRevealSec;
    f.ownerId = attacker.id;

    this.host.addTempReveal?.(
      attacker.team,
      feat.x,
      feat.z,
      C.scoutBellRevealRadius,
      C.scoutBellRevealSec
    );

    let flushedRival: PlayerState | null = null;
    for (const other of this.host.getPlayers()) {
      if (other.respawnTimer > 0 || other.extracted || other.isPlacingTile) continue;
      if (other.team === attacker.team) continue;
      if (Math.hypot(other.x - feat.x, other.z - feat.z) > C.scoutBellRevealRadius) continue;
      const wasHidden = Boolean(other.concealed || (other.stealthTimer ?? 0) > 0);
      this.revealHero(other.id, C.scoutBellRevealSec);
      if ((other.stealthTimer ?? 0) > 0) {
        other.stealthTimer = 0;
      }
      if (wasHidden && !flushedRival) {
        flushedRival = other;
      }
    }

    if (flushedRival) {
      this.host.pushFloatingEvent(
        flushedRival.x,
        flushedRival.z,
        'CAUGHT IN THE FERNS!',
        '#fde047',
        'crit'
      );
      this.host.onContraptionHighlight?.(attacker, flushedRival, feat, 'CAUGHT IN THE FERNS!');
    } else {
      this.host.pushFloatingEvent(feat.x, feat.z, 'SCOUT BELL RUNG!', '#fde047', 'status');
    }
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
  }

  public triggerBargainKiosk(f: InternalTileFeature, attacker: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    feat.phase = 'active';
    feat.timer = 2.5;
    f.ownerId = attacker.id;

    // Mandatory comedic caveat: loud 2.5s temp FoW reveal ping for the opposing team
    const rivalTeam: TeamId = attacker.team === 'crimson' ? 'cobalt' : 'crimson';
    this.host.addTempReveal?.(rivalTeam, feat.x, feat.z, 12.0, 2.5);

    if (feat.variantTag === 'shift_change_horn') {
      // Mandatory Tea Break: pacify nearby Tier I/II tile mobs for 4s until struck
      for (const en of this.host.getEnemies()) {
        if (en.isBoss || en.isTileChampion) continue;
        if ((en.tier ?? 1) > 2) continue;
        if (Math.hypot(en.x - feat.x, en.z - feat.z) > 18.0) continue;
        en.pacifiedTimer = Math.max(en.pacifiedTimer ?? 0, C.bargainKioskTeaBreakSec);
        en.provoked = false;
        en.state = 'idle';
      }
      this.host.pushFloatingEvent(
        feat.x,
        feat.z,
        'MANDATORY TEA BREAK! (PINGED)',
        '#a3e635',
        'status'
      );
    } else if (feat.variantTag === 'pressurized_forge_bell') {
      // Pressurized Forge-Bell: 4m radial steam-shove + brief speed burst
      attacker.activeBuffs.speed = Math.max(attacker.activeBuffs.speed, 2.5);
      for (const en of this.host.getEnemies()) {
        if (Math.hypot(en.x - feat.x, en.z - feat.z) > 4.2) continue;
        const dx = en.x - feat.x;
        const dz = en.z - feat.z;
        const len = Math.hypot(dx, dz) || 1;
        applyClampedKnockback(en, dx / len, dz / len, 4.0, FEATURE_MOB_BODY_RADIUS, (wx, wz, r) =>
          this.host.isPointWalkable(wx, wz, r)
        );
      }
      const pvpEnabled = this.host.isPvpDamageEnabled();
      for (const s of this.host.getPlayers()) {
        if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (!canHeroDamageHero(attacker, s, pvpEnabled)) continue;
        if (Math.hypot(s.x - feat.x, s.z - feat.z) > 4.2) continue;
        this.host.pushHeroRadial(s, feat.x, feat.z, 4.0, false);
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, 1.2);
      }
      this.host.pushFloatingEvent(
        feat.x,
        feat.z,
        'FORGE-BELL BLAST! (PINGED)',
        '#fb923c',
        'status'
      );
    } else {
      // Thrift Elixir Tap (default): direct instant +45 HP heal, ZERO ground orbs!
      this.host.applyPlayerHeal(attacker, C.bargainKioskHeal);
      this.host.pushFloatingEvent(
        attacker.x,
        attacker.z,
        `+${C.bargainKioskHeal} HP ELIXIR! (PINGED)`,
        '#4ade80',
        'heal'
      );
    }

    this.host.emitSoundEvent({ kind: 'heal', x: feat.x, z: feat.z, playerId: attacker.id });
  }

  public damageBarricade(f: InternalTileFeature, amount: number, attacker: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    if (feat.maxHp <= 0) {
      feat.maxHp = C.barricadeHp;
      feat.hp = C.barricadeHp;
    }
    feat.hp = Math.max(0, feat.hp - amount);
    this.host.pushFloatingEvent(feat.x, feat.z, `-${amount}`, '#fdba74', 'enemy_hit', {
      targetId: feat.id,
      sourceId: attacker.id,
      amount,
    });
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
    if (feat.hp <= 0) {
      feat.phase = 'spent';
      feat.timer = 0;
      feat.flags = (feat.flags ?? 0) | 1;
      if (feat.linkedWallId) {
        this.host.setTopologyFeatureOpen?.(feat.tileId, feat.linkedWallId, true);
      }
      this.host.pushFloatingEvent(feat.x, feat.z, 'BARRICADE BREACHED!', '#fbbf24', 'status');
      this.host.emitSoundEvent({
        kind: 'spawner_destroy',
        x: feat.x,
        z: feat.z,
        playerId: attacker.id,
      });
    }
  }

  public triggerDirectionalVane(f: InternalTileFeature, attacker: PlayerState): void {
    const feat = f.state;
    const C = TILE_FEATURE_CONFIG;
    feat.flags = (feat.flags ?? 0) ^ 1;
    const reversed = ((feat.flags ?? 0) & 1) === 1;
    this.host.setTileSlipstreamReversed?.(feat.tileId, reversed);
    feat.phase = 'active';
    feat.timer = C.directionalVaneFlipSec;
    f.ownerId = attacker.id;
    this.host.pushFloatingEvent(
      feat.x,
      feat.z,
      reversed ? 'WIND FLIPPED (CCW)!' : 'WIND RESTORED (CW)!',
      '#38bdf8',
      'status'
    );
    this.host.emitSoundEvent({ kind: 'hit_enemy', x: feat.x, z: feat.z, playerId: attacker.id });
  }

  /** Builds featureId -> owning TeamId map for FoW vision calculations (e.g. lit Signal Beacons). */
  public buildFeatureOwnerTeamMap(): Map<string, TeamId> {
    const out = new Map<string, TeamId>();
    for (const hf of this.hittableFeatures) {
      const ownerTeam = hf.ownerId ? this.host.getPlayerById(hf.ownerId)?.team : undefined;
      if (ownerTeam) out.set(hf.state.id, ownerTeam);
    }
    return out;
  }
}
