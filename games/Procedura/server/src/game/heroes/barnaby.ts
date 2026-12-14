import { PlayerInputState, PlayerState } from '../../../../shared/protocol.js';
import type { CombatContext } from '../inputHandler.js';
import { hasSkill, skillMod } from '../../../../shared/skillTrees.js';
import { clampSpawnPointWalkable } from '../playerPhysics.js';
import { canHeroDamageHero } from '../teamRules.js';

export const BARNABY_CONFIG = {
  // Passive: Skeleton Interns Guild
  maxInternsBase: 3,
  maxInternsOvertime: 4,
  internDpsBase: 10,
  internDpsOvertimeBonus: 4,
  internBoltBonusPerStack: 6,
  internTickInterval: 1.0,
  internRange: 9.5,
  internBoltSpeed: 20.0,
  internBoltTtl: 0.6,
  grievanceMaxStacks: 3,
  grievanceDecaySec: 7.0,
  auditStrikeDurationSec: 3.0,
  scabPicketDps: 40,
  scabPicketRadius: 4.5,

  // LMB: Red-Tape Bolt (L1 stats are final in-match values: 29 dmg at 0.50s, ~58 DPS)
  boltDamage: 29,
  boltCooldown: 0.5,
  boltSpeed: 21.5,
  boltTtl: 0.52, // ~11.2m

  // Q: Unpaid Internship
  internDamage: 50,
  internCooldown: 6.5,
  internCastRange: 9.0,
  internBlastRadius: 3.0,

  // W (RMB): Form 12-B Stamp
  stampDamage: 65,
  stampCooldown: 8.5,
  stampRange: 8.5,
  stampRadius: 3.4,
  stampRootSec: 1.4,
  fastTrackHeal: 45,
  fastTrackSpeedSec: 2.5,
  auditPenaltyShredPct: 0.18,
  auditPenaltyShredSec: 4.0,

  // R: Hostile Takeover
  takeoverCooldown: 40.0,
  takeoverRange: 10.0,
  takeoverRadius: 5.5,
  takeoverDurationSec: 4.0,
  takeoverDps: 48,
  takeoverTickInterval: 0.5,
  severanceBurstDamage: 110,
} as const;

export interface BarnabyRuntimeState {
  internTickTimer: number;
  grievanceDecayTimer: number;
  lastGrievanceStacks: number;
}

export function createBarnabyRuntimeState(): BarnabyRuntimeState {
  return {
    internTickTimer: BARNABY_CONFIG.internTickInterval,
    grievanceDecayTimer: 0,
    lastGrievanceStacks: 0,
  };
}

export function resetBarnabyState(player: PlayerState, runtime?: BarnabyRuntimeState): void {
  player.internStacks = 1; // Starts with 1 loyal unpaid intern
  player.internGrievanceStacks = 0;
  player.auditStrikeTimer = 0;
  if (runtime) {
    runtime.internTickTimer = BARNABY_CONFIG.internTickInterval;
    runtime.grievanceDecayTimer = 0;
    runtime.lastGrievanceStacks = 0;
  }
}

export function getBarnabyMaxInterns(player: PlayerState): number {
  return hasSkill(player, 'barnaby_A2k')
    ? BARNABY_CONFIG.maxInternsOvertime
    : BARNABY_CONFIG.maxInternsBase;
}

export function getBarnabyScale(player: PlayerState, dmgMult: number): number {
  const upgradeRatio = Math.max(1, player.attackDamage / BARNABY_CONFIG.boltDamage);
  return upgradeRatio * dmgMult;
}

export function computeBarnabyTakeoverTickDamage(owner: PlayerState): number {
  const dmgMult = owner.activeBuffs.damage > 0 ? 1.38 : 1.0;
  const scale = getBarnabyScale(owner, dmgMult);
  return Math.round(BARNABY_CONFIG.takeoverDps * BARNABY_CONFIG.takeoverTickInterval * scale);
}

/**
 * Fires a visible 'intern_bolt' projectile from Barnaby toward the nearest enemy (or rival hero),
 * falling back to nearby spawners, active objectives, and enemy banners when no mobs/rivals are closer.
 */
