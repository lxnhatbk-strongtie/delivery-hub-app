import crypto from 'crypto';
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { readSettings, envToken, envDefaultSettings, isLocalMode, localEncryptionKey } from '@/lib/settings-store';

export class JiraError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'JIRA_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type JiraConfig = {
  ownerKey: string;
  baseUrl: string;
  email: string;
  token: string;
  pinnedProjects: string[];
  teamEmails?: string[];
  teamProfiles?: Record<string, { title?: string; location?: string }>;
};

export type JiraIssue = {
  key: string;
  summary: string;
  status: string;
  statusCategory: 'new' | 'indeterminate' | 'done' | string;
  priority: string;
  assignee: string;
  issueType: string;
  dueDate: string | null;
  created: string | null;
  updated: string | null;
  resolved: string | null;
  statusChanged: string | null;
  project: string;
  projectName: string;
  fixVersions: string[];
  labels: string[];
  parent: { key: string; summary: string } | null;
};

export const ISSUE_FIELDS = [
  'summary', 'status', 'priority', 'assignee', 'issuetype', 'duedate', 'created', 'updated',
  'resolutiondate', 'statuscategorychangedate', 'project', 'fixVersions', 'labels', 'parent',
];

// ---------- settings / encryption ----------

function encKey(): Buffer {
  if (isLocalMode()) return localEncryptionKey();
  const raw = process.env.SETTINGS_ENCRYPTION_KEY ?? 'jira-dashboard-fallback-key';
  return crypto.createHash('sha256').update(raw).digest();
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.');
}

