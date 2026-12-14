import * as THREE from 'three';
import type { DeckThemeId } from '../../../shared/protocol';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures';
import { AssetManager } from '../three/AssetManager';
import { getSharedGlacialPillarMaterial } from '../three/FrostVfx';
import { PropModels, type PropFit, type PropModelName } from '../three/PropModels';
import {
  C,
  Painter,
  PropArchetype,
  WorldProps,
  adaptVertexColorsForDeck,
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
  trunk,
} from './WorldProps';

/**
 * Set-pieces: the bigger, one-of-a-kind props. Obstacles you fight around (stalls, statues,
 * braziers), each biome's centrepiece, monster camps and shrines. Same hand-painted look as
 * WorldProps (sculpted shapes, colour painted per corner, one shared material), so they sit
 * next to the trees and rocks without looking like they came from another game.
 *
 * Every piece is built once and cached; `SetPieces.create` hands out cheap copies.
 */
export type SetPieceName =
  | 'market_stall'
  | 'stall_wreck'
  | 'statue'
  | 'statue_figure'
  | 'statue_plinth'
  | 'statue_fallen'
  | 'warning_sign'
  | 'brazier'
  | 'alchemy_vat'
  | 'deadfall_log'
  | 'crate_stack'
  | 'glowcap_brush'
  | 'barricade'
  | 'ice_spire'
  | 'flame_wall'
  | 'hollow_oak'
  | 'sarcophagus'
  | 'toll_booth'
  | 'grand_statue'
  | 'moonwell'
  | 'iron_barrow'
  | 'rift_crown'
  | 'war_totem'
  | 'crypt_obelisk'
  | 'cult_arch'
  | 'shrine_healing'
  | 'shrine_drum'
  | 'shrine_vent'
  | 'shrine_briar'
  | 'shrine_obelisk'
  | 'colonnade'
  | 'slag_crucible'
  | 'steam_vent'
  | 'ice_sheet'
  | 'signal_beacon'
  | 'tidal_sluice'
  // Wave B Interactive Antique-Brass Special Spots
  | 'choke_switch_prop'
  | 'boiler_grate_prop'
  | 'terrain_gizmo_prop'
  | 'scout_bell_prop'
  | 'bargain_kiosk_prop'
  | 'flank_barricade_prop'
  | 'directional_vane_base'
  | 'directional_vane_head'
  // Wave B Emerald Weald Non-Ace Showcase Centrepieces
  | 'weald_weathervane_rotary'
  | 'weald_toll_crossing'
  | 'weald_cellar_vault'
  | 'weald_apothecary_kiosk'
  | 'weald_boiler_chimney';

export interface SetPiece {
  group: THREE.Group;
  /** The lit, painted part. */
  painted: THREE.Mesh | null;
  /** The self-lit part (flames, runes, potion), separate so it can flicker or be hidden. */
  glow: THREE.Mesh | null;
  /** Detaches async-mounted sculptural accent props cleanly without disposing shared caches. */
  dispose?: () => void;
}

export interface SetPiecePropMount {
  prop: PropModelName;
  position: [number, number, number];
  rotationY: number;
  fit: PropFit;
}

/**
 * Declarative sculptural `.glb` accent mounts attached to set-pieces.
 * Loaded non-blockingly via `PropModels.swapInto`; the underlying procedural set-piece
 * always remains visible as the silhouette & fallback.
 */
export const SET_PIECE_PROP_MOUNTS: Partial<Record<SetPieceName, readonly SetPiecePropMount[]>> = {
  scout_bell_prop: [
    { prop: 'clockwork_owl', position: [0, 2.49, 0], rotationY: 0, fit: { height: 0.85 } },
  ],
  weald_weathervane_rotary: [
    { prop: 'clockwork_owl', position: [0, 4.12, 0], rotationY: 0.3, fit: { height: 1.05 } },
  ],
  bargain_kiosk_prop: [
    { prop: 'traveler_backpack', position: [1.18, 0, 0.32], rotationY: -0.45, fit: { height: 0.92 } },
  ],
  market_stall: [
    { prop: 'traveler_backpack', position: [2.0, 0.62, 0.85], rotationY: -0.4, fit: { height: 0.88 } },
    { prop: 'pottery_baskets', position: [-1.15, 0, 1.25], rotationY: 0.28, fit: { across: 1.18 } },
  ],
  weald_apothecary_kiosk: [
    { prop: 'pottery_baskets', position: [-1.35, 0.22, 1.12], rotationY: 0.35, fit: { across: 1.15 } },
  ],
  weald_cellar_vault: [
    { prop: 'pottery_baskets', position: [0.95, 0.3, 0.92], rotationY: -0.5, fit: { across: 1.1 } },
  ],
};

// ---- Tunables -------------------------------------------------------------------------------
/** How tall the pompous statue's bronze figure is, plinth not included. */
const STATUE_FIGURE_SCALE = 1.0;
/** Height of the hollow oak. Kept trunk-heavy with small leaf tufts so it hides little of the fight. */
const HOLLOW_OAK_HEIGHT = 5.4;

// ---- Palette --------------------------------------------------------------------------------
const WOOD = 0x7a5636;
const WOOD_PALE = 0xa8845a;
const WOOD_DARK = 0x3f2b1b;
const IRON = 0x34323a;
const RUST = 0x7a4a2c;
const COPPER = 0xb5713a;
const VERDIGRIS = 0x5fa08c;
const BRONZE = 0x6f7a55;
const CLOTH_RED = 0xa83a2c;
const CLOTH_CREAM = 0xe2d2a8;
const CLOTH_BLUE = 0x35608f;
const BONE = 0xd9cfb8;
const GOLD = 0xd9a441;
const WAX = 0xe8dfc4;

// ---- Painters -------------------------------------------------------------------------------
/** A plain colour with gentle mottling, lit from above and darker near the ground. */
function flat(hex: number, seed = 1, vary = 0.22, groundShade = 0.4): Painter {
  const base = C(hex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.4 + seed, y * 2.4, z * 2.4, seed);
    out.copy(base).multiplyScalar(1 - vary / 2 + n * vary);
    out.multiplyScalar(0.8 + smooth(-0.3, 0.9, ny) * 0.26);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(0, 0.7, y)));
  };
}

/** Timber with visible grain. */
function wood(seed = 1, hex = WOOD): Painter {
  const light = C(hex);
  const dark = C(WOOD_DARK);
  return (x, y, z, _nx, ny, _nz, out) => {
    const grain = noise3(x * 1.3 + seed, y * 6.5, z * 1.3, seed);
    out.copy(dark).lerp(light, 0.4 + grain * 0.6);
    out.multiplyScalar(0.8 + smooth(-0.3, 0.9, ny) * 0.26);
    out.multiplyScalar(0.7 + smooth(0, 0.6, y) * 0.3);
  };
}

/** Metal that has been outdoors too long: base colour with patina in the creases and pigeon streaks on top. */
function patina(hex: number, patinaHex: number, seed: number, guanoAbove = 99): Painter {
  const base = C(hex);
  const pat = C(patinaHex);
  const white = C(0xe9e4d4);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.1 + seed, y * 2.1, z * 2.1, seed);
    out.copy(base).lerp(pat, smooth(0.35, 0.7, n) * 0.85);
    out.multiplyScalar(0.78 + smooth(-0.4, 0.9, ny) * 0.34);
    if (y > guanoAbove) {
      out.lerp(white, smooth(0.55, 0.9, ny) * smooth(0.5, 0.62, noise3(x * 6, y * 2, z * 6, seed + 9)) * 0.9);
    }
  };
}

/** Self-lit colour that brightens with height (flames, potion, runes). */
function glowUp(lowHex: number, highHex: number, y0: number, y1: number): Painter {
  const lo = C(lowHex);
  const hi = C(highHex);
  return (_x, y, _z, _nx, _ny, _nz, out) => {
    out.copy(lo).lerp(hi, smooth(y0, y1, y));
  };
}

// ---- Shape helpers (rotate first, then move into place, then paint) --------------------------
function box(
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  p: Painter, ry = 0, rz = 0, rx = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, p, false);
}

function cyl(
  rTop: number, rBot: number, h: number,
  x: number, y: number, z: number,
  p: Painter, seg = 10, rx = 0, rz = 0, ry = 0
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(g, p);
}

function cone(
  r: number, h: number,
  x: number, y: number, z: number,
  p: Painter, seg = 8, rx = 0, rz = 0
): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, p);
}

function ball(
  r: number,
  x: number, y: number, z: number,
  p: Painter, sx = 1, sy = 1, sz = 1, seed = 1, lump = 0.1
): THREE.BufferGeometry {
  const g = blob(r, sx, sy, sz, lump, 1.6, seed, 10, 7);
  g.translate(x, y, z);
  return paint(g, p);
}

function ring(
  r: number, tube: number,
  x: number, y: number, z: number,
  p: Painter, upright = false, arc = Math.PI * 2
): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 6, 16, arc);
  if (!upright) g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, p);
}

/** A wavering flame tongue, base at (x, y, z). */
function flame(x: number, y: number, z: number, r: number, h: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, 7, 4);
  g.translate(0, h / 2, 0);
  sculpt(g, (v) => {
    const t = v.y / h;
    v.x += Math.sin(t * 5 + seed) * r * 0.35 * t;
    v.z += Math.cos(t * 4 + seed * 1.7) * r * 0.3 * t;
  });
  g.translate(x, y, z);
  return paint(g, glowUp(0xb93a0a, 0xf7a23c, y, y + h * 0.9));
}

function candle(x: number, y: number, z: number, h: number, painted: THREE.BufferGeometry[], glow: THREE.BufferGeometry[]): void {
  painted.push(cyl(0.07, 0.09, h, x, y + h / 2, z, flat(WAX, 3, 0.1, 0), 6));
  glow.push(flame(x, y + h, z, 0.06, 0.2, x * 3 + z));
}

type Built = { painted?: THREE.BufferGeometry[]; glow?: THREE.BufferGeometry[]; shadow?: boolean };

