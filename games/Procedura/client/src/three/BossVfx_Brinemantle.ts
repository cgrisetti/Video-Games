import * as THREE from 'three';

// ============================================================================
// EMPEROR BRINEMANTLE THE SODDEN — CUSTOM GLSL ABYSSAL & KELP VFX MODULE
// Zero flat solid circles: every ground ring, tidal surge, kelp tendril,
// scepter cleave wake, and briny mist burst uses custom GLSL shaders and
// tracks every created Geometry, Material, and Texture for full `.dispose()`.
// ============================================================================

export interface TransientBrinemantleVfx {
  readonly root: THREE.Group;
  update(dt: number): boolean;
  dispose(): void;
}

export interface BrinemantleTidalRingOptions {
  deepColor?: number;
  tealColor?: number;
  giltColor?: number;
  intensity?: number;
  opacity?: number;
}

export interface BrinemantleKelpMaterialOptions {
  baseColor?: number;
  glowColor?: number;
  giltColor?: number;
  opacity?: number;
}

function createOwnedRadialTexture(
  stops: Array<[number, string]>,
  ownedTextures: THREE.Texture[]
): THREE.Texture | null {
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
  ownedTextures.push(tex);
  return tex;
}

/**
 * Custom GLSL bioluminescent tidal ring & abyssal foam eddy ground shader.
 * Replaces flat circles with animated concentric tidal crests, kelp-like
 * perimeter undulations, and drowned-gilt flecks.
 */
