import * as THREE from 'three';
import {
  FOW_FRAGMENT_APPLY,
  FOW_FRAGMENT_PARS,
  FOW_VERTEX_PARS,
  FOW_VERTEX_PROJECT,
  SHARED_FOW_UNIFORMS,
} from '../art/GroundSurfaces';

/**
 * Custom GLSL ShaderMaterials for Tile Special Spots & Environmental VFX.
 *
 * Enforces STYLE_AND_FEEL.md §4 (Zero Flat Primitive Stand-Ins):
 * - All ground halos, hazards, puddles, steam plumes, scouting wavefronts,
 *   launch telegraphs, launch arcs, and slipstream chevron rings use procedural
 *   GLSL shaders with organic noise, radial/Fresnel falloff, and world-space FoW.
 * - Callers own returned materials and must `.dispose()` them on feature/tile teardown.
 */

const COMMON_GLSL_NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.123);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm2(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += vnoise(p) * amp;
    p = p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}
`;

const STANDARD_GROUND_VERT = /* glsl */ `
varying vec2 vUv;
${FOW_VERTEX_PARS}
void main() {
  vUv = uv;
  vec3 transformed = position;
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  ${FOW_VERTEX_PROJECT}
}
`;

const PLUME_VERT = /* glsl */ `
uniform float uTime;
uniform float uErupt;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
${FOW_VERTEX_PARS}
void main() {
  vUv = uv;
  vec3 transformed = position;
  float billow = sin(uv.y * 8.0 - uTime * 7.5 + position.x * 2.5) * 0.14 * uv.y * (0.35 + uErupt * 0.85);
  transformed.x += normal.x * billow;
  transformed.z += normal.z * billow;
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
  ${FOW_VERTEX_PROJECT}
}
`;

function makeFowUniforms(): Record<string, THREE.IUniform> {
  return {
    uFowTex: SHARED_FOW_UNIFORMS.uFowTex,
    uFowWorldHalf: SHARED_FOW_UNIFORMS.uFowWorldHalf,
    uFowWorldSpan: SHARED_FOW_UNIFORMS.uFowWorldSpan,
  };
}

// ---- 1. Kettle-Whistle Boiler Vent Grate & Steam Plume (`rhythmic_hazard`, `steam_vent`) ----

const BOILER_VENT_GRATE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uTelegraph;
uniform float uErupt;
uniform float uOpacity;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float ang = atan(p.y, p.x);
  float n = fbm2(p * 3.8 + vec2(uTime * 0.65, -uTime * 0.45));

  // Concentric iron grate bars & glowing furnace slots
  float spokes = smoothstep(0.68, 0.85, abs(sin(ang * 4.0)));
  float grateRing = smoothstep(0.42, 0.48, r) * (1.0 - smoothstep(0.54, 0.60, r));
  float grateMask = clamp(1.0 - max(spokes * 0.55, grateRing * 0.6) * (1.0 - smoothstep(0.7, 0.95, r)), 0.15, 1.0);

  // Expanding telegraph hazard border + boiling interior wisps
  float borderRing = smoothstep(0.72, 0.86, r) * (1.0 - smoothstep(0.90, 0.99, r));
  float telegraphSweep = smoothstep(0.0, 1.0, uTelegraph) * (0.45 + 0.55 * sin(uTime * 16.0 - r * 10.0));
  float coreGlow = (1.0 - smoothstep(0.0, 0.82, r)) * (0.55 + n * 0.55);

  vec3 idleBrass = vec3(0.76, 0.54, 0.24);
  vec3 warnAmber = vec3(0.98, 0.56, 0.14);
  vec3 scaldSteam = vec3(0.92, 0.96, 1.0);

  vec3 outgoingLight = mix(idleBrass * 0.55, warnAmber, clamp(uTelegraph * 1.15, 0.0, 1.0));
  outgoingLight = mix(outgoingLight, scaldSteam, clamp(uErupt * (0.65 + n * 0.45), 0.0, 1.0));
  outgoingLight *= grateMask;
  outgoingLight += warnAmber * borderRing * (0.4 + telegraphSweep * 0.9);

  float alpha = (borderRing * (0.35 + uTelegraph * 0.55 + uErupt * 0.45) + coreGlow * (0.22 + uTelegraph * 0.42 + uErupt * 0.62)) * uOpacity;
  alpha *= (1.0 - smoothstep(0.88, 1.0, r));
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.92));
}
`;

