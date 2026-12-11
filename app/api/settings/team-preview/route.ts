import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, listProjects, teamProjectKeys } from '@/lib/jira';

export const dynamic = 'force-dynamic';

// Shows which projects a list of team emails resolves to, without saving anything.
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { emails?: string[] };
    const emails = Array.from(new Set((body?.emails ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))).slice(0, 200);
    const cfg = await getJiraConfig();
    const all = await listProjects(cfg);
    const team = await teamProjectKeys({ ...cfg, teamEmails: emails }, all);
    const byKey = new Map(all.map((p) => [p.key, p.name]));
    return NextResponse.json({
      source: team.source,
      matched: team.matched,
      requested: emails.length,
      projects: team.keys.map((k) => ({ key: k, name: byKey.get(k) ?? k })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
