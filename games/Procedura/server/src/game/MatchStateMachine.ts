import {
  ACT2_START_SEC,
  ACT2_WARNING_SEC,
  ACT3_START_SEC,
  ACT3_TELEGRAPH_SEC,
  CRUCIBLE_TELEGRAPH_DURATION_SEC,
  EARLY_IGNITION_REQUIRED_ACES,
  ONE_MINUTE_WARNING_SEC,
} from '../../../shared/balance/pacing.js';
import type {
  MatchActPhase,
  PlayerState,
  SpineGateState,
  TeamId,
} from '../../../shared/protocol.js';
import {
  EARLY_IGNITION_REQUIRED_TILES,
  computeActPhase,
} from './extractionSystem.js';

export interface MatchBoardProgress {
  placedTiles: number;
  claimedAces: number;
}

export interface MatchStepEvents {
  actPhase: MatchActPhase;
  drawbridgeWarningJustFired: boolean;
  drawbridgeJustDropped: boolean;
  earlyIgnitionJustTriggered: boolean;
  crucibleTelegraphJustStarted: boolean;
  act3JustStarted: boolean;
  oneMinuteWarningJustFired: boolean;
}

const DRAWBRIDGE_DROP_DURATION_SEC = 2.5;

/**
 * Synchronized 3-Act PvPvE Extraction State Machine (15-Minute Ceiling / 900s):
 * - Act 1 (0:00 - 4:30 / 0s - 270s): Delve & Build — Hemisphere-locked PvE opening, 20s Drawbridge warning at 4:10 (250s).
 * - Act 2 (4:30 - 12:00 / 270s - 720s): Skirmish & Territory — (0,0) lowers, flanks & PvP open.
 *   Dynamic Early Crucible Ignition: if all 17 tiles are placed AND >= 3 of 4 Named Aces are claimed
 *   between 270s and 705s, immediately fires the 15s World Boss Telegraph and enters Act 3 at Ignition + 15s.
 * - Act 3 (12:00 - 15:00 / 720s - 900s, or Ignition + 15s): World Boss at (0,0), 4-Ace World Echoes ignite,
 *   Collapse Fog squeezes inward; 1-minute warning at 14:00 (840s); hard-clock tiebreaker at 15:00 (900s).
 */
export class MatchStateMachine {
  private spineGates: SpineGateState = {
    drawbridgeLowered: false,
    drawbridgeDropProgress: 0,
    bossTransitionUnlocked: false,
    zeppelinUnlocked: false,
    btBossDamageByTeam: { crimson: 0, cobalt: 0 },
    btBossAdvantageTeam: null,
  };
  private drawbridgeWarningFired = false;
  private crucibleTelegraphFired = false;
  private act3Started = false;
  private earlyCrucibleIgnited = false;
  private effectiveAct3StartSec = ACT3_START_SEC;
  private oneMinuteWarningFired = false;

  public reset(): void {
    this.spineGates = {
      drawbridgeLowered: false,
      drawbridgeDropProgress: 0,
      bossTransitionUnlocked: false,
      zeppelinUnlocked: false,
      btBossDamageByTeam: { crimson: 0, cobalt: 0 },
      btBossAdvantageTeam: null,
    };
    this.drawbridgeWarningFired = false;
    this.crucibleTelegraphFired = false;
    this.act3Started = false;
    this.earlyCrucibleIgnited = false;
    this.effectiveAct3StartSec = ACT3_START_SEC;
    this.oneMinuteWarningFired = false;
  }

  public getEffectiveAct3StartSec(): number {
    return this.effectiveAct3StartSec;
  }

  public isEarlyCrucibleIgnited(): boolean {
    return this.earlyCrucibleIgnited;
  }

  public getCrucibleTelegraphRemaining(elapsedSec: number): number {
    if (!this.crucibleTelegraphFired || this.act3Started) return 0;
    return Math.max(0, Number((this.effectiveAct3StartSec - elapsedSec).toFixed(1)));
  }

  public getSpineGates(): SpineGateState {
    return {
      drawbridgeLowered: this.spineGates.drawbridgeLowered,
      drawbridgeDropProgress: Number(this.spineGates.drawbridgeDropProgress.toFixed(3)),
      bossTransitionUnlocked: this.spineGates.bossTransitionUnlocked,
      zeppelinUnlocked: this.spineGates.zeppelinUnlocked,
      btBossDamageByTeam: { ...this.spineGates.btBossDamageByTeam },
      btBossAdvantageTeam: this.spineGates.btBossAdvantageTeam,
    };
  }