export function createBoilerVentGrateMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uTelegraph: { value: 0 },
      uErupt: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: BOILER_VENT_GRATE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

const BOILER_STEAM_PLUME_FRAG = /* glsl */ `
uniform float uTime;
uniform float uErupt;
uniform float uOpacity;
uniform vec3 uCoreColor;
uniform vec3 uRimColor;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.45);
  float n1 = fbm2(vec2(vUv.x * 5.0, vUv.y * 3.5 - uTime * 2.8));
  float n2 = vnoise(vec2(vUv.x * 10.0 + uTime * 0.9, vUv.y * 6.0 - uTime * 4.2));
  float billow = n1 * 0.65 + n2 * 0.35;

  float vertFade = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  vec3 outgoingLight = mix(uCoreColor, uRimColor, clamp(vUv.y * 0.75 + fresnel * 0.45, 0.0, 1.0));
  outgoingLight *= (0.75 + billow * 0.55);

  float alpha = vertFade * smoothstep(0.22, 0.78, billow) * (0.45 + fresnel * 0.45) * uOpacity * (0.25 + uErupt * 0.85);
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.85));
}
`;

export function createBoilerSteamPlumeMaterial(
  coreHex = 0xfdba74,
  rimHex = 0xf1f5f9
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uErupt: { value: 1 },
      uOpacity: { value: 0.9 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
    },
    vertexShader: PLUME_VERT,
    fragmentShader: BOILER_STEAM_PLUME_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// ---- 2. Swirling Emerald Alchemy Froth & Chime Rings (`alchemy_vat`, `bargain_kiosk`) --------

const ALCHEMY_FROTH_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uPulse;
uniform vec3 uDeepColor;
uniform vec3 uFrothColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);

  // Domain-warped organic splash perimeter
  float edgeNoise = fbm2(vec2(cos(ang), sin(ang)) * 2.2 + vec2(uTime * 0.3, -uTime * 0.25)) * 0.16;
  float rr = r - edgeNoise;
  if (rr > 0.96) discard;

  vec2 swirlUv = vec2(
    p.x * cos(r * 2.4 - uTime * 1.1) - p.y * sin(r * 2.4 - uTime * 1.1),
    p.x * sin(r * 2.4 - uTime * 1.1) + p.y * cos(r * 2.4 - uTime * 1.1)
  );
  float swirl = fbm2(swirlUv * 3.4 + vec2(uTime * 0.4, -uTime * 0.35));
  float bubbles = smoothstep(0.68, 0.86, vnoise(p * 11.0 + vec2(0.0, uTime * 1.6)));
  float chimeRing = smoothstep(0.62, 0.78, rr) * (1.0 - smoothstep(0.82, 0.94, rr));

  vec3 outgoingLight = mix(uDeepColor, uFrothColor, smoothstep(0.28, 0.78, swirl));
  outgoingLight += uFrothColor * bubbles * 0.55;
  outgoingLight += vec3(0.85, 1.0, 0.88) * chimeRing * (0.45 + uPulse * 0.65);

  float alpha = (1.0 - smoothstep(0.72, 0.96, rr)) * (0.52 + swirl * 0.32 + chimeRing * 0.35) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.9));
}
`;

export function createAlchemyFrothMaterial(
  deepHex = 0x0f766e,
  frothHex = 0x5eead4
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uOpacity: { value: 0.9 },
      uPulse: { value: 0 },
      uDeepColor: { value: new THREE.Color(deepHex) },
      uFrothColor: { value: new THREE.Color(frothHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: ALCHEMY_FROTH_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// ---- 3. Molten Slag Crust & Ember Pool (`tippable_brazier`, `slag_crucible`) -----------------

const MOLTEN_SLAG_POOL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uCrustColor;
uniform vec3 uLavaColor;
uniform vec3 uHotColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float edge = fbm2(vec2(cos(ang), sin(ang)) * 2.5 + uTime * 0.15) * 0.18;
  float rr = r - edge;
  if (rr > 0.95) discard;

  float n1 = fbm2(p * 4.2 + vec2(uTime * 0.28, -uTime * 0.22));
  float n2 = fbm2(p * 7.5 - vec2(uTime * 0.45, uTime * 0.32));
  float fissure = abs(n1 - 0.5) * 2.0;
  float magmaVeins = 1.0 - smoothstep(0.06, 0.34, fissure);
  float emberPulse = 0.78 + 0.22 * sin(uTime * 7.5 + n2 * 6.28);

  vec3 outgoingLight = mix(uCrustColor, uLavaColor, magmaVeins * 0.92 + n2 * 0.25);
  outgoingLight = mix(outgoingLight, uHotColor, pow(magmaVeins, 2.2) * emberPulse);

  float rimFade = 1.0 - smoothstep(0.68, 0.95, rr);
  float alpha = rimFade * (0.68 + magmaVeins * 0.32) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.94));
}
`;

