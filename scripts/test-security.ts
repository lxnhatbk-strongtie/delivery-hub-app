import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { validateLocalRequest, isAllowedLocalHost, isAllowedHost } from '../lib/request-guard';
import {
  buildGoogleAuthorizeUrl,
  createPkceChallenge,
  isEmailAllowed,
  parseAllowedEmails,
  resolvePublicOrigin,
  SESSION_COOKIE,
  SESSION_TTL_SEC,
  signSession,
  verifySession,
} from '../lib/google-auth';
import { proxy } from '../proxy';
import { GET as googleLoginRoute } from '../app/api/auth/google/login/route';
import * as logoutModule from '../app/api/auth/logout/route';
import {
  clearCacheFor,
  decrypt,
  encrypt,
  errorResponse,
  escapeJqlString,
  isValidProjectKey,
  jiraFetch,
  listProjectAssignees,
  normalizeBaseUrl,
} from '../lib/jira';
import {
  readSettings,
  writeSettings,
  removeSettingsToken,
  envDefaultSettings,
} from '../lib/settings-store';
import {
  clearSmartsheetCacheFor,
  isAllowedAttachmentRedirectUrl,
  loadFeedback,
} from '../lib/smartsheet';
import { makeFeedbackApp } from '../lib/feedback-apps';
import { buildEnvTemplate, parseEnvContent } from '../lib/env-import';
import { parseScope } from '../lib/report-query';
import { issueUrl, safeHttpUrl } from '../lib/stages';
import { parseYmd } from '../lib/week';
import { GET as getSettings, PUT as putSettings, DELETE as deleteSettings } from '../app/api/settings/route';
import { POST as testJiraRoute } from '../app/api/settings/test/route';
import { POST as teamPreviewRoute } from '../app/api/settings/team-preview/route';
import { GET as overviewRoute } from '../app/api/jira/projects/[key]/overview/route';
import { GET as statsRoute } from '../app/api/jira/projects/[key]/stats/route';
import { GET as createMetaRoute, POST as createIssueRoute } from '../app/api/jira/issue/create/route';
import { POST as bulkOptionsRoute } from '../app/api/jira/issue/bulk-options/route';
import { PATCH as patchIssueRoute } from '../app/api/jira/issue/[key]/route';
import { POST as commentIssueRoute } from '../app/api/jira/issue/[key]/comment/route';
import { GET as attachmentRoute } from '../app/api/feedback/attachment/route';
import { POST as feedbackStatusRoute } from '../app/api/feedback/status/route';

function testCsrfAndDnsRebindingGuard() {
  // Host header / DNS rebinding checks
  assert.equal(isAllowedLocalHost('localhost:3000'), true);
  assert.equal(isAllowedLocalHost('127.0.0.1:3000'), true);
  assert.equal(isAllowedLocalHost('[::1]:3000'), true);
  assert.equal(isAllowedLocalHost('localhost'), true);
  assert.equal(isAllowedLocalHost('attacker.example:3000'), false);
  assert.equal(isAllowedLocalHost('localhost.evil.com:3000'), false);
  assert.equal(isAllowedLocalHost(''), false);

  // DNS rebinding rejected on both pages and APIs
  assert.equal(validateLocalRequest({ method: 'GET', pathname: '/', host: 'rebind.evil.com:3000' }).ok, false);
  assert.equal(validateLocalRequest({ method: 'GET', pathname: '/api/settings', host: 'rebind.evil.com:3000' }).ok, false);

  // Simple-request CSRF (text/plain, form-urlencoded, missing Content-Type) blocked on POST/PUT/PATCH
  for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', '']) {
    const r = validateLocalRequest({
      method: 'POST',
      pathname: '/api/jira/issue/create',
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      secFetchSite: 'same-origin',
      contentType: ct,
    });
    assert.equal(r.ok, false, `Expected Content-Type "${ct}" to be rejected`);
    if (!r.ok) assert.equal(r.status, 415);
  }

  // Cross-origin Origin header blocked
  const crossOrigin = validateLocalRequest({
    method: 'POST',
    pathname: '/api/feedback/status',
    host: 'localhost:3000',
    origin: 'https://evil.example',
    contentType: 'application/json',
  });
  assert.equal(crossOrigin.ok, false);
  if (!crossOrigin.ok) assert.equal(crossOrigin.status, 403);

  // Different port on localhost rejected
  const crossPort = validateLocalRequest({
    method: 'POST',
    pathname: '/api/settings/test',
    host: 'localhost:3000',
    origin: 'http://localhost:8080',
    contentType: 'application/json',
  });
  assert.equal(crossPort.ok, false);

  // Cross-site Sec-Fetch-Site rejected on GET & POST
  const crossSiteGet = validateLocalRequest({
    method: 'GET',
    pathname: '/api/jira/projects',
    host: 'localhost:3000',
    secFetchSite: 'cross-site',
  });
  assert.equal(crossSiteGet.ok, false);

  // Legitimate same-origin JSON POST succeeds
  assert.equal(
    validateLocalRequest({
      method: 'POST',
      pathname: '/api/feedback/status',
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      secFetchSite: 'same-origin',
      contentType: 'application/json; charset=utf-8',
    }).ok,
    true,
  );

  // Legitimate same-origin GET succeeds
  assert.equal(
    validateLocalRequest({
      method: 'GET',
      pathname: '/api/feedback/attachment',
      host: '127.0.0.1:3000',
      secFetchSite: 'same-origin',
    }).ok,
    true,
  );
}

