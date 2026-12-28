import crypto from 'crypto';
import { isLocalMode, localEncryptionKey } from '@/lib/settings-store';

export class JiraError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'JIRA_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function encKey(): Buffer {
  if (isLocalMode()) return localEncryptionKey();
  const raw = (process.env.SETTINGS_ENCRYPTION_KEY ?? '').trim();
  if (raw.length < 32) {
    throw new JiraError('SETTINGS_ENCRYPTION_KEY phải được cấu hình (tối thiểu 32 ký tự).', 500, 'CONFIG_ERROR');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.');
}

export function decrypt(payload?: string | null): string | null {
  if (!payload || typeof payload !== 'string') return null;
  try {
    const parts = payload.split('.');
    if (parts.length !== 3) return null;
    const ivBuf = Buffer.from(parts[0] ?? '', 'base64');
    const tagBuf = Buffer.from(parts[1] ?? '', 'base64');
    const dataBuf = Buffer.from(parts[2] ?? '', 'base64');
    if (ivBuf.length !== 12 || tagBuf.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), ivBuf);
    decipher.setAuthTag(tagBuf);
    return Buffer.concat([decipher.update(dataBuf), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function redactSecrets(text: string): string {
  return text
    .replace(/\b(?:Basic|Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '[REDACTED_AUTH]')
    .replace(/\bATATT[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_TOKEN]');
}
