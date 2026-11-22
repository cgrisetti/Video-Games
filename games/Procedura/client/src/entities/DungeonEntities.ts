import * as THREE from 'three';
import {
  EnemyState,
  GroundTelegraphState,
  HERO_ROSTER,
  LootState,
  OpenExitSlot,
  PlayerState,
  ProjectileState,
  ResourceNodeState,
  ShrineHazardState,
  SpawnerState,
  TILE_WORLD_SIZE,
} from '../../../shared/protocol';

export class SpawnerMesh {
  public readonly root: THREE.Group;
  private readonly coreMesh: THREE.Mesh;
  private readonly hpFillMesh: THREE.Mesh;

  constructor(spawner: SpawnerState) {
    this.root = new THREE.Group();
    this.root.position.set(spawner.x, 0, spawner.z);

    if (spawner.kind === 'goblin_camp') {
      const tentMat = new THREE.MeshStandardMaterial({ color: 0x8c2a1e, roughness: 0.8 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x4f321b, roughness: 0.85 });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.1, 6), tentMat);
      cone.position.y = 1.05;
      cone.castShadow = true;

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6), woodMat);
      pole.position.y = 1.25;

      const skullTotem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.26, 0),
        new THREE.MeshStandardMaterial({
          color: 0xff6b35,
          emissive: 0xd93814,
          emissiveIntensity: 1.4,
        })
      );
      skullTotem.position.y = 2.45;
      this.coreMesh = skullTotem;
      this.root.add(cone, pole, skullTotem);
    } else if (spawner.kind === 'crypt_mound') {
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.88 });
      const mound = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 8), stoneMat);
      mound.scale.set(1.1, 0.55, 1.1);
      mound.position.y = 0.25;
      mound.castShadow = true;

      const obelisk = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.32), stoneMat);
      obelisk.position.set(0, 1.05, -0.2);
      obelisk.rotation.z = 0.08;
      obelisk.castShadow = true;

      const rune = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({
          color: 0x55f2c8,
          emissive: 0x1ea886,
          emissiveIntensity: 1.6,
        })
      );
      rune.position.set(0, 2.25, -0.2);
      this.coreMesh = rune;
      this.root.add(mound, obelisk, rune);
    } else {
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x2f293b, roughness: 0.78 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.18, 10, 24), stoneMat);
      ring.position.y = 1.35;
      ring.castShadow = true;

      const vortex = new THREE.Mesh(
        new THREE.CircleGeometry(0.98, 20),
        new THREE.MeshStandardMaterial({
          color: 0xc24cf6,
          emissive: 0x7b1fa2,
          emissiveIntensity: 1.8,
          side: THREE.DoubleSide,
        })
      );
      vortex.position.y = 1.35;
      this.coreMesh = vortex;
      this.root.add(ring, vortex);
    }

    const bgGeo = new THREE.PlaneGeometry(1.8, 0.22);
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x1a1210, side: THREE.DoubleSide });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.set(0, 2.85, 0);
    bgMesh.rotation.x = -0.55;

    const fillGeo = new THREE.PlaneGeometry(1.72, 0.14);
    const fillMat = new THREE.MeshBasicMaterial({ color: 0xe04836, side: THREE.DoubleSide });
    this.hpFillMesh = new THREE.Mesh(fillGeo, fillMat);
    this.hpFillMesh.position.set(0, 2.85, 0.02);
    this.hpFillMesh.rotation.x = -0.55;

    this.root.add(bgMesh, this.hpFillMesh);
  }

  public sync(spawner: SpawnerState, elapsed: number): void {
    this.coreMesh.rotation.y = elapsed * 2.1;
    const pct = Math.max(0.01, spawner.hp / spawner.maxHp);
    this.hpFillMesh.scale.x = pct;
    this.hpFillMesh.position.x = -0.86 * (1 - pct);
  }
}

export class EnemyMesh {
  public readonly root: THREE.Group;
  private readonly bodyGroup: THREE.Group;
  private readonly hpFillMesh: THREE.Mesh;
  private readonly stunRing: THREE.Mesh;
  private readonly statusRing: THREE.Mesh;
  private readonly statusMat: THREE.MeshBasicMaterial;
  private walkPhase = Math.random() * 6;