// ---- Obstacles ------------------------------------------------------------------------------
function buildMarketStall(): Built {
  const p: THREE.BufferGeometry[] = [];
  const w = wood(3);
  p.push(box(3.0, 1.0, 1.3, 0, 0.5, 0.25, w, 0, 0.015));
  p.push(box(3.25, 0.12, 1.55, 0, 1.06, 0.25, wood(4, WOOD_PALE), 0, 0.02));
  // Four posts, none of which agree on which way is up
  const posts: [number, number, number][] = [
    [-1.5, -0.55, 0.06],
    [1.5, -0.55, -0.05],
    [-1.5, 1.0, -0.04],
    [1.5, 1.0, 0.07],
  ];
  for (const [px, pz, lean] of posts) p.push(cyl(0.07, 0.09, 2.7, px, 1.35, pz, w, 6, 0, lean));

  // Sagging striped awning with one honest patch
  const awn = new THREE.BoxGeometry(3.7, 0.06, 2.5, 8, 1, 4);
  sculpt(awn, (v) => {
    const u = (v.x + 1.85) / 3.7;
    const t = (v.z + 1.25) / 2.5;
    v.y += 2.95 - t * 0.55 - Math.sin(u * Math.PI) * Math.sin(t * Math.PI) * 0.22;
  });
  awn.translate(0, 0, 0.25);
  const red = C(CLOTH_RED);
  const cream = C(CLOTH_CREAM);
  const blue = C(CLOTH_BLUE);
  p.push(
    paint(awn, (x, y, z, _nx, _ny, _nz, out) => {
      const stripe = Math.floor((x + 1.85) / 0.46) % 2 === 0;
      out.copy(stripe ? red : cream);
      if (x > 0.35 && x < 1.0 && z > 0.1 && z < 0.75) out.copy(blue);
      out.multiplyScalar(0.78 + noise3(x * 3, y, z * 3, 7) * 0.3);
    })
  );

  // Produce of uncertain age, a crate, a barrel and a sign with nothing reassuring on it
  p.push(ball(0.24, -0.9, 1.3, 0.3, flat(0x6f9a3c, 2, 0.3, 0), 1, 0.85, 1, 5));
  p.push(ball(0.2, -0.45, 1.27, 0.5, flat(0x7da544, 3, 0.3, 0), 1, 0.85, 1, 6));
  p.push(ball(0.26, 0.5, 1.32, 0.3, flat(0xd9822b, 4, 0.2, 0), 1, 0.8, 1, 7));
  p.push(ball(0.18, 0.95, 1.26, 0.55, flat(0xc2552d, 5, 0.2, 0), 1, 0.85, 1, 8));
  p.push(box(0.75, 0.62, 0.75, 2.0, 0.31, 0.85, wood(9, WOOD_PALE), 0.3));
  p.push(cyl(0.36, 0.32, 0.85, -2.0, 0.42, 0.7, wood(11), 10));
  p.push(ring(0.365, 0.03, -2.0, 0.62, 0.7, flat(IRON, 2, 0.1, 0)));
  p.push(box(0.95, 0.42, 0.06, 0.1, 2.3, 1.42, wood(13, WOOD_PALE), 0, -0.09));
  p.push(cyl(0.12, 0.12, 0.03, 0.1, 2.3, 1.46, flat(GOLD, 1, 0.1, 0), 10, Math.PI / 2));
  return { painted: p };
}

function buildStallWreck(): Built {
  const p: THREE.BufferGeometry[] = [];
  const w = wood(21);
  for (let i = 0; i < 6; i++) {
    const a = rnd(21, i) * Math.PI * 2;
    const d = 0.3 + rnd(22, i) * 1.4;
    p.push(box(1.1 + rnd(23, i) * 0.8, 0.09, 0.22, Math.cos(a) * d, 0.06 + i * 0.03, Math.sin(a) * d, w, rnd(24, i) * 3, (rnd(25, i) - 0.5) * 0.3));
  }
  p.push(cyl(0.07, 0.09, 1.3, 0.9, 0.5, -0.4, w, 6, 0, 0.9));
  const red = C(CLOTH_RED);
  const cream = C(CLOTH_CREAM);
  const rag = new THREE.BoxGeometry(1.9, 0.04, 1.3, 5, 1, 3);
  sculpt(rag, (v) => {
    v.y += 0.14 + noise3(v.x * 2, 0, v.z * 2, 31) * 0.22;
  });
  rag.rotateY(0.5);
  rag.translate(-0.3, 0, 0.3);
  p.push(
    paint(rag, (x, _y, z, _nx, _ny, _nz, out) => {
      out.copy(Math.floor((x + 3) / 0.46) % 2 === 0 ? red : cream).multiplyScalar(0.6 + noise3(x * 3, 0, z * 3, 7) * 0.3);
    })
  );
  p.push(ball(0.2, 1.2, 0.17, 0.9, flat(0x6f9a3c, 2, 0.3, 0), 1, 0.85, 1, 5));
  return { painted: p, shadow: false };
}

function plinthParts(seed: number): THREE.BufferGeometry[] {
  return [
    stoneBlock(1.9, 0.45, 1.9, 0, 0, 0, 0, seed),
    stoneBlock(1.5, 0.65, 1.5, 0, 0.45, 0, 0.05, seed + 1),
    box(0.62, 0.24, 0.04, 0, 0.78, 0.77, flat(GOLD, 2, 0.15, 0)),
  ];
}

/** The pompous civic statue: belly out, chin up, one arm pointing at a future that never came. */
function figureParts(s: number, base: number, seed: number): THREE.BufferGeometry[] {
  const m = patina(BRONZE, VERDIGRIS, seed, base + 1.9 * s);
  const p: THREE.BufferGeometry[] = [];
  p.push(cyl(0.16 * s, 0.2 * s, 0.9 * s, -0.22 * s, base + 0.45 * s, 0, m, 8));
  p.push(cyl(0.16 * s, 0.2 * s, 0.9 * s, 0.22 * s, base + 0.45 * s, 0.05 * s, m, 8));
  p.push(ball(0.56 * s, 0, base + 1.25 * s, 0.06 * s, m, 1.05, 1.0, 1.0, seed, 0.06));
  p.push(ball(0.44 * s, 0, base + 1.78 * s, 0, m, 1.1, 0.95, 0.9, seed + 1, 0.05));
  // Cape, because of course
  p.push(box(1.0 * s, 1.45 * s, 0.12 * s, 0, base + 1.3 * s, -0.42 * s, m, 0, 0, 0.14));
  // Hand on hip
  p.push(cyl(0.1 * s, 0.11 * s, 0.6 * s, -0.62 * s, base + 1.62 * s, 0, m, 7, 0, 0.95));
  p.push(cyl(0.09 * s, 0.1 * s, 0.5 * s, -0.7 * s, base + 1.32 * s, 0.05 * s, m, 7, 0, -0.75));
  // The Visionary Gesture
  p.push(cyl(0.1 * s, 0.12 * s, 0.9 * s, 0.68 * s, base + 2.18 * s, 0.1 * s, m, 7, 0.2, -0.6));
  p.push(ball(0.12 * s, 0.95 * s, base + 2.58 * s, 0.2 * s, m, 1, 1, 1, seed + 2, 0.05));
  p.push(cone(0.05 * s, 0.28 * s, 1.03 * s, base + 2.78 * s, 0.24 * s, m, 6, 0.2, -0.6));
  // Head: chin up, heroic nose, helmet a size too big, plume
  p.push(ball(0.3 * s, 0, base + 2.34 * s, 0.04 * s, m, 1, 1.05, 1, seed + 3, 0.05));
  p.push(cone(0.09 * s, 0.34 * s, 0, base + 2.36 * s, 0.38 * s, m, 6, Math.PI / 2 - 0.25));
  p.push(cyl(0.2 * s, 0.36 * s, 0.26 * s, 0, base + 2.58 * s, 0.02 * s, m, 10));
  p.push(ball(0.14 * s, 0, base + 2.86 * s, -0.12 * s, m, 0.5, 1.5, 1.6, seed + 4, 0.1));
  // Resident pigeon
  p.push(ball(0.1 * s, 0.02 * s, base + 2.78 * s, 0.14 * s, flat(0x8d8f98, 4, 0.2, 0), 0.8, 0.9, 1.3, seed + 5, 0.05));
  return p;
}

function buildStatue(): Built {
  return { painted: [...plinthParts(201), ...figureParts(STATUE_FIGURE_SCALE, 1.08, 211)] };
}

function buildStatueFigure(): Built {
  // Feet at the origin so it can be tipped over from its ankles
  return { painted: figureParts(STATUE_FIGURE_SCALE, 0, 211) };
}

function buildStatuePlinth(): Built {
  const m = patina(BRONZE, VERDIGRIS, 211);
  return {
    painted: [
      ...plinthParts(201),
      // What is left of the boots
      cyl(0.19, 0.21, 0.22, -0.22, 1.19, 0, m, 8),
      cyl(0.18, 0.21, 0.16, 0.22, 1.16, 0.05, m, 8),
    ],
  };
}

/** The statue after gravity has had its say: lying along +Z from the plinth, in pieces. */
function buildStatueFallen(): Built {
  const cfg = TILE_FEATURE_CONFIG;
  const p: THREE.BufferGeometry[] = [];
  const body = fuse(figureParts(1.3, 0, 211));
  body.rotateY(Math.PI);
  body.rotateX(Math.PI / 2);
  body.translate(0, 0.55, cfg.statueWallFirstOffset - cfg.statueWallSegmentRadius);
  p.push(body);
  const m = patina(BRONZE, VERDIGRIS, 215);
  for (let i = 0; i < cfg.statueWallSegments; i++) {
    const z = cfg.statueWallFirstOffset + i * cfg.statueWallSpacing;
    if (i >= 2) {
      // Past the body: broken bronze and the masonry it took with it
      const lump = rockLump(1.05, 1.1, 0.8, 1.0, 220 + i, false, true);
      lump.translate((rnd(220, i) - 0.5) * 0.3, 0, z);
      p.push(lump);
      p.push(ball(0.5, (rnd(221, i) - 0.5) * 0.9, 0.75, z + 0.35, m, 1.2, 0.8, 1, 230 + i, 0.2));
    } else {
      p.push(stoneBlock(0.8, 0.45, 0.7, 1.1, 0, z + 0.4, 0.6 + i, 240 + i));
      p.push(stoneBlock(0.7, 0.4, 0.6, -1.15, 0, z - 0.3, 1.9 + i, 250 + i));
    }
  }
  return { painted: p };
}

/** The masons' union regrets to inform you that this statue is not, strictly speaking, attached. */
function buildWarningSign(): Built {
  const w = wood(261);
  const yellow = C(0xe0b12e);
  const black = C(0x1f1a14);
  const board = new THREE.BoxGeometry(0.95, 0.6, 0.06, 6, 1, 1);
  board.rotateZ(-0.1);
  board.translate(0, 1.25, 0.05);
  return {
    painted: [
      cyl(0.05, 0.07, 1.5, 0, 0.75, 0, w, 6, 0, 0.06),
      paint(board, (x, y, z, _nx, _ny, _nz, out) => {
        // Hazard stripes
        out.copy(Math.floor((x + y + 4) / 0.2) % 2 === 0 ? yellow : black).multiplyScalar(0.8 + noise3(x * 5, y * 5, z, 262) * 0.25);
      }, false),
      box(1.3, 0.05, 0.05, 0.75, 0.55, 0, flat(0xc9a13a, 3, 0.2, 0), 0, -0.25),
      cyl(0.04, 0.05, 0.9, 1.45, 0.45, 0, w, 6, 0, -0.05),
    ],
    shadow: false,
  };
}

function buildBrazier(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const iron = flat(IRON, 2, 0.18, 0.2);
  p.push(cyl(0.5, 0.64, 0.42, 0, 0.21, 0, stonePainter(301, 0.5), 9));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    p.push(cyl(0.05, 0.06, 1.0, Math.cos(a) * 0.3, 0.86, Math.sin(a) * 0.3, iron, 5, Math.sin(a) * 0.32, -Math.cos(a) * 0.32));
  }
  p.push(cyl(0.74, 0.36, 0.44, 0, 1.4, 0, iron, 10));
  p.push(ring(0.74, 0.05, 0, 1.62, 0, flat(RUST, 3, 0.2, 0)));
  p.push(ball(0.56, 0, 1.56, 0, flat(0x241c1a, 5, 0.3, 0), 1, 0.3, 1, 303, 0.25));
  g.push(flame(0, 1.6, 0, 0.36, 1.0, 1));
  g.push(flame(0.2, 1.6, 0.12, 0.2, 0.62, 2.3));
  g.push(flame(-0.18, 1.6, -0.14, 0.18, 0.5, 4.1));
  return { painted: p, glow: g };
}

