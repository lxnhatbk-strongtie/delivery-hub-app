const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i;
const CLOUD_RUN_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]+)*\.run\.app$/i;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH']);

export type GuardDecision = { ok: true } | { ok: false; status: number; error: string };

export function isAllowedLocalHost(host?: string | null): boolean {
  if (!host) return false;
  return LOCAL_HOST_RE.test(host.trim());
}

export function isAllowedHost(
  host?: string | null,
  opts?: { cloudMode?: boolean; allowedHosts?: string[]; allowCloudRunDefault?: boolean; isCloudRunRuntime?: boolean },
): boolean {
  if (!host) return false;
  const normalized = host.trim().toLowerCase();
  if (!opts?.cloudMode) {
    return LOCAL_HOST_RE.test(normalized);
  }

  const list = (opts.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (list.length > 0) {
    return list.includes(normalized);
  }
  if (opts.allowCloudRunDefault && CLOUD_RUN_HOST_RE.test(normalized)) {
    return true;
  }
  // Never accept loopback Host on real Cloud Run; allow only for local non-K_SERVICE testing when ALLOWED_HOSTS is unset.
  if (!opts.isCloudRunRuntime && LOCAL_HOST_RE.test(normalized)) {
    return true;
  }
  return false;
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
  cloudMode?: boolean;
  allowedHosts?: string[];
  allowCloudRunDefault?: boolean;
  isCloudRunRuntime?: boolean;
}): GuardDecision {
  const method = input.method.toUpperCase();
  const host = (input.host ?? '').trim();

  // Prevent DNS rebinding / Host header spoofing.
  if (
    !isAllowedHost(host, {
      cloudMode: input.cloudMode,
      allowedHosts: input.allowedHosts,
      allowCloudRunDefault: input.allowCloudRunDefault,
      isCloudRunRuntime: input.isCloudRunRuntime,
    })
  ) {
    return { ok: false, status: 403, error: 'Forbidden host.' };
  }

  if (!input.pathname.startsWith('/api/')) {
    return { ok: true };
  }

  // OAuth callback & health endpoints may be navigated cross-site (from Google OAuth redirect or GCP health probe).
  if (
    input.pathname === '/api/health' ||
    input.pathname === '/api/auth/google/login' ||
    input.pathname === '/api/auth/google/callback'
  ) {
    return { ok: true };
  }

  // Enforce same-origin when browser sends Sec-Fetch-Site.
  const fetchSite = (input.secFetchSite ?? '').trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, status: 403, error: 'Cross-site API requests are forbidden.' };
  }

  // Enforce Origin header matches request host & port when present.
  const origin = (input.origin ?? '').trim();
  if (origin) {
    try {
      const u = new URL(origin);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return { ok: false, status: 403, error: 'Invalid request origin.' };
      }
      const originHost = u.host.toLowerCase();
      const reqHost = host.toLowerCase();
      if (originHost !== reqHost) {
        // Also allow localhost <-> 127.0.0.1 on the exact same port in local mode.
        const originPort = parseLocalHostPort(originHost);
        const hostPort = parseLocalHostPort(reqHost);
        if (originPort === null || hostPort === null || originPort !== hostPort) {
          return { ok: false, status: 403, error: 'Cross-origin API requests are forbidden.' };
        }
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
