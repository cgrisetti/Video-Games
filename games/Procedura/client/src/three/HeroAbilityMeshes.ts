import * as THREE from 'three';
import { AssetManager } from './AssetManager';
import { AuditorRig } from './AuditorRig';
import { AuditorAnimState, AuditorAnimationController } from './AuditorAnimationController';
import {
  createBlizzardVortexGroundMaterial,
  createBlizzardWindRibbonMaterial,
  createFrostCrystalMaterial,
  createFrostShockwaveGroundMaterial,
} from './FrostVfx';

// ---- Shared Painterly PBR Texture Helpers (Node/tsx safe) --------------------------------------

let cachedSoftParticleTex: THREE.Texture | null = null;
let cachedDeniedDecalTex: THREE.Texture | null = null;

function makeRadialTexture(stops: Array<[number, string]>): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getSoftGlowParticleTexture(): THREE.Texture | null {
  if (!cachedSoftParticleTex) {
    cachedSoftParticleTex = makeRadialTexture([
      [0, 'rgba(255, 255, 255, 1.0)'],
      [0.4, 'rgba(255, 255, 255, 0.72)'],
      [1, 'rgba(255, 255, 255, 0.0)'],
    ]);
  }
  return cachedSoftParticleTex;
}

function getDeniedDecalTexture(): THREE.Texture | null {
  if (cachedDeniedDecalTex) return cachedDeniedDecalTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.92)';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 14, 236, 100);
  ctx.font = 'bold 48px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(239, 68, 68, 0.94)';
  ctx.fillText('DENIED', 128, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedDeniedDecalTex = tex;
  return tex;
}

// ============================================================================
// 1. 5 HERO WEAPON / PROP PROCEDURAL PBR FALLBACKS (for AssetManager hot-swap)
// ============================================================================

export function buildBrassDaggerMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralBrassDagger';

  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xd4dde8,
    metalness: 0.88,
    roughness: 0.24,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd99b38,
    metalness: 0.82,
    roughness: 0.28,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x3b2314,
    roughness: 0.82,
    metalness: 0.1,
  });

  // Grip along +Y, blade extending +Y
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), brassMat);
  pommel.position.y = -0.14;

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.22, 8), gripMat);
  grip.position.y = -0.02;

  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.036, 0.055), brassMat);
  guard.position.y = 0.095;

  const guardTipL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), brassMat);
  guardTipL.position.set(-0.125, 0.105, 0);
  const guardTipR = guardTipL.clone();
  guardTipR.position.x = 0.125;

  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.56, 4), bladeMat);
  blade.scale.set(0.45, 1.0, 1.15);
  blade.position.y = 0.39;
  blade.castShadow = true;

  const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.34, 0.035), brassMat);
  fuller.position.y = 0.29;

  g.add(pommel, grip, guard, guardTipL, guardTipR, blade, fuller);
  return g;
}

export function buildSteamerTrunkMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralSteamerTrunk';

  const oakMat = new THREE.MeshStandardMaterial({
    color: 0x5c361c,
    roughness: 0.72,
    metalness: 0.12,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdca13a,
    metalness: 0.84,
    roughness: 0.28,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x3b2112,
    roughness: 0.85,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xd97706,
    emissiveIntensity: 0.55,
    metalness: 0.88,
    roughness: 0.2,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.52, 0.52), oakMat);
  body.castShadow = true;

  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.76, 10, 1, false, 0, Math.PI), oakMat);
  lid.rotation.z = Math.PI / 2;
  lid.position.y = 0.26;
  lid.castShadow = true;

  // Brass corner bands
  for (const sx of [-0.36, 0.36]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 0.55), brassMat);
    band.position.x = sx;
    g.add(band);
  }
  // Leather straps
  for (const sx of [-0.18, 0.18]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.58, 0.54), leatherMat);
    strap.position.x = sx;
    g.add(strap);
  }
  // Brass lock plate & handle
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.05), brassMat);
  clasp.position.set(0, 0.14, 0.27);
  const keyhole = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), goldMat);
  keyhole.position.set(0, 0.14, 0.3);

  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 12, Math.PI), brassMat);
  handle.position.set(0, 0.52, 0);

  g.add(body, lid, clasp, keyhole, handle);
  return g;
}

export function buildBrassBedpanMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralBrassBedpan';

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdba544,
    metalness: 0.85,
    roughness: 0.24,
  });
  const darkBrassMat = new THREE.MeshStandardMaterial({
    color: 0x8f6220,
    metalness: 0.78,
    roughness: 0.36,
  });
  const crossMat = new THREE.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x0d9488,
    emissiveIntensity: 0.75,
    roughness: 0.3,
  });

  // Handle extending from grip (y=0) to pan (+Y)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.42, 8), darkBrassMat);
  handle.position.y = 0.14;

  const panRim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 20), brassMat);
  panRim.scale.set(1.0, 1.22, 0.9);
  panRim.position.set(0, 0.56, 0);
  panRim.castShadow = true;

  const panBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.22, 0.12, 16), darkBrassMat);
  panBasin.rotation.x = Math.PI / 2;
  panBasin.scale.set(1.0, 1.0, 1.2);
  panBasin.position.set(0, 0.56, -0.02);

  // Triage cross relief on underside
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.04), crossMat);
  crossH.position.set(0, 0.56, 0.06);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.18, 0.04), crossMat);
  crossV.position.set(0, 0.56, 0.06);

  g.add(handle, panRim, panBasin, crossH, crossV);
  return g;
}

export function buildForm12BStampMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralForm12BStamp';

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6b2814,
    roughness: 0.58,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdba038,
    metalness: 0.84,
    roughness: 0.26,
  });
  const inkMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x991b1b,
    emissiveIntensity: 0.9,
    roughness: 0.4,
  });

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), woodMat);
  knob.position.y = 0.88;
  knob.castShadow = true;

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.19, 0.45, 10), woodMat);
  neck.position.y = 0.56;
  neck.castShadow = true;

  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 10), brassMat);
  ferrule.position.y = 0.31;

  const block = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 0.68), woodMat);
  block.position.y = 0.16;
  block.castShadow = true;

  const brassTrim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.72), brassMat);
  brassTrim.position.y = 0.22;

  const rubberPad = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.08, 0.62), inkMat);
  rubberPad.position.y = 0.03;

  g.add(knob, neck, ferrule, block, brassTrim, rubberPad);
  return g;
}

