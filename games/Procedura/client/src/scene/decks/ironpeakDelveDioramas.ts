import * as THREE from 'three';
import type { TileFeatureKind } from '../../../../shared/protocol';
import type { CentrepieceKind } from '../../../../shared/tileFeatures';
import {
  C,
  Painter,
  WorldProps,
  blob,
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
import type {
  DeckDioramaBuildContext,
  DeckDioramaFactory,
  DeckDioramaInstance,
  DeckPropTheme,
} from './types';

export const IRONPEAK_DELVE_PROP_THEME: DeckPropTheme = {
  deckId: 'ironpeak_delve',
  primaryColor: 0xf97316,
  secondaryColor: 0x3b2a26,
  accentColor: 0xfbbf24,
  emissiveColor: 0xff5a1f,
  stoneTint: 0x3a3236,
  woodTint: 0x4a3121,
  foliageTint: 0x5c4632,
  metalTint: 0x78716c,
};

const SUPPORTED_KINDS: readonly CentrepieceKind[] = [
  'obsidian_cooling_spire',
  'magma_siphon_forge',
  'deep_shaft_lift',
  'runic_ward_pillar',
  'hollow_oak',
  'grand_statue',
  'toll_booth',
  'sarcophagus',
  'rift_crown',
];

// ---- Ironpeak Delve Painterly Palettes -------------------------------------------------------
const BASALT = 0x2b262d;
const BASALT_LIGHT = 0x4b434d;
const OBSIDIAN = 0x17151f;
const OBSIDIAN_EDGE = 0x4a4e69;
const FORGED_IRON = 0x38363c;
const RIVET_STEEL = 0x6e6a73;
const COPPER_PIPE = 0xb46936;
const BRASS = 0xd49b38;
const TIMBER = 0x593a24;
const TIMBER_DARK = 0x332014;
const LEATHER = 0x5a2d1d;

function metalPainter(hex: number, patinaHex: number, seed: number, vary = 0.2): Painter {
  const base = C(hex);
  const pat = C(patinaHex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.5 + seed, y * 2.5, z * 2.5, seed);
    out.copy(base).lerp(pat, smooth(0.4, 0.72, n) * 0.7);
    out.multiplyScalar(1 - vary * 0.5 + n * vary);
    out.multiplyScalar(0.76 + smooth(-0.3, 0.9, ny) * 0.3);
    out.multiplyScalar(0.78 + smooth(0, 0.5, y) * 0.22);
  };
}

function basaltPainter(seed: number, edgeHex = BASALT_LIGHT): Painter {
  const base = C(BASALT);
  const hi = C(edgeHex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.9 + seed, y * 2.1, z * 1.9, seed);
    out.copy(base).lerp(hi, smooth(0.35, 0.8, n) * 0.65 + smooth(0.3, 0.9, ny) * 0.25);
    out.multiplyScalar(0.74 + smooth(0, 0.55, y) * 0.26);
  };
}

function woodPainter(seed: number): Painter {
  const light = C(TIMBER);
  const dark = C(TIMBER_DARK);
  return (x, y, z, _nx, ny, _nz, out) => {
    const grain = noise3(x * 1.4 + seed, y * 6.0, z * 1.4, seed);
    out.copy(dark).lerp(light, 0.35 + grain * 0.65);
    out.multiplyScalar(0.75 + smooth(-0.3, 0.9, ny) * 0.25);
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

// ---- Geometry Helpers -----------------------------------------------------------------------
function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  ry = 0,
  rz = 0,
  rx = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, p, false);
}

function cyl(
  rTop: number,
  rBot: number,
  h: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  seg = 10,
  rx = 0,
  rz = 0,
  ry = 0
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, p);
}

function cone(
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  seg = 6,
  rx = 0,
  rz = 0,
  ry = 0
): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, p, false);
}

function torus(
  r: number,
  tube: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  upright = false,
  radialSeg = 8,
  tubularSeg = 20
): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, radialSeg, tubularSeg);
  if (!upright) g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, p);
}

function emberFlame(x: number, y: number, z: number, r: number, h: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, 7, 4);
  g.translate(0, h / 2, 0);
  sculpt(g, (v) => {
    const t = v.y / h;
    v.x += Math.sin(t * 5 + seed) * r * 0.35 * t;
    v.z += Math.cos(t * 4 + seed * 1.6) * r * 0.3 * t;
  });
  g.translate(x, y, z);
  return paint(g, glowGradient(0xc2410c, 0xfde047, y, y + h * 0.9));
}

function makePaintedMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getPaintedMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeGlowMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getGlowMaterial());
  return mesh;
}

