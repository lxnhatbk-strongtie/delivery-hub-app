export type EnvFieldKey =
  | 'JIRA_BASE_URL'
  | 'JIRA_EMAIL'
  | 'JIRA_API_TOKEN'
  | 'PINNED_PROJECTS'
  | 'SMARTSHEET_TOKEN'
  | 'SMARTSHEET_SHEETS'
  | 'TEAM_MEMBERS'

export type ParsedSheet = { sheetId: string; name: string }
export type ParsedTeam = { emails: string[]; profiles: Record<string, { title?: string; location?: string }> }

export type ParsedEnvField = {
  key: EnvFieldKey
  rawValue: string
  displayValue: string
  sensitive?: boolean
  error?: string
  parsed: {
    baseUrl?: string
    jiraEmail?: string
    apiToken?: string
    pinnedProjects?: string[]
    smartsheetToken?: string
    sheets?: ParsedSheet[]
    team?: ParsedTeam
  }
}

export type ParsedEnvResult = {
  fields: ParsedEnvField[]
  ignoredCount: number
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SHEET_ID_RE = /^\d{6,20}$/

const WHITELIST: Record<string, EnvFieldKey> = {
  JIRA_BASE_URL: 'JIRA_BASE_URL',
  JIRA_EMAIL: 'JIRA_EMAIL',
  JIRA_API_TOKEN: 'JIRA_API_TOKEN',
  PINNED_PROJECTS: 'PINNED_PROJECTS',
  SMARTSHEET_TOKEN: 'SMARTSHEET_TOKEN',
  SMARTSHEET_SHEETS: 'SMARTSHEET_SHEETS',
  TEAM_MEMBERS: 'TEAM_MEMBERS',
  TEAM_EMAILS: 'TEAM_MEMBERS',
}

function unquote(val: string): string {
  const s = val.trim()
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim()
  }
  return s
}

function maskToken(token: string): string {
  if (token.length <= 4) return '••••'
  return `••••••••${token.slice(-4)}`
}

export type EnvLang = 'vi' | 'en'

const STRICT_JIRA_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:atlassian\.net|jira\.com)$/i

function validateBaseUrl(raw: string, lang: EnvLang): { normalized?: string; error?: string } {
  const vi = lang === 'vi'
  try {
    const u = new URL(raw.trim())
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      u.search ||
      u.hash ||
      (u.pathname !== '/' && u.pathname !== '') ||
      !STRICT_JIRA_HOST_RE.test(u.hostname)
    ) {
      return {
        error: vi
          ? 'URL phải có dạng https://<domain>.atlassian.net'
          : 'URL must be in the format https://<domain>.atlassian.net',
      }
    }
    return { normalized: `https://${u.hostname.toLowerCase()}` }
  } catch {
    return {
      error: vi
        ? 'URL không hợp lệ (cần https://<domain>.atlassian.net)'
        : 'Invalid URL (expected https://<domain>.atlassian.net)',
    }
  }
}

function parseSheets(raw: string, lang: EnvLang): { sheets: ParsedSheet[]; error?: string } {
  const vi = lang === 'vi'
  const trimmed = raw.trim()
  if (!trimmed) return { sheets: [] }
  const seen = new Set<string>()
  const out: ParsedSheet[] = []
  const bad: string[] = []

  const add = (sheetIdRaw: unknown, nameRaw: unknown) => {
    const sheetId = String(sheetIdRaw ?? '').trim()
    if (!sheetId) return
    if (!SHEET_ID_RE.test(sheetId)) {
      bad.push(sheetId)
      return
    }
    if (seen.has(sheetId) || out.length >= 40) return
    seen.add(sheetId)
    out.push({ sheetId, name: String(nameRaw ?? '').trim().slice(0, 80) })
  }

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>
            add(obj.sheetId, obj.name)
          }
        }
        return bad.length
          ? { sheets: out, error: vi ? `Sheet ID không hợp lệ: ${bad.join(', ')}` : `Invalid Sheet ID: ${bad.join(', ')}` }
          : { sheets: out }
      }
    } catch {
      return { sheets: [], error: vi ? 'JSON SMARTSHEET_SHEETS không hợp lệ' : 'Invalid SMARTSHEET_SHEETS JSON' }
    }
  }

  for (const part of trimmed.split(/[;\r\n,]+/)) {
    const line = part.trim()
    if (!line) continue
    const sep = line.indexOf(':')
    const sheetId = (sep >= 0 ? line.slice(0, sep) : line).trim()
    const name = sep >= 0 ? line.slice(sep + 1).trim() : ''
    add(sheetId, name)
  }

  return bad.length
    ? { sheets: out, error: vi ? `Sheet ID không hợp lệ: ${bad.join(', ')}` : `Invalid Sheet ID: ${bad.join(', ')}` }
    : { sheets: out }
}

