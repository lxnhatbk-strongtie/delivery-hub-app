import { FeedbackApp as AppDef, FeedbackStatus, classifyFeedback, makeFeedbackApp } from '@/lib/feedback-apps'
import { decrypt, getOwnerKey } from '@/lib/jira'
import { envDefaultSettings, envSmartsheetToken, isLocalMode, readSettings } from '@/lib/settings-store'
import { safeHttpUrl } from '@/lib/stages'
import { ISSUE_KEY_RE, SHEET_ID_RE } from '@/lib/validation'

export type FeedbackAttachment = { id: string; name: string; sizeKb: number | null; mime: string }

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

export type FeedbackApp = { id: string; name: string; code: string; sheetId: string; url: string; total: number; error?: string }

type Cell = { columnId: number; value?: unknown; displayValue?: string }
type SheetColumn = { id: number; title: string; type?: string; options?: string[] }
type SheetResponse = { name: string; permalink?: string; columns: SheetColumn[]; rows: { id: number; cells: Cell[] }[] }
type SmartsheetConfig = {
  ownerKey: string
  token: string | null
  apps: (AppDef & { custom?: boolean })[]
}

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
const MAX_CACHE = 200
const SMARTSHEET_TIMEOUT_MS = 20_000
const ATTACHMENT_ID_RE = /^[1-9]\d{0,19}$/
const ALLOWED_ATTACHMENT_HOST_RE = /(?:^|\.)(?:smartsheet\.com|amazonaws\.com|s3[.-][a-z0-9-]+\.amazonaws\.com)$/i

const sheetCache = new Map<string, { at: number; sheet: SheetResponse }>()
const attCache = new Map<string, { at: number; byRow: Map<number, FeedbackAttachment[]> }>()
const cacheGen = new Map<string, number>()

export class SmartsheetError extends Error {
  code: string
  status: number
  constructor(message: string, code = 'SMARTSHEET', status = 500) {
    super(message)
    this.code = code
    this.status = status
  }
}

class SmartsheetNotConfigured extends SmartsheetError {
  constructor() {
    super('Chưa cấu hình Smartsheet API token. Vào trang Cài đặt để nhập token.', 'NOT_CONFIGURED', 412)
  }
}

export function clearSmartsheetCacheFor(ownerKey: string): void {
  if (cacheGen.size > 200) cacheGen.clear()
  cacheGen.set(ownerKey, (cacheGen.get(ownerKey) ?? 0) + 1)
  const prefix = `${ownerKey}|`
  for (const k of Array.from(sheetCache.keys())) if (k.startsWith(prefix)) sheetCache.delete(k)
  for (const k of Array.from(attCache.keys())) if (k.startsWith(prefix)) attCache.delete(k)
}

/** Loads request-scoped Smartsheet credentials & sheet definitions without shared mutable globals. */
async function getSmartsheetConfig(explicitOwner?: string): Promise<SmartsheetConfig> {
  const ownerKey = explicitOwner ?? (await getOwnerKey())
  const row = await readSettings(ownerKey).catch(() => null)
  const saved = isLocalMode() ? decrypt(row?.smartsheetTokenEncrypted) : null
  const token = saved || envSmartsheetToken() || null
  const envApps = envDefaultSettings().sheetApps
  let apps: (AppDef & { custom?: boolean })[]
  if (!row?.sheets) {
    apps = envApps.map((a) => ({ ...a }))
  } else {
    const byId = new Map(envApps.map((a) => [a.sheetId, a]))
    apps = row.sheets
      .filter((e) => SHEET_ID_RE.test(e.sheetId))
      .map((e) => {
        const known = byId.get(e.sheetId)
        if (known) return { ...known, name: e.name || known.name }
        return {
          ...makeFeedbackApp({ sheetId: e.sheetId, name: e.name }),
          custom: !e.name,
        }
      })
  }
  return { ownerKey, token, apps }
}

function requireToken(cfg: SmartsheetConfig): string {
  if (!cfg.token) throw new SmartsheetNotConfigured()
  return cfg.token
}