// ============================================================================
// ACE 1: OBSIDIAN COOLING SPIRE
// Jagged obsidian monolith with glowing cyan coolant pipes & rising steam rings
// ============================================================================
function buildObsidianCoolingSpire(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const basalt = basaltPainter(701);
  const obsidian = metalPainter(OBSIDIAN, OBSIDIAN_EDGE, 702, 0.28);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 703, 0.2);
  const brass = metalPainter(BRASS, COPPER_PIPE, 704, 0.16);
  const cryoGlow = glowGradient(0x0284c7, 0x67e8f9, 0.4, 5.5);

  // Flush octagonal stepped basalt foundation (y = 0.0)
  painted.push(cyl(2.45, 2.65, 0.34, 0, 0.17, 0, basalt, 8));
  painted.push(cyl(1.85, 2.05, 0.28, 0, 0.48, 0, iron, 8));

  // Central jagged obsidian monolith + 5 angled flanking obsidian shards
  const mainSpire = cone(1.05, 5.2, 0, 3.1, 0, obsidian, 6, 0.03, -0.02, 0.3);
  painted.push(mainSpire);
  const shardSpecs: [number, number, number, number, number, number][] = [
    [0.95, 0.2, 0.5, 2.7, -0.22, 0.18],
    [-0.9, 0.3, 0.48, 2.9, 0.25, -0.15],
    [0.2, -0.92, 0.46, 2.5, -0.15, -0.24],
    [-0.25, 0.9, 0.44, 2.4, 0.2, 0.22],
    [0.65, -0.68, 0.38, 2.0, -0.18, -0.12],
  ];
  for (let i = 0; i < shardSpecs.length; i++) {
    const [sx, sz, sr, sh, rx, rz] = shardSpecs[i];
    painted.push(cone(sr, sh, sx, 0.55 + sh * 0.45, sz, obsidian, 5, rx, rz, i * 0.7));
  }

  // 4 vertical glowing cyan coolant pipes + brass manifold clamps
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const px = Math.cos(ang) * 1.28;
    const pz = Math.sin(ang) * 1.28;
    painted.push(cyl(0.18, 0.2, 0.3, px, 0.72, pz, brass, 8));
    glow.push(cyl(0.11, 0.11, 2.9, px * 0.88, 2.15, pz * 0.88, cryoGlow, 8));
    // Elbow feed pipe into the spire core
    painted.push(cyl(0.12, 0.12, 0.65, px * 0.6, 3.55, pz * 0.6, iron, 8, Math.sin(ang) * 1.1, -Math.cos(ang) * 1.1));
  }
  painted.push(torus(1.16, 0.1, 0, 1.85, 0, iron));
  painted.push(torus(0.86, 0.09, 0, 3.35, 0, brass));
  glow.push(torus(0.95, 0.06, 0, 2.6, 0, cryoGlow));

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));

  // Orbiting apex cryo-crystal
  const apexGeo = new THREE.OctahedronGeometry(0.36, 0);
  apexGeo.scale(0.8, 1.45, 0.8);
  const apexCrystal = new THREE.Mesh(
    paint(apexGeo, glowGradient(0x06b6d4, 0xcffafe, -0.5, 0.5)),
    WorldProps.getGlowMaterial()
  );
  apexCrystal.position.set(0, 5.95, 0);
  group.add(apexCrystal);

  // Rising animated steam rings (translucent soft cyan-white mist)
  const steamRings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.11, 8, 20), mat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = 2.0 + i * 1.2;
    group.add(ringMesh);
    steamRings.push({ mesh: ringMesh, mat, phase: i / 3 });
  }

  return {
    group,
    update(elapsed: number) {
      apexCrystal.rotation.y = elapsed * 1.6;
      apexCrystal.position.y = 5.95 + Math.sin(elapsed * 2.5) * 0.18;
      for (const s of steamRings) {
        const t = (elapsed * 0.34 + s.phase) % 1;
        s.mesh.position.y = 1.6 + t * 4.0;
        const scale = 0.72 + t * 1.15;
        s.mesh.scale.set(scale, scale, 1);
        s.mat.opacity = Math.sin(t * Math.PI) * 0.42;
      }
    },
  };
}

// ============================================================================
// ACE 2: MAGMA-SIPHON FORGE
// Dwarven furnace tower with molten crucible chains, glowing anvil & animated bellows/sparks
// ============================================================================
function buildMagmaSiphonForge(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = stonePainter(711, 0.6);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 712, 0.22);
  const copper = metalPainter(COPPER_PIPE, BRASS, 713, 0.18);
  const wood = woodPainter(714);
  const magmaGlow = glowGradient(0xb91c1c, 0xfde047, 0.2, 2.0);

  // Flush stepped forge hearth base (y = 0)
  painted.push(cyl(2.6, 2.8, 0.3, 0, 0.15, 0, stone, 10));
  painted.push(box(2.7, 0.24, 2.3, -0.35, 0.42, -0.25, iron));

  // Dwarven stone-and-iron furnace tower (rear-left)
  painted.push(box(1.9, 2.6, 1.75, -0.55, 1.84, -0.35, stone));
  painted.push(box(2.04, 0.22, 1.88, -0.55, 1.5, -0.35, iron));
  painted.push(box(2.04, 0.22, 1.88, -0.55, 2.95, -0.35, iron));
  // Chimney stack + flared cowl
  painted.push(cyl(0.55, 0.75, 2.1, -0.55, 4.1, -0.35, iron, 8));
  painted.push(cyl(0.82, 0.58, 0.4, -0.55, 5.25, -0.35, copper, 8));
  // Glowing furnace maw facing forward
  glow.push(box(0.95, 0.85, 0.18, -0.55, 1.02, 0.52, magmaGlow));
  painted.push(box(1.18, 0.2, 0.28, -0.55, 1.52, 0.56, iron));

  // Crane jib + iron chains holding suspended molten crucible
  painted.push(box(0.24, 0.24, 1.9, -0.55, 3.65, 0.75, iron));
  painted.push(cyl(0.04, 0.04, 1.15, -0.82, 3.05, 1.45, iron, 6));
  painted.push(cyl(0.04, 0.04, 1.15, -0.28, 3.05, 1.45, iron, 6));
  // Crucible cauldron
  painted.push(cyl(0.68, 0.48, 0.75, -0.55, 2.12, 1.45, iron, 10));
  painted.push(torus(0.68, 0.06, -0.55, 2.48, 1.45, copper));
  glow.push(cyl(0.58, 0.58, 0.08, -0.55, 2.48, 1.45, magmaGlow, 10));
  // Slag catch-trough at base
  painted.push(box(1.3, 0.36, 1.0, -0.55, 0.48, 1.45, stone));
  glow.push(box(0.95, 0.1, 0.65, -0.55, 0.65, 1.45, magmaGlow));

  // Foreground dwarven anvil on timber stump
  painted.push(cyl(0.46, 0.54, 0.68, 1.15, 0.64, 0.85, wood, 9));
  painted.push(box(0.95, 0.32, 0.5, 1.15, 1.14, 0.85, iron));
  painted.push(cone(0.22, 0.55, 1.78, 1.16, 0.85, iron, 6, 0, -Math.PI / 2));
  glow.push(box(0.42, 0.08, 0.24, 1.15, 1.32, 0.85, magmaGlow));

  // Siphon pipe connecting furnace to anvil hearth
  painted.push(cyl(0.14, 0.14, 1.65, 0.45, 0.95, 0.2, copper, 8, 0, 1.18, 0.4));

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));

  // Animated Forge Bellows (pumping in/out beside furnace)
  const bellowsGroup = new THREE.Group();
  bellowsGroup.position.set(0.95, 1.05, -0.55);
  const bellowsParts: THREE.BufferGeometry[] = [
    box(0.9, 0.55, 0.8, 0, 0, 0, metalPainter(LEATHER, 0x3b1a10, 715, 0.2)),
    box(0.96, 0.1, 0.86, 0, 0.3, 0, wood),
    box(0.96, 0.1, 0.86, 0, -0.3, 0, wood),
    cyl(0.1, 0.15, 0.55, -0.62, -0.05, 0.08, copper, 8, 0, Math.PI / 2),
  ];
  bellowsGroup.add(makePaintedMesh(bellowsParts));
  group.add(bellowsGroup);

  // Rising animated sparks above chimney & crucible
  const sparks: { mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number; speed: number }[] = [];
  const sparkMat = WorldProps.getGlowMaterial();
  for (let i = 0; i < 6; i++) {
    const sg = paint(new THREE.OctahedronGeometry(0.09, 0), glowGradient(0xf97316, 0xfef08a, -0.1, 0.1));
    const sm = new THREE.Mesh(sg, sparkMat);
    const fromChimney = i < 4;
    const bx = fromChimney ? -0.55 : -0.55;
    const bz = fromChimney ? -0.35 : 1.45;
    group.add(sm);
    sparks.push({ mesh: sm, baseX: bx, baseZ: bz, phase: i / 6, speed: 0.42 + (i % 3) * 0.11 });
  }

  return {
    group,
    update(elapsed: number) {
      const pump = 0.82 + Math.sin(elapsed * 4.2) * 0.22;
      bellowsGroup.scale.set(1, pump, 1);
      for (let i = 0; i < sparks.length; i++) {
        const s = sparks[i];
        const t = (elapsed * s.speed + s.phase) % 1;
        const startY = i < 4 ? 5.15 : 2.55;
        s.mesh.position.set(
          s.baseX + Math.sin(elapsed * 3.5 + i * 2.1) * 0.28,
          startY + t * 2.1,
          s.baseZ + Math.cos(elapsed * 3.1 + i * 1.7) * 0.28
        );
        const sc = Math.sin(t * Math.PI) * 1.15;
        s.mesh.scale.setScalar(Math.max(0.05, sc));
        s.mesh.rotation.y = elapsed * 4.0 + i;
      }
    },
  };
}

