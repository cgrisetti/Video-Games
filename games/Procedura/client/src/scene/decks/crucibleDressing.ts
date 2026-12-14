import * as THREE from 'three';
import type { DeckThemeId } from '../../../../shared/protocol';
import { getMatchDeckId } from '../../art/GroundSurfaces';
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
  smooth,
  stoneBlock,
  stonePainter,
} from '../WorldProps';

export type CrucibleDressingTileKind = 'drawbridge' | 'fountain';

export interface CrucibleDressingInstance {
  readonly deckId: DeckThemeId;
  readonly tileKind: CrucibleDressingTileKind;
  readonly group: THREE.Group;
  update: (elapsed: number) => void;
  dispose: () => void;
}

class DressingBuilder {
  public readonly group = new THREE.Group();
  private readonly paintedParts: THREE.BufferGeometry[] = [];
  private readonly glowParts: THREE.BufferGeometry[] = [];
  private readonly ownedGeometries = new Set<THREE.BufferGeometry>();
  private readonly ownedMaterials = new Set<THREE.Material>();
  private readonly animators: Array<(elapsed: number) => void> = [];

  public addPainted(geo: THREE.BufferGeometry): void {
    this.paintedParts.push(geo);
  }

  public addGlow(geo: THREE.BufferGeometry): void {
    this.glowParts.push(geo);
  }

  public addCustomMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = false,
    receiveShadow = false
  ): THREE.Mesh {
    this.ownedGeometries.add(geo);
    this.ownedMaterials.add(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    this.group.add(mesh);
    return mesh;
  }

  public addAnimator(fn: (elapsed: number) => void): void {
    this.animators.push(fn);
  }

  public finalize(deckId: DeckThemeId, tileKind: CrucibleDressingTileKind): CrucibleDressingInstance {
    this.group.name = `crucible_dressing_${tileKind}_${deckId}`;
    if (this.paintedParts.length > 0) {
      const merged = fuse(this.paintedParts);
      this.ownedGeometries.add(merged);
      const mesh = new THREE.Mesh(merged, WorldProps.getPaintedMaterial());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (this.glowParts.length > 0) {
      const mergedGlow = fuse(this.glowParts);
      this.ownedGeometries.add(mergedGlow);
      const glowMesh = new THREE.Mesh(mergedGlow, WorldProps.getGlowMaterial());
      this.group.add(glowMesh);
    }
    return {
      deckId,
      tileKind,
      group: this.group,
      update: (elapsed: number) => {
        for (let i = 0; i < this.animators.length; i++) {
          this.animators[i](elapsed);
        }
      },
      dispose: () => {
        for (const g of this.ownedGeometries) g.dispose();
        for (const m of this.ownedMaterials) m.dispose();
      },
    };
  }
}

// ---- Painterly Vertex-Color Helpers (no cel outlines, grounded flush at y = 0) ----------------
function flatPainter(hex: number, seed: number, vary = 0.2, groundShade = 0.3): Painter {
  const base = C(hex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.2 + seed, y * 2.2, z * 2.2, seed);
    out.copy(base).multiplyScalar(1 - vary * 0.5 + n * vary);
    out.multiplyScalar(0.8 + smooth(-0.3, 0.9, ny) * 0.24);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(0, 0.6, y)));
  };
}

function mossyStonePainter(seed: number): Painter {
  const base = stonePainter(seed, 0.35);
  const moss = C(0x3f6f36);
  return (x, y, z, nx, ny, nz, out) => {
    base(x, y, z, nx, ny, nz, out);
    const n = fbm3(x * 1.8, y * 1.8, z * 1.8, seed + 13);
    const mossMask = smooth(0.25, 0.85, ny) * smooth(0.35, 0.65, n);
    out.lerp(moss, mossMask * 0.72);
  };
}

function forgedIronPainter(seed: number, rustHex = 0x5c3a28): Painter {
  const dark = C(0x27252b);
  const steel = C(0x5b5d66);
  const rust = C(rustHex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.4 + seed, y * 2.4, z * 2.4, seed);
    out.copy(dark).lerp(steel, 0.3 + n * 0.45);
    out.lerp(rust, smooth(0.5, 0.8, n) * 0.35);
    out.multiplyScalar(0.76 + smooth(-0.2, 0.9, ny) * 0.28);
  };
}

