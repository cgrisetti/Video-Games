import * as THREE from 'three';
import type { TileFeatureKind } from '../../../../shared/protocol';
import type { CentrepieceKind } from '../../../../shared/tileFeatures';
import {
  C,
  type Painter,
  WorldProps,
  blob,
  fbm3,
  fuse,
  noise3,
  paint,
  rnd,
  sculpt,
  smooth,
  stoneBlock,
  stonePainter,
} from '../WorldProps';
import type {
  DeckDioramaBuildContext,
  DeckDioramaFactory,
  DeckDioramaInstance,
  DeckPropTheme,
} from './types';

export const SUNKEN_EMPIRE_PROP_THEME: DeckPropTheme = {
  deckId: 'sunken_empire',
  primaryColor: 0x2dd4bf,
  secondaryColor: 0x134e4a,
  accentColor: 0xfacc15,
  emissiveColor: 0x5eead4,
  stoneTint: 0x8ea39d,
  woodTint: 0x5b4a36,
  foliageTint: 0x2f7d6e,
  metalTint: 0xd9a441,
};

const SUPPORTED_KINDS: readonly CentrepieceKind[] = [
  'gilt_exchequer',
  'harbor_breakwater',
  'lighthouse_of_the_lost',
  'seawall_obelisk',
  'hollow_oak',
  'grand_statue',
  'toll_booth',
  'sarcophagus',
  'rift_crown',
];

// ---- Sunken Empire Teal-and-Gilt PBR Palette & Shared Materials ----
const MARBLE_IVORY = 0xd6d2c4;
const MARBLE_TEAL = 0x4b7f78;
const SEA_SLATE = 0x2d4f4e;
const BRASS_GILT = 0xeab308;
const BRONZE_AGED = 0x926e37;
const VERDIGRIS = 0x3b9b88;
const CORAL_WARM = 0xd96b52;
const BARNACLE_CREAM = 0xdad4be;
const WOOD_MAHOGANY = 0x5b3725;
const TEAL_DEEP = 0x0f766e;
const TEAL_BRIGHT = 0x5eead4;
const EMERALD_LIGHT = 0x34d399;
const FOAM_WHITE = 0xcffafe;

let cachedGildedMat: THREE.MeshStandardMaterial | null = null;
let cachedBeamMat: THREE.MeshBasicMaterial | null = null;

function getGildedMaterial(): THREE.MeshStandardMaterial {
  if (!cachedGildedMat) {
    const base = WorldProps.getPaintedMaterial();
    cachedGildedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: base.map,
      normalMap: base.normalMap,
      roughness: 0.36,
      metalness: 0.68,
    });
    cachedGildedMat.envMapIntensity = 0.75;
    cachedGildedMat.userData.sharedMaterial = true;
  }
  return cachedGildedMat;
}

function getBeamMaterial(): THREE.MeshBasicMaterial {
  if (!cachedBeamMat) {
    cachedBeamMat = new THREE.MeshBasicMaterial({
      color: EMERALD_LIGHT,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    cachedBeamMat.userData.sharedMaterial = true;
  }
  return cachedBeamMat;
}

// ---- Painterly Vertex-Color Helpers ----
function sunkenFlat(hex: number, seed = 1, vary = 0.2, groundShade = 0.35): Painter {
  const base = C(hex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.2 + seed, y * 2.2, z * 2.2, seed);
    out.copy(base).multiplyScalar(1 - vary / 2 + n * vary);
    out.multiplyScalar(0.8 + smooth(-0.3, 0.9, ny) * 0.26);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(0, 0.65, y)));
  };
}

function sunkenMarble(seed = 11): Painter {
  const ivory = C(MARBLE_IVORY);
  const vein = C(MARBLE_TEAL);
  const moss = C(0x28665d);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.9 + seed, y * 1.9, z * 1.9, seed);
    const streak = smooth(0.52, 0.64, Math.abs(Math.sin(x * 2.3 + y * 1.6 + n * 4.0)));
    out.copy(ivory).lerp(vein, streak * 0.45);
    out.lerp(moss, smooth(0.65, 0.0, y) * 0.55);
    out.multiplyScalar(0.76 + smooth(-0.3, 0.9, ny) * 0.3);
  };
}

function gildedMetal(hex = BRASS_GILT, seed = 21): Painter {
  const gold = C(hex);
  const dark = C(BRONZE_AGED);
  const patina = C(VERDIGRIS);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.5 + seed, y * 2.5, z * 2.5, seed);
    out.copy(dark).lerp(gold, 0.45 + smooth(-0.2, 0.8, ny) * 0.55);
    out.lerp(patina, smooth(0.58, 0.75, n) * 0.38);
  };
}

function glowGradient(lowHex: number, highHex: number, y0: number, y1: number): Painter {
  const lo = C(lowHex);
  const hi = C(highHex);
  return (_x, y, _z, _nx, _ny, _nz, out) => {
    out.copy(lo).lerp(hi, smooth(y0, y1, y));
  };
}

// ---- Geometry Builders (flush at y = 0) ----
function pBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  painter: Painter,
  ry = 0,
  rz = 0,
  rx = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, painter, false);
}

function pCyl(
  rTop: number,
  rBot: number,
  h: number,
  x: number,
  y: number,
  z: number,
  painter: Painter,
  seg = 12,
  rx = 0,
  rz = 0,
  ry = 0
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, painter);
}

function pCone(
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
  painter: Painter,
  seg = 8,
  rx = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, painter);
}

function pRing(
  r: number,
  tube: number,
  x: number,
  y: number,
  z: number,
  painter: Painter,
  upright = false,
  arc = Math.PI * 2
): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 6, 18, arc);
  if (!upright) g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, painter);
}

function makePaintedMesh(parts: THREE.BufferGeometry[], castShadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getPaintedMaterial());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function makeGildedMesh(parts: THREE.BufferGeometry[], castShadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), getGildedMaterial());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function makeGlowMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getGlowMaterial());
  mesh.castShadow = false;
  return mesh;
}

