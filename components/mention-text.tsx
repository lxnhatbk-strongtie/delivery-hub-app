'use client'

import React from 'react'
import { cn } from '@/lib/utils'

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const GENERIC_AT_MENTION =
  '@(?:[A-ZÀ-Ỹ][A-Za-zÀ-ỹ\'-]+(?:\\s+[A-ZÀ-Ỹ][A-Za-zÀ-ỹ\'-]+){0,2}|[A-Za-zÀ-ỹ0-9_][A-Za-zÀ-ỹ0-9._-]{1,30}(?<![.,;:!?]))'

function buildMentionRegex(mentionedNames?: readonly string[]): RegExp {
  const cleanNames = Array.from(
    new Set(
      (mentionedNames ?? [])
        .map((n) => n.trim().replace(/^@+/, '').trim())
        .filter((n) => n.length >= 2 && n.length <= 80),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 20)

  const branches: string[] = []
  if (cleanNames.length > 0) {
    const escaped = cleanNames.map(escapeRegExp).join('|')
    // Match known ADF-mentioned names with or without leading '@'
    branches.push(`@?(?:${escaped})(?=$|[\\s,.;:!?()\\[\\]{}"'—–-])`)
  }
  branches.push(GENERIC_AT_MENTION)

  // Prefix capture group guarantees we never match email addresses like user@domain.com
  return new RegExp(`(^|[\\s(\\[{"'—–-])(${branches.join('|')})`, 'g')
}

/**
 * Highlights @mentions cleanly inside plain-text snippets or fallback comments:
 * - `subtle`: crisp bold primary text with zero background clutter (ideal for dense list previews)
 * - `pill`: crisp bold primary text with ultra-soft primary tint (ideal for full comments)
 */
export function MentionText({
  text,
  mentionedNames,
  variant = 'subtle',
  className,
}: {
  text: string
  mentionedNames?: readonly string[]
  variant?: 'subtle' | 'pill'
  className?: string
}) {
  if (!text) return null
  if (!text.includes('@') && (!mentionedNames || mentionedNames.length === 0)) {
    return <>{text}</>
  }

  const re = buildMentionRegex(mentionedNames)
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  const tokenCls = cn(
    variant === 'pill'
      ? 'rounded bg-primary/[0.08] px-1 py-[0.5px] font-semibold text-primary'
      : 'font-semibold text-primary',
    className,
  )

  while ((match = re.exec(text)) !== null) {
    const prefix = match[1] ?? ''
    const token = match[2] ?? ''
    const tokenStart = match.index + prefix.length
    if (tokenStart > lastIndex) {
      parts.push(text.slice(lastIndex, tokenStart))
    }
    parts.push(
      <strong key={`m-${tokenStart}`} className={tokenCls}>
        {token}
      </strong>,
    )
    lastIndex = tokenStart + token.length
  }

  if (parts.length === 0) return <>{text}</>
  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  return <>{parts}</>
}
