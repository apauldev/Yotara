import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { API_TOKEN_SCOPES } from '@yotara/shared';
import { buildApp } from '../server.js';
import { db } from '../db/client.js';
import { apiTokens, calendarEvents, calendarSources, tasks, users } from '../db/schema.js';
import { getMcpAllowedHosts, getAppPackageVersion } from '../lib/mcp-config.js';
import { BEARER_UNAUTHORIZED_HEADER } from '../plugins/auth-required.js';
import { createApiTokenForOwner } from '../services/api-token-service.js';
import { createLabelForOwner } from '../services/label-service.js';
import { createProjectForOwner } from '../services/project-service.js';
import { createTaskForOwnerSync } from '../services/task-service.js';

const ROOT_VERSION = (
  JSON.parse(
    readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../../../package.json'),
      'utf8',
    ),
  ) as { version: string }
).version;

function parseMcpBody(contentType: string | undefined, body: string): Record<string, unknown> {
  if (contentType?.includes('text/event-stream')) {
    const dataLine = body.split(/\r?\n/).find((line) => line.startsWith('data:'));
    assert.ok(dataLine, `Expected SSE data line in response:\n${body}`);
    return JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;
  }
  return JSON.parse(body) as Record<string, unknown>;
}

function createUserWithFlag(mcpEnabled: boolean, timezone: string | null = 'Asia/Kolkata'): string {
  const id = randomUUID();
  const now = new Date();
  db.insert(users)
    .values({
      id,
      name: 'MCP Test User',
      email: `mcp-${id}@example.com`,
      emailVerified: true,
      mcpEnabled,
      timezone,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

async function callMcp(
  app: Awaited<ReturnType<typeof buildApp>>,
  token: string,
  payload: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
) {
  const res = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...extraHeaders,
    },
    payload,
  });
  return {
    res,
    json: res.body ? parseMcpBody(String(res.headers['content-type'] ?? ''), res.body) : null,
  };
}

