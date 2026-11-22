import {
  AbilityTriggerPayload,
  HERO_ROSTER,
  HeroAnimState,
  ObstacleData,
  PlayerInputState,
  PlayerState,
  ProjectileState,
} from '../../../shared/protocol.js';
import { EnemyLike, PlayerPhysics } from './playerPhysics.js';

export interface CombatContext {
  enemies: Iterable<EnemyLike>;
  spawners: Iterable<{ id: string; x: number; z: number; hp: number }>;
  otherPlayers: Iterable<PlayerState>;
  isWalkable: (wx: number, wz: number, radius?: number) => boolean;
  damageEnemy: (enemy: EnemyLike, amount: number, attacker: PlayerState) => void;
  damageSpawner: (spawner: { id: string; x: number; z: number; hp: number }, amount: number, attacker: PlayerState) => void;
  spawnProjectile: (opts: {
    ownerId: string;
    kind: ProjectileState['kind'];
    x: number;
    z: number;
    vx: number;
    vz: number;
    aimAngle: number;
    radius: number;
    ttl: number;
    color: string;
    damage: number;
    aoeRadius?: number;
    stunDuration?: number;
    knockback?: number;
    pierceLeft?: number;
    appliesBurn?: boolean;
    appliesChill?: boolean;
    bossMultiplier?: number;
  }) => void;
  spawnVisualEffect: (
    ownerId: string,
    kind: ProjectileState['kind'],
    x: number,
    z: number,
    aimAngle: number,
    radius: number,
    color: string,
    ttl?: number
  ) => void;
  spawnTelegraph: (opts: {
    ownerId: string;
    kind: 'meteor' | 'blizzard' | 'iron_banner' | 'flame_wall' | 'boss_smash' | 'briar_snare' | 'earthquake_shockwave';
    x: number;
    z: number;
    radius: number;
    ttl: number;
    color: string;
  }) => void;
  placeTemporaryObstacle: (
    worldX: number,
    worldZ: number,
    kind: ObstacleData['kind'],
    radius: number,
    durationMs: number
  ) => void;
  interruptBossChanneling: (attacker: PlayerState, centerX: number, centerZ: number, radius: number) => boolean;
  pushFloatingEvent: (
    x: number,
    z: number,
    text: string,
    color: string,
    kind: 'damage' | 'crit' | 'heal' | 'level' | 'card' | 'loot'
  ) => void;
  setPlayerAnimLock: (playerId: string, anim: HeroAnimState, durationSeconds: number) => void;
}

