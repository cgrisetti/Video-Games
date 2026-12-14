/**
 * Wave B Core Card Specialist AI Behaviors (5 Lean Core Archetypes).
 *
 * All signature moves use:
 * - Readable 1.0-1.2s ground telegraphs via existing `GroundTelegraphState` primitives
 * - Canonical `CHILL_SLOW_MULT` (`activeBuffs.chilled`) — ZERO custom slow debuffs
 * - `applyClampedKnockback` / `pushHeroDirectional` — ZERO chasm/wall knockback traps
 * - Tier-scaled regular-mob HP (`1.15-1.25x` regular mob baseline — NEVER 3,600 HP bosses!)
 */
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import type { DangerTier, TierTuning } from '../../../shared/balance/pve.js';
import {
  SPECIAL_ENEMY_SPECS,
  type SpecialEnemySpec,
} from '../../../shared/decks/specialEnemies.js';
import {
  TILE_WORLD_SIZE,
  type CombatFloatingEvent,
  type DeathCause,
  type GroundTelegraphState,
  type PlayerState,
  type SpecialEnemyId,
  type TileFeatureState,
} from '../../../shared/protocol.js';
import type { EnemyArchetypeConfig } from './enemyPackAI.js';
import { clampSpawnPointWalkable } from './playerPhysics.js';

export interface SpecialistTelegraphPayload {
  specialistId: SpecialEnemyId;
  moveName: string;
  tileCenterX: number;
  tileCenterZ: number;
  knockbackDist?: number;
  chillSec?: number;
  rootSec?: number;
  revealSec?: number;
  burnSec?: number;
  shoveInward?: boolean;
}

export interface SpecialistEnemyLike {
  id: string;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  aimAngle: number;
  contactDamage: number;
  tier?: DangerTier;
  specialistId?: SpecialEnemyId;
  specialistTitle?: string;
  specialistCooldown?: number;
  attackCooldown: number;
  channeling?: boolean;
  state: string;
}

export interface SpawnSpecialistTelegraphArgs {
  ownerId: string;
  kind: GroundTelegraphState['kind'];
  x: number;
  z: number;
  radius: number;
  ttl: number;
  color: string;
  damage: number;
  cause: DeathCause;
  angle?: number;
  length?: number;
  arcDegrees?: number;
  specialistAttack: SpecialistTelegraphPayload;
}

export interface SpecialistAIHost {
  getPlayers: () => Iterable<PlayerState>;
  getTileFeatures: () => Iterable<TileFeatureState>;
  isPointWalkable: (wx: number, wz: number, radius?: number) => boolean;
  isPointInsideLineHazard: (
    px: number,
    pz: number,
    cx: number,
    cz: number,
    angle: number,
    length: number,
    halfWidth: number
  ) => boolean;
  spawnTelegraph: (args: SpawnSpecialistTelegraphArgs) => string;
  spawnVisualEffect: (
    ownerId: string,
    kind: 'cleave_slash' | 'shield_bash' | 'cinder_nova' | 'caltrop_trap' | 'earthquake_slam',
    x: number,
    z: number,
    aimAngle: number,
    radius: number,
    color: string,
    ttl?: number
  ) => void;
  damagePlayer: (
    player: PlayerState,
    rawDamage: number,
    source: 'enemy',
    attacker: undefined,
    cause?: DeathCause
  ) => void;
  pushHeroDirectional: (hero: PlayerState, dirX: number, dirZ: number, distance: number) => void;
  revealHero: (playerId: string, seconds: number) => void;
  tipBrazierByEnemy: (
    featureId: string,
    originX: number,
    originZ: number,
    aimTargetX?: number,
    aimTargetZ?: number
  ) => boolean;
  pushFloatingEvent: (
    x: number,
    z: number,
    text: string,
    color: string,
    kind: CombatFloatingEvent['kind']
  ) => void;
  mobCause: (en: SpecialistEnemyLike) => DeathCause;
  mobDamage: (en: SpecialistEnemyLike, rawDmg: number) => number;
  clearChannelingByEnemyId: (enemyId: string) => void;
}

