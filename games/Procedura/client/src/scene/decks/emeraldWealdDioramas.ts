import * as THREE from 'three';
import type { TileFeatureKind } from '../../../../shared/protocol';
import { CENTREPIECE_RADIUS, type CentrepieceKind } from '../../../../shared/tileFeatures';
import { PropModels, type PropModelName, glowOrb } from '../../three/PropModels';
import { SetPieces, type SetPieceName } from '../SetPieces';
import {
  C,
  type Painter,
  WorldProps,
  blob,
  canopyLobe,
  fbm3,
  fuse,
  noise3,
  paint,
  rnd,
  rockLump,
  sculpt,
  smooth,
  stoneBlock,
  stonePainter,
} from '../WorldProps';
import type { DeckDioramaBuildContext, DeckDioramaFactory, DeckDioramaInstance, DeckPropTheme } from './types';

export const EMERALD_WEALD_PROP_THEME: DeckPropTheme = {
  deckId: 'emerald_weald',
  primaryColor: 0x4ade80,
  secondaryColor: 0x2f5e3b,
  accentColor: 0xd97706,
  emissiveColor: 0x5fe89a,
  stoneTint: 0x6b7265,
  woodTint: 0x7a5636,
  foliageTint: 0x4f8a3c,
  metalTint: 0x6f7a55,
};

const SUPPORTED_KINDS: readonly CentrepieceKind[] = [
  'hollow_oak',
  'moonwell',
  'iron_barrow',
  'rift_crown',
  'grand_statue',
  'sarcophagus',
  'toll_booth',
];

function createPainterlyMaterial(roughness = 0.85, metalness = 0.05): THREE.MeshStandardMaterial {
  const base = WorldProps.getPaintedMaterial();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: base.map,
    normalMap: base.normalMap,
    roughness,
    metalness,
  });
  mat.envMapIntensity = 0.45;
  mat.userData.sharedMaterial = true;
  return mat;
}

let sharedStoneMat: THREE.MeshStandardMaterial | null = null;
let sharedMetalMat: THREE.MeshStandardMaterial | null = null;

function getWealdStoneMat(): THREE.MeshStandardMaterial {
  if (!sharedStoneMat) sharedStoneMat = createPainterlyMaterial(0.88, 0.02);
  return sharedStoneMat;
}

function getWealdMetalMat(): THREE.MeshStandardMaterial {
  if (!sharedMetalMat) sharedMetalMat = createPainterlyMaterial(0.42, 0.65);
  return sharedMetalMat;
}

function flatPainter(hex: number, seed: number, vary = 0.2, groundShade = 0.35): Painter {
  const base = C(hex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.2 + seed, y * 2.2, z * 2.2, seed);
    out.copy(base).multiplyScalar(1 - vary / 2 + n * vary);
    out.multiplyScalar(0.8 + smooth(-0.3, 0.9, ny) * 0.24);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(0, 0.65, y)));
  };
}

function mossyObsidianPainter(seed: number): Painter {
  const dark = C(0x1f1d2b);
  const slate = C(0x3a374d);
  const moss = C(0x4c6e3b);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.1, y * 2.1, z * 2.1, seed);
    out.copy(dark).lerp(slate, smooth(-0.2, 0.9, ny) * 0.65 + n * 0.25);
    out.lerp(moss, smooth(0.5, 0.9, ny) * smooth(0.45, 0.6, n) * 0.6);
    out.multiplyScalar(0.75 + smooth(0, 0.5, y) * 0.25);
  };
}

function glowGradient(lowHex: number, highHex: number, y0: number, y1: number): Painter {
  const lo = C(lowHex);
  const hi = C(highHex);
  return (_x, y, _z, _nx, _ny, _nz, out) => {
    out.copy(lo).lerp(hi, smooth(y0, y1, y));
  };
}

function paintedMesh(parts: THREE.BufferGeometry[], mat: THREE.Material = getWealdStoneMat()): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function glowMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getGlowMaterial());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function maybeSwapCoreModel(
  coreSlot: THREE.Group,
  modelName: PropModelName,
  across: number
): void {
  if (typeof window !== 'undefined' && PropModels.isEnabled(modelName)) {
    PropModels.swapInto(coreSlot, modelName, { across });
  }
}

