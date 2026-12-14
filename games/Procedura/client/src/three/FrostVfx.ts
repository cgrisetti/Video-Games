import * as THREE from 'three';
import { AssetManager } from './AssetManager';

// ============================================================================
// FROST VFX & TELEGRAPH SHADER MODULE
// Custom GLSL Fresnel glacial ice, shatter bursts, frost-fracture shockwaves,
// blizzard rune/wind vortex, frozen enemy crystal shell, and feathered aim
// telegraph shaders. All factories return disposable materials/geometries
// (except explicitly documented shared singletons).
// ============================================================================

export interface FrostCrystalMaterialOptions {
  coreColor?: number;
  midColor?: number;
  rimColor?: number;
  opacity?: number;
  fresnelPower?: number;
  emissiveBoost?: number;
  useVertexColors?: boolean;
  doubleSided?: boolean;
  depthWrite?: boolean;
}

/**
 * Custom GLSL Fresnel glacial ice shader with deep sapphire core, icy cyan body,
 * crisp Fresnel edge glow, subtle facet specular glint, and animated crystalline shimmer.
 */
export function createFrostCrystalMaterial(
  opts: FrostCrystalMaterialOptions = {}
): THREE.ShaderMaterial {
  const useVCol = Boolean(opts.useVertexColors);
  return new THREE.ShaderMaterial({
    transparent: (opts.opacity ?? 0.9) < 0.999,
    depthWrite: opts.depthWrite ?? true,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      uCoreColor: { value: new THREE.Color(opts.coreColor ?? 0x075985) },
      uMidColor: { value: new THREE.Color(opts.midColor ?? 0x38bdf8) },
      uRimColor: { value: new THREE.Color(opts.rimColor ?? 0xe0f2fe) },
      uOpacity: { value: opts.opacity ?? 0.92 },
      uFresnelPower: { value: opts.fresnelPower ?? 2.35 },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 1.25 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      ${useVCol ? 'varying vec3 vColor;' : ''}

      void main() {
        vLocalPos = position;
        ${useVCol ? 'vColor = color;' : ''}
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uFresnelPower;
      uniform float uEmissiveBoost;
      uniform float uTime;

      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      ${useVCol ? 'varying vec3 vColor;' : ''}

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = abs(dot(N, V));
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), uFresnelPower);

        // Crisp glacial directional light + rim specular glint
        vec3 L1 = normalize(vec3(0.45, 0.82, 0.35));
        vec3 L2 = normalize(vec3(-0.6, 0.35, -0.7));
        float diff = clamp(dot(N, L1) * 0.55 + 0.45, 0.0, 1.0);
        vec3 H1 = normalize(L1 + V);
        float spec = pow(max(dot(N, H1), 0.0), 28.0) * 0.85;
        float backGlow = pow(max(dot(-N, L2), 0.0), 2.5) * 0.25;

        // Subtle internal crystalline facet striations & shimmer
        float facetBand = 0.5 + 0.5 * sin(vLocalPos.y * 9.0 + vLocalPos.x * 6.0 - uTime * 2.2);
        float sparkle = pow(0.5 + 0.5 * sin(vWorldPos.x * 11.0 + vWorldPos.z * 11.0 + vLocalPos.y * 7.0 + uTime * 3.1), 8.0) * 0.32;

        vec3 baseCol = mix(uCoreColor, uMidColor, clamp(diff * 0.72 + facetBand * 0.22 + backGlow, 0.0, 1.0));
        ${useVCol ? 'baseCol = mix(baseCol, baseCol * (0.65 + vColor * 0.75), 0.55);' : ''}

        vec3 col = mix(baseCol, uRimColor, clamp(fresnel * 0.92 + spec * 0.55, 0.0, 1.0));
        col += uRimColor * (spec * 0.65 + sparkle);
        col *= uEmissiveBoost;

        float alpha = clamp(uOpacity * (0.72 + fresnel * 0.38), 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    ...(useVCol ? { vertexColors: true } : {}),
  });
}

let sharedGlacialPillarMat: THREE.ShaderMaterial | null = null;