function buildFlutedColumn(
  x: number,
  yBase: number,
  z: number,
  height: number,
  radius: number,
  seed: number,
  marble: Painter,
  gilt: Painter,
  paintedOut: THREE.BufferGeometry[],
  gildedOut: THREE.BufferGeometry[]
): void {
  paintedOut.push(pBox(radius * 2.5, 0.22, radius * 2.5, x, yBase + 0.11, z, marble, 0, 0, 0));
  const shaft = new THREE.CylinderGeometry(radius * 0.88, radius, height, 12, 4);
  shaft.translate(0, yBase + 0.22 + height / 2, 0);
  sculpt(shaft, (v) => {
    const rad = Math.hypot(v.x, v.z);
    if (rad > 0.01) {
      const ang = Math.atan2(v.z, v.x);
      const chip = noise3(v.x * 3, v.y * 3, v.z * 3, seed) > 0.82 ? 0.05 : 0;
      const flute = 1 - 0.08 * (0.5 + 0.5 * Math.cos(ang * 8)) - chip;
      v.x *= flute;
      v.z *= flute;
    }
  });
  shaft.translate(x, 0, z);
  paintedOut.push(paint(shaft, marble));
  gildedOut.push(pCyl(radius * 1.35, radius * 0.92, 0.24, x, yBase + 0.22 + height + 0.12, z, gilt, 10));
}

// ============================================================================
// 1. ACE DIORAMA: GILT EXCHEQUER
// Flooded gilded domed counting-house with brass balance scales & coin coffers
// ============================================================================
function buildGiltExchequer(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(101);
  const gilt = gildedMetal(BRASS_GILT, 102);
  const wood = sunkenFlat(WOOD_MAHOGANY, 103, 0.2, 0.3);

  // Octagonal sunken plinth flush at y = 0 + shallow tidewater ring
  painted.push(pCyl(2.25, 2.42, 0.28, 0, 0.14, 0, marble, 8));
  painted.push(pCyl(1.9, 1.98, 0.18, 0, 0.37, 0, marble, 8));
  glow.push(pRing(2.38, 0.08, 0, 0.08, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0, 0.16)));

  // 6 fluted pillars supporting the counting-house entablature & gilded dome
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    buildFlutedColumn(
      Math.cos(a) * 1.48,
      0.46,
      Math.sin(a) * 1.48,
      1.65,
      0.19,
      110 + i,
      marble,
      gilt,
      painted,
      gilded
    );
  }

  // Entablature ring + ribbed gilded counting-house dome
  painted.push(pCyl(1.78, 1.72, 0.28, 0, 2.58, 0, marble, 12));
  gilded.push(pRing(1.76, 0.07, 0, 2.72, 0, gilt));

  const dome = new THREE.SphereGeometry(1.48, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.82, 1);
  dome.translate(0, 2.74, 0);
  gilded.push(paint(dome, gilt));
  gilded.push(pCyl(0.16, 0.26, 0.32, 0, 4.02, 0, gilt, 8));
  gilded.push(pCone(0.14, 0.55, 0, 4.44, 0, gilt, 6));

  // Overflowing coin coffers flanking the front steps
  const coffers: [number, number, number][] = [
    [-1.18, 0.92, 0.35],
    [1.18, 0.92, -0.35],
  ];
  for (let i = 0; i < coffers.length; i++) {
    const [cx, cz, rot] = coffers[i];
    painted.push(pBox(0.76, 0.42, 0.52, cx, 0.55, cz, wood, rot));
    gilded.push(pBox(0.8, 0.08, 0.56, cx, 0.74, cz, gilt, rot));
    // Open tilted lid + mound of gleaming gold coins
    painted.push(pBox(0.76, 0.14, 0.52, cx, 0.88, cz - 0.14, wood, rot, 0, -0.55));
    const coins = blob(0.28, 1.25, 0.65, 0.9, 0.22, 2.4, 120 + i, 8, 6);
    coins.translate(cx, 0.82, cz + 0.04);
    gilded.push(paint(coins, gilt));
  }

  // Central pedestal for the animated brass balance scales
  gilded.push(pCyl(0.22, 0.32, 0.45, 0, 0.68, 0, gilt, 8));
  gilded.push(pCyl(0.08, 0.11, 1.45, 0, 1.55, 0, gilt, 8));
  glow.push(pCyl(0.55, 0.62, 0.06, 0, 0.48, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.44, 0.52), 12));

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  group.add(makeGlowMesh(glow));

  // Animated brass balance scales pivot
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 2.18, 0);
  const beamMesh = makeGildedMesh([
    pBox(1.75, 0.08, 0.08, 0, 0, 0, gilt),
    pCone(0.11, 0.22, 0, 0.14, 0, gilt, 6),
  ]);
  beamPivot.add(beamMesh);

  const makePan = (x: number): THREE.Group => {
    const pan = new THREE.Group();
    pan.position.set(x, 0, 0);
    pan.add(
      makeGildedMesh([
        pCyl(0.02, 0.02, 0.68, 0, -0.34, 0, gilt, 6),
        pCyl(0.32, 0.16, 0.12, 0, -0.72, 0, gilt, 10),
      ])
    );
    const coinPile = makeGildedMesh([
      paint(blob(0.16, 1.1, 0.65, 1.1, 0.18, 2.0, 130, 7, 5).translate(0, -0.62, 0), gilt),
    ]);
    pan.add(coinPile);
    return pan;
  };
  const leftPan = makePan(-0.82);
  const rightPan = makePan(0.82);
  beamPivot.add(leftPan, rightPan);
  group.add(beamPivot);

  return {
    group,
    update(elapsed: number) {
      const tilt = Math.sin(elapsed * 1.4) * 0.16;
      beamPivot.rotation.z = tilt;
      // Keep hanging pans vertical relative to world
      leftPan.rotation.z = -tilt;
      rightPan.rotation.z = -tilt;
    },
  };
}

