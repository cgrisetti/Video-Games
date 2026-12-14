import * as THREE from 'three';
import {
  CardinalDir,
  DeckThemeId,
  EnemyState,
  GroundTelegraphState,
  HERO_ROSTER,
  LootState,
  OpenExitSlot,
  PlayableBiome,
  PlayerState,
  PokerCardRole,
  ProjectileState,
  ResourceNodeState,
  ShrineHazardState,
  SpawnerState,
  SpecialEnemyId,
  TILE_WORLD_SIZE,
  TileLateGameDynamic,
  TileTier,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol';
import { TOPOLOGY_MASK, type TopologyWallMaterialKind } from '../../../shared/tileTopology';
import {
  type EnemyVariantSpec,
  getChampionVisualSpec,
  getEncounterDisplayName,
  getEnemyVariant,
} from '../../../shared/decks/enemyVariants';
import { SPECIAL_ENEMY_SPECS } from '../../../shared/decks/specialEnemies';
import { skillMod } from '../../../shared/skillTrees';
import { getMatchDeckId } from '../art/GroundSurfaces';
import { SetPieceName, SetPieces } from '../scene/SetPieces';
import { claimRingColor } from './lootClaim';
import {
  DedicatedWorldBossInstance,
  ENEMY_MODEL_HEIGHT,
  EnemyModels,
  EnemyRig,
} from '../three/EnemyModels';
import {
  MIXAMO_GEAR_BONES,
  type SpecialistGearAttachment,
  applySelectiveEnemyTint,
  buildBrinemantleSilhouette,
  createSpecialistGearAttachment,
} from '../three/EnemyGearSockets';
import { HeroAimPreview, type AimPreviewSlot } from './HeroAimPreview';
import { SpawnerHealthBar } from './SpawnerHealthBar';
import {
  type BlueprintCardInput,
  type TileBlueprintAnalysis,
  TileBlueprintPreview,
  type TileBlueprintContext,
} from '../scene/TileBlueprintPreview';
import { PropModelName, PropModels, glowOrb, ownMaterials, tintPaleCloth } from '../three/PropModels';
import {
  buildAuditorTakeoverVisual,
  buildBlizzardStorm3D,
  buildBriarPodMesh,
  buildCurtainCallStage,
  buildDeniedInkDecal,
  buildEmergencyWardStructures,
  buildFireboltCometMesh,
  buildFletchedArrowMesh,
  buildForm12BStampMesh,
  buildGiantBrassVaultMesh,
  buildGildedUrnMesh,
  buildGoldCoinFountain,
  buildIceCrystalLanceMesh,
  buildIceSpireCluster,
  buildInternBoltMesh,
  buildLeechAndLintBoltMesh,
  buildSalveJarMesh,
  buildShadowAfterimageClone,
  buildSteamerTrunkMesh,
  buildVaultDashTrailMesh,
  getSoftGlowParticleTexture,
} from '../three/HeroAbilityMeshes';
import { buildFrozenEncasementShell } from '../three/FrostVfx';

let viewerLocalTeam: PlayerState['team'] | null = null;
const viewerHeroPositions = new Map<string, { x: number; z: number; alive: boolean }>();
const viewerHeroBedsideArc = new Map<string, number>();

export function updateViewerContext(
  player: PlayerState,
  isLocal: boolean,
  localTeam?: PlayerState['team'] | null
): void {
  if (localTeam) {
    viewerLocalTeam = localTeam;
  } else if (isLocal && player.team) {
    viewerLocalTeam = player.team;
  }
  viewerHeroPositions.set(player.id, {
    x: player.x,
    z: player.z,
    alive: player.respawnTimer <= 0 && !player.extracted,
  });
  if (player.heroClass === 'bedpania') {
    viewerHeroBedsideArc.set(player.id, 110 + skillMod(player, 'bedsideArcBonus'));
  } else {
    viewerHeroBedsideArc.delete(player.id);
  }
}

export function setViewerLocalTeam(team: PlayerState['team'] | null): void {
  viewerLocalTeam = team;
}

export function getViewerLocalTeam(): PlayerState['team'] | null {
  return viewerLocalTeam;
}

export function isAnyHeroNear(x: number, z: number, radius: number): boolean {
  const r2 = radius * radius;
  for (const pos of viewerHeroPositions.values()) {
    if (!pos.alive) continue;
    const dx = pos.x - x;
    const dz = pos.z - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

export function clearViewerContext(): void {
  viewerLocalTeam = null;
  viewerHeroPositions.clear();
  viewerHeroBedsideArc.clear();
}

const STATUS_BADGE_CACHE = new Map<string, THREE.SpriteMaterial>();
const ENEMY_NAMEPLATE_CACHE = new Map<string, THREE.SpriteMaterial>();

function getEnemyNameplateMaterial(
  displayName: string,
  accentColorHex: number
): THREE.SpriteMaterial {
  const key = `${displayName}_${accentColorHex.toString(16)}`;
  const cached = ENEMY_NAMEPLATE_CACHE.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
    ENEMY_NAMEPLATE_CACHE.set(key, mat);
    return mat;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 48);

  const hexStr = `#${accentColorHex.toString(16).padStart(6, '0')}`;
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(8, 10, 14, 0.92)';
  ctx.strokeText(displayName, 128, 25);
  ctx.fillStyle = hexStr;
  ctx.fillText(displayName, 128, 25);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  ENEMY_NAMEPLATE_CACHE.set(key, mat);
  return mat;
}

/**
 * World-space nameplate + subtle antique-brass heraldic badge for Wave B Card Specialists.
 * Cleanly distinct from generic mob text and Tier III elite gold crowns.
 */
function getSpecialistNameplateMaterial(
  displayName: string,
  specialistTitle: string,
  accentColor: string
): THREE.SpriteMaterial {
  const key = `specialist_${displayName}_${specialistTitle}_${accentColor}`;
  const cached = ENEMY_NAMEPLATE_CACHE.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
    ENEMY_NAMEPLATE_CACHE.set(key, mat);
    return mat;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 84;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Soot-slate plaque with beveled antique-brass border (#120E0A + #c8a165)
  const padX = 14;
  const padY = 8;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const r = 10;

  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  ctx.fillStyle = 'rgba(18, 14, 10, 0.9)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#c8a165';
  ctx.stroke();

  // Subtle top brass accent bar matching specialist palette
  ctx.fillStyle = accentColor || '#d4a857';
  ctx.fillRect(padX + 12, padY + 2, w - 24, 3);

  // Line 1: Brass heraldic diamond + specialist name
  ctx.font = '700 22px Cinzel, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(8, 6, 4, 0.95)';
  const topLine = `◆ ${displayName}`;
  ctx.strokeText(topLine, canvas.width / 2, 31, w - 20);
  ctx.fillStyle = '#fff1d6';
  ctx.fillText(topLine, canvas.width / 2, 31, w - 20);

  // Line 2: Readable satirical specialist title
  if (specialistTitle) {
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.lineWidth = 2.5;
    ctx.strokeText(specialistTitle, canvas.width / 2, 57, w - 24);
    ctx.fillStyle = '#d9b574';
    ctx.fillText(specialistTitle, canvas.width / 2, 57, w - 24);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  ENEMY_NAMEPLATE_CACHE.set(key, mat);
  return mat;
}

function getStatusBadgeMaterial(
  label: string,
  bgColor: string,
  textColor: string
): THREE.SpriteMaterial {
  const key = `${label}_${bgColor}_${textColor}`;
  const cached = STATUS_BADGE_CACHE.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
    STATUS_BADGE_CACHE.set(key, mat);
    return mat;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  // Pill badge background
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(14, 10, 228, 44, 18);
  ctx.fill();
  ctx.strokeStyle = textColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  ctx.fillText(label, 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  STATUS_BADGE_CACHE.set(key, mat);
  return mat;
}

/** Monster camps and shrines are drawn a little larger than life so they read as targets. */
const CAMP_PROP_SCALE = 1.35;
const SHRINE_PROP_SCALE = 1.3;

function disposeObjectMaterials(mat: THREE.Material | THREE.Material[] | undefined): void {
  if (!mat) return;
  if (Array.isArray(mat)) {
    for (const m of mat) m.dispose();
  } else {
    mat.dispose();
  }
}

function disposeMeshTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const anyObj = obj as THREE.Mesh & THREE.Points & THREE.Line;
    if (!anyObj.isMesh && !anyObj.isPoints && !anyObj.isLine) return;
    anyObj.geometry?.dispose();
    disposeObjectMaterials(anyObj.material);
  });
}

export class SpawnerMesh {
  public readonly root: THREE.Group;
  private readonly coreMesh: THREE.Mesh;
  private readonly healthBar: SpawnerHealthBar;
  private readonly spawnBeaconRing: THREE.Mesh;
  private readonly spawnBeaconMat: THREE.MeshBasicMaterial;
  private anchorBeam: THREE.Mesh | null = null;
  private anchorBeamMat: THREE.MeshBasicMaterial | null = null;
  private anchorSigil: THREE.Mesh | null = null;

  constructor(spawner: SpawnerState) {
    this.root = new THREE.Group();
    this.root.position.set(spawner.x, 0, spawner.z);

    // Goblin war-totem camp, crypt obelisk, or cult portal arch
    const camp = SetPieces.create(
      spawner.kind === 'goblin_camp' ? 'war_totem' : spawner.kind === 'crypt_mound' ? 'crypt_obelisk' : 'cult_arch'
    );
    // Stable facing per camp so neighbours do not line up like a parade
    let facing = 0;
    for (let i = 0; i < spawner.id.length; i++) facing = (facing * 31 + spawner.id.charCodeAt(i)) >>> 0;
    camp.group.rotation.y = ((facing % 100) / 100 - 0.5) * 1.2;
    camp.group.scale.setScalar(CAMP_PROP_SCALE);
    this.root.add(camp.group);
    // The glowing part (eyes, runes, portal) pulses instead of spinning
    this.coreMesh = camp.glow ?? new THREE.Mesh();

    this.healthBar = new SpawnerHealthBar(spawner, {
      isHeroNear: (x, z, radius) => isAnyHeroNear(x, z, radius),
    });
    this.healthBar.mount(this.root);

    // Pulsing spawn beacon ring under every active spawner for clear visual readability
    const beaconGeo = new THREE.RingGeometry(1.35, 1.65, 28);
    beaconGeo.rotateX(-Math.PI / 2);
    this.spawnBeaconMat = new THREE.MeshBasicMaterial({
      color:
        spawner.kind === 'crypt_mound'
          ? 0x55f2c8
          : spawner.kind === 'cult_portal'
            ? 0xc084fc
            : 0xf97316,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.spawnBeaconRing = new THREE.Mesh(beaconGeo, this.spawnBeaconMat);
    this.spawnBeaconRing.position.y = 0.05;
    this.root.add(this.spawnBeaconRing);

    // Fog Anchor: tall violet beacon + ground sigil so players instantly know
    // "destroy this to banish the Abyssal Fog".
    if (spawner.isFogAnchor) {
      this.anchorBeamMat = new THREE.MeshBasicMaterial({
        color: 0xc026d3,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.anchorBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.7, 26, 14, 1, true),
        this.anchorBeamMat
      );
      this.anchorBeam.position.y = 13;
      this.anchorBeam.renderOrder = 30;

      const sigilGeo = new THREE.RingGeometry(1.7, 2.05, 36);
      sigilGeo.rotateX(-Math.PI / 2);
      this.anchorSigil = new THREE.Mesh(
        sigilGeo,
        new THREE.MeshBasicMaterial({
          color: 0xe879f9,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      this.anchorSigil.position.y = 0.06;
      this.root.add(this.anchorBeam, this.anchorSigil);
    }
  }

  public sync(
    spawner: SpawnerState,
    elapsed: number,
    cameraQuat?: THREE.Quaternion,
    heroInRange?: boolean
  ): void {
    this.coreMesh.visible = Math.sin(elapsed * 23 + spawner.x) > -0.93; // an occasional flicker
    this.healthBar.sync(spawner, elapsed, cameraQuat, heroInRange);

    this.spawnBeaconRing.rotation.z = elapsed * 0.7;
    const beaconPulse = 1 + Math.sin(elapsed * 3.0) * 0.08;
    this.spawnBeaconRing.scale.setScalar(beaconPulse);
    this.spawnBeaconMat.opacity = 0.34 + Math.sin(elapsed * 3.0) * 0.16;

    if (this.anchorBeam && this.anchorBeamMat) {
      this.anchorBeamMat.opacity = 0.3 + Math.sin(elapsed * 3.2) * 0.14;
      this.anchorBeam.rotation.y = elapsed * 0.8;
    }
    if (this.anchorSigil) {
      this.anchorSigil.rotation.y = -elapsed * 0.9;
      this.anchorSigil.scale.setScalar(1 + Math.sin(elapsed * 2.4) * 0.06);
    }
  }

  public beginDestroy(): void {
    this.healthBar.beginDestroy();
  }

  public dispose(): void {
    this.healthBar.dispose();
    disposeMeshTree(this.root);
  }
}

// ---- Enemy animation tunables ----------------------------------------------------------------
/** Seconds an enemy takes to climb out of its arrival portal (matches the server's telegraph). */
const ENEMY_SPAWN_RISE_SEC = 1.2;
/** A slain enemy topples for this long, then sinks away for the rest of ENEMY_DEATH_SEC. */
const ENEMY_DEATH_FALL_SEC = 0.4;
export const ENEMY_DEATH_SEC = 0.9;
/** How long the strike lunge and the hit flinch take to fade. */
const ENEMY_STRIKE_FADE_SEC = 0.3;
const ENEMY_FLINCH_FADE_SEC = 0.22;

export class EnemyMesh {
  public readonly root: THREE.Group;
  public readonly deckId: DeckThemeId;
  public readonly variantSpec: EnemyVariantSpec | null;
  public readonly displayName: string;
  public readonly specialistId: SpecialEnemyId | null;
  public readonly specialistTitle: string | null;
  private readonly bodyGroup: THREE.Group;
  private fallbackSpecialistAttachment: SpecialistGearAttachment | null = null;
  private readonly hpBarGroup: THREE.Group;
  private readonly hpFillMesh: THREE.Mesh;
  private readonly hpTrailMesh: THREE.Mesh;
  private readonly barInnerWidth: number;
  private trailPct = 1;
  private readonly windupRing: THREE.Mesh;
  private readonly windupMat: THREE.MeshBasicMaterial;
  private readonly stunRing: THREE.Mesh;
  private readonly statusRing: THREE.Mesh;
  private readonly statusMat: THREE.MeshBasicMaterial;
  private readonly statusBadgeSprite: THREE.Sprite;
  private readonly contactShadow: THREE.Mesh;
  private readonly eliteCrown: THREE.Group | null = null;
  private frozenShell: THREE.Group | null = null;
  private frozenShellMat: THREE.ShaderMaterial | null = null;
  private frozenElapsed = 0;
  private currentBadgeKey = '';
  private walkPhase = Math.random() * 6;
  private lastHp: number;
  private hitFlash = 0;
  // Rigged Meshy model (when its file is present); the code-built body is the fallback
  private readonly modelGroup = new THREE.Group();
  private rig: EnemyRig | null = null;
  private bossInstance: DedicatedWorldBossInstance | null = null;
  private bossVx = 0;
  private bossVz = 0;
  private bossMeleeStrikePending = false;
  private readonly ownedRigMaterials: THREE.Material[] = [];
  private disposed = false;
  private readonly kind: EnemyState['kind'];
  private readonly ranged: boolean;
  private strike = 0;
  private flinch = 0;
  private lastWindup = 0;
  private spawnT = -1;
  private deathT = -1;

  constructor(enemy: EnemyState, deckId?: DeckThemeId | null) {
    this.root = new THREE.Group();
    this.deckId = deckId ?? enemy.deckId ?? getMatchDeckId() ?? 'emerald_weald';
    this.variantSpec = getEnemyVariant(this.deckId, enemy.kind);
    const specialistSpec = enemy.specialistId ? SPECIAL_ENEMY_SPECS[enemy.specialistId] ?? null : null;
    this.specialistId = specialistSpec ? specialistSpec.id : null;
    this.specialistTitle = specialistSpec
      ? (enemy.specialistTitle?.trim() || specialistSpec.defaultTitle)
      : null;
    this.displayName =
      this.specialistId && !enemy.variantName && enemy.name?.trim()
        ? enemy.name.trim()
        : getEncounterDisplayName(this.deckId, enemy);
    const champSpec =
      !this.variantSpec || enemy.isTileChampion || enemy.affix
        ? getChampionVisualSpec(this.deckId, enemy.variantName, enemy.affix)
        : null;
    this.root.userData.displayName = this.displayName;
    this.root.userData.accentTag = this.variantSpec?.accentTag ?? champSpec?.accentTag ?? null;
    this.root.userData.deckId = this.deckId;
    this.root.userData.specialistId = this.specialistId;
    this.root.userData.specialistTitle = this.specialistTitle;

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);
    this.lastHp = enemy.hp;
    this.kind = enemy.kind;
    this.ranged = enemy.role === 'ranged';

    this.modelGroup.rotation.order = 'YXZ';
    this.bodyGroup.rotation.order = 'YXZ';
    this.root.add(this.modelGroup);

    const dedicatedBoss = enemy.isBoss
      ? EnemyModels.createDedicatedWorldBoss(enemy.worldBossId, enemy.scale || 1)
      : null;

    if (dedicatedBoss) {
      this.bossInstance = dedicatedBoss;
      this.modelGroup.add(dedicatedBoss.root);
      this.bodyGroup.visible = false;
    } else {
      this.buildEnemySilhouette(enemy);
      if (this.specialistId) {
        const fallbackKit = createSpecialistGearAttachment(
          this.specialistId,
          (enemy.tier ?? 1) as 1 | 2 | 3
        );
        const isLarge = enemy.kind === 'orc' || enemy.kind === 'miniboss_ogre';
        const headY = isLarge ? 1.65 : 1.08;
        const spineY = isLarge ? 0.98 : 0.62;
        const armX = isLarge ? 0.56 : 0.34;
        for (const mount of fallbackKit.sockets) {
          if (mount.boneName === MIXAMO_GEAR_BONES.HEAD) {
            mount.group.position.set(0, headY, 0);
          } else if (mount.boneName === MIXAMO_GEAR_BONES.SPINE2) {
            mount.group.position.set(0, spineY, 0);
          } else if (mount.boneName === MIXAMO_GEAR_BONES.LEFT_ARM) {
            mount.group.position.set(-armX, spineY + 0.08, 0.06);
          } else if (mount.boneName === MIXAMO_GEAR_BONES.RIGHT_HAND) {
            mount.group.position.set(armX, spineY - 0.02, 0.14);
          }
          this.bodyGroup.add(mount.group);
        }
        this.fallbackSpecialistAttachment = fallbackKit;
      }
      const bodyTintSpec = this.variantSpec ?? champSpec;
      if (bodyTintSpec && !enemy.isBoss) {
        this.applyVariantTintToObject(this.bodyGroup, bodyTintSpec, false);
      }
      this.bodyGroup.scale.setScalar(enemy.scale || 1);

      // Grommak (custom GLB via BOSS_RIG_TABLE) and regular/deck-variant mobs use EnemyModels.createRig
      if (typeof window !== 'undefined') {
        EnemyModels.createRig(
          enemy.kind,
          enemy.scale || 1,
          (rig) => {
            if (!rig) return;
            if (this.disposed) {
              rig.dispose();
              return;
            }
            rig.attachGearAndVariants(
              this.deckId,
              (enemy.tier ?? 1) as 1 | 2 | 3,
              Boolean(enemy.elite || enemy.isTileChampion),
              enemy.affix ?? null,
              this.specialistId
            );
            this.rig = rig;
            this.modelGroup.add(rig.root);
            this.bodyGroup.visible = false;
          },
          enemy.isBoss ? enemy.worldBossId : undefined,
          {
            deckId: this.deckId,
            isTileChampion: Boolean(enemy.isTileChampion),
          }
        );
      }
    }

    // Crisp ground-contact shadow disc so miniature units pop cleanly against textured floors
    const shadowGeo = new THREE.CircleGeometry(0.68 * (enemy.scale || 1), 20);
    shadowGeo.rotateX(-Math.PI / 2);
    this.contactShadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        color: 0x050408,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    this.contactShadow.position.y = 0.025;
    this.root.add(this.contactShadow);

    const bossBarY = dedicatedBoss
      ? dedicatedBoss.getNameplateY() * dedicatedBoss.getRelativeScale()
      : null;

    // Overhead status badge sprite (STUNNED / FROZEN / SLOWED / LEASHING / VULNERABLE)
    this.statusBadgeSprite = new THREE.Sprite(
      getStatusBadgeMaterial('STUNNED', 'rgba(15,23,42,0.88)', '#70e5ff')
    );
    this.statusBadgeSprite.scale.set(2.1, 0.52, 1);
    this.statusBadgeSprite.position.set(
      0,
      bossBarY !== null
        ? bossBarY + 0.65
        : (enemy.isBoss ? 3.25 : enemy.kind === 'orc' ? 2.85 : 2.4) * (enemy.scale || 1),
      0
    );
    this.statusBadgeSprite.visible = false;
    this.statusBadgeSprite.renderOrder = 50;
    this.root.add(this.statusBadgeSprite);

    // Stun indicator ring overhead
    const stunGeo = new THREE.TorusGeometry(0.45 * enemy.scale, 0.05, 6, 16);
    stunGeo.rotateX(Math.PI / 2);
    this.stunRing = new THREE.Mesh(
      stunGeo,
      new THREE.MeshBasicMaterial({ color: 0x70e5ff })
    );
    this.stunRing.position.y = bossBarY !== null ? bossBarY - 0.55 : 2.0 * enemy.scale;
    this.stunRing.visible = false;
    this.root.add(this.stunRing);

    // Ground status ring for Burn (Abuelo) or Chill (Brrr-gitta)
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

    // Attack wind-up telegraph: a ground ring that fills and turns red right before a swing/shot.
    const windGeo = new THREE.RingGeometry(0.72 * enemy.scale, 0.9 * enemy.scale, 28);
    windGeo.rotateX(-Math.PI / 2);
    this.windupMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.windupRing = new THREE.Mesh(windGeo, this.windupMat);
    this.windupRing.position.y = 0.07;
    this.windupRing.visible = false;
    this.root.add(this.windupRing);

    // Camera-facing (billboarded) health bar, colour-coded by role:
    // melee = crimson, ranged = amber, boss/miniboss = gold, chest guardian = violet edge, specialist = antique brass.
    const baseBarWidth = enemy.isBoss ? 2.6 : enemy.kind === 'orc' ? 1.5 : 1.15;
    const barWidth = this.specialistId ? Math.max(baseBarWidth, 1.68) : baseBarWidth;
    this.barInnerWidth = barWidth - 0.06;
    const barY =
      bossBarY !== null
        ? bossBarY
        : (enemy.isBoss ? 2.75 : enemy.kind === 'orc' ? 2.4 : 1.95) * enemy.scale;
    this.hpBarGroup = new THREE.Group();
    this.hpBarGroup.position.set(0, barY, 0);

    const isGuard = !!enemy.guardChestTileId;
    // Frame colour shows the danger tier: plain I, steel II, ember III (chest guards stay violet, specialists brass)
    const tierFrame = this.specialistId
      ? 0xd4a857
      : enemy.tier === 3
        ? 0xe05a3a
        : enemy.tier === 2
          ? 0x9fb4c8
          : 0x2a1f16;
    const frame = new THREE.Mesh(
      new THREE.PlaneGeometry(
        barWidth + 0.08,
        this.specialistId || (enemy.tier && enemy.tier > 1) ? 0.28 : 0.24
      ),
      new THREE.MeshBasicMaterial({
        color: isGuard ? 0xa855f7 : tierFrame,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    frame.renderOrder = 40;
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(barWidth, 0.17),
      new THREE.MeshBasicMaterial({ color: 0x0b0806, side: THREE.DoubleSide, depthWrite: false })
    );
    bg.position.z = 0.002;
    bg.renderOrder = 41;

    this.hpTrailMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.barInnerWidth, 0.11),
      new THREE.MeshBasicMaterial({ color: 0xfef3c7, side: THREE.DoubleSide, depthWrite: false })
    );
    this.hpTrailMesh.position.z = 0.004;
    this.hpTrailMesh.renderOrder = 42;

    const fillColor = enemy.isBoss ? 0xf59e0b : enemy.role === 'ranged' ? 0xf97316 : 0xdc2626;
    this.hpFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.barInnerWidth, 0.11),
      new THREE.MeshBasicMaterial({ color: fillColor, side: THREE.DoubleSide, depthWrite: false })
    );
    this.hpFillMesh.position.z = 0.006;
    this.hpFillMesh.renderOrder = 43;

    this.hpBarGroup.add(frame, bg, this.hpTrailMesh, this.hpFillMesh);
    if (this.specialistId && specialistSpec) {
      const specialistPlate = new THREE.Sprite(
        getSpecialistNameplateMaterial(
          this.displayName,
          this.specialistTitle ?? specialistSpec.defaultTitle,
          specialistSpec.accentColor
        )
      );
      specialistPlate.name = 'SpecialistNameplate';
      specialistPlate.scale.set(2.5, 0.58, 1);
      specialistPlate.position.set(0, 0.44, 0.006);
      specialistPlate.renderOrder = 44;
      this.hpBarGroup.add(specialistPlate);
    } else {
      const nameplateAccent =
        this.variantSpec?.accentColor ??
        (!enemy.isBoss && (enemy.isTileChampion || enemy.variantName || enemy.affix)
          ? champSpec?.accentColor
          : undefined);
      if (nameplateAccent !== undefined) {
        const nameplate = new THREE.Sprite(
          getEnemyNameplateMaterial(this.displayName, nameplateAccent)
        );
        nameplate.scale.set(1.85, 0.34, 1);
        nameplate.position.set(0, 0.28, 0.006);
        nameplate.renderOrder = 44;
        this.hpBarGroup.add(nameplate);
      }
    }
    this.root.add(this.hpBarGroup);

    // Tier III elites wear a small gold crown above their bar (kept distinct from specialists' brass badge)
    if (enemy.elite && !enemy.isBoss && !this.specialistId && enemy.tier === 3) {
      const crownMat = new THREE.MeshBasicMaterial({ color: 0xf0c25d });
      const crown = new THREE.Group();
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.1, 10, 1, true), crownMat);
      crown.add(band);
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 5), crownMat);
        spike.position.set(Math.cos(ang) * 0.19, 0.12, Math.sin(ang) * 0.19);
        crown.add(spike);
      }
      crown.position.set(0, barY + 0.38, 0);
      this.eliteCrown = crown;
      this.root.add(crown);
    }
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
    } else if (enemy.kind === 'goblin_archer') {
      // Ranged goblin: hooded, carries a tall bow + quiver (reads as "shoots from range")
      const skinMat = new THREE.MeshStandardMaterial({ color: 0x5e8a3a, roughness: 0.78 });
      const hoodMat = new THREE.MeshStandardMaterial({ color: 0x3f2a14, roughness: 0.85 });
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.62, 10), leatherMat);
      torso.position.y = 0.55;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 10), skinMat);
      head.position.y = 1.02;
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.38, 10), hoodMat);
      hood.position.y = 1.2;
      const bow = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.035, 6, 18, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.7 })
      );
      bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
      bow.position.set(-0.34, 0.75, 0.22);
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 8), leatherMat);
      quiver.position.set(0.12, 0.8, -0.24);
      quiver.rotation.x = 0.35;
      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 6, 6),
        new THREE.MeshStandardMaterial({ color: 0xfb923c, emissive: 0xea580c, emissiveIntensity: 1.4 })
      );
      tip.position.set(0.12, 1.1, -0.3);
      this.bodyGroup.add(torso, head, hood, bow, quiver, tip);
    } else if (enemy.kind === 'skeleton_archer') {
      const boneMat = new THREE.MeshStandardMaterial({ color: 0xcfc4ab, roughness: 0.65 });
      const ribcage = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.75, 8), boneMat);
      ribcage.position.y = 0.72;
      ribcage.castShadow = true;
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 10), boneMat);
      skull.position.y = 1.3;
      const eyeMat = new THREE.MeshStandardMaterial({
        color: 0x5eead4,
        emissive: 0x14b8a6,
        emissiveIntensity: 2.0,
      });
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), eyeMat);
      eyeL.position.set(0.08, 1.33, 0.18);
      const eyeR = eyeL.clone();
      eyeR.position.x = -0.08;
      const bow = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.035, 6, 18, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.6, metalness: 0.3 })
      );
      bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
      bow.position.set(-0.36, 0.85, 0.24);
      this.bodyGroup.add(ribcage, skull, eyeL, eyeR, bow);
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
    } else if (enemy.isBoss && enemy.worldBossId === 'balgorath') {
      // Balgorath, the Cinder-Scourge — Shadow-Flame Balrog silhouette
      const obsidianMat = new THREE.MeshStandardMaterial({
        color: 0x1c1215,
        roughness: 0.72,
        metalness: 0.28,
      });
      const emberMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 2.1,
        roughness: 0.35,
      });
      const flameMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf97316,
        emissiveIntensity: 2.6,
        roughness: 0.25,
      });

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.48, 1.38, 12), obsidianMat);
      torso.position.y = 0.96;
      torso.castShadow = true;

      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), emberMat);
      core.position.set(0, 1.05, 0.34);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), obsidianMat);
      head.position.y = 1.88;

      const hornGeo = new THREE.ConeGeometry(0.11, 0.68, 6);
      const hornL = new THREE.Mesh(hornGeo, emberMat);
      hornL.position.set(-0.36, 2.18, -0.04);
      hornL.rotation.z = 0.65;
      hornL.rotation.x = -0.25;
      const hornR = new THREE.Mesh(hornGeo, emberMat);
      hornR.position.set(0.36, 2.18, -0.04);
      hornR.rotation.z = -0.65;
      hornR.rotation.x = -0.25;

      const wingGeo = new THREE.BoxGeometry(1.15, 0.85, 0.1);
      const wingL = new THREE.Mesh(wingGeo, obsidianMat);
      wingL.position.set(-0.92, 1.48, -0.35);
      wingL.rotation.y = 0.42;
      wingL.rotation.z = 0.28;
      const wingR = new THREE.Mesh(wingGeo, obsidianMat);
      wingR.position.set(0.92, 1.48, -0.35);
      wingR.rotation.y = -0.42;
      wingR.rotation.z = -0.28;

      const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.75, 7), flameMat);
      whip.rotation.x = Math.PI / 2.2;
      whip.position.set(0.68, 1.02, 0.72);

      const auraGeo = new THREE.RingGeometry(0.75, 0.95, 24);
      auraGeo.rotateX(-Math.PI / 2);
      const aura = new THREE.Mesh(
        auraGeo,
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.7,
        })
      );
      aura.position.y = 0.06;

      this.bodyGroup.add(torso, core, head, hornL, hornR, wingL, wingR, whip, aura);
    } else if (enemy.isBoss && enemy.worldBossId === 'skald_vyr') {
      // Skald-Vyr, the Hoarfrost Wyrm — Ancient Frost Dragon silhouette
      const scaleMat = new THREE.MeshStandardMaterial({
        color: 0x1e3a5f,
        roughness: 0.42,
        metalness: 0.45,
      });
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.5,
        roughness: 0.22,
        metalness: 0.25,
      });

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.68, 1.45, 10), scaleMat);
      body.rotation.x = Math.PI / 4.2;
      body.position.set(0, 1.05, -0.1);
      body.castShadow = true;

      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.85, 8), scaleMat);
      neck.rotation.x = -0.35;
      neck.position.set(0, 1.78, 0.48);

      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.78), scaleMat);
      snout.position.set(0, 2.08, 0.82);

      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.62, 5), iceMat);
      crest.position.set(0, 2.38, 0.56);
      crest.rotation.x = -0.55;

      const wingGeo = new THREE.BoxGeometry(1.45, 0.14, 0.92);
      const wingL = new THREE.Mesh(wingGeo, iceMat);
      wingL.position.set(-1.05, 1.58, -0.05);
      wingL.rotation.z = 0.38;
      wingL.rotation.y = -0.22;
      const wingR = new THREE.Mesh(wingGeo, iceMat);
      wingR.position.set(1.05, 1.58, -0.05);
      wingR.rotation.z = -0.38;
      wingR.rotation.y = 0.22;

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.55, 6), scaleMat);
      tail.rotation.x = -Math.PI / 2.2;
      tail.position.set(0, 0.55, -1.12);

      const frostAuraGeo = new THREE.RingGeometry(0.8, 1.0, 28);
      frostAuraGeo.rotateX(-Math.PI / 2);
      const frostAura = new THREE.Mesh(
        frostAuraGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
        })
      );
      frostAura.position.y = 0.06;

      this.bodyGroup.add(body, neck, snout, crest, wingL, wingR, tail, frostAura);
    } else if (enemy.isBoss && enemy.worldBossId === 'brinemantle') {
      this.bodyGroup.add(buildBrinemantleSilhouette());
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

  /** Returns world-space cast origin for dedicated Act 3 World Bosses (mouth/whip/hand socket). */
  public getWorldBossCastOrigin(out: THREE.Vector3): boolean {
    return this.bossInstance ? this.bossInstance.getCastOriginWorldPosition(out) : false;
  }

  /** Consumes a one-shot melee strike edge for dedicated World Boss VFX triggers. */
  public consumeWorldBossMeleeStrike(): boolean {
    if (!this.bossMeleeStrikePending) return false;
    this.bossMeleeStrikePending = false;
    return true;
  }

  /** Called once when the enemy leaves the game: it topples, then sinks into the ground. */
  public beginDeath(): void {
    this.deathT = 0;
    if (this.frozenShell) this.frozenShell.visible = false;
    for (const child of this.root.children) {
      if (child !== this.bodyGroup && child !== this.modelGroup) child.visible = false;
    }
  }

  /** Advances the death animation. Returns false once it has finished. */
  public updateDeath(dt: number): boolean {
    this.deathT += dt;
    if (this.bossInstance) {
      const bossDeathSec = 1.35;
      const sinkStart = 0.98;
      this.bossInstance.updateDeath(dt);
      if (this.deathT > sinkStart) {
        const sink = Math.min(1, (this.deathT - sinkStart) / (bossDeathSec - sinkStart));
        this.modelGroup.position.y = -sink * sink * 0.85;
      }
      return this.deathT < bossDeathSec;
    }
    const fall = Math.min(1, this.deathT / ENEMY_DEATH_FALL_SEC);
    const sink = Math.max(0, (this.deathT - ENEMY_DEATH_FALL_SEC) / (ENEMY_DEATH_SEC - ENEMY_DEATH_FALL_SEC));
    const body = this.rig ? this.modelGroup : this.bodyGroup;
    // Topple over backwards, with a small bounce as it lands
    body.rotation.x = -(fall * fall) * 1.45 + (fall >= 1 ? Math.sin(Math.min(1, sink * 4) * Math.PI) * 0.06 : 0);
    body.position.y = -sink * sink * 0.9;
    this.rig?.update(dt, { move: 'stand', windup: 0, strike: 0, flinch: 1 - fall, stunned: true, ranged: this.ranged });
    return this.deathT < ENEMY_DEATH_SEC;
  }

  private applyVariantTintToObject(
    target: THREE.Object3D,
    variant: Pick<
      EnemyVariantSpec,
      'tintColor' | 'tintStrength' | 'emissiveColor' | 'emissiveIntensity'
    >,
    cloneMaterials: boolean
  ): void {
    const tintMat = (m: THREE.Material) =>
      applySelectiveEnemyTint(
        m,
        variant.tintColor,
        variant.tintStrength,
        variant.emissiveColor,
        variant.emissiveIntensity
      );
    target.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (Array.isArray(mesh.material)) {
        if (cloneMaterials) {
          const cloned = mesh.material.map((m) => {
            const c = m.clone();
            tintMat(c);
            this.ownedRigMaterials.push(c);
            return c;
          });
          mesh.material = cloned;
        } else {
          for (const m of mesh.material) tintMat(m);
        }
      } else if (cloneMaterials) {
        const c = mesh.material.clone();
        tintMat(c);
        this.ownedRigMaterials.push(c);
        mesh.material = c;
      } else {
        tintMat(mesh.material);
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.bossInstance?.dispose();
    this.bossInstance = null;
    this.rig?.dispose();
    if (this.fallbackSpecialistAttachment) {
      this.fallbackSpecialistAttachment.dispose();
      this.fallbackSpecialistAttachment = null;
    }
    for (const m of this.ownedRigMaterials) {
      m.dispose();
    }
    this.ownedRigMaterials.length = 0;
    // Dispose per-enemy owned meshes; keep shared EnemyModels buffers (modelGroup) and cached statusBadgeSprite material intact.
    disposeMeshTree(this.bodyGroup);
    disposeMeshTree(this.hpBarGroup);
    disposeMeshTree(this.windupRing);
    disposeMeshTree(this.stunRing);
    disposeMeshTree(this.statusRing);
    disposeMeshTree(this.contactShadow);
    if (this.eliteCrown) disposeMeshTree(this.eliteCrown);
    if (this.frozenShell) {
      disposeMeshTree(this.frozenShell);
      this.frozenShell = null;
      this.frozenShellMat = null;
    }
  }

  private syncRig(
    enemy: EnemyState,
    dt: number,
    activeTelegraphKind?: GroundTelegraphState['kind']
  ): void {
    // The strike lands as the windup ring empties; a hit makes it flinch
    const windup = enemy.state === 'stunned' ? 0 : (enemy.windupProgress ?? 0);
    if (this.lastWindup > 0.5 && windup < 0.05 && enemy.state !== 'stunned') {
      this.strike = 1;
      if (this.bossInstance && !activeTelegraphKind) {
        this.bossMeleeStrikePending = true;
      }
    }
    this.lastWindup = windup;
    this.strike = Math.max(0, this.strike - dt / ENEMY_STRIKE_FADE_SEC);
    if (enemy.hp < this.lastHp) this.flinch = 1;
    this.flinch = Math.max(0, this.flinch - dt / ENEMY_FLINCH_FADE_SEC);

    if (this.bossInstance) {
      this.modelGroup.position.y = 0;
      this.modelGroup.rotation.y = this.bodyGroup.rotation.y;
      this.bossInstance.sync({
        enemy,
        dt,
        vx: this.bossVx,
        vz: this.bossVz,
        flinch: this.flinch,
        strike: this.strike,
        activeTelegraphKind,
      });
      return;
    }

    // Stepping out of the arrival portal: rise from below the floor
    if (enemy.state === 'spawning') {
      this.spawnT = this.spawnT < 0 ? 0 : this.spawnT + dt;
    } else {
      this.spawnT = -1;
    }
    const riseK = this.spawnT < 0 ? 1 : Math.min(1, this.spawnT / ENEMY_SPAWN_RISE_SEC);
    const height = ENEMY_MODEL_HEIGHT[this.kind] ?? 2;
    const riseY = -(1 - riseK) * (1 - riseK) * height;
    this.modelGroup.position.y = riseY;
    if (this.spawnT >= 0) this.bodyGroup.position.y = riseY;

    if (!this.rig) return;
    this.modelGroup.rotation.y = this.bodyGroup.rotation.y;
    const move =
      windup > 0.02 || this.strike > 0
        ? 'stand'
        : enemy.state === 'chase'
          ? 'run'
          : enemy.state === 'patrol' || enemy.state === 'return'
            ? 'walk'
            : 'stand';
    this.rig.update(dt, {
      move,
      windup,
      strike: this.strike,
      flinch: this.flinch,
      stunned: enemy.state === 'stunned' || Boolean(enemy.frozen),
      ranged: this.ranged,
    });
  }

  public sync(
    enemy: EnemyState,
    dt: number,
    cameraQuat?: THREE.Quaternion,
    activeTelegraphKind?: GroundTelegraphState['kind']
  ): void {
    const prevX = this.root.position.x;
    const prevZ = this.root.position.z;
    const lerp = Math.min(1, dt * 16);
    this.root.position.x += (enemy.x - this.root.position.x) * lerp;
    this.root.position.z += (enemy.z - this.root.position.z) * lerp;
    if (dt > 1e-4) {
      this.bossVx = (this.root.position.x - prevX) / dt;
      this.bossVz = (this.root.position.z - prevZ) / dt;
    } else {
      this.bossVx = 0;
      this.bossVz = 0;
    }

    // Shortest-angle turn smoothing so idle ambient lookout turns feel natural
    let angleDiff = enemy.aimAngle - this.bodyGroup.rotation.y;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    this.bodyGroup.rotation.y += angleDiff * Math.min(1, dt * 8);

    const baseScale = enemy.scale || 1;
    let breathYScale = baseScale;

    if (enemy.state === 'stunned') {
      this.stunRing.visible = true;
      this.stunRing.rotation.z += dt * 6;
      this.bodyGroup.rotation.z = 0;
    } else if (enemy.state === 'idle') {
      this.stunRing.visible = false;
      this.walkPhase += dt * 2.4;
      this.bodyGroup.position.y = 0;
      this.bodyGroup.rotation.z = Math.sin(this.walkPhase * 0.7) * 0.032;
      breathYScale = baseScale * (1 + Math.sin(this.walkPhase) * 0.028);
    } else if (enemy.state === 'return') {
      this.stunRing.visible = false;
      this.walkPhase += dt * 6.2;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.055;
      this.bodyGroup.rotation.z = 0;
    } else {
      this.stunRing.visible = false;
      this.walkPhase += dt * 10;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.1;
      this.bodyGroup.rotation.z = 0;
    }

    if (enemy.vulnerable) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0xfde047);
      this.statusMat.opacity = 0.72 + Math.sin(performance.now() * 0.012) * 0.22;
    } else if (enemy.leashing) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0x94a3b8);
      this.statusMat.opacity = 0.65;
    } else if (enemy.burning) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0xf97316);
      this.statusMat.opacity = 0.75;
    } else if (enemy.chilled) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0x38bdf8);
      this.statusMat.opacity = 0.75;
    } else if (enemy.slowed) {
      this.statusRing.visible = true;
      this.statusMat.color.setHex(0xfbbf24);
      this.statusMat.opacity = 0.75;
    } else {
      this.statusRing.visible = false;
    }

    // Crisp overhead status badge (priority: FROZEN > STUNNED > LEASHING > VULNERABLE > SLOWED)
    let badgeLabel = '';
    let badgeBg = 'rgba(15,23,42,0.88)';
    let badgeFg = '#ffffff';
    if (enemy.frozen) {
      badgeLabel = 'FROZEN';
      badgeBg = 'rgba(12, 74, 110, 0.92)';
      badgeFg = '#7dd3fc';
      if (!this.frozenShell) {
        const built = buildFrozenEncasementShell();
        this.frozenShell = built.group;
        this.frozenShellMat = built.material;
        this.root.add(this.frozenShell);
      }
      this.frozenShell.visible = true;
      const iceScale = baseScale * (enemy.isBoss ? 1.25 : 1.0);
      this.frozenShell.scale.setScalar(iceScale);
      this.frozenElapsed += dt;
      if (this.frozenShellMat) {
        this.frozenShellMat.uniforms.uTime.value = this.frozenElapsed;
      }
    } else {
      if (this.frozenShell) {
        this.frozenShell.visible = false;
      }
      if (enemy.state === 'stunned') {
        badgeLabel = 'STUNNED';
        badgeBg = 'rgba(30, 41, 59, 0.92)';
        badgeFg = '#fde047';
      } else if (enemy.leashing) {
        badgeLabel = 'LEASHING';
        badgeBg = 'rgba(30, 41, 59, 0.90)';
        badgeFg = '#cbd5e1';
      } else if (enemy.vulnerable) {
        badgeLabel = 'VULNERABLE +20%';
        badgeBg = 'rgba(113, 63, 18, 0.92)';
        badgeFg = '#fef08a';
      } else if (enemy.slowed || enemy.chilled) {
        badgeLabel = 'SLOWED';
        badgeBg = 'rgba(30, 58, 138, 0.85)';
        badgeFg = '#93c5fd';
      }
    }

    if (badgeLabel) {
      this.statusBadgeSprite.visible = true;
      if (this.currentBadgeKey !== badgeLabel) {
        this.currentBadgeKey = badgeLabel;
        this.statusBadgeSprite.material = getStatusBadgeMaterial(badgeLabel, badgeBg, badgeFg);
      }
    } else {
      this.statusBadgeSprite.visible = false;
    }

    // Attack wind-up telegraph (yellow -> red, swelling) so players can react / dodge.
    const windup = enemy.windupProgress ?? 0;
    if (windup > 0.02 && enemy.state !== 'stunned') {
      this.windupRing.visible = true;
      this.windupMat.opacity = 0.35 + windup * 0.6;
      this.windupMat.color.setRGB(1, 0.85 * (1 - windup) + 0.15, 0.1);
      this.windupRing.scale.setScalar(0.7 + windup * 0.55);
      this.bodyGroup.scale.setScalar(baseScale * (1 + windup * 0.08));
    } else {
      this.windupRing.visible = false;
      this.bodyGroup.scale.set(baseScale, breathYScale, baseScale);
    }

    // Rigged model: clips, windup, strike, flinch and the portal rise (reads lastHp before it updates)
    this.syncRig(enemy, dt, activeTelegraphKind);

    // Hit flash: quick squash when HP drops.
    if (enemy.hp < this.lastHp) this.hitFlash = 0.12;
    this.lastHp = enemy.hp;
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const k = this.hitFlash / 0.12;
      this.bodyGroup.scale.y = baseScale * (1 - k * 0.12);
    }

    const half = this.barInnerWidth / 2;
    const pct = Math.max(0.01, Math.min(1, enemy.hp / enemy.maxHp));
    this.hpFillMesh.scale.x = pct;
    this.hpFillMesh.position.x = -half * (1 - pct);
    // Delayed "damage trail" segment drains toward the real HP value
    if (this.trailPct < pct) this.trailPct = pct;
    else this.trailPct += (pct - this.trailPct) * Math.min(1, dt * 3.2);
    this.hpTrailMesh.scale.x = Math.max(0.01, this.trailPct);
    this.hpTrailMesh.position.x = -half * (1 - this.trailPct);
    // Full-HP trash mobs hide their bar to reduce clutter (selective attention); specialists always show their brass nameplate
    this.hpBarGroup.visible =
      enemy.isBoss || Boolean(this.specialistId) || pct < 0.999 || !!enemy.guardChestTileId;
    if (cameraQuat) this.hpBarGroup.quaternion.copy(cameraQuat);
  }
}

