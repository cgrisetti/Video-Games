import * as THREE from 'three';

// ============================================================================
// SKALD-VYR (HOARFROST WYRM) BOSS VFX & CUSTOM GLSL SHADER MODULE
// Custom GLSL shaders (zero flat solid circles or wedges):
// - Absolute Zero Frost-Breath volumetric cone + swirling frost ribbons
// - Glacial Squall swirling ground rune vortex + ascending wind ribbons
// - Dragonslayer Ballista Harpoon-Stagger hoarfrost armor shatter burst
// All FX classes own and cleanly `.dispose()` all geometries, materials, and textures.
// ============================================================================

export interface TransientSkaldVyrFX {
  readonly root: THREE.Group;
  update(dt: number): boolean;
  dispose(): void;
}

export interface SkaldVyrCrystalMaterialOptions {
  coreColor?: number;
  midColor?: number;
  rimColor?: number;
  opacity?: number;
  fresnelPower?: number;
  emissiveBoost?: number;
  doubleSided?: boolean;
  depthWrite?: boolean;
}

/**
 * Creates a soft radial mist/snow sprite texture for particle emitters.
 * Callers own the returned texture and must `.dispose()` it on cleanup.
 */
export function createSoftFrostParticleTexture(
  innerRgba = 'rgba(240, 249, 255, 1.0)',
  midRgba = 'rgba(125, 211, 252, 0.72)',
  outerRgba = 'rgba(56, 189, 248, 0.0)'
): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.42, midRgba);
  grad.addColorStop(1, outerRgba);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Custom GLSL Fresnel hoarfrost crystal shader for shattering ice armor plates and spires.
 */
