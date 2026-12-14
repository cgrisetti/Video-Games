import * as THREE from 'three';
import { BiomeType, DeckThemeId, PlayableBiome } from '../../../shared/protocol';

export const TEXTURE_RESOLUTION = 1024;
export const PLAYABLE_BIOMES: readonly PlayableBiome[] = [
  'whispering_forest',
  'mossy_cavern',
  'ruined_market',
  'sunken_courtyard',
];

export interface DeckBiomePbrPaths {
  diffuse: string;
  normal: string;
  roughness: string;
}

export interface DeckBiomePbrTextures {
  deckId: DeckThemeId;
  biome: PlayableBiome;
  size: number;
  diffuse: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
  /** Raw 1024x1024 RGBA buffers (also used to upload into GroundSurfaces DataArrayTexture). */
  diffuseData: Uint8Array<ArrayBuffer>;
  normalData: Uint8Array<ArrayBuffer>;
  roughnessData: Uint8Array<ArrayBuffer>;
  heightData: Float32Array;
  isProceduralFallback: boolean;
}

interface BiomePalette {
  base: string;
  strokes: string[];
  speckles: string[];
  detailLines: string;
}

const BIOME_PALETTES: Record<BiomeType, BiomePalette> = {
  fountain: {
    base: '#4b4135',
    strokes: [
      'rgba(96, 82, 64, 0.24)',
      'rgba(60, 52, 44, 0.24)',
      'rgba(128, 102, 70, 0.16)',
      'rgba(58, 76, 54, 0.16)',
    ],
    speckles: ['rgba(205, 174, 126, 0.18)', 'rgba(28, 22, 18, 0.22)'],
    detailLines: 'rgba(28, 23, 18, 0.28)',
  },
  whispering_forest: {
    base: '#314528',
    strokes: [
      'rgba(62, 96, 46, 0.28)',
      'rgba(86, 68, 44, 0.22)',
      'rgba(38, 60, 31, 0.28)',
      'rgba(116, 144, 72, 0.16)',
    ],
    speckles: ['rgba(154, 184, 96, 0.20)', 'rgba(28, 40, 20, 0.25)'],
    detailLines: 'rgba(26, 38, 19, 0.14)',
  },
  mossy_cavern: {
    base: '#303846',
    strokes: [
      'rgba(64, 76, 94, 0.26)',
      'rgba(48, 84, 68, 0.22)',
      'rgba(30, 36, 48, 0.28)',
      'rgba(92, 114, 134, 0.16)',
    ],
    speckles: ['rgba(128, 196, 176, 0.16)', 'rgba(18, 22, 30, 0.26)'],
    detailLines: 'rgba(18, 22, 28, 0.24)',
  },
  ruined_market: {
    base: '#54412e',
    strokes: [
      'rgba(118, 88, 56, 0.24)',
      'rgba(142, 66, 48, 0.14)',
      'rgba(70, 54, 40, 0.26)',
      'rgba(164, 130, 84, 0.18)',
    ],
    speckles: ['rgba(218, 180, 124, 0.18)', 'rgba(34, 24, 16, 0.22)'],
    detailLines: 'rgba(34, 24, 16, 0.26)',
  },
  sunken_courtyard: {
    base: '#354845',
    strokes: [
      'rgba(70, 104, 96, 0.24)',
      'rgba(108, 92, 66, 0.18)',
      'rgba(40, 62, 60, 0.26)',
      'rgba(132, 168, 154, 0.16)',
    ],
    speckles: ['rgba(162, 210, 196, 0.18)', 'rgba(20, 28, 27, 0.24)'],
    detailLines: 'rgba(22, 32, 30, 0.22)',
  },
  drawbridge: {
    base: '#4d3c2b',
    strokes: [
      'rgba(96, 74, 52, 0.24)',
      'rgba(44, 34, 24, 0.26)',
      'rgba(164, 128, 72, 0.18)',
    ],
    speckles: ['rgba(212, 168, 87, 0.18)', 'rgba(24, 18, 14, 0.26)'],
    detailLines: 'rgba(28, 20, 14, 0.28)',
  },
  // Neutral stone fallback for deprecated vertical-spine enum variants (C-09)
  waterfall: {
    base: '#3d3f44',
    strokes: ['rgba(74, 78, 84, 0.22)', 'rgba(42, 44, 48, 0.24)'],
    speckles: ['rgba(140, 145, 152, 0.16)', 'rgba(22, 24, 26, 0.22)'],
    detailLines: 'rgba(24, 26, 28, 0.24)',
  },
  boss_transition: {
    base: '#3d3f44',
    strokes: ['rgba(74, 78, 84, 0.22)', 'rgba(42, 44, 48, 0.24)'],
    speckles: ['rgba(140, 145, 152, 0.16)', 'rgba(22, 24, 26, 0.22)'],
    detailLines: 'rgba(24, 26, 28, 0.24)',
  },
  zeppelin_zone: {
    base: '#3d3f44',
    strokes: ['rgba(74, 78, 84, 0.22)', 'rgba(42, 44, 48, 0.24)'],
    speckles: ['rgba(140, 145, 152, 0.16)', 'rgba(22, 24, 26, 0.22)'],
    detailLines: 'rgba(24, 26, 28, 0.24)',
  },
};