export function buildSalveJarMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralSalveJar';

  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xe6d6b8,
    roughness: 0.55,
    metalness: 0.06,
  });
  const balmMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 1.3,
    roughness: 0.25,
  });
  const corkMat = new THREE.MeshStandardMaterial({
    color: 0x8a5a32,
    roughness: 0.88,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    roughness: 0.65,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.24, 12), ceramicMat);
  body.position.y = 0.08;
  body.castShadow = true;

  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.134, 0.125, 0.11, 12), bandMat);
  label.position.y = 0.08;

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.06, 12), ceramicMat);
  neck.position.y = 0.21;

  const balm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 10), balmMat);
  balm.position.y = 0.23;

  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.07, 10), corkMat);
  cork.position.y = 0.26;

  g.add(body, label, neck, balm, cork);
  return g;
}

export function buildWoodenClipboardMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'InternWoodenClipboard';
  const boardMat = new THREE.MeshStandardMaterial({ color: 0x7c4a24, roughness: 0.8 });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.72 });
  const clipMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 });

  const board = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.03), boardMat);
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.015), paperMat);
  paper.position.set(0, -0.02, 0.02);
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.045), clipMat);
  clip.position.set(0, 0.18, 0.02);

  g.add(board, paper, clip);
  return g;
}

export function buildPicketSignMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'InternPicketSign';
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x6b3e1b, roughness: 0.82 });
  const signMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.4,
    roughness: 0.65,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x991b1b,
    emissiveIntensity: 0.65,
  });

  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.95, 6), stickMat);
  stick.position.y = 0.42;
  const placard = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.4, 0.04), signMat);
  placard.position.y = 0.84;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.05), stripeMat);
  bar.position.y = 0.84;

  g.add(stick, placard, bar);
  return g;
}

// ============================================================================
// 2. BARNABY SKELETON INTERN (Articulated 0.6x Mini-Skeleton + Sockets)
// ============================================================================

export class SkeletonInternRig {
  public readonly root: THREE.Group;
  public readonly bodyGroup: THREE.Group;
  public readonly rightHandSocket: THREE.Group;
  public readonly clipboardMesh: THREE.Group;
  public readonly picketSignMesh: THREE.Group;

  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly head: THREE.Group;
  private modelSwapGroup: THREE.Object3D | null = null;
  private sculptedGroup: THREE.Group | null = null;
  private hasSculptedIntern = false;

