import * as THREE from 'three';
import type { TileFeatureKind } from '../../../../shared/protocol';
import type { CentrepieceKind } from '../../../../shared/tileFeatures';
import {
  C,
  type Painter,
  WorldProps,
  blob,
  fbm3,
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

export const FROSTPEAK_SPIRE_PROP_THEME: DeckPropTheme = {
  deckId: 'frostpeak_spire',
  primaryColor: 0x38bdf8,
  secondaryColor: 0x1e3a5f,
  accentColor: 0xe0f2fe,
  emissiveColor: 0x67e8f9,
  stoneTint: 0x64748b,
  woodTint: 0x5c4d42,
  foliageTint: 0x4b7470,
  metalTint: 0x94a3b8,
};

const SUPPORTED_KINDS: readonly CentrepieceKind[] = [
  'hearthfire_beacon',
  'dragonslayer_ballista',
  'gale_rider_shrine',
  'frost_ward_monolith',
  'hollow_oak',
  'grand_statue',
  'toll_booth',
  'sarcophagus',
  'rift_crown',
];

// ---- Painterly PBR helpers (no cel-shading, grounded flush at y = 0) -------------------------

function alpineStonePainter(seed: number, rimeMix = 0.55): Painter {
  const base = stonePainter(seed, 0.35);
  const slate = C(0x526275);
  const rime = C(0xdceeff);
  return (x, y, z, nx, ny, nz, out) => {
    base(x, y, z, nx, ny, nz, out);
    out.lerp(slate, 0.42);
    const frostMask =
      smooth(0.28, 0.88, ny) * smooth(0.32, 0.7, fbm3(x * 1.4, y * 1.4, z * 1.4, seed + 17));
    out.lerp(rime, frostMask * rimeMix);
  };
}

function forgedIronPainter(seed: number): Painter {
  const darkIron = C(0x2e3642);
  const steel = C(0x64748b);
  const frost = C(0xcbd5e1);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.2, y * 2.2, z * 2.2, seed);
    out.copy(darkIron).lerp(steel, 0.35 + n * 0.45);
    out.lerp(frost, smooth(0.45, 0.95, ny) * 0.28);
    out.multiplyScalar(0.78 + smooth(0, 0.7, y) * 0.25);
  };
}

function weatheredTimberPainter(seed: number): Painter {
  const darkWood = C(0x3b2d23);
  const paleWood = C(0x78624d);
  const snow = C(0xdce8f5);
  return (x, y, z, _nx, ny, _nz, out) => {
    const grain = noise3(x * 1.8 + seed, y * 6.5, z * 1.8, seed);
    out.copy(darkWood).lerp(paleWood, 0.35 + grain * 0.65);
    out.lerp(snow, smooth(0.55, 0.95, ny) * 0.3);
    out.multiplyScalar(0.75 + smooth(0, 0.8, y) * 0.25);
  };
}

function glacialIcePainter(seed: number, deepHex = 0x164e78, brightHex = 0xa5e6ff): Painter {
  const deep = C(deepHex);
  const bright = C(brightHex);
  const crest = C(0xf0f9ff);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.7, y * 1.3, z * 1.7, seed);
    out.copy(deep).lerp(bright, smooth(0.1, 0.9, n * 0.55 + smooth(0, 3.8, y) * 0.5));
    out.lerp(crest, smooth(0.4, 0.95, ny) * 0.35);
  };
}

const frostpeakPainterlyMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getFrostpeakPainterlyMaterial(roughness = 0.78, metalness = 0.1): THREE.MeshStandardMaterial {
  // Quantize into 3 canonical painterly PBR presets (stone/wood, glacial ice, forged metal)
  // so geometries share GPU shader programs and brush textures cleanly.
  const bucket =
    metalness >= 0.35
      ? { key: 'metal', r: 0.46, m: 0.72 }
      : roughness < 0.4
        ? { key: 'ice', r: 0.24, m: 0.16 }
        : { key: 'stone', r: 0.8, m: 0.08 };
  let mat = frostpeakPainterlyMatCache.get(bucket.key);
  if (!mat) {
    const base = WorldProps.getPaintedMaterial();
    mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: base.map,
      normalMap: base.normalMap,
      roughness: bucket.r,
      metalness: bucket.m,
    });
    mat.envMapIntensity = 0.45;
    mat.userData.sharedMaterial = true;
    frostpeakPainterlyMatCache.set(bucket.key, mat);
  }
  return mat;
}

