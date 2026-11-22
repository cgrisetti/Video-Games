import * as THREE from 'three';
import { BiomeType } from '../../../shared/protocol';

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
};

export class PainterlyTextures {
  private static cache: Map<string, THREE.CanvasTexture> = new Map();

  /**
   * Generates a seamless organic painterly noise texture (no rigid border seams!)
   * meant to blend smoothly with vertex colors across 48x48 tiles.
   */
  public static getOrganicGroundDetailTexture(): THREE.CanvasTexture {
    const key = 'organic_ground_detail';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#e8e4dc';
    ctx.fillRect(0, 0, 512, 512);

    // Seamless wrapped painterly strokes (draw wrapped across 512 edges)
    let seed = 42019;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 900; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 8 + rand() * 34;
      const shade = 200 + Math.floor(rand() * 55);
      const warm = Math.floor((rand() - 0.5) * 18);
      ctx.fillStyle = `rgba(${Math.min(255, shade + warm)}, ${shade}, ${Math.max(
        175,
        shade - warm
      )}, 0.16)`;

      for (const ox of [-512, 0, 512]) {
        for (const oy of [-512, 0, 512]) {
          if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) {
            continue;
          }
          ctx.beginPath();
          ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Subtle organic pebbles & moss flecks
    for (let i = 0; i < 420; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 1.5 + rand() * 4.5;
      const dark = rand() < 0.55;
      ctx.fillStyle = dark ? 'rgba(65, 58, 52, 0.14)' : 'rgba(255, 248, 232, 0.14)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getBiomeFloorTexture(biome: BiomeType): THREE.CanvasTexture {
    const key = `floor_${biome}`;
    if (this.cache.has(key)) return this.cache.get(key)!;

    const palette = BIOME_PALETTES[biome] || BIOME_PALETTES.fountain;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = palette.base;
    ctx.fillRect(0, 0, 512, 512);

    let seed = biome.length * 9137 + 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 640; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 10 + rand() * 34;
      ctx.fillStyle = palette.strokes[i % palette.strokes.length];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Organic flagstone hints only for masonry biomes (soft, weathered, never boxy tabletop grids)
    if (biome === 'fountain' || biome === 'ruined_market' || biome === 'sunken_courtyard') {
      ctx.strokeStyle = palette.detailLines;
      ctx.lineWidth = 2;
      const cells = 4;
      const step = 512 / cells;
      for (let gx = 0; gx < cells; gx++) {
        for (let gy = 0; gy < cells; gy++) {
          const jitter = (rand() - 0.5) * 6;
          ctx.strokeRect(gx * step + 5 + jitter, gy * step + 5, step - 10, step - 10);
        }
      }
    }

    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = palette.speckles[i % palette.speckles.length];
      ctx.beginPath();
      ctx.arc(rand() * 512, rand() * 512, 2 + rand() * 5, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getMossyMasonryTexture(): THREE.CanvasTexture {
    const key = 'mossy_masonry';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#312c28';
    ctx.fillRect(0, 0, 256, 256);

    const rows = 4;
    const rowH = 256 / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * 32;
      for (let c = -1; c < 4; c++) {
        const x = c * 64 + offset;
        ctx.fillStyle = (r + c) % 2 === 0 ? '#463e36' : '#3a332d';
        ctx.fillRect(x + 2, y + 2, 60, rowH - 4);
        ctx.strokeStyle = '#1b1714';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, 64, rowH);
      }
    }

    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(62, 96, 54, 0.24)' : 'rgba(138, 108, 72, 0.16)';
      ctx.beginPath();
      ctx.arc(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 16, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getFountainWaterTexture(): THREE.CanvasTexture {
    const key = 'fountain_water';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const canvas = document.createElement('canvas');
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

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Soft cloud/wisp radial puff texture used by the volumetric hovering mist billboards.
   */
  public static getMistPuffTexture(): THREE.CanvasTexture {
    const key = 'mist_puff';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const canvas = document.createElement('canvas');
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

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }
}
