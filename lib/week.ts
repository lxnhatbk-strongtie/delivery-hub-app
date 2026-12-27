// Date helpers shared by client and server. All values are plain YYYY-MM-DD strings (UTC-based math, no locale).

export function toYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYmd(s?: string | null): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map((v: string) => Number(v));
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  if (Number.isNaN(date.getTime()) || toYmd(date) !== s) return null;
  return date;
}

export function addDays(ymd: string, days: number): string {
  const d = parseYmd(ymd) ?? new Date(0);
  d.setUTCDate(d.getUTCDate() + days);
  return toYmd(d);
}

/** Monday of the week containing `ymd`. */
export function weekStart(ymd: string): string {
  const d = parseYmd(ymd) ?? new Date(0);
  const dow = (d.getUTCDay() + 6) % 7; // 0 = Monday
  d.setUTCDate(d.getUTCDate() - dow);
  return toYmd(d);
}

/** Today's date in Asia/Ho_Chi_Minh as YYYY-MM-DD. Call only on the server or after mount. */
export function todayVN(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** dd/MM/yyyy */
export function fmtVN(ymd?: string | null): string {
  if (!ymd) return '—';
  const s = ymd.slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return '—';
  return `${d}/${m}/${y}`;
}

export function daysBetween(fromYmd: string, toYmdStr: string): number {
  const a = parseYmd(fromYmd);
  const b = parseYmd(toYmdStr);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** ISO week number */
export function isoWeek(ymd: string): number {
  const d = parseYmd(ymd) ?? new Date(0);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const diff = (d.getTime() - firstThursday.getTime()) / 86_400_000;
  return 1 + Math.round((diff - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}