  constructor(index: number) {
    this.root = new THREE.Group();
    this.root.name = `SkeletonIntern_${index}`;

    this.bodyGroup = new THREE.Group();
    // 0.6x Barnaby height (~1.34 world units)
    this.bodyGroup.scale.setScalar(0.68);
    this.root.add(this.bodyGroup);

    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xdfd4bc,
      roughness: 0.62,
      metalness: 0.08,
    });
    const vestMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.78,
    });
    const tieMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      emissive: 0x15803d,
      emissiveIntensity: 0.45,
      roughness: 0.6,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 2.0,
    });

    // Legs
    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(0.14, 0.72, 0);
    const lShin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.68, 6), boneMat);
    lShin.position.y = -0.34;
    this.leftLeg.add(lShin);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(-0.14, 0.72, 0);
    const rShin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.68, 6), boneMat);
    rShin.position.y = -0.34;
    this.rightLeg.add(rShin);

    // Torso + clerk waistcoat + green intern tie
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.64, 8), vestMat);
    torso.position.y = 1.04;
    torso.castShadow = true;
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.04), tieMat);
    tie.position.set(0, 1.05, 0.21);

    // Skull + forward glowing clerk eyes + tiny crooked green visor/glasses
    this.head = new THREE.Group();
    this.head.position.set(0, 1.54, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), boneMat);
    skull.castShadow = true;
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), eyeMat);
    eyeL.position.set(0.075, 0.02, 0.18);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.075;
    this.head.add(skull, eyeL, eyeR);

    // Arms
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(0.28, 1.28, 0);
    const lArmBone = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.52, 6), boneMat);
    lArmBone.position.y = -0.24;
    this.leftArm.add(lArmBone);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(-0.28, 1.28, 0);
    const rArmBone = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.52, 6), boneMat);
    rArmBone.position.y = -0.24;

    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'InternRightHandSocket';
    this.rightHandSocket.position.set(0, -0.48, 0.12);
    this.clipboardMesh = buildWoodenClipboardMesh();
    this.picketSignMesh = buildPicketSignMesh();
    this.picketSignMesh.visible = false;
    this.rightHandSocket.add(this.clipboardMesh, this.picketSignMesh);
    this.rightArm.add(rArmBone, this.rightHandSocket);

    this.bodyGroup.add(this.leftLeg, this.rightLeg, torso, tie, this.head, this.leftArm, this.rightArm);

    // Subtle ground ring
    const ringGeo = new THREE.RingGeometry(0.28, 0.36, 18);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.y = 0.04;
    this.root.add(ring);

    // Non-blocking browser upgrade to the sculpted `/models/barnaby/intern.glb` miniature
    const assets = AssetManager.getInstance();
    if (assets.isBarnabySummonEnabled('intern')) {
      void assets.loadBarnabySummonModel('intern').then((loaded) => {
        if (!loaded?.scene) return;
        this.attachSculptedIntern(loaded.scene);
      });
    }
  }

  /**
   * Attaches the sculpted `/models/barnaby/intern.glb` tabletop miniature, scaled to
   * intern stature (~1.24 world units, ~0.6x Barnaby height) and grounded flush at y = 0.
   * Takes precedence over both the procedural fallback and the generic rigged skeleton.
   */
  public attachSculptedIntern(rawScene: THREE.Object3D): void {
    if (this.hasSculptedIntern) return;
    if (this.modelSwapGroup && this.modelSwapGroup.parent === this.root) {
      this.root.remove(this.modelSwapGroup);
    }

    const wrapper = new THREE.Group();
    wrapper.name = 'SculptedSkeletonIntern';

    rawScene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(rawScene);
    const size = bounds.getSize(new THREE.Vector3());
    const targetHeight = 1.24;
    const scale = size.y > 0.001 ? targetHeight / size.y : 0.65;

    rawScene.scale.setScalar(scale);
    rawScene.updateMatrixWorld(true);
    const scaledBounds = new THREE.Box3().setFromObject(rawScene);
    const center = scaledBounds.getCenter(new THREE.Vector3());
    rawScene.position.set(-center.x, -scaledBounds.min.y, -center.z);
    wrapper.add(rawScene);

    this.hasSculptedIntern = true;
    this.sculptedGroup = wrapper;
    this.modelSwapGroup = wrapper;
    this.bodyGroup.visible = false;
    this.root.add(wrapper);

    // Re-attach clipboard/picket socket to the sculpted miniature so strike signs remain visible
    this.rightHandSocket.position.set(-0.34, 0.72, 0.22);
    this.rightHandSocket.rotation.set(0, 0, 0);
    wrapper.add(this.rightHandSocket);
  }

  public attachRiggedSkeleton(rigRoot: THREE.Object3D, rightHandBone: THREE.Bone | null): void {
    if (this.hasSculptedIntern || this.modelSwapGroup) return;
    this.modelSwapGroup = rigRoot;
    this.bodyGroup.visible = false;
    this.root.add(rigRoot);
    if (rightHandBone) {
      this.rightHandSocket.position.set(0, 0.06, 0.05);
      this.rightHandSocket.rotation.set(0, 0, -Math.PI * 0.5);
      rightHandBone.add(this.rightHandSocket);
    } else {
      this.rightHandSocket.position.set(-0.28, 0.72, 0.2);
      this.root.add(this.rightHandSocket);
    }
  }

  public update(elapsed: number, phaseOffset: number, auditStrikeActive: boolean): void {
    this.clipboardMesh.visible = !auditStrikeActive;
    this.picketSignMesh.visible = auditStrikeActive;

    const stride = elapsed * (auditStrikeActive ? 9.5 : 6.0) + phaseOffset;
    const s = Math.sin(stride);

    if (this.sculptedGroup) {
      // Lively tabletop miniature hop, waddle tilt, and paper-shuffle / picket-thrust motion
      if (auditStrikeActive) {
        const protest = Math.sin(elapsed * 11 + phaseOffset);
        this.sculptedGroup.position.y = Math.abs(s) * 0.16;
        this.sculptedGroup.rotation.z = protest * 0.16;
        this.sculptedGroup.rotation.x = -0.05 + protest * 0.07;
        this.sculptedGroup.rotation.y = Math.sin(elapsed * 7 + phaseOffset) * 0.22;
        this.rightHandSocket.position.set(-0.34, 0.78 + protest * 0.14, 0.22);
        this.rightHandSocket.rotation.set(-0.32 + protest * 0.32, 0, 0);
      } else {
        const shuffle = Math.sin(elapsed * 8.5 + phaseOffset);
        this.sculptedGroup.position.y = Math.abs(s) * 0.09;
        this.sculptedGroup.rotation.z = s * 0.11;
        this.sculptedGroup.rotation.x = 0.06 + Math.cos(stride * 2) * 0.04;
        this.sculptedGroup.rotation.y = Math.sin(elapsed * 4.2 + phaseOffset) * 0.14;
        this.rightHandSocket.position.set(-0.34, 0.72 + Math.abs(shuffle) * 0.04, 0.22);
        this.rightHandSocket.rotation.set(-0.22 + shuffle * 0.18, 0, shuffle * 0.08);
      }
    } else if (!this.modelSwapGroup) {
      this.leftLeg.rotation.x = s * 0.42;
      this.rightLeg.rotation.x = -s * 0.42;
      this.leftArm.rotation.x = -s * 0.35;
      if (auditStrikeActive) {
        // Brandishing picket sign up & down angrily!
        this.rightArm.rotation.x = -1.75 + Math.sin(elapsed * 11 + phaseOffset) * 0.42;
        this.head.rotation.y = Math.sin(elapsed * 7 + phaseOffset) * 0.25;
      } else {
        this.rightArm.rotation.x = -0.75 + s * 0.16;
        this.head.rotation.y = Math.sin(elapsed * 2.2 + phaseOffset) * 0.14;
      }
      this.bodyGroup.position.y = Math.abs(s) * 0.05;
    }
  }
}

// ============================================================================
// 3. THE AUDITOR + SWIRLING PAPERWORK VORTEX (Barnaby R)
// ============================================================================

/**
 * Custom GLSL swirling audit-seal ground vortex shader (replaces flat solid circles).
 * Renders rotating steampunk brass gear-rings, emerald-sepia ledger runes,
 * inward-spiraling spectral ink streams, and crimson stamp pulses.
 */