export function createMoltenSlagPoolMaterial(
  crustHex = 0x2a1814,
  lavaHex = 0xf97316,
  hotHex = 0xfef08a
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uOpacity: { value: 0.92 },
      uCrustColor: { value: new THREE.Color(crustHex) },
      uLavaColor: { value: new THREE.Color(lavaHex) },
      uHotColor: { value: new THREE.Color(hotHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: MOLTEN_SLAG_POOL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// ---- 4. Foaming Caustic Brine Wave (`tidal_sluice`) -----------------------------------------

const CAUSTIC_BRINE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uDeepTeal;
uniform vec3 uFoamColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float surge = sin((vUv.y * 5.0 - uTime * 4.8) + fbm2(p * 3.5) * 2.2);
  float caustics = smoothstep(0.52, 0.86, fbm2(p * 5.5 + vec2(uTime * 0.6, -uTime * 1.4)));
  float crest = smoothstep(0.35, 0.85, vUv.y) * smoothstep(0.1, 0.8, surge * 0.5 + 0.5);

  vec3 outgoingLight = mix(uDeepTeal, uFoamColor, clamp(caustics * 0.65 + crest * 0.72, 0.0, 1.0));
  float alpha = (1.0 - smoothstep(0.7, 1.0, r)) * (0.48 + crest * 0.42 + caustics * 0.18) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.9));
}
`;

export function createCausticBrineWaveMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uOpacity: { value: 0.9 },
      uDeepTeal: { value: new THREE.Color(0x0f766e) },
      uFoamColor: { value: new THREE.Color(0x99f6e4) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: CAUSTIC_BRINE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// ---- 5. Feathered Radial Scouting Wavefront (`scout_bell`, `signal_beacon`) -----------------

const SCOUT_WAVEFRONT_FRAG = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec3 uRimColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float ang = atan(p.y, p.x);
  float front = mix(0.14, 0.96, uProgress);
  float mainWave = exp(-pow((r - front) * 14.0, 2.0));
  float echoWave = exp(-pow((r - max(0.08, front - 0.22)) * 18.0, 2.0)) * 0.55;
  float compassTicks = smoothstep(0.82, 0.95, abs(sin(ang * 8.0))) * smoothstep(0.75, 0.95, r);
  float shimmer = 0.8 + 0.2 * fbm2(p * 6.0 + uTime * 1.4);

  vec3 outgoingLight = mix(uColor, uRimColor, clamp(mainWave + compassTicks * 0.6, 0.0, 1.0)) * shimmer;
  float fade = 1.0 - smoothstep(0.78, 1.0, uProgress);
  float alpha = (mainWave * 0.85 + echoWave * 0.45 + compassTicks * 0.28) * fade * uOpacity * (1.0 - smoothstep(0.92, 1.0, r));
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.9));
}
`;

