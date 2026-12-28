import { fmtVN } from '@/lib/week';

export type LocaleLang = 'vi' | 'en';

export function initialsOf(name: string, fallback = '?'): string {
  const parts = name
    .replace(/@.*/, '')
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || fallback;
}

export function formatRelativeTime(iso: string | null | undefined, now: number, vi: boolean): string {
  if (!iso || !now) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const mins = Math.max(0, Math.floor((now - ts) / 60_000));
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) return vi ? `${days} ngày trước` : `${days}d ago`;
  if (hours >= 1) return vi ? `${hours} giờ trước` : `${hours}h ago`;
  if (mins >= 1) return vi ? `${mins} phút trước` : `${mins}m ago`;
  return vi ? 'vừa xong' : 'just now';
}

export function formatDateTime(iso: string | null | undefined, lang: LocaleLang): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return fmtVN(iso.slice(0, 10));
  const time = d.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${fmtVN(iso.slice(0, 10))} · ${time}`;
}

export function formatTimestamp(date: Date | string, lang: LocaleLang): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatTimeShort(date: Date | string, lang: LocaleLang): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