  constructor(enemy: EnemyState) {
    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    this.buildEnemySilhouette(enemy);
    this.bodyGroup.scale.setScalar(enemy.scale || 1);

    // Stun indicator ring overhead
    const stunGeo = new THREE.TorusGeometry(0.45 * enemy.scale, 0.05, 6, 16);
    stunGeo.rotateX(Math.PI / 2);
    this.stunRing = new THREE.Mesh(
      stunGeo,
      new THREE.MeshBasicMaterial({ color: 0x70e5ff })
    );
    this.stunRing.position.y = 2.0 * enemy.scale;
    this.stunRing.visible = false;
    this.root.add(this.stunRing);

    // Ground status ring for Burn (Vaelen) or Chill (Mirella)
    const statusGeo = new THREE.RingGeometry(0.48 * enemy.scale, 0.65 * enemy.scale, 20);
    statusGeo.rotateX(-Math.PI / 2);
    this.statusMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    this.statusRing = new THREE.Mesh(statusGeo, this.statusMat);
    this.statusRing.position.y = 0.05;
    this.statusRing.visible = false;
    this.root.add(this.statusRing);

    // Health bar
    const barWidth = enemy.isBoss ? 2.6 : 1.15;
    const barY = (enemy.isBoss ? 2.55 : 1.95) * enemy.scale;
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x16100e, side: THREE.DoubleSide })
    );
    bg.position.set(0, barY, 0);
    bg.rotation.x = -0.55;

    this.hpFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth - 0.06, 0.11),
      new THREE.MeshBasicMaterial({
        color: enemy.isBoss ? 0xf59e0b : 0xd63629,
        side: THREE.DoubleSide,
      })
    );
    this.hpFillMesh.position.set(0, barY, 0.01);
    this.hpFillMesh.rotation.x = -0.55;

    this.root.add(bg, this.hpFillMesh);
    this.root.position.set(enemy.x, 0, enemy.z);
  }

  private buildEnemySilhouette(enemy: EnemyState): void {
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4a3321, roughness: 0.85 });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x7b8088,
      metalness: 0.65,
      roughness: 0.38,
    });

    if (enemy.kind === 'goblin') {
      const skinMat = new THREE.MeshStandardMaterial({ color: 0x4f7835, roughness: 0.78 });
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.65, 10), leatherMat);
      torso.position.y = 0.55;
      torso.castShadow = true;

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 10), skinMat);
      head.position.y = 1.05;

      const earGeo = new THREE.ConeGeometry(0.08, 0.28, 6);
      const earL = new THREE.Mesh(earGeo, skinMat);
      earL.position.set(-0.28, 1.08, 0);
      earL.rotation.z = Math.PI / 2.4;
      const earR = new THREE.Mesh(earGeo, skinMat);
      earR.position.set(0.28, 1.08, 0);
      earR.rotation.z = -Math.PI / 2.4;

      const dagger = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.58), steelMat);
      dagger.position.set(0.32, 0.62, 0.3);

      this.bodyGroup.add(torso, head, earL, earR, dagger);
    } else if (enemy.kind === 'skeleton') {
      const boneMat = new THREE.MeshStandardMaterial({ color: 0xd8ceb8, roughness: 0.65 });
      const ribcage = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 0.78, 8), boneMat);
      ribcage.position.y = 0.72;
      ribcage.castShadow = true;

      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), boneMat);
      skull.position.y = 1.32;

      const scimitar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.78), steelMat);
      scimitar.position.set(0.34, 0.8, 0.35);

      const buckler = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 10), leatherMat);
      buckler.rotation.z = Math.PI / 2;
      buckler.position.set(-0.34, 0.82, 0.18);

      this.bodyGroup.add(ribcage, skull, scimitar, buckler);
    } else if (enemy.kind === 'cultist') {
      const robeMat = new THREE.MeshStandardMaterial({ color: 0x4a1936, roughness: 0.8 });
      const hoodMat = new THREE.MeshStandardMaterial({ color: 0x2b0e20, roughness: 0.8 });
      const robe = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.25, 10), robeMat);
      robe.position.y = 0.62;
      robe.castShadow = true;

      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.48, 10), hoodMat);
      hood.position.y = 1.42;

      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshStandardMaterial({
          color: 0xd946ef,
          emissive: 0xa21caf,
          emissiveIntensity: 1.5,
        })
      );
      orb.position.set(0.32, 0.95, 0.38);

      this.bodyGroup.add(robe, hood, orb);
    } else {
      const skinMat = new THREE.MeshStandardMaterial({
        color: enemy.isBoss ? 0x7d3c28 : 0x485e33,
        roughness: 0.78,
      });
      const armorMat = new THREE.MeshStandardMaterial({
        color: enemy.isBoss ? 0x996528 : 0x3b3530,
        metalness: 0.55,
        roughness: 0.45,
      });

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 1.15, 12), armorMat);
      torso.position.y = 0.85;
      torso.castShadow = true;

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), skinMat);
      head.position.y = 1.65;

      const hornGeo = new THREE.ConeGeometry(0.1, 0.38, 6);
      const hornL = new THREE.Mesh(hornGeo, steelMat);
      hornL.position.set(-0.28, 1.85, 0.1);
      hornL.rotation.z = 0.4;
      const hornR = new THREE.Mesh(hornGeo, steelMat);
      hornR.position.set(0.28, 1.85, 0.1);
      hornR.rotation.z = -0.4;

      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.35, 8), leatherMat);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(0.55, 0.95, 0.45);
      const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.75), steelMat);
      hammerHead.position.set(0.55, 0.95, 1.05);
      hammerHead.castShadow = true;

      this.bodyGroup.add(torso, head, hornL, hornR, handle, hammerHead);
    }
  }

  public sync(enemy: EnemyState, dt: number): void {
    const lerp = Math.min(1, dt * 16);
    this.root.position.x += (enemy.x - this.root.position.x) * lerp;
    this.root.position.z += (enemy.z - this.root.position.z) * lerp;
    this.bodyGroup.rotation.y = enemy.aimAngle;

    if (enemy.state === 'stunned') {
      this.stunRing.visible = true;
      this.stunRing.rotation.z += dt * 6;
    } else {
      this.stunRing.visible = false;
      this.walkPhase += dt * 10;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.1;
    }

    if (enemy.burning) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0xf97316);
    } else if (enemy.chilled) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0x38bdf8);
    } else if (enemy.slowed) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0xfbbf24);
    } else {
      this.statusRing.visible = false;
    }

    const barWidth = enemy.isBoss ? 2.54 : 1.09;
    const pct = Math.max(0.01, enemy.hp / enemy.maxHp);
    this.hpFillMesh.scale.x = pct;
    this.hpFillMesh.position.x = -(barWidth / 2) * (1 - pct);
  }
}