// ============================================================================
// ACE 3: DEEP-SHAFT LIFT
// Iron mine headframe winch tower with rotating gearwheel & suspended cage
// ============================================================================
function buildDeepShaftLift(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(721);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 722, 0.2);
  const brass = metalPainter(BRASS, COPPER_PIPE, 723, 0.16);
  const wood = woodPainter(724);
  const lanternGlow = glowGradient(0xf59e0b, 0xfff3b0, 0, 1);

  // Ground-flush timber & stone mine collar (y = 0)
  painted.push(cyl(2.55, 2.7, 0.22, 0, 0.11, 0, stone, 8));
  painted.push(box(2.4, 0.06, 2.4, 0, 0.23, 0, metalPainter(0x0b0a0f, 0x1e1b24, 725, 0.15)));
  // Collar beams
  painted.push(box(2.8, 0.26, 0.34, 0, 0.35, -1.3, wood));
  painted.push(box(2.8, 0.26, 0.34, 0, 0.35, 1.3, wood));
  painted.push(box(0.34, 0.26, 2.9, -1.3, 0.35, 0, wood));
  painted.push(box(0.34, 0.26, 2.9, 1.3, 0.35, 0, wood));

  // A-Frame riveted iron & timber headframe legs
  const legPositions: [number, number, number, number][] = [
    [-1.15, -1.0, -0.14, 0.12],
    [1.15, -1.0, -0.14, -0.12],
    [-1.15, 1.0, 0.14, 0.12],
    [1.15, 1.0, 0.14, -0.12],
  ];
  for (const [lx, lz, rx, rz] of legPositions) {
    painted.push(box(0.26, 5.2, 0.26, lx * 0.72, 2.75, lz * 0.72, iron, 0, rz, rx));
  }
  // Cross-bracing & crown winch beam
  painted.push(box(2.0, 0.2, 0.22, 0, 2.7, -0.68, wood));
  painted.push(box(2.0, 0.2, 0.22, 0, 2.7, 0.68, wood));
  painted.push(box(1.55, 0.32, 1.15, 0, 5.25, 0, iron));
  painted.push(box(0.28, 0.55, 0.28, -0.65, 5.55, 0, brass));
  painted.push(box(0.28, 0.55, 0.28, 0.65, 5.55, 0, brass));

  // Rear diagonal back-brace & winch drum
  painted.push(box(0.24, 4.6, 0.24, -0.65, 2.4, -1.65, iron, 0, 0, -0.52));
  painted.push(box(0.24, 4.6, 0.24, 0.65, 2.4, -1.65, iron, 0, 0, -0.52));
  painted.push(cyl(0.46, 0.46, 1.25, 0, 0.85, -2.0, brass, 12, 0, Math.PI / 2));

  // Side lantern post on collar
  painted.push(cyl(0.05, 0.06, 1.4, 1.55, 1.05, 1.35, iron, 6));
  glow.push(box(0.22, 0.3, 0.22, 1.55, 1.85, 1.35, lanternGlow));

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));

  // Rotating spoked iron gearwheel at crown (y = 5.65)
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 5.65, 0);
  const wheelParts: THREE.BufferGeometry[] = [
    torus(0.95, 0.1, 0, 0, 0, brass, true, 8, 24),
    cyl(0.22, 0.22, 0.32, 0, 0, 0, iron, 10, Math.PI / 2),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    wheelParts.push(box(0.1, 1.85, 0.08, 0, 0, 0, iron, 0, a));
  }
  // Gear teeth around rim
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    wheelParts.push(box(0.16, 0.22, 0.14, Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0, brass, 0, a + Math.PI / 2));
  }
  const wheelMesh = makePaintedMesh(wheelParts);
  wheelMesh.rotation.y = Math.PI / 2;
  wheelGroup.add(wheelMesh);
  group.add(wheelGroup);

  // Hoist cable + suspended iron miner's cage
  const cageGroup = new THREE.Group();
  cageGroup.position.set(0, 1.45, 0);
  const cagePainted: THREE.BufferGeometry[] = [
    box(1.15, 0.14, 1.15, 0, 0, 0, wood), // floor
    box(1.15, 0.12, 1.15, 0, 1.45, 0, iron), // roof
    // 4 vertical cage bars
    cyl(0.045, 0.045, 1.45, -0.5, 0.72, -0.5, iron, 6),
    cyl(0.045, 0.045, 1.45, 0.5, 0.72, -0.5, iron, 6),
    cyl(0.045, 0.045, 1.45, -0.5, 0.72, 0.5, iron, 6),
    cyl(0.045, 0.045, 1.45, 0.5, 0.72, 0.5, iron, 6),
    // Mid rail & hoist cable up to pulley
    box(1.12, 0.08, 0.08, 0, 0.75, 0.52, brass),
    box(1.12, 0.08, 0.08, 0, 0.75, -0.52, brass),
    cyl(0.03, 0.03, 4.2, 0, 3.55, 0, iron, 6),
  ];
  const cageGlow: THREE.BufferGeometry[] = [
    paint(new THREE.SphereGeometry(0.16, 8, 6).translate(0, 1.12, 0), glowGradient(0xf97316, 0xfff3b0, 0.95, 1.3)),
  ];
  cageGroup.add(makePaintedMesh(cagePainted));
  cageGroup.add(makeGlowMesh(cageGlow));
  group.add(cageGroup);

  return {
    group,
    update(elapsed: number) {
      const bob = Math.sin(elapsed * 1.45);
      cageGroup.position.y = 1.45 + bob * 0.55;
      cageGroup.rotation.y = Math.sin(elapsed * 0.8) * 0.06;
      wheelGroup.rotation.x = bob * 1.1 + elapsed * 0.65;
    },
  };
}

