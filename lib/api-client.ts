export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = 'ERROR', status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function isEnClient(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem('jira-report-lang') === 'en'
  } catch {
    return false
  }
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const en = isEnClient();
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...(init ?? {}), headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch (e) {
    console.error('Network error', url, e);
    throw new ApiError(en ? 'Could not connect to the server.' : 'Không thể kết nối tới máy chủ.', 'NETWORK', 0);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (body?.code === 'NOT_CONFIGURED') throw new ApiError(body?.error ?? (en ? 'JIRA is not configured.' : 'Chưa cấu hình JIRA.'), 'NOT_CONFIGURED', 412);
  if (!res.ok) {
    const err = new ApiError(body?.error ?? (en ? `Error ${res.status}` : `Lỗi ${res.status}`), body?.code ?? 'ERROR', res.status);
    console.error('API error', url, err.message);
    throw err;
  }
  return body as T;
}

export type Settings = {
  configured: boolean;
  source: 'db' | 'env' | 'memory' | 'none';
  localMode?: boolean;
  cloudMode?: boolean;
  jiraEmail: string;
  baseUrl: string;
  tokenLast4: string | null;
  pinnedProjects: string[];
  smartsheetSource?: 'saved' | 'env' | 'none';
  smartsheetLast4?: string | null;
  sheets?: { sheetId: string; name: string }[];
  teamEmails?: string[];
  teamProfiles?: Record<string, { title?: string; location?: string }>;
};

export type Project = { key: string; name: string; type: string; lead: string; category: string };

export async function savePinned(pinned: string[]): Promise<void> {
  await fetchJson('/api/settings', { method: 'PUT', body: JSON.stringify({ pinnedProjects: pinned }) });
}
