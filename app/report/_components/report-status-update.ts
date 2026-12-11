import type { IssueRowData } from '@/components/issue-table'
import { STAGES, type Stage, type StageCounts } from '@/lib/stages'
import type { Report, ReportIssue } from './report-view'

type IssueGroup = { stages: StageCounts; lists: Record<Stage, ReportIssue[]> }

function findIssue(group: IssueGroup, key: string): { issue: ReportIssue; stage: Stage } | undefined {
  for (const { id } of STAGES) {
    const issue = group.lists[id].find((item) => item.key === key)
    if (issue) return { issue, stage: id }
  }
}

function patchIssue(issue: ReportIssue, patch: Partial<IssueRowData>, from: Stage, now: string): ReportIssue {
  const stage = patch.stage ?? from
  return {
    ...issue,
    summary: patch.summary ?? issue.summary,
    assignee: patch.assignee ?? issue.assignee,
    priority: patch.priority ?? issue.priority,
    status: patch.status ?? issue.status,
    parent: patch.parent !== undefined ? patch.parent : issue.parent,
    stage,
    doneAt: stage === 'done' && from !== 'done' ? now : issue.doneAt,
  }
}

function updateGroup(group: IssueGroup, key: string, patch: Partial<IssueRowData>, now: string, fallback?: { issue: ReportIssue; stage: Stage }): IssueGroup {
  const found = findIssue(group, key)
  const source = found ?? (patch.stage && fallback && group.stages[fallback.stage] > 0 ? fallback : undefined)
  if (!source) return group
  const target = patch.stage ?? source.stage
  if (!found && target === source.stage) return group
  const updated = patchIssue(source.issue, patch, source.stage, now)
  const lists = { ...group.lists }
  if (found && target === source.stage) {
    lists[target] = lists[target].map((issue) => issue.key === key ? updated : issue)
    return { ...group, lists }
  }
  if (found) lists[source.stage] = lists[source.stage].filter((issue) => issue.key !== key)
  lists[target] = [...lists[target], updated]
  return {
    lists,
    stages: { ...group.stages, [source.stage]: group.stages[source.stage] - 1, [target]: group.stages[target] + 1 },
  }
}

export function updateReportIssue(report: Report, key: string, patch: Partial<IssueRowData>, now: string): Report {
  const main: IssueGroup = { stages: report.stages, lists: report.lists }
  const uatIssue = findIssue(report.uat, key)
  const updatedMain = updateGroup(main, key, patch, now, uatIssue)
  const updatedUat = updateGroup(report.uat, key, patch, now)
  const blockers = report.blockers.map((issue) => issue.key === key ? patchIssue(issue, patch, issue.stage, now) : issue)
  return { ...report, stages: updatedMain.stages, lists: updatedMain.lists, uat: updatedUat, blockers }
}
