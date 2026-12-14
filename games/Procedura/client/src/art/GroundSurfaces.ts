import * as THREE from 'three';
import {
  FOW_WORLD_HALF,
  FOW_WORLD_SPAN,
} from '../../../shared/fow';
import { BiomeType, DeckThemeId, PlayableBiome } from '../../../shared/protocol';
import { getCardById } from '../../../shared/themedDecks';
import {
  type DeckBiomePbrTextures,
  PLAYABLE_BIOMES,
  PainterlyTextures,
  TEXTURE_RESOLUTION,
} from './PainterlyTextures';

/**
 * Painterly layered ground.
 *
 * Five 1024x1024 surfaces (the 4 playable biomes for the active World Deck plus worn path dirt)
 * are packed into two texture arrays: colour, and "NRH" (normal slope in R/G, roughness in B,
 * height in A). In the browser, layers 0..3 stream from `/textures/<deck>/<biome>/{diffuse,normal,roughness}.webp`,
 * while headless Node tests receive crisp 1024px procedural fallbacks synchronously.
 */

// ---- Tunables -------------------------------------------------------------------------------
/** Texture resolution per layer (pixels). */
const SURFACE_SIZE = TEXTURE_RESOLUTION; // 1024
/** World units covered by one repeat of the ground texture. */
export const GROUND_TEXTURE_WORLD_SPAN = 11;

export const GROUND_LAYER = {
  moss: 0,
  crypt: 1,
  cobble: 2,
  flagstone: 3,
  dirt: 4,
} as const;
export const GROUND_LAYER_COUNT = 5;

const BIOME_TO_LAYER: Record<PlayableBiome, number> = {
  whispering_forest: GROUND_LAYER.moss,
  mossy_cavern: GROUND_LAYER.crypt,
  ruined_market: GROUND_LAYER.cobble,
  sunken_courtyard: GROUND_LAYER.flagstone,
};

/** Which painted surface each biome stands on (dirt is reserved for worn paths). */
export function groundLayerForBiome(biome: BiomeType): number {
  switch (biome) {
    case 'whispering_forest':
      return GROUND_LAYER.moss;
    case 'mossy_cavern':
    case 'boss_transition':
    case 'waterfall':
      return GROUND_LAYER.crypt;
    case 'ruined_market':
    case 'drawbridge':
      return GROUND_LAYER.cobble;
    case 'sunken_courtyard':
    case 'fountain':
    case 'zeppelin_zone':
      return GROUND_LAYER.flagstone;
  }
}

// ---- Deck palettes --------------------------------------------------------------------------
// Per-deck ground tint wash (Q3 + M-19 + STYLE_AND_FEEL.md):
// - emerald_weald: green-gold lush woodland
// - ironpeak_delve: cool desaturated slate ground (paired with warm ember key light)
// - frostpeak_spire: glacial slate / ice
// - sunken_empire: teal-and-gilt accent
const DECK_PALETTES: Record<DeckThemeId, [number, number, number]> = {
  emerald_weald: [1.04, 1.07, 0.88],
  ironpeak_delve: [0.85, 0.88, 0.95],
  frostpeak_spire: [0.86, 1.0, 1.16],
  sunken_empire: [0.94, 1.06, 0.99],
};
const deckByCard = new Map<string, DeckThemeId | null>();
/** The match's locked deck (from WorldSnapshot.lockedDeckId). Card lookups are scoped to it once set. */
let matchDeckId: DeckThemeId | null = null;

/** Called on every snapshot. Scopes tile tints, ground PBR textures, and landmarks to the locked deck (Q3). */
export function setMatchDeckId(id: DeckThemeId | null): void {
  if (id === matchDeckId) return;
  matchDeckId = id;
  deckByCard.clear();
  if (id) {
    GroundSurfaces.setActiveDeck(id);
  }
}

export function getMatchDeckId(): DeckThemeId | null {
  return matchDeckId;
}

