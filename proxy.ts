import { NextRequest, NextResponse } from 'next/server';
import { validateLocalRequest } from '@/lib/request-guard';

export function proxy(request: NextRequest) {
  const host = request.headers.get('host');
  const pathname = request.nextUrl.pathname;

  const decision = validateLocalRequest({
    method: request.method,
    pathname,
    host,
    origin: request.headers.get('origin'),
    secFetchSite: request.headers.get('sec-fetch-site'),
    contentType: request.headers.get('content-type'),
  });

  if (!decision.ok) {
    return NextResponse.json(
      { error: decision.error, code: 'FORBIDDEN' },
      { status: decision.status, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Strip untrusted identity spoof header in local mode.
  const requestHeaders = new Headers(request.headers);
  if (process.env.JIRA_LOCAL_MODE === 'true') {
    requestHeaders.delete('x-abacus-user-email');
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (pathname.startsWith('/api/')) {
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.svg|icon-.*\\.png|og-image\\.png).*)'],
};