// ============================================================================
// 2. ACE DIORAMA: HARBOR BREAKWATER
// Barnacle-crusted imperial sea-wall bastion with bronze prow & foam ring
// ============================================================================
function buildHarborBreakwater(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = stonePainter(201, 0.75);
  const slate = sunkenFlat(SEA_SLATE, 202, 0.22, 0.35);
  const barnacle = sunkenFlat(BARNACLE_CREAM, 203, 0.18, 0.1);
  const bronze = gildedMetal(BRONZE_AGED, 204);
  const gilt = gildedMetal(BRASS_GILT, 205);

  // Heavy sea-wall foundation flush at y = 0
  painted.push(pCyl(2.38, 2.55, 0.42, 0, 0.21, 0, slate, 10));
  painted.push(stoneBlock(3.2, 1.35, 1.75, 0, 0.42, -0.35, 0, 206));

  // Crenellated imperial battlements
  for (let i = 0; i < 4; i++) {
    const bx = -1.2 + i * 0.8;
    painted.push(stoneBlock(0.54, 0.46, 0.56, bx, 1.77, -0.82, 0.04 * (i % 2 ? 1 : -1), 210 + i));
  }
  painted.push(pBox(0.95, 0.35, 0.08, 0, 1.25, -1.25, gilt));

  // Flanking mooring bollards & barnacle clusters
  for (const [bx, bz] of [[-1.72, 0.65], [1.72, 0.65], [-1.55, -0.95], [1.55, -0.95]] as [number, number][]) {
    gilded.push(pCyl(0.18, 0.22, 0.62, bx, 0.72, bz, bronze, 8));
    gilded.push(pCyl(0.24, 0.24, 0.1, bx, 1.02, bz, gilt, 8));
  }

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const d = 1.95 + rnd(220, i) * 0.35;
    const h = 0.22 + rnd(221, i) * 0.24;
    painted.push(pCone(0.16, h, Math.cos(a) * d, 0.42 + h * 0.35, Math.sin(a) * d, barnacle, 6, 0.2 * Math.sin(a), -0.2 * Math.cos(a)));
  }

  // Sculpted bronze wave-breaker trireme prow jutting toward +Z
  const prow = new THREE.ConeGeometry(0.85, 2.25, 6);
  prow.scale(0.65, 1, 1.25);
  prow.rotateX(Math.PI / 2 - 0.18);
  prow.translate(0, 1.36, 1.25);
  gilded.push(paint(prow, bronze));
  gilded.push(pBox(0.16, 0.75, 1.55, 0, 1.48, 1.15, gilt, 0, 0, -0.18));
  gilded.push(pCone(0.2, 0.55, 0, 1.78, 2.15, gilt, 6, Math.PI / 2 - 0.25));

  // Glowing sea-ward crest mounted on the prow
  glow.push(pBox(0.5, 0.5, 0.12, 0, 1.38, 0.55, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 1.1, 1.65), 0, Math.PI / 4));
  // Subtle stone relief blocks
  painted.push(stoneBlock(0.95, 0.55, 0.95, -1.25, 0.42, 0.55, 0.4, 230));
  painted.push(stoneBlock(0.95, 0.55, 0.95, 1.25, 0.42, 0.55, -0.4, 231));
  void stone;

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  group.add(makeGlowMesh(glow));

  // Animated tidewater foam ring at base (flush at y >= 0)
  const foamGroup = new THREE.Group();
  const foamRingParts: THREE.BufferGeometry[] = [
    pRing(2.42, 0.14, 0, 0.14, 0, glowGradient(TEAL_DEEP, FOAM_WHITE, 0.0, 0.28)),
    pRing(2.15, 0.07, 0, 0.18, 0, glowGradient(TEAL_BRIGHT, FOAM_WHITE, 0.08, 0.26)),
  ];
  foamGroup.add(makeGlowMesh(foamRingParts));
  group.add(foamGroup);

  return {
    group,
    update(elapsed: number) {
      foamGroup.rotation.y = elapsed * 0.45;
      foamGroup.position.y = 0.04 + Math.sin(elapsed * 2.1) * 0.04;
      const s = 1 + Math.sin(elapsed * 2.1) * 0.035;
      foamGroup.scale.set(s, 1, s);
    },
  };
}

