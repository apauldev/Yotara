import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import {
  autoMapCsvColumns,
  buildPresetCsvMapping,
  buildYotaraCsvExportRows,
  compileExternalCsvImport,
  detectCsvDelimiter,
  detectCsvImportPreset,
  disambiguateCsvHeaders,
  escapeCsvCell,
  getYotaraCsvColumns,
  parseCsvTable,
  parseYotaraCsvImport,
  type Label,
  type Project,
  type ProjectSection,
  type Task,
  type YotaraImportResult,
} from '@yotara/shared';

function serializeCsv(
  rows: ReturnType<typeof buildYotaraCsvExportRows>,
  columns: ReturnType<typeof getYotaraCsvColumns>,
): string {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const body = rows.map((row) =>
    columns.map((c) => escapeCsvCell(String(row[c.key] ?? ''))).join(','),
  );
  return '\uFEFF' + [header, ...body].join('\r\n');
}

async function createAuthedApp() {
  const dbFile = join(tmpdir(), `yotara-import-test-${randomUUID()}.db`);
  process.env['DATABASE_URL'] = dbFile;
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  process.env['APP_BASE_URL'] = 'http://localhost:3000';
  process.env['NODE_ENV'] = 'test';
  process.env['IMPORT_RATE_LIMIT_MAX'] = '2';
  process.env['IMPORT_RATE_LIMIT_WINDOW_MINUTES'] = '15';

  const { buildApp } = await import('../server.js');
  const app = await buildApp();

  return {
    app,
    cleanup() {
      return Promise.resolve()
        .then(() => app.close())
        .finally(() => {
          rmSync(dbFile, { force: true });
          delete process.env['DATABASE_URL'];
          delete process.env['BETTER_AUTH_SECRET'];
          delete process.env['APP_BASE_URL'];
          delete process.env['IMPORT_RATE_LIMIT_MAX'];
          delete process.env['IMPORT_RATE_LIMIT_WINDOW_MINUTES'];
        });
    },
  };
}