interface ProceduralDeckBiomeTheme {
  baseRgb: [number, number, number];
  midRgb: [number, number, number];
  accentRgb: [number, number, number];
  mortarRgb: [number, number, number];
  roughBase: number;
  roughAccent: number;
  pattern: 'organic' | 'slabs' | 'cobbles' | 'ashlar';
  seed: number;
}

const DECK_BIOME_PROCEDURAL_SPECS: Record<
  DeckThemeId,
  Record<PlayableBiome, ProceduralDeckBiomeTheme>
> = {
  emerald_weald: {
    whispering_forest: {
      baseRgb: [38, 68, 34],
      midRgb: [78, 124, 52],
      accentRgb: [152, 174, 72],
      mortarRgb: [72, 54, 38],
      roughBase: 0.88,
      roughAccent: 0.78,
      pattern: 'organic',
      seed: 1103,
    },
    mossy_cavern: {
      baseRgb: [46, 56, 52],
      midRgb: [86, 100, 90],
      accentRgb: [76, 134, 52],
      mortarRgb: [24, 30, 28],
      roughBase: 0.74,
      roughAccent: 0.88,
      pattern: 'slabs',
      seed: 1201,
    },
    ruined_market: {
      baseRgb: [112, 98, 78],
      midRgb: [164, 146, 114],
      accentRgb: [74, 114, 44],
      mortarRgb: [44, 58, 34],
      roughBase: 0.76,
      roughAccent: 0.88,
      pattern: 'cobbles',
      seed: 1307,
    },
    sunken_courtyard: {
      baseRgb: [86, 98, 84],
      midRgb: [130, 138, 116],
      accentRgb: [148, 166, 96],
      mortarRgb: [42, 62, 36],
      roughBase: 0.72,
      roughAccent: 0.84,
      pattern: 'ashlar',
      seed: 1409,
    },
  },
  ironpeak_delve: {
    whispering_forest: {
      baseRgb: [36, 34, 38],
      midRgb: [66, 62, 68],
      accentRgb: [224, 92, 26],
      mortarRgb: [22, 20, 24],
      roughBase: 0.86,
      roughAccent: 0.45,
      pattern: 'organic',
      seed: 2111,
    },
    mossy_cavern: {
      baseRgb: [32, 32, 38],
      midRgb: [60, 58, 66],
      accentRgb: [198, 76, 24],
      mortarRgb: [20, 18, 22],
      roughBase: 0.8,
      roughAccent: 0.46,
      pattern: 'slabs',
      seed: 2207,
    },
    ruined_market: {
      baseRgb: [48, 46, 52],
      midRgb: [88, 86, 94],
      accentRgb: [176, 118, 62],
      mortarRgb: [24, 20, 22],
      roughBase: 0.48,
      roughAccent: 0.34,
      pattern: 'cobbles',
      seed: 2309,
    },
    sunken_courtyard: {
      baseRgb: [46, 46, 52],
      midRgb: [84, 82, 88],
      accentRgb: [152, 98, 48],
      mortarRgb: [22, 20, 24],
      roughBase: 0.74,
      roughAccent: 0.52,
      pattern: 'ashlar',
      seed: 2411,
    },
  },
  frostpeak_spire: {
    whispering_forest: {
      baseRgb: [132, 168, 212],
      midRgb: [206, 226, 244],
      accentRgb: [244, 250, 255],
      mortarRgb: [104, 138, 178],
      roughBase: 0.76,
      roughAccent: 0.58,
      pattern: 'organic',
      seed: 3109,
    },
    mossy_cavern: {
      baseRgb: [44, 96, 148],
      midRgb: [102, 178, 226],
      accentRgb: [224, 244, 255],
      mortarRgb: [28, 68, 114],
      roughBase: 0.24,
      roughAccent: 0.62,
      pattern: 'slabs',
      seed: 3203,
    },
    ruined_market: {
      baseRgb: [84, 98, 118],
      midRgb: [134, 148, 168],
      accentRgb: [216, 234, 248],
      mortarRgb: [164, 192, 220],
      roughBase: 0.48,
      roughAccent: 0.78,
      pattern: 'cobbles',
      seed: 3307,
    },
    sunken_courtyard: {
      baseRgb: [78, 92, 112],
      midRgb: [122, 138, 160],
      accentRgb: [222, 238, 252],
      mortarRgb: [192, 216, 240],
      roughBase: 0.54,
      roughAccent: 0.78,
      pattern: 'ashlar',
      seed: 3413,
    },
  },
  sunken_empire: {
    whispering_forest: {
      baseRgb: [28, 96, 90],
      midRgb: [128, 162, 158],
      accentRgb: [204, 162, 66],
      mortarRgb: [24, 62, 60],
      roughBase: 0.42,
      roughAccent: 0.64,
      pattern: 'organic',
      seed: 4109,
    },
    mossy_cavern: {
      baseRgb: [32, 58, 66],
      midRgb: [68, 104, 112],
      accentRgb: [48, 136, 124],
      mortarRgb: [18, 40, 48],
      roughBase: 0.36,
      roughAccent: 0.22,
      pattern: 'slabs',
      seed: 4211,
    },
    ruined_market: {
      baseRgb: [42, 114, 114],
      midRgb: [168, 184, 178],
      accentRgb: [214, 166, 66],
      mortarRgb: [28, 52, 54],
      roughBase: 0.38,
      roughAccent: 0.24,
      pattern: 'cobbles',
      seed: 4303,
    },
    sunken_courtyard: {
      baseRgb: [118, 148, 144],
      midRgb: [168, 190, 180],
      accentRgb: [206, 160, 68],
      mortarRgb: [36, 62, 64],
      roughBase: 0.42,
      roughAccent: 0.28,
      pattern: 'ashlar',
      seed: 4409,
    },
  },
};

