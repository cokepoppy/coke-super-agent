import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import { createHttpServer } from './http.ts';
import { pool } from './db.ts';
import { config } from './config.ts';
import { migrate } from './migrate.ts';
import { seedLocalTenants } from './seed.ts';
import { encryptSandboxTrafficToken } from './token-crypto.ts';
import { dispatchDueProactiveRules, getProactiveTicketContext } from './proactive-store.ts';
import { getAgentWorkspaceContext } from './project-memory-store.ts';
import { getGitHubIssueTicketContext } from './github-source-store.ts';
import { hashPassword } from './password.ts';

after(async () => { await pool.end(); });

function cookie(response: Response): string {
  const header = response.headers.get('set-cookie') || '';
  const value = header.split(';', 1)[0];
  assert.match(value, /^csa_session=[A-Za-z0-9_-]{43}$/);
  return value;
}

test('local tenant tasks and persisted events stay isolated across demo accounts', async () => {
  const alphaPassword = process.env.CSA_TEST_PASSWORD_ALPHA || '';
  const betaPassword = process.env.CSA_TEST_PASSWORD_BETA || '';
  assert.ok(alphaPassword.length >= 10, 'external local env must provide the Alpha test password');
  assert.ok(betaPassword.length >= 10, 'external local env must provide the Beta test password');
  await migrate();
  await seedLocalTenants();

  const server = createHttpServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  const origin = 'http://127.0.0.1:' + address.port;
  let alphaCookie = '';
  let betaCookie = '';
  let tenantId = '';
  let runId = '';
  let threadId = '';
  let guardedRunId = '';
  let guardedThreadId = '';
  let guardedTenantId = '';
  let guardedUsername = '';
  let guardedCookie = '';

  async function doLogin(username: string, password: string): Promise<string> {
    const response = await fetch(origin + '/api/auth/login', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(response.status, 200);
    return cookie(response);
  }

  try {
    const edgeRequestId = 'a'.repeat(32);
    const correlatedHealth = await fetch(origin + '/health', { headers: { 'x-csa-edge-request-id': edgeRequestId } });
    assert.equal(correlatedHealth.status, 200);
    assert.equal(correlatedHealth.headers.get('x-csa-request-id'), edgeRequestId);

    alphaCookie = await doLogin('alice', alphaPassword);
    betaCookie = await doLogin('bob', betaPassword);

    const anonymousBrowserState = await fetch(origin + '/api/computer/browser');
    assert.equal(anonymousBrowserState.status, 401);
    const browserState = await fetch(origin + '/api/computer/browser', { headers: { cookie: alphaCookie } });
    assert.equal(browserState.status, 200);
    assert.deepEqual(await browserState.json(), { browserState: 'unavailable' });
    const browserRetryWithoutDesktop = await fetch(origin + '/api/computer/browser/retry', {
      method: 'POST',
      headers: { cookie: betaCookie, origin, 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(browserRetryWithoutDesktop.status, 409);
    const crossOriginBrowserRetry = await fetch(origin + '/api/computer/browser/retry', {
      method: 'POST',
      headers: { cookie: alphaCookie, origin: 'https://unrelated.example', 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(crossOriginBrowserRetry.status, 403);

    const anonymousNoVncClient = await fetch(origin + '/novnc/vnc.html');
    assert.equal(anonymousNoVncClient.status, 401);
    const noVncClient = await fetch(origin + '/novnc/vnc.html?autoconnect=true&resize=scale&path=%2Fapi%2Fcomputer%2Fdesktop%2Fwebsockify', { headers: { cookie: alphaCookie } });
    assert.equal(noVncClient.status, 200);
    assert.match(noVncClient.headers.get('content-type') || '', /^text\/html/);
    assert.match(await noVncClient.text(), /app\/ui\.js/);
    const noVncRuntime = await fetch(origin + '/novnc/core/rfb.js', { headers: { cookie: alphaCookie } });
    assert.equal(noVncRuntime.status, 200);
    assert.match(noVncRuntime.headers.get('content-type') || '', /^text\/javascript/);
    assert.ok(Number(noVncRuntime.headers.get('content-length')) > 0);
    const noVncAudio = await fetch(origin + '/novnc/app/sounds/bell.oga', { headers: { cookie: alphaCookie } });
    assert.equal(noVncAudio.status, 200);
    assert.equal(noVncAudio.headers.get('content-type'), 'audio/ogg');
    await Promise.all([noVncRuntime.body?.cancel(), noVncAudio.body?.cancel()]);

    const alphaSession = await fetch(origin + '/api/auth/session', { headers: { cookie: alphaCookie } });
    assert.equal(alphaSession.status, 200);
    tenantId = (await alphaSession.json() as { session: { tenant: { id: string } } }).session.tenant.id;
    const alphaBeforeResponse = await fetch(origin + '/api/tasks', { headers: { cookie: alphaCookie } });
    const betaBeforeResponse = await fetch(origin + '/api/tasks', { headers: { cookie: betaCookie } });
    const alphaBefore = (await alphaBeforeResponse.json() as { tasks: Array<{ id: string }> }).tasks;
    const betaBefore = (await betaBeforeResponse.json() as { tasks: Array<{ id: string }> }).tasks;

    const created = await fetch(origin + '/api/tasks', {
      method: 'POST',
      headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '在 Alpha 租户里保存一条隔离测试任务。' }),
    });
    assert.equal(created.status, 201);
    const task = (await created.json() as { task: { id: string; threadId: string; status: string } }).task;
    runId = task.id;
    threadId = task.threadId;
    assert.equal(task.status, 'queued');

    const alphaTasks = await fetch(origin + '/api/tasks', { headers: { cookie: alphaCookie } });
    assert.equal(alphaTasks.status, 200);
    const alphaTaskRows = (await alphaTasks.json() as { tasks: Array<{ id: string }> }).tasks;
    assert.equal(alphaTaskRows.length, alphaBefore.length + 1);
    assert.ok(alphaTaskRows.some(item => item.id === runId));

    const betaTasks = await fetch(origin + '/api/tasks', { headers: { cookie: betaCookie } });
    assert.equal(betaTasks.status, 200);
    const betaTaskRows = (await betaTasks.json() as { tasks: Array<{ id: string }> }).tasks;
    assert.deepEqual(betaTaskRows.map(item => item.id), betaBefore.map(item => item.id));
    assert.ok(!betaTaskRows.some(item => item.id === runId));

    const alphaActivityResponse = await fetch(origin + '/api/activity', { headers: { cookie: alphaCookie } });
    assert.equal(alphaActivityResponse.status, 200);
    const alphaActivity = (await alphaActivityResponse.json() as { items: Array<{ runId: string; event: { type: string } }>; nextCursor: number | null }).items;
    assert.ok(alphaActivity.some(item => item.runId === runId && item.event.type === 'queued'));
    assert.ok(!alphaActivity.some(item => item.runId === runId && item.event.type === 'debug'));

    const alphaDebugActivityResponse = await fetch(origin + '/api/activity?debug=1', { headers: { cookie: alphaCookie } });
    assert.equal(alphaDebugActivityResponse.status, 200);
    const alphaDebugActivity = (await alphaDebugActivityResponse.json() as { items: Array<{ runId: string; event: { type: string } }> }).items;
    assert.ok(alphaDebugActivity.some(item => item.runId === runId && item.event.type === 'debug'));

    const betaActivityResponse = await fetch(origin + '/api/activity?debug=1', { headers: { cookie: betaCookie } });
    assert.equal(betaActivityResponse.status, 200);
    const betaActivity = (await betaActivityResponse.json() as { items: Array<{ runId: string }> }).items;
    assert.ok(!betaActivity.some(item => item.runId === runId));

    const anonymousActivity = await fetch(origin + '/api/activity');
    assert.equal(anonymousActivity.status, 401);
    const invalidActivityCursor = await fetch(origin + '/api/activity?before=not-a-cursor', { headers: { cookie: alphaCookie } });
    assert.equal(invalidActivityCursor.status, 400);

    const crossTenantDetail = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId), { headers: { cookie: betaCookie } });
    assert.equal(crossTenantDetail.status, 404);

    const crossTenantArtifacts = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId) + '/artifacts', { headers: { cookie: betaCookie } });
    assert.equal(crossTenantArtifacts.status, 404);
    const crossTenantArtifactDownload = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId) + '/artifacts/download?path=agent-response.md', { headers: { cookie: betaCookie } });
    assert.equal(crossTenantArtifactDownload.status, 404);

    const anonymousDetail = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId));
    assert.equal(anonymousDetail.status, 401);
    const anonymousArtifacts = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId) + '/artifacts');
    assert.equal(anonymousArtifacts.status, 401);

    const invalidArtifactPath = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId) + '/artifacts/download?path=..%2F..%2Fetc%2Fpasswd', { headers: { cookie: alphaCookie } });
    assert.equal(invalidArtifactPath.status, 400);

    const aliceEvents = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId) + '/events', { headers: { cookie: alphaCookie } });
    assert.equal(aliceEvents.status, 200);
    assert.match(aliceEvents.headers.get('content-type') || '', /^text\/event-stream/);
    const reader = aliceEvents.body!.getReader();
    let eventText = '';
    for (let attempt = 0; attempt < 5 && !eventText.includes('"type":"queued"'); attempt += 1) {
      const part = await reader.read();
      if (part.done) break;
      eventText += new TextDecoder().decode(part.value);
    }
    await reader.cancel();
    assert.match(eventText, /"type":"queued"/);
    assert.match(eventText, /任务已保存/);

    const detailResponse = await fetch(origin + '/api/tasks/' + encodeURIComponent(runId), { headers: { cookie: alphaCookie } });
    assert.equal(detailResponse.status, 200);
    const detail = (await detailResponse.json() as { task: { prompt: string; events: unknown[] } }).task;
    assert.equal(detail.prompt, '在 Alpha 租户里保存一条隔离测试任务。');
    assert.equal(detail.events.length, 3);
    assert.equal((detail.events[1] as { sequence: number }).sequence, 2);
    assert.equal((detail.events[1] as { type: string }).type, 'debug');
    assert.equal((detail.events[1] as { payload: { stage: string } }).payload.stage, 'task.created');
    assert.equal((detail.events[2] as { payload: { stage: string } }).payload.stage, 'intent.project.unmatched');

    guardedTenantId = randomUUID();
    guardedUsername = 'routeguard-' + randomUUID().replaceAll('-', '').slice(0, 16);
    const guardedPassword = randomBytes(24).toString('base64url');
    await pool.execute('INSERT INTO tenants (id, slug, display_name) VALUES (?, ?, ?)', [guardedTenantId, 'routeguard-' + randomUUID().slice(0, 8), 'Project Route Guard Test']);
    await pool.execute(
      'INSERT INTO users (id, tenant_id, username, display_name, password_hash) VALUES (?, ?, ?, ?, ?)',
      [randomUUID(), guardedTenantId, guardedUsername, 'Route Guard Test', await hashPassword(guardedPassword)],
    );
    guardedCookie = await doLogin(guardedUsername, guardedPassword);
    const guardedResponse = await fetch(origin + '/api/tasks', {
      method: 'POST',
      headers: { cookie: guardedCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '请读取之前保存的项目记忆和偏好。' }),
    });
    assert.equal(guardedResponse.status, 201);
    const guardedTask = (await guardedResponse.json() as { task: { id: string; threadId: string; status: string } }).task;
    guardedRunId = guardedTask.id;
    guardedThreadId = guardedTask.threadId;
    assert.equal(guardedTask.status, 'done');
    const guardedDetailResponse = await fetch(origin + '/api/tasks/' + encodeURIComponent(guardedRunId), { headers: { cookie: guardedCookie } });
    assert.equal(guardedDetailResponse.status, 200);
    const guardedDetail = (await guardedDetailResponse.json() as { task: { events: Array<{ type: string; payload: Record<string, unknown> }> } }).task;
    assert.equal(guardedDetail.events.at(-2)?.type, 'debug');
    assert.equal(guardedDetail.events.at(-2)?.payload.stage, 'context.project-memory.guard');
    assert.equal(guardedDetail.events.at(-1)?.type, 'completed');
    assert.match(String(guardedDetail.events.at(-1)?.payload.message), /没有启动桌面、浏览器或终端工具/);
  } finally {
    if (runId && tenantId) await pool.execute('DELETE FROM runs WHERE id = ? AND tenant_id = ?', [runId, tenantId]);
    if (threadId && tenantId) await pool.execute('DELETE FROM threads WHERE id = ? AND tenant_id = ?', [threadId, tenantId]);
    if (guardedRunId && guardedTenantId) await pool.execute('DELETE FROM runs WHERE id = ? AND tenant_id = ?', [guardedRunId, guardedTenantId]);
    if (guardedThreadId && guardedTenantId) await pool.execute('DELETE FROM threads WHERE id = ? AND tenant_id = ?', [guardedThreadId, guardedTenantId]);
    for (const value of [alphaCookie, betaCookie, guardedCookie]) {
      if (value) {
        const response = await fetch(origin + '/api/auth/logout', { method: 'POST', headers: { cookie: value, origin, 'content-type': 'application/json' }, body: '{}' });
        assert.equal(response.status, 200);
      }
    }
    if (guardedUsername) await pool.execute('DELETE FROM users WHERE username = ?', [guardedUsername]);
    if (guardedTenantId) await pool.execute('DELETE FROM tenants WHERE id = ?', [guardedTenantId]);
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('proactive rules are tenant isolated and dispatch idempotent Observe and active Tickets', async () => {
  const alphaPassword = process.env.CSA_TEST_PASSWORD_ALPHA || '';
  const betaPassword = process.env.CSA_TEST_PASSWORD_BETA || '';
  assert.ok(alphaPassword.length >= 10, 'external local env must provide the Alpha test password');
  assert.ok(betaPassword.length >= 10, 'external local env must provide the Beta test password');
  await migrate();
  await seedLocalTenants();

  const server = createHttpServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${address.port}`;
  let alphaCookie = '';
  let betaCookie = '';
  let tenantId = '';
  const ruleIds: string[] = [];
  const runIds: string[] = [];
  const threadIds: string[] = [];

  async function doLogin(username: string, password: string): Promise<string> {
    const response = await fetch(`${origin}/api/auth/login`, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(response.status, 200);
    return cookie(response);
  }

  try {
    alphaCookie = await doLogin('alice', alphaPassword);
    betaCookie = await doLogin('bob', betaPassword);
    assert.equal((await fetch(`${origin}/api/proactive/rules`)).status, 401);
    const alphaSession = await fetch(`${origin}/api/auth/session`, { headers: { cookie: alphaCookie } });
    tenantId = (await alphaSession.json() as { session: { tenant: { id: string } } }).session.tenant.id;

    const crossOrigin = await fetch(`${origin}/api/proactive/rules`, {
      method: 'POST', headers: { cookie: alphaCookie, origin: 'https://unrelated.example', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'blocked', prompt: 'observe', intervalMinutes: 1 }),
    });
    assert.equal(crossOrigin.status, 403);

    const invalid = await fetch(`${origin}/api/proactive/rules`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'invalid', prompt: 'observe', intervalMinutes: 0, mode: 'active' }),
    });
    assert.equal(invalid.status, 400);

    for (const intervalMinutes of [true, false, null, '1']) {
      const invalidType = await fetch(`${origin}/api/proactive/rules`, {
        method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'invalid-type', prompt: 'observe', intervalMinutes }),
      });
      assert.equal(invalidType.status, 400, `intervalMinutes=${JSON.stringify(intervalMinutes)} must be rejected`);
    }

    const observeResponse = await fetch(`${origin}/api/proactive/rules`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Observe BSE page', prompt: 'Read the public rules page and report changes.', intervalMinutes: 1 }),
    });
    assert.equal(observeResponse.status, 201);
    const observeRule = (await observeResponse.json() as { rule: { id: string; mode: string; enabled: boolean } }).rule;
    ruleIds.push(observeRule.id);
    assert.equal(observeRule.mode, 'observe');
    assert.equal(observeRule.enabled, true);
    const betaRules = await fetch(`${origin}/api/proactive/rules`, { headers: { cookie: betaCookie } });
    assert.deepEqual((await betaRules.json() as { rules: unknown[] }).rules, []);
    const crossTenantPatch = await fetch(`${origin}/api/proactive/rules/${observeRule.id}`, {
      method: 'PATCH', headers: { cookie: betaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(crossTenantPatch.status, 404);

    const pause = await fetch(`${origin}/api/proactive/rules/${observeRule.id}`, {
      method: 'PATCH', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal((await pause.json() as { rule: { enabled: boolean } }).rule.enabled, false);
    const resume = await fetch(`${origin}/api/proactive/rules/${observeRule.id}`, {
      method: 'PATCH', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal((await resume.json() as { rule: { enabled: boolean } }).rule.enabled, true);

    await pool.execute('UPDATE proactive_rules SET next_run_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 2 SECOND) WHERE id = ? AND tenant_id = ?', [observeRule.id, tenantId]);
    const observed = await dispatchDueProactiveRules(new Date());
    assert.equal(observed.length, 1);
    assert.equal(observed[0]?.outcome, 'observed');
    assert.equal(observed[0]?.runId, undefined);

    const activeResponse = await fetch(`${origin}/api/proactive/rules`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Read BSE rules', prompt: 'Open the public BSE rule index and summarize the latest published rule title.', intervalMinutes: 1, mode: 'active' }),
    });
    assert.equal(activeResponse.status, 201);
    const activeRule = (await activeResponse.json() as { rule: { id: string; mode: string } }).rule;
    ruleIds.push(activeRule.id);
    assert.equal(activeRule.mode, 'active');
    await pool.execute('UPDATE proactive_rules SET next_run_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 2 SECOND) WHERE id = ? AND tenant_id = ?', [activeRule.id, tenantId]);
    const concurrent = await Promise.all([dispatchDueProactiveRules(new Date()), dispatchDueProactiveRules(new Date())]);
    const queued = concurrent.flat();
    assert.equal(queued.filter(item => item.ruleId === activeRule.id).length, 1);
    const ticket = queued.find(item => item.ruleId === activeRule.id);
    assert.equal(ticket?.outcome, 'queued');
    assert.ok(ticket?.runId);
    runIds.push(ticket!.runId!);
    const [runRows] = await pool.execute<RowDataPacket[]>('SELECT thread_id, status, prompt FROM runs WHERE id = ? AND tenant_id = ?', [ticket!.runId, tenantId]);
    assert.equal(runRows[0]?.status, 'queued');
    assert.equal(runRows[0]?.prompt, 'Open the public BSE rule index and summarize the latest published rule title.');
    threadIds.push(String(runRows[0]?.thread_id));
    const context = await getProactiveTicketContext(tenantId, ticket!.runId!);
    assert.equal(context?.ticketId, ticket?.occurrenceId);
    assert.equal(context?.ruleName, 'Read BSE rules');
    assert.equal(context?.source, 'schedule');
    const editRule = await fetch(`${origin}/api/proactive/rules/${activeRule.id}`, {
      method: 'PATCH', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Edited future rule', prompt: 'A later mandate.' }),
    });
    assert.equal(editRule.status, 200);
    const frozenContext = await getProactiveTicketContext(tenantId, ticket!.runId!);
    assert.equal(frozenContext?.ruleName, 'Read BSE rules');
    assert.equal(frozenContext?.mandate, 'Open the public BSE rule index and summarize the latest published rule title.');
    const deleteOutstanding = await fetch(`${origin}/api/proactive/rules/${activeRule.id}`, {
      method: 'DELETE', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(deleteOutstanding.status, 409);

    await pool.execute('UPDATE proactive_rules SET next_run_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ? AND tenant_id = ?', [activeRule.id, tenantId]);
    const skipped = await dispatchDueProactiveRules(new Date());
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0]?.ruleId, activeRule.id);
    assert.equal(skipped[0]?.outcome, 'skipped_busy');
    assert.equal(skipped[0]?.runId, undefined);

    const alphaList = await fetch(`${origin}/api/proactive/rules`, { headers: { cookie: alphaCookie } });
    const state = await alphaList.json() as { rules: Array<{ id: string }>; occurrences: Array<{ ruleId: string; outcome: string; runId: string | null }> };
    assert.equal(state.rules.length, 2);
    assert.ok(state.occurrences.some(item => item.ruleId === observeRule.id && item.outcome === 'observed'));
    assert.ok(state.occurrences.some(item => item.ruleId === activeRule.id && item.outcome === 'queued' && item.runId === ticket?.runId));
    assert.ok(state.occurrences.some(item => item.ruleId === activeRule.id && item.outcome === 'skipped_busy'));
  } finally {
    if (ruleIds.length) await pool.execute(`DELETE FROM proactive_rules WHERE tenant_id = ? AND id IN (${ruleIds.map(() => '?').join(',')})`, [tenantId, ...ruleIds]);
    if (runIds.length) await pool.execute(`DELETE FROM runs WHERE tenant_id = ? AND id IN (${runIds.map(() => '?').join(',')})`, [tenantId, ...runIds]);
    if (threadIds.length) await pool.execute(`DELETE FROM threads WHERE tenant_id = ? AND id IN (${threadIds.map(() => '?').join(',')})`, [tenantId, ...threadIds]);
    for (const value of [alphaCookie, betaCookie]) {
      if (value) await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { cookie: value, origin, 'content-type': 'application/json' }, body: '{}' });
    }
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('projects and user-curated memory stay tenant scoped and feed deterministic task routing', async () => {
  const alphaPassword = process.env.CSA_TEST_PASSWORD_ALPHA || '';
  const betaPassword = process.env.CSA_TEST_PASSWORD_BETA || '';
  assert.ok(alphaPassword.length >= 10, 'external local env must provide the Alpha test password');
  assert.ok(betaPassword.length >= 10, 'external local env must provide the Beta test password');
  await migrate();
  await seedLocalTenants();

  const server = createHttpServer();
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let alphaCookie = '';
  let betaCookie = '';
  let tenantId = '';
  const projectIds: string[] = [];
  const memoryIds: string[] = [];
  const runIds: string[] = [];
  const threadIds: string[] = [];

  async function doLogin(username: string, password: string): Promise<string> {
    const response = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(response.status, 200);
    return cookie(response);
  }

  try {
    alphaCookie = await doLogin('alice', alphaPassword);
    betaCookie = await doLogin('bob', betaPassword);
    assert.equal((await fetch(`${origin}/api/projects`)).status, 401);
    const session = await fetch(`${origin}/api/auth/session`, { headers: { cookie: alphaCookie } });
    tenantId = (await session.json() as { session: { tenant: { id: string } } }).session.tenant.id;

    const createdProject = await fetch(`${origin}/api/projects`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Coke Dots', description: 'Personal agent research', routingKeywords: ['dots', '云电脑'], repository: 'cokepoppy/coke-dots' }),
    });
    assert.equal(createdProject.status, 201);
    const project = (await createdProject.json() as { project: { id: string; name: string } }).project;
    projectIds.push(project.id);

    const createdMemory = await fetch(`${origin}/api/memories`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: project.id, title: 'Branch policy', content: 'Keep one feature branch open until it is tested and accepted.' }),
    });
    assert.equal(createdMemory.status, 201);
    const projectMemory = (await createdMemory.json() as { memory: { id: string } }).memory;
    memoryIds.push(projectMemory.id);
    const globalMemoryResponse = await fetch(`${origin}/api/memories`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: null, title: 'User preference', content: 'Prefer concise progress reports.' }),
    });
    assert.equal(globalMemoryResponse.status, 201);
    const globalMemory = (await globalMemoryResponse.json() as { memory: { id: string } }).memory;
    memoryIds.push(globalMemory.id);

    const betaState = await fetch(`${origin}/api/projects`, { headers: { cookie: betaCookie } });
    assert.deepEqual(await betaState.json(), { projects: [], memories: [] });
    const crossTenantMemoryEdit = await fetch(`${origin}/api/memories/${projectMemory.id}`, {
      method: 'PATCH', headers: { cookie: betaCookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ content: 'leak' }),
    });
    assert.equal(crossTenantMemoryEdit.status, 404);

    const taskResponse = await fetch(`${origin}/api/tasks`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ prompt: '研究 Coke Dots 的云电脑接口' }),
    });
    assert.equal(taskResponse.status, 201);
    const task = (await taskResponse.json() as { task: { id: string; threadId: string; projectId: string | null; projectName: string | null } }).task;
    runIds.push(task.id); threadIds.push(task.threadId);
    assert.equal(task.projectId, project.id);
    assert.equal(task.projectName, 'Coke Dots');
    const detail = await fetch(`${origin}/api/tasks/${task.id}`, { headers: { cookie: alphaCookie } });
    const events = (await detail.json() as { task: { events: Array<{ payload: { stage?: string } }> } }).task.events;
    assert.ok(events.some(event => event.payload.stage === 'intent.project.matched'));
    const context = await getAgentWorkspaceContext(tenantId, task.id);
    assert.equal(context?.project?.id, project.id);
    assert.deepEqual(context?.memories.map(item => item.id), [projectMemory.id, globalMemory.id]);

    const secondProjectResponse = await fetch(`${origin}/api/projects`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Coke Grok Bot', routingKeywords: ['dots'] }),
    });
    assert.equal(secondProjectResponse.status, 201);
    const secondProject = (await secondProjectResponse.json() as { project: { id: string } }).project;
    projectIds.push(secondProject.id);
    const ambiguousTaskResponse = await fetch(`${origin}/api/tasks`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ prompt: '比较 Coke Dots 和 Coke Grok Bot' }),
    });
    assert.equal(ambiguousTaskResponse.status, 201);
    const ambiguousTask = (await ambiguousTaskResponse.json() as { task: { id: string; threadId: string; projectId: string | null } }).task;
    runIds.push(ambiguousTask.id); threadIds.push(ambiguousTask.threadId);
    assert.equal(ambiguousTask.projectId, null);
    const ambiguousContext = await getAgentWorkspaceContext(tenantId, ambiguousTask.id);
    assert.equal(ambiguousContext?.project, null);
    assert.deepEqual(ambiguousContext?.memories.map(item => item.id), [globalMemory.id]);

    const updateMemoryResponse = await fetch(`${origin}/api/memories/${projectMemory.id}`, {
      method: 'PATCH', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ content: 'Use one feature branch and merge after acceptance.' }),
    });
    assert.equal(updateMemoryResponse.status, 200);
    assert.equal((await getAgentWorkspaceContext(tenantId, task.id))?.memories.find(item => item.id === projectMemory.id)?.content, 'Use one feature branch and merge after acceptance.');
    const deleteMemoryResponse = await fetch(`${origin}/api/memories/${projectMemory.id}`, { method: 'DELETE', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(deleteMemoryResponse.status, 200);
    memoryIds.splice(memoryIds.indexOf(projectMemory.id), 1);
    assert.ok(!(await getAgentWorkspaceContext(tenantId, task.id))?.memories.some(item => item.id === projectMemory.id));
  } finally {
    if (runIds.length) await pool.execute(`DELETE FROM runs WHERE tenant_id = ? AND id IN (${runIds.map(() => '?').join(',')})`, [tenantId, ...runIds]);
    if (threadIds.length) await pool.execute(`DELETE FROM threads WHERE tenant_id = ? AND id IN (${threadIds.map(() => '?').join(',')})`, [tenantId, ...threadIds]);
    if (memoryIds.length) await pool.execute(`DELETE FROM agent_memories WHERE tenant_id = ? AND id IN (${memoryIds.map(() => '?').join(',')})`, [tenantId, ...memoryIds]);
    if (projectIds.length) await pool.execute(`DELETE FROM agent_projects WHERE tenant_id = ? AND id IN (${projectIds.map(() => '?').join(',')})`, [tenantId, ...projectIds]);
    for (const value of [alphaCookie, betaCookie]) if (value) await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { cookie: value, origin, 'content-type': 'application/json' }, body: '{}' });
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('signed GitHub Issue webhooks enforce admission, deduplicate delivery, and resume one tenant Thread', async () => {
  const alphaPassword = process.env.CSA_TEST_PASSWORD_ALPHA || '';
  const betaPassword = process.env.CSA_TEST_PASSWORD_BETA || '';
  assert.ok(alphaPassword.length >= 10, 'external local env must provide the Alpha test password');
  assert.ok(betaPassword.length >= 10, 'external local env must provide the Beta test password');
  await migrate();
  await seedLocalTenants();

  const server = createHttpServer();
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let alphaCookie = '';
  let betaCookie = '';
  let tenantId = '';
  let sourceId = '';
  let webhookPath = '';
  let webhookSecret = '';
  const runIds: string[] = [];
  const threadIds: string[] = [];

  async function doLogin(username: string, password: string): Promise<string> {
    const response = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(response.status, 200);
    return cookie(response);
  }

  async function sendWebhook(eventType: string, deliveryId: string, payload: unknown, valid = true): Promise<Response> {
    const raw = Buffer.from(JSON.stringify(payload));
    const signature = `sha256=${createHmac('sha256', webhookSecret).update(raw).digest('hex')}`;
    return fetch(`${origin}${webhookPath}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-github-event': eventType, 'x-github-delivery': deliveryId,
        'x-hub-signature-256': valid ? signature : 'sha256=' + '0'.repeat(64),
      },
      body: raw,
    });
  }

  const issuePayload = (number: number, actor: string, body: string) => ({
    action: 'opened',
    repository: { full_name: 'cokepoppy/coke-super-agent' },
    sender: { login: actor },
    issue: { number, title: `Webhook integration issue ${number}`, body, html_url: `https://github.com/cokepoppy/coke-super-agent/issues/${number}` },
  });

  try {
    alphaCookie = await doLogin('alice', alphaPassword);
    betaCookie = await doLogin('bob', betaPassword);
    const session = await fetch(`${origin}/api/auth/session`, { headers: { cookie: alphaCookie } });
    tenantId = (await session.json() as { session: { tenant: { id: string } } }).session.tenant.id;
    const sourceResponse = await fetch(`${origin}/api/github-sources`, {
      method: 'POST', headers: { cookie: alphaCookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ repository: 'cokepoppy/coke-super-agent', agentLogin: 'csa-test-bot', allowedLogins: ['alice'], mode: 'active' }),
    });
    assert.equal(sourceResponse.status, 201);
    const created = await sourceResponse.json() as { source: { id: string }; webhookSecret: string; webhookPath: string };
    sourceId = created.source.id; webhookSecret = created.webhookSecret; webhookPath = created.webhookPath;
    assert.equal(webhookSecret.length, 64);
    const betaSources = await fetch(`${origin}/api/github-sources`, { headers: { cookie: betaCookie } });
    assert.deepEqual(await betaSources.json(), { sources: [], deliveries: [] });

    const invalidSignature = await sendWebhook('issues', randomUUID(), issuePayload(98001, 'alice', 'Please fix @csa-test-bot.'), false);
    assert.equal(invalidSignature.status, 401);

    const unallowed = await sendWebhook('issues', randomUUID(), issuePayload(98002, 'mallory', 'Please fix @csa-test-bot.'));
    assert.equal(unallowed.status, 202);
    assert.equal((await unallowed.json() as { outcome: string }).outcome, 'ignored_sender');

    const unaddressed = await sendWebhook('issues', randomUUID(), issuePayload(98003, 'alice', 'Please fix the issue.'));
    assert.equal((await unaddressed.json() as { outcome: string }).outcome, 'ignored_unaddressed');

    const deliveryId = randomUUID();
    const explicit = await sendWebhook('issues', deliveryId, issuePayload(98004, 'alice', 'Please fix this issue. @csa-test-bot'));
    assert.equal(explicit.status, 202);
    const explicitResult = await explicit.json() as { outcome: string; runId: string };
    assert.equal(explicitResult.outcome, 'queued');
    assert.ok(explicitResult.runId);
    runIds.push(explicitResult.runId);

    const repeated = await sendWebhook('issues', deliveryId, issuePayload(98004, 'alice', 'Please fix this issue. @csa-test-bot'));
    const repeatedResult = await repeated.json() as { duplicate: boolean; runId: string | null };
    assert.equal(repeatedResult.duplicate, true);
    assert.equal(repeatedResult.runId, null);

    const explicitTaskResponse = await fetch(`${origin}/api/tasks/${explicitResult.runId}`, { headers: { cookie: alphaCookie } });
    assert.equal(explicitTaskResponse.status, 200);
    const explicitTask = (await explicitTaskResponse.json() as { task: { threadId: string } }).task;
    threadIds.push(explicitTask.threadId);
    const betaTask = await fetch(`${origin}/api/tasks/${explicitResult.runId}`, { headers: { cookie: betaCookie } });
    assert.equal(betaTask.status, 404);

    const followupPayload = {
      action: 'created', repository: { full_name: 'cokepoppy/coke-super-agent' },
      sender: { login: 'github-actions[bot]' },
      issue: { number: 98004, title: 'Webhook integration issue 98004', body: 'Please fix this issue. @csa-test-bot', html_url: 'https://github.com/cokepoppy/coke-super-agent/issues/98004' },
      comment: { id: 1234, body: 'CI failed after the change. Please inspect this output.' },
    };
    const followup = await sendWebhook('issue_comment', randomUUID(), followupPayload);
    const followupResult = await followup.json() as { outcome: string; runId: string };
    assert.equal(followupResult.outcome, 'queued');
    runIds.push(followupResult.runId);
    const followupContext = await getGitHubIssueTicketContext(tenantId, followupResult.runId);
    assert.equal(followupContext?.admission, 'context');
    assert.equal(followupContext?.actor, 'github-actions[bot]');
    assert.match(followupContext?.mandate || '', /不得合并/);
    const followupTaskResponse = await fetch(`${origin}/api/tasks/${followupResult.runId}`, { headers: { cookie: alphaCookie } });
    const followupTask = (await followupTaskResponse.json() as { task: { threadId: string } }).task;
    assert.equal(followupTask.threadId, explicitTask.threadId);
  } finally {
    if (runIds.length) await pool.execute(`DELETE FROM runs WHERE tenant_id = ? AND id IN (${runIds.map(() => '?').join(',')})`, [tenantId, ...runIds]);
    if (threadIds.length) await pool.execute(`DELETE FROM threads WHERE tenant_id = ? AND id IN (${threadIds.map(() => '?').join(',')})`, [tenantId, ...threadIds]);
    if (sourceId) await pool.execute('DELETE FROM github_sources WHERE tenant_id = ? AND id = ?', [tenantId, sourceId]);
    for (const value of [alphaCookie, betaCookie]) if (value) await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { cookie: value, origin, 'content-type': 'application/json' }, body: '{}' });
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('a missing tenant VM keeps its identity and fails safely on repeated starts', async () => {
  const previousCube = { ...config.cube };
  const previousEncryptionKey = config.tokenEncryptionKey;
  const requests: string[] = [];
  const fakeCube = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ message: 'Sandbox not found' }));
  });
  const server = createHttpServer();
  let tenantId = '';
  let sessionCookie = '';
  let fixtureSandboxId = '';
  try {
    await new Promise<void>(resolve => fakeCube.listen(0, '127.0.0.1', resolve));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const cubeAddress = fakeCube.address() as AddressInfo;
    const address = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${address.port}`;
    config.cube.apiUrl = `http://127.0.0.1:${cubeAddress.port}`;
    config.cube.apiKey = '';
    config.cube.templateId = 'test-template';
    config.tokenEncryptionKey = randomBytes(32).toString('base64url');

    const login = await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: process.env.CSA_TEST_PASSWORD_ALPHA }),
    });
    assert.equal(login.status, 200);
    sessionCookie = cookie(login);
    const session = await fetch(`${origin}/api/auth/session`, { headers: { cookie: sessionCookie } });
    tenantId = (await session.json() as { session: { tenant: { id: string } } }).session.tenant.id;
    const sandboxId = `missing-${randomUUID()}`;
    const ciphertext = encryptSandboxTrafficToken('test-only-traffic-token');
    const [fixture] = await pool.execute(
      "UPDATE computers SET sandbox_id = ?, template_id = ?, cube_traffic_token_ciphertext = ?, state = 'running', desktop_state = 'ready', generation = 1 WHERE tenant_id = ? AND sandbox_id IS NULL AND state = 'not_created'",
      [sandboxId, 'test-template', ciphertext, tenantId],
    );
    assert.equal((fixture as { affectedRows: number }).affectedRows, 1);
    fixtureSandboxId = sandboxId;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(`${origin}/api/computer/start`, {
        method: 'POST',
        headers: { cookie: sessionCookie, origin, 'content-type': 'application/json' },
        body: '{}',
      });
      assert.equal(response.status, 409);
      assert.match((await response.json() as { error: string }).error, /工作区可能需要恢复.*未创建空白电脑/);
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT sandbox_id, cube_traffic_token_ciphertext, state, desktop_state FROM computers WHERE tenant_id = ?',
        [tenantId],
      );
      assert.equal(rows[0]?.sandbox_id, sandboxId);
      assert.equal(rows[0]?.cube_traffic_token_ciphertext, ciphertext);
      assert.equal(rows[0]?.state, 'failed');
      assert.equal(rows[0]?.desktop_state, 'failed');
    }
    assert.deepEqual(requests, [`GET /sandboxes/${sandboxId}`, `GET /sandboxes/${sandboxId}`]);
  } finally {
    if (tenantId && fixtureSandboxId) {
      await pool.execute(
        "UPDATE computers SET sandbox_id = NULL, template_id = NULL, cube_traffic_token_ciphertext = NULL, state = 'not_created', desktop_state = 'pending', desktop_updated_at = NULL, generation = 0 WHERE tenant_id = ? AND sandbox_id = ?",
        [tenantId, fixtureSandboxId],
      );
    }
    if (sessionCookie) {
      const address = server.address() as AddressInfo;
      const origin = `http://127.0.0.1:${address.port}`;
      await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { cookie: sessionCookie, origin } });
    }
    Object.assign(config.cube, previousCube);
    config.tokenEncryptionKey = previousEncryptionKey;
    server.closeAllConnections();
    fakeCube.closeAllConnections();
    await Promise.all([
      new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
      new Promise<void>((resolve, reject) => fakeCube.close(error => error ? reject(error) : resolve())),
    ]);
  }
});