export function decrypt(payload?: string | null): string | null {
  if (!payload) return null;
  try {
    const [iv, tag, data] = payload.split('.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv ?? '', 'base64'));
    decipher.setAuthTag(Buffer.from(tag ?? '', 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data ?? '', 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export async function getOwnerKey(): Promise<string> {
  const h = await headers();
  return (h.get('x-abacus-user-email') ?? 'local').trim().toLowerCase() || 'local';
}

export function defaultEmail(): string {
  return envDefaultSettings().jiraEmail;
}
export function defaultBaseUrl(): string {
  return envDefaultSettings().baseUrl;
}

export function normalizeBaseUrl(input?: string | null): string | null {
  try {
    const u = new URL((input ?? '').trim());
    if (u.protocol !== 'https:') return null;
    if (!/\.atlassian\.net$|\.jira\.com$/i.test(u.hostname)) return null;
    return `${u.protocol}//${u.hostname}`;
  } catch {
    return null;
  }
}

export async function getJiraConfig(): Promise<JiraConfig> {
  const ownerKey = await getOwnerKey();
  const row = await readSettings(ownerKey);
  const envDefaults = envDefaultSettings();
  const token = decrypt(row?.tokenEncrypted) ?? envToken();
  const email = row?.jiraEmail || envDefaults.jiraEmail;
  const baseUrl = row?.baseUrl || envDefaults.baseUrl;
  if (!token || !email || !baseUrl) {
    throw new JiraError('Chưa cấu hình JIRA API token. Vui lòng vào trang Cài đặt để nhập token.', 412, 'NOT_CONFIGURED');
  }
  return {
    ownerKey,
    baseUrl,
    email,
    token,
    pinnedProjects: row?.pinnedProjects ?? envDefaults.pinnedProjects,
    teamEmails: row?.teamEmails ?? envDefaults.teamEmails,
    teamProfiles: row?.teamProfiles ?? envDefaults.teamProfiles,
  };
}

// ---------- HTTP ----------

const cache = new Map<string, { exp: number; data: unknown }>();
const cacheGeneration = new Map<string, number>();
const CACHE_TTL = 90_000;

export async function jiraFetch<T>(cfg: Pick<JiraConfig, 'baseUrl' | 'email' | 'token' | 'ownerKey'>, path: string, init?: { method?: string; body?: unknown; cacheable?: boolean }): Promise<T> {
  const method = init?.method ?? 'GET';
  const bodyStr = init?.body !== undefined ? JSON.stringify(init.body) : undefined;
  const cacheKey = `${cfg.ownerKey}|${cfg.baseUrl}|${method}|${path}|${bodyStr ?? ''}`;
  const useCache = init?.cacheable !== false;
  const generation = cacheGeneration.get(cfg.ownerKey) ?? 0;
  if (useCache) {
    const hit = cache.get(cacheKey);
    if (hit && hit.exp > Date.now()) return hit.data as T;
  }
  const auth = Buffer.from(`${cfg.email}:${cfg.token}`).toString('base64');
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}${path}`, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: bodyStr,
      signal: AbortSignal.timeout(25_000),
    });
  } catch (e) {
    throw new JiraError(`Không kết nối được tới JIRA (${e instanceof Error ? e.message : 'lỗi mạng'}).`, 502, 'NETWORK');
  }
  if (res.status === 401) throw new JiraError('JIRA từ chối xác thực: email hoặc API token không đúng / đã hết hạn.', 401, 'UNAUTHORIZED');
  if (res.status === 403) throw new JiraError('Tài khoản không có quyền truy cập tài nguyên này trên JIRA.', 403, 'FORBIDDEN');
  if (res.status === 404) throw new JiraError('Không tìm thấy dữ liệu trên JIRA (có thể project không tồn tại hoặc không có quyền).', 404, 'NOT_FOUND');
  if (res.status === 429) throw new JiraError('JIRA đang giới hạn tần suất truy cập. Vui lòng thử lại sau ít phút.', 429, 'RATE_LIMIT');
  if (!res.ok) {
    let msg = `JIRA trả về lỗi ${res.status}`;
    try {
      const j = (await res.json()) as { errorMessages?: string[]; errors?: Record<string, string> };
      const parts = [...(j?.errorMessages ?? []), ...Object.values(j?.errors ?? {})];
      if (parts.length) msg += `: ${parts.join('; ')}`;
    } catch { /* ignore */ }
    throw new JiraError(msg, res.status >= 500 ? 502 : 400, 'JIRA_ERROR');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json()) as T;
  if (useCache && (cacheGeneration.get(cfg.ownerKey) ?? 0) === generation) {
    cache.set(cacheKey, { exp: Date.now() + CACHE_TTL, data });
    if (cache.size > 500) {
      const first = cache.keys().next().value;
      if (first) cache.delete(first);
    }
  }
  return data;
}

export function clearCacheFor(ownerKey: string): void {
  cacheGeneration.set(ownerKey, (cacheGeneration.get(ownerKey) ?? 0) + 1);
  for (const k of Array.from(cache.keys())) if (k.startsWith(`${ownerKey}|`)) cache.delete(k);
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items?.length ?? 0);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items?.length ?? 0) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

// ---------- domain helpers ----------

export const READY_TO_LAUNCH_RE = /ready\s*(to|for)?\s*launch/i;
export function isReadyToLaunchStatus(status?: string | null): boolean {
  return READY_TO_LAUNCH_RE.test((status ?? '').trim());
}

type RawIssue = { key?: string; fields?: Record<string, any> };

export function mapIssue(raw: RawIssue): JiraIssue {
  const f = raw?.fields ?? {};
  const statusName = f?.status?.name ?? '';
  const rawCat = f?.status?.statusCategory?.key ?? 'new';
  const effectiveCat = isReadyToLaunchStatus(statusName) ? 'done' : rawCat;
  return {
    key: raw?.key ?? '',
    summary: f?.summary ?? '',
    status: statusName,
    statusCategory: effectiveCat,
    priority: f?.priority?.name ?? '—',
    assignee: f?.assignee?.displayName ?? 'Chưa giao',
    issueType: f?.issuetype?.name ?? '',
    dueDate: f?.duedate ?? null,
    created: f?.created ?? null,
    updated: f?.updated ?? null,
    resolved: f?.resolutiondate ?? null,
    statusChanged: f?.statuscategorychangedate ?? null,
    project: f?.project?.key ?? '',
    projectName: f?.project?.name ?? '',
    fixVersions: (f?.fixVersions ?? []).map((v: { name?: string }) => v?.name ?? '').filter(Boolean),
    labels: f?.labels ?? [],
    parent: f?.parent?.key ? { key: String(f.parent.key), summary: String(f.parent.fields?.summary ?? '') } : null,
  };
}

export async function searchIssues(cfg: JiraConfig, jql: string, max = 300, fields: string[] = ISSUE_FIELDS): Promise<JiraIssue[]> {
  const out: JiraIssue[] = [];
  let nextPageToken: string | undefined;
  while (out.length < max) {
    const body: Record<string, unknown> = { jql, fields, maxResults: Math.min(100, max - out.length) };
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const res = await jiraFetch<{ issues?: RawIssue[]; nextPageToken?: string; isLast?: boolean }>(cfg, '/rest/api/3/search/jql', { method: 'POST', body });
    out.push(...(res?.issues ?? []).map(mapIssue));
    nextPageToken = res?.nextPageToken;
    if (!nextPageToken || res?.isLast || (res?.issues?.length ?? 0) === 0) break;
  }
  return out;
}

export async function countIssues(cfg: JiraConfig, jql: string): Promise<number> {
  const res = await jiraFetch<{ count?: number }>(cfg, '/rest/api/3/search/approximate-count', { method: 'POST', body: { jql } });
  return res?.count ?? 0;
}

export type JiraProject = { key: string; name: string; type: string; lead: string; category: string };

export type ProjectAssignee = { accountId: string; name: string; email: string };

export async function listProjectAssignees(cfg: JiraConfig, projectKeys: string[]): Promise<ProjectAssignee[]> {
  const keys = Array.from(new Set(projectKeys.map((k) => k.trim().toUpperCase()).filter(Boolean)));
  if (keys.length === 0) return [];

  const actorIds = new Set<string>();
  await mapLimit(keys, 4, async (projKey: string) => {
    const [roles, proj] = await Promise.all([
      jiraFetch<Record<string, string>>(cfg, `/rest/api/3/project/${encodeURIComponent(projKey)}/role`).catch(() => ({} as Record<string, string>)),
      jiraFetch<{ lead?: { accountId?: string } }>(cfg, `/rest/api/3/project/${encodeURIComponent(projKey)}`).catch(() => null),
    ]);
    if (proj?.lead?.accountId) actorIds.add(String(proj.lead.accountId));
    const rolePaths = Object.values(roles ?? [])
      .filter((u): u is string => typeof u === 'string' && u.length > 0)
      .map((u) => {
        try { return new URL(u).pathname; } catch { return u; }
      });
    const details = await mapLimit(rolePaths, 6, async (path: string) =>
      jiraFetch<{ actors?: { type?: string; actorUser?: { accountId?: string } }[] }>(cfg, path).catch(() => null),
    );
    for (const d of details) {
      for (const actor of d?.actors ?? []) {
        if (actor?.type === 'atlassian-user-role-actor' && actor?.actorUser?.accountId) {
          actorIds.add(String(actor.actorUser.accountId));
        }
      }
    }
  });

  if (actorIds.size > 0) {
    const ids = Array.from(actorIds);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
    const bulkPages = await mapLimit(chunks, 4, async (chunk: string[]) => {
      const qs = chunk.map((id) => `accountId=${encodeURIComponent(id)}`).join('&');
      return jiraFetch<{ values?: any[] }>(cfg, `/rest/api/3/user/bulk?${qs}&maxResults=50`).catch(() => ({ values: [] }));
    });
    const out: ProjectAssignee[] = [];
    const seen = new Set<string>();
    for (const page of bulkPages) {
      for (const u of page?.values ?? []) {
        if (!u?.accountId || u?.accountType === 'app' || u?.active === false) continue;
        const id = String(u.accountId);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
          accountId: id,
          name: String(u.displayName ?? id),
          email: String(u.emailAddress ?? ''),
        });
      }
    }
    if (out.length > 0) {
      return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }
  }

  // Fallback when project roles only use groups with no direct user actors.
  const fallback = await jiraFetch<any[]>(
    cfg,
    `/rest/api/3/user/assignable/multiProjectSearch?projectKeys=${encodeURIComponent(keys.join(','))}&maxResults=200`,
    { cacheable: false },
  ).catch(() => []);
  return (fallback ?? [])
    .filter((u: any) => u?.accountId && u?.accountType !== 'app' && u?.active !== false)
    .map((u: any) => ({
      accountId: String(u.accountId),
      name: String(u.displayName ?? u.accountId),
      email: String(u.emailAddress ?? ''),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export async function listProjects(cfg: JiraConfig): Promise<JiraProject[]> {
  const out: JiraProject[] = [];
  let startAt = 0;
  for (let page = 0; page < 10; page++) {
    const res = await jiraFetch<{ values?: any[]; isLast?: boolean; total?: number }>(cfg, `/rest/api/3/project/search?maxResults=50&startAt=${startAt}&orderBy=name&expand=lead`);
    const vals = res?.values ?? [];
    out.push(...vals.map((p: any) => ({
      key: p?.key ?? '',
      name: p?.name ?? '',
      type: p?.projectTypeKey ?? '',
      lead: p?.lead?.displayName ?? '',
      category: p?.projectCategory?.name ?? '',
    })));
    if (res?.isLast || vals.length === 0) break;
    startAt += vals.length;
  }
  return out;
}

export async function myProjectKeys(cfg: JiraConfig): Promise<string[]> {
  const issues = await searchIssues(cfg, '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND updated >= -120d ORDER BY updated DESC', 500, ['project']);
  return Array.from(new Set(issues.map((i: JiraIssue) => i.project).filter(Boolean)));
}

export async function resolveScopeKeys(cfg: JiraConfig, scope: string, all: JiraProject[]): Promise<string[]> {
  if (scope === 'pinned') return cfg.pinnedProjects ?? [];
  if (scope === 'mine') return myProjectKeys(cfg);
  return all.map((p: JiraProject) => p.key);
}

/**
 * Projects of the Engineering Technology team. When team emails are configured the team is derived from them
 * (projects led by a member, or with issues assigned to a member in the last 180 days); otherwise it falls back
 * to the JIRA project category "Engineering".
 */
export async function teamProjectKeys(cfg: JiraConfig, all: JiraProject[]): Promise<{ keys: string[]; source: 'emails' | 'category'; matched: number }> {
  const fallback = () => ({ keys: all.filter((p: JiraProject) => p.category === 'Engineering').map((p: JiraProject) => p.key), source: 'category' as const, matched: 0 });
  const emails = Array.from(new Set((cfg.teamEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean)));
  if (emails.length === 0) return fallback();
  const found = await mapLimit(emails, 5, async (email: string) => {
    const res = await jiraFetch<any[]>(cfg, `/rest/api/3/user/search?query=${encodeURIComponent(email)}&maxResults=5`).catch(() => []);
    const users = (res ?? []).filter((u: any) => u?.accountType !== 'app');
    return users.find((u: any) => String(u?.emailAddress ?? '').toLowerCase() === email) ?? (users.length === 1 ? users[0] : null);
  });
  const users = found.filter(Boolean) as { accountId: string; displayName: string }[];
  if (users.length === 0) return fallback();
  const names = new Set(users.map((u) => u.displayName));
  const keys = new Set<string>(all.filter((p: JiraProject) => names.has(p.lead)).map((p: JiraProject) => p.key));
  const ids = users.map((u) => `"${u.accountId.replace(/"/g, '')}"`).join(',');
  const issues = await searchIssues(cfg, `assignee in (${ids}) AND updated >= -180d ORDER BY updated DESC`, 500, ['project']).catch(() => [] as JiraIssue[]);
  issues.forEach((i: JiraIssue) => i.project && keys.add(i.project));
  const valid = new Set(all.map((p: JiraProject) => p.key));
  return { keys: Array.from(keys).filter((k) => valid.has(k)), source: 'emails', matched: users.length };
}

export type JiraVersion = {
  id: string; name: string; releaseDate: string | null; startDate: string | null; released: boolean; archived: boolean;
  overdue: boolean; description: string; toDo: number; inProgress: number; done: number; total: number;
};

export async function getVersions(cfg: JiraConfig, projectKey: string): Promise<JiraVersion[]> {
  const res = await jiraFetch<{ values?: any[] }>(cfg, `/rest/api/3/project/${encodeURIComponent(projectKey)}/version?expand=issuesstatus&maxResults=100&orderBy=-releaseDate`);
  return (res?.values ?? []).map((v: any) => {
    const s = v?.issuesStatusForFixVersion ?? {};
    const toDo = (s?.toDo ?? 0) + (s?.unmapped ?? 0);
    const inProgress = s?.inProgress ?? 0;
    const done = s?.done ?? 0;
    return {
      id: String(v?.id ?? ''), name: v?.name ?? '', releaseDate: v?.releaseDate ?? null, startDate: v?.startDate ?? null,
      released: !!v?.released, archived: !!v?.archived, overdue: !!v?.overdue, description: v?.description ?? '',
      toDo, inProgress, done, total: toDo + inProgress + done,
    };
  });
}

export function jqlKeys(keys: string[]): string {
  return keys.map((k: string) => `"${k.replace(/[^A-Za-z0-9_]/g, '')}"`).join(', ');
}

export function errorResponse(e: unknown): NextResponse {
  // "not configured yet" is an expected app state, not a failure: answer 200 with the code so the UI shows the setup prompt
  if (e instanceof JiraError && e.code === 'NOT_CONFIGURED') return NextResponse.json({ error: e.message, code: e.code });
  if (e instanceof JiraError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  console.error('API error:', e);
  return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 });
}
