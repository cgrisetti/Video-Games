import * as THREE from 'three';
import {
  FOW_CELL_SIZE,
  FOW_GRID_SIZE,
  FOW_TOTAL_CELLS,
  FOW_WORLD_HALF,
  FOW_WORLD_SPAN,
  decodeFowMask,
  fowCellIndex,
  worldToFowCell,
} from '../../../shared/fow';
import { CardinalDir, OpenExitSlot, TILE_WORLD_SIZE, TileData } from '../../../shared/protocol';
import {
  type FowShaderUniforms,
  clearGlobalFowTextureIfMatch,
  setGlobalFowTexture,
} from '../art/GroundSurfaces';
import { PainterlyTextures } from '../art/PainterlyTextures';

// 112x112 world FoW grid with 4x4 unit cells spanning [-224, +224) = 448x448 world units.
// Each 64x64 tile covers 16x16 FoW cells (TILE_WORLD_SIZE / FOW_CELL_SIZE = 16).
const CELLS_PER_TILE = Math.round(TILE_WORLD_SIZE / FOW_CELL_SIZE); // 16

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
  uniform float uPlacementDim;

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

    // Organic curl offset on the mask lookup so mist edge billows like living clouds, never a square grid.
    vec2 uvNoise = vec2(n1 - 0.5, n2 - 0.5) * (0.015 + uLayerHeight * 0.003);
    vec2 maskUv = (vWorldPos.xz + vec2(uWorldHalf)) / uWorldSpan;
    vec4 maskSample = texture2D(uMaskTex, clamp(maskUv + uvNoise, 0.002, 0.998));

    // 3-state FoW texture packing: R = explored, G = active vision, B = corrupt/collapse
    float explored = maskSample.r;
    float vision = maskSample.g;
    float corrupt = maskSample.b;

    // R == 0 (unexplored): dense dark shadow + billowing mist
    float unexploredFactor = 1.0 - smoothstep(0.08, 0.78, explored + (wisp - 0.48) * 0.28);
    // Frontier tendrils between unexplored void and explored shroud
    float frontierBand = smoothstep(0.06, 0.42, explored) * (1.0 - smoothstep(0.55, 0.95, explored));

    // R == 1 && G == 0 (explored shroud): subtle drifting ambient wisp letting dimmed terrain memory show through
    float shroudMask = smoothstep(0.25, 0.85, explored) * (1.0 - smoothstep(0.14, 0.90, vision + (wisp - 0.5) * 0.24));
    float shroudAlpha = shroudMask * (0.08 + wisp * 0.14) * (1.0 - uLayerHeight * 0.18);

    // G == 1 (active vision): crystal clear (alpha -> 0 unless corrupted)
    float alpha = clamp((unexploredFactor * uBaseOpacity + frontierBand * wisp * 0.28 + shroudAlpha) * uPlacementDim, 0.0, 0.96);

    // Mix deep shadow core with silvery moonlight mist crests
    vec3 col = mix(uShadowColor, uMistColor, smoothstep(0.30, 0.82, wisp + frontierBand * 0.22 + shroudMask * 0.18));

    // Blend vivid Abyssal/Collapse tint from B channel
    if (corrupt > 0.02) {
      float pulse = 0.78 + 0.22 * sin(uTime * 3.1 + wisp * 4.0);
      float abyssAlpha = corrupt * (0.42 + wisp * 0.36) * (1.0 - uLayerHeight * 0.1) * uPlacementDim;
      col = mix(col, uAbyssColor * (0.95 + wisp * 0.6) * pulse, clamp(corrupt * 0.9, 0.0, 1.0));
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
  private readonly currentExplored: Float32Array;
  private readonly targetExplored: Float32Array;
  private readonly currentVision: Float32Array;
  private readonly targetVision: Float32Array;
  private readonly currentCorrupt: Float32Array;
  private readonly targetCorrupt: Float32Array;
  private readonly decodedFowBuffer: Uint8Array;
  private readonly fowUniforms: FowShaderUniforms;

  private readonly abyssFloorGeo: THREE.PlaneGeometry;
  private readonly abyssFloorMat: THREE.MeshBasicMaterial;
  private readonly planeGeo: THREE.PlaneGeometry;
  private readonly puffGeo: THREE.PlaneGeometry;
  private readonly puffMat: THREE.MeshBasicMaterial;
  private readonly layerMaterials: THREE.ShaderMaterial[] = [];
  private readonly wispMesh: THREE.InstancedMesh;
  private wispAnchors: WispAnchor[] = [];
  private lastTopologySig = '';
  private lastFowRevision = -1;
  private lastFowMask = '';
  private hasServerFowMask = false;
  private needsTextureUpload = true;
  private placementDimCurrent = 1.0;
  private placementDimTarget = 1.0;
  private placementModeActive = false;
  private lastOpenExitsSig = '';
  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.root = new THREE.Group();

    this.texBytes = new Uint8Array(new ArrayBuffer(FOW_TOTAL_CELLS * 4));
    this.currentExplored = new Float32Array(FOW_TOTAL_CELLS);
    this.targetExplored = new Float32Array(FOW_TOTAL_CELLS);
    this.currentVision = new Float32Array(FOW_TOTAL_CELLS);
    this.targetVision = new Float32Array(FOW_TOTAL_CELLS);
    this.currentCorrupt = new Float32Array(FOW_TOTAL_CELLS);
    this.targetCorrupt = new Float32Array(FOW_TOTAL_CELLS);
    this.decodedFowBuffer = new Uint8Array(FOW_TOTAL_CELLS);

    this.maskTex = new THREE.DataTexture(
      this.texBytes,
      FOW_GRID_SIZE,
      FOW_GRID_SIZE,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.maskTex.magFilter = THREE.LinearFilter;
    this.maskTex.minFilter = THREE.LinearFilter;
    this.maskTex.wrapS = THREE.ClampToEdgeWrapping;
    this.maskTex.wrapT = THREE.ClampToEdgeWrapping;
    this.maskTex.needsUpdate = true;

    this.fowUniforms = {
      uFowTex: { value: this.maskTex },
      uFowWorldHalf: { value: FOW_WORLD_HALF },
      uFowWorldSpan: { value: FOW_WORLD_SPAN },
    };
    setGlobalFowTexture(this.maskTex, FOW_WORLD_HALF, FOW_WORLD_SPAN);

    // Continuous twilight under-floor beneath the entire 448x448 FoW world
    this.abyssFloorGeo = new THREE.PlaneGeometry(FOW_WORLD_SPAN, FOW_WORLD_SPAN);
    this.abyssFloorMat = new THREE.MeshBasicMaterial({ color: 0x090710 });
    const abyssFloor = new THREE.Mesh(this.abyssFloorGeo, this.abyssFloorMat);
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

    this.planeGeo = new THREE.PlaneGeometry(FOW_WORLD_SPAN, FOW_WORLD_SPAN);
    this.planeGeo.rotateX(-Math.PI / 2);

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
          uWorldHalf: { value: FOW_WORLD_HALF },
          uWorldSpan: { value: FOW_WORLD_SPAN },
          uShadowColor: { value: cfg.shadow },
          uMistColor: { value: cfg.mist },
          uAbyssColor: { value: cfg.abyss },
          uBaseOpacity: { value: cfg.opacity },
          uPlacementDim: { value: 1.0 },
        },
      });
      this.layerMaterials.push(mat);

      const mesh = new THREE.Mesh(this.planeGeo, mat);
      mesh.position.y = cfg.y;
      mesh.renderOrder = 20 + idx;
      this.root.add(mesh);
    });

    // Single-draw-call InstancedMesh of elevated volumetric mist puffs along frontier border squares
    const puffTex = PainterlyTextures.getMistPuffTexture();
    this.puffGeo = new THREE.PlaneGeometry(14, 10);
    this.puffMat = new THREE.MeshBasicMaterial({
      map: puffTex,
      color: 0x627094,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.wispMesh = new THREE.InstancedMesh(this.puffGeo, this.puffMat, MAX_WISPS);
    this.wispMesh.count = 0;
    this.wispMesh.frustumCulled = false;
    this.wispMesh.renderOrder = 24;
    this.root.add(this.wispMesh);
  }

  public getFowShaderUniforms(): FowShaderUniforms {
    return this.fowUniforms;
  }

  public isWorldPointVisible(x: number, z: number): boolean {
    const { cx, cz } = worldToFowCell(x, z);
    const idx = fowCellIndex(cx, cz);
    if (this.hasServerFowMask) {
      return this.targetVision[idx] >= 0.5;
    }
    return this.targetVision[idx] > 0.2;
  }

  public isWorldPointExplored(x: number, z: number): boolean {
    const { cx, cz } = worldToFowCell(x, z);
    const idx = fowCellIndex(cx, cz);
    return this.targetExplored[idx] >= 0.5;
  }

  public setDeckAtmosphere(cfg: {
    abyssFloor: number;
    wispColor: number;
    layers: ReadonlyArray<{ shadow: number; mist: number; abyss: number }>;
  }): void {
    this.abyssFloorMat.color.setHex(cfg.abyssFloor);
    this.puffMat.color.setHex(cfg.wispColor);
    for (let i = 0; i < this.layerMaterials.length && i < cfg.layers.length; i++) {
      const mat = this.layerMaterials[i];
      const layer = cfg.layers[i];
      (mat.uniforms.uShadowColor.value as THREE.Color).setHex(layer.shadow);
      (mat.uniforms.uMistColor.value as THREE.Color).setHex(layer.mist);
      (mat.uniforms.uAbyssColor.value as THREE.Color).setHex(layer.abyss);
    }
  }

  public dispose(): void {
    clearGlobalFowTextureIfMatch(this.maskTex);
    this.maskTex.dispose();
    this.abyssFloorGeo.dispose();
    this.abyssFloorMat.dispose();
    this.planeGeo.dispose();
    for (const mat of this.layerMaterials) mat.dispose();
    this.puffGeo.dispose();
    this.puffMat.dispose();
    this.wispMesh.dispose();
  }

  public setPlacementMode(active: boolean, openExits: OpenExitSlot[]): void {
    this.placementModeActive = active;
    this.placementDimTarget = active ? 0.36 : 1.0;
    const exitsSig = active
      ? openExits.map((s) => `${s.gridX},${s.gridZ}`).sort().join('|')
      : '';
    if (exitsSig !== this.lastOpenExitsSig) {
      this.lastOpenExitsSig = exitsSig;
      this.lastTopologySig = ''; // Re-evaluate fallback reveal mask with/without open slots
    }
  }

  /**
   * Decodes server-authoritative RLE 3-state FoW mask (`0=unexplored, 1=explored, 2=visible`)
   * into pre-allocated target buffers with zero per-frame allocations.
   * When `fowMask` is absent (pre-Stage 3 or replays), falls back gracefully to tile-based reveal.
   */
  public applyFowMask(fowMask?: string, fowRevision?: number, snapImmediately = false): void {
    if (!fowMask) {
      if (this.hasServerFowMask) {
        this.hasServerFowMask = false;
        this.lastFowRevision = -1;
        this.lastFowMask = '';
        this.lastTopologySig = '';
      }
      return;
    }

    if (fowRevision !== undefined && this.hasServerFowMask && fowRevision === this.lastFowRevision) {
      return;
    }
    if (fowRevision === undefined && this.hasServerFowMask && fowMask === this.lastFowMask) {
      return;
    }

    try {
      decodeFowMask(fowMask, this.decodedFowBuffer);
    } catch (err) {
      console.warn('[MistFogSystem] Invalid fowMask; falling back to tile-based reveal', err);
      this.hasServerFowMask = false;
      this.lastFowRevision = -1;
      this.lastFowMask = '';
      this.lastTopologySig = '';
      return;
    }

    for (let i = 0; i < FOW_TOTAL_CELLS; i++) {
      const state = this.decodedFowBuffer[i];
      this.targetExplored[i] = state >= 1 ? 1.0 : 0.0;
      this.targetVision[i] = state === 2 ? 1.0 : 0.0;
    }

    this.hasServerFowMask = true;
    this.lastFowRevision = fowRevision ?? -1;
    this.lastFowMask = fowRevision !== undefined ? '' : fowMask;

    if (snapImmediately) {
      this.currentExplored.set(this.targetExplored);
      this.currentVision.set(this.targetVision);
    }
    this.needsTextureUpload = true;
  }

  public syncTiles(
    tiles: TileData[],
    snapImmediately = false,
    openExits: OpenExitSlot[] = []
  ): void {
    const sig =
      tiles
        .map((t) => `${t.gridX},${t.gridZ},${t.corrupted ? 1 : 0}`)
        .sort()
        .join('|') +
      '|' +
      (this.placementModeActive ? this.lastOpenExitsSig : '') +
      '|' +
      (this.hasServerFowMask ? '1' : '0');
    if (sig === this.lastTopologySig) return;
    this.lastTopologySig = sig;

    this.targetCorrupt.fill(0);
    if (!this.hasServerFowMask) {
      this.targetExplored.fill(0);
      this.targetVision.fill(0);
    }

    const tileMap = new Map<string, TileData>();
    for (const t of tiles) {
      tileMap.set(`${t.gridX},${t.gridZ}`, t);
    }

    const newWisps: WispAnchor[] = [];

    for (const tile of tiles) {
      const gx = tile.gridX;
      const gz = tile.gridZ;

      const hasN = tileMap.has(`${gx},${gz - 1}`);
      const hasS = tileMap.has(`${gx},${gz + 1}`);
      const hasW = tileMap.has(`${gx - 1},${gz}`);
      const hasE = tileMap.has(`${gx + 1},${gz}`);

      // Tile bounds in 112x112 FoW cell coordinates (16x16 cells per 64x64 tile)
      const baseCx = Math.floor((gx * TILE_WORLD_SIZE - TILE_WORLD_SIZE * 0.5 + FOW_WORLD_HALF) / FOW_CELL_SIZE);
      const baseCz = Math.floor((gz * TILE_WORLD_SIZE - TILE_WORLD_SIZE * 0.5 + FOW_WORLD_HALF) / FOW_CELL_SIZE);

      for (let sx = 0; sx < CELLS_PER_TILE; sx++) {
        const px = baseCx + sx;
        if (px < 0 || px >= FOW_GRID_SIZE) continue;
        for (let sz = 0; sz < CELLS_PER_TILE; sz++) {
          const pz = baseCz + sz;
          if (pz < 0 || pz >= FOW_GRID_SIZE) continue;
          const idx = pz * FOW_GRID_SIZE + px;

          this.targetCorrupt[idx] = tile.corrupted ? 1.0 : 0.0;

          if (!this.hasServerFowMask) {
            let unrevealedSides = 0;
            if (sz < 2 && !hasN) unrevealedSides++;
            if (sz >= CELLS_PER_TILE - 2 && !hasS) unrevealedSides++;
            if (sx < 2 && !hasW) unrevealedSides++;
            if (sx >= CELLS_PER_TILE - 2 && !hasE) unrevealedSides++;

            let revealVal = 1.0;
            if (unrevealedSides === 1) revealVal = 0.56;
            else if (unrevealedSides >= 2) revealVal = 0.26;

            this.targetExplored[idx] = Math.max(this.targetExplored[idx], revealVal);
            this.targetVision[idx] = Math.max(this.targetVision[idx], revealVal);
          }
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
            phase: gx * 1.7 + gz * 2.3 + i * 1.1,
            speed: 0.45 + (i % 3) * 0.18,
          });
        }
      }
    }

    this.wispAnchors = newWisps;

    // Fallback placement softening when server fowMask is absent
    if (!this.hasServerFowMask && this.placementModeActive && openExits.length > 0) {
      for (const slot of openExits) {
        const baseCx = Math.floor(
          (slot.gridX * TILE_WORLD_SIZE - TILE_WORLD_SIZE * 0.5 + FOW_WORLD_HALF) / FOW_CELL_SIZE
        );
        const baseCz = Math.floor(
          (slot.gridZ * TILE_WORLD_SIZE - TILE_WORLD_SIZE * 0.5 + FOW_WORLD_HALF) / FOW_CELL_SIZE
        );
        for (let sx = 0; sx < CELLS_PER_TILE; sx++) {
          const px = baseCx + sx;
          if (px < 0 || px >= FOW_GRID_SIZE) continue;
          for (let sz = 0; sz < CELLS_PER_TILE; sz++) {
            const pz = baseCz + sz;
            if (pz < 0 || pz >= FOW_GRID_SIZE) continue;
            const idx = pz * FOW_GRID_SIZE + px;
            this.targetExplored[idx] = Math.max(this.targetExplored[idx], 0.72);
            this.targetVision[idx] = Math.max(this.targetVision[idx], 0.72);
          }
        }
      }
    }

    if (snapImmediately) {
      this.currentCorrupt.set(this.targetCorrupt);
      if (!this.hasServerFowMask) {
        this.currentExplored.set(this.targetExplored);
        this.currentVision.set(this.targetVision);
      }
    }
    this.needsTextureUpload = true;
  }

  public update(elapsed: number, dt: number, camera: THREE.Camera): void {
    this.placementDimCurrent +=
      (this.placementDimTarget - this.placementDimCurrent) * Math.min(1, dt * 6.0);
    for (const mat of this.layerMaterials) {
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uPlacementDim.value = this.placementDimCurrent;
    }

    // Smoothly animate explored, active vision, and corrupt channels with zero allocations
    let changed = this.needsTextureUpload;
    const exploredRate = Math.min(1, dt * 5.0);
    const visionRate = Math.min(1, dt * 8.0);
    const corruptRate = Math.min(1, dt * 2.4);

    for (let i = 0; i < FOW_TOTAL_CELLS; i++) {
      const de = this.targetExplored[i] - this.currentExplored[i];
      if (de > 0.004 || de < -0.004) {
        this.currentExplored[i] += de * exploredRate;
        changed = true;
      } else if (this.currentExplored[i] !== this.targetExplored[i]) {
        this.currentExplored[i] = this.targetExplored[i];
        changed = true;
      }

      const dv = this.targetVision[i] - this.currentVision[i];
      if (dv > 0.004 || dv < -0.004) {
        this.currentVision[i] += dv * visionRate;
        changed = true;
      } else if (this.currentVision[i] !== this.targetVision[i]) {
        this.currentVision[i] = this.targetVision[i];
        changed = true;
      }

      const dc = this.targetCorrupt[i] - this.currentCorrupt[i];
      if (dc > 0.004 || dc < -0.004) {
        this.currentCorrupt[i] += dc * corruptRate;
        changed = true;
      } else if (this.currentCorrupt[i] !== this.targetCorrupt[i]) {
        this.currentCorrupt[i] = this.targetCorrupt[i];
        changed = true;
      }
    }

    if (changed) {
      for (let i = 0; i < FOW_TOTAL_CELLS; i++) {
        const off = i * 4;
        const eVal = this.currentExplored[i];
        const vVal = this.currentVision[i];
        const cVal = this.currentCorrupt[i];
        this.texBytes[off] = Math.round((eVal <= 0 ? 0 : eVal >= 1 ? 1 : eVal) * 255);
        this.texBytes[off + 1] = Math.round((vVal <= 0 ? 0 : vVal >= 1 ? 1 : vVal) * 255);
        this.texBytes[off + 2] = Math.round((cVal <= 0 ? 0 : cVal >= 1 ? 1 : cVal) * 255);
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
