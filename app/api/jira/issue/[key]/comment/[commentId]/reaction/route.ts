import { NextResponse } from 'next/server'
import {
  ALLOWED_REACTION_EMOJIS,
  COMMENT_REACTION_PROP,
  fitIssueReactionsLimit,
  ISSUE_REACTION_PROP,
  mergeReactionMaps,
  normalizeIssueReactionsMap,
  normalizeReactionMap,
  toggleReactionInMap,
} from '@/lib/comment-reactions'
import { errorResponse, getJiraConfig, JiraError, jiraFetch } from '@/lib/jira'

export const dynamic = 'force-dynamic'

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i
const COMMENT_ID_RE = /^\d+$/

export async function POST(req: Request, ctx: { params: Promise<{ key: string; commentId: string }> }) {
  try {
    const { key, commentId } = await ctx.params
    if (!KEY_RE.test(key)) return NextResponse.json({ error: 'Invalid issue key.' }, { status: 400 })
    if (!COMMENT_ID_RE.test(commentId)) return NextResponse.json({ error: 'Invalid comment ID.' }, { status: 400 })

    const body = (await req.json().catch(() => null)) as { emoji?: string } | null
    const emoji = String(body?.emoji ?? '').trim()
    if (!ALLOWED_REACTION_EMOJIS.has(emoji)) {
      return NextResponse.json({ error: 'Unsupported emoji reaction.' }, { status: 400 })
    }

    const cfg = await getJiraConfig()
    const encodedKey = encodeURIComponent(key)
    const encodedCommentId = encodeURIComponent(commentId)

    // Verify comment belongs to the specified issue before mutating properties.
    await jiraFetch(cfg, `/rest/api/3/issue/${encodedKey}/comment/${encodedCommentId}`, { cacheable: false })

    const [me, existingCommentProp, existingIssueProp] = await Promise.all([
      jiraFetch<{ accountId?: string; displayName?: string }>(cfg, '/rest/api/3/myself', { cacheable: true }),
      jiraFetch<{ value?: unknown }>(cfg, `/rest/api/3/comment/${encodedCommentId}/properties/${COMMENT_REACTION_PROP}`, { cacheable: false }).catch(() => null),
      jiraFetch<{ value?: unknown }>(cfg, `/rest/api/3/issue/${encodedKey}/properties/${ISSUE_REACTION_PROP}`, { cacheable: false }).catch(() => null),
    ])

    const accountId = String(me?.accountId ?? '').trim()
    const displayName = String(me?.displayName ?? cfg.email).trim()
    if (!accountId) return NextResponse.json({ error: 'Could not identify current JIRA user.' }, { status: 500 })

    const commentMap = normalizeReactionMap(existingCommentProp?.value)
    const issueMap = normalizeIssueReactionsMap(existingIssueProp?.value)
    const mergedBefore = mergeReactionMaps(commentMap, issueMap[commentId])
    const nextMap = toggleReactionInMap(mergedBefore, emoji, { id: accountId, name: displayName })

    const saveIssueFallback = async (target: typeof issueMap) => {
      const nextIssueMap = { ...target }
      if (Object.keys(nextMap).length > 0) nextIssueMap[commentId] = nextMap
      else delete nextIssueMap[commentId]

      if (Object.keys(nextIssueMap).length === 0) {
        await jiraFetch(cfg, `/rest/api/3/issue/${encodedKey}/properties/${ISSUE_REACTION_PROP}`, {
          method: 'DELETE',
          cacheable: false,
        }).catch(() => {})
      } else {
        const fitted = fitIssueReactionsLimit(nextIssueMap, commentId)
        await jiraFetch(cfg, `/rest/api/3/issue/${encodedKey}/properties/${ISSUE_REACTION_PROP}`, {
          method: 'PUT',
          body: fitted,
          cacheable: false,
        })
      }
    }

    // Try comment property first (works on own comments & when user has Edit All Comments).
    // Fall back to issue-level property when Jira returns 403/400/404 (e.g., reacting to a teammate's comment).
    let storedOnComment = false
    try {
      if (Object.keys(nextMap).length === 0) {
        await jiraFetch(cfg, `/rest/api/3/comment/${encodedCommentId}/properties/${COMMENT_REACTION_PROP}`, {
          method: 'DELETE',
          cacheable: false,
        }).catch((err) => {
          if (err instanceof JiraError && err.status === 404) return
          throw err
        })
      } else {
        await jiraFetch(cfg, `/rest/api/3/comment/${encodedCommentId}/properties/${COMMENT_REACTION_PROP}`, {
          method: 'PUT',
          body: nextMap,
          cacheable: false,
        })
      }
      storedOnComment = true
    } catch (err) {
      if (err instanceof JiraError && (err.status === 403 || err.status === 400 || err.status === 404)) {
        await saveIssueFallback(issueMap)
      } else {
        throw err
      }
    }

    // If comment property succeeded and an older fallback entry existed for this comment, clean it up so counts stay exact.
    if (storedOnComment && commentId in issueMap) {
      const cleaned = { ...issueMap }
      delete cleaned[commentId]
      if (Object.keys(cleaned).length === 0) {
        await jiraFetch(cfg, `/rest/api/3/issue/${encodedKey}/properties/${ISSUE_REACTION_PROP}`, {
          method: 'DELETE',
          cacheable: false,
        }).catch(() => {})
      } else {
        await jiraFetch(cfg, `/rest/api/3/issue/${encodedKey}/properties/${ISSUE_REACTION_PROP}`, {
          method: 'PUT',
          body: cleaned,
          cacheable: false,
        }).catch(() => {})
      }
    }

    return NextResponse.json({ ok: true, reactions: nextMap, currentUserAccountId: accountId })
  } catch (e) {
    return errorResponse(e)
  }
}
