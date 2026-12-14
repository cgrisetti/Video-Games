import * as THREE from 'three';

// ============================================================================
// BALGORATH, THE CINDER-SCOURGE — BOSS VFX & CUSTOM GLSL SHADER MODULE
// - Molten Fissure glowing magma-crack ground decals
// - Cinder-Lash animated flame-whip arc & feathered lash telegraph
// - Superheated Nova expanding heat-distortion shockwave + ember eruption
// Zero flat solid circles; full `.dispose()` for all geometries/materials/textures.
// ============================================================================

export interface TransientBalgorathVfx {
  readonly root: THREE.Group;
  update(dt: number): boolean;
  dispose(): void;
  isDisposed(): boolean;
}

function createVfxGlowTexture(stops: Array<[number, string]>): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ----------------------------------------------------------------------------
// 1. MOLTEN FISSURE — GLOWING MAGMA-CRACK GROUND DECAL SHADER
// ----------------------------------------------------------------------------

export interface MoltenFissureMaterialOptions {
  stripMode?: boolean;
  crustColor?: number;
  lavaColor?: number;
  hotCoreColor?: number;
}

/**
 * Custom GLSL magma-crack ground decal shader for Molten Fissure.
 * Renders branching glowing tectonic fissures carved into scorched obsidian crust
 * with feathered edges (never a flat solid circle or rectangle).
 */
