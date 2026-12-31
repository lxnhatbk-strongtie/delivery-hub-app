'use client'

import { useState } from 'react'
import { Check, Link2, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, fetchJson } from '@/lib/api-client'
import type { Stage } from '@/lib/stages'
import { ISSUE_KEY_RE } from '@/lib/validation'

export type LinkedJiraResult = {
  key: string
  jiraStatus: {
    status: string
    statusCategory: string
    stage: Stage
    summary: string
  }
}

const KEY_IN_TEXT_RE = /([A-Z][A-Z0-9_]{0,30}-\d+)/i

/** Accepts either a bare key like "fda-123" or a full JIRA URL like "https://.../browse/FDA-123". */
export function extractJiraKey(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return ''
  if (ISSUE_KEY_RE.test(trimmed)) return trimmed.toUpperCase()
  const browseMatch = /\/browse\/([A-Z][A-Z0-9_]{0,30}-\d+)/i.exec(trimmed)
  if (browseMatch?.[1]) return browseMatch[1].toUpperCase()
  const selectedMatch = /[?&]selectedIssue=([A-Z][A-Z0-9_]{0,30}-\d+)/i.exec(trimmed)
  if (selectedMatch?.[1]) return selectedMatch[1].toUpperCase()
  const fallback = KEY_IN_TEXT_RE.exec(trimmed)
  return fallback?.[1] ? fallback[1].toUpperCase() : trimmed.toUpperCase()
}

export function LinkJiraForm({
  appId,
  rowId,
  initialKey = '',
  vi,
  autoFocus = true,
  onLinked,
  onCancel,
}: {
  appId: string
  rowId: number
  initialKey?: string
  vi: boolean
  autoFocus?: boolean
  onLinked: (result: LinkedJiraResult) => void
  onCancel?: () => void
}) {
  const [value, setValue] = useState(initialKey)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    const key = extractJiraKey(value)
    if (!ISSUE_KEY_RE.test(key)) {
      setError(vi ? 'Nhập JIRA key hợp lệ (vd: FDA-123) hoặc dán link JIRA.' : 'Enter a valid JIRA key (e.g. FDA-123) or paste a JIRA URL.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetchJson<LinkedJiraResult & { ok: true }>('/api/feedback/link-jira', {
        method: 'POST',
        body: JSON.stringify({ appId, rowId, jiraKey: key }),
      })
      toast.success(
        vi
          ? `Đã gắn ${res.key} vào Smartsheet.`
          : `Linked ${res.key} to Smartsheet.`,
      )
      onLinked({ key: res.key, jiraStatus: res.jiraStatus })
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (vi ? 'Không thể gắn JIRA key.' : 'Failed to link JIRA key.')
      setError(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={value}
            autoFocus={autoFocus}
            disabled={saving}
            onChange={(e) => {
              setValue(e.target.value)
              if (error) setError(null)
            }}
            placeholder={vi ? 'FDA-123 hoặc dán link JIRA' : 'FDA-123 or paste JIRA URL'}
            aria-label={vi ? 'Nhập JIRA key có sẵn' : 'Enter existing JIRA key'}
            className="h-7 w-full rounded border bg-background pl-6 pr-2 font-mono text-[11px] text-foreground placeholder:font-sans focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={saving || !value.trim()}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
          {vi ? 'Gắn' : 'Link'}
        </button>
        {onCancel && (
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            title={vi ? 'Hủy' : 'Cancel'}
            aria-label={vi ? 'Hủy' : 'Cancel'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </form>
  )
}