export function createAuditorSealGroundMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uStampPulse: { value: 0.0 },
      uInnerColor: { value: new THREE.Color(0x064e3b) },
      uSpectralColor: { value: new THREE.Color(0x10b981) },
      uBrassColor: { value: new THREE.Color(0xfbbf24) },
      uCrimsonColor: { value: new THREE.Color(0xef4444) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uStampPulse;
      uniform vec3 uInnerColor;
      uniform vec3 uSpectralColor;
      uniform vec3 uBrassColor;
      uniform vec3 uCrimsonColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float outerFade = 1.0 - smoothstep(0.92, 1.0, r);

        // Steampunk rotating brass gear-tooth outer ring
        float gearWave = 0.02 * sin(angle * 20.0 - uTime * 1.8);
        float outerRing = smoothstep(0.84, 0.90, r + gearWave) * (1.0 - smoothstep(0.92, 0.96, r + gearWave));

        // Counter-rotating inner brass ledger seal ring
        float innerGear = 0.015 * cos(angle * 12.0 + uTime * 2.4);
        float midRing = 1.0 - smoothstep(0.012, 0.032, abs(r - (0.54 + innerGear)));

        // 8 bureaucratic ledger spokes
        float spokes = pow(abs(cos((angle + uTime * 0.35) * 4.0)), 18.0)
                     * smoothstep(0.18, 0.28, r) * (1.0 - smoothstep(0.82, 0.90, r));

        // Swirling emerald-sepia spectral ink filaments spiraling inward
        float spiralA = sin(angle * 5.0 + r * 10.0 - uTime * 3.8);
        float spiralB = sin(angle * 3.0 - r * 7.5 - uTime * 2.7);
        float vortex = smoothstep(0.35, 0.92, spiralA * 0.6 + spiralB * 0.4)
                     * smoothstep(0.08, 0.28, r) * (1.0 - smoothstep(0.84, 0.98, r));

        // Expanding crimson AUDITED shock ring on stamp pulses
        float pulseWave = fract(uTime * 0.65);
        float stampRing = (1.0 - smoothstep(0.0, 0.075, abs(r - pulseWave))) * (1.0 - pulseWave) * (0.28 + uStampPulse * 0.72);

        float baseMist = (0.14 + 0.16 * (1.0 - r)) * outerFade;
        vec3 col = mix(uInnerColor, uSpectralColor, clamp(vortex * 0.72 + spokes * 0.35, 0.0, 1.0));
        col = mix(col, uBrassColor, clamp(outerRing * 0.88 + midRing * 0.85 + spokes * 0.45, 0.0, 1.0));
        col = mix(col, uCrimsonColor, clamp(stampRing * 0.9 + uStampPulse * outerRing * 0.45, 0.0, 1.0));

        float alpha = clamp(baseMist + vortex * 0.34 + outerRing * 0.82 + midRing * 0.7 + spokes * 0.42 + stampRing * 0.65, 0.0, 0.94) * outerFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface AuditorTakeoverVisual {
  group: THREE.Group;
  auditorGroup: THREE.Group;
  paperGroup: THREE.Group;
  gavelArm: THREE.Group;
  rig: AuditorRig;
  controller: AuditorAnimationController;
  groundVortexMesh: THREE.Mesh;
  groundVortexMat: THREE.ShaderMaterial;
  update: (dt: number, state?: AuditorAnimState) => void;
  dispose: () => void;
}

export function buildAuditorTakeoverVisual(radius: number): AuditorTakeoverVisual {
  const group = new THREE.Group();
  group.name = 'AuditorTakeover3D';

  const auditorGroup = new THREE.Group();
  auditorGroup.name = 'TheAuditorBody';

  // Rigged 24-bone Auditor (starts immediately with procedural 24-bone fallback and
  // upgrades seamlessly when `/models/barnaby/auditor.glb` finishes loading in browser)
  const rig = new AuditorRig(null);
  const controller = new AuditorAnimationController(rig, [], 'spawn_summon');
  controller.setPreviewMode(true);
  auditorGroup.add(rig.root);
  group.add(auditorGroup);

  // Proxy arm group parented to `rig.rightGavelSocket` for backward-compatible caller swing
  const gavelArm = rig.gavelArmProxy;

  // Custom GLSL swirling audit-seal ground vortex (zero flat solid circles)
  const groundVortexMat = createAuditorSealGroundMaterial();
  const groundVortexMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.08, radius * 2.08),
    groundVortexMat
  );
  groundVortexMesh.name = 'AuditorSealGroundVortex';
  groundVortexMesh.rotation.x = -Math.PI / 2;
  groundVortexMesh.position.y = 0.035;
  groundVortexMesh.renderOrder = 4;
  group.add(groundVortexMesh);

  // Swirling 3D parchment storm (floating ledger sheets + orbiting parchment motes)
  const paperGroup = new THREE.Group();
  paperGroup.name = 'AuditorPaperworkVortex';
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0x10b981,
    emissiveIntensity: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.08,
  });
  const sealStripMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const sheetGeo = new THREE.PlaneGeometry(0.46, 0.62);
  const stripGeo = new THREE.PlaneGeometry(0.32, 0.09);
  const sheetBaseY: number[] = [];
  const sheetCount = 16;
  for (let i = 0; i < sheetCount; i++) {
    const a = (i / sheetCount) * Math.PI * 2;
    const r = radius * (0.34 + (i % 4) * 0.16);
    const baseY = 0.65 + (i % 5) * 0.46;
    sheetBaseY.push(baseY);

    const sheetHolder = new THREE.Group();
    sheetHolder.position.set(Math.cos(a) * r, baseY, Math.sin(a) * r);
    sheetHolder.rotation.set(0.32 + (i % 3) * 0.18, -a, (i % 2 === 0 ? 1 : -1) * 0.24);

    const sheet = new THREE.Mesh(sheetGeo, paperMat);
    const stampStrip = new THREE.Mesh(stripGeo, sealStripMat);
    stampStrip.position.set(0, 0.14, 0.005);
    sheetHolder.add(sheet, stampStrip);
    paperGroup.add(sheetHolder);
  }
  group.add(paperGroup);

  let disposed = false;
  let elapsed = 0;
  let lastAutoTickMs = 0;

  // Non-blocking browser upgrade to the rigged `/models/barnaby/auditor.glb`
  const assets = AssetManager.getInstance();
  if (assets.isBarnabySummonEnabled('auditor')) {
    void assets.loadBarnabySummonModel('auditor').then((loaded) => {
      if (disposed || !loaded?.scene) return;
      if (rig.hotSwapModel(loaded.scene)) {
        controller.rebindRig(loaded.animations);
      }
    });
  }

  const update = (dt: number, explicitState?: AuditorAnimState): void => {
    if (disposed) return;
    const safeDt = Math.max(0, Math.min(0.1, dt));
    elapsed += safeDt;

    let targetState = explicitState;
    if (!targetState) {
      if (elapsed < 0.72) {
        targetState = 'spawn_summon';
      } else {
        const cycle = (elapsed - 0.72) % 3.6;
        if (cycle < 0.7) targetState = 'cast_audit_stamp';
        else if (cycle < 1.4) targetState = 'cast_gavel_strike';
        else targetState = 'idle';
      }
    }

    controller.update(safeDt, {
      animState: targetState,
      spectralIntensity: 0.68,
    });

    const cue = controller.getLastRigCue();
    groundVortexMat.uniforms.uTime.value = elapsed;
    groundVortexMat.uniforms.uStampPulse.value = cue.stampBurst;

    for (let i = 0; i < paperGroup.children.length; i++) {
      const child = paperGroup.children[i];
      child.position.y = sheetBaseY[i] + Math.sin(elapsed * 2.8 + i * 0.9) * 0.18;
      child.rotation.z += safeDt * (i % 2 === 0 ? 1.1 : -0.9);
    }
  };

  // Drive rig & GLSL shader automatically in live Three.js render loop
  // even when external caller only updates legacy transforms.
  groundVortexMesh.onBeforeRender = () => {
    if (disposed) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (lastAutoTickMs === 0) {
      lastAutoTickMs = now;
      update(0.016);
      return;
    }
    const rawDt = (now - lastAutoTickMs) * 0.001;
    if (rawDt > 0.002) {
      lastAutoTickMs = now;
      update(Math.min(0.05, rawDt));
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    controller.dispose();
    rig.dispose();
    groundVortexMesh.geometry.dispose();
    groundVortexMat.dispose();
    sheetGeo.dispose();
    stripGeo.dispose();
    paperMat.dispose();
    sealStripMat.dispose();
  };

  return {
    group,
    auditorGroup,
    paperGroup,
    gavelArm,
    rig,
    controller,
    groundVortexMesh,
    groundVortexMat,
    update,
    dispose,
  };
}

