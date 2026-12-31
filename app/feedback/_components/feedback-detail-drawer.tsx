'use client'

import { useEffect, useState } from 'react'
import {
  ArrowRightLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  PanelRightOpen,
  Paperclip,
  Plus,
  Tag,
  User,
  X,
} from 'lucide-react'
import { IssueKeyLink } from '@/components/issue-key-link'
import type { Lang } from '@/components/language-provider'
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

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i

function parseSubmitter(raw: string): { name: string; email: string } {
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

function buildReplyEmail(item: FeedbackDrawerItem, replyCc?: string) {
  const { name, email } = parseSubmitter(item.submittedBy)
  const ccList = (replyCc ?? '')
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter((s) => EMAIL_RE.test(s) && s.toLowerCase() !== email.toLowerCase())
  const cc = ccList.join(',')

  const firstLine = (item.title || '').split(/\r?\n/)[0]?.trim() ?? ''
  const shortTitle = firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine
  const subject = shortTitle
    ? `Re: [${item.app} Feedback ${item.id}] ${shortTitle}`
    : `Re: [${item.app} Feedback ${item.id}]`

  const greetingName = name || '[Name]'
  const body = [
    `Hi ${greetingName},`,
    'Thank you for using our application and sharing your feedback. We appreciate your input.',
    '[...]',
    '',
    'Best regards,',
  ].join('\n')

  const queryParts: string[] = []
  if (cc) queryParts.push(`cc=${encodeURIComponent(cc)}`)
  queryParts.push(`subject=${encodeURIComponent(subject)}`)
  queryParts.push(`body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`)
  const mailtoHref = `mailto:${encodeURIComponent(email)}?${queryParts.join('&')}`

  return { to: email, cc: ccList, subject, body, mailtoHref }
}

export function FeedbackDetailDrawer({
  item,
  items,
  baseUrl,
  replyCc,
  jiraInfo,
  driftTarget,
  saving,
  syncBusy,
  lang,
  onClose,
  onSelectItem,
  onChangeStatus,
  onCreateJira,
  onOpenJiraDrawer,
}: {
  item: FeedbackDrawerItem | null
  items: FeedbackDrawerItem[]
  baseUrl: string
  replyCc?: string
  jiraInfo?: FeedbackDrawerJiraInfo
  driftTarget: FeedbackStatus | null
  saving: boolean
  syncBusy: boolean
  lang: Lang
  onClose: () => void
  onSelectItem: (next: FeedbackDrawerItem) => void
  onChangeStatus: (item: FeedbackDrawerItem, next: FeedbackStatus) => void
  onCreateJira: (item: FeedbackDrawerItem) => void
  onOpenJiraDrawer: (jiraKey: string) => void
}) {
  const vi = lang === 'vi'
  const [copied, setCopied] = useState(false)
  const [copiedReply, setCopiedReply] = useState(false)

  useEffect(() => {
    if (!item) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, onClose])

  if (!item) return null

  const currentIdx = items.findIndex((x) => x.appId === item.appId && x.rowId === item.rowId)
  const prevItem = currentIdx > 0 ? items[currentIdx - 1] : null
  const nextItem = currentIdx >= 0 && currentIdx < items.length - 1 ? items[currentIdx + 1] : null
  const safeLink = safeHttpUrl(item.link)
  const reply = buildReplyEmail(item, replyCc)

  const copyReplyTemplate = () => {
    try {
      void navigator.clipboard.writeText(reply.body)
      setCopiedReply(true)
      setTimeout(() => setCopiedReply(false), 1500)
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

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px] dark:bg-black/60"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-2xl flex-col border-l bg-card shadow-2xl dark:bg-popover"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={item.id}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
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
            <a
              href={reply.mailtoHref}
              title={
                reply.to
                  ? vi
                    ? `Trả lời email tới ${reply.to}${reply.cc.length ? ` (CC: ${reply.cc.join(', ')})` : ''}`
                    : `Reply via email to ${reply.to}${reply.cc.length ? ` (CC: ${reply.cc.join(', ')})` : ''}`
                  : vi
                    ? 'Mở email mẫu (chưa có email người gửi)'
                    : 'Open email draft (no submitter email found)'
              }
              className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
            >
              <Mail className="h-3 w-3" />
              {vi ? 'Trả lời' : 'Reply'}
            </a>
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
          <div className="flex items-center gap-1.5">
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
              onClick={onClose}
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={vi ? 'Đóng' : 'Close'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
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

          {/* Reply via Email */}
          <div className="space-y-2.5 rounded-md border bg-muted/20 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-muted-foreground">
                <Mail className="h-3.5 w-3.5" />
                {vi ? 'Phản hồi qua Email' : 'Reply via Email'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={copyReplyTemplate}
                  className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {copiedReply ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  {copiedReply ? (vi ? 'Đã chép' : 'Copied') : (vi ? 'Chép mẫu' : 'Copy template')}
                </button>
                <a
                  href={reply.mailtoHref}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <Mail className="h-3 w-3" />
                  {vi ? 'Mở Email' : 'Open Email'}
                </a>
              </div>
            </div>
            <div className="space-y-1 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-muted-foreground">To:</span>
                {reply.to ? (
                  <span className="rounded bg-background px-1.5 py-0.5 font-mono text-foreground">{reply.to}</span>
                ) : (
                  <span className="italic text-amber-600 dark:text-amber-400">
                    {vi ? 'Không tìm thấy email trong cột Người gửi (bạn tự điền trong ứng dụng Email)' : 'No email found in Submitter (fill manually in your Email app)'}
                  </span>
                )}
              </div>
              {reply.cc.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-muted-foreground">CC:</span>
                  {reply.cc.map((addr) => (
                    <span key={addr} className="rounded bg-background px-1.5 py-0.5 font-mono text-foreground">
                      {addr}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <pre className="whitespace-pre-wrap break-words rounded border bg-background/80 p-2.5 font-sans text-[11px] leading-relaxed text-muted-foreground">
              {reply.body}
            </pre>
          </div>

          {/* JIRA & Sync section */}
          <div className="space-y-2 rounded-md border bg-muted/20 p-3 text-xs">
            <div className="font-semibold uppercase tracking-wide text-muted-foreground">
              {vi ? 'Liên kết JIRA' : 'Linked JIRA ticket'}
            </div>
            {item.jiraKey ? (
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
                    disabled={saving}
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
              <button
                type="button"
                onClick={() => onCreateJira(item)}
                className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
              >
                <Plus className="h-3.5 w-3.5" />
                {vi ? 'Tạo JIRA từ feedback này' : 'Create JIRA from this feedback'}
              </button>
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
}