export function createMoltenFissureGroundMaterial(
  opts: MoltenFissureMaterialOptions = {}
): THREE.ShaderMaterial {
  const isStrip = Boolean(opts.stripMode);
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 1.0 },
      uHeat: { value: 1.0 },
      uOpacity: { value: 0.94 },
      uCrustColor: { value: new THREE.Color(opts.crustColor ?? 0x1c0b09) },
      uLavaColor: { value: new THREE.Color(opts.lavaColor ?? 0xf97316) },
      uHotCoreColor: { value: new THREE.Color(opts.hotCoreColor ?? 0xfef08a) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform float uHeat;
      uniform float uOpacity;
      uniform vec3 uCrustColor;
      uniform vec3 uLavaColor;
      uniform vec3 uHotCoreColor;
      varying vec2 vUv;

      float magmaCrackPattern(vec2 p, float t) {
        vec2 warp = p + 0.14 * vec2(
          sin(p.y * 5.6 + t * 0.9),
          cos(p.x * 5.2 - t * 0.8)
        );
        float c1 = 1.0 - abs(sin(warp.x * 6.8 + warp.y * 4.3));
        float c2 = 1.0 - abs(sin(warp.x * 4.1 - warp.y * 7.5 + 1.2));
        float branch = max(pow(clamp(c1, 0.0, 1.0), 7.5), pow(clamp(c2, 0.0, 1.0), 8.5));
        float mainVein = 1.0 - smoothstep(0.02, 0.17, abs(warp.x * 0.72 + sin(warp.y * 5.0) * 0.12));
        return clamp(branch * 0.85 + mainVein * 0.72, 0.0, 1.0);
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        ${
          isStrip
            ? `
        float edgeDist = max(abs(p.x), abs(p.y));
        if (edgeDist > 1.0) discard;
        float feather = (1.0 - smoothstep(0.68, 1.0, abs(p.x))) * (1.0 - smoothstep(0.84, 1.0, abs(p.y)));
        vec2 crackCoord = vec2(p.x * 1.4, p.y * 3.2);
        `
            : `
        float r = length(p);
        if (r > 1.0) discard;
        float feather = 1.0 - smoothstep(0.72, 1.0, r);
        vec2 crackCoord = p * 2.0;
        `
        }

        float cracks = magmaCrackPattern(crackCoord, uTime);
        float flowPulse = 0.78 + 0.22 * sin(uTime * 4.6 - length(crackCoord) * 4.2);
        float heatMask = clamp(cracks * flowPulse * uHeat, 0.0, 1.2);

        // Jagged fiery perimeter embers
        float angle = atan(p.y, p.x);
        float rimGlow = ${
          isStrip
            ? 'smoothstep(0.55, 0.82, abs(p.x)) * feather'
            : 'smoothstep(0.62, 0.88, r) * feather * (0.68 + 0.32 * sin(angle * 14.0 - uTime * 3.2))'
        };

        vec3 col = mix(uCrustColor, uLavaColor, clamp(heatMask * 0.85 + rimGlow * 0.5, 0.0, 1.0));
        col = mix(col, uHotCoreColor, clamp(pow(heatMask, 2.2) * 0.95, 0.0, 1.0));

        float scorchBase = 0.38 * feather;
        float alpha = clamp((scorchBase + heatMask * 0.78 + rimGlow * 0.35) * uOpacity * clamp(uProgress, 0.0, 1.0), 0.0, 0.96);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (1.0 + heatMask * 0.45), alpha);
      }
    `,
  });
}

/**
 * Animated Molten Fissure ground magma-crack decal + rising ember vent.
 */
export class MoltenFissureFX implements TransientBalgorathVfx {
  public readonly root: THREE.Group;
  private readonly duration: number;
  private elapsed = 0;
  private disposed = false;

  private readonly decalGeo: THREE.PlaneGeometry;
  private readonly decalMat: THREE.ShaderMaterial;
  private readonly decalMesh: THREE.Mesh;

  private readonly emberGeo: THREE.BufferGeometry;
  private readonly emberMat: THREE.PointsMaterial;
  private readonly emberPoints: THREE.Points;
  private readonly emberPositions: Float32Array;
  private readonly emberPosAttr: THREE.BufferAttribute;
  private readonly emberTex: THREE.Texture | null;
  private readonly emberCount = 24;
  private readonly length: number;
  private readonly width: number;

  constructor(x: number, z: number, angle = 0, radius = 2.2, length = 9.0, duration = 6.0) {
    this.duration = Math.max(0.5, duration);
    this.length = Math.max(2.0, length);
    this.width = Math.max(1.8, radius * 2.0);

    this.root = new THREE.Group();
    this.root.name = 'BalgorathMoltenFissureFX';
    this.root.position.set(x, 0.04, z);
    this.root.rotation.y = angle;

    this.decalGeo = new THREE.PlaneGeometry(this.width, this.length, 1, 1);
    this.decalMat = createMoltenFissureGroundMaterial({ stripMode: true });
    this.decalMesh = new THREE.Mesh(this.decalGeo, this.decalMat);
    this.decalMesh.rotation.x = -Math.PI / 2;
    this.decalMesh.renderOrder = 3;
    this.root.add(this.decalMesh);

    this.emberPositions = new Float32Array(this.emberCount * 3);
    for (let i = 0; i < this.emberCount; i++) {
      const t = i / this.emberCount;
      this.emberPositions[i * 3] = Math.sin(i * 2.7) * (this.width * 0.25);
      this.emberPositions[i * 3 + 1] = (t % 1) * 1.4;
      this.emberPositions[i * 3 + 2] = (t - 0.5) * this.length * 0.85;
    }
    this.emberPosAttr = new THREE.BufferAttribute(this.emberPositions, 3);
    this.emberPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberGeo = new THREE.BufferGeometry();
    this.emberGeo.setAttribute('position', this.emberPosAttr);

    this.emberTex = createVfxGlowTexture([
      [0, 'rgba(254, 240, 138, 1.0)'],
      [0.4, 'rgba(249, 115, 22, 0.85)'],
      [1, 'rgba(220, 38, 38, 0.0)'],
    ]);
    this.emberMat = new THREE.PointsMaterial({
      color: 0xfb923c,
      map: this.emberTex,
      size: this.emberTex ? 0.38 : 0.16,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberPoints = new THREE.Points(this.emberGeo, this.emberMat);
    this.emberPoints.frustumCulled = false;
    this.root.add(this.emberPoints);
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public update(dt: number): boolean {
    if (this.disposed) return false;
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;

    const lifeRatio = Math.min(1, this.elapsed / this.duration);
    const fadeOut = lifeRatio > 0.8 ? 1 - (lifeRatio - 0.8) / 0.2 : 1.0;
    const eruptIn = Math.min(1, this.elapsed / 0.22);

    this.decalMat.uniforms.uTime.value = this.elapsed;
    this.decalMat.uniforms.uProgress.value = eruptIn * fadeOut;
    this.decalMat.uniforms.uHeat.value = 0.9 + 0.25 * Math.sin(this.elapsed * 5.0);

    for (let i = 0; i < this.emberCount; i++) {
      const cycle = ((i / this.emberCount) + this.elapsed * (0.45 + (i % 3) * 0.14)) % 1;
      const idx = i * 3;
      this.emberPositions[idx] = Math.sin(i * 2.7 + this.elapsed * 2.1) * (this.width * 0.28);
      this.emberPositions[idx + 1] = 0.08 + cycle * 1.65;
      this.emberPositions[idx + 2] = ((i / this.emberCount) - 0.5) * this.length * 0.86;
    }
    this.emberPosAttr.needsUpdate = true;
    this.emberMat.opacity = 0.82 * eruptIn * fadeOut;

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.decalGeo.dispose();
    this.decalMat.dispose();
    this.emberGeo.dispose();
    this.emberMat.dispose();
    this.emberTex?.dispose();
  }
}

// ----------------------------------------------------------------------------
// 2. CINDER-LASH — ANIMATED FLAME-WHIP ARC SHADER & 3D WHIP RIBBON
// ----------------------------------------------------------------------------

/**
 * Custom GLSL animated flame-whip shader along ribbon UVs (`vUv.x` = 0 hilt -> 1 tip,
 * `vUv.y` = 0..1 across whip width).
 */
export function createCinderLashWhipMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uCrackIntensity: { value: 1.0 },
      uCoreColor: { value: new THREE.Color(0xfef08a) },
      uFlameColor: { value: new THREE.Color(0xf97316) },
      uEdgeColor: { value: new THREE.Color(0xdc2626) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform float uCrackIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uFlameColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        // Lash extends from 0 -> activeTip along vUv.x
        float extend = smoothstep(0.0, 0.42, uProgress);
        float tipClip = 1.0 - smoothstep(max(0.05, extend - 0.14), extend + 0.02, vUv.x);
        if (tipClip < 0.01) discard;

        float across = abs(vUv.y - 0.5) * 2.0;
        float flameWave = sin(vUv.x * 22.0 - uTime * 19.0) * 0.14 + sin(vUv.x * 37.0 - uTime * 27.0) * 0.08;
        float ribbonProfile = 1.0 - smoothstep(0.18, 0.96, across + abs(flameWave) * 0.45);
        float coreSpine = 1.0 - smoothstep(0.0, 0.28, across);

        // Traveling incandescent whip-crack surge toward tip
        float surgePos = clamp(uProgress * 1.15, 0.0, 1.1);
        float tipFlare = exp(-abs(vUv.x - surgePos) * 10.0) * uCrackIntensity;

        float fadeOut = 1.0 - smoothstep(0.68, 1.0, uProgress);
        float alpha = clamp((ribbonProfile * 0.78 + coreSpine * 0.55 + tipFlare * 0.5) * tipClip * fadeOut, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 col = mix(uEdgeColor, uFlameColor, ribbonProfile);
        col = mix(col, uCoreColor, clamp(coreSpine * 0.85 + tipFlare * 0.9, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.25 + tipFlare * 0.85), alpha);
      }
    `,
  });
}