async function signUpAndGetCookie(email: string, password = 'Password123!'): Promise<string> {
  const { auth } = await import('../lib/auth.js');
  const response = await auth.api.signUpEmail({
    body: { email, password, name: email.split('@')[0] ?? 'Tester' },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie;
}

async function getUserIdByEmail(email: string): Promise<string> {
  const { db } = await import('../db/client.js');
  const { users } = await import('../db/schema.js');
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  assert.ok(user);
  return user.id;
}

test('export -> CSV -> POST /tasks/import round-trips all surfaces into a clean account without firing notifications', async () => {
  const ctx = await createAuthedApp();

  try {
    const sourceEmail = `import-src-${randomUUID()}@example.com`;
    const targetEmail = `import-dst-${randomUUID()}@example.com`;
    const sourceCookie = await signUpAndGetCookie(sourceEmail);
    const targetCookie = await signUpAndGetCookie(targetEmail);

    // Seed projects (active finite, ongoing, archived, completed, empty)
    const projFiniteRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie: sourceCookie },
      payload: {
        name: 'Launch',
        description: 'Finite project',
        color: 'teal',
        kind: 'project',
        targetDate: '2026-12-31',
        pinned: true,
      },
    });
    assert.equal(projFiniteRes.statusCode, 201);
    const projFinite = projFiniteRes.json() as Project;

    const projArchivedRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie: sourceCookie },
      payload: { name: 'Archived Area', kind: 'ongoing', color: 'clay' },
    });
    assert.equal(projArchivedRes.statusCode, 201);
    const projArchived = projArchivedRes.json() as Project;
    const archiveProjPatch = await ctx.app.inject({
      method: 'POST',
      url: `/projects/${projArchived.id}/archive`,
      headers: { cookie: sourceCookie },
    });
    assert.equal(archiveProjPatch.statusCode, 200);

    const projEmptyRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie: sourceCookie },
      payload: { name: 'Empty Project', kind: 'project', color: 'deep-ocean' },
    });
    assert.equal(projEmptyRes.statusCode, 201);

    // Seed sections (active + empty)
    const sec1Res = await ctx.app.inject({
      method: 'POST',
      url: `/projects/${projFinite.id}/sections`,
      headers: { cookie: sourceCookie },
      payload: { name: 'In Progress' },
    });
    assert.equal(sec1Res.statusCode, 201);
    const sec1 = sec1Res.json() as ProjectSection;

    const secEmptyRes = await ctx.app.inject({
      method: 'POST',
      url: `/projects/${projFinite.id}/sections`,
      headers: { cookie: sourceCookie },
      payload: { name: 'Empty Section' },
    });
    assert.equal(secEmptyRes.statusCode, 201);

    // Seed labels (used + unused)
    const lblUrgentRes = await ctx.app.inject({
      method: 'POST',
      url: '/labels',
      headers: { cookie: sourceCookie },
      payload: { name: 'urgent', color: '#d44d3c', icon: 'flame', pinned: true },
    });
    assert.equal(lblUrgentRes.statusCode, 201);
    const lblUrgent = lblUrgentRes.json() as Label;

    const lblUnusedRes = await ctx.app.inject({
      method: 'POST',
      url: '/labels',
      headers: { cookie: sourceCookie },
      payload: { name: 'unused', color: '#82d7a9', icon: 'tag', pinned: false },
    });
    assert.equal(lblUnusedRes.statusCode, 201);

    // Seed tasks (formula title, multiline description, dueTime, recurrence, subtask, archived)
    const parentRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: sourceCookie },
      payload: {
        title: '=SUM(A1, B2) <3 <div>',
        description: '- Item 1\n- Item 2',
        status: 'upcoming',
        priority: 'high',
        dueDate: '2026-06-15',
        dueTime: '09:30',
        projectId: projFinite.id,
        sectionId: sec1.id,
        labels: [lblUrgent.id],
        recurrenceRule: {
          frequency: 'weekly',
          interval: 2,
          daysOfWeek: [1, 3],
          endDate: '2027-01-01',
        },
      },
    });
    assert.equal(parentRes.statusCode, 201);
    const parentTask = parentRes.json() as Task;

    const childRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: sourceCookie },
      payload: {
        title: '+Subtask item',
        priority: 'low',
        parentId: parentTask.id,
      },
    });
    assert.equal(childRes.statusCode, 201);

    const overdueRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: sourceCookie },
      payload: {
        title: 'Historical overdue',
        status: 'today',
        priority: 'high',
        dueDate: '2020-01-01',
      },
    });
    assert.equal(overdueRes.statusCode, 201);

    const archTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: sourceCookie },
      payload: { title: 'Archived task', priority: 'low' },
    });
    assert.equal(archTaskRes.statusCode, 201);
    const archTask = archTaskRes.json() as Task;
    const archPatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${archTask.id}`,
      headers: { cookie: sourceCookie },
      payload: { status: 'archived', completed: true },
    });
    assert.equal(archPatch.statusCode, 200);

    // PATCH normalizes completed=true to status='done'; set status='archived' directly
    // on the source row so round-trip verifies BOTH 'archived' and 'done' tasks with archivedAt.
    const { db } = await import('../db/client.js');
    const { notifications, tasks: tasksTable } = await import('../db/schema.js');
    db.update(tasksTable).set({ status: 'archived' }).where(eq(tasksTable.id, archTask.id)).run();

    const doneTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: sourceCookie },
      payload: { title: 'Completed done task', priority: 'medium' },
    });
    assert.equal(doneTaskRes.statusCode, 201);
    const doneTask = doneTaskRes.json() as Task;
    const donePatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${doneTask.id}`,
      headers: { cookie: sourceCookie },
      payload: { completed: true },
    });
    assert.equal(donePatch.statusCode, 200);

    // Export from source user through real API endpoints
    const exportedTasksRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?export=true',
      headers: { cookie: sourceCookie },
    });
    assert.equal(exportedTasksRes.statusCode, 200);
    const exportedTasks = exportedTasksRes.json().data as Task[];

    const exportedProjectsRes = await ctx.app.inject({
      method: 'GET',
      url: '/projects?status=all',
      headers: { cookie: sourceCookie },
    });
    assert.equal(exportedProjectsRes.statusCode, 200);
    const exportedProjects = exportedProjectsRes.json() as Project[];

    const exportedSections = (
      await Promise.all(
        exportedProjects.map(async (p) => {
          const r = await ctx.app.inject({
            method: 'GET',
            url: `/projects/${p.id}/sections`,
            headers: { cookie: sourceCookie },
          });
          assert.equal(r.statusCode, 200);
          return r.json() as ProjectSection[];
        }),
      )
    ).flat();

    const exportedLabelsRes = await ctx.app.inject({
      method: 'GET',
      url: '/labels',
      headers: { cookie: sourceCookie },
    });
    assert.equal(exportedLabelsRes.statusCode, 200);
    const exportedLabels = exportedLabelsRes.json() as Label[];

    const csvRows = buildYotaraCsvExportRows({
      tasks: exportedTasks,
      projects: exportedProjects,
      sections: exportedSections,
      labels: exportedLabels,
    });
    const csvText = serializeCsv(csvRows, getYotaraCsvColumns());
    const parsed = parseYotaraCsvImport(csvText);

    // Import into clean target user
    const importRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import?tz=UTC',
      headers: { cookie: targetCookie },
      payload: {
        idempotencyKey: randomUUID(),
        projects: parsed.projects,
        sections: parsed.sections,
        labels: parsed.labels,
        tasks: parsed.tasks,
      },
    });
    assert.equal(importRes.statusCode, 200);
    const importResult = importRes.json() as YotaraImportResult;
    assert.equal(importResult.created.projects, 3);
    assert.equal(importResult.created.sections, 2);
    assert.equal(importResult.created.labels, 2);
    assert.equal(importResult.created.tasks, 5);

    // Verify target user's data matches source
    const targetTasksRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?export=true',
      headers: { cookie: targetCookie },
    });
    const targetTasks = targetTasksRes.json().data as Task[];
    assert.equal(targetTasks.length, 5);

    const importedParent = targetTasks.find((t) => t.title === '=SUM(A1, B2) <3 <div>');
    assert.ok(importedParent);
    assert.equal(importedParent.description, '- Item 1\n- Item 2');
    assert.equal(importedParent.dueDate, '2026-06-15');
    assert.equal(importedParent.dueTime, '09:30');
    assert.deepEqual(importedParent.recurrenceRule, {
      frequency: 'weekly',
      interval: 2,
      daysOfWeek: [1, 3],
      endDate: '2027-01-01',
    });

    const importedChild = targetTasks.find((t) => t.title === '+Subtask item');
    assert.ok(importedChild);
    assert.equal(importedChild.parentId, importedParent.id);

    const importedArchived = targetTasks.find((t) => t.title === 'Archived task');
    assert.equal(importedArchived?.status, 'archived');
    assert.equal(importedArchived?.completed, true);
    assert.ok(importedArchived?.archivedAt);

    const importedDone = targetTasks.find((t) => t.title === 'Completed done task');
    assert.equal(importedDone?.status, 'done');
    assert.equal(importedDone?.completed, true);
    assert.ok(importedDone?.archivedAt);

    const targetProjectsRes = await ctx.app.inject({
      method: 'GET',
      url: '/projects?status=all',
      headers: { cookie: targetCookie },
    });
    const targetProjects = targetProjectsRes.json() as Project[];
    assert.equal(targetProjects.length, 3);
    const targetArchived = targetProjects.find((p) => p.name === 'Archived Area');
    assert.ok(targetArchived?.archivedAt);

    // Verify no due reminders were created for imported historical/overdue tasks
    const targetUserId = await getUserIdByEmail(targetEmail);
    const targetNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, targetUserId));
    assert.equal(targetNotifs.length, 0);
  } finally {
    await ctx.cleanup();
  }
});

