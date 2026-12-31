import { NextRequest, NextResponse } from 'next/server'
import { errorResponse, getJiraConfig, jiraFetch, JiraError } from '@/lib/jira'
import { escapeJqlString, isValidProjectKey, ISSUE_KEY_RE } from '@/lib/validation'

export const dynamic = 'force-dynamic'

export type SearchIssueItem = {
  key: string
  summary: string
  status: string
  statusCategory: string
  issueType: string
  assignee: string
  project: string
  updated: string | null
}

type RawIssue = {
  key?: string
  fields?: {
    summary?: string
    status?: { name?: string; statusCategory?: { key?: string } }
    issuetype?: { name?: string }
    assignee?: { displayName?: string } | null
    project?: { key?: string }
    updated?: string | null
  }
}

const FIELDS = ['summary', 'status', 'issuetype', 'assignee', 'project', 'updated']

function mapIssue(i: RawIssue): SearchIssueItem | null {
  if (!i.key) return null
  return {
    key: i.key,
    summary: i.fields?.summary ?? i.key,
    status: i.fields?.status?.name ?? '',
    statusCategory: i.fields?.status?.statusCategory?.key ?? '',
    issueType: i.fields?.issuetype?.name ?? '',
    assignee: i.fields?.assignee?.displayName ?? '',
    project: i.fields?.project?.key ?? '',
    updated: i.fields?.updated ?? null,
  }
}

function extractDirectKey(raw: string): string | null {
  const trimmed = raw.trim()
  if (ISSUE_KEY_RE.test(trimmed)) return trimmed.toUpperCase()
  const browse = /\/browse\/([A-Z][A-Z0-9_]{0,30}-\d+)/i.exec(trimmed)
  if (browse?.[1]) return browse[1].toUpperCase()
  const selected = /[?&]selectedIssue=([A-Z][A-Z0-9_]{0,30}-\d+)/i.exec(trimmed)
  if (selected?.[1]) return selected[1].toUpperCase()
  return null
}

export async function GET(req: NextRequest) {
  try {
    const rawQ = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 120)
    const rawLimit = Number(req.nextUrl.searchParams.get('limit') ?? '10')
    const maxResults = Number.isFinite(rawLimit) ? Math.min(20, Math.max(1, Math.trunc(rawLimit))) : 10

    if (!rawQ) {
      return NextResponse.json({ issues: [] }, { headers: { 'Cache-Control': 'no-store' } })
    }

    const cfg = await getJiraConfig()
    const pinned = (cfg.pinnedProjects ?? []).map((p) => p.trim().toUpperCase()).filter(isValidProjectKey)

    // 1. Direct JIRA key or JIRA URL lookup
    const directKey = extractDirectKey(rawQ)
    if (directKey) {
      try {
        const single = await jiraFetch<RawIssue>(
          cfg,
          `/rest/api/3/issue/${encodeURIComponent(directKey)}?fields=${FIELDS.join(',')}`,
          { cacheable: false },
        )
        const mapped = mapIssue(single)
        return NextResponse.json(
          { issues: mapped ? [mapped] : [] },
          { headers: { 'Cache-Control': 'no-store' } },
        )
      } catch (e) {
        if (e instanceof JiraError && e.status === 404) {
          return NextResponse.json({ issues: [] }, { headers: { 'Cache-Control': 'no-store' } })
        }
        throw e
      }
    }

    if (rawQ.length < 2) {
      return NextResponse.json({ issues: [] }, { headers: { 'Cache-Control': 'no-store' } })
    }

    const runJql = async (jql: string, limit = maxResults): Promise<SearchIssueItem[]> => {
      const res = await jiraFetch<{ issues?: RawIssue[] }>(cfg, '/rest/api/3/search/jql', {
        method: 'POST',
        body: { jql, fields: FIELDS, maxResults: limit },
        cacheable: false,
      })
      return (res.issues ?? []).map(mapIssue).filter((x): x is SearchIssueItem => x !== null)
    }

    // 2. Numeric ticket ID without project prefix (e.g. "1234" -> check pinned projects' keys + text)
    if (/^\d{1,7}$/.test(rawQ)) {
      const candidates = pinned.map((p) => `"${p}-${rawQ}"`)
      const results: SearchIssueItem[] = []
      const seen = new Set<string>()
      if (candidates.length > 0) {
        const exactHits = await runJql(`key in (${candidates.join(',')}) ORDER BY updated DESC`, candidates.length).catch(() => [])
        for (const item of exactHits) {
          if (!seen.has(item.key)) {
            seen.add(item.key)
            results.push(item)
          }
        }
      }
      if (results.length < maxResults) {
        const scope = pinned.length > 0 ? `project in (${pinned.map((p) => `"${p}"`).join(',')}) AND ` : ''
        const textHits = await runJql(`${scope}text ~ "${escapeJqlString(rawQ)}" ORDER BY updated DESC`, maxResults).catch(() => [])
        for (const item of textHits) {
          if (!seen.has(item.key) && results.length < maxResults) {
            seen.add(item.key)
            results.push(item)
          }
        }
      }
      return NextResponse.json({ issues: results }, { headers: { 'Cache-Control': 'no-store' } })
    }

    // 3. Project prefix + keyword (e.g. "fda export" or "FDAPI auth")
    const parts = rawQ.split(/\s+/)
    const firstUpper = parts[0]?.toUpperCase() ?? ''
    if (parts.length >= 2 && isValidProjectKey(firstUpper) && (pinned.includes(firstUpper) || /^[A-Z]{2,10}$/.test(firstUpper))) {
      const rest = escapeJqlString(parts.slice(1).join(' '))
      const scoped = await runJql(`project = "${firstUpper}" AND text ~ "${rest}" ORDER BY updated DESC`).catch(() => [])
      if (scoped.length > 0) {
        return NextResponse.json({ issues: scoped }, { headers: { 'Cache-Control': 'no-store' } })
      }
    }

    // 4. General free-text search (prioritize pinned projects, fallback to all accessible projects)
    const escaped = escapeJqlString(rawQ)
    if (pinned.length > 0) {
      const pinnedHits = await runJql(
        `project in (${pinned.map((p) => `"${p}"`).join(',')}) AND text ~ "${escaped}" ORDER BY updated DESC`,
      ).catch(() => [])
      if (pinnedHits.length > 0) {
        return NextResponse.json({ issues: pinnedHits }, { headers: { 'Cache-Control': 'no-store' } })
      }
    }

    const globalHits = await runJql(`text ~ "${escaped}" ORDER BY updated DESC`).catch(() => [])
    return NextResponse.json({ issues: globalHits }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return errorResponse(e)
  }
}