export class ProjectileMesh {
  public readonly root: THREE.Group;
  private readonly kind: ProjectileState['kind'];
  private readonly visualOffset = new THREE.Vector3();
  private visualOffsetTimer = 0;
  private readonly visualOffsetDuration = 0.1;
  private readonly baseY: number;
  private readonly spawnX: number;
  private readonly spawnZ: number;
  private stampPlunger: THREE.Group | null = null;
  private fallingVault: THREE.Group | null = null;
  private spinningCore: THREE.Object3D | null = null;
  private frostCrystalMat: THREE.ShaderMaterial | null = null;
  private frostShockwaveMat: THREE.ShaderMaterial | null = null;
  private frostTrailPoints: THREE.Points | null = null;
  private frostTrailPositions: Float32Array | null = null;
  private frostTrailPhases: Float32Array | null = null;
  private frostElapsed = 0;

  public getKind(): ProjectileState['kind'] {
    return this.kind;
  }

  constructor(proj: ProjectileState, muzzleOrigin?: THREE.Vector3, arcDegreesOverride?: number) {
    this.root = new THREE.Group();
    this.kind = proj.kind;
    this.baseY = muzzleOrigin ? muzzleOrigin.y : proj.kind === 'turret_bolt' ? TURRET_BOLT_LAUNCH_Y : 0.75;
    this.spawnX = proj.x;
    this.spawnZ = proj.z;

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
      const arrow = buildFletchedArrowMesh(color, isUlt);
      this.root.add(arrow);
      if (isUlt) {
        const laser = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.025, 5.5, 6),
          new THREE.MeshBasicMaterial({
            color: 0xfde047,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        laser.rotation.x = Math.PI / 2;
        laser.position.z = 2.75;
        this.root.add(laser);
      }
    } else if (proj.kind === 'enemy_arrow' || proj.kind === 'bone_bolt') {
      // Hostile projectiles: bright red-orange (goblin) / sickly teal (skeleton) with a glowing head
      const isBone = proj.kind === 'bone_bolt';
      const hostile = new THREE.Color(isBone ? 0x5eead4 : 0xff5a36);
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 1.0, 6),
        new THREE.MeshStandardMaterial({ color: hostile, emissive: hostile, emissiveIntensity: 1.6 })
      );
      shaft.rotation.x = Math.PI / 2;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 8, 8),
        new THREE.MeshBasicMaterial({ color: hostile })
      );
      head.position.z = 0.5;
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 8, 8),
        new THREE.MeshBasicMaterial({
          color: hostile,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      glow.position.z = 0.5;
      this.root.add(shaft, head, glow);
    } else if (proj.kind === 'enemy_hex') {
      const orb = new THREE.Mesh(
        new THREE.IcosahedronGeometry(Math.max(0.28, proj.radius), 0),
        new THREE.MeshStandardMaterial({ color: 0xc026d3, emissive: 0xa21caf, emissiveIntensity: 2.0 })
      );
      this.root.add(orb);
    } else if (proj.kind === 'ice_shard') {
      const lance = buildIceCrystalLanceMesh();
      this.spinningCore = lance;
      this.frostCrystalMat = (lance.userData.crystalMat as THREE.ShaderMaterial | undefined) ?? null;
      this.root.add(lance);

      // In-flight crystalline frost wake particle trail behind the lance (-Z local space)
      const trailCount = 20;
      const trailPositions = new Float32Array(trailCount * 3);
      const trailPhases = new Float32Array(trailCount);
      for (let i = 0; i < trailCount; i++) {
        trailPhases[i] = i / trailCount;
        const frac = trailPhases[i];
        const a = i * 2.39996;
        const spread = 0.06 + frac * 0.28;
        trailPositions[i * 3] = Math.cos(a) * spread;
        trailPositions[i * 3 + 1] = Math.sin(a) * spread;
        trailPositions[i * 3 + 2] = -0.35 - frac * 2.15;
      }
      const trailGeo = new THREE.BufferGeometry();
      const trailAttr = new THREE.BufferAttribute(trailPositions, 3);
      trailAttr.setUsage(THREE.DynamicDrawUsage);
      trailGeo.setAttribute('position', trailAttr);
      const trailTex = getSoftGlowParticleTexture();
      const trailPoints = new THREE.Points(
        trailGeo,
        new THREE.PointsMaterial({
          color: 0xbae6fd,
          ...(trailTex ? { map: trailTex } : {}),
          size: 0.28,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      trailPoints.frustumCulled = false;
      this.frostTrailPoints = trailPoints;
      this.frostTrailPositions = trailPositions;
      this.frostTrailPhases = trailPhases;
      this.root.add(trailPoints);
    } else if (proj.kind === 'leech_bolt') {
      const bolt = buildLeechAndLintBoltMesh();
      this.spinningCore = bolt;
      this.root.add(bolt);
    } else if (proj.kind === 'turret_bolt') {
      // A ballista bolt in the owning team's colour, flying nose-first
      buildTurretBolt(this.root, color);
    } else if (proj.kind === 'fireball') {
      const comet = buildFireboltCometMesh(proj.radius, color);
      this.spinningCore = comet;
      this.root.add(comet);
    } else if (proj.kind === 'cult_bolt') {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(proj.radius, 12, 12),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 1.8,
        })
      );
      this.root.add(orb);
    } else if (proj.kind === 'briar_pod') {
      const pod = buildBriarPodMesh();
      this.spinningCore = pod;
      this.root.add(pod);
    } else if (proj.kind === 'vault_dash_trail') {
      this.root.position.y = 0.72;
      const trail = buildVaultDashTrailMesh(Math.max(1.2, proj.radius));
      this.root.add(trail);
    } else if (proj.kind === 'poultice_jar') {
      const jar = buildSalveJarMesh();
      jar.scale.setScalar(1.35);
      this.spinningCore = jar;
      this.root.add(jar);
    } else if (proj.kind === 'intern_bolt') {
      const bolt = buildInternBoltMesh();
      this.spinningCore = bolt;
      this.root.add(bolt);
    } else if (proj.kind === 'valise_arc') {
      const valise = buildSteamerTrunkMesh();
      valise.scale.setScalar(0.46);
      this.spinningCore = valise;
      this.root.add(valise);
    } else if (
      proj.kind === 'cleave_slash' ||
      proj.kind === 'unburdened_cleave' ||
      proj.kind === 'shield_bash' ||
      proj.kind === 'bedside_swat' ||
      proj.kind === 'dagger_slash' ||
      proj.kind === 'shadow_lunge' ||
      proj.kind === 'trunk_wallop' ||
      proj.kind === 'baggage_dash'
    ) {
      this.root.position.y = proj.kind === 'shadow_lunge' || proj.kind === 'baggage_dash' ? 0.92 : 1.05;
      const isWide180 = proj.kind === 'unburdened_cleave';
      const bedsideArcDeg: number =
        (proj as ProjectileState & { arcDegrees?: number }).arcDegrees ??
        arcDegreesOverride ??
        viewerHeroBedsideArc.get(proj.ownerId) ??
        110;
      const arcAngle = isWide180
        ? Math.PI
        : proj.kind === 'bedside_swat'
          ? (bedsideArcDeg * Math.PI) / 180
          : proj.kind === 'trunk_wallop'
            ? (115 * Math.PI) / 180
            : proj.kind === 'dagger_slash'
              ? (100 * Math.PI) / 180
              : Math.PI * 0.7;
      const innerR =
        proj.kind === 'dagger_slash'
          ? proj.radius * 0.45
          : isWide180
            ? 1.0
            : 0.85;
      // Rotate ring so theta = 0..arcAngle sweeps symmetrically across the +Z forward vector!
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(
          innerR,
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

      if (proj.kind === 'unburdened_cleave') {
        // Sculpted 3D ground-gouge trench arc + flying stone pebbles
        const gouge = new THREE.Mesh(
          new THREE.TorusGeometry(proj.radius * 0.82, 0.14, 6, 20, Math.PI),
          new THREE.MeshStandardMaterial({
            color: 0x78716c,
            emissive: 0xf97316,
            emissiveIntensity: 0.9,
            roughness: 0.85,
          })
        );
        gouge.rotation.x = Math.PI / 2;
        gouge.rotation.z = -Math.PI;
        gouge.position.y = -0.88;
        this.root.add(gouge);
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI * 0.45 + (i / 5) * Math.PI * 0.9;
          const pebble = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.14, 0),
            new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.9 })
          );
          pebble.position.set(Math.sin(a) * proj.radius * 0.78, -0.55 + (i % 2) * 0.25, Math.cos(a) * proj.radius * 0.78);
          this.root.add(pebble);
        }
      } else if (proj.kind === 'shield_bash') {
        // Amber/dust shoulder shockwave arc + kicked-up ground rubble on Garrik Q
        const shockArc = new THREE.Mesh(
          new THREE.TorusGeometry(proj.radius * 0.72, 0.11, 6, 20, arcAngle),
          new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xd97706,
            emissiveIntensity: 1.5,
            roughness: 0.35,
          })
        );
        shockArc.rotation.x = Math.PI / 2;
        shockArc.rotation.z = -Math.PI / 2 - arcAngle / 2;
        shockArc.position.y = -0.35;
        this.root.add(shockArc);

        const dustRing = new THREE.Mesh(
          new THREE.RingGeometry(proj.radius * 0.35, proj.radius * 0.95, 18, 1, -Math.PI / 2 - arcAngle / 2, arcAngle),
          new THREE.MeshBasicMaterial({
            color: 0xd97706,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.38,
            depthWrite: false,
          })
        );
        dustRing.rotation.x = -Math.PI / 2;
        dustRing.position.y = -0.78;
        this.root.add(dustRing);

        for (let i = 0; i < 5; i++) {
          const dust = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.2, 0),
            new THREE.MeshStandardMaterial({ color: 0xa8a29e, transparent: true, opacity: 0.72, roughness: 0.92 })
          );
          dust.position.set((i - 2) * 0.42, -0.72 + (i % 2) * 0.12, proj.radius * 0.42 + (i % 2) * 0.28);
          this.root.add(dust);
        }
      } else if (proj.kind === 'bedside_swat') {
        // Metallic brass shock ring + crescent glint
        const shock = new THREE.Mesh(
          new THREE.TorusGeometry(proj.radius * 0.75, 0.07, 6, 22, arcAngle),
          new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 })
        );
        shock.rotation.x = Math.PI / 2;
        shock.rotation.z = -Math.PI / 2 - arcAngle / 2;
        this.root.add(shock);
      } else if (proj.kind === 'dagger_slash') {
        // Twin X-slash blades + gold backstab sparkle star
        const bladeMat = new THREE.MeshBasicMaterial({
          color: 0xfde047,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        for (const tilt of [-0.45, 0.45]) {
          const slash = new THREE.Mesh(new THREE.PlaneGeometry(0.18, proj.radius * 1.15), bladeMat);
          slash.position.set(tilt * 0.35, 0.05, proj.radius * 0.48);
          slash.rotation.set(Math.PI / 2, 0, tilt);
          this.root.add(slash);
        }
        const sparkle = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.24, 0),
          new THREE.MeshBasicMaterial({ color: 0xfef08a })
        );
        sparkle.position.set(0, 0.1, proj.radius * 0.65);
        this.root.add(sparkle);
      } else if (proj.kind === 'shadow_lunge') {
        const dashCore = new THREE.Mesh(
          new THREE.ConeGeometry(0.28, proj.radius * 1.1, 6),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.68,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        dashCore.rotation.x = Math.PI / 2;
        dashCore.position.z = proj.radius * 0.45;
        this.root.add(dashCore);
        // 3D shadow-afterimage clones trailing behind dash
        for (let i = 0; i < 3; i++) {
          const clone = buildShadowAfterimageClone();
          clone.position.set(0, -0.92, -(i + 1) * 1.1);
          clone.scale.setScalar(0.9 - i * 0.12);
          this.root.add(clone);
        }
      } else if (proj.kind === 'baggage_dash') {
        const dashCore = new THREE.Mesh(
          new THREE.ConeGeometry(0.42, proj.radius * 1.1, 6),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.68,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        dashCore.rotation.x = Math.PI / 2;
        dashCore.position.z = proj.radius * 0.45;
        const prow = buildSteamerTrunkMesh();
        prow.scale.setScalar(0.65);
        prow.position.set(0, -0.1, proj.radius * 0.45);
        this.root.add(dashCore, prow);
      } else if (proj.kind === 'trunk_wallop') {
        const coins = buildGoldCoinFountain(6);
        coins.position.set(0, -0.75, proj.radius * 0.55);
        this.root.add(coins);
      }
    } else if (proj.kind === 'ink_bolt') {
      const bolt = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.95, 6),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xb91c1c,
          emissiveIntensity: 1.75,
          roughness: 0.25,
        })
      );
      bolt.rotation.x = Math.PI / 2;
      const trail = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 8),
        new THREE.MeshBasicMaterial({
          color: 0xfca5a5,
          transparent: true,
          opacity: 0.35,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      trail.position.z = -0.22;
      this.root.add(bolt, trail);
    } else if (proj.kind === 'caltrop_trap') {
      this.root.position.y = 0.1;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.72, proj.radius, 24),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const spike = new THREE.Mesh(
          new THREE.TetrahedronGeometry(0.18, 0),
          new THREE.MeshStandardMaterial({
            color: 0x94a3b8,
            emissive: color,
            emissiveIntensity: 0.6,
            metalness: 0.5,
            roughness: 0.35,
          })
        );
        spike.position.set(Math.cos(a) * proj.radius * 0.42, 0.12, Math.sin(a) * proj.radius * 0.42);
        this.root.add(spike);
      }
    } else if (proj.kind === 'smoke_bomb') {
      this.root.position.y = 0.14;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.76, proj.radius, 28),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      // 3D billowing multi-puff smoke cloud + brass sparks
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI * 2;
        const puff = new THREE.Mesh(
          new THREE.SphereGeometry(proj.radius * (i === 0 ? 0.38 : 0.26), 9, 9),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0x4c1d95 : 0x334155,
            emissive: color,
            emissiveIntensity: 0.48,
            transparent: true,
            opacity: 0.56,
            depthWrite: false,
          })
        );
        const dist = i === 0 ? 0 : proj.radius * (0.34 + (i % 2) * 0.18);
        puff.position.set(Math.cos(a) * dist, 0.32 + (i % 3) * 0.22, Math.sin(a) * dist);
        this.root.add(puff);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const spark = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.11, 0),
          new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
        );
        spark.position.set(Math.cos(a) * proj.radius * 0.55, 0.5 + (i % 2) * 0.3, Math.sin(a) * proj.radius * 0.55);
        this.root.add(spark);
      }
    } else if (proj.kind === 'curtain_call') {
      this.root.position.y = 0.12;
      const stage = buildCurtainCallStage(proj.radius);
      this.root.add(stage);
    } else if (proj.kind === 'boot_jingle_ring') {
      this.root.position.y = 0.18;
      const outer = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.8, proj.radius, 32),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      outer.rotation.x = -Math.PI / 2;
      const inner = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.45, proj.radius * 0.56, 28),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
        })
      );
      inner.rotation.x = -Math.PI / 2;
      this.root.add(outer, inner);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const bell = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 8, 8),
          new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xf59e0b,
            emissiveIntensity: 1.5,
          })
        );
        bell.position.set(Math.cos(a) * proj.radius * 0.72, 0.2, Math.sin(a) * proj.radius * 0.72);
        this.root.add(bell);
      }
    } else if (proj.kind === 'intern_summon') {
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.72, proj.radius, 28),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const shard = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.85, 5),
          new THREE.MeshStandardMaterial({
            color: 0x4ade80,
            emissive: 0x16a34a,
            emissiveIntensity: 1.6,
            transparent: true,
            opacity: 0.85,
          })
        );
        shard.position.set(Math.cos(a) * proj.radius * 0.45, 0.42, Math.sin(a) * proj.radius * 0.45);
        this.root.add(shard);
      }
    } else if (proj.kind === 'form_stamp') {
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.78, proj.radius, 28),
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      const decal = buildDeniedInkDecal(proj.radius * 0.75);
      const stamp = buildForm12BStampMesh();
      stamp.scale.setScalar(2.4);
      stamp.position.y = 2.2;
      this.stampPlunger = stamp;
      this.root.add(ring, decal, stamp);
    } else if (proj.kind === 'intern_picket') {
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.82, proj.radius, 32),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.55, 0.08),
          new THREE.MeshStandardMaterial({
            color: 0xfef3c7,
            emissive: color,
            emissiveIntensity: 0.7,
          })
        );
        sign.position.set(Math.cos(a) * proj.radius * 0.65, 0.45, Math.sin(a) * proj.radius * 0.65);
        sign.rotation.y = -a;
        this.root.add(sign);
      }
    } else if (proj.kind === 'valise_toss' || proj.kind === 'vault_drop' || proj.kind === 'vault_drop_meteor') {
      const isVault = proj.kind === 'vault_drop' || proj.kind === 'vault_drop_meteor';
      this.root.position.y = 0.14;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.75, proj.radius, 32),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      if (isVault) {
        const vault = buildGiantBrassVaultMesh();
        if (proj.kind === 'vault_drop_meteor') {
          vault.position.y = 9.0;
          this.fallingVault = vault;
        }
        const coins = buildGoldCoinFountain(14);
        this.root.add(vault, coins);
      } else {
        const trunk = buildSteamerTrunkMesh();
        trunk.scale.setScalar(0.55);
        trunk.position.y = 0.25;
        const coins = buildGoldCoinFountain(8);
        this.root.add(trunk, coins);
      }
    } else if (proj.kind === 'cinder_nova') {
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.62, proj.radius, 32),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tongue = new THREE.Mesh(
          new THREE.ConeGeometry(0.24, 1.35 + (i % 2) * 0.4, 6),
          new THREE.MeshStandardMaterial({
            color: 0xfb923c,
            emissive: 0xea580c,
            emissiveIntensity: 2.0,
            transparent: true,
            opacity: 0.86,
          })
        );
        tongue.position.set(Math.cos(a) * proj.radius * 0.56, 0.68, Math.sin(a) * proj.radius * 0.56);
        this.root.add(tongue);
      }
    } else if (proj.kind === 'frost_nova') {
      this.root.position.y = 0.1;
      const spikes = buildIceSpireCluster(proj.radius);
      this.frostShockwaveMat = (spikes.userData.shockwaveMat as THREE.ShaderMaterial | undefined) ?? null;
      this.frostCrystalMat = (spikes.userData.crystalMat as THREE.ShaderMaterial | undefined) ?? null;
      this.root.add(spikes);
    } else if (proj.kind === 'earthquake_slam') {
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.66, proj.radius, 32),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.86 })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spire = new THREE.Mesh(
          new THREE.ConeGeometry(0.26, 1.05, 5),
          new THREE.MeshStandardMaterial({ color: 0x78716c, emissive: 0xf97316, emissiveIntensity: 0.8, roughness: 0.85 })
        );
        spire.position.set(Math.cos(a) * proj.radius * 0.62, 0.5, Math.sin(a) * proj.radius * 0.62);
        this.root.add(spire);
      }
    } else if (proj.kind === 'poultice_splash') {
      this.root.position.y = 0.12;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(proj.radius * 0.62, proj.radius, 32),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.84 })
      );
      ring.rotation.x = -Math.PI / 2;
      this.root.add(ring);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const drop = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 7, 7),
          new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x16a34a, emissiveIntensity: 1.5 })
        );
        drop.position.set(Math.cos(a) * proj.radius * 0.52, 0.35 + (i % 2) * 0.2, Math.sin(a) * proj.radius * 0.52);
        this.root.add(drop);
      }
    } else {
      // reheal_mist, bandage_wrap, hiccup_shockwave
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
    const progress = THREE.MathUtils.clamp(1 - proj.ttl / Math.max(0.05, proj.maxTtl), 0, 1);

    if (this.kind === 'turret_bolt') {
      // Leaves the ballista high and dips to chest height
      const d = Math.hypot(proj.x - this.spawnX, proj.z - this.spawnZ);
      const k = Math.max(0, 1 - d / TURRET_BOLT_DROP_DIST);
      this.root.position.y = TURRET_BOLT_HIT_Y + (this.baseY - TURRET_BOLT_HIT_Y) * k;
    } else if (this.kind === 'briar_pod' || this.kind === 'poultice_jar' || this.kind === 'valise_arc') {
      this.root.position.y = 0.65 + Math.sin(progress * Math.PI) * 2.35;
      if (this.spinningCore) {
        this.spinningCore.rotation.x += dt * 7.5;
        this.spinningCore.rotation.z += dt * 5.2;
      }
    } else if (this.spinningCore) {
      this.spinningCore.rotation.z += dt * 9.0;
    }

    if (this.stampPlunger) {
      const drop = Math.min(1, progress * 3.2);
      this.stampPlunger.position.y = THREE.MathUtils.lerp(2.2, 0.16, drop * drop);
    }
    if (this.fallingVault) {
      const remain = 1 - progress;
      this.fallingVault.position.y = 0.45 + remain * remain * 10.5;
    }

    this.frostElapsed += dt;
    if (this.frostCrystalMat) {
      this.frostCrystalMat.uniforms.uTime.value = this.frostElapsed;
    }
    if (this.frostShockwaveMat) {
      this.frostShockwaveMat.uniforms.uProgress.value = progress;
    }
    if (this.frostTrailPoints && this.frostTrailPositions && this.frostTrailPhases) {
      const count = this.frostTrailPhases.length;
      for (let i = 0; i < count; i++) {
        const frac = (this.frostTrailPhases[i] + this.frostElapsed * 3.8) % 1.0;
        const a = i * 2.39996 + this.frostElapsed * 5.2;
        const spread = 0.05 + frac * 0.34;
        this.frostTrailPositions[i * 3] = Math.cos(a) * spread;
        this.frostTrailPositions[i * 3 + 1] = Math.sin(a) * spread;
        this.frostTrailPositions[i * 3 + 2] = -0.35 - frac * 2.25;
      }
      (this.frostTrailPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    if (
      this.kind === 'cinder_nova' ||
      this.kind === 'earthquake_slam' ||
      this.kind === 'reheal_mist' ||
      this.kind === 'poultice_splash' ||
      this.kind === 'bandage_wrap' ||
      this.kind === 'hiccup_shockwave' ||
      this.kind === 'cleave_slash' ||
      this.kind === 'unburdened_cleave' ||
      this.kind === 'shield_bash' ||
      this.kind === 'bedside_swat' ||
      this.kind === 'dagger_slash' ||
      this.kind === 'shadow_lunge' ||
      this.kind === 'smoke_bomb' ||
      this.kind === 'curtain_call' ||
      this.kind === 'boot_jingle_ring' ||
      this.kind === 'intern_summon' ||
      this.kind === 'form_stamp' ||
      this.kind === 'intern_picket' ||
      this.kind === 'trunk_wallop' ||
      this.kind === 'baggage_dash' ||
      this.kind === 'valise_toss' ||
      this.kind === 'vault_drop' ||
      this.kind === 'vault_drop_meteor'
    ) {
      this.root.scale.setScalar(0.55 + progress * 0.65);
      if (
        this.kind === 'boot_jingle_ring' ||
        this.kind === 'intern_picket' ||
        this.kind === 'curtain_call' ||
        this.kind === 'cinder_nova'
      ) {
        this.root.rotation.y += dt * 4.2;
      }
    }
  }

  public dispose(): void {
    // turret_bolt uses cached geometries (ballistaGeometries) and cached materials (turretBoltMatCache).
    if (this.kind === 'turret_bolt') return;
    disposeMeshTree(this.root);
  }
}

const HOSTILE_TELEGRAPH_KINDS = new Set<GroundTelegraphState['kind']>([
  'boss_smash',
  'boss_cleave',
  'boss_seismic_ring',
  'boss_arena_warning',
  'boss_bramble_roar',
  'boss_molten_fissure',
  'boss_cinder_lash',
  'boss_superheated_nova',
  'boss_glacial_spire',
  'boss_frost_breath',
  'boss_gale_buffet',
  'orc_slam',
  'enemy_hex',
  'shield_slam',
  'fire_pot',
  'tidal_edict',
  'drowned_grasp',
  'gilded_tithe',
]);

export class GroundTelegraphMesh {
  public readonly root: THREE.Group;
  private readonly innerDisc: THREE.Mesh;
  private readonly flamePillarGroup: THREE.Group | null = null;
  private readonly fallingMeteorMesh: THREE.Mesh | null = null;
  private readonly wardOuterRingMat: THREE.MeshBasicMaterial | null = null;
  private readonly wardCrossMat: THREE.MeshBasicMaterial | null = null;
  private readonly wardCrossesGroup: THREE.Group | null = null;
  private readonly stormOrbitGroup: THREE.Group | null = null;
  private readonly stormGroundMat: THREE.ShaderMaterial | null = null;
  private readonly stormRibbonGroup: THREE.Group | null = null;
  private readonly stormRibbonMat: THREE.ShaderMaterial | null = null;
  private readonly stormShardMat: THREE.ShaderMaterial | null = null;
  private readonly stormPoints: THREE.Points | null = null;
  private readonly stormPositions: Float32Array | null = null;
  private readonly stormPhases: Float32Array | null = null;
  private readonly stormRadii: Float32Array | null = null;
  private readonly stormHailPoints: THREE.Points | null = null;
  private readonly stormHailPositions: Float32Array | null = null;
  private readonly stormHailPhases: Float32Array | null = null;
  private readonly stormHailRadii: Float32Array | null = null;
  private readonly sporePoints: THREE.Points | null = null;
  private readonly auditorGroup: THREE.Group | null = null;
  private readonly auditorPaperGroup: THREE.Group | null = null;
  private readonly auditorGavelArm: THREE.Group | null = null;
  private readonly fallingUrnMesh: THREE.Group | null = null;
  private readonly craterEmberGroup: THREE.Group | null = null;

  private addDarkCircleFloor(radius: number): void {
    const dark = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 1.03, 36),
      new THREE.MeshBasicMaterial({
        color: 0x050408,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    dark.name = 'telegraph_dark_floor';
    dark.rotation.x = -Math.PI / 2;
    dark.position.y = -0.015;
    this.root.add(dark);
  }

  private addDarkRectFloor(width: number, length: number): void {
    const dark = new THREE.Mesh(
      new THREE.PlaneGeometry(width + 0.35, length + 0.35),
      new THREE.MeshBasicMaterial({
        color: 0x050408,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    dark.name = 'telegraph_dark_floor';
    dark.rotation.x = -Math.PI / 2;
    dark.position.y = -0.015;
    this.root.add(dark);
  }

  private addDarkConeFloor(radius: number, thetaStart: number, arcRad: number): void {
    const geo = new THREE.CircleGeometry(radius * 1.03, 24, thetaStart, arcRad);
    geo.rotateX(-Math.PI / 2);
    const dark = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0x050408,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    dark.name = 'telegraph_dark_floor';
    dark.position.y = -0.015;
    this.root.add(dark);
  }

  constructor(tg: GroundTelegraphState) {
    this.root = new THREE.Group();
    this.root.position.set(tg.x, 0.06, tg.z);
    if (tg.concealedFromTeam && viewerLocalTeam && tg.concealedFromTeam === viewerLocalTeam) {
      this.root.visible = false;
    }

    const col = new THREE.Color(tg.color || '#ef4444');
    const isHostile = HOSTILE_TELEGRAPH_KINDS.has(tg.kind);

    if (tg.kind === 'flame_wall') {
      const wallLen = tg.length ?? 6.0;
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(wallLen, 2.3),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.42,
        })
      );
      strip.rotation.x = -Math.PI / 2;

      const border = new THREE.Mesh(
        new THREE.PlaneGeometry(wallLen + 0.16, 2.46),
        new THREE.MeshBasicMaterial({
          color: 0xfde047,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.22,
        })
      );
      border.rotation.x = -Math.PI / 2;
      border.position.y = -0.01;

      this.innerDisc = strip;
      this.flamePillarGroup = new THREE.Group();
      const flameMat = new THREE.MeshStandardMaterial({
        color: 0xfb923c,
        emissive: 0xea580c,
        emissiveIntensity: 2.2,
        transparent: true,
        opacity: 0.88,
        roughness: 0.35,
      });
      const count = 11;
      for (let i = 0; i < count; i++) {
        const frac = i / (count - 1) - 0.5;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.45 + (i % 3) * 0.32, 7), flameMat);
        cone.position.set(frac * (wallLen - 0.45), 0.74, (i % 2 === 0 ? 1 : -1) * 0.16);
        this.flamePillarGroup.add(cone);
      }

      this.root.rotation.y = tg.angle ?? 0;
      this.root.add(border, strip, this.flamePillarGroup);
      return;
    }

    if (tg.kind === 'tidal_edict') {
      const len = tg.length ?? 22;
      const width = Math.max(4.0, (tg.radius || 2.0) * 2);
      this.addDarkRectFloor(width, len);

      const border = new THREE.Mesh(
        new THREE.PlaneGeometry(width, len),
        new THREE.MeshBasicMaterial({
          color: 0x5eead4,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      );
      border.rotation.x = -Math.PI / 2;

      this.innerDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(width * 0.88, len),
        new THREE.MeshBasicMaterial({
          color: 0x0d9488,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      this.innerDisc.position.y = 0.012;

      const waveCrest = new THREE.Mesh(
        new THREE.BoxGeometry(width * 0.85, 0.35, 0.32),
        new THREE.MeshStandardMaterial({
          color: 0x99f6e4,
          emissive: 0x14b8a6,
          emissiveIntensity: 1.5,
          transparent: true,
          opacity: 0.78,
        })
      );
      waveCrest.position.set(0, 0.22, -len * 0.42);
      this.root.rotation.y = tg.angle ?? 0;
      this.root.add(border, this.innerDisc, waveCrest);
      return;
    }

    if (
      tg.kind === 'boss_cleave' ||
      tg.kind === 'shield_slam' ||
      tg.kind === 'boss_bramble_roar' ||
      tg.kind === 'boss_frost_breath'
    ) {
      // Directional cone telegraph (orange cleave, emerald Bramble Roar, icy Absolute Zero Breath)
      const coneColor =
        tg.kind === 'boss_bramble_roar'
          ? 0x4ade80
          : tg.kind === 'boss_frost_breath'
            ? 0x38bdf8
            : 0xfb923c;
      const fillColor =
        tg.kind === 'boss_bramble_roar'
          ? 0x22c55e
          : tg.kind === 'boss_frost_breath'
            ? 0x0ea5e9
            : 0xf97316;
      const arcRad = ((tg.arcDegrees ?? 125) * Math.PI) / 180;
      const thetaStart = Math.PI / 2 - arcRad / 2;
      this.addDarkConeFloor(tg.radius, thetaStart, arcRad);
      const outerConeGeo = new THREE.RingGeometry(
        Math.max(0.4, tg.radius - 0.18),
        tg.radius,
        24,
        1,
        thetaStart,
        arcRad
      );
      outerConeGeo.rotateX(-Math.PI / 2);
      const outerCone = new THREE.Mesh(
        outerConeGeo,
        new THREE.MeshBasicMaterial({
          color: coneColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      );
      const innerConeGeo = new THREE.CircleGeometry(tg.radius, 24, thetaStart, arcRad);
      innerConeGeo.rotateX(-Math.PI / 2);
      this.innerDisc = new THREE.Mesh(
        innerConeGeo,
        new THREE.MeshBasicMaterial({
          color: fillColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        })
      );
      this.root.rotation.y = (tg.angle ?? 0) - Math.PI / 2;
      this.root.add(outerCone, this.innerDisc);
      return;
    }

    if (
      tg.kind === 'boss_molten_fissure' ||
      tg.kind === 'boss_cinder_lash' ||
      (tg.kind === 'boss_arena_warning' && (tg.length ?? 0) > 0)
    ) {
      // Glowing lava fissure / fiery whip line oriented along tg.angle (forward = +Z in local before rotation.y)
      const len = tg.length ?? 10.5;
      const width = Math.max(1.8, (tg.radius || 1.5) * 2);
      this.addDarkRectFloor(width, len);
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(width, len),
        new THREE.MeshBasicMaterial({
          color: col,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: tg.kind === 'boss_molten_fissure' ? 0.52 : 0.36,
          depthWrite: false,
        })
      );
      strip.rotation.x = -Math.PI / 2;
      const core = new THREE.Mesh(
        new THREE.PlaneGeometry(width * 0.42, len),
        new THREE.MeshBasicMaterial({
          color: tg.kind === 'boss_molten_fissure' ? 0xfef08a : 0xfb923c,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      core.rotation.x = -Math.PI / 2;
      core.position.y = 0.012;
      this.innerDisc = strip;
      this.root.rotation.y = tg.angle ?? 0;
      this.root.add(strip, core);
      return;
    }

    if (tg.kind === 'boss_seismic_ring') {
      // Expanding seismic ring with clear inner safe pocket (Beat 2)
      this.addDarkCircleFloor(tg.radius);
      const innerSafe = Math.max(0.5, tg.innerRadius ?? 2.4);
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(tg.radius - 0.18, tg.radius, 40),
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;

      const safePocketRing = new THREE.Mesh(
        new THREE.RingGeometry(innerSafe - 0.14, innerSafe, 32),
        new THREE.MeshBasicMaterial({
          color: 0x4ade80,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      safePocketRing.rotation.x = -Math.PI / 2;

      this.innerDisc = new THREE.Mesh(
        new THREE.RingGeometry(innerSafe, tg.radius, 40),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      this.root.add(outerRing, safePocketRing, this.innerDisc);
      return;
    }

    if (tg.kind === 'spawn_portal') {
      // 1.2s glowing ground rune/portal telegraph before a mob materializes
      const runeRing = new THREE.Mesh(
        new THREE.RingGeometry(tg.radius * 0.72, tg.radius, 28),
        new THREE.MeshBasicMaterial({
          color: col,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      runeRing.rotation.x = -Math.PI / 2;

      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius * 0.72, 24),
        new THREE.MeshBasicMaterial({
          color: col,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      this.root.add(runeRing, this.innerDisc);
      return;
    }

    if (tg.kind === 'emergency_ward') {
      // High-clarity Field Triage Ward: bright luminous gold-white death-prevention ring for 1.5s,
      // then transitions smoothly to calm emerald-teal healing border for remaining 3.0s.
      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      });
      this.wardOuterRingMat = outerMat;
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.4, tg.radius - 0.28), tg.radius, 48),
        outerMat
      );
      outerRing.rotation.x = -Math.PI / 2;

      const innerHalo = new THREE.Mesh(
        new THREE.RingGeometry(tg.radius * 0.52, tg.radius * 0.56, 40),
        new THREE.MeshBasicMaterial({
          color: 0x5eead4,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      );
      innerHalo.rotation.x = -Math.PI / 2;

      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius, 48),
        new THREE.MeshBasicMaterial({
          color: 0x14b8a6,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;

      // Ground triage cross emblem in center so allies & enemies instantly read Emergency Ward
      const crossMat = new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      this.wardCrossMat = crossMat;
      const crossH = new THREE.Mesh(new THREE.PlaneGeometry(tg.radius * 0.62, tg.radius * 0.16), crossMat);
      crossH.rotation.x = -Math.PI / 2;
      crossH.position.y = 0.015;
      const crossV = new THREE.Mesh(new THREE.PlaneGeometry(tg.radius * 0.16, tg.radius * 0.62), crossMat);
      crossV.rotation.x = -Math.PI / 2;
      crossV.position.y = 0.016;

      const wardStructures = buildEmergencyWardStructures(tg.radius);
      this.wardCrossesGroup = wardStructures.crossGroup;
      this.root.add(this.innerDisc, innerHalo, outerRing, crossH, crossV, wardStructures.group);
      return;
    }

    if (tg.kind === 'briar_snare') {
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.2, tg.radius - 0.16), tg.radius, 32),
        new THREE.MeshBasicMaterial({
          color: 0x4ade80,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;

      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius, 28),
        new THREE.MeshBasicMaterial({
          color: 0x16a34a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      this.root.add(outerRing, this.innerDisc);

      // 3D curling vine cage arches + thorns
      const vineMat = new THREE.MeshStandardMaterial({
        color: 0x15803d,
        emissive: 0x4ade80,
        emissiveIntensity: 0.7,
        roughness: 0.65,
      });
      for (let i = 0; i < 3; i++) {
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(tg.radius * 0.84, 0.06, 6, 18, Math.PI),
          vineMat
        );
        arch.rotation.y = (i / 3) * Math.PI;
        this.root.add(arch);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const thorn = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.55, 5),
          vineMat
        );
        thorn.position.set(Math.cos(a) * (tg.radius * 0.86), 0.22, Math.sin(a) * (tg.radius * 0.86));
        thorn.rotation.z = Math.cos(a) * 0.45;
        thorn.rotation.x = -Math.sin(a) * 0.45;
        this.root.add(thorn);
      }

      // Musk spore THREE.Points cloud
      const sporeCount = 28;
      const sporeArr = new Float32Array(sporeCount * 3);
      for (let i = 0; i < sporeCount; i++) {
        const a = (i / sporeCount) * Math.PI * 2;
        const r = tg.radius * (0.25 + ((i * 5) % 8) * 0.09);
        sporeArr[i * 3] = Math.cos(a) * r;
        sporeArr[i * 3 + 1] = 0.25 + ((i * 3) % 7) * 0.22;
        sporeArr[i * 3 + 2] = Math.sin(a) * r;
      }
      const sporeGeo = new THREE.BufferGeometry();
      sporeGeo.setAttribute('position', new THREE.BufferAttribute(sporeArr, 3));
      const sporeTex = getSoftGlowParticleTexture();
      const spores = new THREE.Points(
        sporeGeo,
        new THREE.PointsMaterial({
          color: 0x86efac,
          ...(sporeTex ? { map: sporeTex } : {}),
          size: 0.28,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.sporePoints = spores;
      this.root.add(spores);
      return;
    }

    if (tg.kind === 'blizzard' || tg.kind === 'blizzard_storm') {
      const storm = buildBlizzardStorm3D(tg.radius);
      this.innerDisc = storm.groundMesh;
      this.stormGroundMat = storm.groundMat;
      this.stormRibbonGroup = storm.ribbonGroup;
      this.stormRibbonMat = storm.ribbonMat;
      this.stormOrbitGroup = storm.shardOrbitGroup;
      this.stormShardMat = storm.shardMat;
      this.stormPoints = storm.snowPoints;
      this.stormPositions = storm.snowPositions;
      this.stormPhases = storm.snowPhases;
      this.stormRadii = storm.snowRadii;
      this.stormHailPoints = storm.hailPoints;
      this.stormHailPositions = storm.hailPositions;
      this.stormHailPhases = storm.hailPhases;
      this.stormHailRadii = storm.hailRadii;
      this.root.add(storm.group);
      return;
    }

    if (tg.kind === 'hostile_takeover' || tg.kind === 'auditor_takeover') {
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.3, tg.radius - 0.22), tg.radius, 40),
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;

      const sealRing = new THREE.Mesh(
        new THREE.RingGeometry(tg.radius * 0.52, tg.radius * 0.58, 32),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      );
      sealRing.rotation.x = -Math.PI / 2;

      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius, 36),
        new THREE.MeshBasicMaterial({
          color: 0x065f46,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;

      const auditorVis = buildAuditorTakeoverVisual(tg.radius);
      this.auditorGroup = auditorVis.auditorGroup;
      this.auditorPaperGroup = auditorVis.paperGroup;
      this.auditorGavelArm = auditorVis.gavelArm;
      this.root.add(this.innerDisc, sealRing, outerRing, auditorVis.group);
      return;
    }

    if (tg.kind === 'drowned_grasp') {
      this.addDarkCircleFloor(tg.radius);
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.25, tg.radius - 0.18), tg.radius, 36),
        new THREE.MeshBasicMaterial({
          color: 0x2dd4bf,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;
      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius, 32),
        new THREE.MeshBasicMaterial({
          color: 0x0f766e,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      this.root.add(outerRing, this.innerDisc);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const claw = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.85, 5),
          new THREE.MeshStandardMaterial({
            color: 0xd1fae5,
            emissive: 0x14b8a6,
            emissiveIntensity: 1.2,
          })
        );
        claw.position.set(Math.cos(a) * tg.radius * 0.78, 0.38, Math.sin(a) * tg.radius * 0.78);
        claw.rotation.z = Math.cos(a) * 0.35;
        claw.rotation.x = -Math.sin(a) * 0.35;
        this.root.add(claw);
      }
      return;
    }

    if (tg.kind === 'gilded_tithe') {
      this.addDarkCircleFloor(tg.radius);
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.3, tg.radius - 0.2), tg.radius, 36),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;
      const bodyBlockRing = new THREE.Mesh(
        new THREE.RingGeometry(tg.radius * 0.45, tg.radius * 0.56, 28),
        new THREE.MeshBasicMaterial({
          color: 0x2dd4bf,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
        })
      );
      bodyBlockRing.rotation.x = -Math.PI / 2;
      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius, 32),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.26,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      const urn = buildGildedUrnMesh();
      urn.position.y = 7.0;
      this.fallingUrnMesh = urn;
      this.root.add(outerRing, bodyBlockRing, this.innerDisc, urn);
      return;
    }

    if (tg.kind === 'meteor_crater') {
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.25, tg.radius - 0.22), tg.radius, 36),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;
      this.innerDisc = new THREE.Mesh(
        new THREE.CircleGeometry(tg.radius, 32),
        new THREE.MeshBasicMaterial({
          color: 0x451a03,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
        })
      );
      this.innerDisc.rotation.x = -Math.PI / 2;
      const embers = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const stone = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.22, 0),
          new THREE.MeshStandardMaterial({
            color: 0x451a03,
            emissive: 0xf97316,
            emissiveIntensity: 1.8,
            roughness: 0.7,
          })
        );
        stone.position.set(Math.cos(a) * tg.radius * 0.72, 0.14, Math.sin(a) * tg.radius * 0.72);
        embers.add(stone);
      }
      this.craterEmberGroup = embers;
      this.root.add(outerRing, this.innerDisc, embers);
      return;
    }

    if (isHostile) {
      this.addDarkCircleFloor(tg.radius);
    }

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

    if (tg.kind === 'meteor') {
      const boulder = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.15, 0),
        new THREE.MeshStandardMaterial({
          color: 0x7c2d12,
          emissive: 0xf97316,
          emissiveIntensity: 2.4,
          roughness: 0.65,
        })
      );
      boulder.position.set(0, 14, 0);
      this.fallingMeteorMesh = boulder;
      this.root.add(boulder);
    }
  }

  public sync(tg: GroundTelegraphState, localTeamOverride?: PlayerState['team'] | null): void {
    const activeTeam = localTeamOverride ?? viewerLocalTeam;
    if (tg.concealedFromTeam && activeTeam && tg.concealedFromTeam === activeTeam) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.root.position.x = tg.x;
    this.root.position.z = tg.z;
    const progress = Math.max(0.08, 1 - tg.ttl / Math.max(0.1, tg.maxTtl));

    if (tg.kind === 'flame_wall') {
      this.root.rotation.y = tg.angle ?? 0;
      if (this.flamePillarGroup) {
        const now = performance.now() * 0.012;
        for (let i = 0; i < this.flamePillarGroup.children.length; i++) {
          const child = this.flamePillarGroup.children[i];
          child.scale.y = 0.82 + Math.sin(now + i * 1.4) * 0.26;
        }
      }
      return;
    }

    if (tg.kind === 'emergency_ward') {
      const elapsed = Math.max(0, tg.maxTtl - tg.ttl);
      const immortalActive = elapsed <= 1.5;
      const now = performance.now();
      const pulse = 0.5 + 0.5 * Math.sin(now * (immortalActive ? 0.018 : 0.008));
      if (this.wardOuterRingMat) {
        this.wardOuterRingMat.color.setHex(immortalActive ? 0xfef08a : 0x2dd4bf);
        this.wardOuterRingMat.opacity = immortalActive ? 0.86 + pulse * 0.14 : 0.62 + pulse * 0.2;
      }
      if (this.wardCrossMat) {
        this.wardCrossMat.color.setHex(immortalActive ? 0xfef9c3 : 0x99f6e4);
        this.wardCrossMat.opacity = immortalActive ? 0.78 + pulse * 0.18 : 0.48 + pulse * 0.16;
      }
      (this.innerDisc.material as THREE.MeshBasicMaterial).opacity = immortalActive
        ? 0.28 + pulse * 0.08
        : 0.18 + pulse * 0.05;
      if (this.wardCrossesGroup) {
        this.wardCrossesGroup.rotation.y = now * 0.0008;
        for (let i = 0; i < this.wardCrossesGroup.children.length; i++) {
          const c = this.wardCrossesGroup.children[i];
          c.position.y = 0.35 + ((now * 0.0012 + i * 0.33) % 1.4);
        }
      }
      return;
    }

    if (tg.kind === 'blizzard' || tg.kind === 'blizzard_storm') {
      const elapsedSec = performance.now() * 0.001;
      const t = elapsedSec * 3.0;
      if (this.stormGroundMat) {
        this.stormGroundMat.uniforms.uTime.value = elapsedSec;
      }
      if (this.stormRibbonMat) {
        this.stormRibbonMat.uniforms.uTime.value = elapsedSec;
      }
      if (this.stormShardMat) {
        this.stormShardMat.uniforms.uTime.value = elapsedSec;
      }
      if (this.stormRibbonGroup) {
        this.stormRibbonGroup.rotation.y = -elapsedSec * 1.85;
      }
      if (this.stormOrbitGroup) {
        this.stormOrbitGroup.rotation.y = t * 1.1;
      }
      if (this.stormPoints && this.stormPositions && this.stormPhases && this.stormRadii) {
        const count = this.stormPhases.length;
        for (let i = 0; i < count; i++) {
          const a = this.stormPhases[i] + t * (1.2 + (i % 3) * 0.35);
          const r = this.stormRadii[i];
          this.stormPositions[i * 3] = Math.cos(a) * r;
          this.stormPositions[i * 3 + 1] = 0.25 + ((3.8 - ((t * 1.3 + i * 0.27) % 3.6)) % 3.6);
          this.stormPositions[i * 3 + 2] = Math.sin(a) * r;
        }
        (this.stormPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
      if (
        this.stormHailPoints &&
        this.stormHailPositions &&
        this.stormHailPhases &&
        this.stormHailRadii
      ) {
        const count = this.stormHailPhases.length;
        for (let i = 0; i < count; i++) {
          const a = this.stormHailPhases[i] - t * (1.7 + (i % 2) * 0.45);
          const r = this.stormHailRadii[i];
          this.stormHailPositions[i * 3] = Math.cos(a) * r;
          this.stormHailPositions[i * 3 + 1] = 0.18 + ((4.4 - ((t * 2.4 + i * 0.41) % 4.2)) % 4.2);
          this.stormHailPositions[i * 3 + 2] = Math.sin(a) * r;
        }
        (this.stormHailPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
      return;
    }

    if (tg.kind === 'hostile_takeover' || tg.kind === 'auditor_takeover') {
      const elapsed = Math.max(0, tg.maxTtl - tg.ttl);
      const poof = Math.min(1, elapsed / 0.3);
      const now = performance.now() * 0.004;
      if (this.auditorGroup) {
        this.auditorGroup.scale.setScalar(0.2 + 0.8 * poof);
        this.auditorGroup.position.y = (1 - poof) * -0.4;
      }
      if (this.auditorPaperGroup) {
        this.auditorPaperGroup.rotation.y = now * 0.85;
      }
      if (this.auditorGavelArm) {
        this.auditorGavelArm.rotation.x = Math.sin(now * 2.4) * 0.45;
      }
      const pulse = 0.5 + 0.5 * Math.sin(now * 2.2);
      (this.innerDisc.material as THREE.MeshBasicMaterial).opacity = 0.18 + pulse * 0.1;
      return;
    }

    if (tg.kind === 'gilded_tithe') {
      this.innerDisc.scale.setScalar(progress);
      if (this.fallingUrnMesh) {
        const remain = Math.max(0, tg.ttl / Math.max(0.1, tg.maxTtl));
        this.fallingUrnMesh.position.y = 0.35 + remain * 7.5;
        this.fallingUrnMesh.rotation.y += 0.08;
      }
      return;
    }

    if (tg.kind === 'meteor_crater') {
      if (this.craterEmberGroup) {
        const now = performance.now() * 0.008;
        for (let i = 0; i < this.craterEmberGroup.children.length; i++) {
          const st = this.craterEmberGroup.children[i];
          st.position.y = 0.12 + Math.abs(Math.sin(now + i)) * 0.35;
        }
      }
      return;
    }

    if (this.fallingMeteorMesh && tg.kind === 'meteor') {
      const remain = Math.max(0, tg.ttl / Math.max(0.1, tg.maxTtl));
      this.fallingMeteorMesh.position.y = 0.9 + remain * 14.5;
      this.fallingMeteorMesh.rotation.x += 0.14;
      this.fallingMeteorMesh.rotation.z += 0.1;
    }

    if (
      tg.kind === 'meteor' ||
      tg.kind === 'boss_smash' ||
      tg.kind === 'boss_cleave' ||
      tg.kind === 'boss_seismic_ring' ||
      tg.kind === 'boss_bramble_roar' ||
      tg.kind === 'boss_superheated_nova' ||
      tg.kind === 'boss_glacial_spire' ||
      tg.kind === 'boss_frost_breath' ||
      tg.kind === 'boss_gale_buffet' ||
      tg.kind === 'boss_arena_warning' ||
      tg.kind === 'spawn_portal' ||
      tg.kind === 'orc_slam' ||
      tg.kind === 'enemy_hex' ||
      tg.kind === 'shield_slam' ||
      tg.kind === 'fire_pot' ||
      tg.kind === 'objective_beacon' ||
      tg.kind === 'drowned_grasp'
    ) {
      if (tg.kind === 'spawn_portal' || tg.kind === 'boss_arena_warning') {
        if ((tg.length ?? 0) <= 0) this.root.rotation.y += 0.04;
      }
      if ((tg.length ?? 0) <= 0) {
        this.innerDisc.scale.setScalar(progress);
      }
    } else if (tg.kind === 'tidal_edict') {
      this.root.rotation.y = tg.angle ?? 0;
      this.innerDisc.scale.set(progress, 1, 1);
    } else if (tg.kind === 'boss_molten_fissure') {
      const pulse = 0.42 + 0.22 * Math.sin(performance.now() * 0.012);
      (this.innerDisc.material as THREE.MeshBasicMaterial).opacity = pulse;
      this.innerDisc.scale.setScalar(1);
    } else if (tg.kind === 'boss_cinder_lash') {
      this.innerDisc.scale.set(progress, 1, 1);
    } else if (tg.kind === 'briar_snare') {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.01);
      (this.innerDisc.material as THREE.MeshBasicMaterial).opacity = 0.18 + pulse * 0.12;
      this.innerDisc.scale.setScalar(1);
      if (this.sporePoints) {
        this.sporePoints.rotation.y += 0.025;
      }
    } else {
      this.innerDisc.scale.setScalar(1);
    }
  }

  public dispose(): void {
    disposeMeshTree(this.root);
  }
}

/**
 * Live client-side ground-plane skillshot telegraph projected from local hero toward mouse raycast point.
 * Wraps HeroAimPreview to render shape-accurate cone / line / circle / self_ring / wall previews.
 */
export class LocalAimTelegraphMesh {
  public readonly root: THREE.Group;
  private readonly preview: HeroAimPreview;

  constructor() {
    this.preview = new HeroAimPreview();
    this.root = this.preview.root;
  }

  public getConeConfig(): { radius: number; arcDegrees: number } | null {
    return this.preview.getConeConfig();
  }

  public getActiveShape() {
    return this.preview.getActiveShape();
  }

  public getCurrentSpec() {
    return this.preview.getCurrentSpec();
  }

  public update(
    player: PlayerState | undefined,
    aimWorldX: number,
    aimWorldZ: number,
    aimAngle: number,
    visible: boolean,
    activeSlot: AimPreviewSlot = 'lmb'
  ): void {
    this.preview.update(player, aimWorldX, aimWorldZ, aimAngle, visible, activeSlot);
  }

  public dispose(): void {
    this.preview.dispose();
  }
}

export class LootMesh {
  public readonly root: THREE.Group;
  /** Killer-team claim ring (gold piles only); hidden once the claim window ends. */
  private claimRing: THREE.Mesh | null = null;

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
      if (loot.claimTeam) {
        const ringGeo = new THREE.RingGeometry(0.62, 0.82, 28);
        ringGeo.rotateX(-Math.PI / 2);
        this.claimRing = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false })
        );
        // Sit on the floor: the root hovers ~0.42 above it
        this.claimRing.position.y = -0.38;
        this.root.add(this.claimRing);
      }
    } else if (loot.kind === 'health_food') {
      const food = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), mat);
      this.root.add(food);
    } else {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), mat);
      this.root.add(gem);
    }
  }

  /** `clockSec` is the match clock (matchState.elapsedSec); the ring shows until `claimUntilSec`. */
  public update(elapsed: number, loot?: LootState, clockSec?: number): void {
    this.root.rotation.y = elapsed * 2.6;
    this.root.position.y = 0.42 + Math.sin(elapsed * 4) * 0.12;
    if (this.claimRing && loot) {
      const col = claimRingColor(loot, clockSec);
      this.claimRing.visible = col !== null;
      if (col !== null) (this.claimRing.material as THREE.MeshBasicMaterial).color.setHex(col);
    }
  }

  /** Ring geometry and material are children of root, so the tree walk frees them too. */
  public dispose(): void {
    disposeMeshTree(this.root);
    this.claimRing = null;
  }
}