/**
 * Shared Fresnel glacial monolith shader for cached `SetPieces.create('ice_spire')` instances.
 * Never dispose this material per instance.
 */
export function getSharedGlacialPillarMaterial(): THREE.ShaderMaterial {
  if (!sharedGlacialPillarMat) {
    sharedGlacialPillarMat = createFrostCrystalMaterial({
      coreColor: 0x0c4a6e,
      midColor: 0x38bdf8,
      rimColor: 0xf0f9ff,
      opacity: 0.92,
      fresnelPower: 2.1,
      emissiveBoost: 1.18,
      useVertexColors: true,
      doubleSided: false,
      depthWrite: true,
    });
  }
  return sharedGlacialPillarMat;
}

// ============================================================================
// BLIZZARD GROUND VORTEX & WIND RIBBON SHADERS
// ============================================================================

/**
 * Custom GLSL swirling frost-rune & wind-vortex ground shader for Mirella's Blizzard (R).
 * Replaces flat solid CircleGeometry + RingGeometry.
 */
export function createBlizzardVortexGroundMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uDeepColor: { value: new THREE.Color(0x0369a1) },
      uFrostColor: { value: new THREE.Color(0x7dd3fc) },
      uHighlightColor: { value: new THREE.Color(0xf0f9ff) },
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
      uniform vec3 uDeepColor;
      uniform vec3 uFrostColor;
      uniform vec3 uHighlightColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);

        // Soft feathered outer boundary glow
        float outerFade = 1.0 - smoothstep(0.92, 1.0, r);
        float outerRim = smoothstep(0.86, 0.94, r) * outerFade;
        float rimBreak = 0.72 + 0.28 * sin(angle * 12.0 - uTime * 3.4);

        // Rotating 6-fold glacial snowflake / frost-rune geometry
        float a1 = angle + uTime * 0.48;
        float hexRadius1 = 0.52 / max(0.35, cos(mod(a1 + 3.14159265 / 6.0, 3.14159265 / 3.0) - 3.14159265 / 6.0));
        float runeHex1 = 1.0 - smoothstep(0.015, 0.042, abs(r - hexRadius1));

        float a2 = -angle + uTime * 0.34;
        float hexRadius2 = 0.74 / max(0.35, cos(mod(a2 + 3.14159265 / 6.0, 3.14159265 / 3.0) - 3.14159265 / 6.0));
        float runeHex2 = (1.0 - smoothstep(0.012, 0.036, abs(r - hexRadius2))) * 0.78;

        // 6 radial snowflake spokes with branching ticks
        float spoke = pow(abs(cos(a1 * 3.0)), 22.0) * smoothstep(0.12, 0.22, r) * (1.0 - smoothstep(0.82, 0.92, r));

        // Swirling polar wind streaks spiraling inward
        float spiral1 = sin(angle * 5.0 + r * 11.0 - uTime * 4.2);
        float spiral2 = sin(angle * 3.0 - r * 8.0 - uTime * 3.1);
        float windStreaks = smoothstep(0.45, 0.96, spiral1 * 0.6 + spiral2 * 0.4)
                          * smoothstep(0.08, 0.28, r) * (1.0 - smoothstep(0.82, 0.98, r));

        // Subtle pulsing icy floor mist
        float pulse = 0.85 + 0.15 * sin(uTime * 3.2 - r * 5.0);
        float baseMist = (0.14 + 0.16 * (1.0 - r)) * outerFade * pulse;

        float runeIntensity = clamp(runeHex1 * 0.7 + runeHex2 * 0.55 + spoke * 0.5, 0.0, 1.0);
        float rimGlow = outerRim * rimBreak * 0.95;

        vec3 col = mix(uDeepColor, uFrostColor, clamp(windStreaks * 0.65 + r * 0.35, 0.0, 1.0));
        col = mix(col, uHighlightColor, clamp(runeIntensity * 0.85 + rimGlow * 0.8, 0.0, 1.0));

        float alpha = clamp(baseMist + windStreaks * 0.32 + runeIntensity * 0.55 + rimGlow * 0.82, 0.0, 0.94);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL translucent spiral wind-ribbon material for Blizzard's 3D vortex.
 */