async function withEnv(overrides: Record<string, string | undefined>, fn: () => Promise<void>) {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(overrides)) {
    saved[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

test('GET /config exposes mcpAvailable and getAppPackageVersion matches root package.json', async () => {
  await withEnv(
    {
      BETTER_AUTH_SECRET: 'test-secret-with-enough-entropy-1234567890',
      MCP_ENABLED: 'true',
      TRUSTED_ORIGINS: 'https://tasks.example.com',
      MCP_ALLOWED_HOSTS: '192.168.1.25, proxy.internal',
    },
    async () => {
      assert.equal(getAppPackageVersion(), ROOT_VERSION);
      const allowedHosts = new Set(getMcpAllowedHosts());
      assert.ok(allowedHosts.has('localhost'));
      assert.ok(allowedHosts.has('127.0.0.1'));
      assert.ok(allowedHosts.has('[::1]'));
      assert.ok(allowedHosts.has('tasks.example.com'));
      assert.ok(allowedHosts.has('192.168.1.25'));
      assert.ok(allowedHosts.has('proxy.internal'));

      const app = await buildApp();
      try {
        const resOn = await app.inject({ method: 'GET', url: '/config' });
        assert.equal(resOn.statusCode, 200);
        assert.equal(resOn.json().mcpAvailable, true);

        process.env['MCP_ENABLED'] = 'false';
        const resOff = await app.inject({ method: 'GET', url: '/config' });
        assert.equal(resOff.statusCode, 200);
        assert.equal(resOff.json().mcpAvailable, false);
      } finally {
        await app.close();
      }
    },
  );
});

test('/mcp enforces Bearer-only auth, security headers, Host/Origin, kill switch, mcpEnabled, 405, and rate limit', async () => {
  await withEnv(
    {
      BETTER_AUTH_SECRET: 'test-secret-with-enough-entropy-1234567890',
      MCP_ENABLED: 'true',
      MCP_RATE_LIMIT_MAX: '2',
      MCP_RATE_LIMIT_WINDOW_MINUTES: '1',
      TRUSTED_ORIGINS: 'https://tasks.example.com',
      MCP_ALLOWED_HOSTS: '192.168.1.50',
    },
    async () => {
      const app = await buildApp();
      try {
        const disabledUser = createUserWithFlag(false);
        const disabledToken = createApiTokenForOwner(disabledUser, {
          name: 'Disabled user token',
          scopes: ['tasks:read'],
        });
        const enabledUser = createUserWithFlag(true);
        const enabledToken = createApiTokenForOwner(enabledUser, {
          name: 'Enabled user token',
          scopes: ['tasks:read'],
        });

        // GET and DELETE return 405 in stateless mode.
        for (const method of ['GET', 'DELETE'] as const) {
          const methodRes = await app.inject({ method, url: '/mcp' });
          assert.equal(methodRes.statusCode, 405);
          assert.equal(methodRes.headers['allow'], 'POST');
        }

        // Unauthenticated request (or cookies only) returns 401 + WWW-Authenticate.
        const noAuth = await app.inject({ method: 'POST', url: '/mcp', payload: {} });
        assert.equal(noAuth.statusCode, 401);
        assert.equal(noAuth.headers['www-authenticate'], BEARER_UNAUTHORIZED_HEADER);

        const cookieOnly = await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { cookie: 'better-auth.session_token=fake-cookie' },
          payload: {},
        });
        assert.equal(cookieOnly.statusCode, 401);

        // Disallowed Host and Origin rejected (403); custom-domain & LAN Host allowed.
        const badHost = await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { host: 'evil.example', authorization: `Bearer ${enabledToken.secret}` },
          payload: {},
        });
        assert.equal(badHost.statusCode, 403);

        const badOrigin = await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: {
            origin: 'https://evil.example',
            authorization: `Bearer ${enabledToken.secret}`,
          },
          payload: {},
        });
        assert.equal(badOrigin.statusCode, 403);

        const lanHost = await callMcp(
          app,
          enabledToken.secret,
          {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2025-11-25',
              capabilities: {},
              clientInfo: { name: 'test', version: '1.0' },
            },
          },
          { host: '192.168.1.50:3000' },
        );
        assert.equal(lanHost.res.statusCode, 200);
        // Fastify onSend security headers preserved (no reply.hijack()).
        assert.equal(lanHost.res.headers['x-content-type-options'], 'nosniff');
        assert.equal(lanHost.res.headers['x-frame-options'], 'DENY');
        assert.equal(lanHost.res.headers['referrer-policy'], 'no-referrer');
        assert.ok(lanHost.res.headers['content-security-policy']);

        // Account mcpEnabled=false returns 403.
        const accountOff = await callMcp(app, disabledToken.secret, {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        });
        assert.equal(accountOff.res.statusCode, 403);

        // Second call for enabledToken succeeds; third hits per-token rate limit (429).
        const secondCall = await callMcp(
          app,
          enabledToken.secret,
          { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
          { host: 'tasks.example.com' },
        );
        assert.equal(secondCall.res.statusCode, 200);

        const rateLimited = await callMcp(app, enabledToken.secret, {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/list',
          params: {},
        });
        assert.equal(rateLimited.res.statusCode, 429);

        // Instance kill switch hides endpoint completely (404) for POST, GET, and DELETE.
        process.env['MCP_ENABLED'] = 'false';
        const killSwitch = await callMcp(app, enabledToken.secret, {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/list',
          params: {},
        });
        assert.equal(killSwitch.res.statusCode, 404);
        assert.equal((await app.inject({ method: 'GET', url: '/mcp' })).statusCode, 404);
        assert.equal((await app.inject({ method: 'DELETE', url: '/mcp' })).statusCode, 404);
      } finally {
        await app.close();
      }
    },
  );
});