export class AbilityInputHandler {
  private static getClampedGroundTarget(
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
        player.x + Math.sin(player.aimAngle) * Math.min(4, maxRange),
        player.z + Math.cos(player.aimAngle) * Math.min(4, maxRange),
      ];
    }
    const clamped = Math.min(dist, maxRange);
    return [player.x + (dx / dist) * clamped, player.z + (dz / dist) * clamped];
  }

  /**
   * Direct socket trigger handler for KeyQ / KeyW / KeyE / KeyR discrete packets.
   */
  public static handleDiscreteTrigger(
    player: PlayerState,
    payload: AbilityTriggerPayload,
    nextShotEmpowered: { value: boolean },
    ctx: CombatContext
  ): void {
    player.aimAngle = payload.aimAngle;
    const syntheticInput: PlayerInputState = {
      moveX: 0,
      moveZ: 0,
      aimAngle: payload.aimAngle,
      aimWorldX: payload.aimWorldX,
      aimWorldZ: payload.aimWorldZ,
      primaryAttack: false,
      abilityQ: payload.key === 'KeyQ',
      abilityW: payload.key === 'KeyW',
      abilityE: payload.key === 'KeyE',
      abilityR: payload.key === 'KeyR',
      interact: false,
    };
    this.evaluateCombatInput(player, syntheticInput, nextShotEmpowered, ctx);
  }

  /**
   * Authoritative server-side combat evaluation for LMB, KeyQ, KeyW/KeyE, and KeyR.
   */
  public static evaluateCombatInput(
    player: PlayerState,
    input: PlayerInputState,
    nextShotEmpowered: { value: boolean },
    ctx: CombatContext
  ): void {
    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    let dmgMult = player.activeBuffs.damage > 0 ? 1.38 : 1.0;
    if (nextShotEmpowered.value) {
      dmgMult *= 1.35;
    }
    const baseDmg = Math.round(player.attackDamage * dmgMult);

    // ---------------------------------------------------------
    // 1. PRIMARY ATTACK (LMB)
    // ---------------------------------------------------------
    if (input.primaryAttack && player.cooldowns.lmb <= 0) {
      // Garrik's "Overconfident Resilience" boosts Attack Speed by +10% per stack (up to +50% at 5x)
      const atkSpeedDivisor =
        player.heroClass === 'garrik' ? 1 + player.armorStacks * 0.1 : 1.0;
      player.cooldowns.lmb = meta.abilities.lmb.cooldown / atkSpeedDivisor;
      nextShotEmpowered.value = false;

      if (player.heroClass === 'garrik') {
        ctx.setPlayerAnimLock(player.id, 'attack_light', 0.34);
        const slashX = player.x + Math.sin(player.aimAngle) * 1.5;
        const slashZ = player.z + Math.cos(player.aimAngle) * 1.5;
        const radius = player.chosenTalents.includes('garrik_6a') ? 3.5 : 2.8;
        ctx.spawnVisualEffect(
          player.id,
          'cleave_slash',
          slashX,
          slashZ,
          player.aimAngle,
          radius,
          '#f59e0b',
          0.26
        );
        this.applyArcMelee(player, 3.5, (115 * Math.PI) / 180, baseDmg, 0, 0.85, false, ctx);
      } else if (player.heroClass === 'vaelen') {
        ctx.setPlayerAnimLock(player.id, 'attack_light', 0.28);
        const speed = 18.5;
        ctx.spawnProjectile({
          ownerId: player.id,
          kind: 'fireball',
          x: player.x + Math.sin(player.aimAngle) * 0.9,
          z: player.z + Math.cos(player.aimAngle) * 0.9,
          vx: Math.sin(player.aimAngle) * speed,
          vz: Math.cos(player.aimAngle) * speed,
          aimAngle: player.aimAngle,
          radius: 0.38,
          ttl: 1.2,
          color: '#f97316',
          damage: baseDmg,
          aoeRadius: 2.1,
          knockback: 0.6,
          pierceLeft: 1,
          appliesBurn: true,
        });
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'aim_snipe', 0.28);
        const speed = player.chosenTalents.includes('lyra_6a') ? 26.5 : 22.5;
        ctx.spawnProjectile({
          ownerId: player.id,
          kind: 'arrow',
          x: player.x + Math.sin(player.aimAngle) * 0.85,
          z: player.z + Math.cos(player.aimAngle) * 0.85,
          vx: Math.sin(player.aimAngle) * speed,
          vz: Math.cos(player.aimAngle) * speed,
          aimAngle: player.aimAngle,
          radius: 0.35,
          ttl: 1.15,
          color: '#a3e635',
          damage: baseDmg,
          knockback: 0.35,
          pierceLeft: 3,
          bossMultiplier: player.chosenTalents.includes('lyra_2a') ? 1.35 : 1.0,
        });
      } else {
        ctx.setPlayerAnimLock(player.id, 'attack_light', 0.28);
        const speed = 20.0;
        ctx.spawnProjectile({
          ownerId: player.id,
          kind: 'ice_shard',
          x: player.x + Math.sin(player.aimAngle) * 0.85,
          z: player.z + Math.cos(player.aimAngle) * 0.85,
          vx: Math.sin(player.aimAngle) * speed,
          vz: Math.cos(player.aimAngle) * speed,
          aimAngle: player.aimAngle,
          radius: 0.38,
          ttl: 1.2,
          color: '#38bdf8',
          damage: baseDmg,
          aoeRadius: 1.8,
          knockback: 0.3,
          pierceLeft: 1,
          appliesChill: true,
        });
      }
    }

    // ---------------------------------------------------------
    // 2. ABILITY 1 (KeyQ)
    // ---------------------------------------------------------
    if (input.abilityQ && player.cooldowns.q <= 0) {
      let qCd = meta.abilities.q.cooldown;
      if (player.heroClass === 'garrik' && player.chosenTalents.includes('garrik_2b')) {
        qCd = Math.max(4.0, qCd - 2.0);
      }
      player.cooldowns.q = qCd;

      if (player.heroClass === 'garrik') {
        // ABILITY 1 (Q): "Shield-less Charge" / Heavy Rush
        // Dash 12 units forward, 80 base physical damage (+scaling), knockback & 0.5s stun, ending in shoulder bash!
        ctx.setPlayerAnimLock(player.id, 'attack_heavy', 0.48);
        const chargeDamage = Math.round((80 + (player.attackDamage - 42) * 1.1) * dmgMult);
        const hitEnemyIds = new Set<string>();
        const hitSpawnerIds = new Set<string>();
        const bashRadius = player.chosenTalents.includes('garrik_2b') ? 2.1 : 1.65;

        const result = PlayerPhysics.performSweptDash(
          player,
          player.aimAngle,
          12.0,
          (wx, wz, r) => ctx.isWalkable(wx, wz, r),
          (sx, sz) => {
            for (const en of ctx.enemies) {
              if (hitEnemyIds.has(en.id)) continue;
              if (Math.hypot(en.x - sx, en.z - sz) <= bashRadius + 0.55 * en.scale) {
                hitEnemyIds.add(en.id);
                ctx.damageEnemy(en, chargeDamage, player);
                en.state = 'stunned';
                en.stunTimer = Math.max(en.stunTimer, 0.5);
                // Knockback along charge vector
                const kx = en.x + Math.sin(player.aimAngle) * 2.2;
                const kz = en.z + Math.cos(player.aimAngle) * 2.2;
                if (ctx.isWalkable(kx, kz, 0.45)) {
                  en.x = kx;
                  en.z = kz;
                }
              }
            }
            for (const sp of ctx.spawners) {
              if (hitSpawnerIds.has(sp.id)) continue;
              if (Math.hypot(sp.x - sx, sp.z - sz) <= bashRadius + 0.9) {
                hitSpawnerIds.add(sp.id);
                ctx.damageSpawner(sp, chargeDamage, player);
              }
            }
          }
        );

        // Ending Shoulder Bash burst VFX
        const bashX = result.endX + Math.sin(player.aimAngle) * 1.1;
        const bashZ = result.endZ + Math.cos(player.aimAngle) * 1.1;
        ctx.spawnVisualEffect(
          player.id,
          'shield_bash',
          bashX,
          bashZ,
          player.aimAngle,
          2.9,
          '#ef4444',
          0.32
        );
        ctx.pushFloatingEvent(
          result.endX,
          result.endZ,
          result.hitWall ? 'SHIELD-LESS CHARGE • WALL BASH!' : 'SHIELD-LESS CHARGE!',
          '#f87171',
          'crit'
        );
      } else if (player.heroClass === 'vaelen') {
        ctx.setPlayerAnimLock(player.id, 'cast', 0.35);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 9.0);
        ctx.spawnVisualEffect(player.id, 'cinder_nova', tx, tz, 0, 3.4, '#f97316', 0.32);
        const novaDmg = Math.round(baseDmg * 1.35);
        const spawnerMult = player.chosenTalents.includes('vaelen_2a') ? 2.25 : 1.75;

        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - tx, en.z - tz) <= 3.5) {
            ctx.damageEnemy(en, novaDmg, player);
          }
        }
        for (const sp of ctx.spawners) {
          if (Math.hypot(sp.x - tx, sp.z - tz) <= 3.7) {
            ctx.damageSpawner(sp, Math.round(novaDmg * spawnerMult), player);
          }
        }
        ctx.pushFloatingEvent(tx, tz, 'Cinder Nova!', '#fb923c', 'crit');
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'toss_herb', 0.36);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 8.5);
        const radius = player.chosenTalents.includes('lyra_2b') ? 3.8 : 3.2;
        ctx.spawnVisualEffect(player.id, 'caltrop_trap', tx, tz, 0, radius, '#4ade80', 0.35);
        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - tx, en.z - tz) <= radius) {
            ctx.damageEnemy(en, Math.round(baseDmg * 1.2), player);
            en.state = 'stunned';
            en.stunTimer = 2.2;
          }
        }
        for (const other of ctx.otherPlayers) {
          if (other.id !== player.id && Math.hypot(other.x - tx, other.z - tz) <= radius) {
            other.activeBuffs.chilled = 2.4;
            player.score.sabotagePlays += 1;
          }
        }
        if (player.chosenTalents.includes('lyra_2b')) {
          player.activeBuffs.speed = Math.max(player.activeBuffs.speed, 3.0);
        }
        ctx.pushFloatingEvent(tx, tz, 'Briar Snare!', '#4ade80', 'crit');
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast', 0.35);
        const ringDmg = Math.round(
          baseDmg * (player.chosenTalents.includes('mirella_6a') ? 1.65 : 1.25)
        );
        ctx.spawnVisualEffect(player.id, 'frost_nova', player.x, player.z, 0, 4.2, '#38bdf8', 0.32);
        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - player.x, en.z - player.z) <= 4.3) {
            en.state = 'stunned';
            en.stunTimer = 2.0;
            ctx.damageEnemy(en, ringDmg, player);
          }
        }
        ctx.pushFloatingEvent(player.x, player.z, 'Frost Ring!', '#38bdf8', 'crit');
      }
    }

    // ---------------------------------------------------------
    // 3. ABILITY 2 (KeyW in MOBA mode OR KeyE / RMB / Shift)
    // ---------------------------------------------------------
    const triggerAbility2 = Boolean(input.abilityE || input.abilityW);
    if (triggerAbility2 && player.cooldowns.e <= 0) {
      let eCd = meta.abilities.e.cooldown;
      if (player.heroClass === 'lyra' && player.chosenTalents.includes('lyra_4b')) {
        eCd -= 1.3;
      }
      player.cooldowns.e = eCd;

      if (player.heroClass === 'garrik') {
        // ABILITY 2 (W / E / RMB): "The Unburdened Cleave"
        // Wide 180-degree forward warhammer arc, 120 base damage, applies 15% slow, 4-second cooldown!
        ctx.setPlayerAnimLock(player.id, 'attack_heavy', 0.44);
        const cleaveDmg = Math.round((120 + (player.attackDamage - 42) * 1.4) * dmgMult);
        const slashX = player.x + Math.sin(player.aimAngle) * 1.3;
        const slashZ = player.z + Math.cos(player.aimAngle) * 1.3;

        ctx.spawnVisualEffect(
          player.id,
          'unburdened_cleave',
          slashX,
          slashZ,
          player.aimAngle,
          4.2,
          '#fbbf24',
          0.46
        );
        this.applyArcMelee(player, 4.2, Math.PI, cleaveDmg, 0, 1.35, true, ctx);
        ctx.pushFloatingEvent(
          slashX,
          slashZ,
          'THE UNBURDENED CLEAVE!',
          '#fde047',
          'crit'
        );
      } else if (player.heroClass === 'vaelen') {
        ctx.setPlayerAnimLock(player.id, 'cast', 0.35);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 8.5);
        ctx.placeTemporaryObstacle(tx, tz, 'flame_wall', 1.35, 6000);
        ctx.spawnTelegraph({
          ownerId: player.id,
          kind: 'flame_wall',
          x: tx,
          z: tz,
          radius: 2.7,
          ttl: 6.0,
          color: '#f97316',
        });
        if (player.chosenTalents.includes('vaelen_2b')) {
          player.activeBuffs.speed = Math.max(player.activeBuffs.speed, 4.0);
        }
        ctx.pushFloatingEvent(tx, tz, 'Flame Wall!', '#f97316', 'card');
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'vault', 0.34);
        const oldX = player.x;
        const oldZ = player.z;
        PlayerPhysics.performSweptDash(player, player.aimAngle, 4.8, (wx, wz, r) =>
          ctx.isWalkable(wx, wz, r)
        );
        player.activeBuffs.speed = Math.max(player.activeBuffs.speed, 2.8);
        nextShotEmpowered.value = true;
        if (player.chosenTalents.includes('lyra_4b')) {
          ctx.spawnVisualEffect(player.id, 'caltrop_trap', oldX, oldZ, 0, 2.6, '#4ade80', 0.35);
        }
        ctx.pushFloatingEvent(player.x, player.z, 'Vault Dash!', '#4ade80', 'crit');
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast', 0.35);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 8.5);
        const durationMs = player.chosenTalents.includes('mirella_2b') ? 12000 : 8000;
        ctx.placeTemporaryObstacle(tx, tz, 'glacial_pillar', 1.35, durationMs);
        ctx.spawnVisualEffect(player.id, 'frost_nova', tx, tz, 0, 2.8, '#7dd3fc', 0.3);
        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - tx, en.z - tz) <= 3.0 && player.chosenTalents.includes('mirella_2b')) {
            ctx.damageEnemy(en, Math.round(baseDmg * 1.15), player);
          }
        }
        ctx.pushFloatingEvent(tx, tz, 'Glacial Pillar!', '#7dd3fc', 'card');
      }
    }

    // ---------------------------------------------------------
    // 4. ULTIMATE ABILITY (KeyR)
    // ---------------------------------------------------------
    // Thane Garrik's Earthquake Slam is immediately usable (or Lv.5 for other heroes) so players can unleash his signature kit!
    const ultUnlocked = player.heroClass === 'garrik' || player.level >= 5;
    if (input.abilityR && ultUnlocked && player.cooldowns.r <= 0) {
      let rCd = meta.abilities.r.cooldown;
      if (player.heroClass === 'garrik' && player.chosenTalents.includes('garrik_6b')) {
        rCd = Math.max(30, rCd - 15);
      }
      player.cooldowns.r = rCd;

      if (player.heroClass === 'garrik') {
        // ULTIMATE (R): "Earthquake Slam"
        // Leap & slam warhammer down -> 8-unit radius shockwave, 350 base hybrid damage, 1.5s stun, interrupts boss channeling!
        ctx.setPlayerAnimLock(player.id, 'skill_slam', 0.72);
        const radius = player.chosenTalents.includes('garrik_6b') ? 10.0 : 8.0;
        const ultDmg = Math.round((350 + (player.attackDamage - 42) * 2.2) * dmgMult);

        ctx.spawnVisualEffect(
          player.id,
          'earthquake_slam',
          player.x,
          player.z,
          0,
          radius,
          '#f97316',
          0.65
        );
        ctx.spawnTelegraph({
          ownerId: player.id,
          kind: 'earthquake_shockwave',
          x: player.x,
          z: player.z,
          radius,
          ttl: 0.75,
          color: '#f59e0b',
        });

        // Interrupt Boss Channeling if the Miniboss is inside the 8-unit shockwave!
        const interrupted = ctx.interruptBossChanneling(player, player.x, player.z, radius);

        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - player.x, en.z - player.z) <= radius) {
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, 1.5);
            ctx.damageEnemy(en, ultDmg, player);
          }
        }
        for (const sp of ctx.spawners) {
          if (Math.hypot(sp.x - player.x, sp.z - player.z) <= radius) {
            ctx.damageSpawner(sp, ultDmg, player);
          }
        }
        for (const other of ctx.otherPlayers) {
          if (
            other.id !== player.id &&
            Math.hypot(other.x - player.x, other.z - player.z) <= radius
          ) {
            other.activeBuffs.chilled = 1.5;
            player.score.sabotagePlays += 1;
          }
        }

        ctx.pushFloatingEvent(
          player.x,
          player.z,
          interrupted
            ? 'EARTHQUAKE SLAM • BOSS INTERRUPTED!'
            : 'ULTIMATE: EARTHQUAKE SLAM!',
          '#fde047',
          'crit'
        );
      } else if (player.heroClass === 'vaelen') {
        ctx.setPlayerAnimLock(player.id, 'cast', 0.45);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 11.5);
        ctx.spawnTelegraph({
          ownerId: player.id,
          kind: 'meteor',
          x: tx,
          z: tz,
          radius: 5.2,
          ttl: 1.0,
          color: '#ef4444',
        });
        ctx.pushFloatingEvent(tx, tz, 'ULTIMATE: METEOR CALL INCOMING!', '#f97316', 'crit');
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'aim_snipe', 0.42);
        const speed = 30.0;
        ctx.spawnProjectile({
          ownerId: player.id,
          kind: 'hunters_mark',
          x: player.x + Math.sin(player.aimAngle) * 0.9,
          z: player.z + Math.cos(player.aimAngle) * 0.9,
          vx: Math.sin(player.aimAngle) * speed,
          vz: Math.cos(player.aimAngle) * speed,
          aimAngle: player.aimAngle,
          radius: 0.65,
          ttl: 1.2,
          color: '#fde047',
          damage: Math.round(115 + baseDmg * 1.4),
          stunDuration: 1.5,
          knockback: 1.2,
          pierceLeft: 4,
          bossMultiplier: 2.2,
        });
        if (player.chosenTalents.includes('lyra_6b')) {
          player.cooldowns.e = 0;
        }
        ctx.pushFloatingEvent(player.x, player.z, 'ULTIMATE: HUNTER’S MARK!', '#fde047', 'crit');
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast', 0.45);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 10.5);
        ctx.spawnTelegraph({
          ownerId: player.id,
          kind: 'blizzard',
          x: tx,
          z: tz,
          radius: 6.0,
          ttl: 5.0,
          color: '#38bdf8',
        });
        if (player.chosenTalents.includes('mirella_6b')) {
          player.activeBuffs.shield = Math.max(player.activeBuffs.shield, 5.0);
        }
        ctx.pushFloatingEvent(tx, tz, 'ULTIMATE: BLIZZARD TEMPEST!', '#38bdf8', 'crit');
      }
    }
  }

  private static applyArcMelee(
    attacker: PlayerState,
    range: number,
    arcRadians: number,
    damage: number,
    stunDuration: number,
    knockback: number,
    apply15PctSlow: boolean,
    ctx: CombatContext
  ): void {
    const dirX = Math.sin(attacker.aimAngle);
    const dirZ = Math.cos(attacker.aimAngle);
    const cosHalfArc = Math.cos(arcRadians / 2);

    for (const en of ctx.enemies) {
      const dx = en.x - attacker.x;
      const dz = en.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.6 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.35) {
          ctx.damageEnemy(en, damage, attacker);
          if (stunDuration > 0) {
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, stunDuration);
          }
          if (apply15PctSlow) {
            en.slowTimer = Math.max(en.slowTimer, 3.5);
            en.slowed = true;
          }
          if (knockback > 0) {
            const kx = en.x + (dx / dist) * knockback;
            const kz = en.z + (dz / dist) * knockback;
            if (ctx.isWalkable(kx, kz, 0.45)) {
              en.x = kx;
              en.z = kz;
            }
          }
        }
      }
    }

    const spawnerMult = attacker.chosenTalents.includes('garrik_2a') ? 1.35 : 1.0;
    for (const sp of ctx.spawners) {
      const dx = sp.x - attacker.x;
      const dz = sp.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.95 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.55) {
          ctx.damageSpawner(sp, Math.round(damage * spawnerMult), attacker);
        }
      }
    }
  }
}