/**
 * Custom GLSL ground telegraph material for Cinder-Lash Pull line/arc with feathered
 * borders and forward-lashing flame chevrons (zero flat solid rectangles).
 */
export function createCinderLashTelegraphMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uColor: { value: new THREE.Color(0xf97316) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float sideFade = 1.0 - smoothstep(0.74, 1.0, xDist);
        float sideEdge = smoothstep(0.62, 0.86, xDist) * sideFade;
        float endFade = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));

        float chev = fract(vUv.y * 4.5 - uTime * 3.1 - xDist * 0.35);
        float chevron = smoothstep(0.62, 0.82, chev) * (1.0 - smoothstep(0.82, 0.96, chev)) * (1.0 - xDist * 0.5);
        float fillTrack = smoothstep(0.0, 0.06, uProgress - vUv.y + 0.06);

        float alpha = clamp((0.14 + chevron * 0.52 + sideEdge * 0.58) * sideFade * endFade * (0.45 + 0.55 * fillTrack), 0.0, 0.92);
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, vec3(1.0, 0.94, 0.62), clamp(chevron * 0.65 + sideEdge * 0.5, 0.0, 0.85));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

const WHIP_SEGMENTS = 24;

/**
 * 3D animated flame-whip arc arcing dynamically from Balgorath's `rightWhipSocket`
 * toward a target point with zero per-frame allocations.
 */
