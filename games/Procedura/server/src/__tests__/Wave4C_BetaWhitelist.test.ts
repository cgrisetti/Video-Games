import assert from 'node:assert/strict';
import { loadBetaAuthConfig } from '../auth.js';

/** Wave 4 Track C (CR §4): BETA_WHITELIST parser contract. */

const KEYS = ['BETA_WHITELIST', 'BETA_INVITE_CODE', 'BETA_AUTH_SECRET'] as const;
const saved: Record<string, string | undefined> = {};
for (const k of KEYS) saved[k] = process.env[k];

function load(whitelist: string | undefined, invite?: string) {
  if (whitelist === undefined) delete process.env.BETA_WHITELIST;
  else process.env.BETA_WHITELIST = whitelist;
  if (invite === undefined) delete process.env.BETA_INVITE_CODE;
  else process.env.BETA_INVITE_CODE = invite;
  delete process.env.BETA_AUTH_SECRET;
  return loadBetaAuthConfig();
}

function codes(cfg: ReturnType<typeof loadBetaAuthConfig>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of cfg.whitelist) out[k] = v.code;
  return out;
}

try {
  // semicolons
  assert.deepEqual(codes(load('a:1;b:2')), { a: '1', b: '2' });

  // newline list, then CRLF
  assert.deepEqual(codes(load('a:1\nb:2\nc:3')), { a: '1', b: '2', c: '3' });
  assert.deepEqual(codes(load('a:1\r\nb:2\r\n')), { a: '1', b: '2' });

  // JSON-like array
  const json = load('["Ann:pw","Bob:pw"]');
  assert.deepEqual(codes(json), { ann: 'pw', bob: 'pw' });
  assert.equal(json.whitelist.get('ann')?.displayName, 'Ann', 'display name keeps typed case');

  // quoted, spaced, mixed-case code stays case-sensitive
  const quoted = load(`'Ann:pw, bob:PW '`);
  assert.deepEqual(codes(quoted), { ann: 'pw', bob: 'PW' });

  // empty segments
  assert.deepEqual(codes(load(',,a:1;;\n ;b:2,,')), { a: '1', b: '2' });

  // mixed-case login lookup
  const mixed = load('Ann:pw;BOB:Pw');
  assert.equal(mixed.whitelist.get('ann')?.code, 'pw');
  assert.equal(mixed.whitelist.get('bob')?.code, 'Pw');
  assert.equal(mixed.whitelist.get('BOB'), undefined, 'map keys are lowercase');
  assert.equal(mixed.whitelist.get('BOB'.toLowerCase())?.displayName, 'BOB');

  // colon inside a password splits on the first colon only
  assert.deepEqual(codes(load('Ann:pa:ss;Bob:x')), { ann: 'pa:ss', bob: 'x' });

  // entries without a colon fall back to the shared invite code
  const fallback = load('Cara;Dan:own', 'shared-code');
  assert.deepEqual(codes(fallback), { cara: 'shared-code', dan: 'own' });
  const noInvite = load('Cara');
  assert.equal(noInvite.whitelist.size, 0, 'no colon and no BETA_INVITE_CODE: entry is dropped');

  // modes
  assert.equal(load('a:1').mode, 'whitelist');
  assert.equal(load(undefined, 'x').mode, 'invite_code');
  assert.equal(load(undefined).mode, 'disabled');

  console.log('PASS Wave4C BETA_WHITELIST parser');
} finally {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}