export function createScoutingWavefrontMaterial(
  colorHex = 0x38bdf8,
  rimHex = 0xfef08a
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0.9 },
      uColor: { value: new THREE.Color(colorHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: SCOUT_WAVEFRONT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---- 6. 0.6s Launch Landing Telegraph & Parabolic Launch Arc (`terrain_gizmo`) --------------

const LAUNCH_TELEGRAPH_FRAG = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uOpacity;
uniform vec3 uBrassColor;
uniform vec3 uAccentColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float ang = atan(p.y, p.x);
  float outerRing = smoothstep(0.80, 0.88, r) * (1.0 - smoothstep(0.92, 0.99, r));
  float shrinkRadius = mix(0.92, 0.22, clamp(uProgress, 0.0, 1.0));
  float convergeRing = exp(-pow((r - shrinkRadius) * 18.0, 2.0));
  float crossTicks = smoothstep(0.92, 0.98, abs(cos(ang * 2.0))) * smoothstep(0.35, 0.85, r) * (1.0 - smoothstep(0.85, 0.95, r));
  float centerRune = (1.0 - smoothstep(0.18, 0.34, r)) * (0.45 + 0.35 * sin(uTime * 8.0));

  vec3 outgoingLight = mix(uBrassColor, uAccentColor, clamp(convergeRing + centerRune * 0.7, 0.0, 1.0));
  float alpha = (outerRing * 0.72 + convergeRing * 0.85 + crossTicks * 0.55 + centerRune * 0.45) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.92));
}
`;

export function createLaunchTelegraphMaterial(
  brassHex = 0xd9a441,
  accentHex = 0x5eead4
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0.85 },
      uBrassColor: { value: new THREE.Color(brassHex) },
      uAccentColor: { value: new THREE.Color(accentHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: LAUNCH_TELEGRAPH_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

const LAUNCH_ARC_RIBBON_FRAG = /* glsl */ `
uniform float uTime;
uniform float uActive;
uniform float uOpacity;
uniform vec3 uBaseColor;
uniform vec3 uStreakColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}

void main() {
  // vUv.x runs 0..1 along arc from pad to landing apron; vUv.y runs 0..1 across width
  float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(0.0, 0.45, across);
  float endsFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));

  float chevPhase = fract(vUv.x * 5.0 - uTime * (1.4 + uActive * 3.2) - abs(vUv.y - 0.5) * 1.1);
  float chevron = smoothstep(0.45, 0.72, chevPhase) * (1.0 - smoothstep(0.78, 0.94, chevPhase));

  vec3 outgoingLight = mix(uBaseColor, uStreakColor, chevron);
  float alpha = edgeMask * endsFade * (0.18 + chevron * (0.48 + uActive * 0.42)) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.92));
}
`;

export function createLaunchArcRibbonMaterial(
  baseHex = 0xd9a441,
  streakHex = 0x7dd3fc
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uActive: { value: 0 },
      uOpacity: { value: 0.78 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uStreakColor: { value: new THREE.Color(streakHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: LAUNCH_ARC_RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---- 7. Inked-Brass Directional Chevron Slipstream Ring (`directional_vane`) ----------------

const SLIPSTREAM_CHEVRON_FRAG = /* glsl */ `
uniform float uTime;
uniform float uDirection; // +1.0 = CW, -1.0 = CCW
uniform float uOpacity;
uniform vec3 uBrassColor;
uniform vec3 uWindColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r < 0.56 || r > 1.0) discard;

  float band = (r - 0.56) / 0.44; // 0..1 across ring width
  float bandFade = smoothstep(0.0, 0.16, band) * (1.0 - smoothstep(0.84, 1.0, band));

  float ang = atan(p.y, p.x); // -pi..pi
  // Chevron V-offset points along uDirection
  float chevronCoord = ang * 6.0 / 6.2831853 * 6.0 - uTime * 1.85 * uDirection - abs(band - 0.5) * 1.45 * uDirection;
  float cPhase = fract(chevronCoord);
  float chevron = smoothstep(0.32, 0.52, cPhase) * (1.0 - smoothstep(0.68, 0.86, cPhase));
  float rimInlay = smoothstep(0.06, 0.12, band) * (1.0 - smoothstep(0.14, 0.2, band))
                 + smoothstep(0.80, 0.86, band) * (1.0 - smoothstep(0.88, 0.94, band));

  vec3 outgoingLight = mix(uBrassColor, uWindColor, chevron * 0.85);
  float alpha = (bandFade * (0.14 + chevron * 0.56) + rimInlay * 0.42) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.85));
}
`;

export function createSlipstreamChevronRingMaterial(
  brassHex = 0xc9963e,
  windHex = 0x6ee7b7
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uDirection: { value: 1.0 },
      uOpacity: { value: 0.72 },
      uBrassColor: { value: new THREE.Color(brassHex) },
      uWindColor: { value: new THREE.Color(windHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: SLIPSTREAM_CHEVRON_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// ---- 8. Feathered Perimeter & Interactive Brass Shimmer Aura --------------------------------

const PERIMETER_AURA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uInnerBand;
uniform float uPulseSpeed;
uniform vec3 uPrimaryColor;
uniform vec3 uAccentColor;
varying vec2 vUv;
${FOW_FRAGMENT_PARS}
${COMMON_GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float ang = atan(p.y, p.x);
  float n = fbm2(p * 3.2 + vec2(uTime * 0.25, -uTime * 0.2));
  float ring = smoothstep(uInnerBand - 0.08, uInnerBand + 0.03, r) * (1.0 - smoothstep(0.92, 1.0, r));
  float filigree = 0.72 + 0.28 * sin(ang * 12.0 + uTime * uPulseSpeed);
  float pulse = 0.82 + 0.18 * sin(uTime * uPulseSpeed);
  float innerMist = (1.0 - smoothstep(0.0, uInnerBand, r)) * n * 0.16;

  vec3 outgoingLight = mix(uPrimaryColor, uAccentColor, clamp(n * 0.65 + (filigree - 0.72) * 1.4, 0.0, 1.0));
  float alpha = (ring * filigree * pulse + innerMist) * uOpacity;
  if (alpha < 0.01) discard;

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, clamp(alpha, 0.0, 0.85));
}
`;