// ============================================================================
// ACE 4: RUNIC WARD-PILLAR
// Forged iron obelisk wrapped in rotating glowing ember rune-bands
// ============================================================================
function buildRunicWardPillar(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const basalt = basaltPainter(731);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 732, 0.22);
  const brass = metalPainter(BRASS, COPPER_PIPE, 733, 0.16);
  const emberGlow = glowGradient(0xdc2626, 0xfef08a, 0.5, 5.2);

  // Flush stepped octagonal dais (y = 0)
  painted.push(cyl(2.35, 2.55, 0.3, 0, 0.15, 0, basalt, 8));
  painted.push(cyl(1.75, 1.95, 0.28, 0, 0.44, 0, iron, 8));

  // 4 corner ward-pylons around obelisk base
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const px = Math.cos(a) * 1.65;
    const pz = Math.sin(a) * 1.65;
    painted.push(box(0.42, 1.3, 0.42, px, 0.95, pz, iron, a));
    glow.push(box(0.24, 0.26, 0.24, px, 1.72, pz, emberGlow, a));
  }

  // Central forged-iron obelisk shaft + pyramidal capstone
  painted.push(cyl(0.48, 0.86, 4.1, 0, 2.6, 0, iron, 4, 0, 0, Math.PI / 4));
  painted.push(cone(0.56, 0.85, 0, 5.05, 0, brass, 4, 0, 0, Math.PI / 4));
  // Vertical glowing ember seam strips on the 4 faces
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    glow.push(box(0.12, 3.2, 0.06, Math.sin(a) * 0.56, 2.55, Math.cos(a) * 0.56, emberGlow, a));
  }

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));

  // 3 rotating glowing ember rune-bands orbiting the obelisk at distinct heights
  const bands: { group: THREE.Group; speed: number; tilt: number }[] = [];
  const bandSpecs: [number, number, number, number][] = [
    [1.45, 1.15, 1.1, 0.08],
    [2.65, 1.0, -1.45, -0.1],
    [3.85, 0.84, 1.85, 0.09],
  ];
  for (let idx = 0; idx < bandSpecs.length; idx++) {
    const [y, rad, speed, tilt] = bandSpecs[idx];
    const bandGroup = new THREE.Group();
    bandGroup.position.y = y;
    const ringParts: THREE.BufferGeometry[] = [
      torus(rad, 0.055, 0, 0, 0, glowGradient(0xea580c, 0xfef08a, -0.1, 0.1), false, 6, 24),
    ];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      ringParts.push(box(0.28, 0.36, 0.07, Math.cos(a) * rad, 0, Math.sin(a) * rad, emberGlow, -a + Math.PI / 2));
    }
    bandGroup.add(makeGlowMesh(ringParts));
    bandGroup.rotation.z = tilt;
    group.add(bandGroup);
    bands.push({ group: bandGroup, speed, tilt });
  }

  return {
    group,
    update(elapsed: number) {
      for (const b of bands) {
        b.group.rotation.y = elapsed * b.speed;
      }
    },
  };
}

// ============================================================================
// FALLBACK CENTREPIECE: DWARVEN SARCOPHAGUS / FORGE BIER
// Carved iron-banded dwarven tomb with glowing forge-ember seam & corner braziers
// ============================================================================
function buildDwarvenSarcophagus(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(741);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 742, 0.22);
  const brass = metalPainter(BRASS, COPPER_PIPE, 743, 0.16);
  const ember = glowGradient(0xd9480f, 0xfde047, 0.2, 2.2);

  // Flush stepped stone bier (y = 0)
  painted.push(stoneBlock(4.4, 0.3, 2.9, 0, 0.02, 0, 0, 744));
  painted.push(stoneBlock(3.7, 0.28, 2.2, 0, 0.32, 0, 0.02, 745));
  // Iron-banded sarcophagus chest
  painted.push(box(2.9, 0.9, 1.35, 0, 1.03, 0, stone));
  painted.push(box(0.18, 0.94, 1.42, -0.95, 1.03, 0, iron));
  painted.push(box(0.18, 0.94, 1.42, 0.95, 1.03, 0, iron));
  painted.push(box(0.6, 0.35, 0.06, 0, 1.03, 0.7, brass));
  // Shifted lid with dwarven hammer-effigy & glowing inner forge-seam
  painted.push(box(3.05, 0.22, 1.45, 0.18, 1.58, 0.22, iron, 0.16, 0.03));
  painted.push(box(1.8, 0.22, 0.65, 0.18, 1.8, 0.22, stone, 0.16));
  glow.push(box(2.3, 0.1, 0.45, -0.08, 1.48, -0.26, ember));

  // 4 corner dwarven iron hearth-braziers
  const corners: [number, number][] = [
    [-1.85, 1.15],
    [1.85, 1.15],
    [-1.85, -1.15],
    [1.85, -1.15],
  ];
  for (let i = 0; i < corners.length; i++) {
    const [cx, cz] = corners[i];
    painted.push(cyl(0.22, 0.28, 0.55, cx, 0.57, cz, iron, 8));
    glow.push(emberFlame(cx, 0.84, cz, 0.16, 0.48, i * 1.9));
  }

  group.add(makePaintedMesh(painted));
  const glowMesh = makeGlowMesh(glow);
  group.add(glowMesh);

  return {
    group,
    update(elapsed: number) {
      const pulse = 0.94 + Math.sin(elapsed * 8.5) * 0.06;
      glowMesh.scale.set(1, pulse, 1);
    },
  };
}

