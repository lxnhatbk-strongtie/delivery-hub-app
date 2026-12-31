import { NextRequest, NextResponse } from 'next/server'
import { getJiraConfig, mapLimit, searchIssues } from '@/lib/jira'
import { envDefaultSettings } from '@/lib/settings-store'
import { SmartsheetError, loadFeedback } from '@/lib/smartsheet'
import { classifyStage, Stage } from '@/lib/stages'
import { SHEET_ID_RE } from '@/lib/validation'

export const dynamic = 'force-dynamic'

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i

export type FeedbackJiraStatus = {
  status: string
  statusCategory: string
  stage: Stage
  summary: string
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
            .filter((k): k is string => !!k && KEY_RE.test(k)),
        ),
      )
      if (uniqueKeys.length > 0) {
        const chunks: string[][] = []
        for (let i = 0; i < uniqueKeys.length; i += 80) chunks.push(uniqueKeys.slice(i, i + 80))
        const results = await mapLimit(chunks, 4, async (chunk) => {
          const jql = `key in (${chunk.map((k) => `"${k}"`).join(',')})`
          return searchIssues(cfg, jql, chunk.length, ['summary', 'status']).catch(() => [])
        })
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
