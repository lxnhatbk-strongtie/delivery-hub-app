import { NextResponse } from 'next/server';
import { errorResponse, escapeJqlString, getJiraConfig, isReadyToLaunchStatus, isValidProjectKey, searchIssues } from '@/lib/jira';
import { BLOCK_RE } from '@/lib/release-risk';
import { classifyStage } from '@/lib/stages';
import { todayVN } from '@/lib/week';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const project = String(sp.get('project') ?? '').trim().toUpperCase();
    const version = String(sp.get('version') ?? '').trim();
    if (!isValidProjectKey(project)) return NextResponse.json({ error: 'Project key không hợp lệ.' }, { status: 400 });
    if (!version || version.length > 120) return NextResponse.json({ error: 'Version không hợp lệ.' }, { status: 400 });

    const cfg = await getJiraConfig();
    const today = todayVN();
    const issues = await searchIssues(
      cfg,
      `project = "${project}" AND fixVersion = "${escapeJqlString(version)}" AND statusCategory != Done ORDER BY priority DESC, duedate ASC`,
      500,
    );
    const pending = issues
      .filter((i) => !isReadyToLaunchStatus(i.status))
      .map((i) => ({
        key: i.key,
        summary: i.summary,
        status: i.status,
        statusCategory: i.statusCategory,
        stage: classifyStage(i.status, i.statusCategory),
        assignee: i.assignee,
        priority: i.priority,
        dueDate: i.dueDate,
        overdue: !!i.dueDate && i.dueDate < today,
        blocked: BLOCK_RE.test(i.status) || i.labels.some((l) => BLOCK_RE.test(l)),
      }));
    return NextResponse.json({ project, version, issues: pending });
  } catch (e) {
    return errorResponse(e);
  }
}