/**
 * Which deck a tile's card belongs to. Once a deck is locked this only searches that deck, so a card
 * from another deck resolves to null and fails loudly. Before the vote (lobby preview) it searches all decks.
 */
export function deckIdForCard(cardId: string): DeckThemeId | null {
  let deck = deckByCard.get(cardId);
  if (deck === undefined) {
    const card = matchDeckId ? getCardById(matchDeckId, cardId) : getCardById(cardId);
    deck = card?.deckId ?? null;
    deckByCard.set(cardId, deck);
  }
  return deck;
}

/** Structural tiles kept in the 19-tile Crucible architecture (C-09: legacy vertical-spine prefixes excluded). */
const STRUCTURAL_CARD_PREFIXES = ['fountain_', 'spine_drawbridge'];
export const STRUCTURAL_PALETTE: readonly [number, number, number] = [1, 1, 1];

let deckFallbackLogged = false;

function isDevBuild(): boolean {
  return (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
}

/** Test hook: forget that [DECK_FALLBACK] was already logged. */
export function resetDeckFallbackLogForTests(): void {
  deckFallbackLogged = false;
}

/**
 * Colour wash for a deck id. An unknown or missing deck never falls back silently (Q3):
 * dev builds throw; production logs `[DECK_FALLBACK]` once and uses the Emerald palette.
 */
export function deckPaletteForDeck(
  deck: string | null | undefined,
  out: THREE.Color,
  dev: boolean = isDevBuild()
): THREE.Color {
  if (deck && Object.prototype.hasOwnProperty.call(DECK_PALETTES, deck)) {
    const p = DECK_PALETTES[deck as DeckThemeId];
    return out.setRGB(p[0], p[1], p[2]);
  }
  if (dev) throw new Error(`[DECK_FALLBACK] unknown deck id "${String(deck)}" (no silent substitution)`);
  if (!deckFallbackLogged) {
    deckFallbackLogged = true;
    console.error('[DECK_FALLBACK]', { requested: deck ?? null, used: 'emerald_weald' });
  }
  const e = DECK_PALETTES.emerald_weald;
  return out.setRGB(e[0], e[1], e[2]);
}

/** Colour wash for the deck a tile's card came from. Fountain and Drawbridge Crucible tiles use the named structural wash. */
export function deckPaletteForCard(cardId: string, out: THREE.Color): THREE.Color {
  if (STRUCTURAL_CARD_PREFIXES.some((pre) => cardId.startsWith(pre))) {
    return out.setRGB(STRUCTURAL_PALETTE[0], STRUCTURAL_PALETTE[1], STRUCTURAL_PALETTE[2]);
  }
  return deckPaletteForDeck(deckIdForCard(cardId), out);
}

/** Gentle colour wash multiplied over the painted surface so each biome keeps its own mood. */
export function groundTintForBiome(biome: BiomeType, out: THREE.Color): THREE.Color {
  switch (biome) {
    case 'whispering_forest':
      return out.setRGB(1.0, 1.02, 0.96);
    case 'mossy_cavern':
      return out.setRGB(0.92, 0.97, 1.06);
    case 'ruined_market':
      return out.setRGB(1.08, 1.0, 0.9);
    case 'sunken_courtyard':
      return out.setRGB(0.9, 1.05, 1.0);
    case 'fountain':
      return out.setRGB(1.1, 1.02, 0.9);
    case 'drawbridge':
      return out.setRGB(1.04, 0.96, 0.86);
    // C-09: legacy vertical-spine biomes carry no special spine tint
    case 'waterfall':
    case 'boss_transition':
    case 'zeppelin_zone':
      return out.setRGB(1.0, 1.0, 1.0);
  }
}

// ---- Tileable noise helpers (exported for WorldProps & procedural detail) -------------------
function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function wrap(i: number, period: number): number {
  return ((i % period) + period) % period;
}

function valueNoise(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const xa = wrap(x0, period);
  const xb = wrap(x0 + 1, period);
  const ya = wrap(y0, period);
  const yb = wrap(y0 + 1, period);
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal noise in 0..1 over u,v in 0..1, seamless at the edges. */
export function fbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(u * period, v * period, period, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

// ---- Shared 3-state Fog of War Shader Uniforms & Injection --------------------------------
export interface FowShaderUniforms {
  uFowTex: { value: THREE.Texture };
  uFowWorldHalf: { value: number };
  uFowWorldSpan: { value: number };
}

function createDefaultFullVisionFowTexture(): THREE.DataTexture {
  const data = new Uint8Array(new ArrayBuffer(4));
  // R = 255 (explored), G = 255 (active vision), B = 0 (corrupt), A = 255
  data[0] = 255;
  data[1] = 255;
  data[2] = 0;
  data[3] = 255;
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

const DEFAULT_FOW_TEXTURE: THREE.DataTexture = createDefaultFullVisionFowTexture();

export const SHARED_FOW_UNIFORMS: FowShaderUniforms = {
  uFowTex: { value: DEFAULT_FOW_TEXTURE },
  uFowWorldHalf: { value: FOW_WORLD_HALF },
  uFowWorldSpan: { value: FOW_WORLD_SPAN },
};

/** Bind the live MistFogSystem 112x112 FoW DataTexture to all world materials. */
export function setGlobalFowTexture(
  tex: THREE.Texture | null,
  worldHalf = FOW_WORLD_HALF,
  worldSpan = FOW_WORLD_SPAN
): void {
  SHARED_FOW_UNIFORMS.uFowTex.value = tex ?? DEFAULT_FOW_TEXTURE;
  SHARED_FOW_UNIFORMS.uFowWorldHalf.value = worldHalf;
  SHARED_FOW_UNIFORMS.uFowWorldSpan.value = worldSpan;
}

/** Restore the full-vision 1x1 fallback texture when a matching MistFogSystem disposes. */
export function clearGlobalFowTextureIfMatch(tex: THREE.Texture): void {
  if (SHARED_FOW_UNIFORMS.uFowTex.value === tex) {
    SHARED_FOW_UNIFORMS.uFowTex.value = DEFAULT_FOW_TEXTURE;
  }
}

export const FOW_VERTEX_PARS = /* glsl */ `
varying vec2 vFowWorldXZ;`;

export const FOW_VERTEX_PROJECT = /* glsl */ `
{
  vec4 fowLocalPos = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fowLocalPos = instanceMatrix * fowLocalPos;
  #endif
  vFowWorldXZ = ( modelMatrix * fowLocalPos ).xz;
}`;

export const FOW_FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uFowTex;
uniform float uFowWorldHalf;
uniform float uFowWorldSpan;
varying vec2 vFowWorldXZ;`;

export const FOW_FRAGMENT_APPLY = /* glsl */ `
{
  vec2 fowUv = clamp((vFowWorldXZ + vec2(uFowWorldHalf)) / uFowWorldSpan, 0.001, 0.999);
  vec4 fowSample = texture2D(uFowTex, fowUv);
  float fowExplored = smoothstep(0.15, 0.75, fowSample.r);
  float fowVision = smoothstep(0.15, 0.75, fowSample.g);
  float fowLuma = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
  vec3 fowShroud = mix(outgoingLight, vec3(fowLuma), 0.72) * vec3(0.36, 0.41, 0.54);
  vec3 fowAbyss = vec3(0.02, 0.02, 0.04);
  vec3 fowCol = mix(fowAbyss, fowShroud, fowExplored);
  outgoingLight = mix(fowCol, outgoingLight, fowVision);
}`;

/**
 * Injects world-space 3-state Fog of War sampling (`uFowTex`) into a Three.js material
 * via `onBeforeCompile`. Safe in headless Node tests (does not require WebGL).
 */
export function injectFowIntoMaterial(
  mat: THREE.Material,
  cacheKey = 'procedura-fow-v1'
): void {
  const prevCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => {
    const base = typeof prevCacheKey === 'function' ? prevCacheKey.call(mat) : '';
    return base ? `${base}+${cacheKey}` : cacheKey;
  };
  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prevCompile === 'function') {
      prevCompile.call(mat, shader, renderer);
    }
    shader.uniforms.uFowTex = SHARED_FOW_UNIFORMS.uFowTex;
    shader.uniforms.uFowWorldHalf = SHARED_FOW_UNIFORMS.uFowWorldHalf;
    shader.uniforms.uFowWorldSpan = SHARED_FOW_UNIFORMS.uFowWorldSpan;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FOW_VERTEX_PARS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${FOW_VERTEX_PROJECT}`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOW_FRAGMENT_PARS}`)
      .replace('#include <opaque_fragment>', `${FOW_FRAGMENT_APPLY}\n#include <opaque_fragment>`);
  };
}

// ---- Texture array + material ---------------------------------------------------------------
export class GroundSurfaces {
  private static material: THREE.MeshStandardMaterial | null = null;
  private static albedoArray: THREE.DataArrayTexture | null = null;
  private static nrhArray: THREE.DataArrayTexture | null = null;
  private static activeDeck: DeckThemeId = 'emerald_weald';

  /**
   * The single shared ground material. Needs `aLayerW` (vec4) and `aPathW` (float) per vertex.
   * Uses 1024x1024 per-deck biome PBR textures (with synchronous 1024px procedural fallback in Node).
   */
  public static getMaterial(deckId?: DeckThemeId): THREE.MeshStandardMaterial {
    if (deckId) {
      this.activeDeck = deckId;
    } else if (matchDeckId) {
      this.activeDeck = matchDeckId;
    }

    if (this.material) {
      this.uploadDeckLayers(this.activeDeck);
      return this.material;
    }

    const { albedo, nrh } = this.buildArrays(this.activeDeck);
    this.albedoArray = albedo;
    this.nrhArray = nrh;

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1.0,
      metalness: 0.0,
    });
    mat.envMapIntensity = 0.55;

    const span = (1 / GROUND_TEXTURE_WORLD_SPAN).toFixed(5);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGroundAlbedo = { value: albedo };
      shader.uniforms.uGroundNrh = { value: nrh };
      shader.uniforms.uFowTex = SHARED_FOW_UNIFORMS.uFowTex;
      shader.uniforms.uFowWorldHalf = SHARED_FOW_UNIFORMS.uFowWorldHalf;
      shader.uniforms.uFowWorldSpan = SHARED_FOW_UNIFORMS.uFowWorldSpan;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec4 aLayerW;
attribute float aPathW;
varying vec4 vLayerW;
varying float vPathW;
varying vec2 vGroundUv;
${FOW_VERTEX_PARS}`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
vLayerW = aLayerW;
vPathW = aPathW;
vGroundUv = (modelMatrix * vec4(transformed, 1.0)).xz * ${span};
${FOW_VERTEX_PROJECT}`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uGroundAlbedo;
uniform sampler2DArray uGroundNrh;
varying vec4 vLayerW;
varying float vPathW;
varying vec2 vGroundUv;
vec2 gSlope = vec2(0.0);
float gRough = 1.0;
${FOW_FRAGMENT_PARS}`
        )
        .replace(
          '#include <map_fragment>',
          `
{
  vec4 n0 = texture(uGroundNrh, vec3(vGroundUv, 0.0));
  vec4 n1 = texture(uGroundNrh, vec3(vGroundUv, 1.0));
  vec4 n2 = texture(uGroundNrh, vec3(vGroundUv, 2.0));
  vec4 n3 = texture(uGroundNrh, vec3(vGroundUv, 3.0));
  vec4 n4 = texture(uGroundNrh, vec3(vGroundUv * 1.31, 4.0));

  // Height-aware blend: the taller surface wins near a seam, so stones stand proud of moss.
  vec4 hw = vLayerW + vec4(n0.a, n1.a, n2.a, n3.a) * 0.55 * step(0.004, vLayerW);
  float top = max(max(hw.x, hw.y), max(hw.z, hw.w)) - 0.22;
  hw = max(hw - top, 0.0);
  hw /= (hw.x + hw.y + hw.z + hw.w);

  vec3 alb =
    texture(uGroundAlbedo, vec3(vGroundUv, 0.0)).rgb * hw.x +
    texture(uGroundAlbedo, vec3(vGroundUv, 1.0)).rgb * hw.y +
    texture(uGroundAlbedo, vec3(vGroundUv, 2.0)).rgb * hw.z +
    texture(uGroundAlbedo, vec3(vGroundUv, 3.0)).rgb * hw.w;
  vec4 nrh = n0 * hw.x + n1 * hw.y + n2 * hw.z + n3 * hw.w;

  // Worn dirt path settles into the low spots first.
  float pathMix = smoothstep(0.0, 0.3, vPathW * 1.35 - nrh.a * 0.6);
  alb = mix(alb, texture(uGroundAlbedo, vec3(vGroundUv * 1.31, 4.0)).rgb, pathMix);
  nrh = mix(nrh, n4, pathMix);

  // Low-frequency world-space macro tonal breakup to soften 11u texture periodicity
  vec2 mPos = vFowWorldXZ * 0.043;
  float macroA = sin(mPos.x * 1.7 + sin(mPos.y * 1.3)) * cos(mPos.y * 1.5 - cos(mPos.x * 1.1));
  float macroB = sin((mPos.x + mPos.y) * 2.35 + 0.7) * cos((mPos.x - mPos.y) * 1.95 - 0.4);
  float macroShade = 1.0 + (macroA * 0.6 + macroB * 0.4) * 0.065;
  alb *= macroShade;

  diffuseColor.rgb *= alb;
  gSlope = nrh.rg * 2.0 - 1.0;
  gRough = clamp(nrh.b + (1.0 - macroShade) * 0.35, 0.12, 0.98);
}
`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = roughness * gRough;'
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
{
  vec3 gWorldN = inverseTransformDirection(normal, viewMatrix);
  gWorldN = normalize(gWorldN + vec3(gSlope.x, 0.0, gSlope.y));
  normal = normalize((viewMatrix * vec4(gWorldN, 0.0)).xyz);
}
`
        )
        .replace(
          '#include <opaque_fragment>',
          `${FOW_FRAGMENT_APPLY}
#include <opaque_fragment>`
        );
    };
    mat.customProgramCacheKey = () => 'procedura-layered-ground-v3-fow-1024';

    this.material = mat;
    return mat;
  }

  public static setActiveDeck(deckId: DeckThemeId): void {
    this.activeDeck = deckId;
    if (this.albedoArray && this.nrhArray) {
      this.uploadDeckLayers(deckId);
    }
  }

  public static getActiveDeck(): DeckThemeId {
    return this.activeDeck;
  }

  public static getTextureSize(): number {
    return SURFACE_SIZE;
  }

  private static writeLayerIntoArrays(
    layerIndex: number,
    set: DeckBiomePbrTextures,
    albedoData: Uint8Array,
    nrhData: Uint8Array
  ): void {
    const texels = SURFACE_SIZE * SURFACE_SIZE;
    const base = layerIndex * texels * 4;
    albedoData.set(set.diffuseData, base);
    for (let i = 0; i < texels; i++) {
      const o = i * 4;
      const dst = base + o;
      nrhData[dst] = set.normalData[o];
      nrhData[dst + 1] = set.normalData[o + 1];
      nrhData[dst + 2] = set.roughnessData[o];
      nrhData[dst + 3] = clampByte(set.heightData[i] * 255);
    }
  }

  private static uploadDeckLayers(deckId: DeckThemeId): void {
    if (!this.albedoArray || !this.nrhArray) return;
    const albedoData = this.albedoArray.image.data as Uint8Array;
    const nrhData = this.nrhArray.image.data as Uint8Array;

    for (const biome of PLAYABLE_BIOMES) {
      const layerIdx = BIOME_TO_LAYER[biome];
      const set = PainterlyTextures.getDeckBiomePbrSet(deckId, biome, (loadedSet) => {
        if (this.activeDeck !== deckId || !this.albedoArray || !this.nrhArray) return;
        this.writeLayerIntoArrays(layerIdx, loadedSet, albedoData, nrhData);
        this.albedoArray.needsUpdate = true;
        this.nrhArray.needsUpdate = true;
      });
      this.writeLayerIntoArrays(layerIdx, set, albedoData, nrhData);
    }
    this.albedoArray.needsUpdate = true;
    this.nrhArray.needsUpdate = true;
  }

  private static buildArrays(deckId: DeckThemeId): {
    albedo: THREE.DataArrayTexture;
    nrh: THREE.DataArrayTexture;
  } {
    const size = SURFACE_SIZE;
    const texels = size * size;
    const albedoData = new Uint8Array(new ArrayBuffer(texels * 4 * GROUND_LAYER_COUNT));
    const nrhData = new Uint8Array(new ArrayBuffer(texels * 4 * GROUND_LAYER_COUNT));

    // Layer 4: trodden dirt path (shared path layer across biomes)
    const dirtBase = GROUND_LAYER.dirt * texels * 4;
    const dirtHeight = new Float32Array(texels);
    const mask = size - 1;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      const rowOff = y * size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = rowOff + x;
        const broad = valueNoise(u * 4, v * 4, 4, 127) * 0.65 + valueNoise(u * 8, v * 8, 8, 139) * 0.35;
        const fine = valueNoise(u * 32, v * 32, 32, 701);
        const h = 0.25 + fine * 0.35 + broad * 0.2;
        dirtHeight[idx] = h;
        const shade = 0.76 + h * 0.34;
        const o = dirtBase + idx * 4;
        albedoData[o] = clampByte((92 + broad * 34) * shade);
        albedoData[o + 1] = clampByte((72 + broad * 28) * shade);
        albedoData[o + 2] = clampByte((48 + broad * 22) * shade);
        albedoData[o + 3] = 255;
        nrhData[o + 2] = clampByte((0.94 - fine * 0.12) * 255);
        nrhData[o + 3] = clampByte(h * 255);
      }
    }
    for (let y = 0; y < size; y++) {
      const yu = ((y - 1) & mask) * size;
      const yd = ((y + 1) & mask) * size;
      for (let x = 0; x < size; x++) {
        const xl = (x - 1) & mask;
        const xr = (x + 1) & mask;
        const dx = (dirtHeight[y * size + xl] - dirtHeight[y * size + xr]) * 2.6;
        const dy = (dirtHeight[yu + x] - dirtHeight[yd + x]) * 2.6;
        const o = dirtBase + (y * size + x) * 4;
        nrhData[o] = clampByte((dx * 0.5 + 0.5) * 255);
        nrhData[o + 1] = clampByte((dy * 0.5 + 0.5) * 255);
      }
    }

    const make = (data: Uint8Array<ArrayBuffer>, isColor: boolean): THREE.DataArrayTexture => {
      const tex = new THREE.DataArrayTexture(data, size, size, GROUND_LAYER_COUNT);
      tex.format = THREE.RGBAFormat;
      tex.type = THREE.UnsignedByteType;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 4;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    const albedo = make(albedoData, true);
    const nrh = make(nrhData, false);
    this.albedoArray = albedo;
    this.nrhArray = nrh;
    this.uploadDeckLayers(deckId);
    return { albedo, nrh };
  }

  public static dispose(): void {
    this.material?.dispose();
    this.albedoArray?.dispose();
    this.nrhArray?.dispose();
    this.material = null;
    this.albedoArray = null;
    this.nrhArray = null;
    FloorDecals.dispose();
  }
}

