import { NextResponse } from 'next/server';
import { clearCacheFor, errorResponse, escapeJqlString, getJiraConfig, getVersions, jiraFetch, listProjects, mapLimit, searchIssues, JiraIssue } from '@/lib/jira';
import { classifyStage } from '@/lib/stages';
import { todayVN } from '@/lib/week';

export const dynamic = 'force-dynamic';

const PLACEHOLDER_VERSION_RE = /\b(backlog|future|unscheduled|tbd|tba|someday|icebox)\b/i;

type Member = {
  email: string; title: string; location: string; accountId: string; name: string; avatar: string | null; active: boolean;
  open: number; inProgress: number; overdue: number; doneMonth: number;
  projects: { key: string; name: string; isLead: boolean; version: { name: string; releaseDate: string | null; overdue: boolean } | null }[];
  current: { key: string; summary: string; status: string; project: string }[];
  lastActive: string | null;
};

export async function GET(req: Request) {
  try {
    const cfg = await getJiraConfig();
    if (new URL(req.url).searchParams.get('refresh') === '1') clearCacheFor(cfg.ownerKey);
    const emails = Array.from(new Set((cfg.teamEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean)));
    if (emails.length === 0) return NextResponse.json({ members: [], configured: false });
    const today = todayVN();
    const found = await mapLimit(emails, 5, async (email: string) => {
      const res = await jiraFetch<any[]>(cfg, `/rest/api/3/user/search?query=${encodeURIComponent(email)}&maxResults=5`).catch(() => []);
      const users = (res ?? []).filter((u: any) => u?.accountType !== 'app');
      const u = users.find((x: any) => String(x?.emailAddress ?? '').toLowerCase() === email) ?? (users.length === 1 ? users[0] : null);
      return { email, user: u as any };
    });
    const withUser = found.filter((f) => f.user);
    let issues: JiraIssue[] = [];
    if (withUser.length) {
      const ids = withUser.map((f) => `"${escapeJqlString(String(f.user.accountId))}"`).join(',');
      issues = await searchIssues(cfg, `assignee in (${ids}) AND (resolution = Unresolved OR resolved >= -30d) ORDER BY updated DESC`, 1000).catch(() => [] as JiraIssue[]);
    }
    const leadByKey = new Map((await listProjects(cfg).catch(() => [])).map((p) => [p.key, p.lead]));
    const keys = Array.from(new Set(issues.filter((i) => i.statusCategory !== 'done').map((i) => i.project)));
    const active = new Map<string, { name: string; releaseDate: string | null; overdue: boolean } | null>();
    await mapLimit(keys, 6, async (k: string) => {
      const vs = (await getVersions(cfg, k).catch(() => [])).filter((v) => !v.released && !v.archived && v.total > 0 && !PLACEHOLDER_VERSION_RE.test(v.name));
      const upcoming = vs.filter((v) => v.releaseDate && v.releaseDate >= today).sort((a, b) => String(a.releaseDate).localeCompare(String(b.releaseDate)));
      const late = vs.filter((v) => v.releaseDate && v.releaseDate < today).sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
      const v = upcoming[0] ?? late[0] ?? vs[0] ?? null;
      active.set(k, v ? { name: v.name, releaseDate: v.releaseDate, overdue: !!v.releaseDate && v.releaseDate < today } : null);
    });
    const members: Member[] = found.map(({ email, user }) => {
      if (!user) return { email, title: cfg.teamProfiles?.[email]?.title ?? '', location: cfg.teamProfiles?.[email]?.location ?? '', accountId: '', name: email, avatar: null, active: false, open: 0, inProgress: 0, overdue: 0, doneMonth: 0, projects: [], current: [], lastActive: null };
      const mine = issues.filter((i) => i.assignee === user.displayName);
      const openIssues = mine.filter((i) => i.statusCategory !== 'done');
      const projects = new Map<string, { key: string; name: string; open: number }>();
      openIssues.forEach((i) => {
        const p = projects.get(i.project) ?? { key: i.project, name: i.projectName, open: 0 };
        p.open += 1;
        projects.set(i.project, p);
      });
      const doing = openIssues.filter((i) => ['in_dev', 'in_qa', 'in_uat'].includes(classifyStage(i.status, i.statusCategory)));
      return {
        email, title: cfg.teamProfiles?.[email]?.title ?? '', location: cfg.teamProfiles?.[email]?.location ?? '', accountId: String(user.accountId), name: String(user.displayName), avatar: user.avatarUrls?.['48x48'] ?? null, active: user.active !== false,
        open: openIssues.length,
        inProgress: doing.length,
        overdue: openIssues.filter((i) => i.dueDate && i.dueDate < today).length,
        doneMonth: mine.length - openIssues.length,
        projects: Array.from(projects.values()).sort((a, b) => b.open - a.open).map((p) => ({ key: p.key, name: p.name, isLead: leadByKey.get(p.key) === user.displayName, version: active.get(p.key) ?? null })).filter((p) => p.version),
        current: (doing.length ? doing : openIssues).slice(0, 3).map((i) => ({ key: i.key, summary: i.summary, status: i.status, project: i.project })),
        lastActive: mine[0]?.updated ?? null,
      };
    });
    return NextResponse.json({ configured: true, baseUrl: cfg.baseUrl, members });
  } catch (e) {
    return errorResponse(e);
  }
}