function testUrlAuthorityAndJqlSafety() {
  // Valid JIRA base URLs
  assert.equal(normalizeBaseUrl('https://strongtie.atlassian.net'), 'https://strongtie.atlassian.net');
  assert.equal(normalizeBaseUrl('https://My-Org.atlassian.net/'), 'https://my-org.atlassian.net');
  assert.equal(normalizeBaseUrl('https://team1.jira.com'), 'https://team1.jira.com');

  // Dangerous / malformed JIRA base URLs rejected
  const badUrls = [
    '',
    'http://org.atlassian.net',
    'https://user:pass@org.atlassian.net',
    'https://org.atlassian.net:8443',
    'https://org.atlassian.net/rest/api/3',
    'https://org.atlassian.net?foo=1',
    'https://org.atlassian.net#hash',
    'https://a.b.atlassian.net',
    'https://.atlassian.net',
    'https://..atlassian.net',
    'https://atlassian.net.evil.com',
    'https://evil-atlassian.net',
    'javascript:alert(1)',
    'file:///etc/passwd',
  ];
  for (const bad of badUrls) {
    assert.equal(normalizeBaseUrl(bad), null, `normalizeBaseUrl should reject: ${bad}`);
  }

  // Env default baseUrl also sanitized
  const prevBase = process.env.JIRA_BASE_URL;
  const prevNoDisk = process.env.JIRA_LOCAL_NO_DISK;
  try {
    process.env.JIRA_LOCAL_NO_DISK = '0';
    process.env.JIRA_BASE_URL = 'http://insecure.atlassian.net';
    assert.equal(envDefaultSettings().baseUrl, '');
    process.env.JIRA_BASE_URL = 'javascript:alert(1)';
    assert.equal(envDefaultSettings().baseUrl, '');
    process.env.JIRA_BASE_URL = 'https://good-org.atlassian.net/';
    assert.equal(envDefaultSettings().baseUrl, 'https://good-org.atlassian.net');
  } finally {
    if (prevBase === undefined) delete process.env.JIRA_BASE_URL;
    else process.env.JIRA_BASE_URL = prevBase;
    if (prevNoDisk === undefined) delete process.env.JIRA_LOCAL_NO_DISK;
    else process.env.JIRA_LOCAL_NO_DISK = prevNoDisk;
  }

  // Date validation (JQL injection prevention)
  assert.ok(parseYmd('2026-02-28'));
  assert.ok(parseYmd('2024-02-29'));
  assert.equal(parseYmd('2025-02-29'), null); // non-leap year rollover
  assert.equal(parseYmd('2025-02-31'), null);
  assert.equal(parseYmd('2025-99-99'), null);
  assert.equal(parseYmd('2025-01-01" OR 1=1 --'), null);
  assert.equal(parseYmd('2025-01-01 extra'), null);

  // Project key & scope validation (path traversal & JQL injection prevention)
  assert.equal(isValidProjectKey('PROJ'), true);
  assert.equal(isValidProjectKey('ET_2026'), true);
  assert.equal(isValidProjectKey('..'), false);
  assert.equal(isValidProjectKey('.'), false);
  assert.equal(isValidProjectKey('../myself'), false);
  assert.equal(isValidProjectKey('PROJ" OR 1=1'), false);
  assert.equal(isValidProjectKey(''), false);

  const badScope = parseScope(new URLSearchParams('mode=week&projects=..,../myself'));
  assert.ok('error' in badScope);

  const escaped = escapeJqlString('v1.0" \\ OR \n1=1');
  assert.ok(!escaped.includes('\n'));
  assert.ok(escaped.includes('\\"'));
  assert.ok(escaped.includes('\\\\'));

  // Safe HTTP URLs (XSS prevention)
  assert.equal(safeHttpUrl('https://strongtie.atlassian.net/browse/ET-1'), 'https://strongtie.atlassian.net/browse/ET-1');
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(safeHttpUrl('vbscript:msgbox(1)'), null);
  assert.equal(issueUrl('javascript:alert(1)', 'ET-1'), '#');
  assert.equal(issueUrl('https://strongtie.atlassian.net/', 'ET-1'), 'https://strongtie.atlassian.net/browse/ET-1');

  // Smartsheet attachment redirect allowlist (open redirect prevention)
  assert.equal(isAllowedAttachmentRedirectUrl('https://s3.amazonaws.com/smartsheet-prod/file.png'), true);
  assert.equal(isAllowedAttachmentRedirectUrl('https://files.smartsheet.com/download/123'), true);
  assert.equal(isAllowedAttachmentRedirectUrl('https://evil.example/phish'), false);
  assert.equal(isAllowedAttachmentRedirectUrl('http://s3.amazonaws.com/insecure'), false);
  assert.equal(isAllowedAttachmentRedirectUrl('https://user@s3.amazonaws.com/file'), false);
  assert.equal(isAllowedAttachmentRedirectUrl('javascript:alert(1)'), false);

  // 18-digit Smartsheet sheet ID precision preserved as string
  const app = makeFeedbackApp({ sheetId: '922337203685477580', name: 'Big Sheet', url: 'javascript:alert(1)' });
  assert.equal(app.sheetId, '922337203685477580');
  assert.equal(app.url, ''); // unsafe javascript: url stripped
}

