import {
  TEAM_FOUNTAIN_GRID,
  getTeamFountainGrid as sharedGetTeamFountainGrid,
  getTeamFountainWorldPos as sharedGetTeamFountainWorldPos,
} from '../../../shared/balance/world.js';
import {
  CardinalDir,
  DeckThemeId,
  ObstacleData,
  SpineGateState,
  TeamId,
  TILE_WORLD_SIZE,
  TileData,
  oppositeDir,
  rotateExits,
} from '../../../shared/protocol.js';
import { createSeededRng, getDeckCards } from '../../../shared/themedDecks.js';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures.js';
import { BuiltTileBundle, TileGenerator } from '../TileGenerator.js';

export const SPINE_COORDS = {
  RED_FOUNTAIN: TEAM_FOUNTAIN_GRID.crimson,
  RED_BUFFER: { gridX: -1, gridZ: -2 },
  DRAWBRIDGE: { gridX: 0, gridZ: 0 },
  NE_WING_SEAM: { gridX: 1, gridZ: -1 },
  SW_WING_SEAM: { gridX: -1, gridZ: 1 },
  BLUE_BUFFER: { gridX: 1, gridZ: 2 },
  BLUE_FOUNTAIN: TEAM_FOUNTAIN_GRID.cobalt,
} as const;

/**
 * Only the 3 Core Anchors (-2,-2 Crimson Fountain, 0,0 Central Drawbridge Crucible, +2,+2 Cobalt Fountain)
 * are permanently reserved. The NE (+1,-1) and SW (-1,+1) Wing Seams are open player-buildable sockets!
 */
const SPINE_RESERVED_KEYS = new Set<string>(['-2,-2', '0,0', '2,2']);

/**
 * Compact 19-Socket Symmetric Diagonal Hex-Diamond:
 *   x, z in [-2..+2] with |x - z| <= 2
 * Trims the 6 dead anti-diagonal corner pockets so 2v2 contact stays hot across 3 real lanes.
 */
export function isValidDiagonalSocket(gridX: number, gridZ: number): boolean {
  if (!Number.isInteger(gridX) || !Number.isInteger(gridZ)) return false;
  return Math.abs(gridX) <= 2 && Math.abs(gridZ) <= 2 && Math.abs(gridX - gridZ) <= 2;
}

export const ALL_DIAGONAL_SOCKETS: ReadonlyArray<{ gridX: number; gridZ: number }> = (() => {
  const list: Array<{ gridX: number; gridZ: number }> = [];
  for (let gz = -2; gz <= 2; gz++) {
    for (let gx = -2; gx <= 2; gx++) {
      if (isValidDiagonalSocket(gx, gz)) {
        list.push({ gridX: gx, gridZ: gz });
      }
    }
  }
  return list;
})();

export function getDiagonalHemisphere(gridX: number, gridZ: number): 'crimson' | 'cobalt' | 'spine' {
  const s = gridX + gridZ;
  if (s < 0) return 'crimson';
  if (s > 0) return 'cobalt';
  return 'spine';
}

export const getSocketHemisphere = getDiagonalHemisphere;

export function isReservedSpineCoord(gridX: number, gridZ: number): boolean {
  return SPINE_RESERVED_KEYS.has(`${gridX},${gridZ}`);
}

export function isSpineLandmarkTile(tile: TileData): boolean {
  return (
    tile.biome === 'fountain' ||
    tile.biome === 'drawbridge' ||
    tile.spineRole === 'red_fountain' ||
    tile.spineRole === 'blue_fountain' ||
    tile.spineRole === 'drawbridge'
  );
}

/**
 * Module 2: MapGridAndSpineBuilder
 * Builds the Compact 19-Socket Symmetric Diagonal Lattice (`|x - z| <= 2`, 17-tile placed cap):
 *
 *   z = -2:  [RF -2,-2] — [RB -1,-2] — [  0,-2  ]
 *   z = -1:  [ -2,-1  ] — [ -1,-1  ] — [  0,-1  ] — [NW +1,-1]
 *   z =  0:  [ -2, 0  ] — [ -1, 0  ] — [DB  0,0 ] — [ +1, 0  ] — [ +2, 0  ]
 *   z = +1:               [SW -1,+1] — [  0,+1  ] — [ +1,+1  ] — [ +2,+1  ]
 *   z = +2:                            [  0,+2  ] — [BB +1,+2] — [BF +2,+2]
 *
 *   - (0, 0) is the Central Drawbridge Crucible: Mist-sealed in Act 1, drops at 4:30 (Act 2),
 *     and hosts the Unified Act 3 World Boss + Sky-Zeppelin Crucible at 12:00!
 */
