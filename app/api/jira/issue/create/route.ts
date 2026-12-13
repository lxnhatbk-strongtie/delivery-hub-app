import { NextRequest, NextResponse } from 'next/server'
import { clearCacheFor, errorResponse, getJiraConfig, getVersions, jiraFetch, listProjectAssignees } from '@/lib/jira'

export const dynamic = 'force-dynamic'

function textToAdf(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const content = lines.map((line) => ({
    type: 'paragraph',
    content: line.trim() ? [{ type: 'text', text: line }] : [],
  }))
  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] }
}

export async function GET(req: NextRequest) {
  try {
    const project = (req.nextUrl.searchParams.get('project') ?? '').trim().toUpperCase()
    if (!project) return NextResponse.json({ error: 'Thiếu project key.' }, { status: 400 })
    const cfg = await getJiraConfig()
    const [meta, prios, versions, assignees] = await Promise.all([
      jiraFetch<{ projects?: { issuetypes?: { id: string; name: string; subtask?: boolean }[] }[] }>(
        cfg,
        `/rest/api/3/issue/createmeta?projectKeys=${encodeURIComponent(project)}&expand=projects.issuetypes`,
      ).catch(() => null),
      jiraFetch<{ name: string }[]>(cfg, '/rest/api/3/priority').catch(() => []),
      getVersions(cfg, project).catch(() => []),
      listProjectAssignees(cfg, [project]).catch(() => []),
    ])
    const issueTypes = (meta?.projects?.[0]?.issuetypes ?? [])
      .filter((t) => !t.subtask)
      .map((t) => t.name)
    return NextResponse.json({
      issueTypes: issueTypes.length ? issueTypes : ['Task', 'Bug', 'Story'],
      priorities: (prios ?? []).map((p) => p.name),
      versions: versions.filter((v) => !v.archived).map((v) => ({ name: v.name, released: v.released, releaseDate: v.releaseDate })),
      assignees,
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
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
    if (!projectKey || !summary) {
      return NextResponse.json({ error: 'Vui lòng nhập Project và Summary.' }, { status: 400 })
    }

    const cfg = await getJiraConfig()
    const fields: Record<string, unknown> = {
      project: { key: projectKey },
      summary,
      issuetype: { name: String(body?.issueType || 'Task').trim() },
    }
    if (body?.description?.trim()) fields.description = textToAdf(body.description.trim())
    if (body?.priority?.trim()) fields.priority = { name: body.priority.trim() }
    if (body?.fixVersion?.trim()) fields.fixVersions = [{ name: body.fixVersion.trim() }]
    if (body?.assigneeAccountId?.trim()) fields.assignee = { accountId: body.assigneeAccountId.trim() }

    const created = await jiraFetch<{ id: string; key: string }>(cfg, '/rest/api/3/issue', {
      method: 'POST',
      body: { fields },
      cacheable: false,
    })
    clearCacheFor(cfg.ownerKey)
    return NextResponse.json({ key: created.key, id: created.id, baseUrl: cfg.baseUrl })
  } catch (e) {
    return errorResponse(e)
  }
}