// ============================================================================
// NATIVE CENTREPIECES: hollow_oak (forge-stump), grand_statue (hammer-king),
// toll_booth (dwarven assay gate), rift_crown (molten rift crown)
// ============================================================================
function buildIronpeakCharredForgeStump(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const basalt = basaltPainter(771);
  const charredWood = metalPainter(0x281e1a, 0x4b3629, 772, 0.25);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 773, 0.2);
  const ember = glowGradient(0xc2410c, 0xfde047, 0.1, 1.8);

  // Flush basalt hearth apron & gnarled charred ironwood stump
  painted.push(cyl(2.15, 2.35, 0.22, 0, 0.11, 0, basalt, 10));
  const trunkGeo = new THREE.CylinderGeometry(1.02, 1.38, 2.95, 10, 4);
  sculpt(trunkGeo, (v) => {
    const t = (v.y + 1.475) / 2.95;
    const flare = t < 0.28 ? 1 + (0.28 - t) * 0.9 : 1;
    const twist = noise3(v.x * 1.7, v.y * 1.5, v.z * 1.7, 774) * 0.16;
    v.x = v.x * flare + twist;
    v.z = v.z * flare - twist * 0.6;
  });
  trunkGeo.translate(0, 1.68, 0);
  painted.push(paint(trunkGeo, charredWood));

  // Heavy riveted iron bands & gnarled dead boughs
  painted.push(torus(1.22, 0.08, 0, 1.25, 0, iron));
  painted.push(torus(1.06, 0.07, 0, 2.55, 0, iron));
  const boughs: [number, number, number, number, number, number][] = [
    [-0.95, 2.85, 0.2, 1.35, 0.4, 0.72],
    [0.9, 2.7, -0.3, 1.25, -0.35, -0.68],
    [0.15, 3.05, 0.85, 1.05, 0.65, 0.15],
  ];
  for (const [bx, by, bz, len, rx, rz] of boughs) {
    painted.push(cyl(0.14, 0.26, len, bx, by, bz, charredWood, 7, rx, rz));
  }

  // Forge-hollow mouth & glowing coal bed inside stump
  painted.push(box(0.85, 1.15, 0.2, 0, 0.8, 1.15, iron));
  glow.push(box(0.58, 0.85, 0.12, 0, 0.76, 1.21, ember));
  glow.push(emberFlame(0, 0.38, 1.2, 0.22, 0.72, 3.1));

  // Hanging brass forge lantern on front bough
  painted.push(cyl(0.03, 0.03, 0.55, 0.88, 2.35, 0.72, iron, 6));
  const lanternGlow = makeGlowMesh([
    paint(new THREE.OctahedronGeometry(0.18, 0).translate(0.88, 2.0, 0.72), ember),
  ]);

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));
  group.add(lanternGlow);

  return {
    group,
    update(elapsed: number) {
      const pulse = 0.92 + Math.sin(elapsed * 6.8) * 0.12;
      lanternGlow.scale.setScalar(pulse);
    },
  };
}

function buildIronpeakBronzeHammerKing(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const basalt = basaltPainter(781);
  const bronze = metalPainter(BRASS, COPPER_PIPE, 782, 0.2);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 783, 0.2);
  const ember = glowGradient(0xd9480f, 0xfef08a, 0.5, 4.2);

  // Flush stepped octagonal basalt & iron pedestal
  painted.push(cyl(2.2, 2.42, 0.34, 0, 0.17, 0, basalt, 8));
  painted.push(cyl(1.55, 1.75, 0.72, 0, 0.7, 0, basalt, 8));
  painted.push(torus(1.62, 0.08, 0, 1.06, 0, bronze));

  // Stout armored Dwarf King figure in bronze
  painted.push(cyl(0.62, 0.72, 1.35, 0, 1.74, 0, bronze, 10)); // lower armor coat
  painted.push(box(1.36, 0.95, 0.82, 0, 2.72, 0, bronze)); // broad pauldrons & chest
  painted.push(box(0.56, 0.72, 0.42, 0, 2.55, 0.46, metalPainter(0x9a6d38, 0x4b3629, 784))); // braided beard
  // Horned helm
  painted.push(cyl(0.36, 0.4, 0.52, 0, 3.45, 0, iron, 8));
  painted.push(cone(0.11, 0.58, -0.44, 3.66, 0, bronze, 6, 0, 0.65));
  painted.push(cone(0.11, 0.58, 0.44, 3.66, 0, bronze, 6, 0, -0.65));

  // Two-handed forged warhammer planted in front of pedestal
  painted.push(cyl(0.07, 0.08, 2.95, 0.88, 2.52, 0.52, iron, 8, 0.08, -0.06));
  painted.push(box(0.88, 0.46, 0.46, 0.96, 3.92, 0.62, iron, 0, -0.06));
  glow.push(box(0.14, 0.36, 0.48, 0.96, 3.92, 0.62, ember));

  // Glowing hearth crest at plinth front
  const runeSeal = makeGlowMesh([box(0.62, 0.24, 0.08, 0, 0.72, 1.62, ember)]);
  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));
  group.add(runeSeal);

  return {
    group,
    update(elapsed: number) {
      runeSeal.scale.setScalar(0.95 + Math.sin(elapsed * 3.4) * 0.06);
    },
  };
}

function buildIronpeakAssayGate(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(791);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 792, 0.22);
  const brass = metalPainter(BRASS, COPPER_PIPE, 793, 0.16);
  const lanternGlow = glowGradient(0xf59e0b, 0xfef08a, 1.5, 2.5);

  // Flush stone foundation (y = 0)
  painted.push(box(3.4, 0.26, 2.45, 0, 0.13, 0, stone));
  // Heavy slate booth walls & counter
  painted.push(box(2.6, 1.85, 1.65, 0, 1.18, -0.18, stone));
  painted.push(box(2.8, 0.24, 0.72, 0, 1.05, 0.76, iron)); // assay counter
  // Sloped riveted iron roof
  painted.push(box(3.1, 0.28, 2.25, 0, 2.38, 0.05, iron, 0, 0, 0.14));
  // Bullion bars stacked beside counter
  for (let i = 0; i < 3; i++) {
    painted.push(box(0.32, 0.16, 0.48, -0.78 + i * 0.36, 1.24, 0.78, brass));
  }
  // Hanging assay balance sign + warm lantern
  painted.push(cyl(0.05, 0.05, 0.78, 1.48, 2.2, 0.88, iron, 6));
  const lanternOrb = makeGlowMesh([
    paint(new THREE.OctahedronGeometry(0.2, 0).translate(1.48, 1.82, 0.88), lanternGlow),
  ]);
  glow.push(box(0.85, 0.55, 0.08, 0, 1.56, 0.68, lanternGlow));

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));
  group.add(lanternOrb);

  return {
    group,
    update(elapsed: number) {
      lanternOrb.scale.setScalar(0.92 + Math.sin(elapsed * 5.6) * 0.1);
    },
  };
}