async function smartsheetFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(SMARTSHEET_TIMEOUT_MS),
    })
  } catch (e) {
    throw new SmartsheetError(
      `Không kết nối được tới Smartsheet (${e instanceof Error ? e.message : 'lỗi mạng'}).`,
      'NETWORK',
      502,
    )
  }
}

function cacheKey(ownerKey: string, sheetId: string): string {
  return `${ownerKey}|${sheetId}`
}

function setBounded<K, V>(map: Map<K, V>, key: K, val: V): void {
  map.set(key, val)
  if (map.size > MAX_CACHE) {
    const first = map.keys().next().value
    if (first !== undefined) map.delete(first)
  }
}

async function loadSheet(cfg: SmartsheetConfig, sheetId: string, force: boolean): Promise<SheetResponse> {
  if (!SHEET_ID_RE.test(sheetId)) throw new SmartsheetError('Smartsheet ID không hợp lệ.', 'BAD_REQUEST', 400)
  const token = requireToken(cfg)
  const key = cacheKey(cfg.ownerKey, sheetId)
  const gen = cacheGen.get(cfg.ownerKey) ?? 0
  const hit = sheetCache.get(key)
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.sheet

  const res = await smartsheetFetch(`https://api.smartsheet.com/2.0/sheets/${encodeURIComponent(sheetId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const code = res.status === 401 ? 'SMARTSHEET_AUTH' : 'SMARTSHEET'
    throw new SmartsheetError(
      res.status === 401 ? 'Smartsheet token không hợp lệ hoặc đã bị thu hồi.' : `Smartsheet trả về lỗi ${res.status}.`,
      code,
      res.status,
    )
  }
  const sheet = (await res.json().catch(() => null)) as SheetResponse | null
  if (!sheet || !Array.isArray(sheet.columns) || !Array.isArray(sheet.rows)) {
    throw new SmartsheetError('Smartsheet trả về dữ liệu không hợp lệ.', 'SMARTSHEET', 502)
  }
  if ((cacheGen.get(cfg.ownerKey) ?? 0) === gen) {
    setBounded(sheetCache, key, { at: Date.now(), sheet })
  }
  return sheet
}

type AttachmentRow = { id: number | string; name: string; sizeInKb?: number; mimeType?: string; parentType: string; parentId: number }

async function loadAttachments(cfg: SmartsheetConfig, sheetId: string, force: boolean): Promise<Map<number, FeedbackAttachment[]>> {
  const token = requireToken(cfg)
  const key = cacheKey(cfg.ownerKey, sheetId)
  const gen = cacheGen.get(cfg.ownerKey) ?? 0
  const hit = attCache.get(key)
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.byRow
  const byRow = new Map<number, FeedbackAttachment[]>()
  try {
    const res = await smartsheetFetch(`https://api.smartsheet.com/2.0/sheets/${encodeURIComponent(sheetId)}/attachments?includeAll=true`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { data?: AttachmentRow[] }
      for (const a of body.data ?? []) {
        if (a.parentType !== 'ROW') continue
        const list = byRow.get(a.parentId) ?? []
        list.push({ id: String(a.id), name: a.name, sizeKb: a.sizeInKb ?? null, mime: a.mimeType ?? '' })
        byRow.set(a.parentId, list)
      }
    }
  } catch (e) {
    if (e instanceof SmartsheetError && e.code === 'NOT_CONFIGURED') throw e
  }
  if ((cacheGen.get(cfg.ownerKey) ?? 0) === gen) {
    setBounded(attCache, key, { at: Date.now(), byRow })
  }
  return byRow
}

export function isAllowedAttachmentRedirectUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'https:' || u.username || u.password) return false
    return ALLOWED_ATTACHMENT_HOST_RE.test(u.hostname)
  } catch {
    return false
  }
}