// ============================================================================
// 4. FULL 3D BLIZZARD STORM (Mirella R)
// ============================================================================

function buildSpiralWindRibbonGeometry(
  radiusBottom: number,
  radiusTop: number,
  height: number,
  turns: number,
  ribbonWidth: number,
  angleOffset: number,
  segments = 36
): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const uvs = new Float32Array((segments + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = angleOffset + t * Math.PI * 2 * turns;
    const r = THREE.MathUtils.lerp(radiusBottom, radiusTop, t);
    const y = 0.25 + t * height;
    const cx = Math.cos(angle) * r;
    const cz = Math.sin(angle) * r;
    const halfW = ribbonWidth * (0.65 + 0.35 * Math.sin(t * Math.PI));

    const vIdx = i * 2;
    positions[vIdx * 3] = cx;
    positions[vIdx * 3 + 1] = y - halfW;
    positions[vIdx * 3 + 2] = cz;
    uvs[vIdx * 2] = t;
    uvs[vIdx * 2 + 1] = 0;

    positions[(vIdx + 1) * 3] = cx * 1.03;
    positions[(vIdx + 1) * 3 + 1] = y + halfW;
    positions[(vIdx + 1) * 3 + 2] = cz * 1.03;
    uvs[(vIdx + 1) * 2] = t;
    uvs[(vIdx + 1) * 2 + 1] = 1;

    if (i < segments) {
      const a = vIdx;
      const b = vIdx + 1;
      const c = vIdx + 2;
      const d = vIdx + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildBlizzardStorm3D(radius: number): {
  group: THREE.Group;
  groundMesh: THREE.Mesh;
  groundMat: THREE.ShaderMaterial;
  ribbonGroup: THREE.Group;
  ribbonMat: THREE.ShaderMaterial;
  shardOrbitGroup: THREE.Group;
  shardMat: THREE.ShaderMaterial;
  snowPoints: THREE.Points;
  snowPositions: Float32Array;
  snowPhases: Float32Array;
  snowRadii: Float32Array;
  hailPoints: THREE.Points;
  hailPositions: Float32Array;
  hailPhases: Float32Array;
  hailRadii: Float32Array;
} {
  const group = new THREE.Group();
  group.name = 'BlizzardStorm3D';

  // 1. Custom GLSL swirling frost-rune & wind-vortex ground shader (replaces flat CircleGeometry/RingGeometry)
  const groundMat = createBlizzardVortexGroundMaterial();
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.04, radius * 2.04),
    groundMat
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = 0.03;
  groundMesh.renderOrder = 4;
  group.add(groundMesh);

  // 2. Translucent 3D spiral wind ribbons ascending through the blizzard vortex
  const ribbonGroup = new THREE.Group();
  ribbonGroup.name = 'BlizzardWindRibbons';
  const ribbonMat = createBlizzardWindRibbonMaterial();
  for (let i = 0; i < 3; i++) {
    const ribbonGeo = buildSpiralWindRibbonGeometry(
      radius * (0.58 + i * 0.14),
      radius * (0.28 + i * 0.12),
      2.65 + i * 0.35,
      1.15,
      0.34,
      (i / 3) * Math.PI * 2
    );
    const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbon.renderOrder = 6;
    ribbonGroup.add(ribbon);
  }
  group.add(ribbonGroup);

  // 3. Orbiting faceted glacial crystal shards with Fresnel frost shader
  const shardOrbitGroup = new THREE.Group();
  shardOrbitGroup.name = 'BlizzardIceShardCones';
  const shardMat = createFrostCrystalMaterial({
    coreColor: 0x0284c7,
    midColor: 0x7dd3fc,
    rimColor: 0xf0f9ff,
    opacity: 0.86,
    fresnelPower: 2.0,
    emissiveBoost: 1.38,
    doubleSided: false,
    depthWrite: true,
  });
  const shardGeo = new THREE.OctahedronGeometry(0.24, 0);
  shardGeo.scale(0.62, 2.35, 0.62);
  const shardCount = 10;
  for (let i = 0; i < shardCount; i++) {
    const a = (i / shardCount) * Math.PI * 2;
    const r = radius * (0.42 + (i % 3) * 0.22);
    const shard = new THREE.Mesh(shardGeo, shardMat);
    shard.position.set(Math.cos(a) * r, 0.95 + (i % 3) * 0.72, Math.sin(a) * r);
    shard.rotation.set(0.32, -a, 0.45);
    shard.scale.setScalar(0.75 + (i % 4) * 0.16);
    shardOrbitGroup.add(shard);
  }
  group.add(shardOrbitGroup);

  // 4. Layered snow + sharp hail THREE.Points vortex
  const snowTex = getSoftGlowParticleTexture();

  const snowCount = 72;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowPhases = new Float32Array(snowCount);
  const snowRadii = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPhases[i] = (i / snowCount) * Math.PI * 2;
    snowRadii[i] = radius * (0.14 + ((i * 7) % 10) * 0.084);
    const a = snowPhases[i];
    snowPositions[i * 3] = Math.cos(a) * snowRadii[i];
    snowPositions[i * 3 + 1] = 0.3 + ((i * 3) % 10) * 0.38;
    snowPositions[i * 3 + 2] = Math.sin(a) * snowRadii[i];
  }
  const snowGeo = new THREE.BufferGeometry();
  const snowAttr = new THREE.BufferAttribute(snowPositions, 3);
  snowAttr.setUsage(THREE.DynamicDrawUsage);
  snowGeo.setAttribute('position', snowAttr);

  const snowPoints = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({
      color: 0xe0f2fe,
      ...(snowTex ? { map: snowTex } : {}),
      size: 0.42,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  snowPoints.frustumCulled = false;
  group.add(snowPoints);

  // Faster falling crystalline hail streaks
  const hailCount = 40;
  const hailPositions = new Float32Array(hailCount * 3);
  const hailPhases = new Float32Array(hailCount);
  const hailRadii = new Float32Array(hailCount);
  for (let i = 0; i < hailCount; i++) {
    hailPhases[i] = (i / hailCount) * Math.PI * 2 + 0.37;
    hailRadii[i] = radius * (0.1 + ((i * 11) % 10) * 0.085);
    const a = hailPhases[i];
    hailPositions[i * 3] = Math.cos(a) * hailRadii[i];
    hailPositions[i * 3 + 1] = 0.4 + ((i * 5) % 10) * 0.42;
    hailPositions[i * 3 + 2] = Math.sin(a) * hailRadii[i];
  }
  const hailGeo = new THREE.BufferGeometry();
  const hailAttr = new THREE.BufferAttribute(hailPositions, 3);
  hailAttr.setUsage(THREE.DynamicDrawUsage);
  hailGeo.setAttribute('position', hailAttr);

  const hailPoints = new THREE.Points(
    hailGeo,
    new THREE.PointsMaterial({
      color: 0x7dd3fc,
      ...(snowTex ? { map: snowTex } : {}),
      size: 0.24,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  hailPoints.frustumCulled = false;
  group.add(hailPoints);

  return {
    group,
    groundMesh,
    groundMat,
    ribbonGroup,
    ribbonMat,
    shardOrbitGroup,
    shardMat,
    snowPoints,
    snowPositions,
    snowPhases,
    snowRadii,
    hailPoints,
    hailPositions,
    hailPhases,
    hailRadii,
  };
}

// ============================================================================
// 5. HERO-SPECIFIC PROJECTILE & TELEGRAPH 3D MESH BUILDERS
// ============================================================================

export function buildFletchedArrowMesh(color: THREE.Color, isUlt: boolean): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.72 });
  const headMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: isUlt ? 2.1 : 1.35,
    metalness: 0.6,
    roughness: 0.25,
  });
  const fletchMat = new THREE.MeshBasicMaterial({
    color: isUlt ? 0xfef08a : 0x86efac,
    side: THREE.DoubleSide,
  });

  const len = isUlt ? 1.85 : 1.15;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), woodMat);
  shaft.rotation.x = Math.PI / 2;

  const head = new THREE.Mesh(new THREE.ConeGeometry(isUlt ? 0.14 : 0.085, isUlt ? 0.42 : 0.24, 4), headMat);
  head.rotation.x = Math.PI / 2;
  head.position.z = len * 0.5 + 0.1;

  for (let i = 0; i < 3; i++) {
    const vane = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.26), fletchMat);
    vane.rotation.x = Math.PI / 2;
    vane.rotation.z = (i * Math.PI * 2) / 3;
    vane.position.z = -len * 0.42;
    g.add(vane);
  }

  // Translucent ribbon trail
  const ribbon = new THREE.Mesh(
    new THREE.PlaneGeometry(isUlt ? 0.22 : 0.11, isUlt ? 2.4 : 1.35),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: isUlt ? 0.45 : 0.3,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  ribbon.rotation.x = -Math.PI / 2;
  ribbon.position.z = -len * 0.8;
  g.add(shaft, head, ribbon);

  if (isUlt) {
    // Laser sightline ahead of Hunter's Mark harpoon
    const laser = new THREE.Mesh(
      new THREE.PlaneGeometry(0.08, 6.5),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    laser.rotation.x = -Math.PI / 2;
    laser.position.z = 3.8;
    g.add(laser);
  }
  return g;
}

export function buildBriarPodMesh(): THREE.Group {
  const g = new THREE.Group();
  const podMat = new THREE.MeshStandardMaterial({
    color: 0x166534,
    emissive: 0x22c55e,
    emissiveIntensity: 0.9,
    roughness: 0.65,
  });
  const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), podMat);
  g.add(core);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 4), podMat);
    spike.position.set(Math.cos(a) * 0.2, (i % 2 === 0 ? 1 : -1) * 0.12, Math.sin(a) * 0.2);
    spike.rotation.z = -Math.cos(a) * 1.1;
    spike.rotation.x = Math.sin(a) * 1.1;
    g.add(spike);
  }
  return g;
}

