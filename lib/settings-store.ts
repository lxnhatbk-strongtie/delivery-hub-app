import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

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
function useDisk() { return process.env.JIRA_LOCAL_NO_DISK !== '1'; }

function loadDisk(): DiskFile {
  if (!useDisk()) return {};
  try {
    if (!fs.existsSync(STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as DiskFile;
  } catch {
    return {};
  }
}

function ensureLoaded() {
  if (state.jiraLocalDiskLoaded || !useDisk()) return;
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
  if (!useDisk()) return;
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
    state.jiraLocalEncryptionKey = useDisk()
      ? crypto.createHash('sha256').update(`delivery-hub-local:${os.hostname()}:${os.userInfo().username}`).digest()
      : crypto.randomBytes(32);
  }
  return state.jiraLocalEncryptionKey;
}
function memory() {
  ensureLoaded();
  return state.jiraLocalSettings ??= new Map<string, StoredSettings>();
}
export function envToken() { return isLocalMode() && !useDisk() ? null : process.env.JIRA_API_TOKEN || null; }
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
