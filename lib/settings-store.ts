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
function isDiskEnabled() { return process.env.JIRA_LOCAL_NO_DISK !== '1'; }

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
  if (d.keyHex && /^[0-9a-f]{64}$/i.test(d.keyHex)) {
    state.jiraLocalEncryptionKey = Buffer.from(d.keyHex, 'hex');
  }
  const m = state.jiraLocalSettings ??= new Map<string, StoredSettings>();
  for (const [k, v] of Object.entries(d.owners ?? {})) {
    if (!m.has(k)) {
      m.set(k, { ...v, updatedAt: new Date(v.updatedAt || Date.now()) });
    }
  }
}

function flushDisk() {
  if (!isDiskEnabled()) return;
  try {
    const keyHex = localEncryptionKey().toString('hex');
    const owners: NonNullable<DiskFile['owners']> = {};
    for (const [k, v] of (state.jiraLocalSettings ?? new Map()).entries()) {
      owners[k] = { ...v, updatedAt: v.updatedAt.toISOString() };
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify({ keyHex, owners }, null, 2), 'utf8');
  } catch {
    // ignore disk errors
  }
}

export function isLocalMode() { return process.env.JIRA_LOCAL_MODE === 'true'; }
export function localEncryptionKey() {
  ensureLoaded();
  if (!state.jiraLocalEncryptionKey) {
    state.jiraLocalEncryptionKey = isDiskEnabled()
      ? crypto.createHash('sha256').update(`delivery-hub-local:${os.hostname()}:${os.userInfo().username}`).digest()
      : crypto.randomBytes(32);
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
  const jiraEmail = (process.env.JIRA_EMAIL ?? '').trim();
  const baseUrl = (process.env.JIRA_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const pinnedProjects = Array.from(
    new Set(
      (process.env.PINNED_PROJECTS ?? '')
        .split(/[\s,;]+/)
        .map((k) => k.trim().toUpperCase())
        .filter(Boolean),
    ),
  ).slice(0, 100);
  const { sheets, sheetApps } = parseEnvSheets(process.env.SMARTSHEET_SHEETS);
  const { teamEmails, teamProfiles } = parseEnvTeam(process.env.TEAM_MEMBERS ?? process.env.TEAM_EMAILS);
  return { jiraEmail, baseUrl, pinnedProjects, sheets, sheetApps, teamEmails, teamProfiles };
}
export async function readSettings(ownerKey: string): Promise<StoredSettings | null> {
  if (isLocalMode()) return memory().get(ownerKey) ?? null;
  throw new Error('Hãy khởi động bản local bằng yarn dev.');
}
export async function writeSettings(ownerKey: string, data: SettingsData) {
  if (isLocalMode()) {
    memory().set(ownerKey, { tokenEncrypted: null, tokenLast4: null, ...memory().get(ownerKey), ...data, updatedAt: new Date() });
    flushDisk();
    return;
  }
  throw new Error('Hãy khởi động bản local bằng yarn dev.');
}
export async function removeSettingsToken(ownerKey: string, target: 'jira' | 'smartsheet' = 'jira') {
  if (isLocalMode()) {
    const row = memory().get(ownerKey);
    if (row) {
      memory().set(ownerKey, { ...row, ...(target === 'smartsheet' ? { smartsheetTokenEncrypted: null, smartsheetTokenLast4: null } : { tokenEncrypted: null, tokenLast4: null }), updatedAt: new Date() });
      flushDisk();
    }
    return;
  }
  throw new Error('Hãy khởi động bản local bằng yarn dev.');
}