export class ProjectileMesh {
  public readonly root: THREE.Group;
  private readonly kind: ProjectileState['kind'];
  private readonly visualOffset = new THREE.Vector3();
  private visualOffsetTimer = 0;
  private readonly visualOffsetDuration = 0.1;
  private readonly baseY: number;

  constructor(proj: ProjectileState, muzzleOrigin?: THREE.Vector3) {
    this.root = new THREE.Group();
    this.kind = proj.kind;
    this.baseY = muzzleOrigin ? muzzleOrigin.y : 0.75;

    if (muzzleOrigin) {
      this.visualOffset.set(muzzleOrigin.x - proj.x, 0, muzzleOrigin.z - proj.z);
      this.visualOffsetTimer = this.visualOffsetDuration;
      this.root.position.set(muzzleOrigin.x, this.baseY, muzzleOrigin.z);
    } else {
      this.root.position.set(proj.x, this.baseY, proj.z);
    }
    this.root.rotation.y = proj.aimAngle;

    const color = new THREE.Color(proj.color || '#f59e0b');

    if (proj.kind === 'arrow' || proj.kind === 'hunters_mark') {
      const isUlt = proj.kind === 'hunters_mark';
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(isUlt ? 0.065 : 0.032, isUlt ? 0.065 : 0.032, isUlt ? 1.75 : 1.15, 6),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: isUlt ? 2.2 : 1.3,
        })
      );
      shaft.rotation.x = Math.PI / 2;
      this.root.add(shaft);
    } else if (proj.kind === 'ice_shard') {
      const crystal = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 1.05, 6),
        new THREE.MeshStandardMaterial({
          color: 0x7dd3fc,
          emissive: 0x0284c7,
          emissiveIntensity: 1.6,
        })
      );
      crystal.rotation.x = Math.PI / 2;
      this.root.add(crystal);
    } else if (proj.kind === 'fireball' || proj.kind === 'cult_bolt') {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(proj.radius, 12, 12),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 1.8,
        })
      );
      this.root.add(orb);
    } else if (
      proj.kind === 'cleave_slash' ||
      proj.kind === 'unburdened_cleave' ||
      proj.kind === 'shield_bash'
    ) {
      this.root.position.y = 1.05;
      const isWide180 = proj.kind === 'unburdened_cleave';
      const arcAngle = isWide180 ? Math.PI : Math.PI * 0.7;
      // Rotate ring so theta = 0..arcAngle sweeps symmetrically across the +Z forward vector!
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(
          isWide180 ? 1.0 : 0.85,
          proj.radius,
          32,
          1,
          -Math.PI / 2 - arcAngle / 2,
          arcAngle
        ),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isWide180 ? 0.92 : 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      arc.rotation.x = -Math.PI / 2;
      this.root.add(arc);
    } else {
      // frost_nova, cinder_nova, caltrop_trap, earthquake_slam
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.58, proj.radius, 32),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.82,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
    }
  }

  public sync(proj: ProjectileState, dt = 0.016): void {
    if (this.visualOffsetTimer > 0) {
      this.visualOffsetTimer = Math.max(0, this.visualOffsetTimer - dt);
      const t = this.visualOffsetTimer / this.visualOffsetDuration;
      this.root.position.x = proj.x + this.visualOffset.x * t;
      this.root.position.z = proj.z + this.visualOffset.z * t;
    } else {
      this.root.position.x = proj.x;
      this.root.position.z = proj.z;
    }
    this.root.rotation.y = proj.aimAngle;
    if (
      this.kind === 'frost_nova' ||
      this.kind === 'cinder_nova' ||
      this.kind === 'earthquake_slam' ||
      this.kind === 'cleave_slash' ||
      this.kind === 'unburdened_cleave' ||
      this.kind === 'shield_bash'
    ) {
      const progress = 1 - proj.ttl / Math.max(0.05, proj.maxTtl);
      this.root.scale.setScalar(0.55 + progress * 0.65);
    }
  }
}