function buildAlchemyVat(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const iron = flat(IRON, 2, 0.18, 0.2);
  const copper = patina(COPPER, VERDIGRIS, 311);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    p.push(cyl(0.06, 0.07, 1.1, Math.cos(a) * 0.72, 0.5, Math.sin(a) * 0.72, iron, 5, -Math.sin(a) * 0.3, Math.cos(a) * 0.3));
  }
  p.push(ball(0.95, 0, 1.0, 0, copper, 1, 0.86, 1, 312, 0.04));
  p.push(ring(0.78, 0.09, 0, 1.62, 0, copper));
  // A ladle, a label nobody read, and embers underneath
  p.push(cyl(0.035, 0.035, 1.3, 0.55, 1.95, 0.1, wood(5), 5, 0, -0.5));
  p.push(box(0.5, 0.36, 0.04, 0, 1.0, 0.95, flat(CLOTH_CREAM, 4, 0.12, 0), 0, 0.1));
  p.push(cyl(0.09, 0.09, 0.8, 0.1, 0.1, 0, wood(7), 6, Math.PI / 2, 0, 0.6));
  p.push(cyl(0.09, 0.09, 0.8, -0.1, 0.1, 0.1, wood(8), 6, Math.PI / 2, 0, -0.7));
  g.push(cyl(0.72, 0.72, 0.06, 0, 1.64, 0, glowUp(0x15803d, 0x4fe07f, 1.6, 1.7), 14));
  g.push(ball(0.16, 0.25, 1.72, 0.1, glowUp(0x22a05a, 0x8af0a8, 1.6, 1.9), 1, 1, 1, 3, 0));
  g.push(ball(0.1, -0.3, 1.7, -0.2, glowUp(0x22a05a, 0x8af0a8, 1.6, 1.85), 1, 1, 1, 4, 0));
  g.push(ball(0.07, 0.05, 1.98, -0.05, glowUp(0x22a05a, 0x8af0a8, 1.8, 2.05), 1, 1, 1, 5, 0));
  g.push(ball(0.2, 0, 0.14, 0.05, glowUp(0xc2410c, 0xffb347, 0.05, 0.3), 1.4, 0.5, 1.4, 6, 0.2));
  return { painted: p, glow: g };
}

function buildDeadfallLog(): Built {
  const p: THREE.BufferGeometry[] = [];
  const bark = C(0x4a3323);
  const barkLight = C(0x7b5a3e);
  const moss = C(0x5f8a3c);
  const cut = C(0xc9a875);
  const log = new THREE.CylinderGeometry(0.72, 0.84, 3.3, 11, 5);
  log.rotateZ(Math.PI / 2);
  sculpt(log, (v) => {
    const k = 1 + (noise3(v.x * 1.2, v.y * 2, v.z * 2, 321) - 0.5) * 0.3;
    v.y *= k;
    v.z *= k;
  });
  log.translate(0, 0.74, 0);
  p.push(
    paint(log, (x, y, z, nx, ny, _nz, out) => {
      out.copy(bark).lerp(barkLight, noise3(x * 4, y * 2, z * 2, 322) * 0.7);
      out.lerp(moss, smooth(0.35, 0.9, ny) * smooth(0.35, 0.6, fbm3(x * 1.5, y, z * 1.5, 323)) * 0.9);
      if (Math.abs(nx) > 0.9) out.copy(cut).multiplyScalar(0.75 + Math.sin(Math.hypot(y - 0.74, z) * 22) * 0.12);
      out.multiplyScalar(0.62 + smooth(0, 0.9, y) * 0.38);
    })
  );
  // A branch stub, bracket fungus and the stump it came from
  p.push(cyl(0.12, 0.2, 1.0, 0.5, 1.45, 0.25, wood(324, 0x6a4a30), 6, 0.35, -0.3));
  p.push(cyl(0.22, 0.26, 0.07, -0.7, 1.05, 0.72, flat(0xd98a2b, 3, 0.2, 0), 8));
  p.push(cyl(0.17, 0.2, 0.06, -0.4, 0.8, 0.82, flat(0xe2a13c, 4, 0.2, 0), 8));
  const stump = trunk(0.75, 0.5, 0.6, 0.05, 325);
  stump.translate(-1.55, 0, -1.25);
  p.push(stump);
  const rock = rockLump(0.5, 1, 0.7, 1, 326, true, false);
  rock.translate(1.45, 0, 1.05);
  p.push(rock);
  return { painted: p };
}

function crate(size: number, x: number, y: number, z: number, ry: number, seed: number): THREE.BufferGeometry[] {
  const pale = C(WOOD_PALE);
  const dark = C(WOOD_DARK);
  const g = new THREE.BoxGeometry(size, size, size, 4, 4, 4);
  g.rotateY(ry);
  g.translate(x, y + size / 2, z);
  const body = paint(
    g,
    (px, py, pz, _nx, ny, _nz, out) => {
      // Plank lines
      const plank = Math.abs(((py - y) / size) * 4 % 1 - 0.5) < 0.42 ? 1 : 0.55;
      out.copy(dark).lerp(pale, 0.5 + noise3(px * 3, py * 7, pz * 3, seed) * 0.5);
      out.multiplyScalar(plank * (0.8 + smooth(-0.3, 0.9, ny) * 0.25) * (0.7 + smooth(0, 0.8, py) * 0.3));
    },
    false
  );
  return [body, box(size * 1.04, size * 0.1, size * 1.04, x, y + size * 0.5, z, flat(IRON, seed, 0.15, 0), ry)];
}

function buildCrateStack(): Built {
  const p: THREE.BufferGeometry[] = [];
  p.push(...crate(1.3, -0.55, 0, -0.3, 0.1, 331));
  p.push(...crate(1.15, 0.75, 0, 0.35, -0.25, 332));
  p.push(...crate(0.95, -0.3, 1.3, -0.15, 0.5, 333));
  p.push(ball(0.5, 0.35, 0.36, -1.0, flat(0xb9a47c, 5, 0.2, 0.3), 1.1, 0.75, 0.9, 334, 0.15));
  p.push(ball(0.42, 0.9, 1.5, 0.3, flat(0xb09a72, 6, 0.2, 0), 1.0, 0.7, 0.9, 335, 0.15));
  p.push(ring(0.32, 0.08, -1.05, 0.09, 0.9, flat(0x9a8456, 7, 0.2, 0.2)));
  return { painted: p };
}

/** Glowcap Brush: teal-green undergrowth with tall glowing mushrooms. Stand in it to hide. */
function buildGlowcapBrush(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const deep = C(0x143a36);
  const mid = C(0x2c7a5c);
  const tip = C(0x8fd67a);
  const R = TILE_FEATURE_CONFIG.brushRadius;
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rnd(341, i);
    const d = i < 3 ? rnd(342, i) * R * 0.3 : R * (0.5 + rnd(342, i) * 0.36);
    const r = 0.8 + rnd(343, i) * 0.5;
    const bush = blob(r, 1.15, 0.62, 1.15, 0.28, 2.1, 344 + i, 9, 6);
    bush.translate(Math.cos(a) * d, r * 0.42, Math.sin(a) * d);
    p.push(
      paint(bush, (x, y, z, _nx, ny, _nz, out) => {
        out.copy(deep).lerp(mid, smooth(-0.4, 0.5, ny));
        out.lerp(tip, smooth(0.2, 0.8, ny) * smooth(0.45, 0.6, fbm3(x * 2.5, y * 2.5, z * 2.5, 345 + i)) * 0.75);
        out.multiplyScalar(0.6 + smooth(0, 0.7, y) * 0.4);
      })
    );
  }
  const stemC = flat(0xd8cfba, 3, 0.1, 0.4);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    const d = R * (0.25 + rnd(346, i) * 0.5);
    const h = 1.1 + rnd(347, i) * 0.9;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    p.push(cyl(0.08, 0.14, h, x, h / 2, z, stemC, 6, 0, (rnd(348, i) - 0.5) * 0.2));
    const cap = new THREE.SphereGeometry(0.42 + rnd(349, i) * 0.2, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.7, 1);
    cap.translate(x, h - 0.04, z);
    g.push(paint(cap, glowUp(0x0f5f78, 0x4fd0e8, h, h + 0.3)));
  }
  return { painted: p, glow: g, shadow: false };
}

function buildBarricade(): Built {
  const p: THREE.BufferGeometry[] = [];
  const w = wood(351, 0x6a4a30);
  for (let i = 0; i < 6; i++) {
    const x = -1.25 + i * 0.5;
    const lean = 0.5 + rnd(352, i) * 0.15;
    p.push(cyl(0.1, 0.13, 1.7, x, 0.68, 0.15, w, 6, lean));
    p.push(cone(0.1, 0.34, x, 1.42, 0.62, flat(WOOD_PALE, i, 0.15, 0), 6, lean));
  }
  p.push(cyl(0.1, 0.1, 3.0, 0, 0.62, 0.05, w, 6, 0, Math.PI / 2));
  p.push(cyl(0.09, 0.11, 1.5, -1.1, 0.6, -0.35, w, 6, -0.6));
  p.push(cyl(0.09, 0.11, 1.5, 1.1, 0.6, -0.35, w, 6, -0.6));
  return { painted: p };
}

function buildIceSpire(): Built {
  const g: THREE.BufferGeometry[] = [];
  const ice = glowUp(0x0c4a6e, 0xe0f2fe, 0.1, 3.6);
  const rime = glowUp(0x1e3a5f, 0xbae6fd, 0.0, 0.65);

  // 1. Multi-faceted central glacial monolith (tapered hexagonal column + beveled crystal crown)
  g.push(cyl(0.68, 0.96, 2.45, 0, 1.22, 0, ice, 6, 0, 0.04, 0.2));
  g.push(cone(0.68, 1.38, 0.05, 3.12, 0, ice, 6, 0, 0.04));

  // 2. Asymmetrical flanking glacial shards erupting around the monolith
  const shards: Array<[number, number, number, number, number, number, number]> = [
    [0.78, 0.24, 0.52, 2.35, 0.12, -0.32, 6],
    [-0.66, 0.48, 0.46, 2.05, -0.22, 0.36, 5],
    [-0.18, -0.78, 0.44, 1.78, -0.34, 0.16, 5],
    [0.44, -0.62, 0.36, 1.48, -0.26, -0.28, 5],
    [-0.76, -0.26, 0.34, 1.32, 0.18, 0.42, 5],
    [0.24, 0.76, 0.38, 1.62, 0.34, -0.14, 5],
  ];
  for (const [x, z, r, h, rx, rz, seg] of shards) {
    // Beveled shard base + pointed tip
    g.push(cyl(r * 0.65, r, h * 0.52, x, h * 0.26, z, ice, seg, rx, rz));
    g.push(cone(r * 0.66, h * 0.58, x - rz * h * 0.34, h * 0.74, z + rx * h * 0.34, ice, seg, rx, rz));
  }

  // 3. Crystalline ground rime collar framing the monolith's base
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const rx = Math.cos(a) * 1.12;
    const rz = Math.sin(a) * 1.12;
    g.push(cone(0.42, 0.52, rx, 0.18, rz, rime, 5, Math.sin(a) * 0.72, -Math.cos(a) * 0.72));
  }
  g.push(cyl(1.18, 1.36, 0.16, 0, 0.08, 0, rime, 8));

  return { glow: g, shadow: false };
}