/**
 * Ace 1 — Boss-Bane Obelisk (`rift_crown` / `rift_obelisk.glb` slot).
 * Rich giant-slayer obsidian sanctuary plinth, glowing rune ring, rotating crown halo,
 * and 4 orbiting obsidian ward-shards preserved around the swapped `.glb`.
 */
function buildBossBaneObeliskDiorama(): DeckDioramaInstance {
  const root = new THREE.Group();
  const baseParts: THREE.BufferGeometry[] = [];
  const baseGlow: THREE.BufferGeometry[] = [];

  // Two-tier octagonal obsidian-and-moss sanctuary plinth flush at y = 0
  const tier1 = new THREE.CylinderGeometry(3.15, 3.45, 0.28, 8);
  tier1.translate(0, 0.14, 0);
  baseParts.push(paint(tier1, mossyObsidianPainter(701)));

  const tier2 = new THREE.CylinderGeometry(2.35, 2.55, 0.24, 8);
  tier2.translate(0, 0.4, 0);
  baseParts.push(paint(tier2, stonePainter(702, 0.5)));

  // 4 corner giant-slayer ward-pylons around the perimeter
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const px = Math.cos(a) * 2.75;
    const pz = Math.sin(a) * 2.75;
    baseParts.push(stoneBlock(0.55, 1.05, 0.55, px, 0.12, pz, -a, 710 + i));
    const cap = new THREE.OctahedronGeometry(0.22, 0);
    cap.scale(0.8, 1.4, 0.8);
    cap.translate(px, 1.38, pz);
    baseGlow.push(paint(cap, glowGradient(0x9333ea, 0xf5d0fe, 1.1, 1.6), false));
  }

  // Gold-inlaid rune ring flush over the step
  const inlay = new THREE.TorusGeometry(2.65, 0.06, 6, 32);
  inlay.rotateX(Math.PI / 2);
  inlay.translate(0, 0.29, 0);
  baseParts.push(paint(inlay, flatPainter(0xd9a441, 718, 0.15, 0)));

  root.add(paintedMesh(baseParts));
  if (baseGlow.length > 0) root.add(glowMesh(baseGlow));

  // Pulsing ground sigil ring
  const sigilMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sigilGeo = new THREE.RingGeometry(2.15, 2.45, 32);
  sigilGeo.rotateX(-Math.PI / 2);
  const sigilRing = new THREE.Mesh(sigilGeo, sigilMat);
  sigilRing.position.y = 0.53;
  root.add(sigilRing);

  // 4 orbiting obsidian giant-slayer ward-shards
  const shardOrbit = new THREE.Group();
  const shardMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const shard = new THREE.OctahedronGeometry(0.24, 0);
    shard.scale(0.65, 1.8, 0.45);
    const m = new THREE.Mesh(
      paint(shard, glowGradient(0x7e22ce, 0xf0abfc, -0.4, 0.4), false),
      WorldProps.getGlowMaterial()
    );
    m.position.set(Math.cos(a) * 2.05, 2.6 + (i % 2) * 0.35, Math.sin(a) * 2.05);
    m.userData.baseY = m.position.y;
    m.userData.phase = i * 1.5;
    shardOrbit.add(m);
    shardMeshes.push(m);
  }
  root.add(shardOrbit);

  // Crown halo hovering above the obelisk tip
  const crownGroup = new THREE.Group();
  crownGroup.position.y = 4.35;
  const crownGeoParts: THREE.BufferGeometry[] = [];
  const crownRing = new THREE.TorusGeometry(0.75, 0.08, 6, 16);
  crownRing.rotateX(Math.PI / 2);
  crownGeoParts.push(paint(crownRing, flatPainter(0xd9a441, 725, 0.15, 0)));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.ConeGeometry(0.11, 0.42, 5);
    spike.translate(Math.cos(a) * 0.75, 0.24, Math.sin(a) * 0.75);
    crownGeoParts.push(paint(spike, flatPainter(0xf59e0b, 726 + i, 0.12, 0)));
  }
  crownGroup.add(paintedMesh(crownGeoParts, getWealdMetalMat()));
  const crownCoreOrb = glowOrb(0xe879f9, 0.36, 0.6);
  crownGroup.add(crownCoreOrb);
  root.add(crownGroup);

  // Dedicated core slot for SetPiece fallback + PropModels swapInto
  const coreSlot = new THREE.Group();
  coreSlot.position.y = 0.35;
  coreSlot.add(SetPieces.create('rift_crown').group);
  root.add(coreSlot);
  maybeSwapCoreModel(coreSlot, 'rift_obelisk', CENTREPIECE_RADIUS.rift_crown * 2);

  return {
    group: root,
    update(elapsed: number) {
      shardOrbit.rotation.y = elapsed * 0.75;
      for (const s of shardMeshes) {
        const phase = s.userData.phase as number;
        s.position.y = (s.userData.baseY as number) + Math.sin(elapsed * 2.3 + phase) * 0.22;
        s.rotation.y = elapsed * 1.4 + phase;
      }
      crownGroup.rotation.y = -elapsed * 0.55;
      crownGroup.position.y = 4.35 + Math.sin(elapsed * 1.9) * 0.18;
      sigilMat.opacity = 0.32 + Math.sin(elapsed * 2.8) * 0.14;
      crownCoreOrb.scale.setScalar(0.9 + Math.sin(elapsed * 3.5) * 0.15);
    },
  };
}