function parseTeamEnv(raw: string, lang: EnvLang): { team: ParsedTeam; error?: string } {
  const vi = lang === 'vi'
  const trimmed = raw.trim()
  if (!trimmed) return { team: { emails: [], profiles: {} } }
  const emails: string[] = []
  const seen = new Set<string>()
  const profiles: Record<string, { title?: string; location?: string }> = {}
  const bad: string[] = []

  const entries = trimmed.includes('|') || trimmed.includes(';') || trimmed.includes('\n')
    ? trimmed.split(/[;\r\n]+/)
    : trimmed.split(/[\s,;]+/)

  for (const rawEntry of entries) {
    const entry = rawEntry.trim()
    if (!entry) continue
    const [rawEmail, rawTitle = '', rawLocation = ''] = entry.split('|').map((x) => x.trim())
    const email = rawEmail.toLowerCase()
    if (!EMAIL_RE.test(email)) {
      bad.push(rawEmail)
      continue
    }
    if (seen.has(email) || emails.length >= 200) continue
    seen.add(email)
    emails.push(email)
    const title = rawTitle.slice(0, 80)
    const location = rawLocation.slice(0, 40)
    if (title || location) profiles[email] = { ...(title ? { title } : {}), ...(location ? { location } : {}) }
  }

  return bad.length
    ? { team: { emails, profiles }, error: vi ? `Email không hợp lệ: ${bad.slice(0, 3).join(', ')}` : `Invalid email: ${bad.slice(0, 3).join(', ')}` }
    : { team: { emails, profiles } }
}

/**
 * Parses a .env file purely in-memory on the client, accepting ONLY the 7 whitelisted
 * Delivery Hub keys and discarding all unknown variables without storing their values.
 */
export function parseEnvContent(raw: string, lang: EnvLang = 'vi'): ParsedEnvResult {
  const vi = lang === 'vi'
  const found = new Map<EnvFieldKey, string>()
  let ignoredCount = 0

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const cleaned = line.replace(/^export\s+/, '')
    const eq = cleaned.indexOf('=')
    if (eq <= 0) continue
    const rawKey = cleaned.slice(0, eq).trim()
    if (!/^[A-Z0-9_]+$/i.test(rawKey)) continue
    const value = unquote(cleaned.slice(eq + 1))
    const mapped = WHITELIST[rawKey.toUpperCase()]
    if (!mapped) {
      ignoredCount += 1
      continue
    }
    if (value) found.set(mapped, value)
  }

  const order: EnvFieldKey[] = [
    'JIRA_BASE_URL',
    'JIRA_EMAIL',
    'JIRA_API_TOKEN',
    'PINNED_PROJECTS',
    'SMARTSHEET_TOKEN',
    'SMARTSHEET_SHEETS',
    'TEAM_MEMBERS',
  ]

  const fields: ParsedEnvField[] = []
  for (const key of order) {
    const rawValue = found.get(key)
    if (!rawValue) continue

    if (key === 'JIRA_BASE_URL') {
      const { normalized, error } = validateBaseUrl(rawValue, lang)
      fields.push({ key, rawValue, displayValue: normalized ?? rawValue, error, parsed: { baseUrl: normalized } })
    } else if (key === 'JIRA_EMAIL') {
      const email = rawValue.trim()
      const error = EMAIL_RE.test(email) ? undefined : (vi ? 'Email không hợp lệ' : 'Invalid email')
      fields.push({ key, rawValue, displayValue: email, error, parsed: { jiraEmail: email } })
    } else if (key === 'JIRA_API_TOKEN') {
      fields.push({ key, rawValue, displayValue: maskToken(rawValue), sensitive: true, parsed: { apiToken: rawValue } })
    } else if (key === 'PINNED_PROJECTS') {
      const pinned = Array.from(new Set(rawValue.split(/[\s,;]+/).map((k) => k.trim().toUpperCase()).filter(Boolean))).slice(0, 100)
      fields.push({ key, rawValue, displayValue: pinned.join(', '), parsed: { pinnedProjects: pinned } })
    } else if (key === 'SMARTSHEET_TOKEN') {
      fields.push({ key, rawValue, displayValue: maskToken(rawValue), sensitive: true, parsed: { smartsheetToken: rawValue } })
    } else if (key === 'SMARTSHEET_SHEETS') {
      const { sheets, error } = parseSheets(rawValue, lang)
      const displayValue = sheets.length ? sheets.map((s) => (s.name ? `${s.name} (${s.sheetId})` : s.sheetId)).join(', ') : rawValue
      fields.push({ key, rawValue, displayValue, error, parsed: { sheets } })
    } else if (key === 'TEAM_MEMBERS') {
      const { team, error } = parseTeamEnv(rawValue, lang)
      const count = team.emails.length
      const displayValue = vi ? `${count} thành viên` : `${count} ${count === 1 ? 'member' : 'members'}`
      fields.push({ key, rawValue, displayValue, error, parsed: { team } })
    }
  }

  return { fields, ignoredCount }
}

