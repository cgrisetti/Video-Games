import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import type { Socket } from 'socket.io';

export const SESSION_COOKIE_NAME = 'procedura_beta_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX_FAILURES = 15;

export interface BetaSession {
  username: string;
  key: string;
}

interface WhitelistEntry {
  displayName: string;
  code: string;
}

interface BetaAuthConfig {
  enabled: boolean;
  mode: 'whitelist' | 'invite_code' | 'disabled';
  whitelist: Map<string, WhitelistEntry>;
  sharedInviteCode: string;
  signingSecret: string;
}

interface TokenPayload {
  u: string;
  k: string;
  v: string;
  exp: number;
}

interface FailureRecord {
  count: number;
  resetAt: number;
}

const loginFailures = new Map<string, FailureRecord>();

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function codeVersionHash(code: string): string {
  return sha256Hex(`procedura-code-v1:${code}`).slice(0, 16);
}

export function loadBetaAuthConfig(): BetaAuthConfig {
  const rawWhitelist = (process.env.BETA_WHITELIST || '').trim();
  const sharedInviteCode = (process.env.BETA_INVITE_CODE || '').trim();
  const whitelist = new Map<string, WhitelistEntry>();

  if (rawWhitelist.length > 0) {
    // Tolerate JSON-ish pastes (["a:1","b:2"]) and CRLF / semicolon / comma / newline lists
    const jsonLike = /^[[{]/.test(rawWhitelist) || /["']/.test(rawWhitelist);
    const entries = rawWhitelist
      .split(/[,;\n]+/)
      .map((entry) => (jsonLike ? entry.replace(/[[\]{}"']/g, '') : entry).trim())
      .filter((entry) => entry.length > 0);

    for (const entry of entries) {
      const colonIdx = entry.indexOf(':');
      if (colonIdx !== -1) {
        const displayName = entry.slice(0, colonIdx).trim();
        const code = entry.slice(colonIdx + 1).trim();
        if (displayName.length > 0 && code.length > 0) {
          whitelist.set(displayName.toLowerCase(), { displayName, code });
        }
      } else if (sharedInviteCode.length > 0) {
        const displayName = entry.trim();
        if (displayName.length > 0) {
          whitelist.set(displayName.toLowerCase(), {
            displayName,
            code: sharedInviteCode,
          });
        }
      }
    }
  }

  let mode: BetaAuthConfig['mode'] = 'disabled';
  if (whitelist.size > 0) {
    mode = 'whitelist';
  } else if (sharedInviteCode.length > 0) {
    mode = 'invite_code';
  }

  const enabled = mode !== 'disabled';
  const explicitSecret = (process.env.BETA_AUTH_SECRET || '').trim();
  // Derive a deterministic fallback secret from the configured env vars so
  // sessions survive Render Free sleep/wake restarts without needing an extra env var.
  const signingSecret =
    explicitSecret.length > 0
      ? explicitSecret
      : sha256Hex(`procedura-beta-secret:${rawWhitelist}|${sharedInviteCode}`);

  return {
    enabled,
    mode,
    whitelist,
    sharedInviteCode,
    signingSecret,
  };
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key.length > 0) {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
}

function createSessionToken(
  displayName: string,
  key: string,
  code: string,
  config: BetaAuthConfig
): string {
  const payload: TokenPayload = {
    u: displayName,
    k: key,
    v: codeVersionHash(code),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(encodedPayload, config.signingSecret);
  return `${encodedPayload}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  config: BetaAuthConfig
): BetaSession | null {
  if (!config.enabled) {
    return { username: 'LocalDev', key: 'localdev' };
  }
  if (!token) return null;

  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encodedPayload || !sig) return null;

  const expectedSig = signPayload(encodedPayload, config.signingSecret);
  if (!safeEqual(sig, expectedSig)) return null;

  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as TokenPayload;
  } catch {
    return null;
  }

  if (
    !payload ||
    typeof payload.u !== 'string' ||
    typeof payload.k !== 'string' ||
    typeof payload.v !== 'string' ||
    typeof payload.exp !== 'number'
  ) {
    return null;
  }

  if (payload.exp <= Date.now()) {
    return null;
  }

  if (config.mode === 'whitelist') {
    const entry = config.whitelist.get(payload.k);
    if (!entry) return null;
    if (!safeEqual(payload.v, codeVersionHash(entry.code))) return null;
    return { username: entry.displayName, key: payload.k };
  }

  if (config.mode === 'invite_code') {
    if (!safeEqual(payload.v, codeVersionHash(config.sharedInviteCode))) return null;
    return { username: payload.u, key: payload.k };
  }

  return null;
}

export function getSessionFromRequest(req: Request, config: BetaAuthConfig): BetaSession | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], config);
}

export function getSessionFromSocket(socket: Socket, config: BetaAuthConfig): BetaSession | null {
  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], config);
}

function sanitizeNextPath(rawNext: unknown): string {
  if (typeof rawNext !== 'string') return '/';
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/login') ||
    trimmed.startsWith('/api/')
  ) {
    return '/';
  }
  return trimmed;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const record = loginFailures.get(ip);
  if (!record) return false;
  if (record.resetAt <= now) {
    loginFailures.delete(ip);
    return false;
  }
  return record.count >= RATE_LIMIT_MAX_FAILURES;
}

function recordFailure(ip: string): void {
  const now = Date.now();
  const existing = loginFailures.get(ip);
  if (!existing || existing.resetAt <= now) {
    loginFailures.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

function clearFailures(ip: string): void {
  loginFailures.delete(ip);
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderLoginPage(nextPath: string, mode: BetaAuthConfig['mode']): string {
  const subtitle =
    mode === 'whitelist'
      ? 'Enter your whitelisted name and personal invite code to enter Procedura.'
      : 'Enter your display name and the beta invite code to enter Procedura.';
  const namePlaceholder = mode === 'whitelist' ? 'Your whitelisted name' : 'Your display name';
  const safeNext = escapeHtmlAttr(nextPath);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Legends of Procedura — Closed Beta Access</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;800&family=Inter:wght@400;500;600;700&display=swap"
      rel="stylesheet"
    />
    <style>
      :root {
        --bg-soot: #120E0A;
        --bg-obsidian: #120E0A;
        --bg-card: #1e1712;
        --brass-primary: #c99a47;
        --brass-bright: #f5d07a;
        --gold-primary: #d4a857;
        --gold-bright: #fde047;
        --parchment: #f4ebd9;
        --muted: #a8967d;
        --crimson: #D93829;
        --cobalt: #2B7CE9;
        --border-subtle: rgba(201, 154, 71, 0.28);
        --border-strong: rgba(201, 154, 71, 0.58);
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        padding: 0;
        min-height: 100%;
        background:
          radial-gradient(ellipse at 50% 28%, rgba(201, 154, 71, 0.14) 0%, rgba(30, 23, 18, 0.88) 46%, #120E0A 100%),
          var(--bg-soot);
        color: var(--parchment);
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 34px 21px;
        -webkit-font-smoothing: antialiased;
      }

      .gate-card {
        position: relative;
        width: min(460px, 100%);
        background: linear-gradient(165deg, rgba(33, 25, 19, 0.96) 0%, rgba(18, 14, 10, 0.98) 100%);
        border: 1px solid var(--border-strong);
        border-radius: 14px;
        padding: 34px 34px 28px;
        box-shadow:
          0 28px 72px rgba(0, 0, 0, 0.78),
          0 0 0 1px rgba(245, 208, 122, 0.14) inset,
          0 0 0 3px rgba(34, 24, 15, 0.85) inset,
          0 0 0 4px rgba(154, 110, 42, 0.22) inset;
      }

      .gate-card::before {
        content: '';
        position: absolute;
        top: 6px;
        left: 24px;
        right: 24px;
        height: 1px;
        background: linear-gradient(90deg, transparent, rgba(212, 168, 87, 0.65), transparent);
      }

      .badge {
        display: inline-block;
        font-size: 0.68rem;
        font-weight: 700;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--gold-primary);
        border: 1px solid rgba(212, 168, 87, 0.4);
        background: rgba(212, 168, 87, 0.1);
        padding: 4px 10px;
        border-radius: 999px;
        margin-bottom: 13px;
      }

      h1 {
        margin: 0 0 8px;
        font-family: 'Cinzel', Georgia, serif;
        font-size: 1.78rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        color: #fff4de;
      }

      .subtitle {
        margin: 0 0 21px;
        font-size: 0.86rem;
        line-height: 1.5;
        color: var(--muted);
      }

      label {
        display: block;
        font-family: 'Cinzel', Georgia, serif;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--gold-primary);
        margin-bottom: 6px;
      }

      .field {
        margin-bottom: 16px;
      }

      input {
        width: 100%;
        padding: 11px 13px;
        border-radius: 6px;
        border: 1px solid var(--border-subtle);
        background: rgba(18, 14, 10, 0.92);
        color: var(--parchment);
        font-size: 0.9rem;
        font-family: inherit;
        outline: none;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }

      input:focus {
        border-color: var(--gold-primary);
        box-shadow: 0 0 0 2px rgba(212, 168, 87, 0.2);
      }

      .error-box {
        display: none;
        margin-bottom: 16px;
        padding: 10px 12px;
        border-radius: 6px;
        border: 1px solid rgba(239, 68, 68, 0.5);
        background: rgba(153, 27, 27, 0.24);
        color: #fecaca;
        font-size: 0.82rem;
        line-height: 1.4;
      }

      .error-box.visible {
        display: block;
      }

      button {
        width: 100%;
        margin-top: 8px;
        padding: 13px 18px;
        border-radius: 6px;
        border: 1px solid rgba(253, 224, 71, 0.75);
        background: linear-gradient(135deg, #fde047 0%, #d4a857 52%, #b4781f 100%);
        color: #161006;
        font-family: 'Cinzel', Georgia, serif;
        font-size: 0.95rem;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        cursor: pointer;
        box-shadow: 0 8px 26px rgba(212, 168, 87, 0.32);
        transition: transform 0.12s ease, filter 0.15s ease;
      }

      button:hover:not(:disabled) {
        filter: brightness(1.07);
        transform: translateY(-1px);
      }

      button:active:not(:disabled) {
        transform: translateY(1px);
      }

      button:disabled {
        opacity: 0.55;
        cursor: not-allowed;
        transform: none;
      }

      .footer-note {
        margin-top: 21px;
        text-align: center;
        font-size: 0.74rem;
        color: var(--muted);
      }

      @media (prefers-reduced-motion: reduce) {
        *,
        *::before,
        *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
        }
      }
    </style>
  </head>
  <body>
    <main class="gate-card">
      <div class="badge">Closed Beta Whitelist</div>
      <h1>LEGENDS OF PROCEDURA</h1>
      <p class="subtitle">${subtitle}</p>

      <div id="error-box" class="error-box" role="alert"></div>

      <form id="login-form" novalidate>
        <input type="hidden" id="next-path" value="${safeNext}" />

        <div class="field">
          <label for="beta-name">Name</label>
          <input
            id="beta-name"
            name="name"
            type="text"
            autocomplete="username"
            placeholder="${namePlaceholder}"
            required
            autofocus
          />
        </div>

        <div class="field">
          <label for="beta-code">Invite Code</label>
          <input
            id="beta-code"
            name="code"
            type="password"
            autocomplete="current-password"
            placeholder="Enter invite code"
            required
          />
        </div>

        <button id="submit-btn" type="submit">Enter the Dungeon</button>
      </form>

      <div class="footer-note">Friends-only playtest build &bull; Ask the host for an invite code</div>
    </main>

    <script>
      const form = document.getElementById('login-form');
      const nameInput = document.getElementById('beta-name');
      const codeInput = document.getElementById('beta-code');
      const nextInput = document.getElementById('next-path');
      const errorBox = document.getElementById('error-box');
      const submitBtn = document.getElementById('submit-btn');

      function showError(msg) {
        errorBox.textContent = msg;
        errorBox.classList.add('visible');
      }

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        errorBox.classList.remove('visible');

        const name = nameInput.value.trim();
        const code = codeInput.value.trim();
        if (!name || !code) {
          showError('Please enter both your name and invite code.');
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Verifying...';

        try {
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, code }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            showError(data.error || 'Access denied. Check your name and invite code.');
            submitBtn.disabled = false;
            submitBtn.textContent = 'Enter the Dungeon';
            return;
          }
          window.location.href = nextInput.value || '/';
        } catch (_err) {
          showError('Could not reach the server. Please try again.');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Enter the Dungeon';
        }
      });
    </script>
  </body>
</html>`;
}

export function registerBetaAuthRoutes(app: Express, config: BetaAuthConfig): void {
  app.get('/login', (req: Request, res: Response) => {
    const nextPath = sanitizeNextPath(req.query.next);
    if (!config.enabled || getSessionFromRequest(req, config)) {
      res.redirect(nextPath);
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(renderLoginPage(nextPath, config.mode));
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const session = getSessionFromRequest(req, config);
    res.json({
      authEnabled: config.enabled,
      authenticated: Boolean(session),
      username: session?.username || null,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!config.enabled) {
      res.json({ ok: true, username: 'LocalDev' });
      return;
    }

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        error: 'Too many failed attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!rawName || !rawCode) {
      res.status(400).json({ error: 'Name and invite code are required.' });
      return;
    }

    let matchedDisplayName: string | null = null;
    let matchedKey: string | null = null;
    let matchedCode: string | null = null;

    if (config.mode === 'whitelist') {
      const key = rawName.toLowerCase();
      const entry = config.whitelist.get(key);
      if (entry && safeEqual(rawCode, entry.code)) {
        matchedDisplayName = entry.displayName;
        matchedKey = key;
        matchedCode = entry.code;
      }
    } else if (config.mode === 'invite_code') {
      if (rawName.length <= 32 && safeEqual(rawCode, config.sharedInviteCode)) {
        matchedDisplayName = rawName;
        matchedKey = rawName.toLowerCase();
        matchedCode = config.sharedInviteCode;
      }
    }

    if (!matchedDisplayName || !matchedKey || !matchedCode) {
      recordFailure(ip);
      res.status(401).json({
        error: 'Not on the beta whitelist or invalid invite code.',
      });
      return;
    }

    clearFailures(ip);
    const token = createSessionToken(matchedDisplayName, matchedKey, matchedCode, config);
    const cookieParts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isSecureRequest(req)) {
      cookieParts.push('Secure');
    }

    res.setHeader('Set-Cookie', cookieParts.join('; '));
    res.json({ ok: true, username: matchedDisplayName });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const cookieParts = [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (isSecureRequest(req)) {
      cookieParts.push('Secure');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
    res.json({ ok: true });
  });

  app.get('/logout', (req: Request, res: Response) => {
    const cookieParts = [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (isSecureRequest(req)) {
      cookieParts.push('Secure');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
    res.redirect('/login');
  });
}

export function requireBetaAuthMiddleware(config: BetaAuthConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!config.enabled) {
      next();
      return;
    }

    // Allow health check and auth endpoints without a session
    if (
      req.path === '/api/health' ||
      req.path === '/login' ||
      req.path === '/logout' ||
      req.path.startsWith('/api/auth/')
    ) {
      next();
      return;
    }

    const session = getSessionFromRequest(req, config);
    if (session) {
      next();
      return;
    }

    const isHtmlNavigation =
      req.method === 'GET' &&
      (req.path === '/' ||
        req.path.startsWith('/room/') ||
        (req.headers.accept || '').includes('text/html'));

    if (isHtmlNavigation) {
      const nextParam = encodeURIComponent(sanitizeNextPath(req.originalUrl));
      res.redirect(`/login?next=${nextParam}`);
      return;
    }

    res.status(401).json({ error: 'Authentication required' });
  };
}
