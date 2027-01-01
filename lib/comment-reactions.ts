export const COMMENT_REACTION_PROP = 'delivery-hub-reactions'
export const ISSUE_REACTION_PROP = 'delivery-hub-comment-reactions'
export const ALLOWED_REACTION_EMOJIS = new Set(['👍', '❤️', '🎉', '👀', '✅', '🔥'])

export type ReactionUser = { id: string; name: string }
export type ReactionMap = Record<string, ReactionUser[]>
export type IssueReactionsMap = Record<string, ReactionMap>

const COMMENT_ID_RE = /^\d+$/

export function normalizeReactionMap(raw: unknown): ReactionMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: ReactionMap = {}
  for (const [emoji, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_REACTION_EMOJIS.has(emoji) || !Array.isArray(list)) continue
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

export function normalizeIssueReactionsMap(raw: unknown): IssueReactionsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: IssueReactionsMap = {}
  for (const [commentId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!COMMENT_ID_RE.test(commentId)) continue
    const normalized = normalizeReactionMap(value)
    if (Object.keys(normalized).length > 0) {
      out[commentId] = normalized
    }
  }
  return out
}

export function mergeReactionMaps(a?: ReactionMap | null, b?: ReactionMap | null): ReactionMap {
  const out: ReactionMap = {}
  const addFrom = (src?: ReactionMap | null) => {
    if (!src) return
    for (const [emoji, users] of Object.entries(src)) {
      if (!ALLOWED_REACTION_EMOJIS.has(emoji) || !Array.isArray(users)) continue
      const target = out[emoji] ?? []
      const seen = new Set(target.map((u) => u.id))
      for (const u of users) {
        if (!u?.id || seen.has(u.id)) continue
        seen.add(u.id)
        target.push({ id: u.id, name: u.name || 'User' })
      }
      if (target.length > 0) out[emoji] = target
    }
  }
  addFrom(a)
  addFrom(b)
  return out
}

export function toggleReactionInMap(map: ReactionMap, emoji: string, user: ReactionUser): ReactionMap {
  const next: ReactionMap = {}
  for (const [k, list] of Object.entries(map)) {
    if (list.length > 0) next[k] = [...list]
  }
  const current = next[emoji] ?? []
  const hasReacted = current.some((u) => u.id === user.id)
  const updated = hasReacted
    ? current.filter((u) => u.id !== user.id)
    : [...current, user]
  if (updated.length > 0) next[emoji] = updated
  else delete next[emoji]
  return next
}

/**
 * Keep Jira issue property JSON safely under Atlassian's 32,768-byte limit
 * by pruning the lowest (oldest) numeric comment IDs if needed.
 */
export function fitIssueReactionsLimit(map: IssueReactionsMap, preserveCommentId: string, maxBytes = 30_000): IssueReactionsMap {
  const copy: IssueReactionsMap = { ...map }
  const keys = Object.keys(copy).sort((a, b) => Number(a) - Number(b))
  while (Buffer.byteLength(JSON.stringify(copy), 'utf8') > maxBytes) {
    const victim = keys.find((k) => k !== preserveCommentId && k in copy)
    if (!victim) break
    delete copy[victim]
  }
  return copy
}
