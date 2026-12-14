import type { LootState, MatchActPhase, PlayerState, TeamId } from '../../../shared/protocol.js';
import {
  PVP_DROP_CLAIM_SEC,
  PVP_DROP_DESPAWN_SEC,
  PVP_GOLD_DROP_PCT,
  PVP_KILL_BONUS_GOLD,
  SHUTDOWN_BONUS_GOLD,
  SHUTDOWN_STEAL_PCT,
} from '../../../shared/balance/economy.js';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures.js';

export const TEAM_COLORS: Record<TeamId, string> = {
  crimson: '#D93829',
  cobalt: '#2B7CE9',
};

export const TEAM_NAMES: Record<TeamId, string> = {
  crimson: 'Team Crimson',
  cobalt: 'Team Cobalt',
};

/**
 * Picks whichever team currently has fewer members (defaults to Crimson on ties).
 */
export function chooseBalancedTeam(players: Iterable<{ team: TeamId }>): TeamId {
  let crimson = 0;
  let cobalt = 0;
  for (const p of players) {
    if (p.team === 'crimson') crimson += 1;
    else cobalt += 1;
  }
  return crimson <= cobalt ? 'crimson' : 'cobalt';
}

/**
 * Enforces balanced 2v2 teams across up to 4 participants while preserving human team preferences when possible.
 * Assigns slotIndex 0..1 for Crimson and 2..3 for Cobalt.
 */
export function rebalanceTeamsFor2v2<
  T extends { id: string; team: TeamId; slotIndex: number; isBot?: boolean }
>(players: T[]): void {
  const ordered = [...players].sort((a, b) => {
    const aBot = a.isBot ? 1 : 0;
    const bBot = b.isBot ? 1 : 0;
    if (aBot !== bBot) return aBot - bBot;
    return a.slotIndex - b.slotIndex;
  });

  const maxPerTeam = Math.max(1, Math.ceil(ordered.length / 2));
  let crimsonCount = 0;
  let cobaltCount = 0;

  for (const p of ordered) {
    if (p.team === 'crimson') {
      if (crimsonCount < maxPerTeam) {
        crimsonCount += 1;
      } else {
        p.team = 'cobalt';
        cobaltCount += 1;
      }
    } else {
      if (cobaltCount < maxPerTeam) {
        cobaltCount += 1;
      } else {
        p.team = 'crimson';
        crimsonCount += 1;
      }
    }
  }

  let nextCrimsonSlot = 0;
  let nextCobaltSlot = 2;
  for (const p of players) {
    if (p.team === 'crimson') {
      p.slotIndex = nextCrimsonSlot < 2 ? nextCrimsonSlot++ : nextCobaltSlot++;
    } else {
      p.slotIndex = nextCobaltSlot < 4 ? nextCobaltSlot++ : nextCrimsonSlot++;
    }
  }
}

export function isAlly(
  a: { id: string; team: TeamId },
  b: { id: string; team: TeamId }
): boolean {
  return a.team === b.team;
}

/**
 * Competitive PvE mode default: direct hero-vs-hero PvP damage is disabled (`false`)
 * so players and AI bots compete on PvE monster clearing, spawners, territory banners,
 * objectives, and extraction without bots one-shotting players on spawn.
 */
let pvpDamageEnabled = false;

export function isPvpDamageEnabled(): boolean {
  return pvpDamageEnabled;
}

export function setPvpDamageEnabled(enabled: boolean): void {
  pvpDamageEnabled = enabled;
}

export const PVP_DAMAGE_MULTIPLIER = 0.46;

export function scalePvpDamage(rawDamage: number): number {
  return Math.max(1, Math.round(rawDamage * PVP_DAMAGE_MULTIPLIER));
}

export function canHeroDamageHero(
  attacker: { id: string; team: TeamId },
  victim: {
    id: string;
    team: TeamId;
    isPlacingTile?: boolean;
    respawnTimer?: number;
    extracted?: boolean;
  },
  pvpEnabled: boolean = pvpDamageEnabled
): boolean {
  if (!pvpEnabled) return false;
  if (attacker.id === victim.id) return false;
  if (attacker.team === victim.team) return false;
  if (victim.isPlacingTile) return false;
  if ((victim.respawnTimer ?? 0) > 0) return false;
  if (victim.extracted) return false;
  return true;
}

/**
 * Glowcap Brush stealth: true when `hero` is hidden in brush and the viewer (mob, bot, turret)
 * at (viewerX, viewerZ) is too far away to see through it.
 */
export function isConcealedFrom(
  hero: { concealed?: boolean; x: number; z: number },
  viewerX: number,
  viewerZ: number
): boolean {
  if (!hero.concealed) return false;
  return Math.hypot(hero.x - viewerX, hero.z - viewerZ) > TILE_FEATURE_CONFIG.brushProximityReveal;
}