function paintedPbrMesh(geo: THREE.BufferGeometry, roughness = 0.78, metalness = 0.1): THREE.Mesh {
  const mat = getFrostpeakPainterlyMaterial(roughness, metalness);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function glowPbrMesh(
  geo: THREE.BufferGeometry,
  color: number,
  emissive: number,
  emissiveIntensity = 1.35,
  opacity = 1
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.28,
    metalness: 0.1,
    transparent: opacity < 1,
    opacity,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function makeOctagonPlinth(radius: number, height: number, seed: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius * 0.92, radius, height, 8, 1);
  geo.translate(0, height / 2, 0);
  paint(geo, alpineStonePainter(seed, 0.65), false);
  return paintedPbrMesh(geo, 0.82, 0.06);
}

// ---- 1. Hearthfire Beacon -------------------------------------------------------------------
/**
 * Stone alpine watchtower brazier blazing with warm golden-orange flame,
 * iron shields & flickering hearth glow (flush at y = 0).
 */
function buildHearthfireBeacon(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Frost-rimmed alpine watchtower plinth & masonry drum grounded at y = 0
  group.add(makeOctagonPlinth(2.3, 0.34, 701));

  const towerDrum = new THREE.CylinderGeometry(1.18, 1.48, 1.25, 8, 2);
  towerDrum.translate(0, 0.34 + 0.625, 0);
  paint(towerDrum, alpineStonePainter(702, 0.5), false);
  group.add(paintedPbrMesh(towerDrum, 0.8, 0.08));

  // Flared wrought-iron brazier cauldron rim
  const bowlGeo = new THREE.CylinderGeometry(1.42, 0.95, 0.65, 10, 1);
  bowlGeo.translate(0, 1.85, 0);
  paint(bowlGeo, forgedIronPainter(703), false);
  group.add(paintedPbrMesh(bowlGeo, 0.52, 0.68));

  const rimGeo = new THREE.TorusGeometry(1.42, 0.1, 7, 16);
  rimGeo.rotateX(Math.PI / 2);
  rimGeo.translate(0, 2.16, 0);
  paint(rimGeo, forgedIronPainter(704));
  group.add(paintedPbrMesh(rimGeo, 0.48, 0.72));

  // Four iron heraldic shields mounted around the watchtower drum
  const shieldPainter: Painter = (x, y, z, _nx, ny, _nz, out) => {
    const rim = Math.abs(x) > 0.36 || y > 0.38 || y < -0.35;
    out.copy(rim ? C(0x94a3b8) : C(0x7c2d12));
    if (!rim && Math.abs(x) < 0.1 && Math.abs(z) >= 0) {
      out.lerp(C(0xd97706), 0.7);
    }
    out.multiplyScalar(0.8 + smooth(-0.3, 0.8, ny) * 0.25);
  };
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const shieldPivot = new THREE.Group();
    shieldPivot.position.set(Math.cos(ang) * 1.36, 1.05, Math.sin(ang) * 1.36);
    shieldPivot.rotation.y = -ang + Math.PI / 2;

    const plate = new THREE.BoxGeometry(0.86, 0.98, 0.12, 3, 3, 1);
    sculpt(plate, (v) => {
      if (v.y < -0.15) v.x *= 1 - (-0.15 - v.y) * 1.25;
      v.z += (1 - Math.abs(v.x) * 1.2) * 0.05;
    });
    paint(plate, shieldPainter, false);
    const boss = new THREE.SphereGeometry(0.14, 8, 6);
    boss.scale(1, 1, 0.55);
    boss.translate(0, 0.05, 0.09);
    paint(boss, (_x, _y, _z, _nx, _ny, _nz, out) => out.setHex(0xeab308));
    shieldPivot.add(paintedPbrMesh(plate, 0.45, 0.72), paintedPbrMesh(boss, 0.35, 0.8));
    group.add(shieldPivot);
  }

  // Glowing coal bed + sculpted golden-orange flame cluster
  const emberBedGeo = new THREE.CylinderGeometry(1.22, 1.22, 0.18, 12);
  emberBedGeo.translate(0, 2.08, 0);
  const emberMesh = glowPbrMesh(emberBedGeo, 0xf97316, 0xea580c, 1.5);
  group.add(emberMesh);

  const flameGroup = new THREE.Group();
  flameGroup.position.set(0, 2.14, 0);
  const flameTongues: { mesh: THREE.Mesh; speed: number; phase: number; baseH: number }[] = [];
  const tongueConfigs: [number, number, number, number, number][] = [
    [0, 0, 0.58, 1.85, 0.0],
    [0.42, 0.28, 0.36, 1.25, 1.4],
    [-0.4, 0.32, 0.34, 1.15, 2.6],
    [0.24, -0.42, 0.32, 1.05, 3.8],
    [-0.3, -0.35, 0.3, 0.98, 5.1],
  ];
  for (const [fx, fz, r, h, phase] of tongueConfigs) {
    const fg = new THREE.ConeGeometry(r, h, 7, 4);
    fg.translate(0, h / 2, 0);
    sculpt(fg, (v) => {
      const t = v.y / h;
      v.x += Math.sin(t * 5 + phase) * r * 0.28 * t;
      v.z += Math.cos(t * 4 + phase * 1.4) * r * 0.24 * t;
    });
    const fm = glowPbrMesh(
      fg,
      phase === 0 ? 0xfde047 : 0xfb923c,
      phase === 0 ? 0xf59e0b : 0xea580c,
      phase === 0 ? 1.8 : 1.45
    );
    fm.position.set(fx, 0, fz);
    flameGroup.add(fm);
    flameTongues.push({ mesh: fm, speed: 5.5 + phase * 0.7, phase, baseH: 1.0 });
  }
  group.add(flameGroup);

  // Rising golden sparks
  const sparks: { mesh: THREE.Mesh; ang: number; rad: number; phase: number }[] = [];
  const sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
  for (let i = 0; i < 6; i++) {
    const sm = glowPbrMesh(sparkGeo, 0xfef08a, 0xf97316, 1.9);
    const ang = (i / 6) * Math.PI * 2;
    const rad = 0.35 + (i % 3) * 0.25;
    const phase = i * 1.1;
    const life = phase % 1;
    sm.position.set(
      Math.cos(ang) * rad * (0.6 + life * 0.8),
      2.25 + life * 1.85,
      Math.sin(ang) * rad * (0.6 + life * 0.8)
    );
    group.add(sm);
    sparks.push({ mesh: sm, ang, rad, phase });
  }

  // Subtle warm hearth glow halo on snow base
  const haloGeo = new THREE.RingGeometry(1.6, 2.45, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.32,
    roughness: 0.4,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 0.04;
  group.add(halo);

  return {
    group,
    update(elapsed: number) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7.2);
      (emberMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.25 + pulse * 0.55;
      haloMat.opacity = 0.24 + pulse * 0.14;
      for (const ft of flameTongues) {
        const s = 0.88 + 0.18 * Math.sin(elapsed * ft.speed + ft.phase);
        ft.mesh.scale.set(1 + (1 - s) * 0.25, s, 1 + (1 - s) * 0.25);
        ft.mesh.rotation.z = Math.sin(elapsed * 3.4 + ft.phase) * 0.08;
      }
      for (const sp of sparks) {
        const life = ((elapsed * 0.7 + sp.phase) % 1);
        const angle = sp.ang + elapsed * 0.9;
        sp.mesh.position.set(
          Math.cos(angle) * sp.rad * (0.6 + life * 0.8),
          2.25 + life * 1.85,
          Math.sin(angle) * sp.rad * (0.6 + life * 0.8)
        );
        sp.mesh.scale.setScalar(Math.max(0.15, 1 - life * 0.8));
      }
    },
  };
}

// ---- 2. Dragonslayer Ballista ---------------------------------------------------------------
/**
 * Massive timber-and-iron siege harpoon launcher mounted on a frost-rimed stone bastion
 * with slowly sweeping aim & glowing harpoon tip (flush at y = 0).
 */