export interface SpecialistSpawnStats {
  hp: number;
  contactDamage: number;
  scale: number;
}

/**
 * Computes tier-scaled Specialist stats (`1.15-1.25x` regular mob HP, NEVER a 3,600 HP boss!)
 * while preserving the Meshy rig reuse (`orc`, `miniboss_ogre`, `goblin_archer`, `goblin`).
 */
export function resolveSpecialistSpawnStats(
  spec: SpecialEnemySpec,
  baseCfg: EnemyArchetypeConfig,
  tierTune: TierTuning
): SpecialistSpawnStats {
  const regularBaseHp =
    spec.baseKind === 'miniboss_ogre'
      ? 420
      : spec.baseKind === 'orc'
        ? 360
        : baseCfg.hp;
  const regularBaseDmg =
    spec.baseKind === 'miniboss_ogre'
      ? 22
      : spec.baseKind === 'orc'
        ? 21
        : baseCfg.dmg;
  const baseScale =
    spec.baseKind === 'miniboss_ogre'
      ? 1.38
      : spec.baseKind === 'orc'
        ? 1.24
        : Math.min(1.15, baseCfg.scale * 1.08);

  return {
    hp: Math.round(regularBaseHp * tierTune.hpMult * spec.hpMult),
    contactDamage: Math.round(regularBaseDmg * tierTune.dmgMult),
    scale: Number((baseScale * tierTune.scaleMult).toFixed(2)),
  };
}

function tileCenterOf(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.round(x / TILE_WORLD_SIZE) * TILE_WORLD_SIZE,
    cz: Math.round(z / TILE_WORLD_SIZE) * TILE_WORLD_SIZE,
  };
}

/**
 * Runs one specialist signature ability decision step for a provoked specialist enemy.
 * Returns `true` when a signature telegraphed ability was launched this tick (skip normal attack).
 */
