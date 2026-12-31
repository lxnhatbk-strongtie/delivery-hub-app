'use client'

import React from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink, Info, Paperclip } from 'lucide-react'
import { Lang } from '@/components/language-provider'
import { MentionText } from '@/components/mention-text'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

export type AdfMark = {
  type: string
  attrs?: Record<string, unknown>
}

export type AdfNode = {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: AdfMark[]
  content?: AdfNode[]
}

function safeHref(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  try {
    const u = new URL(s)
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') return u.toString()
  } catch {
    return null
  }
  return null
}

function formatCardLabel(url: string): string {
  const jiraMatch = /\/browse\/([A-Z][A-Z0-9_]*-\d+)/i.exec(url)
  if (jiraMatch) return jiraMatch[1].toUpperCase()
  try {
    const u = new URL(url)
    const path = u.pathname.replace(/\/$/, '')
    const short = path.length > 36 ? `${path.slice(0, 36)}…` : path
    return `${u.hostname}${short}`
  } catch {
    return url
  }
}

function applyMarks(text: React.ReactNode, marks?: AdfMark[], keyPrefix = ''): React.ReactNode {
  if (!marks || marks.length === 0) return text
  return marks.reduce<React.ReactNode>((acc, mark, i) => {
    const k = `${keyPrefix}-m${i}`
    switch (mark.type) {
      case 'strong':
        return <strong key={k} className="font-semibold text-foreground">{acc}</strong>
      case 'em':
        return <em key={k} className="italic">{acc}</em>
      case 'underline':
        return <u key={k} className="underline underline-offset-2">{acc}</u>
      case 'strike':
        return <s key={k} className="line-through opacity-75">{acc}</s>
      case 'code':
        return <code key={k} className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">{acc}</code>
      case 'link': {
        const href = safeHref(mark.attrs?.href)
        if (!href) return acc
        return (
          <a
            key={k}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
          >
            {acc}
          </a>
        )
      }
      case 'textColor': {
        const rawColor = typeof mark.attrs?.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(mark.attrs.color)
          ? mark.attrs.color
          : undefined
        // Skip near-black Jira default ink colors so dark mode text remains legible.
        const isDarkInk = rawColor ? /^#(0|1|2)[0-9a-f](0|1|2)[0-9a-f](0|1|2|3|4)[0-9a-f]?$/i.test(rawColor) : false
        return rawColor && !isDarkInk ? <span key={k} style={{ color: rawColor }}>{acc}</span> : acc
      }
      case 'subsup':
        return mark.attrs?.type === 'sup' ? <sup key={k}>{acc}</sup> : <sub key={k}>{acc}</sub>
      default:
        return acc
    }
  }, text)
}

