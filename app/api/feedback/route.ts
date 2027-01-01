import { NextRequest, NextResponse } from 'next/server'
import { JiraError, getJiraConfig, mapLimit, searchIssues, type JiraConfig } from '@/lib/jira'
import { envDefaultSettings } from '@/lib/settings-store'
import { SmartsheetError, loadFeedback } from '@/lib/smartsheet'
import { classifyStage, Stage } from '@/lib/stages'
import { ISSUE_KEY_RE, SHEET_ID_RE } from '@/lib/validation'

export const dynamic = 'force-dynamic'

export type FeedbackJiraStatus = {
  status: string
  statusCategory: string
  stage: Stage
  summary: string
}

async function fetchJiraChunkSafe(cfg: JiraConfig, keys: string[]): ReturnType<typeof searchIssues> {
  if (keys.length === 0) return []
  const jql = `key in (${keys.map((k) => `"${k}"`).join(',')})`
  try {
    return await searchIssues(cfg, jql, keys.length, ['summary', 'status'])
  } catch (e) {
    // Only bisect on key/permission errors (400/403/404); never amplify 401/429/network errors.
    const canBisect = e instanceof JiraError && (e.status === 400 || e.status === 403 || e.status === 404)
    if (!canBisect || keys.length <= 1) return []
    const mid = Math.ceil(keys.length / 2)
    const [left, right] = await Promise.all([
      fetchJiraChunkSafe(cfg, keys.slice(0, mid)),
      fetchJiraChunkSafe(cfg, keys.slice(mid)),
    ])
    return [...left, ...right]
  }
}

export async function GET(req: NextRequest) {
  try {
    const rawExclude = req.nextUrl.searchParams.get('excludeSheetIds') ?? ''
    const excludeSheetIds = rawExclude
      ? Array.from(new Set(rawExclude.split(',').map((s) => s.trim()).filter((s) => SHEET_ID_RE.test(s)))).slice(0, 100)
      : undefined
    const data = await loadFeedback(req.nextUrl.searchParams.get('refresh') === '1', undefined, excludeSheetIds)
    let baseUrl = ''
    let teamEmails: string[] = envDefaultSettings().teamEmails
    const jiraStatuses: Record<string, FeedbackJiraStatus> = {}

    try {
      const cfg = await getJiraConfig()
      baseUrl = cfg.baseUrl
      if (cfg.teamEmails && cfg.teamEmails.length > 0) teamEmails = cfg.teamEmails
      const uniqueKeys = Array.from(
        new Set(
          data.items
            .map((i) => i.jiraKey?.trim().toUpperCase())
            .filter((k): k is string => !!k && ISSUE_KEY_RE.test(k)),
        ),
      )
      if (uniqueKeys.length > 0) {
        const chunks: string[][] = []
        for (let i = 0; i < uniqueKeys.length; i += 80) chunks.push(uniqueKeys.slice(i, i + 80))
        const results = await mapLimit(chunks, 4, (chunk) => fetchJiraChunkSafe(cfg, chunk))
        for (const list of results) {
          for (const issue of list) {
            jiraStatuses[issue.key.toUpperCase()] = {
              status: issue.status,
              statusCategory: issue.statusCategory,
              stage: classifyStage(issue.status, issue.statusCategory),
              summary: issue.summary,
            }
          }
        }
      }
    } catch {
      // Jira may not be configured yet; still return Smartsheet feedback
    }

    const replyCc = (process.env.FEEDBACK_REPLY_CC ?? '').trim()
    return NextResponse.json({ ...data, baseUrl, jiraStatuses, replyCc, teamEmails, fetchedAt: new Date().toISOString() })
  } catch (e) {
    if (e instanceof SmartsheetError) {
      if (e.code === 'NOT_CONFIGURED') return NextResponse.json({ error: e.message, code: e.code })
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    }
    console.error('Feedback API error:', e)
    return NextResponse.json({ error: 'Đã xảy ra lỗi không mong muốn.', code: 'INTERNAL' }, { status: 500 })
  }
}