export class MapGridAndSpineBuilder {
  public static getTeamFountainGrid(team: TeamId): { gridX: number; gridZ: number } {
    return sharedGetTeamFountainGrid(team);
  }

  public static getTeamFountainWorldPos(team: TeamId): { x: number; z: number } {
    return sharedGetTeamFountainWorldPos(team);
  }

  public static getTeamSpawnPoint(team: TeamId, slotIndex: number): { x: number; z: number } {
    const base = this.getTeamFountainWorldPos(team);
    const localIdx = Math.max(0, slotIndex % 2);
    // Symmetric offsets around each fountain tile center (±2 tiles from the origin) clear of the central 3.45u fountain basin
    const dx =
      team === 'crimson'
        ? localIdx === 0
          ? 6.4
          : -5.4
        : localIdx === 0
          ? -6.4
          : 5.4;
    const dz =
      team === 'crimson'
        ? localIdx === 0
          ? -5.4
          : 6.4
        : localIdx === 0
          ? 5.4
          : -6.4;
    return { x: Number((base.x + dx).toFixed(2)), z: Number((base.z + dz).toFixed(2)) };
  }

  public static isSpineTilePassable(tile: TileData, gates: SpineGateState): boolean {
    if (tile.biome === 'drawbridge' || tile.spineRole === 'drawbridge') {
      return gates.drawbridgeLowered;
    }
    return true;
  }

  public static isEdgePassable(
    fromTile: TileData,
    toTile: TileData,
    dir: CardinalDir,
    gates: SpineGateState
  ): boolean {
    if (!this.isSpineTilePassable(fromTile, gates)) return false;
    if (!this.isSpineTilePassable(toTile, gates)) return false;
    const opp = oppositeDir(dir);
    return fromTile.exits.includes(dir) && toTile.exits.includes(opp);
  }

  public static buildCoreSpineAndFountains(
    deckThemeId: DeckThemeId,
    seed?: number
  ): {
    tiles: TileData[];
    starterBundles: BuiltTileBundle[];
  } {
    const redFountain = TileGenerator.buildTeamFountainTile(
      'crimson',
      SPINE_COORDS.RED_FOUNTAIN.gridX,
      SPINE_COORDS.RED_FOUNTAIN.gridZ
    );
    const blueFountain = TileGenerator.buildTeamFountainTile(
      'cobalt',
      SPINE_COORDS.BLUE_FOUNTAIN.gridX,
      SPINE_COORDS.BLUE_FOUNTAIN.gridZ
    );

    const cards = getDeckCards(deckThemeId);
    const starterPool = cards.filter(
      (c) =>
        c.tier === 'frontier' &&
        c.baseExits.length >= 3 &&
        (!c.forceDangerTier || c.forceDangerTier === 1) &&
        c.spawnerCount <= 2
    );
    if (starterPool.length === 0) {
      // No silent substitution: a deck without a safe Tier I frontier starter card is a content bug.
      throw new Error(`[DECK_STARTER_MISSING] ${deckThemeId} has no frontier card with 3+ exits`);
    }

    let redCard = starterPool[0];
    let blueCard = starterPool[1] ?? redCard;
    let redRot = 0;
    let blueRot = 2;

    if (seed !== undefined) {
      const rng = createSeededRng(seed);
      const starterCard = starterPool[Math.floor(rng() * starterPool.length)];
      redCard = starterCard;
      blueCard = starterCard;
      const validRedRots = ([0, 1, 2, 3] as const).filter((r) => {
        const exits = rotateExits(starterCard.baseExits, r);
        return exits.includes('W') && exits.includes('E') && exits.includes('S');
      });
      redRot =
        validRedRots.length > 0 ? validRedRots[Math.floor(rng() * validRedRots.length)] : 0;
      blueRot = (redRot + 2) % 4;
    }

    const redBuffer = TileGenerator.buildTileFromCard(
      redCard,
      SPINE_COORDS.RED_BUFFER.gridX,
      SPINE_COORDS.RED_BUFFER.gridZ,
      redRot,
      'System',
      {
        isStartingCross: true,
        forceOpenExits: ['W', 'E', 'S'],
      }
    );
    redBuffer.tile.name = `Crimson ${redCard.name}`;
    redBuffer.tile.spineRole = 'buffer';
    redBuffer.tile.teamHalf = 'crimson';
    redBuffer.tile.placedByTeam = 'crimson';
    redBuffer.tile.owner = 'crimson';
    redBuffer.tile.strategicTag = `Crimson NW Starter • ${redCard.strategicTag}`;

    const blueBuffer = TileGenerator.buildTileFromCard(
      blueCard,
      SPINE_COORDS.BLUE_BUFFER.gridX,
      SPINE_COORDS.BLUE_BUFFER.gridZ,
      blueRot,
      'System',
      {
        isStartingCross: true,
        forceOpenExits: ['E', 'W', 'N'],
      }
    );
    blueBuffer.tile.name = `Cobalt ${blueCard.name}`;
    blueBuffer.tile.spineRole = 'buffer';
    blueBuffer.tile.teamHalf = 'cobalt';
    blueBuffer.tile.placedByTeam = 'cobalt';
    blueBuffer.tile.owner = 'cobalt';
    blueBuffer.tile.strategicTag = `Cobalt SE Starter • ${blueCard.strategicTag}`;

    const drawbridge = this.buildDrawbridgeTile(
      SPINE_COORDS.DRAWBRIDGE.gridX,
      SPINE_COORDS.DRAWBRIDGE.gridZ
    );

    return {
      tiles: [redFountain, blueFountain, drawbridge],
      starterBundles: [redBuffer, blueBuffer],
    };
  }