  public step(
    elapsedSec: number,
    dt: number,
    isFinished = false,
    boardProgress?: MatchBoardProgress
  ): MatchStepEvents {
    let drawbridgeWarningJustFired = false;
    let drawbridgeJustDropped = false;
    let earlyIgnitionJustTriggered = false;
    let crucibleTelegraphJustStarted = false;
    let act3JustStarted = false;
    let oneMinuteWarningJustFired = false;

    if (elapsedSec >= ACT2_WARNING_SEC && !this.drawbridgeWarningFired) {
      this.drawbridgeWarningFired = true;
      drawbridgeWarningJustFired = true;
    }

    if (elapsedSec >= ACT2_START_SEC && !this.spineGates.drawbridgeLowered) {
      this.spineGates.drawbridgeLowered = true;
      drawbridgeJustDropped = true;
    }

    if (this.spineGates.drawbridgeLowered && this.spineGates.drawbridgeDropProgress < 1) {
      this.spineGates.drawbridgeDropProgress = Math.min(
        1,
        this.spineGates.drawbridgeDropProgress + Math.max(0, dt) / DRAWBRIDGE_DROP_DURATION_SEC
      );
    }

    // Dynamic Act 3 Acceleration ("Early Crucible Ignition"):
    // Any time in Act 2 up to 705s (inclusive), if all 17 tiles are placed AND >= 3 of 4 Named Aces are claimed,
    // immediately trigger the 15s World Boss Telegraph and schedule Act 3 for elapsedSec + 15s.
    if (
      !this.crucibleTelegraphFired &&
      !this.act3Started &&
      elapsedSec >= ACT2_START_SEC &&
      elapsedSec <= ACT3_TELEGRAPH_SEC &&
      boardProgress &&
      boardProgress.placedTiles >= EARLY_IGNITION_REQUIRED_TILES &&
      boardProgress.claimedAces >= EARLY_IGNITION_REQUIRED_ACES
    ) {
      this.earlyCrucibleIgnited = true;
      this.crucibleTelegraphFired = true;
      this.effectiveAct3StartSec = elapsedSec + CRUCIBLE_TELEGRAPH_DURATION_SEC;
      earlyIgnitionJustTriggered = true;
      crucibleTelegraphJustStarted = true;
    }

    if (
      !this.crucibleTelegraphFired &&
      !this.act3Started &&
      elapsedSec >= this.effectiveAct3StartSec - CRUCIBLE_TELEGRAPH_DURATION_SEC
    ) {
      this.crucibleTelegraphFired = true;
      crucibleTelegraphJustStarted = true;
    }

    if (elapsedSec >= this.effectiveAct3StartSec && !this.act3Started) {
      this.act3Started = true;
      // Compatibility fields mirrored until protocol cleanup in Stage 3 (C-09)
      this.spineGates.bossTransitionUnlocked = true;
      this.spineGates.zeppelinUnlocked = true;
      act3JustStarted = true;
    }

    if (elapsedSec >= ONE_MINUTE_WARNING_SEC && !this.oneMinuteWarningFired) {
      this.oneMinuteWarningFired = true;
      oneMinuteWarningJustFired = true;
    }

    const actPhase = computeActPhase(elapsedSec, isFinished, this.effectiveAct3StartSec);

    return {
      actPhase,
      drawbridgeWarningJustFired,
      drawbridgeJustDropped,
      earlyIgnitionJustTriggered,
      crucibleTelegraphJustStarted,
      act3JustStarted,
      oneMinuteWarningJustFired,
    };
  }

  /**
   * Forces immediate gate transitions (used when Director debug triggers Act 3 / Zeppelin early).
   */
  public forceUnlockAct3(atElapsedSec?: number): void {
    this.drawbridgeWarningFired = true;
    this.crucibleTelegraphFired = true;
    this.act3Started = true;
    this.spineGates.drawbridgeLowered = true;
    this.spineGates.drawbridgeDropProgress = 1;
    this.spineGates.bossTransitionUnlocked = true;
    this.spineGates.zeppelinUnlocked = true;
    if (atElapsedSec !== undefined && atElapsedSec < this.effectiveAct3StartSec) {
      this.effectiveAct3StartSec = atElapsedSec;
    }
  }

  public recordBtBossDamage(team: TeamId, amount: number): void {
    if (amount <= 0) return;
    this.spineGates.btBossDamageByTeam[team] += amount;
  }

  /**
   * Anti-Third-Party Boss Incentive:
   * Awards the combat advantage to the killing-blow team if they dealt at least 35% of boss damage;
   * otherwise awards it to the majority-damage team so initiating the BT boss isn't a free steal trap.
   */
  public resolveBossAdvantageTeam(killingTeam: TeamId): TeamId {
    const c = this.spineGates.btBossDamageByTeam.crimson;
    const b = this.spineGates.btBossDamageByTeam.cobalt;
    const total = c + b;

    if (total <= 0) {
      this.spineGates.btBossAdvantageTeam = killingTeam;
      return killingTeam;
    }

    const killingShare = this.spineGates.btBossDamageByTeam[killingTeam] / total;
    const winner: TeamId =
      killingShare >= 0.35 ? killingTeam : c >= b ? 'crimson' : 'cobalt';
    this.spineGates.btBossAdvantageTeam = winner;
    return winner;
  }

  /**
   * Grants the winning team an instant shield burst (+8.0s shield & +100 HP)
   * and 50% partial cooldown reset across Q / E / R so they can fend off third-party ambushes.
   */
  public applyBossAdvantageBuff(team: TeamId, players: Iterable<PlayerState>): PlayerState[] {
    const buffed: PlayerState[] = [];
    for (const p of players) {
      if (p.team !== team || p.respawnTimer > 0 || p.extracted) continue;
      p.activeBuffs.shield = Math.max(p.activeBuffs.shield, 8.0);
      p.hp = Math.min(p.maxHp, p.hp + 100);
      p.cooldowns.q = Number((p.cooldowns.q * 0.5).toFixed(2));
      p.cooldowns.w = Number((p.cooldowns.w * 0.5).toFixed(2));
      p.cooldowns.e = Number((p.cooldowns.e * 0.5).toFixed(2));
      p.cooldowns.r = Number((p.cooldowns.r * 0.5).toFixed(2));
      buffed.push(p);
    }
    return buffed;
  }
}
