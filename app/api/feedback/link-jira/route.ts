import { NextResponse } from 'next/server'
import { JiraError, errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira'
import { SmartsheetError, setFeedbackJiraKey } from '@/lib/smartsheet'
import { classifyStage } from '@/lib/stages'
import { ISSUE_KEY_RE } from '@/lib/validation'

export const dynamic = 'force-dynamic'

type JiraIssueMinimal = {
  key?: string
  fields?: {
    summary?: string
    status?: {
      name?: string
      statusCategory?: { key?: string }
    }
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.', code: 'BAD_REQUEST' }, { status: 400 })
    }

    const appId = typeof body.appId === 'string' ? body.appId.trim().slice(0, 100) : ''
    const rowId = body.rowId
    const rawKey = typeof body.jiraKey === 'string' ? body.jiraKey.trim().toUpperCase() : ''

    if (
      !appId ||
      typeof rowId !== 'number' ||
      !Number.isSafeInteger(rowId) ||
      rowId <= 0 ||
      !ISSUE_KEY_RE.test(rawKey)
    ) {
      return NextResponse.json(
        { error: 'JIRA key không hợp lệ (ví dụ: FDA-123).', code: 'BAD_REQUEST' },
        { status: 400 },
      )
    }

    const cfg = await getJiraConfig()
    let issue: JiraIssueMinimal
    try {
      issue = await jiraFetch<JiraIssueMinimal>(
        cfg,
        `/rest/api/3/issue/${encodeURIComponent(rawKey)}?fields=summary,status`,
        { cacheable: false },
      )
    } catch (e) {
      if (e instanceof JiraError && e.status === 404) {
        return NextResponse.json(
          { error: `Không tìm thấy ticket ${rawKey} trên JIRA.`, code: 'NOT_FOUND' },
          { status: 404 },
        )
      }
      throw e
    }

    const canonicalKey = (issue.key ?? rawKey).trim().toUpperCase()
    if (!ISSUE_KEY_RE.test(canonicalKey)) {
      return NextResponse.json({ error: 'JIRA trả về Issue Key không hợp lệ.', code: 'INVALID_RESPONSE' }, { status: 502 })
    }

    await setFeedbackJiraKey(appId, rowId, canonicalKey)

    const status = issue.fields?.status?.name ?? ''
    const statusCategory = issue.fields?.status?.statusCategory?.key ?? ''
    const summary = issue.fields?.summary ?? ''

    return NextResponse.json({
      ok: true,
      key: canonicalKey,
      jiraStatus: {
        status,
        statusCategory,
        stage: classifyStage(status, statusCategory),
        summary,
      },
    })
  } catch (e) {
    if (e instanceof SmartsheetError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    }
    return errorResponse(e)
  }
}