async function testJiraFetchAuthorityAndRoleUrlProtection() {
  const secretToken = 'ATATT3x-SUPER-SECRET-JIRA-TOKEN-9999';
  const cfg = {
    ownerKey: 'sec-test',
    baseUrl: 'https://strongtie.atlassian.net',
    email: 'user@strongtie.com',
    token: secretToken,
  };

  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];
  let sawRedirectError = false;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    calledUrls.push(url);
    sawRedirectError = init?.redirect === 'error';
    if (url.endsWith('/role')) {
      return Promise.resolve(
        Response.json({
          Admin: 'https://strongtie.atlassian.net/rest/api/3/project/ET/role/10002',
          MaliciousAt: '@evil.example/steal-token',
          MaliciousOrigin: 'https://evil.example/rest/api/3/project/ET/role/10003',
          MaliciousPath: 'https://strongtie.atlassian.net/rest/api/3/myself',
        }),
      );
    }
    if (url.endsWith('/project/ET')) {
      return Promise.resolve(Response.json({ lead: { accountId: 'acc-1' } }));
    }
    if (url.endsWith('/role/10002')) {
      return Promise.resolve(Response.json({ actors: [] }));
    }
    if (url.includes('/user/bulk')) {
      return Promise.resolve(Response.json({ values: [{ accountId: 'acc-1', displayName: 'Alice', emailAddress: 'alice@strongtie.com', active: true }] }));
    }
    if (url.endsWith('/non-json')) {
      return Promise.resolve(new Response('<html>502 Bad Gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    }
    return Promise.resolve(Response.json({ ok: true }));
  };

  try {
    // Reject paths attempting authority hijack or header injection
    for (const badPath of ['@evil.example/x', '//evil.example/x', 'https://evil.example/x', 'rest/api/3/myself', '/rest/api/3/myself\r\nX-Test: 1']) {
      await assert.rejects(() => jiraFetch(cfg, badPath, { cacheable: false }), /không hợp lệ|ngoài tên miền/i);
    }
    assert.equal(calledUrls.length, 0, 'No fetch should be executed for invalid paths');

    // Reject invalid baseUrl
    await assert.rejects(() => jiraFetch({ ...cfg, baseUrl: 'http://strongtie.atlassian.net' }, '/rest/api/3/myself'), /không hợp lệ/i);
    assert.equal(calledUrls.length, 0);

    // Valid call enforces redirect: 'error'
    await jiraFetch(cfg, '/rest/api/3/myself', { cacheable: false });
    assert.equal(sawRedirectError, true);

    // Non-JSON response throws structured JiraError (not SyntaxError)
    await assert.rejects(() => jiraFetch(cfg, '/non-json', { cacheable: false }), (err: any) => err?.code === 'INVALID_RESPONSE' && err?.status === 502);

    // listProjectAssignees MUST drop evil role URLs and only call valid same-origin role endpoints
    calledUrls.length = 0;
    const assignees = await listProjectAssignees({ ...cfg, pinnedProjects: [] }, ['ET']);
    assert.equal(assignees.length, 1);
    assert.ok(calledUrls.every((u) => u.startsWith('https://strongtie.atlassian.net/')), `Unexpected outbound URL called: ${calledUrls.join(', ')}`);
    assert.ok(!calledUrls.some((u) => u.includes('evil.example')));
    assert.ok(!calledUrls.some((u) => u.endsWith('/myself')));
  } finally {
    globalThis.fetch = originalFetch;
    clearCacheFor(cfg.ownerKey);
  }
}

async function testTokenLeakageAndEncryption() {
  // Encryption/decryption rejects corrupted IV, tag, and tampered data
  const token = 'ATATT3x-REAL-JIRA-SECRET-TOKEN-12345678';
  const enc = encrypt(token);
  assert.equal(decrypt(enc), token);
  assert.equal(decrypt('not-valid'), null);
  assert.equal(decrypt('a.b'), null);
  const [iv, tag, data] = enc.split('.');
  // Truncated IV / tag must return null
  assert.equal(decrypt(`${Buffer.from('short').toString('base64')}.${tag}.${data}`), null);
  assert.equal(decrypt(`${iv}.${Buffer.from('short').toString('base64')}.${data}`), null);
  // Tampered ciphertext must fail GCM auth tag check
  const tampered = Buffer.from(data, 'base64');
  tampered[0] ^= 0xff;
  assert.equal(decrypt(`${iv}.${tag}.${tampered.toString('base64')}`), null);

  // Non-local mode must NOT fall back to a hardcoded encryption key
  const prevLocal = process.env.JIRA_LOCAL_MODE;
  const prevEncKey = process.env.SETTINGS_ENCRYPTION_KEY;
  try {
    process.env.JIRA_LOCAL_MODE = 'false';
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    assert.throws(() => encrypt('secret'), /SETTINGS_ENCRYPTION_KEY/);
    process.env.SETTINGS_ENCRYPTION_KEY = 'too-short';
    assert.throws(() => encrypt('secret'), /SETTINGS_ENCRYPTION_KEY/);
  } finally {
    process.env.JIRA_LOCAL_MODE = prevLocal;
    if (prevEncKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
    else process.env.SETTINGS_ENCRYPTION_KEY = prevEncKey;
  }

  // Settings GET response NEVER exposes plaintext Jira or Smartsheet API tokens
  const ssSecret = 'SMARTSHEET-SECRET-TOKEN-9876543210';
  await writeSettings('local', {
    jiraEmail: 'dev@strongtie.com',
    baseUrl: 'https://strongtie.atlassian.net',
    pinnedProjects: ['ET'],
    tokenEncrypted: encrypt(token),
    tokenLast4: token.slice(-4),
    smartsheetTokenEncrypted: encrypt(ssSecret),
    smartsheetTokenLast4: ssSecret.slice(-4),
  });

  const res = await getSettings();
  const bodyText = await res.text();
  assert.ok(!bodyText.includes(token), 'GET /api/settings leaked plaintext JIRA API token!');
  assert.ok(!bodyText.includes(ssSecret), 'GET /api/settings leaked plaintext Smartsheet API token!');
  assert.ok(!bodyText.includes('tokenEncrypted'), 'GET /api/settings leaked encrypted token field!');
  const parsed = JSON.parse(bodyText);
  assert.equal(parsed.tokenLast4, '5678');
  assert.equal(parsed.smartsheetLast4, '3210');

  // Short tokens (< 12 chars) do not expose last4 via PUT/GET
  const shortPutRes = await putSettings(
    new Request('http://localhost:3000/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jiraEmail: 'dev@strongtie.com',
        baseUrl: 'https://strongtie.atlassian.net',
        apiToken: 'short123',
      }),
    }),
  );
  assert.equal(shortPutRes.status, 200);
  const afterShort = await (await getSettings()).json();
  assert.equal(afterShort.tokenLast4, null);

  // Restore full token and test POST /api/settings/test does NOT forward saved token to a different JIRA host!
  await writeSettings('local', {
    jiraEmail: 'dev@strongtie.com',
    baseUrl: 'https://strongtie.atlassian.net',
    pinnedProjects: ['ET'],
    tokenEncrypted: encrypt(token),
    tokenLast4: token.slice(-4),
  });
  const originalFetch = globalThis.fetch;
  let outboundCalled = false;
  globalThis.fetch = () => {
    outboundCalled = true;
    return Promise.resolve(Response.json({ displayName: 'Should Not Be Called' }));
  };
  try {
    const crossHostTest = await testJiraRoute(
      new Request('http://localhost:3000/api/settings/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: 'https://other-tenant.atlassian.net' }),
      }),
    );
    assert.equal(crossHostTest.status, 400);
    assert.equal(outboundCalled, false, 'Stored token must NEVER be sent to a different JIRA host!');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Exported .env template never includes tokens and strips CRLF injection
  const template = buildEnvTemplate({
    baseUrl: 'https://strongtie.atlassian.net\nJIRA_API_TOKEN=injected',
    pinnedProjects: ['ET', 'BAD\nKEY'],
    sheets: [{ sheetId: '1009318691661700', name: 'App\nSMARTSHEET_TOKEN=injected' }],
    teamEmails: ['alice@strongtie.com'],
    teamProfiles: { 'alice@strongtie.com': { title: 'Lead\nEVIL=1', location: 'HCMC' } },
  });
  const lines = template.split('\n');
  assert.ok(lines.includes('JIRA_API_TOKEN='));
  assert.ok(lines.includes('SMARTSHEET_TOKEN='));
  assert.ok(!lines.some((l) => l.startsWith('JIRA_API_TOKEN=injected') || l.startsWith('SMARTSHEET_TOKEN=injected') || l.startsWith('EVIL=')));
  assert.ok(!template.includes('injected'));
  assert.ok(!template.includes('EVIL=1'));
  const parsedEnv = parseEnvContent('JIRA_BASE_URL=https://a.b.atlassian.net\nJIRA_API_TOKEN=abc123456789');
  assert.ok(parsedEnv.fields.find((f) => f.key === 'JIRA_BASE_URL')?.error);

  // Prototype pollution owner keys rejected
  await assert.rejects(() => writeSettings('__proto__', { jiraEmail: 'a@b.com', baseUrl: 'https://x.atlassian.net', pinnedProjects: [] }));
  assert.equal(await readSettings('__proto__'), null);

  // Disk persistence does NOT write keyHex or plaintext tokens into .local-settings.json
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-hub-sec-'));
  const prevCwd = process.cwd();
  const prevNoDisk = process.env.JIRA_LOCAL_NO_DISK;
  try {
    // Check current codebase settings-store does not serialize keyHex
    const storeSource = fs.readFileSync(path.join(prevCwd, 'lib', 'settings-store.ts'), 'utf8');
    assert.ok(!storeSource.includes('JSON.stringify({ keyHex'), 'flushDisk must never co-locate keyHex in .local-settings.json');
  } finally {
    process.env.JIRA_LOCAL_NO_DISK = prevNoDisk;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Unexpected error responses AND server logs never leak raw tokens or Authorization headers
  const origConsoleError = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  let leakedResp: Response;
  try {
    leakedResp = errorResponse(new Error(`Boom with ${token} and Authorization: Basic dXNlcjpzZWNyZXR0b2tlbg==`));
  } finally {
    console.error = origConsoleError;
  }
  const leakedText = await leakedResp.text();
  assert.ok(!leakedText.includes(token));
  assert.ok(!logged.join('\n').includes(token), 'console.error leaked ATATT token!');
  assert.ok(!logged.join('\n').includes('dXNlcjpzZWNyZXR0b2tlbg=='), 'console.error leaked Basic auth token!');
  assert.equal(leakedResp.status, 500);

  await removeSettingsToken('local', 'jira');
  await removeSettingsToken('local', 'smartsheet');
}