export function createBlizzardWindRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uColor: { value: new THREE.Color(0xbae6fd) },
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
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        // Softly feather along ribbon length (vUv.x) and width (vUv.y)
        float along = sin(vUv.x * 3.14159265);
        float across = sin(vUv.y * 3.14159265);
        float streak = 0.55 + 0.45 * sin(vUv.x * 16.0 - uTime * 7.5 + vUv.y * 4.0);
        float alpha = along * across * streak * 0.42;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * (0.9 + streak * 0.35), alpha);
      }
    `,
  });
}

// ============================================================================
// FROST NOVA GROUND SHOCKWAVE SHADER + BURST FX
// ============================================================================

export function createFrostShockwaveGroundMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0.0 },
      uInnerColor: { value: new THREE.Color(0xf0f9ff) },
      uOuterColor: { value: new THREE.Color(0x38bdf8) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float dist = length(p);
        if (dist > 1.0) discard;

        float angle = atan(p.y, p.x);

        // Rapid expanding crystalline shockwave front
        float eased = 1.0 - pow(1.0 - clamp(uProgress, 0.0, 1.0), 2.4);
        float waveFront = clamp(eased * 1.05, 0.0, 1.0);
        float ringWidth = 0.24 * (1.0 - uProgress * 0.45);
        float primaryRing = smoothstep(waveFront - ringWidth, waveFront - ringWidth * 0.25, dist)
                          * (1.0 - smoothstep(waveFront - 0.03, waveFront + 0.035, dist));

        // 6-fold radial frost fracture lines behind the wave front
        float fracture = pow(abs(cos(angle * 6.0 + sin(dist * 9.0) * 0.25)), 14.0)
                       * smoothstep(0.06, 0.18, dist)
                       * (1.0 - smoothstep(waveFront - 0.04, waveFront + 0.02, dist));

        // Secondary crisp inner rime ripple
        float innerWave = clamp(eased * 0.72, 0.0, 1.0);
        float innerRing = smoothstep(innerWave - 0.08, innerWave - 0.02, dist)
                        * (1.0 - smoothstep(innerWave, innerWave + 0.03, dist)) * 0.65;

        // Crystalline jagged noise modulation along the rim
        float iceJagged = 0.78 + 0.22 * sin(angle * 18.0 + dist * 14.0);
        float fadeOut = 1.0 - smoothstep(0.5, 1.0, uProgress);

        float intensity = (primaryRing * iceJagged + fracture * 0.65 + innerRing) * fadeOut;
        if (intensity < 0.01) discard;

        vec3 col = mix(uOuterColor, uInnerColor, clamp(primaryRing * 0.85 + fracture * 0.65, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.25, clamp(intensity * 0.95, 0.0, 1.0));
      }
    `,
  });
}

export interface TransientFrostFX {
  readonly root: THREE.Group;
  update(dt: number): boolean;
  dispose(): void;
}

interface ShardParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  baseScale: number;
}

/**
 * Crisp crystal-shatter + frost-mist impact burst spawned when `ice_shard` impacts/terminates.
 */
export class FrostShatterBurstFX implements TransientFrostFX {
  public readonly root: THREE.Group;
  private readonly elapsedDuration: number;
  private elapsed = 0;
  private readonly flashMat: THREE.ShaderMaterial;
  private readonly flashMesh: THREE.Mesh;
  private readonly shardGeo: THREE.BufferGeometry;
  private readonly shardMat: THREE.ShaderMaterial;
  private readonly shards: ShardParticle[] = [];
  private readonly mistPoints: THREE.Points;
  private readonly mistGeo: THREE.BufferGeometry;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistPositions: Float32Array;
  private readonly mistVels: Float32Array;

