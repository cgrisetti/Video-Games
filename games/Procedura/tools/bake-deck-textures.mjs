#!/usr/bin/env node
/**
 * Deterministic 1024x1024 seamless painterly PBR texture baker (Q3).
 *
 * Generates all 16 (deck, biome) material sets into:
 *   client/public/textures/<deck>/<biome>/{diffuse,normal,roughness}.webp
 *
 * Uses periodic power-of-two noise, domain-warped painterly brushstrokes,
 * tileable Voronoi / staggered masonry / riveted grate / mosaic geometry,
 * and Sobel-filtered tangent-space normal maps so every texture tiles seamlessly.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEXTURE_ROOT = join(ROOT, 'client', 'public', 'textures');
const SIZE = 1024;
const MASK = SIZE - 1;

// ---------------------------------------------------------------------------
// Deterministic Hashing & Seamless Periodic Noise
// ---------------------------------------------------------------------------

function hash2i(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Tileable value noise with integer power-of-two period `period` over [0, 1).
 */
function periodicNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  const pMask = period - 1;
  const ix0 = x0 & pMask;
  const iy0 = y0 & pMask;
  const ix1 = (ix0 + 1) & pMask;
  const iy1 = (iy0 + 1) & pMask;

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);

  return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
}

/**
 * Multi-octave seamless FBM over power-of-two frequencies.
 */
function tileFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u, v, p, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    p <<= 1;
  }
  return sum / norm;
}

/**
 * Tileable Worley / Voronoi cell lookup returning { f1, edge, cellId, cx, cy }.
 * `edge` approaches 0 along cell borders and > 0 inside cells.
 */
function tileWorley(u, v, cellsX, cellsY, jitter, seed) {
  const gx = u * cellsX;
  const gy = v * cellsY;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);

  let d1 = 999;
  let d2 = 999;
  let bestId = 0;
  let bestDx = 0;
  let bestDy = 0;

  for (let oy = -1; oy <= 1; oy++) {
    const cy = ((iy + oy) % cellsY + cellsY) % cellsY;
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ((ix + ox) % cellsX + cellsX) % cellsX;
      const jx = 0.5 + (hash2i(cx, cy, seed) - 0.5) * jitter;
      const jy = 0.5 + (hash2i(cx, cy, seed + 313) - 0.5) * jitter;
      const px = ix + ox + jx;
      const py = iy + oy + jy;
      const dx = px - gx;
      const dy = py - gy;
      const d = Math.hypot(dx, dy);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        bestId = hash2i(cx, cy, seed + 701);
        bestDx = dx;
        bestDy = dy;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }

  return {
    f1: d1,
    edge: d2 - d1,
    cellId: bestId,
    dx: bestDx,
    dy: bestDy,
  };
}

/**
 * Tileable staggered stone/paver masonry pattern.
 * Returns { inside, edgeDist, cellId, bevel }.
 */
function tileMasonry(u, v, rows, cols, stagger, mortarWidth, warpU, warpV, seed) {
  const wu = ((u + warpU) % 1 + 1) % 1;
  const wv = ((v + warpV) % 1 + 1) % 1;
  const gy = wv * rows;
  const row = Math.floor(gy) % rows;
  const fy = gy - Math.floor(gy);

  const rowCols = cols + ((row & 1) === 1 && stagger > 0 ? 0 : 0);
  const shift = (row & 1) * stagger;
  const gx = ((wu * rowCols + shift) % rowCols + rowCols) % rowCols;
  const col = Math.floor(gx) % rowCols;
  const fx = gx - Math.floor(gx);

  const cellId = hash2i(col, row, seed);
  const mX = mortarWidth * (rows / rowCols);
  const mY = mortarWidth;
  const dx = Math.min(fx, 1 - fx);
  const dy = Math.min(fy, 1 - fy);
  const minD = Math.min(dx / (mX + 1e-5), dy / (mY + 1e-5));
  const inside = clamp01((minD - 0.75) / 0.55);
  const bevel = clamp01((minD - 0.75) / 2.2);

  return { inside, bevel, cellId, fx, fy, minD };
}

/**
 * Tileable regular grid (ashlar slabs, grates, mosaics).
 */
function tileGrid(u, v, rows, cols, mortarWidth, warpU, warpV, seed) {
  return tileMasonry(u, v, rows, cols, 0, mortarWidth, warpU, warpV, seed);
}

// ---------------------------------------------------------------------------
// Color Helpers & Painterly Shader Kernel
// ---------------------------------------------------------------------------

function mixRgb(c0, c1, t) {
  const k = clamp01(t);
  return [
    c0[0] + (c1[0] - c0[0]) * k,
    c0[1] + (c1[1] - c0[1]) * k,
    c0[2] + (c1[2] - c0[2]) * k,
  ];
}

function addRgb(c, dr, dg, db) {
  return [c[0] + dr, c[1] + dg, c[2] + db];
}

function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

// ---------------------------------------------------------------------------
// 16 Distinct (Deck, Biome) Material Recipes
// ---------------------------------------------------------------------------