function buildFlameWall(): Built {
  const g: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const x = -1.4 + i * 0.47;
    g.push(flame(x, 0, (rnd(361, i) - 0.5) * 0.4, 0.42, 1.5 + rnd(362, i) * 0.9, i * 1.3));
  }
  return { glow: g, shadow: false };
}

// ---- Biome centrepieces ---------------------------------------------------------------------
/** Somebody lives in this tree and would rather you did not knock. */
function buildHollowOak(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const H = HOLLOW_OAK_HEIGHT;
  p.push(trunk(H, 0.85, 1.0, 0.35, 401));
  // Stubby boughs with modest tufts: enough to say "oak", not enough to hide a fight
  const boughs: [number, number, number, number][] = [
    [1.0, H - 0.6, 0.3, 1.25],
    [-0.9, H - 0.2, -0.5, 1.1],
    [0.2, H + 0.5, 0.2, 1.35],
    [-0.4, H - 1.3, 0.9, 0.85],
  ];
  boughs.forEach(([x, y, z, r], i) => p.push(canopyLobe(x + 0.35, y, z, r, 0.72, 402 + i)));
  p.push(cyl(0.16, 0.3, 1.6, 1.3, H - 1.5, 0.2, wood(403, 0x5a3f2a), 6, 0, -1.0));
  // Round door, brass knob, doormat
  const doorP = wood(404, 0x8a3b2a);
  p.push(cyl(0.62, 0.62, 0.5, 0, 0.8, 1.4, doorP, 12, Math.PI / 2));
  p.push(box(1.24, 0.5, 0.5, 0, 0.3, 1.4, doorP));
  p.push(ring(0.66, 0.08, 0, 0.8, 1.66, flat(0x2e2016, 2, 0.15, 0), true));
  p.push(ball(0.08, 0.3, 0.75, 1.7, flat(GOLD, 1, 0.1, 0), 1, 1, 1, 1, 0));
  p.push(box(1.1, 0.04, 0.6, 0, 0.03, 2.2, flat(0x8a7350, 3, 0.25, 0)));
  // Crooked chimney with an ember, a lit window and a lantern on a hook
  p.push(cyl(0.13, 0.15, 1.2, -0.75, H - 1.9, -0.2, flat(IRON, 4, 0.15, 0), 7, 0, 0.5));
  g.push(ball(0.1, -1.08, H - 1.42, -0.2, glowUp(0xd9480f, 0xffc15e, H - 1.5, H - 1.3), 1, 1, 1, 1, 0));
  p.push(ring(0.26, 0.06, 0.5, 2.45, 0.98, wood(405, WOOD_PALE), true));
  g.push(cyl(0.23, 0.23, 0.3, 0.5, 2.45, 0.86, glowUp(0xf59e0b, 0xfff0b0, 2.3, 2.6), 10, Math.PI / 2));
  p.push(cyl(0.03, 0.03, 0.9, -0.7, 1.95, 1.05, flat(IRON, 5, 0.1, 0), 5, 1.0));
  g.push(ball(0.14, -0.7, 1.6, 1.42, glowUp(0xf59e0b, 0xfff0b0, 1.45, 1.7), 1, 1.2, 1, 2, 0));
  // Mushrooms on the roots
  const m = WorldProps.get('mushrooms');
  if (m.painted && m.glow) {
    for (const [x, z, s] of [[1.6, 0.9, 1.3], [-1.5, 1.1, 1.1], [-1.2, -1.4, 1.4]] as [number, number, number][]) {
      const a = m.painted.clone();
      a.scale(s, s, s);
      a.translate(x, 0, z);
      p.push(a);
      const b = m.glow.clone();
      b.scale(s, s, s);
      b.translate(x, 0, z);
      g.push(b);
    }
  }
  return { painted: p, glow: g };
}

/** A tomb whose occupant has opinions about being disturbed. */
function buildSarcophagus(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(411, 0.7);
  p.push(stoneBlock(4.6, 0.32, 3.0, 0, 0, 0, 0, 412));
  p.push(stoneBlock(3.9, 0.3, 2.3, 0, 0.32, 0, 0.02, 413));
  p.push(box(3.0, 0.9, 1.35, 0, 1.07, 0, stone));
  // Lid shoved aside from within, effigy still looking dignified about it
  p.push(box(3.2, 0.2, 1.5, 0.25, 1.62, 0.28, stone, 0.22, 0.04));
  p.push(ball(0.36, 0.25, 1.86, 0.28, stone, 3.0, 0.6, 1.2, 414, 0.05));
  p.push(ball(0.24, -1.0, 1.9, 0.02, stone, 1, 0.9, 1, 415, 0.05));
  g.push(box(2.5, 0.1, 0.5, -0.1, 1.5, -0.3, glowUp(0x0f766e, 0x5eead4, 1.4, 1.6)));
  // One bony hand, holding a sign
  const bone = flat(BONE, 3, 0.12, 0);
  p.push(cyl(0.05, 0.05, 0.6, 1.2, 1.75, -0.62, bone, 5, 0.5, 0.2));
  p.push(ball(0.09, 1.27, 2.02, -0.78, bone, 1, 1, 1, 2, 0.1));
  p.push(cyl(0.03, 0.03, 0.8, 1.3, 2.35, -0.82, wood(416), 5));
  p.push(box(0.8, 0.42, 0.05, 1.3, 2.75, -0.82, wood(417, WOOD_PALE), 0.2, -0.08));
  for (const [x, z, h] of [[-2.0, 1.2, 0.35], [2.0, 1.25, 0.5], [-2.05, -1.2, 0.45], [2.05, -1.15, 0.3]] as [number, number, number][]) {
    candle(x, 0.32, z, h, p, g);
  }
  return { painted: p, glow: g };
}

/** Goblin toll booth. The toll is whatever you have. */
function buildTollBooth(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const w = wood(421);
  const pale = wood(422, WOOD_PALE);
  p.push(box(2.3, 2.5, 2.0, -1.6, 1.25, 0, w, 0, 0.03));
  p.push(box(2.9, 0.16, 2.7, -1.6, 2.72, 0, flat(0x6e3a2a, 3, 0.25, 0), 0, 0.2));
  // Serving hatch, coin shelf and a gold "pay here" disc
  p.push(box(1.2, 0.9, 0.06, -1.6, 1.6, 1.01, flat(0x1a1410, 1, 0.1, 0)));
  p.push(box(1.5, 0.08, 0.45, -1.6, 1.1, 1.2, pale));
  p.push(cyl(0.3, 0.3, 0.05, -1.6, 2.35, 1.04, flat(GOLD, 2, 0.12, 0), 12, Math.PI / 2));
  g.push(ball(0.13, -2.45, 2.1, 1.15, glowUp(0xf59e0b, 0xfff0b0, 2.0, 2.25), 1, 1.2, 1, 3, 0));
  p.push(cyl(0.025, 0.025, 0.5, -2.45, 2.42, 1.15, flat(IRON, 4, 0.1, 0), 5));
  // Barrier arm with counterweight, stuck at a jaunty angle
  p.push(cyl(0.13, 0.16, 1.5, 0.2, 0.75, 0.6, w, 7));
  const red = C(0xb9382c);
  const white = C(0xe8e0cc);
  const arm = new THREE.BoxGeometry(4.6, 0.16, 0.16, 12, 1, 1);
  arm.translate(1.9, 0, 0);
  arm.rotateZ(0.42);
  arm.translate(0.2, 1.45, 0.6);
  p.push(
    paint(arm, (x, y, z, _nx, _ny, _nz, out) => {
      const along = Math.hypot(x - 0.2, y - 1.45);
      out.copy(Math.floor(along / 0.55) % 2 === 0 ? red : white).multiplyScalar(0.8 + noise3(x * 4, y * 4, z * 4, 5) * 0.25);
    }, false)
  );
  p.push(ball(0.3, -0.25, 1.26, 0.6, flat(0x6b6660, 5, 0.2, 0), 1, 1, 1, 423, 0.2));
  // The takings
  p.push(ball(0.42, 0.9, 0.3, -0.8, flat(0xb9a47c, 6, 0.2, 0.3), 1, 0.8, 1, 424, 0.15));
  p.push(ball(0.34, 1.5, 0.25, -0.5, flat(0xb09a72, 7, 0.2, 0.3), 1, 0.8, 1, 425, 0.15));
  p.push(ball(0.18, 1.15, 0.12, -0.2, flat(GOLD, 8, 0.2, 0), 1.3, 0.5, 1.3, 426, 0.3));
  return { painted: p, glow: g };
}

function buildGrandStatue(): Built {
  const p: THREE.BufferGeometry[] = [];
  const stone = stonePainter(431, 0.8);
  p.push(cyl(2.9, 3.1, 0.35, 0, 0.175, 0, stone, 8));
  p.push(cyl(2.2, 2.4, 0.4, 0, 0.55, 0, stone, 8));
  p.push(stoneBlock(1.9, 1.3, 1.9, 0, 0.75, 0, 0.04, 432));
  p.push(box(1.0, 0.4, 0.05, 0, 1.5, 0.98, flat(GOLD, 2, 0.15, 0)));
  p.push(...figureParts(1.55, 2.05, 433));
  // More pigeons. There are always more pigeons.
  p.push(ball(0.16, 1.4, 0.82, 0.9, flat(0x8d8f98, 4, 0.2, 0), 0.8, 0.9, 1.3, 434, 0.05));
  p.push(ball(0.16, -1.2, 0.82, -1.3, flat(0x9a9288, 5, 0.2, 0), 0.8, 0.9, 1.3, 435, 0.05));
  return { painted: p };
}

function buildMoonwell(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    p.push(stoneBlock(1.25, 0.75 + rnd(441, i) * 0.2, 0.7, Math.cos(a) * 2.3, 0, Math.sin(a) * 2.3, -a + Math.PI / 2, 442 + i));
  }
  p.push(cyl(3.3, 3.5, 0.14, 0, 0.07, 0, stonePainter(443, 0.3), 10));
  g.push(cyl(2.0, 2.0, 0.08, 0, 0.6, 0, glowUp(0x3f6fc0, 0x8fb6f0, 0.5, 0.7), 20));
  // Crescent arch with a hanging moon-lamp
  const arch = new THREE.TorusGeometry(2.55, 0.24, 6, 14, Math.PI);
  arch.translate(0, 0.5, 0);
  p.push(paint(arch, stonePainter(444, 1.0)));
  p.push(cyl(0.02, 0.02, 0.8, 0, 2.6, 0, flat(IRON, 2, 0.1, 0), 4));
  g.push(ball(0.3, 0, 2.05, 0, glowUp(0x7fa0e0, 0xcfe0ff, 1.8, 2.3), 1, 1, 1, 1, 0));
  return { painted: p, glow: g };
}