function buildDragonslayerBallista(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Frost-rimed stone bastion base at y = 0
  group.add(makeOctagonPlinth(2.45, 0.36, 711));
  const pedestal = new THREE.CylinderGeometry(1.65, 1.95, 0.62, 8, 1);
  pedestal.translate(0, 0.36 + 0.31, 0);
  paint(pedestal, alpineStonePainter(712, 0.6), false);
  group.add(paintedPbrMesh(pedestal, 0.82, 0.08));

  // Iron turntable track
  const ringTrack = new THREE.CylinderGeometry(1.42, 1.48, 0.16, 16);
  ringTrack.translate(0, 1.06, 0);
  paint(ringTrack, forgedIronPainter(713), false);
  group.add(paintedPbrMesh(ringTrack, 0.48, 0.75));

  // Corner timber-and-iron bastion bollards
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const bollard = stoneBlock(0.42, 0.82, 0.42, Math.cos(a) * 1.92, 0.36, Math.sin(a) * 1.92, a, 714 + i);
    paint(bollard, alpineStonePainter(715 + i, 0.7), false);
    group.add(paintedPbrMesh(bollard, 0.82, 0.06));
  }

  // Sweeping siege carriage pivot
  const turretPivot = new THREE.Group();
  turretPivot.position.set(0, 1.14, 0);

  // Timber chassis yoke & heavy stock
  const yoke = new THREE.BoxGeometry(1.15, 0.28, 1.15);
  yoke.translate(0, 0.14, 0);
  paint(yoke, weatheredTimberPainter(720), false);
  turretPivot.add(paintedPbrMesh(yoke, 0.76, 0.08));

  const stock = new THREE.BoxGeometry(0.46, 0.36, 3.0);
  stock.translate(0, 0.56, 0.2);
  paint(stock, weatheredTimberPainter(721), false);
  turretPivot.add(paintedPbrMesh(stock, 0.75, 0.1));

  // Iron riser brackets & rear crank winch
  const riser = new THREE.BoxGeometry(0.62, 0.52, 0.75);
  riser.translate(0, 0.36, 0);
  paint(riser, forgedIronPainter(722), false);
  turretPivot.add(paintedPbrMesh(riser, 0.48, 0.72));

  const winchWheel = new THREE.TorusGeometry(0.32, 0.05, 6, 12);
  winchWheel.rotateY(Math.PI / 2);
  winchWheel.translate(0.36, 0.58, -1.05);
  paint(winchWheel, forgedIronPainter(723));
  turretPivot.add(paintedPbrMesh(winchWheel, 0.48, 0.72));

  // Twin sweeping bow arms (left & right)
  const leftArm = new THREE.BoxGeometry(1.45, 0.22, 0.24);
  leftArm.rotateY(-0.28);
  leftArm.translate(-0.88, 0.62, 1.15);
  paint(leftArm, weatheredTimberPainter(724), false);

  const rightArm = new THREE.BoxGeometry(1.45, 0.22, 0.24);
  rightArm.rotateY(0.28);
  rightArm.translate(0.88, 0.62, 1.15);
  paint(rightArm, weatheredTimberPainter(725), false);

  const leftCap = new THREE.SphereGeometry(0.16, 7, 6);
  leftCap.translate(-1.55, 0.62, 0.92);
  paint(leftCap, forgedIronPainter(726));

  const rightCap = new THREE.SphereGeometry(0.16, 7, 6);
  rightCap.translate(1.55, 0.62, 0.92);
  paint(rightCap, forgedIronPainter(727));

  turretPivot.add(
    paintedPbrMesh(leftArm, 0.75, 0.12),
    paintedPbrMesh(rightArm, 0.75, 0.12),
    paintedPbrMesh(leftCap, 0.46, 0.74),
    paintedPbrMesh(rightCap, 0.46, 0.74)
  );

  // Taut iron-cord bowstring (two segments meeting at nocked bolt tail)
  const stringLeftGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.98, 5);
  stringLeftGeo.rotateZ(Math.PI / 2);
  stringLeftGeo.rotateY(-0.62);
  stringLeftGeo.translate(-0.78, 0.66, 0.36);
  const stringRightGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.98, 5);
  stringRightGeo.rotateZ(Math.PI / 2);
  stringRightGeo.rotateY(0.62);
  stringRightGeo.translate(0.78, 0.66, 0.36);
  const stringMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.4 });
  turretPivot.add(new THREE.Mesh(stringLeftGeo, stringMat), new THREE.Mesh(stringRightGeo, stringMat));

  // Heavy Dragonslayer Harpoon shaft + glowing runic cyan tip
  const boltGroup = new THREE.Group();
  boltGroup.position.set(0, 0.72, 0.62);

  const shaftGeo = new THREE.CylinderGeometry(0.075, 0.085, 2.35, 8);
  shaftGeo.rotateX(Math.PI / 2);
  paint(shaftGeo, forgedIronPainter(728));
  boltGroup.add(paintedPbrMesh(shaftGeo, 0.42, 0.78));

  const tipGeo = new THREE.ConeGeometry(0.24, 0.78, 4);
  tipGeo.rotateX(Math.PI / 2);
  tipGeo.translate(0, 0, 1.48);
  const harpoonTip = glowPbrMesh(tipGeo, 0x7dd3fc, 0x38bdf8, 1.75);
  boltGroup.add(harpoonTip);

  // Barbed harpoon side flukes
  const barbGeo = new THREE.BoxGeometry(0.46, 0.07, 0.24);
  barbGeo.translate(0, 0, 1.18);
  const barbMesh = glowPbrMesh(barbGeo, 0xbae6fd, 0x0ea5e9, 1.4);
  boltGroup.add(barbMesh);

  turretPivot.add(boltGroup);
  group.add(turretPivot);

  return {
    group,
    update(elapsed: number) {
      turretPivot.rotation.y = Math.sin(elapsed * 0.55) * 0.85;
      const aimPulse = 0.5 + 0.5 * Math.sin(elapsed * 2.4);
      boltGroup.position.z = 0.62 + Math.sin(elapsed * 2.4) * 0.08;
      (harpoonTip.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + aimPulse * 0.7;
      (barbMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.1 + aimPulse * 0.55;
    },
  };
}

// ---- 3. Gale-Rider Shrine -------------------------------------------------------------------
/**
 * Wind-carved glacial ice arch with fluttering snow-pennants & orbiting wind-current rings
 * (flush at y = 0).
 */
function buildGaleRiderShrine(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Rime-stone base slabs at y = 0
  group.add(makeOctagonPlinth(2.25, 0.28, 731));

  // Wind-carved twin glacial arch pillars + keystone crest
  const archGeos: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const pillar = new THREE.CylinderGeometry(0.42, 0.68, 2.5, 6, 4);
    sculpt(pillar, (v) => {
      const t = (v.y + 1.25) / 2.5;
      v.x += -side * t * t * 0.42;
      v.x += Math.sin(t * Math.PI * 2 + side) * 0.06;
    });
    pillar.translate(side * 1.25, 0.28 + 1.25, 0);
    paint(pillar, glacialIcePainter(732 + side, 0x1e40af, 0xbae6fd), false);
    archGeos.push(pillar);
  }
  const archSpan = new THREE.TorusGeometry(1.08, 0.36, 7, 14, Math.PI);
  sculpt(archSpan, (v) => {
    v.y *= 1.15;
    v.z *= 0.72;
  });
  archSpan.translate(0, 2.55, 0);
  paint(archSpan, glacialIcePainter(735, 0x0284c7, 0xe0f2fe), false);
  archGeos.push(archSpan);

  for (const g of archGeos) {
    group.add(paintedPbrMesh(g, 0.26, 0.14));
  }

  // Central floating gale-crystal focal stone
  const coreGeo = new THREE.OctahedronGeometry(0.4, 0);
  coreGeo.scale(0.75, 1.45, 0.75);
  const galeCrystal = glowPbrMesh(coreGeo, 0xe0f2fe, 0x38bdf8, 1.55);
  galeCrystal.position.set(0, 1.92, 0);
  group.add(galeCrystal);

  // Two banner poles with fluttering segmented snow-pennants
  const pennants: { segs: THREE.Mesh[]; phase: number }[] = [];
  for (let i = 0; i < 2; i++) {
    const sx = i === 0 ? -1.85 : 1.85;
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.07, 2.85, 6);
    poleGeo.translate(sx, 0.28 + 1.425, 0.35);
    paint(poleGeo, weatheredTimberPainter(740 + i));
    group.add(paintedPbrMesh(poleGeo, 0.74, 0.1));

    const penRoot = new THREE.Group();
    penRoot.position.set(sx, 2.85, 0.35);
    const segs: THREE.Mesh[] = [];
    for (let s = 0; s < 3; s++) {
      const segGeo = new THREE.BoxGeometry(0.46, 0.32 - s * 0.05, 0.04);
      segGeo.translate(0.23, 0, 0);
      const segMat = new THREE.MeshStandardMaterial({
        color: s === 1 ? 0xbae6fd : 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.22,
        roughness: 0.65,
      });
      const segMesh = new THREE.Mesh(segGeo, segMat);
      segMesh.position.x = s * 0.42;
      penRoot.add(segMesh);
      segs.push(segMesh);
    }
    group.add(penRoot);
    pennants.push({ segs, phase: i * 1.9 });
  }

  // Orbiting translucent wind-current rings
  const windRings: { pivot: THREE.Group; speed: number }[] = [];
  const ringConfigs: [number, number, number, number][] = [
    [1.65, 1.82, 0.35, 1.5],
    [2.05, 2.25, -0.45, -1.2],
    [1.3, 2.45, 0.6, 2.1],
  ];
  for (const [r, y, tilt, speed] of ringConfigs) {
    const pivot = new THREE.Group();
    pivot.position.set(0, y, 0);
    pivot.rotation.z = tilt;
    const arcGeo = new THREE.TorusGeometry(r, 0.055, 6, 24, Math.PI * 1.35);
    arcGeo.rotateX(Math.PI / 2);
    const arcMesh = glowPbrMesh(arcGeo, 0xe0f2fe, 0x67e8f9, 1.25, 0.68);
    pivot.add(arcMesh);
    group.add(pivot);
    windRings.push({ pivot, speed });
  }

  return {
    group,
    update(elapsed: number) {
      galeCrystal.rotation.y = elapsed * 1.4;
      galeCrystal.position.y = 1.92 + Math.sin(elapsed * 2.6) * 0.16;
      for (const wr of windRings) {
        wr.pivot.rotation.y = elapsed * wr.speed;
      }
      for (const pen of pennants) {
        pen.segs.forEach((seg, idx) => {
          seg.rotation.y = Math.sin(elapsed * 4.8 - idx * 0.8 + pen.phase) * (0.18 + idx * 0.1);
          seg.position.z = Math.sin(elapsed * 4.8 - idx * 0.8 + pen.phase) * idx * 0.06;
        });
      }
    },
  };
}