function glacialIcePainter(seed: number): Painter {
  const deep = C(0x164e78);
  const bright = C(0x93d9fa);
  const rime = C(0xeef8ff);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.7, y * 1.4, z * 1.7, seed);
    out.copy(deep).lerp(bright, smooth(0.15, 0.88, n * 0.55 + smooth(0, 3.2, y) * 0.48));
    out.lerp(rime, smooth(0.35, 0.92, ny) * 0.38);
  };
}

function tidalMarblePainter(seed: number): Painter {
  const ivory = C(0xd6d2c4);
  const seaTeal = C(0x3b7670);
  const slime = C(0x285a53);
  return (x, y, z, _nx, ny, _nz, out) => {
    const vein = fbm3(x * 2.0, y * 1.6, z * 2.0, seed);
    out.copy(ivory).lerp(seaTeal, smooth(0.45, 0.78, vein) * 0.6);
    out.lerp(slime, (1 - smooth(0.15, 1.35, y)) * 0.55);
    out.multiplyScalar(0.8 + smooth(-0.2, 0.9, ny) * 0.22);
  };
}

function glowGradient(lowHex: number, highHex: number, y0: number, y1: number): Painter {
  const lo = C(lowHex);
  const hi = C(highHex);
  return (_x, y, _z, _nx, _ny, _nz, out) => {
    out.copy(lo).lerp(hi, smooth(y0, y1, y));
  };
}