export class GroundTelegraphMesh {
  public readonly root: THREE.Group;
  private readonly innerDisc: THREE.Mesh;

  constructor(tg: GroundTelegraphState) {
    this.root = new THREE.Group();
    this.root.position.set(tg.x, 0.06, tg.z);

    const col = new THREE.Color(tg.color || '#ef4444');

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.2, tg.radius - 0.14), tg.radius, 36),
      new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;

    this.innerDisc = new THREE.Mesh(
      new THREE.CircleGeometry(tg.radius, 36),
      new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.24,
      })
    );
    this.innerDisc.rotation.x = -Math.PI / 2;

    this.root.add(outerRing, this.innerDisc);
  }

  public sync(tg: GroundTelegraphState): void {
    this.root.position.x = tg.x;
    this.root.position.z = tg.z;
    const progress = Math.max(0.08, 1 - tg.ttl / Math.max(0.1, tg.maxTtl));
    if (tg.kind === 'meteor' || tg.kind === 'boss_smash') {
      this.innerDisc.scale.setScalar(progress);
    } else {
      this.innerDisc.scale.setScalar(1);
    }
  }
}

/**
 * Live client-side ground-plane skillshot telegraph projected from local hero toward mouse raycast point.
 */
export class LocalAimTelegraphMesh {
  public readonly root: THREE.Group;
  private readonly coneMesh: THREE.Mesh;
  private readonly lineMesh: THREE.Mesh;
  private readonly cursorRing: THREE.Group;
  private readonly coneMat: THREE.MeshBasicMaterial;
  private readonly lineMat: THREE.MeshBasicMaterial;
  private readonly cursorMat: THREE.MeshBasicMaterial;

  constructor() {
    this.root = new THREE.Group();

    // 1. Frontal Cone Telegraph (Garrik Cleave)
    this.coneMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
    });
    const coneGeo = new THREE.CircleGeometry(3.4, 24, -Math.PI * 0.33, Math.PI * 0.66);
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.rotateY(-Math.PI / 2);
    this.coneMesh = new THREE.Mesh(coneGeo, this.coneMat);
    this.coneMesh.position.y = 0.04;

    // 2. Directional Line Skillshot Telegraph
    this.lineMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.25,
    });
    const lineGeo = new THREE.PlaneGeometry(0.55, 8.0);
    lineGeo.translate(0, 4.0, 0);
    lineGeo.rotateX(Math.PI / 2);
    this.lineMesh = new THREE.Mesh(lineGeo, this.lineMat);
    this.lineMesh.position.y = 0.04;

    // 3. Ground Cursor Target Reticle at (aimWorldX, aimWorldZ)
    this.cursorRing = new THREE.Group();
    this.cursorMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    });
    const outer = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.25, 28), this.cursorMat);
    outer.rotation.x = -Math.PI / 2;
    const inner = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 16), this.cursorMat);
    inner.rotation.x = -Math.PI / 2;
    this.cursorRing.position.y = 0.05;
    this.cursorRing.add(outer, inner);

    this.root.add(this.coneMesh, this.lineMesh, this.cursorRing);
  }

  public update(
    player: PlayerState | undefined,
    aimWorldX: number,
    aimWorldZ: number,
    aimAngle: number,
    visible: boolean
  ): void {
    this.root.visible = visible;
    if (!visible || !player) return;

    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    const col = new THREE.Color(meta.accentColor);
    this.coneMat.color.copy(col);
    this.lineMat.color.copy(col);
    this.cursorMat.color.copy(col);

    if (player.heroClass === 'garrik') {
      this.coneMesh.visible = true;
      this.lineMesh.visible = false;
      this.coneMesh.position.set(player.x, 0.04, player.z);
      this.coneMesh.rotation.y = aimAngle;
    } else {
      this.coneMesh.visible = false;
      this.lineMesh.visible = true;
      this.lineMesh.position.set(player.x, 0.04, player.z);
      this.lineMesh.rotation.y = aimAngle;
    }

    this.cursorRing.position.set(aimWorldX, 0.05, aimWorldZ);
  }
}