// ---- 4. Frost-Ward Monolith -----------------------------------------------------------------
/**
 * Towering faceted cyan-blue ice obelisk with orbiting floating frost crystals
 * (flush at y = 0).
 */
function buildFrostWardMonolith(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Stepped dark slate & frost-crusted plinth at y = 0
  group.add(makeOctagonPlinth(2.25, 0.34, 751));
  const innerPlinth = new THREE.CylinderGeometry(1.35, 1.6, 0.36, 6, 1);
  innerPlinth.translate(0, 0.34 + 0.18, 0);
  paint(innerPlinth, alpineStonePainter(752, 0.7), false);
  group.add(paintedPbrMesh(innerPlinth, 0.78, 0.1));

  // Towering faceted cyan-blue ice obelisk
  const shaftGeo = new THREE.CylinderGeometry(0.32, 0.82, 3.65, 6, 2);
  shaftGeo.translate(0, 0.7 + 1.825, 0);
  paint(shaftGeo, glacialIcePainter(753, 0x0369a1, 0x7dd3fc), false);
  group.add(paintedPbrMesh(shaftGeo, 0.22, 0.18));

  const capGeo = new THREE.ConeGeometry(0.36, 0.85, 6);
  capGeo.translate(0, 4.35 + 0.425, 0);
  paint(capGeo, glacialIcePainter(754, 0x0ea5e9, 0xe0f2fe), false);
  group.add(paintedPbrMesh(capGeo, 0.2, 0.2));

  // Glowing cyan ward rune bands along the monolith faces
  const runeBands: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const bandGeo = new THREE.TorusGeometry(0.72 - i * 0.14, 0.045, 5, 6);
    bandGeo.rotateX(Math.PI / 2);
    bandGeo.translate(0, 1.35 + i * 0.95, 0);
    const band = glowPbrMesh(bandGeo, 0xa5f3fc, 0x22d3ee, 1.45);
    group.add(band);
    runeBands.push(band);
  }

  // Orbiting floating faceted frost crystal shards
  const crystalOrbitRoot = new THREE.Group();
  const crystals: { mesh: THREE.Mesh; radius: number; baseY: number; ang: number; phase: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const cg = new THREE.OctahedronGeometry(0.24 + (i % 2) * 0.06, 0);
    cg.scale(0.65, 1.65, 0.65);
    const cm = glowPbrMesh(cg, 0xcffafe, 0x38bdf8, 1.35, 0.92);
    const ang = (i / 6) * Math.PI * 2;
    const radius = 1.48 + (i % 2) * 0.22;
    const baseY = 1.6 + (i % 3) * 0.72;
    cm.position.set(Math.cos(ang) * radius, baseY, Math.sin(ang) * radius);
    crystalOrbitRoot.add(cm);
    crystals.push({ mesh: cm, radius, baseY, ang, phase: i * 1.05 });
  }
  group.add(crystalOrbitRoot);

  return {
    group,
    update(elapsed: number) {
      crystalOrbitRoot.rotation.y = elapsed * 0.75;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.8);
      for (const band of runeBands) {
        (band.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.15 + pulse * 0.65;
      }
      for (const cr of crystals) {
        cr.mesh.position.y = cr.baseY + Math.sin(elapsed * 2.2 + cr.phase) * 0.22;
        cr.mesh.rotation.y = elapsed * 1.6 + cr.phase;
        cr.mesh.rotation.z = Math.sin(elapsed * 1.4 + cr.phase) * 0.18;
      }
    },
  };
}