test('/mcp negotiates 2025-06-18, 2025-11-25 (SSE) and 2026-07-28 (JSON), exposing all 19 annotated tools', async () => {
  await withEnv(
    {
      BETTER_AUTH_SECRET: 'test-secret-with-enough-entropy-1234567890',
      MCP_ENABLED: 'true',
      MCP_RATE_LIMIT_MAX: '200',
    },
    async () => {
      const app = await buildApp();
      try {
        const userId = createUserWithFlag(true);
        const token = createApiTokenForOwner(userId, {
          name: 'Proto test',
          scopes: [...API_TOKEN_SCOPES],
        });

        for (const protocolVersion of ['2025-06-18', '2025-11-25'] as const) {
          const { res, json } = await callMcp(app, token.secret, {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion,
              capabilities: {},
              clientInfo: { name: 'legacy-client', version: '1.0' },
            },
          });
          assert.equal(res.statusCode, 200);
          assert.match(String(res.headers['content-type']), /text\/event-stream|application\/json/);
          const result = (json?.['result'] ?? {}) as {
            protocolVersion?: string;
            serverInfo?: { name: string; version: string };
          };
          assert.equal(result.protocolVersion, protocolVersion);
          assert.deepEqual(result.serverInfo, { name: 'yotara', version: ROOT_VERSION });
        }

        // 2026-07-28 modern per-request envelope returns application/json and requires Mcp-Method/Mcp-Name.
        const modern = await callMcp(
          app,
          token.secret,
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/list',
            params: {
              _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientCapabilities': {},
              },
            },
          },
          {
            'mcp-protocol-version': '2026-07-28',
            'mcp-method': 'tools/list',
            'mcp-name': '',
          },
        );
        assert.equal(modern.res.statusCode, 200, `2026-07-28 error body: ${modern.res.body}`);
        assert.match(String(modern.res.headers['content-type']), /application\/json/);
        const tools =
          (
            modern.json?.['result'] as {
              tools?: Array<{ name: string; annotations?: Record<string, boolean> }>;
            }
          )?.tools ?? [];
        assert.equal(tools.length, 19);
        assert.equal(
          tools.some((t) => t.name === 'update_project'),
          true,
        );
        assert.equal(
          tools.some((t) => t.name === 'archive_task'),
          false,
        );

        const byName = new Map(tools.map((t) => [t.name, t]));
        assert.equal(byName.get('list_tasks')?.annotations?.['readOnlyHint'], true);
        assert.equal(byName.get('create_task')?.annotations?.['idempotentHint'], false);
        assert.equal(byName.get('complete_task')?.annotations?.['idempotentHint'], true);
        assert.equal(byName.get('trash_task')?.annotations?.['destructiveHint'], true);
        assert.equal(byName.get('restore_task')?.annotations?.['destructiveHint'], false);
        assert.equal(byName.get('restore_task')?.annotations?.['idempotentHint'], true);
        assert.equal(byName.get('update_project')?.annotations?.['idempotentHint'], true);
        assert.equal(byName.get('update_project')?.annotations?.['destructiveHint'], false);
      } finally {
        await app.close();
      }
    },
  );
});

