import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig } from '@/lib/jira';
import { cumulativeBetween, defaultCumulativeFrom, firstCreated, parseScope, readyToLaunchIssues, releaseStartDate } from '@/lib/report-query';
import { parseYmd, todayVN, toYmd } from '@/lib/week';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const cfg = await getJiraConfig();
    const sp = new URL(req.url).searchParams;
    const scope = parseScope(sp);
    if ('error' in scope) return NextResponse.json({ error: scope.error }, { status: 400 });
    const today = todayVN();
    const parsedTo = parseYmd(sp.get('to'));
    let to = parsedTo ? toYmd(parsedTo) : today;
    if (to > today) to = today;
    const parsedFrom = parseYmd(sp.get('from'));
    let from: string;
    if (parsedFrom) {
      from = toYmd(parsedFrom);
    } else {
      const relStart = scope.mode === 'release' ? await releaseStartDate(cfg, scope.releases) : null;
      from = defaultCumulativeFrom(scope.mode, today, relStart ? null : await firstCreated(cfg, scope.base), relStart);
    }
    if (from > to) from = to;
    const rtl = await readyToLaunchIssues(cfg, scope.base);
    const points = await cumulativeBetween(cfg, scope.base, from, to, rtl);
    return NextResponse.json({ from, to, points });
  } catch (e) {
    return errorResponse(e);
  }
}
