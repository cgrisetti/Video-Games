#!/usr/bin/env node
/**
 * Per-deck biome texture check (ANSWERS_LOCKED Q3) + asset size budget guard (Rank #7).
 *
 * 1. Texture sets: every (deck, biome) pair needs its own texture set:
 *      client/public/textures/<deck>/<biome>/diffuse.(webp|png)
 *      client/public/textures/<deck>/<biome>/normal.(webp|png)
 *      client/public/textures/<deck>/<biome>/roughness.(webp|png)
 *    4 decks x 4 biomes = 16 sets.
 *
 * 2. Asset size budgets:
 *      - All `.glb` models under `client/public/models/` <= maxGlbBytes (default 4.5 MiB;
 *        override via `--max-glb-mb=<n>` or `CHECK_DECK_ASSETS_MAX_GLB_MB`).
 *      - All portraits under `client/public/portraits/` <= maxPortraitBytes (default 300 KiB;
 *        override via `--max-portrait-kb=<n>` or `CHECK_DECK_ASSETS_MAX_PORTRAIT_KB`).
 *
 * Exit 0 by default (report mode). Exit 1 with --strict on missing textures or budget violations.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEXTURE_ROOT = join(ROOT, 'client', 'public', 'textures');
const MODELS_ROOT = join(ROOT, 'client', 'public', 'models');
const PORTRAITS_ROOT = join(ROOT, 'client', 'public', 'portraits');

export const DECKS = ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire', 'sunken_empire'];
export const BIOMES = ['whispering_forest', 'mossy_cavern', 'ruined_market', 'sunken_courtyard'];
export const MAPS = ['diffuse', 'normal', 'roughness'];
export const FLOOR_DECAL_MAPS = ['decal_medallion', 'decal_medallion_normal', 'decal_runner', 'decal_runner_normal'];
export const EXTENSIONS = ['webp', 'png'];

export const DEFAULT_MAX_GLB_MB = 4.5;
export const DEFAULT_MAX_PORTRAIT_KB = 300;
export const PORTRAIT_EXTENSIONS = ['.webp', '.png', '.jpg', '.jpeg', '.svg'];

function walkFiles(dir, extensions) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full, extensions));
    } else if (extensions.some((ext) => entry.toLowerCase().endsWith(ext))) {
      results.push({ path: full, size: st.size });
    }
  }
  return results;
}

function parseNumericFlag(argv, prefix, envName, fallback) {
  const arg = argv.find((a) => a.startsWith(prefix));
  const raw = arg ? arg.slice(prefix.length) : process.env[envName];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid numeric budget for ${prefix}: "${raw}"`);
  }
  return parsed;
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

/** Returns [{deck, biome, missing: string[]}] for every incomplete set. */
export function findMissingSets(root = TEXTURE_ROOT) {
  const gaps = [];
  for (const deck of DECKS) {
    for (const biome of BIOMES) {
      const missing = MAPS.filter(
        (map) => !EXTENSIONS.some((ext) => existsSync(join(root, deck, biome, `${map}.${ext}`)))
      );
      if (missing.length > 0) gaps.push({ deck, biome, missing });
    }
  }
  return gaps;
}

/** Returns [{deck, missing: string[]}] for any deck missing painterly floor decal textures. */
export function findMissingFloorDecals(root = TEXTURE_ROOT) {
  const gaps = [];
  for (const deck of DECKS) {
    const missing = FLOOR_DECAL_MAPS.filter(
      (name) => !EXTENSIONS.some((ext) => existsSync(join(root, deck, `${name}.${ext}`)))
    );
    if (missing.length > 0) gaps.push({ deck, missing });
  }
  return gaps;
}