export function createBrinemantleTidalRingMaterial(
  opts: BrinemantleTidalRingOptions = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uDeepColor: { value: new THREE.Color(opts.deepColor ?? 0x0f766e) },
      uTealColor: { value: new THREE.Color(opts.tealColor ?? 0x2dd4bf) },
      uGiltColor: { value: new THREE.Color(opts.giltColor ?? 0xfacc15) },
      uIntensity: { value: opts.intensity ?? 1.2 },
      uOpacity: { value: opts.opacity ?? 0.92 },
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
      uniform vec3 uDeepColor;
      uniform vec3 uTealColor;
      uniform vec3 uGiltColor;
      uniform float uIntensity;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float pClamped = clamp(uProgress, 0.0, 1.0);
        float eased = 1.0 - pow(1.0 - pClamped, 2.2);

        // Organic kelp-frond radial modulation so perimeter is never a flat solid circle
        float frondWave = 0.032 * sin(angle * 7.0 - uTime * 3.2)
                        + 0.018 * cos(angle * 13.0 + uTime * 4.5);
        float rMod = r + frondWave * smoothstep(0.3, 0.9, r);

        float outerFade = 1.0 - smoothstep(0.90, 1.0, rMod);
        float crestFront = mix(0.24, 0.92, eased);
        float ringBand = smoothstep(crestFront - 0.16, crestFront - 0.04, rMod)
                       * (1.0 - smoothstep(crestFront + 0.01, crestFront + 0.09, rMod));

        // Secondary trailing tidal swell
        float innerFront = clamp(crestFront * 0.66, 0.08, 0.85);
        float innerBand = smoothstep(innerFront - 0.11, innerFront - 0.02, rMod)
                        * (1.0 - smoothstep(innerFront + 0.01, innerFront + 0.07, rMod)) * 0.62;

        // Swirling abyssal current eddies & foam filaments
        float swirlA = sin(angle * 5.0 + r * 11.0 - uTime * 4.2);
        float swirlB = cos(angle * 8.0 - r * 9.0 + uTime * 3.1);
        float eddyMask = smoothstep(0.25, 0.92, swirlA * 0.58 + swirlB * 0.42)
                       * smoothstep(0.12, 0.35, r) * outerFade;

        // Bioluminescent gilt flecks twinkling along tidal crest
        float giltFlecks = pow(
          max(0.0, sin(angle * 17.0 + r * 21.0 - uTime * 5.4) * cos(angle * 11.0 - uTime * 3.7)),
          6.0
        ) * (ringBand + innerBand * 0.5);

        float mistBase = (0.10 + 0.14 * (1.0 - r)) * outerFade * (1.0 - smoothstep(0.55, 1.0, pClamped));
        float fadeOut = 1.0 - smoothstep(0.65, 1.0, pClamped);

        float alpha = clamp((mistBase + ringBand * 0.78 + innerBand * 0.48 + eddyMask * 0.28) * fadeOut * uOpacity, 0.0, 0.96);
        if (alpha < 0.01) discard;

        vec3 col = mix(uDeepColor, uTealColor, clamp(ringBand * 0.85 + eddyMask * 0.55, 0.0, 1.0));
        col = mix(col, vec3(0.84, 1.0, 0.97), clamp(ringBand * 0.45, 0.0, 0.6));
        col += uGiltColor * giltFlecks * 1.15;
        col *= uIntensity;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL 3D shader for writhing abyssal kelp tendrils:
 * wet mossy core, Fresnel bioluminescence, upward-travelling teal energy pulse,
 * and faint gilded barnacle highlights.
 */
export function createKelpTendrilSurgeMaterial(
  opts: BrinemantleKelpMaterialOptions = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(opts.baseColor ?? 0x0d3b36) },
      uGlowColor: { value: new THREE.Color(opts.glowColor ?? 0x2dd4bf) },
      uGiltColor: { value: new THREE.Color(opts.giltColor ?? 0xfacc15) },
      uOpacity: { value: opts.opacity ?? 0.92 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uProgress;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 pos = position;
        // Organic underwater sway proportional to height along tendril
        float heightFactor = clamp(pos.y * 0.55, 0.0, 1.5);
        pos.x += sin(uTime * 5.2 + pos.y * 3.4) * 0.09 * heightFactor;
        pos.z += cos(uTime * 4.4 + pos.y * 2.9) * 0.09 * heightFactor;
        vLocalPos = pos;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uBaseColor;
      uniform vec3 uGlowColor;
      uniform vec3 uGiltColor;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = abs(dot(N, V));
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.1);

        // Wet moss directional specular sheen
        vec3 L = normalize(vec3(0.35, 0.85, 0.42));
        vec3 H = normalize(L + V);
        float wetSpec = pow(max(dot(N, H), 0.0), 32.0) * 0.72;

        // Upward-travelling bioluminescent kelp vein pulse
        float vein = 0.5 + 0.5 * sin(vLocalPos.y * 7.5 - uTime * 6.4 + vUv.x * 12.566);
        float veinPulse = pow(vein, 3.0);

        // Tip highlight & barnacle gilt flecks
        float tipGrad = smoothstep(0.15, 0.95, vUv.y);
        float gilt = pow(max(0.0, sin(vLocalPos.y * 19.0 + vUv.x * 24.0)), 10.0) * 0.55;

        float fade = (1.0 - smoothstep(0.75, 1.0, clamp(uProgress, 0.0, 1.0))) * uOpacity;
        if (fade < 0.01) discard;

        vec3 col = mix(uBaseColor, uGlowColor, clamp(fresnel * 0.78 + veinPulse * 0.52 + tipGrad * 0.28, 0.0, 1.0));
        col += vec3(0.75, 1.0, 0.95) * wetSpec;
        col += uGiltColor * gilt;

        float alpha = clamp((0.68 + fresnel * 0.32) * fade, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL ground vortex shader for erupting kelp-tendril surge circles.
 */
export function createKelpGroundVortexMaterial(
  opts: BrinemantleTidalRingOptions = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uDeepColor: { value: new THREE.Color(opts.deepColor ?? 0x042f2e) },
      uTealColor: { value: new THREE.Color(opts.tealColor ?? 0x2dd4bf) },
      uGiltColor: { value: new THREE.Color(opts.giltColor ?? 0xfacc15) },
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
      uniform vec3 uDeepColor;
      uniform vec3 uTealColor;
      uniform vec3 uGiltColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float outerFade = 1.0 - smoothstep(0.84, 1.0, r);

        // 6-armed spiraling kelp tendril silhouettes radiating from dark abyssal core
        float spiral = sin(angle * 6.0 - r * 10.0 + uTime * 3.6);
        float tendrils = smoothstep(0.18, 0.88, spiral) * smoothstep(0.08, 0.25, r) * outerFade;

        // Pulsing abyssal perimeter rim
        float rim = smoothstep(0.74, 0.88, r) * outerFade * (0.72 + 0.28 * sin(angle * 10.0 - uTime * 4.5));
        float coreDark = (1.0 - smoothstep(0.0, 0.52, r)) * 0.72;

        float lifeFade = smoothstep(0.0, 0.12, uProgress) * (1.0 - smoothstep(0.75, 1.0, uProgress));
        float alpha = clamp((coreDark + tendrils * 0.65 + rim * 0.8) * lifeFade, 0.0, 0.92);
        if (alpha < 0.01) discard;

        vec3 col = mix(uDeepColor, uTealColor, clamp(tendrils * 0.75 + rim * 0.85, 0.0, 1.0));
        col += uGiltColor * rim * tendrils * 0.45;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL sweeping scepter cleave wake shader (arc ribbon with sea-foam streaks).
 */
export function createScepterTidalArcMaterial(
  opts: BrinemantleTidalRingOptions = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uDeepColor: { value: new THREE.Color(opts.deepColor ?? 0x0f766e) },
      uTealColor: { value: new THREE.Color(opts.tealColor ?? 0x5eead4) },
      uGiltColor: { value: new THREE.Color(opts.giltColor ?? 0xfacc15) },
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
      uniform vec3 uDeepColor;
      uniform vec3 uTealColor;
      uniform vec3 uGiltColor;
      varying vec2 vUv;

      void main() {
        // vUv.x = arc sweep [0..1], vUv.y = radial thickness [0..1]
        float arcMask = sin(vUv.x * 3.14159265);
        float radialEdge = smoothstep(0.1, 0.82, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float foam = 0.6 + 0.4 * sin(vUv.x * 26.0 - uTime * 14.0 + vUv.y * 8.0);
        float giltEdge = smoothstep(0.76, 0.92, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));

        float fade = (1.0 - smoothstep(0.45, 1.0, clamp(uProgress, 0.0, 1.0)));
        float alpha = clamp(arcMask * radialEdge * foam * fade * 0.92, 0.0, 0.95);
        if (alpha < 0.01) discard;

        vec3 col = mix(uDeepColor, uTealColor, clamp(vUv.y * 0.8 + foam * 0.3, 0.0, 1.0));
        col += uGiltColor * giltEdge * 0.75;
        gl_FragColor = vec4(col * 1.25, alpha);
      }
    `,
  });
}

// ============================================================================
// TRANSIENT BRINEMANTLE VFX INSTANCES (WITH FULL .dispose())
// ============================================================================

/**
 * Bioluminescent Tidal Ring FX (`Tidal Edict` / `Gilded Tithe` ground pulse + spray).
 */
export class BrinemantleTidalRingFX implements TransientBrinemantleVfx {
  public readonly root: THREE.Group;
  private readonly duration: number;
  private elapsed = 0;

  private readonly ringGeo: THREE.BufferGeometry;
  private readonly ringMat: THREE.ShaderMaterial;
  private readonly ringMesh: THREE.Mesh;

  private readonly mistGeo: THREE.BufferGeometry;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistPoints: THREE.Points;
  private readonly mistPositions: Float32Array;
  private readonly mistAngles: Float32Array;
  private readonly mistSpeeds: Float32Array;
  private readonly ownedTextures: THREE.Texture[] = [];

  constructor(x: number, z: number, radius = 4.0, duration = 0.95) {
    this.duration = Math.max(0.2, duration);
    this.root = new THREE.Group();
    this.root.name = 'BrinemantleTidalRingFX';
    this.root.position.set(x, 0.08, z);

    this.ringGeo = new THREE.PlaneGeometry(radius * 2.2, radius * 2.2);
    this.ringMat = createBrinemantleTidalRingMaterial();
    this.ringMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.root.add(this.ringMesh);

    const sprayCount = 28;
    this.mistPositions = new Float32Array(sprayCount * 3);
    this.mistAngles = new Float32Array(sprayCount);
    this.mistSpeeds = new Float32Array(sprayCount);
    for (let i = 0; i < sprayCount; i++) {
      const a = (i / sprayCount) * Math.PI * 2 + (i % 3) * 0.13;
      this.mistAngles[i] = a;
      this.mistSpeeds[i] = radius * (0.65 + (i % 5) * 0.11);
      this.mistPositions[i * 3] = Math.cos(a) * 0.35;
      this.mistPositions[i * 3 + 1] = 0.12 + (i % 4) * 0.08;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * 0.35;
    }

    this.mistGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistGeo.setAttribute('position', posAttr);

    const tex = createOwnedRadialTexture(
      [
        [0, 'rgba(204, 251, 241, 0.95)'],
        [0.45, 'rgba(45, 212, 191, 0.58)'],
        [1, 'rgba(15, 118, 110, 0)'],
      ],
      this.ownedTextures
    );
    this.mistMat = new THREE.PointsMaterial({
      color: 0x5eead4,
      map: tex,
      size: tex ? 0.52 : 0.22,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.mistPoints = new THREE.Points(this.mistGeo, this.mistMat);
    this.mistPoints.frustumCulled = false;
    this.root.add(this.mistPoints);
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, dt);
    this.elapsed += safeDt;
    const progress = Math.min(1, this.elapsed / this.duration);

    this.ringMat.uniforms.uTime.value = this.elapsed;
    this.ringMat.uniforms.uProgress.value = progress;

    const eased = 1 - Math.pow(1 - progress, 2.1);
    const count = this.mistAngles.length;
    for (let i = 0; i < count; i++) {
      const r = 0.35 + eased * this.mistSpeeds[i];
      const a = this.mistAngles[i] + progress * 0.55;
      this.mistPositions[i * 3] = Math.cos(a) * r;
      this.mistPositions[i * 3 + 1] = 0.14 + Math.sin(progress * Math.PI) * 0.72 + (i % 3) * 0.1;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * r;
    }
    (this.mistGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.mistMat.opacity = (1 - progress) * 0.85;

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    this.ringGeo.dispose();
    this.ringMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
  }
}

interface KelpTendrilEntry {
  mesh: THREE.Mesh;
  baseScaleY: number;
  baseRotX: number;
  baseRotZ: number;
  phase: number;
}

/**
 * Kelp-Tendril Surge FX (`Grasp of the Drowned Court` / `cast_undertow`):
 * custom GLSL abyssal kelp-vortex ground ring + 8 writhing bioluminescent 3D kelp tendrils.
 */
export class BrinemantleKelpTendrilSurgeFX implements TransientBrinemantleVfx {
  public readonly root: THREE.Group;
  private readonly duration: number;
  private elapsed = 0;

  private readonly vortexGeo: THREE.BufferGeometry;
  private readonly vortexMat: THREE.ShaderMaterial;
  private readonly vortexMesh: THREE.Mesh;

  private readonly tendrilGeo: THREE.BufferGeometry;
  private readonly tendrilMat: THREE.ShaderMaterial;
  private readonly tendrils: KelpTendrilEntry[] = [];

  constructor(x: number, z: number, radius = 2.8, duration = 1.25) {
    this.duration = Math.max(0.3, duration);
    this.root = new THREE.Group();
    this.root.name = 'BrinemantleKelpTendrilSurgeFX';
    this.root.position.set(x, 0.06, z);

    // 1. Custom GLSL ground kelp-vortex portal
    this.vortexGeo = new THREE.PlaneGeometry(radius * 2.1, radius * 2.1);
    this.vortexMat = createKelpGroundVortexMaterial();
    this.vortexMesh = new THREE.Mesh(this.vortexGeo, this.vortexMat);
    this.vortexMesh.rotation.x = -Math.PI / 2;
    this.root.add(this.vortexMesh);

    // 2. Curved tapered kelp tendrils erupting upward
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.08, 0.65, 0.05),
      new THREE.Vector3(-0.07, 1.35, -0.04),
      new THREE.Vector3(0.05, 2.05, 0.03),
    ]);
    this.tendrilGeo = new THREE.TubeGeometry(curve, 12, 0.09, 6, false);
    this.tendrilMat = createKelpTendrilSurgeMaterial();

    const tendrilCount = 8;
    for (let i = 0; i < tendrilCount; i++) {
      const a = (i / tendrilCount) * Math.PI * 2;
      const dist = radius * (0.28 + (i % 3) * 0.18);
      const baseScaleY = 0.78 + (i % 3) * 0.22;
      const mesh = new THREE.Mesh(this.tendrilGeo, this.tendrilMat);
      mesh.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
      mesh.rotation.y = -a;
      const baseRotX = Math.sin(a) * 0.18;
      const baseRotZ = -Math.cos(a) * 0.18;
      mesh.rotation.x = baseRotX;
      mesh.rotation.z = baseRotZ;
      mesh.scale.set(1.0, 0.05, 1.0);
      this.root.add(mesh);
      this.tendrils.push({
        mesh,
        baseScaleY,
        baseRotX,
        baseRotZ,
        phase: i * 0.82,
      });
    }
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, dt);
    this.elapsed += safeDt;
    const progress = Math.min(1, this.elapsed / this.duration);

    this.vortexMat.uniforms.uTime.value = this.elapsed;
    this.vortexMat.uniforms.uProgress.value = progress;
    this.tendrilMat.uniforms.uTime.value = this.elapsed;
    this.tendrilMat.uniforms.uProgress.value = progress;

    // Rapid surge out of seabed, hold writhing, then retract cleanly
    const rise = progress < 0.22 ? 1 - Math.pow(1 - progress / 0.22, 2.4) : 1.0;
    const retract = progress > 0.72 ? 1 - (progress - 0.72) / 0.28 : 1.0;
    const heightScale = Math.max(0.02, rise * retract);

    for (const t of this.tendrils) {
      t.mesh.scale.set(0.85 + 0.25 * heightScale, t.baseScaleY * heightScale, 0.85 + 0.25 * heightScale);
      t.mesh.rotation.x = t.baseRotX + Math.sin(this.elapsed * 4.5 + t.phase) * 0.14;
      t.mesh.rotation.z = t.baseRotZ + Math.cos(this.elapsed * 4.0 + t.phase) * 0.14;
    }

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    this.vortexGeo.dispose();
    this.vortexMat.dispose();
    this.tendrilGeo.dispose();
    this.tendrilMat.dispose();
  }
}

/**
 * Briny Mist & Bioluminescent Spore Burst FX:
 * combines custom GLSL briny foam wave + swirling damp spore/seawater cloud.
 */
export class BrinemantleBrinyMistBurstFX implements TransientBrinemantleVfx {
  public readonly root: THREE.Group;
  private readonly duration: number;
  private elapsed = 0;

  private readonly waveGeo: THREE.BufferGeometry;
  private readonly waveMat: THREE.ShaderMaterial;
  private readonly waveMesh: THREE.Mesh;

  private readonly mistGeo: THREE.BufferGeometry;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistPoints: THREE.Points;
  private readonly mistPositions: Float32Array;
  private readonly mistVels: Float32Array;
  private readonly ownedTextures: THREE.Texture[] = [];

  constructor(x: number, y: number, z: number, scale = 1.0, duration = 0.78) {
    this.duration = Math.max(0.2, duration);
    this.root = new THREE.Group();
    this.root.name = 'BrinemantleBrinyMistBurstFX';
    this.root.position.set(x, Math.max(0.1, y), z);

    this.waveGeo = new THREE.PlaneGeometry(3.2 * scale, 3.2 * scale);
    this.waveMat = createBrinemantleTidalRingMaterial({
      deepColor: 0x115e59,
      tealColor: 0x2dd4bf,
      giltColor: 0xfde047,
      intensity: 1.05,
      opacity: 0.84,
    });
    this.waveMesh = new THREE.Mesh(this.waveGeo, this.waveMat);
    this.waveMesh.rotation.x = -Math.PI / 2;
    this.waveMesh.position.y = -Math.max(0, y - 0.12);
    this.root.add(this.waveMesh);

    const mistCount = 24;
    this.mistPositions = new Float32Array(mistCount * 3);
    this.mistVels = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      const a = (i / mistCount) * Math.PI * 2 + (i % 4) * 0.19;
      const r = 0.18 * scale;
      const spd = (1.4 + (i % 5) * 0.45) * scale;
      this.mistPositions[i * 3] = Math.cos(a) * r;
      this.mistPositions[i * 3 + 1] = 0.08 + (i % 3) * 0.12;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * r;
      this.mistVels[i * 3] = Math.cos(a) * spd;
      this.mistVels[i * 3 + 1] = (0.7 + (i % 4) * 0.35) * scale;
      this.mistVels[i * 3 + 2] = Math.sin(a) * spd;
    }

    this.mistGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistGeo.setAttribute('position', posAttr);

    const tex = createOwnedRadialTexture(
      [
        [0, 'rgba(236, 253, 245, 0.92)'],
        [0.42, 'rgba(94, 234, 212, 0.65)'],
        [0.78, 'rgba(13, 148, 136, 0.25)'],
        [1, 'rgba(13, 148, 136, 0)'],
      ],
      this.ownedTextures
    );
    this.mistMat = new THREE.PointsMaterial({
      color: 0x99f6e4,
      map: tex,
      size: tex ? 0.56 * scale : 0.22 * scale,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.mistPoints = new THREE.Points(this.mistGeo, this.mistMat);
    this.mistPoints.frustumCulled = false;
    this.root.add(this.mistPoints);
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, dt);
    this.elapsed += safeDt;
    const progress = Math.min(1, this.elapsed / this.duration);

    this.waveMat.uniforms.uTime.value = this.elapsed;
    this.waveMat.uniforms.uProgress.value = progress;

    const drag = Math.max(0, 1 - safeDt * 2.8);
    const count = this.mistPositions.length / 3;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      this.mistVels[idx] *= drag;
      this.mistVels[idx + 1] = this.mistVels[idx + 1] * drag - 0.55 * safeDt;
      this.mistVels[idx + 2] *= drag;
      this.mistPositions[idx] += this.mistVels[idx] * safeDt;
      this.mistPositions[idx + 1] = Math.max(-0.2, this.mistPositions[idx + 1] + this.mistVels[idx + 1] * safeDt);
      this.mistPositions[idx + 2] += this.mistVels[idx + 2] * safeDt;
    }
    (this.mistGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.mistMat.opacity = (1 - progress) * 0.88;

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    this.waveGeo.dispose();
    this.waveMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
  }
}

/**
 * Sweeping crescent tidal arc FX for `attack_scepter_cleave`.
 */
export class BrinemantleScepterCleaveArcFX implements TransientBrinemantleVfx {
  public readonly root: THREE.Group;
  private readonly duration = 0.45;
  private elapsed = 0;
  private readonly arcGeo: THREE.BufferGeometry;
  private readonly arcMat: THREE.ShaderMaterial;
  private readonly arcMesh: THREE.Mesh;

  constructor(x: number, y: number, z: number, aimAngle = 0, radius = 3.4) {
    this.root = new THREE.Group();
    this.root.name = 'BrinemantleScepterCleaveArcFX';
    this.root.position.set(x, y, z);
    this.root.rotation.y = aimAngle;

    this.arcGeo = new THREE.RingGeometry(radius * 0.52, radius, 28, 1, -Math.PI * 0.42, Math.PI * 0.84);
    this.arcMat = createScepterTidalArcMaterial();
    this.arcMesh = new THREE.Mesh(this.arcGeo, this.arcMat);
    this.arcMesh.rotation.x = -Math.PI / 2;
    this.root.add(this.arcMesh);
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, dt);
    this.elapsed += safeDt;
    const progress = Math.min(1, this.elapsed / this.duration);
    this.arcMat.uniforms.uTime.value = this.elapsed;
    this.arcMat.uniforms.uProgress.value = progress;
    const scale = 0.88 + progress * 0.24;
    this.arcMesh.scale.setScalar(scale);
    return this.elapsed < this.duration;
  }

  public dispose(): void {
    this.arcGeo.dispose();
    this.arcMat.dispose();
  }
}