test('/mcp enforces Option B scopes, strict create_task IDs, search redaction, prompts, calendar bounds, and trash/restore', async () => {
  await withEnv(
    {
      BETTER_AUTH_SECRET: 'test-secret-with-enough-entropy-1234567890',
      MCP_ENABLED: 'true',
      MCP_RATE_LIMIT_MAX: '200',
    },
    async () => {
      const app = await buildApp();
      try {
        const userId = createUserWithFlag(true, 'Asia/Kolkata');
        const otherUserId = createUserWithFlag(true, 'UTC');
        const fullToken = createApiTokenForOwner(userId, {
          name: 'Full',
          scopes: [...API_TOKEN_SCOPES],
        });
        const tasksReadOnly = createApiTokenForOwner(userId, {
          name: 'Tasks read only',
          scopes: ['tasks:read'],
        });
        const projectsOnly = createApiTokenForOwner(userId, {
          name: 'Projects only',
          scopes: ['projects:read'],
        });
        const calendarOnly = createApiTokenForOwner(userId, {
          name: 'Calendar only',
          scopes: ['calendar:read'],
        });

        const secretWord = `mcphidden${randomUUID().slice(0, 6)}`;
        const project = await createProjectForOwner(userId, { name: `${secretWord}-proj` });
        const label = await createLabelForOwner(userId, { name: `${secretWord}-lbl` });
        const foreignLabel = await createLabelForOwner(otherUserId, { name: 'Foreign label' });
        assert.ok(project && label && foreignLabel);

        const taskRow = createTaskForOwnerSync(userId, {
          title: `${secretWord} task`,
          projectId: project.id,
          labels: [label.id],
          simpleMode: true,
        });
        assert.ok(taskRow);

        const sourceId = randomUUID();
        const nowIso = new Date().toISOString();
        const today = '2026-12-29';
        db.insert(calendarSources)
          .values({
            id: sourceId,
            userId,
            name: 'Work Feed',
            urlCiphertext: 'ciphertext-never-leaked',
            urlHash: randomUUID(),
            color: 'teal',
            enabled: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();
        db.insert(calendarEvents)
          .values({
            id: randomUUID(),
            sourceId,
            userId,
            uid: randomUUID(),
            recurrenceId: '',
            summary: 'Secret Calendar Meeting',
            startAt: `${today}T09:00:00.000Z`,
            endAt: `${today}T10:00:00.000Z`,
            allDay: false,
            updatedAt: nowIso,
          })
          .run();

        const callTool = async (token: string, name: string, args: Record<string, unknown>) => {
          const { res, json } = await callMcp(app, token, {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          });
          assert.equal(res.statusCode, 200);
          return (json?.['result'] ?? {}) as {
            isError?: boolean;
            content?: Array<{ type: string; text: string }>;
          };
        };

        // Option B: missing scope returns isError: true naming the missing scope,
        // and does NOT bump lastUsedAt on the denied token.
        const deniedWrite = await callTool(tasksReadOnly.secret, 'create_task', {
          title: 'Blocked',
        });
        assert.equal(deniedWrite.isError, true);
        assert.match(deniedWrite.content?.[0]?.text ?? '', /tasks:write/);
        const [deniedRow] = db
          .select()
          .from(apiTokens)
          .where(eq(apiTokens.id, tasksReadOnly.token.id))
          .all();
        assert.equal(deniedRow?.lastUsedAt, null);

        // Authorized task read redacts projectId/sectionId/labels without projects:read/labels:read
        // and records lastUsedAt once scope authorization succeeds.
        const listTasksOnly = await callTool(tasksReadOnly.secret, 'list_tasks', {});
        assert.equal(listTasksOnly.isError, undefined);
        const listData = JSON.parse(listTasksOnly.content?.[0]?.text ?? '{}').data;
        const listedTask = listData.data.find((t: { id: string }) => t.id === taskRow.id);
        assert.ok(listedTask);
        assert.equal(listedTask.projectId, undefined);
        assert.deepEqual(listedTask.labels, []);
        const [usedRow] = db
          .select()
          .from(apiTokens)
          .where(eq(apiTokens.id, tasksReadOnly.token.id))
          .all();
        assert.ok(usedRow?.lastUsedAt);

        const getTaskOnly = await callTool(tasksReadOnly.secret, 'get_task', { id: taskRow.id });
        assert.equal(getTaskOnly.isError, undefined);
        const getTaskData = JSON.parse(getTaskOnly.content?.[0]?.text ?? '{}').data.task;
        assert.equal(getTaskData.projectId, undefined);
        assert.deepEqual(getTaskData.labels, []);

        // Write tool responses also redact projectId/sectionId/labels without read scopes.
        const tasksWriteOnly = createApiTokenForOwner(userId, {
          name: 'tasks-write-only',
          scopes: ['tasks:write'],
        });
        const createdWriteOnly = await callTool(tasksWriteOnly.secret, 'create_task', {
          title: 'Write-only task',
          projectId: project.id,
          labels: [label.id],
          simpleMode: true,
        });
        assert.equal(createdWriteOnly.isError, undefined);
        const createdData = JSON.parse(createdWriteOnly.content?.[0]?.text ?? '{}').data;
        assert.equal(createdData.projectId, undefined);
        assert.deepEqual(createdData.labels, []);

        // create_task rejects foreign label IDs and baseTaskId.
        const badLabel = await callTool(fullToken.secret, 'create_task', {
          title: 'Bad label',
          labels: [foreignLabel.id],
        });
        assert.equal(badLabel.isError, true);

        const badBaseTask = await callTool(fullToken.secret, 'create_task', {
          title: 'Bad base',
          baseTaskId: randomUUID(),
        });
        assert.equal(badBaseTask.isError, true);

        const blankTitle = await callTool(fullToken.secret, 'create_task', {
          title: '   ',
        });
        assert.equal(blankTitle.isError, true);

        const badDueDate = await callTool(fullToken.secret, 'create_task', {
          title: 'Bad date',
          dueDate: 'tomorrow',
        });
        assert.equal(badDueDate.isError, true);

        const badDueTime = await callTool(fullToken.secret, 'create_task', {
          title: 'Bad time',
          dueDate: '2026-12-30',
          dueTime: '25:99',
        });
        assert.equal(badDueTime.isError, true);

        // get_project_with_sections(includeTasks: true) requires tasks:read.
        const projDeniedTasks = await callTool(projectsOnly.secret, 'get_project_with_sections', {
          projectId: project.id,
          includeTasks: true,
        });
        assert.equal(projDeniedTasks.isError, true);
        assert.match(projDeniedTasks.content?.[0]?.text ?? '', /tasks:read/);

        // Search omits unauthorized sections at SQL layer.
        const searchRedacted = await callTool(tasksReadOnly.secret, 'search', {
          q: secretWord,
          completed: 'all',
        });
        assert.equal(searchRedacted.isError, undefined);
        const searchData = JSON.parse(searchRedacted.content?.[0]?.text ?? '{}').data;
        assert.equal(searchData.projects.length, 0);
        assert.equal(searchData.labels.length, 0);
        assert.equal(searchData.tasks[0].project, null);
        assert.deepEqual(searchData.tasks[0].task.labels, []);

        // get_overview only includes authorized sections.
        const overviewTasksOnly = await callTool(tasksReadOnly.secret, 'get_overview', {});
        const overviewData = JSON.parse(overviewTasksOnly.content?.[0]?.text ?? '{}').data;
        assert.ok('tasks' in overviewData);
        assert.equal('calendarEvents' in overviewData, false);
        assert.equal('projects' in overviewData, false);
        assert.equal('labels' in overviewData, false);

        // list_calendar_events bounds range (<= 62 days) and never leaks ICS ciphertext/URLs.
        const tooWide = await callTool(calendarOnly.secret, 'list_calendar_events', {
          from: '2026-01-01',
          to: '2026-04-01',
        });
        assert.equal(tooWide.isError, true);

        const calOk = await callTool(calendarOnly.secret, 'list_calendar_events', {
          from: today,
          to: today,
        });
        assert.equal(calOk.isError, undefined);
        const calText = calOk.content?.[0]?.text ?? '';
        assert.ok(calText.includes('Secret Calendar Meeting'));
        assert.equal(calText.includes('ciphertext-never-leaked'), false);

        // Prompts omit calendar events without calendar:read and block without tasks:read.
        const getPrompt = async (
          token: string,
          name: string,
          args: Record<string, string> = {},
        ) => {
          const { res, json } = await callMcp(app, token, {
            jsonrpc: '2.0',
            id: 1,
            method: 'prompts/get',
            params: { name, arguments: args },
          });
          assert.equal(res.statusCode, 200);
          return JSON.stringify(json?.['result'] ?? {});
        };
        const dailyNoCal = await getPrompt(tasksReadOnly.secret, 'daily_planning');
        assert.equal(dailyNoCal.includes('Secret Calendar Meeting'), false);
        const dailyCalOnly = await getPrompt(calendarOnly.secret, 'daily_planning');
        assert.ok(dailyCalOnly.includes('tasks:read'));
        const weeklyNoCal = await getPrompt(tasksReadOnly.secret, 'weekly_review');
        assert.equal(weeklyNoCal.includes('Secret Calendar Meeting'), false);
        const triage = await getPrompt(tasksReadOnly.secret, 'inbox_triage');
        assert.ok(triage.includes('UNTRUSTED DATA'));

        // trash_task & restore_task round-trip.
        const trashed = await callTool(fullToken.secret, 'trash_task', { id: taskRow.id });
        assert.equal(trashed.isError, undefined);
        const [trashedRow] = db.select().from(tasks).where(eq(tasks.id, taskRow.id)).all();
        assert.ok(trashedRow?.deletedAt);

        const restored = await callTool(fullToken.secret, 'restore_task', { id: taskRow.id });
        assert.equal(restored.isError, undefined);
        const [restoredRow] = db.select().from(tasks).where(eq(tasks.id, taskRow.id)).all();
        assert.equal(restoredRow?.deletedAt, null);

        // update_project requires projects:write and updates/clears fields cleanly.
        const deniedProjectUpdate = await callTool(tasksReadOnly.secret, 'update_project', {
          id: project.id,
          name: 'Blocked',
        });
        assert.equal(deniedProjectUpdate.isError, true);
        assert.match(deniedProjectUpdate.content?.[0]?.text ?? '', /projects:write/);

        const badTargetDate = await callTool(fullToken.secret, 'update_project', {
          id: project.id,
          targetDate: 'next-friday',
        });
        assert.equal(badTargetDate.isError, true);

        const updatedProj = await callTool(fullToken.secret, 'update_project', {
          id: project.id,
          description: 'Updated launch brief',
          targetDate: '2027-02-15',
        });
        assert.equal(updatedProj.isError, undefined);
        const updatedProjData = JSON.parse(updatedProj.content?.[0]?.text ?? '{}').data;
        assert.equal(updatedProjData.description, 'Updated launch brief');
        assert.equal(updatedProjData.targetDate, '2027-02-15');

        const ongoingProj = await callTool(fullToken.secret, 'update_project', {
          id: project.id,
          kind: 'ongoing',
        });
        assert.equal(ongoingProj.isError, undefined);
        const ongoingProjData = JSON.parse(ongoingProj.content?.[0]?.text ?? '{}').data;
        assert.equal(ongoingProjData.kind, 'ongoing');
        assert.equal(ongoingProjData.targetDate, undefined);

        const clearedDesc = await callTool(fullToken.secret, 'update_project', {
          id: project.id,
          description: null,
        });
        assert.equal(clearedDesc.isError, undefined);
        assert.equal(
          JSON.parse(clearedDesc.content?.[0]?.text ?? '{}').data.description,
          undefined,
        );

        // tasks:write-only tokens cannot probe existing task fields via empty or mutation updates.
        const emptyUpdate = await callTool(tasksWriteOnly.secret, 'update_task', {
          id: taskRow.id,
        });
        assert.equal(emptyUpdate.isError, true);

        const writeOnlyUpdate = await callTool(tasksWriteOnly.secret, 'update_task', {
          id: taskRow.id,
          priority: 'high',
        });
        assert.equal(writeOnlyUpdate.isError, undefined);
        const writeOnlyUpdateText = writeOnlyUpdate.content?.[0]?.text ?? '';
        assert.deepEqual(JSON.parse(writeOnlyUpdateText), {
          summary: 'Updated task.',
          data: { ok: true, id: taskRow.id },
        });
        assert.equal(writeOnlyUpdateText.includes(taskRow.title), false);

        const writeOnlyComplete = await callTool(tasksWriteOnly.secret, 'complete_task', {
          id: taskRow.id,
          tz: 'Asia/Kolkata',
        });
        assert.equal(writeOnlyComplete.isError, undefined);
        const writeOnlyCompleteText = writeOnlyComplete.content?.[0]?.text ?? '';
        assert.deepEqual(JSON.parse(writeOnlyCompleteText), {
          summary: 'Completed task.',
          data: { ok: true, id: taskRow.id },
        });
        assert.equal(writeOnlyCompleteText.includes(taskRow.title), false);

        const writeOnlyReopen = await callTool(tasksWriteOnly.secret, 'reopen_task', {
          id: taskRow.id,
          tz: 'Asia/Kolkata',
        });
        assert.equal(writeOnlyReopen.isError, undefined);
        const writeOnlyReopenText = writeOnlyReopen.content?.[0]?.text ?? '';
        assert.deepEqual(JSON.parse(writeOnlyReopenText), {
          summary: 'Reopened task.',
          data: { ok: true, id: taskRow.id },
        });
        assert.equal(writeOnlyReopenText.includes(taskRow.title), false);
      } finally {
        await app.close();
      }
    },
  );
});
