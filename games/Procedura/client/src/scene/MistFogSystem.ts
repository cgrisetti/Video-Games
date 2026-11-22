import * as THREE from 'three';
import { CardinalDir, TILE_WORLD_SIZE, TileData } from '../../../shared/protocol';
import { PainterlyTextures } from '../art/PainterlyTextures';

const GRID_HALF_TILES = 7; // Covers gx, gz in [-7 .. +7] (15 x 15 tiles)
const GRID_TILES_SPAN = GRID_HALF_TILES * 2 + 1; // 15
const SUB_PER_TILE = 4; // 4x4 sub-squares per 48x48 tile -> 12x12 world units per sub-cell
const TEX_SIZE = GRID_TILES_SPAN * SUB_PER_TILE; // 60 x 60
const WORLD_SPAN = GRID_TILES_SPAN * TILE_WORLD_SIZE; // 720
const WORLD_HALF = WORLD_SPAN / 2; // 360

const MIST_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIST_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMaskTex;
  uniform float uTime;
  uniform float uLayerHeight;
  uniform float uWorldHalf;
  uniform float uWorldSpan;
  uniform vec3 uShadowColor;
  uniform vec3 uMistColor;
  uniform vec3 uAbyssColor;
  uniform float uBaseOpacity;

  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 4; i++) {
      v += amp * noise2D(p);
      p = p * 2.03 + vec2(13.7, 9.2);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 drift1 = vec2(uTime * (0.28 + uLayerHeight * 0.06), uTime * 0.16);
    vec2 drift2 = vec2(-uTime * 0.19, uTime * 0.24);

    float n1 = fbm(vWorldPos.xz * 0.042 + drift1 * 0.14);
    float n2 = fbm(vWorldPos.xz * 0.085 + drift2 * 0.18 + vec2(n1 * 1.4));
    float wisp = clamp(n1 * 0.58 + n2 * 0.52, 0.0, 1.0);

    // Organic curl offset on the mask lookup so mist edge billows like living clouds, never a square grid!
    vec2 uvNoise = vec2(n1 - 0.5, n2 - 0.5) * (0.015 + uLayerHeight * 0.003);
    vec2 maskUv = (vWorldPos.xz + vec2(uWorldHalf)) / uWorldSpan;
    vec4 maskSample = texture2D(uMaskTex, clamp(maskUv + uvNoise, 0.002, 0.998));

    float reveal = maskSample.r;
    float corrupt = maskSample.g;

    // Unrevealed areas (reveal ~ 0): deep shadow + billowing mist
    // Outer border squares of tiles (reveal ~ 0.45..0.75): hovering soft mist tendrils
    // Revealed interior & connected seams (reveal ~ 1.0): crystal clear
    float fogFactor = 1.0 - smoothstep(0.18, 0.94, reveal + (wisp - 0.48) * 0.34);

    // Outer border veil adds extra hovering mist wisps right along the frontier edge
    float frontierBand = smoothstep(0.08, 0.45, reveal) * (1.0 - smoothstep(0.55, 0.95, reveal));
    float alpha = clamp(fogFactor * uBaseOpacity + frontierBand * wisp * 0.34, 0.0, 0.96);

    // Mix deep shadow core with silvery moonlight mist crests
    vec3 col = mix(uShadowColor, uMistColor, smoothstep(0.32, 0.82, wisp + frontierBand * 0.25));

    // Blend violet-crimson Abyssal Extraction Fog onto corrupted outer tiles
    if (corrupt > 0.02) {
      float abyssAlpha = corrupt * (0.36 + wisp * 0.34) * (1.0 - uLayerHeight * 0.12);
      col = mix(col, uAbyssColor * (0.75 + wisp * 0.55), clamp(corrupt * 0.85, 0.0, 1.0));
      alpha = max(alpha, abyssAlpha);
    }

    if (alpha < 0.012) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

interface WispAnchor {
  x: number;
  y: number;
  z: number;
  scale: number;
  phase: number;
  speed: number;
}

const MAX_WISPS = 320;

export class MistFogSystem {
  public readonly root: THREE.Group;

  private readonly maskTex: THREE.DataTexture;
  private readonly texBytes: Uint8Array<ArrayBuffer>;
  private readonly currentReveal: Float32Array;
  private readonly targetReveal: Float32Array;
  private readonly currentCorrupt: Float32Array;
  private readonly targetCorrupt: Float32Array;

  private readonly layerMaterials: THREE.ShaderMaterial[] = [];
  private readonly wispMesh: THREE.InstancedMesh;
  private wispAnchors: WispAnchor[] = [];
  private lastTopologySig = '';
  private needsTextureUpload = true;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.root = new THREE.Group();

    const cellCount = TEX_SIZE * TEX_SIZE;
    this.texBytes = new Uint8Array(new ArrayBuffer(cellCount * 4));
    this.currentReveal = new Float32Array(cellCount);
    this.targetReveal = new Float32Array(cellCount);
    this.currentCorrupt = new Float32Array(cellCount);
    this.targetCorrupt = new Float32Array(cellCount);

    this.maskTex = new THREE.DataTexture(
      this.texBytes,
      TEX_SIZE,
      TEX_SIZE,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.maskTex.magFilter = THREE.LinearFilter;
    this.maskTex.minFilter = THREE.LinearFilter;
    this.maskTex.wrapS = THREE.ClampToEdgeWrapping;
    this.maskTex.wrapT = THREE.ClampToEdgeWrapping;
    this.maskTex.needsUpdate = true;

    // Continuous twilight under-floor beneath the entire world (replaces flat gray tabletop void!)
    const abyssFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SPAN, WORLD_SPAN),
      new THREE.MeshBasicMaterial({ color: 0x090710 })
    );
    abyssFloor.rotation.x = -Math.PI / 2;
    abyssFloor.position.y = -0.35;
    this.root.add(abyssFloor);

    // 3 Parallax Hovering Mist & Shadow Shader Layers
    const layers = [
      {
        y: 0.36,
        shadow: new THREE.Color(0x090712),
        mist: new THREE.Color(0x1f2438),
        abyss: new THREE.Color(0x7e22ce),
        opacity: 0.94,
      },
      {
        y: 1.85,
        shadow: new THREE.Color(0x110e1c),
        mist: new THREE.Color(0x36405c),
        abyss: new THREE.Color(0xa855f7),
        opacity: 0.68,
      },
      {
        y: 3.75,
        shadow: new THREE.Color(0x191628),
        mist: new THREE.Color(0x526082),
        abyss: new THREE.Color(0xc084fc),
        opacity: 0.42,
      },
    ];

    const planeGeo = new THREE.PlaneGeometry(WORLD_SPAN, WORLD_SPAN);
    planeGeo.rotateX(-Math.PI / 2);

    layers.forEach((cfg, idx) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: MIST_VERTEX_SHADER,
        fragmentShader: MIST_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMaskTex: { value: this.maskTex },
          uTime: { value: 0 },
          uLayerHeight: { value: idx },
          uWorldHalf: { value: WORLD_HALF },
          uWorldSpan: { value: WORLD_SPAN },
          uShadowColor: { value: cfg.shadow },
          uMistColor: { value: cfg.mist },
          uAbyssColor: { value: cfg.abyss },
          uBaseOpacity: { value: cfg.opacity },
        },
      });
      this.layerMaterials.push(mat);

      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.y = cfg.y;
      mesh.renderOrder = 20 + idx;
      this.root.add(mesh);
    });

    // Single-draw-call InstancedMesh of elevated volumetric mist puffs along frontier border squares
    const puffTex = PainterlyTextures.getMistPuffTexture();
    const puffGeo = new THREE.PlaneGeometry(14, 10);
    const puffMat = new THREE.MeshBasicMaterial({
      map: puffTex,
      color: 0x627094,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.wispMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_WISPS);
    this.wispMesh.count = 0;
    this.wispMesh.frustumCulled = false;
    this.wispMesh.renderOrder = 24;
    this.root.add(this.wispMesh);
  }

  public syncTiles(tiles: TileData[], snapImmediately = false): void {
    const sig = tiles
      .map((t) => `${t.gridX},${t.gridZ},${t.corrupted ? 1 : 0}`)
      .sort()
      .join('|');
    if (sig === this.lastTopologySig) return;
    this.lastTopologySig = sig;

    this.targetReveal.fill(0);
    this.targetCorrupt.fill(0);

    const tileMap = new Map<string, TileData>();
    for (const t of tiles) {
      tileMap.set(`${t.gridX},${t.gridZ}`, t);
    }

    const newWisps: WispAnchor[] = [];

    for (const tile of tiles) {
      const gx = tile.gridX;
      const gz = tile.gridZ;
      if (Math.abs(gx) > GRID_HALF_TILES || Math.abs(gz) > GRID_HALF_TILES) continue;

      const hasN = tileMap.has(`${gx},${gz - 1}`);
      const hasS = tileMap.has(`${gx},${gz + 1}`);
      const hasW = tileMap.has(`${gx - 1},${gz}`);
      const hasE = tileMap.has(`${gx + 1},${gz}`);

      const basePx = (gx + GRID_HALF_TILES) * SUB_PER_TILE;
      const basePz = (gz + GRID_HALF_TILES) * SUB_PER_TILE;

      for (let sx = 0; sx < SUB_PER_TILE; sx++) {
        for (let sz = 0; sz < SUB_PER_TILE; sz++) {
          const px = basePx + sx;
          const pz = basePz + sz;
          const idx = pz * TEX_SIZE + px;

          // Count how many exposed unrevealed sides touch this sub-cell
          let unrevealedSides = 0;
          if (sz === 0 && !hasN) unrevealedSides++;
          if (sz === SUB_PER_TILE - 1 && !hasS) unrevealedSides++;
          if (sx === 0 && !hasW) unrevealedSides++;
          if (sx === SUB_PER_TILE - 1 && !hasE) unrevealedSides++;

          // Interior & connected border sub-cells clear completely (1.0);
          // Outer exposed border squares keep soft hovering mist (0.52 / 0.28 at corners)
          let revealVal = 1.0;
          if (unrevealedSides === 1) revealVal = 0.56;
          else if (unrevealedSides >= 2) revealVal = 0.26;

          this.targetReveal[idx] = Math.max(this.targetReveal[idx], revealVal);
          this.targetCorrupt[idx] = tile.corrupted ? 1.0 : 0.0;
        }
      }

      // Spawn drifting volumetric mist billboards along each unrevealed edge of this tile
      const wxCenter = gx * TILE_WORLD_SIZE;
      const wzCenter = gz * TILE_WORLD_SIZE;
      const half = TILE_WORLD_SIZE / 2;
      const unrevealedEdges: { dir: CardinalDir; present: boolean }[] = [
        { dir: 'N', present: hasN },
        { dir: 'S', present: hasS },
        { dir: 'E', present: hasE },
        { dir: 'W', present: hasW },
      ];

      for (const edge of unrevealedEdges) {
        if (edge.present) continue;
        const puffsPerEdge = 5;
        for (let i = 0; i < puffsPerEdge; i++) {
          if (newWisps.length >= MAX_WISPS) break;
          const along = -half + 4 + (i / (puffsPerEdge - 1)) * (TILE_WORLD_SIZE - 8);
          let px = wxCenter;
          let pz = wzCenter;
          const overhang = 2.5 + ((i * 7 + gx * 3 + gz * 5) & 3) * 1.4;
          if (edge.dir === 'N') {
            px += along;
            pz += -half - overhang;
          } else if (edge.dir === 'S') {
            px += along;
            pz += half + overhang;
          } else if (edge.dir === 'E') {
            px += half + overhang;
            pz += along;
          } else {
            px += -half - overhang;
            pz += along;
          }
          newWisps.push({
            x: px,
            y: 2.2 + ((i * 13) % 5) * 0.48,
            z: pz,
            scale: 1.05 + ((i + Math.abs(gx + gz)) % 3) * 0.35,
            phase: (gx * 1.7 + gz * 2.3 + i * 1.1),
            speed: 0.45 + (i % 3) * 0.18,
          });
        }
      }
    }

    this.wispAnchors = newWisps;

    if (snapImmediately) {
      this.currentReveal.set(this.targetReveal);
      this.currentCorrupt.set(this.targetCorrupt);
    }
    this.needsTextureUpload = true;
  }

  public update(elapsed: number, dt: number, camera: THREE.Camera): void {
    for (const mat of this.layerMaterials) {
      mat.uniforms.uTime.value = elapsed;
    }

    // Smoothly animate mist parting whenever new tiles are revealed or corrupted
    let changed = this.needsTextureUpload;
    const rate = Math.min(1, dt * 2.4);
    for (let i = 0; i < this.currentReveal.length; i++) {
      const dr = this.targetReveal[i] - this.currentReveal[i];
      if (Math.abs(dr) > 0.004) {
        this.currentReveal[i] += dr * rate;
        changed = true;
      } else if (this.currentReveal[i] !== this.targetReveal[i]) {
        this.currentReveal[i] = this.targetReveal[i];
        changed = true;
      }

      const dc = this.targetCorrupt[i] - this.currentCorrupt[i];
      if (Math.abs(dc) > 0.004) {
        this.currentCorrupt[i] += dc * rate;
        changed = true;
      } else if (this.currentCorrupt[i] !== this.targetCorrupt[i]) {
        this.currentCorrupt[i] = this.targetCorrupt[i];
        changed = true;
      }
    }

    if (changed) {
      for (let i = 0; i < this.currentReveal.length; i++) {
        const off = i * 4;
        this.texBytes[off] = Math.round(Math.max(0, Math.min(1, this.currentReveal[i])) * 255);
        this.texBytes[off + 1] = Math.round(Math.max(0, Math.min(1, this.currentCorrupt[i])) * 255);
        this.texBytes[off + 2] = 0;
        this.texBytes[off + 3] = 255;
      }
      this.maskTex.needsUpdate = true;
      this.needsTextureUpload = false;
    }

    // Update volumetric mist billboards facing the angled isometric camera
    const count = this.wispAnchors.length;
    this.wispMesh.count = count;
    const camQuat = camera.quaternion;
    for (let i = 0; i < count; i++) {
      const w = this.wispAnchors[i];
      const bob = Math.sin(elapsed * w.speed + w.phase) * 0.65;
      const sway = Math.cos(elapsed * w.speed * 0.7 + w.phase) * 1.4;
      this.dummy.position.set(w.x + sway, w.y + bob, w.z + Math.sin(w.phase + elapsed * 0.3) * 1.1);
      this.dummy.quaternion.copy(camQuat);
      this.dummy.scale.setScalar(w.scale * (0.94 + Math.sin(elapsed * 0.8 + w.phase) * 0.1));
      this.dummy.updateMatrix();
      this.wispMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (count > 0) {
      this.wispMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