  constructor(x: number, y: number, z: number, scale = 1.0) {
    this.elapsedDuration = 0.48;
    this.root = new THREE.Group();
    this.root.name = 'FrostShatterBurstFX';
    this.root.position.set(x, Math.max(0.12, y), z);

    // 1. Crisp radial ice-flash ring shader on XZ plane
    this.flashMat = createFrostShockwaveGroundMaterial();
    this.flashMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4 * scale, 2.4 * scale),
      this.flashMat
    );
    this.flashMesh.rotation.x = -Math.PI / 2;
    this.flashMesh.position.y = -Math.max(0, y - 0.14);
    this.root.add(this.flashMesh);

    // 2. Tumbling faceted crystal shards bursting outward
    this.shardGeo = new THREE.OctahedronGeometry(0.11 * scale, 0);
    this.shardGeo.scale(0.65, 1.65, 0.65);
    this.shardMat = createFrostCrystalMaterial({
      coreColor: 0x0284c7,
      midColor: 0x7dd3fc,
      rimColor: 0xffffff,
      opacity: 0.94,
      fresnelPower: 1.8,
      emissiveBoost: 1.45,
    });

    const shardCount = 10;
    for (let i = 0; i < shardCount; i++) {
      const a = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const spd = (2.6 + Math.random() * 3.4) * scale;
      const baseScale = 0.65 + Math.random() * 0.75;
      const mesh = new THREE.Mesh(this.shardGeo, this.shardMat);
      mesh.scale.setScalar(baseScale);
      mesh.rotation.set(Math.random() * Math.PI, a, Math.random() * Math.PI);
      this.root.add(mesh);
      this.shards.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: (1.6 + Math.random() * 2.8) * scale,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        baseScale,
      });
    }

    // 3. Frost-mist particle puff
    const mistCount = 18;
    this.mistPositions = new Float32Array(mistCount * 3);
    this.mistVels = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.25 * scale;
      const spd = (1.1 + Math.random() * 2.4) * scale;
      this.mistPositions[i * 3] = Math.cos(a) * r;
      this.mistPositions[i * 3 + 1] = (Math.random() - 0.3) * 0.2;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * r;
      this.mistVels[i * 3] = Math.cos(a) * spd;
      this.mistVels[i * 3 + 1] = 0.6 + Math.random() * 1.8;
      this.mistVels[i * 3 + 2] = Math.sin(a) * spd;
    }
    this.mistGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistGeo.setAttribute('position', posAttr);
    this.mistMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      size: 0.34 * scale,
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
    this.elapsed += dt;
    const progress = Math.min(1, this.elapsed / this.elapsedDuration);
    this.flashMat.uniforms.uProgress.value = progress;
    this.shardMat.uniforms.uTime.value = this.elapsed;

    const shrink = Math.max(0.01, 1 - Math.max(0, progress - 0.45) / 0.55);
    for (const s of this.shards) {
      s.vy -= 12.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      s.mesh.scale.setScalar(s.baseScale * shrink);
    }

    const drag = Math.max(0, 1 - dt * 3.2);
    const count = this.mistPositions.length / 3;
    for (let i = 0; i < count; i++) {
      this.mistVels[i * 3] *= drag;
      this.mistVels[i * 3 + 1] *= drag;
      this.mistVels[i * 3 + 2] *= drag;
      this.mistPositions[i * 3] += this.mistVels[i * 3] * dt;
      this.mistPositions[i * 3 + 1] += this.mistVels[i * 3 + 1] * dt;
      this.mistPositions[i * 3 + 2] += this.mistVels[i * 3 + 2] * dt;
    }
    (this.mistGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.mistMat.opacity = (1 - progress) * 0.85;

    return this.elapsed < this.elapsedDuration;
  }

  public dispose(): void {
    this.flashMesh.geometry.dispose();
    this.flashMat.dispose();
    this.shardGeo.dispose();
    this.shardMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
  }
}

/**
 * Full Frost Ring (Q) expanding frost-fracture ground shockwave + radial crystal shard burst.
 */