export function createSkaldVyrFrostCrystalMaterial(
  opts: SkaldVyrCrystalMaterialOptions = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: (opts.opacity ?? 0.92) < 0.999,
    depthWrite: opts.depthWrite ?? true,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      uCoreColor: { value: new THREE.Color(opts.coreColor ?? 0x1e3a5f) },
      uMidColor: { value: new THREE.Color(opts.midColor ?? 0x38bdf8) },
      uRimColor: { value: new THREE.Color(opts.rimColor ?? 0xf0f9ff) },
      uOpacity: { value: opts.opacity ?? 0.92 },
      uFresnelPower: { value: opts.fresnelPower ?? 2.2 },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 1.28 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      void main() {
        vLocalPos = position;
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

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = abs(dot(N, V));
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), uFresnelPower);

        vec3 L1 = normalize(vec3(0.42, 0.84, 0.34));
        float diff = clamp(dot(N, L1) * 0.55 + 0.45, 0.0, 1.0);
        vec3 H1 = normalize(L1 + V);
        float spec = pow(max(dot(N, H1), 0.0), 30.0) * 0.88;

        float facetBand = 0.5 + 0.5 * sin(vLocalPos.y * 10.0 + vLocalPos.x * 7.0 - uTime * 2.5);
        float sparkle = pow(0.5 + 0.5 * sin(vWorldPos.x * 12.0 + vWorldPos.z * 12.0 + uTime * 3.4), 8.0) * 0.34;

        vec3 baseCol = mix(uCoreColor, uMidColor, clamp(diff * 0.72 + facetBand * 0.24, 0.0, 1.0));
        vec3 col = mix(baseCol, uRimColor, clamp(fresnel * 0.9 + spec * 0.55, 0.0, 1.0));
        col += uRimColor * (spec * 0.65 + sparkle);
        col *= uEmissiveBoost;

        float alpha = clamp(uOpacity * (0.72 + fresnel * 0.36), 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// ============================================================================
// FROST-BREATH CONE & RIBBON SHADERS (ABSOLUTE ZERO BREATH)
// ============================================================================

/**
 * Volumetric 3D frost-breath cone shader with turbulent advection streaks,
 * Fresnel rim brightening, and feathered muzzle/tail falloff.
 */
export function createFrostBreathConeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 1.0 },
      uCoreColor: { value: new THREE.Color(0x0284c7) },
      uFrostColor: { value: new THREE.Color(0x7dd3fc) },
      uRimColor: { value: new THREE.Color(0xf0f9ff) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uFrostColor;
      uniform vec3 uRimColor;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        // vUv.y = 1.0 near wyrm snout apex, 0.0 at far swept cone rim
        float axial = 1.0 - vUv.y;
        float muzzleFade = smoothstep(0.0, 0.12, axial);
        float tipFade = 1.0 - smoothstep(0.68, 1.0, axial);

        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = abs(dot(N, V));
        float edgeSoft = pow(ndotv, 0.65);
        float fresnelRim = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.85);

        float angle = vUv.x * 6.2831853;
        float jet1 = 0.5 + 0.5 * sin(angle * 7.0 + axial * 12.0 - uTime * 14.0);
        float jet2 = 0.5 + 0.5 * sin(angle * 13.0 - axial * 18.0 - uTime * 19.5);
        float frostStream = smoothstep(0.28, 0.92, jet1 * 0.58 + jet2 * 0.42);

        float pulse = 0.82 + 0.18 * sin(uTime * 11.0 - axial * 8.0);
        float alpha = muzzleFade * tipFade * (0.22 + frostStream * 0.52) * edgeSoft * pulse * uIntensity;
        if (alpha < 0.01) discard;

        vec3 col = mix(uCoreColor, uFrostColor, clamp(frostStream * 0.72 + (1.0 - axial) * 0.3, 0.0, 1.0));
        col = mix(col, uRimColor, clamp(fresnelRim * 0.55 + (1.0 - axial) * 0.42, 0.0, 0.85));
        gl_FragColor = vec4(col * (1.1 + frostStream * 0.35), clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

/**
 * Feathered ground-projected frost-breath sector shader (zero flat solid wedges).
 * Evaluates polar cone angle + scrolling freezing chevrons inside a quad's UVs.
 */
export function createFrostBreathGroundSectorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 1.0 },
      uHalfArcRad: { value: (38 * Math.PI) / 180 },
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
      uniform float uIntensity;
      uniform float uHalfArcRad;
      uniform vec3 uDeepColor;
      uniform vec3 uFrostColor;
      uniform vec3 uHighlightColor;
      varying vec2 vUv;

      void main() {
        // Origin at (0.5, 0.0) looking forward along +vUv.y
        vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
        float dist = length(p);
        if (dist > 1.0 || dist < 0.02) discard;

        float angle = abs(atan(p.x, max(0.0001, p.y)));
        float angRatio = angle / max(0.08, uHalfArcRad);
        if (angRatio > 1.06) discard;

        float sideFeather = 1.0 - smoothstep(0.74, 1.04, angRatio);
        float sideRim = smoothstep(0.68, 0.88, angRatio) * sideFeather;
        float nearFade = smoothstep(0.03, 0.14, dist);
        float farFade = 1.0 - smoothstep(0.76, 1.0, dist);
        float farRim = smoothstep(0.78, 0.91, dist) * farFade;

        // Sweeping frost wavefronts surging away from snout
        float waveCoord = fract(dist * 4.2 - uTime * 2.4 - angRatio * 0.25);
        float wave = smoothstep(0.55, 0.84, waveCoord) * (1.0 - smoothstep(0.84, 0.98, waveCoord));
        float mist = 0.5 + 0.5 * sin(angle * 16.0 + dist * 12.0 - uTime * 9.0);

        float body = (0.14 + 0.18 * (1.0 - angRatio) + mist * 0.12) * nearFade * farFade * sideFeather;
        float alpha = (body + wave * 0.42 * nearFade * farFade * sideFeather + (sideRim + farRim) * 0.48 * nearFade) * uIntensity;
        if (alpha < 0.01) discard;

        vec3 col = mix(uDeepColor, uFrostColor, clamp(mist * 0.6 + wave * 0.5, 0.0, 1.0));
        col = mix(col, uHighlightColor, clamp(wave * 0.55 + sideRim * 0.45 + farRim * 0.65, 0.0, 0.85));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
      }
    `,
  });
}

/**
 * Swirling frost-breath / gale wind-ribbon GLSL material.
 */
export function createFrostBreathRibbonMaterial(
  color = 0xbae6fd,
  speed = 9.5
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 1.0 },
      uSpeed: { value: speed },
      uColor: { value: new THREE.Color(color) },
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
      uniform float uIntensity;
      uniform float uSpeed;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float along = sin(vUv.x * 3.14159265);
        float across = sin(vUv.y * 3.14159265);
        float streak1 = 0.5 + 0.5 * sin(vUv.x * 20.0 - uTime * uSpeed + vUv.y * 5.0);
        float streak2 = 0.5 + 0.5 * cos(vUv.x * 11.0 - uTime * (uSpeed * 0.72) - vUv.y * 3.0);
        float streak = smoothstep(0.22, 0.95, streak1 * 0.6 + streak2 * 0.4);
        float alpha = along * across * (0.2 + streak * 0.62) * uIntensity;
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, vec3(0.96, 0.99, 1.0), streak * 0.48);
        gl_FragColor = vec4(col * (0.95 + streak * 0.45), clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

// ============================================================================
// GLACIAL SQUALL SWIRLING VORTEX SHADERS
// ============================================================================

/**
 * Custom GLSL swirling wyrm-rune & polar gale-vortex ground shader (zero flat solid circles).
 */
export function createGlacialSquallGroundMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uIntensity: { value: 1.0 },
      uDeepColor: { value: new THREE.Color(0x0c4a6e) },
      uFrostColor: { value: new THREE.Color(0x38bdf8) },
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
      uniform float uIntensity;
      uniform vec3 uDeepColor;
      uniform vec3 uFrostColor;
      uniform vec3 uHighlightColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);

        // Feathered outer vortex boundary & segmented gale rim
        float outerFade = 1.0 - smoothstep(0.90, 1.0, r);
        float outerRim = smoothstep(0.83, 0.93, r) * outerFade;
        float rimBreak = 0.68 + 0.32 * sin(angle * 16.0 - uTime * 4.5);

        // Counter-rotating 6-fold wyrm-crest frost glyphs
        float a1 = angle + uTime * 0.65;
        float hexR1 = 0.46 / max(0.35, cos(mod(a1 + 0.52359877, 1.04719755) - 0.52359877));
        float glyph1 = 1.0 - smoothstep(0.014, 0.044, abs(r - hexR1));

        float a2 = -angle + uTime * 0.42;
        float hexR2 = 0.71 / max(0.35, cos(mod(a2 + 0.52359877, 1.04719755) - 0.52359877));
        float glyph2 = (1.0 - smoothstep(0.012, 0.036, abs(r - hexR2))) * 0.78;

        // Swirling cyclone arms spiraling outward/inward
        float arm1 = sin(angle * 4.0 + r * 12.0 - uTime * 5.2);
        float arm2 = sin(angle * 6.0 - r * 9.0 - uTime * 3.8);
        float cyclone = smoothstep(0.36, 0.94, arm1 * 0.55 + arm2 * 0.45)
                      * smoothstep(0.06, 0.25, r) * outerFade;

        float eyeGlow = (1.0 - smoothstep(0.0, 0.28, r)) * (0.28 + 0.1 * sin(uTime * 5.0));
        float baseMist = (0.12 + 0.16 * (1.0 - r)) * outerFade;

        float glyphs = clamp(glyph1 * 0.72 + glyph2 * 0.58, 0.0, 1.0);
        float rimGlow = outerRim * rimBreak * 0.92;

        vec3 col = mix(uDeepColor, uFrostColor, clamp(cyclone * 0.68 + r * 0.32, 0.0, 1.0));
        col = mix(col, uHighlightColor, clamp(glyphs * 0.85 + rimGlow * 0.75 + eyeGlow * 0.6, 0.0, 1.0));

        float alpha = clamp((baseMist + cyclone * 0.36 + glyphs * 0.52 + rimGlow * 0.78 + eyeGlow * 0.32) * uIntensity, 0.0, 0.94);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// ============================================================================
// HARPOON-STAGGER SHATTER SHOCKWAVE SHADER
// ============================================================================

/**
 * Custom GLSL radial frost-armor shatter shockwave shader with gilded ballista-spark center
 * and 8-fold radial ice-plate fracture lines.
 */
export function createHarpoonStaggerShockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0.0 },
      uGoldColor: { value: new THREE.Color(0xfacc15) },
      uFrostColor: { value: new THREE.Color(0x38bdf8) },
      uRimColor: { value: new THREE.Color(0xf0f9ff) },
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
      uniform vec3 uGoldColor;
      uniform vec3 uFrostColor;
      uniform vec3 uRimColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float dist = length(p);
        if (dist > 1.0) discard;

        float angle = atan(p.y, p.x);
        float eased = 1.0 - pow(1.0 - clamp(uProgress, 0.0, 1.0), 2.5);
        float waveFront = clamp(eased * 1.04, 0.0, 1.0);

        float ringWidth = 0.24 * (1.0 - uProgress * 0.45);
        float primaryRing = smoothstep(waveFront - ringWidth, waveFront - ringWidth * 0.24, dist)
                          * (1.0 - smoothstep(waveFront - 0.025, waveFront + 0.04, dist));

        float fracture = pow(abs(cos(angle * 4.0 + sin(dist * 10.0) * 0.28)), 14.0)
                       * smoothstep(0.05, 0.16, dist)
                       * (1.0 - smoothstep(waveFront - 0.03, waveFront + 0.03, dist));

        float goldSpark = (1.0 - smoothstep(0.0, 0.34, dist)) * (1.0 - smoothstep(0.08, 0.42, uProgress));
        float jagged = 0.76 + 0.24 * sin(angle * 20.0 + dist * 15.0);
        float fadeOut = 1.0 - smoothstep(0.48, 1.0, uProgress);

        float intensity = (primaryRing * jagged + fracture * 0.68 + goldSpark * 0.95) * fadeOut;
        if (intensity < 0.01) discard;

        vec3 iceCol = mix(uFrostColor, uRimColor, clamp(primaryRing * 0.8 + fracture * 0.6, 0.0, 1.0));
        vec3 col = mix(iceCol, uGoldColor, clamp(goldSpark * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.32, clamp(intensity * 0.96, 0.0, 1.0));
      }
    `,
  });
}