export class CinderLashFX implements TransientBalgorathVfx {
  public readonly root: THREE.Group;
  private readonly duration: number;
  private elapsed = 0;
  private disposed = false;

  private readonly whipGeo: THREE.BufferGeometry;
  private readonly whipMat: THREE.ShaderMaterial;
  private readonly whipMesh: THREE.Mesh;
  private readonly whipPositions: Float32Array;
  private readonly whipPosAttr: THREE.BufferAttribute;

  private readonly telegraphGeo: THREE.PlaneGeometry;
  private readonly telegraphMat: THREE.ShaderMaterial;
  private readonly telegraphMesh: THREE.Mesh;

  private readonly origin = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _side = new THREE.Vector3();
  private readonly _point = new THREE.Vector3();

  constructor(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    duration = 0.72,
    width = 0.55
  ) {
    this.duration = Math.max(0.25, duration);
    this.origin.copy(origin);
    this.target.copy(target);

    this.root = new THREE.Group();
    this.root.name = 'BalgorathCinderLashFX';

    // 1. Dynamic 3D Whip Ribbon Geometry (WHIP_SEGMENTS + 1 pairs of vertices)
    const vertCount = (WHIP_SEGMENTS + 1) * 2;
    this.whipPositions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i <= WHIP_SEGMENTS; i++) {
      const u = i / WHIP_SEGMENTS;
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < WHIP_SEGMENTS) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    this.whipPosAttr = new THREE.BufferAttribute(this.whipPositions, 3);
    this.whipPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.whipGeo = new THREE.BufferGeometry();
    this.whipGeo.setAttribute('position', this.whipPosAttr);
    this.whipGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.whipGeo.setIndex(indices);

    this.whipMat = createCinderLashWhipMaterial();
    this.whipMesh = new THREE.Mesh(this.whipGeo, this.whipMat);
    this.whipMesh.frustumCulled = false;
    this.whipMesh.renderOrder = 5;
    this.root.add(this.whipMesh);

    // 2. Feathered Ground Lash Trail Telegraph
    const dist = Math.max(1.5, origin.distanceTo(target));
    this.telegraphGeo = new THREE.PlaneGeometry(width * 2.2, dist);
    this.telegraphMat = createCinderLashTelegraphMaterial();
    this.telegraphMesh = new THREE.Mesh(this.telegraphGeo, this.telegraphMat);
    this.telegraphMesh.rotation.x = -Math.PI / 2;
    this.telegraphMesh.position.set(
      (origin.x + target.x) * 0.5,
      0.05,
      (origin.z + target.z) * 0.5
    );
    this.telegraphMesh.rotation.order = 'YXZ';
    this.telegraphMesh.rotation.y = Math.atan2(target.x - origin.x, target.z - origin.z);
    this.root.add(this.telegraphMesh);

