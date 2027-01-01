import { NextRequest, NextResponse } from 'next/server'
import { clearCacheFor, errorResponse, getJiraConfig, getVersions, isValidProjectKey, jiraFetch, listProjectAssignees } from '@/lib/jira'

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

type RawIssueType = { id?: string; name?: string; subtask?: boolean }

async function loadProjectIssueTypes(cfg: Awaited<ReturnType<typeof getJiraConfig>>, project: string): Promise<string[]> {
  const encoded = encodeURIComponent(project)
  const extract = (list?: RawIssueType[]) =>
    Array.from(
      new Set(
        (list ?? [])
          .filter((t) => t?.name && !t.subtask)
          .map((t) => String(t.name).trim())
          .filter(Boolean),
      ),
    )

  const createMeta = await jiraFetch<{ issueTypes?: RawIssueType[]; values?: RawIssueType[] }>(
    cfg,
    `/rest/api/3/issue/createmeta/${encoded}/issuetypes`,
  ).catch(() => null)
  const fromMeta = extract(createMeta?.issueTypes ?? createMeta?.values)
  if (fromMeta.length > 0) return fromMeta

  const proj = await jiraFetch<{ issueTypes?: RawIssueType[] }>(
    cfg,
    `/rest/api/3/project/${encoded}`,
  ).catch(() => null)
  return extract(proj?.issueTypes)
}

export async function GET(req: NextRequest) {
  try {
    const project = (req.nextUrl.searchParams.get('project') ?? '').trim().toUpperCase()
    if (!isValidProjectKey(project)) return NextResponse.json({ error: 'Project key không hợp lệ.' }, { status: 400 })
    const cfg = await getJiraConfig()
    const [issueTypes, prios, versions, assignees] = await Promise.all([
      loadProjectIssueTypes(cfg, project),
      jiraFetch<{ name: string }[]>(cfg, '/rest/api/3/priority').catch(() => []),
      getVersions(cfg, project).catch(() => []),
      listProjectAssignees(cfg, [project]).catch(() => []),
    ])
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
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 })
    }
    const projectKey = optStr(body.projectKey, 40).toUpperCase()
    const summary = optStr(body.summary, 255)
    if (!isValidProjectKey(projectKey) || !summary) {
      return NextResponse.json({ error: 'Vui lòng nhập Project hợp lệ và Summary.' }, { status: 400 })
    }

    const cfg = await getJiraConfig()
    const fields: Record<string, unknown> = {
      project: { key: projectKey },
      summary,
      issuetype: { name: optStr(body.issueType, 80) || 'Task' },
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
    return NextResponse.json({ key: created.key, id: created.id, baseUrl: cfg.baseUrl })
  } catch (e) {
    return errorResponse(e)
  }
}