// ---- Feature Props (signal_beacon & ice_sheet) ----------------------------------------------

/** Warm alpine lantern pylon grounded flush at y = 0. */
function buildSignalBeaconProp(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Frost-crusted stone pedestal at y = 0
  const baseGeo = new THREE.CylinderGeometry(0.68, 0.85, 0.36, 7);
  baseGeo.translate(0, 0.18, 0);
  paint(baseGeo, alpineStonePainter(771, 0.75), false);
  group.add(paintedPbrMesh(baseGeo, 0.82, 0.06));

  // Timber-and-iron pylon post + crossarm
  const postGeo = new THREE.CylinderGeometry(0.14, 0.19, 2.65, 6);
  postGeo.translate(0, 0.36 + 1.325, 0);
  paint(postGeo, weatheredTimberPainter(772), false);
  group.add(paintedPbrMesh(postGeo, 0.76, 0.08));

  const armGeo = new THREE.BoxGeometry(0.88, 0.14, 0.16);
  armGeo.translate(0.28, 2.82, 0);
  paint(armGeo, forgedIronPainter(773), false);
  group.add(paintedPbrMesh(armGeo, 0.5, 0.7));

  // Snow-capped iron lantern hood + warm amber lantern core
  const hoodGeo = new THREE.ConeGeometry(0.32, 0.28, 6);
  hoodGeo.translate(0.56, 2.62, 0);
  paint(hoodGeo, forgedIronPainter(774), false);
  group.add(paintedPbrMesh(hoodGeo, 0.48, 0.72));

  const coreGeo = new THREE.OctahedronGeometry(0.22, 0);
  coreGeo.scale(0.9, 1.35, 0.9);
  const lanternCore = glowPbrMesh(coreGeo, 0xfef08a, 0xf59e0b, 1.65);
  lanternCore.position.set(0.56, 2.28, 0);
  group.add(lanternCore);

  return {
    group,
    update(elapsed: number) {
      const flicker = 0.5 + 0.5 * Math.sin(elapsed * 6.8 + 0.7);
      (lanternCore.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.35 + flicker * 0.55;
      lanternCore.rotation.y = elapsed * 0.6;
    },
  };
}

/** Translucent blue rime-ice patch grounded flush at y = 0. */
function buildIceSheetProp(): DeckDioramaInstance {
  const group = new THREE.Group();

  const patchGeo = new THREE.CylinderGeometry(3.85, 4.0, 0.06, 16, 1);
  sculpt(patchGeo, (v) => {
    const ang = Math.atan2(v.z, v.x);
    const radial = 0.88 + Math.sin(ang * 5 + 0.4) * 0.08 + Math.cos(ang * 3 - 0.7) * 0.06;
    v.x *= radial;
    v.z *= radial;
  });
  patchGeo.translate(0, 0.03, 0);

  const iceMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.14,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const patchMesh = new THREE.Mesh(patchGeo, iceMat);
  patchMesh.receiveShadow = true;
  group.add(patchMesh);

  // Subtle rime-ice crystal rim shards around the patch edge
  const shardGeo = new THREE.ConeGeometry(0.22, 0.45, 5);
  shardGeo.translate(0, 0.225, 0);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + rnd(781, i) * 0.4;
    const dist = 3.25 + rnd(782, i) * 0.45;
    const shard = glowPbrMesh(shardGeo, 0xe0f2fe, 0x38bdf8, 0.7, 0.82);
    shard.position.set(Math.cos(ang) * dist, 0.04, Math.sin(ang) * dist);
    shard.rotation.z = (rnd(783, i) - 0.5) * 0.35;
    shard.rotation.x = (rnd(784, i) - 0.5) * 0.35;
    group.add(shard);
  }

  return {
    group,
    update(elapsed: number) {
      const shimmer = 0.5 + 0.5 * Math.sin(elapsed * 2.1);
      iceMat.emissiveIntensity = 0.28 + shimmer * 0.16;
    },
  };
}

// ---- Native Standard Centrepieces (hollow_oak, grand_statue, toll_booth, sarcophagus, rift_crown) ----

/** Frostpeak Rime-Capped Pine Shrine (`hollow_oak`). */
function buildFrostpeakRimePineShrine(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Snow-rimmed alpine stone base flush at y = 0
  group.add(makeOctagonPlinth(2.15, 0.26, 811));

  // Weathered timber pine trunk with snow-dusted bough tiers
  const trunkGeo = new THREE.CylinderGeometry(0.75, 1.12, 2.55, 9, 3);
  trunkGeo.translate(0, 1.5, 0);
  paint(trunkGeo, weatheredTimberPainter(812), false);
  group.add(paintedPbrMesh(trunkGeo, 0.78, 0.06));

  const pineFoliage: Painter = (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.9, y * 1.9, z * 1.9, 813);
    out.copy(C(0x284d4b)).lerp(C(0xe0f2fe), smooth(0.32, 0.9, ny) * (0.6 + n * 0.35));
  };
  for (const [yPos, rad, h] of [
    [2.75, 1.75, 1.35],
    [3.55, 1.32, 1.15],
    [4.25, 0.88, 0.95],
  ] as const) {
    const tier = new THREE.ConeGeometry(rad, h, 8);
    tier.translate(0, yPos, 0);
    paint(tier, pineFoliage, false);
    group.add(paintedPbrMesh(tier, 0.75, 0.04));
  }

  // Carved shrine lantern alcove in the trunk
  const frameGeo = new THREE.BoxGeometry(0.76, 0.98, 0.26);
  frameGeo.translate(0, 0.95, 0.98);
  paint(frameGeo, forgedIronPainter(814), false);
  group.add(paintedPbrMesh(frameGeo, 0.5, 0.68));

  const shrineFlame = glowPbrMesh(
    new THREE.OctahedronGeometry(0.24, 0).translate(0, 0.95, 1.08),
    0xfef08a,
    0xf59e0b,
    1.55
  );
  group.add(shrineFlame);

  return {
    group,
    update(elapsed: number) {
      (shrineFlame.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.3 + Math.sin(elapsed * 6.0) * 0.35;
    },
  };
}

