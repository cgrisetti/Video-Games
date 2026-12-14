#!/usr/bin/env node
/**
 * Deterministic architectural fitness guards for Procedura (Rank #7).
 *
 * Checks:
 *  1. No `speechSynthesis` in client runtime code (`client/src/`, excluding tests).
 *  2. No hardcoded legacy `48` / `96` tile math regressions (`TILE_SIZE` / `tileSize`)
 *     outside canonical constants (`client/src/`, `server/src/`, `shared/`, excluding tests).
 *  3. No `opacity: 0` interactive modal traps in CSS (`client/src/styles/`).
 *  4. No leaked personal emails or API tokens/keys in `docs/`, `client/src/`, `server/src/`, `shared/`.
 *  5. `as unknown as` ratchet ceiling (<= 36 outside tests/sims).
 *
 * Usage:
 *   node tools/lint-guards.mjs
 *
 * Exit 0 when all guards pass; exit 1 with exact file:line diagnostics on failure.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_UNKNOWN_CASTS = Number(process.env.LINT_GUARDS_MAX_UNKNOWN_CASTS ?? 36);

// Legacy Wave 4 plan scrubbed/archived in parallel Track A/B; warn rather than fail if still present pre-merge.
const LEGACY_EMAIL_WARN_ONLY = new Set(['docs/context/SWARM_EXECUTION_PLAN.md']);

const TOKEN_PATTERNS = [
  { name: 'OpenAI/ElevenLabs-style secret key (sk_...)', re: /\bsk_[a-zA-Z0-9]{20,}\b/ },
  { name: 'GitHub PAT (ghp_...)', re: /\bghp_[a-zA-Z0-9]{20,}\b/ },
  { name: 'GitHub OAuth token (gho_...)', re: /\bgho_[a-zA-Z0-9]{20,}\b/ },
  { name: 'Google API key (AIza...)', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Slack token (xox...)', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { name: 'AWS access key (AKIA...)', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private key header', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

const PERSONAL_EMAIL_RE =
  /\b[a-zA-Z0-9._%+-]+@(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|me)\.[a-zA-Z]{2,}\b/i;

function walkFiles(dir, { extensions, excludeDirs = [] } = {}) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    if (excludeDirs.includes(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full, { extensions, excludeDirs }));
    } else if (!extensions || extensions.some((ext) => entry.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function stripLineComment(line) {
  const idx = line.indexOf('//');
  return idx === -1 ? line : line.slice(0, idx);
}

function rel(filePath) {
  return relative(ROOT, filePath).replaceAll('\\', '/');
}

export function runGuards(rootDir = ROOT) {
  const errors = [];
  const warnings = [];

  const srcExclude = ['node_modules', 'dist', '__tests__', '__sim'];
  const clientSrcFiles = walkFiles(join(rootDir, 'client', 'src'), {
    extensions: ['.ts', '.tsx', '.js', '.mjs'],
    excludeDirs: srcExclude,
  });
  const serverSrcFiles = walkFiles(join(rootDir, 'server', 'src'), {
    extensions: ['.ts', '.tsx', '.js', '.mjs'],
    excludeDirs: srcExclude,
  });
  const sharedSrcFiles = walkFiles(join(rootDir, 'shared'), {
    extensions: ['.ts', '.tsx', '.js', '.mjs'],
    excludeDirs: srcExclude,
  });
  const allRuntimeSrc = [...clientSrcFiles, ...serverSrcFiles, ...sharedSrcFiles];

  // Guard 1: No speechSynthesis in client runtime code
  for (const file of clientSrcFiles) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const code = stripLineComment(lines[i]);
      if (/\bspeechSynthesis\b/.test(code)) {
        errors.push({
          guard: 'no-speech-synthesis',
          location: `${rel(file)}:${i + 1}`,
          message: 'Browser speechSynthesis is banned in client runtime code; use pre-rendered narrator audio.',
        });
      }
    }
  }

  // Guard 2: No hardcoded 48/96 tile math regressions outside canonical constants
  const legacyTileRe = /\b(?:TILE_SIZE\s*=\s*(?:48|96)|tileSize\s*[:=]\s*(?:48|96))\b/;
  for (const file of allRuntimeSrc) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const code = stripLineComment(lines[i]);
      if (legacyTileRe.test(code)) {
        errors.push({
          guard: 'no-legacy-tile-math',
          location: `${rel(file)}:${i + 1}`,
          message: `Hardcoded legacy tile size (48/96) detected: "${code.trim()}" (canonical TILE_SIZE is 64).`,
        });
      }
    }
  }

  // Guard 3: No opacity: 0 interactive modal traps in CSS
  const cssFiles = walkFiles(join(rootDir, 'client', 'src', 'styles'), {
    extensions: ['.css'],
    excludeDirs: ['node_modules', 'dist'],
  });
  for (const file of cssFiles) {
    const text = readFileSync(file, 'utf8');
    // 3a: Modal/panel entrance keyframes must not start at opacity: 0
    const keyframeRe = /@keyframes\s+([a-zA-Z0-9_-]+)\s*\{([\s\S]*?)\n\}/g;
    let m;
    while ((m = keyframeRe.exec(text)) !== null) {
      const name = m[1];
      const body = m[2];
      if (/(?:shop|modal|draft|dialog|panel)/i.test(name) && /(?:in|enter|open|show)/i.test(name)) {
        if (/opacity\s*:\s*0(?:\s*;|\s*\})/.test(body)) {
          const lineNum = text.slice(0, m.index).split(/\r?\n/).length;
          errors.push({
            guard: 'no-opacity-zero-modal',
            location: `${rel(file)}:${lineNum}`,
            message: `@keyframes ${name} uses opacity: 0 (interactive modal trap).`,
          });
        }
      }
    }
    // 3b: Open/active interactive modal selectors must not have opacity: 0 without pointer-events: none
    const ruleRe = /([^{}@]+)\{([^{}]+)\}/g;
    while ((m = ruleRe.exec(text)) !== null) {
      const selector = m[1].trim();
      const body = m[2];
      if (
        /\.(?:modal|shop-panel|draft-modal|skill-modal|settings-modal|dialog)[^{]*\.(?:open|active|visible)\b|\.(?:modal|shop-panel|draft-modal|skill-modal|settings-modal|dialog)--(?:open|enter)\b/.test(
          selector
        )
      ) {
        if (/opacity\s*:\s*0(?:\s*;|\s*$)/.test(body) && !/pointer-events\s*:\s*none/.test(body)) {
          const lineNum = text.slice(0, m.index).split(/\r?\n/).length;
          errors.push({
            guard: 'no-opacity-zero-modal',
            location: `${rel(file)}:${lineNum}`,
            message: `Active modal selector "${selector.replace(/\s+/g, ' ')}" sets opacity: 0 without pointer-events: none.`,
          });
        }
      }
    }
  }

  // Guard 4: No leaked personal emails or API tokens in docs/ or src/
  const secretScanDirs = [
    { dir: join(rootDir, 'docs'), extensions: ['.md', '.txt', '.json', '.yml', '.yaml'], excludeDirs: ['archive'] },
    { dir: join(rootDir, 'client', 'src'), extensions: ['.ts', '.tsx', '.js', '.mjs', '.css', '.html'], excludeDirs: ['node_modules', 'dist'] },
    { dir: join(rootDir, 'server', 'src'), extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'], excludeDirs: ['node_modules', 'dist'] },
    { dir: join(rootDir, 'shared'), extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'], excludeDirs: ['node_modules', 'dist'] },
  ];
  for (const cfg of secretScanDirs) {
    const files = walkFiles(cfg.dir, cfg);
    for (const file of files) {
      const rPath = rel(file);
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const tp of TOKEN_PATTERNS) {
          if (tp.re.test(line)) {
            errors.push({
              guard: 'no-leaked-secrets',
              location: `${rPath}:${i + 1}`,
              message: `Possible leaked credential detected: ${tp.name}`,
            });
          }
        }
        if (PERSONAL_EMAIL_RE.test(line)) {
          if (LEGACY_EMAIL_WARN_ONLY.has(rPath)) {
            warnings.push({
              guard: 'no-leaked-secrets',
              location: `${rPath}:${i + 1}`,
              message: 'Legacy Wave 4 plan still contains a personal email (scheduled for scrub/archive).',
            });
          } else {
            errors.push({
              guard: 'no-leaked-secrets',
              location: `${rPath}:${i + 1}`,
              message: 'Personal email address detected in tracked source/docs.',
            });
          }
        }
      }
    }
  }

  // Guard 5: `as unknown as` ratchet ceiling outside tests/sims
  let unknownCastCount = 0;
  for (const file of allRuntimeSrc) {
    const content = readFileSync(file, 'utf8');
    const matches = content.match(/\bas\s+unknown\s+as\b/g);
    if (matches) unknownCastCount += matches.length;
  }
  if (unknownCastCount > MAX_UNKNOWN_CASTS) {
    errors.push({
      guard: 'unknown-cast-ratchet',
      location: 'client/src + server/src + shared',
      message: `Found ${unknownCastCount} "as unknown as" casts outside tests/sims (ceiling: ${MAX_UNKNOWN_CASTS}). Reduce casts instead of adding new ones.`,
    });
  }

  return { errors, warnings, unknownCastCount, filesScanned: allRuntimeSrc.length + cssFiles.length };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { errors, warnings, unknownCastCount, filesScanned } = runGuards();
  for (const w of warnings) {
    console.warn(`[lint-guards] WARN [${w.guard}] ${w.location}: ${w.message}`);
  }
  if (errors.length > 0) {
    for (const e of errors) {
      console.error(`[lint-guards] FAIL [${e.guard}] ${e.location}: ${e.message}`);
    }
    console.error(`[lint-guards] ${errors.length} violation(s) found.`);
    process.exit(1);
  }
  console.log(
    `[lint-guards] OK (${filesScanned} runtime/style files checked; as-unknown-as=${unknownCastCount}/${MAX_UNKNOWN_CASTS})`
  );
  process.exit(0);
}