export function buildVaultDashTrailMesh(radius: number): THREE.Group {
  const g = new THREE.Group();
  const arc = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, Math.max(2.4, radius * 1.5)),
    new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  arc.rotation.x = -Math.PI / 2;
  g.add(arc);

  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x86efac,
    emissive: 0x22c55e,
    emissiveIntensity: 1.2,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 8; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.38, 3), leafMat);
    leaf.position.set(((i % 2) * 2 - 1) * (0.28 + (i % 3) * 0.14), 0.25 + (i % 3) * 0.22, (i - 3.5) * 0.45);
    leaf.rotation.set(0.6, i * 0.8, 0.5);
    g.add(leaf);
  }
  // Glowing nocked arrow emblem above trail
  const arrow = buildFletchedArrowMesh(new THREE.Color(0xbef264), false);
  arrow.position.y = 0.95;
  g.add(arrow);
  return g;
}

export function buildFireboltCometMesh(radius: number, color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const r = Math.max(0.28, radius);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(r, 12, 10),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: color,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    })
  );
  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(r * 1.1, r * 3.6, 8),
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  tail.rotation.x = -Math.PI / 2;
  tail.position.z = -r * 1.65;
  g.add(core, tail);
  return g;
}

export function buildIceCrystalLanceMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'GlacialCrystalLance';

  // Outer translucent Fresnel glacial crystal shell
  const crystalMat = createFrostCrystalMaterial({
    coreColor: 0x075985,
    midColor: 0x38bdf8,
    rimColor: 0xf0f9ff,
    opacity: 0.86,
    fresnelPower: 2.0,
    emissiveBoost: 1.38,
    doubleSided: false,
    depthWrite: true,
  });

  // Bright additive glowing inner frost core visible through the crystal facets
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Prefer sculpted `ice_shard.glb` when preloaded; fall back cleanly to procedural geometry
  const glbShard = AssetManager.getInstance().getMirellaAssetMesh('ice_shard');
  if (glbShard) {
    glbShard.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const lower = (mesh.name || '').toLowerCase();
        mesh.material = lower.includes('core') ? coreMat : crystalMat;
      }
    });
    g.add(glbShard);
    g.userData.crystalMat = crystalMat;
    g.userData.fromGlb = true;
    return g;
  }

  // 1. Sculpted multi-faceted main tapered hexagonal crystal lance (+Z forward)
  const tipGeo = new THREE.ConeGeometry(0.18, 0.88, 6);
  tipGeo.rotateX(Math.PI / 2);
  tipGeo.translate(0, 0, 0.46);
  const tipMesh = new THREE.Mesh(tipGeo, crystalMat);

  const midBodyGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.48, 6);
  midBodyGeo.rotateX(Math.PI / 2);
  midBodyGeo.translate(0, 0, -0.22);
  const midBodyMesh = new THREE.Mesh(midBodyGeo, crystalMat);

  const rearTaperGeo = new THREE.ConeGeometry(0.14, 0.56, 6);
  rearTaperGeo.rotateX(-Math.PI / 2);
  rearTaperGeo.translate(0, 0, -0.74);
  const rearTaperMesh = new THREE.Mesh(rearTaperGeo, crystalMat);

  // 2. Glowing inner glacial heart diamond
  const innerCoreGeo = new THREE.OctahedronGeometry(0.11, 0);
  innerCoreGeo.scale(0.8, 0.8, 4.4);
  innerCoreGeo.translate(0, 0, 0.04);
  const innerCoreMesh = new THREE.Mesh(innerCoreGeo, coreMat);

  // 3. Asymmetrical swept crystalline fins around the shaft
  const finConfigs: Array<{ angle: number; len: number; radius: number; zPos: number; flare: number }> = [
    { angle: 0.15, len: 0.62, radius: 0.095, zPos: -0.18, flare: 0.44 },
    { angle: 1.72, len: 0.52, radius: 0.085, zPos: -0.26, flare: 0.48 },
    { angle: 3.35, len: 0.66, radius: 0.092, zPos: -0.14, flare: 0.42 },
    { angle: 4.88, len: 0.48, radius: 0.08, zPos: -0.3, flare: 0.52 },
  ];
  for (const cfg of finConfigs) {
    const finGeo = new THREE.ConeGeometry(cfg.radius, cfg.len, 4);
    finGeo.scale(0.55, 1.0, 1.35);
    const fin = new THREE.Mesh(finGeo, crystalMat);
    fin.position.set(Math.cos(cfg.angle) * 0.15, Math.sin(cfg.angle) * 0.15, cfg.zPos);
    fin.rotation.set(-Math.PI / 2 - cfg.flare, 0, cfg.angle - Math.PI / 2);
    g.add(fin);
  }

  // 4. Orbiting crystalline micro-shards in the lance's slipstream
  const satGeo = new THREE.OctahedronGeometry(0.068, 0);
  satGeo.scale(0.65, 0.65, 1.85);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const sat = new THREE.Mesh(satGeo, crystalMat);
    sat.position.set(Math.cos(a) * 0.27, Math.sin(a) * 0.27, -0.42 - i * 0.14);
    sat.rotation.z = a;
    g.add(sat);
  }

  g.add(tipMesh, midBodyMesh, rearTaperMesh, innerCoreMesh);
  g.userData.crystalMat = crystalMat;
  return g;
}

