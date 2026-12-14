import {
  AiPlacementDecision,
  CardinalDir,
  EnemyState,
  MAX_MAP_TILES,
  OpenExitSlot,
  PlayableBiome,
  SpineGateState,
  TILE_WORLD_SIZE,
  TeamId,
  TileCardDefinition,
  TileData,
  TileEnvyLandmark,
  oppositeDir,
  rotateExits,
} from '../../../shared/protocol.js';
import { DeckSessionManager } from '../DeckSessionManager.js';
import { ReplayabilityPlacer } from '../ReplayabilityPlacer.js';
import { BuiltTileBundle, TileGenerator, compileTopologyForTile } from '../TileGenerator.js';
import {
  MapGridAndSpineBuilder,
  SPINE_COORDS,
  getDiagonalHemisphere,
  isReservedSpineCoord,
  isSpineLandmarkTile,
  isValidDiagonalSocket,
} from './MapGridAndSpineBuilder.js';

const DIR_OFFSETS: Record<CardinalDir, [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

function classifySlot(
  gx: number,
  gz: number,
  chainedFrom?: string
): { label: string; flankTag: string } {
  if (gx === SPINE_COORDS.NE_WING_SEAM.gridX && gz === SPINE_COORDS.NE_WING_SEAM.gridZ) {
    return { label: `Top Wing Seam (1, -1)`, flankTag: 'Top Wing Seam' };
  }
  if (gx === SPINE_COORDS.SW_WING_SEAM.gridX && gz === SPINE_COORDS.SW_WING_SEAM.gridZ) {
    return { label: `Bottom Wing Seam (-1, 1)`, flankTag: 'Bottom Wing Seam' };
  }
  if ((gx === 0 && gz === -1) || (gx === -1 && gz === 0)) {
    return { label: `Crimson Crucible Rim (${gx}, ${gz})`, flankTag: 'Crucible Rim' };
  }
  if ((gx === 1 && gz === 0) || (gx === 0 && gz === 1)) {
    return { label: `Cobalt Crucible Rim (${gx}, ${gz})`, flankTag: 'Crucible Rim' };
  }

  const hemi = getDiagonalHemisphere(gx, gz);
  const halfLabel =
    hemi === 'crimson' ? 'Crimson NW' : hemi === 'cobalt' ? 'Cobalt SE' : 'Midline Seam';

  if (chainedFrom) {
    return {
      label: `${halfLabel} (${gx}, ${gz})`,
      flankTag: `Chained off ${chainedFrom}`,
    };
  }
  return {
    label: `${halfLabel} (${gx}, ${gz})`,
    flankTag: halfLabel,
  };
}

/**
 * Counts how many emergency bridge slots (0..2) must stay reserved inside MAX_MAP_TILES (17)
 * prior to the Act 2 Mist Lift (4:30) so neither team can ever starve (0,0) Crucible connectivity.
 */
export function countReservedMistLiftSlots(
  tiles: Map<string, TileData>,
  gates: SpineGateState
): number {
  if (gates.drawbridgeLowered) return 0;
  const crimsonTouchesCrucible = tiles.has('0,-1') || tiles.has('-1,0');
  const cobaltTouchesCrucible = tiles.has('1,0') || tiles.has('0,1');
  let reserved = 0;
  if (!crimsonTouchesCrucible) reserved += 1;
  if (!cobaltTouchesCrucible) reserved += 1;
  return reserved;
}

/**
 * Module 3: TileDeckAndPlacementSystem
 * Orchestrates the 18-card match shoe lifecycle on the 19-socket diagonal lattice (`|x - z| <= 2`),
 * enforcing the 17-tile placed cap (leaving 2 permanent unbuilt chasms), Act 1 diagonal side-locking
 * (`x + z <= -1` Crimson vs `x + z >= +1` Cobalt), anti-soft-lock dead-end guards, and the 4:30
 * Mist Lift multi-seam / Crucible connectivity guarantee.
 */
export class TileDeckAndPlacementSystem {
  public readonly deckManager = new DeckSessionManager();
  public readonly aiPlacer = new ReplayabilityPlacer();

  /**
   * Computes legal placement slots on the 19-socket diagonal lattice given placed tiles,
   * spine gates, and optional active picker team.
   */
  public computeValidOpenExits(
    tiles: Map<string, TileData>,
    gates: SpineGateState,
    teamForAct1Lock?: TeamId | null
  ): OpenExitSlot[] {
    const reserved = countReservedMistLiftSlots(tiles, gates);
    const effectiveCap = Math.max(0, MAX_MAP_TILES - reserved);
    if (tiles.size >= effectiveCap) {
      // Allow placing directly onto a missing Crucible Rim slot even when sitting at (17 - reserved)!
      if (gates.drawbridgeLowered || tiles.size >= MAX_MAP_TILES) return [];
    }

    const onlyCrucibleRimAllowed = !gates.drawbridgeLowered && tiles.size >= effectiveCap;
    const slotsMap = new Map<string, OpenExitSlot>();

    for (const tile of tiles.values()) {
      if (!MapGridAndSpineBuilder.isSpineTilePassable(tile, gates)) continue;

      for (const dir of tile.exits) {
        const [dx, dz] = DIR_OFFSETS[dir];
        const targetX = tile.gridX + dx;
        const targetZ = tile.gridZ + dz;
        const key = `${targetX},${targetZ}`;

        if (!isValidDiagonalSocket(targetX, targetZ)) continue;
        if (tiles.has(key)) continue;
        if (isReservedSpineCoord(targetX, targetZ)) continue;

        const sum = targetX + targetZ;
        // Act 1 Diagonal Side-Locking: Crimson stays in NW (x+z <= -1), Cobalt stays in SE (x+z >= +1)
        if (!gates.drawbridgeLowered) {
          if (sum === 0) continue; // Wing Seams (+1,-1) and (-1,+1) unlock at the 4:30 Mist Lift!
          if (teamForAct1Lock === 'crimson' && sum > -1) continue;
          if (teamForAct1Lock === 'cobalt' && sum < 1) continue;
          if (onlyCrucibleRimAllowed && Math.abs(sum) !== 1) continue;
        }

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
          }
        } else {
          const meta = classifySlot(targetX, targetZ, chainedName);
          slotsMap.set(key, {
            gridX: targetX,
            gridZ: targetZ,
            requiredExits: [reqExit],
            fromDir: dir,
            label: meta.label,
            flankTag: meta.flankTag,
            adjacentCount: 1,
            chainedFrom: chainedName,
          });
        }
      }
    }

    return Array.from(slotsMap.values()).sort(
      (a, b) =>
        Math.abs(a.gridX + a.gridZ) - Math.abs(b.gridX + b.gridZ) ||
        Math.abs(a.gridX) + Math.abs(a.gridZ) - (Math.abs(b.gridX) + Math.abs(b.gridZ)) ||
        a.gridX - b.gridX ||
        a.gridZ - b.gridZ
    );
  }

  /**
   * Returns true if placing `baseExits` at `(gridX, gridZ)` with `rotationSteps` would seal off
   * a team's very last open frontier exit before they have reached their Crucible Rim (`|x + z| === 1`).
   */
  public wouldSoftLockTeamNetwork(
    tiles: Map<string, TileData>,
    gates: SpineGateState,
    team: TeamId | null | undefined,
    gridX: number,
    gridZ: number,
    baseExits: CardinalDir[],
    rotationSteps: number,
    biome: PlayableBiome
  ): boolean {
    if (!team || gates.drawbridgeLowered) return false;
    const teamTouchesRim =
      team === 'crimson'
        ? tiles.has('0,-1') || tiles.has('-1,0') || Math.abs(gridX + gridZ) === 1
        : tiles.has('1,0') || tiles.has('0,1') || Math.abs(gridX + gridZ) === 1;
    if (teamTouchesRim) return false;

    // Simulate mounting the candidate tile and check if at least 1 valid open slot remains for `team`
    const simTiles = new Map(tiles);
    simTiles.set(`${gridX},${gridZ}`, {
      ...(Array.from(tiles.values())[0] as TileData),
      id: `sim_${gridX}_${gridZ}`,
      gridX,
      gridZ,
      biome,
      spineRole: 'none',
      exits: rotateExits(baseExits, rotationSteps),
    });
    const nextSlots = this.computeValidOpenExits(simTiles, gates, team);
    return nextSlots.length === 0;
  }

  /**
   * Executed at the 4:30 (Act 2) Mist Lift:
   * 1. Guarantees both Crimson and Cobalt have a reciprocal walkable path from their Fountain
   *    into Central Drawbridge Crucible (0,0) (placing at most 1 emergency rim tile within the 17-tile cap
   *    or opening a sealed rim doorway if needed).
   * 2. (Q2) Every unbuilt wing seam NE (+1,-1) / SW (-1,+1) that has a placed tile on BOTH diagonal
   *    sides gets a Mist Bridge while placed tiles < MAX_MAP_TILES (17). One-sided seams stay draftable.
   *    Pass `{ seamBridges: false }` for later calls (Act 3 ignition) that must only repair connectivity.
   */
  public ensureMistLiftConnectivity(
    tiles: Map<string, TileData>,
    options: { seamBridges?: boolean } = {}
  ): { addedBundles: BuiltTileBundle[]; openedTileIds: string[] } {
    const addedBundles: BuiltTileBundle[] = [];
    const openedTileIds: string[] = [];

    const db = tiles.get('0,0');
    if (db) {
      for (const d of ['N', 'E', 'S', 'W'] as CardinalDir[]) {
        if (!db.exits.includes(d)) db.exits.push(d);
      }
    }

    const hasPathFromFountainToCrucible = (team: TeamId): boolean => {
      const f = MapGridAndSpineBuilder.getTeamFountainGrid(team);
      const startKey = `${f.gridX},${f.gridZ}`;
      if (!tiles.has(startKey) || !tiles.has('0,0')) return false;
      const visited = new Set<string>([startKey]);
      const queue: string[] = [startKey];
      while (queue.length > 0) {
        const curKey = queue.shift()!;
        if (curKey === '0,0') return true;
        const cur = tiles.get(curKey);
        if (!cur) continue;
        for (const dir of cur.exits) {
          const [dx, dz] = DIR_OFFSETS[dir];
          const nk = `${cur.gridX + dx},${cur.gridZ + dz}`;
          if (visited.has(nk)) continue;
          const nb = tiles.get(nk);
          if (!nb) continue;
          if (!nb.exits.includes(oppositeDir(dir))) continue;
          visited.add(nk);
          queue.push(nk);
        }
      }
      return false;
    };

    const ensureOpenEdgeBetween = (a: TileData, b: TileData, dirFromAToB: CardinalDir): void => {
      const opp = oppositeDir(dirFromAToB);
      if (!a.exits.includes(dirFromAToB)) {
        a.exits.push(dirFromAToB);
        compileTopologyForTile(a);
        if (!openedTileIds.includes(a.id)) openedTileIds.push(a.id);
      }
      if (!b.exits.includes(opp)) {
        b.exits.push(opp);
        compileTopologyForTile(b);
        if (!openedTileIds.includes(b.id)) openedTileIds.push(b.id);
      }
    };

    const bridgeTeamToCrucible = (team: TeamId): void => {
      if (hasPathFromFountainToCrucible(team)) return;

      const rimCandidates: Array<{ gx: number; gz: number; dirToDb: CardinalDir }> =
        team === 'crimson'
          ? [
              { gx: 0, gz: -1, dirToDb: 'S' },
              { gx: -1, gz: 0, dirToDb: 'E' },
            ]
          : [
              { gx: 0, gz: 1, dirToDb: 'N' },
              { gx: 1, gz: 0, dirToDb: 'W' },
            ];

      // Case A: A rim tile already exists — open its doorway into (0,0) and link it back toward home!
      for (const rc of rimCandidates) {
        const existingRim = tiles.get(`${rc.gx},${rc.gz}`);
        if (existingRim && db) {
          ensureOpenEdgeBetween(existingRim, db, rc.dirToDb);
          for (const [dir, [dx, dz]] of Object.entries(DIR_OFFSETS) as [CardinalDir, [number, number]][]) {
            const nb = tiles.get(`${rc.gx + dx},${rc.gz + dz}`);
            if (nb && getDiagonalHemisphere(nb.gridX, nb.gridZ) === team) {
              ensureOpenEdgeBetween(existingRim, nb, dir);
            }
          }
          if (hasPathFromFountainToCrucible(team)) return;
        }
      }

      // Case B: Place an auto-bridge tile onto an empty rim socket (guaranteed <= MAX_MAP_TILES by reservation)
      for (const rc of rimCandidates) {
        const rimKey = `${rc.gx},${rc.gz}`;
        if (tiles.has(rimKey)) continue;
        if (tiles.size >= MAX_MAP_TILES) break;

        // Ensure an adjacent mid-ring tile (-1,-1) / (0,-2) / (-2,0) exists or connect through (-1,-1)/(+1,+1)
        const midCoord = team === 'crimson' ? { gx: -1, gz: -1 } : { gx: 1, gz: 1 };
        const midKey = `${midCoord.gx},${midCoord.gz}`;
        if (
          !tiles.has(midKey) &&
          !tiles.has(`${rc.gx + (team === 'crimson' ? 0 : 0)},${rc.gz + (team === 'crimson' ? -1 : 1)}`) &&
          tiles.size + 1 < MAX_MAP_TILES
        ) {
          const midCard = this.deckManager.drawTopCard();
          if (midCard) {
            const mb = TileGenerator.buildTileFromCard(
              midCard,
              midCoord.gx,
              midCoord.gz,
              0,
              'Mist Bridge',
              { forceOpenExits: ['N', 'E', 'S', 'W'] }
            );
            mb.tile.teamHalf = team;
            mb.tile.placedByTeam = team;
            tiles.set(midKey, mb.tile);
            addedBundles.push(mb);
            for (const [dir, [dx, dz]] of Object.entries(DIR_OFFSETS) as [CardinalDir, [number, number]][]) {
              const nb = tiles.get(`${midCoord.gx + dx},${midCoord.gz + dz}`);
              if (nb && getDiagonalHemisphere(nb.gridX, nb.gridZ) === team) {
                ensureOpenEdgeBetween(mb.tile, nb, dir);
              }
            }
          }
        }

        const card = this.deckManager.drawTopCard();
        if (!card) break;
        const bundle = TileGenerator.buildTileFromCard(card, rc.gx, rc.gz, 0, 'Mist Bridge', {
          forceOpenExits: ['N', 'E', 'S', 'W'],
        });
        bundle.tile.teamHalf = team;
        bundle.tile.placedByTeam = team;
        tiles.set(rimKey, bundle.tile);
        addedBundles.push(bundle);
        if (db) ensureOpenEdgeBetween(bundle.tile, db, rc.dirToDb);
        for (const [dir, [dx, dz]] of Object.entries(DIR_OFFSETS) as [CardinalDir, [number, number]][]) {
          const nb = tiles.get(`${rc.gx + dx},${rc.gz + dz}`);
          if (nb && getDiagonalHemisphere(nb.gridX, nb.gridZ) === team) {
            ensureOpenEdgeBetween(bundle.tile, nb, dir);
          }
        }
        if (hasPathFromFountainToCrucible(team)) return;
      }
    };

    bridgeTeamToCrucible('crimson');
    bridgeTeamToCrucible('cobalt');

    // Step B (Q2): bridge every unbuilt wing seam bordered by a placed tile on BOTH diagonal sides,
    // while the 17-tile cap has room. One-sided seams stay open for drafting.
    const wingSeams: Array<{
      gx: number;
      gz: number;
      crimsonAdj: [number, number, CardinalDir];
      cobaltAdj: [number, number, CardinalDir];
    }> = [
      { gx: 1, gz: -1, crimsonAdj: [0, -1, 'W'], cobaltAdj: [1, 0, 'S'] },
      { gx: -1, gz: 1, crimsonAdj: [-1, 0, 'N'], cobaltAdj: [0, 1, 'E'] },
    ];

    if (options.seamBridges !== false) {
      for (const w of wingSeams) {
        if (tiles.size >= MAX_MAP_TILES) break;
        if (tiles.has(`${w.gx},${w.gz}`)) continue;
        const cTile = tiles.get(`${w.crimsonAdj[0]},${w.crimsonAdj[1]}`);
        const bTile = tiles.get(`${w.cobaltAdj[0]},${w.cobaltAdj[1]}`);
        if (!cTile || !bTile) continue;
        const card = this.deckManager.drawTopCard();
        if (!card) break;
        const bundle = TileGenerator.buildTileFromCard(card, w.gx, w.gz, 0, 'Mist Bridge', {
          forceOpenExits: [w.crimsonAdj[2], w.cobaltAdj[2]],
        });
        bundle.tile.teamHalf = 'spine';
        bundle.tile.placedByTeam = null;
        tiles.set(`${w.gx},${w.gz}`, bundle.tile);
        addedBundles.push(bundle);
        ensureOpenEdgeBetween(bundle.tile, cTile, w.crimsonAdj[2]);
        ensureOpenEdgeBetween(bundle.tile, bTile, w.cobaltAdj[2]);
      }
    }

    return { addedBundles, openedTileIds };
  }

  public chooseAiWildcardPlacement(
    card: TileCardDefinition,
    tiles: Map<string, TileData>,
    openSlots: OpenExitSlot[],
    seed: number,
    teamBias?: { homeGridX: number; homeGridZ: number },
    canPlaceCallback?: (slot: OpenExitSlot, rotation: number) => boolean
  ): AiPlacementDecision | null {
    return this.aiPlacer.chooseBestPlacement(card, tiles, openSlots, seed, teamBias, canPlaceCallback);
  }

  /**
   * Act 2+ "Tile Envy" Minimap Intel:
   * Reveals high-value landmarks (rare shrines, high-tier chests, minibosses) on placed tiles
   * once the Mist lifts at 4:30 without leaking raw hero coordinates.
   */
  public computeTileEnvyIntel(
    tiles: Iterable<TileData>,
    shrines: Iterable<{ tileId: string; name: string; isHazard: boolean }>,
    enemies: Iterable<EnemyState>,
    gates: SpineGateState,
    activeWaystoneTileId: string | null
  ): TileEnvyLandmark[] {
    if (!gates.drawbridgeLowered) return [];

    const intel: TileEnvyLandmark[] = [];
    const tileList = Array.from(tiles);
    const tileById = new Map<string, TileData>();
    const shrineByTile = new Map<string, { tileId: string; name: string; isHazard: boolean }>();

    for (const t of tileList) tileById.set(t.id, t);
    for (const s of shrines) shrineByTile.set(s.tileId, s);

    for (const tile of tileList) {
      if (isSpineLandmarkTile(tile)) continue;
      if (tile.spineRole === 'buffer') continue;

      const hemi = getDiagonalHemisphere(tile.gridX, tile.gridZ);
      const owningTeam: TeamId | null =
        tile.owner !== 'neutral'
          ? tile.owner
          : tile.placedByTeam || (hemi === 'crimson' ? 'crimson' : hemi === 'cobalt' ? 'cobalt' : null);

      if (!owningTeam) continue;

      if (tile.id === activeWaystoneTileId && !tile.chestOpened) {
        intel.push({
          tileId: tile.id,
          gridX: tile.gridX,
          gridZ: tile.gridZ,
          team: owningTeam,
          kind: 'high_tier_chest',
          label: `Waystone Chest (${tile.name})`,
        });
        continue;
      }

      const sh = shrineByTile.get(tile.id);
      if (sh && !sh.isHazard) {
        intel.push({
          tileId: tile.id,
          gridX: tile.gridX,
          gridZ: tile.gridZ,
          team: owningTeam,
          kind: 'rare_shrine',
          label: `${sh.name} (${tile.name})`,
        });
        continue;
      }

      if (tile.tier === 'landmark' && (tile.crownCacheAvailable || tile.lateGameDynamic !== 'none')) {
        intel.push({
          tileId: tile.id,
          gridX: tile.gridX,
          gridZ: tile.gridZ,
          team: owningTeam,
          kind: 'rare_shrine',
          label: `${tile.name} (${tile.lateGameLabel})`,
        });
      }
    }

    for (const en of enemies) {
      if (!en.isBoss) continue;
      const gx = Math.round(en.x / TILE_WORLD_SIZE);
      const gz = Math.round(en.z / TILE_WORLD_SIZE);
      const bossTile =
        tileById.get(`tile_${gx}_${gz}`) ||
        Array.from(tileById.values()).find((t) => t.gridX === gx && t.gridZ === gz);
      const hemi = getDiagonalHemisphere(gx, gz);
      const bossTeam: TeamId =
        bossTile?.owner && bossTile.owner !== 'neutral'
          ? bossTile.owner
          : hemi === 'crimson'
            ? 'crimson'
            : 'cobalt';
      intel.push({
        tileId: bossTile ? bossTile.id : `boss_${gx}_${gz}`,
        gridX: gx,
        gridZ: gz,
        team: bossTeam,
        kind: 'miniboss',
        label: en.name,
      });
    }

    return intel;
  }
}