/**
 * Ace 2 — Abyssal Wardstone (`moonwell` / `moonwell.glb` slot).
 * Rich mossy flagstone sanctuary rim, silver-cyan Collapse-Fog parting ward ring,
 * and 4 hovering etched ward-stones rotating around the basin.
 */
function buildAbyssalWardstoneDiorama(): DeckDioramaInstance {
  const root = new THREE.Group();
  const baseParts: THREE.BufferGeometry[] = [];
  const baseGlow: THREE.BufferGeometry[] = [];

  // Broad mossy stone dais flush at y = 0
  const dais = new THREE.CylinderGeometry(3.45, 3.7, 0.18, 14);
  dais.translate(0, 0.09, 0);
  baseParts.push(paint(dais, stonePainter(740, 0.45)));

  // Four mossy perimeter root-stones + glowing emerald/silver lanterns
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.35;
    const x = Math.cos(a) * 2.95;
    const z = Math.sin(a) * 2.95;
    const rock = rockLump(0.55, 1.15, 0.75, 1.0, 742 + i, true, false);
    rock.translate(x, 0.1, z);
    baseParts.push(rock);
    const lantern = new THREE.OctahedronGeometry(0.16, 0);
    lantern.translate(x * 0.92, 0.95, z * 0.92);
    baseGlow.push(paint(lantern, glowGradient(0x38bdf8, 0xcffafe, 0.75, 1.15), false));
  }

  root.add(paintedMesh(baseParts));
  if (baseGlow.length > 0) root.add(glowMesh(baseGlow));

  // Silver-cyan mist-parting ground halo
  const wardRingMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const wardRingGeo = new THREE.RingGeometry(2.65, 3.05, 36);
  wardRingGeo.rotateX(-Math.PI / 2);
  const wardRing = new THREE.Mesh(wardRingGeo, wardRingMat);
  wardRing.position.y = 0.2;
  root.add(wardRing);

  // 4 floating ward-stones orbiting gently around the moonwell
  const wardOrbit = new THREE.Group();
  const wardStones: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const slabParts: THREE.BufferGeometry[] = [
      stoneBlock(0.46, 0.95, 0.24, 0, -0.45, 0, 0, 750 + i),
    ];
    const stoneMesh = paintedMesh(slabParts);
    const runeOrb = glowOrb(0x67e8f9, 0.2, 0.65);
    runeOrb.position.set(0, 0.1, 0.14);
    stoneMesh.add(runeOrb);
    stoneMesh.position.set(Math.cos(a) * 2.55, 1.85, Math.sin(a) * 2.55);
    stoneMesh.lookAt(0, 1.85, 0);
    stoneMesh.userData.phase = i * 1.57;
    wardOrbit.add(stoneMesh);
    wardStones.push(stoneMesh);
  }
  root.add(wardOrbit);

  const moonMistOrb = glowOrb(0xbae6fd, 0.52, 0.32);
  moonMistOrb.position.y = 2.05;
  root.add(moonMistOrb);

  const coreSlot = new THREE.Group();
  coreSlot.add(SetPieces.create('moonwell').group);
  root.add(coreSlot);
  maybeSwapCoreModel(coreSlot, 'moonwell', CENTREPIECE_RADIUS.moonwell * 2);

  return {
    group: root,
    update(elapsed: number) {
      wardOrbit.rotation.y = elapsed * 0.42;
      for (const ws of wardStones) {
        const ph = ws.userData.phase as number;
        ws.position.y = 1.85 + Math.sin(elapsed * 1.8 + ph) * 0.24;
      }
      wardRingMat.opacity = 0.28 + Math.sin(elapsed * 2.2) * 0.12;
      wardRing.scale.setScalar(1 + Math.sin(elapsed * 1.6) * 0.03);
      moonMistOrb.scale.setScalar(0.95 + Math.sin(elapsed * 2.6) * 0.14);
    },
  };
}