export function buildIceSpireCluster(radius: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'FrostNovaCrystalBurst';

  // Custom GLSL expanding frost-fracture ground shockwave
  const shockwaveMat = createFrostShockwaveGroundMaterial();
  const shockPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.1, radius * 2.1),
    shockwaveMat
  );
  shockPlane.rotation.x = -Math.PI / 2;
  shockPlane.position.y = 0.02;
  shockPlane.renderOrder = 6;
  g.add(shockPlane);

  // Faceted Fresnel radial crystal shards erupting outward
  const crystalMat = createFrostCrystalMaterial({
    coreColor: 0x0369a1,
    midColor: 0x38bdf8,
    rimColor: 0xf0f9ff,
    opacity: 0.9,
    fresnelPower: 2.0,
    emissiveBoost: 1.38,
  });

  const shardCount = 8;
  const shardGeo = new THREE.ConeGeometry(0.2, 1.25, 5);
  shardGeo.translate(0, 0.55, 0);
  for (let i = 0; i < shardCount; i++) {
    const a = (i / shardCount) * Math.PI * 2;
    const dist = radius * (0.48 + (i % 2) * 0.22);
    const spike = new THREE.Mesh(shardGeo, crystalMat);
    spike.position.set(Math.cos(a) * dist, 0.02, Math.sin(a) * dist);
    spike.rotation.set(Math.sin(a) * 0.45, -a, -Math.cos(a) * 0.45);
    spike.scale.setScalar(0.72 + (i % 3) * 0.22);
    g.add(spike);
  }

  g.userData.shockwaveMat = shockwaveMat;
  g.userData.crystalMat = crystalMat;
  return g;
}

