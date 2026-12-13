import { NextResponse } from 'next/server'
import { clearCacheFor, errorResponse, getJiraConfig, isReadyToLaunchStatus, searchIssues, JiraIssue } from '@/lib/jira'
import { classifyStage } from '@/lib/stages'
import { todayVN } from '@/lib/week'

export const dynamic = 'force-dynamic'

function mapIssue(i: JiraIssue, today: string) {
  const stage = classifyStage(i.status, i.statusCategory)
  const daysLate = i.dueDate && i.dueDate < today && stage !== 'done'
    ? Math.max(1, Math.round((Date.parse(today) - Date.parse(i.dueDate)) / 86400000))
    : 0
  return {
    key: i.key,
    summary: i.summary,
    assignee: i.assignee,
    priority: i.priority,
    status: i.status,
    stage,
    due: stage === 'done' ? (i.statusChanged ?? i.updated) : i.dueDate,
    updated: i.updated,
    statusChanged: i.statusChanged,
    days_late: daysLate,
    project: i.project,
    type: i.issueType,
    parent: i.parent,
  }
}

export async function GET(req: Request) {
  try {
    const cfg = await getJiraConfig()
    if (new URL(req.url).searchParams.get('refresh') === '1') clearCacheFor(cfg.ownerKey)
    const today = todayVN()
    const [openRaw, doneRaw] = await Promise.all([
      searchIssues(cfg, 'assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC, duedate ASC, updated DESC', 300),
      searchIssues(cfg, 'assignee = currentUser() AND statusCategory = Done AND statusCategoryChangedDate >= -14d ORDER BY statusCategoryChangedDate DESC', 60).catch(() => [] as JiraIssue[]),
    ])

    const rtl = openRaw.filter((i) => isReadyToLaunchStatus(i.status))
    const active = openRaw.filter((i) => !isReadyToLaunchStatus(i.status)).map((i) => mapIssue(i, today))
    const doneMap = new Map<string, ReturnType<typeof mapIssue>>()
    for (const i of [...doneRaw, ...rtl]) {
      if (!doneMap.has(i.key)) doneMap.set(i.key, mapIssue(i, today))
    }
    const doneRecent = Array.from(doneMap.values())

    const overdue = active.filter((i) => (i.days_late ?? 0) > 0)
    const inProgress = active.filter((i) => ['in_dev', 'in_qa', 'in_uat'].includes(i.stage))
    const waiting = active.filter((i) => !['in_dev', 'in_qa', 'in_uat'].includes(i.stage))

    return NextResponse.json({
      baseUrl: cfg.baseUrl,
      generatedAt: new Date().toISOString(),
      counts: {
        allOpen: active.length,
        overdue: overdue.length,
        inProgress: inProgress.length,
        waiting: waiting.length,
        doneRecent: doneRecent.length,
      },
      lists: {
        allOpen: active,
        overdue,
        inProgress,
        waiting,
        doneRecent,
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
