import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, jiraFetch } from '@/lib/jira';

export const dynamic = 'force-dynamic';

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/i;
const PROJECT_PREFIX_RE = /^[A-Z][A-Z0-9_]{1,20}-?$/i;

type ParentItem = { key: string; summary: string };

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const q = (sp.get('q') ?? '').replace(/[\r\n\0]/g, ' ').trim().slice(0, 120);
    const project = (sp.get('project') ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    const exclude = (sp.get('exclude') ?? '').trim().toUpperCase();
    const isSubtask = sp.get('subtask') === '1';

    const cfg = await getJiraConfig();
    const typeFilter = isSubtask
      ? 'issuetype not in subTaskIssueTypes() AND issuetype != Epic'
      : 'issuetype = Epic';

    const seen = new Map<string, ParentItem>();
    const add = (key?: string, summary?: string) => {
      const k = (key ?? '').trim().toUpperCase();
      if (!k || k === exclude || seen.has(k)) return;
      seen.set(k, { key: k, summary: (summary ?? '').trim() });
    };

    if (!q) {
      const jql = project
        ? `project = "${project}" AND ${typeFilter} ORDER BY updated DESC`
        : `${typeFilter} ORDER BY updated DESC`;
      const res = await jiraFetch<{ issues?: { key?: string; fields?: { summary?: string } }[] }>(
        cfg,
        '/rest/api/3/search/jql',
        { method: 'POST', body: { jql, fields: ['summary'], maxResults: 50 }, cacheable: false },
      ).catch(() => ({ issues: [] }));
      for (const i of res?.issues ?? []) add(i.key, i.fields?.summary);
      return NextResponse.json({ parents: Array.from(seen.values()) }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const safeQ = q.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const jqlPromise = (() => {
      let jql: string;
      if (KEY_RE.test(q)) {
        jql = `key = "${q.toUpperCase()}" AND ${typeFilter}`;
      } else if (PROJECT_PREFIX_RE.test(q)) {
        const projKey = q.replace(/-$/, '').toUpperCase();
        jql = `project = "${projKey}" AND ${typeFilter} ORDER BY updated DESC`;
      } else {
        jql = `${typeFilter} AND summary ~ "${safeQ}" ORDER BY updated DESC`;
      }
      return jiraFetch<{ issues?: { key?: string; fields?: { summary?: string } }[] }>(
        cfg,
        '/rest/api/3/search/jql',
        { method: 'POST', body: { jql, fields: ['summary'], maxResults: 50 }, cacheable: false },
      ).catch(() => ({ issues: [] }));
    })();

    const pickerUrl = `/rest/api/3/issue/picker?query=${encodeURIComponent(q)}&currentJQL=${encodeURIComponent(typeFilter)}&showSubTasks=false`;
    const pickerPromise = jiraFetch<{ sections?: { issues?: { key?: string; summaryText?: string }[] }[] }>(
      cfg,
      pickerUrl,
      { cacheable: false },
    ).catch(() => ({ sections: [] }));

    const [jqlRes, pickerRes] = await Promise.all([jqlPromise, pickerPromise]);
    for (const i of jqlRes?.issues ?? []) add(i.key, i.fields?.summary);
    for (const section of pickerRes?.sections ?? []) {
      for (const i of section?.issues ?? []) add(i.key, i.summaryText);
    }

    return NextResponse.json({ parents: Array.from(seen.values()).slice(0, 50) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