/**
 * Ace 3 — Slipstream Conduit (`grand_statue` / `elf_statue.glb` slot).
 * Twin tilted counter-rotating zephyr wind-rings, aerodynamic emerald-teal ley motes,
 * and carved sylvan marble plinth preserved around the swapped `.glb`.
 */
function buildSlipstreamConduitDiorama(): DeckDioramaInstance {
  const root = new THREE.Group();
  const baseParts: THREE.BufferGeometry[] = [];
  const baseGlow: THREE.BufferGeometry[] = [];

  // Circular sylvan marble dais flush at y = 0
  const dais = new THREE.CylinderGeometry(3.15, 3.4, 0.26, 12);
  dais.translate(0, 0.13, 0);
  baseParts.push(paint(dais, stonePainter(770, 0.55)));

  // 3 mossy wind-vane stone stanchions around the base
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const x = Math.cos(a) * 2.65;
    const z = Math.sin(a) * 2.65;
    baseParts.push(stoneBlock(0.45, 0.9, 0.45, x, 0.2, z, -a, 772 + i));
    const vane = new THREE.OctahedronGeometry(0.18, 0);
    vane.scale(0.6, 1.6, 0.6);
    vane.translate(x, 1.32, z);
    baseGlow.push(paint(vane, glowGradient(0x10b981, 0xa7f3d0, 1.0, 1.6), false));
  }

  root.add(paintedMesh(baseParts));
  if (baseGlow.length > 0) root.add(glowMesh(baseGlow));

  // Twin tilted counter-rotating wind-rings
  const windMatA = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const windMatB = new THREE.MeshBasicMaterial({
    color: 0x6ee7b7,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const windRingA = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.07, 6, 32), windMatA);
  windRingA.position.y = 2.05;
  windRingA.rotation.set(Math.PI / 2 - 0.28, 0, 0.22);
  root.add(windRingA);

  const windRingB = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.055, 6, 28), windMatB);
  windRingB.position.y = 2.65;
  windRingB.rotation.set(Math.PI / 2 + 0.32, 0, -0.25);
  root.add(windRingB);

  // Orbiting slipstream motes
  const moteOrbit = new THREE.Group();
  const motes: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const orb = glowOrb(i % 2 === 0 ? 0x34d399 : 0xa7f3d0, 0.16, 0.72);
    orb.position.set(Math.cos(a) * 2.4, 1.3 + (i % 3) * 0.65, Math.sin(a) * 2.4);
    orb.userData.baseY = orb.position.y;
    orb.userData.phase = i * 1.05;
    moteOrbit.add(orb);
    motes.push(orb);
  }
  root.add(moteOrbit);

  const coreSlot = new THREE.Group();
  coreSlot.position.y = 0.22;
  coreSlot.add(SetPieces.create('grand_statue').group);
  root.add(coreSlot);
  maybeSwapCoreModel(coreSlot, 'elf_statue', CENTREPIECE_RADIUS.grand_statue * 2);

  return {
    group: root,
    update(elapsed: number) {
      windRingA.rotation.z = elapsed * 1.4;
      windRingB.rotation.z = -elapsed * 1.85;
      moteOrbit.rotation.y = elapsed * 2.1;
      for (const m of motes) {
        const ph = m.userData.phase as number;
        m.position.y = (m.userData.baseY as number) + Math.sin(elapsed * 3.4 + ph) * 0.28;
      }
      windMatA.opacity = 0.36 + Math.sin(elapsed * 3.0) * 0.14;
      windMatB.opacity = 0.28 + Math.cos(elapsed * 2.7) * 0.11;
    },
  };
}

