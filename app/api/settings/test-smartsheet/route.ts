import { NextResponse } from 'next/server';
import { envSmartsheetToken, readSettings } from '@/lib/settings-store';
import { decrypt, errorResponse, getOwnerKey } from '@/lib/jira';

export const dynamic = 'force-dynamic';

// Tests a Smartsheet token: the one typed in the form, else the one saved in Settings, else .env.local.
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { apiToken?: string };
    const row = await readSettings(await getOwnerKey());
    const token = (body?.apiToken || decrypt(row?.smartsheetTokenEncrypted) || envSmartsheetToken() || '').trim();
    if (!token) return NextResponse.json({ error: 'Chưa có Smartsheet token để kiểm tra.' }, { status: 400 });
    const res = await fetch('https://api.smartsheet.com/2.0/users/me', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res) return NextResponse.json({ error: 'Không kết nối được tới Smartsheet.' }, { status: 502 });
    if (res.status === 401) return NextResponse.json({ error: 'Smartsheet từ chối token: không đúng hoặc đã bị thu hồi.' }, { status: 401 });
    if (!res.ok) return NextResponse.json({ error: `Smartsheet trả về lỗi ${res.status}.` }, { status: 502 });
    const me = (await res.json().catch(() => ({}))) as { name?: string; email?: string };
    return NextResponse.json({ ok: true, displayName: me?.name ?? '', emailAddress: me?.email ?? '' });
  } catch (e) {
    return errorResponse(e);
  }
}