function buildIronBarrow(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const turf = C(0x4f7a3a);
  const earth = C(0x5a4632);
  const mound = blob(3.3, 1.1, 0.62, 1.0, 0.12, 1.4, 451, 14, 8);
  sculpt(mound, (v) => {
    if (v.y < 0) v.y *= 0.05;
  });
  p.push(
    paint(mound, (x, y, z, _nx, ny, _nz, out) => {
      out.copy(earth).lerp(turf, smooth(0.2, 0.8, ny) * (0.6 + fbm3(x, y, z, 452) * 0.5));
      out.multiplyScalar(0.7 + smooth(0, 1.2, y) * 0.3);
    })
  );
  // Stone doorway with something still awake inside
  p.push(stoneBlock(0.6, 1.7, 0.7, -0.85, 0, 2.85, 0.05, 453));
  p.push(stoneBlock(0.6, 1.7, 0.7, 0.85, 0, 2.85, -0.04, 454));
  p.push(stoneBlock(2.5, 0.5, 0.8, 0, 1.7, 2.85, 0.02, 455));
  p.push(box(1.1, 1.7, 0.1, 0, 0.85, 2.7, flat(0x0f0d0c, 1, 0.1, 0)));
  g.push(box(0.9, 0.14, 0.06, 0, 0.25, 2.78, glowUp(0x0f766e, 0x5eead4, 0.15, 0.35)));
  // The iron crown, rusting on top
  const rust = patina(IRON, RUST, 456);
  p.push(ring(0.85, 0.12, 0, 2.2, 0, rust));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    p.push(cone(0.13, 0.75, Math.cos(a) * 0.85, 2.6, Math.sin(a) * 0.85, rust, 5));
  }
  for (const [x, z, h] of [[-3.4, -1.6, 1.9], [3.5, -1.2, 1.5], [-2.9, 2.6, 1.2]] as [number, number, number][]) {
    p.push(stoneBlock(0.7, h, 0.5, x, 0, z, x, 457 + h));
  }
  return { painted: p, glow: g };
}

function buildRiftCrown(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const base = stonePainter(461, 0.4);
  const crack = C(0x1a1024);
  p.push(
    paint(new THREE.CylinderGeometry(3.1, 3.4, 0.3, 14, 1).translate(0, 0.15, 0), (x, y, z, nx, ny, nz, out) => {
      base(x, y, z, nx, ny, nz, out);
      out.lerp(crack, smooth(0.5, 0.56, noise3(x * 1.3, 0, z * 1.3, 462)) * 0.85);
    })
  );
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    p.push(stoneBlock(0.8, 0.6 + rnd(463, i), 0.7, Math.cos(a) * 2.6, 0.2, Math.sin(a) * 2.6, a, 464 + i));
  }
  // The rift, and the First Crown turning slowly above it
  const rift = glowUp(0x6b21a8, 0xf0abfc, 0.3, 3.2);
  for (const [x, z, h, lean] of [[0, 0, 3.2, 0.05], [0.5, 0.2, 2.0, -0.3], [-0.45, -0.15, 2.4, 0.28]] as [number, number, number, number][]) {
    const shard = new THREE.OctahedronGeometry(0.42, 0);
    shard.scale(0.6, h / 0.84, 0.25);
    shard.rotateZ(lean);
    shard.translate(x, h / 2 + 0.3, z);
    g.push(paint(shard, rift));
  }
  const gold = flat(GOLD, 3, 0.2, 0);
  p.push(ring(0.62, 0.1, 0, 4.0, 0, gold));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    p.push(cone(0.12, 0.5, Math.cos(a) * 0.62, 4.3, Math.sin(a) * 0.62, gold, 5));
  }
  return { painted: p, glow: g };
}

// ---- Monster camps --------------------------------------------------------------------------
function buildWarTotem(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  // Patched hide tent
  const hide = C(0x8a5a3a);
  const patch = C(0xb07a4a);
  const stitch = C(0x2e1f16);
  const tent = new THREE.ConeGeometry(1.45, 2.0, 7, 4);
  sculpt(tent, (v) => {
    v.x += (noise3(v.x * 2, v.y * 2, v.z * 2, 501) - 0.5) * 0.2;
  });
  tent.translate(-0.9, 1.0, -0.3);
  p.push(
    paint(tent, (x, y, z, _nx, _ny, _nz, out) => {
      const n = noise3(x * 1.6, y * 1.6, z * 1.6, 502);
      out.copy(n > 0.55 ? patch : hide);
      if (Math.abs(n - 0.55) < 0.03) out.copy(stitch);
      out.multiplyScalar(0.65 + smooth(0, 1.6, y) * 0.35);
    })
  );
  p.push(box(0.6, 0.9, 0.05, -0.9, 0.45, 1.02, flat(0x140f0c, 1, 0.1, 0), 0, 0, -0.3));
  // Totem pole: three faces, each crosser than the last
  const faces = [0xa83a2c, 0xc98a2b, 0x2f7f78];
  faces.forEach((hex, i) => {
    const y = 0.5 + i * 0.85;
    p.push(ball(0.46 - i * 0.03, 1.1, y, 0.4, flat(hex, 503 + i, 0.25, i === 0 ? 0.3 : 0), 1, 0.95, 0.9, 504 + i, 0.08));
    p.push(box(0.5, 0.08, 0.1, 1.1, y - 0.18, 0.8, flat(0x1f1612, 1, 0.1, 0)));
    g.push(ball(0.07, 0.95, y + 0.1, 0.8, glowUp(0xd9480f, 0xffd27a, y, y + 0.2), 1, 1, 1, 1, 0));
    g.push(ball(0.07, 1.25, y + 0.1, 0.8, glowUp(0xd9480f, 0xffd27a, y, y + 0.2), 1, 1, 1, 2, 0));
  });
  const boneP = flat(BONE, 3, 0.12, 0);
  p.push(cone(0.1, 0.7, 0.7, 3.05, 0.4, boneP, 6, 0, 0.7));
  p.push(cone(0.1, 0.7, 1.5, 3.05, 0.4, boneP, 6, 0, -0.7));
  p.push(ball(0.2, 1.1, 2.95, 0.42, boneP, 1, 1.05, 1.1, 505, 0.06));
  // Crossed spears and a cook-fire
  p.push(cyl(0.035, 0.035, 2.6, 0.2, 1.2, -1.0, wood(506), 5, 0, 0.3));
  p.push(cyl(0.035, 0.035, 2.6, 0.4, 1.2, -1.0, wood(507), 5, 0, -0.3));
  p.push(cyl(0.08, 0.08, 0.8, 0.1, 0.08, 1.4, wood(508), 5, Math.PI / 2, 0, 0.5));
  p.push(cyl(0.08, 0.08, 0.8, 0.15, 0.1, 1.45, wood(509), 5, Math.PI / 2, 0, -0.6));
  g.push(flame(0.12, 0.1, 1.42, 0.22, 0.6, 2));
  return { painted: p, glow: g };
}

function buildCryptObelisk(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const earth = C(0x4a3f36);
  const moss = C(0x4f6a3a);
  const mound = blob(1.5, 1.15, 0.5, 1.0, 0.18, 1.6, 511, 12, 7);
  sculpt(mound, (v) => {
    if (v.y < 0) v.y *= 0.05;
  });
  p.push(
    paint(mound, (x, y, z, _nx, ny, _nz, out) => {
      out.copy(earth).lerp(moss, smooth(0.4, 0.9, ny) * smooth(0.45, 0.6, fbm3(x * 2, y * 2, z * 2, 512)));
      out.multiplyScalar(0.7 + smooth(0, 0.6, y) * 0.3);
    })
  );
  const stone = stonePainter(513, 1.2);
  const ob = new THREE.CylinderGeometry(0.26, 0.5, 2.7, 4, 3);
  ob.rotateY(Math.PI / 4);
  ob.rotateZ(0.12);
  ob.translate(0, 1.85, -0.2);
  p.push(paint(ob, stone, false));
  p.push(cone(0.3, 0.4, 0.19, 3.38, -0.2, stone, 4));
  for (let i = 0; i < 4; i++) {
    g.push(box(0.2, 0.09, 0.03, 0.03 + i * 0.045, 1.3 + i * 0.42, 0.17 - i * 0.03, glowUp(0x0f9a80, 0x8dffe0, 1.2, 2.8), 0, 0.12 + (i % 2) * 0.5));
  }
  // An open grave slab, and evidence of former tenants
  p.push(box(1.5, 0.14, 0.8, 0.5, 0.42, 1.0, stonePainter(514, 0.6), 0.5, 0.12));
  const bone = flat(BONE, 3, 0.12, 0);
  p.push(cyl(0.04, 0.04, 0.6, -0.9, 0.3, 0.9, bone, 5, Math.PI / 2, 0, 0.8));
  p.push(cyl(0.04, 0.04, 0.5, -1.1, 0.26, 0.6, bone, 5, Math.PI / 2, 0, -0.4));
  p.push(ball(0.17, -0.6, 0.42, 1.15, bone, 1, 1.05, 1.1, 515, 0.06));
  return { painted: p, glow: g };
}

function buildCultArch(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const dark = C(0x4a4458);
  const darkStone: Painter = (x, y, z, nx, ny, nz, out) => {
    stonePainter(521, 0.9)(x, y, z, nx, ny, nz, out);
    out.lerp(dark, 0.6);
  };
  p.push(box(0.6, 2.4, 0.6, -1.15, 1.2, 0, darkStone, 0, 0.06));
  p.push(box(0.6, 2.3, 0.6, 1.15, 1.15, 0, darkStone, 0, -0.05));
  p.push(box(1.6, 0.5, 0.6, -0.55, 2.75, 0, darkStone, 0, 0.5));
  p.push(box(1.6, 0.5, 0.6, 0.55, 2.75, 0, darkStone, 0, -0.5));
  p.push(cone(0.22, 0.5, 0, 3.4, 0, flat(IRON, 2, 0.15, 0), 5));
  // The portal itself
  const mem = new THREE.SphereGeometry(1.0, 14, 10);
  mem.scale(0.86, 1.2, 0.1);
  mem.translate(0, 1.35, 0);
  const inner = C(0xf0abfc);
  const outer = C(0x4c1d95);
  g.push(
    paint(mem, (x, y, _z, _nx, _ny, _nz, out) => {
      out.copy(inner).lerp(outer, smooth(0.1, 1.0, Math.hypot(x / 0.86, (y - 1.35) / 1.2)));
    })
  );
  for (const [x, z, h] of [[-1.7, 0.8, 0.3], [1.75, 0.7, 0.45], [-0.6, 1.3, 0.25], [0.7, 1.35, 0.35]] as [number, number, number][]) {
    candle(x, 0, z, h, p, g);
  }
  p.push(ring(1.9, 0.05, 0, 0.03, 0.3, flat(0x5b2a6e, 3, 0.2, 0)));
  return { painted: p, glow: g };
}

// ---- Shrines --------------------------------------------------------------------------------
function buildShrineHealing(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(601, 0.6);
  p.push(cyl(0.7, 0.9, 0.3, 0, 0.15, 0, stone, 9));
  p.push(cyl(0.3, 0.4, 0.8, 0, 0.7, 0, stone, 8));
  p.push(cyl(0.95, 0.4, 0.4, 0, 1.3, 0, stone, 12));
  g.push(cyl(0.82, 0.82, 0.05, 0, 1.5, 0, glowUp(0x15803d, 0x5fe89a, 1.45, 1.55), 14));
  g.push(ball(0.16, 0, 1.95, 0, glowUp(0x22a05a, 0x9af7bd, 1.8, 2.1), 1, 1.4, 1, 1, 0));
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    p.push(ball(0.3, Math.cos(a) * 0.75, 0.3 + i * 0.25, Math.sin(a) * 0.75, flat(0x4f8a3c, 602 + i, 0.3, 0.2), 1, 0.7, 1, 603 + i, 0.25));
  }
  return { painted: p, glow: g };
}