/**
 * Ace 4 — War-Forge Crucible (`iron_barrow` / `iron_king_statue.glb` slot).
 * Rich octagonal basalt forge dais, flanking anvil + hammer + quenching trough,
 * molten crucible channels, and rising/swirling animated sparks.
 */
function buildWarForgeCrucibleDiorama(): DeckDioramaInstance {
  const root = new THREE.Group();
  const stoneParts: THREE.BufferGeometry[] = [];
  const metalParts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];

  // Basalt-and-moss forge dais flush at y = 0
  const dais = new THREE.CylinderGeometry(3.3, 3.6, 0.24, 8);
  dais.translate(0, 0.12, 0);
  stoneParts.push(paint(dais, mossyObsidianPainter(790)));

  // Glowing molten ring recessed on the hearth dais
  const hearthRing = new THREE.TorusGeometry(2.55, 0.08, 6, 24);
  hearthRing.rotateX(Math.PI / 2);
  hearthRing.translate(0, 0.24, 0);
  glowParts.push(paint(hearthRing, glowGradient(0xd97706, 0xfef08a, 0.15, 0.35), false));

  // Flanking heavy forge anvil (front-right)
  const anvilStand = new THREE.CylinderGeometry(0.42, 0.55, 0.55, 8);
  anvilStand.translate(2.05, 0.45, 1.35);
  stoneParts.push(paint(anvilStand, stonePainter(792, 0.6)));

  const anvilBody = new THREE.BoxGeometry(0.95, 0.42, 0.52);
  anvilBody.rotateY(-0.45);
  anvilBody.translate(2.05, 0.92, 1.35);
  metalParts.push(paint(anvilBody, flatPainter(0x4b5563, 793, 0.18, 0.15), false));

  const anvilHorn = new THREE.ConeGeometry(0.2, 0.58, 6);
  anvilHorn.rotateZ(-Math.PI / 2);
  anvilHorn.rotateY(-0.45);
  anvilHorn.translate(2.55, 0.98, 1.58);
  metalParts.push(paint(anvilHorn, flatPainter(0x6b7280, 794, 0.15, 0.1)));

  // Glowing mithril ingot resting atop the anvil
  const ingot = new THREE.BoxGeometry(0.32, 0.12, 0.18);
  ingot.rotateY(-0.2);
  ingot.translate(2.05, 1.18, 1.35);
  glowParts.push(paint(ingot, glowGradient(0xea580c, 0xfde047, 1.1, 1.25), false));

  // Quenching trough (front-left)
  const troughOuter = new THREE.BoxGeometry(1.15, 0.52, 0.72);
  troughOuter.rotateY(0.45);
  troughOuter.translate(-2.05, 0.46, 1.35);
  stoneParts.push(paint(troughOuter, stonePainter(796, 0.7), false));

  const quenchWater = new THREE.BoxGeometry(0.92, 0.08, 0.5);
  quenchWater.rotateY(0.45);
  quenchWater.translate(-2.05, 0.68, 1.35);
  glowParts.push(paint(quenchWater, glowGradient(0x0284c7, 0x7dd3fc, 0.64, 0.72), false));

  // Corner brazier pots framing the rear arc
  for (const [bx, bz] of [
    [-2.25, -1.75],
    [2.25, -1.75],
  ] as const) {
    const pot = new THREE.CylinderGeometry(0.42, 0.28, 0.65, 8);
    pot.translate(bx, 0.52, bz);
    metalParts.push(paint(pot, flatPainter(0x3f3f46, 798, 0.18, 0.2)));
    const ember = new THREE.SphereGeometry(0.34, 8, 6);
    ember.scale(1, 0.5, 1);
    ember.translate(bx, 0.85, bz);
    glowParts.push(paint(ember, glowGradient(0xd9480f, 0xfbbf24, 0.7, 1.05)));
  }

  root.add(paintedMesh(stoneParts));
  root.add(paintedMesh(metalParts, getWealdMetalMat()));
  root.add(glowMesh(glowParts));

  // Animated rising forge sparks + pulsing heat halo
  const sparkOrbit = new THREE.Group();
  const sparks: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = 1.65 + (i % 2) * 0.75;
    const spark = glowOrb(i % 2 === 0 ? 0xfb923c : 0xfef08a, 0.12, 0.75);
    spark.position.set(Math.cos(a) * r, 0.8, Math.sin(a) * r);
    spark.userData.phase = i * 0.8;
    spark.userData.radius = r;
    spark.userData.angle = a;
    sparkOrbit.add(spark);
    sparks.push(spark);
  }
  root.add(sparkOrbit);

  const anvilGlow = glowOrb(0xf97316, 0.34, 0.45);
  anvilGlow.position.set(2.05, 1.32, 1.35);
  root.add(anvilGlow);

  const coreSlot = new THREE.Group();
  coreSlot.position.y = 0.2;
  coreSlot.add(SetPieces.create('iron_barrow').group);
  root.add(coreSlot);
  maybeSwapCoreModel(coreSlot, 'iron_king_statue', CENTREPIECE_RADIUS.iron_barrow * 2);

  return {
    group: root,
    update(elapsed: number) {
      sparkOrbit.rotation.y = elapsed * 0.55;
      for (const sp of sparks) {
        const ph = sp.userData.phase as number;
        const cycle = (elapsed * 0.65 + ph) % 1;
        sp.position.y = 0.75 + cycle * 2.3;
        sp.scale.setScalar(1.1 - cycle * 0.65);
      }
      anvilGlow.scale.setScalar(0.88 + Math.sin(elapsed * 5.2) * 0.2);
    },
  };
}

