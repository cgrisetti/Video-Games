#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const PORT = Number(process.env.VERIFY_BOOT_PORT || 3199);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const HEALTH_TIMEOUT_MS = 5000;
const POLL_INTERVAL_MS = 100;

const serverEntry = path.join(repoRoot, 'server/dist/server/src/index.js');
const clientIndex = path.join(repoRoot, 'client/dist/index.html');

if (!fs.existsSync(serverEntry)) {
  console.error(`[verify:boot] Missing built server entry: ${serverEntry}. Run "npm run build" first.`);
  process.exit(1);
}
if (!fs.existsSync(clientIndex)) {
  console.error(`[verify:boot] Missing built client index: ${clientIndex}. Run "npm run build" first.`);
  process.exit(1);
}

const serverEnv = {
  ...process.env,
  PORT: String(PORT),
  BETA_WHITELIST: '',
  BETA_INVITE_CODE: '',
  BETA_AUTH_SECRET: '',
};

const child = spawn(process.execPath, [serverEntry], {
  cwd: repoRoot,
  env: serverEnv,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let childLogs = '';
child.stdout.on('data', (chunk) => {
  childLogs += chunk.toString();
});
child.stderr.on('data', (chunk) => {
  childLogs += chunk.toString();
});

let childExited = false;
let childExitCode = null;
child.on('exit', (code) => {
  childExited = true;
  childExitCode = code;
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function stopChild() {
  if (childExited) return;
  child.kill('SIGTERM');
  const deadline = Date.now() + 2000;
  while (!childExited && Date.now() < deadline) {
    await sleep(50);
  }
  if (!childExited) {
    child.kill('SIGKILL');
  }
}

async function waitForHealth() {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastError = 'timeout';
  while (Date.now() < deadline) {
    if (childExited) {
      throw new Error(`Server exited early with code ${childExitCode}.\n${childLogs}`);
    }
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) {
        const body = await res.json();
        if (body && body.status === 'ok') {
          return body;
        }
        lastError = `unexpected /api/health payload: ${JSON.stringify(body)}`;
      } else {
        lastError = `HTTP ${res.status} on /api/health`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`/api/health did not return 200 within ${HEALTH_TIMEOUT_MS}ms (${lastError}).\n${childLogs}`);
}

function extractAssetUrls(html) {
  const cssUrls = new Set();
  const jsUrls = new Set();

  const linkRegex = /<link\b[^>]*>/gi;
  for (const match of html.matchAll(linkRegex)) {
    const tag = match[0];
    const hrefMatch = tag.match(/\bhref=["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1];
    if (/\brel=["'][^"']*stylesheet[^"']*["']/i.test(tag) || href.endsWith('.css')) {
      cssUrls.add(href);
    }
  }

  const scriptRegex = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(scriptRegex)) {
    jsUrls.add(match[1]);
  }

  return {
    cssUrls: Array.from(cssUrls),
    jsUrls: Array.from(jsUrls),
  };
}

async function assertAssetOk(assetPath) {
  const url = assetPath.startsWith('http://') || assetPath.startsWith('https://')
    ? assetPath
    : new URL(assetPath, BASE_URL).toString();
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Asset check failed: ${url} returned HTTP ${res.status}`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength === 0) {
    throw new Error(`Asset check failed: ${url} returned 0 bytes`);
  }
  return { url, bytes: buf.byteLength };
}

try {
  const startedAt = Date.now();
  await waitForHealth();

  const indexRes = await fetch(`${BASE_URL}/`);
  if (!indexRes.ok) {
    throw new Error(`Root page check failed: ${BASE_URL}/ returned HTTP ${indexRes.status}`);
  }
  const html = await indexRes.text();
  if (!html.trim()) {
    throw new Error(`Root page check failed: ${BASE_URL}/ returned empty body`);
  }

  const { cssUrls, jsUrls } = extractAssetUrls(html);
  if (cssUrls.length === 0) {
    throw new Error('Root page check failed: no CSS <link> asset found in /');
  }
  if (jsUrls.length === 0) {
    throw new Error('Root page check failed: no JS <script src> asset found in /');
  }

  const checkedAssets = [];
  for (const css of cssUrls) {
    checkedAssets.push(await assertAssetOk(css));
  }
  for (const js of jsUrls) {
    checkedAssets.push(await assertAssetOk(js));
  }

  const portraitCheck = await assertAssetOk('/portraits/garrik.webp');
  const elapsedMs = Date.now() - startedAt;

  console.log(
    `[verify:boot] PASS in ${elapsedMs}ms — /api/health 200, / 200, ${cssUrls.length} CSS + ${jsUrls.length} JS bundle(s) 200, portrait ${portraitCheck.bytes}B 200.`
  );
} catch (err) {
  console.error(`[verify:boot] FAIL: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await stopChild();
}