const PANEL_STYLES: Record<string, { cls: string; Icon: typeof Info }> = {
  info: { cls: 'border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200', Icon: Info },
  note: { cls: 'border-purple-500/40 bg-purple-500/10 text-purple-900 dark:text-purple-200', Icon: Info },
  warning: { cls: 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200', Icon: AlertTriangle },
  error: { cls: 'border-destructive/40 bg-destructive/10 text-destructive', Icon: AlertCircle },
  success: { cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200', Icon: CheckCircle2 },
}

const STATUS_LOZENGE: Record<string, string> = {
  neutral: 'bg-muted text-foreground border-border',
  purple: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
  blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  red: 'bg-destructive/15 text-destructive border-destructive/30',
  yellow: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  green: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
}

function renderNodes(
  nodes: AdfNode[] | undefined,
  keyPrefix: string,
  lang: Lang,
  currentUserAccountId?: string | null,
): React.ReactNode {
  if (!nodes || nodes.length === 0) return null
  return nodes.map((node, idx) => renderNode(node, `${keyPrefix}-${idx}`, lang, currentUserAccountId))
}

function renderNode(
  node: AdfNode,
  key: string,
  lang: Lang,
  currentUserAccountId?: string | null,
): React.ReactNode {
  if (!node || typeof node !== 'object') return null

  switch (node.type) {
    case 'doc':
      return <div key={key} className="space-y-2">{renderNodes(node.content, key, lang, currentUserAccountId)}</div>

    case 'paragraph': {
      const children = renderNodes(node.content, key, lang, currentUserAccountId)
      if (!children) return <p key={key} className="h-2" />
      return <p key={key} className="leading-relaxed break-words">{children}</p>
    }

    case 'heading': {
      const rawLevel = Number(node.attrs?.level ?? 3)
      const level = Number.isFinite(rawLevel) ? Math.min(6, Math.max(1, Math.trunc(rawLevel))) : 3
      const cls = level <= 2
        ? 'mt-3 mb-1 font-display text-sm font-semibold text-foreground'
        : 'mt-2.5 mb-1 font-display text-xs font-semibold text-foreground'
      const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
      return <Tag key={key} className={cls}>{renderNodes(node.content, key, lang, currentUserAccountId)}</Tag>
    }

    case 'bulletList':
      return <ul key={key} className="list-disc space-y-1 pl-5">{renderNodes(node.content, key, lang, currentUserAccountId)}</ul>

    case 'orderedList': {
      const start = typeof node.attrs?.order === 'number' ? node.attrs.order : undefined
      return <ol key={key} start={start} className="list-decimal space-y-1 pl-5">{renderNodes(node.content, key, lang, currentUserAccountId)}</ol>
    }

    case 'listItem':
      return <li key={key} className="space-y-1 [&>p]:my-0">{renderNodes(node.content, key, lang, currentUserAccountId)}</li>

    case 'blockquote':
      return (
        <blockquote key={key} className="border-l-2 border-primary/50 bg-muted/40 py-1.5 pl-3 pr-2 italic text-muted-foreground space-y-1">
          {renderNodes(node.content, key, lang, currentUserAccountId)}
        </blockquote>
      )

    case 'codeBlock': {
      const codeLang = typeof node.attrs?.language === 'string' ? node.attrs.language : ''
      const text = (node.content ?? []).map((n) => n.text ?? '').join('')
      return (
        <div key={key} className="overflow-hidden rounded-md border bg-muted/60">
          {codeLang && (
            <div className="border-b bg-muted/80 px-2.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
              {codeLang}
            </div>
          )}
          <pre className="overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
            <code>{text}</code>
          </pre>
        </div>
      )
    }

    case 'panel': {
      const panelType = String(node.attrs?.panelType ?? 'info')
      const style = PANEL_STYLES[panelType] ?? PANEL_STYLES.info
      const Icon = style.Icon
      return (
        <div key={key} className={cn('flex items-start gap-2 rounded-md border p-2.5', style.cls)}>
          <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">{renderNodes(node.content, key, lang, currentUserAccountId)}</div>
        </div>
      )
    }

    case 'expand':
    case 'nestedExpand': {
      const title = String(node.attrs?.title ?? (lang === 'vi' ? 'Chi tiết' : 'Details'))
      return (
        <details key={key} className="rounded-md border bg-muted/30 px-3 py-2">
          <summary className="cursor-pointer font-medium text-foreground">{title}</summary>
          <div className="mt-2 space-y-1.5">{renderNodes(node.content, key, lang, currentUserAccountId)}</div>
        </details>
      )
    }

    case 'table':
      return (
        <div key={key} className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-left text-[11px]">
            <tbody>{renderNodes(node.content, key, lang, currentUserAccountId)}</tbody>
          </table>
        </div>
      )

    case 'tableRow':
      return <tr key={key} className="border-b last:border-b-0">{renderNodes(node.content, key, lang, currentUserAccountId)}</tr>

    case 'tableHeader': {
      const colSpan = typeof node.attrs?.colspan === 'number' && node.attrs.colspan > 1 ? node.attrs.colspan : undefined
      const rowSpan = typeof node.attrs?.rowspan === 'number' && node.attrs.rowspan > 1 ? node.attrs.rowspan : undefined
      return (
        <th key={key} colSpan={colSpan} rowSpan={rowSpan} className="border-r bg-muted/70 px-2 py-1.5 font-semibold text-foreground last:border-r-0 align-top">
          {renderNodes(node.content, key, lang, currentUserAccountId)}
        </th>
      )
    }

    case 'tableCell': {
      const colSpan = typeof node.attrs?.colspan === 'number' && node.attrs.colspan > 1 ? node.attrs.colspan : undefined
      const rowSpan = typeof node.attrs?.rowspan === 'number' && node.attrs.rowspan > 1 ? node.attrs.rowspan : undefined
      return (
        <td key={key} colSpan={colSpan} rowSpan={rowSpan} className="border-r px-2 py-1.5 last:border-r-0 align-top space-y-1">
          {renderNodes(node.content, key, lang, currentUserAccountId)}
        </td>
      )
    }

    case 'rule':
      return <hr key={key} className="my-2 border-border" />

    case 'mediaSingle':
    case 'mediaGroup':
      return <div key={key} className="flex flex-wrap gap-1.5">{renderNodes(node.content, key, lang, currentUserAccountId)}</div>

    case 'media': {
      const alt = String(node.attrs?.alt ?? node.attrs?.__fileName ?? '').trim()
      const label = alt || (lang === 'vi' ? 'Tệp đính kèm / Hình ảnh (xem trên JIRA)' : 'Attachment / Image (view in JIRA)')
      return (
        <span key={key} className="inline-flex items-center gap-1 rounded border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground">
          <Paperclip className="h-3 w-3 shrink-0" />
          <span className="max-w-[260px] truncate">{label}</span>
        </span>
      )
    }

    case 'text': {
      const rawText = node.text ?? ''
      const skipMentionParse = node.marks?.some((m) => m.type === 'code' || m.type === 'link')
      const base: React.ReactNode =
        !skipMentionParse && rawText.includes('@') ? <MentionText text={rawText} variant="pill" /> : rawText
      return <React.Fragment key={key}>{applyMarks(base, node.marks, key)}</React.Fragment>
    }

    case 'hardBreak':
      return <br key={key} />

    case 'mention': {
      const label = String(node.attrs?.text ?? '@user').trim()
      const mentionId = typeof node.attrs?.id === 'string' ? node.attrs.id : ''
      const isMe = !!currentUserAccountId && !!mentionId && mentionId === currentUserAccountId
      return (
        <strong
          key={key}
          className={cn(
            'rounded px-1 py-[0.5px] font-semibold text-primary',
            isMe ? 'bg-primary/[0.15]' : 'bg-primary/[0.08]',
          )}
        >
          {label.startsWith('@') ? label : `@${label}`}
        </strong>
      )
    }

    case 'inlineCard':
    case 'blockCard':
    case 'embedCard': {
      const href = safeHref(node.attrs?.url)
      if (!href) return null
      return (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded border bg-background px-1.5 py-0.5 text-[11px] font-medium text-primary hover:border-primary hover:underline"
        >
          <span className="max-w-[280px] truncate">{formatCardLabel(href)}</span>
          <ExternalLink className="h-2.5 w-2.5 shrink-0" />
        </a>
      )
    }

    case 'status': {
      const text = String(node.attrs?.text ?? '').trim()
      if (!text) return null
      const color = String(node.attrs?.color ?? 'neutral').toLowerCase()
      return (
        <span key={key} className={cn('inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', STATUS_LOZENGE[color] ?? STATUS_LOZENGE.neutral)}>
          {text}
        </span>
      )
    }

    case 'date': {
      const ts = Number(node.attrs?.timestamp)
      if (!Number.isFinite(ts)) return null
      const d = new Date(ts)
      if (Number.isNaN(d.getTime())) return null
      const ymd = d.toISOString().slice(0, 10)
      return (
        <span key={key} className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
          {fmtVN(ymd)}
        </span>
      )
    }

    case 'emoji':
      return <span key={key}>{String(node.attrs?.text ?? node.attrs?.shortName ?? '')}</span>

    default:
      return node.content ? <React.Fragment key={key}>{renderNodes(node.content, key, lang, currentUserAccountId)}</React.Fragment> : null
  }
}

export function AdfContent({
  content,
  fallbackText,
  lang,
  emptyLabel,
  currentUserAccountId,
}: {
  content?: AdfNode | string | null
  fallbackText?: string
  lang: Lang
  emptyLabel: string
  currentUserAccountId?: string | null
}) {
  if (content && typeof content === 'object' && Array.isArray(content.content) && content.content.length > 0) {
    return <div className="text-xs text-foreground/90">{renderNode(content, 'adf', lang, currentUserAccountId)}</div>
  }
  const text = typeof content === 'string' ? content.trim() : (fallbackText ?? '').trim()
  if (text) {
    return (
      <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/90">
        <MentionText text={text} variant="pill" />
      </div>
    )
  }
  return <span className="text-xs italic text-muted-foreground">{emptyLabel}</span>
}