function hash2i(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx0 = x - x0;
  const fy0 = y - y0;
  const fx = fx0 * fx0 * (3 - 2 * fx0);
  const fy = fy0 * fy0 * (3 - 2 * fy0);
  const mask = period - 1;
  const ix0 = x0 & mask;
  const iy0 = y0 & mask;
  const ix1 = (ix0 + 1) & mask;
  const iy1 = (iy0 + 1) & mask;
  const a = hash2i(ix0, iy0, seed);
  const b = hash2i(ix1, iy0, seed);
  const c = hash2i(ix0, iy1, seed);
  const d = hash2i(ix1, iy1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fastTileFbm(u: number, v: number, basePeriod: number, seed: number): number {
  return (
    periodicNoise(u, v, basePeriod, seed) * 0.55 +
    periodicNoise(u, v, basePeriod << 1, seed + 37) * 0.3 +
    periodicNoise(u, v, basePeriod << 2, seed + 97) * 0.15
  );
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

function makeDataTex(
  data: Uint8Array<ArrayBuffer>,
  size: number,
  isColor: boolean,
  repeat = 1
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildProceduralDeckBiomeSet(
  deckId: DeckThemeId,
  biome: PlayableBiome,
  size = TEXTURE_RESOLUTION
): DeckBiomePbrTextures {
  const spec = DECK_BIOME_PROCEDURAL_SPECS[deckId][biome];
  const texels = size * size;
  const diffuseData = new Uint8Array(new ArrayBuffer(texels * 4));
  const normalData = new Uint8Array(new ArrayBuffer(texels * 4));
  const roughnessData = new Uint8Array(new ArrayBuffer(texels * 4));
  const heightData = new Float32Array(texels);

  const [bR, bG, bB] = spec.baseRgb;
  const [mR, mG, mB] = spec.midRgb;
  const [aR, aG, aB] = spec.accentRgb;
  const [gR, gG, gB] = spec.mortarRgb;

  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = rowOff + x;
      const nBroad = fastTileFbm(u, v, 8, spec.seed);
      const nFine = periodicNoise(u, v, 32, spec.seed + 131);

      let inside = 1.0;
      let cellTone = nBroad;
      let accent = 0.0;

      if (spec.pattern === 'ashlar' || spec.pattern === 'slabs') {
        const rows = spec.pattern === 'ashlar' ? 4 : 6;
        const cols = spec.pattern === 'ashlar' ? 4 : 5;
        const stagger = spec.pattern === 'slabs' ? 0.5 : 0.0;
        const gy = ((v + (nBroad - 0.5) * 0.018 + 1) % 1) * rows;
        const r = Math.floor(gy);
        const fy = gy - r;
        const gx = (((u + (nBroad - 0.5) * 0.018 + 1) % 1) * cols + (r & 1) * stagger) % cols;
        const c = Math.floor(gx);
        const fx = gx - c;
        const edge = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy));
        inside = Math.max(0, Math.min(1, (edge - 0.03) / 0.04));
        cellTone = hash2i(c, r, spec.seed + 43) * 0.65 + nFine * 0.35;
        accent = inside > 0.4 ? Math.max(0, (nBroad - 0.58) * 2.2) : (1 - inside) * 0.45;
      } else if (spec.pattern === 'cobbles') {
        const rows = 8;
        const cols = 6;
        const gy = ((v + (nFine - 0.5) * 0.02 + 1) % 1) * rows;
        const r = Math.floor(gy);
        const fy = gy - r;
        const gx = (((u + (nFine - 0.5) * 0.02 + 1) % 1) * cols + (r & 1) * 0.5) % cols;
        const c = Math.floor(gx);
        const fx = gx - c;
        const edge = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy));
        inside = Math.max(0, Math.min(1, (edge - 0.04) / 0.07));
        cellTone = hash2i(c, r, spec.seed + 61) * 0.7 + nFine * 0.3;
        accent = Math.max(0, (1 - inside) * 0.75 + (nBroad - 0.62) * 1.5);
      } else {
        // organic
        cellTone = nBroad * 0.75 + nFine * 0.25;
        accent = Math.max(0, (nBroad - 0.56) * 2.2);
        inside = Math.max(0.25, Math.min(1, nBroad * 1.3));
      }

      const h = Math.max(0, Math.min(1, 0.2 + inside * (0.5 + cellTone * 0.22) + (nFine - 0.5) * 0.1));
      heightData[idx] = h;

      let r = gR + (bR + (mR - bR) * cellTone - gR) * inside;
      let g = gG + (bG + (mG - bG) * cellTone - gG) * inside;
      let b = gB + (bB + (mB - bB) * cellTone - gB) * inside;
      r += (aR - r) * Math.min(1, accent);
      g += (aG - g) * Math.min(1, accent);
      b += (aB - b) * Math.min(1, accent);

      const shade = 0.8 + h * 0.28;
      const o = idx * 4;
      diffuseData[o] = clampByte(r * shade);
      diffuseData[o + 1] = clampByte(g * shade);
      diffuseData[o + 2] = clampByte(b * shade);
      diffuseData[o + 3] = 255;

      const rough = Math.max(
        0.08,
        Math.min(1, spec.roughBase + (spec.roughAccent - spec.roughBase) * Math.min(1, accent) + (nFine - 0.5) * 0.12)
      );
      const rByte = clampByte(rough * 255);
      roughnessData[o] = rByte;
      roughnessData[o + 1] = rByte;
      roughnessData[o + 2] = rByte;
      roughnessData[o + 3] = 255;
    }
  }

  // Periodic Sobel-style tangent-space normal map matching tools/bake-deck-textures.mjs
  const normalStrength = 3.8;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * size;
    const row0 = y * size;
    const rowP = yp * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const dhdx =
        heightData[rowM + xp] +
        2 * heightData[row0 + xp] +
        heightData[rowP + xp] -
        (heightData[rowM + xm] + 2 * heightData[row0 + xm] + heightData[rowP + xm]);
      const dhdy =
        heightData[rowP + xm] +
        2 * heightData[rowP + x] +
        heightData[rowP + xp] -
        (heightData[rowM + xm] + 2 * heightData[rowM + x] + heightData[rowM + xp]);
      const nx = -dhdx * normalStrength;
      const ny = -dhdy * normalStrength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const o = (row0 + x) * 4;
      normalData[o] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      normalData[o + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      normalData[o + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      normalData[o + 3] = 255;
    }
  }

  return {
    deckId,
    biome,
    size,
    diffuse: makeDataTex(diffuseData, size, true),
    normal: makeDataTex(normalData, size, false),
    roughness: makeDataTex(roughnessData, size, false),
    diffuseData,
    normalData,
    roughnessData,
    heightData,
    isProceduralFallback: true,
  };
}