export function fireBarnabyInternVolley(
  player: PlayerState,
  totalDamage: number,
  ctx: CombatContext
): boolean {
  let targetX = 0;
  let targetZ = 0;
  let bestDist: number = BARNABY_CONFIG.internRange;
  let found = false;

  for (const en of ctx.enemies) {
    const d = Math.hypot(en.x - player.x, en.z - player.z);
    if (d <= bestDist) {
      bestDist = d;
      targetX = en.x;
      targetZ = en.z;
      found = true;
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    const d = Math.hypot(other.x - player.x, other.z - player.z);
    if (d < bestDist || (!found && d <= bestDist)) {
      bestDist = d;
      targetX = other.x;
      targetZ = other.z;
      found = true;
    }
  }

  for (const sp of ctx.spawners) {
    if (sp.hp <= 0) continue;
    const d = Math.hypot(sp.x - player.x, sp.z - player.z);
    if (d < bestDist || (!found && d <= bestDist)) {
      bestDist = d;
      targetX = sp.x;
      targetZ = sp.z;
      found = true;
    }
  }
  if (ctx.objective && ctx.objective.status === 'active' && ctx.objective.hp > 0) {
    const d = Math.hypot(ctx.objective.x - player.x, ctx.objective.z - player.z);
    if (d < bestDist || (!found && d <= bestDist)) {
      bestDist = d;
      targetX = ctx.objective.x;
      targetZ = ctx.objective.z;
      found = true;
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    const d = Math.hypot(b.x - player.x, b.z - player.z);
    if (d < bestDist || (!found && d <= bestDist)) {
      bestDist = d;
      targetX = b.x;
      targetZ = b.z;
      found = true;
    }
  }
  if (!found) return false;

  const ang = Math.atan2(targetX - player.x, targetZ - player.z);
  ctx.spawnProjectile({
    ownerId: player.id,
    kind: 'intern_bolt',
    x: player.x + Math.sin(ang) * 0.75,
    z: player.z + Math.cos(ang) * 0.75,
    vx: Math.sin(ang) * BARNABY_CONFIG.internBoltSpeed,
    vz: Math.cos(ang) * BARNABY_CONFIG.internBoltSpeed,
    aimAngle: ang,
    radius: 0.32,
    ttl: BARNABY_CONFIG.internBoltTtl,
    color: '#4ade80',
    damage: totalDamage,
    pierceLeft: 1,
  });
  return true;
}

function getClampedGroundTarget(
  player: PlayerState,
  aimWorldX: number,
  aimWorldZ: number,
  maxRange: number
): [number, number] {
  const dx = aimWorldX - player.x;
  const dz = aimWorldZ - player.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 0.01) {
    return [
      player.x + Math.sin(player.aimAngle) * Math.min(4.0, maxRange),
      player.z + Math.cos(player.aimAngle) * Math.min(4.0, maxRange),
    ];
  }
  const clamped = Math.min(dist, maxRange);
  return [player.x + (dx / dist) * clamped, player.z + (dz / dist) * clamped];
}

function addBarnabyGrievance(player: PlayerState, ctx: CombatContext): void {
  const cur = player.internGrievanceStacks ?? 0;
  const next = cur + 1;
  if (next >= BARNABY_CONFIG.grievanceMaxStacks) {
    player.internGrievanceStacks = 0;
    player.auditStrikeTimer = BARNABY_CONFIG.auditStrikeDurationSec;
    ctx.setPlayerAnimLock(player.id, 'labor_strike', 0.45);
    ctx.spawnVisualEffect(player.id, 'intern_picket', player.x, player.z, 0, 3.2, '#4ade80', 0.65);
    ctx.emitSoundEvent({
      kind: 'labor_strike',
      x: player.x,
      z: player.z,
      heroId: 'barnaby',
      playerId: player.id,
      priority: 'med',
    });
    ctx.pushFloatingEvent(
      player.x,
      player.z,
      'GUILD LABOR AUDIT! (Interns on Strike 3s)',
      '#fbbf24',
      'status'
    );
    ctx.onBarnabyLaborStrike?.(player.id);
  } else {
    player.internGrievanceStacks = next;
  }
}

export function castBarnabyRedTapeBolt(
  player: PlayerState,
  lmbDmg: number,
  ctx: CombatContext
): void {
  player.cooldowns.lmb = BARNABY_CONFIG.boltCooldown;
  ctx.setPlayerAnimLock(player.id, 'cast_inkbolt', 0.28);
  ctx.emitSoundEvent({
    kind: 'attack',
    x: player.x,
    z: player.z,
    heroId: 'barnaby',
    playerId: player.id,
  });

  const activeInterns = (player.auditStrikeTimer ?? 0) > 0 ? 0 : (player.internStacks ?? 0);
  const dmg =
    Math.max(BARNABY_CONFIG.boltDamage, lmbDmg) +
    activeInterns * BARNABY_CONFIG.internBoltBonusPerStack;

  ctx.spawnProjectile({
    ownerId: player.id,
    kind: 'ink_bolt',
    x: player.x + Math.sin(player.aimAngle) * 0.85,
    z: player.z + Math.cos(player.aimAngle) * 0.85,
    vx: Math.sin(player.aimAngle) * BARNABY_CONFIG.boltSpeed,
    vz: Math.cos(player.aimAngle) * BARNABY_CONFIG.boltSpeed,
    aimAngle: player.aimAngle,
    radius: 0.38,
    ttl: BARNABY_CONFIG.boltTtl,
    color: '#22c55e',
    damage: dmg,
    knockback: 0.2,
    pierceLeft: 1,
  });
}

export function castBarnabyUnpaidInternship(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  const execBonus = hasSkill(player, 'barnaby_B6k');
  const cdRed = skillMod(player, 'cdQ') + (execBonus ? 2.0 : 0);
  player.cooldowns.q = Math.max(
    BARNABY_CONFIG.internCooldown * 0.4,
    BARNABY_CONFIG.internCooldown - cdRed
  );
  ctx.setPlayerAnimLock(player.id, 'cast_intern', 0.4);
  ctx.emitSoundEvent({
    kind: 'ability_q',
    x: player.x,
    z: player.z,
    heroId: 'barnaby',
    playerId: player.id,
    voiceCategory: 'ability_q',
    priority: 'med',
  });

  const [rawTx, rawTz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    BARNABY_CONFIG.internCastRange
  );
  // Critic #2: Clamp Skeleton Intern summon spawn position against isWalkable (TOPOLOGY_MASK.MOVE)
  // so summons never spawn inside a chasm_pit or solid interior wall.
  const [tx, tz] = clampSpawnPointWalkable(
    player.x,
    player.z,
    rawTx,
    rawTz,
    0.45,
    ctx.isWalkable
  );
  const radius = BARNABY_CONFIG.internBlastRadius;
  const scale = getBarnabyScale(player, dmgMult);
  const dmg = Math.round(
    (BARNABY_CONFIG.internDamage + skillMod(player, 'internDamageFlat')) * scale
  );

  ctx.spawnVisualEffect(player.id, 'intern_summon', tx, tz, 0, radius, '#22c55e', 0.5);

  const maxInterns = getBarnabyMaxInterns(player);
  const addCount = execBonus ? 2 : 1;
  player.internStacks = Math.min(maxInterns, (player.internStacks ?? 0) + addCount);

  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - tx, en.z - tz) <= radius + 0.45 * en.scale) {
      const isCrit = Math.random() < critChance;
      ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - tx, other.z - tz) <= radius + 0.55) {
      ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
    }
  }
  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - tx, sp.z - tz) <= radius + 0.9) {
      ctx.damageSpawner(sp, dmg, player);
    }
  }
  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - tx, ft.z - tz) <= radius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, dmg, player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - tx, b.z - tz) <= radius + 1.0) {
      ctx.damageBanner?.(b.tileId, dmg, player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - tx, ctx.objective.z - tz) <= radius + 1.2
  ) {
    ctx.damageObjective?.(dmg, player);
  }

  addBarnabyGrievance(player, ctx);
}