test('idempotency replay returns cached result even after rate limit trips, and merges existing archived projects', async () => {
  const ctx = await createAuthedApp();

  try {
    const email = `import-idem-${randomUUID()}@example.com`;
    const cookie = await signUpAndGetCookie(email);

    // Pre-create an archived project, section, label, and task with order 5
    const projRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Old Work', kind: 'ongoing' },
    });
    const projId = projRes.json().id as string;
    await ctx.app.inject({
      method: 'POST',
      url: `/projects/${projId}/archive`,
      headers: { cookie },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/projects/${projId}/sections`,
      headers: { cookie },
      payload: { name: 'Backlog' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: '/labels',
      headers: { cookie },
      payload: { name: 'urgent', color: '#d44d3c', icon: 'flame' },
    });
    const existingTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Existing task' },
    });
    const existingTask = existingTaskRes.json() as Task;
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${existingTask.id}`,
      headers: { cookie },
      payload: { order: 5 },
    });

    const key1 = randomUUID();
    const res1 = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: key1,
        projects: [
          {
            sourceId: 'p1',
            name: 'old work',
            kind: 'ongoing',
            completed: false,
            pinned: false,
            sortOrder: 0,
          },
        ],
        sections: [
          {
            sourceId: 's1',
            projectName: 'old work',
            name: 'backlog',
            sortOrder: 0,
          },
        ],
        labels: [{ name: 'URGENT', color: 'not-a-hex', icon: 'unknown', pinned: false }],
        tasks: [
          {
            sourceId: 't1',
            title: 'Imported task 1',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            projectName: 'old work',
            sectionName: 'backlog',
            labels: ['URGENT'],
            simpleMode: false,
            order: 0,
          },
        ],
      },
    });
    assert.equal(res1.statusCode, 200);
    const body1 = res1.json() as YotaraImportResult;
    assert.equal(body1.matched.projects, 1);
    assert.equal(body1.matched.sections, 1);
    assert.equal(body1.matched.labels, 1);
    assert.equal(body1.created.projects, 0);
    assert.equal(body1.created.tasks, 1);

    // Imported task order must be offset past existing order 5
    const allTasksRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?export=true',
      headers: { cookie },
    });
    const importedTask = (allTasksRes.json().data as Task[]).find(
      (t) => t.title === 'Imported task 1',
    );
    assert.ok(importedTask);
    assert.ok(importedTask.order > 5);

    // Second new import consumes the 2nd rate limit slot
    const key2 = randomUUID();
    const res2 = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: key2,
        projects: [],
        sections: [],
        labels: [],
        tasks: [],
      },
    });
    assert.equal(res2.statusCode, 200);

    // Third new key trips rate limiter (429)
    const key3 = randomUUID();
    const res3 = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: key3,
        projects: [],
        sections: [],
        labels: [],
        tasks: [],
      },
    });
    assert.equal(res3.statusCode, 429);

    // Replaying key1 STILL returns 200 with cached result and does not duplicate tasks
    const replay = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: key1,
        projects: [],
        sections: [],
        labels: [],
        tasks: [],
      },
    });
    assert.equal(replay.statusCode, 200);
    assert.deepEqual(replay.json(), body1);
  } finally {
    await ctx.cleanup();
  }
});