// ============================================================================
// 3. ACE DIORAMA: LIGHTHOUSE OF THE LOST
// Leaning coral-draped marble lighthouse with rotating emerald beam & prism
// ============================================================================
function buildLighthouseOfTheLost(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(301);
  const gilt = gildedMetal(BRASS_GILT, 302);
  const verdigris = sunkenFlat(VERDIGRIS, 303, 0.2, 0.2);
  const coral = sunkenFlat(CORAL_WARM, 304, 0.25, 0.2);
  const tealBand = sunkenFlat(MARBLE_TEAL, 305, 0.18, 0.2);

  // Reef-rock & stepped marble plinth flush at y = 0
  const reef = blob(2.1, 1.15, 0.32, 1.1, 0.24, 1.8, 306, 12, 6);
  sculpt(reef, (v) => {
    if (v.y < 0) v.y = 0;
  });
  painted.push(paint(reef, sunkenFlat(SEA_SLATE, 307, 0.25, 0.3)));
  painted.push(pCyl(1.45, 1.65, 0.36, 0, 0.38, 0, marble, 10));

  // Leaning tower pivot (subtle romantic seaward lean)
  const towerTilt = 0.085;
  const towerGroup = new THREE.Group();
  towerGroup.position.set(0, 0.45, 0);
  towerGroup.rotation.z = towerTilt;

  const tPainted: THREE.BufferGeometry[] = [];
  const tGilded: THREE.BufferGeometry[] = [];

  // Tapered marble lighthouse shaft with teal masonry bands
  tPainted.push(pCyl(0.95, 1.28, 1.2, 0, 0.6, 0, marble, 12));
  tPainted.push(pCyl(0.84, 0.96, 0.45, 0, 1.42, 0, tealBand, 12));
  tPainted.push(pCyl(0.72, 0.85, 1.15, 0, 2.22, 0, marble, 12));
  // Small arched door at tower base
  tPainted.push(pBox(0.55, 0.82, 0.25, 0, 0.44, 1.18, sunkenFlat(WOOD_MAHOGANY, 308, 0.15, 0.2)));
  tGilded.push(pRing(0.32, 0.05, 0, 0.82, 1.22, gilt, true, Math.PI));

  // Branching coral clusters draping up the lower shaft
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const h = 0.6 + rnd(310, i) * 0.8;
    const cx = Math.cos(a) * 1.12;
    const cz = Math.sin(a) * 1.12;
    tPainted.push(pCyl(0.07, 0.13, h, cx, 0.35 + h * 0.4, cz, coral, 6, Math.sin(a) * 0.35, -Math.cos(a) * 0.35));
    const frond = blob(0.24, 1.2, 0.7, 1.1, 0.26, 2.0, 320 + i, 7, 5);
    frond.translate(cx * 1.1, 0.35 + h * 0.8, cz * 1.1);
    tPainted.push(paint(frond, coral));
  }

  // Gallery balcony, brass rail posts, and verdigris lantern cupola
  tPainted.push(pCyl(1.12, 0.78, 0.28, 0, 2.94, 0, marble, 12));
  tGilded.push(pRing(1.06, 0.045, 0, 3.35, 0, gilt));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tGilded.push(pCyl(0.035, 0.04, 0.85, Math.cos(a) * 0.88, 3.48, Math.sin(a) * 0.88, gilt, 6));
  }
  tPainted.push(pCone(1.02, 0.82, 0, 4.28, 0, verdigris, 10));
  tGilded.push(pCone(0.14, 0.42, 0, 4.84, 0, gilt, 6));

  towerGroup.add(makePaintedMesh(tPainted));
  towerGroup.add(makeGildedMesh(tGilded));

  // Animated crystal prism & rotating emerald lantern beam inside gallery
  const prismGeo = new THREE.OctahedronGeometry(0.42, 0);
  prismGeo.scale(0.8, 1.35, 0.8);
  const prismMesh = new THREE.Mesh(
    paint(prismGeo, glowGradient(TEAL_DEEP, EMERALD_LIGHT, -0.5, 0.5), false),
    WorldProps.getGlowMaterial()
  );
  prismMesh.position.set(0, 3.48, 0);
  towerGroup.add(prismMesh);

  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 3.48, 0);
  const beamA = new THREE.ConeGeometry(1.15, 6.4, 10, 1, true);
  beamA.rotateX(Math.PI / 2);
  beamA.translate(0, -0.15, 3.5);
  const beamB = new THREE.ConeGeometry(1.15, 6.4, 10, 1, true);
  beamB.rotateX(-Math.PI / 2);
  beamB.translate(0, -0.15, -3.5);
  beamPivot.add(new THREE.Mesh(beamA, getBeamMaterial()));
  beamPivot.add(new THREE.Mesh(beamB, getBeamMaterial()));
  towerGroup.add(beamPivot);

  group.add(makePaintedMesh(painted));
  if (gilded.length > 0) group.add(makeGildedMesh(gilded));
  if (glow.length > 0) group.add(makeGlowMesh(glow));
  group.add(towerGroup);

  return {
    group,
    update(elapsed: number) {
      beamPivot.rotation.y = elapsed * 1.15;
      prismMesh.rotation.y = -elapsed * 1.8;
      prismMesh.position.y = 3.48 + Math.sin(elapsed * 2.6) * 0.08;
    },
  };
}

// ============================================================================
// 4. ACE DIORAMA: SEAWALL OBELISK
// Tall gilded turquoise obelisk in sunken mosaic basin with floating ward-rings
// ============================================================================
function buildSeawallObelisk(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(401);
  const gilt = gildedMetal(BRASS_GILT, 402);
  const turqStone = sunkenFlat(MARBLE_TEAL, 403, 0.24, 0.2);

  // Sunken octagonal mosaic basin flush at y = 0
  painted.push(pCyl(2.25, 2.38, 0.26, 0, 0.13, 0, marble, 8));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    painted.push(pBox(1.45, 0.34, 0.32, Math.cos(a) * 2.02, 0.36, Math.sin(a) * 2.02, marble, -a + Math.PI / 2));
  }
  // Shimmering basin pool
  glow.push(pCyl(1.88, 1.88, 0.06, 0, 0.27, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.22, 0.32), 16));

  // Pedestal + tall 4-sided turquoise obelisk with gilded pyramidion
  painted.push(pBox(1.45, 0.42, 1.45, 0, 0.44, 0, marble, Math.PI / 4));
  gilded.push(pBox(1.52, 0.1, 1.52, 0, 0.68, 0, gilt, Math.PI / 4));

  const shaft = new THREE.CylinderGeometry(0.32, 0.62, 3.35, 4, 4);
  shaft.rotateY(Math.PI / 4);
  shaft.translate(0, 2.38, 0);
  painted.push(paint(shaft, turqStone, false));

  const cap = new THREE.ConeGeometry(0.45, 0.72, 4);
  cap.rotateY(Math.PI / 4);
  cap.translate(0, 4.41, 0);
  gilded.push(paint(cap, gilt, false));

  // Glowing teal carved ward runes up each obelisk face
  for (let i = 0; i < 4; i++) {
    const ry = 1.2 + i * 0.62;
    const inset = 0.4 - i * 0.055;
    glow.push(pBox(0.22, 0.12, 0.05, 0, ry, inset, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 1.0, 3.6)));
    glow.push(pBox(0.22, 0.12, 0.05, 0, ry, -inset, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 1.0, 3.6)));
    glow.push(pBox(0.05, 0.12, 0.22, inset, ry, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 1.0, 3.6)));
    glow.push(pBox(0.05, 0.12, 0.22, -inset, ry, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 1.0, 3.6)));
  }

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  group.add(makeGlowMesh(glow));

  // Floating animated teal ward-rings & orbiting ward-crystals
  const wardRingA = new THREE.Group();
  wardRingA.position.set(0, 2.55, 0);
  wardRingA.add(makeGildedMesh([pRing(1.05, 0.045, 0, 0, 0, gilt)]));
  wardRingA.add(makeGlowMesh([pRing(0.98, 0.04, 0, 0, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, -0.1, 0.1))]));

  const wardRingB = new THREE.Group();
  wardRingB.position.set(0, 3.35, 0);
  wardRingB.add(makeGildedMesh([pRing(0.76, 0.04, 0, 0, 0, gilt)]));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const shard = new THREE.OctahedronGeometry(0.14, 0);
    shard.scale(0.7, 1.4, 0.7);
    shard.translate(Math.cos(a) * 0.92, 0, Math.sin(a) * 0.92);
    wardRingB.add(makeGlowMesh([paint(shard, glowGradient(TEAL_DEEP, TEAL_BRIGHT, -0.2, 0.2), false)]));
  }
  group.add(wardRingA, wardRingB);

  return {
    group,
    update(elapsed: number) {
      wardRingA.rotation.y = elapsed * 0.85;
      wardRingA.rotation.x = Math.sin(elapsed * 1.1) * 0.18;
      wardRingA.position.y = 2.55 + Math.sin(elapsed * 1.8) * 0.1;

      wardRingB.rotation.y = -elapsed * 1.25;
      wardRingB.rotation.z = Math.cos(elapsed * 1.3) * 0.22;
      wardRingB.position.y = 3.35 + Math.cos(elapsed * 2.0) * 0.12;
    },
  };
}

