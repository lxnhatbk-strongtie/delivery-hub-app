import assert from 'node:assert/strict'
import { emptyCounts, type Stage } from '../lib/stages'
import { updateReportIssue } from '../app/report/_components/report-status-update'
import type { Report, ReportIssue } from '../app/report/_components/report-view'

function emptyLists(): Record<Stage, ReportIssue[]> {
  return { open: [], analysis: [], in_dev: [], ready_qa: [], in_qa: [], ready_uat: [], in_uat: [], done: [] }
}

const issue: ReportIssue = {
  key: 'TEST-1', summary: 'UAT test', status: 'Ready to UAT', stage: 'ready_uat',
  priority: 'High', assignee: 'Tester', dueDate: null, project: 'TEST', issueType: 'Task', doneAt: null, fixVersions: ['1'],
}
const lists = emptyLists()
lists.ready_uat = [issue]
const counts = { ...emptyCounts(), open: 8, ready_uat: 1, in_uat: 2 }
const uatLists = emptyLists()
uatLists.ready_uat = [issue]
const report: Report = {
  generatedAt: 'test', projects: ['TEST'], period: { mode: 'release', start: '', end: '', version: '1' },
  stages: counts, lists, uat: { stages: { ...emptyCounts(), ready_uat: 1 }, lists: uatLists },
  stats: { blockers: 0, created: null }, blockers: [], upcoming: [], released: [], baseUrl: 'https://example.atlassian.net',
}
const now = '2026-01-01T00:00:00.000Z'
const moved = updateReportIssue(report, issue.key, { status: 'In UAT', stage: 'in_uat' }, now)
assert.equal(moved.stages.ready_uat, 0)
assert.equal(moved.stages.in_uat, 3)
assert.equal(moved.stages.open, 8)
assert.equal(moved.lists.ready_uat.length, 0)
assert.equal(moved.lists.in_uat[0].status, 'In UAT')
assert.equal(moved.uat.stages.ready_uat, 0)
assert.equal(moved.uat.stages.in_uat, 1)
assert.equal(report.lists.ready_uat.length, 1)

const edited = updateReportIssue(report, issue.key, { summary: 'Updated summary', priority: 'Low' }, now)
assert.equal(edited.lists.ready_uat[0].summary, 'Updated summary')
assert.equal(edited.uat.lists.ready_uat[0].priority, 'Low')
assert.deepEqual(edited.stages, report.stages)

const done = updateReportIssue(moved, issue.key, { status: 'Done', stage: 'done' }, now)
assert.equal(done.lists.done[0].doneAt, now)
assert.equal(done.stages.done, 1)
assert.equal(done.uat.stages.done, 1)

const sampled = { ...report, lists: emptyLists() }
const movedFromSample = updateReportIssue(sampled, issue.key, { status: 'In UAT', stage: 'in_uat' }, now)
assert.equal(movedFromSample.stages.ready_uat, 0)
assert.equal(movedFromSample.stages.in_uat, 3)
assert.equal(movedFromSample.lists.in_uat[0].key, issue.key)
console.log('PASS: report status moves, counts, UAT, edits, and sampled issues')
