import * as THREE from 'three';
import { BiomeType } from '../../../shared/protocol';

interface BiomePalette {
  base: string;
  strokes: string[];
  bevel: string;
  mortar: string;
}

const BIOME_PALETTES: Record<BiomeType, BiomePalette> = {
  fountain: {
    base: '#3b332a',
    strokes: [
      'rgba(78, 66, 52, 0.22)',
      'rgba(46, 40, 35, 0.24)',
      'rgba(105, 84, 59, 0.16)',
      'rgba(45, 58, 43, 0.14)',
    ],
    bevel: 'rgba(176, 146, 104, 0.24)',
    mortar: 'rgba(18, 14, 12, 0.78)',
  },
  whispering_forest: {
    base: '#283623',
    strokes: [
      'rgba(48, 74, 38, 0.28)',
      'rgba(74, 58, 39, 0.22)',
      'rgba(32, 49, 27, 0.25)',
      'rgba(96, 118, 62, 0.14)',
    ],
    bevel: 'rgba(130, 162, 96, 0.20)',
    mortar: 'rgba(15, 22, 12, 0.72)',
  },
  mossy_cavern: {
    base: '#252a33',
    strokes: [
      'rgba(52, 60, 74, 0.25)',
      'rgba(38, 68, 56, 0.20)',
      'rgba(24, 28, 36, 0.28)',
      'rgba(72, 92, 108, 0.15)',
    ],
    bevel: 'rgba(120, 145, 168, 0.22)',
    mortar: 'rgba(12, 14, 18, 0.82)',
  },
  ruined_market: {
    base: '#473626',
    strokes: [
      'rgba(102, 74, 48, 0.24)',
      'rgba(128, 56, 42, 0.15)',
      'rgba(62, 48, 36, 0.26)',
      'rgba(148, 114, 72, 0.16)',
    ],
    bevel: 'rgba(198, 158, 106, 0.25)',
    mortar: 'rgba(22, 16, 11, 0.78)',
  },
  sunken_courtyard: {
    base: '#2a3836',
    strokes: [
      'rgba(56, 84, 78, 0.24)',
      'rgba(92, 78, 54, 0.18)',
      'rgba(34, 52, 50, 0.26)',
      'rgba(116, 148, 134, 0.14)',
    ],
    bevel: 'rgba(142, 182, 168, 0.24)',
    mortar: 'rgba(14, 20, 19, 0.80)',
  },
};

export class PainterlyTextures {
  private static cache: Map<string, THREE.CanvasTexture> = new Map();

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

    // Painterly oil brushwork
    for (let i = 0; i < 620; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 10 + Math.random() * 34;
      ctx.fillStyle = palette.strokes[i % palette.strokes.length];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const cells = 4;
    const step = 512 / cells;
    for (let gx = 0; gx < cells; gx++) {
      for (let gy = 0; gy < cells; gy++) {
        const x0 = gx * step;
        const y0 = gy * step;

        ctx.strokeStyle = palette.bevel;
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 4, y0 + 4, step - 8, step - 8);

        ctx.strokeStyle = palette.mortar;
        ctx.lineWidth = 4;
        ctx.strokeRect(x0, y0, step, step);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  public static getFlagstoneGridTexture(): THREE.CanvasTexture {
    return this.getBiomeFloorTexture('fountain');
  }

  public static getMossyMasonryTexture(): THREE.CanvasTexture {
    const key = 'mossy_masonry';
    if (this.cache.has(key)) return this.cache.get(key)!;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#2d2926';
    ctx.fillRect(0, 0, 256, 256);

    const rows = 4;
    const rowH = 256 / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * 32;
      for (let c = -1; c < 4; c++) {
        const x = c * 64 + offset;
        ctx.fillStyle = (r + c) % 2 === 0 ? '#3f3831' : '#352f29';
        ctx.fillRect(x + 2, y + 2, 60, rowH - 4);

        ctx.strokeStyle = '#181412';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, 64, rowH);
      }
    }

    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(54, 82, 48, 0.22)' : 'rgba(130, 102, 68, 0.14)';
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
    grad.addColorStop(0, '#68d8d6');
    grad.addColorStop(0.5, '#2b838f');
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
}