// ============================================================================
// FEATURE PROPS: colonnade & tidal_sluice
// ============================================================================
function buildColonnadeFeatureProp(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(501);
  const gilt = gildedMetal(BRASS_GILT, 502);

  // Twin-pillar marble colonnade arch flush at y = 0
  painted.push(pBox(3.15, 0.28, 1.35, 0, 0.14, 0, marble));
  buildFlutedColumn(-1.05, 0.28, 0, 2.35, 0.28, 503, marble, gilt, painted, gilded);
  buildFlutedColumn(1.05, 0.28, 0, 2.35, 0.28, 504, marble, gilt, painted, gilded);

  // Entablature architrave & gilded pediment trim spanning the twin pillars
  painted.push(pBox(3.1, 0.42, 0.95, 0, 3.12, 0, marble));
  gilded.push(pBox(3.18, 0.1, 1.02, 0, 3.36, 0, gilt));
  painted.push(pBox(1.5, 0.35, 0.8, -0.58, 3.55, 0, marble, 0, 0.25));
  painted.push(pBox(1.5, 0.35, 0.8, 0.58, 3.55, 0, marble, 0, -0.25));

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  return { group };
}

function buildTidalSluiceFeatureProp(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = stonePainter(601, 0.7);
  const bronze = gildedMetal(BRONZE_AGED, 602);
  const gilt = gildedMetal(BRASS_GILT, 603);

  // Stone sluice channel base + twin bronze gate piers flush at y = 0
  painted.push(pBox(2.5, 0.22, 1.8, 0, 0.11, 0, stone));
  painted.push(pBox(0.48, 1.95, 0.72, -0.98, 1.08, 0, stone));
  painted.push(pBox(0.48, 1.95, 0.72, 0.98, 1.08, 0, stone));
  gilded.push(pBox(2.4, 0.26, 0.46, 0, 2.15, 0, bronze));

  // Raised ribbed bronze sea-gate shutter
  gilded.push(pBox(1.56, 1.25, 0.14, 0, 0.92, 0, bronze));
  gilded.push(pBox(1.58, 0.1, 0.18, 0, 1.48, 0, gilt));

  // Glowing brine surge channel under the gate
  glow.push(pBox(1.52, 0.08, 1.95, 0, 0.24, 0, glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.18, 0.3)));

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  group.add(makeGlowMesh(glow));

  // Animated spoked bronze sluice wheel atop the crossbeam
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 2.55, 0.26);
  const wheelParts: THREE.BufferGeometry[] = [
    pRing(0.46, 0.06, 0, 0, 0, gilt, true),
    pCyl(0.08, 0.08, 0.18, 0, 0, 0, bronze, 8, Math.PI / 2),
  ];
  for (let i = 0; i < 4; i++) {
    wheelParts.push(pBox(0.88, 0.06, 0.05, 0, 0, 0, gilt, 0, (i * Math.PI) / 4));
  }
  wheelGroup.add(makeGildedMesh(wheelParts));
  group.add(wheelGroup);

  return {
    group,
    update(elapsed: number) {
      wheelGroup.rotation.z = elapsed * 0.75;
    },
  };
}

// ============================================================================
// NATIVE STANDARD CENTREPIECES: hollow_oak (coral sea-cypress),
// grand_statue (sodden emperor), toll_booth (harbourmaster booth),
// sarcophagus (sea-tomb), rift_crown (coral pearl rift)
// ============================================================================
function buildSunkenCoralSeaCypress(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(901);
  const bark = sunkenFlat(0x3a5a54, 902, 0.24, 0.3);
  const coral = sunkenFlat(CORAL_WARM, 903, 0.24, 0.15);
  const gilt = gildedMetal(BRASS_GILT, 904);
  const seaGlow = glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.5, 2.5);

  // Barnacled marble & reef root plinth flush at y = 0
  painted.push(pCyl(1.95, 2.15, 0.24, 0, 0.12, 0, marble, 10));
  const trunk = new THREE.CylinderGeometry(0.75, 1.15, 2.9, 10, 4);
  sculpt(trunk, (v) => {
    const t = (v.y + 1.45) / 2.9;
    const twist = Math.sin(t * 4.5) * 0.18;
    v.x += twist;
    v.z -= twist * 0.6;
  });
  trunk.translate(0, 1.65, 0);
  painted.push(paint(trunk, bark));

  // Branching coral fronds & canopy shelves
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const frond = blob(0.45, 1.35, 0.55, 1.0, 0.22, 2.0, 905 + i, 8, 6);
    frond.translate(Math.cos(a) * 1.15, 2.6 + (i % 2) * 0.55, Math.sin(a) * 1.15);
    painted.push(paint(frond, coral));
  }
  // Hanging verdigris harbour lantern in the hollow
  gilded.push(pCyl(0.03, 0.03, 0.55, 0.65, 2.15, 0.82, gilt, 6));
  const seaLantern = makeGlowMesh([
    paint(new THREE.OctahedronGeometry(0.19, 0).translate(0.65, 1.82, 0.82), seaGlow),
  ]);

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  group.add(seaLantern);

  return {
    group,
    update(elapsed: number) {
      seaLantern.scale.setScalar(0.92 + Math.sin(elapsed * 3.0) * 0.1);
    },
  };
}

