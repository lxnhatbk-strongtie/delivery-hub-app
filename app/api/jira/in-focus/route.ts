import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira';

export const dynamic = 'force-dynamic';

type RawComment = {
  author?: { accountId?: string };
  body?: unknown;
  created?: string;
  updated?: string;
};

type RawWorklog = {
  author?: { accountId?: string };
  timeSpent?: string;
  created?: string;
  updated?: string;
  started?: string;
};

type RawHistory = {
  author?: { accountId?: string };
  created?: string;
  items?: { field?: string; fromString?: string | null; toString?: string | null }[];
};

type RawIssue = {
  key?: string;
  changelog?: { histories?: RawHistory[] };
  fields?: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
    issuetype?: { name?: string };
    project?: { key?: string };
    priority?: { name?: string };
    assignee?: { accountId?: string; displayName?: string } | null;
    reporter?: { accountId?: string; displayName?: string } | null;
    duedate?: string | null;
    created?: string | null;
    updated?: string | null;
    comment?: { comments?: RawComment[] };
    worklog?: { worklogs?: RawWorklog[] };
  };
};

export type FocusLastAction = {
  type: 'comment' | 'status' | 'worklog' | 'assignee' | 'update' | 'created' | 'assigned' | 'prev_assigned';
  detail?: string;
  mentionedNames?: string[];
  at?: string | null;
};

export type FocusIssue = {
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  issueType: string;
  project: string;
  priority: string;
  assignee: string;
  dueDate: string | null;
  updated: string | null;
  lastAction: FocusLastAction | null;
};

function extractMentionNames(value: unknown, out: Set<string>): void {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) extractMentionNames(item, out);
    return;
  }
  if (typeof value !== 'object') return;
  const node = value as { type?: string; attrs?: { text?: unknown }; content?: unknown };
  if (node.type === 'mention' && typeof node.attrs?.text === 'string') {
    const clean = node.attrs.text.trim().replace(/^@+/, '').trim();
    if (clean) out.add(clean);
  }
  extractMentionNames(node.content, out);
}

function plainText(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map(plainText)
      .filter(Boolean)
      .join(' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (typeof value === 'object') {
    const node = value as { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown };
    if (node.type === 'mention') {
      const raw = typeof node.attrs?.text === 'string' ? node.attrs.text.trim() : '';
      if (!raw) return '';
      return raw.startsWith('@') ? raw : `@${raw}`;
    }
    if (node.type === 'emoji') {
      const raw = typeof node.attrs?.text === 'string' ? node.attrs.text : typeof node.attrs?.shortName === 'string' ? node.attrs.shortName : '';
      return raw.trim();
    }
    if (node.type === 'hardBreak') return ' ';
    return [node.text ?? '', plainText(node.content)].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

function resolveLastAction(issue: RawIssue, accountId: string): FocusLastAction | null {
  if (!accountId) return null;
  const candidates: (FocusLastAction & { ts: number })[] = [];

  const push = (action: FocusLastAction) => {
    const ts = action.at ? Date.parse(action.at) : 0;
    candidates.push({ ...action, ts: Number.isNaN(ts) ? 0 : ts });
  };

  for (const c of issue.fields?.comment?.comments ?? []) {
    if (c.author?.accountId !== accountId) continue;
    const text = plainText(c.body).replace(/\s+/g, ' ').trim();
    const names = new Set<string>();
    extractMentionNames(c.body, names);
    push({
      type: 'comment',
      detail: text.slice(0, 120),
      ...(names.size > 0 ? { mentionedNames: Array.from(names) } : {}),
      at: c.updated ?? c.created ?? null,
    });
  }

  for (const w of issue.fields?.worklog?.worklogs ?? []) {
    if (w.author?.accountId !== accountId) continue;
    push({
      type: 'worklog',
      detail: (w.timeSpent ?? '').trim(),
      at: w.updated ?? w.started ?? w.created ?? null,
    });
  }

  for (const h of issue.changelog?.histories ?? []) {
    if (h.author?.accountId !== accountId) continue;
    const items = h.items ?? [];
    const statusItem = items.find((it) => it.field?.toLowerCase() === 'status');
    if (statusItem) {
      push({ type: 'status', detail: statusItem.toString ?? '', at: h.created ?? null });
      continue;
    }
    const assigneeItem = items.find((it) => it.field?.toLowerCase() === 'assignee');
    if (assigneeItem) {
      push({ type: 'assignee', detail: assigneeItem.toString ?? '', at: h.created ?? null });
      continue;
    }
    const first = items[0];
    if (first?.field) {
      push({ type: 'update', detail: first.field, at: h.created ?? null });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.ts - a.ts);
    const { type, detail, mentionedNames, at } = candidates[0];
    return { type, detail, ...(mentionedNames ? { mentionedNames } : {}), at };
  }

  if (issue.fields?.assignee?.accountId === accountId) {
    return { type: 'assigned', at: issue.fields?.updated ?? null };
  }
  if (issue.fields?.reporter?.accountId === accountId) {
    return { type: 'created', at: issue.fields?.created ?? null };
  }
  return { type: 'prev_assigned', at: issue.fields?.updated ?? null };
}

export async function GET() {
  try {
    const cfg = await getJiraConfig();
    const me = await jiraFetch<{ accountId?: string }>(cfg, '/rest/api/3/myself', { cacheable: true }).catch(() => ({
      accountId: '',
    }));
    const accountId = me.accountId ?? '';

    const res = await jiraFetch<{ issues?: RawIssue[] }>(
      cfg,
      '/rest/api/3/search/jql',
      {
        method: 'POST',
        body: {
          jql: '(assignee = currentUser() OR assignee WAS currentUser() OR worklogAuthor = currentUser()) AND updated >= -30d ORDER BY updated DESC',
          expand: 'changelog',
          fields: [
            'summary',
            'status',
            'issuetype',
            'project',
            'priority',
            'assignee',
            'reporter',
            'duedate',
            'created',
            'updated',
            'comment',
            'worklog',
          ],
          maxResults: 50,
        },
        cacheable: false,
      },
    );

    const issues: FocusIssue[] = (res.issues ?? [])
      .filter((i): i is RawIssue & { key: string } => Boolean(i.key))
      .map((i) => ({
        key: i.key,
        summary: i.fields?.summary ?? i.key,
        status: i.fields?.status?.name ?? '',
        statusCategory: i.fields?.status?.statusCategory?.key ?? '',
        issueType: i.fields?.issuetype?.name ?? '',
        project: i.fields?.project?.key ?? '',
        priority: i.fields?.priority?.name ?? '',
        assignee: i.fields?.assignee?.displayName ?? '',
        dueDate: i.fields?.duedate ?? null,
        updated: i.fields?.updated ?? null,
        lastAction: resolveLastAction(i, accountId),
      }))
      .sort((a, b) => {
        // Prioritize active (non-Done) issues first for "In Focus", then by most recently updated.
        const aDone = a.statusCategory === 'done' ? 1 : 0;
        const bDone = b.statusCategory === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return String(b.updated ?? '').localeCompare(String(a.updated ?? ''));
      });

    return NextResponse.json(
      { baseUrl: cfg.baseUrl, issues },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