export class FrostNovaShockwaveFX implements TransientFrostFX {
  public readonly root: THREE.Group;
  private readonly duration = 0.72;
  private elapsed = 0;
  private readonly shockMat: THREE.ShaderMaterial;
  private readonly shockPlane: THREE.Mesh;
  private readonly shardGeo: THREE.BufferGeometry;
  private readonly shardMat: THREE.ShaderMaterial;
  private readonly shards: ShardParticle[] = [];
  private readonly mistGeo: THREE.BufferGeometry;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistPoints: THREE.Points;
  private readonly mistPositions: Float32Array;
  private readonly mistAngles: Float32Array;
  private readonly mistSpeeds: Float32Array;

  constructor(x: number, z: number, radius: number) {
    this.root = new THREE.Group();
    this.root.name = 'FrostNovaShockwaveFX';
    this.root.position.set(x, 0.08, z);

    // 1. Custom GLSL expanding frost-fracture ground shockwave
    this.shockMat = createFrostShockwaveGroundMaterial();
    this.shockPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2.15, radius * 2.15),
      this.shockMat
    );
    this.shockPlane.rotation.x = -Math.PI / 2;
    this.root.add(this.shockPlane);

    // 2. Radial erupting crystal shards
    this.shardGeo = new THREE.ConeGeometry(0.16, 0.72, 5);
    this.shardMat = createFrostCrystalMaterial({
      coreColor: 0x0369a1,
      midColor: 0x7dd3fc,
      rimColor: 0xf0f9ff,
      opacity: 0.92,
      fresnelPower: 2.0,
      emissiveBoost: 1.4,
    });

    const shardCount = 14;
    for (let i = 0; i < shardCount; i++) {
      const a = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const spd = radius * (1.25 + Math.random() * 0.55);
      const baseScale = 0.75 + (i % 3) * 0.28;
      const mesh = new THREE.Mesh(this.shardGeo, this.shardMat);
      mesh.position.set(Math.cos(a) * 0.45, 0.22, Math.sin(a) * 0.45);
      mesh.rotation.set(Math.sin(a) * 0.65, -a, -Math.cos(a) * 0.65);
      mesh.scale.setScalar(baseScale);
      this.root.add(mesh);
      this.shards.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 3.4 + Math.random() * 2.8,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 7,
        ry: (Math.random() - 0.5) * 7,
        rz: (Math.random() - 0.5) * 7,
        baseScale,
      });
    }

    // 3. Expanding frost mist ring particles
    const mistCount = 32;
    this.mistPositions = new Float32Array(mistCount * 3);
    this.mistAngles = new Float32Array(mistCount);
    this.mistSpeeds = new Float32Array(mistCount);
    for (let i = 0; i < mistCount; i++) {
      const a = (i / mistCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      this.mistAngles[i] = a;
      this.mistSpeeds[i] = radius * (1.1 + Math.random() * 0.55);
      this.mistPositions[i * 3] = Math.cos(a) * 0.4;
      this.mistPositions[i * 3 + 1] = 0.2 + Math.random() * 0.45;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * 0.4;
    }
    this.mistGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.mistGeo.setAttribute('position', posAttr);
    this.mistMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 0.42,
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
    this.elapsed += dt;
    const progress = Math.min(1, this.elapsed / this.duration);
    this.shockMat.uniforms.uProgress.value = progress;
    this.shardMat.uniforms.uTime.value = this.elapsed;

    const fade = Math.max(0.01, 1 - Math.max(0, progress - 0.52) / 0.48);
    for (const s of this.shards) {
      s.vy -= 14.0 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y = Math.max(0.04, s.mesh.position.y + s.vy * dt);
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      s.mesh.scale.setScalar(s.baseScale * fade);
    }

    const eased = 1 - Math.pow(1 - progress, 2.2);
    const count = this.mistAngles.length;
    for (let i = 0; i < count; i++) {
      const r = 0.4 + eased * this.mistSpeeds[i];
      const a = this.mistAngles[i] + progress * 0.45;
      this.mistPositions[i * 3] = Math.cos(a) * r;
      this.mistPositions[i * 3 + 1] = 0.25 + Math.sin(progress * Math.PI) * 0.65 + (i % 3) * 0.12;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * r;
    }
    (this.mistGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.mistMat.opacity = (1 - progress) * 0.82;

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    this.shockPlane.geometry.dispose();
    this.shockMat.dispose();
    this.shardGeo.dispose();
    this.shardMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
  }
}