type CanvasGradientLike = { addColorStop(offset: number, color: string): void };
type Canvas2DContextLike = {
  fillStyle: string | CanvasGradientLike;
  strokeStyle: string;
  lineWidth: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, startAngle: number, endAngle: number): void;
  fill(): void;
  stroke(): void;
  drawImage(img: unknown, dx: number, dy: number, dw: number, dh: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): { data: Uint8ClampedArray };
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradientLike;
};
type CanvasElementLike = {
  width: number;
  height: number;
  getContext(id: '2d'): Canvas2DContextLike | null;
};
type ImageLike = {
  crossOrigin: string | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
};
type BrowserGlobals = {
  window?: unknown;
  Image?: new () => ImageLike;
  document?: { createElement(tag: 'canvas'): CanvasElementLike };
};

function getBrowserGlobals(): BrowserGlobals {
  return globalThis as unknown as BrowserGlobals;
}

function makeCanvasTexture(canvas: CanvasElementLike): THREE.CanvasTexture {
  return new THREE.CanvasTexture(canvas as ConstructorParameters<typeof THREE.CanvasTexture>[0]);
}

function loadWebpPixelsIntoBuffer(
  url: string,
  targetSize: number,
  dest: Uint8Array<ArrayBuffer>
): Promise<boolean> {
  const browser = getBrowserGlobals();
  if (!browser.window || !browser.Image || !browser.document) {
    return Promise.resolve(false);
  }
  const ImageCtor = browser.Image;
  const doc = browser.document;
  return new Promise((resolve) => {
    const img = new ImageCtor();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = doc.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(false);
          return;
        }
        ctx.drawImage(img, 0, 0, targetSize, targetSize);
        const rgba = ctx.getImageData(0, 0, targetSize, targetSize).data;
        dest.set(rgba);
        resolve(true);
      } catch {
        resolve(false);
      }
    };
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