function buildShrineDrum(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const w = wood(611);
  p.push(cyl(0.06, 0.08, 1.3, -0.7, 0.6, 0.3, w, 5, 0, 0.3));
  p.push(cyl(0.06, 0.08, 1.3, 0.7, 0.6, 0.3, w, 5, 0, -0.3));
  p.push(cyl(0.06, 0.08, 1.3, 0, 0.6, -0.6, w, 5, -0.3));
  p.push(cyl(0.95, 0.85, 0.9, 0, 1.3, 0, flat(0x9c2f24, 612, 0.25, 0), 14, 0.25));
  p.push(cyl(0.97, 0.97, 0.06, 0, 1.75, 0.11, flat(0xd9c49a, 613, 0.15, 0), 14, 0.25));
  g.push(ring(0.93, 0.05, 0, 1.3, 0, glowUp(0xd97706, 0xffd27a, 1.1, 1.5)));
  const bone = flat(BONE, 3, 0.12, 0);
  p.push(cyl(0.05, 0.05, 0.9, 0.5, 2.0, 0.3, bone, 5, 0.6, 0.5));
  p.push(cyl(0.05, 0.05, 0.9, -0.4, 1.95, 0.35, bone, 5, 0.5, -0.6));
  p.push(cyl(0.03, 0.03, 2.6, -1.2, 1.3, -0.5, w, 5));
  p.push(box(0.6, 0.9, 0.04, -0.88, 2.1, -0.5, flat(CLOTH_RED, 614, 0.2, 0)));
  return { painted: p, glow: g };
}

function buildShrineVent(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const lump = rockLump(0.55 + rnd(621, i) * 0.3, 1, 0.8, 1, 622 + i, false, false);
    lump.translate(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15);
    p.push(lump);
  }
  g.push(cyl(0.95, 0.95, 0.1, 0, 0.12, 0, glowUp(0xb91c1c, 0xffb347, 0.05, 0.2), 12));
  g.push(flame(0, 0.1, 0, 0.3, 0.9, 3));
  return { painted: p, glow: g, shadow: false };
}

function buildShrineBriar(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stem = flat(0x3f4a26, 631, 0.3, 0.3);
  const thorn = flat(0x8a6a44, 632, 0.2, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rnd(633, i);
    const r = 0.8 + rnd(634, i) * 0.7;
    const hoop = new THREE.TorusGeometry(r, 0.12, 5, 12, Math.PI);
    hoop.rotateY(a);
    hoop.translate(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
    p.push(paint(hoop, stem));
    for (let k = 1; k < 5; k++) {
      const t = (k / 5) * Math.PI;
      const lx = Math.cos(t) * r;
      const ly = Math.sin(t) * r;
      p.push(cone(0.08, 0.34, Math.cos(a) * (lx + 0.5), ly + 0.1, Math.sin(a) * 0.5 - Math.sin(a) * lx, thorn, 4));
    }
    g.push(ball(0.09, Math.cos(a) * 0.5, r * 0.98, Math.sin(a) * 0.5, glowUp(0x9d174d, 0xfda4af, r * 0.9, r * 1.1), 1, 0.7, 1, i + 1, 0.2));
  }
  return { painted: p, glow: g, shadow: false };
}

function buildShrineObelisk(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(641, 0.8);
  p.push(stoneBlock(1.5, 0.35, 1.5, 0, 0, 0, 0.1, 642));
  const ob = new THREE.CylinderGeometry(0.28, 0.5, 2.6, 4, 3);
  ob.rotateY(Math.PI / 4);
  ob.translate(0, 1.65, 0);
  p.push(paint(ob, stone, false));
  for (let i = 0; i < 4; i++) {
    g.push(box(0.2, 0.1, 0.03, 0, 1.0 + i * 0.45, 0.36 - i * 0.035, glowUp(0x1d6fd9, 0xa5d8ff, 0.9, 2.6), 0, (i % 2) * 0.6));
  }
  const shard = new THREE.OctahedronGeometry(0.3, 0);
  shard.scale(0.7, 1.5, 0.7);
  shard.translate(0, 3.55, 0);
  g.push(paint(shard, glowUp(0x1d6fd9, 0xd6efff, 3.2, 3.9)));
  return { painted: p, glow: g };
}

// ---- Wave 5 Deck-Aware Tile Feature Props ---------------------------------------------------
function buildColonnade(): Built {
  const p: THREE.BufferGeometry[] = [];
  const marble = stonePainter(701, 0.5);
  const gilt = flat(GOLD, 702, 0.16, 0);
  p.push(stoneBlock(3.2, 0.34, 1.35, 0, 0, 0, 0, 703));
  for (const sx of [-1.05, 1.05]) {
    p.push(cyl(0.36, 0.44, 0.24, sx, 0.46, 0, marble, 12));
    p.push(cyl(0.28, 0.34, 2.5, sx, 1.83, 0, marble, 12));
    p.push(cyl(0.42, 0.3, 0.24, sx, 3.2, 0, gilt, 12));
  }
  p.push(stoneBlock(3.35, 0.46, 1.1, 0, 3.32, 0, 0, 704));
  p.push(box(2.8, 0.12, 1.18, 0, 3.82, 0, gilt));
  return { painted: p };
}

function buildSlagCrucible(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const iron = flat(IRON, 711, 0.18, 0.2);
  p.push(cyl(1.1, 1.25, 0.22, 0, 0.11, 0, stonePainter(712, 0.4), 10));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    p.push(cyl(0.08, 0.1, 0.95, Math.cos(a) * 0.68, 0.55, Math.sin(a) * 0.68, iron, 6, Math.sin(a) * 0.24, -Math.cos(a) * 0.24));
  }
  p.push(cyl(0.86, 0.62, 0.85, 0, 1.05, 0, iron, 12));
  p.push(ring(0.86, 0.08, 0, 1.48, 0, flat(RUST, 713, 0.2, 0)));
  g.push(cyl(0.74, 0.74, 0.08, 0, 1.42, 0, glowUp(0xc2410c, 0xfef08a, 1.38, 1.48), 14));
  g.push(flame(0, 1.44, 0, 0.32, 0.72, 714));
  return { painted: p, glow: g };
}

function buildSteamVent(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const iron = flat(IRON, 721, 0.16, 0.2);
  const brass = flat(COPPER, 722, 0.18, 0);
  p.push(cyl(1.05, 1.18, 0.28, 0, 0.14, 0, stonePainter(723, 0.5), 10));
  p.push(cyl(0.54, 0.66, 1.45, 0, 0.98, 0, iron, 10));
  p.push(ring(0.58, 0.08, 0, 1.72, 0, brass));
  p.push(cyl(0.06, 0.06, 0.36, 0.58, 1.1, 0, brass, 6, 0, Math.PI / 2));
  p.push(ring(0.24, 0.04, 0.78, 1.1, 0, brass, true));
  g.push(cyl(0.42, 0.42, 0.08, 0, 1.72, 0, glowUp(0x94a3b8, 0xf8fafc, 1.65, 1.8), 12));
  return { painted: p, glow: g };
}

function buildIceSheet(): Built {
  const g: THREE.BufferGeometry[] = [];
  const r = TILE_FEATURE_CONFIG.iceSheetRadius;
  const disc = new THREE.CylinderGeometry(r * 0.92, r * 0.98, 0.06, 12);
  disc.translate(0, 0.03, 0);
  g.push(paint(disc, glowUp(0x0284c7, 0xbae6fd, 0, 0.08), false));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const d = r * 0.72;
    g.push(cone(0.32, 0.52, Math.cos(a) * d, 0.26, Math.sin(a) * d, glowUp(0x38bdf8, 0xf0f9ff, 0, 0.55), 5, 0, (i % 2 === 0 ? 1 : -1) * 0.22));
  }
  return { glow: g, shadow: false };
}

function buildSignalBeacon(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(731, 0.6);
  const iron = flat(IRON, 732, 0.16, 0.2);
  p.push(stoneBlock(1.5, 0.45, 1.5, 0, 0, 0, 0, 733));
  p.push(cyl(0.42, 0.58, 1.85, 0, 1.35, 0, stone, 8));
  p.push(cyl(0.72, 0.42, 0.32, 0, 2.42, 0, iron, 8));
  p.push(ring(0.72, 0.06, 0, 2.58, 0, flat(GOLD, 734, 0.16, 0)));
  g.push(flame(0, 2.56, 0, 0.42, 1.25, 735));
  return { painted: p, glow: g };
}

function buildTidalSluice(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(741, 0.7);
  const bronze = patina(GOLD, VERDIGRIS, 742);
  p.push(stoneBlock(2.4, 0.3, 1.3, 0, 0, 0, 0, 743));
  p.push(box(0.38, 1.9, 0.45, -0.82, 1.1, 0, stone));
  p.push(box(0.38, 1.9, 0.45, 0.82, 1.1, 0, stone));
  p.push(box(2.1, 0.34, 0.52, 0, 2.15, 0, bronze));
  p.push(box(1.26, 1.1, 0.14, 0, 0.85, 0, bronze));
  p.push(ring(0.42, 0.05, 0, 2.55, 0.2, bronze, true));
  g.push(box(1.3, 0.22, 0.7, 0, 0.18, 0.38, glowUp(0x0d9488, 0x5eead4, 0.05, 0.3)));
  return { painted: p, glow: g };
}

// ---- Wave B Interactive Antique-Brass Special Spot Props ------------------------------------

const ANTIQUE_BRASS = 0xd49c3a;
const BRASS_DARK = 0x7c5522;

function brassPainter(seed: number): Painter {
  return patina(ANTIQUE_BRASS, BRASS_DARK, seed);
}

function buildChokeSwitchProp(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(801, 0.5);
  const brass = brassPainter(802);
  const iron = flat(IRON, 803, 0.16, 0.2);

  p.push(stoneBlock(1.45, 0.32, 1.45, 0, 0, 0, 0.08, 804));
  p.push(box(0.82, 0.78, 0.62, 0, 0.7, 0, brass));
  p.push(ring(0.32, 0.06, 0.44, 0.72, 0, iron, true));
  p.push(cyl(0.08, 0.1, 1.25, 0, 1.48, 0.12, iron, 7, 0.34));
  p.push(ball(0.22, 0, 2.02, 0.34, brass, 1, 1, 1, 805, 0.05));
  g.push(ball(0.16, 0, 1.22, 0.34, glowUp(0xd97706, 0xfef08a, 1.05, 1.4), 1, 1, 1, 806, 0));
  return { painted: p, glow: g };
}