export function stepSpecialistBehavior(
  en: SpecialistEnemyLike,
  target: PlayerState,
  distToTarget: number,
  dt: number,
  host: SpecialistAIHost
): boolean {
  const specialistId = en.specialistId;
  if (!specialistId) return false;
  const spec = SPECIAL_ENEMY_SPECS[specialistId];
  if (!spec) return false;

  en.specialistCooldown = Math.max(0, (en.specialistCooldown ?? 1.2) - dt);
  if (en.specialistCooldown > 0 || en.channeling) return false;

  const { cx: tileCenterX, cz: tileCenterZ } = tileCenterOf(en.homeX, en.homeZ);
  const dur = spec.telegraphSec; // 1.0-1.2s
  const baseDmg = Math.round(host.mobDamage(en, en.contactDamage) * 1.35);

  switch (specialistId) {
    case 'toll_keeper': {
      // Audit Cleave: 1.1s choke rectangle telegraph + 4m clamped knockback
      if (distToTarget > 5.6) return false;
      const aim = Math.atan2(target.x - en.x, target.z - en.z);
      en.aimAngle = aim;
      en.specialistCooldown = spec.cooldownSec;
      en.attackCooldown = Math.max(en.attackCooldown, dur + 0.45);
      en.channeling = true;
      en.state = 'attack';
      const length = 6.0;
      const halfWidth = 2.1;
      host.spawnTelegraph({
        ownerId: en.id,
        kind: 'tidal_edict',
        x: en.x + Math.sin(aim) * (length * 0.5),
        z: en.z + Math.cos(aim) * (length * 0.5),
        radius: halfWidth,
        length,
        angle: aim,
        ttl: dur,
        color: spec.accentColor,
        damage: baseDmg,
        cause: host.mobCause(en),
        specialistAttack: {
          specialistId,
          moveName: spec.signatureMoveName,
          tileCenterX,
          tileCenterZ,
          knockbackDist: 4.0,
        },
      });
      host.pushFloatingEvent(en.x, en.z, 'AUDIT CLEAVE!', spec.accentColor, 'crit');
      return true;
    }

    case 'vault_bailiff': {
      // Foreclosure Slam: 1.2s crescent telegraph shoving trespassers INWARD toward tile center + 1.5s Chill
      if (distToTarget > 5.4) return false;
      const aim = Math.atan2(target.x - en.x, target.z - en.z);
      en.aimAngle = aim;
      en.specialistCooldown = spec.cooldownSec;
      en.attackCooldown = Math.max(en.attackCooldown, dur + 0.5);
      en.channeling = true;
      en.state = 'attack';
      host.spawnTelegraph({
        ownerId: en.id,
        kind: 'shield_slam',
        x: en.x,
        z: en.z,
        radius: 4.8,
        arcDegrees: 140,
        angle: aim,
        ttl: dur,
        color: spec.accentColor,
        damage: Math.round(baseDmg * 1.1),
        cause: host.mobCause(en),
        specialistAttack: {
          specialistId,
          moveName: spec.signatureMoveName,
          tileCenterX,
          tileCenterZ,
          knockbackDist: 3.6,
          chillSec: 1.5,
          shoveInward: true,
        },
      });
      host.pushFloatingEvent(en.x, en.z, 'FORECLOSURE SLAM!', spec.accentColor, 'crit');
      return true;
    }

    case 'gamekeeper': {
      // Flush-Net: 1.0s circle telegraph into brush/bypass -> reveals stealth 2.5s + 1.0s root
      if (distToTarget > 12.0) return false;
      const aim = Math.atan2(target.x - en.x, target.z - en.z);
      en.aimAngle = aim;
      en.specialistCooldown = spec.cooldownSec;
      en.attackCooldown = Math.max(en.attackCooldown, dur + 0.45);
      en.channeling = true;
      en.state = 'attack';
      host.spawnTelegraph({
        ownerId: en.id,
        kind: 'briar_snare',
        x: target.x,
        z: target.z,
        radius: 3.2,
        ttl: dur,
        color: spec.accentColor,
        damage: Math.round(baseDmg * 0.9),
        cause: host.mobCause(en),
        specialistAttack: {
          specialistId,
          moveName: spec.signatureMoveName,
          tileCenterX,
          tileCenterZ,
          revealSec: 2.5,
          rootSec: 1.0,
        },
      });
      host.pushFloatingEvent(en.x, en.z, 'FLUSH-NET VOLLEY!', spec.accentColor, 'crit');
      return true;
    }

    case 'safety_sapper': {
      // Foreman Fizz: can kick nearby ready braziers with symmetric friendly fire AND lobs Citation Flare
      // in the lane opposite an active rhythmic vent!
      if (distToTarget > 11.5) return false;
      let activeVent: TileFeatureState | null = null;
      for (const feat of host.getTileFeatures()) {
        if (
          (feat.kind === 'tippable_brazier' || feat.kind === 'slag_crucible') &&
          feat.phase === 'ready' &&
          Math.hypot(feat.x - en.x, feat.z - en.z) <= 5.0
        ) {
          host.tipBrazierByEnemy(feat.id, en.x, en.z, target.x, target.z);
        }
        if (
          feat.kind === 'rhythmic_hazard' &&
          Math.abs(feat.x - tileCenterX) <= TILE_WORLD_SIZE * 0.5 &&
          Math.abs(feat.z - tileCenterZ) <= TILE_WORLD_SIZE * 0.5 &&
          (feat.phase === 'active' || ((feat.flags ?? 0) & 2) !== 0)
        ) {
          activeVent = feat;
        }
      }

      let flareX = target.x;
      let flareZ = target.z;
      if (activeVent) {
        // Place Citation Flare in the lane opposite the active rhythmic vent
        const ventOffX = activeVent.fxX - tileCenterX;
        const oppX = Math.abs(ventOffX) > 2.0 ? tileCenterX - ventOffX : activeVent.fxX - 6.5;
        const oppZ = activeVent.fxZ;
        const [clampedX, clampedZ] = clampSpawnPointWalkable(
          target.x,
          target.z,
          oppX,
          oppZ,
          0.6,
          (wx, wz, r) => host.isPointWalkable(wx, wz, r)
        );
        flareX = clampedX;
        flareZ = clampedZ;
      }

      en.aimAngle = Math.atan2(flareX - en.x, flareZ - en.z);
      en.specialistCooldown = spec.cooldownSec;
      en.attackCooldown = Math.max(en.attackCooldown, dur + 0.4);
      en.channeling = true;
      en.state = 'attack';
      host.spawnTelegraph({
        ownerId: en.id,
        kind: 'fire_pot',
        x: flareX,
        z: flareZ,
        radius: 3.0,
        ttl: dur,
        color: spec.accentColor,
        damage: baseDmg,
        cause: host.mobCause(en),
        specialistAttack: {
          specialistId,
          moveName: spec.signatureMoveName,
          tileCenterX,
          tileCenterZ,
          burnSec: 2.5,
        },
      });
      host.pushFloatingEvent(en.x, en.z, 'CITATION FLARE!', spec.accentColor, 'crit');
      return true;
    }

    case 'traffic_warden': {
      // Constable Clonk: Right-of-Way Wallop — 1.1s arc telegraph aimed CCW around Roundabout
      // knocking wrong-way cutters back!
      if (distToTarget > 5.4) return false;
      const rx = en.x - tileCenterX;
      const rz = en.z - tileCenterZ;
      const rad = Math.hypot(rx, rz);
      const toTargetX = target.x - en.x;
      const toTargetZ = target.z - en.z;
      const targetAngle = Math.atan2(toTargetX, toTargetZ);
      let aim = targetAngle;
      if (rad > 2.5) {
        // In XZ (N=-Z, E=+X, S=+Z, W=-X), CW tangent is (-rz, +rx), so CCW tangent is (+rz, -rx)
        const ccwX = rz / rad;
        const ccwZ = -rx / rad;
        const tLen = Math.hypot(toTargetX, toTargetZ) || 1;
        const dot = (toTargetX / tLen) * ccwX + (toTargetZ / tLen) * ccwZ;
        // Prefer canonical CCW rotary sweep whenever the offender lies in or near the CCW arc
        if (dot >= -0.15) {
          aim = Math.atan2(ccwX, ccwZ);
        }
      }

      en.aimAngle = aim;
      en.specialistCooldown = spec.cooldownSec;
      en.attackCooldown = Math.max(en.attackCooldown, dur + 0.45);
      en.channeling = true;
      en.state = 'attack';
      host.spawnTelegraph({
        ownerId: en.id,
        kind: 'boss_cleave',
        x: en.x,
        z: en.z,
        radius: 4.5,
        arcDegrees: 120,
        angle: aim,
        ttl: dur,
        color: spec.accentColor,
        damage: baseDmg,
        cause: host.mobCause(en),
        specialistAttack: {
          specialistId,
          moveName: spec.signatureMoveName,
          tileCenterX,
          tileCenterZ,
          knockbackDist: 3.8,
          chillSec: 1.5,
        },
      });
      host.pushFloatingEvent(en.x, en.z, 'RIGHT-OF-WAY WALLOP!', spec.accentColor, 'crit');
      return true;
    }
  }
}