test('POST /tasks/import rejects invalid payloads and rolls back atomically; account deletion cascades import_runs', async () => {
  const ctx = await createAuthedApp();

  try {
    const email = `import-val-${randomUUID()}@example.com`;
    const cookie = await signUpAndGetCookie(email);

    // additionalProperties: false rejects unknown fields
    const unknownPropRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: randomUUID(),
        projects: [],
        sections: [],
        labels: [],
        tasks: [],
        extraField: 'nope',
      },
    });
    assert.equal(unknownPropRes.statusCode, 400);

    // Subtask/parent project mismatch rolls back the entire transaction (project & label included)
    const mismatchRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: randomUUID(),
        projects: [
          {
            sourceId: 'p1',
            name: 'Proj A',
            kind: 'project',
            completed: false,
            pinned: false,
            sortOrder: 0,
          },
          {
            sourceId: 'p2',
            name: 'Proj B',
            kind: 'project',
            completed: false,
            pinned: false,
            sortOrder: 1,
          },
        ],
        sections: [],
        labels: [{ name: 'ShouldRollback', color: '#d44d3c', icon: 'tag', pinned: false }],
        tasks: [
          {
            sourceId: 't1',
            title: 'Parent',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            projectName: 'Proj A',
            labels: [],
            simpleMode: false,
            order: 0,
          },
          {
            sourceId: 't2',
            title: 'Child',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            projectName: 'Proj B',
            parentSourceId: 't1',
            labels: [],
            simpleMode: false,
            order: 1,
          },
        ],
      },
    });
    assert.equal(mismatchRes.statusCode, 400);

    const projsAfterFail = await ctx.app.inject({
      method: 'GET',
      url: '/projects?status=all',
      headers: { cookie },
    });
    assert.equal((projsAfterFail.json() as Project[]).length, 0);

    const labelsAfterFail = await ctx.app.inject({
      method: 'GET',
      url: '/labels',
      headers: { cookie },
    });
    assert.equal((labelsAfterFail.json() as Label[]).length, 0);

    // Unknown parentSourceId -> 400
    const unknownParentRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie },
      payload: {
        idempotencyKey: randomUUID(),
        projects: [],
        sections: [],
        labels: [],
        tasks: [
          {
            sourceId: 't1',
            title: 'Orphan',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            parentSourceId: 'nonexistent',
            labels: [],
            simpleMode: false,
            order: 0,
          },
        ],
      },
    });
    assert.equal(unknownParentRes.statusCode, 400);

    // Successful import followed by deleteAccountForUser cascades import_runs
    const cascadeEmail = `import-cascade-${randomUUID()}@example.com`;
    const cascadeCookie = await signUpAndGetCookie(cascadeEmail);
    const okImport = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie: cascadeCookie },
      payload: {
        idempotencyKey: randomUUID(),
        projects: [],
        sections: [],
        labels: [],
        tasks: [
          {
            sourceId: 't1',
            title: 'To be deleted with user',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            labels: [],
            simpleMode: false,
            order: 0,
          },
        ],
      },
    });
    assert.equal(okImport.statusCode, 200);

    const userId = await getUserIdByEmail(cascadeEmail);
    const { deleteAccountForUser } = await import('../services/user-service.js');
    const deleted = await deleteAccountForUser(userId, 'Password123!');
    assert.deepEqual(deleted, { ok: true });

    const { db } = await import('../db/client.js');
    const { importRuns } = await import('../db/schema.js');
    const remainingRuns = await db.select().from(importRuns).where(eq(importRuns.userId, userId));
    assert.equal(remainingRuns.length, 0);
  } finally {
    await ctx.cleanup();
  }
});

