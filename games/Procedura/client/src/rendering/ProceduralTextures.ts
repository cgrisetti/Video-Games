import * as THREE from 'three';

export type ProceduralMaterialKind =
  | 'cobblestone'
  | 'mossy_earth'
  | 'crypt_stone'
  | 'timber';

export interface ProceduralTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeat: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight cached 256x256 procedural PBR texture generator (diffuse + bump + roughness)
 * giving the world a warm, painterly 1980s tabletop miniature diorama feel with zero external asset weight.
 */
export class ProceduralTextures {
  private static cache = new Map<ProceduralMaterialKind, ProceduralTextureSet>();

  public static getTextureSet(
    kind: ProceduralMaterialKind,
    repeat = 4
  ): ProceduralTextureSet {
    const existing = this.cache.get(kind);
    if (existing) return existing;

    const set = this.buildSet(kind, repeat);
    this.cache.set(kind, set);
    return set;
  }

  private static buildSet(
    kind: ProceduralMaterialKind,
    repeat: number
  ): ProceduralTextureSet {
    const size = 256;
    const [diffC, diff] = makeCanvas(size);
    const [bumpC, bump] = makeCanvas(size);
    const [roughC, rough] = makeCanvas(size);

    if (kind === 'cobblestone') {
      const rng = createPrng(104729);
      diff.fillStyle = '#4a4239';
      diff.fillRect(0, 0, size, size);
      bump.fillStyle = '#383838';
      bump.fillRect(0, 0, size, size);
      rough.fillStyle = '#dcdcdc';
      rough.fillRect(0, 0, size, size);

      const rows = 8;
      const rowH = size / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 4 + (r % 2);
        const colW = size / cols;
        const offsetX = (r % 2) * (colW * 0.45);
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offsetX + 2;
          const y = r * rowH + 2;
          const w = colW - 4;
          const h = rowH - 4;
          const tone = 104 + Math.floor(rng() * 34);
          const warm = Math.floor(rng() * 14);
          diff.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.6)}, ${tone - 8})`;
          diff.fillRect(x, y, w, h);

          // Highlight bevel
          diff.strokeStyle = 'rgba(235, 212, 174, 0.24)';
          diff.lineWidth = 1.5;
          diff.strokeRect(x + 1, y + 1, w - 2, h - 2);

          // Raised stone height in bump map
          const bVal = 165 + Math.floor(rng() * 65);
          bump.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
          bump.fillRect(x + 1, y + 1, w - 2, h - 2);

          // Slightly smoother stone tops, rougher mortar
          const rVal = 165 + Math.floor(rng() * 45);
          rough.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
          rough.fillRect(x + 1, y + 1, w - 2, h - 2);
        }
      }
      // Subtle mossy speckles in mortar
      for (let i = 0; i < 180; i++) {
        const px = rng() * size;
        const py = rng() * size;
        diff.fillStyle = rng() < 0.4 ? 'rgba(72, 102, 54, 0.24)' : 'rgba(24, 19, 15, 0.22)';
        diff.fillRect(px, py, 2 + rng() * 3, 2 + rng() * 3);
      }
    } else if (kind === 'mossy_earth') {
      const rng = createPrng(224737);
      diff.fillStyle = '#3f5332';
      diff.fillRect(0, 0, size, size);
      bump.fillStyle = '#787878';
      bump.fillRect(0, 0, size, size);
      rough.fillStyle = '#e0e0e0';
      rough.fillRect(0, 0, size, size);

      for (let i = 0; i < 240; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const rad = 5 + rng() * 16;
        const isSoil = rng() < 0.35;
        diff.fillStyle = isSoil
          ? `rgba(${84 + Math.floor(rng() * 24)}, ${66 + Math.floor(rng() * 18)}, ${46 + Math.floor(rng() * 12)}, 0.32)`
          : `rgba(${56 + Math.floor(rng() * 42)}, ${92 + Math.floor(rng() * 44)}, ${40 + Math.floor(rng() * 24)}, 0.34)`;
        diff.beginPath();
        diff.arc(x, y, rad, 0, Math.PI * 2);
        diff.fill();

        const bVal = isSoil ? 90 + Math.floor(rng() * 30) : 145 + Math.floor(rng() * 75);
        bump.fillStyle = `rgba(${bVal},${bVal},${bVal},0.35)`;
        bump.beginPath();
        bump.arc(x, y, rad * 0.8, 0, Math.PI * 2);
        bump.fill();
      }
      // Fine grass blades & leaf flecks
      for (let i = 0; i < 320; i++) {
        const x = rng() * size;
        const y = rng() * size;
        diff.fillStyle = rng() < 0.5 ? 'rgba(138, 174, 84, 0.28)' : 'rgba(28, 42, 22, 0.28)';
        diff.fillRect(x, y, 2, 4 + rng() * 4);
      }
    } else if (kind === 'crypt_stone') {
      const rng = createPrng(350377);
      diff.fillStyle = '#373e4a';
      diff.fillRect(0, 0, size, size);
      bump.fillStyle = '#505050';
      bump.fillRect(0, 0, size, size);
      rough.fillStyle = '#d4d4d4';
      rough.fillRect(0, 0, size, size);

      // Large ashlar crypt slabs
      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          const x = c * cell + 2;
          const y = r * cell + 2;
          const w = cell - 4;
          const h = cell - 4;
          const base = 64 + Math.floor(rng() * 26);
          diff.fillStyle = `rgb(${base}, ${base + 8}, ${base + 18})`;
          diff.fillRect(x, y, w, h);

          const bVal = 155 + Math.floor(rng() * 55);
          bump.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
          bump.fillRect(x + 1, y + 1, w - 2, h - 2);

          const rVal = 175 + Math.floor(rng() * 45);
          rough.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
          rough.fillRect(x + 1, y + 1, w - 2, h - 2);
        }
      }
      // Sharp cracks across stone
      diff.strokeStyle = 'rgba(18, 22, 28, 0.55)';
      bump.strokeStyle = 'rgb(25, 25, 25)';
      diff.lineWidth = 1.4;
      bump.lineWidth = 2.0;
      for (let i = 0; i < 14; i++) {
        let cx = rng() * size;
        let cy = rng() * size;
        diff.beginPath();
        bump.beginPath();
        diff.moveTo(cx, cy);
        bump.moveTo(cx, cy);
        for (let s = 0; s < 4; s++) {
          cx += (rng() - 0.5) * 34;
          cy += (rng() - 0.5) * 34;
          diff.lineTo(cx, cy);
          bump.lineTo(cx, cy);
        }
        diff.stroke();
        bump.stroke();
      }
    } else {
      // weathered timber
      const rng = createPrng(479909);
      diff.fillStyle = '#5c3c22';
      diff.fillRect(0, 0, size, size);
      bump.fillStyle = '#606060';
      bump.fillRect(0, 0, size, size);
      rough.fillStyle = '#d8d8d8';
      rough.fillRect(0, 0, size, size);

      const planks = 6;
      const plankH = size / planks;
      for (let p = 0; p < planks; p++) {
        const y = p * plankH;
        const rCol = 88 + Math.floor(rng() * 28);
        const gCol = 58 + Math.floor(rng() * 20);
        const bCol = 32 + Math.floor(rng() * 14);
        diff.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
        diff.fillRect(0, y + 1, size, plankH - 2);

        // Wood grain streaks
        for (let g = 0; g < 18; g++) {
          const gy = y + 2 + rng() * (plankH - 4);
          diff.fillStyle = rng() < 0.5 ? 'rgba(36, 20, 10, 0.25)' : 'rgba(148, 104, 62, 0.18)';
          diff.fillRect(0, gy, size, 1.5);
          const bv = 120 + Math.floor(rng() * 90);
          bump.fillStyle = `rgb(${bv},${bv},${bv})`;
          bump.fillRect(0, gy, size, 1.5);
        }
        // Plank seam
        diff.fillStyle = 'rgba(20, 12, 6, 0.65)';
        diff.fillRect(0, y, size, 2);
        bump.fillStyle = 'rgb(28, 28, 28)';
        bump.fillRect(0, y, size, 2);
      }
    }

    return {
      map: configureTexture(diffC, repeat, true),
      bumpMap: configureTexture(bumpC, repeat, false),
      roughnessMap: configureTexture(roughC, repeat, false),
    };
  }
}