export async function attachmentUrl(appId: string, attachmentId: string | number): Promise<string> {
  const idStr = String(attachmentId ?? '').trim()
  if (!ATTACHMENT_ID_RE.test(idStr)) throw new SmartsheetError('Attachment ID không hợp lệ.', 'BAD_REQUEST', 400)
  const cfg = await getSmartsheetConfig()
  const token = requireToken(cfg)
  const app = cfg.apps.find((a) => a.id === appId)
  if (!app) throw new SmartsheetError('Ứng dụng không hợp lệ.', 'BAD_REQUEST', 400)

  const res = await smartsheetFetch(
    `https://api.smartsheet.com/2.0/sheets/${encodeURIComponent(app.sheetId)}/attachments/${encodeURIComponent(idStr)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
  if (!res.ok) throw new SmartsheetError(`Không lấy được attachment (lỗi ${res.status}).`, 'SMARTSHEET', res.status === 404 ? 404 : 502)
  const body = (await res.json().catch(() => ({}))) as { url?: string; attachmentType?: string }
  if (!body.url) throw new SmartsheetError('Attachment không có đường dẫn tải.', 'SMARTSHEET', 404)
  if (body.attachmentType && body.attachmentType !== 'FILE') {
    throw new SmartsheetError('Chỉ hỗ trợ tải tệp đính kèm trực tiếp (FILE).', 'FORBIDDEN', 403)
  }
  if (!isAllowedAttachmentRedirectUrl(body.url)) {
    throw new SmartsheetError('Đường dẫn tệp đính kèm không thuộc miền Smartsheet hợp lệ.', 'FORBIDDEN', 403)
  }
  return body.url
}

async function loadSheetWithRow(cfg: SmartsheetConfig, sheetId: string, rowId: number): Promise<SheetResponse> {
  const cached = await loadSheet(cfg, sheetId, false)
  if (cached.rows.some((r) => r.id === rowId)) return cached
  const fresh = await loadSheet(cfg, sheetId, true)
  if (!fresh.rows.some((r) => r.id === rowId)) {
    throw new SmartsheetError('Không tìm thấy dòng feedback.', 'BAD_REQUEST', 404)
  }
  return fresh
}

function resolveStatusWriteValue(col: SheetColumn, status: FeedbackStatus, fallbackValue: string): string {
  const options = Array.isArray(col.options)
    ? col.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
    : []
  if (options.length === 0) return fallbackValue
  const exact = options.find((o) => o.trim().toLowerCase() === fallbackValue.trim().toLowerCase())
  if (exact) return exact
  const matched = options.find((o) => classifyFeedback(o) === status)
  return matched ?? fallbackValue
}

function patchCachedCell(ownerKey: string, sheetId: string, rowId: number, columnId: number, value: string): void {
  const key = cacheKey(ownerKey, sheetId)
  const hit = sheetCache.get(key)
  if (!hit) return
  const row = hit.sheet.rows.find((r) => r.id === rowId)
  if (!row) {
    sheetCache.delete(key)
    return
  }
  const cell = row.cells.find((c) => c.columnId === columnId)
  if (cell) {
    cell.value = value
    cell.displayValue = value
  } else {
    row.cells.push({ columnId, value, displayValue: value })
  }
}

export async function verifyFeedbackRow(appId: string, rowId: number): Promise<void> {
  if (!Number.isSafeInteger(rowId) || rowId <= 0) {
    throw new SmartsheetError('Row ID không hợp lệ.', 'BAD_REQUEST', 400)
  }
  const cfg = await getSmartsheetConfig()
  const app = cfg.apps.find((a) => a.id === appId)
  if (!app) throw new SmartsheetError('Ứng dụng không hợp lệ.', 'BAD_REQUEST', 400)
  await loadSheetWithRow(cfg, app.sheetId, rowId)
}

export async function setFeedbackStatus(appId: string, rowId: number, status: FeedbackStatus): Promise<string> {
  if (!Number.isSafeInteger(rowId) || rowId <= 0) throw new SmartsheetError('Row ID không hợp lệ.', 'BAD_REQUEST', 400)
  const cfg = await getSmartsheetConfig()
  const token = requireToken(cfg)
  const app = cfg.apps.find((a) => a.id === appId)
  const defaultValue = app?.writeStatus[status]
  if (!app || !defaultValue) throw new SmartsheetError('Tham số không hợp lệ.', 'BAD_REQUEST', 400)
  const sheet = await loadSheetWithRow(cfg, app.sheetId, rowId)
  const col = sheet.columns.find((c) => FIELDS.status.test(c.title.trim()))
  if (!col) throw new SmartsheetError('Không tìm thấy cột Status trong sheet.', 'BAD_REQUEST', 422)
  const value = resolveStatusWriteValue(col, status, defaultValue)
  const res = await smartsheetFetch(`https://api.smartsheet.com/2.0/sheets/${encodeURIComponent(app.sheetId)}/rows`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ id: rowId, cells: [{ columnId: col.id, value }] }]),
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string }
    throw new SmartsheetError(`Smartsheet từ chối cập nhật: ${err.message ?? res.status}`, 'SMARTSHEET', res.status === 403 ? 403 : 502)
  }
  patchCachedCell(cfg.ownerKey, app.sheetId, rowId, col.id, value)
  return value
}