// ---- Per-Deck Painterly Floor Medallion & Runner Decals (PRO-17) ----------------------------
export type FloorDecalKind = 'medallion' | 'runner';

export interface FloorDecalTexturePaths {
  diffuse: string;
  normal: string;
}

interface FloorDecalMaterialTuning {
  roughness: number;
  metalness: number;
  normalScale: number;
  opacity: number;
  baseRgb: [number, number, number];
  accentRgb: [number, number, number];
  motifLabel: string;
}

const FLOOR_DECAL_TUNING: Record<DeckThemeId, Record<FloorDecalKind, FloorDecalMaterialTuning>> = {
  emerald_weald: {
    medallion: {
      roughness: 0.78,
      metalness: 0.12,
      normalScale: 0.65,
      opacity: 0.88,
      baseRgb: [132, 126, 96],
      accentRgb: [204, 168, 72],
      motifLabel: 'sun_dial_mosaic',
    },
    runner: {
      roughness: 0.82,
      metalness: 0.08,
      normalScale: 0.55,
      opacity: 0.84,
      baseRgb: [122, 112, 86],
      accentRgb: [86, 124, 52],
      motifLabel: 'moss_stone_runner',
    },
  },
  ironpeak_delve: {
    medallion: {
      roughness: 0.48,
      metalness: 0.46,
      normalScale: 0.82,
      opacity: 0.92,
      baseRgb: [62, 58, 66],
      accentRgb: [204, 92, 32],
      motifLabel: 'forge_grate_plate',
    },
    runner: {
      roughness: 0.46,
      metalness: 0.52,
      normalScale: 0.75,
      opacity: 0.9,
      baseRgb: [58, 54, 62],
      accentRgb: [158, 102, 56],
      motifLabel: 'iron_grate_walkway',
    },
  },
  frostpeak_spire: {
    medallion: {
      roughness: 0.3,
      metalness: 0.14,
      normalScale: 0.78,
      opacity: 0.88,
      baseRgb: [96, 168, 214],
      accentRgb: [232, 246, 255],
      motifLabel: 'cracked_ice_plate',
    },
    runner: {
      roughness: 0.34,
      metalness: 0.1,
      normalScale: 0.68,
      opacity: 0.84,
      baseRgb: [108, 174, 216],
      accentRgb: [226, 242, 252],
      motifLabel: 'frost_slate_plate',
    },
  },
  sunken_empire: {
    medallion: {
      roughness: 0.44,
      metalness: 0.24,
      normalScale: 0.72,
      opacity: 0.9,
      baseRgb: [46, 124, 120],
      accentRgb: [212, 170, 68],
      motifLabel: 'sunken_mosaic',
    },
    runner: {
      roughness: 0.74,
      metalness: 0.14,
      normalScale: 0.78,
      opacity: 0.92,
      baseRgb: [92, 68, 48],
      accentRgb: [64, 140, 124],
      motifLabel: 'timber_chasm_bridge',
    },
  },
};

