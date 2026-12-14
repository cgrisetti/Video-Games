import { BOT_AI_CONFIG } from '../../../shared/balanceConfig.js';
import {
  TILE_WORLD_SIZE,
  UPGRADE_COSTS,
  type BoardingPassState,
  type CardinalDir,
  type MinibossStatus,
  type ObjectiveState,
  type PlayerState,
  type TileData,
  type UpgradeType,
  type ZeppelinChannelState,
} from '../../../shared/protocol.js';
import { HERO_VISION_RADIUS, getFowStateAtWorld } from '../../../shared/fow.js';
import {
  BOT_ACT3_CONFIG,
  BOT_EDGE_BAND_FRAC,
  BOT_EDGE_REPEL_WEIGHT,
  BOT_OBJECTIVE_LEAD_SEC,
  BOT_OWN_HALF_FRAC,
  BOT_RANGE,
  BOT_SEEK_TILES,
} from '../../../shared/balance/bots.js';
import { ZEPPELIN_BOARDING_RADIUS } from '../../../shared/balance/pacing.js';
import {
  COLLAPSE_RING_STEP_SEC,
  ZEPPELIN_ZONE_CENTER,
  isProtectedSpineOrFountainTile,
} from './extractionSystem.js';
import { computeBfsDistances } from './tileGraph.js';
import {
  MapGridAndSpineBuilder,
  isSpineLandmarkTile,
  isValidDiagonalSocket,
} from './MapGridAndSpineBuilder.js';
import { isConcealedFrom, isPvpDamageEnabled } from './teamRules.js';
import { isWorldEchoId } from '../../../shared/worldBosses.js';
import {
  TILE_SHOP_RANGE,
  getTileShopAnchor,
  isForwardUpgradeShopTile,
  isTileShopOpenFor,
} from '../../../shared/shopCatalog.js';

export interface BotEnemyRef {
  id: string;
  x: number;
  z: number;
  hp: number;
  isBoss?: boolean;
  isPatrol?: boolean;
  /** Danger tier of the mob (bots avoid tiers their duo isn't ready for) */
  tier?: 1 | 2 | 3;
}

export interface BotSpawnerRef {
  id: string;
  tileId: string;
  x: number;
  z: number;
  hp: number;
  tier?: 1 | 2 | 3;
}

export interface BotStrategyContext {
  self: PlayerState;
  players: Iterable<PlayerState>;
  tiles: Map<string, TileData>;
  enemies: Iterable<BotEnemyRef>;
  spawners: Iterable<BotSpawnerRef>;
  activeObjective: ObjectiveState | null;
  boardingPass: BoardingPassState;
  zeppelin: ZeppelinChannelState;
  isAct3: boolean;
  drawbridgeLowered?: boolean;
  miniboss: MinibossStatus;
  /** Ground loot (bots go for Tile Scrolls during the Act 1 land grab) */
  loot?: Iterable<{ kind: string; x: number; z: number }>;
  /** The active Waystone Chest, if any (bots channel it like a human, with interact) */
  waystone?: { x: number; z: number; locked: boolean } | null;
  /** Live Zeppelin boarding ring center (0,0 once World Boss is slain, or ZEPPELIN_ZONE_CENTER) */
  zeppelinPos?: { x: number; z: number };
  /** Room-scoped PvP damage flag (Act 2+) */
  pvpEnabled?: boolean;
  // ── Wave 4 seam S5 (filled by GameRoom; consumed by Track C) ──
  /** World footprint of one tile; derive every spatial bot rule from it (no hardcoded bounds) */
  tileSize?: number;
  /** Match clock, seconds since match start */
  nowSec?: number;
  /** When Act 3 (and Collapse Fog stepping) starts: 720s, or Early Ignition + 15s */
  act3StartSec?: number;
  /** Seconds between Collapse Fog ring steps */
  collapseRingStepSec?: number;
  /** Tile ids inside an Echo fog safe-corridor (they never collapse) */
  safeCorridorTileIds?: ReadonlySet<string>;
  /** Optional per-team 112x112 FoW state grid (0=unexplored, 1=explored, 2=visible) for frontier scouting */
  fowStateGrid?: Uint8Array | ArrayLike<number>;
}

/** Reginald Hoard bot gold reserves: keeps 2 Hoard stacks in Act 1, or max 4 stacks in Act 2/3. */
export const REGINALD_BOT_RESERVE_ACT1 = 500;
export const REGINALD_BOT_RESERVE_ACT2_3 = 1000;
export const REGINALD_EMERGENCY_HP_FRAC = 0.35;

/**
 * Computes the gold reserve a bot preserves when shopping for permanent stat upgrades.
 * Porter Reginald (Lv 3+) reserves 500g in Act 1 (2 Hoard stacks) or 1000g in Act 2/3
 * unless buying emergency survivability (`maxHp`) below 35% HP.
 */
export function getBotUpgradeGoldReserve(
  self: Pick<PlayerState, 'heroClass' | 'level' | 'hp' | 'maxHp'>,
  isAct2OrLater: boolean,
  upgradeType?: UpgradeType
): number {
  if (self.heroClass !== 'reginald' || self.level < 3) return 0;
  const hpFrac = self.hp / Math.max(1, self.maxHp);
  if (upgradeType === 'maxHp' && hpFrac < REGINALD_EMERGENCY_HP_FRAC) return 0;
  return isAct2OrLater ? REGINALD_BOT_RESERVE_ACT2_3 : REGINALD_BOT_RESERVE_ACT1;
}

