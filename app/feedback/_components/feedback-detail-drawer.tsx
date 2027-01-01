'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRightLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Mail,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Tag,
  User,
  UserPlus,
  X,
} from 'lucide-react'
import { IssueKeyLink } from '@/components/issue-key-link'
import type { Lang } from '@/components/language-provider'
import { useResizableDrawer } from '@/components/use-resizable-drawer'
import { useSwipeToClose } from '@/components/use-swipe-to-close'
import { LinkJiraForm, type LinkedJiraResult } from './link-jira-inline'
import { FEEDBACK_STATUSES, type FeedbackStatus } from '@/lib/feedback-apps'
import { safeHttpUrl, statusColor, type Stage } from '@/lib/stages'
import { cn } from '@/lib/utils'
import { fmtVN } from '@/lib/week'

export type FeedbackDrawerAttachment = { id: string; name: string; sizeKb: number | null; mime: string }

export type FeedbackDrawerItem = {
  id: string
  appId: string
  app: string
  title: string
  status: string
  stage: FeedbackStatus
  rowId: number
  attachments: FeedbackDrawerAttachment[]
  submittedBy: string
  assignedTo: string
  date: string | null
  jiraKey: string | null
  version: string
  type: string
  priority: string
  country: string
  notes: string
  link: string
}

export type FeedbackDrawerJiraInfo = {
  status: string
  statusCategory: string
  stage: Stage
  summary: string
}

export type FeedbackEmailMode = 'reply' | 'assign'

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const MAX_URL_BODY_CHARS = 1200