/**
 * Weald Hollow Oak (`hollow_oak`) — Cozy woodland centrepiece with warm lantern bob
 * and drifting emerald-gold fireflies.
 */
function buildWealdHollowOakDiorama(): DeckDioramaInstance {
  const root = new THREE.Group();
  const mossApron = new THREE.CylinderGeometry(2.35, 2.6, 0.12, 12);
  mossApron.translate(0, 0.06, 0);
  const apron = paintedMesh([
    paint(mossApron, flatPainter(0x4f7a3a, 810, 0.24, 0.2)),
  ]);
  root.add(apron);

  const oak = SetPieces.create('hollow_oak').group;
  root.add(oak);

  const fireflies: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const f = glowOrb(i % 2 === 0 ? 0xfbbf24 : 0x86efac, 0.1, 0.65);
    f.position.set(Math.cos(a) * 1.9, 1.6 + (i % 2) * 0.7, Math.sin(a) * 1.9);
    f.userData.baseX = f.position.x;
    f.userData.baseY = f.position.y;
    f.userData.baseZ = f.position.z;
    f.userData.phase = i * 1.4;
    root.add(f);
    fireflies.push(f);
  }

  return {
    group: root,
    update(elapsed: number) {
      for (const f of fireflies) {
        const ph = f.userData.phase as number;
        f.position.x = (f.userData.baseX as number) + Math.sin(elapsed * 1.3 + ph) * 0.35;
        f.position.y = (f.userData.baseY as number) + Math.cos(elapsed * 1.7 + ph) * 0.25;
        f.position.z = (f.userData.baseZ as number) + Math.cos(elapsed * 1.1 + ph) * 0.35;
      }
    },
  };
}

/**
 * Standard Weald biome centrepiece wrapper (`grand_statue` non-Ace, `sarcophagus`, `toll_booth`).
 */
function buildStandardWealdCentrepiece(
  kind: 'grand_statue' | 'sarcophagus' | 'toll_booth'
): DeckDioramaInstance {
  const root = new THREE.Group();
  const coreSlot = new THREE.Group();
  coreSlot.add(SetPieces.create(kind).group);
  root.add(coreSlot);

  if (kind === 'grand_statue') {
    maybeSwapCoreModel(coreSlot, 'elf_statue', CENTREPIECE_RADIUS.grand_statue * 2);
  }

  const ambientOrb = glowOrb(
    kind === 'sarcophagus' ? 0x5eead4 : 0xfbbf24,
    0.22,
    0.35
  );
  ambientOrb.position.set(0, 2.2, 0);
  root.add(ambientOrb);

  return {
    group: root,
    update(elapsed: number) {
      ambientOrb.scale.setScalar(0.9 + Math.sin(elapsed * 2.4) * 0.14);
    },
  };
}