export function buildLeechAndLintBoltMesh(): THREE.Group {
  const g = new THREE.Group();
  const leechMat = new THREE.MeshStandardMaterial({
    color: 0x134e4a,
    emissive: 0x14b8a6,
    emissiveIntensity: 1.35,
    roughness: 0.35,
  });
  const lintMat = new THREE.MeshBasicMaterial({
    color: 0x99f6e4,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.45, 4, 8), leechMat);
  body.rotation.x = Math.PI / 2;
  const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), lintMat);
  tuft.position.z = -0.28;
  const wisp = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.55, 6), lintMat);
  wisp.rotation.x = -Math.PI / 2;
  wisp.position.z = -0.5;
  g.add(body, tuft, wisp);
  return g;
}

export function buildBandageRibbonRing(radius: number): THREE.Group {
  const g = new THREE.Group();
  const linenMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x5eead4,
    emissiveIntensity: 0.65,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    roughness: 0.45,
  });
  for (let i = 0; i < 3; i++) {
    const ribbon = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.055, 6, 24, Math.PI * 1.2),
      linenMat
    );
    ribbon.rotation.x = Math.PI / 2 + (i - 1) * 0.25;
    ribbon.rotation.z = (i * Math.PI * 2) / 3;
    ribbon.position.y = 0.55 + i * 0.42;
    g.add(ribbon);
  }
  return g;
}

export function buildEmergencyWardStructures(radius: number): {
  group: THREE.Group;
  crossGroup: THREE.Group;
} {
  const group = new THREE.Group();
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd99b38,
    metalness: 0.82,
    roughness: 0.28,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.0,
  });

  // 4 corner brass lantern posts
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(a) * (radius * 0.9);
    const pz = Math.sin(a) * (radius * 0.9);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 1.85, 8), brassMat);
    post.position.set(px, 0.92, pz);
    post.castShadow = true;
    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), lanternMat);
    lantern.position.set(px, 1.95, pz);
    group.add(post, lantern);
  }

  // Rising golden triage crosses
  const crossGroup = new THREE.Group();
  const crossMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.85,
  });
  for (let i = 0; i < 6; i++) {
    const c = new THREE.Group();
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), crossMat);
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.06), crossMat);
    c.add(h, v);
    const a = (i / 6) * Math.PI * 2;
    c.position.set(Math.cos(a) * radius * 0.48, 0.4 + (i % 3) * 0.45, Math.sin(a) * radius * 0.48);
    crossGroup.add(c);
  }
  group.add(crossGroup);
  return { group, crossGroup };
}

export function buildCurtainCallStage(radius: number): THREE.Group {
  const g = new THREE.Group();
  const velvetMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0x581c87,
    emissiveIntensity: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  const spotMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Overhead golden spotlight cone
  const spotlight = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.82, 5.5, 24, 1, true), spotMat);
  spotlight.position.y = 2.75;
  g.add(spotlight);

  // Draped velvet proscenium curtains framing the back edge
  for (const side of [-1, 1]) {
    const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 3.6, 8, 1, false, 0, Math.PI), velvetMat);
    drape.position.set(side * radius * 0.72, 1.8, -radius * 0.35);
    drape.rotation.y = side * 0.45;
    g.add(drape);
  }
  const valance = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.65, 0.45, 0.35), velvetMat);
  valance.position.set(0, 3.55, -radius * 0.35);
  g.add(valance);

  // Spinning 3D brass daggers orbiting the stage
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const d = buildBrassDaggerMesh();
    d.scale.setScalar(1.35);
    d.position.set(Math.cos(a) * radius * 0.68, 0.95, Math.sin(a) * radius * 0.68);
    d.rotation.set(Math.PI / 2, a, 0);
    g.add(d);
  }
  return g;
}

export function buildShadowAfterimageClone(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0x6d28d9,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const torso = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.15, 8), mat);
  torso.position.y = 0.72;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), mat);
  head.position.y = 1.48;
  g.add(torso, head);
  return g;
}

export function buildInternBoltMesh(): THREE.Group {
  const g = new THREE.Group();
  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xede6d3,
    emissive: 0x4ade80,
    emissiveIntensity: 0.55,
    roughness: 0.55,
  });
  const clip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 6), boneMat);
  clip.rotation.x = Math.PI / 2;
  const knobA = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), boneMat);
  knobA.position.z = 0.31;
  const knobB = knobA.clone();
  knobB.position.z = -0.31;
  g.add(clip, knobA, knobB);
  return g;
}

export function buildDeniedInkDecal(radius: number): THREE.Mesh {
  const tex = getDeniedDecalTexture();
  const mat = new THREE.MeshBasicMaterial({
    color: tex ? 0xffffff : 0xdc2626,
    map: tex,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 1.35, radius * 0.72), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  return mesh;
}

export function buildGoldCoinFountain(count = 16): THREE.Group {
  const g = new THREE.Group();
  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xd97706,
    emissiveIntensity: 1.0,
    metalness: 0.88,
    roughness: 0.18,
  });
  const coinGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.04, 10);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const coin = new THREE.Mesh(coinGeo, coinMat);
    coin.position.set(Math.cos(a) * (0.4 + (i % 3) * 0.45), 0.35 + (i % 4) * 0.32, Math.sin(a) * (0.4 + (i % 3) * 0.45));
    coin.rotation.set(i * 0.7, a, 0.5);
    g.add(coin);
  }
  return g;
}

export function buildGiantBrassVaultMesh(): THREE.Group {
  const g = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.78,
    roughness: 0.32,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.55,
    metalness: 0.85,
    roughness: 0.22,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.35, 1.35), ironMat);
  box.castShadow = true;
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.05, 0.1), brassMat);
  door.position.z = 0.68;
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 8, 16), brassMat);
  wheel.position.z = 0.76;
  g.add(box, door, wheel);
  return g;
}

export function buildGildedUrnMesh(): THREE.Group {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xb45309,
    emissiveIntensity: 0.9,
    metalness: 0.88,
    roughness: 0.22,
  });
  const tealMat = new THREE.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x0d9488,
    emissiveIntensity: 1.5,
  });
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), goldMat);
  belly.scale.set(1.0, 1.25, 1.0);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.34, 0.32, 12), goldMat);
  rim.position.y = 0.82;
  const glowBand = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.06, 6, 18), tealMat);
  glowBand.rotation.x = Math.PI / 2;
  g.add(belly, rim, glowBand);
  return g;
}