function parseContact(raw: string): { name: string; email: string } {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { name: '', email: '' }
  const match = trimmed.match(EMAIL_RE)
  const email = match ? match[0].trim() : ''
  let name = trimmed
  if (email) {
    name = trimmed
      .replace(email, '')
      .replace(/[()<>[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }
  if (!name && email) {
    const local = email.split('@')[0] ?? ''
    const parts = local
      .split(/[._-]+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 1 && /^[a-z]+$/i.test(p))
    if (parts.length > 0) {
      name = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ')
    }
  }
  return { name, email }
}

function parseEmailList(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of (raw ?? '').split(/[;,\s]+/)) {
    const m = part.trim().match(EMAIL_RE)
    if (!m) continue
    const addr = m[0].trim()
    const key = addr.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(addr)
  }
  return out
}

function sanitizeAddressListForMailto(raw: string): string {
  // RFC 6068: keep '@' and ',' unencoded so Outlook / Apple Mail / OS protocol handlers parse recipients reliably.
  return parseEmailList(raw).join(',')
}

function trimForUrl(body: string, link?: string): string {
  if (body.length <= MAX_URL_BODY_CHARS) return body
  const suffix = link ? `\n...\n(Full feedback: ${link})` : '\n...'
  return `${body.slice(0, Math.max(200, MAX_URL_BODY_CHARS - suffix.length)).trimEnd()}${suffix}`
}

function buildMailtoHref(toRaw: string, ccRaw: string, subject: string, body: string, link?: string): string {
  const to = sanitizeAddressListForMailto(toRaw)
  const cc = sanitizeAddressListForMailto(ccRaw)
  const safeBody = trimForUrl(body, link)
  const params: string[] = []
  if (cc) params.push(`cc=${cc}`)
  if (subject.trim()) params.push(`subject=${encodeURIComponent(subject.trim())}`)
  if (safeBody.trim()) params.push(`body=${encodeURIComponent(safeBody.replace(/\r?\n/g, '\r\n'))}`)
  return `mailto:${to}${params.length ? `?${params.join('&')}` : ''}`
}

function buildOutlookWebHref(toRaw: string, ccRaw: string, subject: string, body: string, link?: string): string {
  const to = parseEmailList(toRaw).join(';')
  const cc = parseEmailList(ccRaw).join(';')
  const safeBody = trimForUrl(body, link)
  const qs = new URLSearchParams()
  if (to) qs.set('to', to)
  if (cc) qs.set('cc', cc)
  if (subject.trim()) qs.set('subject', subject.trim())
  if (safeBody.trim()) qs.set('body', safeBody)
  return `https://outlook.office.com/mail/deeplink/compose?${qs.toString()}`
}

function buildDraft(item: FeedbackDrawerItem, mode: FeedbackEmailMode, replyCc?: string) {
  const submitter = parseContact(item.submittedBy)
  const assigned = parseContact(item.assignedTo)
  const firstLine = (item.title || '').split(/\r?\n/)[0]?.trim() ?? ''
  const shortTitle = firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine
  const ccList = parseEmailList(replyCc ?? '')

  if (mode === 'assign') {
    const to = assigned.email
    const cc = ccList.filter((addr) => addr.toLowerCase() !== to.toLowerCase()).join(', ')
    const subject = shortTitle
      ? `Please review: [${item.app} Feedback ${item.id}] ${shortTitle}`
      : `Please review: [${item.app} Feedback ${item.id}]`
    const safeLink = safeHttpUrl(item.link)
    const feedbackSnippet =
      item.title.length > 700
        ? `${item.title.slice(0, 697).trimEnd()}...`
        : item.title || '—'
    const detailLines = [
      `ID: ${item.id}`,
      `App: ${item.app}${item.version ? ` (v${item.version})` : ''}`,
      item.submittedBy ? `Customer: ${item.submittedBy}` : '',
      item.date ? `Date: ${fmtVN(item.date)}` : '',
      `Feedback:\n${feedbackSnippet}`,
      item.notes ? `Notes:\n${item.notes.length > 300 ? `${item.notes.slice(0, 297).trimEnd()}...` : item.notes}` : '',
      safeLink ? `Smartsheet: ${safeLink}` : '',
    ].filter(Boolean)

    const body = [
      'Hi,',
      'Could you please help me review this customer feedback and respond to the customer?',
      '',
      '--- Feedback Details ---',
      ...detailLines,
      '',
      'Best regards,',
    ].join('\n')

    return { to, cc, subject, body }
  }

  const to = submitter.email
  const cc = ccList.filter((addr) => addr.toLowerCase() !== to.toLowerCase()).join(', ')
  const subject = shortTitle
    ? `Re: [${item.app} Feedback ${item.id}] ${shortTitle}`
    : `Re: [${item.app} Feedback ${item.id}]`
  const greetingName = submitter.name || '[Name]'
  const body = [
    `Hi ${greetingName},`,
    'Thank you for using our application and sharing your feedback. We appreciate your input.',
    '[...]',
    '',
    'Best regards,',
  ].join('\n')

  return { to, cc, subject, body }
}

export function FeedbackDetailDrawer({
  item,
  items,
  baseUrl,
  replyCc,
  teamEmails = [],
  initialEmailMode = 'reply',
  jiraInfo,
  driftTarget,
  saving,
  syncBusy,
  lang,
  onClose,
  onSelectItem,
  onChangeStatus,
  onCreateJira,
  onJiraLinked,
  onOpenJiraDrawer,
}: {
  item: FeedbackDrawerItem | null
  items: FeedbackDrawerItem[]
  baseUrl: string
  replyCc?: string
  teamEmails?: string[]
  initialEmailMode?: FeedbackEmailMode
  jiraInfo?: FeedbackDrawerJiraInfo
  driftTarget: FeedbackStatus | null
  saving: boolean
  syncBusy: boolean
  lang: Lang
  onClose: () => void
  onSelectItem: (next: FeedbackDrawerItem) => void
  onChangeStatus: (item: FeedbackDrawerItem, next: FeedbackStatus) => void
  onCreateJira: (item: FeedbackDrawerItem) => void
  onJiraLinked: (item: FeedbackDrawerItem, result: LinkedJiraResult) => void
  onOpenJiraDrawer: (jiraKey: string) => void
}) {
  const vi = lang === 'vi'
  const [copied, setCopied] = useState(false)
  const [copiedEmail, setCopiedEmail] = useState(false)
  const [editingJiraKey, setEditingJiraKey] = useState(false)
  const [emailMode, setEmailMode] = useState<FeedbackEmailMode>(initialEmailMode)
  const [emailTo, setEmailTo] = useState('')
  const [emailCc, setEmailCc] = useState('')
  const [emailSubject, setEmailSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const composerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!item) return
    setEditingJiraKey(false)
    setEmailMode(initialEmailMode)
    const draft = buildDraft(item, initialEmailMode, replyCc)
    setEmailTo(draft.to)
    setEmailCc(draft.cc)
    setEmailSubject(draft.subject)
    setEmailBody(draft.body)
    if (initialEmailMode === 'assign') {
      requestAnimationFrame(() => {
        composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }, [item?.appId, item?.rowId, initialEmailMode, replyCc]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!item) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, onClose])

  const { swipeHandlers, swipeStyle } = useSwipeToClose(onClose, !!item)
  const { width: drawerWidth, isWide, isResizing, toggleWide, resetWidth, onResizePointerDown } = useResizableDrawer()

  if (!item) return null

  const currentIdx = items.findIndex((x) => x.appId === item.appId && x.rowId === item.rowId)
  const prevItem = currentIdx > 0 ? items[currentIdx - 1] : null
  const nextItem = currentIdx >= 0 && currentIdx < items.length - 1 ? items[currentIdx + 1] : null
  const safeLink = safeHttpUrl(item.link)

  const switchMode = (nextMode: FeedbackEmailMode, scrollToComposer = false) => {
    setEmailMode(nextMode)
    const draft = buildDraft(item, nextMode, replyCc)
    setEmailTo(draft.to)
    setEmailCc(draft.cc)
    setEmailSubject(draft.subject)
    setEmailBody(draft.body)
    if (scrollToComposer) {
      requestAnimationFrame(() => {
        composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }

  const resetDraft = () => {
    const draft = buildDraft(item, emailMode, replyCc)
    setEmailTo(draft.to)
    setEmailCc(draft.cc)
    setEmailSubject(draft.subject)
    setEmailBody(draft.body)
  }

  const toggleTeammate = (addr: string) => {
    const current = parseEmailList(emailTo)
    const lower = addr.toLowerCase()
    const exists = current.some((x) => x.toLowerCase() === lower)
    const next = exists ? current.filter((x) => x.toLowerCase() !== lower) : [...current, addr]
    setEmailTo(next.join(', '))
  }

  const mailtoHref = buildMailtoHref(emailTo, emailCc, emailSubject, emailBody, safeLink ?? undefined)
  const outlookWebHref = buildOutlookWebHref(emailTo, emailCc, emailSubject, emailBody, safeLink ?? undefined)
  const selectedAssignees = new Set(parseEmailList(emailTo).map((e) => e.toLowerCase()))

  const copyEmailBody = () => {
    try {
      void navigator.clipboard.writeText(emailBody)
      setCopiedEmail(true)
      setTimeout(() => setCopiedEmail(false), 1500)
    } catch {
      // ignore clipboard errors
    }
  }

  const copyContent = () => {
    const text = [
      `[${item.id}] ${item.app}${item.version ? ` v${item.version}` : ''}`,
      item.title,
      item.notes ? `\nNotes:\n${item.notes}` : '',
      item.submittedBy ? `\nSubmitted by: ${item.submittedBy}` : '',
    ]
      .filter(Boolean)
      .join('\n')
    try {
      void navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // ignore clipboard errors
    }
  }

  const drawer = (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px] dark:bg-black/60"
      onClick={onClose}
    >
      <aside
        {...swipeHandlers}
        style={{ ...swipeStyle, ['--drawer-width' as string]: `${drawerWidth}px` }}
        className={cn(
          'relative flex h-dvh w-full max-w-2xl flex-col border-l bg-card shadow-2xl dark:bg-popover lg:w-[var(--drawer-width)] lg:max-w-[calc(100vw-4rem)]',
          !isResizing && 'lg:transition-[width] lg:duration-150',
        )}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={item.id}
      >
        <div
          onPointerDown={onResizePointerDown}
          onDoubleClick={resetWidth}
          title={vi ? 'Kéo để đổi chiều rộng (nhấp đúp để đặt lại)' : 'Drag to resize (double-click to reset)'}
          className="group absolute inset-y-0 -left-1.5 z-20 hidden w-3 cursor-col-resize items-center justify-center lg:flex"
          aria-hidden="true"
        >
          <span className="h-12 w-1 rounded-full bg-border/0 transition-colors group-hover:bg-primary/60 group-active:bg-primary" />
        </div>
        {/* Header */}
        <div className="shrink-0 border-b bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm dark:bg-popover/95">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate font-mono text-sm font-bold text-primary">{item.id}</span>
            <button
              type="button"
              onClick={copyContent}
              title={vi ? 'Sao chép toàn bộ nội dung feedback' : 'Copy full feedback text'}
              aria-label={vi ? 'Sao chép toàn bộ nội dung feedback' : 'Copy full feedback text'}
              className="inline-flex h-6 w-6 items-center justify-center rounded border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={() => switchMode('reply', true)}
              className={cn(
                'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium transition-colors',
                emailMode === 'reply'
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:border-primary/30 hover:text-foreground',
              )}
            >
              <Mail className="h-3 w-3" />
              {vi ? 'Trả lời' : 'Reply'}
            </button>
            <button
              type="button"
              onClick={() => switchMode('assign', true)}
              className={cn(
                'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium transition-colors',
                emailMode === 'assign'
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:border-primary/30 hover:text-foreground',
              )}
            >
              <UserPlus className="h-3 w-3" />
              Assign
            </button>
            {safeLink && (
              <a
                href={safeLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary"
              >
                Smartsheet <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {currentIdx >= 0 && items.length > 1 && (
              <div className="mr-1 inline-flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={!prevItem}
                  onClick={() => prevItem && onSelectItem(prevItem)}
                  title={vi ? 'Feedback trước' : 'Previous feedback'}
                  aria-label={vi ? 'Feedback trước' : 'Previous feedback'}
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 font-mono text-[10px] text-muted-foreground">
                  {currentIdx + 1}/{items.length}
                </span>
                <button
                  type="button"
                  disabled={!nextItem}
                  onClick={() => nextItem && onSelectItem(nextItem)}
                  title={vi ? 'Feedback tiếp theo' : 'Next feedback'}
                  aria-label={vi ? 'Feedback tiếp theo' : 'Next feedback'}
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={toggleWide}
              title={isWide ? (vi ? 'Thu hẹp khung xem' : 'Normal width') : (vi ? 'Mở rộng khung xem' : 'Wide view')}
              aria-label={isWide ? (vi ? 'Thu hẹp khung xem' : 'Normal width') : (vi ? 'Mở rộng khung xem' : 'Wide view')}
              className="hidden h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:inline-flex"
            >
              {isWide ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground sm:h-7 sm:w-7"
              aria-label={vi ? 'Đóng' : 'Close'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] text-sm sm:space-y-5 sm:px-5 sm:py-4">
          {/* Status + tags bar */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <select
                value={item.stage}
                disabled={saving || syncBusy}
                onChange={(e) => onChangeStatus(item, e.target.value as FeedbackStatus)}
                title={item.status ? `Smartsheet: ${item.status}` : undefined}
                aria-label={vi ? 'Đổi trạng thái' : 'Change status'}
                className={cn(
                  'cursor-pointer rounded border px-2 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                  FEEDBACK_STATUSES.find((x) => x.id === item.stage)?.soft,
                )}
              >
                {FEEDBACK_STATUSES.map((st) => (
                  <option key={st.id} value={st.id} className="bg-card text-foreground">
                    {st.label[lang]}
                  </option>
                ))}
              </select>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </span>
            <span className="rounded bg-primary/10 px-2 py-0.5 font-medium text-primary">{item.app}</span>
            {item.type && <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">{item.type}</span>}
            {item.priority && <span className="rounded bg-muted px-2 py-0.5 font-medium">{item.priority}</span>}
            {item.version && (
              <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-muted-foreground">
                <Tag className="h-3 w-3" />v{item.version}
              </span>
            )}
          </div>

          {/* Full Feedback Content */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {vi ? 'Nội dung phản hồi' : 'Feedback description'}
            </h3>
            <div className="whitespace-pre-wrap break-words rounded-md border bg-muted/20 p-3.5 text-sm leading-relaxed text-foreground">
              {item.title || '—'}
            </div>
          </div>

          {/* Full Notes */}
          {item.notes && (
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {vi ? 'Ghi chú (Notes)' : 'Notes'}
              </h3>
              <div className="whitespace-pre-wrap break-words rounded-md border bg-muted/20 p-3.5 text-xs leading-relaxed text-foreground/90">
                {item.notes}
              </div>
            </div>
          )}

          {/* Metadata grid */}
          <div className="grid grid-cols-1 gap-2.5 rounded-md border bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <div className="flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 text-muted-foreground">{vi ? 'Người gửi:' : 'Submitted by:'}</span>
              <span className="truncate font-medium" title={item.submittedBy}>{item.submittedBy || '—'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 text-muted-foreground">{vi ? 'Phụ trách:' : 'Assigned to:'}</span>
              <span className="truncate font-medium" title={item.assignedTo}>{item.assignedTo || '—'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 text-muted-foreground">{vi ? 'Ngày gửi:' : 'Date:'}</span>
              <span className="font-medium">{item.date ? fmtVN(item.date) : '—'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 text-muted-foreground">{vi ? 'Quốc gia:' : 'Country:'}</span>
              <span className="font-medium">{item.country && item.country !== '---' ? item.country : '—'}</span>
            </div>
          </div>

          {/* Email Composer: Reply to Customer / Assign to Teammate */}
          <div ref={composerRef} className="space-y-3 rounded-md border bg-muted/20 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-md border bg-background p-0.5">
                <button
                  type="button"
                  onClick={() => switchMode('reply')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors',
                    emailMode === 'reply'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Mail className="h-3 w-3" />
                  {vi ? 'Trả lời khách hàng' : 'Reply to customer'}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('assign')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors',
                    emailMode === 'assign'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <UserPlus className="h-3 w-3" />
                  {vi ? 'Assign hỗ trợ' : 'Assign to teammate'}
                </button>
              </div>
              <button
                type="button"
                onClick={resetDraft}
                title={vi ? 'Khôi phục mẫu mặc định' : 'Reset template'}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <RotateCcw className="h-3 w-3" />
                {vi ? 'Mẫu gốc' : 'Reset'}
              </button>
            </div>

            {emailMode === 'assign' && teamEmails.length > 0 && (
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {vi ? 'Chọn nhanh thành viên team:' : 'Quick-pick teammate:'}
                </span>
                <div className="flex flex-wrap gap-1">
                  {teamEmails.map((addr) => {
                    const active = selectedAssignees.has(addr.toLowerCase())
                    const shortLabel = addr.split('@')[0] ?? addr
                    return (
                      <button
                        key={addr}
                        type="button"
                        onClick={() => toggleTeammate(addr)}
                        title={addr}
                        className={cn(
                          'rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors',
                          active
                            ? 'border-primary bg-primary/15 font-semibold text-primary'
                            : 'bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
                        )}
                      >
                        {shortLabel}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <label className="w-14 shrink-0 text-[11px] font-medium text-muted-foreground">To:</label>
                <input
                  type="text"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder={
                    emailMode === 'assign'
                      ? vi ? 'Chọn thành viên hoặc nhập email...' : 'Pick teammate or enter email...'
                      : vi ? 'Email khách hàng...' : 'Customer email...'
                  }
                  className="h-7 flex-1 rounded border bg-background px-2 font-mono text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="w-14 shrink-0 text-[11px] font-medium text-muted-foreground">CC:</label>
                <input
                  type="text"
                  value={emailCc}
                  onChange={(e) => setEmailCc(e.target.value)}
                  placeholder="CC email(s)..."
                  className="h-7 flex-1 rounded border bg-background px-2 font-mono text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="w-14 shrink-0 text-[11px] font-medium text-muted-foreground">Subject:</label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="h-7 flex-1 rounded border bg-background px-2 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
              <textarea
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                rows={emailMode === 'assign' ? 9 : 6}
                className="w-full rounded border bg-background p-2.5 font-sans text-[11px] leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={outlookWebHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <ExternalLink className="h-3 w-3" />
                  {vi ? 'Mở Outlook Web' : 'Open Outlook Web'}
                </a>
                <a
                  href={mailtoHref}
                  className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <Mail className="h-3 w-3" />
                  {vi ? 'Mở ứng dụng Mail' : 'Open Mail App'}
                </a>
              </div>
              <button
                type="button"
                onClick={copyEmailBody}
                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                {copiedEmail ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                {copiedEmail ? (vi ? 'Đã chép nội dung' : 'Copied body') : (vi ? 'Chép nội dung' : 'Copy body')}
              </button>
            </div>
          </div>

          {/* JIRA & Sync section */}
          <div className="space-y-2.5 rounded-md border bg-muted/20 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold uppercase tracking-wide text-muted-foreground">
                {vi ? 'Liên kết JIRA' : 'Linked JIRA ticket'}
              </div>
              {item.jiraKey && !editingJiraKey && (
                <button
                  type="button"
                  onClick={() => setEditingJiraKey(true)}
                  title={vi ? 'Đổi JIRA key khác' : 'Change linked JIRA key'}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="h-3 w-3" />
                  {vi ? 'Đổi key' : 'Change key'}
                </button>
              )}
            </div>
            {editingJiraKey ? (
              <LinkJiraForm
                appId={item.appId}
                rowId={item.rowId}
                initialKey={item.jiraKey ?? ''}
                vi={vi}
                onLinked={(res) => {
                  onJiraLinked(item, res)
                  setEditingJiraKey(false)
                }}
                onCancel={() => setEditingJiraKey(false)}
              />
            ) : item.jiraKey ? (
              <div className="flex flex-wrap items-center gap-2">
                {baseUrl ? (
                  <IssueKeyLink baseUrl={baseUrl} issueKey={item.jiraKey} />
                ) : (
                  <span className="font-mono font-semibold text-primary">{item.jiraKey}</span>
                )}
                {jiraInfo && (
                  <span className={cn('rounded border px-2 py-0.5 text-[11px] font-medium', statusColor(jiraInfo.status, jiraInfo.statusCategory))}>
                    {jiraInfo.status}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onOpenJiraDrawer(item.jiraKey!)
                  }}
                  className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
                >
                  <PanelRightOpen className="h-3.5 w-3.5" />
                  {vi ? 'Mở JIRA Drawer' : 'Open JIRA Drawer'}
                </button>
                {driftTarget && (
                  <button
                    type="button"
                    disabled={saving || syncBusy}
                    onClick={() => onChangeStatus(item, driftTarget)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
                  >
                    <ArrowRightLeft className="h-3 w-3" />
                    {vi
                      ? `Đồng bộ → ${FEEDBACK_STATUSES.find((s) => s.id === driftTarget)?.label.vi}`
                      : `Sync → ${FEEDBACK_STATUSES.find((s) => s.id === driftTarget)?.label.en}`}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingJiraKey(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {vi ? 'Gắn JIRA có sẵn' : 'Link existing JIRA'}
                </button>
                <button
                  type="button"
                  onClick={() => onCreateJira(item)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {vi ? 'Tạo JIRA mới' : 'Create new JIRA'}
                </button>
              </div>
            )}
          </div>

          {/* Attachments */}
          {item.attachments.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Paperclip className="h-3.5 w-3.5" />
                {vi ? `Tệp đính kèm (${item.attachments.length})` : `Attachments (${item.attachments.length})`}
              </h3>
              <ul className="space-y-1.5">
                {item.attachments.map((a) => (
                  <li key={a.id}>
                    <a
                      href={`/api/feedback/attachment?app=${encodeURIComponent(item.appId)}&id=${a.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate font-medium">{a.name}</span>
                      </span>
                      {a.sizeKb !== null && (
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {a.sizeKb >= 1024 ? `${(a.sizeKb / 1024).toFixed(1)} MB` : `${a.sizeKb} KB`}
                        </span>
                      )}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(drawer, document.body) : null
}