export function castBarnabyForm12BStamp(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.w = Math.max(
    BARNABY_CONFIG.stampCooldown * 0.4,
    BARNABY_CONFIG.stampCooldown - skillMod(player, 'cdW')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_stamp', 0.42);
  ctx.emitSoundEvent({
    kind: 'ability_e',
    x: player.x,
    z: player.z,
    heroId: 'barnaby',
    playerId: player.id,
    voiceCategory: 'ability_e',
    priority: 'med',
  });

  // Form 12-B immediately resolves any active Guild Labor Strike!
  if ((player.auditStrikeTimer ?? 0) > 0) {
    player.auditStrikeTimer = 0;
    player.internGrievanceStacks = 0;
    ctx.pushFloatingEvent(player.x, player.z, 'FORM 12-B STAMPED! (Strike Ended)', '#4ade80', 'status');
  }

  if (hasSkill(player, 'barnaby_A4k')) {
    const before = player.hp;
    player.hp = Math.min(player.maxHp, player.hp + BARNABY_CONFIG.fastTrackHeal);
    const healed = Math.round(player.hp - before);
    if (healed > 0) ctx.pushFloatingEvent(player.x, player.z, `+${healed}`, '#4ade80', 'heal');
    player.activeBuffs.speed = Math.max(player.activeBuffs.speed, BARNABY_CONFIG.fastTrackSpeedSec);
  }

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    BARNABY_CONFIG.stampRange
  );
  const radius = BARNABY_CONFIG.stampRadius;
  const scale = getBarnabyScale(player, dmgMult);
  const dmg = Math.round(
    (BARNABY_CONFIG.stampDamage + skillMod(player, 'stampDamageFlat')) * scale
  );
  const hasAuditPenalty = hasSkill(player, 'barnaby_B4k');

  ctx.spawnVisualEffect(player.id, 'form_stamp', tx, tz, 0, radius, '#ef4444', 0.55);

  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - tx, en.z - tz) <= radius + 0.45 * en.scale) {
      const isCrit = Math.random() < critChance;
      ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);
      en.state = 'stunned';
      en.stunTimer = Math.max(en.stunTimer, BARNABY_CONFIG.stampRootSec);
      en.channeling = false;
      if (hasAuditPenalty) {
        ctx.applyArmorShredEnemy?.(
          en.id,
          BARNABY_CONFIG.auditPenaltyShredPct,
          BARNABY_CONFIG.auditPenaltyShredSec
        );
      }
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - tx, other.z - tz) <= radius + 0.55) {
      ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
      other.rootTimer = Math.max(other.rootTimer ?? 0, BARNABY_CONFIG.stampRootSec);
      if (hasAuditPenalty) {
        other.armorShredTimer = Math.max(other.armorShredTimer ?? 0, BARNABY_CONFIG.auditPenaltyShredSec);
        other.armorShredPct = Math.max(other.armorShredPct ?? 0, BARNABY_CONFIG.auditPenaltyShredPct);
      }
    }
  }
  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - tx, sp.z - tz) <= radius + 0.9) {
      ctx.damageSpawner(sp, dmg, player);
    }
  }
  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - tx, ft.z - tz) <= radius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, dmg, player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - tx, b.z - tz) <= radius + 1.0) {
      ctx.damageBanner?.(b.tileId, dmg, player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - tx, ctx.objective.z - tz) <= radius + 1.2
  ) {
    ctx.damageObjective?.(dmg, player);
  }
}

