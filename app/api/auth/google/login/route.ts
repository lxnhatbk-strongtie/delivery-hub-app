import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  OAUTH_STATE_COOKIE,
  buildGoogleAuthorizeUrl,
  createPkceChallenge,
  getGoogleAuthConfig,
  isCloudAuthRequired,
  resolvePublicOrigin,
} from '@/lib/google-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = resolvePublicOrigin(req.url, req.headers);
  const noStore = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache' };
  if (!isCloudAuthRequired()) {
    return NextResponse.redirect(`${origin}/`, { headers: noStore });
  }

  const cfg = getGoogleAuthConfig(origin);
  if (!cfg.configured) {
    return NextResponse.redirect(`${origin}/login?error=not_configured`, { headers: noStore });
  }

  const state = crypto.randomBytes(24).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = await createPkceChallenge(codeVerifier);
  const authorizeUrl = buildGoogleAuthorizeUrl(state, cfg.redirectUri, cfg.clientId, codeChallenge);
  const res = NextResponse.redirect(authorizeUrl, { headers: noStore });
  res.cookies.set(OAUTH_STATE_COOKIE, `${state}.${codeVerifier}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: origin.startsWith('https://') || Boolean(process.env.K_SERVICE),
    maxAge: 600,
    path: '/',
  });
  return res;
}