function boxGeo(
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

function cylGeo(
  rTop: number,
  rBot: number,
  h: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  seg = 8,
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

function coneGeo(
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

function paintedBlock(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  seed: number,
  rot = 0
): THREE.BufferGeometry {
  return paint(stoneBlock(w, h, d, x, y, z, rot, seed), p, false);
}

function paintedBriarTuft(
  r: number,
  x: number,
  y: number,
  z: number,
  p: Painter,
  seed: number
): THREE.BufferGeometry {
  return paint(canopyLobe(x, y, z, r, 0.75, seed), p);
}

// ============================================================================
// 1. EMERALD WEALD: Mossy Carved Stone Lanterns & Briar Arches
// ============================================================================
function addMossyCarvedStoneLantern(
  b: DressingBuilder,
  x: number,
  z: number,
  seed: number,
  scale = 1
): void {
  const stone = mossyStonePainter(seed);
  const bronze = flatPainter(0x6f7a55, seed + 5, 0.18, 0.25);
  const glow = glowGradient(0xd97706, 0x86efac, 1.3 * scale, 2.2 * scale);

  b.addPainted(paintedBlock(0.95 * scale, 0.36 * scale, 0.95 * scale, x, 0.18 * scale, z, stone, seed));
  b.addPainted(cylGeo(0.24 * scale, 0.32 * scale, 1.05 * scale, x, 0.88 * scale, z, stone, 6));
  b.addPainted(paintedBlock(0.72 * scale, 0.18 * scale, 0.72 * scale, x, 1.46 * scale, z, stone, seed + 2));

  // Corner mullions of lantern housing
  for (const [ox, oz] of [
    [-0.22, -0.22],
    [0.22, -0.22],
    [-0.22, 0.22],
    [0.22, 0.22],
  ]) {
    b.addPainted(
      boxGeo(
        0.09 * scale,
        0.54 * scale,
        0.09 * scale,
        x + ox * scale,
        1.82 * scale,
        z + oz * scale,
        bronze
      )
    );
  }
  b.addPainted(coneGeo(0.62 * scale, 0.44 * scale, x, 2.31 * scale, z, stone, 4, 0, 0, Math.PI / 4));
  b.addGlow(cylGeo(0.18 * scale, 0.18 * scale, 0.42 * scale, x, 1.82 * scale, z, glow, 6));
}

function addBriarArch(
  b: DressingBuilder,
  cx: number,
  cz: number,
  span: number,
  yaw: number,
  seed: number
): void {
  const stone = mossyStonePainter(seed);
  const bark = flatPainter(0x4b3320, seed + 11, 0.25, 0.35);
  const foliage = flatPainter(0x3f7a38, seed + 19, 0.28, 0.1);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const half = span * 0.5;

  const worldPt = (lx: number, lz: number): [number, number] => [
    cx + lx * cos - lz * sin,
    cz + lx * sin + lz * cos,
  ];

  for (const side of [-1, 1]) {
    const [px, pz] = worldPt(side * half, 0);
    b.addPainted(paintedBlock(1.25, 0.55, 1.25, px, 0.275, pz, stone, seed + side * 3));
    const post = cylGeo(0.32, 0.44, 4.1, px, 2.5, pz, bark, 7, 0, side * 0.08, yaw);
    b.addPainted(post);
    // Briar thorn cluster wrapping column
    const wrap = paintedBriarTuft(0.58, px, 2.9, pz, foliage, seed + 30 + side);
    b.addPainted(wrap);
  }

  // Overhead gnarled arch beam + hanging briar foliage tufts (high enough for clear visibility)
  const archSpan = span + 0.6;
  const beam = cylGeo(0.24, 0.24, archSpan, cx, 4.65, cz, bark, 7, 0, Math.PI / 2, yaw);
  b.addPainted(beam);
  for (let i = -2; i <= 2; i++) {
    const [fx, fz] = worldPt(i * (span * 0.18), (i % 2) * 0.2);
    const tuft = paintedBriarTuft(0.55 + (Math.abs(i) === 1 ? 0.15 : 0), fx, 4.75 + (i === 0 ? 0.22 : 0), fz, foliage, seed + 50 + i);
    b.addPainted(tuft);
  }
}

function buildEmeraldWealdDressing(
  b: DressingBuilder,
  tileKind: CrucibleDressingTileKind
): void {
  if (tileKind === 'drawbridge') {
    const lanternPos: [number, number][] = [
      [-10.4, -10.4],
      [10.4, -10.4],
      [-10.4, 10.4],
      [10.4, 10.4],
    ];
    lanternPos.forEach(([lx, lz], i) => addMossyCarvedStoneLantern(b, lx, lz, 101 + i * 7, 1.12));

    // Briar arches framing the N and S Crucible spur approaches (high overhead, clear floor)
    addBriarArch(b, 0, -23.6, 13.6, 0, 201);
    addBriarArch(b, 0, 23.6, 13.6, 0, 211);

    // Mossy carved chasm rim kerbs on outer flanks
    const stone = mossyStonePainter(230);
    for (const sx of [-7.9, 7.9]) {
      for (const sz of [-11.5, 11.5, -26.2, 26.2]) {
        b.addPainted(paintedBlock(0.7, 0.5, 2.4, sx, 0.25, sz, stone, Math.abs(sx * 10 + sz)));
      }
    }
  } else {
    const lanternPos: [number, number][] = [
      [-11.6, -11.6],
      [11.6, -11.6],
      [-11.6, 11.6],
      [11.6, 11.6],
    ];
    lanternPos.forEach(([lx, lz], i) => addMossyCarvedStoneLantern(b, lx, lz, 301 + i * 9, 1.05));

    // Diagonal briar arches framing the sanctuary corner bastions
    addBriarArch(b, -15.2, -15.2, 6.2, -Math.PI / 4, 341);
    addBriarArch(b, 15.2, -15.2, 6.2, Math.PI / 4, 351);
    addBriarArch(b, -15.2, 15.2, 6.2, Math.PI / 4, 361);
    addBriarArch(b, 15.2, 15.2, 6.2, -Math.PI / 4, 371);
  }
}

// ============================================================================
// 2. IRONPEAK DELVE: Magma-Moat Glow Perimeter, Slag Grates & Iron-Chain Forge Pillars
// ============================================================================
function addSlagGrate(b: DressingBuilder, x: number, y: number, z: number, seed: number): void {
  const iron = forgedIronPainter(seed);
  const emberGlow = glowGradient(0xc2410c, 0xfbbf24, y - 0.05, y + 0.06);

  // Glowing ember bed flush with the tile deck
  b.addGlow(boxGeo(2.3, 0.04, 2.3, x, y + 0.01, z, emberGlow));
  // Outer iron grate frame + cross-bars
  b.addPainted(boxGeo(2.55, 0.08, 0.24, x, y + 0.04, z - 1.15, iron));
  b.addPainted(boxGeo(2.55, 0.08, 0.24, x, y + 0.04, z + 1.15, iron));
  b.addPainted(boxGeo(0.24, 0.08, 2.1, x - 1.15, y + 0.04, z, iron));
  b.addPainted(boxGeo(0.24, 0.08, 2.1, x + 1.15, y + 0.04, z, iron));
  for (const offset of [-0.55, 0, 0.55]) {
    b.addPainted(boxGeo(2.15, 0.07, 0.14, x, y + 0.045, z + offset, iron));
    b.addPainted(boxGeo(0.14, 0.07, 2.15, x + offset, y + 0.045, z, iron));
  }
}

function addIronChainForgePillar(
  b: DressingBuilder,
  x: number,
  z: number,
  chainToX: number,
  chainToZ: number,
  seed: number
): void {
  const iron = forgedIronPainter(seed);
  const brass = flatPainter(0xb46936, seed + 3, 0.18, 0.2);
  const ember = glowGradient(0xd97706, 0xfef08a, 3.0, 3.8);

  // Stepped forge bollard pillar + glowing ember crown
  b.addPainted(cylGeo(0.75, 0.92, 0.45, x, 0.225, z, iron, 8));
  b.addPainted(cylGeo(0.42, 0.52, 2.6, x, 1.72, z, iron, 8));
  b.addPainted(cylGeo(0.68, 0.48, 0.35, x, 3.15, z, brass, 8));
  b.addGlow(cylGeo(0.32, 0.38, 0.45, x, 3.48, z, ember, 6));

  // Draped iron chain links spanning between pillar top and anchor point
  const dx = chainToX - x;
  const dz = chainToZ - z;
  const dist = Math.hypot(dx, dz);
  const links = Math.max(4, Math.min(10, Math.round(dist * 0.9)));
  const yaw = Math.atan2(dx, dz);
  for (let i = 1; i < links; i++) {
    const t = i / links;
    const sag = Math.sin(t * Math.PI) * 0.95;
    const lx = x + dx * t;
    const lz = z + dz * t;
    const ly = 2.95 - sag;
    b.addPainted(boxGeo(0.2, 0.16, 0.42, lx, ly, lz, iron, yaw, (i % 2) * 0.7));
  }
}

function buildIronpeakDelveDressing(
  b: DressingBuilder,
  tileKind: CrucibleDressingTileKind
): void {
  const magmaMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    emissive: 0xff4500,
    emissiveIntensity: 1.45,
    roughness: 0.4,
    metalness: 0.1,
  });

  if (tileKind === 'drawbridge') {
    // Magma-moat glow perimeter running inside the N-S chasm channels & edge borders
    const northMoat = new THREE.BoxGeometry(13.8, 0.08, 7.2);
    northMoat.translate(0, 0.16, -27.6);
    b.addCustomMesh(northMoat, magmaMat);

    const southMoat = new THREE.BoxGeometry(13.8, 0.08, 7.2);
    southMoat.translate(0, 0.16, 27.6);
    b.addCustomMesh(southMoat, magmaMat);

    for (const sideX of [-7.1, 7.1]) {
      const strip = new THREE.BoxGeometry(0.95, 0.08, 58);
      strip.translate(sideX, 0.16, 0);
      b.addCustomMesh(strip, magmaMat);
    }

    // Glowing slag grates flush on the W/E abutments & N/S spurs
    for (const [gx, gy, gz] of [
      [-15.2, 0.42, -5.0],
      [-15.2, 0.42, 5.0],
      [15.2, 0.42, -5.0],
      [15.2, 0.42, 5.0],
      [-5.0, 0.39, -16.0],
      [5.0, 0.39, -16.0],
      [-5.0, 0.39, 16.0],
      [5.0, 0.39, 16.0],
    ] as const) {
      addSlagGrate(b, gx, gy, gz, Math.abs(gx * 5 + gz));
    }

    // Iron-chain forge pillars around the 4 gatehouse pylons
    addIronChainForgePillar(b, -10.6, -10.6, -13.2, -13.2, 401);
    addIronChainForgePillar(b, 10.6, -10.6, 13.2, -13.2, 407);
    addIronChainForgePillar(b, -10.6, 10.6, -13.2, 13.2, 413);
    addIronChainForgePillar(b, 10.6, 10.6, 13.2, 13.2, 419);
  } else {
    // Fountain magma-moat perimeter segments + slag grates + forge chain pillars
    const moatRing = new THREE.RingGeometry(14.55, 15.25, 32);
    moatRing.rotateX(-Math.PI / 2);
    moatRing.translate(0, 0.075, 0);
    b.addCustomMesh(moatRing, magmaMat);

    for (const [gx, gz] of [
      [-10.2, -10.2],
      [10.2, -10.2],
      [-10.2, 10.2],
      [10.2, 10.2],
    ]) {
      addSlagGrate(b, gx, 0.08, gz, Math.abs(gx + gz * 3));
    }

    addIronChainForgePillar(b, -13.6, -13.6, -16.2, -16.2, 441);
    addIronChainForgePillar(b, 13.6, -13.6, 16.2, -16.2, 447);
    addIronChainForgePillar(b, -13.6, 13.6, -16.2, 16.2, 453);
    addIronChainForgePillar(b, 13.6, 13.6, 16.2, 16.2, 459);
  }

  b.addAnimator((elapsed: number) => {
    magmaMat.emissiveIntensity = 1.35 + Math.sin(elapsed * 2.6) * 0.25;
  });
}

// ============================================================================
// 3. FROSTPEAK SPIRE: Frozen Crystalline Chasm Rim, Glacial Spire Ribs & Frost-Mist Braziers
// ============================================================================
function addFrostCrystalCluster(
  b: DressingBuilder,
  x: number,
  z: number,
  seed: number,
  scale = 1
): void {
  const ice = glacialIcePainter(seed);
  const glow = glowGradient(0x0284c7, 0xcffafe, 0.2, 1.8 * scale);
  b.addPainted(coneGeo(0.45 * scale, 1.85 * scale, x, 0.9 * scale, z, ice, 5, 0.1, -0.08, seed));
  b.addPainted(coneGeo(0.32 * scale, 1.35 * scale, x + 0.36 * scale, 0.65 * scale, z + 0.24 * scale, ice, 5, -0.22, 0.28, seed + 2));
  b.addGlow(coneGeo(0.26 * scale, 1.05 * scale, x - 0.3 * scale, 0.52 * scale, z - 0.22 * scale, glow, 5, 0.2, -0.24, seed + 4));
}

function addGlacialSpireRib(
  b: DressingBuilder,
  x: number,
  z: number,
  yaw: number,
  seed: number
): void {
  const ice = glacialIcePainter(seed);
  const iron = forgedIronPainter(seed + 5, 0x475569);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  // Stepped alpine stone/iron anchor + 3 curving rib segments leaning inward
  b.addPainted(paintedBlock(1.4, 0.45, 1.4, x, 0.225, z, iron, seed));
  for (let i = 0; i < 3; i++) {
    const lean = 0.14 + i * 0.18;
    const h = 1.45 - i * 0.12;
    const dist = i * 0.38;
    const rx = x + dist * cos;
    const rz = z + dist * sin;
    const ry = 0.95 + i * 1.15;
    b.addPainted(boxGeo(0.54 - i * 0.08, h, 0.48 - i * 0.06, rx, ry, rz, ice, yaw, -lean));
  }
}

function addFrostMistBrazier(
  b: DressingBuilder,
  x: number,
  z: number,
  seed: number
): void {
  const iron = forgedIronPainter(seed, 0x64748b);
  const frostGlow = glowGradient(0x06b6d4, 0xe0f2fe, 1.1, 2.0);

  b.addPainted(cylGeo(0.56, 0.72, 0.34, x, 0.17, z, iron, 8));
  b.addPainted(cylGeo(0.24, 0.32, 0.85, x, 0.72, z, iron, 6));
  b.addPainted(cylGeo(0.68, 0.34, 0.38, x, 1.24, z, iron, 8));
  b.addGlow(coneGeo(0.34, 0.78, x, 1.72, z, frostGlow, 6));

  // Rising translucent frost-mist ring
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const mistGeo = new THREE.TorusGeometry(0.62, 0.09, 8, 18);
  mistGeo.rotateX(Math.PI / 2);
  const mistMesh = b.addCustomMesh(mistGeo, mistMat);
  mistMesh.position.set(x, 1.75, z);

  const phase = (seed % 11) / 11;
  b.addAnimator((elapsed: number) => {
    const t = (elapsed * 0.36 + phase) % 1;
    mistMesh.position.y = 1.45 + t * 2.1;
    const s = 0.75 + t * 0.85;
    mistMesh.scale.set(s, 1, s);
    mistMat.opacity = Math.sin(t * Math.PI) * 0.4;
  });
}

function buildFrostpeakSpireDressing(
  b: DressingBuilder,
  tileKind: CrucibleDressingTileKind
): void {
  if (tileKind === 'drawbridge') {
    // Frozen crystalline chasm rim lining the N-S chasm edges
    for (const sx of [-8.0, 8.0]) {
      for (const sz of [-27.5, -24.5, -11.4, 11.4, 24.5, 27.5]) {
        addFrostCrystalCluster(b, sx, sz, Math.abs(sx * 7 + sz * 3), 1.05);
      }
    }
    // Glacial spire ribs framing the 4 gatehouse corners
    addGlacialSpireRib(b, -15.6, -15.6, Math.PI / 4, 511);
    addGlacialSpireRib(b, 15.6, -15.6, (3 * Math.PI) / 4, 517);
    addGlacialSpireRib(b, -15.6, 15.6, -Math.PI / 4, 523);
    addGlacialSpireRib(b, 15.6, 15.6, (-3 * Math.PI) / 4, 529);

    // Frost-mist braziers near the inner Crucible rim
    addFrostMistBrazier(b, -10.5, -10.5, 541);
    addFrostMistBrazier(b, 10.5, -10.5, 544);
    addFrostMistBrazier(b, -10.5, 10.5, 547);
    addFrostMistBrazier(b, 10.5, 10.5, 550);
  } else {
    // Fountain crystalline courtyard rim + glacial spire ribs + frost-mist braziers
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      addFrostCrystalCluster(b, Math.cos(ang) * 15.3, Math.sin(ang) * 15.3, 560 + i * 5, 0.9);
    }
    addGlacialSpireRib(b, -14.8, -14.8, Math.PI / 4, 581);
    addGlacialSpireRib(b, 14.8, -14.8, (3 * Math.PI) / 4, 587);
    addGlacialSpireRib(b, -14.8, 14.8, -Math.PI / 4, 593);
    addGlacialSpireRib(b, 14.8, 14.8, (-3 * Math.PI) / 4, 599);

    addFrostMistBrazier(b, -11.5, -11.5, 601);
    addFrostMistBrazier(b, 11.5, -11.5, 604);
    addFrostMistBrazier(b, -11.5, 11.5, 607);
    addFrostMistBrazier(b, 11.5, 11.5, 610);
  }
}