function buildIronpeakRiftCrown(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const basalt = basaltPainter(801);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 802, 0.2);
  const brass = metalPainter(BRASS, COPPER_PIPE, 803, 0.18);
  const riftGlow = glowGradient(0xb91c1c, 0xfef08a, 0.3, 3.3);

  // Flush cracked basalt dais (y = 0)
  painted.push(cyl(2.65, 2.85, 0.3, 0, 0.15, 0, basalt, 8));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    painted.push(stoneBlock(0.65, 0.85, 0.6, Math.cos(a) * 2.1, 0.2, Math.sin(a) * 2.1, a, 804 + i));
  }
  // Jagged molten magma rift shards
  for (const [rx, rz, h, lean] of [
    [0, 0, 3.0, 0.04],
    [0.5, 0.2, 2.0, -0.25],
    [-0.45, -0.18, 2.3, 0.24],
  ] as [number, number, number, number][]) {
    const shard = new THREE.OctahedronGeometry(0.4, 0);
    shard.scale(0.62, h / 0.8, 0.28);
    shard.rotateZ(lean);
    shard.translate(rx, h / 2 + 0.28, rz);
    glow.push(paint(shard, riftGlow));
  }

  // Orbiting forged-iron & brass crown halo
  const crownGroup = new THREE.Group();
  crownGroup.position.y = 3.95;
  const crownParts: THREE.BufferGeometry[] = [torus(0.66, 0.09, 0, 0, 0, iron)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    crownParts.push(cone(0.11, 0.44, Math.cos(a) * 0.66, 0.26, Math.sin(a) * 0.66, brass, 5));
  }
  crownGroup.add(makePaintedMesh(crownParts));

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));
  group.add(crownGroup);

  return {
    group,
    update(elapsed: number) {
      crownGroup.rotation.y = elapsed * 0.7;
      crownGroup.position.y = 3.95 + Math.sin(elapsed * 2.1) * 0.15;
    },
  };
}

// ============================================================================
// FEATURE PROPS: slag_crucible (molten cauldron) & steam_vent (riveted iron vent pipe)
// ============================================================================
function buildSlagCrucibleProp(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 751, 0.22);
  const brass = metalPainter(COPPER_PIPE, BRASS, 752, 0.18);
  const slagGlow = glowGradient(0xb91c1c, 0xfef08a, 0.05, 1.65);

  // Flush basalt spill-pad (y = 0)
  painted.push(cyl(1.15, 1.25, 0.14, 0, 0.07, 0, basaltPainter(753), 10));
  // Tripod legs
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.3;
    painted.push(
      cyl(0.08, 0.1, 0.85, Math.cos(a) * 0.68, 0.48, Math.sin(a) * 0.68, iron, 6, -Math.sin(a) * 0.26, Math.cos(a) * 0.26)
    );
  }
  // Heavy cast-iron molten cauldron + riveted collar + pouring spout
  painted.push(cyl(0.88, 0.62, 0.88, 0, 1.05, 0, iron, 12));
  painted.push(torus(0.88, 0.08, 0, 1.48, 0, brass));
  painted.push(box(0.32, 0.16, 0.42, 0, 1.46, 0.96, iron, 0, 0, 0.2));
  // Glowing embers beneath + molten slag pool inside
  glow.push(paint(blob(0.38, 1.2, 0.4, 1.2, 0.18, 2.0, 754, 8, 5).translate(0, 0.22, 0), slagGlow));
  glow.push(cyl(0.76, 0.76, 0.08, 0, 1.46, 0, slagGlow, 12));

  group.add(makePaintedMesh(painted));
  const glowMesh = makeGlowMesh(glow);
  group.add(glowMesh);

  return {
    group,
    update(elapsed: number) {
      glowMesh.scale.y = 0.95 + Math.sin(elapsed * 6.5) * 0.07;
    },
  };
}

function buildSteamVentProp(): DeckDioramaInstance {
  const group = new THREE.Group();
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(761);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 762, 0.2);
  const brass = metalPainter(BRASS, COPPER_PIPE, 763, 0.18);
  const boilerGlow = glowGradient(0xea580c, 0xfef08a, 0.4, 1.1);

  // Flush geothermal stone collar (y = 0)
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const lump = rockLump(0.45 + rnd(764, i) * 0.18, 1.0, 0.65, 1.0, 765 + i, false, false);
    lump.translate(Math.cos(a) * 0.82, 0.07, Math.sin(a) * 0.82);
    painted.push(lump);
  }
  painted.push(cyl(0.88, 0.98, 0.22, 0, 0.11, 0, iron, 10));
  // Riveted iron vent pipe stack + flared lip + side pressure valve wheel
  painted.push(cyl(0.44, 0.56, 1.85, 0, 1.12, 0, iron, 10));
  painted.push(torus(0.5, 0.07, 0, 1.15, 0, brass));
  painted.push(torus(0.48, 0.08, 0, 2.04, 0, iron));
  painted.push(cyl(0.06, 0.06, 0.42, 0.56, 1.32, 0, brass, 6, 0, Math.PI / 2));
  painted.push(torus(0.22, 0.04, 0.78, 1.32, 0, brass, true, 6, 12));
  // Boiler slit & hot rim glow
  glow.push(box(0.18, 0.36, 0.06, 0, 0.8, 0.52, boilerGlow));
  glow.push(cyl(0.36, 0.36, 0.06, 0, 2.02, 0, glowGradient(0x38bdf8, 0xe0f2fe, 1.9, 2.1), 10));

  group.add(makePaintedMesh(painted));
  group.add(makeGlowMesh(glow));

  // Animated rising steam puff ring
  const puffMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const puff = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.09, 7, 16), puffMat);
  puff.rotation.x = Math.PI / 2;
  puff.position.y = 2.15;
  group.add(puff);

  return {
    group,
    update(elapsed: number) {
      const t = (elapsed * 0.55) % 1;
      puff.position.y = 2.1 + t * 1.65;
      const sc = 0.8 + t * 1.1;
      puff.scale.set(sc, sc, 1);
      puffMat.opacity = Math.sin(t * Math.PI) * 0.38;
    },
  };
}

// ============================================================================
// NON-ACE SHOWCASE CENTREPIECES (Wave C Placecraft Parity)
// ============================================================================

