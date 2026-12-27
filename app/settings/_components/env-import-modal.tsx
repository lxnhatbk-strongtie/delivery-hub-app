'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, ClipboardPaste, FileUp, Loader2, PlugZap, ShieldCheck, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Lang } from '@/components/language-provider'
import { fetchJson, Settings } from '@/lib/api-client'
import { EnvFieldKey, ParsedEnvField, parseEnvContent } from '@/lib/env-import'
import { cn } from '@/lib/utils'

const FIELD_LABELS: Record<EnvFieldKey, { vi: string; en: string }> = {
  JIRA_BASE_URL: { vi: 'JIRA URL', en: 'JIRA URL' },
  JIRA_EMAIL: { vi: 'Email JIRA', en: 'JIRA Email' },
  JIRA_API_TOKEN: { vi: 'JIRA API Token', en: 'JIRA API Token' },
  PINNED_PROJECTS: { vi: 'Dự án ghim sẵn', en: 'Pinned Projects' },
  SMARTSHEET_TOKEN: { vi: 'Smartsheet Token', en: 'Smartsheet Token' },
  SMARTSHEET_SHEETS: { vi: 'Danh sách Smartsheet', en: 'Smartsheet Sheets' },
  TEAM_MEMBERS: { vi: 'Danh sách thành viên', en: 'Team Members' },
}

export type AppliedEnvPayload = {
  baseUrl?: string
  jiraEmail?: string
  apiToken?: string
  pinnedProjects?: string[]
  smartsheetToken?: string
  sheets?: { sheetId: string; name: string }[]
  teamEmails?: string[]
  teamProfiles?: Record<string, { title?: string; location?: string }>
}