// ============================================================================
// 4. SUNKEN EMPIRE: Flooded Tidal Marble Plinths, Barnacle-Crusted Gilt Columns & Shimmering Water Plane
// ============================================================================
function addBarnacleGiltColumn(
  b: DressingBuilder,
  x: number,
  z: number,
  seed: number,
  height = 3.2
): void {
  const marble = tidalMarblePainter(seed);
  const gilt = flatPainter(0xd9a441, seed + 7, 0.16, 0.2);
  const barnacle = flatPainter(0xdad4be, seed + 13, 0.22, 0.1);
  const pearlGlow = glowGradient(0x0d9488, 0x5eead4, height + 0.3, height + 1.0);

  // Flooded tidal marble plinth
  b.addPainted(paintedBlock(1.65, 0.42, 1.65, x, 0.21, z, marble, seed));
  b.addPainted(paintedBlock(1.22, 0.28, 1.22, x, 0.56, z, marble, seed + 1));

  // Gilt collar + fluted marble shaft + gilt capital
  b.addPainted(cylGeo(0.46, 0.52, 0.22, x, 0.81, z, gilt, 10));
  b.addPainted(cylGeo(0.38, 0.42, height - 0.9, x, 0.92 + (height - 0.9) * 0.5, z, marble, 10));
  b.addPainted(cylGeo(0.58, 0.4, 0.32, x, height + 0.16, z, gilt, 8));

  // Barnacle clusters encrusting the tidal lower shaft
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + seed * 0.3;
    const bx = x + Math.cos(ang) * 0.42;
    const bz = z + Math.sin(ang) * 0.42;
    const barnGeo = blob(0.18, 1, 0.85, 1, 0.25, 2.2, seed + 20 + i);
    barnGeo.translate(bx, 0.92 + (i % 2) * 0.28, bz);
    b.addPainted(paint(barnGeo, barnacle));
  }
  b.addGlow(coneGeo(0.24, 0.56, x, height + 0.58, z, pearlGlow, 6));
}