test('POST /tasks/import accepts normalized JSON payloads larger than the 10 MB CSV file limit', async () => {
  const ctx = await createAuthedApp();
  try {
    const email = `import-large-${randomUUID()}@example.com`;
    const reg = await ctx.app.inject({
      method: 'POST',
      url: '/auth/sign-up/email',
      payload: { name: 'Large', email, password: 'Password123!' },
    });
    assert.equal(reg.statusCode, 200);
    const cookie = reg.headers['set-cookie'];
    assert.ok(cookie);
    const cookieHeader = (Array.isArray(cookie) ? cookie : [cookie])
      .map((c) => c.split(';')[0])
      .join('; ');

    const chunkDescription = 'x'.repeat(95_000);
    const largeTasks = Array.from({ length: 120 }, (_, i) => ({
      sourceId: `big-${i}`,
      title: `Large task ${i}`,
      description: chunkDescription,
      status: 'inbox' as const,
      priority: 'low' as const,
      completed: false,
      labels: [],
      simpleMode: false,
      order: i,
    }));

    const payload = {
      idempotencyKey: randomUUID(),
      projects: [],
      sections: [],
      labels: [],
      tasks: largeTasks,
    };
    const serializedBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    assert.ok(serializedBytes > 10 * 1024 * 1024, `expected >10 MiB, got ${serializedBytes}`);

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie: cookieHeader },
      payload,
    });
    assert.equal(res.statusCode, 200, res.body);
    const result = res.json<YotaraImportResult>();
    assert.equal(result.created.tasks, 120);
  } finally {
    await ctx.cleanup();
  }
});

