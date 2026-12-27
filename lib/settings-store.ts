import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FeedbackApp, FeedbackStatus, makeFeedbackApp } from '@/lib/feedback-apps';

export type StoredSettings = {
  jiraEmail: string;
  baseUrl: string;
  tokenEncrypted: string | null;
  tokenLast4: string | null;
  pinnedProjects: string[];
  smartsheetTokenEncrypted?: string | null;
  smartsheetTokenLast4?: string | null;
  sheets?: ExtraSheet[];
  teamEmails?: string[];
  teamProfiles?: Record<string, TeamProfile>;
  updatedAt: Date;
};
export type TeamProfile = { title?: string; location?: string };
export type ExtraSheet = { sheetId: string; name: string };
type SettingsData = Pick<StoredSettings, 'jiraEmail' | 'baseUrl' | 'pinnedProjects'> & Partial<Pick<StoredSettings, 'tokenEncrypted' | 'tokenLast4' | 'smartsheetTokenEncrypted' | 'smartsheetTokenLast4' | 'sheets' | 'teamEmails' | 'teamProfiles'>>;
type DiskFile = { keyHex?: string; owners?: Record<string, Omit<StoredSettings, 'updatedAt'> & { updatedAt: string }> };

const state = globalThis as typeof globalThis & {
  jiraLocalSettings?: Map<string, StoredSettings>;
  jiraLocalEncryptionKey?: Buffer;
  jiraLocalDiskLoaded?: boolean;
};

const STORE_FILE = path.join(process.cwd(), '.local-settings.json');
const KEY_HEX_RE = /^[0-9a-f]{64}$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const STRICT_JIRA_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:atlassian\.net|jira\.com)$/i;

function isDiskEnabled() { return process.env.JIRA_LOCAL_NO_DISK !== '1'; }

function keyFilePath(): string {
  const baseDir = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'))
    : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
  return path.join(baseDir, 'delivery-hub', 'master.key');
}

function readPrivateKeyFile(): Buffer | null {
  try {
    const p = keyFilePath();
    if (!fs.existsSync(p)) return null;
    const raw = fs.readFileSync(p, 'utf8').trim();
    if (KEY_HEX_RE.test(raw)) return Buffer.from(raw, 'hex');
  } catch {
    // ignore read error
  }
  return null;
}

function writePrivateKeyFile(key: Buffer): void {
  try {
    const p = keyFilePath();
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
    fs.writeFileSync(p, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // ignore key write error in restricted environments
  }
}

function loadDisk(): DiskFile {
  if (!isDiskEnabled()) return {};
  try {
    if (!fs.existsSync(STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as DiskFile;
  } catch {
    return {};
  }
}

function ensureLoaded() {
  if (state.jiraLocalDiskLoaded || !isDiskEnabled()) return;
  state.jiraLocalDiskLoaded = true;
  const d = loadDisk();
  const privateKey = readPrivateKeyFile();
  let migratedLegacyKey = false;
  if (privateKey) {
    state.jiraLocalEncryptionKey = privateKey;
  } else if (d.keyHex && KEY_HEX_RE.test(d.keyHex)) {
    // One-time migration: move legacy co-located keyHex to user-private master.key file.
    state.jiraLocalEncryptionKey = Buffer.from(d.keyHex, 'hex');
    writePrivateKeyFile(state.jiraLocalEncryptionKey);
    migratedLegacyKey = true;
  }
  const m = state.jiraLocalSettings ??= new Map<string, StoredSettings>();
  for (const [k, v] of Object.entries(d.owners ?? {})) {
    if (FORBIDDEN_KEYS.has(k) || !v || typeof v !== 'object') continue;
    if (!m.has(k)) {
      m.set(k, { ...v, updatedAt: new Date(v.updatedAt || Date.now()) });
    }
  }
  if (migratedLegacyKey) flushDisk();
}

function flushDisk() {
  if (!isDiskEnabled()) return;
  try {
    // Ensure key exists in separate private file — NEVER write keyHex into .local-settings.json.
    localEncryptionKey();
    const owners: Record<string, Omit<StoredSettings, 'updatedAt'> & { updatedAt: string }> = Object.create(null);
    for (const [k, v] of (state.jiraLocalSettings ?? new Map()).entries()) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      owners[k] = { ...v, updatedAt: v.updatedAt.toISOString() };
    }
    const payload = JSON.stringify({ owners }, null, 2);
    const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, STORE_FILE);
  } catch {
    // ignore disk errors
  }
}

export function isLocalMode() { return process.env.JIRA_LOCAL_MODE === 'true'; }
export function localEncryptionKey() {
  ensureLoaded();
  if (!state.jiraLocalEncryptionKey) {
    if (isDiskEnabled()) {
      const existing = readPrivateKeyFile();
      if (existing) {
        state.jiraLocalEncryptionKey = existing;
      } else {
        state.jiraLocalEncryptionKey = crypto.randomBytes(32);
        writePrivateKeyFile(state.jiraLocalEncryptionKey);
      }
    } else {
      state.jiraLocalEncryptionKey = crypto.randomBytes(32);
    }
  }
  return state.jiraLocalEncryptionKey;
}
function memory() {
  ensureLoaded();
  return state.jiraLocalSettings ??= new Map<string, StoredSettings>();
}
export function envToken() { return isLocalMode() && !isDiskEnabled() ? null : process.env.JIRA_API_TOKEN?.trim() || null; }
export function envSmartsheetToken() { return isLocalMode() && !isDiskEnabled() ? null : process.env.SMARTSHEET_TOKEN?.trim() || null; }

export type EnvDefaultSettings = {
  jiraEmail: string;
  baseUrl: string;
  pinnedProjects: string[];
  sheets: ExtraSheet[];
  sheetApps: FeedbackApp[];
  teamEmails: string[];
  teamProfiles: Record<string, TeamProfile>;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHEET_ID_RE = /^\d{6,20}$/;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,30}$/;

function sanitizeEnvBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash) return '';
    if (u.pathname !== '/' && u.pathname !== '') return '';
    if (!STRICT_JIRA_HOST_RE.test(u.hostname)) return '';
    return `https://${u.hostname.toLowerCase()}`;
  } catch {
    return '';
  }
}