function buildSunkenEmperorStatue(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(911);
  const gilt = gildedMetal(BRASS_GILT, 912);
  const verdigris = sunkenFlat(VERDIGRIS, 913, 0.2, 0.2);
  const seaGlow = glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.5, 4.2);

  // Fluted sunken marble plinth flush at y = 0
  painted.push(pCyl(2.15, 2.38, 0.32, 0, 0.16, 0, marble, 10));
  painted.push(pCyl(1.45, 1.65, 0.72, 0, 0.68, 0, marble, 10));
  gilded.push(pRing(1.5, 0.07, 0, 1.04, 0, gilt));

  // Robed Sodden Emperor statue + gilded crown + bronze trident
  painted.push(pCyl(0.54, 0.76, 1.55, 0, 1.82, 0, verdigris, 10));
  gilded.push(pBox(1.12, 0.85, 0.66, 0, 2.85, 0, gilt));
  painted.push(pCyl(0.32, 0.35, 0.5, 0, 3.52, 0, marble, 8));
  gilded.push(pRing(0.34, 0.06, 0, 3.82, 0, gilt));

  // Tall bronze trident in right hand
  gilded.push(pCyl(0.05, 0.06, 3.25, 0.78, 2.55, 0.32, gilt, 6));
  gilded.push(pBox(0.55, 0.08, 0.08, 0.78, 4.18, 0.32, gilt));
  glow.push(pCone(0.1, 0.45, 0.78, 4.42, 0.32, seaGlow, 5));
  glow.push(pCone(0.08, 0.38, 0.54, 4.38, 0.32, seaGlow, 5));
  glow.push(pCone(0.08, 0.38, 1.02, 4.38, 0.32, seaGlow, 5));

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  const glowObj = makeGlowMesh(glow);
  group.add(glowObj);

  return {
    group,
    update(elapsed: number) {
      glowObj.scale.y = 0.96 + Math.sin(elapsed * 2.8) * 0.04;
    },
  };
}

function buildSunkenHarbourmasterBooth(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(921);
  const gilt = gildedMetal(BRASS_GILT, 922);
  const verdigris = sunkenFlat(VERDIGRIS, 923, 0.2, 0.2);
  const seaGlow = glowGradient(TEAL_DEEP, TEAL_BRIGHT, 1.0, 2.4);

  // Marble dock plinth flush at y = 0
  painted.push(pBox(3.3, 0.28, 2.35, 0, 0.14, 0, marble));
  buildFlutedColumn(-1.12, 0.28, 0.65, 1.85, 0.18, 924, marble, gilt, painted, gilded);
  buildFlutedColumn(1.12, 0.28, 0.65, 1.85, 0.18, 925, marble, gilt, painted, gilded);
  painted.push(pBox(2.55, 1.75, 1.15, 0, 1.15, -0.32, marble));
  painted.push(pBox(2.7, 0.22, 0.62, 0, 1.02, 0.65, verdigris));
  // Verdigris copper dome awning
  painted.push(pBox(3.15, 0.24, 2.15, 0, 2.38, 0.05, verdigris, 0, 0, 0.12));
  gilded.push(pBox(3.2, 0.08, 2.2, 0, 2.52, 0.05, gilt, 0, 0, 0.12));
  // Harbour ledger & glowing sea-lantern
  glow.push(pBox(0.76, 0.48, 0.08, 0, 1.52, 0.32, seaGlow));
  const lantern = makeGlowMesh([
    paint(new THREE.OctahedronGeometry(0.18, 0).translate(1.36, 1.82, 0.78), seaGlow),
  ]);

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  group.add(makeGlowMesh(glow));
  group.add(lantern);

  return {
    group,
    update(elapsed: number) {
      lantern.scale.setScalar(0.94 + Math.sin(elapsed * 3.8) * 0.09);
    },
  };
}

function buildSunkenSeaSarcophagus(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(931);
  const gilt = gildedMetal(BRASS_GILT, 932);
  const seaGlow = glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.4, 2.2);

  painted.push(stoneBlock(4.3, 0.3, 2.8, 0, 0.02, 0, 0, 933));
  painted.push(stoneBlock(3.6, 0.28, 2.1, 0, 0.32, 0, 0.02, 934));
  painted.push(pBox(2.85, 0.88, 1.32, 0, 1.02, 0, marble));
  gilded.push(pBox(2.96, 0.22, 1.4, 0.16, 1.56, 0.22, gilt, 0.15));
  glow.push(pBox(2.2, 0.1, 0.44, -0.08, 1.46, -0.24, seaGlow));

  group.add(makePaintedMesh(painted));
  group.add(makeGildedMesh(gilded));
  const glowObj = makeGlowMesh(glow);
  group.add(glowObj);

  return {
    group,
    update(elapsed: number) {
      glowObj.scale.y = 0.94 + Math.sin(elapsed * 4.2) * 0.08;
    },
  };
}