// ============================================================================
// TRANSIENT / COMPOSITE VFX INSTANCES (FULL .dispose())
// ============================================================================

/**
 * Absolute Zero Frost-Breath cone + sweeping ground sector + 3D wind ribbons + mist emitter.
 */
export class SkaldVyrFrostBreathFX implements TransientSkaldVyrFX {
  public readonly root: THREE.Group;
  private readonly range: number;
  private readonly duration: number;
  private readonly looping: boolean;
  private elapsed = 0;

  private readonly groundSectorMat: THREE.ShaderMaterial;
  private readonly coneMat: THREE.ShaderMaterial;
  private readonly ribbonMat: THREE.ShaderMaterial;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistTex: THREE.Texture | null;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly mistPositions: Float32Array;
  private readonly mistPhases: Float32Array;
  private readonly mistSpread: Float32Array;
  private readonly mistPosAttr: THREE.BufferAttribute;

  constructor(options: {
    range?: number;
    arcRadians?: number;
    duration?: number;
    looping?: boolean;
  } = {}) {
    this.range = options.range ?? 13.5;
    const arcRad = options.arcRadians ?? (76 * Math.PI) / 180;
    this.duration = options.duration ?? 1.65;
    this.looping = Boolean(options.looping);

    this.root = new THREE.Group();
    this.root.name = 'SkaldVyrFrostBreathFX';

    // 1. Feathered ground breath sector (shifted forward along +Z so origin is at snout)
    const width = Math.sin(arcRad * 0.5) * this.range * 2.15;
    const groundGeo = new THREE.PlaneGeometry(width, this.range, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.translate(0, 0.08, this.range * 0.5);
    this.geometries.push(groundGeo);

    this.groundSectorMat = createFrostBreathGroundSectorMaterial();
    this.groundSectorMat.uniforms.uHalfArcRad.value = arcRad * 0.5;
    const groundMesh = new THREE.Mesh(groundGeo, this.groundSectorMat);
    groundMesh.name = 'SkaldVyrBreathGroundSector';
    groundMesh.frustumCulled = false;
    this.root.add(groundMesh);

    // 2. Volumetric 3D breath cone emerging from mouthAnchor toward +Z
    const coneRadius = Math.tan(arcRad * 0.36) * this.range * 0.72;
    const coneGeo = new THREE.ConeGeometry(coneRadius, this.range, 28, 12, true);
    // Cone tip starts at y = +h/2; rotate so tip sits at (0,0,0) and opens toward +Z
    coneGeo.translate(0, -this.range * 0.5, 0);
    coneGeo.rotateX(-Math.PI / 2);
    this.geometries.push(coneGeo);

    this.coneMat = createFrostBreathConeMaterial();
    const coneMesh = new THREE.Mesh(coneGeo, this.coneMat);
    coneMesh.name = 'SkaldVyrBreathVolumetricCone';
    coneMesh.frustumCulled = false;
    this.root.add(coneMesh);

    // 3. 3 helical 3D frost-breath ribbons spiraling down the cone
    this.ribbonMat = createFrostBreathRibbonMaterial(0xbaf0ff, 11.5);
    for (let i = 0; i < 3; i++) {
      const baseAngle = (i / 3) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const z = u * this.range * 0.94;
        const rad = 0.25 + u * coneRadius * 0.62;
        const theta = baseAngle + u * Math.PI * 1.9;
        pts.push(new THREE.Vector3(Math.cos(theta) * rad, Math.sin(theta) * rad * 0.52, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.14, 6, false);
      this.geometries.push(tubeGeo);
      const ribbonMesh = new THREE.Mesh(tubeGeo, this.ribbonMat);
      ribbonMesh.frustumCulled = false;
      this.root.add(ribbonMesh);
    }

    // 4. Advecting sub-zero ice mist particles
    const mistCount = 36;
    this.mistPositions = new Float32Array(mistCount * 3);
    this.mistPhases = new Float32Array(mistCount);
    this.mistSpread = new Float32Array(mistCount);
    for (let i = 0; i < mistCount; i++) {
      this.mistPhases[i] = i / mistCount;
      this.mistSpread[i] = ((i % 9) - 4) / 4;
    }
    this.mistPosAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    this.mistPosAttr.setUsage(THREE.DynamicDrawUsage);
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', this.mistPosAttr);
    this.geometries.push(mistGeo);

    this.mistTex = createSoftFrostParticleTexture();
    this.mistMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      map: this.mistTex,
      size: this.mistTex ? 1.15 : 0.35,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mistPoints = new THREE.Points(mistGeo, this.mistMat);
    mistPoints.name = 'SkaldVyrBreathMistPoints';
    mistPoints.frustumCulled = false;
    this.root.add(mistPoints);

    this.update(0.016);
  }

  public setOriginAndAim(origin: THREE.Vector3, yawRadians: number): void {
    this.root.position.copy(origin);
    this.root.rotation.set(0, yawRadians, 0);
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;

    const progress = this.looping
      ? (this.elapsed % this.duration) / this.duration
      : Math.min(1, this.elapsed / this.duration);

    const envelope = this.looping
      ? 1.0
      : Math.min(1, progress / 0.14) * (1 - Math.max(0, progress - 0.72) / 0.28);

    this.groundSectorMat.uniforms.uTime.value = this.elapsed;
    this.groundSectorMat.uniforms.uIntensity.value = envelope;
    this.coneMat.uniforms.uTime.value = this.elapsed;
    this.coneMat.uniforms.uIntensity.value = envelope;
    this.ribbonMat.uniforms.uTime.value = this.elapsed;
    this.ribbonMat.uniforms.uIntensity.value = envelope;

    const count = this.mistPhases.length;
    for (let i = 0; i < count; i++) {
      const cycle = (this.mistPhases[i] + this.elapsed * 1.45) % 1;
      const spreadAngle = this.mistSpread[i] * 0.42;
      const z = 0.3 + cycle * this.range * 0.96;
      const x = Math.sin(spreadAngle) * z * 0.65 + Math.cos(this.elapsed * 4.0 + i) * 0.25 * cycle;
      const y = (Math.cos(i * 2.1 + this.elapsed * 3.2) * 0.45 - 0.22) * (0.25 + cycle);
      const idx = i * 3;
      this.mistPositions[idx] = x;
      this.mistPositions[idx + 1] = y;
      this.mistPositions[idx + 2] = z;
    }
    this.mistPosAttr.needsUpdate = true;
    this.mistMat.opacity = 0.78 * envelope;

    return this.looping || this.elapsed < this.duration;
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.groundSectorMat.dispose();
    this.coneMat.dispose();
    this.ribbonMat.dispose();
    this.mistMat.dispose();
    this.mistTex?.dispose();
  }
}

/**
 * Glacial Squall swirling vortex: custom GLSL rune-vortex ground shader, 3D ascending
 * cyclone ribbons, orbiting Fresnel frost shards, and swirling snow particles.
 */
export class GlacialSquallVortexFX implements TransientSkaldVyrFX {
  public readonly root: THREE.Group;
  private readonly radius: number;
  private readonly duration: number;
  private readonly looping: boolean;
  private elapsed = 0;

  private readonly groundMat: THREE.ShaderMaterial;
  private readonly ribbonMat: THREE.ShaderMaterial;
  private readonly shardMat: THREE.ShaderMaterial;
  private readonly snowMat: THREE.PointsMaterial;
  private readonly snowTex: THREE.Texture | null;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ribbonRing: THREE.Group;
  private readonly shardNodes: Array<{ mesh: THREE.Mesh; baseAngle: number; orbitR: number; yBase: number }> = [];
  private readonly snowPositions: Float32Array;
  private readonly snowPhases: Float32Array;
  private readonly snowPosAttr: THREE.BufferAttribute;

  constructor(options: {
    x?: number;
    z?: number;
    radius?: number;
    duration?: number;
    looping?: boolean;
  } = {}) {
    this.radius = options.radius ?? 10.5;
    this.duration = options.duration ?? 2.4;
    this.looping = Boolean(options.looping);

    this.root = new THREE.Group();
    this.root.name = 'GlacialSquallVortexFX';
    this.root.position.set(options.x ?? 0, 0.08, options.z ?? 0);

    // 1. Custom GLSL swirling wyrm-rune ground vortex (replaces flat circle/ring)
    const groundGeo = new THREE.PlaneGeometry(this.radius * 2.1, this.radius * 2.1);
    groundGeo.rotateX(-Math.PI / 2);
    this.geometries.push(groundGeo);
    this.groundMat = createGlacialSquallGroundMaterial();
    const groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    groundMesh.name = 'GlacialSquallGroundVortex';
    groundMesh.frustumCulled = false;
    this.root.add(groundMesh);

    // 2. 4 ascending helical gale-frost ribbons
    this.ribbonMat = createFrostBreathRibbonMaterial(0x7dd3fc, 8.2);
    this.ribbonRing = new THREE.Group();
    this.ribbonRing.name = 'GlacialSquallRibbons';
    for (let i = 0; i < 4; i++) {
      const startAngle = (i / 4) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const steps = 18;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const r = this.radius * (0.28 + 0.64 * (1 - u * 0.45));
        const a = startAngle + u * Math.PI * 1.65;
        const y = 0.25 + u * 4.4;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 26, 0.16, 6, false);
      this.geometries.push(tubeGeo);
      const m = new THREE.Mesh(tubeGeo, this.ribbonMat);
      m.frustumCulled = false;
      this.ribbonRing.add(m);
    }
    this.root.add(this.ribbonRing);

    // 3. 8 orbiting Fresnel glacial shards caught in the squall
    const shardGeo = new THREE.OctahedronGeometry(0.24, 0);
    shardGeo.scale(0.58, 1.75, 0.58);
    this.geometries.push(shardGeo);
    this.shardMat = createSkaldVyrFrostCrystalMaterial({
      coreColor: 0x075985,
      midColor: 0x38bdf8,
      rimColor: 0xf0f9ff,
      opacity: 0.9,
      fresnelPower: 1.9,
      emissiveBoost: 1.35,
    });
    for (let i = 0; i < 8; i++) {
      const baseAngle = (i / 8) * Math.PI * 2;
      const orbitR = this.radius * (0.38 + (i % 3) * 0.18);
      const yBase = 0.7 + (i % 4) * 0.85;
      const mesh = new THREE.Mesh(shardGeo, this.shardMat);
      mesh.rotation.set(i * 0.5, baseAngle, 0.4);
      this.root.add(mesh);
      this.shardNodes.push({ mesh, baseAngle, orbitR, yBase });
    }

    // 4. Swirling snow/ice-crystal vortex particles
    const snowCount = 42;
    this.snowPositions = new Float32Array(snowCount * 3);
    this.snowPhases = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      this.snowPhases[i] = i / snowCount;
    }
    this.snowPosAttr = new THREE.BufferAttribute(this.snowPositions, 3);
    this.snowPosAttr.setUsage(THREE.DynamicDrawUsage);
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', this.snowPosAttr);
    this.geometries.push(snowGeo);

    this.snowTex = createSoftFrostParticleTexture();
    this.snowMat = new THREE.PointsMaterial({
      color: 0xdcf4ff,
      map: this.snowTex,
      size: this.snowTex ? 0.65 : 0.22,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const snowPoints = new THREE.Points(snowGeo, this.snowMat);
    snowPoints.name = 'GlacialSquallSnowPoints';
    snowPoints.frustumCulled = false;
    this.root.add(snowPoints);

    this.update(0.016);
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;

    const progress = this.looping
      ? (this.elapsed % this.duration) / this.duration
      : Math.min(1, this.elapsed / this.duration);

    const envelope = this.looping
      ? 1.0
      : Math.min(1, progress / 0.16) * (1 - Math.max(0, progress - 0.75) / 0.25);

    this.groundMat.uniforms.uTime.value = this.elapsed;
    this.groundMat.uniforms.uIntensity.value = envelope;
    this.ribbonMat.uniforms.uTime.value = this.elapsed;
    this.ribbonMat.uniforms.uIntensity.value = envelope;
    this.shardMat.uniforms.uTime.value = this.elapsed;

    this.ribbonRing.rotation.y += safeDt * 1.85;

    for (let i = 0; i < this.shardNodes.length; i++) {
      const s = this.shardNodes[i];
      const angle = s.baseAngle + this.elapsed * (2.2 + (i % 2) * 0.55);
      s.mesh.position.set(
        Math.cos(angle) * s.orbitR,
        s.yBase + Math.sin(this.elapsed * 3.1 + i) * 0.45,
        Math.sin(angle) * s.orbitR
      );
      s.mesh.rotation.x += safeDt * 2.4;
      s.mesh.rotation.y += safeDt * 3.1;
      s.mesh.scale.setScalar(Math.max(0.01, envelope));
    }

    const count = this.snowPhases.length;
    for (let i = 0; i < count; i++) {
      const cycle = (this.snowPhases[i] + this.elapsed * 0.48) % 1;
      const angle = i * 2.39996 + this.elapsed * (2.6 + (i % 3) * 0.4);
      const r = this.radius * (0.2 + 0.76 * (1 - cycle * 0.35));
      const idx = i * 3;
      this.snowPositions[idx] = Math.cos(angle) * r;
      this.snowPositions[idx + 1] = 0.25 + cycle * 4.6;
      this.snowPositions[idx + 2] = Math.sin(angle) * r;
    }
    this.snowPosAttr.needsUpdate = true;
    this.snowMat.opacity = 0.8 * envelope;

    return this.looping || this.elapsed < this.duration;
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.groundMat.dispose();
    this.ribbonMat.dispose();
    this.shardMat.dispose();
    this.snowMat.dispose();
    this.snowTex?.dispose();
  }
}

interface ShatterShardState {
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
 * Dragonslayer Ballista Harpoon-Stagger shatter burst:
 * - Expanding custom GLSL gilded-spark -> frost-fracture shockwave ring
 * - Tumbling Fresnel hoarfrost armor plate shards bursting outward
 * - Embedded gilded ballista harpoon bolt flash & frost-mist puff
 */
export class HarpoonStaggerShatterFX implements TransientSkaldVyrFX {
  public readonly root: THREE.Group;
  private readonly duration = 0.92;
  private elapsed = 0;

  private readonly groundShockMat: THREE.ShaderMaterial;
  private readonly impactShockMat: THREE.ShaderMaterial;
  private readonly shardMat: THREE.ShaderMaterial;
  private readonly harpoonShaftMat: THREE.MeshStandardMaterial;
  private readonly harpoonTipMat: THREE.MeshStandardMaterial;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly mistTex: THREE.Texture | null;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly shards: ShatterShardState[] = [];
  private readonly harpoonGroup: THREE.Group;
  private readonly mistPositions: Float32Array;
  private readonly mistVels: Float32Array;
  private readonly mistPosAttr: THREE.BufferAttribute;

  constructor(x = 0, y = 2.6, z = 0, scale = 1.0) {
    this.root = new THREE.Group();
    this.root.name = 'HarpoonStaggerShatterFX';
    this.root.position.set(x, y, z);

    // 1. Ground-projected radial frost-fracture shockwave
    const groundGeo = new THREE.PlaneGeometry(8.2 * scale, 8.2 * scale);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.translate(0, -Math.max(0, y - 0.1), 0);
    this.geometries.push(groundGeo);
    this.groundShockMat = createHarpoonStaggerShockMaterial();
    const groundMesh = new THREE.Mesh(groundGeo, this.groundShockMat);
    groundMesh.frustumCulled = false;
    this.root.add(groundMesh);

    // 2. Chest-height impact shock ring facing outward
    const impactGeo = new THREE.PlaneGeometry(4.8 * scale, 4.8 * scale);
    this.geometries.push(impactGeo);
    this.impactShockMat = createHarpoonStaggerShockMaterial();
    const impactMesh = new THREE.Mesh(impactGeo, this.impactShockMat);
    impactMesh.rotation.x = -0.35;
    impactMesh.frustumCulled = false;
    this.root.add(impactMesh);

    // 3. Ballista harpoon bolt flash (gold/amber Dragonslayer Ballista signature)
    this.harpoonGroup = new THREE.Group();
    this.harpoonGroup.name = 'HarpoonImpactBolt';
    const shaftGeo = new THREE.CylinderGeometry(0.055 * scale, 0.065 * scale, 2.3 * scale, 8);
    shaftGeo.rotateX(Math.PI / 2);
    const tipGeo = new THREE.ConeGeometry(0.16 * scale, 0.46 * scale, 6);
    tipGeo.rotateX(-Math.PI / 2);
    tipGeo.translate(0, 0, -1.25 * scale);
    this.geometries.push(shaftGeo, tipGeo);

    this.harpoonShaftMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0xfacc15,
      emissiveIntensity: 1.45,
      metalness: 0.72,
      roughness: 0.25,
      transparent: true,
      opacity: 0.95,
    });
    this.harpoonTipMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.8,
      metalness: 0.85,
      roughness: 0.18,
      transparent: true,
      opacity: 0.95,
    });
    this.harpoonGroup.add(
      new THREE.Mesh(shaftGeo, this.harpoonShaftMat),
      new THREE.Mesh(tipGeo, this.harpoonTipMat)
    );
    this.harpoonGroup.rotation.set(0.28, 0.35, 0);
    this.root.add(this.harpoonGroup);