export class ResourceNodeMesh {
  public readonly root: THREE.Group;
  private readonly glowGroup: THREE.Group;
  private readonly ringMesh: THREE.Mesh;
  private readonly ownedMeshes: THREE.Mesh[];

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

    // Track only the code-built meshes we own; PropModels.swapInto injects shared-geometry/texture clones.
    this.ownedMeshes = [this.ringMesh, ...(this.glowGroup.children as THREE.Mesh[])];

    // Meshy resource models replace the code-built node once their files are present
    const modelName: Record<ResourceNodeState['kind'], PropModelName> = {
      mithril_ore: 'ore_mithril',
      arcane_crystal: 'arcane_crystal',
      sunpetal_herb: 'sunpetal_herb',
      relic_cache: 'relic_cache',
    };
    PropModels.swapInto(this.glowGroup, modelName[node.kind]);
  }

  public sync(node: ResourceNodeState, elapsed: number): void {
    this.root.visible = !node.collected;
    if (!node.collected) {
      this.ringMesh.scale.setScalar(0.95 + Math.sin(elapsed * 3.5) * 0.08);
    }
  }

  public dispose(): void {
    for (const mesh of this.ownedMeshes) {
      mesh.geometry?.dispose();
      disposeObjectMaterials(mesh.material);
    }
  }
}

