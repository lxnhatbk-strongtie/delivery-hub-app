import { NextResponse } from 'next/server';
import { readSettings, writeSettings, removeSettingsToken, envToken, isLocalMode, ExtraSheet } from '@/lib/settings-store';
import { FEEDBACK_APPS } from '@/lib/feedback-apps';
import { clearCacheFor, defaultBaseUrl, defaultEmail, encrypt, errorResponse, getOwnerKey, normalizeBaseUrl } from '@/lib/jira';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const ownerKey = await getOwnerKey();
    const row = await readSettings(ownerKey);
    const hasEnvToken = !!envToken();
    return NextResponse.json({
      configured: !!row?.tokenEncrypted || hasEnvToken,
      source: row?.tokenEncrypted ? (isLocalMode() ? 'memory' : 'db') : hasEnvToken ? 'env' : 'none',
      localMode: isLocalMode(),
      jiraEmail: row?.jiraEmail ?? defaultEmail(),
      baseUrl: row?.baseUrl ?? defaultBaseUrl(),
      tokenLast4: row?.tokenLast4 ?? null,
      pinnedProjects: row?.pinnedProjects ?? [],
      smartsheetSource: row?.smartsheetTokenEncrypted ? 'saved' : 'none',
      smartsheetLast4: row?.smartsheetTokenLast4 ?? null,
      sheets: row?.sheets ?? FEEDBACK_APPS.map((a) => ({ sheetId: String(a.sheetId), name: a.name })),
      teamEmails: row?.teamEmails ?? [],
      teamProfiles: row?.teamProfiles ?? {},
      updatedAt: row?.updatedAt ?? null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request) {
  try {
    const ownerKey = await getOwnerKey();
    const body = (await req.json().catch(() => ({}))) as { jiraEmail?: string; baseUrl?: string; apiToken?: string; pinnedProjects?: string[]; smartsheetToken?: string; sheets?: { sheetId?: string; name?: string }[]; teamEmails?: string[]; teamProfiles?: Record<string, { title?: string; location?: string }> };
    const existing = await readSettings(ownerKey);

    const jiraEmail = (body?.jiraEmail ?? existing?.jiraEmail ?? defaultEmail()).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(jiraEmail)) {
      return NextResponse.json({ error: 'Email không hợp lệ.' }, { status: 400 });
    }
    const baseUrl = normalizeBaseUrl(body?.baseUrl ?? existing?.baseUrl ?? defaultBaseUrl());
    if (!baseUrl) {
      return NextResponse.json({ error: 'JIRA URL phải có dạng https://<tên>.atlassian.net' }, { status: 400 });
    }
    const token = (body?.apiToken ?? '').trim();
    const pinned = Array.isArray(body?.pinnedProjects)
      ? Array.from(new Set(body.pinnedProjects.map((k: string) => String(k ?? '').trim().toUpperCase()).filter(Boolean))).slice(0, 100)
      : existing?.pinnedProjects ?? [];

    const ssToken = (body?.smartsheetToken ?? '').trim();
    let sheets: ExtraSheet[] | undefined;
    if (Array.isArray(body?.sheets)) {
      const seen = new Set<string>();
      sheets = [];
      for (const s of body.sheets) {
        const sheetId = String(s?.sheetId ?? '').trim();
        if (!sheetId) continue;
        if (!/^\d{6,20}$/.test(sheetId)) return NextResponse.json({ error: `Smartsheet page ID "${sheetId}" không hợp lệ (chỉ gồm chữ số).` }, { status: 400 });
        if (seen.has(sheetId)) continue;
        seen.add(sheetId);
        sheets.push({ sheetId, name: String(s?.name ?? '').trim().slice(0, 80) });
      }
      sheets = sheets.slice(0, 40);
    }
    let teamEmails: string[] | undefined;
    if (Array.isArray(body?.teamEmails)) {
      teamEmails = Array.from(new Set(body.teamEmails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean)));
      const badEmail = teamEmails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      if (badEmail) return NextResponse.json({ error: `Email "${badEmail}" không hợp lệ.` }, { status: 400 });
      teamEmails = teamEmails.slice(0, 200);
    }
    let teamProfiles: Record<string, { title?: string; location?: string }> | undefined;
    if (body?.teamProfiles && typeof body.teamProfiles === 'object') {
      teamProfiles = {};
      for (const [k, v] of Object.entries(body.teamProfiles)) {
        const email = k.trim().toLowerCase();
        const title = String(v?.title ?? '').trim().slice(0, 80);
        const location = String(v?.location ?? '').trim().slice(0, 40);
        if (email && (title || location)) teamProfiles[email] = { ...(title ? { title } : {}), ...(location ? { location } : {}) };
      }
    }

    const data = {
      ...(ssToken ? { smartsheetTokenEncrypted: encrypt(ssToken), smartsheetTokenLast4: ssToken.slice(-4) } : {}),
      ...(sheets ? { sheets } : {}),
      ...(teamEmails ? { teamEmails } : {}),
      ...(teamProfiles ? { teamProfiles } : {}),
      jiraEmail,
      baseUrl,
      pinnedProjects: pinned,
      ...(token ? { tokenEncrypted: encrypt(token), tokenLast4: token.slice(-4) } : {}),
    };
    await writeSettings(ownerKey, data);
    clearCacheFor(ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const ownerKey = await getOwnerKey();
    const target = new URL(req.url).searchParams.get('target') === 'smartsheet' ? 'smartsheet' : 'jira';
    await removeSettingsToken(ownerKey, target);
    clearCacheFor(ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