    this.rebuildRibbonVertices(0.28);
  }

  private rebuildRibbonVertices(ribbonHalfWidth: number): void {
    this._dir.subVectors(this.target, this.origin);
    const len = Math.max(0.01, this._dir.length());
    this._dir.divideScalar(len);
    this._side.set(-this._dir.z, 0, this._dir.x);
    if (this._side.lengthSq() < 1e-5) {
      this._side.set(1, 0, 0);
    } else {
      this._side.normalize();
    }

    const waveAmp = Math.min(1.4, len * 0.12);
    const archHeight = Math.min(2.2, 0.65 + len * 0.08);
    const progress = Math.min(1, this.elapsed / this.duration);

    for (let i = 0; i <= WHIP_SEGMENTS; i++) {
      const t = i / WHIP_SEGMENTS;
      this._point.lerpVectors(this.origin, this.target, t);

      const lashWave =
        Math.sin(t * Math.PI * 3.0 - this.elapsed * 24.0) *
        waveAmp *
        Math.sin(t * Math.PI) *
        (1.0 - progress * 0.35);
      const archY = Math.sin(t * Math.PI) * archHeight * (1.0 - progress * 0.4);
      const w = ribbonHalfWidth * (1.0 - t * 0.55);

      const cx = this._point.x + this._side.x * lashWave;
      const cy = this._point.y + archY;
      const cz = this._point.z + this._side.z * lashWave;

      const idx0 = i * 6;
      this.whipPositions[idx0] = cx - this._side.x * w;
      this.whipPositions[idx0 + 1] = cy + w * 0.35;
      this.whipPositions[idx0 + 2] = cz - this._side.z * w;

      this.whipPositions[idx0 + 3] = cx + this._side.x * w;
      this.whipPositions[idx0 + 4] = cy - w * 0.35;
      this.whipPositions[idx0 + 5] = cz + this._side.z * w;
    }
    this.whipPosAttr.needsUpdate = true;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public update(dt: number, liveOrigin?: THREE.Vector3): boolean {
    if (this.disposed) return false;
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;
    if (liveOrigin) {
      this.origin.copy(liveOrigin);
    }

    const progress = Math.min(1, this.elapsed / this.duration);
    this.whipMat.uniforms.uTime.value = this.elapsed;
    this.whipMat.uniforms.uProgress.value = progress;
    this.whipMat.uniforms.uCrackIntensity.value =
      progress > 0.35 && progress < 0.72 ? 1.45 : 0.85;

    this.telegraphMat.uniforms.uTime.value = this.elapsed;
    this.telegraphMat.uniforms.uProgress.value = progress;

    this.rebuildRibbonVertices(0.32);
    return this.elapsed < this.duration;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.whipGeo.dispose();
    this.whipMat.dispose();
    this.telegraphGeo.dispose();
    this.telegraphMat.dispose();
  }
}

// ----------------------------------------------------------------------------
// 3. SUPERHEATED NOVA — EXPANDING HEAT-DISTORTION SHOCKWAVE SHADER
// ----------------------------------------------------------------------------

/**
 * Custom GLSL expanding heat-distortion shockwave ground shader for Superheated Nova.
 * Features refractive heat-shimmer ripples, jagged solar-flare wave front, and trailing
 * ember waves scaled by `uNovaStacks` (zero flat solid circles).
 */
export function createSuperheatedNovaShockwaveMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uNovaStacks: { value: 0.0 },
      uCoreColor: { value: new THREE.Color(0xfef08a) },
      uFlameColor: { value: new THREE.Color(0xf97316) },
      uOuterColor: { value: new THREE.Color(0xdc2626) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform float uNovaStacks;
      uniform vec3 uCoreColor;
      uniform vec3 uFlameColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float dist = length(p);
        if (dist > 1.0) discard;

        float angle = atan(p.y, p.x);

        // Heat-distortion shimmer ripples warping the radial wave front
        float heatWarp = sin(dist * 34.0 - uTime * 16.0 + sin(angle * 7.0) * 1.4) * 0.025;
        float d = clamp(dist + heatWarp, 0.0, 1.0);

        float eased = 1.0 - pow(1.0 - clamp(uProgress, 0.0, 1.0), 2.5);
        float waveFront = clamp(eased * 1.04, 0.0, 1.0);
        float ringWidth = 0.22 * (1.0 - uProgress * 0.42);

        float primaryRing = smoothstep(waveFront - ringWidth, waveFront - ringWidth * 0.25, d)
                          * (1.0 - smoothstep(waveFront - 0.025, waveFront + 0.04, d));

        // Secondary heat-distortion echo ring
        float echoFront = clamp(eased * 0.72, 0.0, 1.0);
        float echoRing = smoothstep(echoFront - 0.09, echoFront - 0.02, d)
                       * (1.0 - smoothstep(echoFront, echoFront + 0.035, d)) * 0.68;

        // Jagged solar flare corona rays radiating behind shockwave
        float flareRays = pow(0.5 + 0.5 * cos(angle * 12.0 + sin(d * 10.0 - uTime * 8.0)), 6.0)
                        * smoothstep(0.08, 0.24, d)
                        * (1.0 - smoothstep(waveFront - 0.03, waveFront + 0.02, d));

        float shimmerNoise = 0.78 + 0.22 * sin(angle * 19.0 - uTime * 14.0 + d * 18.0);
        float stackBoost = 1.0 + min(1.5, uNovaStacks * 0.22);
        float fadeOut = 1.0 - smoothstep(0.54, 1.0, uProgress);

        float intensity = (primaryRing * shimmerNoise + echoRing + flareRays * 0.55) * fadeOut * stackBoost;
        if (intensity < 0.01) discard;

        vec3 col = mix(uOuterColor, uFlameColor, clamp(primaryRing * 0.8 + flareRays * 0.5, 0.0, 1.0));
        col = mix(col, uCoreColor, clamp(primaryRing * 0.85 + echoRing * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.15 + min(0.8, uNovaStacks * 0.14)), clamp(intensity * 0.92, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Custom GLSL Fresnel expanding heat-distortion dome shell for Superheated Nova.
 */
export function createSuperheatedNovaDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uInnerColor: { value: new THREE.Color(0xf97316) },
      uRimColor: { value: new THREE.Color(0xfef08a) },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uInnerColor;
      uniform vec3 uRimColor;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.1);
        float ripple = 0.72 + 0.28 * sin(vLocalPos.y * 14.0 - uTime * 18.0 + vLocalPos.x * 8.0);
        float fade = 1.0 - smoothstep(0.35, 1.0, uProgress);
        float alpha = clamp(fresnel * ripple * fade * 0.75, 0.0, 0.85);
        if (alpha < 0.01) discard;
        vec3 col = mix(uInnerColor, uRimColor, fresnel);
        gl_FragColor = vec4(col * 1.3, alpha);
      }
    `,
  });
}

/**
 * Full Superheated Nova expanding heat-distortion shockwave, refractive heat dome,
 * and radial ash/ember burst with full `.dispose()`.
 */
export class SuperheatedNovaFX implements TransientBalgorathVfx {
  public readonly root: THREE.Group;
  private readonly duration = 0.92;
  private elapsed = 0;
  private disposed = false;

  private readonly shockGeo: THREE.PlaneGeometry;
  private readonly shockMat: THREE.ShaderMaterial;
  private readonly shockMesh: THREE.Mesh;

  private readonly domeGeo: THREE.SphereGeometry;
  private readonly domeMat: THREE.ShaderMaterial;
  private readonly domeMesh: THREE.Mesh;

  private readonly emberGeo: THREE.BufferGeometry;
  private readonly emberMat: THREE.PointsMaterial;
  private readonly emberPoints: THREE.Points;
  private readonly emberPositions: Float32Array;
  private readonly emberPosAttr: THREE.BufferAttribute;
  private readonly emberAngles: Float32Array;
  private readonly emberSpeeds: Float32Array;
  private readonly emberTex: THREE.Texture | null;
  private readonly emberCount = 40;
  private readonly radius: number;

  constructor(x: number, z: number, radius = 11.0, novaStacks = 0) {
    this.radius = Math.max(2.0, radius);
    this.root = new THREE.Group();
    this.root.name = 'BalgorathSuperheatedNovaFX';
    this.root.position.set(x, 0.08, z);

    // 1. Custom GLSL expanding heat-distortion ground shockwave
    this.shockGeo = new THREE.PlaneGeometry(this.radius * 2.15, this.radius * 2.15);
    this.shockMat = createSuperheatedNovaShockwaveMaterial();
    this.shockMat.uniforms.uNovaStacks.value = Math.max(0, novaStacks);
    this.shockMesh = new THREE.Mesh(this.shockGeo, this.shockMat);
    this.shockMesh.rotation.x = -Math.PI / 2;
    this.shockMesh.renderOrder = 4;
    this.root.add(this.shockMesh);

    // 2. Expanding Fresnel heat-distortion hemisphere dome
    this.domeGeo = new THREE.SphereGeometry(1.0, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    this.domeMat = createSuperheatedNovaDomeMaterial();
    this.domeMesh = new THREE.Mesh(this.domeGeo, this.domeMat);
    this.domeMesh.renderOrder = 5;
    this.root.add(this.domeMesh);

    // 3. Radial ember eruption particles
    this.emberPositions = new Float32Array(this.emberCount * 3);
    this.emberAngles = new Float32Array(this.emberCount);
    this.emberSpeeds = new Float32Array(this.emberCount);
    for (let i = 0; i < this.emberCount; i++) {
      const a = (i / this.emberCount) * Math.PI * 2 + (i % 3) * 0.07;
      this.emberAngles[i] = a;
      this.emberSpeeds[i] = this.radius * (0.9 + (i % 5) * 0.14);
      this.emberPositions[i * 3] = Math.cos(a) * 0.5;
      this.emberPositions[i * 3 + 1] = 0.4 + (i % 4) * 0.25;
      this.emberPositions[i * 3 + 2] = Math.sin(a) * 0.5;
    }
    this.emberPosAttr = new THREE.BufferAttribute(this.emberPositions, 3);
    this.emberPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberGeo = new THREE.BufferGeometry();
    this.emberGeo.setAttribute('position', this.emberPosAttr);

    this.emberTex = createVfxGlowTexture([
      [0, 'rgba(254, 240, 138, 1.0)'],
      [0.35, 'rgba(249, 115, 22, 0.9)'],
      [1, 'rgba(220, 38, 38, 0.0)'],
    ]);
    this.emberMat = new THREE.PointsMaterial({
      color: 0xfb923c,
      map: this.emberTex,
      size: this.emberTex ? 0.52 : 0.2,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberPoints = new THREE.Points(this.emberGeo, this.emberMat);
    this.emberPoints.frustumCulled = false;
    this.root.add(this.emberPoints);
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public update(dt: number): boolean {
    if (this.disposed) return false;
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;

    const progress = Math.min(1, this.elapsed / this.duration);
    const eased = 1 - Math.pow(1 - progress, 2.3);

    this.shockMat.uniforms.uTime.value = this.elapsed;
    this.shockMat.uniforms.uProgress.value = progress;

    this.domeMat.uniforms.uTime.value = this.elapsed;
    this.domeMat.uniforms.uProgress.value = progress;
    const domeScale = 0.6 + eased * this.radius * 0.92;
    this.domeMesh.scale.set(domeScale, domeScale * 0.48, domeScale);

    for (let i = 0; i < this.emberCount; i++) {
      const r = 0.5 + eased * this.emberSpeeds[i];
      const a = this.emberAngles[i] + progress * 0.35;
      const idx = i * 3;
      this.emberPositions[idx] = Math.cos(a) * r;
      this.emberPositions[idx + 1] = 0.35 + Math.sin(progress * Math.PI) * 2.1 + (i % 4) * 0.22;
      this.emberPositions[idx + 2] = Math.sin(a) * r;
    }
    this.emberPosAttr.needsUpdate = true;
    this.emberMat.opacity = (1 - progress) * 0.92;

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.shockGeo.dispose();
    this.shockMat.dispose();
    this.domeGeo.dispose();
    this.domeMat.dispose();
    this.emberGeo.dispose();
    this.emberMat.dispose();
    this.emberTex?.dispose();
  }
}
