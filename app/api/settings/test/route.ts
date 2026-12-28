import { NextResponse } from 'next/server';
import { readSettings, envToken, isLocalMode } from '@/lib/settings-store';
import { decrypt, defaultBaseUrl, defaultEmail, errorResponse, getOwnerKey, jiraFetch, normalizeBaseUrl } from '@/lib/jira';

export const dynamic = 'force-dynamic';

// Tests the connection with the values typed in the form (falls back to stored values only for the saved host).
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (body !== null && (typeof body !== 'object' || Array.isArray(body))) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
    }
    const cloudMode = !isLocalMode();
    const providedBaseUrl = typeof body?.baseUrl === 'string' && body.baseUrl.trim() ? normalizeBaseUrl(body.baseUrl) : null;
    if (typeof body?.baseUrl === 'string' && body.baseUrl.trim() && !providedBaseUrl) {
      return NextResponse.json({ error: 'JIRA URL không hợp lệ.' }, { status: 400 });
    }
    if (cloudMode) {
      const envBaseUrl = normalizeBaseUrl(defaultBaseUrl());
      if (providedBaseUrl && providedBaseUrl !== envBaseUrl) {
        return NextResponse.json(
          { error: 'Không thể kiểm tra kết nối sang JIRA URL khác trên Cloud Run.' },
          { status: 403 },
        );
      }
      const envEmail = defaultEmail().trim();
      if (typeof body?.jiraEmail === 'string' && body.jiraEmail.trim() && body.jiraEmail.trim().toLowerCase() !== envEmail.toLowerCase()) {
        return NextResponse.json(
          { error: 'Không thể đổi email JIRA trên Cloud Run.' },
          { status: 403 },
        );
      }
    }

    const ownerKey = await getOwnerKey();
    const row = await readSettings(ownerKey);
    const savedBaseUrl = normalizeBaseUrl(cloudMode ? defaultBaseUrl() : (row?.baseUrl || defaultBaseUrl()));
    const savedEmail = (cloudMode ? defaultEmail() : (row?.jiraEmail || defaultEmail())).trim();

    const baseUrl = cloudMode ? savedBaseUrl : (providedBaseUrl ?? savedBaseUrl);
    if (!baseUrl) return NextResponse.json({ error: 'JIRA URL không hợp lệ.' }, { status: 400 });

    const providedToken = cloudMode ? '' : (typeof body?.apiToken === 'string' ? body.apiToken.trim() : '');
    // Never forward a stored/env token to a different JIRA host than the one configured.
    if (providedBaseUrl && savedBaseUrl && providedBaseUrl !== savedBaseUrl && !providedToken) {
      return NextResponse.json(
        { error: 'Khi đổi sang JIRA URL khác, vui lòng nhập API token mới để kiểm tra.' },
        { status: 400 },
      );
    }

    const email = cloudMode ? savedEmail : (typeof body?.jiraEmail === 'string' && body.jiraEmail.trim() ? body.jiraEmail : savedEmail).trim();
    const token = (cloudMode ? (envToken() || '') : (providedToken || decrypt(row?.tokenEncrypted) || envToken() || '')).trim();
    if (!email) return NextResponse.json({ error: 'Chưa có email JIRA để kiểm tra.' }, { status: 400 });
    if (!token) return NextResponse.json({ error: 'Chưa có API token để kiểm tra.' }, { status: 400 });

    const me = await jiraFetch<{ displayName?: string; emailAddress?: string; timeZone?: string }>(
      { ownerKey: `test:${ownerKey}`, baseUrl, email, token },
      '/rest/api/3/myself',
      { cacheable: false },
    );
    return NextResponse.json({ ok: true, displayName: me?.displayName ?? '', emailAddress: me?.emailAddress ?? email, timeZone: me?.timeZone ?? '' });
  } catch (e) {
    return errorResponse(e);
  }
}