export class PainterlyTextures {
  private static cache: Map<string, THREE.Texture> = new Map();
  private static pbrSets: Map<string, DeckBiomePbrTextures> = new Map();
  private static pbrLoadStarted: Set<string> = new Set();
  private static pbrWaiters: Map<string, Array<(set: DeckBiomePbrTextures) => void>> = new Map();

  public static getDeckBiomeTexturePaths(
    deckId: DeckThemeId,
    biome: PlayableBiome
  ): DeckBiomePbrPaths {
    const base = `/textures/${deckId}/${biome}`;
    return {
      diffuse: `${base}/diffuse.webp`,
      normal: `${base}/normal.webp`,
      roughness: `${base}/roughness.webp`,
    };
  }

  /**
   * Returns a 1024x1024 PBR texture set ({ diffuse, normal, roughness }) for `(deckId, biome)`.
   * Initializes immediately with a crisp 1024px procedural fallback (safe in headless Node tests)
   * and asynchronously upgrades from `/textures/<deck>/<biome>/{diffuse,normal,roughness}.webp`
   * when running in a browser environment.
   */
  public static getDeckBiomePbrSet(
    deckId: DeckThemeId,
    biome: PlayableBiome,
    onLoaded?: (set: DeckBiomePbrTextures) => void
  ): DeckBiomePbrTextures {
    const key = `${deckId}:${biome}`;
    let set = this.pbrSets.get(key);
    if (!set) {
      set = buildProceduralDeckBiomeSet(deckId, biome, TEXTURE_RESOLUTION);
      this.pbrSets.set(key, set);
    }

    if (!set.isProceduralFallback) {
      onLoaded?.(set);
      return set;
    }

    if (onLoaded) {
      let list = this.pbrWaiters.get(key);
      if (!list) {
        list = [];
        this.pbrWaiters.set(key, list);
      }
      list.push(onLoaded);
    }

    const browser = getBrowserGlobals();
    if (!this.pbrLoadStarted.has(key) && browser.window && browser.Image) {
      this.pbrLoadStarted.add(key);
      const paths = this.getDeckBiomeTexturePaths(deckId, biome);
      Promise.all([
        loadWebpPixelsIntoBuffer(paths.diffuse, set.size, set.diffuseData),
        loadWebpPixelsIntoBuffer(paths.normal, set.size, set.normalData),
        loadWebpPixelsIntoBuffer(paths.roughness, set.size, set.roughnessData),
      ]).then(([okDiff, okNorm, okRough]) => {
        if (!set || (!okDiff && !okNorm && !okRough)) return;
        if (okDiff) set.diffuse.needsUpdate = true;
        if (okNorm) set.normal.needsUpdate = true;
        if (okRough) set.roughness.needsUpdate = true;
        if (okDiff && okNorm && okRough) {
          // Recompute derived height from diffuse luminance & smoothness for crisp biome seam blending
          const texels = set.size * set.size;
          for (let i = 0; i < texels; i++) {
            const o = i * 4;
            const luma =
              (set.diffuseData[o] * 0.299 +
                set.diffuseData[o + 1] * 0.587 +
                set.diffuseData[o + 2] * 0.114) /
              255;
            const smoothVal = 1 - set.roughnessData[o] / 255;
            set.heightData[i] = Math.max(0, Math.min(1, luma * 0.55 + smoothVal * 0.45));
          }
          set.isProceduralFallback = false;
        }
        const waiters = this.pbrWaiters.get(key);
        this.pbrWaiters.delete(key);
        if (waiters) {
          for (const cb of waiters) cb(set);
        }
      });
    }

    return set;
  }

