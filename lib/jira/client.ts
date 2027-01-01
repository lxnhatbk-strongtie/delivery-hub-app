import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { envDefaultSettings, envToken, isLocalMode, readSettings } from '@/lib/settings-store';
import { normalizeJiraBaseUrl } from '@/lib/validation';
import { decrypt, JiraError, redactSecrets } from './crypto';

export type JiraConfig = {
  ownerKey: string;
  baseUrl: string;
  email: string;
  token: string;
  pinnedProjects: string[];
  teamEmails?: string[];
  teamProfiles?: Record<string, { title?: string; location?: string }>;
};

export async function getOwnerKey(): Promise<string> {
  if (isLocalMode()) return 'local';
  const h = await headers();
  return (h.get('x-auth-user-email') ?? 'cloud').trim().toLowerCase() || 'cloud';
}

export function defaultEmail(): string {
  return envDefaultSettings().jiraEmail;
}

export function defaultBaseUrl(): string {
  return envDefaultSettings().baseUrl;
}

export async function getJiraConfig(): Promise<JiraConfig> {
  const ownerKey = await getOwnerKey();
  const row = await readSettings(ownerKey);
  const envDefaults = envDefaultSettings();
  const local = isLocalMode();
  // In Cloud Run mode, JIRA baseUrl, email, and API token are strictly immutable from env/Secret Manager
  // so a token can never be paired with a user-supplied baseUrl.
  const token = local ? (decrypt(row?.tokenEncrypted) ?? envToken()) : envToken();
  const email = local ? (row?.jiraEmail || envDefaults.jiraEmail) : envDefaults.jiraEmail;
  const baseUrl = normalizeJiraBaseUrl(local ? (row?.baseUrl || envDefaults.baseUrl) : envDefaults.baseUrl);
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

// ---------- HTTP client + owner-scoped response cache ----------

const cache = new Map<string, { exp: number; data: unknown }>();
const cacheGeneration = new Map<string, number>();
const CACHE_TTL = 90_000;

export async function jiraFetch<T>(
  cfg: Pick<JiraConfig, 'baseUrl' | 'email' | 'token' | 'ownerKey'>,
  path: string,
  init?: { method?: string; body?: unknown; cacheable?: boolean },
): Promise<T> {
  const safeBase = normalizeJiraBaseUrl(cfg.baseUrl);
  if (!safeBase) {
    throw new JiraError('JIRA URL không hợp lệ.', 400, 'BAD_BASE_URL');
  }
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\r\n\0]/.test(path)) {
    throw new JiraError('Đường dẫn JIRA API không hợp lệ.', 400, 'BAD_PATH');
  }
  const target = new URL(path, safeBase);
  if (target.origin !== safeBase) {
    throw new JiraError('Đường dẫn JIRA API vượt ngoài tên miền cho phép.', 400, 'BAD_PATH');
  }

  const method = init?.method ?? 'GET';
  const bodyStr = init?.body !== undefined ? JSON.stringify(init.body) : undefined;
  const cacheKey = `${cfg.ownerKey}|${safeBase}|${method}|${target.pathname}${target.search}|${bodyStr ?? ''}`;
  const useCache = init?.cacheable !== false;
  const generation = cacheGeneration.get(cfg.ownerKey) ?? 0;
  if (useCache) {
    const hit = cache.get(cacheKey);
    if (hit && hit.exp > Date.now()) return hit.data as T;
  }

  const auth = Buffer.from(`${cfg.email}:${cfg.token}`).toString('base64');
  let res: Response;
  try {
    res = await fetch(target.toString(), {
      method,
      cache: 'no-store',
      redirect: 'error',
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

  const rawText = await res.text();
  if (!rawText.trim()) return undefined as T;

  let data: T;
  try {
    data = JSON.parse(rawText) as T;
  } catch {
    throw new JiraError('JIRA trả về phản hồi không hợp lệ (không phải JSON).', 502, 'INVALID_RESPONSE');
  }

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
  if (cacheGeneration.size > 200) cacheGeneration.clear();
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

export function errorResponse(e: unknown): NextResponse {
  // "not configured yet" is an expected app state, not a failure: answer 200 with the code so the UI shows the setup prompt
  if (e instanceof JiraError && e.code === 'NOT_CONFIGURED') return NextResponse.json({ error: e.message, code: e.code });
  if (e instanceof JiraError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  const rawMsg = e instanceof Error ? e.message : 'Unexpected error';
  console.error('API error:', redactSecrets(rawMsg));
  return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 });
}
