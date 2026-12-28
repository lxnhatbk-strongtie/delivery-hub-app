import { EMAIL_RE } from '@/lib/validation';

export const SESSION_COOKIE = 'dh_session';
export const OAUTH_STATE_COOKIE = 'dh_google_state';
export const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

export type SessionUser = {
  email: string;
  name: string;
  exp: number;
};

export type GoogleAuthConfig = {
  clientId: string;
  clientSecret: string;
  authSecret: string;
  allowedEmails: string[];
  redirectUri: string;
  configured: boolean;
};

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const LOOPBACK_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const MAX_SESSION_TOKEN_LEN = 2048;

export function isCloudAuthRequired(): boolean {
  return process.env.JIRA_LOCAL_MODE !== 'true';
}

export function parseAllowedEmails(raw?: string | null): string[] {
  return Array.from(
    new Set(
      (raw ?? '')
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

export function isEmailAllowed(email: string, allowlist: string[]): boolean {
  const normalized = email.trim().toLowerCase();
  if (!EMAIL_RE.test(normalized) || allowlist.length === 0) return false;
  const domainPart = `@${normalized.split('@')[1]}`;
  return allowlist.some((rule) => {
    if (rule.startsWith('@')) {
      return rule.length > 3 && rule.includes('.') && domainPart === rule;
    }
    return normalized === rule;
  });
}

export function resolvePublicOrigin(reqUrl: string, headers: Pick<Headers, 'get'>): string {
  const explicit = (process.env.APP_ORIGIN ?? '').trim().replace(/\/+$/, '');
  if (explicit) {
    try {
      const u = new URL(explicit);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
    } catch {
      // fall through to Host header
    }
  }
  // Never trust unvalidated X-Forwarded-Host (prevents Host header poisoning / open redirect).
  const host = (headers.get('host') ?? '').split(',')[0]?.trim();
  if (host) {
    const isLoopback = LOOPBACK_HOST_RE.test(host);
    if (isCloudAuthRequired() && !isLoopback) {
      // Always enforce HTTPS on non-loopback cloud origins (ignore spoofed X-Forwarded-Proto: http).
      return `https://${host}`;
    }
    const rawProto = (headers.get('x-forwarded-proto') ?? '').split(',')[0]?.trim().toLowerCase();
    const proto = rawProto === 'https' || rawProto === 'http' ? rawProto : (isLoopback ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return new URL(reqUrl).origin;
}

export function getGoogleAuthConfig(origin?: string): GoogleAuthConfig {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? '').trim();
  const authSecret = (process.env.AUTH_SECRET ?? '').trim();
  const allowedEmails = parseAllowedEmails(process.env.ALLOWED_EMAILS);
  const baseOrigin = (origin ?? process.env.APP_ORIGIN ?? 'http://localhost:3000').replace(/\/+$/, '');
  const redirectUri = `${baseOrigin}/api/auth/google/callback`;
  const configured = !!(clientId && clientSecret && authSecret.length >= 32 && allowedEmails.length > 0);
  return { clientId, clientSecret, authSecret, allowedEmails, redirectUri, configured };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signSession(user: SessionUser, secret: string): Promise<string> {
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET must be at least 32 characters.');
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify(user)));
  const key = await importHmacKey(secret);
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySession(token: string | undefined | null, secret: string): Promise<SessionUser | null> {
  if (!token || token.length > MAX_SESSION_TOKEN_LEN || !secret || secret.length < 32) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const sigBytes = fromBase64Url(sigB64);
  const payloadBytes = fromBase64Url(payloadB64);
  if (!sigBytes || !payloadBytes) return null;
  try {
    const key = await importHmacKey(secret);
    const ok = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as BufferSource,
      new TextEncoder().encode(payloadB64),
    );
    if (!ok) return null;
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<SessionUser>;
    if (typeof parsed.email !== 'string' || typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp)) return null;
    const email = parsed.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return null;
    const now = Date.now();
    if (parsed.exp <= now || parsed.exp > now + SESSION_TTL_SEC * 1000 + 60_000) return null;
    return {
      email,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 120) : email,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export async function createPkceChallenge(verifier: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

export function buildGoogleAuthorizeUrl(
  state: string,
  redirectUri: string,
  clientId: string,
  codeChallenge?: string,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
    ...(codeChallenge ? { code_challenge: codeChallenge, code_challenge_method: 'S256' } : {}),
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri: string,
  clientId: string,
  clientSecret: string,
  codeVerifier?: string,
): Promise<{ access_token: string }> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(body.error || `Google token exchange failed (${res.status})`);
  }
  return { access_token: body.access_token };
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<{ email: string; name: string; emailVerified: boolean }> {
  const res = await fetch(GOOGLE_USERINFO_URL, {
    cache: 'no-store',
    redirect: 'error',
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Google userinfo failed (${res.status})`);
  const body = (await res.json().catch(() => ({}))) as { email?: string; name?: string; email_verified?: boolean };
  return {
    email: String(body.email ?? '').trim().toLowerCase(),
    name: String(body.name ?? body.email ?? '').trim(),
    emailVerified: body.email_verified === true,
  };
}