function buildIronpeakSmelterStack(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_ironpeak_smelter_stack';
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(911);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 912, 0.22);
  const brass = metalPainter(BRASS, COPPER_PIPE, 913, 0.2);
  const furnaceGlow = glowGradient(0xea580c, 0xfef08a, 0.4, 2.2);

  // Flush basalt plinth & smelting hearth
  painted.push(cyl(1.85, 2.1, 0.34, 0, 0.17, 0, stone, 8));
  painted.push(cyl(1.22, 1.48, 1.15, 0, 0.91, 0, iron, 8));
  painted.push(torus(1.36, 0.1, 0, 0.42, 0, brass));
  painted.push(torus(1.18, 0.09, 0, 1.48, 0, brass));
  // Tapered riveted smelter chimney bell
  painted.push(cyl(0.62, 0.96, 2.15, 0, 2.55, 0, iron, 10));
  painted.push(torus(0.76, 0.08, 0, 2.75, 0, brass));
  painted.push(cyl(0.74, 0.6, 0.32, 0, 3.72, 0, iron, 10));
  // Side copper exhaust pipes
  for (const sx of [-1.05, 1.05]) {
    painted.push(cyl(0.18, 0.2, 1.85, sx, 1.35, 0, brass, 8));
    painted.push(torus(0.24, 0.05, sx, 2.28, 0, iron));
  }
  // Glowing furnace grate + crown ember core
  glow.push(box(0.76, 0.56, 0.14, 0, 0.92, 1.28, furnaceGlow));
  glow.push(emberFlame(0, 3.76, 0, 0.46, 0.95, 915));

  group.add(makePaintedMesh(painted));
  const glowMesh = makeGlowMesh(glow);
  group.add(glowMesh);

  // Rotating brass damper flywheel on the side
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0, 1.45, -1.32);
  const wheelParts: THREE.BufferGeometry[] = [
    torus(0.46, 0.06, 0, 0, 0, brass, true, 6, 14),
    box(0.86, 0.08, 0.08, 0, 0, 0, iron),
    box(0.08, 0.86, 0.08, 0, 0, 0, iron),
  ];
  wheelPivot.add(makePaintedMesh(wheelParts));
  group.add(wheelPivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      wheelPivot.rotation.z = elapsed * 1.1;
      glowMesh.scale.y = 0.94 + Math.sin(elapsed * 5.2) * 0.08;
    },
  };
}

function buildIronpeakAssayScalesKiosk(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_ironpeak_assay_scales';
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(921);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 922, 0.2);
  const brass = metalPainter(BRASS, COPPER_PIPE, 923, 0.18);
  const wood = woodPainter(924);
  const lanternGlow = glowGradient(0xf59e0b, 0xfef3c7, 2.0, 2.8);

  // Flush basalt counter dais + timber canopy posts
  painted.push(stoneBlock(3.2, 0.34, 2.3, 0, 0, 0, 0, 925));
  painted.push(box(2.55, 0.86, 1.2, 0, 0.77, 0.22, stone));
  painted.push(box(2.7, 0.14, 1.36, 0, 1.24, 0.22, wood));
  for (const sx of [-1.22, 1.22]) {
    painted.push(cyl(0.11, 0.13, 2.55, sx, 1.6, -0.58, wood, 7));
    painted.push(cyl(0.11, 0.13, 2.4, sx, 1.52, 0.65, wood, 7));
  }
  // Pitched iron-shingle roof over assay desk
  painted.push(box(3.15, 0.16, 1.95, 0, 2.9, 0.04, iron, 0, 0, 0.22));
  painted.push(box(3.22, 0.18, 0.2, 0, 3.12, -0.82, brass));
  // Central brass scales post
  painted.push(cyl(0.08, 0.12, 1.35, 0, 1.96, 0.22, brass, 8));
  glow.push(box(0.26, 0.32, 0.26, 0.95, 2.48, 0.72, lanternGlow));

  group.add(makePaintedMesh(painted));
  const glowMesh = makeGlowMesh(glow);
  group.add(glowMesh);

  // Gently rocking assay balance beam with twin bullion pans
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 2.56, 0.22);
  const beamParts: THREE.BufferGeometry[] = [
    box(1.65, 0.08, 0.08, 0, 0, 0, brass),
    cyl(0.32, 0.22, 0.1, -0.76, -0.55, 0, brass, 10),
    cyl(0.32, 0.22, 0.1, 0.76, -0.55, 0, brass, 10),
    cyl(0.03, 0.03, 0.52, -0.76, -0.28, 0, iron, 5),
    cyl(0.03, 0.03, 0.52, 0.76, -0.28, 0, iron, 5),
  ];
  beamPivot.add(makePaintedMesh(beamParts));
  group.add(beamPivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      beamPivot.rotation.z = Math.sin(elapsed * 1.9) * 0.11;
      glowMesh.scale.setScalar(0.95 + Math.sin(elapsed * 4.2) * 0.06);
    },
  };
}

function buildIronpeakTurntableTower(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_ironpeak_turntable_tower';
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(931);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 932, 0.22);
  const brass = metalPainter(BRASS, COPPER_PIPE, 933, 0.18);
  const lampGlow = glowGradient(0xf97316, 0xfef08a, 3.0, 4.1);

  // Flush circular ore-wagon turntable plinth with iron rail ring & cross-ties
  painted.push(cyl(2.05, 2.25, 0.28, 0, 0.14, 0, stone, 12));
  painted.push(torus(1.92, 0.09, 0, 0.3, 0, iron, false, 6, 20));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    painted.push(box(3.6, 0.08, 0.14, 0, 0.31, 0, iron, a));
  }
  // Riveted central signal mast
  painted.push(cyl(0.55, 0.76, 0.85, 0, 0.7, 0, stone, 8));
  painted.push(cyl(0.22, 0.34, 2.95, 0, 2.45, 0, iron, 8));
  painted.push(torus(0.32, 0.07, 0, 2.65, 0, brass));
  painted.push(cone(0.38, 0.65, 0, 4.18, 0, brass, 6));

  group.add(makePaintedMesh(painted));

  // Rotating semaphore crossbar & signal lamps
  const vanePivot = new THREE.Group();
  vanePivot.position.set(0, 3.45, 0);
  const vaneParts: THREE.BufferGeometry[] = [
    box(2.45, 0.16, 0.12, 0, 0, 0, brass),
    box(0.56, 0.42, 0.08, 1.05, 0.14, 0, metalPainter(0xb91c1c, BRASS, 934)),
    box(0.56, 0.42, 0.08, -1.05, -0.14, 0, iron),
  ];
  vanePivot.add(makePaintedMesh(vaneParts));
  glow.push(box(0.24, 0.28, 0.24, 0.65, 0.12, 0, lampGlow));
  glow.push(box(0.24, 0.28, 0.24, -0.65, -0.12, 0, lampGlow));
  vanePivot.add(makeGlowMesh(glow));
  group.add(vanePivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      vanePivot.rotation.y = elapsed * 0.65;
    },
  };
}