  private static buildDrawbridgeTile(gridX: number, gridZ: number): TileData {
    // 4 Corner Crucible Pylons + 4 Zeppelin Cargo Crate Stacks leaving a wide central Boss & Boarding Arena + 4 cardinal spans
    const crateR = TILE_FEATURE_CONFIG.crateStackRadius;
    const obstacles: ObstacleData[] = [
      { id: 'db_pylon_nw', x: -13.2, z: -13.2, radius: 2.2, kind: 'pillar', scale: 1.4 },
      { id: 'db_pylon_ne', x: 13.2, z: -13.2, radius: 2.2, kind: 'pillar', scale: 1.4 },
      { id: 'db_pylon_sw', x: -13.2, z: 13.2, radius: 2.2, kind: 'pillar', scale: 1.4 },
      { id: 'db_pylon_se', x: 13.2, z: 13.2, radius: 2.2, kind: 'pillar', scale: 1.4 },
      { id: 'db_crates_nw', x: -8.2, z: -8.2, radius: crateR, kind: 'crate_stack', scale: 1.0 },
      { id: 'db_crates_ne', x: 8.2, z: -8.2, radius: crateR, kind: 'crate_stack', scale: 1.0 },
      { id: 'db_crates_sw', x: -8.2, z: 8.2, radius: crateR, kind: 'crate_stack', scale: 1.0 },
      { id: 'db_crates_se', x: 8.2, z: 8.2, radius: crateR, kind: 'crate_stack', scale: 1.0 },
    ];
    return {
      id: `tile_${gridX}_${gridZ}`,
      cardId: 'spine_drawbridge',
      cardNumber: 0,
      gridX,
      gridZ,
      biome: 'drawbridge',
      name: 'The Iron Span Crucible',
      tier: 'landmark',
      midGameDynamic: 'none',
      midGameLabel: 'Mist Lifts & Span Drops at 4:30',
      lateGameDynamic: 'none',
      lateGameLabel: 'Act 3 Grommak & Zeppelin Crucible',
      strategicTag: 'Central Crucible (Opens 4:30 • World Boss & Zeppelin at 12:00)',
      lore: 'Four ancient iron spans converge over the central chasm. At 4:30 the Mist parts; at 12:00 the World Boss and the Sky-Zeppelin turn the Crucible into a sudden-death throne.',
      sightlines: 'Wide 4-way central Crucible arena fed by player-forged NW and SE approaches.',
      mobDensity: 'Central Crucible',
      exits: ['N', 'E', 'S', 'W'],
      edgeFeatures: {
        N: 'ruined_colonnade',
        E: 'ruined_colonnade',
        S: 'ruined_colonnade',
        W: 'ruined_colonnade',
      },
      rotation: 0,
      obstacles,
      chestId: null,
      chestX: 0,
      chestZ: 0,
      chestOpened: true,
      chestActive: false,
      chestLocked: false,
      chestGuardsRemaining: 0,
      chestChannelProgress: 0,
      chestChannelPlayerId: null,
      corrupted: false,
      fogState: 'none',
      fogAnchorSpawnerIds: [],
      isStartingCross: true,
      discoveredBy: null,
      placedAt: Date.now(),
      owner: 'neutral',
      bannerHp: 0,
      bannerMaxHp: 0,
      turretCooldown: 0,
      bannerX: 0,
      bannerZ: 0,
      collapseState: 'safe',
      spineRole: 'drawbridge',
      teamHalf: 'spine',
      placedByTeam: null,
    };
  }
}