function buildSunkenRiftCrown(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(941);
  const gilt = gildedMetal(BRASS_GILT, 942);
  const seaGlow = glowGradient(TEAL_DEEP, EMERALD_LIGHT, 0.3, 3.2);

  painted.push(pCyl(2.55, 2.75, 0.28, 0, 0.14, 0, marble, 8));
  gilded.push(pRing(2.58, 0.07, 0, 0.28, 0, gilt));
  const shard = new THREE.OctahedronGeometry(0.42, 0);
  shard.scale(0.65, 3.2, 0.3);
  shard.translate(0, 1.85, 0);
  glow.push(paint(shard, seaGlow));

  const crownPivot = new THREE.Group();
  crownPivot.position.y = 3.8;
  const crownParts: THREE.BufferGeometry[] = [pRing(0.64, 0.08, 0, 0, 0, gilt)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    crownParts.push(pCone(0.11, 0.42, Math.cos(a) * 0.64, 0.24, Math.sin(a) * 0.64, gilt, 5));
  }
  crownPivot.add(makeGildedMesh(crownParts));

  if (painted.length > 0) group.add(makePaintedMesh(painted));
  if (gilded.length > 0) group.add(makeGildedMesh(gilded));
  if (glow.length > 0) group.add(makeGlowMesh(glow));
  group.add(crownPivot);

  return {
    group,
    update(elapsed: number) {
      crownPivot.rotation.y = elapsed * 0.75;
      crownPivot.position.y = 3.8 + Math.sin(elapsed * 2.0) * 0.14;
    },
  };
}

// ---- Non-Ace Showcase Centrepieces (Wave C Placecraft Parity) ----

function buildSunkenCisternSluiceWheel(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_sunken_cistern_wheel';
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(951);
  const gilt = gildedMetal(BRASS_GILT, 952);
  const seaGlow = glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.2, 1.4);

  // Flush sunken marble cistern basin & twin aqueduct piers
  painted.push(stoneBlock(3.3, 0.34, 2.5, 0, 0, 0, 0, 953));
  for (const sx of [-1.05, 1.05]) {
    painted.push(pCyl(0.32, 0.38, 2.15, sx, 1.4, 0, marble, 10));
    gilded.push(pBox(0.76, 0.2, 0.76, sx, 2.52, 0, gilt));
  }
  painted.push(pBox(2.85, 0.32, 0.76, 0, 2.78, 0, marble));
  glow.push(pBox(1.85, 0.14, 1.45, 0, 0.4, 0, seaGlow));

  group.add(makePaintedMesh(painted), makeGildedMesh(gilded), makeGlowMesh(glow));

  // Rotating gilded bronze cistern sluice-wheel
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0, 1.55, 0);
  const wheelParts: THREE.BufferGeometry[] = [
    pRing(0.82, 0.08, 0, 0, 0, gilt, true),
    pBox(1.56, 0.1, 0.1, 0, 0, 0, gilt),
    pBox(0.1, 1.56, 0.1, 0, 0, 0, gilt),
  ];
  wheelPivot.add(makeGildedMesh(wheelParts));
  group.add(wheelPivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      wheelPivot.rotation.z = elapsed * 0.85;
    },
  };
}

function buildSunkenSpiceCanopyKiosk(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_sunken_spice_kiosk';
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(961);
  const gilt = gildedMetal(BRASS_GILT, 962);
  const coral = sunkenFlat(CORAL_WARM, 963, 0.22);
  const lampGlow = glowGradient(0xf59e0b, 0xfef3c7, 2.1, 2.7);

  // Flush marble counter & four gilded stanchions
  painted.push(stoneBlock(3.2, 0.32, 2.35, 0, 0, 0, 0, 964));
  painted.push(pBox(2.45, 0.84, 1.15, 0, 0.74, 0.15, marble));
  gilded.push(pBox(2.6, 0.12, 1.28, 0, 1.2, 0.15, gilt));
  for (const [px, pz] of [
    [-1.15, -0.82],
    [1.15, -0.82],
    [-1.15, 0.82],
    [1.15, 0.82],
  ] as const) {
    gilded.push(pCyl(0.08, 0.1, 2.45, px, 1.54, pz, gilt, 8));
  }
  // Coral-and-gilt scalloped awning roof + brass spice amphorae
  painted.push(pCone(2.05, 0.88, 0, 3.16, 0, coral, 4, 0, 0));
  gilded.push(pCyl(0.16, 0.22, 0.52, -0.68, 1.52, 0.18, gilt, 8));
  gilded.push(pCyl(0.14, 0.2, 0.46, 0.65, 1.49, 0.12, gilt, 8));
  glow.push(pBox(0.28, 0.34, 0.28, 0, 2.42, 0.62, lampGlow));

  group.add(makePaintedMesh(painted), makeGildedMesh(gilded));
  const glowObj = makeGlowMesh(glow);
  group.add(glowObj);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      glowObj.scale.setScalar(0.95 + Math.sin(elapsed * 3.9) * 0.07);
    },
  };
}

function buildSunkenMintSemaphoreRotunda(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_sunken_mint_semaphore';
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(971);
  const gilt = gildedMetal(BRASS_GILT, 972);
  const seaGlow = glowGradient(TEAL_DEEP, EMERALD_LIGHT, 2.8, 4.1);

  // Octagonal marble-and-gilt mint rotunda plinth
  painted.push(pCyl(2.05, 2.25, 0.32, 0, 0.16, 0, marble, 8));
  gilded.push(pRing(2.06, 0.08, 0, 0.32, 0, gilt));
  painted.push(pCyl(0.68, 0.92, 1.25, 0, 0.94, 0, marble, 8));
  gilded.push(pCyl(0.26, 0.38, 2.2, 0, 2.58, 0, gilt, 8));
  gilded.push(pCone(0.42, 0.65, 0, 3.98, 0, gilt, 6));

  group.add(makePaintedMesh(painted), makeGildedMesh(gilded));

  // Rotating heraldic mint semaphore crossbar
  const semPivot = new THREE.Group();
  semPivot.position.set(0, 3.3, 0);
  const semGilt: THREE.BufferGeometry[] = [
    pBox(2.45, 0.14, 0.1, 0, 0, 0, gilt),
    pBox(0.55, 0.38, 0.08, 1.0, 0.16, 0, gilt),
    pBox(0.55, 0.38, 0.08, -1.0, -0.16, 0, gilt),
  ];
  glow.push(pBox(0.32, 0.24, 0.16, 1.0, 0.16, 0, seaGlow));
  glow.push(pBox(0.32, 0.24, 0.16, -1.0, -0.16, 0, seaGlow));
  semPivot.add(makeGildedMesh(semGilt), makeGlowMesh(glow));
  group.add(semPivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      semPivot.rotation.y = elapsed * 0.72;
    },
  };
}