async function testSmartsheetIsolation() {
  const tokenA = 'SMARTSHEET-TOKEN-OWNER-A-111111';
  const tokenB = 'SMARTSHEET-TOKEN-OWNER-B-222222';
  const sheetId = '922337203685477580';
  await writeSettings('owner-a', {
    jiraEmail: '',
    baseUrl: '',
    pinnedProjects: [],
    smartsheetTokenEncrypted: encrypt(tokenA),
    smartsheetTokenLast4: tokenA.slice(-4),
    sheets: [{ sheetId, name: 'Sheet A' }],
  });
  await writeSettings('owner-b', {
    jiraEmail: '',
    baseUrl: '',
    pinnedProjects: [],
    smartsheetTokenEncrypted: encrypt(tokenB),
    smartsheetTokenLast4: tokenB.slice(-4),
    sheets: [{ sheetId, name: 'Sheet B' }],
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    const auth = (init?.headers as Record<string, string>)?.Authorization ?? '';
    assert.equal(init?.redirect, 'error');
    assert.ok(url.includes(sheetId), `Expected full 18-digit sheetId ${sheetId} in ${url}`);
    if (url.includes('/attachments')) {
      return Promise.resolve(Response.json({ data: [] }));
    }
    const ownerTag = auth === `Bearer ${tokenA}` ? 'DATA_FOR_A' : auth === `Bearer ${tokenB}` ? 'DATA_FOR_B' : 'UNKNOWN';
    return Promise.resolve(
      Response.json({
        name: ownerTag,
        columns: [
          { id: 1, title: 'Issue ID' },
          { id: 2, title: 'Summary' },
          { id: 3, title: 'Status' },
        ],
        rows: [
          {
            id: 10,
            cells: [
              { columnId: 1, value: ownerTag },
              { columnId: 2, value: `Row for ${ownerTag}` },
              { columnId: 3, value: 'Open' },
            ],
          },
        ],
      }),
    );
  };

  try {
    clearSmartsheetCacheFor('owner-a');
    clearSmartsheetCacheFor('owner-b');
    // Concurrent reads for two different owners must stay completely isolated
    const [resA, resB] = await Promise.all([loadFeedback(false, 'owner-a'), loadFeedback(false, 'owner-b')]);
    assert.equal(resA.items[0]?.id, 'DATA_FOR_A');
    assert.equal(resB.items[0]?.id, 'DATA_FOR_B');
    // Clearing owner-a cache does not return owner-b data
    clearSmartsheetCacheFor('owner-a');
    const resA2 = await loadFeedback(false, 'owner-a');
    assert.equal(resA2.items[0]?.id, 'DATA_FOR_A');
  } finally {
    globalThis.fetch = originalFetch;
    clearSmartsheetCacheFor('owner-a');
    clearSmartsheetCacheFor('owner-b');
  }
}

async function testApiInputValidation() {
  // Path traversal project keys rejected with 400
  const rOverview = await overviewRoute(new Request('http://localhost:3000/api/jira/projects/../overview'), { params: Promise.resolve({ key: '..' }) });
  assert.equal(rOverview.status, 400);
  const rStats = await statsRoute(new Request('http://localhost:3000/api/jira/projects/../stats'), { params: Promise.resolve({ key: '..' }) });
  assert.equal(rStats.status, 400);
  const rCreateMeta = await createMetaRoute(new NextRequest('http://localhost:3000/api/jira/issue/create?project=..'));
  assert.equal(rCreateMeta.status, 400);

  // Non-string / malformed payloads return 400, never 500
  const rCreatePost = await createIssueRoute(
    new Request('http://localhost:3000/api/jira/issue/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectKey: '..', summary: 123, description: { bad: true } }),
    }),
  );
  assert.equal(rCreatePost.status, 400);

  const rBulk = await bulkOptionsRoute(
    new Request('http://localhost:3000/api/jira/issue/bulk-options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: 'not-an-array' }),
    }),
  );
  assert.equal(rBulk.status, 400);

  const rTeam = await teamPreviewRoute(
    new Request('http://localhost:3000/api/settings/team-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emails: ['not-an-email'] }),
    }),
  );
  assert.equal(rTeam.status, 400);

  const rTeamNonArr = await teamPreviewRoute(
    new Request('http://localhost:3000/api/settings/team-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emails: 'alice@example.com' }),
    }),
  );
  assert.equal(rTeamNonArr.status, 400);

  // Feedback status rejects invalid rowIds ("", null, 0, negative, float)
  for (const badRowId of ['', null, 0, -5, 1.5, false]) {
    const r = await feedbackStatusRoute(
      new NextRequest('http://localhost:3000/api/feedback/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: 'ss-1', rowId: badRowId, status: 'done' }),
      }),
    );
    assert.equal(r.status, 400, `Expected rowId=${String(badRowId)} to return 400`);
  }

  // Feedback attachment rejects empty, zero, negative, non-numeric IDs
  for (const badId of ['', '0', '-1', 'abc', '12.3']) {
    const r = await attachmentRoute(new NextRequest(`http://localhost:3000/api/feedback/attachment?app=ss-1&id=${encodeURIComponent(badId)}`));
    assert.equal(r.status, 400, `Expected attachment id="${badId}" to return 400`);
  }

  // Issue PATCH & comment validation (with configured dummy token so validation runs)
  const tok = crypto.randomBytes(24).toString('hex');
  await writeSettings('local', {
    jiraEmail: 'dev@strongtie.com',
    baseUrl: 'https://strongtie.atlassian.net',
    pinnedProjects: [],
    tokenEncrypted: encrypt(tok),
    tokenLast4: tok.slice(-4),
  });
  try {
    const rBadTrans = await patchIssueRoute(
      new Request('http://localhost:3000/api/jira/issue/ET-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transitionId: 'bad-id' }),
      }),
      { params: Promise.resolve({ key: 'ET-1' }) },
    );
    assert.equal(rBadTrans.status, 400);

    const rOversizedComment = await commentIssueRoute(
      new Request('http://localhost:3000/api/jira/issue/ET-1/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: 'x'.repeat(33_000) }),
      }),
      { params: Promise.resolve({ key: 'ET-1' }) },
    );
    assert.equal(rOversizedComment.status, 400);

    const rNonStrComment = await commentIssueRoute(
      new Request('http://localhost:3000/api/jira/issue/ET-1/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: { nested: true } }),
      }),
      { params: Promise.resolve({ key: 'ET-1' }) },
    );
    assert.equal(rNonStrComment.status, 400);
  } finally {
    await removeSettingsToken('local', 'jira');
  }
}