function buildBoilerGrateProp(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const iron = flat(IRON, 811, 0.16, 0.2);
  const brass = brassPainter(812);
  const stone = stonePainter(813, 0.5);

  // Sunken octagonal grate collar flush at y = 0
  p.push(cyl(1.48, 1.62, 0.18, 0, 0.09, 0, stone, 8));
  p.push(ring(1.36, 0.11, 0, 0.2, 0, brass));
  for (let i = -2; i <= 2; i++) {
    p.push(box(2.3, 0.09, 0.1, 0, 0.17, i * 0.42, iron));
    p.push(box(0.1, 0.09, 2.3, i * 0.42, 0.17, 0, iron));
  }
  // Municipal kettle-whistle side pipe & brass dial
  p.push(cyl(0.14, 0.18, 1.35, 1.35, 0.68, -0.45, iron, 8));
  p.push(cone(0.22, 0.36, 1.35, 1.5, -0.45, brass, 8));
  p.push(cyl(0.24, 0.24, 0.09, 1.15, 0.95, -0.22, brass, 10, Math.PI / 2));
  g.push(cyl(1.18, 1.18, 0.05, 0, 0.12, 0, glowUp(0xb91c1c, 0xfb923c, 0.06, 0.16), 12));
  return { painted: p, glow: g, shadow: false };
}

function buildTerrainGizmoProp(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const brass = brassPainter(821);
  const w = wood(822, WOOD_PALE);
  const iron = flat(IRON, 823, 0.18, 0.2);

  // Octagonal spring-chute pad with brass coils & launch rim
  p.push(cyl(1.48, 1.65, 0.26, 0, 0.13, 0, iron, 8));
  p.push(cyl(1.25, 1.35, 0.18, 0, 0.34, 0, w, 8));
  p.push(ring(1.32, 0.09, 0, 0.44, 0, brass));
  // Coiled brass side struts
  for (const sx of [-1.15, 1.15]) {
    p.push(cyl(0.16, 0.18, 0.56, sx, 0.42, 0, brass, 8));
    p.push(ring(0.2, 0.05, sx, 0.58, 0, brass));
  }
  // Forward chevron pointer embossed on pad (+Z = local facing)
  p.push(box(0.85, 0.08, 0.24, -0.25, 0.47, 0.15, brass, 0.65));
  p.push(box(0.85, 0.08, 0.24, 0.25, 0.47, 0.15, brass, -0.65));
  g.push(cyl(0.95, 0.95, 0.06, 0, 0.44, 0, glowUp(0x0d9488, 0x7dd3fc, 0.4, 0.5), 12));
  return { painted: p, glow: g, shadow: false };
}

function buildScoutBellProp(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(831, 0.55);
  const brass = brassPainter(832);
  const w = wood(833);

  p.push(stoneBlock(1.45, 0.32, 1.45, 0, 0, 0, 0, 834));
  // Timber & antique-brass gallows arch (<= 2.6u, crisp silhouette)
  p.push(cyl(0.11, 0.14, 2.25, -0.58, 1.28, 0, w, 7));
  p.push(cyl(0.11, 0.14, 2.25, 0.58, 1.28, 0, w, 7));
  p.push(box(1.52, 0.22, 0.26, 0, 2.38, 0, brass));
  // Oversized hanging antique-brass bell
  p.push(cyl(0.22, 0.52, 0.72, 0, 1.85, 0, brass, 12));
  p.push(ring(0.52, 0.06, 0, 1.5, 0, brass));
  p.push(ball(0.13, 0, 1.4, 0, flat(IRON, 835, 0.15, 0), 1, 1, 1, 836, 0.05));
  g.push(ball(0.18, 0, 2.62, 0, glowUp(0x38bdf8, 0xfef08a, 2.45, 2.8), 1, 1.2, 1, 837, 0));
  return { painted: p, glow: g };
}

function buildBargainKioskProp(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const w = wood(841);
  const brass = brassPainter(842);
  const copper = patina(COPPER, VERDIGRIS, 843);

  // Compact Pratchett thrift-tonic kiosk stand
  p.push(box(1.75, 0.96, 1.15, 0, 0.48, 0, w));
  p.push(box(1.92, 0.12, 1.32, 0, 1.02, 0, wood(844, WOOD_PALE)));
  // Brass tap spout & alembic coil
  p.push(cyl(0.36, 0.44, 0.92, -0.35, 1.52, -0.05, copper, 10));
  p.push(ring(0.4, 0.06, -0.35, 1.98, -0.05, brass));
  p.push(cyl(0.06, 0.07, 0.55, 0.25, 1.48, 0.25, brass, 6, 0.65));
  p.push(cyl(0.08, 0.09, 2.15, -0.82, 1.12, -0.48, brass, 6));
  p.push(cyl(0.08, 0.09, 2.15, 0.82, 1.12, -0.48, brass, 6));
  // Striped mini-canopy
  const red = C(CLOTH_RED);
  const cream = C(CLOTH_CREAM);
  const roof = new THREE.BoxGeometry(2.15, 0.14, 1.45, 8, 1, 2);
  roof.rotateX(0.18);
  roof.translate(0, 2.28, -0.05);
  p.push(
    paint(
      roof,
      (x, y, z, _nx, _ny, _nz, out) => {
        out.copy(Math.floor((x + 2) / 0.36) % 2 === 0 ? red : cream).multiplyScalar(0.84 + noise3(x * 3, y, z * 3, 845) * 0.2);
      },
      false
    )
  );
  // Bubbling emerald carafe
  g.push(ball(0.28, 0.42, 1.32, 0.05, glowUp(0x15803d, 0x6ee7b7, 1.05, 1.6), 1, 1.15, 1, 846, 0.05));
  g.push(ball(0.14, -0.35, 2.08, -0.05, glowUp(0x10b981, 0xa7f3d0, 1.95, 2.2), 1, 1, 1, 847, 0.05));
  return { painted: p, glow: g };
}

function buildFlankBarricadeProp(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const brass = brassPainter(851);
  const w = wood(852);

  // Compact antique-brass breach beacon post (pairs with TopologyWall breach plug without stacking)
  p.push(cyl(0.32, 0.42, 0.26, 0, 0.13, 0, stonePainter(853, 0.4), 8));
  p.push(cyl(0.1, 0.12, 1.35, 0, 0.88, 0, w, 6));
  p.push(ring(0.28, 0.05, 0, 1.42, 0, brass, true));
  g.push(ball(0.16, 0, 1.42, 0, glowUp(0xea580c, 0xfde047, 1.25, 1.58), 1, 1, 1, 854, 0));
  return { painted: p, glow: g, shadow: false };
}

function buildDirectionalVaneBase(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(861, 0.5);
  const brass = brassPainter(862);

  p.push(cyl(0.95, 1.12, 0.34, 0, 0.17, 0, stone, 8));
  p.push(cyl(0.24, 0.34, 1.78, 0, 1.22, 0, brass, 10));
  p.push(ring(0.45, 0.06, 0, 2.1, 0, brass));
  g.push(ring(0.86, 0.05, 0, 0.36, 0, glowUp(0x0d9488, 0x6ee7b7, 0.3, 0.42)));
  return { painted: p, glow: g };
}

function buildDirectionalVaneHead(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const brass = brassPainter(865);
  const iron = flat(IRON, 866, 0.15, 0);

  // 3-spoke brass semaphore weathervane blades (spins around Y in TileFeatureView)
  p.push(ball(0.22, 0, 0, 0, brass, 1, 1.2, 1, 867, 0.04));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arm = new THREE.BoxGeometry(1.15, 0.1, 0.08);
    arm.translate(0.58, 0, 0);
    arm.rotateY(a);
    p.push(paint(arm, brass, false));

    const arrow = new THREE.ConeGeometry(0.18, 0.42, 4);
    arrow.rotateZ(-Math.PI / 2);
    arrow.translate(1.22, 0, 0);
    arrow.rotateY(a);
    p.push(paint(arrow, iron));
  }
  g.push(ball(0.14, 0, 0.28, 0, glowUp(0x34d399, 0xfef08a, 0.14, 0.42), 1, 1, 1, 868, 0));
  return { painted: p, glow: g };
}

// ---- Wave B Emerald Weald Non-Ace Showcase Centrepieces -------------------------------------

/** emerald_weald_05 — Three-Spoke Brass Weathervane Rotary Monument */
function buildWealdWeathervaneRotary(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(871, 0.65);
  const brass = brassPainter(872);
  const iron = flat(IRON, 873, 0.15, 0.15);

  // Stepped octagonal milestone plinth
  p.push(cyl(2.1, 2.35, 0.32, 0, 0.16, 0, stone, 8));
  p.push(cyl(1.35, 1.55, 0.46, 0, 0.55, 0, stone, 8));
  p.push(ring(1.5, 0.08, 0, 0.8, 0, brass));
  // Tall brass compass mast
  p.push(cyl(0.24, 0.36, 3.35, 0, 2.45, 0, brass, 10));
  p.push(ring(0.72, 0.07, 0, 3.15, 0, brass));
  // Three chunky semaphore directional spokes
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    const arm = new THREE.BoxGeometry(1.75, 0.18, 0.12);
    arm.translate(0.9, 3.72 + (i - 1) * 0.16, 0);
    arm.rotateY(a);
    p.push(paint(arm, brass, false));

    const tip = new THREE.ConeGeometry(0.24, 0.52, 4);
    tip.rotateZ(-Math.PI / 2);
    tip.translate(1.88, 3.72 + (i - 1) * 0.16, 0);
    tip.rotateY(a);
    p.push(paint(tip, iron));
  }
  g.push(ball(0.28, 0, 4.35, 0, glowUp(0x10b981, 0xfef08a, 4.05, 4.65), 1, 1.2, 1, 874, 0));
  g.push(ring(1.85, 0.06, 0, 0.34, 0, glowUp(0x0d9488, 0x6ee7b7, 0.28, 0.4)));
  return { painted: p, glow: g };
}

/** emerald_weald_06 — Grommak's Striped Toll-Booth & Boom */
function buildWealdTollCrossing(): Built {
  const base = buildTollBooth();
  const p = base.painted ?? [];
  const g = base.glow ?? [];
  const brass = brassPainter(878);
  // Add oversized iconic antique-brass toll coin crest & hanging bell atop the booth
  p.push(cyl(0.54, 0.54, 0.1, -1.6, 3.35, 0, brass, 14, Math.PI / 2));
  p.push(ring(0.56, 0.06, -1.6, 3.35, 0, flat(IRON, 879, 0.15, 0), true));
  g.push(ball(0.22, 0.2, 1.85, 0.6, glowUp(0xd97706, 0xfef08a, 1.6, 2.05), 1, 1.15, 1, 880, 0));
  return { painted: p, glow: g };
}