/** Frostpeak Ice-Crowned Sentinel (`grand_statue`). */
function buildFrostpeakIceCrownedSentinel(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Frosted stone pedestal flush at y = 0
  group.add(makeOctagonPlinth(2.25, 0.34, 821));
  const ped = new THREE.CylinderGeometry(1.5, 1.72, 0.74, 8);
  ped.translate(0, 0.34 + 0.37, 0);
  paint(ped, alpineStonePainter(822, 0.65), false);
  group.add(paintedPbrMesh(ped, 0.8, 0.08));

  // Armored sentinel torso, frost cloak, and shield
  const cloak = new THREE.CylinderGeometry(0.54, 0.74, 1.45, 9);
  cloak.translate(0, 1.8, 0);
  paint(cloak, alpineStonePainter(823, 0.55), false);
  group.add(paintedPbrMesh(cloak, 0.8, 0.12));

  const chest = new THREE.BoxGeometry(1.18, 0.92, 0.68);
  chest.translate(0, 2.75, 0);
  paint(chest, forgedIronPainter(824), false);
  group.add(paintedPbrMesh(chest, 0.48, 0.7));

  const helm = new THREE.CylinderGeometry(0.32, 0.36, 0.52, 8);
  helm.translate(0, 3.45, 0);
  paint(helm, forgedIronPainter(825), false);
  group.add(paintedPbrMesh(helm, 0.45, 0.72));

  // Glacial ice crown & tall halberd
  const crown = new THREE.ConeGeometry(0.42, 0.55, 6);
  crown.translate(0, 3.88, 0);
  paint(crown, glacialIcePainter(826, 0x0284c7, 0xe0f2fe), false);
  group.add(paintedPbrMesh(crown, 0.25, 0.18));

  const shaft = new THREE.CylinderGeometry(0.06, 0.07, 3.1, 6);
  shaft.translate(0.78, 2.6, 0.35);
  paint(shaft, weatheredTimberPainter(827));
  group.add(paintedPbrMesh(shaft, 0.76, 0.1));

  const blade = glowPbrMesh(
    new THREE.OctahedronGeometry(0.26, 0).scale(0.6, 1.7, 0.3).translate(0.78, 4.15, 0.35),
    0xe0f2fe,
    0x38bdf8,
    1.5
  );
  group.add(blade);

  return {
    group,
    update(elapsed: number) {
      (blade.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.25 + Math.sin(elapsed * 2.8) * 0.35;
    },
  };
}

/** Frostpeak Avalanche Shelter (`toll_booth`). */
function buildFrostpeakAvalancheShelter(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Snow-rimmed alpine slab flush at y = 0
  group.add(makeOctagonPlinth(2.3, 0.26, 831));

  // Heavy timber-and-stone A-frame shelter walls + counter
  const walls = new THREE.BoxGeometry(2.45, 1.65, 1.7);
  walls.translate(0, 1.08, -0.15);
  paint(walls, alpineStonePainter(832, 0.6), false);
  group.add(paintedPbrMesh(walls, 0.82, 0.08));

  const counter = new THREE.BoxGeometry(2.6, 0.24, 0.68);
  counter.translate(0, 1.0, 0.82);
  paint(counter, weatheredTimberPainter(833), false);
  group.add(paintedPbrMesh(counter, 0.76, 0.08));

  // Steep snow-laden pitched gable roof
  const roofL = new THREE.BoxGeometry(1.75, 0.24, 2.35);
  roofL.rotateZ(0.52);
  roofL.translate(-0.72, 2.32, 0);
  paint(roofL, alpineStonePainter(834, 0.85), false);
  const roofR = new THREE.BoxGeometry(1.75, 0.24, 2.35);
  roofR.rotateZ(-0.52);
  roofR.translate(0.72, 2.32, 0);
  paint(roofR, alpineStonePainter(835, 0.85), false);
  group.add(paintedPbrMesh(roofL, 0.78, 0.05), paintedPbrMesh(roofR, 0.78, 0.05));

  // Warm hearth lantern hanging by entrance
  const lantern = glowPbrMesh(
    new THREE.OctahedronGeometry(0.2, 0).translate(1.22, 1.72, 0.92),
    0xfef08a,
    0xf59e0b,
    1.6
  );
  group.add(lantern);

  return {
    group,
    update(elapsed: number) {
      (lantern.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.35 + Math.sin(elapsed * 5.2) * 0.35;
    },
  };
}

/** Frostpeak Glacial Stone Tomb (`sarcophagus`). */
function buildFrostpeakGlacialSarcophagus(): DeckDioramaInstance {
  const group = new THREE.Group();

  // Stepped alpine stone bier flush at y = 0
  const base = stoneBlock(4.3, 0.3, 2.8, 0, 0.02, 0, 0, 841);
  paint(base, alpineStonePainter(842, 0.75), false);
  const step = stoneBlock(3.6, 0.28, 2.1, 0, 0.32, 0, 0.02, 843);
  paint(step, alpineStonePainter(844, 0.65), false);
  group.add(paintedPbrMesh(base, 0.82, 0.06), paintedPbrMesh(step, 0.8, 0.06));

  // Frost-sealed tomb chest + shifted glacial lid
  const chest = new THREE.BoxGeometry(2.8, 0.88, 1.32);
  chest.translate(0, 1.02, 0);
  paint(chest, alpineStonePainter(845, 0.6), false);
  group.add(paintedPbrMesh(chest, 0.78, 0.08));

  const lid = new THREE.BoxGeometry(2.96, 0.24, 1.42);
  lid.rotateY(0.15);
  lid.translate(0.16, 1.58, 0.22);
  paint(lid, glacialIcePainter(846, 0x0369a1, 0xbae6fd), false);
  group.add(paintedPbrMesh(lid, 0.26, 0.16));

  const seamGlow = glowPbrMesh(
    new THREE.BoxGeometry(2.2, 0.1, 0.44).translate(-0.08, 1.48, -0.24),
    0xa5f3fc,
    0x38bdf8,
    1.55
  );
  group.add(seamGlow);

  return {
    group,
    update(elapsed: number) {
      (seamGlow.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.25 + Math.sin(elapsed * 3.1) * 0.35;
    },
  };
}

/** Frostpeak Glacial Rift Crown (`rift_crown`). */
function buildFrostpeakRiftCrown(): DeckDioramaInstance {
  const group = new THREE.Group();
  group.add(makeOctagonPlinth(2.35, 0.3, 851));

  const riftGlow = glowPbrMesh(
    new THREE.OctahedronGeometry(0.45, 0).scale(0.65, 3.4, 0.3).translate(0, 1.85, 0),
    0xe0f2fe,
    0x38bdf8,
    1.6
  );
  group.add(riftGlow);

  const crownPivot = new THREE.Group();
  crownPivot.position.y = 3.8;
  const ring = new THREE.TorusGeometry(0.62, 0.09, 6, 16);
  ring.rotateX(Math.PI / 2);
  paint(ring, forgedIronPainter(852));
  crownPivot.add(paintedPbrMesh(ring, 0.45, 0.72));
  group.add(crownPivot);

  return {
    group,
    update(elapsed: number) {
      crownPivot.rotation.y = elapsed * 0.8;
      crownPivot.position.y = 3.8 + Math.sin(elapsed * 2.2) * 0.15;
    },
  };
}

// ---- Non-Ace Showcase Centrepieces (Wave C Placecraft Parity) -------------------------------

function buildFrostpeakPipeBoilerStack(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_frostpeak_pipe_boiler';
  group.add(makeOctagonPlinth(2.0, 0.34, 911));

  const drum = new THREE.CylinderGeometry(0.95, 1.15, 1.55, 10, 2);
  drum.translate(0, 1.12, 0);
  paint(drum, forgedIronPainter(912), false);
  group.add(paintedPbrMesh(drum, 0.5, 0.68));

  const stack = new THREE.CylinderGeometry(0.45, 0.64, 1.65, 10, 1);
  stack.translate(0, 2.65, 0);
  paint(stack, forgedIronPainter(913), false);
  group.add(paintedPbrMesh(stack, 0.5, 0.68));

  for (const sx of [-1.08, 1.08]) {
    const pipe = new THREE.CylinderGeometry(0.16, 0.18, 1.75, 8);
    pipe.translate(sx, 1.22, 0);
    paint(pipe, glacialIcePainter(914, 0x334155, 0xbae6fd), false);
    group.add(paintedPbrMesh(pipe, 0.34, 0.25));
  }

  const coreGlow = glowPbrMesh(
    new THREE.BoxGeometry(0.56, 0.44, 0.14).translate(0, 1.1, 1.04),
    0xfde68a,
    0xf97316,
    1.55
  );
  group.add(coreGlow);

  const valvePivot = new THREE.Group();
  valvePivot.position.set(0, 1.38, -1.08);
  const wheelGeo = new THREE.TorusGeometry(0.4, 0.06, 6, 14);
  paint(wheelGeo, forgedIronPainter(915));
  valvePivot.add(paintedPbrMesh(wheelGeo, 0.45, 0.72));
  group.add(valvePivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      valvePivot.rotation.z = elapsed * 0.95;
      (coreGlow.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.3 + Math.sin(elapsed * 4.2) * 0.35;
    },
  };
}

function buildFrostpeakFootWarmerPavilion(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_frostpeak_foot_warmer';
  group.add(makeOctagonPlinth(2.15, 0.3, 921));

  // Four weathered alpine posts + snow-dusted roof
  for (const [px, pz] of [
    [-1.1, -0.9],
    [1.1, -0.9],
    [-1.1, 0.9],
    [1.1, 0.9],
  ] as const) {
    const post = new THREE.CylinderGeometry(0.11, 0.14, 2.45, 7);
    post.translate(px, 1.52, pz);
    paint(post, weatheredTimberPainter(922), false);
    group.add(paintedPbrMesh(post, 0.82, 0.06));
  }
  const roof = new THREE.ConeGeometry(2.15, 0.95, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 3.18, 0);
  paint(roof, alpineStonePainter(923, 0.85), false);
  group.add(paintedPbrMesh(roof, 0.72, 0.08));

  // Central cast-iron potbelly stove with warm amber hearth grate
  const stove = new THREE.CylinderGeometry(0.55, 0.68, 1.15, 10);
  stove.translate(0, 0.88, 0);
  paint(stove, forgedIronPainter(924), false);
  group.add(paintedPbrMesh(stove, 0.48, 0.72));

  const flue = new THREE.CylinderGeometry(0.18, 0.22, 1.35, 8);
  flue.translate(0, 2.08, 0);
  paint(flue, forgedIronPainter(925), false);
  group.add(paintedPbrMesh(flue, 0.48, 0.72));

  const hearthGlow = glowPbrMesh(
    new THREE.BoxGeometry(0.46, 0.4, 0.14).translate(0, 0.88, 0.62),
    0xfef3c7,
    0xf59e0b,
    1.65
  );
  group.add(hearthGlow);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      (hearthGlow.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.35 + Math.sin(elapsed * 4.8) * 0.35;
    },
  };
}

function buildFrostpeakCairnWeathervane(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_frostpeak_cairn_vane';
  group.add(makeOctagonPlinth(2.05, 0.32, 931));

  // Stacked frost-capped alpine cairn boulders
  const tiers: ReadonlyArray<readonly [number, number, number]> = [
    [1.15, 0.56, 0.62],
    [0.86, 0.48, 1.12],
    [0.62, 0.42, 1.54],
  ];
  tiers.forEach(([r, h, y], idx) => {
    const stone = stoneBlock(r * 1.9, h, r * 1.75, 0, y - h * 0.5, 0, idx * 0.38, 932 + idx);
    paint(stone, alpineStonePainter(935 + idx, 0.75), false);
    group.add(paintedPbrMesh(stone, 0.82, 0.06));
  });

  const mast = new THREE.CylinderGeometry(0.12, 0.16, 2.25, 8);
  mast.translate(0, 2.78, 0);
  paint(mast, forgedIronPainter(938), false);
  group.add(paintedPbrMesh(mast, 0.46, 0.72));

  const vanePivot = new THREE.Group();
  vanePivot.position.set(0, 3.62, 0);
  const arrow1 = new THREE.BoxGeometry(2.25, 0.14, 0.1);
  paint(arrow1, forgedIronPainter(939), false);
  const arrow2 = new THREE.BoxGeometry(0.1, 0.14, 1.75);
  arrow2.translate(0, -0.34, 0);
  paint(arrow2, glacialIcePainter(940), false);
  const crestGlow = glowPbrMesh(
    new THREE.OctahedronGeometry(0.24, 0).translate(0, 0.42, 0),
    0xe0f2fe,
    0x38bdf8,
    1.6
  );
  vanePivot.add(paintedPbrMesh(arrow1, 0.46, 0.72), paintedPbrMesh(arrow2, 0.28, 0.16), crestGlow);
  group.add(vanePivot);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      vanePivot.rotation.y = elapsed * 0.75;
    },
  };
}

