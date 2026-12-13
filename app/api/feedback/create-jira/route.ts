import { NextResponse } from 'next/server'
import { clearCacheFor, errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira'
import { setFeedbackJiraKey } from '@/lib/smartsheet'

export const dynamic = 'force-dynamic'

function textToAdf(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const content = lines.map((line) => ({
    type: 'paragraph',
    content: line.trim() ? [{ type: 'text', text: line }] : [],
  }))
  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      appId?: string
      rowId?: number
      projectKey?: string
      summary?: string
      description?: string
      issueType?: string
      priority?: string
      fixVersion?: string
      assigneeAccountId?: string
    } | null
    const projectKey = String(body?.projectKey ?? '').trim().toUpperCase()
    const summary = String(body?.summary ?? '').trim()
    if (!projectKey || !summary || !body?.appId || typeof body?.rowId !== 'number') {
      return NextResponse.json({ error: 'Thiếu thông tin để tạo JIRA ticket.' }, { status: 400 })
    }

    const cfg = await getJiraConfig()
    const fields: Record<string, unknown> = {
      project: { key: projectKey },
      summary,
      issuetype: { name: String(body.issueType || 'Bug').trim() },
    }
    if (body.description?.trim()) fields.description = textToAdf(body.description.trim())
    if (body.priority?.trim()) fields.priority = { name: body.priority.trim() }
    if (body.fixVersion?.trim()) fields.fixVersions = [{ name: body.fixVersion.trim() }]
    if (body.assigneeAccountId?.trim()) fields.assignee = { accountId: body.assigneeAccountId.trim() }

    const created = await jiraFetch<{ id: string; key: string }>(cfg, '/rest/api/3/issue', {
      method: 'POST',
      body: { fields },
      cacheable: false,
    })
    clearCacheFor(cfg.ownerKey)

    let smartsheetUpdated = false
    let smartsheetWarning: string | undefined
    try {
      await setFeedbackJiraKey(body.appId, body.rowId, created.key)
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