function buildSunkenAqueductTollArch(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_sunken_aqueduct_arch';
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(981);
  const gilt = gildedMetal(BRASS_GILT, 982);
  const seaGlow = glowGradient(TEAL_DEEP, TEAL_BRIGHT, 0.1, 2.8);

  // Flush marble piers spanning a glowing turquoise channel
  painted.push(stoneBlock(3.35, 0.3, 2.1, 0, 0, 0, 0, 983));
  for (const sx of [-1.12, 1.12]) {
    painted.push(pBox(0.72, 2.35, 0.88, sx, 1.46, 0, marble));
    gilded.push(pBox(0.84, 0.18, 0.98, sx, 2.68, 0, gilt));
  }
  painted.push(pBox(3.15, 0.42, 0.92, 0, 2.98, 0, marble));
  gilded.push(pBox(2.2, 0.14, 0.14, 0.45, 2.15, 0.56, gilt, 0, 0.36));
  glow.push(pBox(1.5, 0.12, 1.75, 0, 0.36, 0, seaGlow));
  glow.push(pBox(0.32, 0.36, 0.32, 0, 2.48, 0, seaGlow));

  group.add(makePaintedMesh(painted), makeGildedMesh(gilded));
  const glowObj = makeGlowMesh(glow);
  group.add(glowObj);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      glowObj.scale.setScalar(0.95 + Math.sin(elapsed * 3.6) * 0.06);
    },
  };
}

function buildSunkenBullionTreasury(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_sunken_bullion_treasury';
  const painted: THREE.BufferGeometry[] = [];
  const gilded: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const marble = sunkenMarble(991);
  const gilt = gildedMetal(BRASS_GILT, 992);
  const seaGlow = glowGradient(TEAL_DEEP, EMERALD_LIGHT, 0.4, 2.4);

  // Stepped imperial treasury rotunda dais
  painted.push(pCyl(2.15, 2.35, 0.32, 0, 0.16, 0, marble, 8));
  gilded.push(pRing(2.14, 0.08, 0, 0.32, 0, gilt));
  painted.push(pBox(2.25, 1.32, 1.42, 0, 0.98, -0.1, marble));
  gilded.push(pBox(2.42, 0.22, 1.56, 0, 1.72, -0.1, gilt));
  // Twin flanking marble columns + overflowing bullion coffers
  for (const sx of [-1.25, 1.25]) {
    painted.push(pCyl(0.24, 0.28, 2.35, sx, 1.48, -0.4, marble, 8));
    gilded.push(pCyl(0.32, 0.28, 0.18, sx, 2.7, -0.4, gilt, 8));
  }
  for (const bx of [-0.62, 0, 0.62]) {
    gilded.push(pBox(0.46, 0.3, 0.34, bx, 0.48, 0.95, gilt, bx * 0.2));
  }
  glow.push(pBox(1.55, 0.18, 0.85, 0, 1.92, -0.1, seaGlow));

  group.add(makePaintedMesh(painted), makeGildedMesh(gilded));
  const glowObj = makeGlowMesh(glow);
  group.add(glowObj);

  const crownPivot = new THREE.Group();
  crownPivot.position.set(0, 2.55, -0.1);
  crownPivot.add(makeGildedMesh([pRing(0.54, 0.075, 0, 0, 0, gilt)]));
  group.add(crownPivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      crownPivot.rotation.y = elapsed * 0.8;
      crownPivot.position.y = 2.55 + Math.sin(elapsed * 2.2) * 0.12;
      glowObj.scale.setScalar(0.95 + Math.sin(elapsed * 3.5) * 0.06);
    },
  };
}

const SUNKEN_NON_ACE_CENTREPIECES: Readonly<Record<string, (isTwinB: boolean) => DeckDioramaInstance>> = {
  sunken_empire_02: buildSunkenCisternSluiceWheel,
  sunken_empire_03: buildSunkenSpiceCanopyKiosk,
  sunken_empire_05: buildSunkenMintSemaphoreRotunda,
  sunken_empire_06: buildSunkenAqueductTollArch,
  sunken_empire_07: buildSunkenBullionTreasury,
};

export const sunkenEmpireDioramaFactory: DeckDioramaFactory = {
  deckId: 'sunken_empire',
  theme: SUNKEN_EMPIRE_PROP_THEME,
  supportedKinds: SUPPORTED_KINDS,
  canBuild(kind: CentrepieceKind): boolean {
    return SUPPORTED_KINDS.includes(kind);
  },
  createCentrepiece(
    kind: CentrepieceKind,
    context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    const baseCardId = context?.tile?.cardId?.replace(/_[a-d]$/, '') ?? '';
    const showcase = baseCardId ? SUNKEN_NON_ACE_CENTREPIECES[baseCardId] : undefined;
    if (showcase && context?.tile?.tier !== 'landmark') {
      return showcase(Boolean(context?.tile?.cardId?.endsWith('_b')));
    }

    switch (kind) {
      case 'gilt_exchequer':
        return buildGiltExchequer();
      case 'harbor_breakwater':
        return buildHarborBreakwater();
      case 'lighthouse_of_the_lost':
        return buildLighthouseOfTheLost();
      case 'seawall_obelisk':
        return buildSeawallObelisk();
      case 'hollow_oak':
        return buildSunkenCoralSeaCypress();
      case 'grand_statue':
        return buildSunkenEmperorStatue();
      case 'toll_booth':
        return buildSunkenHarbourmasterBooth();
      case 'sarcophagus':
        return buildSunkenSeaSarcophagus();
      case 'rift_crown':
        return buildSunkenRiftCrown();
      default:
        return null;
    }
  },
  createFeatureProp(
    kind: TileFeatureKind,
    _context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    switch (kind) {
      case 'colonnade':
        return buildColonnadeFeatureProp();
      case 'tidal_sluice':
        return buildTidalSluiceFeatureProp();
      default:
        return null;
    }
  },
};