test('POST /tasks/import persists compiled Todoist, TickTick, and parent-by-title mapper payloads', async () => {
  const ctx = await createAuthedApp();
  try {
    const email = `ext-${randomUUID()}@example.com`;
    const reg = await ctx.app.inject({
      method: 'POST',
      url: '/auth/sign-up/email',
      payload: { name: 'Ext', email, password: 'Password123!' },
    });
    assert.equal(reg.statusCode, 200);
    const cookie = reg.headers['set-cookie'];
    assert.ok(cookie);
    const cookieHeader = (Array.isArray(cookie) ? cookie : [cookie])
      .map((c) => c.split(';')[0])
      .join('; ');

    // 1. Semicolon-delimited Todoist CSV with skipped indent level + @label + note row
    const todoistCsv = [
      'TYPE;CONTENT;DESCRIPTION;PRIORITY;INDENT;DATE',
      'section;Errands;;;;',
      'task;Buy milk @home;2%;1;1;2026-06-10',
      'task;Check expiry;;3;3;',
      'note;Ignored note;;;;',
    ].join('\n');
    const todoistDelimiter = detectCsvDelimiter(todoistCsv);
    const todoistTable = parseCsvTable(todoistCsv, { delimiter: todoistDelimiter });
    const todoistHeaders = disambiguateCsvHeaders(todoistTable[0] ?? []);
    const todoistPreset = detectCsvImportPreset(todoistHeaders);
    assert.ok(todoistPreset);
    assert.equal(todoistPreset.id, 'todoist');
    const todoistCompiled = compileExternalCsvImport(
      { headers: todoistHeaders, rows: todoistTable.slice(1) },
      { ...buildPresetCsvMapping(todoistPreset, todoistHeaders), defaultProject: 'Personal' },
      { timeZone: 'America/New_York' },
    );

    const todoistRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import?tz=America%2FNew_York',
      headers: { cookie: cookieHeader },
      payload: {
        idempotencyKey: randomUUID(),
        projects: todoistCompiled.projects,
        sections: todoistCompiled.sections,
        labels: todoistCompiled.labels,
        tasks: todoistCompiled.tasks,
      },
    });
    assert.equal(todoistRes.statusCode, 200, todoistRes.body);
    const todoistResult = todoistRes.json<YotaraImportResult>();
    assert.equal(todoistResult.created.tasks, 2);
    assert.equal(todoistResult.created.projects, 1);
    assert.equal(todoistResult.created.sections, 1);
    assert.equal(todoistResult.created.labels, 1);

    // 2. TickTick CSV with Is All Day UTC midnight + timed UTC + RRULE + subtask
    const tickTickCsv = [
      'Folder Name,List Name,Title,Tags,Content,Due Date,Repeat,Priority,Status,Is All Day,Column Name,taskId,parentId',
      ',Work,Quarterly report,finance,Check Q2,2026-06-06T00:00:00+0000,FREQ=WEEKLY;BYDAY=MO;INTERVAL=1,5,0,true,Doing,tt-1,',
      ',Work,Draft slides,,Bullet points,2026-06-06T18:30:00+0000,,3,0,false,Doing,tt-2,tt-1',
    ].join('\n');
    const ttTable = parseCsvTable(tickTickCsv);
    const ttHeaders = disambiguateCsvHeaders(ttTable[0] ?? []);
    const ttPreset = detectCsvImportPreset(ttHeaders);
    assert.ok(ttPreset);
    assert.equal(ttPreset.id, 'ticktick');
    const ttCompiled = compileExternalCsvImport(
      { headers: ttHeaders, rows: ttTable.slice(1) },
      buildPresetCsvMapping(ttPreset, ttHeaders),
      { timeZone: 'America/New_York' },
    );

    const ttRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import?tz=America%2FNew_York',
      headers: { cookie: cookieHeader },
      payload: {
        idempotencyKey: randomUUID(),
        projects: ttCompiled.projects,
        sections: ttCompiled.sections,
        labels: ttCompiled.labels,
        tasks: ttCompiled.tasks,
      },
    });
    assert.equal(ttRes.statusCode, 200, ttRes.body);
    const ttResult = ttRes.json<YotaraImportResult>();
    assert.equal(ttResult.created.tasks, 2);

    // 3. Generic parent-by-title payload on a fresh user (rate limit = 2 per user)
    const email2 = `ext2-${randomUUID()}@example.com`;
    const reg2 = await ctx.app.inject({
      method: 'POST',
      url: '/auth/sign-up/email',
      payload: { name: 'Ext2', email: email2, password: 'Password123!' },
    });
    assert.equal(reg2.statusCode, 200);
    const cookie2 = reg2.headers['set-cookie'];
    assert.ok(cookie2);
    const cookieHeader2 = (Array.isArray(cookie2) ? cookie2 : [cookie2])
      .map((c) => c.split(';')[0])
      .join('; ');

    const genericHeaders = ['Name', 'Parent task', 'Project'];
    const genericCompiled = compileExternalCsvImport(
      {
        headers: genericHeaders,
        rows: [
          ['Alpha', '', 'Roadmap'],
          ['Child of Alpha', 'Alpha', 'Roadmap'],
          ['Orphan', 'Missing Parent', 'Roadmap'],
        ],
      },
      { columnMap: autoMapCsvColumns(genericHeaders) },
    );
    const genericRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/import',
      headers: { cookie: cookieHeader2 },
      payload: {
        idempotencyKey: randomUUID(),
        projects: genericCompiled.projects,
        sections: genericCompiled.sections,
        labels: genericCompiled.labels,
        tasks: genericCompiled.tasks,
      },
    });
    assert.equal(genericRes.statusCode, 200, genericRes.body);
    assert.equal(genericRes.json<YotaraImportResult>().created.tasks, 3);

    // Verify stored TickTick all-day vs timed task dates/times via GET /tasks
    const tasksRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?includeSubtasks=true',
      headers: { cookie: cookieHeader },
    });
    assert.equal(tasksRes.statusCode, 200);
    const listBody = tasksRes.json<{ data?: Task[] }>();
    const savedTasks = listBody.data ?? [];
    const report = savedTasks.find((t) => t.title === 'Quarterly report');
    const slides = savedTasks.find((t) => t.title === 'Draft slides');
    assert.ok(report);
    assert.ok(slides);
    assert.equal(report.dueDate, '2026-06-06');
    assert.equal(report.dueTime ?? undefined, undefined);
    assert.equal(slides.dueDate, '2026-06-06');
    assert.equal(slides.dueTime, '14:30');
    assert.equal(slides.parentId, report.id);
  } finally {
    await ctx.cleanup();
  }
});