export class ShrineHazardMesh {
  public readonly root: THREE.Group;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly coreMesh: THREE.Mesh;
  private readonly ownedMeshes: THREE.Mesh[];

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

    const pieceName: Record<ShrineHazardState['kind'], SetPieceName> = {
      healing_shrine: 'shrine_healing',
      war_drum_shrine: 'shrine_drum',
      cinder_vent: 'shrine_vent',
      briar_thorns: 'shrine_briar',
      arcane_obelisk: 'shrine_obelisk',
    };
    const piece = SetPieces.create(pieceName[shrine.kind] ?? 'shrine_obelisk');
    piece.group.scale.setScalar(SHRINE_PROP_SCALE);
    // The glowing part shows whether the shrine is ready
    this.coreMesh = piece.glow ?? new THREE.Mesh();

    this.ownedMeshes = [ring, disc];
    this.root.add(ring, disc, piece.group);
  }

  public sync(shrine: ShrineHazardState, elapsed: number): void {
    const ready = shrine.cooldown <= 0.05;
    this.ringMat.opacity = ready ? 0.72 : 0.18;
    this.coreMesh.visible = ready || shrine.isHazard;
    void elapsed;
  }

  public dispose(): void {
    // Only dispose ring and disc; SetPieces.create() shares geometry and materials across instances.
    for (const mesh of this.ownedMeshes) {
      mesh.geometry?.dispose();
      disposeObjectMaterials(mesh.material);
    }
  }
}