  /**
   * Generates a seamless 1024px organic painterly detail texture (headless-safe fallback when no DOM).
   */
  public static getOrganicGroundDetailTexture(): THREE.Texture {
    const key = 'organic_ground_detail_1024';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const doc = getBrowserGlobals().document;
    if (!doc) {
      const size = TEXTURE_RESOLUTION;
      const data = new Uint8Array(new ArrayBuffer(size * size * 4));
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const n = fastTileFbm(x / size, y / size, 8, 42019);
          const v = clampByte(205 + n * 45);
          const o = (y * size + x) * 4;
          data[o] = Math.min(255, v + 4);
          data[o + 1] = v;
          data[o + 2] = Math.max(0, v - 6);
          data[o + 3] = 255;
        }
      }
      const tex = makeDataTex(data, size, true, 4);
      this.cache.set(key, tex);
      return tex;
    }

    const size = TEXTURE_RESOLUTION;
    const canvas = doc.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#e8e4dc';
    ctx.fillRect(0, 0, size, size);

    let seed = 42019;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 1400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 14 + rand() * 56;
      const shade = 200 + Math.floor(rand() * 55);
      const warm = Math.floor((rand() - 0.5) * 18);
      ctx.fillStyle = `rgba(${Math.min(255, shade + warm)}, ${shade}, ${Math.max(
        175,
        shade - warm
      )}, 0.16)`;

      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) {
            continue;
          }
          ctx.beginPath();
          ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    for (let i = 0; i < 700; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 2 + rand() * 7;
      const dark = rand() < 0.55;
      ctx.fillStyle = dark ? 'rgba(65, 58, 52, 0.14)' : 'rgba(255, 248, 232, 0.14)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = makeCanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getBiomeFloorTexture(
    biome: BiomeType,
    deckId?: DeckThemeId
  ): THREE.Texture {
    if (
      deckId &&
      (biome === 'whispering_forest' ||
        biome === 'mossy_cavern' ||
        biome === 'ruined_market' ||
        biome === 'sunken_courtyard')
    ) {
      return this.getDeckBiomePbrSet(deckId, biome).diffuse;
    }

    const key = `floor_${biome}_${deckId ?? 'default'}`;
    if (this.cache.has(key)) return this.cache.get(key)!;

    const doc = getBrowserGlobals().document;
    if (!doc) {
      const playable: PlayableBiome =
        biome === 'whispering_forest' ||
        biome === 'mossy_cavern' ||
        biome === 'ruined_market' ||
        biome === 'sunken_courtyard'
          ? biome
          : 'sunken_courtyard';
      const set = this.getDeckBiomePbrSet(deckId ?? 'emerald_weald', playable);
      this.cache.set(key, set.diffuse);
      return set.diffuse;
    }

    const size = TEXTURE_RESOLUTION;
    const palette = BIOME_PALETTES[biome] || BIOME_PALETTES.fountain;
    const canvas = doc.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = palette.base;
    ctx.fillRect(0, 0, size, size);

    let seed = biome.length * 9137 + 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 960; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 16 + rand() * 58;
      ctx.fillStyle = palette.strokes[i % palette.strokes.length];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (biome === 'fountain' || biome === 'ruined_market' || biome === 'sunken_courtyard') {
      ctx.strokeStyle = palette.detailLines;
      ctx.lineWidth = 3;
      const cells = 4;
      const step = size / cells;
      for (let gx = 0; gx < cells; gx++) {
        for (let gy = 0; gy < cells; gy++) {
          const jitter = (rand() - 0.5) * 10;
          ctx.strokeRect(gx * step + 8 + jitter, gy * step + 8, step - 16, step - 16);
        }
      }
    }

    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = palette.speckles[i % palette.speckles.length];
      ctx.beginPath();
      ctx.arc(rand() * size, rand() * size, 3 + rand() * 8, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = makeCanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getMossyMasonryTexture(): THREE.Texture {
    const key = 'mossy_masonry';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const doc = getBrowserGlobals().document;
    if (!doc) {
      return this.getDeckBiomePbrSet('emerald_weald', 'sunken_courtyard').diffuse;
    }

    const canvas = doc.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#312c28';
    ctx.fillRect(0, 0, 512, 512);

    const rows = 4;
    const rowH = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * 64;
      for (let c = -1; c < 4; c++) {
        const x = c * 128 + offset;
        ctx.fillStyle = (r + c) % 2 === 0 ? '#463e36' : '#3a332d';
        ctx.fillRect(x + 4, y + 4, 120, rowH - 8);
        ctx.strokeStyle = '#1b1714';
        ctx.lineWidth = 4;
        ctx.strokeRect(x, y, 128, rowH);
      }
    }

    for (let i = 0; i < 180; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(62, 96, 54, 0.24)' : 'rgba(138, 108, 72, 0.16)';
      ctx.beginPath();
      ctx.arc(Math.random() * 512, Math.random() * 512, 10 + Math.random() * 28, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = makeCanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getFountainWaterTexture(): THREE.Texture {
    const key = 'fountain_water';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const doc = getBrowserGlobals().document;
    if (!doc) {
      const data = new Uint8Array(new ArrayBuffer(64 * 64 * 4));
      for (let i = 0; i < 64 * 64; i++) {
        data[i * 4] = 45;
        data[i * 4 + 1] = 139;
        data[i * 4 + 2] = 152;
        data[i * 4 + 3] = 255;
      }
      const tex = makeDataTex(data, 64, true);
      this.cache.set(key, tex);
      return tex;
    }

    const canvas = doc.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
    grad.addColorStop(0, '#72e6e4');
    grad.addColorStop(0.5, '#2d8b98');
    grad.addColorStop(1, '#164252');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    for (let r = 22; r < 120; r += 22) {
      ctx.strokeStyle = 'rgba(210, 245, 250, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const tex = makeCanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Soft cloud/wisp radial puff texture used by the volumetric hovering mist billboards.
   */
  public static getMistPuffTexture(): THREE.Texture {
    const key = 'mist_puff';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const doc = getBrowserGlobals().document;
    if (!doc) {
      const size = 64;
      const data = new Uint8Array(new ArrayBuffer(size * size * 4));
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = (x + 0.5) / size - 0.5;
          const dy = (y + 0.5) / size - 0.5;
          const d = Math.hypot(dx, dy) * 2;
          const a = Math.max(0, 1 - d);
          const o = (y * size + x) * 4;
          data[o] = 186;
          data[o + 1] = 198;
          data[o + 2] = 224;
          data[o + 3] = clampByte(a * a * 180);
        }
      }
      const tex = makeDataTex(data, size, true);
      this.cache.set(key, tex);
      return tex;
    }

    const canvas = doc.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.clearRect(0, 0, 256, 256);

    const drawLobe = (cx: number, cy: number, r: number, alpha: number) => {
      const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
      grad.addColorStop(0, `rgba(186, 198, 224, ${alpha})`);
      grad.addColorStop(0.45, `rgba(116, 128, 158, ${alpha * 0.55})`);
      grad.addColorStop(1, 'rgba(20, 18, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };

    drawLobe(128, 128, 112, 0.55);
    drawLobe(96, 116, 76, 0.42);
    drawLobe(160, 134, 72, 0.4);
    drawLobe(126, 94, 68, 0.35);

    const tex = makeCanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }
}
