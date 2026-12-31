export type Mention = {
  id: string
  parentId?: string | null
  replyCount?: number
  key: string
  summary: string
  status: string
  statusCategory: string
  issueType: string
  project: string
  author: string
  created: string | null
  text: string
  mentionedNames?: string[]
}

export type MentionGroup = {
  key: string
  latest: Mention
  count: number
  mentions: Mention[]
}

export const MENTION_SEEN_KEY = 'jira-mention-seen'
export const MENTION_SEEN_EVENT = 'jira-mention-seen-updated'

export function mentionSeenId(mention: Pick<Mention, 'key' | 'id'>): string {
  return `${mention.key}:${mention.id}`
}

export function readMentionSeen(strict = false): Set<string> {
  try {
    const raw = window.localStorage.getItem(MENTION_SEEN_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
      return new Set(parsed)
    }
    if (strict) throw new Error('Invalid notification read state')
  } catch (err) {
    if (strict) throw err
  }
  return new Set()
}

export function writeMentionSeen(next: ReadonlySet<string>, strict = false): void {
  try {
    window.localStorage.setItem(MENTION_SEEN_KEY, JSON.stringify(Array.from(next)))
    window.dispatchEvent(new CustomEvent(MENTION_SEEN_EVENT))
  } catch (err) {
    if (strict) throw err
  }
}

function compareCreatedDesc(a: Mention, b: Mention): number {
  const aTime = a.created ? Date.parse(a.created) : NaN
  const bTime = b.created ? Date.parse(b.created) : NaN
  if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
    return bTime - aTime
  }
  return String(b.created ?? '').localeCompare(String(a.created ?? ''))
}

export function groupMentionsByIssue(mentions: readonly Mention[]): MentionGroup[] {
  const sorted = [...mentions].sort(compareCreatedDesc)
  const byKey = new Map<string, MentionGroup>()

  for (const mention of sorted) {
    const existing = byKey.get(mention.key)
    if (existing) {
      existing.mentions.push(mention)
      existing.count = existing.mentions.length
    } else {
      byKey.set(mention.key, {
        key: mention.key,
        latest: mention,
        count: 1,
        mentions: [mention],
      })
    }
  }

  return Array.from(byKey.values())
}

export function isMentionGroupUnread(group: MentionGroup, seen: ReadonlySet<string>): boolean {
  return !seen.has(mentionSeenId(group.latest))
}

export function countUnreadMentionGroups(groups: readonly MentionGroup[], seen: ReadonlySet<string>): number {
  return groups.reduce((total, group) => total + (isMentionGroupUnread(group, seen) ? 1 : 0), 0)
}

export const DEFAULT_FAVICON_HREF = '/favicon.svg'

export function buildBadgedFaviconHref(unread: number): string {
  if (!Number.isFinite(unread) || unread <= 0) return DEFAULT_FAVICON_HREF
  const count = Math.floor(unread)
  const label = count > 99 ? '99+' : String(count)
  const isSingle = label.length === 1
  const isDouble = label.length === 2

  const badgeShape = isSingle
    ? '<circle cx="182" cy="74" r="68" fill="#EF4444" stroke="#FFFFFF" stroke-width="12"/>'
    : isDouble
      ? '<rect x="92" y="10" width="156" height="128" rx="64" fill="#EF4444" stroke="#FFFFFF" stroke-width="12"/>'
      : '<rect x="52" y="10" width="196" height="128" rx="64" fill="#EF4444" stroke="#FFFFFF" stroke-width="12"/>'

  const textX = isSingle ? 182 : isDouble ? 170 : 150
  const fontSize = isSingle ? 98 : isDouble ? 86 : 74

  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">' +
    '<defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#2B7FFF"/><stop offset="50%" stop-color="#1A5EE8"/><stop offset="100%" stop-color="#4338CA"/></linearGradient></defs>' +
    '<rect x="0" y="0" width="256" height="256" rx="60" ry="60" fill="url(#g)"/>' +
    '<rect x="54" y="152" width="38" height="48" rx="12" fill="#FFFFFF" fill-opacity="0.56"/>' +
    '<rect x="109" y="120" width="38" height="80" rx="12" fill="#FFFFFF" fill-opacity="0.80"/>' +
    '<rect x="164" y="72" width="38" height="128" rx="12" fill="#FFFFFF"/>' +
    '<path d="M58 96 L79 117 L122 66" fill="none" stroke="#FFFFFF" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    badgeShape +
    `<text x="${textX}" y="78" text-anchor="middle" dominant-baseline="central" fill="#FFFFFF" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700">${label}</text>` +
    '</svg>'

  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