/**
 * Weald `glowcap_brush` feature prop with animated bioluminescent spore motes.
 */
function buildWealdGlowcapBrushProp(): DeckDioramaInstance {
  const root = new THREE.Group();
  const brush = SetPieces.create('glowcap_brush').group;
  root.add(brush);

  const spores: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const spore = glowOrb(0x5eead4, 0.11, 0.55);
    spore.position.set(Math.cos(a) * 1.8, 1.35 + (i % 2) * 0.35, Math.sin(a) * 1.8);
    spore.userData.baseY = spore.position.y;
    spore.userData.phase = i * 1.6;
    root.add(spore);
    spores.push(spore);
  }

  return {
    group: root,
    update(elapsed: number) {
      for (const s of spores) {
        const ph = s.userData.phase as number;
        s.position.y = (s.userData.baseY as number) + Math.sin(elapsed * 1.6 + ph) * 0.25;
      }
    },
  };
}

/**
 * Weald `colonnade` feature prop: mossy carved twin marble pillars bridged by a weathered lintel
 * and creeping emerald foliage, flush at y = 0.
 */
function buildWealdColonnadeProp(): DeckDioramaInstance {
  const root = new THREE.Group();
  const stoneParts: THREE.BufferGeometry[] = [];
  const leafParts: THREE.BufferGeometry[] = [];
  const sp = stonePainter(840, 1.0);

  // Base plinth flush at y = 0
  stoneParts.push(stoneBlock(2.8, 0.32, 1.3, 0, 0, 0, 0, 841));
  // Twin fluted-style columns
  for (const cx of [-0.9, 0.9] as const) {
    const col = new THREE.CylinderGeometry(0.32, 0.38, 2.55, 10, 4);
    col.translate(cx, 1.58, 0);
    sculpt(col, (v) => {
      const k = 1 + (noise3(v.x * 3, v.y * 2, v.z * 3, 842) - 0.5) * 0.08;
      v.x *= k;
      v.z *= k;
    });
    stoneParts.push(paint(col, sp));
    stoneParts.push(stoneBlock(0.86, 0.24, 0.86, cx, 2.84, 0, 0.04, 843));
  }
  // Carved lintel + broken cornice block
  stoneParts.push(stoneBlock(2.9, 0.42, 0.95, 0, 3.08, 0, 0.02, 845));
  stoneParts.push(stoneBlock(0.75, 0.35, 0.65, 1.45, 0, 0.55, 0.4, 846));

  // Hanging Weald moss / ivy tufts
  leafParts.push(canopyLobe(-0.85, 3.35, 0.25, 0.55, 0.65, 847));
  leafParts.push(canopyLobe(0.55, 3.45, -0.2, 0.62, 0.6, 848));
  leafParts.push(blob(0.45, 1.1, 0.6, 1.0, 0.22, 1.8, 849, 8, 6).translate(-1.35, 0.22, 0.45));
  const paintedFoliage = leafParts.map((g, idx) =>
    paint(g, flatPainter(idx < 2 ? 0x4f8a3c : 0x3b6e34, 850 + idx, 0.24, 0.2))
  );

  root.add(paintedMesh([...stoneParts, ...paintedFoliage]));

  const lanternOrb = glowOrb(0xfbbf24, 0.16, 0.5);
  lanternOrb.position.set(0, 2.68, 0.35);
  root.add(lanternOrb);

  return {
    group: root,
    update(elapsed: number) {
      lanternOrb.scale.setScalar(0.9 + Math.sin(elapsed * 3.1) * 0.15);
    },
  };
}

const WEALD_NON_ACE_CENTREPIECES: Readonly<Record<string, { piece: SetPieceName; orbHex: number; orbY: number }>> = {
  emerald_weald_02: { piece: 'weald_boiler_chimney', orbHex: 0xfb923c, orbY: 3.2 },
  emerald_weald_03: { piece: 'weald_apothecary_kiosk', orbHex: 0x34d399, orbY: 2.6 },
  emerald_weald_05: { piece: 'weald_weathervane_rotary', orbHex: 0x6ee7b7, orbY: 4.35 },
  emerald_weald_06: { piece: 'weald_toll_crossing', orbHex: 0xfbbf24, orbY: 2.3 },
  emerald_weald_07: { piece: 'weald_cellar_vault', orbHex: 0xfacc15, orbY: 3.05 },
};