// ============================================================================
// FROZEN ENEMY 3D FACETED CRYSTAL ENCASEMENT SHELL
// ============================================================================

/**
 * Builds a translucent faceted 3D ice-block / crystal encasement shell to wrap
 * frozen enemies. Disposed cleanly by `EnemyMesh.dispose()`.
 */
export function buildFrozenEncasementShell(): {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
} {
  const group = new THREE.Group();
  group.name = 'FrozenEnemyIceShell';

  const mat = createFrostCrystalMaterial({
    coreColor: 0x0369a1,
    midColor: 0x38bdf8,
    rimColor: 0xf0f9ff,
    opacity: 0.64,
    fresnelPower: 1.75,
    emissiveBoost: 1.32,
    doubleSided: true,
    depthWrite: false,
  });

  // Prefer sculpted `frozen_cage.glb` when preloaded; fall back cleanly to procedural cage
  const glbCage = AssetManager.getInstance().getMirellaAssetMesh('frozen_cage');
  if (glbCage) {
    glbCage.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.material = mat;
        mesh.renderOrder = 6;
      }
    });
    group.add(glbCage);
    group.userData.fromGlb = true;
    return { group, material: mat };
  }

  // Main faceted asymmetric ice-block prism wrapping the torso
  const mainGeo = new THREE.CylinderGeometry(0.46, 0.68, 1.85, 6, 1);
  mainGeo.translate(0, 0.92, 0);
  const mainPrism = new THREE.Mesh(mainGeo, mat);
  mainPrism.rotation.y = 0.3;
  mainPrism.renderOrder = 6;
  group.add(mainPrism);

  // Crown cap bevel
  const crownGeo = new THREE.ConeGeometry(0.46, 0.42, 6);
  crownGeo.translate(0, 2.05, 0);
  const crown = new THREE.Mesh(crownGeo, mat);
  crown.rotation.y = 0.3;
  crown.renderOrder = 6;
  group.add(crown);

  // 4 jagged flanking crystal buttresses jutting from the frozen base
  const buttresses: Array<[number, number, number, number, number, number]> = [
    [0.44, 0.2, 0.24, 1.05, 0.28, -0.32],
    [-0.42, 0.28, 0.22, 0.92, -0.25, 0.36],
    [0.14, -0.46, 0.21, 0.85, -0.34, -0.14],
    [-0.28, -0.36, 0.19, 0.76, 0.26, 0.28],
  ];
  for (const [x, z, r, h, rx, rz] of buttresses) {
    const spikeGeo = new THREE.ConeGeometry(r, h, 5);
    spikeGeo.translate(0, h * 0.5, 0);
    const spike = new THREE.Mesh(spikeGeo, mat);
    spike.position.set(x, 0.02, z);
    spike.rotation.set(rx, Math.atan2(x, z), rz);
    spike.renderOrder = 6;
    group.add(spike);
  }

  return { group, material: mat };
}

// ============================================================================
// FEATHERED & ANIMATED GLSL AIM TELEGRAPH SHADERS (HeroAimPreview)
// ============================================================================

export type TelegraphShaderKind = 'cone' | 'line' | 'circle' | 'self_ring' | 'wall' | 'cursor' | 'range';

/**
 * Replaces flat `MeshBasicMaterial` solid circles, wedges, lines, walls, and cursor rings
 * with custom feathered/animated GLSL telegraph shaders featuring glowing perimeters,
 * scrolling directional chevrons (line/cone/wall), and pulsing frost/arcane ground fills.
 */