export class FrontierGhostMesh {
  public readonly root: THREE.Group;
  public readonly slot: OpenExitSlot;
  private readonly borderMesh: THREE.Mesh;
  private readonly planeMat: THREE.MeshBasicMaterial;
  private readonly borderMat: THREE.MeshBasicMaterial;
  private readonly gridMat: THREE.LineBasicMaterial;
  private readonly connectorGroup: THREE.Group;
  private hovered = false;
  private valid = true;

  constructor(slot: OpenExitSlot) {
    this.slot = slot;
    this.root = new THREE.Group();
    this.root.position.set(slot.gridX * TILE_WORLD_SIZE, 0.22, slot.gridZ * TILE_WORLD_SIZE);

    const planeSize = TILE_WORLD_SIZE - 2.2;
    this.planeMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(planeSize, planeSize), this.planeMat);
    plane.rotation.x = -Math.PI / 2;
    plane.userData.frontierSlot = slot;
    plane.renderOrder = 34;

    // Crisp 4x4 tactical grid so the slot reads as "placeable board square" from the overhead camera
    const half = planeSize / 2;
    const gridPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = -half + (planeSize * i) / 4;
      gridPts.push(new THREE.Vector3(t, 0.05, -half), new THREE.Vector3(t, 0.05, half));
      gridPts.push(new THREE.Vector3(-half, 0.05, t), new THREE.Vector3(half, 0.05, t));
    }
    this.gridMat = new THREE.LineBasicMaterial({
      color: 0xbbf7d0,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const grid = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(gridPts), this.gridMat);
    grid.renderOrder = 35;

    const ringOuter = TILE_WORLD_SIZE * 0.47;
    const ringInner = ringOuter - 1.6;
    this.borderMat = new THREE.MeshBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.borderMesh = new THREE.Mesh(new THREE.RingGeometry(ringInner, ringOuter, 4), this.borderMat);
    this.borderMesh.rotation.x = -Math.PI / 2;
    this.borderMesh.rotation.z = Math.PI / 4;
    this.borderMesh.renderOrder = 36;

    // Arrows on edges that MUST connect (toward existing tiles' open exits)
    this.connectorGroup = new THREE.Group();
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.9, depthWrite: false });
    for (const dir of slot.requiredExits) {
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.6, 3), arrowMat);
      arrow.rotation.x = -Math.PI / 2; // point along -Z (North) by default
      const holder = new THREE.Group();
      holder.add(arrow);
      const d = half - 2.2;
      if (dir === 'N') holder.position.set(0, 0.3, -d);
      else if (dir === 'S') {
        holder.position.set(0, 0.3, d);
        holder.rotation.y = Math.PI;
      } else if (dir === 'E') {
        holder.position.set(d, 0.3, 0);
        holder.rotation.y = -Math.PI / 2;
      } else {
        holder.position.set(-d, 0.3, 0);
        holder.rotation.y = Math.PI / 2;
      }
      arrow.renderOrder = 37;
      this.connectorGroup.add(holder);
    }

    this.root.add(plane, grid, this.borderMesh, this.connectorGroup);
  }

  /** valid = the currently selected card + rotation can attach here; connections >= 2 = loop bridge */
  public setVisualState(valid: boolean, hovered: boolean, connections = 1): void {
    this.valid = valid;
    this.hovered = hovered;
    const base = !valid ? 0xf87171 : connections >= 2 ? 0xfde047 : 0x4ade80;
    this.planeMat.color.setHex(base);
    this.borderMat.color.setHex(!valid ? 0xfca5a5 : connections >= 2 ? 0xfef08a : 0x86efac);
    this.gridMat.color.setHex(!valid ? 0xfecaca : 0xbbf7d0);
    this.planeMat.opacity = hovered ? 0.3 : valid ? 0.16 : 0.1;
    this.gridMat.opacity = hovered ? 0.62 : 0.32;
    this.borderMat.opacity = hovered ? 0.95 : 0.62;
  }

  public update(elapsed: number): void {
    const amp = this.hovered ? 0.04 : 0.025;
    this.borderMesh.scale.setScalar(0.98 + Math.sin(elapsed * (this.hovered ? 7 : 4)) * amp);
    this.connectorGroup.position.y = Math.abs(Math.sin(elapsed * 3)) * (this.valid ? 0.8 : 0.2);
  }
}

