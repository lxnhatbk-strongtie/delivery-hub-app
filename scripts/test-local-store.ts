import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readSettings, writeSettings, removeSettingsToken, envToken, envSmartsheetToken, envDefaultSettings } from '../lib/settings-store';
import { clearCacheFor, encrypt, decrypt, jiraFetch } from '../lib/jira';
import {
  buildBadgedFaviconHref,
  countUnreadMentionGroups,
  DEFAULT_FAVICON_HREF,
  groupMentionsByIssue,
  isMentionGroupUnread,
  mentionSeenId,
  type Mention,
} from '../lib/mention-notifications';

async function testCacheInvalidation() {
  const cfg = { ownerKey: 'cache-test', baseUrl: 'https://example.atlassian.net', email: 'test@example.com', token: 'test' };
  const originalFetch = globalThis.fetch;
  let resolveOld!: (response: Response) => void;
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    if (calls === 1) return new Promise<Response>((resolve) => { resolveOld = resolve; });
    return Promise.resolve(Response.json({ value: 'fresh' }));
  };
  try {
    const oldRequest = jiraFetch<{ value: string }>(cfg, '/test');
    clearCacheFor(cfg.ownerKey);
    assert.equal((await jiraFetch<{ value: string }>(cfg, '/test')).value, 'fresh');
    resolveOld(Response.json({ value: 'stale' }));
    await oldRequest;
    assert.equal((await jiraFetch<{ value: string }>(cfg, '/test')).value, 'fresh');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearCacheFor(cfg.ownerKey);
  }
}

function testMentionGrouping() {
  const makeMention = (key: string, id: string, created: string): Mention => ({
    id,
    key,
    summary: `Summary ${key}`,
    status: 'In Progress',
    statusCategory: 'indeterminate',
    issueType: 'Task',
    project: key.split('-')[0],
    author: 'Tester',
    created,
    text: `Comment ${id}`,
  });

  // 10 mentions across 2 issues should produce 2 grouped notifications and unread count = 2.
  const mentions: Mention[] = [
    makeMention('SW-25', '101', '2026-12-09T01:00:00.000Z'),
    makeMention('SW-25', '102', '2026-12-09T02:00:00.000Z'),
    makeMention('SW-25', '103', '2026-12-09T03:00:00.000Z'),
    makeMention('SW-25', '104', '2026-12-09T04:00:00.000Z'),
    makeMention('SW-25', '105', '2026-12-09T05:00:00.000Z'),
    makeMention('SW-27', '201', '2026-12-09T01:30:00.000Z'),
    makeMention('SW-27', '202', '2026-12-09T02:30:00.000Z'),
    makeMention('SW-27', '203', '2026-12-09T03:30:00.000Z'),
    makeMention('SW-27', '204', '2026-12-09T04:30:00.000Z'),
    makeMention('SW-27', '205', '2026-12-09T06:00:00.000Z'),
  ];

  const groups = groupMentionsByIssue(mentions);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, 'SW-27');
  assert.equal(groups[0].latest.id, '205');
  assert.equal(groups[0].count, 5);
  assert.equal(groups[1].key, 'SW-25');
  assert.equal(groups[1].latest.id, '105');
  assert.equal(groups[1].count, 5);

  const emptySeen = new Set<string>();
  assert.equal(countUnreadMentionGroups(groups, emptySeen), 2);

  // Reading the latest mention on SW-27 marks SW-27 as read even if older comment IDs weren't stored.
  const seenOne = new Set<string>([mentionSeenId(groups[0].latest)]);
  assert.equal(isMentionGroupUnread(groups[0], seenOne), false);
  assert.equal(isMentionGroupUnread(groups[1], seenOne), true);
  assert.equal(countUnreadMentionGroups(groups, seenOne), 1);

  // A newer mention on an already-read issue makes it unread again.
  const withNewReply = [...mentions, makeMention('SW-27', '206', '2026-12-09T07:00:00.000Z')];
  const updatedGroups = groupMentionsByIssue(withNewReply);
  assert.equal(updatedGroups[0].key, 'SW-27');
  assert.equal(updatedGroups[0].latest.id, '206');
  assert.equal(updatedGroups[0].count, 6);
  assert.equal(countUnreadMentionGroups(updatedGroups, seenOne), 2);

  // App favicon badge URL generation.
  assert.equal(buildBadgedFaviconHref(0), DEFAULT_FAVICON_HREF);
  assert.equal(buildBadgedFaviconHref(-3), DEFAULT_FAVICON_HREF);
  const badge2 = buildBadgedFaviconHref(2);
  assert.ok(badge2.startsWith('data:image/svg+xml,'));
  assert.ok(decodeURIComponent(badge2).includes('>2</text>'));
  const badge120 = buildBadgedFaviconHref(120);
  assert.ok(decodeURIComponent(badge120).includes('>99+</text>'));
}

