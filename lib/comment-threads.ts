import type { AdfNode } from '@/components/adf-content'

export type RawJiraCommentLike = {
  id?: unknown
  parentId?: unknown
  properties?: unknown
}

export type ThreadableComment = {
  id: string
  author: string
  created: string
  body: string
  bodyAdf?: AdfNode | null
  parentId?: string | null
}

export type CommentThread<T extends ThreadableComment = ThreadableComment> = {
  root: T
  replies: T[]
}

function normalizeId(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed ? trimmed : null
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw)
  }
  return null
}

/**
 * Resolve a comment's parent comment ID from Jira Cloud's `parentId` field,
 * Delivery Hub's custom property, or Jira Service Management's parent property.
 */
export function extractCommentParentId(raw: RawJiraCommentLike): string | null {
  const direct = normalizeId(raw.parentId)
  if (direct) return direct

  if (!Array.isArray(raw.properties)) return null
  for (const prop of raw.properties) {
    if (!prop || typeof prop !== 'object') continue
    const key = String((prop as { key?: unknown }).key ?? '')
    const value = (prop as { value?: unknown }).value
    if (key === 'delivery-hub-reply-to' && value && typeof value === 'object' && !Array.isArray(value)) {
      const fromProp = normalizeId((value as { parentId?: unknown }).parentId)
      if (fromProp) return fromProp
    }
    if (key === 'sd.public.comment.parent.id') {
      const fromJsm = normalizeId(value)
      if (fromJsm) return fromJsm
    }
  }
  return null
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function textFromNode(node: AdfNode | undefined): string {
  if (!node) return ''
  if (typeof node.text === 'string') return node.text
  if (!Array.isArray(node.content)) return ''
  return node.content.map(textFromNode).join('')
}

/**
 * Detect legacy Delivery Hub replies that prepend a blockquote shaped like:
 * `<strong>Author: </strong>excerpt` at the start of the ADF document.
 */
function parseLeadingQuoteReply(adf: AdfNode | null | undefined): { author: string; excerpt: string } | null {
  if (!adf || adf.type !== 'doc' || !Array.isArray(adf.content) || adf.content.length < 2) return null
  const first = adf.content[0]
  if (!first || first.type !== 'blockquote' || !Array.isArray(first.content) || first.content.length !== 1) {
    return null
  }
  const para = first.content[0]
  if (!para || para.type !== 'paragraph' || !Array.isArray(para.content) || para.content.length === 0) {
    return null
  }
  const authorNode = para.content[0]
  const hasStrongMark = Array.isArray(authorNode?.marks) && authorNode.marks.some((m) => m.type === 'strong')
  if (!hasStrongMark || typeof authorNode?.text !== 'string') return null

  const authorRaw = authorNode.text.trim()
  if (!authorRaw.endsWith(':')) return null
  const author = authorRaw.slice(0, -1).trim()
  if (!author) return null

  const excerpt = normalizeWhitespace(para.content.slice(1).map(textFromNode).join(''))
  if (!excerpt) return null
  return { author, excerpt }
}

function compareCreatedAsc(a: ThreadableComment, b: ThreadableComment): number {
  const aTime = a.created ? Date.parse(a.created) : NaN
  const bTime = b.created ? Date.parse(b.created) : NaN
  if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
    return aTime - bTime
  }
  const cmp = String(a.created ?? '').localeCompare(String(b.created ?? ''))
  if (cmp !== 0) return cmp
  return a.id.localeCompare(b.id)
}

/**
 * Group comments into flat 1-level threads matching Jira Cloud UI:
 * every reply (including nested reply-to-reply chains) is placed chronologically
 * under the thread's root comment. Comments whose parent is missing stay visible
 * as standalone top-level comments.
 */
export function buildCommentThreads<T extends ThreadableComment>(comments: readonly T[]): CommentThread<T>[] {
  const sorted = [...comments].sort(compareCreatedAsc)
  const byId = new Map<string, T>()
  for (const c of sorted) {
    if (c.id) byId.set(c.id, c)
  }

  const directParent = new Map<string, string>()
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i]
    const explicit = normalizeId(c.parentId)
    if (explicit && explicit !== c.id && byId.has(explicit)) {
      directParent.set(c.id, explicit)
      continue
    }

    const quote = parseLeadingQuoteReply(c.bodyAdf)
    if (!quote) continue
    const quoteAuthorLower = quote.author.toLowerCase()
    const quoteExcerpt = quote.excerpt

    // Search backwards among earlier comments for an exact author + body-prefix match.
    const candidates: T[] = []
    for (let j = i - 1; j >= 0; j--) {
      const earlier = sorted[j]
      if (earlier.author.trim().toLowerCase() !== quoteAuthorLower) continue
      const earlierBody = normalizeWhitespace(earlier.body)
      if (!earlierBody) continue
      const isMatch =
        quoteExcerpt.length >= 8
          ? earlierBody.startsWith(quoteExcerpt)
          : earlierBody === quoteExcerpt
      if (isMatch) candidates.push(earlier)
    }
    if (candidates.length === 1) {
      directParent.set(c.id, candidates[0].id)
    }
  }

  const resolveRootId = (id: string): string => {
    let current = id
    const visited = new Set<string>([current])
    while (true) {
      const parent = directParent.get(current)
      if (!parent) return current
      if (visited.has(parent)) return id
      visited.add(parent)
      current = parent
    }
  }

  const threads: CommentThread<T>[] = []
  const threadByRootId = new Map<string, CommentThread<T>>()

  for (const c of sorted) {
    const rootId = resolveRootId(c.id)
    if (rootId === c.id) {
      const thread: CommentThread<T> = { root: c, replies: [] }
      threads.push(thread)
      threadByRootId.set(c.id, thread)
    } else {
      const target = threadByRootId.get(rootId)
      if (target) {
        target.replies.push(c)
      } else {
        const thread: CommentThread<T> = { root: c, replies: [] }
        threads.push(thread)
        threadByRootId.set(c.id, thread)
      }
    }
  }

  return threads
}

/**
 * Count how many replies belong to the same thread as each comment ID.
 */
export function countRepliesByCommentId(rawComments: readonly RawJiraCommentLike[]): Map<string, number> {
  const validIds = new Set<string>()
  const directParent = new Map<string, string>()

  for (const raw of rawComments) {
    const id = normalizeId(raw.id)
    if (id) validIds.add(id)
  }

  for (const raw of rawComments) {
    const id = normalizeId(raw.id)
    if (!id) continue
    const parentId = extractCommentParentId(raw)
    if (parentId && parentId !== id && validIds.has(parentId)) {
      directParent.set(id, parentId)
    }
  }

  const resolveRootId = (id: string): string => {
    let current = id
    const visited = new Set<string>([current])
    while (true) {
      const parent = directParent.get(current)
      if (!parent) return current
      if (visited.has(parent)) return id
      visited.add(parent)
      current = parent
    }
  }

  const replyCountsByRoot = new Map<string, number>()
  const rootById = new Map<string, string>()

  for (const id of validIds) {
    const rootId = resolveRootId(id)
    rootById.set(id, rootId)
    if (rootId !== id) {
      replyCountsByRoot.set(rootId, (replyCountsByRoot.get(rootId) ?? 0) + 1)
    }
  }

  const result = new Map<string, number>()
  for (const id of validIds) {
    const rootId = rootById.get(id) ?? id
    result.set(id, replyCountsByRoot.get(rootId) ?? 0)
  }
  return result
}
