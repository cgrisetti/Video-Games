import {
  TILE_WORLD_SIZE,
  type AceRumorPing,
  type CardinalDir,
  type DeckThemeId,
  type PlayerState,
  type TeamId,
  type TileData,
  type WorldEchoId,
  type WorldEchoState,
  oppositeDir,
} from '../../../shared/protocol.js';
import {
  ALL_WORLD_ECHO_IDS,
  WORLD_ECHOES,
  getWorldBossForDeck,
  isWorldEchoId,
  type WorldEchoCapabilities,
  type WorldEchoDefinition,
} from '../../../shared/worldBosses.js';

export { isWorldEchoId };

export const WORLD_ECHO_CONFIG = {
  /** Default Boss-Bane Obelisk multiplier (+25% team damage dealt to boss) */
  bossBaneDamageMult: 1.25,
  /** Slipstream / Deep-Shaft / Gale-Rider respawn-to-Crucible Haste duration (seconds) in Act 3 */
  slipstreamRespawnHasteSec: 9.0,
  /** Sustained haste refresh on owned path toward (0,0) */
  slipstreamCorridorHasteSec: 2.2,
  /** War-Forge Crucible periodic shield pulse interval near (0,0) in Act 3 */
  warForgePulseIntervalSec: 8.0,
  /** War-Forge Crucible absorb shield granted to owning allies near (0,0) */
  warForgeShieldHp: 50,
  warForgeShieldDurationSec: 6.0,
  /** Radius around (0,0) Crucible where Crucible aura echoes (shield / warmth) apply */
  warForgeCrucibleRadius: 28.0,
  /** Default hazard resistance multiplier for War-Forge / Obsidian Cooling Spire */
  warForgeBossHazardMult: 0.5,
  /** Duration an Ace Fog-Edge Rumor ping stays visible on the minimap */
  aceRumorDurationSec: 22.0,
} as const;

export const WORLD_ECHO_META = WORLD_ECHOES;

