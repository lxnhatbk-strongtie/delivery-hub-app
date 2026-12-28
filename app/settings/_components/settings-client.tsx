'use client'

import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, ExternalLink, Eye, EyeOff, FileUp, Globe, KeyRound, Mail, Plus, PlugZap, Save, Search, ShieldCheck, Sheet, Trash2, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layouts/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LoadingState } from '@/components/status-message'
import { useLanguage } from '@/components/language-provider'
import { fetchJson, Settings } from '@/lib/api-client'
import { buildEnvTemplate } from '@/lib/env-import'
import { EMAIL_RE, SHEET_ID_RE } from '@/lib/validation'
import { cn } from '@/lib/utils'
import { AppliedEnvPayload, EnvImportModal } from './env-import-modal'

type Profiles = Record<string, { title?: string; location?: string }>
const parseTeam = (v: string): { emails: string[]; profiles: Profiles } => {
  const emails: string[] = []
  const profiles: Profiles = {}
  for (const line of v.split(/\r?\n/)) {
    if (line.includes('|')) {
      const [e, title = '', location = ''] = line.split('|').map((x) => x.trim())
      const email = e.toLowerCase()
      if (!email) continue
      emails.push(email)
      if (title || location) profiles[email] = { ...(title ? { title } : {}), ...(location ? { location } : {}) }
    } else {
      line.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean).forEach((e) => emails.push(e))
    }
  }
  return { emails: Array.from(new Set(emails)), profiles }
}
const teamToText = (emails: string[], profiles: Profiles) =>
  emails.map((e) => { const p = profiles[e]; return p?.title || p?.location ? `${e} | ${p.title ?? ''}${p.location ? ` | ${p.location}` : ''}` : e }).join('\n')

type Result = { ok: boolean; text: string } | null
type Preview = { source: 'emails' | 'category'; matched: number; requested: number; projects: { key: string; name: string }[] }
type SettingsTab = 'jira' | 'smartsheet' | 'team'

function Badge({ tone, children }: { tone: 'ok' | 'warn' | 'muted'; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
      tone === 'ok' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
      tone === 'warn' && 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
      tone === 'muted' && 'bg-muted text-muted-foreground')}>
      {tone === 'ok' ? <CheckCircle2 className="h-3 w-3" /> : tone === 'warn' ? <AlertCircle className="h-3 w-3" /> : null}
      {children}
    </span>
  )
}

function Section({ id, icon, title, desc, badge, dirty, dirtyLabel, children, footer }: {
  id: string; icon: ReactNode; title: string; desc: string; badge: ReactNode; dirty: boolean; dirtyLabel: string; children: ReactNode; footer: ReactNode
}) {
  return (
    <section id={id} className={cn('scroll-mt-20 rounded-lg bg-card shadow-sm ring-1 transition-shadow', dirty ? 'ring-amber-500/50' : 'ring-transparent')}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-6 py-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">{icon}</div>
          <div>
            <h2 className="font-display text-base font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{desc}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && <Badge tone="warn">{dirtyLabel}</Badge>}
          {badge}
        </div>
      </header>
      <div className="space-y-5 px-6 py-5">{children}</div>
      <footer className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-6 py-3">{footer}</footer>
    </section>
  )
}