function testEnvDefaultSettings() {
  const prev = {
    JIRA_LOCAL_NO_DISK: process.env.JIRA_LOCAL_NO_DISK,
    JIRA_BASE_URL: process.env.JIRA_BASE_URL,
    JIRA_EMAIL: process.env.JIRA_EMAIL,
    PINNED_PROJECTS: process.env.PINNED_PROJECTS,
    SMARTSHEET_TOKEN: process.env.SMARTSHEET_TOKEN,
    SMARTSHEET_SHEETS: process.env.SMARTSHEET_SHEETS,
    TEAM_MEMBERS: process.env.TEAM_MEMBERS,
  };
  try {
    // When JIRA_LOCAL_NO_DISK=1, env defaults are ignored.
    process.env.JIRA_LOCAL_NO_DISK = '1';
    process.env.JIRA_BASE_URL = 'https://demo.atlassian.net/';
    process.env.SMARTSHEET_TOKEN = 'ss-secret';
    assert.equal(envDefaultSettings().baseUrl, '');
    assert.equal(envSmartsheetToken(), null);

    // When disk mode is enabled, env defaults are parsed from process.env (.env.local).
    process.env.JIRA_LOCAL_NO_DISK = '0';
    process.env.JIRA_BASE_URL = 'https://demo.atlassian.net/';
    process.env.JIRA_EMAIL = 'user@demo.com';
    process.env.PINNED_PROJECTS = 'alpha, beta, ALPHA';
    process.env.SMARTSHEET_SHEETS = JSON.stringify([
      { id: 'app1', name: 'App One', code: 'A1', sheetId: '1009318691661700', writeStatus: { done: 'Closed' } },
      { sheetId: 'invalid', name: 'Bad' },
    ]);
    process.env.TEAM_MEMBERS = 'alice@demo.com | Lead | HCMC; bob@demo.com; invalid-email';

    const d = envDefaultSettings();
    assert.equal(d.baseUrl, 'https://demo.atlassian.net');
    assert.equal(d.jiraEmail, 'user@demo.com');
    assert.deepEqual(d.pinnedProjects, ['ALPHA', 'BETA']);
    assert.equal(envSmartsheetToken(), 'ss-secret');
    assert.deepEqual(d.sheets, [{ sheetId: '1009318691661700', name: 'App One' }]);
    assert.equal(d.sheetApps[0].writeStatus.done, 'Closed');
    assert.deepEqual(d.teamEmails, ['alice@demo.com', 'bob@demo.com']);
    assert.deepEqual(d.teamProfiles, { 'alice@demo.com': { title: 'Lead', location: 'HCMC' } });

    // Delimited SMARTSHEET_SHEETS format also works.
    process.env.SMARTSHEET_SHEETS = '1272982522881924:Sheet A;6844029628376964:Sheet B';
    assert.deepEqual(envDefaultSettings().sheets, [
      { sheetId: '1272982522881924', name: 'Sheet A' },
      { sheetId: '6844029628376964', name: 'Sheet B' },
    ]);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function main() {
  process.env.JIRA_LOCAL_MODE = 'true';
  process.env.JIRA_LOCAL_NO_DISK = '1';
  process.env.DATABASE_URL = '';
  const key = 'local-test';
  assert.equal(await readSettings(key), null);
  const token = crypto.randomBytes(32).toString('hex');
  const data = { jiraEmail: 'test@example.com', baseUrl: 'https://example.atlassian.net', pinnedProjects: ['DEMO'] };
  await writeSettings(key, { ...data, tokenEncrypted: encrypt(token), tokenLast4: token.slice(-4) });
  assert.equal(decrypt((await readSettings(key))?.tokenEncrypted), token);
  await writeSettings(key, { ...data, pinnedProjects: ['OTHER'] });
  assert.equal(decrypt((await readSettings(key))?.tokenEncrypted), token);
  assert.deepEqual((await readSettings(key))?.pinnedProjects, ['OTHER']);
  assert.equal(await readSettings('other-user'), null);
  process.env.JIRA_API_TOKEN = token;
  assert.equal(envToken(), null);
  await removeSettingsToken(key);
  assert.equal((await readSettings(key))?.tokenEncrypted, null);
  assert.equal((await readSettings(key))?.tokenLast4, null);
  await testCacheInvalidation();
  testMentionGrouping();
  testEnvDefaultSettings();
  console.log('PASS: lưu/đọc/xóa trong bộ nhớ; cập nhật ghim giữ token; tách người dùng; đọc mặc định từ .env.local; không cần kết nối cơ sở dữ liệu.');
}
main().catch(() => { console.error('Kiểm tra chế độ local thất bại.'); process.exitCode = 1; });
