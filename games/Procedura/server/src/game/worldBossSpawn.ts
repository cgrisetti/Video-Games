/**
 * World boss spawn stats. Extracted from GameRoom.spawnMiniboss in Wave 4 Phase 0 (seam S4)
 * so Track E can change boss identity and HP scaling without editing GameRoom.ts. Owned by Track E.
 */
import type { EnemyType } from '../../../shared/protocol.js';
import type { WorldBossDefinition } from '../../../shared/worldBosses.js';
import { WORLD_BOSS_HP_MULT } from '../../../shared/balance/pve.js';

export interface WorldBossSpawnStats {
  kind: EnemyType;
  maxHp: number;
  scale: number;
}

/** Enemy kind, max HP and scale for a world boss at spawn. HP scaling is applied here, once. */
export function getWorldBossSpawnStats(bossDef: WorldBossDefinition): WorldBossSpawnStats {
  return {
    kind: 'world_boss',
    maxHp: Math.round(bossDef.stats.maxHp * WORLD_BOSS_HP_MULT),
    scale: bossDef.stats.scale,
  };
}
