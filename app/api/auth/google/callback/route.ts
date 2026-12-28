import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_SEC,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
  getGoogleAuthConfig,
  isCloudAuthRequired,
  isEmailAllowed,
  resolvePublicOrigin,
  signSession,
} from '@/lib/google-auth';

export const dynamic = 'force-dynamic';

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export async function GET(req: Request) {
  const origin = resolvePublicOrigin(req.url, req.headers);
  const isSecure = origin.startsWith('https://') || Boolean(process.env.K_SERVICE);
  const noStore = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache' };

  if (!isCloudAuthRequired()) {
    return NextResponse.redirect(`${origin}/`, { headers: noStore });
  }

  const cfg = getGoogleAuthConfig(origin);
  const failRedirect = (reason: string) => {
    const res = NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(reason)}`, { headers: noStore });
    res.cookies.set(OAUTH_STATE_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure,
      maxAge: 0,
      path: '/',
    });
    return res;
  };

  if (!cfg.configured) {
    return failRedirect('not_configured');
  }

  const url = new URL(req.url);
  if (url.searchParams.get('error')) {
    return failRedirect('access_denied');
  }

  const code = (url.searchParams.get('code') ?? '').trim();
  const state = (url.searchParams.get('state') ?? '').trim();
  const cookieStore = await cookies();
  const rawStateCookie = (cookieStore.get(OAUTH_STATE_COOKIE)?.value ?? '').trim();
  const parts = rawStateCookie.split('.');
  const expectedState = parts.length === 2 ? parts[0] : '';
  const codeVerifier = parts.length === 2 ? parts[1] : '';

  if (!code || !state || !expectedState || !codeVerifier || !safeEqual(state, expectedState)) {
    return failRedirect('invalid_state');
  }

  try {
    const { access_token } = await exchangeGoogleCode(
      code,
      cfg.redirectUri,
      cfg.clientId,
      cfg.clientSecret,
      codeVerifier,
    );
    const info = await fetchGoogleUserInfo(access_token);
    if (!info.emailVerified || !isEmailAllowed(info.email, cfg.allowedEmails)) {
      return failRedirect('not_allowed');
    }

    const token = await signSession(
      {
        email: info.email,
        name: info.name || info.email,
        exp: Date.now() + SESSION_TTL_SEC * 1000,
      },
      cfg.authSecret,
    );

    const res = NextResponse.redirect(`${origin}/`, { headers: noStore });
    res.cookies.set(OAUTH_STATE_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure,
      maxAge: 0,
      path: '/',
    });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure,
      maxAge: SESSION_TTL_SEC,
      path: '/',
    });
    return res;
  } catch {
    return failRedirect('auth_failed');
  }
}
