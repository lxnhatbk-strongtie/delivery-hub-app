import { NextResponse } from 'next/server';
import { readSettings, writeSettings, removeSettingsToken, envToken, envSmartsheetToken, envDefaultSettings, isLocalMode, ExtraSheet } from '@/lib/settings-store';
import { clearCacheFor, encrypt, errorResponse, getOwnerKey, isValidProjectKey, normalizeBaseUrl } from '@/lib/jira';
import { clearSmartsheetCacheFor } from '@/lib/smartsheet';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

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
    return NextResponse.json({
      configured: !!row?.tokenEncrypted || hasEnvToken,
      source: row?.tokenEncrypted ? (isLocalMode() ? 'memory' : 'db') : hasEnvToken ? 'env' : 'none',
      localMode: isLocalMode(),
      jiraEmail: row?.jiraEmail || envDefaults.jiraEmail,
      baseUrl: row?.baseUrl || envDefaults.baseUrl,
      tokenLast4: row?.tokenLast4 ?? safeLast4(jiraEnvToken),
      pinnedProjects: row?.pinnedProjects ?? envDefaults.pinnedProjects,
      smartsheetSource: row?.smartsheetTokenEncrypted ? 'saved' : hasEnvSsToken ? 'env' : 'none',
      smartsheetLast4: row?.smartsheetTokenLast4 ?? safeLast4(ssEnvToken),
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
    const ownerKey = await getOwnerKey();
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
    }
    const existing = await readSettings(ownerKey);
    const envDefaults = envDefaultSettings();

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

    const pinned = Array.isArray(body.pinnedProjects)
      ? Array.from(
          new Set(
            body.pinnedProjects
              .map((k: unknown) => String(k ?? '').trim().toUpperCase())
              .filter((k) => isValidProjectKey(k)),
          ),
        ).slice(0, 100)
      : existing?.pinnedProjects ?? envDefaults.pinnedProjects;

    const ssToken = typeof body.smartsheetToken === 'string' ? body.smartsheetToken.trim() : '';
    let sheets: ExtraSheet[] | undefined;
    if (Array.isArray(body.sheets)) {
      const seen = new Set<string>();
      sheets = [];
      for (const s of body.sheets as { sheetId?: unknown; name?: unknown }[]) {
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
    clearCacheFor(ownerKey);
    clearSmartsheetCacheFor(ownerKey);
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
    clearSmartsheetCacheFor(ownerKey);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