/** Builds a safe shareable .env template WITHOUT any personal tokens or credentials. */
export function buildEnvTemplate(input: {
  baseUrl?: string
  pinnedProjects?: string[]
  sheets?: { sheetId: string; name: string }[]
  teamEmails?: string[]
  teamProfiles?: Record<string, { title?: string; location?: string }>
}, lang: EnvLang = 'vi'): string {
  const vi = lang === 'vi'
  const cleanLine = (s?: string) => String(s ?? '').split(/[\r\n\0]/)[0].trim()
  const safeBase = validateBaseUrl(input.baseUrl ?? '', lang).normalized || 'https://your-domain.atlassian.net'
  const sheetsLine = (input.sheets ?? [])
    .filter((s) => SHEET_ID_RE.test(String(s.sheetId ?? '').trim()))
    .map((s) => {
      const id = String(s.sheetId).trim()
      const name = cleanLine(s.name).replace(/[;,]/g, ' ')
      return name ? `${id}:${name}` : id
    })
    .join(';')

  const teamLine = (input.teamEmails ?? [])
    .map((rawEmail) => {
      const email = cleanLine(rawEmail).toLowerCase()
      if (!EMAIL_RE.test(email)) return ''
      const p = input.teamProfiles?.[rawEmail] ?? input.teamProfiles?.[email]
      const title = cleanLine(p?.title).replace(/[;|]/g, ' ')
      const location = cleanLine(p?.location).replace(/[;|]/g, ' ')
      return title || location ? `${email} | ${title}${location ? ` | ${location}` : ''}` : email
    })
    .filter(Boolean)
    .join(';')

  const pinnedLine = (input.pinnedProjects ?? [])
    .map((k) => cleanLine(k).toUpperCase())
    .filter((k) => /^[A-Z][A-Z0-9_]{0,30}$/.test(k))
    .join(',')

  return [
    vi
      ? '# Delivery Hub — File cấu hình mẫu (KHÔNG chứa API Token cá nhân)'
      : '# Delivery Hub — Configuration template (NO personal API tokens included)',
    vi
      ? '# Điền Email và API Token của riêng bạn rồi nhập vào trang Cài đặt (/settings).'
      : '# Fill in your own Email and API Token, then import on the Settings page (/settings).',
    '',
    `JIRA_BASE_URL=${safeBase}`,
    'JIRA_EMAIL=your-email@company.com',
    'JIRA_API_TOKEN=',
    '',
    `PINNED_PROJECTS=${pinnedLine}`,
    '',
    vi ? '# Smartsheet (tùy chọn)' : '# Smartsheet (optional)',
    'SMARTSHEET_TOKEN=',
    `SMARTSHEET_SHEETS=${sheetsLine}`,
    '',
    vi ? '# Danh sách thành viên đội ngũ (email | chức danh | vị trí)' : '# Team members (email | title | location)',
    `TEAM_MEMBERS=${teamLine}`,
    '',
  ].join('\n')
}