/** emerald_weald_07 — Horseshoe Iron Cellar Vault Arch */
function buildWealdCellarVault(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(881, 0.7);
  const iron = flat(IRON, 882, 0.18, 0.2);
  const brass = brassPainter(883);
  const w = wood(884);

  // Stepped vault threshold dais
  p.push(stoneBlock(4.0, 0.3, 2.8, 0, 0, 0, 0, 885));
  // Horseshoe stone arch framing a heavy iron vault door
  const arch = new THREE.TorusGeometry(1.72, 0.42, 7, 16, Math.PI);
  arch.translate(0, 1.2, -0.35);
  p.push(paint(arch, stone));
  p.push(stoneBlock(0.85, 1.35, 1.05, -1.72, 0.25, -0.35, 0, 886));
  p.push(stoneBlock(0.85, 1.35, 1.05, 1.72, 0.25, -0.35, 0, 887));
  // Heavy riveted circular iron vault door + brass wheel lock
  p.push(cyl(1.38, 1.38, 0.26, 0, 1.48, -0.35, iron, 14, Math.PI / 2));
  p.push(ring(0.62, 0.08, 0, 1.48, -0.18, brass, true));
  p.push(box(1.15, 0.1, 0.1, 0, 1.48, -0.18, brass));
  p.push(box(0.1, 1.15, 0.1, 0, 1.48, -0.18, brass));
  // Flanking tax-evasion wine casks & gold stash
  p.push(cyl(0.46, 0.42, 0.95, -1.65, 0.72, 0.78, w, 10));
  p.push(cyl(0.46, 0.42, 0.95, 1.65, 0.72, 0.78, w, 10));
  p.push(ball(0.45, 0, 0.46, 0.72, brass, 1.45, 0.65, 1.0, 888, 0.22));
  g.push(ball(0.22, 0, 3.05, -0.35, glowUp(0xd97706, 0xfef08a, 2.8, 3.25), 1, 1.1, 1, 889, 0));
  return { painted: p, glow: g };
}

/** emerald_weald_03 — Thrift Apothecary Kiosk Centrepiece */
function buildWealdApothecaryKiosk(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const w = wood(891);
  const copper = patina(COPPER, VERDIGRIS, 892);
  const brass = brassPainter(893);

  // Chunky timber counter + octagonal stone base
  p.push(cyl(2.2, 2.4, 0.22, 0, 0.11, 0, stonePainter(894, 0.4), 8));
  p.push(box(2.8, 1.15, 1.65, 0, 0.78, 0, w));
  p.push(box(3.05, 0.14, 1.85, 0, 1.4, 0, wood(895, WOOD_PALE)));
  // Oversized copper alembic dome + curled condenser tube
  p.push(ball(0.86, -0.65, 2.15, -0.15, copper, 1, 0.95, 1, 896, 0.04));
  p.push(cyl(0.22, 0.34, 0.75, -0.65, 3.15, -0.15, brass, 10));
  p.push(ring(0.45, 0.07, 0.25, 2.55, -0.1, copper, true));
  // Crooked brass balance-scale finial on right post
  p.push(cyl(0.1, 0.12, 2.45, 1.25, 1.42, 0.45, brass, 7));
  p.push(box(1.1, 0.08, 0.08, 1.25, 2.65, 0.45, brass, 0, 0.16));
  p.push(cyl(0.26, 0.16, 0.12, 0.78, 2.38, 0.45, brass, 8));
  p.push(cyl(0.26, 0.16, 0.12, 1.72, 2.52, 0.45, brass, 8));
  // Glowing oversized emerald elixir carboy
  g.push(ball(0.56, 0.48, 2.02, 0.15, glowUp(0x15803d, 0x6ee7b7, 1.5, 2.6), 1, 1.15, 1, 897, 0.05));
  g.push(ball(0.2, -0.65, 3.62, -0.15, glowUp(0x34d399, 0xd1fae5, 3.4, 3.85), 1, 1, 1, 898, 0.1));
  return { painted: p, glow: g };
}

/** emerald_weald_02 — Sunken Boiler-Grate Chimney Centrepiece */
function buildWealdBoilerChimney(): Built {
  const p: THREE.BufferGeometry[] = [];
  const g: THREE.BufferGeometry[] = [];
  const stone = stonePainter(901, 0.75);
  const iron = flat(IRON, 902, 0.18, 0.22);
  const brass = brassPainter(903);

  // Mossy octagonal masonry boiler base
  p.push(cyl(2.25, 2.5, 0.36, 0, 0.18, 0, stone, 8));
  p.push(cyl(1.48, 1.72, 1.25, 0, 0.98, 0, stone, 8));
  // Cast-iron boiler tank + tall crooked smokestack
  p.push(cyl(1.02, 1.18, 1.65, 0, 2.25, 0, iron, 10));
  p.push(ring(1.08, 0.1, 0, 1.72, 0, brass));
  p.push(ring(1.02, 0.1, 0, 2.88, 0, brass));
  p.push(cyl(0.56, 0.72, 1.75, -0.18, 3.72, -0.1, iron, 9, 0, 0.08));
  p.push(cyl(0.78, 0.58, 0.28, -0.26, 4.62, -0.1, brass, 9));
  // Oversized brass kettle-whistle valve + pressure gauge
  p.push(cyl(0.14, 0.18, 0.92, 1.08, 2.95, 0.28, brass, 7, 0, -0.25));
  p.push(cyl(0.42, 0.42, 0.12, 0.0, 2.25, 1.15, brass, 12, Math.PI / 2));
  // Glowing furnace grate mouth
  g.push(box(1.15, 0.62, 0.2, 0, 0.88, 1.56, glowUp(0xb91c1c, 0xfef08a, 0.55, 1.2)));
  g.push(cyl(0.48, 0.48, 0.1, -0.26, 4.74, -0.1, glowUp(0xea580c, 0xfde047, 4.65, 4.82), 9));
  return { painted: p, glow: g };
}

const BUILDERS: Record<SetPieceName, () => Built> = {
  market_stall: buildMarketStall,
  stall_wreck: buildStallWreck,
  statue: buildStatue,
  statue_figure: buildStatueFigure,
  statue_plinth: buildStatuePlinth,
  statue_fallen: buildStatueFallen,
  warning_sign: buildWarningSign,
  brazier: buildBrazier,
  alchemy_vat: buildAlchemyVat,
  deadfall_log: buildDeadfallLog,
  crate_stack: buildCrateStack,
  glowcap_brush: buildGlowcapBrush,
  barricade: buildBarricade,
  ice_spire: buildIceSpire,
  flame_wall: buildFlameWall,
  hollow_oak: buildHollowOak,
  sarcophagus: buildSarcophagus,
  toll_booth: buildTollBooth,
  grand_statue: buildGrandStatue,
  moonwell: buildMoonwell,
  iron_barrow: buildIronBarrow,
  rift_crown: buildRiftCrown,
  war_totem: buildWarTotem,
  crypt_obelisk: buildCryptObelisk,
  cult_arch: buildCultArch,
  shrine_healing: buildShrineHealing,
  shrine_drum: buildShrineDrum,
  shrine_vent: buildShrineVent,
  shrine_briar: buildShrineBriar,
  shrine_obelisk: buildShrineObelisk,
  colonnade: buildColonnade,
  slag_crucible: buildSlagCrucible,
  steam_vent: buildSteamVent,
  ice_sheet: buildIceSheet,
  signal_beacon: buildSignalBeacon,
  tidal_sluice: buildTidalSluice,
  choke_switch_prop: buildChokeSwitchProp,
  boiler_grate_prop: buildBoilerGrateProp,
  terrain_gizmo_prop: buildTerrainGizmoProp,
  scout_bell_prop: buildScoutBellProp,
  bargain_kiosk_prop: buildBargainKioskProp,
  flank_barricade_prop: buildFlankBarricadeProp,
  directional_vane_base: buildDirectionalVaneBase,
  directional_vane_head: buildDirectionalVaneHead,
  weald_weathervane_rotary: buildWealdWeathervaneRotary,
  weald_toll_crossing: buildWealdTollCrossing,
  weald_cellar_vault: buildWealdCellarVault,
  weald_apothecary_kiosk: buildWealdApothecaryKiosk,
  weald_boiler_chimney: buildWealdBoilerChimney,
};

export class SetPieces {
  private static cache = new Map<string, PropArchetype>();
  private static activeDeckId: DeckThemeId = 'emerald_weald';

  public static setActiveDeckId(deckId: DeckThemeId): void {
    this.activeDeckId = deckId;
  }

  public static getActiveDeckId(): DeckThemeId {
    return this.activeDeckId;
  }

  private static archetype(name: SetPieceName, deckId: DeckThemeId): PropArchetype {
    const baseKey = `emerald_weald:${name}`;
    let baseArch = this.cache.get(baseKey);
    if (!baseArch) {
      const built = BUILDERS[name]();
      baseArch = {
        painted: built.painted && built.painted.length > 0 ? fuse(built.painted) : undefined,
        glow: built.glow && built.glow.length > 0 ? fuse(built.glow) : undefined,
        castShadow: built.shadow !== false,
      };
      this.cache.set(baseKey, baseArch);
    }

    if (deckId === 'emerald_weald') return baseArch;
    const key = `${deckId}:${name}`;
    let themed = this.cache.get(key);
    if (!themed) {
      themed = {
        painted: baseArch.painted ? adaptVertexColorsForDeck(baseArch.painted, deckId, false) : undefined,
        glow: baseArch.glow ? adaptVertexColorsForDeck(baseArch.glow, deckId, true) : undefined,
        castShadow: baseArch.castShadow,
      };
      this.cache.set(key, themed);
    }
    return themed;
  }

  /** A cheap copy of a set-piece. Geometry and materials are shared, so never dispose them. */
  public static create(
    name: SetPieceName,
    deckId: DeckThemeId = this.activeDeckId
  ): SetPiece {
    if (name === 'ice_spire') {
      const glbPillar = AssetManager.getInstance().getMirellaAssetMesh('glacial_pillar');
      if (glbPillar) {
        const group = new THREE.Group();
        const glowMat = getSharedGlacialPillarMaterial();
        let glowMesh: THREE.Mesh | null = null;
        glbPillar.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.material = glowMat;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            if (!glowMesh) glowMesh = mesh;
          }
        });
        group.add(glbPillar);
        group.userData.fromGlb = true;
        return { group, painted: null, glow: glowMesh };
      }
    }

    const arch = this.archetype(name, deckId);
    const group = new THREE.Group();
    let painted: THREE.Mesh | null = null;
    let glow: THREE.Mesh | null = null;
    if (arch.painted) {
      painted = new THREE.Mesh(arch.painted, WorldProps.getPaintedMaterial());
      painted.castShadow = arch.castShadow;
      painted.receiveShadow = true;
      group.add(painted);
    }
    if (arch.glow) {
      const glowMat =
        name === 'ice_spire' ? getSharedGlacialPillarMaterial() : WorldProps.getGlowMaterial();
      glow = new THREE.Mesh(arch.glow, glowMat);
      group.add(glow);
    }

    const mounts = SET_PIECE_PROP_MOUNTS[name];
    const mountGroups: THREE.Group[] = [];
    if (mounts) {
      for (const mount of mounts) {
        const mountGroup = new THREE.Group();
        mountGroup.name = `prop_mount_${mount.prop}`;
        mountGroup.position.set(mount.position[0], mount.position[1], mount.position[2]);
        mountGroup.rotation.y = mount.rotationY;
        mountGroup.userData.propModel = mount.prop;
        group.add(mountGroup);
        mountGroups.push(mountGroup);
        if (typeof window !== 'undefined' && PropModels.isEnabled(mount.prop)) {
          PropModels.swapInto(mountGroup, mount.prop, mount.fit);
        }
      }
    }

    const dispose = (): void => {
      for (const mountGroup of mountGroups) {
        mountGroup.userData.__disposed = true;
        mountGroup.clear();
        group.remove(mountGroup);
      }
      mountGroups.length = 0;
    };

    return { group, painted, glow, dispose };
  }
}