function buildSunkenEmpireDressing(
  b: DressingBuilder,
  tileKind: CrucibleDressingTileKind
): void {
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x0f766e,
    emissiveIntensity: 0.35,
    roughness: 0.14,
    metalness: 0.35,
    transparent: true,
    opacity: 0.56,
  });

  if (tileKind === 'drawbridge') {
    // Shallow shimmering tidal water plane across the chasm floor
    const waterGeo = new THREE.PlaneGeometry(15.2, 62.0, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    waterGeo.translate(0, 0.21, 0);
    const waterMesh = b.addCustomMesh(waterGeo, waterMat);

    // Flooded tidal marble plinths + barnacle-crusted gilt columns
    addBarnacleGiltColumn(b, -10.5, -10.5, 701, 3.4);
    addBarnacleGiltColumn(b, 10.5, -10.5, 707, 3.4);
    addBarnacleGiltColumn(b, -10.5, 10.5, 713, 3.4);
    addBarnacleGiltColumn(b, 10.5, 10.5, 719, 3.4);
    addBarnacleGiltColumn(b, -9.8, -24.2, 725, 2.8);
    addBarnacleGiltColumn(b, 9.8, -24.2, 731, 2.8);
    addBarnacleGiltColumn(b, -9.8, 24.2, 737, 2.8);
    addBarnacleGiltColumn(b, 9.8, 24.2, 743, 2.8);

    b.addAnimator((elapsed: number) => {
      waterMat.opacity = 0.5 + Math.sin(elapsed * 2.1) * 0.08;
      waterMat.emissiveIntensity = 0.3 + Math.sin(elapsed * 1.7) * 0.1;
      waterMesh.position.y = Math.sin(elapsed * 1.4) * 0.015;
    });
  } else {
    // Shallow shimmering tidal water apron around the Fountain courtyard perimeter
    const waterGeo = new THREE.RingGeometry(7.5, 15.3, 36);
    waterGeo.rotateX(-Math.PI / 2);
    waterGeo.translate(0, 0.085, 0);
    const waterMesh = b.addCustomMesh(waterGeo, waterMat);

    addBarnacleGiltColumn(b, -11.5, -11.5, 761, 3.1);
    addBarnacleGiltColumn(b, 11.5, -11.5, 767, 3.1);
    addBarnacleGiltColumn(b, -11.5, 11.5, 773, 3.1);
    addBarnacleGiltColumn(b, 11.5, 11.5, 779, 3.1);

    b.addAnimator((elapsed: number) => {
      waterMat.opacity = 0.44 + Math.sin(elapsed * 2.0) * 0.07;
      waterMat.emissiveIntensity = 0.28 + Math.sin(elapsed * 1.6) * 0.09;
      waterMesh.position.y = Math.sin(elapsed * 1.3) * 0.01;
    });
  }

  // Keep reference to noise3 so tree-shaking/lint stay clean if unused elsewhere
  void noise3;
}

/**
 * Builds painterly-PBR realm dressing for the (0,0) Crucible (`drawbridge`) or team `fountain`
 * tiles based on the active match deck ID (defaults to `getMatchDeckId() ?? 'emerald_weald'`).
 * Zero collision or gameplay changes; all owned GPU geometries and materials dispose cleanly.
 */
export function createCrucibleDressing(
  tileKind: CrucibleDressingTileKind,
  deckId?: DeckThemeId | null
): CrucibleDressingInstance {
  const resolvedDeck: DeckThemeId = deckId ?? getMatchDeckId() ?? 'emerald_weald';
  const builder = new DressingBuilder();

  switch (resolvedDeck) {
    case 'ironpeak_delve':
      buildIronpeakDelveDressing(builder, tileKind);
      break;
    case 'frostpeak_spire':
      buildFrostpeakSpireDressing(builder, tileKind);
      break;
    case 'sunken_empire':
      buildSunkenEmpireDressing(builder, tileKind);
      break;
    case 'emerald_weald':
    default:
      buildEmeraldWealdDressing(builder, tileKind);
      break;
  }

  return builder.finalize(resolvedDeck, tileKind);
}
