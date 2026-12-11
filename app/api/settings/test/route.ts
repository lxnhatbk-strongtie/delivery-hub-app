import { NextResponse } from 'next/server';
import { readSettings, envToken } from '@/lib/settings-store';
import { decrypt, defaultBaseUrl, defaultEmail, errorResponse, getOwnerKey, jiraFetch, normalizeBaseUrl } from '@/lib/jira';

export const dynamic = 'force-dynamic';

// Tests the connection with the values typed in the form (falls back to the stored ones).
export async function POST(req: Request) {
  try {
    const ownerKey = await getOwnerKey();
    const body = (await req.json().catch(() => ({}))) as { jiraEmail?: string; baseUrl?: string; apiToken?: string };
    const row = await readSettings(ownerKey);
    const email = (body?.jiraEmail || row?.jiraEmail || defaultEmail()).trim();
    const baseUrl = normalizeBaseUrl(body?.baseUrl || row?.baseUrl || defaultBaseUrl());
    const token = (body?.apiToken || decrypt(row?.tokenEncrypted) || envToken() || '').trim();
    if (!baseUrl) return NextResponse.json({ error: 'JIRA URL không hợp lệ.' }, { status: 400 });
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