function buildFrostpeakKettleGondolaPylon(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_frostpeak_kettle_gondola';
  group.add(makeOctagonPlinth(2.15, 0.32, 941));

  // Twin frost-rimmed stone A-frame piers
  for (const sx of [-1.15, 1.15]) {
    const pier = stoneBlock(0.68, 3.0, 0.78, sx, 0.3, 0, sx * 0.08, 942);
    paint(pier, alpineStonePainter(943, 0.72), false);
    group.add(paintedPbrMesh(pier, 0.8, 0.08));
  }
  const crossBeam = new THREE.BoxGeometry(3.0, 0.28, 0.38);
  crossBeam.translate(0, 3.32, 0);
  paint(crossBeam, forgedIronPainter(944), false);
  group.add(paintedPbrMesh(crossBeam, 0.48, 0.72));

  // Swaying copper-iron kettle-gondola basket
  const gondolaPivot = new THREE.Group();
  gondolaPivot.position.set(0, 3.22, 0);
  const strut = new THREE.CylinderGeometry(0.05, 0.05, 1.25, 6);
  strut.translate(0, -0.65, 0);
  paint(strut, forgedIronPainter(945), false);
  const kettle = new THREE.CylinderGeometry(0.66, 0.54, 0.92, 10);
  kettle.translate(0, -1.62, 0);
  paint(kettle, weatheredTimberPainter(946), false);
  const rim = new THREE.TorusGeometry(0.68, 0.07, 6, 16);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, -1.18, 0);
  paint(rim, forgedIronPainter(947));
  const beaconGlow = glowPbrMesh(
    new THREE.OctahedronGeometry(0.22, 0).translate(0, 0.36, 0),
    0xe0f2fe,
    0x38bdf8,
    1.55
  );
  gondolaPivot.add(
    paintedPbrMesh(strut, 0.46, 0.72),
    paintedPbrMesh(kettle, 0.78, 0.1),
    paintedPbrMesh(rim, 0.46, 0.72)
  );
  group.add(gondolaPivot, beaconGlow);
  beaconGlow.position.set(0, 3.45, 0);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      gondolaPivot.rotation.z = Math.sin(elapsed * 1.65) * 0.12;
      (beaconGlow.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.25 + Math.sin(elapsed * 3.5) * 0.35;
    },
  };
}

