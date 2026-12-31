import { NextRequest, NextResponse } from 'next/server';
import {
  getGoogleAuthConfig,
  isCloudAuthRequired,
  isEmailAllowed,
  resolvePublicOrigin,
  SESSION_COOKIE,
  verifySession,
} from '@/lib/google-auth';
import { validateLocalRequest } from '@/lib/request-guard';

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/health',
  '/api/auth/google/login',
  '/api/auth/google/callback',
  '/api/auth/logout',
]);

export async function proxy(request: NextRequest) {
  // Use authoritative Host header (never trust client-spoofable X-Forwarded-Host).
  const host = request.headers.get('host');
  const pathname = request.nextUrl.pathname;
  const cloudMode = isCloudAuthRequired();
  const isCloudRunRuntime = Boolean(process.env.K_SERVICE);
  const allowedHosts = (process.env.ALLOWED_HOSTS ?? '')
    .split(/[\s,;]+/)
    .map((h) => h.trim())
    .filter(Boolean);

  const decision = validateLocalRequest({
    method: request.method,
    pathname,
    host,
    origin: request.headers.get('origin'),
    secFetchSite: request.headers.get('sec-fetch-site'),
    contentType: request.headers.get('content-type'),
    cloudMode,
    allowedHosts,
    allowCloudRunDefault: cloudMode && (isCloudRunRuntime || allowedHosts.length === 0),
    isCloudRunRuntime,
  });

  if (!decision.ok) {
    return NextResponse.json(
      { error: decision.error, code: 'FORBIDDEN' },
      { status: decision.status, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Always strip client-supplied identity headers before forwarding.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete('x-abacus-user-email');
  requestHeaders.delete('x-auth-user-email');

  if (cloudMode && !PUBLIC_PATHS.has(pathname)) {
    const origin = resolvePublicOrigin(request.url, request.headers);
    const authCfg = getGoogleAuthConfig(origin);
    const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
    const session = authCfg.configured ? await verifySession(sessionToken, authCfg.authSecret) : null;
    const authorized = !!session && isEmailAllowed(session.email, authCfg.allowedEmails);

    if (!authorized) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          {
            error: authCfg.configured
              ? 'Vui lòng đăng nhập bằng tài khoản Google được cấp quyền.'
              : 'Google Sign-In chưa được cấu hình đầy đủ trên máy chủ.',
            code: 'UNAUTHENTICATED',
          },
          { status: 401, headers: { 'Cache-Control': 'no-store' } },
        );
      }
      const loginUrl = new URL('/login', origin);
      if (!authCfg.configured) loginUrl.searchParams.set('error', 'not_configured');
      const redirectRes = NextResponse.redirect(loginUrl);
      redirectRes.headers.set('Cache-Control', 'no-store');
      if (origin.startsWith('https://')) {
        redirectRes.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
      return redirectRes;
    }

    requestHeaders.set('x-auth-user-email', session.email);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (pathname.startsWith('/api/') || pathname === '/login') {
    response.headers.set('Cache-Control', 'no-store');
  }
  if (cloudMode && resolvePublicOrigin(request.url, request.headers).startsWith('https://')) {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static/|_next/image|(?:favicon\\.svg|apple-touch-icon\\.png|icon-(?:192|512)\\.png|og-image\\.png|manifest\\.webmanifest)$).*)'],
};
