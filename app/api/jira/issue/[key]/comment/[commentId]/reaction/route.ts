import { NextResponse } from 'next/server'
import { errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira'

export const dynamic = 'force-dynamic'

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i
const COMMENT_ID_RE = /^\d+$/
const PROP_KEY = 'delivery-hub-reactions'
const ALLOWED_EMOJIS = new Set(['👍', '❤️', '🎉', '👀', '✅', '🔥'])

type ReactionUser = { id: string; name: string }
type ReactionMap = Record<string, ReactionUser[]>

function normalizeReactionMap(raw: unknown): ReactionMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: ReactionMap = {}
  for (const [emoji, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_EMOJIS.has(emoji) || !Array.isArray(list)) continue
    const seen = new Set<string>()
    const users: ReactionUser[] = []
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const id = String((item as Record<string, unknown>).id ?? '').trim()
      const name = String((item as Record<string, unknown>).name ?? '').trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      users.push({ id, name: name || 'User' })
    }
    if (users.length > 0) out[emoji] = users
  }
  return out
}

export async function POST(req: Request, ctx: { params: Promise<{ key: string; commentId: string }> }) {
  try {
    const { key, commentId } = await ctx.params
    if (!KEY_RE.test(key)) return NextResponse.json({ error: 'Invalid issue key.' }, { status: 400 })
    if (!COMMENT_ID_RE.test(commentId)) return NextResponse.json({ error: 'Invalid comment ID.' }, { status: 400 })

    const body = (await req.json().catch(() => null)) as { emoji?: string } | null
    const emoji = String(body?.emoji ?? '').trim()
    if (!ALLOWED_EMOJIS.has(emoji)) {
      return NextResponse.json({ error: 'Unsupported emoji reaction.' }, { status: 400 })
    }

    const cfg = await getJiraConfig()
    // Verify comment belongs to the specified issue before mutating comment properties.
    await jiraFetch(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}/comment/${encodeURIComponent(commentId)}`, { cacheable: false })

    const [me, existingProp] = await Promise.all([
      jiraFetch<{ accountId?: string; displayName?: string }>(cfg, '/rest/api/3/myself', { cacheable: true }),
      jiraFetch<{ value?: unknown }>(cfg, `/rest/api/3/comment/${encodeURIComponent(commentId)}/properties/${PROP_KEY}`, { cacheable: false }).catch(() => null),
    ])

    const accountId = String(me?.accountId ?? '').trim()
    const displayName = String(me?.displayName ?? cfg.email).trim()
    if (!accountId) return NextResponse.json({ error: 'Could not identify current JIRA user.' }, { status: 500 })

    const map = normalizeReactionMap(existingProp?.value)
    const current = map[emoji] ?? []
    const hasReacted = current.some((u) => u.id === accountId)
    const nextUsers = hasReacted
      ? current.filter((u) => u.id !== accountId)
      : [...current, { id: accountId, name: displayName }]

    if (nextUsers.length > 0) map[emoji] = nextUsers
    else delete map[emoji]

    await jiraFetch(cfg, `/rest/api/3/comment/${encodeURIComponent(commentId)}/properties/${PROP_KEY}`, {
      method: 'PUT',
      body: map,
      cacheable: false,
    })

    return NextResponse.json({ ok: true, reactions: map })
  } catch (e) {
    return errorResponse(e)
  }
}
