const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH']);

export type GuardDecision = { ok: true } | { ok: false; status: number; error: string };

export function isAllowedLocalHost(host?: string | null): boolean {
  if (!host) return false;
  return LOCAL_HOST_RE.test(host.trim());
}

function parseLocalHostPort(host: string): string | null {
  const m = LOCAL_HOST_RE.exec(host.trim());
  if (!m) return null;
  return m[2] ?? '';
}

export function validateLocalRequest(input: {
  method: string;
  pathname: string;
  host?: string | null;
  origin?: string | null;
  secFetchSite?: string | null;
  contentType?: string | null;
}): GuardDecision {
  const method = input.method.toUpperCase();
  const host = (input.host ?? '').trim();

  // Prevent DNS rebinding: only accept Host headers pointing to loopback.
  if (!isAllowedLocalHost(host)) {
    return { ok: false, status: 403, error: 'Forbidden host.' };
  }

  if (!input.pathname.startsWith('/api/')) {
    return { ok: true };
  }

  // Enforce same-origin when browser sends Sec-Fetch-Site.
  const fetchSite = (input.secFetchSite ?? '').trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, status: 403, error: 'Cross-site API requests are forbidden.' };
  }

  // Enforce Origin header matches local host & port when present.
  const origin = (input.origin ?? '').trim();
  if (origin) {
    try {
      const u = new URL(origin);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return { ok: false, status: 403, error: 'Invalid request origin.' };
      }
      const originPort = parseLocalHostPort(u.host);
      const hostPort = parseLocalHostPort(host);
      if (originPort === null || hostPort === null || originPort !== hostPort) {
        return { ok: false, status: 403, error: 'Cross-origin API requests are forbidden.' };
      }
    } catch {
      return { ok: false, status: 403, error: 'Invalid request origin.' };
    }
  }

  // Require application/json on POST/PUT/PATCH so browsers must issue a CORS preflight
  // (blocks simple text/plain and form-encoded CSRF attacks from external websites).
  if (MUTATING_METHODS.has(method)) {
    const ct = (input.contentType ?? '').trim().toLowerCase();
    if (!ct.startsWith('application/json')) {
      return { ok: false, status: 415, error: 'Content-Type must be application/json.' };
    }
  }

  return { ok: true };
}