const MATERIAL_SPECS = [
  // ===================== 1. EMERALD WEALD =====================
  {
    deck: 'emerald_weald',
    biome: 'whispering_forest',
    seed: 1103,
    normalStrength: 3.4,
    evalPixel(u, v, seed) {
      // Sunlit moss cushions, loamy soil patches, clover & leaf litter, warm dappled light
      const warpU = (tileFbm(u, v, 8, 3, seed + 11) - 0.5) * 0.045;
      const warpV = (tileFbm(u, v, 8, 3, seed + 23) - 0.5) * 0.045;
      const wu = (u + warpU + 1) % 1;
      const wv = (v + warpV + 1) % 1;

      const mossField = tileFbm(wu, wv, 8, 5, seed + 37);
      const tuft = tileWorley(wu, wv, 18, 18, 0.85, seed + 59);
      const stroke = tileFbm((u * 2 + v * 0.5) % 1, (v * 0.5 + tileFbm(u, v, 16, 2, seed + 83) * 0.25) % 1, 16, 3, seed + 97);
      const sunDapple = clamp01((tileFbm(u, v, 4, 3, seed + 127) - 0.42) * 2.1);

      const soilMask = clamp01((0.42 - mossField) * 3.4);
      const mossDeep = [34, 62, 30];
      const mossMid = [66, 114, 46];
      const mossSun = [126, 168, 66];
      const loamCol = [86, 62, 42];
      const leafCol = [164, 134, 58];

      let col = mixRgb(mossDeep, mossMid, clamp01(mossField * 1.45));
      col = mixRgb(col, mossSun, sunDapple * 0.65 * (1 - soilMask));
      col = mixRgb(col, loamCol, soilMask * 0.88);
      // Brushstroke & clover speckle variation
      const leafFleck = tuft.cellId > 0.84 && tuft.f1 < 0.28 ? 1 - tuft.f1 / 0.28 : 0;
      col = mixRgb(col, leafCol, leafFleck * 0.55);
      col = addRgb(col, (stroke - 0.5) * 18, (stroke - 0.5) * 22, (stroke - 0.5) * 10);

      const cushionH = (1 - tuft.f1 * 0.9) * (1 - soilMask * 0.65);
      const height = clamp01(0.32 + mossField * 0.36 + cushionH * 0.24 + (stroke - 0.5) * 0.08);
      const rough = clamp01(0.86 - sunDapple * 0.05 + soilMask * 0.08 - leafFleck * 0.12);
      return { col, height, rough };
    },
  },
  {
    deck: 'emerald_weald',
    biome: 'mossy_cavern',
    seed: 1201,
    normalStrength: 4.5,
    evalPixel(u, v, seed) {
      // Damp cavern slate slabs overgrown with lush moss pillows and wet mineral seams
      const warpU = (tileFbm(u, v, 8, 3, seed + 7) - 0.5) * 0.035;
      const warpV = (tileFbm(u, v, 8, 3, seed + 19) - 0.5) * 0.035;
      const cell = tileWorley((u + warpU + 1) % 1, (v + warpV + 1) % 1, 7, 7, 0.78, seed + 41);
      const grain = tileFbm(u, v, 16, 4, seed + 71);
      const mossMask = clamp01((tileFbm(u, v, 8, 4, seed + 103) - 0.36) * 2.4 + (0.09 - cell.edge) * 3.2);
      const wetSeam = clamp01((0.065 - cell.edge) * 14);

      const slateDark = [42, 50, 48];
      const slateLight = [84, 96, 88];
      const mossDark = [38, 76, 36];
      const mossBright = [88, 146, 56];

      let stone = mixRgb(slateDark, slateLight, clamp01(0.3 + cell.cellId * 0.45 + (grain - 0.5) * 0.35));
      stone = mixRgb(stone, [22, 28, 26], wetSeam * 0.75);
      const moss = mixRgb(mossDark, mossBright, clamp01(grain * 1.25));
      let col = mixRgb(stone, moss, mossMask * 0.84);
      col = addRgb(col, (grain - 0.5) * 12, (grain - 0.5) * 14, (grain - 0.5) * 10);

      const slabH = clamp01((cell.edge - 0.025) * 7.5);
      const height = clamp01(0.2 + slabH * 0.52 + mossMask * 0.16 + grain * 0.12);
      const rough = clamp01(0.72 - wetSeam * 0.42 + mossMask * 0.22 - (1 - mossMask) * 0.12);
      return { col, height, rough };
    },
  },
  {
    deck: 'emerald_weald',
    biome: 'ruined_market',
    seed: 1307,
    normalStrength: 4.8,
    evalPixel(u, v, seed) {
      // Sun-warmed weathered market cobbles with moss-choked mortar & painterly stone grain
      const warpU = (tileFbm(u, v, 16, 3, seed + 13) - 0.5) * 0.022;
      const warpV = (tileFbm(u, v, 16, 3, seed + 29) - 0.5) * 0.022;
      const cobble = tileMasonry(u, v, 8, 5, 0.48, 0.046, warpU, warpV, seed + 47);
      const grain = tileFbm(u, v, 32, 4, seed + 89);
      const brush = tileFbm((u * 2 + v * 0.4) % 1, (v + grain * 0.08) % 1, 16, 3, seed + 113);
      const mossNoise = tileFbm(u, v, 8, 4, seed + 131);
      const crack = clamp01((0.02 - Math.abs(tileFbm(u, v, 16, 3, seed + 173) - 0.5)) * 36);

      const mortarMoss = clamp01((1 - cobble.inside) * 0.85 + (mossNoise - 0.6) * 2.1);
      const stoneA = [114, 102, 82];
      const stoneB = [164, 148, 116];
      const mortarCol = [46, 66, 34];
      const sunRim = [198, 178, 134];

      let stone = mixRgb(stoneA, stoneB, clamp01(cobble.cellId * 0.7 + brush * 0.3));
      stone = mixRgb(stone, sunRim, clamp01(cobble.bevel * 0.48 * grain));
      stone = mixRgb(stone, [38, 34, 28], crack * 0.52);
      let col = mixRgb(mortarCol, stone, cobble.inside);
      col = mixRgb(col, [78, 118, 44], mortarMoss * 0.62);
      col = addRgb(col, (brush - 0.5) * 22, (brush - 0.5) * 20, (brush - 0.5) * 14);

      const height = clamp01(0.18 + cobble.inside * (0.46 + cobble.bevel * 0.22) + (grain - 0.5) * 0.14 - crack * 0.18);
      const rough = clamp01(0.76 - cobble.bevel * 0.16 + mortarMoss * 0.18);
      return { col, height, rough };
    },
  },
  {
    deck: 'emerald_weald',
    biome: 'sunken_courtyard',
    seed: 1409,
    normalStrength: 4.4,
    evalPixel(u, v, seed) {
      // Ancient cloister ashlar flagstones, lichen rosettes, mossy recessed grooves
      const warpU = (tileFbm(u, v, 8, 2, seed + 5) - 0.5) * 0.012;
      const warpV = (tileFbm(u, v, 8, 2, seed + 17) - 0.5) * 0.012;
      const slab = tileGrid(u, v, 4, 4, 0.055, warpU, warpV, seed + 53);
      const grain = tileFbm(u, v, 16, 4, seed + 91);
      const lichen = tileWorley(u, v, 14, 14, 0.9, seed + 149);
      const lichenMask = lichen.cellId > 0.72 && lichen.f1 < 0.24 ? clamp01((0.24 - lichen.f1) * 5) : 0;

      const stoneBase = mixRgb([88, 98, 84], [128, 136, 114], slab.cellId);
      const jointCol = [42, 66, 36];
      let col = mixRgb(jointCol, stoneBase, slab.inside);
      col = mixRgb(col, [146, 166, 98], lichenMask * 0.55);
      col = mixRgb(col, [182, 178, 146], clamp01(slab.bevel * 0.25) * grain);
      col = addRgb(col, (grain - 0.5) * 16, (grain - 0.5) * 16, (grain - 0.5) * 12);

      const height = clamp01(0.2 + slab.inside * (0.5 + slab.bevel * 0.18) + lichenMask * 0.08 + (grain - 0.5) * 0.1);
      const rough = clamp01(0.72 - slab.bevel * 0.12 + (1 - slab.inside) * 0.18 + lichenMask * 0.14);
      return { col, height, rough };
    },
  },

  // ===================== 2. IRONPEAK DELVE =====================
  {
    deck: 'ironpeak_delve',
    biome: 'whispering_forest',
    seed: 2111,
    normalStrength: 4.8,
    evalPixel(u, v, seed) {
      // Charred volcanic basalt & ash floor with glowing magma ember fissures
      const warpU = (tileFbm(u, v, 8, 3, seed + 11) - 0.5) * 0.05;
      const warpV = (tileFbm(u, v, 8, 3, seed + 29) - 0.5) * 0.05;
      const plates = tileWorley((u + warpU + 1) % 1, (v + warpV + 1) % 1, 8, 8, 0.85, seed + 47);
      const crust = tileFbm(u, v, 16, 4, seed + 83);
      const heatPulse = tileFbm(u, v, 4, 3, seed + 127);

      const fissure = clamp01((0.058 - plates.edge) * 18) * clamp01((heatPulse - 0.25) * 1.9);
      const coreGlow = clamp01((0.025 - plates.edge) * 35) * clamp01((heatPulse - 0.3) * 2.1);

      const ashDark = [34, 31, 34];
      const basaltMid = [66, 58, 60];
      const emberOrange = [232, 92, 24];
      const emberHot = [255, 198, 76];

      const plateFade = clamp01(plates.edge * 8.0);
      let col = mixRgb(ashDark, basaltMid, clamp01((plates.cellId * plateFade) * 0.4 + crust * 0.6));
      col = mixRgb(col, emberOrange, fissure * 0.88);
      col = mixRgb(col, emberHot, coreGlow * 0.92);
      col = addRgb(col, (crust - 0.5) * 18, (crust - 0.5) * 14, (crust - 0.5) * 14);

      const height = clamp01(0.22 + clamp01(plates.edge * 4.5) * 0.52 + (crust - 0.5) * 0.16 - fissure * 0.22);
      const rough = clamp01(0.88 - fissure * 0.42 - (1 - crust) * 0.1);
      return { col, height, rough };
    },
  },
  {
    deck: 'ironpeak_delve',
    biome: 'mossy_cavern',
    seed: 2207,
    normalStrength: 5.0,
    evalPixel(u, v, seed) {
      // Jagged basalt cavern slabs with molten slag seams & soot-darkened mineral crust
      const warpU = (tileFbm(u, v, 8, 3, seed + 19) - 0.5) * 0.04;
      const warpV = (tileFbm(u, v, 8, 3, seed + 37) - 0.5) * 0.04;
      const basalt = tileWorley((u + warpU + 1) % 1, (v + warpV + 1) % 1, 6, 6, 0.9, seed + 61);
      const micro = tileFbm(u, v, 32, 4, seed + 97);
      const emberMask = clamp01((0.048 - basalt.edge) * 22) * clamp01((tileFbm(u, v, 8, 2, seed + 139) - 0.38) * 2.5);

      let col = mixRgb([28, 26, 30], [58, 54, 62], clamp01(basalt.cellId * 0.65 + micro * 0.35));
      col = mixRgb(col, [188, 68, 18], emberMask * 0.85);
      col = mixRgb(col, [252, 164, 52], clamp01((emberMask - 0.55) * 2.2));
      col = addRgb(col, (micro - 0.5) * 12, (micro - 0.5) * 10, (micro - 0.5) * 12);

      const height = clamp01(0.18 + clamp01(basalt.edge * 5.0) * 0.58 + (micro - 0.5) * 0.16);
      const rough = clamp01(0.82 - basalt.cellId * 0.16 - emberMask * 0.35);
      return { col, height, rough };
    },
  },
  {
    deck: 'ironpeak_delve',
    biome: 'ruined_market',
    seed: 2309,
    normalStrength: 5.2,
    evalPixel(u, v, seed) {
      // Forged iron grates & riveted cast-iron plates over warm ember/slag under-glow
      const warpU = (tileFbm(u, v, 16, 2, seed + 7) - 0.5) * 0.005;
      const warpV = (tileFbm(u, v, 16, 2, seed + 13) - 0.5) * 0.005;
      const plate = tileGrid(u, v, 4, 4, 0.05, warpU, warpV, seed + 43);
      const brushed = tileFbm((u * 4) % 1, v, 16, 3, seed + 79);

      // Grate slots inside alternating plates
      const gx = (plate.fx * 6) % 1;
      const gy = (plate.fy * 3) % 1;
      const isGrateZone = plate.fx > 0.22 && plate.fx < 0.78 && plate.fy > 0.22 && plate.fy < 0.78 && plate.cellId > 0.35;
      const slot = isGrateZone && gx > 0.24 && gx < 0.76 && gy > 0.18 && gy < 0.82;

      // Corner rivets
      const rx = Math.min(Math.abs(plate.fx - 0.12), Math.abs(plate.fx - 0.88));
      const ry = Math.min(Math.abs(plate.fy - 0.12), Math.abs(plate.fy - 0.88));
      const rivetDist = Math.hypot(rx, ry);
      const rivet = rivetDist < 0.045 ? clamp01((0.045 - rivetDist) / 0.025) : 0;

      const ironDark = [44, 42, 46];
      const ironLight = [92, 88, 92];
      const bronzeRivet = [176, 118, 62];
      const slagGlow = [148, 52, 18];

      let col = mixRgb(ironDark, ironLight, clamp01(0.25 + plate.cellId * 0.35 + brushed * 0.35));
      if (slot) {
        col = mixRgb([20, 14, 14], slagGlow, clamp01(brushed * 0.65));
      }
      col = mixRgb(col, bronzeRivet, rivet * 0.9);
      col = mixRgb(col, [24, 22, 24], (1 - plate.inside) * 0.85);

      let height = slot ? 0.14 : 0.45 + plate.inside * 0.25 + rivet * 0.24 + (brushed - 0.5) * 0.06;
      height = clamp01(height);
      const rough = clamp01(slot ? 0.92 : 0.42 + (1 - brushed) * 0.22 - rivet * 0.18);
      return { col, height, rough };
    },
  },
  {
    deck: 'ironpeak_delve',
    biome: 'sunken_courtyard',
    seed: 2411,
    normalStrength: 4.8,
    evalPixel(u, v, seed) {
      // Soot-stained monumental dwarf pavers with incised bronze/ash rune borders
      const warpU = (tileFbm(u, v, 8, 2, seed + 11) - 0.5) * 0.01;
      const warpV = (tileFbm(u, v, 8, 2, seed + 23) - 0.5) * 0.01;
      const paver = tileMasonry(u, v, 6, 4, 0.5, 0.06, warpU, warpV, seed + 53);
      const soot = tileFbm(u, v, 8, 4, seed + 97);
      const grain = tileFbm(u, v, 32, 3, seed + 137);

      // Incised geometric border groove inside each paver
      const innerEdge = Math.min(Math.abs(paver.fx - 0.14), Math.abs(paver.fx - 0.86), Math.abs(paver.fy - 0.18), Math.abs(paver.fy - 0.82));
      const groove = paver.inside > 0.5 && innerEdge < 0.028 ? clamp01((0.028 - innerEdge) / 0.014) : 0;

      let col = mixRgb([46, 44, 48], [86, 80, 82], clamp01(paver.cellId * 0.5 + grain * 0.4));
      col = mixRgb(col, [26, 22, 22], clamp01((soot - 0.48) * 1.4));
      col = mixRgb(col, [142, 94, 46], groove * 0.65);
      col = mixRgb(col, [22, 18, 18], (1 - paver.inside) * 0.9);

      const height = clamp01(0.18 + paver.inside * (0.55 + paver.bevel * 0.16) - groove * 0.25 + (grain - 0.5) * 0.1);
      const rough = clamp01(0.74 - paver.bevel * 0.14 + soot * 0.16 - groove * 0.2);
      return { col, height, rough };
    },
  },

  // ===================== 3. FROSTPEAK SPIRE =====================
  {
    deck: 'frostpeak_spire',
    biome: 'whispering_forest',
    seed: 3109,
    normalStrength: 3.2,
    evalPixel(u, v, seed) {
      // Wind-swept packed snow drifts with crisp sapphire shadow troughs & sparkling crust
      const drift = tileFbm((u * 1 + v * 0.35) % 1, (v * 2 + tileFbm(u, v, 4, 3, seed + 13) * 0.35) % 1, 4, 4, seed + 37);
      const crust = tileFbm(u, v, 32, 4, seed + 71);
      const sparkle = hash2i((u * SIZE) | 0, (v * SIZE) | 0, seed + 113) > 0.988 ? 1 : 0;

      const troughCol = [132, 168, 212];
      const midSnow = [204, 224, 242];
      const crestSnow = [242, 248, 255];

      let col = mixRgb(troughCol, midSnow, clamp01(drift * 1.35));
      col = mixRgb(col, crestSnow, clamp01((drift - 0.45) * 2.0));
      col = addRgb(col, (crust - 0.5) * 14, (crust - 0.5) * 14, (crust - 0.5) * 10);
      if (sparkle) col = [255, 255, 255];

      const height = clamp01(0.25 + drift * 0.58 + (crust - 0.5) * 0.12);
      const rough = clamp01(0.76 - drift * 0.16 - sparkle * 0.55);
      return { col, height, rough };
    },
  },
  {
    deck: 'frostpeak_spire',
    biome: 'mossy_cavern',
    seed: 3203,
    normalStrength: 4.0,
    evalPixel(u, v, seed) {
      // Deep translucent blue glacial ice with sharp white fracture planes & glassy sheen
      const warpU = (tileFbm(u, v, 8, 3, seed + 17) - 0.5) * 0.04;
      const warpV = (tileFbm(u, v, 8, 3, seed + 31) - 0.5) * 0.04;
      const iceCells = tileWorley((u + warpU + 1) % 1, (v + warpV + 1) % 1, 6, 6, 0.88, seed + 53);
      const depthNoise = tileFbm(u, v, 8, 4, seed + 89);
      const frostVeins = clamp01((0.045 - iceCells.edge) * 24);
      const rime = clamp01((tileFbm(u, v, 16, 3, seed + 131) - 0.62) * 2.8);

      const deepIce = [38, 92, 146];
      const clearIce = [96, 174, 224];
      const fractureWhite = [226, 244, 255];

      let col = mixRgb(deepIce, clearIce, clamp01(iceCells.cellId * 0.55 + depthNoise * 0.45));
      col = mixRgb(col, fractureWhite, clamp01(frostVeins * 0.82 + rime * 0.45));

      const height = clamp01(0.45 + clamp01(iceCells.edge * 3.5) * 0.3 + (depthNoise - 0.5) * 0.12 - frostVeins * 0.18);
      const rough = clamp01(0.16 + frostVeins * 0.52 + rime * 0.48 + depthNoise * 0.08);
      return { col, height, rough };
    },
  },
  {
    deck: 'frostpeak_spire',
    biome: 'ruined_market',
    seed: 3307,
    normalStrength: 4.6,
    evalPixel(u, v, seed) {
      // Rime-crusted market cobbles with frozen snow mortar & glazed icy tops
      const warpU = (tileFbm(u, v, 16, 2, seed + 11) - 0.5) * 0.015;
      const warpV = (tileFbm(u, v, 16, 2, seed + 29) - 0.5) * 0.015;
      const cobble = tileMasonry(u, v, 8, 6, 0.45, 0.08, warpU, warpV, seed + 47);
      const grain = tileFbm(u, v, 32, 4, seed + 79);
      const frostMask = clamp01((tileFbm(u, v, 8, 3, seed + 113) - 0.45) * 2.2 + (1 - cobble.inside) * 0.85);

      const coldGranite = mixRgb([84, 96, 114], [128, 142, 162], cobble.cellId);
      const rimeSnow = [212, 230, 246];
      let col = mixRgb([164, 192, 220], coldGranite, cobble.inside);
      col = mixRgb(col, rimeSnow, frostMask * 0.62);
      col = addRgb(col, (grain - 0.5) * 14, (grain - 0.5) * 14, (grain - 0.5) * 16);

      const height = clamp01(0.2 + cobble.inside * (0.48 + cobble.bevel * 0.2) + (grain - 0.5) * 0.12);
      const rough = clamp01(0.45 + frostMask * 0.36 - cobble.bevel * 0.16);
      return { col, height, rough };
    },
  },
  {
    deck: 'frostpeak_spire',
    biome: 'sunken_courtyard',
    seed: 3413,
    normalStrength: 4.4,
    evalPixel(u, v, seed) {
      // Frost-carved watchtower stone slabs with wind-packed snow seams & icy crust
      const warpU = (tileFbm(u, v, 8, 2, seed + 7) - 0.5) * 0.01;
      const warpV = (tileFbm(u, v, 8, 2, seed + 19) - 0.5) * 0.01;
      const slab = tileGrid(u, v, 4, 4, 0.06, warpU, warpV, seed + 43);
      const grain = tileFbm(u, v, 16, 4, seed + 83);
      const snowDrift = clamp01((tileFbm(u, v, 4, 3, seed + 127) - 0.55) * 2.4);

      const slateStone = mixRgb([76, 88, 108], [116, 132, 154], clamp01(slab.cellId * 0.55 + grain * 0.45));
      const snowSeam = [218, 234, 248];
      let col = mixRgb(snowSeam, slateStone, slab.inside);
      col = mixRgb(col, [232, 244, 255], snowDrift * 0.55);
      col = mixRgb(col, [188, 214, 238], clamp01(slab.bevel * 0.22 * grain));

      const height = clamp01(0.24 + slab.inside * (0.48 + slab.bevel * 0.18) + snowDrift * 0.14 + (grain - 0.5) * 0.08);
      const rough = clamp01(0.54 + snowDrift * 0.28 - slab.bevel * 0.14);
      return { col, height, rough };
    },
  },

  // ===================== 4. SUNKEN EMPIRE =====================
  {
    deck: 'sunken_empire',
    biome: 'whispering_forest',
    seed: 4109,
    normalStrength: 4.0,
    evalPixel(u, v, seed) {
      // Teal-mossed wet sea-marble floor with iridescent algae, marble veins & damp sheen
      const warpU = (tileFbm(u, v, 8, 3, seed + 11) - 0.5) * 0.05;
      const warpV = (tileFbm(u, v, 8, 3, seed + 23) - 0.5) * 0.05;
      const marble = tileFbm((u + warpU + 1) % 1, (v + warpV + 1) % 1, 8, 4, seed + 41);
      const vein = clamp01((0.08 - Math.abs(marble - 0.5)) * 15);
      const tealMoss = clamp01((tileFbm(u, v, 8, 4, seed + 79) - 0.38) * 2.3);
      const cushion = tileWorley(u, v, 14, 14, 0.85, seed + 113);

      const marbleBase = mixRgb([124, 154, 152], [176, 198, 192], marble);
      let col = mixRgb(marbleBase, [68, 108, 104], vein * 0.65);
      const mossCol = mixRgb([26, 98, 92], [58, 154, 134], clamp01(1 - cushion.f1));
      col = mixRgb(col, mossCol, tealMoss * 0.72);

      const height = clamp01(0.32 + marble * 0.25 + tealMoss * (1 - cushion.f1) * 0.24 - vein * 0.06);
      const rough = clamp01(0.24 + tealMoss * 0.42 + (1 - marble) * 0.1);
      return { col, height, rough };
    },
  },
  {
    deck: 'sunken_empire',
    biome: 'mossy_cavern',
    seed: 4211,
    normalStrength: 4.4,
    evalPixel(u, v, seed) {
      // Flooded cistern dark slate & wet flagstones with specular water-film & brine deposits
      const warpU = (tileFbm(u, v, 8, 3, seed + 13) - 0.5) * 0.025;
      const warpV = (tileFbm(u, v, 8, 3, seed + 29) - 0.5) * 0.025;
      const slate = tileWorley((u + warpU + 1) % 1, (v + warpV + 1) % 1, 6, 6, 0.8, seed + 53);
      const ripple = tileFbm(u, v, 16, 4, seed + 89);
      const puddle = clamp01((0.56 - tileFbm(u, v, 4, 3, seed + 137)) * 3.0);

      const drySlate = mixRgb([44, 64, 72], [74, 102, 112], clamp01(slate.cellId * 0.6 + ripple * 0.4));
      const wetSlate = mixRgb([22, 46, 56], [42, 86, 96], ripple);
      let col = mixRgb(drySlate, wetSlate, puddle * 0.82);
      col = mixRgb(col, [48, 128, 118], clamp01((0.06 - slate.edge) * 14) * 0.55);

      const height = clamp01(0.26 + clamp01(slate.edge * 4.5) * 0.48 * (1 - puddle * 0.45) + (ripple - 0.5) * 0.08);
      const rough = clamp01(0.55 - puddle * 0.44 - clamp01(slate.edge * 2) * 0.1);
      return { col, height, rough };
    },
  },
  {
    deck: 'sunken_empire',
    biome: 'ruined_market',
    seed: 4303,
    normalStrength: 4.6,
    evalPixel(u, v, seed) {
      // Gilded mosaic pavers — alternating sea-teal marble & tarnished gold tesserae borders
      const warpU = (tileFbm(u, v, 16, 2, seed + 7) - 0.5) * 0.01;
      const warpV = (tileFbm(u, v, 16, 2, seed + 19) - 0.5) * 0.01;
      const tile = tileGrid(u, v, 8, 8, 0.045, warpU, warpV, seed + 41);
      const grain = tileFbm(u, v, 32, 4, seed + 79);
      const vein = clamp01((0.03 - Math.abs(tileFbm(u, v, 8, 3, seed + 109) - 0.5)) * 28);
      const saltMoss = clamp01((tileFbm(u, v, 8, 4, seed + 157) - 0.56) * 2.4);

      // Gold inlay border band inside each tile
      const borderDist = Math.min(tile.fx, 1 - tile.fx, tile.fy, 1 - tile.fy);
      const isGiltBand = tile.inside > 0.5 && borderDist > 0.09 && borderDist < 0.16;
      const isTealCenter = tile.cellId > 0.48;

      const ivoryMarble = [168, 184, 178];
      const tealMarble = [42, 114, 114];
      const giltGold = [214, 166, 66];
      const grout = [28, 52, 54];

      let stone = isTealCenter ? tealMarble : ivoryMarble;
      stone = addRgb(stone, (tile.cellId - 0.5) * 28, (tile.cellId - 0.5) * 24, (tile.cellId - 0.5) * 20);
      stone = mixRgb(stone, [32, 64, 68], vein * 0.48);
      if (isGiltBand) {
        stone = mixRgb(giltGold, [148, 112, 44], clamp01((grain - 0.38) * 1.45));
      }
      let col = mixRgb(grout, stone, tile.inside);
      col = mixRgb(col, [48, 118, 102], saltMoss * (1 - tile.inside * 0.65) * 0.65);
      col = addRgb(col, (grain - 0.5) * 16, (grain - 0.5) * 16, (grain - 0.5) * 14);

      const height = clamp01(0.2 + tile.inside * (0.5 + tile.bevel * 0.18) + (isGiltBand ? 0.08 : 0) + (grain - 0.5) * 0.08 - vein * 0.1);
      const rough = clamp01(isGiltBand ? 0.24 + grain * 0.14 : 0.36 + (1 - tile.inside) * 0.45 + saltMoss * 0.22 + grain * 0.1);
      return { col, height, rough };
    },
  },
  {
    deck: 'sunken_empire',
    biome: 'sunken_courtyard',
    seed: 4409,
    normalStrength: 4.5,
    evalPixel(u, v, seed) {
      // Coral-gilt colonnade carved stone with rose-coral encrustations & brass inlay trim
      const warpU = (tileFbm(u, v, 8, 2, seed + 11) - 0.5) * 0.012;
      const warpV = (tileFbm(u, v, 8, 2, seed + 23) - 0.5) * 0.012;
      const slab = tileGrid(u, v, 4, 4, 0.055, warpU, warpV, seed + 47);
      const grain = tileFbm(u, v, 16, 4, seed + 83);
      const coralPatch = tileWorley(u, v, 12, 12, 0.88, seed + 131);
      const coralMask =
        coralPatch.cellId > 0.68 && coralPatch.f1 < 0.32
          ? clamp01((0.32 - coralPatch.f1) * 4.2) * clamp01((tileFbm(u, v, 8, 3, seed + 167) - 0.35) * 2.2)
          : 0;

      const borderDist = Math.min(slab.fx, 1 - slab.fx, slab.fy, 1 - slab.fy);
      const giltChannel = slab.inside > 0.5 && borderDist > 0.08 && borderDist < 0.125;

      const limestone = mixRgb([122, 152, 148], [166, 188, 178], clamp01(slab.cellId * 0.5 + grain * 0.5));
      const coralCol = mixRgb([214, 108, 102], [244, 158, 132], 1 - coralPatch.f1);
      const giltCol = [204, 158, 66];

      let col = mixRgb([36, 62, 64], limestone, slab.inside);
      if (giltChannel) col = mixRgb(col, giltCol, 0.85);
      col = mixRgb(col, coralCol, coralMask * 0.82);
      col = addRgb(col, (grain - 0.5) * 14, (grain - 0.5) * 14, (grain - 0.5) * 12);

      const height = clamp01(
        0.22 + slab.inside * (0.48 + slab.bevel * 0.16) + (giltChannel ? 0.05 : 0) + coralMask * 0.18 + (grain - 0.5) * 0.08
      );
      const rough = clamp01(giltChannel ? 0.26 : 0.42 + coralMask * 0.4 + (1 - slab.inside) * 0.35);
      return { col, height, rough };
    },
  },
];