export async function setFeedbackJiraKey(appId: string, rowId: number, jiraKey: string): Promise<void> {
  if (!Number.isSafeInteger(rowId) || rowId <= 0) throw new SmartsheetError('Row ID không hợp lệ.', 'BAD_REQUEST', 400)
  const cfg = await getSmartsheetConfig()
  const token = requireToken(cfg)
  const app = cfg.apps.find((a) => a.id === appId)
  if (!app || !jiraKey.trim()) throw new SmartsheetError('Tham số không hợp lệ.', 'BAD_REQUEST', 400)
  const sheet = await loadSheetWithRow(cfg, app.sheetId, rowId)
  const col = sheet.columns.find((c) => FIELDS.jiraKey.test(c.title.trim()))
  if (!col) throw new SmartsheetError('Không tìm thấy cột Issue Key trong sheet.', 'BAD_REQUEST', 422)
  const cleanKey = jiraKey.trim()
  const res = await smartsheetFetch(`https://api.smartsheet.com/2.0/sheets/${encodeURIComponent(app.sheetId)}/rows`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ id: rowId, cells: [{ columnId: col.id, value: cleanKey }] }]),
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string }
    throw new SmartsheetError(`Smartsheet từ chối cập nhật Issue Key: ${err.message ?? res.status}`, 'SMARTSHEET', res.status === 403 ? 403 : 502)
  }
  patchCachedCell(cfg.ownerKey, app.sheetId, rowId, col.id, cleanKey)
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

export type FeedbackSheetSummary = { id: string; name: string; code: string; sheetId: string }

export async function loadFeedback(
  force = false,
  explicitOwner?: string,
  excludeSheetIds?: string[],
): Promise<{ apps: FeedbackApp[]; allApps: FeedbackSheetSummary[]; items: FeedbackItem[] }> {
  const cfg = await getSmartsheetConfig(explicitOwner)
  requireToken(cfg)
  const allApps: FeedbackSheetSummary[] = cfg.apps.map((a) => ({
    id: a.id,
    name: a.name,
    code: a.code,
    sheetId: a.sheetId,
  }))
  const excluded = new Set((excludeSheetIds ?? []).filter((id) => SHEET_ID_RE.test(id)))
  const targetApps = excluded.size > 0 ? cfg.apps.filter((a) => !excluded.has(a.sheetId)) : cfg.apps
  const results = await Promise.all(
    targetApps.map(async (app) => {
      try {
        const sheet = await loadSheet(cfg, app.sheetId, force)
        if (app.custom && sheet.name) {
          app.name = sheet.name
          app.code = sheet.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 4).toUpperCase() || app.code
        }
        const attachments = await loadAttachments(cfg, app.sheetId, force)
        const colField = new Map<number, string>()
        for (const col of sheet.columns) {
          const f = Object.keys(FIELDS).find((k) => FIELDS[k].test(col.title.trim()) && ![...colField.values()].includes(k))
          if (f) colField.set(col.id, f)
        }
        const safePermalink = safeHttpUrl(sheet.permalink)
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
            jiraKey: v.jiraKey && ISSUE_KEY_RE.test(v.jiraKey) ? v.jiraKey.toUpperCase() : null,
            version: v.version ?? '',
            type: v.type ?? '',
            priority: v.priority ?? '',
            country: v.country || '---',
            notes: v.notes ?? '',
            link: safePermalink ? `${safePermalink}?rowId=${row.id}` : '',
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
  return { apps: results.map((r) => r.app), allApps, items }
}
