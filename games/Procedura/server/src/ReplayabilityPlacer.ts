import {
  AiPlacementBreakdown,
  AiPlacementDecision,
  BiomeType,
  CardinalDir,
  OpenExitSlot,
  TileCardDefinition,
  TileData,
  cardCanAttachToSlot,
  countSlotConnections,
  oppositeDir,
  rotateExits,
} from '../../shared/protocol.js';
import { createSeededRng } from '../../shared/themedDecks.js';
import { isValidDiagonalSocket } from './game/MapGridAndSpineBuilder.js';

export interface HistoricalPlacement {
  gridX: number;
  gridZ: number;
  biome: BiomeType;
  rotation: number;
  isAiFifth: boolean;
}

const OFFSETS: Record<CardinalDir, [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

/**
 * Evaluates every legal `(slot, rotation)` for the AI's 5th opening card (or timeout fallback)
 * using a structured replayability heuristic rather than unguided noise:
 *   - Pathing loop creation & flank bridging (NE/SW/NW/SE & chained shortcuts)
 *   - Centroid balance & quadrant spacing around the Central Fountain
 *   - Resource / mob-density / biome-contrast distribution
 *   - Cross-match novelty against a rolling history of recent matches
 *   - Outward frontier openness so the map never dead-ends early
 */
export class ReplayabilityPlacer {
  private recentMatches: HistoricalPlacement[][] = [];
  private readonly maxHistoryMatches = 6;

  public recordMatchOpening(tiles: Iterable<TileData>): void {
    const entries: HistoricalPlacement[] = [];
    for (const t of tiles) {
      if (t.isStartingCross || (t.gridX === 0 && t.gridZ === 0)) continue;
      entries.push({
        gridX: t.gridX,
        gridZ: t.gridZ,
        biome: t.biome,
        rotation: t.rotation,
        isAiFifth: Boolean(t.isAiFifth),
      });
    }
    if (entries.length === 0) return;
    this.recentMatches.unshift(entries);
    if (this.recentMatches.length > this.maxHistoryMatches) {
      this.recentMatches.pop();
    }
  }

  public getHistoryCount(): number {
    return this.recentMatches.length;
  }

  public chooseBestPlacement(
    card: TileCardDefinition,
    existingTiles: Map<string, TileData>,
    openSlots: OpenExitSlot[],
    seed: number,
    teamBias?: { homeGridX: number; homeGridZ: number },
    canPlaceCallback?: (slot: OpenExitSlot, rotation: number) => boolean
  ): AiPlacementDecision | null {
    if (openSlots.length === 0) return null;

    const rng = createSeededRng((seed ^ (card.cardNumber * 2654435761)) >>> 0);
    const tileArray = Array.from(existingTiles.values());

    // Compute current center of mass and quadrant counts of placed non-fountain tiles
    let sumX = 0;
    let sumZ = 0;
    let nonCenterCount = 0;
    const quadrantCounts = { ne: 0, nw: 0, se: 0, sw: 0 };
    const highRiskCoords: [number, number][] = [];
    const richEconomyCoords: [number, number][] = [];

    for (const t of tileArray) {
      if (t.gridX === 0 && t.gridZ === 0) continue;
      sumX += t.gridX;
      sumZ += t.gridZ;
      nonCenterCount++;

      if (t.gridX > 0 && t.gridZ < 0) quadrantCounts.ne++;
      else if (t.gridX < 0 && t.gridZ < 0) quadrantCounts.nw++;
      else if (t.gridX > 0 && t.gridZ > 0) quadrantCounts.se++;
      else if (t.gridX < 0 && t.gridZ > 0) quadrantCounts.sw++;

      if (t.mobDensity === 'High' || t.mobDensity === 'Extreme') {
        highRiskCoords.push([t.gridX, t.gridZ]);
      }
      if (t.biome === 'ruined_market' || t.biome === 'whispering_forest') {
        richEconomyCoords.push([t.gridX, t.gridZ]);
      }
    }

    const avgX = nonCenterCount > 0 ? sumX / nonCenterCount : 0;
    const avgZ = nonCenterCount > 0 ? sumZ / nonCenterCount : 0;
    const isCardHighRisk = card.mobDensity === 'High' || card.mobDensity === 'Extreme';
    const isCardEconomy = card.bonusGoldCache >= 48 || card.biome === 'ruined_market';
    const isAceLandmark = card.pokerRole === 'ace_landmark' || Boolean(card.lateGameDynamic);

    let bestDecision: AiPlacementDecision | null = null;
    let bestTieBreaker = -Infinity;

    for (const slot of openSlots) {
      for (let rotation = 0; rotation < 4; rotation++) {
        if (!cardCanAttachToSlot(card.baseExits, rotation, slot)) continue;
        if (canPlaceCallback && !canPlaceCallback(slot, rotation)) continue;

        const rotatedExits = rotateExits(card.baseExits, rotation);

        // 1. PATHING LOOP & CONNECTIVITY SCORE (0..32)
        const connections = countSlotConnections(card.baseExits, rotation, slot);
        let loopScore = connections * 9.5;
        if (connections >= 2) {
          // Strong reward for stitching two arms / flanks into a circular loop for extraction!
          loopScore += 10.0;
        }
        if (connections >= 3) {
          loopScore += 4.0;
        }
        // Check penalty for sealed dead faces pointing at open neighbor exits
        let mismatchedOpenSides = 0;
        for (const reqDir of slot.requiredExits) {
          if (!rotatedExits.includes(reqDir)) mismatchedOpenSides++;
        }
        loopScore -= mismatchedOpenSides * 4.5;
        loopScore = Math.max(0, Number(loopScore.toFixed(1)));

        // 2. SPATIAL BALANCE & SPACING SCORE (0..24)
        const distFromCenter = Math.hypot(slot.gridX, slot.gridZ);
        // Ideal frontier ring around the 5-tile cross is distance 1.4..2.6
        const ringFit = Math.max(0, 12 - Math.abs(distFromCenter - 1.95) * 6.0);

        // Reward pulling map centroid back toward (0,0) so map stays balanced
        const newAvgX = (sumX + slot.gridX) / (nonCenterCount + 1);
        const newAvgZ = (sumZ + slot.gridZ) / (nonCenterCount + 1);
        const oldOffset = Math.hypot(avgX, avgZ);
        const newOffset = Math.hypot(newAvgX, newAvgZ);
        const balanceDelta = (oldOffset - newOffset) * 14.0;

        // Reward filling an under-represented diagonal quadrant (NE, SW, NW, SE)
        let quadrantBonus = 0;
        if (slot.gridX > 0 && slot.gridZ < 0 && quadrantCounts.ne === 0) quadrantBonus = 6.5;
        else if (slot.gridX < 0 && slot.gridZ > 0 && quadrantCounts.sw === 0) quadrantBonus = 6.5;
        else if (slot.gridX < 0 && slot.gridZ < 0 && quadrantCounts.nw === 0) quadrantBonus = 5.5;
        else if (slot.gridX > 0 && slot.gridZ > 0 && quadrantCounts.se === 0) quadrantBonus = 5.5;

        const spacingScore = Math.max(
          0,
          Number((ringFit + Math.max(-4, balanceDelta) + quadrantBonus).toFixed(1))
        );

        // 3. OBJECTIVE, BIOME & RESOURCE DISTRIBUTION SCORE (0..22)
        let resourceScore = 6.0;
        let adjacentSameBiome = 0;
        let adjacentDiffBiome = 0;
        let adjacentShrine = 0;
        for (const dir of ['N', 'E', 'S', 'W'] as CardinalDir[]) {
          const [dx, dz] = OFFSETS[dir];
          const nb = existingTiles.get(`${slot.gridX + dx},${slot.gridZ + dz}`);
          if (!nb) continue;
          if (nb.biome === card.biome) adjacentSameBiome++;
          else if (nb.biome !== 'fountain') adjacentDiffBiome++;
          if (nb.strategicTag.includes('Spring') || nb.strategicTag.includes('Drum')) {
            adjacentShrine++;
          }
        }
        // Biome contrast enriches organic edge blending & tactical variety
        resourceScore += adjacentDiffBiome * 5.0 - adjacentSameBiome * 2.5;

        // Spread high-risk / high-economy clusters so opposite wings stay attractive
        if (isCardHighRisk && highRiskCoords.length > 0) {
          const minDistRisk = Math.min(
            ...highRiskCoords.map(([x, z]) => Math.hypot(x - slot.gridX, z - slot.gridZ))
          );
          resourceScore += Math.min(6.0, minDistRisk * 2.2);
        } else if (isCardEconomy && richEconomyCoords.length > 0) {
          const minDistEcon = Math.min(
            ...richEconomyCoords.map(([x, z]) => Math.hypot(x - slot.gridX, z - slot.gridZ))
          );
          resourceScore += Math.min(6.0, minDistEcon * 2.0);
        }
        if (card.shrineHazard && adjacentShrine === 0) {
          resourceScore += 3.5;
        }
        if (isAceLandmark) {
          resourceScore += 6.5;
        }
        resourceScore = Math.max(0, Number(resourceScore.toFixed(1)));

        // 4. CROSS-MATCH VARIETY / NOVELTY SCORE (0..18)
        let noveltyScore = 18.0;
        for (let mIdx = 0; mIdx < this.recentMatches.length; mIdx++) {
          const decay = 1 / (mIdx + 1); // Most recent match carries strongest repeat penalty
          for (const hist of this.recentMatches[mIdx]) {
            if (hist.gridX === slot.gridX && hist.gridZ === slot.gridZ) {
              noveltyScore -= (hist.isAiFifth ? 9.5 : 5.5) * decay;
              if (hist.biome === card.biome) {
                noveltyScore -= 3.5 * decay;
              }
              if (hist.rotation === rotation) {
                noveltyScore -= 1.5 * decay;
              }
            }
          }
        }
        noveltyScore = Math.max(0, Number(noveltyScore.toFixed(1)));

        // 5. OUTWARD FRONTIER EXPANSION SCORE (0..12) within valid 19-socket lattice
        let outwardExits = 0;
        let offBoardExits = 0;
        let connectsToCrucible = false;
        for (const dir of rotatedExits) {
          const [dx, dz] = OFFSETS[dir];
          const nx = slot.gridX + dx;
          const nz = slot.gridZ + dz;
          if (nx === 0 && nz === 0) {
            connectsToCrucible = true;
          }
          if (!isValidDiagonalSocket(nx, nz)) {
            offBoardExits++;
            continue;
          }
          if (!existingTiles.has(`${nx},${nz}`)) {
            outwardExits++;
          } else {
            const nb = existingTiles.get(`${nx},${nz}`)!;
            if (nb.exits.includes(oppositeDir(dir))) {
              // Already counted in loopScore
            }
          }
        }
        const frontierScore = Math.min(12, outwardExits * 4.5 + (connectsToCrucible ? 5.0 : 0));

        // 6. TEAM BOT BIAS: grow outward from the team's own start area toward (0,0), and line every path up
        let teamScore = 0;
        if (teamBias) {
          if (mismatchedOpenSides === 0) teamScore += 8;
          teamScore -= offBoardExits * 2.5;
          for (const dir of rotatedExits) {
            const [dx, dz] = OFFSETS[dir];
            const nx = slot.gridX + dx;
            const nz = slot.gridZ + dz;
            if (!isValidDiagonalSocket(nx, nz)) continue;
            const nb = existingTiles.get(`${nx},${nz}`);
            // An open path running into a neighbour's wall is a dead end (note: (0,0) Crucible has 4-way exits)
            if (nb && !(nx === 0 && nz === 0) && !nb.exits.includes(oppositeDir(dir))) teamScore -= 6;
          }
          teamScore -= Math.hypot(slot.gridX - teamBias.homeGridX, slot.gridZ - teamBias.homeGridZ) * 2.2;
        }

        const totalScore = Number(
          (loopScore + spacingScore + resourceScore + noveltyScore + frontierScore + teamScore).toFixed(1)
        );
        const tieNoise = rng() * 0.15; // Deterministic micro tie-break only

        if (
          !bestDecision ||
          totalScore > bestDecision.totalScore ||
          (Math.abs(totalScore - bestDecision.totalScore) < 0.05 && tieNoise > bestTieBreaker)
        ) {
          bestTieBreaker = tieNoise;
          const breakdown: AiPlacementBreakdown = {
            loopScore,
            spacingScore,
            resourceScore,
            noveltyScore,
            frontierScore,
          };

          const reasons: string[] = [];
          if (connections >= 2) reasons.push(`forges a ${connections}-way tactical loop`);
          if (adjacentDiffBiome > 0) reasons.push(`blends across ${adjacentDiffBiome} adjacent biome border(s)`);
          if (quadrantBonus > 0) reasons.push(`balances an under-explored flank (${slot.flankTag || slot.label})`);
          if (noveltyScore >= 15) reasons.push(`maximizes fresh layout variety vs recent matches`);
          if (outwardExits >= 2) reasons.push(`opens ${outwardExits} outward frontier lanes`);

          bestDecision = {
            cardId: card.id,
            cardNumber: card.cardNumber,
            cardName: card.name,
            biome: card.biome,
            gridX: slot.gridX,
            gridZ: slot.gridZ,
            rotation,
            totalScore,
            breakdown,
            summary:
              reasons.length > 0
                ? `AI Replayability Director placed #${String(card.cardNumber).padStart(2, '0')} ${card.name} at (${slot.gridX}, ${slot.gridZ}): ${reasons.slice(0, 3).join(', ')}.`
                : `AI Replayability Director placed #${String(card.cardNumber).padStart(2, '0')} ${card.name} at (${slot.gridX}, ${slot.gridZ}) for balanced expansion.`,
          };
        }
      }
    }

    return bestDecision;
  }
}