const PREVIEW_BIOME_COLORS: Record<string, number> = {
  fountain: 0x4e4132,
  whispering_forest: 0x2f5a2a,
  mossy_cavern: 0x2f3c55,
  ruined_market: 0x6b4b2c,
  sunken_courtyard: 0x285450,
};

const HOLOGRAM_WALL_PALETTE: Readonly<
  Record<TopologyWallMaterialKind, { fill: number; edge: number }>
> = {
  hedge: { fill: 0x34d399, edge: 0x86efac },
  stone_wall: { fill: 0x94a3b8, edge: 0xe2e8f0 },
  chasm_pit: { fill: 0x05040a, edge: 0xf97316 },
  parapet: { fill: 0x38bdf8, edge: 0xbae6fd },
  iron_grate: { fill: 0xf59e0b, edge: 0xfde047 },
  stanchion: { fill: 0xd97706, edge: 0xfef08a },
  breach_plug: { fill: 0xf97316, edge: 0xfdba74 },
};

function createFlowChevronGeometry(length: number): THREE.ExtrudeGeometry {
  const halfW = length * 0.42;
  const tip = length * 0.52;
  const notch = -length * 0.14;
  const tail = -length * 0.48;
  const shape = new THREE.Shape();
  shape.moveTo(0, tip);
  shape.lineTo(halfW, tail);
  shape.lineTo(0, notch);
  shape.lineTo(-halfW, tail);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: false,
  });
  // Lay flat onto XZ plane so shape +Y maps to +Z (aligned with yaw = atan2(dx, dz))
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.22, 0);
  return geo;
}