export function createPerimeterAuraMaterial(
  primaryHex: number,
  accentHex: number,
  opacity = 0.45,
  innerBand = 0.82,
  pulseSpeed = 2.6
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...makeFowUniforms(),
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uInnerBand: { value: innerBand },
      uPulseSpeed: { value: pulseSpeed },
      uPrimaryColor: { value: new THREE.Color(primaryHex) },
      uAccentColor: { value: new THREE.Color(accentHex) },
    },
    vertexShader: STANDARD_GROUND_VERT,
    fragmentShader: PERIMETER_AURA_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Builds a parabolic 3D ribbon geometry from `(0, 0.25, 0)` to `(dx, 0.25, dz)` peaking at `arcHeight`. */
export function buildLaunchArcRibbonGeometry(
  dx: number,
  dz: number,
  arcHeight = 3.2,
  halfWidth = 0.55,
  segments = 18
): THREE.BufferGeometry {
  const len = Math.max(0.001, Math.hypot(dx, dz));
  // Perpendicular vector in XZ
  const px = (-dz / len) * halfWidth;
  const pz = (dx / len) * halfWidth;

  const positions = new Float32Array((segments + 1) * 2 * 3);
  const uvs = new Float32Array((segments + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = dx * t;
    const z = dz * t;
    const y = 0.24 + 4 * arcHeight * t * (1 - t);

    const v0 = i * 2;
    const v1 = v0 + 1;
    positions[v0 * 3] = x - px;
    positions[v0 * 3 + 1] = y;
    positions[v0 * 3 + 2] = z - pz;
    positions[v1 * 3] = x + px;
    positions[v1 * 3 + 1] = y;
    positions[v1 * 3 + 2] = z + pz;

    uvs[v0 * 2] = t;
    uvs[v0 * 2 + 1] = 0;
    uvs[v1 * 2] = t;
    uvs[v1 * 2 + 1] = 1;

    if (i < segments) {
      const a = v0;
      const b = v1;
      const c = v0 + 2;
      const d = v1 + 2;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