// ---------------------------------------------------------------------------
// Baking Pipeline
// ---------------------------------------------------------------------------

async function bakeMaterial(spec) {
  const count = SIZE * SIZE;
  const diffuse = Buffer.allocUnsafe(count * 3);
  const roughBuf = Buffer.allocUnsafe(count * 3);
  const normalBuf = Buffer.allocUnsafe(count * 3);
  const heights = new Float32Array(count);

  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    const rowOff = y * SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const idx = rowOff + x;
      const { col, height, rough } = spec.evalPixel(u, v, spec.seed);
      heights[idx] = height;

      const p3 = idx * 3;
      diffuse[p3] = clampByte(col[0]);
      diffuse[p3 + 1] = clampByte(col[1]);
      diffuse[p3 + 2] = clampByte(col[2]);

      const rByte = clampByte(rough * 255);
      roughBuf[p3] = rByte;
      roughBuf[p3 + 1] = rByte;
      roughBuf[p3 + 2] = rByte;
    }
  }

  // Sobel 3x3 tangent-space normal map with periodic wrap-around
  const strength = spec.normalStrength;
  for (let y = 0; y < SIZE; y++) {
    const ym = (y - 1) & MASK;
    const yp = (y + 1) & MASK;
    const rowM = ym * SIZE;
    const row0 = y * SIZE;
    const rowP = yp * SIZE;

    for (let x = 0; x < SIZE; x++) {
      const xm = (x - 1) & MASK;
      const xp = (x + 1) & MASK;

      const tl = heights[rowM + xm];
      const t = heights[rowM + x];
      const tr = heights[rowM + xp];
      const l = heights[row0 + xm];
      const r = heights[row0 + xp];
      const bl = heights[rowP + xm];
      const b = heights[rowP + x];
      const br = heights[rowP + xp];

      const dhdx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dhdy = bl + 2 * b + br - (tl + 2 * t + tr);

      const nx = -dhdx * strength;
      const ny = -dhdy * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const p3 = (row0 + x) * 3;
      normalBuf[p3] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      normalBuf[p3 + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      normalBuf[p3 + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
    }
  }

  const outDir = join(TEXTURE_ROOT, spec.deck, spec.biome);
  mkdirSync(outDir, { recursive: true });

  const rawOpts = { raw: { width: SIZE, height: SIZE, channels: 3 } };
  await Promise.all([
    sharp(diffuse, rawOpts).webp({ quality: 88, effort: 4 }).toFile(join(outDir, 'diffuse.webp')),
    sharp(normalBuf, rawOpts).webp({ quality: 92, effort: 4 }).toFile(join(outDir, 'normal.webp')),
    sharp(roughBuf, rawOpts).webp({ quality: 88, effort: 4 }).toFile(join(outDir, 'roughness.webp')),
  ]);
}

const DECAL_SIZE = 512;

// ---------------------------------------------------------------------------
// Per-Deck Painterly Floor Medallion & Runner Decal Recipes (PRO-17)
// ---------------------------------------------------------------------------

/**
 * Generates a 512x512 RGBA painterly floor decal + tangent-space normal map.
 * `evalPixel(u, v, seed)` returns `{ col: [r,g,b], alpha: 0..1, height: 0..1 }`.
 */
const DECAL_SPECS = [
  // ===================== 1. EMERALD WEALD =====================
  {
    deck: 'emerald_weald',
    kind: 'decal_medallion', // Sun-dial mosaic
    seed: 9103,
    normalStrength: 3.6,
    evalPixel(u, v, seed) {
      const dx = u - 0.5;
      const dy = v - 0.5;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const warp = (tileFbm(u, v, 8, 3, seed + 13) - 0.5) * 0.032;
      const wr = r + warp;

      // Soft organic feathered perimeter (no hard geometric circle cut)
      const edgeFade = clamp01((0.465 - wr) / 0.055);
      if (edgeFade <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const grain = tileFbm(u, v, 16, 4, seed + 29);
      const mossNoise = tileFbm(u, v, 8, 4, seed + 53);
      const spokePhase = ((ang + Math.PI) / (Math.PI * 2)) * 12;
      const spokeDist = Math.abs(spokePhase - Math.round(spokePhase));
      const majorSpoke = Math.abs((((ang + Math.PI) / (Math.PI * 2)) * 4) - Math.round((((ang + Math.PI) / (Math.PI * 2)) * 4)));

      // Concentric rings: outer sandstone curb, calendar band, inner sun-rose
      const outerRing = wr > 0.365 && wr < 0.435 ? 1 : 0;
      const brassOuter = clamp01(1 - Math.abs(wr - 0.365) / 0.016);
      const brassInner = clamp01(1 - Math.abs(wr - 0.165) / 0.016);
      const brassHub = clamp01((0.088 - wr) / 0.018);
      const rayWidth = lerp(0.14, 0.045, clamp01(wr / 0.36));
      const compassRay = wr < 0.365 && wr > 0.075 ? clamp01((rayWidth - majorSpoke) / 0.03) : 0;
      const minorRay = wr < 0.36 && wr > 0.17 ? clamp01((0.05 - spokeDist) / 0.025) * 0.75 : 0;
      const brassMask = clamp01(Math.max(brassOuter, brassInner, brassHub, compassRay * 0.9, minorRay * 0.65));

      // Radial stone wedge joints
      const ringJoint = Math.min(Math.abs(wr - 0.265), Math.abs(wr - 0.365), Math.abs(wr - 0.165));
      const radialJoint = wr > 0.165 ? spokeDist * wr * 2.2 : 1;
      const mortar = clamp01(1 - Math.min(ringJoint * 42, radialJoint * 26));

      const stoneWarm = mixRgb([124, 114, 88], [176, 160, 122], clamp01(grain * 0.75 + (outerRing ? 0.18 : 0)));
      const stoneSlate = mixRgb([76, 92, 74], [108, 122, 96], grain);
      const brassCol = mixRgb([164, 128, 52], [224, 186, 86], clamp01(grain * 0.7 + 0.3));
      const mossCol = mixRgb([44, 78, 34], [96, 138, 54], mossNoise);

      const wedgeAlt = (Math.floor(spokePhase) & 1) === 0 ? 1 : 0;
      let col = mixRgb(stoneSlate, stoneWarm, outerRing ? 0.85 : wedgeAlt * 0.72 + 0.18);
      col = mixRgb(col, [42, 54, 34], mortar * 0.72);
      col = mixRgb(col, brassCol, brassMask * 0.9);
      const creepMoss = clamp01((mossNoise - 0.44) * 2.2) * clamp01(mortar * 0.8 + (wr - 0.31) * 3.0);
      col = mixRgb(col, mossCol, creepMoss * 0.68);
      col = addRgb(col, (grain - 0.5) * 18, (grain - 0.5) * 18, (grain - 0.5) * 12);

      const height = clamp01(0.45 + (1 - mortar) * 0.25 + brassMask * 0.18 + (grain - 0.5) * 0.12);
      const alpha = edgeFade * clamp01(0.84 - creepMoss * 0.18 + brassMask * 0.14);
      return { col, alpha, height };
    },
  },
  {
    deck: 'emerald_weald',
    kind: 'decal_runner', // Mossy inlaid stepping-stone runner
    seed: 9119,
    normalStrength: 3.4,
    evalPixel(u, v, seed) {
      const warpU = (tileFbm(u, v, 8, 3, seed + 7) - 0.5) * 0.03;
      const warpV = (tileFbm(u, v, 8, 3, seed + 19) - 0.5) * 0.03;
      const ax = Math.abs(u - 0.5 + warpU);
      const ay = Math.abs(v - 0.5 + warpV);
      const maskX = clamp01((0.46 - ax) / 0.07);
      const maskY = clamp01((0.36 - ay) / 0.08);
      const env = maskX * maskY;
      if (env <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const grain = tileFbm(u, v, 16, 4, seed + 41);
      const moss = tileFbm(u, v, 8, 3, seed + 73);
      const slab = tileMasonry(u, v, 3, 6, 0.45, 0.055, warpU * 0.6, warpV * 0.6, seed + 97);
      const brassTrim = clamp01(1 - Math.abs(ay - 0.24) / 0.022) * clamp01((0.42 - ax) / 0.04);

      let col = mixRgb([44, 62, 34], mixRgb([118, 108, 84], [166, 152, 118], slab.cellId), slab.inside);
      col = mixRgb(col, [188, 152, 68], brassTrim * 0.78);
      col = mixRgb(col, [66, 106, 42], clamp01((1 - slab.inside) * 0.75 + (moss - 0.56) * 1.9) * 0.62);
      col = addRgb(col, (grain - 0.5) * 16, (grain - 0.5) * 16, (grain - 0.5) * 10);

      const height = clamp01(0.32 + slab.inside * 0.42 + brassTrim * 0.16 + (grain - 0.5) * 0.1);
      return { col, alpha: env * clamp01(0.74 + slab.inside * 0.2), height };
    },
  },

  // ===================== 2. IRONPEAK DELVE =====================
  {
    deck: 'ironpeak_delve',
    kind: 'decal_medallion', // Forge grate plate
    seed: 9209,
    normalStrength: 4.4,
    evalPixel(u, v, seed) {
      const dx = u - 0.5;
      const dy = v - 0.5;
      // Octagonal forge collar distance
      const octR = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.7071);
      const r = Math.hypot(dx, dy);
      const warp = (tileFbm(u, v, 8, 3, seed + 11) - 0.5) * 0.022;
      const edgeFade = clamp01((0.45 - (octR + warp)) / 0.045);
      if (edgeFade <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const grain = tileFbm(u, v, 16, 4, seed + 37);
      const soot = tileFbm(u, v, 8, 3, seed + 61);
      const inCollar = octR > 0.31;

      // Riveted grate bars inside collar
      const barX = Math.abs(((u * 10) % 1) - 0.5);
      const barY = Math.abs(((v * 10) % 1) - 0.5);
      const crossBar = Math.min(barX, barY) < 0.145 || Math.abs(r - 0.18) < 0.028 || Math.abs(r - 0.31) < 0.032;

      // Corner rivets along the octagonal rim
      const ang = Math.atan2(dy, dx);
      const rivetCount = 16;
      const rivetAngle = Math.round((ang / (Math.PI * 2)) * rivetCount) * ((Math.PI * 2) / rivetCount);
      const rx = Math.cos(rivetAngle) * 0.375;
      const ry = Math.sin(rivetAngle) * 0.375;
      const rivetDist = Math.hypot(dx - rx, dy - ry);
      const rivet = clamp01((0.022 - rivetDist) / 0.008);

      const ironDark = [40, 38, 44];
      const ironHi = [96, 90, 96];
      const copperAccent = [168, 102, 52];
      const slagDark = [24, 18, 20];
      const emberWarm = [208, 86, 26];

      let col;
      let height;
      if (inCollar || crossBar) {
        col = mixRgb(ironDark, ironHi, clamp01(grain * 0.65 + (inCollar ? 0.16 : 0.26)));
        col = mixRgb(col, copperAccent, clamp01((0.55 - soot) * 1.4) * (rivet > 0.2 ? 0.85 : 0.28));
        col = mixRgb(col, [186, 134, 72], rivet * 0.72);
        height = clamp01(0.62 + (inCollar ? 0.12 : 0.05) + rivet * 0.22 + (grain - 0.5) * 0.1);
      } else {
        // Recessed slag pit beneath the grate with subtle ember warmth
        const heat = clamp01((0.30 - r) * 3.1) * clamp01(0.45 + soot * 0.75);
        col = mixRgb(slagDark, emberWarm, heat * 0.72);
        col = mixRgb(col, [242, 162, 58], clamp01((heat - 0.58) * 2.2) * 0.55);
        height = 0.16 + grain * 0.08;
      }
      col = addRgb(col, (grain - 0.5) * 14, (grain - 0.5) * 12, (grain - 0.5) * 12);
      return { col, alpha: edgeFade * (inCollar || crossBar ? 0.92 : 0.84), height };
    },
  },
  {
    deck: 'ironpeak_delve',
    kind: 'decal_runner', // Riveted iron grate plate walkway
    seed: 9221,
    normalStrength: 4.2,
    evalPixel(u, v, seed) {
      const warpU = (tileFbm(u, v, 8, 2, seed + 5) - 0.5) * 0.018;
      const warpV = (tileFbm(u, v, 8, 2, seed + 17) - 0.5) * 0.018;
      const ax = Math.abs(u - 0.5 + warpU);
      const ay = Math.abs(v - 0.5 + warpV);
      const env = clamp01((0.46 - ax) / 0.05) * clamp01((0.34 - ay) / 0.05);
      if (env <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const grain = tileFbm(u, v, 16, 4, seed + 43);
      const frame = ay > 0.24 || ax > 0.38;
      const slot = !frame && Math.abs(((u * 14) % 1) - 0.5) > 0.22 && Math.abs(((v * 6) % 1) - 0.5) > 0.16;
      const tread = Math.sin((u + v) * Math.PI * 24) * Math.sin((u - v) * Math.PI * 24);

      let col = slot
        ? mixRgb([26, 20, 22], [176, 72, 24], clamp01((0.3 - ay) * 2.4) * grain * 0.65)
        : mixRgb([44, 42, 48], [94, 88, 94], clamp01(grain * 0.6 + (tread > 0.3 ? 0.25 : 0)));
      if (frame) col = mixRgb(col, [142, 92, 52], 0.22);
      const height = slot ? 0.18 : clamp01(0.62 + (frame ? 0.14 : 0) + (tread > 0.3 ? 0.1 : 0));
      return { col, alpha: env * (slot ? 0.78 : 0.9), height };
    },
  },

  // ===================== 3. FROSTPEAK SPIRE =====================
  {
    deck: 'frostpeak_spire',
    kind: 'decal_medallion', // Cracked glacial ice plate
    seed: 9311,
    normalStrength: 4.0,
    evalPixel(u, v, seed) {
      const dx = u - 0.5;
      const dy = v - 0.5;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const warp = (tileFbm(u, v, 8, 3, seed + 19) - 0.5) * 0.05;
      const wr = r + warp;
      const edgeFade = clamp01((0.46 - wr) / 0.07);
      if (edgeFade <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const worley = tileWorley(u, v, 7, 7, 0.88, seed + 47);
      const grain = tileFbm(u, v, 16, 4, seed + 79);
      const radialCrack = Math.abs(Math.sin(ang * 5 + grain * 1.4));
      const starCrack = wr < 0.38 ? clamp01((0.065 - radialCrack) / 0.055) : 0;
      const cellCrack = clamp01((0.052 - worley.edge) * 22);
      const crack = clamp01(Math.max(starCrack * 0.85, cellCrack));
      const rimStone = wr > 0.34 && wr < 0.43 ? clamp01((0.43 - wr) / 0.04) * clamp01((wr - 0.34) / 0.03) : 0;

      const deepIce = [48, 108, 164];
      const brightIce = [138, 206, 242];
      const crackWhite = [234, 248, 255];
      const slateRim = mixRgb([76, 92, 114], [134, 156, 182], grain);

      let col = mixRgb(deepIce, brightIce, clamp01(0.32 + (1 - wr * 1.8) * 0.45 + worley.cellId * 0.28));
      col = mixRgb(col, [26, 66, 114], clamp01((0.09 - worley.edge) * 8) * 0.45);
      col = mixRgb(col, crackWhite, crack * 0.9);
      col = mixRgb(col, slateRim, rimStone * 0.78);
      col = addRgb(col, (grain - 0.5) * 14, (grain - 0.5) * 16, (grain - 0.5) * 18);

      const height = clamp01(0.55 + rimStone * 0.22 - crack * 0.32 + (grain - 0.5) * 0.1);
      return { col, alpha: edgeFade * clamp01(0.82 + crack * 0.14), height };
    },
  },
  {
    deck: 'frostpeak_spire',
    kind: 'decal_runner', // Cracked frost-slate & ice runner plate
    seed: 9323,
    normalStrength: 3.8,
    evalPixel(u, v, seed) {
      const warpU = (tileFbm(u, v, 8, 3, seed + 13) - 0.5) * 0.04;
      const warpV = (tileFbm(u, v, 8, 3, seed + 29) - 0.5) * 0.04;
      const ax = Math.abs(u - 0.5 + warpU);
      const ay = Math.abs(v - 0.5 + warpV);
      const env = clamp01((0.46 - ax) / 0.07) * clamp01((0.35 - ay) / 0.07);
      if (env <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const cell = tileWorley(u, v, 8, 4, 0.82, seed + 61);
      const grain = tileFbm(u, v, 16, 4, seed + 89);
      const crack = clamp01((0.055 - cell.edge) * 20);
      const frostEdge = clamp01((ay - 0.20) * 6.5);

      let col = mixRgb([64, 122, 174], [156, 214, 246], clamp01(cell.cellId * 0.5 + grain * 0.5));
      col = mixRgb(col, [236, 248, 255], clamp01(crack * 0.85 + frostEdge * 0.55));
      const height = clamp01(0.52 - crack * 0.3 + frostEdge * 0.12 + (grain - 0.5) * 0.1);
      return { col, alpha: env * 0.82, height };
    },
  },

  // ===================== 4. SUNKEN EMPIRE =====================
  {
    deck: 'sunken_empire',
    kind: 'decal_medallion', // Sunken teal-and-gilt imperial mosaic
    seed: 9407,
    normalStrength: 4.0,
    evalPixel(u, v, seed) {
      const dx = u - 0.5;
      const dy = v - 0.5;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const warp = (tileFbm(u, v, 8, 3, seed + 17) - 0.5) * 0.03;
      const wr = r + warp;
      const edgeFade = clamp01((0.465 - wr) / 0.055);
      if (edgeFade <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      const grain = tileFbm(u, v, 16, 4, seed + 43);
      const tessera = tileGrid(u, v, 20, 20, 0.08, warp * 0.3, warp * 0.3, seed + 71);
      const coralPatch = tileWorley(u, v, 10, 10, 0.85, seed + 109);
      const coralMask = wr > 0.33 && coralPatch.cellId > 0.72 && coralPatch.f1 < 0.28 ? clamp01((0.28 - coralPatch.f1) * 5) : 0;

      const giltRingOuter = clamp01(1 - Math.abs(wr - 0.37) / 0.022);
      const giltRingMid = clamp01(1 - Math.abs(wr - 0.21) / 0.018);
      const waveMotif = Math.sin(ang * 8 + wr * 14) > 0.15 ? 1 : 0;
      const giltCenter = clamp01((0.095 - wr) / 0.02);
      const giltMask = clamp01(Math.max(giltRingOuter, giltRingMid, giltCenter));

      const ivory = [188, 184, 164];
      const teal = [36, 118, 116];
      const gilt = mixRgb([164, 126, 44], [228, 184, 76], grain);
      const grout = [24, 52, 54];
      const coral = [218, 116, 98];

      let stone = mixRgb(teal, ivory, wr > 0.21 && wr < 0.37 ? waveMotif : 0.65);
      stone = addRgb(stone, (tessera.cellId - 0.5) * 20, (tessera.cellId - 0.5) * 18, (tessera.cellId - 0.5) * 14);
      let col = mixRgb(grout, stone, tessera.inside);
      col = mixRgb(col, gilt, giltMask * 0.9);
      col = mixRgb(col, coral, coralMask * 0.82);
      col = addRgb(col, (grain - 0.5) * 14, (grain - 0.5) * 14, (grain - 0.5) * 12);

      const height = clamp01(0.38 + tessera.inside * 0.34 + giltMask * 0.16 + coralMask * 0.16);
      return { col, alpha: edgeFade * clamp01(0.84 + giltMask * 0.12), height };
    },
  },
  {
    deck: 'sunken_empire',
    kind: 'decal_runner', // Weathered timber chasm bridge / boardwalk planking
    seed: 9419,
    normalStrength: 4.2,
    evalPixel(u, v, seed) {
      const warpU = (tileFbm(u, v, 8, 2, seed + 11) - 0.5) * 0.016;
      const warpV = (tileFbm(u, v, 8, 2, seed + 23) - 0.5) * 0.016;
      const ax = Math.abs(u - 0.5 + warpU * 0.5);
      const ay = Math.abs(v - 0.5 + warpV * 0.5);
      const env = clamp01((0.47 - ax) / 0.04) * clamp01((0.36 - ay) / 0.045);
      if (env <= 0.001) return { col: [0, 0, 0], alpha: 0, height: 0.2 };

      // Crosswise weathered boardwalk planks + twin longitudinal stringer rails + bronze bolts
      const plankCoord = (u + warpU * 0.35) * 10;
      const plankIdx = Math.floor(plankCoord);
      const plankFrac = plankCoord - plankIdx;
      const plankId = hash2i(plankIdx, 7, seed + 31);
      const gap = clamp01((0.08 - Math.min(plankFrac, 1 - plankFrac)) / 0.045);

      const woodGrain = tileFbm(u * 0.5, (v * 3 + plankId * 0.7) % 1, 16, 3, seed + 67);
      const rail = Math.abs(ay - 0.26) < 0.042;
      const bolt =
        rail &&
        Math.hypot((plankFrac - 0.5) * 0.1, ay - 0.26) < 0.016
          ? 1
          : 0;
      const saltMoss = clamp01((tileFbm(u, v, 8, 3, seed + 101) - 0.55) * 2.5);

      const plankDark = [62, 46, 36];
      const plankLight = [116, 86, 62];
      const verdigris = [54, 128, 112];
      const brass = [204, 162, 68];

      let col = mixRgb(plankDark, plankLight, clamp01(plankId * 0.45 + woodGrain * 0.55));
      if (rail) col = mixRgb(col, [52, 38, 28], 0.35);
      col = mixRgb(col, [24, 34, 36], gap * 0.85);
      col = mixRgb(col, verdigris, saltMoss * (gap * 0.7 + (rail ? 0.35 : 0.15)) * 0.72);
      col = mixRgb(col, brass, bolt * 0.92);

      const height = clamp01(0.55 - gap * 0.38 + (rail ? 0.18 : 0) + bolt * 0.16 + (woodGrain - 0.5) * 0.1);
      return { col, alpha: env * (1 - gap * 0.32), height };
    },
  },
];

async function bakeDecal(spec) {
  const count = DECAL_SIZE * DECAL_SIZE;
  const rgba = Buffer.allocUnsafe(count * 4);
  const normalBuf = Buffer.allocUnsafe(count * 3);
  const heights = new Float32Array(count);

  for (let y = 0; y < DECAL_SIZE; y++) {
    const v = y / DECAL_SIZE;
    const rowOff = y * DECAL_SIZE;
    for (let x = 0; x < DECAL_SIZE; x++) {
      const u = x / DECAL_SIZE;
      const idx = rowOff + x;
      const { col, alpha, height } = spec.evalPixel(u, v, spec.seed);
      heights[idx] = height;
      const p4 = idx * 4;
      rgba[p4] = clampByte(col[0]);
      rgba[p4 + 1] = clampByte(col[1]);
      rgba[p4 + 2] = clampByte(col[2]);
      rgba[p4 + 3] = clampByte(alpha * 255);
    }
  }

  const strength = spec.normalStrength;
  for (let y = 0; y < DECAL_SIZE; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(DECAL_SIZE - 1, y + 1);
    const rowM = ym * DECAL_SIZE;
    const row0 = y * DECAL_SIZE;
    const rowP = yp * DECAL_SIZE;
    for (let x = 0; x < DECAL_SIZE; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(DECAL_SIZE - 1, x + 1);
      const tl = heights[rowM + xm];
      const t = heights[rowM + x];
      const tr = heights[rowM + xp];
      const l = heights[row0 + xm];
      const r = heights[row0 + xp];
      const bl = heights[rowP + xm];
      const b = heights[rowP + x];
      const br = heights[rowP + xp];

      const dhdx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dhdy = bl + 2 * b + br - (tl + 2 * t + tr);
      const nx = -dhdx * strength;
      const ny = -dhdy * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const p3 = (row0 + x) * 3;
      normalBuf[p3] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      normalBuf[p3 + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      normalBuf[p3 + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
    }
  }

  const outDir = join(TEXTURE_ROOT, spec.deck);
  mkdirSync(outDir, { recursive: true });
  await Promise.all([
    sharp(rgba, { raw: { width: DECAL_SIZE, height: DECAL_SIZE, channels: 4 } })
      .webp({ quality: 88, alphaQuality: 90, effort: 4 })
      .toFile(join(outDir, `${spec.kind}.webp`)),
    sharp(normalBuf, { raw: { width: DECAL_SIZE, height: DECAL_SIZE, channels: 3 } })
      .webp({ quality: 90, effort: 4 })
      .toFile(join(outDir, `${spec.kind}_normal.webp`)),
  ]);
}

async function main() {
  const decalsOnly = process.argv.includes('--decals-only');
  const t0 = Date.now();
  if (!decalsOnly) {
    console.log(`[bake-deck-textures] baking ${MATERIAL_SPECS.length} seamless ${SIZE}x${SIZE} PBR texture sets...`);
    for (const spec of MATERIAL_SPECS) {
      const s0 = Date.now();
      await bakeMaterial(spec);
      console.log(`  baked ${spec.deck}/${spec.biome} (${Date.now() - s0}ms)`);
    }
  }
  console.log(`[bake-deck-textures] baking ${DECAL_SPECS.length} deck-native ${DECAL_SIZE}x${DECAL_SIZE} floor decal sets...`);
  for (const spec of DECAL_SPECS) {
    const s0 = Date.now();
    await bakeDecal(spec);
    console.log(`  baked ${spec.deck}/${spec.kind} (${Date.now() - s0}ms)`);
  }
  console.log(`[bake-deck-textures] completed in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
}

main().catch((err) => {
  console.error('[bake-deck-textures] failed:', err);
  process.exit(1);
});