const DIR_OFFSETS: Record<CardinalDir, [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

/**
 * Computes the live WorldEchoState list from all placed Ace Landmark tiles.
 * Reflects dynamic Banner ownership flips immediately and works for any World Deck's 4 Aces.
 */
export function computeWorldEchoStates(
  tiles: Iterable<TileData>,
  isEchoActive: boolean,
  deckId?: DeckThemeId | null
): WorldEchoState[] {
  const byId = new Map<WorldEchoId, WorldEchoState>();
  for (const tile of tiles) {
    if (!isWorldEchoId(tile.lateGameDynamic)) continue;
    if (tile.collapseState === 'collapsed') continue;
    const prev = byId.get(tile.lateGameDynamic);
    if (prev && prev.owner !== 'neutral' && tile.owner === 'neutral') continue;
    const meta = WORLD_ECHOES[tile.lateGameDynamic];
    byId.set(tile.lateGameDynamic, {
      id: tile.lateGameDynamic,
      name: tile.name || meta.name,
      shortLabel: meta.shortLabel,
      effectSummary: meta.effectSummary,
      icon: meta.icon,
      accentColor: meta.accentColor,
      tileId: tile.id,
      gridX: tile.gridX,
      gridZ: tile.gridZ,
      owner: tile.owner,
      active: isEchoActive && tile.owner !== 'neutral',
    });
  }

  const preferredOrder: readonly WorldEchoId[] = deckId
    ? getWorldBossForDeck(deckId).echoIds
    : ALL_WORLD_ECHO_IDS;
  const out: WorldEchoState[] = [];
  const seen = new Set<WorldEchoId>();
  for (const id of preferredOrder) {
    const found = byId.get(id);
    if (found) {
      out.push(found);
      seen.add(id);
    }
  }
  for (const [id, state] of byId.entries()) {
    if (!seen.has(id)) out.push(state);
  }
  return out;
}

/**
 * Checks whether `team` currently controls a specific World Echo tile.
 */
export function teamOwnsWorldEcho(
  tiles: Iterable<TileData>,
  team: TeamId,
  echoId: WorldEchoId
): boolean {
  for (const tile of tiles) {
    if (
      tile.lateGameDynamic === echoId &&
      tile.owner === team &&
      tile.collapseState !== 'collapsed'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Returns all active World Echo definitions currently controlled by `team`.
 */
export function getTeamOwnedEchoDefs(
  tiles: Iterable<TileData>,
  team: TeamId
): Array<{ tile: TileData; def: WorldEchoDefinition }> {
  const owned: Array<{ tile: TileData; def: WorldEchoDefinition }> = [];
  for (const tile of tiles) {
    if (
      tile.owner === team &&
      tile.collapseState !== 'collapsed' &&
      isWorldEchoId(tile.lateGameDynamic)
    ) {
      owned.push({ tile, def: WORLD_ECHOES[tile.lateGameDynamic] });
    }
  }
  return owned;
}

export function getTileEchoCapabilities(
  tile: Pick<TileData, 'lateGameDynamic'> | null | undefined
): WorldEchoCapabilities | null {
  if (!tile || !isWorldEchoId(tile.lateGameDynamic)) return null;
  return WORLD_ECHOES[tile.lateGameDynamic].capabilities;
}

export function tileHasEchoCapability(
  tile: Pick<TileData, 'lateGameDynamic'> | null | undefined,
  predicate: (cap: WorldEchoCapabilities) => boolean
): boolean {
  const cap = getTileEchoCapabilities(tile);
  return cap ? predicate(cap) : false;
}

export function teamHasEchoCapability(
  tiles: Iterable<TileData>,
  team: TeamId,
  predicate: (cap: WorldEchoCapabilities) => boolean
): boolean {
  for (const { def } of getTeamOwnedEchoDefs(tiles, team)) {
    if (predicate(def.capabilities)) return true;
  }
  return false;
}

/**
 * Returns World Boss damage multiplier for `attackerTeam` from any damage-amplifying Ace
 * (Boss-Bane Obelisk +25%, Magma-Siphon Forge +20% + fire-shred).
 */
export function getBossBaneDamageMultiplier(
  tiles: Iterable<TileData>,
  attackerTeam: TeamId
): number {
  let bestMult = 1.0;
  for (const { def } of getTeamOwnedEchoDefs(tiles, attackerTeam)) {
    const base = def.capabilities.bossDamageMult ?? 1.0;
    const shred = def.capabilities.bossFireShredPct ?? 0;
    const total = Number((base + shred).toFixed(3));
    if (total > bestMult) bestMult = total;
  }
  return bestMult;
}

/**
 * Returns true if `attackerTeam` holds a fire-shred Ace (Magma-Siphon Forge) that shreds boss defenses.
 */
export function teamHasBossFireShred(tiles: Iterable<TileData>, attackerTeam: TeamId): boolean {
  return teamHasEchoCapability(tiles, attackerTeam, (c) => (c.bossFireShredPct ?? 0) > 0);
}

/**
 * Returns hazard resistance multiplier against World Boss area/hazard abilities
 * (e.g. 0.5 for Obsidian Cooling Spire vs Balgorath Fissures/Nova, or War-Forge Crucible vs Grommak).
 */
export function getBossHazardResistMultiplier(
  tiles: Iterable<TileData>,
  team: TeamId
): number {
  let mult = 1.0;
  for (const { def } of getTeamOwnedEchoDefs(tiles, team)) {
    if (def.capabilities.bossHazardResistMult !== undefined) {
      mult = Math.min(mult, def.capabilities.bossHazardResistMult);
    }
  }
  return mult;
}

/**
 * Returns true when `team` controls a Warmth Aura Ace (Hearthfire Beacon) and the hero is near (0,0),
 * preventing Skald-Vyr's Freeze and Chill stacks.
 */
export function isHeroProtectedByWarmthAura(
  tiles: Iterable<TileData>,
  team: TeamId,
  heroX: number,
  heroZ: number,
  crucibleCenter: { x: number; z: number } = { x: 0, z: 0 }
): boolean {
  if (
    Math.hypot(heroX - crucibleCenter.x, heroZ - crucibleCenter.z) >
    WORLD_ECHO_CONFIG.warForgeCrucibleRadius
  ) {
    return false;
  }
  return teamHasEchoCapability(tiles, team, (c) => Boolean(c.freezeImmuneAura));
}

/**
 * Returns knockback multiplier against boss gusts/waves (0.2 when team holds Gale-Rider Shrine or Harbor Breakwater, else 1.0).
 */
export function getKnockbackResistMultiplier(tiles: Iterable<TileData>, team: TeamId): number {
  let mult = 1.0;
  for (const { def } of getTeamOwnedEchoDefs(tiles, team)) {
    if (def.capabilities.knockbackResistMult !== undefined) {
      mult = Math.min(mult, def.capabilities.knockbackResistMult);
    }
  }
  return mult;
}

/**
 * Returns true when `team` controls Harbor Breakwater (immunity to Tidal Edict Chill).
 */
export function isTeamImmuneToTidalChill(tiles: Iterable<TileData>, team: TeamId): boolean {
  return teamHasEchoCapability(tiles, team, (c) => Boolean(c.tidalChillImmune));
}

/**
 * Returns Gilded Tithe damage multiplier for `team` (0.5 when holding Gilt Exchequer, else 1.0).
 */
export function getGildedTitheDamageMultiplier(tiles: Iterable<TileData>, team: TeamId): number {
  let mult = 1.0;
  for (const { def } of getTeamOwnedEchoDefs(tiles, team)) {
    const pct = def.capabilities.gildedTitheResistPct ?? 0;
    if (pct > 0) {
      mult = Math.min(mult, Math.max(0, 1 - pct));
    }
  }
  return Number(mult.toFixed(3));
}

/**
 * Finds the active Dragonslayer Ballista (or any harpoon-capable Ace) currently owned by a team.
 */
export function getActiveHarpoonEchoOwner(
  tiles: Iterable<TileData>
): { team: TeamId; tile: TileData; def: WorldEchoDefinition } | null {
  for (const tile of tiles) {
    if (tile.owner === 'neutral' || tile.collapseState === 'collapsed') continue;
    if (!isWorldEchoId(tile.lateGameDynamic)) continue;
    const def = WORLD_ECHOES[tile.lateGameDynamic];
    if ((def.capabilities.harpoonHpPct ?? 0) > 0) {
      return { team: tile.owner, tile, def };
    }
  }
  return null;
}

/**
 * Carves a Collapse Fog safe-corridor from any team-claimed Fog-Safe Ace
 * (Abyssal Wardstone, Runic Ward-Pillar, Frost-Ward Monolith) along the shortest
 * connected (or grid-adjacent) tile chain to Central Crucible (0,0).
 */
export function computeWardstoneSafeTileIds(tiles: Map<string, TileData>): Set<string> {
  const safeIds = new Set<string>();

  for (const wardTile of tiles.values()) {
    if (!isWorldEchoId(wardTile.lateGameDynamic)) continue;
    if (!WORLD_ECHOES[wardTile.lateGameDynamic].capabilities.fogSafeCorridor) continue;
    if (wardTile.owner === 'neutral' && !wardTile.lateGameAwakened) continue;

    safeIds.add(wardTile.id);

    const startKey = `${wardTile.gridX},${wardTile.gridZ}`;
    const goalKey = '0,0';
    if (startKey === goalKey) continue;

    const parent = new Map<string, string | null>([[startKey, null]]);
    const queue: string[] = [startKey];
    let reached = false;

    while (queue.length > 0) {
      const curKey = queue.shift()!;
      if (curKey === goalKey) {
        reached = true;
        break;
      }
      const cur = tiles.get(curKey);
      if (!cur) continue;
      for (const dir of cur.exits) {
        const [dx, dz] = DIR_OFFSETS[dir];
        const nk = `${cur.gridX + dx},${cur.gridZ + dz}`;
        if (parent.has(nk)) continue;
        const nb = tiles.get(nk);
        if (!nb) continue;
        if (!nb.exits.includes(oppositeDir(dir)) && !(nb.gridX === 0 && nb.gridZ === 0)) continue;
        parent.set(nk, curKey);
        queue.push(nk);
      }
    }

    if (!reached) {
      parent.clear();
      parent.set(startKey, null);
      queue.length = 0;
      queue.push(startKey);
      while (queue.length > 0) {
        const curKey = queue.shift()!;
        if (curKey === goalKey) {
          reached = true;
          break;
        }
        const [cx, cz] = curKey.split(',').map(Number);
        for (const [dx, dz] of Object.values(DIR_OFFSETS)) {
          const nk = `${cx + dx},${cz + dz}`;
          if (parent.has(nk) || !tiles.has(nk)) continue;
          parent.set(nk, curKey);
          queue.push(nk);
        }
      }
    }

    if (reached) {
      let trace: string | null = goalKey;
      while (trace) {
        const t = tiles.get(trace);
        if (t) safeIds.add(t.id);
        trace = parent.get(trace) ?? null;
      }
    } else {
      let cx = wardTile.gridX;
      let cz = wardTile.gridZ;
      for (let guard = 0; guard < 6 && (cx !== 0 || cz !== 0); guard++) {
        const stepX = cx !== 0 ? cx - Math.sign(cx) : cx;
        const stepZ = cz !== 0 && stepX === cx ? cz - Math.sign(cz) : cz;
        const cand1 = tiles.get(`${stepX},${cz}`);
        const cand2 = tiles.get(`${cx},${cz - Math.sign(cz)}`);
        const chosen = cand1 || cand2;
        if (chosen) {
          safeIds.add(chosen.id);
          cx = chosen.gridX;
          cz = chosen.gridZ;
        } else {
          cx = stepX;
          cz = stepZ;
        }
      }
    }
  }

  return safeIds;
}

/**
 * Checks whether `team` owns any Respawn-to-Crucible Haste Ace
 * (Slipstream Conduit, Deep-Shaft Lift, Gale-Rider Shrine).
 */
export function teamHasRespawnHasteEcho(tiles: Iterable<TileData>, team: TeamId): boolean {
  return teamHasEchoCapability(tiles, team, (c) => Boolean(c.respawnHaste));
}

/**
 * Applies respawn-to-Crucible haste when a hero respawns in Act 3 / Boss phase and their team owns a haste Ace.
 */
export function applySlipstreamRespawnEcho(
  player: PlayerState,
  tiles: Iterable<TileData>,
  isEchoActive: boolean
): boolean {
  if (!isEchoActive) return false;
  if (!teamHasRespawnHasteEcho(tiles, player.team)) return false;
  player.activeBuffs.speed = Math.max(
    player.activeBuffs.speed,
    WORLD_ECHO_CONFIG.slipstreamRespawnHasteSec
  );
  return true;
}

/**
 * Pulses combat shield on owning allies fighting near (0,0) for any Shield Ace (War-Forge Crucible: 50 HP).
 */
export function applyWarForgeCruciblePulse(
  players: Iterable<PlayerState>,
  tiles: Iterable<TileData>,
  crucibleCenter: { x: number; z: number } = { x: 0, z: 0 }
): PlayerState[] {
  const shieldForTeam = (team: TeamId): number => {
    let best = 0;
    for (const { def } of getTeamOwnedEchoDefs(tiles, team)) {
      best = Math.max(best, def.capabilities.crucibleShieldHp ?? 0);
    }
    return best;
  };
  const crimsonShield = shieldForTeam('crimson');
  const cobaltShield = shieldForTeam('cobalt');
  if (crimsonShield <= 0 && cobaltShield <= 0) return [];

  const shielded: PlayerState[] = [];
  for (const p of players) {
    if (p.respawnTimer > 0 || p.extracted || p.isPlacingTile) continue;
    const shieldAmt = p.team === 'crimson' ? crimsonShield : cobaltShield;
    if (shieldAmt <= 0) continue;
    const dist = Math.hypot(p.x - crucibleCenter.x, p.z - crucibleCenter.z);
    if (dist <= WORLD_ECHO_CONFIG.warForgeCrucibleRadius) {
      const nextShield = Math.max(p.shieldHp ?? 0, shieldAmt);
      p.shieldHp = nextShield;
      p.shieldMaxHp = Math.max(p.shieldMaxHp ?? 0, nextShield);
      p.shieldTimer = Math.max(p.shieldTimer ?? 0, WORLD_ECHO_CONFIG.warForgeShieldDurationSec);
      shielded.push(p);
    }
  }
  return shielded;
}

/**
 * Creates a fog-edge "Ace Rumor" poker tell when either team places one of the 4 Named Aces.
 */
export function createAceRumorPing(
  id: string,
  tile: Pick<TileData, 'name' | 'lateGameDynamic' | 'gridX' | 'gridZ'>,
  placedByTeam: TeamId,
  nowSec: number
): AceRumorPing | null {
  if (!isWorldEchoId(tile.lateGameDynamic)) return null;
  const meta = WORLD_ECHOES[tile.lateGameDynamic];
  return {
    id,
    aceId: tile.lateGameDynamic,
    cardName: tile.name || meta.name,
    placedByTeam,
    gridX: tile.gridX,
    gridZ: tile.gridZ,
    accentColor: meta.accentColor,
    createdAtSec: Number(nowSec.toFixed(1)),
    expiresAtSec: Number((nowSec + WORLD_ECHO_CONFIG.aceRumorDurationSec).toFixed(1)),
  };
}

export function calcCrucibleDistanceWorld(x: number, z: number): number {
  return Math.hypot(x / TILE_WORLD_SIZE, z / TILE_WORLD_SIZE);
}

/**
 * Counts how many Named Ace World Echo tiles are placed, uncollapsed, and claimed by either team.
 * Used by Early Crucible Ignition (>= 3 of 4 Named Aces claimed).
 */
export function countClaimedAces(tiles: Iterable<TileData>): number {
  let count = 0;
  for (const tile of tiles) {
    if (
      tile.owner !== 'neutral' &&
      tile.collapseState !== 'collapsed' &&
      isWorldEchoId(tile.lateGameDynamic)
    ) {
      count += 1;
    }
  }
  return count;
}