function createProceduralFallbackDecalTexture(
  deckId: DeckThemeId,
  kind: FloorDecalKind
): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(new ArrayBuffer(size * size * 4));
  const tuning = FLOOR_DECAL_TUNING[deckId][kind];
  const seed = deckId.length * 131 + (kind === 'medallion' ? 17 : 73);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dx = u - 0.5;
      const dy = v - 0.5;
      let alpha = 0;
      let accent = 0;
      const n = fbm(u, v, 4, 3, seed);
      if (kind === 'medallion') {
        const r = Math.hypot(dx, dy);
        alpha = Math.max(0, Math.min(1, (0.46 - r) / 0.08));
        accent = Math.abs(r - 0.34) < 0.04 || r < 0.12 ? 0.85 : 0;
      } else {
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        alpha =
          Math.max(0, Math.min(1, (0.46 - ax) / 0.06)) *
          Math.max(0, Math.min(1, (0.36 - ay) / 0.06));
        accent = Math.abs(ay - 0.25) < 0.045 ? 0.8 : 0;
      }
      const o = (y * size + x) * 4;
      const mixT = Math.min(1, accent * 0.85 + (n - 0.5) * 0.25);
      data[o] = clampByte(tuning.baseRgb[0] + (tuning.accentRgb[0] - tuning.baseRgb[0]) * mixT);
      data[o + 1] = clampByte(tuning.baseRgb[1] + (tuning.accentRgb[1] - tuning.baseRgb[1]) * mixT);
      data[o + 2] = clampByte(tuning.baseRgb[2] + (tuning.accentRgb[2] - tuning.baseRgb[2]) * mixT);
      data[o + 3] = clampByte(alpha * 230);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Deck-isolated painterly floor medallion & runner decal material cache.
 * Each deck resolves strictly to its own `/textures/<deck>/decal_{medallion,runner}.webp` maps,
 * receives 3-state Fog of War shading, and disposes cleanly on match teardown.
 */