function parseEnvSheets(raw?: string): { sheets: ExtraSheet[]; sheetApps: FeedbackApp[] } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { sheets: [], sheetApps: [] };

  const seen = new Set<string>();
  const sheets: ExtraSheet[] = [];
  const sheetApps: FeedbackApp[] = [];

  const addEntry = (entry: {
    id?: string;
    name?: string;
    code?: string;
    sheetId?: string | number;
    url?: string;
    writeStatus?: Partial<Record<FeedbackStatus, string>>;
  }) => {
    const sheetId = String(entry.sheetId ?? '').trim();
    if (!SHEET_ID_RE.test(sheetId) || seen.has(sheetId) || sheets.length >= 40) return;
    seen.add(sheetId);
    const name = String(entry.name ?? '').trim().slice(0, 80);
    sheets.push({ sheetId, name });
    sheetApps.push(makeFeedbackApp({ ...entry, sheetId, name }));
  };

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object') addEntry(item as Record<string, unknown>);
        }
        return { sheets, sheetApps };
      }
    } catch {
      // fall through to delimited parser
    }
  }

  for (const part of trimmed.split(/[;\r\n,]+/)) {
    const line = part.trim();
    if (!line) continue;
    const sep = line.indexOf(':');
    const sheetId = (sep >= 0 ? line.slice(0, sep) : line).trim();
    const name = sep >= 0 ? line.slice(sep + 1).trim() : '';
    addEntry({ sheetId, name });
  }
  return { sheets, sheetApps };
}

function parseEnvTeam(raw?: string): { teamEmails: string[]; teamProfiles: Record<string, TeamProfile> } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { teamEmails: [], teamProfiles: {} };

  const emails: string[] = [];
  const seen = new Set<string>();
  const teamProfiles: Record<string, TeamProfile> = {};

  const entries = trimmed.includes('|') || trimmed.includes(';') || trimmed.includes('\n')
    ? trimmed.split(/[;\r\n]+/)
    : trimmed.split(/[\s,;]+/);

  for (const rawEntry of entries) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    const [rawEmail, rawTitle = '', rawLocation = ''] = entry.split('|').map((x) => x.trim());
    const email = rawEmail.toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email) || emails.length >= 200) continue;
    seen.add(email);
    emails.push(email);
    const title = rawTitle.slice(0, 80);
    const location = rawLocation.slice(0, 40);
    if (title || location) {
      teamProfiles[email] = { ...(title ? { title } : {}), ...(location ? { location } : {}) };
    }
  }
  return { teamEmails: emails, teamProfiles };
}

export function envDefaultSettings(): EnvDefaultSettings {
  if (isLocalMode() && !isDiskEnabled()) {
    return { jiraEmail: '', baseUrl: '', pinnedProjects: [], sheets: [], sheetApps: [], teamEmails: [], teamProfiles: {} };
  }
  const rawEmail = (process.env.JIRA_EMAIL ?? '').trim();
  const jiraEmail = EMAIL_RE.test(rawEmail) ? rawEmail : '';
  const baseUrl = sanitizeEnvBaseUrl(process.env.JIRA_BASE_URL);
  const pinnedProjects = Array.from(
    new Set(
      (process.env.PINNED_PROJECTS ?? '')
        .split(/[\s,;]+/)
        .map((k) => k.trim().toUpperCase())
        .filter((k) => PROJECT_KEY_RE.test(k)),
    ),
  ).slice(0, 100);
  const { sheets, sheetApps } = parseEnvSheets(process.env.SMARTSHEET_SHEETS);
  const { teamEmails, teamProfiles } = parseEnvTeam(process.env.TEAM_MEMBERS ?? process.env.TEAM_EMAILS);
  return { jiraEmail, baseUrl, pinnedProjects, sheets, sheetApps, teamEmails, teamProfiles };
}
export async function readSettings(ownerKey: string): Promise<StoredSettings | null> {
  if (isLocalMode()) {
    if (FORBIDDEN_KEYS.has(ownerKey)) return null;
    return memory().get(ownerKey) ?? null;
  }
  throw new Error('Hãy khởi động bản local bằng yarn dev.');
}
export async function writeSettings(ownerKey: string, data: SettingsData) {
  if (isLocalMode()) {
    if (FORBIDDEN_KEYS.has(ownerKey)) throw new Error('Owner key không hợp lệ.');
    memory().set(ownerKey, { tokenEncrypted: null, tokenLast4: null, ...memory().get(ownerKey), ...data, updatedAt: new Date() });
    flushDisk();
    return;
  }
  throw new Error('Hãy khởi động bản local bằng yarn dev.');
}
export async function removeSettingsToken(ownerKey: string, target: 'jira' | 'smartsheet' = 'jira') {
  if (isLocalMode()) {
    if (FORBIDDEN_KEYS.has(ownerKey)) return;
    const row = memory().get(ownerKey);
    if (row) {
      memory().set(ownerKey, { ...row, ...(target === 'smartsheet' ? { smartsheetTokenEncrypted: null, smartsheetTokenLast4: null } : { tokenEncrypted: null, tokenLast4: null }), updatedAt: new Date() });
      flushDisk();
    }
    return;
  }
  throw new Error('Hãy khởi động bản local bằng yarn dev.');
}