function disposeUniqueMeshTree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const anyObj = obj as THREE.Mesh & THREE.Points & THREE.Line;
    if (anyObj.geometry) geos.add(anyObj.geometry);
    const mat = anyObj.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const m of mat) mats.add(m);
    } else if (mat) {
      mats.add(mat);
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

/**
 * Translucent, live "what you will place" preview of the selected card, rendered directly
 * onto the hovered frontier slot in world space (biome floor, rotated exits, 3D hologram
 * topology walls, sunken chasm cutouts, directional flow arrows, obstacles, spawners,
 * shrine radius). Rebuilds only when card / rotation / slot / deck / context changes.
 */
export class HoveredTilePreviewMesh {
  public readonly root: THREE.Group;
  private content: THREE.Group | null = null;
  private signature = '';
  private readonly borderMat: THREE.MeshBasicMaterial;
  private readonly border: THREE.Mesh;
  private readonly blueprintPreview: TileBlueprintPreview;
  private flowArrowMats: THREE.MeshBasicMaterial[] = [];
  private isMidlinePreview = false;

  constructor() {
    this.root = new THREE.Group();
    this.root.visible = false;
    const ringOuter = TILE_WORLD_SIZE * 0.5;
    this.borderMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.border = new THREE.Mesh(new THREE.RingGeometry(ringOuter - 1.0, ringOuter, 4), this.borderMat);
    this.border.rotation.x = -Math.PI / 2;
    this.border.rotation.z = Math.PI / 4;
    this.border.position.y = 0.6;
    this.border.renderOrder = 39;
    this.root.add(this.border);

    this.blueprintPreview = new TileBlueprintPreview();
    this.root.add(this.blueprintPreview.root);
  }

  public get lastAnalysis(): TileBlueprintAnalysis | null {
    return this.blueprintPreview.lastAnalysis;
  }

  public hide(): void {
    this.root.visible = false;
    this.blueprintPreview.hide();
  }

  public show(
    card: {
      cardId: string;
      deckId?: DeckThemeId;
      archetypeId?: string;
      cardArchitecture?: string;
      topologyId?: string;
      name?: string;
      cardNumber?: number;
      biome: string;
      tier?: TileTier;
      pokerRole?: BlueprintCardInput['pokerRole'];
      lateGameDynamic?: TileLateGameDynamic;
      forceDangerTier?: 1 | 2 | 3;
      baseExits: CardinalDir[];
      obstacles: { x: number; z: number; radius: number; kind?: string; scale?: number }[];
      spawnerSlots: [number, number][];
      shrineHazard: { x: number; z: number; radius: number; isHazard: boolean } | null;
      chestOffset?: [number, number];
      bannerOffset?: { x: number; z: number };
      accentColor?: string;
    },
    slot: OpenExitSlot,
    rotation: number,
    valid: boolean,
    context?: TileBlueprintContext
  ): void {
    this.root.visible = true;
    this.root.position.set(slot.gridX * TILE_WORLD_SIZE, 0.3, slot.gridZ * TILE_WORLD_SIZE);

    const blueprintBiome: PlayableBiome =
      card.biome === 'mossy_cavern' ||
      card.biome === 'ruined_market' ||
      card.biome === 'sunken_courtyard' ||
      card.biome === 'whispering_forest'
        ? card.biome
        : 'whispering_forest';

    const resolvedContext: TileBlueprintContext = {
      ...context,
      deckId: context?.deckId ?? card.deckId ?? getMatchDeckId(),
    };

    const analysis = this.blueprintPreview.update(
      {
        cardId: card.cardId,
        deckId: card.deckId ?? resolvedContext.deckId,
        archetypeId: card.archetypeId,
        cardArchitecture: card.cardArchitecture,
        topologyId: card.topologyId,
        name: card.name,
        cardNumber: card.cardNumber ?? 1,
        biome: blueprintBiome,
        tier: card.tier,
        pokerRole: card.pokerRole,
        lateGameDynamic: card.lateGameDynamic,
        forceDangerTier: card.forceDangerTier,
        baseExits: card.baseExits,
        obstacles: card.obstacles,
        spawnerSlots: card.spawnerSlots,
        shrineHazard: card.shrineHazard,
        chestOffset: card.chestOffset,
        bannerOffset: card.bannerOffset,
      },
      slot,
      rotation,
      valid,
      resolvedContext
    );
    // Keep blueprintPreview centered on HoveredTilePreviewMesh.root (which is already positioned at the slot)
    this.blueprintPreview.root.position.set(0, 0.04, 0);

    this.isMidlinePreview = analysis.isMidlineSeam;
    this.borderMat.color.setHex(
      !valid ? 0xef4444 : analysis.isMidlineSeam ? 0xf59e0b : 0x4ade80
    );

    const sig = [
      card.cardId,
      analysis.resolvedDeckId,
      analysis.compiledTopology.templateId,
      analysis.compiledTopology.aceVariant ?? '',
      rotation,
      slot.gridX,
      slot.gridZ,
      valid ? 1 : 0,
      analysis.isMidlineSeam ? 1 : 0,
    ].join('|');
    if (sig === this.signature) return;
    this.signature = sig;

    this.flowArrowMats.length = 0;
    if (this.content) {
      this.root.remove(this.content);
      disposeUniqueMeshTree(this.content);
    }
    const g = new THREE.Group();
    this.content = g;
    this.root.add(g);

    const size = TILE_WORLD_SIZE - 2.6;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({
        color: valid ? PREVIEW_BIOME_COLORS[card.biome] ?? 0x2f5a2a : 0x5a1d1d,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = 36;
    g.add(floor);

    const accent = new THREE.Color(card.accentColor || '#fde047');
    // Exit corridors (rotated), drawn as bright lanes from centre to edge
    const exits = rotateExits(card.baseExits, rotation);
    const laneMat = new THREE.MeshBasicMaterial({
      color: analysis.isMidlineSeam && valid ? 0xf59e0b : accent,
      transparent: true,
      opacity: analysis.isMidlineSeam ? 0.62 : 0.55,
      depthWrite: false,
    });
    for (const dir of exits) {
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(5.2, size / 2), laneMat);
      lane.rotation.x = -Math.PI / 2;
      const off = size / 4;
      if (dir === 'N') lane.position.set(0, 0.08, -off);
      else if (dir === 'S') lane.position.set(0, 0.08, off);
      else if (dir === 'E') {
        lane.position.set(off, 0.08, 0);
        lane.rotation.z = Math.PI / 2;
      } else {
        lane.position.set(-off, 0.08, 0);
        lane.rotation.z = Math.PI / 2;
      }
      lane.renderOrder = 37;
      g.add(lane);
    }

    // 1. Translucent 3D Hologram Topology Wall Prisms (height 1.8–2.2u, rotated live with `T`)
    const wallGroup = new THREE.Group();
    wallGroup.name = 'hologram_topology_walls';
    for (const wall of analysis.topologyWalls) {
      const dx = wall.bx - wall.ax;
      const dz = wall.bz - wall.az;
      const segLen = Math.hypot(dx, dz);
      const prismLen = Math.max(wall.halfWidth * 2, segLen + wall.halfWidth * 1.4);
      const prismWidth = wall.halfWidth * 2;
      const prismHeight = wall.height; // clamped 1.8..2.2u in TileBlueprintPreview
      const yaw = segLen > 0.001 ? Math.atan2(dx, dz) : 0;

      const pal = HOLOGRAM_WALL_PALETTE[wall.materialKind] ?? HOLOGRAM_WALL_PALETTE.stone_wall;
      const isHalfCover = (wall.mask & TOPOLOGY_MASK.PROJ) === 0;
      const fillOpacity = wall.defaultOpen ? 0.18 : isHalfCover ? 0.28 : 0.38;

      const boxGeo = new THREE.BoxGeometry(prismWidth, prismHeight, prismLen);
      const boxMat = new THREE.MeshBasicMaterial({
        color: valid ? pal.fill : 0xdc2626,
        transparent: true,
        opacity: fillOpacity,
        depthWrite: false,
      });
      const wallMesh = new THREE.Mesh(boxGeo, boxMat);
      wallMesh.position.set((wall.ax + wall.bx) * 0.5, prismHeight * 0.5 + 0.06, (wall.az + wall.bz) * 0.5);
      wallMesh.rotation.y = yaw;
      wallMesh.renderOrder = 39;

      const edgeGeo = new THREE.EdgesGeometry(boxGeo);
      const edgeMat = new THREE.LineBasicMaterial({
        color: valid ? pal.edge : 0xfca5a5,
        transparent: true,
        opacity: wall.defaultOpen ? 0.88 : 0.78,
        depthWrite: false,
      });
      const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLines.renderOrder = 40;
      wallMesh.add(edgeLines);

      wallGroup.add(wallMesh);
    }
    g.add(wallGroup);

    // 2. Sunken Dark Negative-Space CHASM Pit Cutouts
    const chasmGroup = new THREE.Group();
    chasmGroup.name = 'hologram_chasm_cutouts';
    for (const chasm of analysis.topologyChasms) {
      const dx = chasm.bx - chasm.ax;
      const dz = chasm.bz - chasm.az;
      const segLen = Math.hypot(dx, dz);
      const pitLen = Math.max(chasm.halfWidth * 2, segLen + chasm.halfWidth * 1.6);
      const pitWidth = chasm.halfWidth * 2;
      const yaw = segLen > 0.001 ? Math.atan2(dx, dz) : 0;

      const pitGeo = new THREE.BoxGeometry(pitWidth, 0.42, pitLen);
      const pitMat = new THREE.MeshBasicMaterial({
        color: 0x05040a,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const pitMesh = new THREE.Mesh(pitGeo, pitMat);
      pitMesh.position.set((chasm.ax + chasm.bx) * 0.5, -0.1, (chasm.az + chasm.bz) * 0.5);
      pitMesh.rotation.y = yaw;
      pitMesh.renderOrder = 37;

      const lipSourceGeo = new THREE.BoxGeometry(pitWidth, 0.08, pitLen);
      const lipGeo = new THREE.EdgesGeometry(lipSourceGeo);
      lipSourceGeo.dispose();
      const lipMat = new THREE.LineBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      const lipLines = new THREE.LineSegments(lipGeo, lipMat);
      lipLines.position.y = 0.21;
      lipLines.renderOrder = 39;
      pitMesh.add(lipLines);

      chasmGroup.add(pitMesh);
    }
    g.add(chasmGroup);

    // 3. Directional Choke / Slipstream / Midline Approach Flow Arrows (rotate live on `T`)
    const flowGroup = new THREE.Group();
    flowGroup.name = 'hologram_flow_arrows';
    for (const arrow of analysis.flowArrows) {
      const isMidline = analysis.isMidlineSeam;
      const arrowScale = isMidline ? 1.28 : 1.0;
      const fillHex = isMidline
        ? 0xfde047
        : arrow.kind === 'slipstream_cw'
          ? 0x38bdf8
          : arrow.kind === 'choke_funnel' || arrow.kind === 'vault_throat'
            ? 0xf59e0b
            : 0xfef3c7;
      const edgeHex = isMidline ? 0xd97706 : 0x1c1917;

      const chevronGeo = createFlowChevronGeometry(arrow.length * arrowScale);
      const chevronMat = new THREE.MeshBasicMaterial({
        color: valid ? fillHex : 0xf87171,
        transparent: true,
        opacity: isMidline ? 0.9 : 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.flowArrowMats.push(chevronMat);

      const chevronMesh = new THREE.Mesh(chevronGeo, chevronMat);
      chevronMesh.position.set(arrow.x, isMidline ? 0.42 : 0.24, arrow.z);
      chevronMesh.rotation.y = arrow.yaw;
      chevronMesh.renderOrder = 41;

      const outlineGeo = new THREE.EdgesGeometry(chevronGeo);
      const outlineMat = new THREE.LineBasicMaterial({
        color: valid ? edgeHex : 0xef4444,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const outline = new THREE.LineSegments(outlineGeo, outlineMat);
      outline.renderOrder = 42;
      chevronMesh.add(outline);

      flowGroup.add(chevronMesh);
    }
    g.add(flowGroup);

    const obsMat = new THREE.MeshBasicMaterial({ color: 0x1c1917, transparent: true, opacity: 0.7, depthWrite: false });
    for (const ob of card.obstacles) {
      const [rx, rz] = rotateLocalPoint(ob.x, ob.z, rotation);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(Math.max(0.8, ob.radius), 12), obsMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(rx, 0.12, rz);
      disc.renderOrder = 38;
      g.add(disc);
    }

    const spawnMat = new THREE.MeshBasicMaterial({ color: 0xef4444, depthWrite: false });
    for (const [sx, sz] of card.spawnerSlots) {
      const [rx, rz] = rotateLocalPoint(sx, sz, rotation);
      const skull = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), spawnMat);
      skull.position.set(rx, 1.2, rz);
      skull.renderOrder = 39;
      g.add(skull);
    }

    if (card.shrineHazard) {
      const sh = card.shrineHazard;
      const [rx, rz] = rotateLocalPoint(sh.x, sh.z, rotation);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.5, sh.radius - 0.5), sh.radius, 28),
        new THREE.MeshBasicMaterial({
          color: sh.isHazard ? 0xf97316 : 0x22d3ee,
          transparent: true,
          opacity: 0.8,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(rx, 0.14, rz);
      ring.renderOrder = 38;
      g.add(ring);
    }
  }

  public update(elapsed: number): void {
    if (!this.root.visible) return;
    this.border.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.015);
    this.borderMat.opacity = 0.7 + Math.sin(elapsed * 6) * 0.2;
    if (this.flowArrowMats.length > 0) {
      const pulse = this.isMidlinePreview
        ? 0.72 + Math.sin(elapsed * 5.2) * 0.24
        : 0.58 + Math.sin(elapsed * 3.6) * 0.16;
      for (const m of this.flowArrowMats) m.opacity = pulse;
    }
    this.blueprintPreview.tick(elapsed);
  }

  public dispose(): void {
    this.flowArrowMats.length = 0;
    this.blueprintPreview.dispose();
    if (this.content) {
      disposeUniqueMeshTree(this.content);
      this.content = null;
    }
    this.border.geometry.dispose();
    this.borderMat.dispose();
  }
}

/**
 * 3D Claimable Territory Banner. The banner IS the turret: a ballista on the pole turns to aim,
 * kicks back when it fires, shows its range on the ground near you and draws a line to the
 * hero it has locked onto.
 */
/** The banner turret model's height in world units, and how long it takes to rise when a tile is claimed. */
const BANNER_MODEL_HEIGHT = 4.6;
const BANNER_RISE_SEC = 0.8;
/** Only parts of the banner model above this height (its own metres) are treated as cloth. */
const BANNER_CLOTH_MIN_Y = 2.5;

// ---- Banner turret (ballista) tunables ------------------------------------------------------
/** How far the turret shoots. Mirrors TURRET_RANGE in server/src/game/territorySystem.ts. */
const TURRET_RANGE = 13.5;
/** The range ring shows while you are this close to the banner. */
const TURRET_RING_SHOW_DIST = TURRET_RANGE + 8;
const TURRET_RING_WIDTH = 0.22;
const TURRET_RING_OPACITY = 0.18;
/** Ring and aim line are brighter while the ballista is locked onto you. */
const TURRET_RING_OPACITY_ON_ME = 0.42;
const TURRET_RING_FADE_RATE = 5;
/** Red-white flash when the ballista locks onto a hero. */
const TURRET_LOCK_FLASH_SEC = 0.4;
const TURRET_LOCK_FLASH_HZ = 10;
/** The thin aim line from the bolt tip to the locked hero. */
const TURRET_AIM_LINE_WIDTH = 0.05;
const TURRET_AIM_LINE_WIDTH_ON_ME = 0.09;
const TURRET_AIM_LINE_HERO_Y = 1.0;
/** Height of the ballista turntable above the ground: where the model's own fixed ballista sat. */
const BALLISTA_MOUNT_Y = 2.0;
/** The stock rides this high on the turntable, and the loaded bolt this high on the stock. */
const BALLISTA_STOCK_Y = 0.3;
const BALLISTA_BOLT_Y = 0.105;
/** The bolt tip sits this far out from the pole (server TURRET_MUZZLE_OFFSET). */
const BALLISTA_MUZZLE_DIST = 1.6;
/** How fast the ballista eases toward its aim (higher = snappier). */
const BALLISTA_YAW_RATE = 8;
/** With nothing to shoot it slowly scans this far either side, at this speed. */
const BALLISTA_IDLE_ARC = 0.8;
const BALLISTA_IDLE_SPEED = 0.45;
/** Shot kick: the stock slides back and returns, the bow arms snap forward and draw back. */
const BALLISTA_RECOIL_DIST = 0.25;
const BALLISTA_RECOIL_SEC = 0.3;
const BALLISTA_DRAW_SEC = 0.75;
const BALLISTA_ARM_LEN = 0.85;
const BALLISTA_ARM_PIVOT_X = 0.13;
const BALLISTA_ARM_PIVOT_Z = 1.22;
/** Bow arm sweep-back in radians: drawn (loaded) and just fired. */
const BALLISTA_ARM_DRAWN = 0.5;
const BALLISTA_ARM_FIRED = 0.08;
/** Where the string pulls back to on the stock while loaded. */
const BALLISTA_NOCK_Z = -0.02;
/** Turret bolts fly from the muzzle height down to chest height over this distance. */
const TURRET_BOLT_LAUNCH_Y = BALLISTA_MOUNT_Y + BALLISTA_STOCK_Y + BALLISTA_BOLT_Y;
const TURRET_BOLT_HIT_Y = 1.0;
const TURRET_BOLT_DROP_DIST = 5;
const TURRET_WOOD = 0x7c5c38;
const TURRET_IRON = 0x4a4a52;
const TURRET_STRING = 0xe8dcc0;
const TURRET_FLASH_RED = 0xff2a1f;
const TEAM_HEX = { crimson: 0xd93829, cobalt: 0x2b7ce9 } as const;
/**
 * The Meshy banner model has its own fixed ballista bolted to the pole. This slice of it (in the
 * model's own metres, around the pole) is cut away so the turning ballista replaces it.
 */
const MODEL_BALLISTA_CUT = { minY: 1.3, maxY: 2.15, poleX: 0, poleZ: -0.05, poleR: 0.16 };

/** What a banner needs to know about the viewer to draw its range ring and aim line. */
export interface BannerSyncContext {
  localPlayerId: string | null;
  localX: number | null;
  localZ: number | null;
  /** Where a hero is drawn right now, or undefined if they are not drawn. */
  heroPosition: (id: string) => { x: number; z: number } | undefined;
}

/** Wraps an angle to [-PI, PI]. */
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Ballista geometry is built once and shared by every banner and turret bolt. */
let ballistaGeoCache: ReturnType<typeof buildBallistaGeometries> | null = null;
function ballistaGeometries(): ReturnType<typeof buildBallistaGeometries> {
  return (ballistaGeoCache ??= buildBallistaGeometries());
}
function buildBallistaGeometries() {
  const L = BALLISTA_ARM_LEN;
  const armL = new THREE.BoxGeometry(L, 0.07, 0.09).translate(-L / 2, 0, 0);
  const armR = new THREE.BoxGeometry(L, 0.07, 0.09).translate(L / 2, 0, 0);
  const pin = new THREE.CylinderGeometry(0.04, 0.04, 0.44, 6).rotateZ(Math.PI / 2);
  const winch = new THREE.CylinderGeometry(0.055, 0.055, 0.36, 8).rotateZ(Math.PI / 2);
  // Loaded bolt, pointing +Z with its tip exactly at the muzzle
  const headLen = 0.26;
  const tail = -0.06;
  const shaftEnd = BALLISTA_MUZZLE_DIST - headLen;
  const boltShaft = new THREE.CylinderGeometry(0.035, 0.035, shaftEnd - tail, 6)
    .rotateX(Math.PI / 2)
    .translate(0, 0, (shaftEnd + tail) / 2);
  const boltHead = new THREE.ConeGeometry(0.075, headLen, 6)
    .rotateX(Math.PI / 2)
    .translate(0, 0, BALLISTA_MUZZLE_DIST - headLen / 2);
  const fletchA = new THREE.BoxGeometry(0.22, 0.012, 0.18).translate(0, 0, tail + 0.12);
  const fletchB = new THREE.BoxGeometry(0.012, 0.22, 0.18).translate(0, 0, tail + 0.12);
  // Flying turret bolt: a bigger version, centred on its own position
  const projShaft = new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6).rotateX(Math.PI / 2).translate(0, 0, -0.1);
  const projHead = new THREE.ConeGeometry(0.13, 0.36, 6).rotateX(Math.PI / 2).translate(0, 0, 0.73);
  const projFletchA = new THREE.BoxGeometry(0.34, 0.015, 0.3).translate(0, 0, -0.62);
  const projFletchB = new THREE.BoxGeometry(0.015, 0.34, 0.3).translate(0, 0, -0.62);
  const projGlow = new THREE.SphereGeometry(0.3, 10, 8).scale(1, 1, 2.2).translate(0, 0, 0.15);
  return {
    sleeve: new THREE.CylinderGeometry(0.2, 0.24, 0.5, 10).translate(0, -0.3, 0),
    turntable: new THREE.CylinderGeometry(0.5, 0.55, 0.14, 12),
    rim: new THREE.CylinderGeometry(0.58, 0.58, 0.05, 12).translate(0, -0.07, 0),
    cheek: new THREE.BoxGeometry(0.07, 0.28, 0.44),
    pin,
    stock: new THREE.BoxGeometry(0.22, 0.14, 1.72).translate(0, 0, 0.44),
    nose: new THREE.BoxGeometry(0.3, 0.2, 0.14).translate(0, 0, 1.3),
    rearCap: new THREE.BoxGeometry(0.26, 0.18, 0.08).translate(0, 0, -0.42),
    winch,
    armL,
    armR,
    armTip: new THREE.BoxGeometry(0.11, 0.11, 0.11),
    boltShaft,
    boltHead,
    fletchA,
    fletchB,
    ring: new THREE.RingGeometry(TURRET_RANGE - TURRET_RING_WIDTH, TURRET_RANGE, 128).rotateX(-Math.PI / 2),
    // A unit-long bar from z=0 to z=1, stretched to reach the target
    aimLine: new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    projShaft,
    projHead,
    projFletchA,
    projFletchB,
    projGlow,
  };
}

/** Turret bolt materials, one set per team colour, shared by every bolt in flight. */
const turretBoltMatCache = new Map<string, THREE.Material[]>();
function turretBoltMaterials(color: THREE.Color): THREE.Material[] {
  const key = color.getHexString();
  let mats = turretBoltMatCache.get(key);
  if (!mats) {
    mats = [
      new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    ];
    turretBoltMatCache.set(key, mats);
  }
  return mats;
}

/** Builds the flying turret bolt (a ballista bolt along +Z) into `root`. */
function buildTurretBolt(root: THREE.Group, color: THREE.Color): void {
  const g = ballistaGeometries();
  const [wood, head, fletch, glow] = turretBoltMaterials(color);
  const glowMesh = new THREE.Mesh(g.projGlow, glow);
  glowMesh.renderOrder = 5;
  root.add(
    new THREE.Mesh(g.projShaft, wood),
    new THREE.Mesh(g.projHead, head),
    new THREE.Mesh(g.projFletchA, fletch),
    new THREE.Mesh(g.projFletchB, fletch),
    glowMesh
  );
}

/** The Meshy model with its built-in fixed ballista cut out, built once per source geometry. */
const strippedBannerGeoCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function withoutBuiltInBallista(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = strippedBannerGeoCache.get(geo);
  if (cached) return cached;
  const pos = geo.getAttribute('position');
  const index = geo.getIndex();
  if (!pos || !index) {
    strippedBannerGeoCache.set(geo, geo);
    return geo;
  }
  const c = MODEL_BALLISTA_CUT;
  const keep: number[] = [];
  for (let i = 0; i + 2 < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const d = index.getX(i + 2);
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(d)) / 3;
    if (y >= c.minY && y <= c.maxY) {
      const x = (pos.getX(a) + pos.getX(b) + pos.getX(d)) / 3;
      const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(d)) / 3;
      if (Math.hypot(x - c.poleX, z - c.poleZ) > c.poleR) continue;
    }
    keep.push(a, b, d);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) out.setAttribute(name, attr);
  out.setIndex(keep);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  strippedBannerGeoCache.set(geo, out);
  return out;
}

const tmpTurretColor = new THREE.Color();
const TURRET_WHITE = new THREE.Color(0xffffff);

export class TeamBannerMesh {
  public readonly root: THREE.Group;
  private readonly clothMat: THREE.MeshStandardMaterial;
  private readonly orbMat: THREE.MeshStandardMaterial;
  private readonly orbMesh: THREE.Mesh;
  private readonly auraMat: THREE.MeshBasicMaterial;
  private readonly hpFillMesh: THREE.Mesh;
  private readonly body = new THREE.Group();
  private modelCloth: THREE.Color | null = null;
  private raisedAt = -1;

  // Ballista parts
  private readonly yawGroup = new THREE.Group();
  private readonly stockGroup = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly loadedBolt = new THREE.Group();
  private readonly stringPos: THREE.BufferAttribute;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly teamPartMat: THREE.MeshStandardMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly ring: THREE.Mesh;
  private readonly aimLineMat: THREE.MeshBasicMaterial;
  private readonly aimLine: THREE.Mesh;

  // Ballista state
  private lastElapsed = -1;
  private yaw = 0;
  private readonly idlePhase: number;
  private lastShotSeq: number | null = null;
  private shotAt = -Infinity;
  private lastTargetId: string | null = null;
  private lockFlashAt = -Infinity;
  private ringOpacity = 0;

  constructor(tile: import('../../../shared/protocol').TileData) {
    this.root = new THREE.Group();
    const wx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
    const wz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
    this.root.position.set(wx, 0, wz);
    this.idlePhase = wx * 0.37 + wz * 0.61;

    const col = tile.owner === 'cobalt' ? TEAM_HEX.cobalt : TEAM_HEX.crimson;
    const baseStone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.15, 0.45, 8),
      new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.85 })
    );
    baseStone.position.y = 0.22;
    baseStone.castShadow = true;

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 4.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x7c5c38, metalness: 0.35, roughness: 0.6 })
    );
    pole.position.y = 2.1;
    pole.castShadow = true;

    this.clothMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.5,
    });
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.35, 0.08), this.clothMat);
    cloth.position.set(0.72, 3.1, 0);

    this.orbMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    this.orbMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), this.orbMat);
    this.orbMesh.position.y = 5.1;

    const auraGeo = new THREE.RingGeometry(1.4, 1.65, 28);
    auraGeo.rotateX(-Math.PI / 2);
    this.auraMat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    const aura = new THREE.Mesh(auraGeo, this.auraMat);
    aura.position.y = 0.06;

    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.18),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide })
    );
    hpBg.position.y = 5.75;
    hpBg.rotation.x = -Math.PI / 4;

    this.hpFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.74, 0.13),
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
    );
    this.hpFillMesh.position.set(0, 5.76, 0.01);
    this.hpFillMesh.rotation.x = -Math.PI / 4;

    // ---- The ballista: turns on a collar around the pole, above the stone base ----
    const g = ballistaGeometries();
    this.woodMat = new THREE.MeshStandardMaterial({ color: TURRET_WOOD, roughness: 0.75 });
    this.ironMat = new THREE.MeshStandardMaterial({ color: TURRET_IRON, metalness: 0.6, roughness: 0.45 });
    this.teamPartMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.8 });
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    this.yawGroup.position.y = BALLISTA_MOUNT_Y;
    part(g.sleeve, this.ironMat, this.yawGroup);
    part(g.turntable, this.woodMat, this.yawGroup);
    part(g.rim, this.ironMat, this.yawGroup);
    for (const side of [-1, 1]) {
      part(g.cheek, this.woodMat, this.yawGroup).position.set(side * 0.16, 0.2, 0.15);
    }
    part(g.pin, this.ironMat, this.yawGroup).position.set(0, 0.26, 0.15);

    this.stockGroup.position.y = BALLISTA_STOCK_Y;
    this.yawGroup.add(this.stockGroup);
    part(g.stock, this.woodMat, this.stockGroup);
    part(g.nose, this.ironMat, this.stockGroup);
    part(g.rearCap, this.ironMat, this.stockGroup);
    part(g.winch, this.ironMat, this.stockGroup).position.set(0, -0.02, -0.28);

    this.armL.position.set(-BALLISTA_ARM_PIVOT_X, 0.03, BALLISTA_ARM_PIVOT_Z);
    this.armR.position.set(BALLISTA_ARM_PIVOT_X, 0.03, BALLISTA_ARM_PIVOT_Z);
    part(g.armL, this.woodMat, this.armL);
    part(g.armR, this.woodMat, this.armR);
    part(g.armTip, this.ironMat, this.armL).position.x = -BALLISTA_ARM_LEN;
    part(g.armTip, this.ironMat, this.armR).position.x = BALLISTA_ARM_LEN;
    this.stockGroup.add(this.armL, this.armR);

    // Bowstring: tip - nock - tip, moved every frame (three points, one buffer)
    this.stringPos = new THREE.BufferAttribute(new Float32Array(9), 3);
    const stringGeo = new THREE.BufferGeometry();
    stringGeo.setAttribute('position', this.stringPos);
    const bowString = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: TURRET_STRING }));
    bowString.frustumCulled = false;
    this.stockGroup.add(bowString);

    this.loadedBolt.position.y = BALLISTA_BOLT_Y;
    part(g.boltShaft, this.woodMat, this.loadedBolt);
    part(g.boltHead, this.teamPartMat, this.loadedBolt);
    part(g.fletchA, this.teamPartMat, this.loadedBolt);
    part(g.fletchB, this.teamPartMat, this.loadedBolt);
    this.stockGroup.add(this.loadedBolt);
    this.poseBallista(Infinity);

    // Range ring on the ground and aim line to a locked hero (not part of the rising body)
    this.ringMat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.ring = new THREE.Mesh(g.ring, this.ringMat);
    this.ring.position.y = 0.07;
    this.ring.renderOrder = 36;
    this.ring.visible = false;

    this.aimLineMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.aimLine = new THREE.Mesh(g.aimLine, this.aimLineMat);
    this.aimLine.rotation.order = 'YXZ';
    this.aimLine.renderOrder = 37;
    this.aimLine.visible = false;

    // The banner itself becomes the Meshy banner turret when that file is present.
    // Its cloth is cream on purpose: it is tinted to the owning team's colour here.
    // Its own fixed ballista is cut away; the turning one (kept) takes its place.
    this.body.add(baseStone, pole, cloth, this.yawGroup);
    PropModels.swapInto(this.body, 'banner_turret', { height: BANNER_MODEL_HEIGHT }, [this.yawGroup], (model) => {
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry = withoutBuiltInBallista(mesh.geometry);
      });
      for (const mat of ownMaterials(model)) {
        this.modelCloth = tintPaleCloth(mat, this.clothMat.color, BANNER_CLOTH_MIN_Y);
      }
    });
    this.root.add(this.body, this.orbMesh, aura, hpBg, this.hpFillMesh, this.ring, this.aimLine);
  }

  public sync(
    tile: import('../../../shared/protocol').TileData,
    elapsed: number,
    ctx?: BannerSyncContext
  ): void {
    const wx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
    const wz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
    this.root.position.set(wx, 0, wz);
    const active = tile.owner !== 'neutral' && tile.bannerHp > 0 && tile.collapseState !== 'collapsed';
    this.root.visible = active;
    const dt = this.lastElapsed < 0 ? 0 : Math.min(0.1, Math.max(0, elapsed - this.lastElapsed));
    this.lastElapsed = elapsed;
    if (!active) {
      this.raisedAt = -1;
      return;
    }

    const targetId = tile.turretTargetId ?? null;
    const targetKind = tile.turretTargetKind ?? null;
    const shotSeq = tile.turretShotSeq ?? 0;

    // Rises out of the ground when a tile is claimed
    const justRaised = this.raisedAt < 0;
    if (justRaised) this.raisedAt = elapsed;
    const rise = Math.min(1, (elapsed - this.raisedAt) / BANNER_RISE_SEC);
    this.body.position.y = -(1 - rise) * (1 - rise) * BANNER_MODEL_HEIGHT;

    const col = tile.owner === 'cobalt' ? TEAM_HEX.cobalt : TEAM_HEX.crimson;
    this.modelCloth?.setHex(col);
    this.clothMat.color.setHex(col);
    this.clothMat.emissive.setHex(col);
    this.orbMat.color.setHex(col);
    this.orbMat.emissive.setHex(col);
    this.auraMat.color.setHex(col);
    this.teamPartMat.color.setHex(col);
    this.teamPartMat.emissive.setHex(col);
    (this.hpFillMesh.material as THREE.MeshBasicMaterial).color.setHex(col);

    const ratio = Math.max(0.02, Math.min(1, tile.bannerHp / Math.max(1, tile.bannerMaxHp)));
    this.hpFillMesh.scale.x = ratio;
    this.orbMesh.rotation.y = elapsed * 2.2;
    this.orbMesh.position.y = 5.1 + Math.sin(elapsed * 3.0) * 0.14;

    // ---- Aim: ease toward the server's yaw by the short way round; scan slowly when idle ----
    const serverYaw = tile.turretYaw ?? 0;
    const aimYaw = targetId
      ? serverYaw
      : serverYaw + Math.sin(elapsed * BALLISTA_IDLE_SPEED + this.idlePhase) * BALLISTA_IDLE_ARC;
    if (justRaised) {
      this.yaw = aimYaw;
      this.lastShotSeq = shotSeq;
      this.lastTargetId = targetId;
    } else {
      this.yaw = wrapAngle(this.yaw + wrapAngle(aimYaw - this.yaw) * (1 - Math.exp(-BALLISTA_YAW_RATE * dt)));
    }
    this.yawGroup.rotation.y = this.yaw;

    // ---- Shot: a new bolt fired since last frame ----
    if (this.lastShotSeq !== null && shotSeq > this.lastShotSeq) this.shotAt = elapsed;
    this.lastShotSeq = shotSeq;
    this.poseBallista(elapsed - this.shotAt);

    // ---- Lock-on: flash red-white when it picks a new hero ----
    if (targetKind === 'hero' && targetId && targetId !== this.lastTargetId) this.lockFlashAt = elapsed;
    this.lastTargetId = targetId;
    const flashT = elapsed - this.lockFlashAt;
    const flashing = flashT < TURRET_LOCK_FLASH_SEC;
    const flashHex = Math.floor(flashT * TURRET_LOCK_FLASH_HZ * 2) % 2 === 0 ? TURRET_FLASH_RED : 0xffffff;
    for (const mat of [this.woodMat, this.ironMat]) {
      mat.emissive.setHex(flashing ? flashHex : 0x000000);
      mat.emissiveIntensity = flashing ? 0.7 : 0;
    }

    const onMe = targetKind === 'hero' && !!targetId && ctx?.localPlayerId === targetId;

    // ---- Range ring: only while you are near, brighter when it is aimed at you ----
    let near = false;
    if (ctx && ctx.localX !== null && ctx.localZ !== null) {
      near = Math.hypot(ctx.localX - wx, ctx.localZ - wz) <= TURRET_RING_SHOW_DIST;
    }
    const ringGoal = near ? (onMe ? TURRET_RING_OPACITY_ON_ME : TURRET_RING_OPACITY) : 0;
    this.ringOpacity += (ringGoal - this.ringOpacity) * (1 - Math.exp(-TURRET_RING_FADE_RATE * dt));
    const ringColor = tmpTurretColor.setHex(col);
    if (onMe) ringColor.lerp(TURRET_WHITE, 0.3);
    if (flashing && near) {
      ringColor.setHex(flashHex);
      this.ringMat.opacity = Math.max(this.ringOpacity, 0.55);
    } else {
      this.ringMat.opacity = this.ringOpacity;
    }
    this.ringMat.color.copy(ringColor);
    this.ring.visible = this.ringMat.opacity > 0.004;

    // ---- Aim line from the bolt tip to the locked hero ----
    const heroPos = targetKind === 'hero' && targetId && ctx ? ctx.heroPosition(targetId) : undefined;
    this.aimLine.visible = !!heroPos && rise >= 1;
    if (heroPos) {
      const muzzleY = BALLISTA_MOUNT_Y + BALLISTA_STOCK_Y + BALLISTA_BOLT_Y + this.body.position.y;
      const sx = Math.sin(this.yaw) * BALLISTA_MUZZLE_DIST;
      const sz = Math.cos(this.yaw) * BALLISTA_MUZZLE_DIST;
      const dx = heroPos.x - wx - sx;
      const dy = TURRET_AIM_LINE_HERO_Y - muzzleY;
      const dz = heroPos.z - wz - sz;
      const len = Math.max(0.01, Math.hypot(dx, dy, dz));
      this.aimLine.position.set(sx, muzzleY, sz);
      this.aimLine.rotation.set(-Math.asin(dy / len), Math.atan2(dx, dz), 0);
      const w = onMe ? TURRET_AIM_LINE_WIDTH_ON_ME : TURRET_AIM_LINE_WIDTH;
      this.aimLine.scale.set(w, w, len);
      // Pulses faster as the heat (hits in a row on this hero) builds
      const heat = tile.turretHeat ?? 0;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * (7 + heat * 1.5));
      const lineColor = tmpTurretColor.setHex(flashing ? flashHex : col);
      if (onMe && !flashing) lineColor.lerp(TURRET_WHITE, 0.35);
      this.aimLineMat.color.copy(lineColor);
      this.aimLineMat.opacity = (onMe ? 0.6 : 0.3) + pulse * (onMe ? 0.4 : 0.3);
    }
  }

  /** Poses stock, bow arms, string and loaded bolt for `sinceShot` seconds after a shot. */
  private poseBallista(sinceShot: number): void {
    // Stock kicks back fast, then slides home
    let recoil = 0;
    if (sinceShot >= 0 && sinceShot < BALLISTA_RECOIL_SEC) {
      const u = sinceShot / BALLISTA_RECOIL_SEC;
      recoil = u < 0.15 ? u / 0.15 : (1 - (u - 0.15) / 0.85) ** 2;
    }
    this.stockGroup.position.z = -BALLISTA_RECOIL_DIST * recoil;

    // Bow arms snap forward on the shot (release 1), then are drawn back (release 0)
    let release = 0;
    if (sinceShot >= 0 && sinceShot < BALLISTA_DRAW_SEC) {
      const u = sinceShot / BALLISTA_DRAW_SEC;
      release = u < 0.06 ? u / 0.06 : 1 - THREE.MathUtils.smoothstep(u, 0.06, 1);
    }
    const sweep = THREE.MathUtils.lerp(BALLISTA_ARM_DRAWN, BALLISTA_ARM_FIRED, release);
    this.armL.rotation.y = -sweep;
    this.armR.rotation.y = sweep;

    // String runs tip to nock to tip; straight when fired
    const tipX = BALLISTA_ARM_PIVOT_X + Math.cos(sweep) * BALLISTA_ARM_LEN;
    const tipZ = BALLISTA_ARM_PIVOT_Z - Math.sin(sweep) * BALLISTA_ARM_LEN;
    const nockZ = THREE.MathUtils.lerp(BALLISTA_NOCK_Z, tipZ, release);
    const y = 0.03;
    this.stringPos.setXYZ(0, -tipX, y, tipZ);
    this.stringPos.setXYZ(1, 0, y, nockZ);
    this.stringPos.setXYZ(2, tipX, y, tipZ);
    this.stringPos.needsUpdate = true;

    // The loaded bolt is gone after the shot and pops back in as the draw finishes
    const reload = BALLISTA_DRAW_SEC * 0.8;
    const shown = !(sinceShot >= 0 && sinceShot < reload);
    this.loadedBolt.visible = shown;
    if (shown) {
      const s = Math.min(1, (sinceShot - reload) / (BALLISTA_DRAW_SEC * 0.2));
      this.loadedBolt.scale.setScalar(Number.isFinite(s) ? 0.4 + 0.6 * s : 1);
    }
  }
}

