import { NextResponse } from 'next/server';
import { SESSION_COOKIE, resolvePublicOrigin } from '@/lib/google-auth';

export const dynamic = 'force-dynamic';

// POST-only logout (with Content-Type: application/json enforced by proxy.ts) to prevent Logout CSRF.
export async function POST(req: Request) {
  const origin = resolvePublicOrigin(req.url, req.headers);
  const isSecure = origin.startsWith('https://') || Boolean(process.env.K_SERVICE);
  const res = NextResponse.json(
    { ok: true },
    { headers: { 'Cache-Control': 'no-store, private', Pragma: 'no-cache' } },
  );
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    maxAge: 0,
    path: '/',
  });
  return res;
}
