import { NextRequest, NextResponse } from 'next/server'
import { errorResponse, getJiraConfig, jiraFetch, listProjectAssignees } from '@/lib/jira'

export const dynamic = 'force-dynamic'

type JiraUserRaw = {
  accountId?: string
  displayName?: string
  emailAddress?: string
  active?: boolean
  accountType?: string
  avatarUrls?: Record<string, string>
}

export type MentionUser = {
  accountId: string
  name: string
  email?: string
  avatar?: string | null
}

function normalizeUsers(raw: JiraUserRaw[]): MentionUser[] {
  const seen = new Set<string>()
  const out: MentionUser[] = []
  for (const u of raw) {
    if (!u?.accountId || !u.displayName) continue
    if (u.active === false) continue
    if (u.accountType && u.accountType !== 'atlassian') continue
    if (seen.has(u.accountId)) continue
    seen.add(u.accountId)
    out.push({
      accountId: String(u.accountId),
      name: String(u.displayName),
      email: u.emailAddress ? String(u.emailAddress) : undefined,
      avatar: u.avatarUrls?.['24x24'] ?? u.avatarUrls?.['32x32'] ?? null,
    })
  }
  return out
}

export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get('q') ?? '').trim()
    const project = (req.nextUrl.searchParams.get('project') ?? '').trim().toUpperCase()
    const cfg = await getJiraConfig()

    if (q) {
      const raw = await jiraFetch<JiraUserRaw[]>(
        cfg,
        `/rest/api/3/user/search?query=${encodeURIComponent(q)}&maxResults=15`,
        { cacheable: false },
      ).catch(() => [])
      return NextResponse.json({ users: normalizeUsers(raw ?? []) })
    }

    if (project && /^[A-Z][A-Z0-9_]*$/.test(project)) {
      const assignees = await listProjectAssignees(cfg, [project]).catch(() => [])
      if (assignees.length > 0) {
        return NextResponse.json({
          users: assignees.slice(0, 30).map((u) => ({
            accountId: u.accountId,
            name: u.name,
            email: u.email,
            avatar: null,
          })),
        })
      }
    }

    const raw = await jiraFetch<JiraUserRaw[]>(
      cfg,
      '/rest/api/3/users/search?maxResults=25',
      { cacheable: true },
    ).catch(() => [])
    return NextResponse.json({ users: normalizeUsers(raw ?? []) })
  } catch (e) {
    return errorResponse(e)
  }
}