/**
 * 3D Visuals for Contested Global Objectives (Royal Tax Carriage, Alchemical Vault, Cursed Idol).
 */
export class ObjectiveMesh {
  public readonly root: THREE.Group;
  private readonly coreGroup: THREE.Group;
  private readonly beamMesh: THREE.Mesh;
  private readonly hpFillMesh: THREE.Mesh;
  private readonly hpBarGroup: THREE.Group;
  private currentKind: string;
  private readonly glows: THREE.Mesh[] = [];

  constructor(obj: import('../../../shared/protocol').ObjectiveState) {
    this.root = new THREE.Group();
    this.root.position.set(obj.x, 0, obj.z);
    this.currentKind = obj.kind;
    this.coreGroup = new THREE.Group();
    this.buildBody(obj.kind);

    this.beamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.35, 16, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.beamMesh.position.y = 8;

    const ringGeo = new THREE.RingGeometry(2.6, 3.05, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      })
    );
    ring.position.y = 0.08;

    this.hpBarGroup = new THREE.Group();
    this.hpBarGroup.position.y = 3.6;
    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.24),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide })
    );
    hpBg.rotation.x = -Math.PI / 4;
    this.hpFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide })
    );
    this.hpFillMesh.position.z = 0.02;
    this.hpFillMesh.rotation.x = -Math.PI / 4;
    this.hpBarGroup.add(hpBg, this.hpFillMesh);

    this.root.add(this.coreGroup, this.beamMesh, ring, this.hpBarGroup);
  }

  private buildBody(kind: import('../../../shared/protocol').ObjectiveKind): void {
    this.coreGroup.clear();
    if (kind === 'tax_carriage') {
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 1.4, 1.7),
        new THREE.MeshStandardMaterial({ color: 0x92400e, metalness: 0.4, roughness: 0.5 })
      );
      hull.position.y = 1.05;
      const goldTop = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.55, 1.2),
        new THREE.MeshStandardMaterial({
          color: 0xfde047,
          emissive: 0xd97706,
          emissiveIntensity: 0.9,
          metalness: 0.8,
        })
      );
      goldTop.position.y = 1.95;
      this.coreGroup.add(hull, goldTop);
    } else if (kind === 'alchemical_vault') {
      const vault = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.3, 1.9, 8),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.25 })
      );
      vault.position.y = 1.0;
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.8 })
      );
      core.position.y = 2.45;
      this.coreGroup.add(vault, core);
    } else {
      const totem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 0.95, 2.5, 6),
        new THREE.MeshStandardMaterial({ color: 0x3b0764, emissive: 0x7e22ce, emissiveIntensity: 0.8 })
      );
      totem.position.y = 1.25;
      const crown = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.55, 0),
        new THREE.MeshStandardMaterial({ color: 0xe879f9, emissive: 0xc026d3, emissiveIntensity: 2.0 })
      );
      crown.position.y = 2.85;
      this.coreGroup.add(totem, crown);
    }

    // Meshy objective model when its file is present, plus glow the baked texture cannot give
    this.glows.length = 0;
    const glowSpec: Record<string, [number, number, number, number][]> = {
      // [colour, x, y, z] in world units around the model
      tax_carriage: [[0xfbbf24, 0, 2.6, 0]],
      alchemical_vault: [[0x34d399, -2.1, 1.2, 0.6], [0x34d399, 2.1, 1.2, 0.6], [0x38bdf8, 0, 3.2, 0]],
      cursed_idol: [[0xc026d3, 0, 1.9, 0.3], [0xe879f9, 0, 0.5, 0.9]],
    };
    PropModels.swapInto(this.coreGroup, kind as PropModelName, {}, [], () => {
      if (kind !== this.currentKind) return;
      for (const [color, x, y, z] of glowSpec[kind] ?? []) {
        const orb = glowOrb(color, 0.32, 0.4);
        orb.position.set(x, y, z);
        this.coreGroup.add(orb);
        this.glows.push(orb);
      }
    });
  }

  public sync(obj: import('../../../shared/protocol').ObjectiveState, elapsed: number): void {
    this.root.position.set(obj.x, 0, obj.z);
    if (obj.kind !== this.currentKind) {
      this.currentKind = obj.kind;
      this.buildBody(obj.kind);
    }
    const isActive = obj.status === 'active';
    this.coreGroup.visible = isActive;
    this.hpBarGroup.visible = isActive;
    this.beamMesh.visible = true;
    this.beamMesh.rotation.y = elapsed * 1.4;
    if (isActive) {
      this.coreGroup.rotation.y = Math.sin(elapsed * 0.8) * 0.22;
      this.coreGroup.position.y = 0.06 + Math.sin(elapsed * 1.9) * 0.06;
      for (let i = 0; i < this.glows.length; i++) {
        const flicker = 0.34 + Math.sin(elapsed * 7.3 + i * 2.1) * 0.1 + Math.sin(elapsed * 17.0 + i) * 0.05;
        (this.glows[i].material as THREE.MeshBasicMaterial).opacity = flicker;
      }
      const ratio = Math.max(0.02, Math.min(1, obj.hp / Math.max(1, obj.maxHp)));
      this.hpFillMesh.scale.x = ratio;
    }
  }
}

/**
 * 3D Golden Beacon & Rotating Emblem for a dropped Captain's Boarding Pass.
 */
export class BoardingPassPickupMesh {
  public readonly root: THREE.Group;
  private readonly emblem: THREE.Mesh;

  constructor() {
    this.root = new THREE.Group();
    this.root.visible = false;

    this.emblem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xf59e0b,
        emissiveIntensity: 2.3,
        metalness: 0.85,
        roughness: 0.15,
      })
    );
    this.emblem.scale.set(0.9, 1.35, 0.35);
    this.emblem.position.y = 1.25;

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.72, 12, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    beam.position.y = 6;

    const ringGeo = new THREE.RingGeometry(1.1, 1.45, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.position.y = 0.08;

    this.root.add(this.emblem, beam, ring);
  }

  public sync(pos: { x: number; y: number; z: number } | null, elapsed: number): void {
    if (!pos) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.root.position.set(pos.x, 0, pos.z);
    this.emblem.rotation.y = elapsed * 2.8;
    this.emblem.position.y = 1.25 + Math.sin(elapsed * 3.8) * 0.25;
  }
}