    // 4. 14 tumbling hoarfrost armor shards
    const shardGeo = new THREE.OctahedronGeometry(0.24 * scale, 0);
    shardGeo.scale(0.75, 1.55, 0.45);
    this.geometries.push(shardGeo);
    this.shardMat = createSkaldVyrFrostCrystalMaterial({
      coreColor: 0x0c4a6e,
      midColor: 0x38bdf8,
      rimColor: 0xf0f9ff,
      opacity: 0.95,
      fresnelPower: 1.75,
      emissiveBoost: 1.45,
    });

    const shardCount = 14;
    for (let i = 0; i < shardCount; i++) {
      const a = (i / shardCount) * Math.PI * 2 + (i % 3) * 0.18;
      const spd = (3.4 + (i % 5) * 0.95) * scale;
      const baseScale = 0.65 + (i % 4) * 0.22;
      const mesh = new THREE.Mesh(shardGeo, this.shardMat);
      mesh.scale.setScalar(baseScale);
      mesh.rotation.set(i * 0.7, a, i * 0.4);
      this.root.add(mesh);
      this.shards.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: (2.2 + (i % 4) * 0.95) * scale,
        vz: Math.sin(a) * spd,
        rx: (i % 2 === 0 ? 1 : -1) * (6.5 + (i % 3) * 2.2),
        ry: (i % 3 === 0 ? 1 : -1) * (7.2 + (i % 4) * 1.8),
        rz: (i % 2 === 1 ? 1 : -1) * (5.5 + (i % 5) * 1.6),
        baseScale,
      });
    }

    // 5. Shattered frost-mist particles
    const mistCount = 28;
    this.mistPositions = new Float32Array(mistCount * 3);
    this.mistVels = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      const a = (i / mistCount) * Math.PI * 2;
      const spd = (1.8 + (i % 5) * 0.65) * scale;
      this.mistPositions[i * 3] = Math.cos(a) * 0.25 * scale;
      this.mistPositions[i * 3 + 1] = ((i % 3) - 1) * 0.2 * scale;
      this.mistPositions[i * 3 + 2] = Math.sin(a) * 0.25 * scale;
      this.mistVels[i * 3] = Math.cos(a) * spd;
      this.mistVels[i * 3 + 1] = (0.8 + (i % 4) * 0.55) * scale;
      this.mistVels[i * 3 + 2] = Math.sin(a) * spd;
    }
    this.mistPosAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    this.mistPosAttr.setUsage(THREE.DynamicDrawUsage);
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', this.mistPosAttr);
    this.geometries.push(mistGeo);

    this.mistTex = createSoftFrostParticleTexture();
    this.mistMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      map: this.mistTex,
      size: (this.mistTex ? 0.92 : 0.28) * scale,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mistPoints = new THREE.Points(mistGeo, this.mistMat);
    mistPoints.frustumCulled = false;
    this.root.add(mistPoints);

    this.update(0.016);
  }

  public update(dt: number): boolean {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;
    const progress = Math.min(1, this.elapsed / this.duration);

    this.groundShockMat.uniforms.uProgress.value = progress;
    this.impactShockMat.uniforms.uProgress.value = progress;
    this.shardMat.uniforms.uTime.value = this.elapsed;

    // Harpoon bolt embeds briefly then fades cleanly
    const boltAlpha = 1 - Math.max(0, progress - 0.45) / 0.55;
    this.harpoonShaftMat.opacity = boltAlpha;
    this.harpoonTipMat.opacity = boltAlpha;
    this.harpoonGroup.visible = boltAlpha > 0.02;

    const shrink = Math.max(0.01, 1 - Math.max(0, progress - 0.5) / 0.5);
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      s.vy -= 13.5 * safeDt;
      s.mesh.position.x += s.vx * safeDt;
      s.mesh.position.y += s.vy * safeDt;
      s.mesh.position.z += s.vz * safeDt;
      s.mesh.rotation.x += s.rx * safeDt;
      s.mesh.rotation.y += s.ry * safeDt;
      s.mesh.rotation.z += s.rz * safeDt;
      s.mesh.scale.setScalar(s.baseScale * shrink);
    }

    const drag = Math.max(0, 1 - safeDt * 2.8);
    const count = this.mistPositions.length / 3;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      this.mistVels[idx] *= drag;
      this.mistVels[idx + 1] *= drag;
      this.mistVels[idx + 2] *= drag;
      this.mistPositions[idx] += this.mistVels[idx] * safeDt;
      this.mistPositions[idx + 1] += this.mistVels[idx + 1] * safeDt;
      this.mistPositions[idx + 2] += this.mistVels[idx + 2] * safeDt;
    }
    this.mistPosAttr.needsUpdate = true;
    this.mistMat.opacity = (1 - progress) * 0.9;

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.groundShockMat.dispose();
    this.impactShockMat.dispose();
    this.shardMat.dispose();
    this.harpoonShaftMat.dispose();
    this.harpoonTipMat.dispose();
    this.mistMat.dispose();
    this.mistTex?.dispose();
  }
}