function buildFrostpeakWyrmHoardVault(isTwinB: boolean): DeckDioramaInstance {
  const group = new THREE.Group();
  group.name = 'centrepiece_frostpeak_wyrm_hoard';
  group.add(makeOctagonPlinth(2.25, 0.34, 951));

  // Crystalline glacial flanking spires
  for (const [sx, sz, h] of [
    [-1.45, -0.75, 2.45],
    [1.45, -0.75, 2.35],
    [-1.3, 0.85, 1.65],
    [1.3, 0.85, 1.65],
  ] as const) {
    const spire = new THREE.CylinderGeometry(0.14, 0.42, h, 6);
    spire.translate(sx, 0.34 + h * 0.5, sz);
    paint(spire, glacialIcePainter(952, 0x0284c7, 0xe0f2fe), false);
    group.add(paintedPbrMesh(spire, 0.24, 0.16));
  }

  // Iron-bound dragon-hoard strongbox with gilded crown crest
  const chest = new THREE.BoxGeometry(2.05, 1.12, 1.32);
  chest.translate(0, 0.9, 0);
  paint(chest, forgedIronPainter(953), false);
  group.add(paintedPbrMesh(chest, 0.48, 0.72));

  const hoardGlow = glowPbrMesh(
    new THREE.BoxGeometry(1.75, 0.22, 0.95).translate(0, 1.56, 0),
    0xfef08a,
    0xf59e0b,
    1.55
  );
  const shardGlow = glowPbrMesh(
    new THREE.OctahedronGeometry(0.34, 0).scale(0.8, 1.6, 0.8).translate(0, 2.45, 0),
    0xe0f2fe,
    0x38bdf8,
    1.65
  );
  group.add(hoardGlow, shardGlow);
  if (isTwinB) group.rotation.y += 0.36;

  return {
    group,
    update(elapsed: number) {
      shardGlow.rotation.y = elapsed * 0.85;
      shardGlow.position.y = Math.sin(elapsed * 2.4) * 0.12;
      (hoardGlow.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.3 + Math.sin(elapsed * 3.8) * 0.3;
    },
  };
}

const FROSTPEAK_NON_ACE_CENTREPIECES: Readonly<Record<string, (isTwinB: boolean) => DeckDioramaInstance>> = {
  frostpeak_spire_02: buildFrostpeakPipeBoilerStack,
  frostpeak_spire_03: buildFrostpeakFootWarmerPavilion,
  frostpeak_spire_05: buildFrostpeakCairnWeathervane,
  frostpeak_spire_06: buildFrostpeakKettleGondolaPylon,
  frostpeak_spire_07: buildFrostpeakWyrmHoardVault,
};

export const frostpeakSpireDioramaFactory: DeckDioramaFactory = {
  deckId: 'frostpeak_spire',
  theme: FROSTPEAK_SPIRE_PROP_THEME,
  supportedKinds: SUPPORTED_KINDS,
  canBuild(kind: CentrepieceKind): boolean {
    return SUPPORTED_KINDS.includes(kind);
  },
  createCentrepiece(
    kind: CentrepieceKind,
    context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    const baseCardId = context?.tile?.cardId?.replace(/_[a-d]$/, '') ?? '';
    const showcase = baseCardId ? FROSTPEAK_NON_ACE_CENTREPIECES[baseCardId] : undefined;
    if (showcase && context?.tile?.tier !== 'landmark') {
      return showcase(Boolean(context?.tile?.cardId?.endsWith('_b')));
    }

    switch (kind) {
      case 'hearthfire_beacon':
        return buildHearthfireBeacon();
      case 'dragonslayer_ballista':
        return buildDragonslayerBallista();
      case 'gale_rider_shrine':
        return buildGaleRiderShrine();
      case 'frost_ward_monolith':
        return buildFrostWardMonolith();
      case 'hollow_oak':
        return buildFrostpeakRimePineShrine();
      case 'grand_statue':
        return buildFrostpeakIceCrownedSentinel();
      case 'toll_booth':
        return buildFrostpeakAvalancheShelter();
      case 'sarcophagus':
        return buildFrostpeakGlacialSarcophagus();
      case 'rift_crown':
        return buildFrostpeakRiftCrown();
      default:
        return null;
    }
  },
  createFeatureProp(
    kind: TileFeatureKind,
    _context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null {
    switch (kind) {
      case 'signal_beacon':
        return buildSignalBeaconProp();
      case 'ice_sheet':
        return buildIceSheetProp();
      default:
        return null;
    }
  },
};