export class LootMesh {
  public readonly root: THREE.Group;

  constructor(loot: LootState) {
    this.root = new THREE.Group();
    this.root.position.set(loot.x, 0.35, loot.z);

    const colorMap: Record<LootState['kind'], number> = {
      xp_orb: 0x60a5fa,
      health_food: 0xef4444,
      gold_pile: 0xfbbf24,
      power_speed: 0x34d399,
      power_damage: 0xf97316,
      power_shield: 0xa855f7,
      tile_scroll: 0x38bdf8,
    };
    const col = colorMap[loot.kind] || 0xfbbf24;

    const mat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: loot.kind === 'tile_scroll' ? 1.85 : 1.3,
      roughness: 0.25,
      metalness: 0.5,
    });

    if (loot.kind === 'tile_scroll') {
      const scrollBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.05, 10), mat);
      scrollBody.rotation.z = Math.PI / 2.6;
      const seal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshStandardMaterial({
          color: 0xfde047,
          emissive: 0xf59e0b,
          emissiveIntensity: 1.8,
        })
      );
      seal.position.y = 0.35;
      this.root.add(scrollBody, seal);
    } else if (loot.kind === 'gold_pile') {
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.18, 12), mat);
      this.root.add(coin);
    } else if (loot.kind === 'health_food') {
      const food = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), mat);
      this.root.add(food);
    } else {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), mat);
      this.root.add(gem);
    }
  }

  public update(elapsed: number): void {
    this.root.rotation.y = elapsed * 2.6;
    this.root.position.y = 0.42 + Math.sin(elapsed * 4) * 0.12;
  }
}

export class ResourceNodeMesh {
  public readonly root: THREE.Group;
  private readonly glowGroup: THREE.Group;
  private readonly ringMesh: THREE.Mesh;

  constructor(node: ResourceNodeState) {
    this.root = new THREE.Group();
    this.root.position.set(node.x, 0, node.z);
    this.glowGroup = new THREE.Group();
    this.root.add(this.glowGroup);

    const ringGeo = new THREE.RingGeometry(1.1, 1.35, 24);
    ringGeo.rotateX(-Math.PI / 2);

    if (node.kind === 'mithril_ore') {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.05, 0),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.82 })
      );
      rock.position.y = 0.65;
      rock.castShadow = true;
      const veinMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xd97706,
        emissiveIntensity: 1.4,
        metalness: 0.8,
        roughness: 0.2,
      });
      const v1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), veinMat);
      v1.position.set(0.45, 1.1, 0.25);
      const v2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), veinMat);
      v2.position.set(-0.4, 0.95, -0.2);
      this.glowGroup.add(rock, v1, v2);
      this.ringMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
      );
    } else if (node.kind === 'sunpetal_herb') {
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.35, 0.8, 8),
        new THREE.MeshStandardMaterial({ color: 0x2f6b35, roughness: 0.8 })
      );
      stem.position.y = 0.4;
      const bloom = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.55, 0),
        new THREE.MeshStandardMaterial({
          color: 0x4ade80,
          emissive: 0x16a34a,
          emissiveIntensity: 1.5,
        })
      );
      bloom.position.y = 1.05;
      this.glowGroup.add(stem, bloom);
      this.ringMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
      );
    } else if (node.kind === 'relic_cache') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.72, 0.82),
        new THREE.MeshStandardMaterial({
          color: 0xeab308,
          emissive: 0xa16207,
          emissiveIntensity: 0.85,
          metalness: 0.75,
          roughness: 0.28,
        })
      );
      box.position.y = 0.38;
      box.castShadow = true;
      const crown = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.8 })
      );
      crown.position.y = 1.25;
      this.glowGroup.add(box, crown);
      this.ringMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
      );
    } else {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(0.55, 1.85, 6),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 1.7,
          roughness: 0.15,
        })
      );
      spire.position.y = 0.95;
      spire.castShadow = true;
      this.glowGroup.add(spire);
      this.ringMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
      );
    }

    this.ringMesh.position.y = 0.06;
    this.root.add(this.ringMesh);
  }

  public sync(node: ResourceNodeState, elapsed: number): void {
    this.root.visible = !node.collected;
    if (!node.collected) {
      this.glowGroup.rotation.y = elapsed * 0.9;
      this.ringMesh.scale.setScalar(0.95 + Math.sin(elapsed * 3.5) * 0.08);
    }
  }
}

