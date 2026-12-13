import { FeedbackApp as AppDef, FeedbackStatus, classifyFeedback, makeFeedbackApp } from '@/lib/feedback-apps'
import { decrypt, getOwnerKey } from '@/lib/jira'
import { envDefaultSettings, envSmartsheetToken, readSettings } from '@/lib/settings-store'

export type FeedbackAttachment = { id: number; name: string; sizeKb: number | null; mime: string }

export type FeedbackItem = {
  id: string
  appId: string
  app: string
  title: string
  status: string
  stage: FeedbackStatus
  rowId: number
  attachments: FeedbackAttachment[]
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

export type FeedbackApp = { id: string; name: string; code: string; sheetId: number; url: string; total: number; error?: string }

type Cell = { columnId: number; value?: unknown; displayValue?: string }
type SheetResponse = { name: string; permalink?: string; columns: { id: number; title: string }[]; rows: { id: number; cells: Cell[] }[] }

const FIELDS: Record<string, RegExp> = {
  id: /^issue id$/i,
  title: /^(issue description|summary|description)$/i,
  status: /^(status|stage)$/i,
  submittedBy: /^submitted by$/i,
  assignedTo: /^(assigned to|assignee)$/i,
  date: /^date submitted$/i,
  jiraKey: /^issue key$/i,
  version: /^(application version|affected versions?)$/i,
  type: /^issue type/i,
  priority: /^(assigned priority|priority)$/i,
  country: /^country$/i,
  notes: /^(notes|comment)$/i,
}

const CACHE_MS = 5 * 60 * 1000
const cache = new Map<number, { at: number; sheet: SheetResponse }>()

export class SmartsheetError extends Error {
  code: string
  status: number
  constructor(message: string, code = 'SMARTSHEET', status = 500) {
    super(message)
    this.code = code
    this.status = status
  }
}

const ssState = globalThis as typeof globalThis & { ssToken?: string; ssSheets?: { sheetId: string; name: string }[] | null }

/** Refreshes the Smartsheet token and sheet list from saved settings, falling back to .env.local defaults. */
async function syncSettings(): Promise<void> {
  const row = await readSettings(await getOwnerKey()).catch(() => null)
  const saved = decrypt(row?.smartsheetTokenEncrypted)
  const next = saved || envSmartsheetToken() || ''
  if (next !== ssState.ssToken) { cache.clear(); attCache.clear() }
  ssState.ssToken = next
  ssState.ssSheets = row?.sheets ?? null
}

function currentToken(): string | undefined { return ssState.ssToken || undefined }

async function getApps(): Promise<(AppDef & { custom?: boolean })[]> {
  await syncSettings()
  const envApps = envDefaultSettings().sheetApps
  if (!ssState.ssSheets) return envApps
  const byId = new Map(envApps.map((a) => [String(a.sheetId), a]))
  return ssState.ssSheets.map((e) => {
    const known = byId.get(e.sheetId)
    if (known) return { ...known, name: e.name || known.name }
    return {
      ...makeFeedbackApp({ sheetId: e.sheetId, name: e.name }),
      custom: !e.name,
    }
  })
}

async function loadSheet(sheetId: number, force: boolean): Promise<SheetResponse> {
  const token = currentToken()
  if (!token) throw new SmartsheetNotConfigured()
  const hit = cache.get(sheetId)
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.sheet
  const res = await fetch(`https://api.smartsheet.com/2.0/sheets/${sheetId}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  if (!res.ok) {
    const code = res.status === 401 ? 'SMARTSHEET_AUTH' : 'SMARTSHEET'
    throw new SmartsheetError(res.status === 401 ? 'Smartsheet token không hợp lệ hoặc đã bị thu hồi.' : `Smartsheet trả về lỗi ${res.status}.`, code, res.status)
  }
  const sheet = (await res.json()) as SheetResponse
  cache.set(sheetId, { at: Date.now(), sheet })
  return sheet
}

type AttachmentRow = { id: number; name: string; sizeInKb?: number; mimeType?: string; parentType: string; parentId: number }
const attCache = new Map<number, { at: number; byRow: Map<number, FeedbackAttachment[]> }>()

function authHeaders(): Record<string, string> {
  const token = currentToken()
  if (!token) throw new SmartsheetNotConfigured()
  return { Authorization: `Bearer ${token}` }
}

async function loadAttachments(sheetId: number, force: boolean): Promise<Map<number, FeedbackAttachment[]>> {
  const hit = attCache.get(sheetId)
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.byRow
  const byRow = new Map<number, FeedbackAttachment[]>()
  try {
    const res = await fetch(`https://api.smartsheet.com/2.0/sheets/${sheetId}/attachments?includeAll=true`, { headers: authHeaders(), cache: 'no-store' })
    if (res.ok) {
      const body = (await res.json()) as { data?: AttachmentRow[] }
      for (const a of body.data ?? []) {
        if (a.parentType !== 'ROW') continue
        const list = byRow.get(a.parentId) ?? []
        list.push({ id: a.id, name: a.name, sizeKb: a.sizeInKb ?? null, mime: a.mimeType ?? '' })
        byRow.set(a.parentId, list)
      }
    }
  } catch (e) {
    if (e instanceof SmartsheetError && e.code === 'NOT_CONFIGURED') throw e
  }
  attCache.set(sheetId, { at: Date.now(), byRow })
  return byRow
}

export async function attachmentUrl(appId: string, attachmentId: number): Promise<string> {
  const app = (await getApps()).find((a) => a.id === appId)
  if (!app) throw new SmartsheetError('Ứng dụng không hợp lệ.', 'BAD_REQUEST', 400)
  const res = await fetch(`https://api.smartsheet.com/2.0/sheets/${app.sheetId}/attachments/${attachmentId}`, { headers: authHeaders(), cache: 'no-store' })
  if (!res.ok) throw new SmartsheetError(`Không lấy được attachment (lỗi ${res.status}).`, 'SMARTSHEET', res.status === 404 ? 404 : 502)
  const body = (await res.json()) as { url?: string }
  if (!body.url) throw new SmartsheetError('Attachment không có đường dẫn tải.', 'SMARTSHEET', 404)
  return body.url
}

export async function setFeedbackStatus(appId: string, rowId: number, status: FeedbackStatus): Promise<string> {
  const app = (await getApps()).find((a) => a.id === appId)
  const value = app?.writeStatus[status]
  if (!app || !value) throw new SmartsheetError('Tham số không hợp lệ.', 'BAD_REQUEST', 400)
  const sheet = await loadSheet(app.sheetId, false)
  const col = sheet.columns.find((c) => FIELDS.status.test(c.title.trim()))
  if (!col) throw new SmartsheetError('Không tìm thấy cột Status trong sheet.', 'BAD_REQUEST', 422)
  if (!sheet.rows.some((r) => r.id === rowId)) throw new SmartsheetError('Không tìm thấy dòng feedback.', 'BAD_REQUEST', 404)
  const res = await fetch(`https://api.smartsheet.com/2.0/sheets/${app.sheetId}/rows`, {
    method: 'PUT',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify([{ id: rowId, cells: [{ columnId: col.id, value }] }]),
    cache: 'no-store',
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string }
    throw new SmartsheetError(`Smartsheet từ chối cập nhật: ${err.message ?? res.status}`, 'SMARTSHEET', res.status === 403 ? 403 : 502)
  }
  cache.delete(app.sheetId)
  return value
}

export async function setFeedbackJiraKey(appId: string, rowId: number, jiraKey: string): Promise<void> {
  const app = (await getApps()).find((a) => a.id === appId)
  if (!app || !jiraKey.trim()) throw new SmartsheetError('Tham số không hợp lệ.', 'BAD_REQUEST', 400)
  const sheet = await loadSheet(app.sheetId, false)
  const col = sheet.columns.find((c) => FIELDS.jiraKey.test(c.title.trim()))
  if (!col) throw new SmartsheetError('Không tìm thấy cột Issue Key trong sheet.', 'BAD_REQUEST', 422)
  if (!sheet.rows.some((r) => r.id === rowId)) throw new SmartsheetError('Không tìm thấy dòng feedback.', 'BAD_REQUEST', 404)
  const res = await fetch(`https://api.smartsheet.com/2.0/sheets/${app.sheetId}/rows`, {
    method: 'PUT',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify([{ id: rowId, cells: [{ columnId: col.id, value: jiraKey.trim() }] }]),
    cache: 'no-store',
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string }
    throw new SmartsheetError(`Smartsheet từ chối cập nhật Issue Key: ${err.message ?? res.status}`, 'SMARTSHEET', res.status === 403 ? 403 : 502)
  }
  cache.delete(app.sheetId)
}

class SmartsheetNotConfigured extends SmartsheetError {
  constructor() {
    super('Chưa cấu hình Smartsheet API token. Vào trang Cài đặt để nhập token.', 'NOT_CONFIGURED', 412)
  }
}

const text = (c?: Cell): string => {
  if (!c) return ''
  const v = c.displayValue ?? (c.value == null ? '' : String(c.value))
  return v.trim()
}

const contactText = (c?: Cell): string => {
  if (!c) return ''
  const email = typeof c.value === 'string' && c.value.includes('@') ? c.value.trim() : ''
  const name = (c.displayValue ?? '').trim()
  if (!email) return name || text(c)
  return name && name.toLowerCase() !== email.toLowerCase() ? `${name} (${email})` : email
}

export async function loadFeedback(force = false): Promise<{ apps: FeedbackApp[]; items: FeedbackItem[] }> {
  const apps = await getApps()
  const results = await Promise.all(
    apps.map(async (app) => {
      try {
        const sheet = await loadSheet(app.sheetId, force)
        if (app.custom && sheet.name) { app.name = sheet.name; app.code = sheet.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 4).toUpperCase() || app.code }
        const attachments = await loadAttachments(app.sheetId, force)
        const colField = new Map<number, string>()
        for (const col of sheet.columns) {
          const f = Object.keys(FIELDS).find((k) => FIELDS[k].test(col.title.trim()) && ![...colField.values()].includes(k))
          if (f) colField.set(col.id, f)
        }
        const items: FeedbackItem[] = []
        for (const row of sheet.rows) {
          const v: Record<string, string> = {}
          for (const c of row.cells) {
            const f = colField.get(c.columnId)
            if (f && !v[f]) v[f] = f === 'submittedBy' ? contactText(c) : text(c)
          }
          if (!v.title && !v.id) continue
          if (/^deleted$/i.test(v.status ?? '')) continue
          const status = v.status ?? ''
          const date = v.date && /^\d{4}-\d{2}-\d{2}/.test(v.date) ? v.date.slice(0, 10) : null
          items.push({
            id: v.id || `${app.code}-${row.id}`,
            appId: app.id,
            app: app.name,
            title: v.title ?? '',
            status,
            stage: classifyFeedback(status),
            rowId: row.id,
            attachments: attachments.get(row.id) ?? [],
            submittedBy: v.submittedBy ?? '',
            assignedTo: v.assignedTo ?? '',
            date,
            jiraKey: v.jiraKey && /^[A-Z][A-Z0-9]+-\d+$/i.test(v.jiraKey) ? v.jiraKey.toUpperCase() : null,
            version: v.version ?? '',
            type: v.type ?? '',
            priority: v.priority ?? '',
            country: v.country || '---',
            notes: v.notes ?? '',
            link: sheet.permalink ? `${sheet.permalink}?rowId=${row.id}` : '',
          })
        }
        return { app: { ...app, total: items.length } as FeedbackApp, items }
      } catch (e) {
        if (e instanceof SmartsheetError && e.code === 'NOT_CONFIGURED') throw e
        return { app: { ...app, total: 0, error: e instanceof Error ? e.message : String(e) } as FeedbackApp, items: [] as FeedbackItem[] }
      }
    }),
  )
  const items = results.flatMap((r) => r.items).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  return { apps: results.map((r) => r.app), items }
}