function TokenInput({ id, value, onChange, show, onToggle, placeholder, lang }: { id: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void; placeholder: string; lang: 'vi' | 'en' }) {
  return (
    <div className="relative">
      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-10 pr-10 font-mono" autoComplete="off" />
      <button type="button" onClick={onToggle} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        aria-label={show ? (lang === 'vi' ? 'Ẩn token' : 'Hide token') : (lang === 'vi' ? 'Hiện token' : 'Show token')}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

function ResultBox({ r }: { r: Result }) {
  if (!r) return null
  return (
    <div role="status" className={cn('flex items-start gap-2 rounded-md p-3 text-sm', r.ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-destructive/10 text-destructive')}>
      {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
      <span>{r.text}</span>
    </div>
  )
}

export function SettingsClient() {
  const { lang } = useLanguage()
  const vi = lang === 'vi'
  const [settings, setSettings] = useState<Settings | null>(null)

  const [email, setEmail] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [token, setToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [ssToken, setSsToken] = useState('')
  const [showSsToken, setShowSsToken] = useState(false)
  const [sheets, setSheets] = useState<{ sheetId: string; name: string }[]>([])
  const [teamText, setTeamText] = useState('')

  const [busy, setBusy] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<'jira' | 'smartsheet' | null>(null)
  const [jiraResult, setJiraResult] = useState<Result>(null)
  const [ssResult, setSsResult] = useState<Result>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [activeTab, setActiveTab] = useState<SettingsTab>('jira')
  const [importOpen, setImportOpen] = useState(false)

  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace(/^#/, '')
      if (hash === 'jira' || hash === 'smartsheet' || hash === 'team') {
        setActiveTab(hash)
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const selectTab = (tab: SettingsTab) => {
    setActiveTab(tab)
    window.history.replaceState(null, '', `#${tab}`)
  }

  const load = useCallback(async () => {
    try {
      const s = await fetchJson<Settings>('/api/settings')
      const hash = window.location.hash.replace(/^#/, '')
      if (hash === 'jira' || hash === 'smartsheet' || hash === 'team') {
        setActiveTab(hash)
      }
      setSettings(s)
      setEmail(s?.jiraEmail ?? '')
      setBaseUrl(s?.baseUrl ?? '')
      setSheets(s?.sheets ?? [])
      setTeamText(teamToText(s?.teamEmails ?? [], s?.teamProfiles ?? {}))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (vi ? 'Không tải được cài đặt' : 'Failed to load settings'))
    }
  }, [vi])

  useEffect(() => {
    let alive = true
    queueMicrotask(() => { if (alive) void load() })
    return () => { alive = false }
  }, [load])

  const parsedTeam = useMemo(() => parseTeam(teamText), [teamText])
  const emails = parsedTeam.emails
  const badEmails = useMemo(() => emails.filter((e) => !EMAIL_RE.test(e)), [emails])
  const sheetIdBad = (s: { sheetId: string }) => s.sheetId !== '' && !SHEET_ID_RE.test(s.sheetId)

  const jiraDirty = !!settings && (token.trim() !== '' || email !== settings.jiraEmail || baseUrl !== settings.baseUrl)
  const ssDirty = !!settings && (ssToken.trim() !== '' || JSON.stringify(sheets.filter((s) => s.sheetId)) !== JSON.stringify(settings.sheets ?? []))
  const teamDirty = !!settings && (JSON.stringify(emails) !== JSON.stringify(settings.teamEmails ?? []) || JSON.stringify(parsedTeam.profiles) !== JSON.stringify(settings.teamProfiles ?? {}))

  const put = async (key: string, body: Record<string, unknown>, okMsg: string, after?: () => void) => {
    setBusy(key)
    try {
      await fetchJson('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
      toast.success(okMsg)
      after?.()
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : (vi ? 'Lưu thất bại' : 'Failed to save'))
    } finally {
      setBusy(null)
    }
  }

  const saveJira = (e: React.FormEvent) => {
    e.preventDefault()
    if (!settings?.tokenLast4 && !token.trim() && settings?.source !== 'env') {
      toast.error(vi ? 'Vui lòng nhập JIRA API token' : 'Please enter a JIRA API token')
      return
    }
    put('jira', { jiraEmail: email, baseUrl, apiToken: token || undefined }, vi ? 'Đã lưu kết nối JIRA' : 'JIRA connection saved', () => { setToken(''); setJiraResult(null) })
  }
  const saveSmartsheet = (e: React.FormEvent) => {
    e.preventDefault()
    if (sheets.some(sheetIdBad)) { toast.error(vi ? 'Page ID chỉ gồm 6–20 chữ số' : 'Page ID must be 6–20 digits'); return }
    put('ss', { smartsheetToken: ssToken || undefined, sheets: sheets.filter((s) => s.sheetId) }, vi ? 'Đã lưu cài đặt Smartsheet' : 'Smartsheet settings saved', () => { setSsToken(''); setSsResult(null) })
  }
  const saveTeam = (e: React.FormEvent) => {
    e.preventDefault()
    if (badEmails.length) { toast.error(vi ? `Email không hợp lệ: ${badEmails.join(', ')}` : `Invalid email: ${badEmails.join(', ')}`); return }
    put('team', { teamEmails: emails, teamProfiles: parsedTeam.profiles }, vi ? 'Đã lưu danh sách team' : 'Team list saved')
  }

  const testJira = async () => {
    setBusy('test-jira')
    setJiraResult(null)
    try {
      const r = await fetchJson<{ displayName: string; emailAddress: string }>('/api/settings/test', { method: 'POST', body: JSON.stringify({ jiraEmail: email, baseUrl, apiToken: token || undefined }) })
      setJiraResult({ ok: true, text: vi ? `Kết nối thành công — xin chào ${r?.displayName ?? ''} (${r?.emailAddress ?? email}).` : `Connection successful — hello ${r?.displayName ?? ''} (${r?.emailAddress ?? email}).` })
    } catch (e) {
      setJiraResult({ ok: false, text: e instanceof Error ? e.message : (vi ? 'Kết nối thất bại' : 'Connection failed') })
    } finally { setBusy(null) }
  }
  const testSs = async () => {
    setBusy('test-ss')
    setSsResult(null)
    try {
      const r = await fetchJson<{ displayName: string; emailAddress: string }>('/api/settings/test-smartsheet', { method: 'POST', body: JSON.stringify({ apiToken: ssToken || undefined }) })
      setSsResult({ ok: true, text: vi ? `Kết nối thành công — ${r?.displayName || r?.emailAddress}.` : `Connection successful — ${r?.displayName || r?.emailAddress}.` })
    } catch (e) {
      setSsResult({ ok: false, text: e instanceof Error ? e.message : (vi ? 'Kết nối thất bại' : 'Connection failed') })
    } finally { setBusy(null) }
  }
  const previewTeam = async () => {
    if (badEmails.length) { toast.error(vi ? `Email không hợp lệ: ${badEmails.join(', ')}` : `Invalid email: ${badEmails.join(', ')}`); return }
    setBusy('preview')
    setPreview(null)
    try {
      setPreview(await fetchJson<Preview>('/api/settings/team-preview', { method: 'POST', body: JSON.stringify({ emails }) }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (vi ? 'Đã xảy ra lỗi' : 'Error'))
    } finally { setBusy(null) }
  }

  const remove = async (target: 'jira' | 'smartsheet') => {
    setBusy(`remove-${target}`)
    try {
      await fetchJson(`/api/settings?target=${target}`, { method: 'DELETE' })
      setConfirmRemove(null)
      toast.success(vi ? 'Đã xóa token' : 'Token removed')
      await load()
    } catch {
      toast.error(vi ? 'Không xóa được token' : 'Failed to remove token')
    } finally {
      setBusy(null)
    }
  }

  const exportTemplate = () => {
    const content = buildEnvTemplate({
      baseUrl: baseUrl || settings?.baseUrl,
      pinnedProjects: settings?.pinnedProjects ?? [],
      sheets: sheets.filter((s) => s.sheetId),
      teamEmails: emails,
      teamProfiles: parsedTeam.profiles,
    }, lang)
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'delivery-hub-template.env'
    a.click()
    URL.revokeObjectURL(a.href)
    toast.success(vi ? 'Đã tải file mẫu (không chứa API Token cá nhân).' : 'Template downloaded (no personal API tokens included).')
  }

  const applyEnvToForm = (p: AppliedEnvPayload) => {
    if (p.baseUrl) setBaseUrl(p.baseUrl)
    if (p.jiraEmail) setEmail(p.jiraEmail)
    if (p.apiToken) setToken(p.apiToken)
    if (p.smartsheetToken) setSsToken(p.smartsheetToken)
    if (p.sheets) setSheets(p.sheets)
    if (p.teamEmails) setTeamText(teamToText(p.teamEmails, p.teamProfiles ?? {}))
    if (p.pinnedProjects?.length) {
      toast.info(vi ? 'PINNED_PROJECTS chỉ áp dụng khi bấm "Lưu & Kiểm tra".' : 'PINNED_PROJECTS is only saved when clicking "Save & Test".')
    }
  }

  if (!settings) return <LoadingState label={vi ? 'Đang tải cài đặt...' : 'Loading settings...'} />

  const cloudMode = !!settings.cloudMode
  const ssSaved = settings.smartsheetSource === 'saved'
  const ssEnv = settings.smartsheetSource === 'env'
  const ssConfigured = ssSaved || ssEnv
  const dirtyLabel = vi ? 'Chưa lưu' : 'Unsaved'
  const nav: { id: SettingsTab; label: string; icon: ReactNode; dirty: boolean }[] = [
    { id: 'jira', label: 'JIRA', icon: <Globe className="h-4 w-4" />, dirty: jiraDirty },
    { id: 'smartsheet', label: 'Smartsheet', icon: <Sheet className="h-4 w-4" />, dirty: ssDirty },
    { id: 'team', label: vi ? 'Đội ngũ' : 'Team', icon: <Users className="h-4 w-4" />, dirty: teamDirty },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={vi ? 'Cài đặt' : 'Settings'}
        description={vi
          ? 'Kết nối JIRA, Smartsheet và khai báo đội ngũ Engineering Technology.'
          : 'Connect JIRA, Smartsheet, and configure the Engineering Technology team.'}
        actions={
          <>
            <Button type="button" variant="outline" size="sm" onClick={exportTemplate} title={vi ? 'Tải file .env mẫu không gồm token để chia sẻ cho đồng nghiệp' : 'Download a token-free .env template to share with teammates'}>
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {vi ? 'Xuất file mẫu' : 'Export Template'}
            </Button>
            {!cloudMode && (
              <Button type="button" size="sm" onClick={() => setImportOpen(true)}>
                <FileUp className="mr-1.5 h-3.5 w-3.5" />
                {vi ? 'Nhập từ .env' : 'Import .env'}
              </Button>
            )}
          </>
        }
      />

      {!settings.configured && !cloudMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <FileUp className="h-4 w-4 shrink-0 text-primary" />
            <span>
              {vi
                ? 'Thiết lập nhanh? Kéo thả hoặc dán file .env của bạn để tự động điền toàn bộ JIRA, Smartsheet & Đội ngũ.'
                : 'Quick setup? Drop or paste your .env file to populate JIRA, Smartsheet & Team settings at once.'}
            </span>
          </div>
          <Button type="button" size="sm" onClick={() => setImportOpen(true)}>
            {vi ? 'Nhập .env ngay' : 'Import .env now'}
          </Button>
        </div>
      )}

      <div
        role="tablist"
        aria-label={vi ? 'Mục cài đặt' : 'Settings sections'}
        className="no-print inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted/60 p-1"
      >
        {nav.map((n) => {
          const active = activeTab === n.id
          return (
            <button
              key={n.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`panel-${n.id}`}
              id={`tab-${n.id}`}
              onClick={() => selectTab(n.id)}
              className={cn(
                'flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-background/50 hover:text-foreground',
              )}
            >
              {n.icon}
              <span>{n.label}</span>
              {n.dirty && <span className="h-2 w-2 rounded-full bg-amber-500" aria-label={dirtyLabel} />}
            </button>
          )
        })}
      </div>

      {/* JIRA */}
      {activeTab === 'jira' && (
      <form id="panel-jira" role="tabpanel" aria-labelledby="tab-jira" onSubmit={saveJira}>
        <Section
          id="jira" icon={<Globe className="h-5 w-5" />} title={vi ? 'Kết nối JIRA' : 'JIRA connection'}
          desc={vi ? 'Dùng để đọc dữ liệu dự án và cập nhật issue từ Report.' : 'Used to read project data and update issues from Report.'}
          dirty={jiraDirty} dirtyLabel={dirtyLabel}
          badge={settings.configured ? <Badge tone="ok">{vi ? 'Đã kết nối' : 'Configured'}{settings.tokenLast4 ? ` ••••${settings.tokenLast4}` : ''}</Badge> : <Badge tone="warn">{vi ? 'Chưa có token' : 'No token'}</Badge>}
          footer={
            <>
              {!cloudMode && (
                <Button type="submit" loading={busy === 'jira'} disabled={!jiraDirty}><Save className="mr-2 h-4 w-4" />{vi ? 'Lưu' : 'Save'}</Button>
              )}
              <Button type="button" variant={cloudMode ? 'default' : 'outline'} onClick={testJira} loading={busy === 'test-jira'}><PlugZap className="mr-2 h-4 w-4" />{vi ? 'Kiểm tra kết nối' : 'Test connection'}</Button>
            </>
          }
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="baseUrl">JIRA URL</Label>
              <div className="relative">
                <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="baseUrl" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://your-domain.atlassian.net" className="pl-10" readOnly={cloudMode} disabled={cloudMode} required />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">{vi ? 'Email đăng nhập JIRA' : 'JIRA account email'}</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className="pl-10" readOnly={cloudMode} disabled={cloudMode} required />
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="token">API token {!cloudMode && settings.tokenLast4 && <span className="font-normal text-muted-foreground">{vi ? '(để trống nếu giữ token hiện tại)' : '(leave blank to keep current token)'}</span>}</Label>
            {cloudMode ? (
              <div className="flex items-start gap-2.5 rounded-md border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="font-medium text-foreground">
                    {vi ? 'Quản lý qua GCP Secret Manager (Chỉ đọc)' : 'Managed via GCP Secret Manager (Read-only)'}
                  </div>
                  <p className="mt-0.5">
                    {vi
                      ? 'Trên Cloud Run, JIRA_API_TOKEN được gắn chỉ đọc từ Secret Manager và không thể chỉnh sửa từ trình duyệt. Bạn vẫn có thể bấm "Kiểm tra kết nối".'
                      : 'On Cloud Run, JIRA_API_TOKEN is mounted read-only from Secret Manager and cannot be edited from the browser. You can still click "Test connection".'}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <TokenInput id="token" value={token} onChange={setToken} show={showToken} onToggle={() => setShowToken((v) => !v)} lang={lang}
                      placeholder={settings.tokenLast4 ? `••••••••${settings.tokenLast4}` : (vi ? 'Dán API token vào đây' : 'Paste your API token here')} />
                  </div>
                  {(settings.source === 'db' || settings.source === 'memory') && (
                    confirmRemove === 'jira' ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button type="button" variant="destructive" size="sm" loading={busy === 'remove-jira'} onClick={() => remove('jira')}>
                          {vi ? 'Xác nhận xóa?' : 'Confirm remove?'}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>
                          {vi ? 'Hủy' : 'Cancel'}
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" className="shrink-0 text-destructive hover:text-destructive" onClick={() => setConfirmRemove('jira')}>
                        <Trash2 className="mr-2 h-4 w-4" />{vi ? 'Xóa token' : 'Remove token'}
                      </Button>
                    )
                  )}
                </div>
                <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  {vi ? 'Tạo API token tại Atlassian' : 'Create an API token on Atlassian'} <ExternalLink className="h-3 w-3" />
                </a>
              </>
            )}
          </div>
          <ResultBox r={jiraResult} />
        </Section>
      </form>
      )}

      {/* Smartsheet */}
      {activeTab === 'smartsheet' && (
      <form id="panel-smartsheet" role="tabpanel" aria-labelledby="tab-smartsheet" onSubmit={saveSmartsheet}>
        <Section
          id="smartsheet" icon={<Sheet className="h-5 w-5" />} title="Smartsheet"
          desc={vi ? 'Dùng cho trang Phản hồi khách hàng.' : 'Used by the Customer Feedback page.'}
          dirty={ssDirty} dirtyLabel={dirtyLabel}
          badge={ssSaved
            ? <Badge tone="ok">{vi ? 'Token riêng' : 'Own token'} ••••{settings.smartsheetLast4}</Badge>
            : ssEnv
              ? <Badge tone="ok">{cloudMode ? 'Secret Manager' : (vi ? 'Từ .env.local' : 'From .env.local')}{settings.smartsheetLast4 ? ` ••••${settings.smartsheetLast4}` : ''}</Badge>
              : <Badge tone="warn">{vi ? 'Chưa có token' : 'No token'}</Badge>}
          footer={
            <>
              <Button type="submit" loading={busy === 'ss'} disabled={!ssDirty}><Save className="mr-2 h-4 w-4" />{vi ? 'Lưu' : 'Save'}</Button>
              <Button type="button" variant="outline" onClick={testSs} loading={busy === 'test-ss'}><PlugZap className="mr-2 h-4 w-4" />{vi ? 'Kiểm tra kết nối' : 'Test connection'}</Button>
            </>
          }
        >
          <div className="space-y-2">
            <Label htmlFor="ssToken">API token {!cloudMode && ssConfigured && <span className="font-normal text-muted-foreground">{vi ? '(để trống nếu giữ token hiện tại)' : '(leave blank to keep current token)'}</span>}</Label>
            {cloudMode ? (
              <div className="flex items-start gap-2.5 rounded-md border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="font-medium text-foreground">
                    {vi ? 'Quản lý qua GCP Secret Manager (Chỉ đọc)' : 'Managed via GCP Secret Manager (Read-only)'}
                  </div>
                  <p className="mt-0.5">
                    {vi
                      ? 'Trên Cloud Run, SMARTSHEET_TOKEN được gắn chỉ đọc từ Secret Manager và không thể chỉnh sửa từ trình duyệt.'
                      : 'On Cloud Run, SMARTSHEET_TOKEN is mounted read-only from Secret Manager and cannot be edited from the browser.'}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <TokenInput id="ssToken" value={ssToken} onChange={setSsToken} show={showSsToken} onToggle={() => setShowSsToken((v) => !v)} lang={lang}
                      placeholder={ssConfigured && settings.smartsheetLast4 ? `••••••••${settings.smartsheetLast4}` : (vi ? 'Dán Smartsheet API token vào đây' : 'Paste your Smartsheet API token here')} />
                  </div>
                  {ssSaved && (
                    confirmRemove === 'smartsheet' ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button type="button" variant="destructive" size="sm" loading={busy === 'remove-smartsheet'} onClick={() => remove('smartsheet')}>
                          {vi ? 'Xác nhận xóa?' : 'Confirm remove?'}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>
                          {vi ? 'Hủy' : 'Cancel'}
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" className="shrink-0 text-destructive hover:text-destructive" onClick={() => setConfirmRemove('smartsheet')}>
                        <Trash2 className="mr-2 h-4 w-4" />{vi ? 'Xóa token' : 'Remove token'}
                      </Button>
                    )
                  )}
                </div>
                <a href="https://help.smartsheet.com/articles/2482389-generate-API-key" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  {vi ? 'Tạo API token tại Smartsheet' : 'Create an API token on Smartsheet'} <ExternalLink className="h-3 w-3" />
                </a>
                {!ssConfigured && <p className="text-xs text-muted-foreground">{vi ? 'Chưa có token — nhập token tại đây hoặc cấu hình SMARTSHEET_TOKEN trong .env.local.' : 'No token yet — enter one here or configure SMARTSHEET_TOKEN in .env.local.'}</p>}
              </>
            )}
          </div>
          <ResultBox r={ssResult} />

          <div className="space-y-3 border-t pt-5">
            <div>
              <Label>{vi ? 'Danh sách Smartsheet Page ID' : 'Smartsheet Page IDs'}</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                {vi ? 'Danh sách sheet feedback (có thể khai báo mặc định qua SMARTSHEET_SHEETS trong .env.local) — sửa, xóa hoặc thêm sheet mới. Page ID là dãy số trong Properties của sheet trên Smartsheet. Tên hiển thị có thể để trống.' : 'Feedback sheets (defaults can be configured via SMARTSHEET_SHEETS in .env.local) — edit, remove or add new ones. The ID is the number in the sheet’s Properties on Smartsheet. Display name is optional.'}
              </p>
            </div>
            {sheets.length === 0 && <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">{vi ? 'Chưa có sheet nào.' : 'No sheets.'}</p>}
            {sheets.map((s, i) => (
              <div key={i} className="flex gap-2">
                <div className="w-56 shrink-0">
                  <Input value={s.sheetId} inputMode="numeric" aria-label="Page ID" aria-invalid={sheetIdBad(s)}
                    onChange={(e) => setSheets((cur) => cur.map((x, j) => (j === i ? { ...x, sheetId: e.target.value.replace(/\D/g, '') } : x)))}
                    placeholder="Page ID" className={cn('font-mono', sheetIdBad(s) && 'border-destructive')} />
                  {sheetIdBad(s) && <p className="mt-1 text-xs text-destructive">{vi ? 'Cần 6–20 chữ số' : 'Needs 6–20 digits'}</p>}
                </div>
                <Input value={s.name} aria-label={vi ? 'Tên hiển thị' : 'Display name'} onChange={(e) => setSheets((cur) => cur.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder={vi ? 'Tên hiển thị (tuỳ chọn)' : 'Display name (optional)'} />
                <Button type="button" variant="ghost" size="icon" aria-label={vi ? 'Xóa dòng' : 'Remove row'} onClick={() => setSheets((cur) => cur.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setSheets((cur) => [...cur, { sheetId: '', name: '' }])}><Plus className="mr-1.5 h-4 w-4" />{vi ? 'Thêm sheet' : 'Add sheet'}</Button>
          </div>
        </Section>
      </form>
      )}

      {/* Team */}
      {activeTab === 'team' && (
      <form id="panel-team" role="tabpanel" aria-labelledby="tab-team" onSubmit={saveTeam}>
        <Section
          id="team" icon={<Users className="h-5 w-5" />} title={vi ? 'Đội ngũ Engineering Technology' : 'Engineering Technology team'}
          desc={vi ? 'Xác định dự án của team cho mục Release sắp tới ở trang Tổng quan.' : 'Defines the team’s projects for Upcoming releases on the Overview page.'}
          dirty={teamDirty} dirtyLabel={dirtyLabel}
          badge={(settings.teamEmails?.length ?? 0) > 0 ? <Badge tone="ok">{settings.teamEmails?.length} {vi ? 'thành viên' : 'members'}</Badge> : <Badge tone="muted">{vi ? 'Category Engineering' : 'Engineering category'}</Badge>}
          footer={
            <>
              <Button type="submit" loading={busy === 'team'} disabled={!teamDirty || badEmails.length > 0}><Save className="mr-2 h-4 w-4" />{vi ? 'Lưu' : 'Save'}</Button>
              <Button type="button" variant="outline" onClick={previewTeam} loading={busy === 'preview'}><Search className="mr-2 h-4 w-4" />{vi ? 'Xem trước dự án' : 'Preview projects'}</Button>
            </>
          }
        >
          <div className="space-y-2">
            <Label htmlFor="teamEmails">{vi ? 'Email thành viên' : 'Member emails'}</Label>
            <textarea id="teamEmails" value={teamText} onChange={(e) => { setTeamText(e.target.value); setPreview(null) }} rows={6} spellCheck={false}
              aria-invalid={badEmails.length > 0}
              placeholder={'name1@company.com | Senior Engineer | HCMC\nname2@company.com'}
              className={cn('w-full rounded-md border bg-background px-3 py-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring', badEmails.length > 0 && 'border-destructive')} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">{vi ? 'Mỗi dòng một thành viên: email | chức danh | vị trí (chức danh và vị trí không bắt buộc). Thứ tự dòng = thứ tự thẻ trong tab Team.' : 'One member per line: email | title | location (title and location optional). Line order = card order in the Team tab.'}</span>
              <span className={cn('font-mono', badEmails.length ? 'text-destructive' : 'text-muted-foreground')}>
                {emails.length} email{badEmails.length > 0 && ` · ${badEmails.length} ${vi ? 'không hợp lệ' : 'invalid'}`}
              </span>
            </div>
            {badEmails.length > 0 && <p className="text-xs text-destructive">{vi ? 'Không hợp lệ: ' : 'Invalid: '}{badEmails.join(', ')}</p>}
          </div>
          <p className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
            {vi ? 'Dự án của team = dự án có thành viên làm project lead, hoặc có issue giao cho thành viên trong 180 ngày gần nhất. Để trống thì dùng category "Engineering" của JIRA.' : 'Team projects = projects led by a member, or with issues assigned to a member in the last 180 days. Leave empty to use the JIRA "Engineering" category.'}
          </p>
          {preview && (
            <div className="space-y-2 rounded-md border p-3 text-sm">
              <p className="font-medium">
                {preview.source === 'emails'
                  ? (vi ? `Khớp ${preview.matched}/${preview.requested} thành viên → ${preview.projects.length} dự án` : `Matched ${preview.matched}/${preview.requested} members → ${preview.projects.length} projects`)
                  : (vi ? `Không có email nào khớp trong JIRA → dùng category Engineering (${preview.projects.length} dự án)` : `No email matched in JIRA → using Engineering category (${preview.projects.length} projects)`)}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {preview.projects.map((p) => <span key={p.key} title={p.name} className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">{p.key}</span>)}
              </div>
            </div>
          )}
        </Section>
      </form>
      )}

      <div className="flex items-center gap-2.5 rounded-lg border bg-card/70 px-4 py-3 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
        <span>
          {vi
            ? 'Token mã hóa AES-256-GCM trong .local-settings.json (khóa tách riêng ở thư mục dữ liệu người dùng), không gửi về trình duyệt và chỉ chạy trên 127.0.0.1.'
            : 'Tokens are AES-256-GCM encrypted in .local-settings.json (key stored separately in user app data), never sent to the browser, and bound strictly to 127.0.0.1.'}
        </span>
      </div>
      <EnvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        lang={lang}
        currentSettings={settings}
        onFillForm={applyEnvToForm}
        onSaved={load}
      />
    </div>
  )
}