export class FloorDecals {
  private static readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private static readonly ownedTextures = new Set<THREE.Texture>();
  private static loader: THREE.TextureLoader | null = null;

  public static getTexturePaths(deckId: DeckThemeId, kind: FloorDecalKind): FloorDecalTexturePaths {
    const stem = kind === 'medallion' ? 'decal_medallion' : 'decal_runner';
    return {
      diffuse: `/textures/${deckId}/${stem}.webp`,
      normal: `/textures/${deckId}/${stem}_normal.webp`,
    };
  }

  public static getMotifLabel(deckId: DeckThemeId, kind: FloorDecalKind): string {
    return FLOOR_DECAL_TUNING[deckId][kind].motifLabel;
  }

  public static getMaterial(deckId: DeckThemeId, kind: FloorDecalKind): THREE.MeshStandardMaterial {
    const key = `${deckId}:${kind}`;
    const existing = this.materials.get(key);
    if (existing) return existing;

    const tuning = FLOOR_DECAL_TUNING[deckId][kind];
    const fallbackTex = createProceduralFallbackDecalTexture(deckId, kind);
    this.ownedTextures.add(fallbackTex);

    const mat = new THREE.MeshStandardMaterial({
      map: fallbackTex,
      roughness: tuning.roughness,
      metalness: tuning.metalness,
      transparent: true,
      opacity: tuning.opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    mat.normalScale.set(tuning.normalScale, tuning.normalScale);
    mat.envMapIntensity = 0.45;
    mat.userData.sharedMaterial = true;
    mat.userData.deckId = deckId;
    mat.userData.decalKind = kind;
    mat.userData.motifLabel = tuning.motifLabel;
    injectFowIntoMaterial(mat, `procedura-floor-decal-fow-${deckId}-${kind}`);

    if (typeof globalThis !== 'undefined' && 'window' in globalThis && 'Image' in globalThis) {
      if (!this.loader) this.loader = new THREE.TextureLoader();
      const paths = this.getTexturePaths(deckId, kind);
      this.loader.load(
        paths.diffuse,
        (tex) => {
          if (this.materials.get(key) !== mat) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.anisotropy = 4;
          this.ownedTextures.add(tex);
          mat.map = tex;
          mat.needsUpdate = true;
        },
        undefined,
        () => undefined
      );
      this.loader.load(
        paths.normal,
        (normTex) => {
          if (this.materials.get(key) !== mat) {
            normTex.dispose();
            return;
          }
          normTex.wrapS = THREE.ClampToEdgeWrapping;
          normTex.wrapT = THREE.ClampToEdgeWrapping;
          normTex.anisotropy = 4;
          this.ownedTextures.add(normTex);
          mat.normalMap = normTex;
          mat.needsUpdate = true;
        },
        undefined,
        () => undefined
      );
    }

    this.materials.set(key, mat);
    return mat;
  }

  public static getCacheSize(): number {
    return this.materials.size;
  }

  public static dispose(): void {
    for (const mat of this.materials.values()) {
      mat.dispose();
    }
    this.materials.clear();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.clear();
  }
}
