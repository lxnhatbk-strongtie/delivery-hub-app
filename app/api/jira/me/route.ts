import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const cfg = await getJiraConfig();
    const me = await jiraFetch<{ accountId?: string; displayName?: string; emailAddress?: string }>(cfg, '/rest/api/3/myself', { cacheable: true });
    return NextResponse.json({ accountId: me.accountId ?? '', displayName: me.displayName ?? '', email: me.emailAddress ?? cfg.email });
  } catch (e) {
    return errorResponse(e);
  }
}
