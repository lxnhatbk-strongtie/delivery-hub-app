// Shared, edge/client-safe validation constants and normalizers.
// Single source of truth for security-critical host, email, project, issue, and sheet patterns.

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SHEET_ID_RE = /^\d{6,20}$/;
export const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,30}$/;
export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,30}-\d+$/i;
export const STRICT_JIRA_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:atlassian\.net|jira\.com)$/i;
export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isValidProjectKey(key?: string | null): boolean {
  return PROJECT_KEY_RE.test(String(key ?? '').trim().toUpperCase());
}

export function escapeJqlString(value: string): string {
  return value.replace(/[\r\n\0]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function normalizeJiraBaseUrl(input?: string | null): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password || u.port || u.search || u.hash) return null;
    if (u.pathname !== '/' && u.pathname !== '') return null;
    if (!STRICT_JIRA_HOST_RE.test(u.hostname)) return null;
    return `https://${u.hostname.toLowerCase()}`;
  } catch {
    return null;
  }
}
