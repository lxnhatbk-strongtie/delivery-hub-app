import { NextResponse } from 'next/server'
import { extractCommentParentId } from '@/lib/comment-threads'
import { errorResponse, getJiraConfig, jiraFetch, type JiraConfig } from '@/lib/jira'

export const dynamic = 'force-dynamic'

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i
const COMMENT_PAGE_SIZE = 100
const COMMENT_MAX_PAGES = 5

async function fetchIssueComments(cfg: JiraConfig, encodedKey: string): Promise<any[]> {
  type CommentPage = { comments?: any[]; total?: number }
  const first = await jiraFetch<CommentPage>(
    cfg,
    `/rest/api/3/issue/${encodedKey}/comment?expand=properties&orderBy=-created&maxResults=${COMMENT_PAGE_SIZE}&startAt=0`,
    { cacheable: false },
  ).catch(() => ({ comments: [], total: 0 }))

  const collected: any[] = [...(first?.comments ?? [])]
  const total = typeof first?.total === 'number' && Number.isFinite(first.total) ? first.total : collected.length

  if (total > collected.length) {
    const starts: number[] = []
    for (let page = 1; page < COMMENT_MAX_PAGES; page++) {
      const startAt = page * COMMENT_PAGE_SIZE
      if (startAt >= total) break
      starts.push(startAt)
    }
    if (starts.length > 0) {
      const rest = await Promise.all(
        starts.map((startAt) =>
          jiraFetch<CommentPage>(
            cfg,
            `/rest/api/3/issue/${encodedKey}/comment?expand=properties&orderBy=-created&maxResults=${COMMENT_PAGE_SIZE}&startAt=${startAt}`,
            { cacheable: false },
          ).catch(() => ({ comments: [] })),
        ),
      )
      for (const page of rest) {
        if (Array.isArray(page?.comments)) collected.push(...page.comments)
      }
    }
  }

  const seen = new Set<string>()
  const unique: any[] = []
  for (const c of collected) {
    const id = String(c?.id ?? '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    unique.push(c)
  }
  return unique.reverse()
}

function adfToText(node: any): string {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(adfToText).join('')
  switch (node.type) {
    case 'text':
      return String(node.text ?? '')
    case 'hardBreak':
      return '\n'
    case 'mention':
      return String(node.attrs?.text ?? '@user')
    case 'inlineCard':
      return String(node.attrs?.url ?? '')
    case 'emoji':
      return String(node.attrs?.text ?? node.attrs?.shortName ?? '')
    case 'listItem':
      return `• ${adfToText(node.content).trim()}\n`
    case 'paragraph':
    case 'heading':
    case 'blockquote':
    case 'codeBlock':
      return `${adfToText(node.content).trim()}\n`
    default:
      return adfToText(node.content)
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await ctx.params
    if (!KEY_RE.test(key)) return NextResponse.json({ error: 'Issue key không hợp lệ.' }, { status: 400 })
    const cfg = await getJiraConfig()
    const k = encodeURIComponent(key)
    const fields = 'summary,description,status,priority,assignee,reporter,issuetype,duedate,created,updated,statuscategorychangedate,fixVersions,labels,parent,subtasks'
    const [data, rawComments, me] = await Promise.all([
      jiraFetch<any>(cfg, `/rest/api/3/issue/${k}?fields=${fields}`, { cacheable: false }),
      fetchIssueComments(cfg, k),
      jiraFetch<{ accountId?: string }>(cfg, '/rest/api/3/myself', { cacheable: true }).catch(() => null),
    ])
    const f = data?.fields ?? {}
    const comments = rawComments.map((c) => {
      const props: any[] = Array.isArray(c.properties) ? c.properties : []
      const reactionProp = props.find((p) => p?.key === 'delivery-hub-reactions')?.value
      const reactions: Record<string, { id: string; name: string }[]> = {}
      if (reactionProp && typeof reactionProp === 'object' && !Array.isArray(reactionProp)) {
        for (const [emoji, list] of Object.entries(reactionProp as Record<string, unknown>)) {
          if (!Array.isArray(list)) continue
          const users = list
            .filter((u): u is { id: unknown; name?: unknown } => !!u && typeof u === 'object' && 'id' in u)
            .map((u) => ({ id: String(u.id ?? '').trim(), name: String(u.name ?? '').trim() || 'User' }))
            .filter((u) => u.id)
          if (users.length > 0) reactions[emoji] = users
        }
      }
      return {
        id: String(c.id ?? ''),
        parentId: extractCommentParentId(c),
        author: String(c.author?.displayName ?? 'Unknown'),
        authorAccountId: c.author?.accountId ? String(c.author.accountId) : null,
        avatar: c.author?.avatarUrls?.['24x24'] ?? null,
        created: String(c.created ?? ''),
        body: adfToText(c.body).trim(),
        bodyAdf: c.body && typeof c.body === 'object' ? c.body : null,
        reactions,
      }
    })
    const subtasks = (f.subtasks ?? []).map((st: any) => ({
      key: String(st.key ?? ''),
      summary: String(st.fields?.summary ?? ''),
      status: String(st.fields?.status?.name ?? ''),
      statusCategory: String(st.fields?.status?.statusCategory?.key ?? ''),
    }))

    return NextResponse.json({
      key: String(data?.key ?? key),
      summary: String(f.summary ?? ''),
      description: adfToText(f.description).trim(),
      descriptionAdf: f.description && typeof f.description === 'object' ? f.description : null,
      status: String(f.status?.name ?? ''),
      statusCategory: String(f.status?.statusCategory?.key ?? ''),
      priority: String(f.priority?.name ?? ''),
      assignee: String(f.assignee?.displayName ?? ''),
      assigneeAccountId: f.assignee?.accountId ? String(f.assignee.accountId) : null,
      reporter: String(f.reporter?.displayName ?? ''),
      issueType: String(f.issuetype?.name ?? ''),
      dueDate: f.duedate ?? null,
      created: f.created ?? null,
      updated: f.updated ?? null,
      statusChanged: f.statuscategorychangedate ?? null,
      fixVersions: (f.fixVersions ?? []).map((v: any) => String(v.name ?? '')).filter(Boolean),
      labels: (f.labels ?? []).map((l: any) => String(l)),
      parent: f.parent?.key ? { key: String(f.parent.key), summary: String(f.parent.fields?.summary ?? '') } : null,
      subtasks,
      comments,
      currentUserAccountId: me?.accountId ? String(me.accountId) : null,
      baseUrl: cfg.baseUrl,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