function buildIronpeakBlastBoomHouse(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_ironpeak_blast_boom';
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(941);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 942, 0.22);
  const brass = metalPainter(BRASS, COPPER_PIPE, 943, 0.2);
  const stripe = metalPainter(0xc2410c, 0xfbbf24, 944, 0.18);
  const lanternGlow = glowGradient(0xf97316, 0xfef08a, 1.8, 2.5);

  // Flush basalt sentry plinth & armored toll kiosk
  painted.push(stoneBlock(2.85, 0.32, 2.45, 0, 0, 0, 0, 945));
  painted.push(box(1.65, 1.95, 1.45, -0.35, 1.28, 0, stone));
  painted.push(box(1.88, 0.22, 1.72, -0.35, 2.34, 0, iron));
  // Side copper pressure boiler & counterweight post
  painted.push(cyl(0.36, 0.4, 1.35, 0.88, 1.0, -0.25, brass, 10));
  painted.push(torus(0.39, 0.06, 0.88, 1.45, -0.25, iron));
  painted.push(box(0.28, 1.65, 0.28, 0.92, 1.12, 0.55, iron));
  // Striped blast-boom arm angled up at rest
  painted.push(box(2.25, 0.16, 0.16, 0.85, 2.25, 0.55, stripe, 0, 0.42));
  glow.push(box(0.45, 0.42, 0.12, -0.35, 1.62, 0.74, lanternGlow));

  group.add(makePaintedMesh(painted));
  const glowMesh = makeGlowMesh(glow);
  group.add(glowMesh);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      glowMesh.scale.setScalar(0.95 + Math.sin(elapsed * 4.5) * 0.06);
    },
  };
}

function buildIronpeakBullionStrongbox(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_ironpeak_bullion_vault';
  const painted: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const stone = basaltPainter(951);
  const iron = metalPainter(FORGED_IRON, RIVET_STEEL, 952, 0.22);
  const brass = metalPainter(BRASS, 0xfacc15, 953, 0.18);
  const goldGlow = glowGradient(0xd97706, 0xfef08a, 0.5, 2.0);

  // Flush octagonal vault dais
  painted.push(cyl(2.1, 2.3, 0.32, 0, 0.16, 0, stone, 8));
  painted.push(box(2.55, 1.85, 1.75, 0, 1.24, -0.1, iron));
  painted.push(box(2.75, 0.24, 1.95, 0, 2.24, -0.1, stone));
  // Heavy vault door frame + stacked gold bullion ingots at the foot
  painted.push(torus(0.74, 0.1, 0, 1.24, 0.78, brass, true, 7, 16));
  for (const bx of [-0.72, -0.24, 0.24, 0.72]) {
    painted.push(box(0.38, 0.22, 0.26, bx, 0.43, 1.15, brass, 0.12 * bx));
  }
  painted.push(box(0.42, 0.22, 0.26, -0.24, 0.65, 1.12, brass, -0.08));
  painted.push(box(0.42, 0.22, 0.26, 0.28, 0.65, 1.12, brass, 0.08));
  glow.push(box(1.9, 0.14, 0.24, 0, 2.42, 0.65, goldGlow));

  group.add(makePaintedMesh(painted));
  const glowMesh = makeGlowMesh(glow);
  group.add(glowMesh);

  // Spinning vault combination lock wheel
  const lockWheel = new THREE.Group();
  lockWheel.position.set(0, 1.24, 0.88);
  lockWheel.add(
    makePaintedMesh([
      torus(0.42, 0.055, 0, 0, 0, brass, true, 6, 14),
      box(0.76, 0.07, 0.07, 0, 0, 0, brass),
      box(0.07, 0.76, 0.07, 0, 0, 0, brass),
    ])
  );
  group.add(lockWheel);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      lockWheel.rotation.z = Math.sin(elapsed * 0.9) * 1.4;
      glowMesh.scale.setScalar(0.95 + Math.sin(elapsed * 3.4) * 0.07);
    },
  };
}

const IRONPEAK_NON_ACE_CENTREPIECES: Readonly<Record<string, (isTwinB: boolean) => DeckDioramaInstance>> = {
  ironpeak_delve_01: buildIronpeakSmelterStack,
  ironpeak_delve_03: buildIronpeakAssayScalesKiosk,
  ironpeak_delve_05: buildIronpeakTurntableTower,
  ironpeak_delve_06: buildIronpeakBlastBoomHouse,
  ironpeak_delve_07: buildIronpeakBullionStrongbox,
};

export const ironpeakDelveDioramaFactory: DeckDioramaFactory = {
  deckId: 'ironpeak_delve',
  theme: IRONPEAK_DELVE_PROP_THEME,
  supportedKinds: SUPPORTED_KINDS,
  canBuild(kind: CentrepieceKind): boolean {
    return SUPPORTED_KINDS.includes(kind);
  },
  createCentrepiece(
    kind: CentrepieceKind,
    context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    const baseCardId = context?.tile?.cardId?.replace(/_[a-d]$/, '') ?? '';
    const showcase = baseCardId ? IRONPEAK_NON_ACE_CENTREPIECES[baseCardId] : undefined;
    if (showcase && context?.tile?.tier !== 'landmark') {
      return showcase(Boolean(context?.tile?.cardId?.endsWith('_b')));
    }

    switch (kind) {
      case 'obsidian_cooling_spire':
        return buildObsidianCoolingSpire();
      case 'magma_siphon_forge':
        return buildMagmaSiphonForge();
      case 'deep_shaft_lift':
        return buildDeepShaftLift();
      case 'runic_ward_pillar':
        return buildRunicWardPillar();
      case 'hollow_oak':
        return buildIronpeakCharredForgeStump();
      case 'grand_statue':
        return buildIronpeakBronzeHammerKing();
      case 'toll_booth':
        return buildIronpeakAssayGate();
      case 'sarcophagus':
        return buildDwarvenSarcophagus();
      case 'rift_crown':
        return buildIronpeakRiftCrown();
      default:
        return null;
    }
  },
  createFeatureProp(
    kind: TileFeatureKind,
    _context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    switch (kind) {
      case 'slag_crucible':
        return buildSlagCrucibleProp();
      case 'steam_vent':
        return buildSteamVentProp();
      default:
        return null;
    }
  },
};