/**
 * Computes the gold reserve a bot preserves when buying consumable shop items (`botShopTick`).
 * Porter Reginald (Lv 3+) reserves 500g (Act 1) or 1000g (Act 2/3) unless buying an emergency
 * heal potion while below 35% HP.
 */
export function getBotShopGoldReserve(
  self: Pick<PlayerState, 'heroClass' | 'level' | 'hp' | 'maxHp'>,
  isAct2OrLater: boolean,
  isHealItem: boolean,
  defaultReserve = 70
): number {
  if (self.heroClass === 'reginald' && self.level >= 3) {
    const hpFrac = self.hp / Math.max(1, self.maxHp);
    if (isHealItem && hpFrac < REGINALD_EMERGENCY_HP_FRAC) return 0;
    return isAct2OrLater ? REGINALD_BOT_RESERVE_ACT2_3 : REGINALD_BOT_RESERVE_ACT1;
  }
  return isHealItem ? 0 : defaultReserve;
}

/** Turret-safety rules for sieging an enemy banner turret. */
const BOT_SIEGE_MIN_HP_FRAC = 0.6;
const BOT_SIEGE_LOW_TURRET_FRAC = 0.35;

/** Duo PvE rules: bots fight tougher tiles only with their partner, and go home to heal when low. */
const BOT_RETREAT_HP_FRAC = 0.35;
const BOT_REST_UNTIL_HP_FRAC = 0.8;
const BOT_DUO_READY_HP_FRAC = 0.6;
/** Hero level a bot wants before it takes on Tier II / Tier III */
const BOT_TIER_LEVEL: Record<1 | 2 | 3, number> = { 1: 1, 2: 3, 3: 6 };

export interface BotSupportTarget {
  x: number;
  z: number;
  dist: number;
  hpFrac: number;
  hasDebuff: boolean;
  isCritical: boolean;
}

export interface BotActionDecision {
  moveTargetX: number;
  moveTargetZ: number;
  attackTarget: { x: number; z: number; dist: number; useUltimate: boolean } | null;
  /** Wounded or debuffed ally target for support heroes like Sister Bedpania */
  supportTarget?: BotSupportTarget | null;
  wantUpgrade: UpgradeType | null;
  /** Press interact this tick (channel the Waystone Chest) */
  wantInteract?: boolean;
}

export function decideBotAction(ctx: BotStrategyContext): BotActionDecision {
  const { self, players } = ctx;
  let supportTarget: BotSupportTarget | null = null;
  if (self.heroClass === 'bedpania') {
    for (const pl of players) {
      if (pl.id === self.id || pl.team !== self.team || pl.respawnTimer > 0 || pl.extracted) continue;
      const dist = Math.hypot(pl.x - self.x, pl.z - self.z);
      const hpFrac = pl.hp / Math.max(1, pl.maxHp);
      supportTarget = {
        x: pl.x,
        z: pl.z,
        dist,
        hpFrac,
        hasDebuff:
          pl.activeBuffs.chilled > 0 ||
          pl.activeBuffs.burning > 0 ||
          (pl.selfBurnStacks ?? 0) > 0 ||
          (pl.rootTimer ?? 0) > 0 ||
          (pl.armorShredTimer ?? 0) > 0,
        isCritical: hpFrac <= 0.35,
      };
      break;
    }
  }
  const decision = decideBotActionCore(ctx, supportTarget);
  if (supportTarget && decision.supportTarget === undefined) {
    decision.supportTarget = supportTarget;
  }
  const tileSize = ctx.tileSize ?? TILE_WORLD_SIZE;
  applyEdgeRepulsion(decision, ctx, tileSize);
  clampToOwnChannelRing(decision, ctx);
  return decision;
}

