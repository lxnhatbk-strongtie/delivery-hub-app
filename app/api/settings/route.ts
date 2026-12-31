import { NextResponse } from 'next/server';
import { readSettings, writeSettings, removeSettingsToken, envToken, envSmartsheetToken, envDefaultSettings, isLocalMode, ExtraSheet } from '@/lib/settings-store';
import { clearCacheFor, encrypt, errorResponse, getOwnerKey, isValidProjectKey, normalizeBaseUrl } from '@/lib/jira';
import { patchFirestorePrefs, readFirestorePrefs } from '@/lib/firestore-prefs';
import { clearSmartsheetCacheFor } from '@/lib/smartsheet';
import { EMAIL_RE, FORBIDDEN_KEYS, SHEET_ID_RE } from '@/lib/validation';

export const dynamic = 'force-dynamic';

function safeLast4(token?: string | null): string | null {
  if (!token || token.length < 12) return null;
  return token.slice(-4);
}

export async function GET() {
  try {
    const ownerKey = await getOwnerKey();
    const row = await readSettings(ownerKey);
    const envDefaults = envDefaultSettings();
    const jiraEnvToken = envToken();
    const ssEnvToken = envSmartsheetToken();
    const hasEnvToken = !!jiraEnvToken;
    const hasEnvSsToken = !!ssEnvToken;
    const cloudMode = !isLocalMode();
    let pinnedProjects = row?.pinnedProjects ?? envDefaults.pinnedProjects;
    if (cloudMode && !row?.pinnedProjects) {
      const synced = await readFirestorePrefs(ownerKey).catch(() => ({ enabled: false, prefs: null }));
      if (synced.enabled && Array.isArray(synced.prefs?.pinnedProjects)) {
        pinnedProjects = synced.prefs.pinnedProjects;
      }
    }
    return NextResponse.json({
      configured: (cloudMode ? false : !!row?.tokenEncrypted) || hasEnvToken,
      source: !cloudMode && row?.tokenEncrypted ? 'memory' : hasEnvToken ? 'env' : 'none',
      localMode: isLocalMode(),
      cloudMode,
      jiraEmail: cloudMode ? envDefaults.jiraEmail : (row?.jiraEmail || envDefaults.jiraEmail),
      baseUrl: cloudMode ? envDefaults.baseUrl : (row?.baseUrl || envDefaults.baseUrl),
      tokenLast4: (!cloudMode ? row?.tokenLast4 : null) ?? safeLast4(jiraEnvToken),
      pinnedProjects,
      smartsheetSource: !cloudMode && row?.smartsheetTokenEncrypted ? 'saved' : hasEnvSsToken ? 'env' : 'none',
      smartsheetLast4: (!cloudMode ? row?.smartsheetTokenLast4 : null) ?? safeLast4(ssEnvToken),
      sheets: row?.sheets ?? envDefaults.sheets,
      teamEmails: row?.teamEmails ?? envDefaults.teamEmails,
      teamProfiles: row?.teamProfiles ?? envDefaults.teamProfiles,
      updatedAt: row?.updatedAt ?? null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
    }
    const envDefaults = envDefaultSettings();
    if (!isLocalMode()) {
      const hasJiraToken = typeof body.apiToken === 'string' && body.apiToken.trim().length > 0;
      const hasSsToken = typeof body.smartsheetToken === 'string' && body.smartsheetToken.trim().length > 0;
      const changingBaseUrl =
        typeof body.baseUrl === 'string' &&
        body.baseUrl.trim().length > 0 &&
        (normalizeBaseUrl(body.baseUrl) ?? '') !== envDefaults.baseUrl;
      const changingEmail =
        typeof body.jiraEmail === 'string' &&
        body.jiraEmail.trim().length > 0 &&
        body.jiraEmail.trim().toLowerCase() !== envDefaults.jiraEmail.toLowerCase();
      if (hasJiraToken || hasSsToken || changingBaseUrl || changingEmail) {
        return NextResponse.json(
          { error: 'Trên Cloud Run, cấu hình kết nối JIRA/Smartsheet và API token được quản lý chỉ đọc qua biến môi trường & GCP Secret Manager.' },
          { status: 403 },
        );
      }
    }
    const ownerKey = await getOwnerKey();
    const existing = await readSettings(ownerKey);

    const updatingJira = body.jiraEmail !== undefined || body.baseUrl !== undefined || body.apiToken !== undefined;
    if (body.jiraEmail !== undefined && typeof body.jiraEmail !== 'string') {
      return NextResponse.json({ error: 'Email không hợp lệ.' }, { status: 400 });
    }
    if (body.baseUrl !== undefined && typeof body.baseUrl !== 'string') {
      return NextResponse.json({ error: 'JIRA URL không hợp lệ.' }, { status: 400 });
    }
    if (body.apiToken !== undefined && typeof body.apiToken !== 'string') {
      return NextResponse.json({ error: 'API token không hợp lệ.' }, { status: 400 });
    }
    if (body.smartsheetToken !== undefined && typeof body.smartsheetToken !== 'string') {
      return NextResponse.json({ error: 'Smartsheet token không hợp lệ.' }, { status: 400 });
    }

    const rawJiraEmail = (typeof body.jiraEmail === 'string' ? body.jiraEmail : existing?.jiraEmail ?? envDefaults.jiraEmail).trim();
    if (updatingJira || rawJiraEmail) {
      if (!EMAIL_RE.test(rawJiraEmail)) {
        return NextResponse.json({ error: 'Email không hợp lệ.' }, { status: 400 });
      }
    }
    const rawBaseUrl = (typeof body.baseUrl === 'string' ? body.baseUrl : existing?.baseUrl ?? envDefaults.baseUrl).trim();
    const normalizedBaseUrl = rawBaseUrl ? normalizeBaseUrl(rawBaseUrl) : '';
    if ((updatingJira || rawBaseUrl) && !normalizedBaseUrl) {
      return NextResponse.json({ error: 'JIRA URL phải có dạng https://<tên>.atlassian.net' }, { status: 400 });
    }
    const jiraEmail = rawJiraEmail;
    const baseUrl = normalizedBaseUrl ?? '';
    const token = typeof body.apiToken === 'string' ? body.apiToken.trim() : '';
    const ssToken = typeof body.smartsheetToken === 'string' ? body.smartsheetToken.trim() : '';

    if (!isLocalMode() && (token || ssToken)) {
      return NextResponse.json(
        { error: 'Trên Cloud Run, API token được quản lý chỉ đọc qua GCP Secret Manager.' },
        { status: 403 },
      );
    }

    const pinned = Array.isArray(body.pinnedProjects)
      ? Array.from(
          new Set(
            body.pinnedProjects
              .map((k: unknown) => String(k ?? '').trim().toUpperCase())
              .filter((k) => isValidProjectKey(k)),
          ),
        ).slice(0, 100)
      : existing?.pinnedProjects ?? envDefaults.pinnedProjects;

    let sheets: ExtraSheet[] | undefined;
    if (Array.isArray(body.sheets)) {
      const seen = new Set<string>();
      sheets = [];
      for (const s of body.sheets as { sheetId?: unknown; name?: unknown }[]) {
        const sheetId = String(s?.sheetId ?? '').trim();
        if (!sheetId) continue;
        if (!SHEET_ID_RE.test(sheetId)) return NextResponse.json({ error: `Smartsheet page ID "${sheetId}" không hợp lệ (chỉ gồm chữ số).` }, { status: 400 });
        if (seen.has(sheetId)) continue;
        seen.add(sheetId);
        sheets.push({ sheetId, name: String(s?.name ?? '').trim().slice(0, 80) });
      }
      sheets = sheets.slice(0, 40);
    }
    let teamEmails: string[] | undefined;
    if (Array.isArray(body.teamEmails)) {
      teamEmails = Array.from(new Set(body.teamEmails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean)));
      const badEmail = teamEmails.find((e) => !EMAIL_RE.test(e));
      if (badEmail) return NextResponse.json({ error: `Email "${badEmail}" không hợp lệ.` }, { status: 400 });
      teamEmails = teamEmails.slice(0, 200);
    }
    let teamProfiles: Record<string, { title?: string; location?: string }> | undefined;
    if (body.teamProfiles && typeof body.teamProfiles === 'object' && !Array.isArray(body.teamProfiles)) {
      teamProfiles = {};
      let count = 0;
      for (const [k, v] of Object.entries(body.teamProfiles as Record<string, { title?: unknown; location?: unknown }>)) {
        if (count >= 200) break;
        const email = k.trim().toLowerCase();
        if (!email || FORBIDDEN_KEYS.has(email) || !EMAIL_RE.test(email) || !v || typeof v !== 'object') continue;
        const title = String(v.title ?? '').trim().slice(0, 80);
        const location = String(v.location ?? '').trim().slice(0, 40);
        if (title || location) {
          teamProfiles[email] = { ...(title ? { title } : {}), ...(location ? { location } : {}) };
          count++;
        }
      }
    }

    const data = {
      ...(ssToken ? { smartsheetTokenEncrypted: encrypt(ssToken), smartsheetTokenLast4: safeLast4(ssToken) } : {}),
      ...(sheets ? { sheets } : {}),
      ...(teamEmails ? { teamEmails } : {}),
      ...(teamProfiles ? { teamProfiles } : {}),
      jiraEmail,
      baseUrl,
      pinnedProjects: pinned,
      ...(token ? { tokenEncrypted: encrypt(token), tokenLast4: safeLast4(token) } : {}),
    };
    await writeSettings(ownerKey, data);
    if (!isLocalMode() && body.pinnedProjects !== undefined) {
      await patchFirestorePrefs(ownerKey, { pinnedProjects: pinned }).catch(() => {});
    }
    clearCacheFor(ownerKey);
    clearSmartsheetCacheFor(ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request) {
  try {
    if (!isLocalMode()) {
      return NextResponse.json(
        { error: 'Trên Cloud Run, API token được quản lý chỉ đọc qua GCP Secret Manager.' },
        { status: 403 },
      );
    }
    const ownerKey = await getOwnerKey();
    const target = new URL(req.url).searchParams.get('target') === 'smartsheet' ? 'smartsheet' : 'jira';
    await removeSettingsToken(ownerKey, target);
    clearCacheFor(ownerKey);
    clearSmartsheetCacheFor(ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