export function EnvImportModal({
  open,
  onClose,
  lang,
  currentSettings,
  onFillForm,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  lang: Lang
  currentSettings: Settings
  onFillForm: (payload: AppliedEnvPayload) => void
  onSaved: () => Promise<void>
}) {
  const vi = lang === 'vi'
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file')
  const [rawText, setRawText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [deselected, setDeselected] = useState<Set<EnvFieldKey>>(new Set())
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const parsed = useMemo(() => parseEnvContent(rawText, lang), [rawText, lang])

  const resetAndClose = () => {
    setRawText('')
    setFileName(null)
    setDeselected(new Set())
    if (fileRef.current) fileRef.current.value = ''
    onClose()
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, saving, onClose])

  if (!open) return null

  const readFile = (file: File) => {
    if (file.size > 512 * 1024) {
      toast.error(vi ? 'File quá lớn (tối đa 512KB).' : 'File is too large (max 512KB).')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setRawText(String(reader.result ?? ''))
      setFileName(file.name)
      setDeselected(new Set())
      if (fileRef.current) fileRef.current.value = ''
    }
    reader.onerror = () => toast.error(vi ? 'Không đọc được file.' : 'Failed to read file.')
    reader.readAsText(file, 'utf-8')
  }

  const isSelected = (f: ParsedEnvField) => !f.error && !deselected.has(f.key)

  const toggleField = (key: EnvFieldKey) => {
    setDeselected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const hasExistingValue = (key: EnvFieldKey): boolean => {
    switch (key) {
      case 'JIRA_BASE_URL': return !!currentSettings.baseUrl
      case 'JIRA_EMAIL': return !!currentSettings.jiraEmail
      case 'JIRA_API_TOKEN': return !!currentSettings.tokenLast4 || currentSettings.configured
      case 'PINNED_PROJECTS': return (currentSettings.pinnedProjects?.length ?? 0) > 0
      case 'SMARTSHEET_TOKEN': return currentSettings.smartsheetSource !== 'none'
      case 'SMARTSHEET_SHEETS': return (currentSettings.sheets?.length ?? 0) > 0
      case 'TEAM_MEMBERS': return (currentSettings.teamEmails?.length ?? 0) > 0
    }
  }

  const buildSelectedPayload = (): AppliedEnvPayload => {
    const out: AppliedEnvPayload = {}
    for (const f of parsed.fields) {
      if (!isSelected(f)) continue
      if (f.parsed.baseUrl) out.baseUrl = f.parsed.baseUrl
      if (f.parsed.jiraEmail) out.jiraEmail = f.parsed.jiraEmail
      if (f.parsed.apiToken) out.apiToken = f.parsed.apiToken
      if (f.parsed.pinnedProjects) out.pinnedProjects = f.parsed.pinnedProjects
      if (f.parsed.smartsheetToken) out.smartsheetToken = f.parsed.smartsheetToken
      if (f.parsed.sheets) out.sheets = f.parsed.sheets
      if (f.parsed.team) {
        out.teamEmails = f.parsed.team.emails
        out.teamProfiles = f.parsed.team.profiles
      }
    }
    return out
  }

  const selectedCount = parsed.fields.filter(isSelected).length

  const handleFillOnly = () => {
    const payload = buildSelectedPayload()
    onFillForm(payload)
    toast.success(vi ? `Đã điền ${selectedCount} mục vào form. Hãy kiểm tra và bấm Lưu.` : `Filled ${selectedCount} fields into the form. Review and click Save.`)
    resetAndClose()
  }

  const handleSaveAndTest = async () => {
    const payload = buildSelectedPayload()
    if (selectedCount === 0) return
    setSaving(true)
    try {
      await fetchJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      })

      const checks: string[] = []
      const warnings: string[] = []

      if (payload.baseUrl || payload.jiraEmail || payload.apiToken) {
        try {
          const r = await fetchJson<{ displayName?: string }>('/api/settings/test', {
            method: 'POST',
            body: JSON.stringify({
              baseUrl: payload.baseUrl || currentSettings.baseUrl,
              jiraEmail: payload.jiraEmail || currentSettings.jiraEmail,
              apiToken: payload.apiToken,
            }),
          })
          checks.push(`JIRA OK (${r?.displayName ?? (vi ? 'đã kết nối' : 'connected')})`)
        } catch (e) {
          warnings.push(`JIRA: ${e instanceof Error ? e.message : (vi ? 'thất bại' : 'failed')}`)
        }
      }

      if (payload.smartsheetToken) {
        try {
          const r = await fetchJson<{ displayName?: string; emailAddress?: string }>('/api/settings/test-smartsheet', {
            method: 'POST',
            body: JSON.stringify({ apiToken: payload.smartsheetToken }),
          })
          checks.push(`Smartsheet OK (${r?.displayName || r?.emailAddress || (vi ? 'đã kết nối' : 'connected')})`)
        } catch (e) {
          warnings.push(`Smartsheet: ${e instanceof Error ? e.message : (vi ? 'thất bại' : 'failed')}`)
        }
      }

      await onSaved()
      if (warnings.length > 0) {
        toast.warning(vi ? `Đã lưu ${selectedCount} mục, nhưng kiểm tra có lỗi: ${warnings.join(' · ')}` : `Saved ${selectedCount} fields, with test warnings: ${warnings.join(' · ')}`)
      } else {
        const suffix = checks.length ? ` — ${checks.join(' · ')}` : ''
        toast.success(vi ? `Đã lưu ${selectedCount} mục từ .env${suffix}` : `Saved ${selectedCount} fields from .env${suffix}`)
      }
      resetAndClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (vi ? 'Lưu thất bại' : 'Failed to save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={resetAndClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-xl border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={vi ? 'Nhập cài đặt từ file .env' : 'Import settings from .env'}
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <FileUp className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold">{vi ? 'Nhập cấu hình từ file .env' : 'Import settings from .env'}</h3>
              <p className="text-xs text-muted-foreground">
                {vi ? 'Đọc trực tiếp trên trình duyệt — chỉ lấy 7 biến hợp lệ của Delivery Hub.' : 'Parsed locally in your browser — only the 7 whitelisted Delivery Hub keys are read.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={resetAndClose} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={vi ? 'Đóng' : 'Close'}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          <div role="tablist" aria-label={vi ? 'Phương thức nhập' : 'Import method'} className="inline-flex rounded-lg bg-muted/70 p-1 text-xs">
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === 'file'}
              onClick={() => setInputMode('file')}
              className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors', inputMode === 'file' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              <Upload className="h-3.5 w-3.5" />
              {vi ? 'Chọn / Kéo thả file' : 'Upload / Drop file'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === 'paste'}
              onClick={() => setInputMode('paste')}
              className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors', inputMode === 'paste' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              {vi ? 'Dán nội dung (.env)' : 'Paste .env text'}
            </button>
          </div>

          {inputMode === 'file' ? (
            <div
              role="button"
              tabIndex={0}
              aria-label={vi ? 'Chọn hoặc kéo thả file .env' : 'Select or drop .env file'}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  fileRef.current?.click()
                }
              }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(false)
                const file = e.dataTransfer.files?.[0]
                if (file) readFile(file)
              }}
              onClick={() => fileRef.current?.click()}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                dragging ? 'border-primary bg-primary/10' : 'border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/40',
              )}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".env,.env.local,.txt,text/plain"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) readFile(file)
                }}
              />
              <Upload className="h-6 w-6 text-primary" />
              <div className="text-sm font-medium">
                {fileName
                  ? (vi ? `Đã chọn: ${fileName} (bấm để chọn file khác)` : `Selected: ${fileName} (click to replace)`)
                  : (vi ? 'Kéo thả file .env / .env.local vào đây hoặc bấm để chọn' : 'Drag & drop .env / .env.local here, or click to browse')}
              </div>
              <div className="text-xs text-muted-foreground">
                {vi ? 'Hỗ trợ .env, .env.local, .txt · Không upload file thô lên server' : 'Supports .env, .env.local, .txt · Raw file is never uploaded'}
              </div>
            </div>
          ) : (
            <textarea
              value={rawText}
              onChange={(e) => { setRawText(e.target.value); setFileName(null); setDeselected(new Set()) }}
              rows={5}
              spellCheck={false}
              placeholder={'JIRA_BASE_URL=https://company.atlassian.net\nJIRA_EMAIL=you@company.com\nJIRA_API_TOKEN=...\nPINNED_PROJECTS=PROJ1,PROJ2'}
              className="w-full rounded-md border bg-background p-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          )}

          {rawText.trim() !== '' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {vi ? `Xem trước (${parsed.fields.length} mục tìm thấy)` : `Preview (${parsed.fields.length} fields detected)`}
                </span>
                {parsed.ignoredCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground">
                    <ShieldCheck className="h-3 w-3 text-emerald-600" />
                    {vi ? `Đã bỏ qua ${parsed.ignoredCount} biến ngoài danh mục` : `Ignored ${parsed.ignoredCount} unrelated variables`}
                  </span>
                )}
              </div>

              {parsed.fields.length === 0 ? (
                <p className="rounded-md border bg-muted/30 p-4 text-center text-xs text-muted-foreground">
                  {vi ? 'Không tìm thấy biến hợp lệ nào (JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, PINNED_PROJECTS, SMARTSHEET_TOKEN, SMARTSHEET_SHEETS, TEAM_MEMBERS).' : 'No recognized Delivery Hub variables found.'}
                </p>
              ) : (
                <div className="divide-y rounded-lg border">
                  {parsed.fields.map((f) => {
                    const checked = isSelected(f)
                    const overwrite = hasExistingValue(f.key)
                    return (
                      <label
                        key={f.key}
                        className={cn(
                          'flex items-start gap-3 px-3.5 py-2.5 text-xs',
                          f.error ? 'bg-destructive/5' : 'cursor-pointer hover:bg-muted/30',
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={!!f.error}
                          onCheckedChange={() => toggleField(f.key)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{FIELD_LABELS[f.key][lang]}</span>
                            <span className="font-mono text-[10px] text-muted-foreground">{f.key}</span>
                            {f.error ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                                <AlertCircle className="h-2.5 w-2.5" />{vi ? 'Lỗi định dạng' : 'Invalid'}
                              </span>
                            ) : overwrite ? (
                              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                {vi ? 'Ghi đè' : 'Overwrite'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5" />{vi ? 'Mới' : 'New'}
                              </span>
                            )}
                          </div>
                          <div className={cn('mt-0.5 truncate', f.sensitive ? 'font-mono text-muted-foreground' : 'text-foreground/85')} title={f.sensitive ? undefined : f.displayValue}>
                            {f.displayValue}
                          </div>
                          {f.error && <div className="mt-0.5 text-[11px] text-destructive">{f.error}</div>}
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-2 rounded-md bg-muted/40 p-2.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>
              {vi
                ? 'Bảo mật: Nội dung file được lọc trên trình duyệt, token được mã hóa AES-256-GCM khi lưu cục bộ. Không chia sẻ file có chứa API Token cá nhân cho người khác — hãy dùng nút "Xuất file mẫu".'
                : 'Security: Parsed locally in your browser; tokens are AES-256-GCM encrypted on save. Never share files containing personal API tokens — use "Export Template" instead.'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-5 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={resetAndClose} disabled={saving}>
            {vi ? 'Hủy' : 'Cancel'}
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleFillOnly} disabled={saving || selectedCount === 0}>
              {vi ? 'Chỉ điền vào form' : 'Fill form only'}
            </Button>
            <Button type="button" size="sm" onClick={handleSaveAndTest} disabled={saving || selectedCount === 0}>
              {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <PlugZap className="mr-1.5 h-3.5 w-3.5" />}
              {vi ? `Lưu & Kiểm tra (${selectedCount})` : `Save & Test (${selectedCount})`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