/** A gold pile GameRoom should drop where the victim fell (Wave 4 seam S2). */
export interface HeroDeathPileSpec {
  gold: number;
  /** Only this team may collect it until claimUntilSec; null = anyone */
  claimTeam: TeamId | null;
  claimUntilSec?: number;
  expiresAtSec?: number;
}

export interface HeroDeathGoldResult {
  /** True when an enemy hero got the kill */
  pvp: boolean;
  /** Gold paid straight to the killer (0 when not PvP) */
  killerGold: number;
  /** Part of killerGold taken from the victim, for the kill banner */
  stolenGold: number;
  /** Pile to drop at the victim's feet, or null */
  pile: HeroDeathPileSpec | null;
}

/**
 * Wave 4 seam S2 (Q5): every hero death's gold outcome. Mutates victim (and killer) gold, death, kill and
 * streak counters. GameRoom spawns `pile` and credits `killerGold` to team stats. Owned by Track B.
 *
 * - Standard PvP kill: killer +30g direct; 25% of the victim's gold drops as one pile (killer's team claims for 3s,
 *   then anyone, gone after 20s).
 * - Act 2+ shutdown (victim carries a bounty): killer gets 40% of the victim's gold + 60g direct, no pile.
 * - Non-PvP death (mob, fog, hazard): the victim keeps all gold and nothing drops.
 */
export function resolveHeroDeathGold(args: {
  victim: PlayerState;
  /** Enemy hero who got the kill, or null for mob / fog / hazard / self deaths */
  killer: PlayerState | null;
  actPhase: MatchActPhase;
  nowSec: number;
}): HeroDeathGoldResult {
  const { victim, killer, actPhase, nowSec } = args;
  const victimHadBounty = victim.hasBounty;
  victim.deaths += 1;
  victim.currentKillStreak = 0;
  victim.hasBounty = false;

  if (!killer || killer.team === victim.team) {
    return { pvp: false, killerGold: 0, stolenGold: 0, pile: null };
  }

  killer.kills += 1;
  killer.currentKillStreak += 1;
  killer.score.killStreakBest = Math.max(killer.score.killStreakBest, killer.currentKillStreak);

  const victimGold = Math.max(0, victim.gold);
  const shutdown = victimHadBounty && (actPhase === 'ACT2_TURF_WAR' || actPhase === 'ACT3_EXTRACTION');
  if (shutdown) {
    const stolenGold = Math.floor(victimGold * SHUTDOWN_STEAL_PCT);
    const killerGold = stolenGold + SHUTDOWN_BONUS_GOLD;
    victim.gold = victimGold - stolenGold;
    killer.gold += killerGold;
    return { pvp: true, killerGold, stolenGold, pile: null };
  }

  const dropped = Math.floor(victimGold * PVP_GOLD_DROP_PCT);
  victim.gold = victimGold - dropped;
  killer.gold += PVP_KILL_BONUS_GOLD;
  return {
    pvp: true,
    killerGold: PVP_KILL_BONUS_GOLD,
    stolenGold: 0,
    pile:
      dropped > 0
        ? {
            gold: dropped,
            claimTeam: killer.team,
            claimUntilSec: nowSec + PVP_DROP_CLAIM_SEC,
            expiresAtSec: nowSec + PVP_DROP_DESPAWN_SEC,
          }
        : null,
  };
}

/** Wave 4 seam S2: may this hero pick up this loot right now? */
export function canCollectLoot(loot: LootState, player: PlayerState, nowSec: number): boolean {
  if (!loot.claimTeam || loot.claimUntilSec === undefined) return true;
  return nowSec >= loot.claimUntilSec || player.team === loot.claimTeam;
}

/**
 * Updates hasBounty across all players: a living hero carries a Bounty Skull if they hold
 * a kill streak >= streakThreshold or lead living heroes in unbanked gold (>= topGoldThreshold).
 */
export function recomputeBountySkulls(
  players: Iterable<PlayerState>,
  topGoldThreshold = 120,
  streakThreshold = 3
): void {
  const list = Array.from(players);
  let maxGold = 0;
  for (const p of list) {
    if (p.respawnTimer <= 0 && !p.extracted && p.gold >= topGoldThreshold) {
      if (p.gold > maxGold) maxGold = p.gold;
    }
  }

  for (const p of list) {
    if (p.respawnTimer > 0 || p.extracted) {
      p.hasBounty = false;
      continue;
    }
    const streakQualifies = p.currentKillStreak >= streakThreshold;
    const goldQualifies = maxGold >= topGoldThreshold && p.gold === maxGold;
    p.hasBounty = streakQualifies || goldQualifies;
  }
}