function buildWealdShowcaseCentrepiece(
  pieceName: SetPieceName,
  orbHex: number,
  orbY: number,
  context?: DeckDioramaBuildContext
): DeckDioramaInstance {
  const root = new THREE.Group();
  root.name = `centrepiece_${pieceName}`;

  const piece = SetPieces.create(pieceName, 'emerald_weald');
  root.add(piece.group);

  // Subtle twin-copy dressing variation (`_b` copy gets a slightly shifted angle & extra moss lantern)
  const isTwinB = Boolean(context?.tile?.cardId?.endsWith('_b'));
  if (isTwinB) {
    piece.group.rotation.y += 0.36;
  }

  const ambientOrb = glowOrb(orbHex, 0.24, 0.4);
  ambientOrb.position.set(isTwinB ? 0.25 : 0, orbY, isTwinB ? -0.2 : 0);
  root.add(ambientOrb);

  return {
    group: root,
    update(elapsed: number) {
      ambientOrb.scale.setScalar(0.9 + Math.sin(elapsed * 2.8) * 0.14);
      if (piece.glow) {
        piece.glow.scale.setScalar(0.97 + Math.sin(elapsed * 3.6) * 0.04);
      }
    },
  };
}

function isSlipstreamContext(context?: DeckDioramaBuildContext): boolean {
  const tile = context?.tile;
  if (!tile) return false;
  return (
    tile.lateGameDynamic === 'slipstream_conduit' ||
    tile.cardId?.startsWith('emerald_weald_11') ||
    tile.name?.includes('Slipstream')
  );
}

export const emeraldWealdDioramaFactory: DeckDioramaFactory = {
  deckId: 'emerald_weald',
  theme: EMERALD_WEALD_PROP_THEME,
  supportedKinds: SUPPORTED_KINDS,
  canBuild(kind: CentrepieceKind): boolean {
    return SUPPORTED_KINDS.includes(kind);
  },
  createCentrepiece(
    kind: CentrepieceKind,
    context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    const baseCardId = context?.tile?.cardId?.replace(/_[a-d]$/, '') ?? '';
    const showcase = baseCardId ? WEALD_NON_ACE_CENTREPIECES[baseCardId] : undefined;
    if (showcase && context?.tile?.tier !== 'landmark') {
      return buildWealdShowcaseCentrepiece(showcase.piece, showcase.orbHex, showcase.orbY, context);
    }

    switch (kind) {
      case 'rift_crown':
        return buildBossBaneObeliskDiorama();
      case 'moonwell':
        return buildAbyssalWardstoneDiorama();
      case 'grand_statue':
        return isSlipstreamContext(context)
          ? buildSlipstreamConduitDiorama()
          : buildStandardWealdCentrepiece('grand_statue');
      case 'iron_barrow':
        return buildWarForgeCrucibleDiorama();
      case 'hollow_oak':
        return buildWealdHollowOakDiorama();
      case 'sarcophagus':
        return buildStandardWealdCentrepiece('sarcophagus');
      case 'toll_booth':
        return buildStandardWealdCentrepiece('toll_booth');
      default:
        return null;
    }
  },
  createFeatureProp(
    kind: TileFeatureKind,
    _context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    switch (kind) {
      case 'glowcap_brush':
        return buildWealdGlowcapBrushProp();
      case 'colonnade':
        return buildWealdColonnadeProp();
      case 'tippable_brazier': {
        const piece = SetPieces.create('brazier');
        return {
          group: piece.group,
          update(elapsed: number) {
            if (piece.glow) piece.glow.scale.y = 0.92 + Math.sin(elapsed * 8.5) * 0.12;
          },
        };
      }
      case 'alchemy_vat': {
        const piece = SetPieces.create('alchemy_vat');
        return {
          group: piece.group,
          update(elapsed: number) {
            if (piece.glow) piece.glow.scale.setScalar(0.96 + Math.sin(elapsed * 3.8) * 0.06);
          },
        };
      }
      case 'breakable_stall': {
        const piece = SetPieces.create('market_stall');
        return { group: piece.group };
      }
      case 'toppling_statue': {
        const piece = SetPieces.create('statue');
        return { group: piece.group };
      }
      default:
        return null;
    }
  },
};