export function createAimTelegraphMaterial(
  kind: TelegraphShaderKind,
  initialColor = 0x38bdf8
): THREE.ShaderMaterial {
  const uniforms = {
    uColor: { value: new THREE.Color(initialColor) },
    uTime: { value: 0.0 },
    uArcRad: { value: (115 * Math.PI) / 180 },
    uLengthRatio: { value: 1.0 },
  };

  const vertexShader = `
    varying vec2 vUv;
    varying vec3 vLocalPos;
    void main() {
      vUv = uv;
      vLocalPos = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  let fragmentShader = '';

  if (kind === 'circle' || kind === 'self_ring') {
    const isSelf = kind === 'self_ring';
    fragmentShader = `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float outerFade = 1.0 - smoothstep(0.95, 1.0, r);
        float rim = smoothstep(0.88, 0.96, r) * outerFade;
        float innerRim = (1.0 - smoothstep(0.012, 0.032, abs(r - 0.62))) * 0.42;

        // Subtle rotating ticks along perimeter
        float ticks = 0.78 + 0.22 * sin(angle * ${isSelf ? '12.0' : '16.0'} - uTime * 2.6);

        // Pulsing radial wave moving outward
        float wavePos = fract(uTime * 0.55);
        float pulseWave = (1.0 - smoothstep(0.0, 0.14, abs(r - wavePos))) * (1.0 - wavePos) * 0.35;

        // Soft feathered ground fill (stronger near perimeter, airy in center)
        float fill = (${isSelf ? '0.08' : '0.11'} + 0.12 * smoothstep(0.35, 0.94, r)) * outerFade;

        float alpha = clamp(fill + pulseWave + innerRim + rim * ticks * 0.85, 0.0, 0.92);
        vec3 col = mix(uColor, vec3(0.94, 0.98, 1.0), clamp(rim * 0.65 + pulseWave * 0.45, 0.0, 0.75));
        gl_FragColor = vec4(col, alpha);
      }
    `;
  } else if (kind === 'line') {
    fragmentShader = `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uLengthRatio;
      varying vec2 vUv;

      void main() {
        // vUv.x in [0, 1] across width; vUv.y in [0, 1] along range (0 = caster, 1 = tip)
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float sideFade = 1.0 - smoothstep(0.82, 1.0, xDist);
        float sideEdge = smoothstep(0.72, 0.92, xDist) * sideFade;

        float endFade = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.94, 1.0, vUv.y));
        float tipCap = smoothstep(0.90, 0.97, vUv.y) * (1.0 - smoothstep(0.97, 1.0, vUv.y));

        // Animated forward-scrolling directional chevrons
        float chevCoord = fract(vUv.y * max(2.5, uLengthRatio * 0.42) - uTime * 1.85 - xDist * 0.42);
        float chevron = smoothstep(0.68, 0.84, chevCoord) * (1.0 - smoothstep(0.84, 0.96, chevCoord)) * (1.0 - xDist * 0.65);

        // Soft feathered corridor fill
        float fill = (0.12 + 0.1 * (1.0 - xDist)) * sideFade * endFade;
        float alpha = clamp(fill + sideEdge * 0.62 * endFade + chevron * 0.52 * endFade + tipCap * 0.75 * sideFade, 0.0, 0.9);
        vec3 col = mix(uColor, vec3(0.94, 0.98, 1.0), clamp(chevron * 0.6 + sideEdge * 0.5 + tipCap * 0.7, 0.0, 0.78));
        gl_FragColor = vec4(col, alpha);
      }
    `;
  } else if (kind === 'cone') {
    fragmentShader = `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uArcRad;
      varying vec2 vUv;

      void main() {
        // CircleGeometry UVs map center to (0.5, 0.5) and outer radius to length = 0.5
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float halfArc = max(0.15, uArcRad * 0.5);
        float angNorm = clamp(abs(angle) / halfArc, 0.0, 1.0);

        float outerFade = 1.0 - smoothstep(0.95, 1.0, r);
        float outerRim = smoothstep(0.88, 0.96, r) * outerFade;
        float sideRim = smoothstep(0.88, 0.98, angNorm) * smoothstep(0.08, 0.16, r) * outerFade;

        // Animated outward-sweeping directional chevron arcs
        float chevCoord = fract(r * 3.5 - uTime * 1.65 - angNorm * 0.22);
        float chevron = smoothstep(0.72, 0.86, chevCoord) * (1.0 - smoothstep(0.86, 0.97, chevCoord))
                      * smoothstep(0.14, 0.28, r) * (1.0 - smoothstep(0.88, 0.96, r));

        float fill = (0.11 + 0.12 * smoothstep(0.2, 0.92, r)) * outerFade * smoothstep(0.04, 0.14, r);
        float alpha = clamp(fill + outerRim * 0.78 + sideRim * 0.65 + chevron * 0.45, 0.0, 0.9);
        vec3 col = mix(uColor, vec3(0.94, 0.98, 1.0), clamp(outerRim * 0.6 + chevron * 0.55 + sideRim * 0.45, 0.0, 0.75));
        gl_FragColor = vec4(col, alpha);
      }
    `;
  } else if (kind === 'wall') {
    fragmentShader = `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        float edgeX = abs(vUv.x - 0.5) * 2.0;
        float edgeY = abs(vUv.y - 0.5) * 2.0;
        float borderX = smoothstep(0.90, 0.98, edgeX);
        float borderY = smoothstep(0.78, 0.96, edgeY);
        float border = max(borderX, borderY);
        float centerLine = 1.0 - smoothstep(0.02, 0.10, edgeY);
        float pulse = 0.75 + 0.25 * sin(vUv.x * 18.0 - uTime * 4.5);

        float fill = 0.16 * (1.0 - edgeY * 0.4);
        float alpha = clamp(fill + border * 0.68 + centerLine * 0.42 * pulse, 0.0, 0.9);
        vec3 col = mix(uColor, vec3(0.98, 0.96, 0.9), clamp(border * 0.5 + centerLine * 0.55, 0.0, 0.75));
        gl_FragColor = vec4(col, alpha);
      }
    `;
  } else if (kind === 'range') {
    // Dashed arcane cast-range boundary perimeter (PlaneGeometry + GLSL, zero RingGeometry)
    fragmentShader = `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0 || r < 0.90) discard;

        float angle = atan(p.y, p.x);
        float dash = smoothstep(-0.1, 0.25, sin(angle * 28.0 + uTime * 1.1));
        float band = (1.0 - smoothstep(0.008, 0.032, abs(r - 0.965)));
        float softHalo = smoothstep(0.91, 0.965, r) * (1.0 - smoothstep(0.965, 1.0, r)) * 0.28;

        float alpha = clamp((band * (0.38 + 0.52 * dash) + softHalo) * 0.72, 0.0, 0.75);
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, vec3(0.96, 0.91, 0.78), 0.35 + 0.25 * dash);
        gl_FragColor = vec4(col, alpha);
      }
    `;
  } else {
    // 'cursor' reticle
    fragmentShader = `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float rot = angle + uTime * 1.4;
        // 4 dashed arc segments on outer ring
        float seg = smoothstep(-0.15, 0.25, cos(rot * 4.0));
        float outerRing = (1.0 - smoothstep(0.02, 0.065, abs(r - 0.86))) * (0.35 + 0.65 * seg);
        float innerDot = 1.0 - smoothstep(0.08, 0.16, r);
        float crossH = (1.0 - smoothstep(0.018, 0.045, abs(p.y))) * smoothstep(0.24, 0.30, abs(p.x)) * (1.0 - smoothstep(0.54, 0.62, abs(p.x)));
        float crossV = (1.0 - smoothstep(0.018, 0.045, abs(p.x))) * smoothstep(0.24, 0.30, abs(p.y)) * (1.0 - smoothstep(0.54, 0.62, abs(p.y)));

        float alpha = clamp(outerRing * 0.82 + innerDot * 0.75 + (crossH + crossV) * 0.58, 0.0, 0.92);
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, vec3(0.96, 0.99, 1.0), clamp(innerDot * 0.65 + outerRing * 0.35, 0.0, 0.75));
        gl_FragColor = vec4(col, alpha);
      }
    `;
  }

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader,
    fragmentShader,
  });
}
