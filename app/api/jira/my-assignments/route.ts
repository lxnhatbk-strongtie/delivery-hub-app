import { NextResponse } from 'next/server';
import { errorResponse, getJiraConfig, searchIssues } from '@/lib/jira';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const cfg = await getJiraConfig();
    const issues = await searchIssues(
      cfg,
      'assignee CHANGED TO currentUser() AFTER -3m ORDER BY updated DESC',
      100,
      ['summary', 'project', 'updated', 'assignee'],
    );
    return NextResponse.json({
      issues: issues.map((issue) => ({ key: issue.key, summary: issue.summary, project: issue.project, updated: issue.updated })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