export function castBarnabyHostileTakeover(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  ctx: CombatContext
): void {
  player.cooldowns.r = Math.max(
    BARNABY_CONFIG.takeoverCooldown * 0.4,
    BARNABY_CONFIG.takeoverCooldown - skillMod(player, 'cdR')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_takeover', 0.55);
  ctx.emitSoundEvent({
    kind: 'ability_r',
    x: player.x,
    z: player.z,
    heroId: 'barnaby',
    playerId: player.id,
    voiceCategory: 'ability_r',
    priority: 'high',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    BARNABY_CONFIG.takeoverRange
  );
  const duration =
    BARNABY_CONFIG.takeoverDurationSec + skillMod(player, 'takeoverDurationBonus');

  player.internStacks = getBarnabyMaxInterns(player);

  ctx.spawnTelegraph({
    ownerId: player.id,
    kind: 'auditor_takeover',
    x: tx,
    z: tz,
    radius: BARNABY_CONFIG.takeoverRadius,
    ttl: duration,
    color: '#22c55e',
  });

  if (hasSkill(player, 'barnaby_A6k')) {
    const burstDmg = Math.round(BARNABY_CONFIG.severanceBurstDamage * getBarnabyScale(player, dmgMult));
    for (const en of ctx.enemies) {
      if (Math.hypot(en.x - tx, en.z - tz) <= BARNABY_CONFIG.takeoverRadius + 0.45 * en.scale) {
        ctx.damageEnemy(en, burstDmg, player, false);
      }
    }
    for (const other of ctx.otherPlayers) {
      if (!canHeroDamageHero(player, other)) continue;
      if (Math.hypot(other.x - tx, other.z - tz) <= BARNABY_CONFIG.takeoverRadius + 0.55) {
        ctx.damageHero?.(other, Math.round(burstDmg * 0.8), player, false);
      }
    }
    for (const sp of ctx.spawners) {
      if (Math.hypot(sp.x - tx, sp.z - tz) <= BARNABY_CONFIG.takeoverRadius + 0.9) {
        ctx.damageSpawner(sp, burstDmg, player);
      }
    }
    for (const ft of ctx.features || []) {
      if (Math.hypot(ft.x - tx, ft.z - tz) <= BARNABY_CONFIG.takeoverRadius + ft.hitRadius) {
        ctx.damageFeature?.(ft.id, burstDmg, player);
      }
    }
    for (const b of ctx.banners || []) {
      if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
      if (Math.hypot(b.x - tx, b.z - tz) <= BARNABY_CONFIG.takeoverRadius + 1.0) {
        ctx.damageBanner?.(b.tileId, burstDmg, player);
      }
    }
    if (
      ctx.objective &&
      ctx.objective.status === 'active' &&
      ctx.objective.hp > 0 &&
      Math.hypot(ctx.objective.x - tx, ctx.objective.z - tz) <= BARNABY_CONFIG.takeoverRadius + 1.2
    ) {
      ctx.damageObjective?.(burstDmg, player);
    }
  }

  ctx.pushFloatingEvent(tx, tz, 'HOSTILE TAKEOVER! (All-Hands Board)', '#22c55e', 'status');
}

/**
 * Per-tick passive update for Barnaby Cogsworth, Esq.:
 * - Decays Guild Labor Audit strike timer and grievance decay window (7.0s)
 * - Active Skeleton Interns volley nearest enemy within 9.5m
 * - If Scab Skeletons (B2k) is unlocked, picketing interns swing signs for AoE DPS
 */
export function tickBarnabyPassive(
  player: PlayerState,
  runtime: BarnabyRuntimeState,
  dt: number,
  hooks: {
    onInternVolley?: (player: PlayerState, totalDamage: number) => void;
    onPicketDamage?: (player: PlayerState, totalDamage: number) => void;
    ctx?: CombatContext;
  }
): void {
  if (player.heroClass !== 'barnaby' || player.respawnTimer > 0 || player.extracted) return;

  if ((player.auditStrikeTimer ?? 0) > 0) {
    player.auditStrikeTimer = Math.max(0, (player.auditStrikeTimer ?? 0) - dt);
  }

  const curGrievance = player.internGrievanceStacks ?? 0;
  if (curGrievance > 0) {
    if (curGrievance > runtime.lastGrievanceStacks || runtime.grievanceDecayTimer <= 0) {
      runtime.grievanceDecayTimer = BARNABY_CONFIG.grievanceDecaySec;
    }
    if ((player.auditStrikeTimer ?? 0) <= 0) {
      runtime.grievanceDecayTimer -= dt;
      if (runtime.grievanceDecayTimer <= 0) {
        player.internGrievanceStacks = 0;
        runtime.grievanceDecayTimer = 0;
      }
    }
  } else {
    runtime.grievanceDecayTimer = 0;
  }
  runtime.lastGrievanceStacks = player.internGrievanceStacks ?? 0;

  runtime.internTickTimer -= dt;
  if (runtime.internTickTimer <= 0) {
    runtime.internTickTimer = BARNABY_CONFIG.internTickInterval;
    const interns = player.internStacks ?? 0;
    const dmgMult = player.activeBuffs.damage > 0 ? 1.38 : 1.0;
    const scale = getBarnabyScale(player, dmgMult);
    if ((player.auditStrikeTimer ?? 0) > 0) {
      if (hasSkill(player, 'barnaby_B2k') && interns > 0) {
        hooks.onPicketDamage?.(player, Math.round(BARNABY_CONFIG.scabPicketDps * scale));
      }
    } else if (interns > 0) {
      const perIntern =
        BARNABY_CONFIG.internDpsBase +
        (hasSkill(player, 'barnaby_A2k') ? BARNABY_CONFIG.internDpsOvertimeBonus : 0);
      const scaledDmg = Math.round(interns * perIntern * scale);
      if (hooks.onInternVolley) {
        hooks.onInternVolley(player, scaledDmg);
      } else if (hooks.ctx) {
        fireBarnabyInternVolley(player, scaledDmg, hooks.ctx);
      }
    }
  }
}
