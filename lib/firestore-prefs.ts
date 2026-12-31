import crypto from 'crypto'
import { isLocalMode } from '@/lib/settings-store'
import { PROJECT_KEY_RE, SHEET_ID_RE } from '@/lib/validation'

export type SyncedPreferences = {
  seenMentions?: string[]
  seenSmartsheet?: string[]
  hiddenSheets?: string[]
  pinnedProjects?: string[]
  updatedAt?: string
}

export type PrefsResult = {
  enabled: boolean
  prefs: SyncedPreferences | null
}

type FirestoreValue =
  | { stringValue: string }
  | { arrayValue: { values?: { stringValue?: string }[] } }

type FirestoreDocument = {
  fields?: Record<string, FirestoreValue>
}

const METADATA_BASE = 'http://metadata.google.internal/computeMetadata/v1'
const METADATA_HEADERS = { 'Metadata-Flavor': 'Google' }
const TIMEOUT_MS = 4000
const COLLECTION = 'delivery_hub_prefs'

const tokenState: { token: string | null; expiresAt: number; projectId: string | null } = {
  token: null,
  expiresAt: 0,
  projectId: null,
}

function isFirestoreConfigured(): boolean {
  if (isLocalMode()) return false
  if (process.env.FIRESTORE_SYNC_DISABLED === '1') return false
  return Boolean(
    process.env.FIRESTORE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.K_SERVICE,
  )
}

async function resolveProjectId(): Promise<string | null> {
  const fromEnv = process.env.FIRESTORE_PROJECT_ID?.trim() || process.env.GOOGLE_CLOUD_PROJECT?.trim()
  if (fromEnv) return fromEnv
  if (tokenState.projectId) return tokenState.projectId
  try {
    const res = await fetch(`${METADATA_BASE}/project/project-id`, {
      headers: METADATA_HEADERS,
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return null
    const id = (await res.text()).trim()
    if (id) tokenState.projectId = id
    return id || null
  } catch {
    return null
  }
}

async function getAccessToken(): Promise<string | null> {
  if (tokenState.token && Date.now() < tokenState.expiresAt) {
    return tokenState.token
  }
  try {
    const res = await fetch(`${METADATA_BASE}/instance/service-accounts/default/token`, {
      headers: METADATA_HEADERS,
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return null
    const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null
    if (!body?.access_token) return null
    const ttlMs = Math.max(60, (body.expires_in ?? 300) - 60) * 1000
    tokenState.token = body.access_token
    tokenState.expiresAt = Date.now() + ttlMs
    return body.access_token
  } catch {
    return null
  }
}

function ownerDocId(ownerKey: string): string {
  return crypto.createHash('sha256').update(ownerKey.trim().toLowerCase()).digest('hex').slice(0, 32)
}

function toStringArray(val: FirestoreValue | undefined): string[] | undefined {
  if (!val || !('arrayValue' in val)) return undefined
  const raw = val.arrayValue?.values ?? []
  return raw
    .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue : ''))
    .filter(Boolean)
}

function fromStringArray(arr: string[]): FirestoreValue {
  return { arrayValue: { values: arr.map((s) => ({ stringValue: s })) } }
}

function parseDocument(doc: FirestoreDocument): SyncedPreferences {
  const f = doc.fields ?? {}
  const out: SyncedPreferences = {}
  const seenMentions = toStringArray(f.seenMentions)
  if (seenMentions !== undefined) out.seenMentions = seenMentions
  const seenSmartsheet = toStringArray(f.seenSmartsheet)
  if (seenSmartsheet !== undefined) out.seenSmartsheet = seenSmartsheet
  const hiddenSheets = toStringArray(f.hiddenSheets)
  if (hiddenSheets !== undefined) out.hiddenSheets = hiddenSheets
  const pinnedProjects = toStringArray(f.pinnedProjects)
  if (pinnedProjects !== undefined) out.pinnedProjects = pinnedProjects
  if (f.updatedAt && 'stringValue' in f.updatedAt) out.updatedAt = f.updatedAt.stringValue
  return out
}

export function sanitizePreferencesPatch(raw: unknown): SyncedPreferences | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  const patch: SyncedPreferences = {}

  const cleanIds = (val: unknown, maxItems: number, maxLen: number, re?: RegExp): string[] | undefined => {
    if (val === undefined) return undefined
    if (!Array.isArray(val)) return undefined
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of val) {
      if (typeof item !== 'string') continue
      const s = item.trim()
      if (!s || s.length > maxLen) continue
      if (re && !re.test(s)) continue
      if (seen.has(s)) continue
      seen.add(s)
      out.push(s)
      if (out.length >= maxItems) break
    }
    return out
  }

  if (input.seenMentions !== undefined) {
    const arr = cleanIds(input.seenMentions, 1000, 120)
    if (!arr) return null
    patch.seenMentions = arr
  }
  if (input.seenSmartsheet !== undefined) {
    const arr = cleanIds(input.seenSmartsheet, 1000, 120)
    if (!arr) return null
    patch.seenSmartsheet = arr
  }
  if (input.hiddenSheets !== undefined) {
    const arr = cleanIds(input.hiddenSheets, 100, 20, SHEET_ID_RE)
    if (!arr) return null
    patch.hiddenSheets = arr
  }
  if (input.pinnedProjects !== undefined) {
    const normalized = Array.isArray(input.pinnedProjects)
      ? input.pinnedProjects.map((x) => (typeof x === 'string' ? x.trim().toUpperCase() : x))
      : input.pinnedProjects
    const arr = cleanIds(normalized, 100, 20, PROJECT_KEY_RE)
    if (!arr) return null
    patch.pinnedProjects = arr
  }

  return patch
}