/**
 * Resolves a detonating specialist telegraph (`tg.specialistAttack`), applying clamped knockback,
 * canonical `CHILL_SLOW_MULT`, stealth flush, and roots cleanly.
 */
export function resolveSpecialistTelegraph(
  tg: GroundTelegraphState & {
    damage?: number;
    cause?: DeathCause;
    specialistAttack: SpecialistTelegraphPayload;
  },
  host: SpecialistAIHost
): void {
  const payload = tg.specialistAttack;
  host.clearChannelingByEnemyId(tg.ownerId);
  const dmg = tg.damage ?? 24;
  const aim = tg.angle ?? 0;

  // VFX feedback matching the specialist's telegraph shape
  if (payload.specialistId === 'toll_keeper') {
    host.spawnVisualEffect(tg.ownerId, 'cleave_slash', tg.x, tg.z, aim, tg.radius * 2, tg.color, 0.35);
  } else if (payload.specialistId === 'vault_bailiff') {
    host.spawnVisualEffect(tg.ownerId, 'shield_bash', tg.x, tg.z, aim, tg.radius, tg.color, 0.4);
  } else if (payload.specialistId === 'gamekeeper') {
    host.spawnVisualEffect(tg.ownerId, 'caltrop_trap', tg.x, tg.z, 0, tg.radius, tg.color, 0.45);
  } else if (payload.specialistId === 'safety_sapper') {
    host.spawnVisualEffect(tg.ownerId, 'cinder_nova', tg.x, tg.z, 0, tg.radius, tg.color, 0.45);
  } else {
    host.spawnVisualEffect(tg.ownerId, 'cleave_slash', tg.x, tg.z, aim, tg.radius, tg.color, 0.35);
  }

  for (const s of host.getPlayers()) {
    if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;

    let hit = false;
    if (tg.length !== undefined && tg.length > 0) {
      hit = host.isPointInsideLineHazard(s.x, s.z, tg.x, tg.z, aim, tg.length, tg.radius);
    } else if (tg.arcDegrees !== undefined && tg.arcDegrees > 0) {
      const dx = s.x - tg.x;
      const dz = s.z - tg.z;
      if (Math.hypot(dx, dz) <= tg.radius) {
        const halfArc = ((tg.arcDegrees * Math.PI) / 180) * 0.5;
        let diff = Math.atan2(dx, dz) - aim;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        hit = Math.abs(diff) <= halfArc;
      }
    } else {
      hit = Math.hypot(s.x - tg.x, s.z - tg.z) <= tg.radius;
    }

    if (!hit) continue;

    host.damagePlayer(s, dmg, 'enemy', undefined, tg.cause);

    if (payload.chillSec && payload.chillSec > 0) {
      // Strictly canonical CHILL_SLOW_MULT (0.72) via activeBuffs.chilled
      void CHILL_SLOW_MULT;
      s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, payload.chillSec);
    }
    if (payload.burnSec && payload.burnSec > 0) {
      s.activeBuffs.burning = Math.max(s.activeBuffs.burning, payload.burnSec);
    }
    if (payload.revealSec && payload.revealSec > 0) {
      host.revealHero(s.id, payload.revealSec);
      if ((s.stealthTimer ?? 0) > 0) s.stealthTimer = 0;
    }
    if (payload.rootSec && payload.rootSec > 0) {
      s.rootTimer = Math.max(s.rootTimer ?? 0, payload.rootSec);
      host.pushFloatingEvent(s.x, s.z, 'NETTED & FLUSHED!', '#22c55e', 'status');
    }

    if (payload.knockbackDist && payload.knockbackDist > 0) {
      if (payload.shoveInward) {
        // Vault Bailiff shoves trespassers INWARD toward tile center / back of vault!
        const inX = payload.tileCenterX - s.x;
        const inZ = payload.tileCenterZ - s.z;
        const inLen = Math.hypot(inX, inZ);
        if (inLen > 0.1) {
          host.pushHeroDirectional(s, inX / inLen, inZ / inLen, payload.knockbackDist);
        } else {
          host.pushHeroDirectional(s, Math.sin(aim), Math.cos(aim), payload.knockbackDist);
        }
        host.pushFloatingEvent(s.x, s.z, 'FORECLOSED INWARD!', '#eab308', 'status');
      } else {
        host.pushHeroDirectional(s, Math.sin(aim), Math.cos(aim), payload.knockbackDist);
      }
    }
  }
}