function tileKeyOf(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

/**
 * C2 perimeter repulsion. When the bot stands within BOT_EDGE_BAND_FRAC * tileSize of a tile edge (or
 * corner) whose neighbour does not exist or has collapsed, returns the unit vector toward its tile centre
 * and a 0..1 penetration depth. Null when clear of every unwalkable edge.
 */
export function computeEdgeRepulsion(
  pos: { x: number; z: number },
  tiles: ReadonlyMap<string, TileData>,
  tileSize: number
): { x: number; z: number; depth: number } | null {
  const gx = Math.round(pos.x / tileSize);
  const gz = Math.round(pos.z / tileSize);
  const here = tiles.get(tileKeyOf(gx, gz));
  if (!here || here.collapseState === 'collapsed') return null;
  const half = tileSize / 2;
  const band = BOT_EDGE_BAND_FRAC * tileSize;
  const lx = pos.x - gx * tileSize;
  const lz = pos.z - gz * tileSize;
  const open = (ax: number, az: number): boolean => {
    const t = tiles.get(tileKeyOf(ax, az));
    return t !== undefined && t.collapseState !== 'collapsed';
  };
  const sx = lx >= half - band ? 1 : lx <= -(half - band) ? -1 : 0;
  const sz = lz >= half - band ? 1 : lz <= -(half - band) ? -1 : 0;
  const penX = sx === 0 ? 0 : Math.min(1, (Math.abs(lx) - (half - band)) / band);
  const penZ = sz === 0 ? 0 : Math.min(1, (Math.abs(lz) - (half - band)) / band);
  let depth = 0;
  if (sx !== 0 && !open(gx + sx, gz)) depth = Math.max(depth, penX);
  if (sz !== 0 && !open(gx, gz + sz)) depth = Math.max(depth, penZ);
  if (sx !== 0 && sz !== 0 && !open(gx + sx, gz + sz)) depth = Math.max(depth, Math.min(penX, penZ));
  if (depth <= 0) return null;
  const len = Math.hypot(lx, lz);
  if (len < 1e-6) return null;
  return { x: -lx / len, z: -lz / len, depth };
}

function applyEdgeRepulsion(decision: BotActionDecision, ctx: BotStrategyContext, tileSize: number): void {
  const { self } = ctx;
  const rep = computeEdgeRepulsion(self, ctx.tiles, tileSize);
  if (!rep) return;
  const dx = decision.moveTargetX - self.x;
  const dz = decision.moveTargetZ - self.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return;
  const hx = dx / dist + rep.x * rep.depth * BOT_EDGE_REPEL_WEIGHT;
  const hz = dz / dist + rep.z * rep.depth * BOT_EDGE_REPEL_WEIGHT;
  const hl = Math.hypot(hx, hz);
  if (hl < 1e-6) return;
  decision.moveTargetX = self.x + (hx / hl) * dist;
  decision.moveTargetZ = self.z + (hz / hl) * dist;
}

/** C3: while its own team channels the Zeppelin and the bot is in the ring, every move target stays inside it. */
function clampToOwnChannelRing(decision: BotActionDecision, ctx: BotStrategyContext): void {
  const { self, zeppelin } = ctx;
  if (!zeppelin.active || !zeppelin.channelingHeroId || zeppelin.channelingTeam !== self.team) return;
  const center = ctx.zeppelinPos ?? ZEPPELIN_ZONE_CENTER;
  if (Math.hypot(self.x - center.x, self.z - center.z) > ZEPPELIN_BOARDING_RADIUS) return;
  const maxR = ZEPPELIN_BOARDING_RADIUS - BOT_ACT3_CONFIG.ringClampMarginM;
  const ox = decision.moveTargetX - center.x;
  const oz = decision.moveTargetZ - center.z;
  const d = Math.hypot(ox, oz);
  if (d > maxR) {
    decision.moveTargetX = center.x + (ox / d) * maxR;
    decision.moveTargetZ = center.z + (oz / d) * maxR;
  }
  const atk = decision.attackTarget;
  if (atk && Math.hypot(atk.x - center.x, atk.z - center.z) > maxR) decision.attackTarget = null;
}

/**
 * C3 Act 3 discipline. In Act 3, returns the tile centre the bot must run to when its tile is already
 * warning/collapsed, or sits in the next collapse ring with <= nextRingLeadSec to go. Null when safe.
 * Target = nearest safe-corridor / protected / inner tile that is not about to collapse; falls back to the ring centre.
 */
export function computeAct3Flee(
  ctx: BotStrategyContext,
  tileSize: number,
  fallback: { x: number; z: number }
): { x: number; z: number } | null {
  const { self, tiles } = ctx;
  const now = ctx.nowSec;
  const start = ctx.act3StartSec;
  const inAct3 = ctx.isAct3 || (now !== undefined && start !== undefined && now >= start);
  if (!inAct3) return null;
  const here = tiles.get(tileKeyOf(Math.round(self.x / tileSize), Math.round(self.z / tileSize)));
  if (!here) return null;

  const stepSec = ctx.collapseRingStepSec ?? COLLAPSE_RING_STEP_SEC;
  const corridor = ctx.safeCorridorTileIds;
  const bfs = computeBfsDistances(tiles);
  const hopOf = (t: TileData): number =>
    t.gridX === 0 && t.gridZ === 0
      ? 0
      : (bfs.get(tileKeyOf(t.gridX, t.gridZ)) ?? Math.max(1, Math.abs(t.gridX) + Math.abs(t.gridZ)));
  let maxHop = 1;
  for (const t of tiles.values()) {
    if (!isProtectedSpineOrFountainTile(t)) maxHop = Math.max(maxHop, hopOf(t));
  }

  const hasClock = now !== undefined && start !== undefined;
  const stepsDone = hasClock ? Math.max(0, Math.floor((now - start) / stepSec)) : 0;
  const nextStepAt = hasClock ? start + (stepsDone + 1) * stepSec : Infinity;
  const nextThreshold = Math.max(1, maxHop - (stepsDone + 1));
  const isSafeHaven = (t: TileData): boolean =>
    t.collapseState === 'safe' &&
    (isProtectedSpineOrFountainTile(t) || Boolean(corridor?.has(t.id)) || hopOf(t) < nextThreshold);

  let unsafe = here.collapseState === 'warning' || here.collapseState === 'collapsed';
  if (!unsafe && hasClock && nextStepAt - now <= BOT_ACT3_CONFIG.nextRingLeadSec) {
    unsafe = !isSafeHaven(here);
  }
  if (!unsafe) return null;

  let best: { x: number; z: number; d: number } | null = null;
  for (const t of tiles.values()) {
    if (!isSafeHaven(t)) continue;
    const tx = t.gridX * tileSize;
    const tz = t.gridZ * tileSize;
    const d = Math.hypot(tx - self.x, tz - self.z);
    if (!best || d < best.d) best = { x: tx, z: tz, d };
  }
  return best ? { x: best.x, z: best.z } : { x: fallback.x, z: fallback.z };
}

function decideBotActionCore(
  ctx: BotStrategyContext,
  supportTarget: BotSupportTarget | null
): BotActionDecision {
  const {
    self,
    players,
    tiles,
    enemies,
    spawners,
    activeObjective,
    boardingPass,
    zeppelin,
    isAct3,
    drawbridgeLowered = true,
    miniboss,
    loot,
    waystone,
  } = ctx;

  const tileSize = ctx.tileSize ?? TILE_WORLD_SIZE;
  const teamFountain = MapGridAndSpineBuilder.getTeamFountainWorldPos(self.team);
  const zeppelinCenter = ctx.zeppelinPos ?? ZEPPELIN_ZONE_CENTER;
  const isOnOwnHalf = (wx: number, wz: number): boolean =>
    drawbridgeLowered ||
    (self.team === 'crimson'
      ? wx + wz <= -tileSize * BOT_OWN_HALF_FRAC
      : wx + wz >= tileSize * BOT_OWN_HALF_FRAC);

  // 0. Economy check when near team's Sanctum Fountain (RF or BF) or an owned Forward Landmark Shop (War-Forge Crucible)
  let wantUpgrade: UpgradeType | null = null;
  let canBuyUpgradesHere = Math.hypot(self.x - teamFountain.x, self.z - teamFountain.z) <= BOT_RANGE.fountainShop;
  if (!canBuyUpgradesHere) {
    for (const tile of tiles.values()) {
      if (isForwardUpgradeShopTile(tile) && isTileShopOpenFor(tile, self.team)) {
        const anchor = getTileShopAnchor(tile);
        if (Math.hypot(self.x - anchor.x, self.z - anchor.z) <= TILE_SHOP_RANGE) {
          canBuyUpgradesHere = true;
          break;
        }
      }
    }
  }
  if (canBuyUpgradesHere) {
    const isAct2OrLater = Boolean(drawbridgeLowered || isAct3);
    const candidates: Array<{ type: UpgradeType; tier: number }> = [
      { type: 'damage', tier: self.upgrades.damageTier },
      { type: 'maxHp', tier: self.upgrades.maxHpTier },
      { type: 'speed', tier: self.upgrades.speedTier },
    ];
    candidates.sort((a, b) => a.tier - b.tier);
    for (const c of candidates) {
      const table = UPGRADE_COSTS[c.type];
      const reserve = getBotUpgradeGoldReserve(self, isAct2OrLater, c.type);
      if (c.tier < table.length && self.gold >= table[c.tier] + reserve) {
        wantUpgrade = c.type;
        break;
      }
    }
  }

  // Gather tactical targets (only target rival heroes when PvP damage is enabled;
  // in Competitive PvE mode, bots ignore rival players and race to clear PvE objectives/mobs/spawners)
  const pvpOn = ctx.pvpEnabled ?? isPvpDamageEnabled();
  const rivalHeroes: Array<{ hero: PlayerState; dist: number }> = [];
  if (pvpOn) {
    for (const other of players) {
      if (
        other.id === self.id ||
        other.team === self.team ||
        other.respawnTimer > 0 ||
        other.extracted ||
        other.isPlacingTile ||
        // Rivals hidden in Glowcap Brush cannot be targeted or chased until we are right next to them
        isConcealedFrom(other, self.x, self.z)
      ) {
        continue;
      }
      rivalHeroes.push({ hero: other, dist: Math.hypot(other.x - self.x, other.z - self.z) });
    }
    rivalHeroes.sort((a, b) => a.dist - b.dist);
  }

  // Partner and tier readiness
  const selfHp = self.hp / Math.max(1, self.maxHp);
  let partner: PlayerState | null = null;
  for (const pl of players) {
    if (pl.id === self.id || pl.team !== self.team || pl.respawnTimer > 0 || pl.extracted) continue;
    partner = pl;
    break;
  }
  const partnerDist = partner ? Math.hypot(partner.x - self.x, partner.z - self.z) : Infinity;
  const duoReady =
    partner !== null &&
    partnerDist <= BOT_RANGE.duoReady &&
    selfHp >= BOT_DUO_READY_HP_FRAC &&
    partner.hp / Math.max(1, partner.maxHp) >= BOT_DUO_READY_HP_FRAC;
  const levelTier: 1 | 2 | 3 =
    self.level >= BOT_TIER_LEVEL[3] ? 3 : self.level >= BOT_TIER_LEVEL[2] ? 2 : 1;
  const maxTier: 1 | 2 | 3 = duoReady ? levelTier : 1;
  let toughStuffNearby = false;

  let nearestEnemy: { x: number; z: number; dist: number; isBoss: boolean } | null = null;
  for (const en of enemies) {
    if (en.hp <= 0 || !isOnOwnHalf(en.x, en.z)) continue;
    const d = Math.hypot(en.x - self.x, en.z - self.z);
    // Skip mobs from tiers the duo isn't ready for, unless they are already on top of us
    if ((en.tier ?? 1) > maxTier && d > BOT_RANGE.toughOnTop) {
      if (d <= BOT_SEEK_TILES.toughMobWatch * tileSize) toughStuffNearby = true;
      continue;
    }
    if (!nearestEnemy || d < nearestEnemy.dist) {
      nearestEnemy = { x: en.x, z: en.z, dist: d, isBoss: Boolean(en.isBoss) };
    }
  }

  // Enemy banner turrets hit hard: only siege one when it's safe (healthy with an ally nearby,
  // the turret is busy shooting a mob, or it's nearly down). Unsafe turrets are avoided.
  const selfHpFrac = self.hp / Math.max(1, self.maxHp);
  const allyNear = Array.from(players).some(
    (pl) =>
      pl.id !== self.id &&
      pl.team === self.team &&
      pl.respawnTimer <= 0 &&
      Math.hypot(pl.x - self.x, pl.z - self.z) <= BOT_RANGE.siegeAllyRange
  );
  const enemyBanners: Array<{ x: number; z: number; dist: number; isAce: boolean }> = [];
  const neutralAceTiles: Array<{ x: number; z: number; dist: number }> = [];
  const dangerTurrets: Array<{ x: number; z: number; dist: number }> = [];
  for (const tile of tiles.values()) {
    if (tile.collapseState === 'collapsed') continue;
    const isAce = isWorldEchoId(tile.lateGameDynamic);
    if (tile.owner === 'neutral' && isAce && !isSpineLandmarkTile(tile)) {
      const ax = tile.gridX * tileSize + tile.bannerX;
      const az = tile.gridZ * tileSize + tile.bannerZ;
      if (isOnOwnHalf(ax, az)) {
        neutralAceTiles.push({ x: ax, z: az, dist: Math.hypot(ax - self.x, az - self.z) });
      }
      continue;
    }
    if (
      tile.owner !== 'neutral' &&
      tile.owner !== self.team &&
      tile.bannerHp > 0
    ) {
      const bx = tile.gridX * tileSize + tile.bannerX;
      const bz = tile.gridZ * tileSize + tile.bannerZ;
      if (!isOnOwnHalf(bx, bz)) continue;
      const dist = Math.hypot(bx - self.x, bz - self.z);
      const safeToSiege =
        tile.turretTargetKind === 'enemy' ||
        tile.bannerHp / Math.max(1, tile.bannerMaxHp) <= BOT_SIEGE_LOW_TURRET_FRAC ||
        (selfHpFrac >= BOT_SIEGE_MIN_HP_FRAC && allyNear);
      if (safeToSiege) enemyBanners.push({ x: bx, z: bz, dist, isAce });
      else dangerTurrets.push({ x: bx, z: bz, dist });
    }
  }
  enemyBanners.sort((a, b) => {
    // Bots highly value the active deck's 4 Named Ace World Echoes
    if (a.isAce !== b.isAce) return a.isAce ? -1 : 1;
    return a.dist - b.dist;
  });
  neutralAceTiles.sort((a, b) => a.dist - b.dist);

  let nearestSpawner: { x: number; z: number; dist: number } | null = null;
  for (const sp of spawners) {
    if (sp.hp <= 0 || !isOnOwnHalf(sp.x, sp.z)) continue;
    const d = Math.hypot(sp.x - self.x, sp.z - self.z);
    if ((sp.tier ?? 1) > maxTier) {
      if (d <= BOT_SEEK_TILES.toughSpawnerWatch * tileSize) toughStuffNearby = true;
      continue;
    }
    if (!nearestSpawner || d < nearestSpawner.dist) {
      nearestSpawner = { x: sp.x, z: sp.z, dist: d };
    }
  }

  // Helper to resolve best local attack target around the bot
  // Macro-first weighting: prioritize active objectives, enemy banners, and nearby PvE packs over relentless PvP tunnel-vision
  const pickLocalCombatTarget = (): BotActionDecision['attackTarget'] => {
    if (
      activeObjective &&
      activeObjective.status === 'active' &&
      Math.hypot(activeObjective.x - self.x, activeObjective.z - self.z) <= BOT_RANGE.objectiveEngage
    ) {
      const d = Math.hypot(activeObjective.x - self.x, activeObjective.z - self.z);
      return { x: activeObjective.x, z: activeObjective.z, dist: d, useUltimate: d <= BOT_RANGE.objectiveUlt };
    }
    if (enemyBanners[0] && enemyBanners[0].dist <= BOT_RANGE.bannerEngage) {
      return {
        x: enemyBanners[0].x,
        z: enemyBanners[0].z,
        dist: enemyBanners[0].dist,
        useUltimate: false,
      };
    }
    if (nearestEnemy && nearestEnemy.dist <= BOT_RANGE.mobEngage) {
      return {
        x: nearestEnemy.x,
        z: nearestEnemy.z,
        dist: nearestEnemy.dist,
        useUltimate: nearestEnemy.isBoss && nearestEnemy.dist <= BOT_RANGE.bossUlt,
      };
    }
    if (nearestSpawner && nearestSpawner.dist <= BOT_RANGE.spawnerEngage) {
      return {
        x: nearestSpawner.x,
        z: nearestSpawner.z,
        dist: nearestSpawner.dist,
        useUltimate: false,
      };
    }
    const closeRival = rivalHeroes[0];
    if (closeRival && closeRival.dist <= BOT_AI_CONFIG.pvpEngageRange) {
      return {
        x: closeRival.hero.x,
        z: closeRival.hero.z,
        dist: closeRival.dist,
        useUltimate: closeRival.dist <= BOT_RANGE.rivalUlt,
      };
    }
    return null;
  };

  // 0.5 Act 3 discipline: never stand on a warning tile or in the next ring about to collapse
  const act3Flee = computeAct3Flee(ctx, tileSize, zeppelinCenter);
  if (act3Flee) {
    return {
      moveTargetX: act3Flee.x,
      moveTargetZ: act3Flee.z,
      attackTarget: null,
      wantUpgrade,
    };
  }

  // 1. Unified Act 3 Crucible at (0, 0): slay the World Boss first, then contest the Sky-Zeppelin ring
  if (isAct3 || zeppelin.active) {
    const distZeppelin = Math.hypot(self.x - zeppelinCenter.x, self.z - zeppelinCenter.z);

    // Boss = Extraction Lock: while World Boss is alive at (0, 0), converge and slay the Boss
    if (miniboss.spawned && !miniboss.defeated) {
      const bossDist = Math.hypot(miniboss.x - self.x, miniboss.z - self.z);
      const bossAttack =
        bossDist <= BOT_RANGE.mobEngage
          ? { x: miniboss.x, z: miniboss.z, dist: bossDist, useUltimate: bossDist <= BOT_RANGE.bossUlt }
          : pickLocalCombatTarget();
      return {
        moveTargetX: miniboss.x,
        moveTargetZ: miniboss.z,
        attackTarget: bossAttack,
        wantUpgrade,
      };
    }

    // Grab dropped Boarding Pass near (0, 0) for 3.5s boarding speed if nearby
    if (boardingPass.pos) {
      const passDist = Math.hypot(boardingPass.pos.x - self.x, boardingPass.pos.z - self.z);
      if (passDist <= BOT_SEEK_TILES.bossPass * tileSize) {
        return {
          moveTargetX: boardingPass.pos.x,
          moveTargetZ: boardingPass.pos.z,
          attackTarget: pickLocalCombatTarget(),
          wantUpgrade,
        };
      }
    }

    // Reginald hoard/channel priority: carry or rush the Sky-Zeppelin ring to secure fast boarding
    if (
      self.heroClass === 'reginald' &&
      zeppelin.active &&
      (self.id === boardingPass.carrierId ||
        ((self.hoardStacks ?? 0) >= 2 && (!zeppelin.channelingHeroId || zeppelin.channelingTeam !== self.team))) &&
      distZeppelin > BOT_RANGE.zeppelinHold * 0.65
    ) {
      return {
        moveTargetX: zeppelinCenter.x,
        moveTargetZ: zeppelinCenter.z,
        attackTarget: pickLocalCombatTarget(),
        wantUpgrade,
      };
    }

    // Contest rivals inside the Central Crucible boarding ring at (0, 0)
    const rivalInRing = rivalHeroes.find(
      (r) => Math.hypot(r.hero.x - zeppelinCenter.x, r.hero.z - zeppelinCenter.z) <= BOT_RANGE.zeppelinRivalRing
    );
    if (rivalInRing) {
      return {
        moveTargetX: rivalInRing.hero.x,
        moveTargetZ: rivalInRing.hero.z,
        attackTarget: {
          x: rivalInRing.hero.x,
          z: rivalInRing.hero.z,
          dist: rivalInRing.dist,
          useUltimate: rivalInRing.dist <= BOT_RANGE.bossUlt,
        },
        wantUpgrade,
      };
    }

    if (
      zeppelin.active &&
      (distZeppelin > BOT_RANGE.zeppelinHold || !zeppelin.channelingHeroId || zeppelin.channelingTeam !== self.team)
    ) {
      return {
        moveTargetX: zeppelinCenter.x,
        moveTargetZ: zeppelinCenter.z,
        attackTarget: pickLocalCombatTarget(),
        wantUpgrade,
      };
    }
  }

  // 1a. Low HP: go home, rest and buy a heal instead of dying to a spawner
  const distHome = Math.hypot(teamFountain.x - self.x, teamFountain.z - self.z);
  const resting = distHome <= BOT_RANGE.fountainRest && selfHp < BOT_REST_UNTIL_HP_FRAC;
  if (selfHp < BOT_RETREAT_HP_FRAC || resting) {
    const local = pickLocalCombatTarget();
    return {
      moveTargetX: teamFountain.x,
      moveTargetZ: teamFountain.z,
      attackTarget: local && local.dist <= BOT_RANGE.retreatFightRange ? local : null,
      wantUpgrade,
    };
  }

  // 1b. Back out of an enemy turret's range when it isn't safe to fight it
  const inDanger = dangerTurrets.find((t) => t.dist <= BOT_RANGE.turretReach + BOT_RANGE.turretBackoffExtra);
  if (inDanger) {
    const awayX = self.x - inDanger.x;
    const awayZ = self.z - inDanger.z;
    const len = Math.max(0.01, Math.hypot(awayX, awayZ));
    return {
      moveTargetX: inDanger.x + (awayX / len) * (BOT_RANGE.turretReach + BOT_RANGE.turretBackoffTarget),
      moveTargetZ: inDanger.z + (awayZ / len) * (BOT_RANGE.turretReach + BOT_RANGE.turretBackoffTarget),
      attackTarget: null,
      wantUpgrade,
    };
  }

  // 1c. Act 1 land grab: grab Tile Scrolls and channel the Waystone Chest on our own half
  if (!drawbridgeLowered && !self.pendingDraft) {
    let bestScroll: { x: number; z: number; dist: number } | null = null;
    for (const item of loot ?? []) {
      if (item.kind !== 'tile_scroll' || !isOnOwnHalf(item.x, item.z)) continue;
      const d = Math.hypot(item.x - self.x, item.z - self.z);
      if (d <= BOT_SEEK_TILES.tileScroll * tileSize && (!bestScroll || d < bestScroll.dist)) bestScroll = { x: item.x, z: item.z, dist: d };
    }
    if (bestScroll) {
      return {
        moveTargetX: bestScroll.x,
        moveTargetZ: bestScroll.z,
        attackTarget: pickLocalCombatTarget(),
        wantUpgrade,
      };
    }
    if (waystone && isOnOwnHalf(waystone.x, waystone.z)) {
      const d = Math.hypot(waystone.x - self.x, waystone.z - self.z);
      if (d <= BOT_SEEK_TILES.waystone * tileSize) {
        const atChest = d <= BOT_RANGE.chestInteract && !waystone.locked;
        return {
          moveTargetX: atChest ? self.x : waystone.x,
          moveTargetZ: atChest ? self.z : waystone.z,
          attackTarget: atChest ? null : pickLocalCombatTarget(),
          wantUpgrade,
          wantInteract: atChest,
        };
      }
    }
  }

  // 2. Dropped or Carried Captain's Boarding Pass
  if (boardingPass.pos) {
    const passDist = Math.hypot(boardingPass.pos.x - self.x, boardingPass.pos.z - self.z);
    if (passDist <= BOT_SEEK_TILES.boardingPass * tileSize) {
      return {
        moveTargetX: boardingPass.pos.x,
        moveTargetZ: boardingPass.pos.z,
        attackTarget: pickLocalCombatTarget(),
        wantUpgrade,
      };
    }
  }
  if (boardingPass.carrierId) {
    const enemyCarrier = rivalHeroes.find((r) => r.hero.id === boardingPass.carrierId);
    if (enemyCarrier && enemyCarrier.dist <= BOT_SEEK_TILES.enemyCarrier * tileSize) {
      return {
        moveTargetX: enemyCarrier.hero.x,
        moveTargetZ: enemyCarrier.hero.z,
        attackTarget: pickLocalCombatTarget(),
        wantUpgrade,
      };
    }
  }

  // 3. Contested Global Objective or Miniboss (stay on own half while Drawbridge is raised!)
  if (
    activeObjective &&
    (activeObjective.status === 'active' || activeObjective.countdownSeconds <= BOT_OBJECTIVE_LEAD_SEC) &&
    isOnOwnHalf(activeObjective.x, activeObjective.z)
  ) {
    return {
      moveTargetX: activeObjective.x,
      moveTargetZ: activeObjective.z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }
  if (miniboss.spawned && !miniboss.defeated && isOnOwnHalf(miniboss.x, miniboss.z)) {
    const bossDist = Math.hypot(miniboss.x - self.x, miniboss.z - self.z);
    if (bossDist <= BOT_SEEK_TILES.minibossChase * tileSize) {
      return {
        moveTargetX: miniboss.x,
        moveTargetZ: miniboss.z,
        attackTarget: pickLocalCombatTarget(),
        wantUpgrade,
      };
    }
  }

  // 3.5. Sister Bedpania support positioning: stay ~5m behind frontline partner during skirmishes
  if (
    self.heroClass === 'bedpania' &&
    partner &&
    partnerDist <= BOT_SEEK_TILES.bedpaniaPartner * tileSize &&
    (partnerDist > BOT_RANGE.bedpaniaPartnerLeash || (supportTarget && supportTarget.hpFrac < 0.85))
  ) {
    // Position slightly behind partner toward team fountain (midline healer stance)
    const backDx = teamFountain.x - partner.x;
    const backDz = teamFountain.z - partner.z;
    const backLen = Math.max(0.01, Math.hypot(backDx, backDz));
    const offset = BOT_RANGE.bedpaniaBehindOffset;
    return {
      moveTargetX: partner.x + (backDx / backLen) * offset,
      moveTargetZ: partner.z + (backDz / backLen) * offset,
      attackTarget: pickLocalCombatTarget(),
      supportTarget,
      wantUpgrade,
    };
  }

  // 4. Prioritize Active Deck's 4 Named Ace Landmarks, Banner claiming, PvE farming, and spawner clearing
  if (enemyBanners[0] && (enemyBanners[0].dist <= BOT_SEEK_TILES.bannerNear * tileSize ||
      (enemyBanners[0].isAce && enemyBanners[0].dist <= BOT_SEEK_TILES.aceBanner * tileSize))) {
    return {
      moveTargetX: enemyBanners[0].x,
      moveTargetZ: enemyBanners[0].z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }
  if (neutralAceTiles[0] && neutralAceTiles[0].dist <= BOT_SEEK_TILES.aceBanner * tileSize && duoReady) {
    return {
      moveTargetX: neutralAceTiles[0].x,
      moveTargetZ: neutralAceTiles[0].z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }

  if (nearestEnemy && nearestEnemy.dist <= BOT_SEEK_TILES.mobApproach * tileSize) {
    return {
      moveTargetX: nearestEnemy.x,
      moveTargetZ: nearestEnemy.z,
      attackTarget: pickLocalCombatTarget(),
      supportTarget,
      wantUpgrade,
    };
  }

  // Tougher tiles ahead but the duo isn't together: walk to the partner first
  if (toughStuffNearby && !duoReady && partner && partnerDist > BOT_RANGE.regroup) {
    return {
      moveTargetX: partner.x,
      moveTargetZ: partner.z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }

  if (nearestSpawner) {
    return {
      moveTargetX: nearestSpawner.x,
      moveTargetZ: nearestSpawner.z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }

  if (rivalHeroes[0] && rivalHeroes[0].dist <= BOT_AI_CONFIG.pvpEngageRange) {
    return {
      moveTargetX: rivalHeroes[0].hero.x,
      moveTargetZ: rivalHeroes[0].hero.z,
      attackTarget: {
        x: rivalHeroes[0].hero.x,
        z: rivalHeroes[0].hero.z,
        dist: rivalHeroes[0].dist,
        useUltimate: rivalHeroes[0].dist <= BOT_RANGE.rivalUlt,
      },
      wantUpgrade,
    };
  }

  if (nearestEnemy) {
    return {
      moveTargetX: nearestEnemy.x,
      moveTargetZ: nearestEnemy.z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }

  if (enemyBanners[0]) {
    return {
      moveTargetX: enemyBanners[0].x,
      moveTargetZ: enemyBanners[0].z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }

  // 4.5 Unexplored-frontier scouting bias: when no visible mob/spawner/objective/banner exists,
  // head toward unexplored tiles or open exits leading into fog rather than oscillating on cleared tiles.
  const frontier = findUnexploredFrontierTarget(ctx, tileSize, drawbridgeLowered);
  if (frontier) {
    return {
      moveTargetX: frontier.x,
      moveTargetZ: frontier.z,
      attackTarget: pickLocalCombatTarget(),
      wantUpgrade,
    };
  }

  // 5. Fallback patrol around outer safe tiles on reachable half (spread bots by slotIndex)
  const safeTiles = Array.from(tiles.values()).filter(
    (t) =>
      t.collapseState !== 'collapsed' &&
      !isSpineLandmarkTile(t) &&
      (drawbridgeLowered ||
        (self.team === 'crimson' ? t.gridX + t.gridZ <= -1 : t.gridX + t.gridZ >= 1))
  );
  const slotIdx = Math.max(0, self.slotIndex || 0);
  const patrolShift = ctx.nowSec !== undefined ? Math.floor(ctx.nowSec / 8) : 0;
  const dest =
    safeTiles.length > 0
      ? safeTiles[
          (((safeTiles.length - 1 - ((slotIdx + patrolShift) % safeTiles.length)) %
            safeTiles.length) +
            safeTiles.length) %
            safeTiles.length
        ]
      : null;
  const fx = dest ? dest.gridX * tileSize : teamFountain.x;
  const fz = dest ? dest.gridZ * tileSize : teamFountain.z;
  return {
    moveTargetX: fx,
    moveTargetZ: fz,
    attackTarget: pickLocalCombatTarget(),
    wantUpgrade,
  };
}

const FRONTIER_DIR_OFFSETS: Record<CardinalDir, readonly [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

/**
 * Finds the best unexplored frontier tile or open-exit doorway for a bot to scout when no
 * active mob/spawner/objective/banner target is visible. Returns null when all reachable
 * exits/tiles are already explored.
 */
export function findUnexploredFrontierTarget(
  ctx: Pick<BotStrategyContext, 'self' | 'tiles' | 'fowStateGrid'>,
  tileSize = TILE_WORLD_SIZE,
  drawbridgeLowered = true
): { x: number; z: number } | null {
  const { self, tiles, fowStateGrid } = ctx;
  const candidates: Array<{ x: number; z: number; dist: number; key: string }> = [];
  const seenKeys = new Set<string>();

  const isReachableSocket = (gx: number, gz: number): boolean => {
    if (!isValidDiagonalSocket(gx, gz)) return false;
    if (drawbridgeLowered) return true;
    return self.team === 'crimson' ? gx + gz <= -1 : gx + gz >= 1;
  };

  for (const t of tiles.values()) {
    if (t.collapseState === 'collapsed') continue;
    if (!isReachableSocket(t.gridX, t.gridZ)) continue;

    if (fowStateGrid) {
      const tx = t.gridX * tileSize;
      const tz = t.gridZ * tileSize;
      if (getFowStateAtWorld(fowStateGrid, tx, tz) === 0) {
        const key = `${t.gridX},${t.gridZ}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          candidates.push({ x: tx, z: tz, dist: Math.hypot(tx - self.x, tz - self.z), key });
        }
      }
    }

    for (const dir of t.exits) {
      const [dx, dz] = FRONTIER_DIR_OFFSETS[dir];
      const nx = t.gridX + dx;
      const nz = t.gridZ + dz;
      if (!isReachableSocket(nx, nz)) continue;

      const key = `${nx},${nz}`;
      if (seenKeys.has(key)) continue;

      const neighbor = tiles.get(key);
      const nxWorld = nx * tileSize;
      const nzWorld = nz * tileSize;

      if (fowStateGrid) {
        if (getFowStateAtWorld(fowStateGrid, nxWorld, nzWorld) !== 0) continue;
        // If we are already looking closely through this doorway and the neighbor center stays
        // unexplored, the socket is an unbuilt chasm cliff rather than an unexplored tile.
        const doorX = t.gridX * tileSize + dx * tileSize * 0.4;
        const doorZ = t.gridZ * tileSize + dz * tileSize * 0.4;
        if (
          Math.hypot(self.x - doorX, self.z - doorZ) <= HERO_VISION_RADIUS * 0.75 &&
          getFowStateAtWorld(fowStateGrid, doorX, doorZ) === 2
        ) {
          continue;
        }
      } else if (neighbor) {
        continue;
      }

      seenKeys.add(key);
      candidates.push({
        x: nxWorld,
        z: nzWorld,
        dist: Math.hypot(nxWorld - self.x, nzWorld - self.z),
        key,
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  const slotIdx = Math.max(0, self.slotIndex || 0);
  // Spread duo partners across distinct nearby frontier exits when both are similarly close
  if (candidates.length > 1 && slotIdx % 2 === 1 && candidates[1].dist <= candidates[0].dist + tileSize * 0.5) {
    return { x: candidates[1].x, z: candidates[1].z };
  }
  return { x: candidates[0].x, z: candidates[0].z };
}
