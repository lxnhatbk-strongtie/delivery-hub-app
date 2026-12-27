import { NextResponse } from 'next/server'
import { clearCacheFor, errorResponse, getJiraConfig, isValidProjectKey, jiraFetch } from '@/lib/jira'
import { SmartsheetError, setFeedbackJiraKey, verifyFeedbackRow } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

function textToAdf(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n').slice(0, 500)
  const content = lines.map((line) => ({
    type: 'paragraph',
    content: line.trim() ? [{ type: 'text', text: line }] : [],
  }))
  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] }
}

const optStr = (v: unknown, max = 255) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 })
    }
    const appId = optStr(body.appId, 100)
    const rowId = body.rowId
    const projectKey = optStr(body.projectKey, 40).toUpperCase()
    const summary = optStr(body.summary, 255)
    if (
      !isValidProjectKey(projectKey) ||
      !summary ||
      !appId ||
      typeof rowId !== 'number' ||
      !Number.isSafeInteger(rowId) ||
      rowId <= 0
    ) {
      return NextResponse.json({ error: 'Thiếu hoặc sai thông tin để tạo JIRA ticket.' }, { status: 400 })
    }

    // Verify feedback row exists before creating Jira ticket to prevent orphan issues.
    try {
      await verifyFeedbackRow(appId, rowId)
    } catch (e) {
      if (e instanceof SmartsheetError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
      throw e
    }

    const cfg = await getJiraConfig()
    const fields: Record<string, unknown> = {
      project: { key: projectKey },
      summary,
      issuetype: { name: optStr(body.issueType, 80) || 'Bug' },
    }
    const description = optStr(body.description, 32_000)
    const priority = optStr(body.priority, 80)
    const fixVersion = optStr(body.fixVersion, 120)
    const assigneeAccountId = optStr(body.assigneeAccountId, 128)
    if (description) fields.description = textToAdf(description)
    if (priority) fields.priority = { name: priority }
    if (fixVersion) fields.fixVersions = [{ name: fixVersion }]
    if (assigneeAccountId) fields.assignee = { accountId: assigneeAccountId }

    const created = await jiraFetch<{ id: string; key: string }>(cfg, '/rest/api/3/issue', {
      method: 'POST',
      body: { fields },
      cacheable: false,
    })
    clearCacheFor(cfg.ownerKey)

    let smartsheetUpdated = false
    let smartsheetWarning: string | undefined
    try {
      await setFeedbackJiraKey(appId, rowId, created.key)
      smartsheetUpdated = true
    } catch (e) {
      smartsheetWarning = e instanceof Error ? e.message : 'Không thể ghi Issue Key về Smartsheet.'
    }

    return NextResponse.json({
      key: created.key,
      id: created.id,
      baseUrl: cfg.baseUrl,
      smartsheetUpdated,
      smartsheetWarning,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
