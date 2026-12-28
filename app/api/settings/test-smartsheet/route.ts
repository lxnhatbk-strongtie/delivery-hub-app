import { NextResponse } from 'next/server';
import { envSmartsheetToken, isLocalMode, readSettings } from '@/lib/settings-store';
import { decrypt, errorResponse, getOwnerKey } from '@/lib/jira';

export const dynamic = 'force-dynamic';

// Tests a Smartsheet token: the one typed in the form, else the one saved in Settings, else .env.local.
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (body !== null && (typeof body !== 'object' || Array.isArray(body))) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
    }
    const cloudMode = !isLocalMode();
    const row = await readSettings(await getOwnerKey());
    const provided = cloudMode ? '' : (typeof body?.apiToken === 'string' ? body.apiToken.trim() : '');
    const token = (cloudMode ? (envSmartsheetToken() || '') : (provided || decrypt(row?.smartsheetTokenEncrypted) || envSmartsheetToken() || '')).trim();
    if (!token) return NextResponse.json({ error: 'Chưa có Smartsheet token để kiểm tra.' }, { status: 400 });
    const res = await fetch('https://api.smartsheet.com/2.0/users/me', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!res) return NextResponse.json({ error: 'Không kết nối được tới Smartsheet.' }, { status: 502 });
    if (res.status === 401) return NextResponse.json({ error: 'Smartsheet từ chối token: không đúng hoặc đã bị thu hồi.' }, { status: 401 });
    if (!res.ok) return NextResponse.json({ error: `Smartsheet trả về lỗi ${res.status}.` }, { status: 502 });
    const me = (await res.json().catch(() => ({}))) as { name?: string; email?: string };
    return NextResponse.json({ ok: true, displayName: me?.name ?? '', emailAddress: me?.email ?? '' });
  } catch (e) {
    return errorResponse(e);
  }
}