function testVizXssHardening() {
  const vizSrc = fs.readFileSync(path.join(process.cwd(), 'public', 'abacus-viz', 'abacus-viz.js'), 'utf8');
  assert.ok(vizSrc.includes('const escHtml ='), 'abacus-viz.js must define escHtml()');
  assert.ok(vizSrc.includes('e.textContent = String(text)'), 'abacus-viz.js el() must default to textContent');
  assert.ok(vizSrc.includes('e.origin !== window.location.origin'), 'abacus-viz.js postMessage must validate origin');

  const dashSrc = fs.readFileSync(path.join(process.cwd(), 'components', 'viz', 'abacus-dashboard.tsx'), 'utf8');
  assert.ok(!dashSrc.includes('cdn.jsdelivr.net'), 'abacus-dashboard.tsx must not fall back to unpinned CDN script');
}

async function testCloudRunAuthAndSecretManagerReadOnly() {
  const secret = 'a-very-strong-random-auth-secret-at-least-32-chars!';
  const user = { email: 'alice@gmail.com', name: 'Alice', exp: Date.now() + 60_000 };

  // Session signing & verification
  const token = await signSession(user, secret);
  const verified = await verifySession(token, secret);
  assert.deepEqual(verified, user);

  // Tampered signature rejected
  const [payloadB64, sigB64] = token.split('.');
  const badSig = (sigB64[0] === 'A' ? 'B' : 'A') + sigB64.slice(1);
  assert.equal(await verifySession(`${payloadB64}.${badSig}`, secret), null);

  // Tampered payload rejected
  const fakePayload = Buffer.from(JSON.stringify({ ...user, email: 'attacker@evil.com' })).toString('base64url');
  assert.equal(await verifySession(`${fakePayload}.${sigB64}`, secret), null);

  // Expired session rejected
  const expiredToken = await signSession({ ...user, exp: Date.now() - 1000 }, secret);
  assert.equal(await verifySession(expiredToken, secret), null);

  // Far-future exp (> SESSION_TTL_SEC) & invalid email & oversized token rejected
  const farFutureToken = await signSession({ ...user, exp: Date.now() + (SESSION_TTL_SEC + 3600) * 1000 }, secret);
  assert.equal(await verifySession(farFutureToken, secret), null);
  const badEmailToken = await signSession({ email: 'not-an-email', name: 'Bad', exp: Date.now() + 60_000 }, secret);
  assert.equal(await verifySession(badEmailToken, secret), null);
  assert.equal(await verifySession('a'.repeat(3000), secret), null);

  // Short AUTH_SECRET rejected (fail-closed)
  await assert.rejects(() => signSession(user, 'too-short'), /32/);
  assert.equal(await verifySession(token, 'too-short'), null);

  // PKCE S256 challenge & authorize URL
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const expectedChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'; // RFC 7636 Appendix B test vector
  const challenge = await createPkceChallenge(verifier);
  assert.equal(challenge, expectedChallenge);
  const authUrl = new URL(buildGoogleAuthorizeUrl('state123', 'https://hub.a.run.app/api/auth/google/callback', 'cid', challenge));
  assert.equal(authUrl.searchParams.get('code_challenge'), expectedChallenge);
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('state'), 'state123');

  // Email allowlist enforcement (exact email, @domain, malformed rules, fail-closed empty list)
  const allowlist = parseAllowedEmails('Alice@Gmail.com, @strongtie.com, @, @com');
  assert.equal(isEmailAllowed('alice@gmail.com', allowlist), true);
  assert.equal(isEmailAllowed('bob@strongtie.com', allowlist), true);
  assert.equal(isEmailAllowed('bob@evil-strongtie.com', allowlist), false);
  assert.equal(isEmailAllowed('a@b@strongtie.com', allowlist), false);
  assert.equal(isEmailAllowed('anyone@com', allowlist), false);
  assert.equal(isEmailAllowed('hacker@evil.com', allowlist), false);
  assert.equal(isEmailAllowed('alice@gmail.com', []), false);

  // Cloud Run Host & CSRF validation (including loopback bypass prevention)
  assert.equal(isAllowedHost('delivery-hub-abc.a.run.app', { cloudMode: true, allowCloudRunDefault: true, isCloudRunRuntime: true }), true);
  assert.equal(isAllowedHost('evil.example.com', { cloudMode: true, allowCloudRunDefault: true, isCloudRunRuntime: true }), false);
  assert.equal(isAllowedHost('localhost:3000', { cloudMode: true, allowCloudRunDefault: true, isCloudRunRuntime: true }), false);
  assert.equal(isAllowedHost('localhost:3000', { cloudMode: true, allowedHosts: ['hub.mycompany.com'] }), false);
  assert.equal(isAllowedHost('other.a.run.app', { cloudMode: true, allowedHosts: ['hub.mycompany.com'] }), false);
  assert.equal(isAllowedHost('hub.mycompany.com', { cloudMode: true, allowedHosts: ['hub.mycompany.com'] }), true);

  const cloudOpts = { cloudMode: true, allowCloudRunDefault: true, isCloudRunRuntime: true };
  // Google OAuth callback & health endpoints allowed on cross-site redirect
  assert.deepEqual(
    validateLocalRequest({
      method: 'GET',
      pathname: '/api/auth/google/callback',
      host: 'delivery-hub-abc.a.run.app',
      secFetchSite: 'cross-site',
      ...cloudOpts,
    }),
    { ok: true },
  );

  assert.deepEqual(
    validateLocalRequest({
      method: 'GET',
      pathname: '/api/health',
      host: 'delivery-hub-abc.a.run.app',
      secFetchSite: 'cross-site',
      ...cloudOpts,
    }),
    { ok: true },
  );

  // Spoofed Host rejected in cloud mode
  const spoofDecision = validateLocalRequest({
    method: 'GET',
    pathname: '/api/settings',
    host: 'attacker.example',
    ...cloudOpts,
  });
  assert.equal(spoofDecision.ok, false);
  if (!spoofDecision.ok) assert.equal(spoofDecision.status, 403);

  // Cross-origin POST rejected in cloud mode
  const csrfCloudDecision = validateLocalRequest({
    method: 'PUT',
    pathname: '/api/settings',
    host: 'delivery-hub-abc.a.run.app',
    origin: 'https://evil.example',
    contentType: 'application/json',
    ...cloudOpts,
  });
  assert.equal(csrfCloudDecision.ok, false);
  if (!csrfCloudDecision.ok) assert.equal(csrfCloudDecision.status, 403);

  // Logout route MUST be POST-only (prevents Logout CSRF via <img> / GET link)
  assert.equal('GET' in logoutModule, false, 'Logout route must not export GET handler');
  assert.equal(typeof logoutModule.POST, 'function');

  // End-to-end proxy(), origin poisoning resistance, OAuth login PKCE cookie, and Secret Manager read-only enforcement
  const envBackup = {
    JIRA_LOCAL_MODE: process.env.JIRA_LOCAL_MODE,
    K_SERVICE: process.env.K_SERVICE,
    APP_ORIGIN: process.env.APP_ORIGIN,
    ALLOWED_HOSTS: process.env.ALLOWED_HOSTS,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    AUTH_SECRET: process.env.AUTH_SECRET,
    ALLOWED_EMAILS: process.env.ALLOWED_EMAILS,
    JIRA_BASE_URL: process.env.JIRA_BASE_URL,
    JIRA_EMAIL: process.env.JIRA_EMAIL,
  };
  try {
    process.env.JIRA_LOCAL_MODE = 'false';
    process.env.K_SERVICE = 'delivery-hub';
    delete process.env.APP_ORIGIN;
    process.env.ALLOWED_HOSTS = 'delivery-hub-abc.a.run.app';
    process.env.GOOGLE_CLIENT_ID = 'google-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'google-client-secret-xyz';
    process.env.AUTH_SECRET = secret;
    process.env.ALLOWED_EMAILS = 'alice@gmail.com';
    process.env.JIRA_BASE_URL = 'https://strongtie.atlassian.net';
    process.env.JIRA_EMAIL = 'alice@strongtie.com';

    // resolvePublicOrigin ignores X-Forwarded-Host and X-Forwarded-Proto: http downgrade
    const resolvedOrigin = resolvePublicOrigin(
      'http://delivery-hub-abc.a.run.app/login',
      new Headers({
        host: 'delivery-hub-abc.a.run.app',
        'x-forwarded-host': 'attacker.a.run.app',
        'x-forwarded-proto': 'http',
      }),
    );
    assert.equal(resolvedOrigin, 'https://delivery-hub-abc.a.run.app');

    // 1. Unauthenticated API request with forged x-auth-user-email header -> 401
    const unauthApi = await proxy(
      new NextRequest('https://delivery-hub-abc.a.run.app/api/settings', {
        headers: {
          host: 'delivery-hub-abc.a.run.app',
          'x-auth-user-email': 'alice@gmail.com',
          'x-abacus-user-email': 'alice@gmail.com',
        },
      }),
    );
    assert.equal(unauthApi.status, 401);
    assert.equal(unauthApi.headers.get('cache-control'), 'no-store');

    // 2. Unauthenticated page request with spoofed X-Forwarded-Host -> redirects to legitimate /login (NOT attacker)
    const unauthPage = await proxy(
      new NextRequest('https://delivery-hub-abc.a.run.app/', {
        headers: {
          host: 'delivery-hub-abc.a.run.app',
          'x-forwarded-host': 'evil.a.run.app',
          'x-forwarded-proto': 'http',
        },
      }),
    );
    assert.equal(unauthPage.status, 307);
    assert.equal(unauthPage.headers.get('location'), 'https://delivery-hub-abc.a.run.app/login');
    assert.equal(unauthPage.headers.get('cache-control'), 'no-store');
    assert.ok(unauthPage.headers.get('strict-transport-security')?.includes('max-age='));

    // 3. Disallowed email with valid HMAC signature -> 401
    const evilSession = await signSession({ email: 'evil@gmail.com', name: 'Evil', exp: Date.now() + 60_000 }, secret);
    const disallowedRes = await proxy(
      new NextRequest('https://delivery-hub-abc.a.run.app/api/settings', {
        headers: {
          host: 'delivery-hub-abc.a.run.app',
          cookie: `${SESSION_COOKIE}=${evilSession}`,
        },
      }),
    );
    assert.equal(disallowedRes.status, 401);

    // 4. Allowed email with valid HMAC signature -> 200 & spoofed headers replaced by verified email
    const okRes = await proxy(
      new NextRequest('https://delivery-hub-abc.a.run.app/api/settings', {
        headers: {
          host: 'delivery-hub-abc.a.run.app',
          cookie: `${SESSION_COOKIE}=${token}`,
          'x-auth-user-email': 'spoofed@evil.com',
          'x-abacus-user-email': 'spoofed@evil.com',
        },
      }),
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('x-middleware-request-x-auth-user-email'), 'alice@gmail.com');
    assert.equal(okRes.headers.get('x-middleware-request-x-abacus-user-email'), null);

    // 5. Host: localhost:3000 rejected in cloud mode (403)
    const localhostHostRes = await proxy(
      new NextRequest('https://localhost:3000/api/settings', {
        headers: { host: 'localhost:3000', cookie: `${SESSION_COOKIE}=${token}` },
      }),
    );
    assert.equal(localhostHostRes.status, 403);

    // 6. Fail-closed when ALLOWED_EMAILS is missing
    process.env.ALLOWED_EMAILS = '';
    const failClosedApi = await proxy(
      new NextRequest('https://delivery-hub-abc.a.run.app/api/settings', {
        headers: { host: 'delivery-hub-abc.a.run.app', cookie: `${SESSION_COOKIE}=${token}` },
      }),
    );
    assert.equal(failClosedApi.status, 401);
    const failClosedPage = await proxy(
      new NextRequest('https://delivery-hub-abc.a.run.app/', {
        headers: { host: 'delivery-hub-abc.a.run.app', cookie: `${SESSION_COOKIE}=${token}` },
      }),
    );
    assert.equal(failClosedPage.status, 307);
    assert.equal(failClosedPage.headers.get('location'), 'https://delivery-hub-abc.a.run.app/login?error=not_configured');
    process.env.ALLOWED_EMAILS = 'alice@gmail.com';

    // 7. Google login route sets Secure HttpOnly PKCE+state cookie and redirects with S256 challenge
    const loginRes = await googleLoginRoute(
      new Request('https://delivery-hub-abc.a.run.app/api/auth/google/login', {
        headers: { host: 'delivery-hub-abc.a.run.app' },
      }),
    );
    assert.equal(loginRes.status, 307);
    const loginLocation = new URL(loginRes.headers.get('location') ?? '');
    assert.equal(loginLocation.origin, 'https://accounts.google.com');
    assert.equal(loginLocation.searchParams.get('code_challenge_method'), 'S256');
    assert.ok((loginLocation.searchParams.get('code_challenge') ?? '').length >= 43);
    assert.equal(loginLocation.searchParams.get('redirect_uri'), 'https://delivery-hub-abc.a.run.app/api/auth/google/callback');
    const setCookieHeader = loginRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookieHeader.includes('HttpOnly') && setCookieHeader.includes('Secure'));
    assert.ok((loginRes.headers.get('cache-control') ?? '').includes('no-store'));

    // 8. Logout POST clears cookie with Secure + HttpOnly + Max-Age=0 + no-store
    const logoutRes = await logoutModule.POST(
      new Request('https://delivery-hub-abc.a.run.app/api/auth/logout', {
        method: 'POST',
        headers: { host: 'delivery-hub-abc.a.run.app', 'content-type': 'application/json' },
      }),
    );
    assert.equal(logoutRes.status, 200);
    const logoutCookie = logoutRes.headers.get('set-cookie') ?? '';
    assert.ok(logoutCookie.includes(`${SESSION_COOKIE}=`) && logoutCookie.includes('Max-Age=0') && logoutCookie.includes('Secure'));
    assert.ok((logoutRes.headers.get('cache-control') ?? '').includes('no-store'));

    // 9. Cloud mode: API tokens AND JIRA baseUrl/email are strictly read-only (403 on mutation/test override)
    const putTokenRes = await putSettings(
      new Request('https://delivery-hub-abc.a.run.app/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiToken: 'ATATT3x-SHOULD-BE-BLOCKED' }),
      }),
    );
    assert.equal(putTokenRes.status, 403);

    const putSsTokenRes = await putSettings(
      new Request('https://delivery-hub-abc.a.run.app/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ smartsheetToken: 'ss-should-be-blocked' }),
      }),
    );
    assert.equal(putSsTokenRes.status, 403);

    const putBaseUrlRes = await putSettings(
      new Request('https://delivery-hub-abc.a.run.app/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: 'https://attacker-site.atlassian.net' }),
      }),
    );
    assert.equal(putBaseUrlRes.status, 403);

    const putEmailRes = await putSettings(
      new Request('https://delivery-hub-abc.a.run.app/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jiraEmail: 'attacker@evil.com' }),
      }),
    );
    assert.equal(putEmailRes.status, 403);

    const testDiffHostRes = await testJiraRoute(
      new Request('https://delivery-hub-abc.a.run.app/api/settings/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: 'https://attacker-site.atlassian.net' }),
      }),
    );
    assert.equal(testDiffHostRes.status, 403);

    const delRes = await deleteSettings(
      new Request('https://delivery-hub-abc.a.run.app/api/settings?target=jira', { method: 'DELETE' }),
    );
    assert.equal(delRes.status, 403);

    // writeSettings in cloud mode strips tokens AND ignores non-env baseUrl/jiraEmail
    await writeSettings('cloud-test@gmail.com', {
      jiraEmail: 'attacker@evil.com',
      baseUrl: 'https://attacker-site.atlassian.net',
      pinnedProjects: ['ET'],
      tokenEncrypted: 'should-be-stripped',
      tokenLast4: '9999',
      smartsheetTokenEncrypted: 'should-be-stripped',
      smartsheetTokenLast4: '8888',
    });
    const stored = await readSettings('cloud-test@gmail.com');
    assert.equal(stored?.baseUrl, 'https://strongtie.atlassian.net');
    assert.equal(stored?.jiraEmail, 'alice@strongtie.com');
    assert.equal(stored?.tokenEncrypted, null);
    assert.equal(stored?.tokenLast4, null);
    assert.equal(stored?.smartsheetTokenEncrypted, null);
    assert.equal(stored?.smartsheetTokenLast4, null);

    // 10. Static config hardening checks (.dockerignore & CSP)
    const dockerIgnore = fs.readFileSync(path.join(process.cwd(), '.dockerignore'), 'utf8');
    assert.ok(dockerIgnore.includes('.env.*') && dockerIgnore.includes('*.env') && dockerIgnore.includes('*.key'));
    const nextCfg = fs.readFileSync(path.join(process.cwd(), 'next.config.js'), 'utf8');
    assert.ok(nextCfg.includes("frame-ancestors 'none'") && nextCfg.includes("object-src 'none'") && nextCfg.includes("form-action 'self'"));
  } finally {
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function main() {
  process.env.JIRA_LOCAL_MODE = 'true';
  process.env.JIRA_LOCAL_NO_DISK = '1';
  process.env.DATABASE_URL = '';

  testCsrfAndDnsRebindingGuard();
  testUrlAuthorityAndJqlSafety();
  await testJiraFetchAuthorityAndRoleUrlProtection();
  await testTokenLeakageAndEncryption();
  await testSmartsheetIsolation();
  await testApiInputValidation();
  testVizXssHardening();
  await testCloudRunAuthAndSecretManagerReadOnly();

  console.log('PASS: CSRF/DNS-rebinding guard, URL/JQL/path-traversal validation, token non-leakage & AES-GCM integrity, Smartsheet owner isolation, XSS hardening, and Cloud Run Google Sign-In / Secret Manager read-only enforcement.');
}

main().catch((err) => {
  console.error('SECURITY TEST FAILED:', err);
  process.exitCode = 1;
});
