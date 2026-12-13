import { NextResponse } from 'next/server'
import { errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira'

export const dynamic = 'force-dynamic'

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i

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
    const fields = 'summary,description,status,priority,assignee,reporter,issuetype,duedate,created,updated,statuscategorychangedate,fixVersions,labels,parent,subtasks,comment'
    const data = await jiraFetch<any>(cfg, `/rest/api/3/issue/${k}?fields=${fields}`, { cacheable: false })
    const f = data?.fields ?? {}
    const rawComments: any[] = f.comment?.comments ?? []
    const comments = rawComments.slice(-30).map((c) => ({
      id: String(c.id ?? ''),
      author: String(c.author?.displayName ?? 'Unknown'),
      avatar: c.author?.avatarUrls?.['24x24'] ?? null,
      created: String(c.created ?? ''),
      body: adfToText(c.body).trim(),
    }))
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
      status: String(f.status?.name ?? ''),
      statusCategory: String(f.status?.statusCategory?.key ?? ''),
      priority: String(f.priority?.name ?? ''),
      assignee: String(f.assignee?.displayName ?? ''),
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
      baseUrl: cfg.baseUrl,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