export class ShrineHazardMesh {
  public readonly root: THREE.Group;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly coreMesh: THREE.Mesh;

  constructor(shrine: ShrineHazardState) {
    this.root = new THREE.Group();
    this.root.position.set(shrine.x, 0, shrine.z);

    const colorMap: Record<ShrineHazardState['kind'], number> = {
      healing_shrine: 0x4ade80,
      war_drum_shrine: 0xf59e0b,
      cinder_vent: 0xf97316,
      briar_thorns: 0x84cc16,
      arcane_obelisk: 0x38bdf8,
    };
    const col = colorMap[shrine.kind] || 0xfbbf24;

    const ringGeo = new THREE.RingGeometry(shrine.radius - 0.25, shrine.radius, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: shrine.isHazard ? 0.52 : 0.68,
    });
    const ring = new THREE.Mesh(ringGeo, this.ringMat);
    ring.position.y = 0.07;

    const discGeo = new THREE.CircleGeometry(shrine.radius - 0.25, 32);
    discGeo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(
      discGeo,
      new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: shrine.isHazard ? 0.14 : 0.12,
      })
    );
    disc.position.y = 0.05;

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.15, 0.7, 10),
      new THREE.MeshStandardMaterial({ color: 0x3d3834, roughness: 0.85 })
    );
    pedestal.position.y = 0.35;
    pedestal.castShadow = true;

    this.coreMesh = new THREE.Mesh(
      shrine.kind === 'arcane_obelisk'
        ? new THREE.ConeGeometry(0.48, 2.3, 4)
        : new THREE.OctahedronGeometry(0.62, 0),
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );
    this.coreMesh.position.y = 1.65;

    this.root.add(ring, disc, pedestal, this.coreMesh);
  }

  public sync(shrine: ShrineHazardState, elapsed: number): void {
    const ready = shrine.cooldown <= 0.05;
    this.ringMat.opacity = ready ? 0.72 : 0.18;
    this.coreMesh.visible = ready || shrine.isHazard;
    this.coreMesh.rotation.y = elapsed * (shrine.isHazard ? 1.2 : 2.0);
    this.coreMesh.position.y = 1.65 + Math.sin(elapsed * 3.0) * 0.16;
  }
}

export class FrontierGhostMesh {
  public readonly root: THREE.Group;
  public readonly slot: OpenExitSlot;
  private readonly borderMesh: THREE.Mesh;

  constructor(slot: OpenExitSlot) {
    this.slot = slot;
    this.root = new THREE.Group();
    this.root.position.set(slot.gridX * TILE_WORLD_SIZE, 0.22, slot.gridZ * TILE_WORLD_SIZE);

    const planeSize = TILE_WORLD_SIZE - 2.2;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(planeSize, planeSize),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
      })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.userData.frontierSlot = slot;

    const ringOuter = TILE_WORLD_SIZE * 0.47;
    const ringInner = ringOuter - 1.6;
    this.borderMesh = new THREE.Mesh(
      new THREE.RingGeometry(ringInner, ringOuter, 4),
      new THREE.MeshBasicMaterial({
        color: 0x86efac,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
      })
    );
    this.borderMesh.rotation.x = -Math.PI / 2;
    this.borderMesh.rotation.z = Math.PI / 4;

    this.root.add(plane, this.borderMesh);
  }

  public update(elapsed: number): void {
    this.borderMesh.scale.setScalar(0.98 + Math.sin(elapsed * 4) * 0.025);
  }
}