export async function readFirestorePrefs(ownerKey: string): Promise<PrefsResult> {
  if (!isFirestoreConfigured() || !ownerKey) return { enabled: false, prefs: null }
  const [projectId, token] = await Promise.all([resolveProjectId(), getAccessToken()])
  if (!projectId || !token) return { enabled: false, prefs: null }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${COLLECTION}/${ownerDocId(ownerKey)}`
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status === 404) return { enabled: true, prefs: null }
    if (!res.ok) return { enabled: false, prefs: null }
    const doc = (await res.json().catch(() => null)) as FirestoreDocument | null
    if (!doc) return { enabled: true, prefs: null }
    return { enabled: true, prefs: parseDocument(doc) }
  } catch {
    return { enabled: false, prefs: null }
  }
}

export async function patchFirestorePrefs(ownerKey: string, patch: SyncedPreferences): Promise<PrefsResult> {
  if (!isFirestoreConfigured() || !ownerKey) return { enabled: false, prefs: null }
  const [projectId, token] = await Promise.all([resolveProjectId(), getAccessToken()])
  if (!projectId || !token) return { enabled: false, prefs: null }

  const fields: Record<string, FirestoreValue> = {}
  const mask: string[] = []
  if (patch.seenMentions !== undefined) {
    fields.seenMentions = fromStringArray(patch.seenMentions)
    mask.push('seenMentions')
  }
  if (patch.seenSmartsheet !== undefined) {
    fields.seenSmartsheet = fromStringArray(patch.seenSmartsheet)
    mask.push('seenSmartsheet')
  }
  if (patch.hiddenSheets !== undefined) {
    fields.hiddenSheets = fromStringArray(patch.hiddenSheets)
    mask.push('hiddenSheets')
  }
  if (patch.pinnedProjects !== undefined) {
    fields.pinnedProjects = fromStringArray(patch.pinnedProjects)
    mask.push('pinnedProjects')
  }
  if (mask.length === 0) return readFirestorePrefs(ownerKey)

  fields.updatedAt = { stringValue: new Date().toISOString() }
  mask.push('updatedAt')

  const params = new URLSearchParams()
  mask.forEach((m) => params.append('updateMask.fieldPaths', m))
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${COLLECTION}/${ownerDocId(ownerKey)}?${params.toString()}`

  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return { enabled: false, prefs: null }
    const doc = (await res.json().catch(() => null)) as FirestoreDocument | null
    return { enabled: true, prefs: doc ? parseDocument(doc) : patch }
  } catch {
    return { enabled: false, prefs: null }
  }
}