/** Checks GLB and portrait file sizes against configurable byte budgets. */
export function findOversizedAssets({
  modelsRoot = MODELS_ROOT,
  portraitsRoot = PORTRAITS_ROOT,
  maxGlbBytes = Math.round(DEFAULT_MAX_GLB_MB * 1024 * 1024),
  maxPortraitBytes = Math.round(DEFAULT_MAX_PORTRAIT_KB * 1024),
  rootDir = ROOT,
} = {}) {
  const glbs = walkFiles(modelsRoot, ['.glb']).map((f) => ({
    file: relative(rootDir, f.path).replaceAll('\\', '/'),
    size: f.size,
  }));
  const portraits = walkFiles(portraitsRoot, PORTRAIT_EXTENSIONS).map((f) => ({
    file: relative(rootDir, f.path).replaceAll('\\', '/'),
    size: f.size,
  }));

  const oversizedGlbs = glbs
    .filter((f) => f.size > maxGlbBytes)
    .sort((a, b) => b.size - a.size);
  const oversizedPortraits = portraits
    .filter((f) => f.size > maxPortraitBytes)
    .sort((a, b) => b.size - a.size);

  const maxGlbSeen = glbs.reduce((max, f) => (f.size > max.size ? f : max), { file: 'none', size: 0 });
  const maxPortraitSeen = portraits.reduce((max, f) => (f.size > max.size ? f : max), {
    file: 'none',
    size: 0,
  });

  return {
    oversizedGlbs,
    oversizedPortraits,
    totalGlbs: glbs.length,
    totalPortraits: portraits.length,
    maxGlbSeen,
    maxPortraitSeen,
    maxGlbBytes,
    maxPortraitBytes,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const strict = process.argv.includes('--strict');
  const maxGlbMb = parseNumericFlag(
    process.argv,
    '--max-glb-mb=',
    'CHECK_DECK_ASSETS_MAX_GLB_MB',
    DEFAULT_MAX_GLB_MB
  );
  const maxPortraitKb = parseNumericFlag(
    process.argv,
    '--max-portrait-kb=',
    'CHECK_DECK_ASSETS_MAX_PORTRAIT_KB',
    DEFAULT_MAX_PORTRAIT_KB
  );

  const gaps = findMissingSets();
  const decalGaps = findMissingFloorDecals();
  const total = DECKS.length * BIOMES.length;
  const budgets = findOversizedAssets({
    maxGlbBytes: Math.round(maxGlbMb * 1024 * 1024),
    maxPortraitBytes: Math.round(maxPortraitKb * 1024),
  });

  let hasFailures = false;

  if (gaps.length === 0) {
    console.log(`[check-deck-assets] all ${total} (deck, biome) texture sets present`);
  } else {
    hasFailures = true;
    console.log(
      `[check-deck-assets] ${gaps.length} of ${total} (deck, biome) texture sets are incomplete ` +
        `(expected client/public/textures/<deck>/<biome>/{${MAPS.join(',')}}.(${EXTENSIONS.join('|')})):`
    );
    for (const g of gaps) {
      console.log(`  MISSING ${g.deck} / ${g.biome}: ${g.missing.join(', ')}`);
    }
  }

  if (decalGaps.length === 0) {
    console.log(`[check-deck-assets] all ${DECKS.length} deck floor decal sets present`);
  } else {
    hasFailures = true;
    console.log(
      `[check-deck-assets] ${decalGaps.length} of ${DECKS.length} deck floor decal sets are incomplete ` +
        `(expected client/public/textures/<deck>/{${FLOOR_DECAL_MAPS.join(',')}}.(${EXTENSIONS.join('|')})):`
    );
    for (const g of decalGaps) {
      console.log(`  MISSING DECALS ${g.deck}: ${g.missing.join(', ')}`);
    }
  }

  if (budgets.oversizedGlbs.length === 0) {
    console.log(
      `[check-deck-assets] all ${budgets.totalGlbs} .glb models within ${maxGlbMb} MiB budget ` +
        `(largest: ${budgets.maxGlbSeen.file} @ ${formatMiB(budgets.maxGlbSeen.size)})`
    );
  } else {
    hasFailures = true;
    console.log(
      `[check-deck-assets] ${budgets.oversizedGlbs.length} .glb model(s) exceed ${maxGlbMb} MiB budget:`
    );
    for (const g of budgets.oversizedGlbs) {
      console.log(`  OVERSIZED GLB ${g.file}: ${formatMiB(g.size)} > ${maxGlbMb} MiB`);
    }
  }

  if (budgets.oversizedPortraits.length === 0) {
    console.log(
      `[check-deck-assets] all ${budgets.totalPortraits} portraits within ${maxPortraitKb} KiB budget ` +
        `(largest: ${budgets.maxPortraitSeen.file} @ ${formatKiB(budgets.maxPortraitSeen.size)})`
    );
  } else {
    hasFailures = true;
    console.log(
      `[check-deck-assets] ${budgets.oversizedPortraits.length} portrait(s) exceed ${maxPortraitKb} KiB budget:`
    );
    for (const p of budgets.oversizedPortraits) {
      console.log(`  OVERSIZED PORTRAIT ${p.file}: ${formatKiB(p.size)} > ${maxPortraitKb} KiB`);
    }
  }

  if (hasFailures) {
    if (strict) {
      console.error('[check-deck-assets] --strict: failing due to missing textures or asset budget violations');
      process.exit(1);
    }
    console.log('[check-deck-assets] report mode: exit 0 (pass --strict to fail)');
  }
  process.exit(0);
}