test('an uncertain VM create retains its workspace and prevents a duplicate create', async () => {
  const previousCube = { ...config.cube };
  const previousEncryptionKey = config.tokenEncryptionKey;
  const helperDir = await mkdtemp(join(tmpdir(), 'csa-workspace-test-'));
  const helperPath = join(helperDir, 'fake-limactl');
  await writeFile(helperPath, '#!/bin/sh\n[ "$#" = 7 ] && [ "$6" = /usr/local/sbin/csa-ensure-tenant-workspace ] || exit 1\nprintf "/data/shared/csa-tenant-workspaces/%s\\n" "$7"\n', { mode: 0o700 });
  const requests: Array<{ method: string; path: string; body: string }> = [];
  const fakeCube = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      requests.push({ method: req.method || '', path: req.url || '', body });
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: 'test response after create dispatch' }));
    });
  });
  const server = createHttpServer();
  let tenantId = '';
  let sessionCookie = '';
  try {
    await new Promise<void>(resolve => fakeCube.listen(0, '127.0.0.1', resolve));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const cubeAddress = fakeCube.address() as AddressInfo;
    const address = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${address.port}`;
    config.cube.apiUrl = `http://127.0.0.1:${cubeAddress.port}`;
    config.cube.apiKey = '';
    config.cube.templateId = 'test-template';
    config.cube.workspaceMode = 'lima';
    config.cube.limaCommand = helperPath;
    config.tokenEncryptionKey = randomBytes(32).toString('base64url');
    const login = await fetch(`${origin}/api/auth/login`, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: process.env.CSA_TEST_PASSWORD_ALPHA }),
    });
    assert.equal(login.status, 200);
    sessionCookie = cookie(login);
    const session = await fetch(`${origin}/api/auth/session`, { headers: { cookie: sessionCookie } });
    tenantId = (await session.json() as { session: { tenant: { id: string } } }).session.tenant.id;

    const start = () => fetch(`${origin}/api/computer/start`, {
      method: 'POST', headers: { cookie: sessionCookie, origin, 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal((await start()).status, 502);
    const second = await start();
    assert.equal(second.status, 409);
    assert.match((await second.json() as { error: string }).error, /创建结果尚未确认.*暂停重复创建/);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.method, 'POST');
    assert.equal(requests[0]?.path, '/sandboxes');
    const payload = JSON.parse(requests[0]!.body) as { metadata: Record<string, string>; network: Record<string, unknown>; allow_internet_access?: boolean };
    assert.deepEqual(JSON.parse(payload.metadata['host-mount']!), [{ hostPath: `/data/shared/csa-tenant-workspaces/${tenantId}`, mountPath: '/workspace', readOnly: false }]);
    assert.deepEqual(payload.network, { allowPublicTraffic: false });
    assert.notEqual(payload.allow_internet_access, false);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT sandbox_id, create_pending, state FROM computers WHERE tenant_id = ?', [tenantId]);
    assert.equal(rows[0]?.sandbox_id, null);
    assert.equal(rows[0]?.create_pending, 1);
    assert.equal(rows[0]?.state, 'failed');
  } finally {
    if (tenantId) {
      await pool.execute(
        "UPDATE computers SET create_pending = FALSE, state = 'not_created', desktop_state = 'pending', desktop_updated_at = NULL, generation = 0 WHERE tenant_id = ? AND sandbox_id IS NULL AND generation = 1",
        [tenantId],
      );
    }
    if (sessionCookie) {
      const address = server.address() as AddressInfo;
      const origin = `http://127.0.0.1:${address.port}`;
      await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { cookie: sessionCookie, origin } });
    }
    Object.assign(config.cube, previousCube);
    config.tokenEncryptionKey = previousEncryptionKey;
    server.closeAllConnections();
    fakeCube.closeAllConnections();
    await Promise.all([
      new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
      new Promise<void>((resolve, reject) => fakeCube.close(error => error ? reject(error) : resolve())),
    ]);
    await unlink(helperPath);
    await rmdir(helperDir);
  }
});
