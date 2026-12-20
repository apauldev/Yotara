import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { projects, tasks } from '../db/schema.js';
import { DateTime } from 'luxon';

async function createAuthedApp() {
  const dbFile = join(tmpdir(), `yotara-test-${randomUUID()}.db`);
  process.env['DATABASE_URL'] = dbFile;
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  process.env['APP_BASE_URL'] = 'http://localhost:3000';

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
        });
    },
  };
}

async function signUpAndGetCookie(email: string) {
  const { auth } = await import('../lib/auth.js');
  const response = await auth.api.signUpEmail({
    body: {
      email,
      password: 'Password123!',
      name: email.split('@')[0],
    },
    asResponse: true,
  });

  assert.equal(response.status, 200);

  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie;
}

function daysAgoIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

function assertIsoTimestamp(value: unknown) {
  assert.equal(typeof value, 'string');
  assert.match(String(value), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
}

test('tasks routes require auth and scope data to the current user', async () => {
  const ctx = await createAuthedApp();

  try {
    const unauthorized = await ctx.app.inject({ method: 'GET', url: '/tasks' });
    assert.equal(unauthorized.statusCode, 401);

    const firstUserCookie = await signUpAndGetCookie(`first-${randomUUID()}@example.com`);
    const secondUserCookie = await signUpAndGetCookie(`second-${randomUUID()}@example.com`);

    const createResponse = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: {
        cookie: firstUserCookie,
      },
      payload: {
        title: 'Write first task',
        priority: 'high',
        status: 'today',
        simpleMode: true,
      },
    });

    assert.equal(createResponse.statusCode, 201);
    const created = createResponse.json();
    assert.equal(created.title, 'Write first task');
    assert.equal(created.completed, false);
    assert.equal(created.projectId, undefined);
    assert.equal(created.simpleMode, true);
    assert.equal(created.dueDate, undefined);
    assertIsoTimestamp(created.createdAt);
    assertIsoTimestamp(created.updatedAt);

    const { db } = await import('../db/client.js');
    const [storedTask] = await db
      .select({
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
        archivedAt: tasks.archivedAt,
      })
      .from(tasks)
      .where(eq(tasks.id, created.id))
      .limit(1);
    assert.ok(storedTask);
    assertIsoTimestamp(storedTask.createdAt);
    assertIsoTimestamp(storedTask.updatedAt);

    const blankTitleResponse = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: {
        cookie: firstUserCookie,
      },
      payload: {
        title: '   ',
      },
    });
    assert.equal(blankTitleResponse.statusCode, 400);

    const ownerList = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: {
        cookie: firstUserCookie,
      },
    });
    assert.equal(ownerList.statusCode, 200);
    assert.equal(ownerList.json().data.length, 1);
    assert.equal(ownerList.json().meta.total, 1);

    const otherUserList = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: {
        cookie: secondUserCookie,
      },
    });
    assert.equal(otherUserList.statusCode, 200);
    assert.equal(otherUserList.json().data.length, 0);
    assert.equal(otherUserList.json().meta.total, 0);

    const otherUserFetch = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${created.id}`,
      headers: {
        cookie: secondUserCookie,
      },
    });
    assert.equal(otherUserFetch.statusCode, 404);
  } finally {
    await ctx.cleanup();
  }
});

test('GET /tasks/:id returns aggregated subtask counts', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`subtask-counts-${randomUUID()}@example.com`);
    const otherCookie = await signUpAndGetCookie(
      `subtask-counts-other-${randomUUID()}@example.com`,
    );
    const otherMe = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: { cookie: otherCookie },
    });
    assert.equal(otherMe.statusCode, 200);
    const otherUserId = otherMe.json().user.id as string;

    const parentRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Parent with subtasks', simpleMode: true },
    });
    assert.equal(parentRes.statusCode, 201);
    const parentId = parentRes.json().id as string;

    const emptyRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${parentId}`,
      headers: { cookie },
    });
    assert.equal(emptyRes.statusCode, 200);
    assert.equal(emptyRes.json().subtaskCount, 0);
    assert.equal(emptyRes.json().subtaskCompletedCount, 0);

    const createSubtask = async (title: string) => {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title, parentId, simpleMode: true },
      });
      assert.equal(res.statusCode, 201);
      return res.json().id as string;
    };

    await createSubtask('Open subtask');
    const completedId = await createSubtask('Completed subtask');
    const completeRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${completedId}`,
      headers: { cookie },
      payload: { completed: true },
    });
    assert.equal(completeRes.statusCode, 200);
    const trashedId = await createSubtask('Trashed subtask');

    const { db } = await import('../db/client.js');
    const now = new Date().toISOString();
    db.update(tasks).set({ deletedAt: now }).where(eq(tasks.id, trashedId)).run();
    db.insert(tasks)
      .values({
        id: randomUUID(),
        userId: otherUserId,
        parentId,
        title: 'Foreign subtask',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const countsRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${parentId}`,
      headers: { cookie },
    });
    assert.equal(countsRes.statusCode, 200);
    assert.equal(countsRes.json().subtaskCount, 2);
    assert.equal(countsRes.json().subtaskCompletedCount, 1);

    const missingRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${randomUUID()}`,
      headers: { cookie },
    });
    assert.equal(missingRes.statusCode, 404);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks list supports pagination and delete removes the row', async () => {
  const ctx = await createAuthedApp();

  try {
    const userCookie = await signUpAndGetCookie(`owner-${randomUUID()}@example.com`);

    for (const title of ['Task 1', 'Task 2', 'Task 3']) {
      const createResponse = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie: userCookie },
        payload: { title, status: 'inbox', priority: 'medium', simpleMode: true },
      });
      assert.equal(createResponse.statusCode, 201);
    }

    const firstPage = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?page=1&pageSize=2',
      headers: { cookie: userCookie },
    });
    assert.equal(firstPage.statusCode, 200);
    assert.equal(firstPage.json().data.length, 2);
    assert.equal(firstPage.json().meta.total, 3);
    assert.equal(firstPage.json().meta.totalPages, 2);
    assert.equal(firstPage.json().meta.hasNextPage, true);
    assert.equal(firstPage.json().meta.hasPreviousPage, false);

    const secondPage = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?page=2&pageSize=2',
      headers: { cookie: userCookie },
    });
    assert.equal(secondPage.statusCode, 200);
    assert.equal(secondPage.json().data.length, 1);
    assert.equal(secondPage.json().meta.page, 2);
    assert.equal(secondPage.json().meta.hasNextPage, false);
    assert.equal(secondPage.json().meta.hasPreviousPage, true);

    const deleteId = firstPage.json().data[0].id as string;
    const deleteResponse = await ctx.app.inject({
      method: 'DELETE',
      url: `/tasks/${deleteId}`,
      headers: { cookie: userCookie },
    });
    assert.equal(deleteResponse.statusCode, 200);

    const afterDelete = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie: userCookie },
    });
    assert.equal(afterDelete.statusCode, 200);
    assert.equal(afterDelete.json().meta.total, 2);
    assert.ok(afterDelete.json().data.every((task: { id: string }) => task.id !== deleteId));

    const deletedFetch = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${deleteId}`,
      headers: { cookie: userCookie },
    });
    assert.equal(deletedFetch.statusCode, 404);

    const blankTitlePatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${deleteId}`,
      headers: { cookie: userCookie },
      payload: {
        title: '   ',
      },
    });
    assert.equal(blankTitlePatch.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks pagination validates query bounds and deleted tasks cannot be updated', async () => {
  const ctx = await createAuthedApp();

  try {
    const userCookie = await signUpAndGetCookie(`clamp-${randomUUID()}@example.com`);

    for (let i = 0; i < 3; i += 1) {
      const createResponse = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie: userCookie },
        payload: { title: `Task ${i + 1}`, status: 'inbox', priority: 'medium', simpleMode: true },
      });
      assert.equal(createResponse.statusCode, 201);
    }

    const invalidPageResponse = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?page=0&pageSize=500',
      headers: { cookie: userCookie },
    });
    assert.equal(invalidPageResponse.statusCode, 400);

    const oversizedPageResponse = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?page=1&pageSize=3001',
      headers: { cookie: userCookie },
    });
    assert.equal(oversizedPageResponse.statusCode, 400);

    const maxPageResponse = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?page=1&pageSize=3000',
      headers: { cookie: userCookie },
    });
    assert.equal(maxPageResponse.statusCode, 200);
    assert.equal(maxPageResponse.json().meta.pageSize, 3000);

    const validResponse = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?page=1&pageSize=2',
      headers: { cookie: userCookie },
    });
    assert.equal(validResponse.statusCode, 200);
    assert.equal(validResponse.json().meta.page, 1);
    assert.equal(validResponse.json().meta.pageSize, 2);
    assert.equal(validResponse.json().meta.total, 3);

    const deleteId = validResponse.json().data[0].id as string;
    const deleteResponse = await ctx.app.inject({
      method: 'DELETE',
      url: `/tasks/${deleteId}`,
      headers: { cookie: userCookie },
    });
    assert.equal(deleteResponse.statusCode, 200);

    const patchDeleted = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${deleteId}`,
      headers: { cookie: userCookie },
      payload: { title: 'Should not update' },
    });
    assert.equal(patchDeleted.statusCode, 404);
  } finally {
    await ctx.cleanup();
  }
});

test('temporary archived tasks are cleaned up in the database while permanent archives stay', async () => {
  const ctx = await createAuthedApp();

  try {
    const userCookie = await signUpAndGetCookie(`archive-${randomUUID()}@example.com`);
    const { db } = await import('../db/client.js');

    const disableCleanupResponse = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: {
        cookie: userCookie,
      },
      payload: {
        archiveAutoDelete: false,
      },
    });
    assert.equal(disableCleanupResponse.statusCode, 200);
    assert.equal(disableCleanupResponse.json().user.archiveAutoDelete, false);

    const temporaryCreate = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: userCookie },
      payload: {
        title: 'Temporary archive',
        status: 'inbox',
        priority: 'medium',
        simpleMode: true,
      },
    });
    assert.equal(temporaryCreate.statusCode, 201);
    const temporaryTask = temporaryCreate.json();

    const completeTemporary = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${temporaryTask.id}`,
      headers: { cookie: userCookie },
      payload: { completed: true, permanentArchive: false },
    });
    assert.equal(completeTemporary.statusCode, 200);
    assert.equal(completeTemporary.json().permanentArchive, false);
    assertIsoTimestamp(completeTemporary.json().createdAt);
    assertIsoTimestamp(completeTemporary.json().updatedAt);

    const storedTemporary = await db
      .select({
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
        archivedAt: tasks.archivedAt,
      })
      .from(tasks)
      .where(eq(tasks.id, temporaryTask.id))
      .limit(1);
    assert.equal(storedTemporary.length, 1);
    assertIsoTimestamp(storedTemporary[0].createdAt);
    assertIsoTimestamp(storedTemporary[0].updatedAt);
    assertIsoTimestamp(storedTemporary[0].archivedAt);

    await db
      .update(tasks)
      .set({ archivedAt: daysAgoIso(40) })
      .where(eq(tasks.id, temporaryTask.id));

    const temporaryArchiveVisible = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie: userCookie },
    });
    assert.equal(temporaryArchiveVisible.statusCode, 200);
    assert.equal(temporaryArchiveVisible.json().meta.total, 1);

    const enableCleanupResponse = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: {
        cookie: userCookie,
      },
      payload: {
        archiveAutoDelete: true,
      },
    });
    assert.equal(enableCleanupResponse.statusCode, 200);
    assert.equal(enableCleanupResponse.json().user.archiveAutoDelete, true);

    const cleanup = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/retention/cleanup',
      headers: { cookie: userCookie },
    });
    assert.equal(cleanup.statusCode, 200);

    const cleanedArchive = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie: userCookie },
    });
    assert.equal(cleanedArchive.statusCode, 200);
    assert.equal(cleanedArchive.json().meta.total, 0);

    const cleanedFetch = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${temporaryTask.id}`,
      headers: { cookie: userCookie },
    });
    assert.equal(cleanedFetch.statusCode, 404);

    const permanentCreate = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: userCookie },
      payload: {
        title: 'Permanent archive',
        status: 'inbox',
        priority: 'medium',
        simpleMode: true,
      },
    });
    assert.equal(permanentCreate.statusCode, 201);
    const permanentTask = permanentCreate.json();

    const completePermanent = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${permanentTask.id}`,
      headers: { cookie: userCookie },
      payload: {
        completed: true,
        permanentArchive: true,
      },
    });
    assert.equal(completePermanent.statusCode, 200);
    assert.equal(completePermanent.json().permanentArchive, true);

    await db
      .update(tasks)
      .set({ archivedAt: daysAgoIso(40) })
      .where(eq(tasks.id, permanentTask.id));

    const permanentArchiveVisible = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie: userCookie },
    });
    assert.equal(permanentArchiveVisible.statusCode, 200);
    assert.equal(permanentArchiveVisible.json().meta.total, 1);
    assert.equal(permanentArchiveVisible.json().data[0].id, permanentTask.id);
    assert.equal(permanentArchiveVisible.json().data[0].permanentArchive, true);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks support owned project assignment and reject foreign project references', async () => {
  const ctx = await createAuthedApp();

  try {
    const firstUserCookie = await signUpAndGetCookie(`projects-owner-${randomUUID()}@example.com`);
    const secondUserCookie = await signUpAndGetCookie(`projects-other-${randomUUID()}@example.com`);

    const createProjectResponse = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie: firstUserCookie },
      payload: {
        name: 'Launch Yotara MVP',
        description: 'Personal release plan',
        color: 'sage',
      },
    });
    assert.equal(createProjectResponse.statusCode, 201);
    const ownedProjectId = createProjectResponse.json().id as string;

    const otherProjectResponse = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie: secondUserCookie },
      payload: {
        name: 'Other user project',
        color: 'forest',
      },
    });
    assert.equal(otherProjectResponse.statusCode, 201);
    const foreignProjectId = otherProjectResponse.json().id as string;

    const createTaskResponse = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: firstUserCookie },
      payload: {
        title: 'Define launch checklist',
        status: 'today',
        priority: 'high',
        projectId: ownedProjectId,
      },
    });
    assert.equal(createTaskResponse.statusCode, 201);
    assert.equal(createTaskResponse.json().projectId, ownedProjectId);
    const taskId = createTaskResponse.json().id as string;

    const foreignCreateResponse = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: firstUserCookie },
      payload: {
        title: 'Should fail',
        projectId: foreignProjectId,
      },
    });
    assert.equal(foreignCreateResponse.statusCode, 404);

    const assignProjectResponse = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie: firstUserCookie },
      payload: {
        projectId: ownedProjectId,
      },
    });
    assert.equal(assignProjectResponse.statusCode, 200);
    assert.equal(assignProjectResponse.json().projectId, ownedProjectId);

    const clearProjectResponse = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie: firstUserCookie },
      payload: {
        projectId: null,
      },
    });
    assert.equal(clearProjectResponse.statusCode, 200);
    assert.equal(clearProjectResponse.json().projectId, undefined);

    const foreignPatchResponse = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie: firstUserCookie },
      payload: {
        projectId: foreignProjectId,
      },
    });
    assert.equal(foreignPatchResponse.statusCode, 404);

    const listResponse = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie: firstUserCookie },
    });
    assert.equal(listResponse.statusCode, 200);
    assert.equal(listResponse.json().data[0].projectId, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks timezone-aware queries (overdue, view, completedSince)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`tz-owner-${randomUUID()}@example.com`);

    const todayUtc = DateTime.now().setZone('UTC');
    const todayStr = todayUtc.toFormat('yyyy-MM-dd');
    const yesterdayStr = todayUtc.minus({ days: 1 }).toFormat('yyyy-MM-dd');
    const tomorrowStr = todayUtc.plus({ days: 1 }).toFormat('yyyy-MM-dd');

    // Create overdue task
    const tOverdue = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Overdue task', dueDate: yesterdayStr },
    });
    assert.equal(tOverdue.statusCode, 201);

    // Create overdue task with status='today' (should not appear in view=today)
    const tOverdueToday = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Overdue today-status task', status: 'today', dueDate: yesterdayStr },
    });
    assert.equal(tOverdueToday.statusCode, 201);

    // Create today task
    const tToday = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Today task', dueDate: todayStr },
    });
    assert.equal(tToday.statusCode, 201);

    // Create upcoming task
    const tUpcoming = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Upcoming task', dueDate: tomorrowStr },
    });
    assert.equal(tUpcoming.statusCode, 201);

    // Create upcoming task with dueDate=today (should not appear in view=upcoming)
    const tUpcomingToday = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Upcoming today-due task', status: 'upcoming', dueDate: todayStr },
    });
    assert.equal(tUpcomingToday.statusCode, 201);

    // Create inbox task without due date
    const tInboxNoDate = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Inbox task no date', status: 'inbox' },
    });
    assert.equal(tInboxNoDate.statusCode, 201);

    // 1. Test overdue filter
    const overdueRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?overdue=true&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(overdueRes.statusCode, 200);
    const overdueTasksList = overdueRes.json().data;
    assert.equal(overdueTasksList.length, 2);
    assert.ok(overdueTasksList.some((t: any) => t.title === 'Overdue task'));
    assert.ok(overdueTasksList.some((t: any) => t.title === 'Overdue today-status task'));

    // 2. Test view=today
    const todayRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?view=today&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(todayRes.statusCode, 200);
    const todayTasksList = todayRes.json().data;
    // Should return Today task (based on dueDate = today)
    assert.ok(todayTasksList.some((t: any) => t.title === 'Today task'));
    assert.ok(!todayTasksList.some((t: any) => t.title === 'Upcoming task'));
    assert.ok(!todayTasksList.some((t: any) => t.title === 'Overdue task'));
    // Overdue task with status='today' must not appear in view=today
    assert.ok(!todayTasksList.some((t: any) => t.title === 'Overdue today-status task'));

    // 3. Test view=upcoming
    const upcomingRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?view=upcoming&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(upcomingRes.statusCode, 200);
    const upcomingTasksList = upcomingRes.json().data;
    assert.ok(upcomingTasksList.some((t: any) => t.title === 'Upcoming task'));
    assert.ok(!upcomingTasksList.some((t: any) => t.title === 'Today task'));
    // Upcoming task with dueDate=today must not appear in view=upcoming
    assert.ok(!upcomingTasksList.some((t: any) => t.title === 'Upcoming today-due task'));

    // 4. Test view=inbox (should return status='inbox' with no date)
    const inboxRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?view=inbox&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(inboxRes.statusCode, 200);
    const inboxTasksList = inboxRes.json().data;
    assert.ok(inboxTasksList.some((t: any) => t.title === 'Inbox task no date'));
    assert.ok(!inboxTasksList.some((t: any) => t.title === 'Today task'));
    assert.ok(!inboxTasksList.some((t: any) => t.title === 'Upcoming task'));
    assert.ok(!inboxTasksList.some((t: any) => t.title === 'Overdue task'));

    // 5. Test completedSince filter
    // Complete the today task
    const completeRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${tToday.json().id}`,
      headers: { cookie },
      payload: { completed: true },
    });
    assert.equal(completeRes.statusCode, 200);

    const completedRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?completedSince=${todayStr}&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(completedRes.statusCode, 200);
    const completedTasksList = completedRes.json().data;
    assert.ok(completedTasksList.some((t: any) => t.title === 'Today task'));

    // completedSince tomorrow should NOT return it
    const completedResTomorrow = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?completedSince=${tomorrowStr}&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(completedResTomorrow.statusCode, 200);
    assert.equal(completedResTomorrow.json().data.length, 0);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks reject a completedSince that is not a calendar date', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`bad-since-${randomUUID()}@example.com`);

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?completedSince=not-a-date',
      headers: { cookie },
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks list supports hasDueDate and inclusive dueFrom/dueTo ranges', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`due-range-${randomUUID()}@example.com`);

    const earlyStr = '2026-05-10';
    const midStr = '2026-05-11';
    const lateStr = '2026-05-13';

    const createTask = (payload: Record<string, unknown>) =>
      ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload,
      });

    assert.equal((await createTask({ title: 'Undated task' })).statusCode, 201);
    assert.equal((await createTask({ title: 'Early task', dueDate: earlyStr })).statusCode, 201);
    assert.equal((await createTask({ title: 'Mid task', dueDate: midStr })).statusCode, 201);
    assert.equal((await createTask({ title: 'Late task', dueDate: lateStr })).statusCode, 201);

    const titlesOf = (response: { json(): { data: { title: string }[] } }) =>
      response
        .json()
        .data.map((task) => task.title)
        .sort();

    // hasDueDate=false returns only tasks without a due date
    const undatedRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?hasDueDate=false&tz=UTC',
      headers: { cookie },
    });
    assert.equal(undatedRes.statusCode, 200);
    assert.deepEqual(titlesOf(undatedRes), ['Undated task']);

    // hasDueDate=true returns only dated tasks
    const datedRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?hasDueDate=true&tz=UTC',
      headers: { cookie },
    });
    assert.equal(datedRes.statusCode, 200);
    assert.deepEqual(titlesOf(datedRes), ['Early task', 'Late task', 'Mid task']);

    // dueFrom/dueTo are inclusive on both ends
    const rangeRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?dueFrom=${earlyStr}&dueTo=${midStr}&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(rangeRes.statusCode, 200);
    assert.deepEqual(titlesOf(rangeRes), ['Early task', 'Mid task']);

    // a single-day range includes tasks due exactly on that day
    const singleDayRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?dueFrom=${lateStr}&dueTo=${lateStr}&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(singleDayRes.statusCode, 200);
    assert.deepEqual(titlesOf(singleDayRes), ['Late task']);

    // an inverted range returns empty rather than erroring
    const invertedRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?dueFrom=${lateStr}&dueTo=${earlyStr}&tz=UTC`,
      headers: { cookie },
    });
    assert.equal(invertedRes.statusCode, 200);
    assert.equal(invertedRes.json().data.length, 0);
    assert.equal(invertedRes.json().meta.total, 0);

    // malformed dates are rejected
    const badFromRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?dueFrom=not-a-date',
      headers: { cookie },
    });
    assert.equal(badFromRes.statusCode, 400);

    const badToRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?dueTo=2026-13-99',
      headers: { cookie },
    });
    assert.equal(badToRes.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks export endpoint returns all tasks without pagination limit', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`export-owner-${randomUUID()}@example.com`);

    // Create 3 tasks
    for (let i = 0; i < 3; i++) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title: `Export task ${i}` },
      });
      assert.equal(res.statusCode, 201);
    }

    // Request with export=true should return all tasks
    const exportRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?export=true',
      headers: { cookie },
    });
    assert.equal(exportRes.statusCode, 200);
    const exportData = exportRes.json();
    assert.equal(exportData.data.length, 3);
    assert.equal(exportData.meta.total, 3);
  } finally {
    await ctx.cleanup();
  }
});

test('task created with due date today triggers due_today notification', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`trigger-today-${randomUUID()}@example.com`);
    const today = new Date().toISOString().slice(0, 10);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Notify today', dueDate: today },
    });
    assert.equal(createRes.statusCode, 201);

    const listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    assert.equal(listRes.statusCode, 200);
    const notifs = listRes.json();
    assert.equal(notifs.length, 1);
    assert.equal(notifs[0].type, 'due_today');
    assert.equal(notifs[0].body, 'Notify today');
    assert.equal(notifs[0].read, false);
  } finally {
    await ctx.cleanup();
  }
});

test('editing non-dueDate fields does not create duplicate notifications', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`dedup-${randomUUID()}@example.com`);
    const today = new Date().toISOString().slice(0, 10);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Dedup task', dueDate: today },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // Edit title (not dueDate) — should not create a duplicate
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { title: 'Dedup task renamed' },
    });

    const listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    // Still one notification — body is from creation time (not updated on rename)
    assert.equal(listRes.json().length, 1);
    assert.equal(listRes.json()[0].body, 'Dedup task');
  } finally {
    await ctx.cleanup();
  }
});

test('moving due date to past creates overdue notification', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`overdue-${randomUUID()}@example.com`);
    const yesterday = daysAgoIso(1).slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);

    // Create a task due today first (triggers due_today)
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Will become overdue', dueDate: today },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // Now move it to yesterday (overdue)
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { dueDate: yesterday },
    });

    const listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    // Should have both: due_today (from creation) + overdue (from update)
    const types = listRes.json().map((n: any) => n.type);
    assert.ok(types.includes('due_today'));
    assert.ok(types.includes('overdue'));
  } finally {
    await ctx.cleanup();
  }
});

test('clearing the due date on update removes the date and its time', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`cleardate-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks?tz=UTC',
      headers: { cookie },
      payload: { title: 'Call Sam', dueDate: '2026-10-02', dueTime: '15:00' },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // A null date is the explicit "clear it" the modal sends; the time cannot
    // outlive its day, so it goes with it.
    const clearRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}?tz=UTC`,
      headers: { cookie },
      payload: { dueDate: null, dueTime: null },
    });
    assert.equal(clearRes.statusCode, 200);
    // Nulls are omitted from the response body, so a cleared date reads as absent.
    assert.equal(clearRes.json().dueDate, undefined);
    assert.equal(clearRes.json().dueTime, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('an update that omits the due date leaves it untouched', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`keepdate-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks?tz=UTC',
      headers: { cookie },
      payload: { title: 'Call Sam', dueDate: '2026-10-02', dueTime: '15:00' },
    });
    const taskId = createRes.json().id;

    // An absent key still means "unchanged", which is how unrelated edits keep
    // the schedule.
    const editRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}?tz=UTC`,
      headers: { cookie },
      payload: { title: 'Call Sam about the invoice' },
    });
    assert.equal(editRes.statusCode, 200);
    assert.equal(editRes.json().dueDate, '2026-10-02');
    assert.equal(editRes.json().dueTime, '15:00');
  } finally {
    await ctx.cleanup();
  }
});

test('a due time without a due date is still rejected', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`orphan-time-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks?tz=UTC',
      headers: { cookie },
      payload: { title: 'Call Sam', dueDate: '2026-10-02' },
    });
    const taskId = createRes.json().id;

    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}?tz=UTC`,
      headers: { cookie },
      payload: { dueDate: null, dueTime: '15:00' },
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('moving due date back to today after overdue does not duplicate', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`nodedup-${randomUUID()}@example.com`);
    const yesterday = daysAgoIso(1).slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Flip date', dueDate: yesterday },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // Should have an overdue notification
    let listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    assert.equal(listRes.json().length, 1);
    assert.equal(listRes.json()[0].type, 'overdue');

    // Move it to today
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { dueDate: today },
    });

    listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    // Should have both overdue + due_today (different types, both valid)
    const types = listRes.json().map((n: any) => n.type);
    assert.ok(types.includes('overdue'));
    assert.ok(types.includes('due_today'));

    // Moving it back to yesterday — overdue again but same day, should NOT duplicate
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { dueDate: yesterday },
    });

    listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    // Still only: 1 overdue + 1 due_today
    const overdueCount = listRes.json().filter((n: any) => n.type === 'overdue').length;
    assert.equal(overdueCount, 1);
  } finally {
    await ctx.cleanup();
  }
});

test('completing a task does not trigger notification on subsequent edits', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`done-${randomUUID()}@example.com`);
    const today = new Date().toISOString().slice(0, 10);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Done task', dueDate: today },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // Mark complete
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { completed: true },
    });

    // Should still have just the original due_today notification
    // (completing doesn't fire a trigger)
    let listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    assert.equal(listRes.json().length, 1);

    // Edit title while completed
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { title: 'Done task edited' },
    });

    listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    // No new notifications — still 1
    assert.equal(listRes.json().length, 1);
  } finally {
    await ctx.cleanup();
  }
});

test('uncompleting a due/overdue task triggers notification', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`undone-${randomUUID()}@example.com`);
    const yesterday = daysAgoIso(1).slice(0, 10);

    // Create overdue (incomplete, triggers overdue notification immediately)
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Undone overdue', dueDate: yesterday },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // Should have 1 notification (overdue from creation)
    let listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    assert.equal(listRes.json().length, 1);

    // Complete it — no new notification (completed tasks don't trigger)
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { completed: true },
    });

    listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    assert.equal(listRes.json().length, 1);

    // Uncomplete -- dedup prevents duplicate overdue on same day
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { completed: false },
    });

    listRes = await ctx.app.inject({
      method: 'GET',
      url: '/notifications?limit=10',
      headers: { cookie },
    });
    // Still 1 -- dedup prevents duplicate overdue for same task+type per day
    assert.equal(listRes.json().length, 1);
    assert.equal(listRes.json()[0].type, 'overdue');
  } finally {
    await ctx.cleanup();
  }
});

test('creating task with more than 50 subtasks returns 400 (4a)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`subtask-cap-${randomUUID()}@example.com`);

    // Create a task with 51 subtasks — should exceed maxItems: 50
    const subtasks = Array.from({ length: 51 }, (_, i) => ({
      title: `Subtask ${i + 1}`,
    }));

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: {
        title: 'Task with too many subtasks',
        subtasks,
      },
    });

    assert.equal(res.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('updating task with more than 50 labels returns 400 (4a)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`label-cap-${randomUUID()}@example.com`);

    // First create a task
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Label cap test' },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id;

    // Update with 51 label IDs
    const labels = Array.from({ length: 51 }, () => randomUUID());
    const updateRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { labels },
    });

    assert.equal(updateRes.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('updating task with self parent returns 400 and does not persist', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`self-parent-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Self parent route' },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id as string;

    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { parentId: taskId },
    });
    assert.equal(patchRes.statusCode, 400);
    assert.match(patchRes.json().message, /A task cannot be its own parent/);

    const fetchRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${taskId}`,
      headers: { cookie },
    });
    assert.equal(fetchRes.statusCode, 200);
    assert.equal(fetchRes.json().parentId, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks persist a due time with a due date, change it, and clear it with null', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`due-time-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Call Sam', dueDate: '2026-10-02', dueTime: '15:30' },
    });
    assert.equal(createRes.statusCode, 201);
    const created = createRes.json();
    assert.equal(created.dueDate, '2026-10-02');
    assert.equal(created.dueTime, '15:30');

    const changeRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${created.id}`,
      headers: { cookie },
      payload: { dueTime: '09:05' },
    });
    assert.equal(changeRes.statusCode, 200);
    assert.equal(changeRes.json().dueDate, '2026-10-02');
    assert.equal(changeRes.json().dueTime, '09:05');

    const unrelatedRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${created.id}`,
      headers: { cookie },
      payload: { title: 'Call Sam updated' },
    });
    assert.equal(unrelatedRes.statusCode, 200);
    assert.equal(unrelatedRes.json().dueTime, '09:05');

    const clearRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${created.id}`,
      headers: { cookie },
      payload: { dueTime: null },
    });
    assert.equal(clearRes.statusCode, 200);
    assert.equal(clearRes.json().dueDate, '2026-10-02');
    assert.equal(clearRes.json().dueTime, undefined);

    const fetchRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${created.id}`,
      headers: { cookie },
    });
    assert.equal(fetchRes.statusCode, 200);
    assert.equal(fetchRes.json().dueTime, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks reject malformed due times and a due time without a due date', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`due-time-invalid-${randomUUID()}@example.com`);

    for (const dueTime of ['3pm', '25:00', '12:60', 'noon', '15:00:00', '15:3', '']) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title: 'Invalid time', dueDate: '2026-10-02', dueTime },
      });
      assert.equal(res.statusCode, 400, `expected 400 for dueTime ${JSON.stringify(dueTime)}`);
    }

    const noDateRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Time only', dueTime: '15:00' },
    });
    assert.equal(noDateRes.statusCode, 400);
    assert.match(noDateRes.json().message, /A due time requires a due date/);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'No date yet' },
    });
    assert.equal(createRes.statusCode, 201);
    const taskId = createRes.json().id as string;

    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { dueTime: '15:00' },
    });
    assert.equal(patchRes.statusCode, 400);
    assert.match(patchRes.json().message, /A due time requires a due date/);

    const fetchRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${taskId}`,
      headers: { cookie },
    });
    assert.equal(fetchRes.statusCode, 200);
    assert.equal(fetchRes.json().dueTime, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('simple mode strips due time on create and update', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`due-time-simple-${randomUUID()}@example.com`);

    const simpleCreateRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: {
        title: 'Simple timed task',
        simpleMode: true,
        dueDate: '2026-10-02',
        dueTime: '15:30',
      },
    });
    assert.equal(simpleCreateRes.statusCode, 201);
    assert.equal(simpleCreateRes.json().dueDate, undefined);
    assert.equal(simpleCreateRes.json().dueTime, undefined);

    const timedRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Timed task', dueDate: '2026-10-02', dueTime: '15:30' },
    });
    assert.equal(timedRes.statusCode, 201);
    assert.equal(timedRes.json().dueTime, '15:30');
    const timedId = timedRes.json().id as string;

    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${timedId}`,
      headers: { cookie },
      payload: { simpleMode: true },
    });
    assert.equal(patchRes.statusCode, 200);
    assert.equal(patchRes.json().dueDate, undefined);
    assert.equal(patchRes.json().dueTime, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('a due-date-only PATCH schedules a simple-mode task', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`simple-schedule-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Water the plants', simpleMode: true },
    });
    assert.equal(createRes.statusCode, 201);
    const created = createRes.json();
    assert.equal(created.simpleMode, true);
    assert.equal(created.dueDate, undefined);

    // The calendar's No date quick action sends only the date.
    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${created.id}`,
      headers: { cookie },
      payload: { dueDate: '2026-11-05' },
    });
    assert.equal(patchRes.statusCode, 200);
    assert.equal(patchRes.json().dueDate, '2026-11-05');
    assert.equal(patchRes.json().simpleMode, false);

    // And it is now visible to the calendar's due-date window query.
    const listRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?dueFrom=2026-11-05&dueTo=2026-11-05&pageSize=100',
      headers: { cookie },
    });
    assert.equal(listRes.statusCode, 200);
    assert.deepEqual(
      listRes.json().data.map((row: { id: string }) => row.id),
      [created.id],
    );

    // An explicit simple mode still takes the schedule off.
    const stripRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${created.id}`,
      headers: { cookie },
      payload: { simpleMode: true },
    });
    assert.equal(stripRes.statusCode, 200);
    assert.equal(stripRes.json().dueDate, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks list filters by labelIds with ownership checks and validation', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`label-filter-${randomUUID()}@example.com`);

    const createLabel = async (name: string) => {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/labels',
        headers: { cookie },
        payload: { name },
      });
      assert.equal(response.statusCode, 201);
      return response.json().id as string;
    };
    const labelAId = await createLabel('Writing');
    const labelBId = await createLabel('Errand');

    const createTask = async (title: string, labels: string[]) => {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title, labels },
      });
      assert.equal(response.statusCode, 201);
      return response.json();
    };
    await createTask('Draft essay', [labelAId]);
    await createTask('Buy milk', [labelBId]);
    await createTask('Review draft, buy envelope', [labelAId, labelBId]);

    const titlesFor = async (ids?: string, mode?: 'any' | 'all', completed?: string) => {
      const query = new URLSearchParams({ includeSubtasks: 'true' });
      if (ids) query.set('labelIds', ids);
      if (mode) query.set('labelMode', mode);
      if (completed) query.set('completed', completed);
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/tasks?${query.toString()}`,
        headers: { cookie },
      });
      assert.equal(response.statusCode, 200);
      return response.json().data.map((t: { title: string }) => t.title) as string[];
    };

    // A single label returns every task carrying it.
    const onlyA = await titlesFor(labelAId);
    assert.deepEqual(new Set(onlyA), new Set(['Draft essay', 'Review draft, buy envelope']));

    // Multiple ids compose with OR semantics.
    const both = await titlesFor(`${labelAId},${labelBId}`);
    assert.equal(both.length, 3);

    // AND semantics only returns the task carrying every requested label.
    const everyLabel = await titlesFor(`${labelAId},${labelBId}`, 'all');
    assert.deepEqual(everyLabel, ['Review draft, buy envelope']);

    // An unowned id in an AND query can never be satisfied.
    const everyLabelWithForeign = await titlesFor(`${labelAId},${randomUUID()}`, 'all');
    assert.equal(everyLabelWithForeign.length, 0);

    // The filter narrows relative to an unfiltered list of the same view.
    const without = await titlesFor();
    assert.equal(without.length, 3);

    // A well-formed foreign id cannot match anything (ownership in SQL).
    const foreign = await titlesFor(randomUUID());
    assert.equal(foreign.length, 0);

    // Completion and deletion narrow the labeled set as they do elsewhere.
    const completedTask = await createTask('Completed labeled task', [labelAId]);
    await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${completedTask.id}`,
      headers: { cookie },
      payload: { completed: true },
    });
    const openA = await titlesFor(labelAId, undefined, 'false');
    assert.ok(!openA.includes('Completed labeled task'));
    const doneA = await titlesFor(labelAId, undefined, 'true');
    assert.ok(doneA.includes('Completed labeled task'));

    const deletedTask = await createTask('Deleted labeled task', [labelAId]);
    await ctx.app.inject({
      method: 'DELETE',
      url: `/tasks/${deletedTask.id}`,
      headers: { cookie },
    });
    const afterDelete = await titlesFor(labelAId);
    assert.ok(!afterDelete.includes('Deleted labeled task'));

    // The flat scope makes a labeled subtask discoverable in the filter.
    const parent = await createTask('Parent of labeled subtask', [labelAId]);
    await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Labeled subtask', labels: [labelBId], parentId: parent.id },
    });
    const labelBTitles = await titlesFor(labelBId);
    assert.ok(labelBTitles.includes('Labeled subtask'));

    // Pagination composes with the label filter instead of returning the whole set.
    const firstPage = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?labelIds=${labelAId}&includeSubtasks=true&completed=false&page=1&pageSize=2`,
      headers: { cookie },
    });
    assert.equal(firstPage.statusCode, 200);
    const firstPageBody = firstPage.json();
    assert.equal(firstPageBody.data.length, 2);
    assert.equal(firstPageBody.meta.total, 3);
    assert.equal(firstPageBody.meta.hasNextPage, true);

    const lastPage = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?labelIds=${labelAId}&includeSubtasks=true&completed=false&page=2&pageSize=2`,
      headers: { cookie },
    });
    assert.equal(lastPage.statusCode, 200);
    const lastPageBody = lastPage.json();
    assert.equal(lastPageBody.data.length, 1);
    assert.equal(lastPageBody.meta.hasNextPage, false);

    const malformed = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?labelIds=not-a-uuid',
      headers: { cookie },
    });
    assert.equal(malformed.statusCode, 400);

    const invalidMode = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?labelIds=${labelAId}&labelMode=some`,
      headers: { cookie },
    });
    assert.equal(invalidMode.statusCode, 400);

    const tooMany = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?labelIds=${Array.from({ length: 11 }, () => randomUUID()).join(',')}`,
      headers: { cookie },
    });
    assert.equal(tooMany.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks list composes project, priority, and label filters', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`composed-filter-${randomUUID()}@example.com`);

    const createProject = async (name: string) => {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/projects',
        headers: { cookie },
        payload: { name },
      });
      assert.equal(response.statusCode, 201);
      return response.json().id as string;
    };
    const workProjectId = await createProject('Work');
    const homeProjectId = await createProject('Home');

    const labelResponse = await ctx.app.inject({
      method: 'POST',
      url: '/labels',
      headers: { cookie },
      payload: { name: 'Focus' },
    });
    assert.equal(labelResponse.statusCode, 201);
    const focusLabelId = labelResponse.json().id as string;

    const createTask = async (
      title: string,
      priority: 'low' | 'medium' | 'high',
      projectId?: string,
      labels: string[] = [],
    ) => {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title, priority, status: 'today', ...(projectId ? { projectId } : {}), labels },
      });
      assert.equal(response.statusCode, 201);
    };
    await createTask('Work high focus', 'high', workProjectId, [focusLabelId]);
    await createTask('Work low', 'low', workProjectId);
    await createTask('Home high focus', 'high', homeProjectId, [focusLabelId]);
    await createTask('Unfiled high', 'high');

    const titlesFor = async (query: Record<string, string>) => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/tasks?${new URLSearchParams({ includeSubtasks: 'true', completed: 'false', ...query }).toString()}`,
        headers: { cookie },
      });
      assert.equal(response.statusCode, 200);
      // This test checks which tasks match, not their order. Tasks created in
      // the same millisecond tie on createdAt, so the server's order is not
      // deterministic here.
      return response
        .json()
        .data.map((task: { title: string }) => task.title)
        .sort() as string[];
    };

    assert.deepEqual(
      await titlesFor({ projectId: workProjectId }),
      ['Work high focus', 'Work low'].sort(),
    );
    assert.deepEqual(
      await titlesFor({ priority: 'high' }),
      ['Work high focus', 'Home high focus', 'Unfiled high'].sort(),
    );
    assert.deepEqual(
      await titlesFor({ projectId: workProjectId, priority: 'high', labelIds: focusLabelId }),
      ['Work high focus'],
    );

    const foreignProject = await titlesFor({ projectId: randomUUID() });
    assert.equal(foreignProject.length, 0);

    const badProject = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?projectId=not-a-project',
      headers: { cookie },
    });
    assert.equal(badProject.statusCode, 400);

    const badPriority = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?priority=urgent',
      headers: { cookie },
    });
    assert.equal(badPriority.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('clear completed removes non-kept completions only', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`clear-completed-${randomUUID()}@example.com`);

    const createTask = async (title: string) => {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title },
      });
      assert.equal(response.statusCode, 201);
      return response.json().id as string;
    };
    const updateTask = async (id: string, body: Record<string, unknown>) => {
      const response = await ctx.app.inject({
        method: 'PATCH',
        url: `/tasks/${id}`,
        headers: { cookie },
        payload: body,
      });
      assert.equal(response.statusCode, 200);
    };

    const done = await createTask('Regular done');
    const kept = await createTask('Kept forever');
    await createTask('Still active');
    await updateTask(done, { completed: true });
    await updateTask(kept, { completed: true, permanentArchive: true });

    const clear = await ctx.app.inject({
      method: 'DELETE',
      url: '/tasks/completed',
      headers: { cookie },
    });
    assert.equal(clear.statusCode, 200);
    assert.deepEqual(clear.json(), { ok: true, removed: 1 });

    const remaining = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?pageSize=50',
      headers: { cookie },
    });
    assert.equal(remaining.statusCode, 200);
    const titles = remaining.json().data.map((task: { title: string }) => task.title);
    assert.ok(titles.includes('Still active'));
    assert.ok(titles.includes('Kept forever'));
    assert.ok(!titles.includes('Regular done'));

    const unauthorized = await ctx.app.inject({ method: 'DELETE', url: '/tasks/completed' });
    assert.equal(unauthorized.statusCode, 401);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks can be created and updated without a project', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`unfiled-${randomUUID()}@example.com`);

    const omitted = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Unfiled by omission' },
    });
    assert.equal(omitted.statusCode, 201);
    assert.equal(omitted.json().projectId, undefined);

    const explicitNull = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Unfiled by null', projectId: null },
    });
    assert.equal(explicitNull.statusCode, 201);
    assert.equal(explicitNull.json().projectId, undefined);

    const titleOnly = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${omitted.json().id}`,
      headers: { cookie },
      payload: { title: 'Still unfiled' },
    });
    assert.equal(titleOnly.statusCode, 200);
    assert.equal(titleOnly.json().projectId, undefined);

    const clear = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${explicitNull.json().id}`,
      headers: { cookie },
      payload: { projectId: null },
    });
    assert.equal(clear.statusCode, 200);
    assert.equal(clear.json().projectId, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('Inbox view requires incomplete, undated, unfiled tasks', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`inbox-view-${randomUUID()}@example.com`);

    const projectResponse = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Inbox View Project' },
    });
    assert.equal(projectResponse.statusCode, 201);
    const projectId = projectResponse.json().id as string;

    const taskResponse = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Inbox candidate', status: 'inbox' },
    });
    assert.equal(taskResponse.statusCode, 201);
    const taskId = taskResponse.json().id as string;

    const filedDirectly = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Filed while inbox-status', status: 'inbox', projectId },
    });
    assert.equal(filedDirectly.statusCode, 201);

    const inbox = async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/tasks?view=inbox&tz=UTC',
        headers: { cookie },
      });
      assert.equal(response.statusCode, 200);
      return response.json().data as Array<{ id: string; title: string }>;
    };

    let rows = await inbox();
    assert.ok(rows.some((task) => task.id === taskId));
    assert.ok(!rows.some((task) => task.id === filedDirectly.json().id));

    const fileTask = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { projectId },
    });
    assert.equal(fileTask.statusCode, 200);

    rows = await inbox();
    assert.ok(!rows.some((task) => task.id === taskId), 'filing removes a task from Inbox');

    const unfileTask = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { projectId: null },
    });
    assert.equal(unfileTask.statusCode, 200);

    rows = await inbox();
    assert.ok(
      rows.some((task) => task.id === taskId),
      'clearing the project returns it to Inbox',
    );

    const schedule = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { dueDate: DateTime.now().toISODate() },
    });
    assert.equal(schedule.statusCode, 200);

    rows = await inbox();
    assert.ok(!rows.some((task) => task.id === taskId), 'scheduling removes a task from Inbox');

    const complete = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { cookie },
      payload: { completed: true },
    });
    assert.equal(complete.statusCode, 200);

    rows = await inbox();
    assert.ok(!rows.some((task) => task.id === taskId), 'completing removes a task from Inbox');
  } finally {
    await ctx.cleanup();
  }
});

test('retired projects resolve to unfiled on task writes and stay hidden', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`retired-${randomUUID()}@example.com`);

    const createProject = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Retired Project' },
    });
    assert.equal(createProject.statusCode, 201);
    const retiredProjectId = createProject.json().id as string;

    const { db } = await import('../db/client.js');
    await db
      .update(projects)
      .set({ retiredAt: new Date().toISOString() })
      .where(eq(projects.id, retiredProjectId));

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Stale create', projectId: retiredProjectId },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().projectId, undefined);

    const plainTask = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Stale update target' },
    });
    assert.equal(plainTask.statusCode, 201);

    const updated = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${plainTask.json().id}`,
      headers: { cookie },
      payload: { projectId: retiredProjectId },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().projectId, undefined);

    const list = await ctx.app.inject({ method: 'GET', url: '/projects', headers: { cookie } });
    assert.equal(list.statusCode, 200);
    assert.ok(!list.json().some((project: { id: string }) => project.id === retiredProjectId));

    const detail = await ctx.app.inject({
      method: 'GET',
      url: `/projects/${retiredProjectId}`,
      headers: { cookie },
    });
    assert.equal(detail.statusCode, 404);

    const projectTasks = await ctx.app.inject({
      method: 'GET',
      url: `/projects/${retiredProjectId}/tasks`,
      headers: { cookie },
    });
    assert.equal(projectTasks.statusCode, 404);
  } finally {
    await ctx.cleanup();
  }
});

test('soft-deleted tasks stay in Trash for 30 days and can be restored', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`trash-${randomUUID()}@example.com`);
    const { db } = await import('../db/client.js');
    const { tasks: tasksTable } = await import('../db/schema.js');

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Trashed task' },
    });
    assert.equal(created.statusCode, 201);
    const taskId = created.json().id as string;

    // Mirror the project-deletion path: a soft-delete marker, not a hard delete.
    await db
      .update(tasksTable)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(tasksTable.id, taskId));

    // Task views no longer run cleanup. A fresh soft-delete must survive any
    // read instead of being permanently erased (the P1 regression).
    const listed = await ctx.app.inject({ method: 'GET', url: '/tasks', headers: { cookie } });
    assert.equal(listed.statusCode, 200);
    assert.ok(!listed.json().data.some((task: { id: string }) => task.id === taskId));
    const [survivor] = await db
      .select({ id: tasksTable.id })
      .from(tasksTable)
      .where(eq(tasksTable.id, taskId))
      .limit(1);
    assert.ok(survivor, 'freshly soft-deleted task must still exist after a task view');

    const trashed = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?deleted=true&includeSubtasks=true',
      headers: { cookie },
    });
    assert.equal(trashed.statusCode, 200);
    const trashedTask = trashed.json().data.find((task: { id: string }) => task.id === taskId) as {
      deletedAt?: string;
    };
    assert.ok(trashedTask, 'soft-deleted task is listed in Trash');
    assert.ok(trashedTask.deletedAt, 'Trash entries expose their deletion timestamp');

    const restored = await ctx.app.inject({
      method: 'POST',
      url: `/tasks/${taskId}/restore`,
      headers: { cookie },
    });
    assert.equal(restored.statusCode, 200);

    const afterRestore = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie },
    });
    assert.ok(
      afterRestore.json().data.some((task: { id: string }) => task.id === taskId),
      'restored task is visible in the normal task list again',
    );

    const again = await ctx.app.inject({
      method: 'POST',
      url: `/tasks/${taskId}/restore`,
      headers: { cookie },
    });
    assert.equal(again.statusCode, 404, 'restoring an active task is not found');

    // Once past the recovery window the cleanup mutation purges it for good.
    const [taskOwner] = await db
      .select({ userId: tasksTable.userId })
      .from(tasksTable)
      .where(eq(tasksTable.id, taskId))
      .limit(1);
    const { projects: projectsTable } = await import('../db/schema.js');
    const oldProjId = randomUUID();
    await db.insert(projectsTable).values({
      id: oldProjId,
      name: 'Old Retired Project',
      ownerId: taskOwner!.userId!,
      retiredAt: daysAgoIso(31),
      createdAt: daysAgoIso(35),
      updatedAt: daysAgoIso(31),
    });

    await db
      .update(tasksTable)
      .set({ deletedAt: daysAgoIso(31) })
      .where(eq(tasksTable.id, taskId));

    // Even an expired entry must survive a read; only the explicit cleanup
    // mutation is allowed to delete it.
    await ctx.app.inject({ method: 'GET', url: '/tasks', headers: { cookie } });
    const [survivorAfterRead] = await db
      .select({ id: tasksTable.id })
      .from(tasksTable)
      .where(eq(tasksTable.id, taskId))
      .limit(1);
    assert.ok(survivorAfterRead, 'a GET must never purge expired Trash entries');

    const cleaned = await ctx.app.inject({
      method: 'POST',
      url: '/tasks/retention/cleanup',
      headers: { cookie },
    });
    assert.equal(cleaned.statusCode, 200);
    assert.deepEqual(cleaned.json(), { ok: true });

    const [purged] = await db
      .select({ id: tasksTable.id })
      .from(tasksTable)
      .where(eq(tasksTable.id, taskId))
      .limit(1);
    assert.equal(purged, undefined, 'expired Trash entries are permanently removed');
    const [purgedProj] = await db
      .select({ id: projectsTable.id })
      .from(projectsTable)
      .where(eq(projectsTable.id, oldProjId))
      .limit(1);
    assert.equal(purgedProj, undefined, 'expired retired projects are permanently removed');
  } finally {
    await ctx.cleanup();
  }
});

test('unassigned filter and batch patch move several tasks into a project at once', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`batch-${randomUUID()}@example.com`);

    const projectResponse = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Batching Target' },
    });
    assert.equal(projectResponse.statusCode, 201);
    const projectId = projectResponse.json().id as string;

    const sectionResponse = await ctx.app.inject({
      method: 'POST',
      url: `/projects/${projectId}/sections`,
      headers: { cookie },
      payload: { name: 'Triage' },
    });
    assert.equal(sectionResponse.statusCode, 201);
    const sectionId = sectionResponse.json().id as string;

    const ids: string[] = [];
    for (const title of ['Loose one', 'Loose two']) {
      const created = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie },
        payload: { title },
      });
      assert.equal(created.statusCode, 201);
      ids.push(created.json().id as string);
    }
    const filed = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Already filed', projectId },
    });
    assert.equal(filed.statusCode, 201);
    const filedId = filed.json().id as string;

    const unassigned = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?unassigned=true&pageSize=100',
      headers: { cookie },
    });
    assert.equal(unassigned.statusCode, 200);
    const unassignedIds = unassigned.json().data.map((task: { id: string }) => task.id);
    assert.ok(unassignedIds.includes(ids[0]));
    assert.ok(unassignedIds.includes(ids[1]));
    assert.ok(!unassignedIds.includes(filedId), 'filed tasks are excluded');

    const missingId = randomUUID();
    const batch = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: [...ids, missingId],
        patch: { projectId, sectionId, priority: 'high' },
      },
    });
    assert.equal(batch.statusCode, 200);
    assert.equal(batch.json().updated, 2, 'missing ids are skipped, not fatal');
    assert.deepEqual(batch.json().missing, [missingId], 'missing ids are reported in response');

    for (const id of ids) {
      const updated = await ctx.app.inject({
        method: 'GET',
        url: `/tasks/${id}`,
        headers: { cookie },
      });
      assert.equal(updated.json().projectId, projectId);
      assert.equal(updated.json().sectionId, sectionId);
      assert.equal(updated.json().priority, 'high');
    }

    const after = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?unassigned=true&pageSize=100',
      headers: { cookie },
    });
    assert.ok(
      !after.json().data.some((task: { id: string }) => ids.includes(task.id)),
      'batched tasks left the unassigned pool',
    );
  } finally {
    await ctx.cleanup();
  }
});

test('batch patch enforces atomicity, reports missing/trashed ids, and rejects >100 ids', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`batch-atomic-${randomUUID()}@example.com`);

    const p1Res = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Batch Atomic 1' },
    });
    assert.equal(p1Res.statusCode, 201);
    const p1Id = p1Res.json().id as string;

    const p2Res = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Batch Atomic 2' },
    });
    assert.equal(p2Res.statusCode, 201);
    const p2Id = p2Res.json().id as string;

    const p2SectionRes = await ctx.app.inject({
      method: 'POST',
      url: `/projects/${p2Id}/sections`,
      headers: { cookie },
      payload: { name: 'P2 Section' },
    });
    assert.equal(p2SectionRes.statusCode, 201);
    const p2SectionId = p2SectionRes.json().id as string;

    const task1Res = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Atomic task 1' },
    });
    const task2Res = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Atomic task 2' },
    });
    const task1Id = task1Res.json().id as string;
    const task2Id = task2Res.json().id as string;

    // (a) Section from a different project fails and entire batch rolls back atomically
    const mismatchedSectionRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: [task1Id, task2Id],
        patch: { projectId: p1Id, sectionId: p2SectionId },
      },
    });
    assert.equal(mismatchedSectionRes.statusCode, 400);

    // Verify rollback: neither task was modified
    for (const id of [task1Id, task2Id]) {
      const getRes = await ctx.app.inject({
        method: 'GET',
        url: `/tasks/${id}`,
        headers: { cookie },
      });
      assert.equal(getRes.statusCode, 200);
      assert.equal(getRes.json().projectId, undefined);
      assert.equal(getRes.json().sectionId, undefined);
    }

    // (b) Trashed / missing ID mixed into a valid batch is skipped, reported in missing, rest applied
    const trashedRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'To be trashed' },
    });
    const trashedId = trashedRes.json().id as string;
    const deleteRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/tasks/${trashedId}`,
      headers: { cookie },
    });
    assert.equal(deleteRes.statusCode, 200);

    const nonExistentId = randomUUID();
    const partialBatchRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: [task1Id, trashedId, task2Id, nonExistentId],
        patch: { projectId: p1Id, priority: 'high' },
      },
    });
    assert.equal(partialBatchRes.statusCode, 200);
    const partialJson = partialBatchRes.json();
    assert.equal(partialJson.ok, true);
    assert.equal(partialJson.updated, 2);
    assert.deepEqual(partialJson.missing.slice().sort(), [trashedId, nonExistentId].slice().sort());

    for (const id of [task1Id, task2Id]) {
      const getRes = await ctx.app.inject({
        method: 'GET',
        url: `/tasks/${id}`,
        headers: { cookie },
      });
      assert.equal(getRes.json().projectId, p1Id);
      assert.equal(getRes.json().priority, 'high');
    }

    // (c) More than 100 task IDs rejected by schema validation (400 Bad Request)
    const tooManyIds = Array.from({ length: 101 }, () => randomUUID());
    const overLimitRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: tooManyIds,
        patch: { priority: 'low' },
      },
    });
    assert.equal(overLimitRes.statusCode, 400);

    // (d) Per-task fields (subtasks, title, parentId, recurrenceRule) are rejected by schema validation
    const forbiddenSubtasksRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: [task1Id],
        patch: { subtasks: [{ title: 'Injected subtask' }] },
      },
    });
    assert.equal(forbiddenSubtasksRes.statusCode, 400);

    const forbiddenTitleRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: [task1Id],
        patch: { title: 'Overwritten title' },
      },
    });
    assert.equal(forbiddenTitleRes.statusCode, 400);

    const forbiddenParentRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie },
      payload: {
        taskIds: [task1Id],
        patch: { parentId: task2Id },
      },
    });
    assert.equal(forbiddenParentRes.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('PATCH /tasks/:id rejects missing or foreign parentId with 404 (SEC-6)', async () => {
  const ctx = await createAuthedApp();

  try {
    const ownerCookie = await signUpAndGetCookie(`sec6-owner-${randomUUID()}@example.com`);
    const otherCookie = await signUpAndGetCookie(`sec6-other-${randomUUID()}@example.com`);

    const ownerTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: ownerCookie },
      payload: { title: 'Owner task' },
    });
    assert.equal(ownerTaskRes.statusCode, 201);
    const ownerTaskId = ownerTaskRes.json().id as string;

    const foreignTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: otherCookie },
      payload: { title: 'Foreign task' },
    });
    assert.equal(foreignTaskRes.statusCode, 201);
    const foreignTaskId = foreignTaskRes.json().id as string;

    const crossUserPatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: ownerCookie },
      payload: { parentId: foreignTaskId },
    });
    assert.equal(crossUserPatch.statusCode, 404);

    const missingParentPatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: ownerCookie },
      payload: { parentId: randomUUID() },
    });
    assert.equal(missingParentPatch.statusCode, 404);

    const fetchRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: ownerCookie },
    });
    assert.equal(fetchRes.statusCode, 200);
    assert.equal(fetchRes.json().parentId, undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('reparenting a task that already has subtasks is rejected with 400 (SEC-6)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`sec6-reparent-${randomUUID()}@example.com`);

    const targetParentRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Top-level target parent' },
    });
    assert.equal(targetParentRes.statusCode, 201);
    const targetParentId = targetParentRes.json().id as string;

    const parentWithChildRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: {
        title: 'Task that already has a subtask',
        subtasks: [{ title: 'Existing subtask' }],
      },
    });
    assert.equal(parentWithChildRes.statusCode, 201);
    const parentWithChildId = parentWithChildRes.json().id as string;

    const reparentRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${parentWithChildId}`,
      headers: { cookie },
      payload: { parentId: targetParentId },
    });
    assert.equal(reparentRes.statusCode, 400);

    const createWithParentAndSubtasksRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: {
        title: 'Nested subtask attempt',
        parentId: targetParentId,
        subtasks: [{ title: 'Grandchild' }],
      },
    });
    assert.equal(createWithParentAndSubtasksRes.statusCode, 400);

    const fetchRes = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${parentWithChildId}`,
      headers: { cookie },
    });
    assert.equal(fetchRes.statusCode, 200);
    assert.equal(fetchRes.json().parentId, undefined);

    // If the only subtask is trashed (deletedAt set), reparenting should be allowed.
    const { db } = await import('../db/client.js');
    db.update(tasks)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(tasks.parentId, parentWithChildId))
      .run();

    const reparentAfterTrashRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${parentWithChildId}`,
      headers: { cookie },
      payload: { parentId: targetParentId },
    });
    assert.equal(reparentAfterTrashRes.statusCode, 200);
    assert.equal(reparentAfterTrashRes.json().parentId, targetParentId);
  } finally {
    await ctx.cleanup();
  }
});

test('POST /tasks rejects public baseTaskId with 400 (SEC-6)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`sec6-basetask-${randomUUID()}@example.com`);

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: {
        title: 'Injected baseTaskId',
        baseTaskId: randomUUID(),
      },
    });
    assert.equal(createRes.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('PATCH /tasks/:id re-reads inside transaction for concurrent completions, partial patches, and delete races (DATA-3)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`data3-tasks-${randomUUID()}@example.com`);

    // 1. Concurrent completion of a recurring task must materialize only ONE next instance.
    const recurringProjectRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Recurring Race Project' },
    });
    assert.equal(recurringProjectRes.statusCode, 201);
    const recurringProjectId = recurringProjectRes.json().id as string;

    const recurringRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: {
        title: 'Concurrent Recurring',
        dueDate: '2026-12-01',
        recurrenceRule: { frequency: 'daily', interval: 1 },
      },
    });
    assert.equal(recurringRes.statusCode, 201);
    const recurringId = recurringRes.json().id as string;

    const [compA, compB] = await Promise.all([
      ctx.app.inject({
        method: 'PATCH',
        url: `/tasks/${recurringId}`,
        headers: { cookie },
        payload: { completed: true, projectId: recurringProjectId },
      }),
      ctx.app.inject({
        method: 'PATCH',
        url: `/tasks/${recurringId}`,
        headers: { cookie },
        payload: { completed: true, projectId: recurringProjectId },
      }),
    ]);
    assert.equal(compA.statusCode, 200);
    assert.equal(compB.statusCode, 200);

    const listAfterComplete = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?completed=false',
      headers: { cookie },
    });
    assert.equal(listAfterComplete.statusCode, 200);
    const openChildren = (listAfterComplete.json().data as Array<{ baseTaskId?: string }>).filter(
      (task) => task.baseTaskId === recurringId,
    );
    assert.equal(
      openChildren.length,
      1,
      'concurrent completion must materialize only one instance',
    );

    // 2. Concurrent partial patches must both survive without clobbering each other.
    const partialRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Original Title', priority: 'low' },
    });
    assert.equal(partialRes.statusCode, 201);
    const partialId = partialRes.json().id as string;

    const [patchTitle, patchPriority] = await Promise.all([
      ctx.app.inject({
        method: 'PATCH',
        url: `/tasks/${partialId}`,
        headers: { cookie },
        payload: { title: 'Updated Title' },
      }),
      ctx.app.inject({
        method: 'PATCH',
        url: `/tasks/${partialId}`,
        headers: { cookie },
        payload: { priority: 'high' },
      }),
    ]);
    assert.equal(patchTitle.statusCode, 200);
    assert.equal(patchPriority.statusCode, 200);

    const fetchedPartial = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${partialId}`,
      headers: { cookie },
    });
    assert.equal(fetchedPartial.statusCode, 200);
    assert.equal(fetchedPartial.json().title, 'Updated Title');
    assert.equal(fetchedPartial.json().priority, 'high');

    // 3. Racing PATCH against DELETE must return 404 (not 500).
    const projectRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie },
      payload: { name: 'Race Project' },
    });
    assert.equal(projectRes.statusCode, 201);
    const projectId = projectRes.json().id as string;

    const doomedRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Doomed Task' },
    });
    assert.equal(doomedRes.statusCode, 201);
    const doomedId = doomedRes.json().id as string;

    const [racePatch, raceDelete] = await Promise.all([
      ctx.app.inject({
        method: 'PATCH',
        url: `/tasks/${doomedId}`,
        headers: { cookie },
        payload: { projectId, priority: 'high' },
      }),
      ctx.app.inject({
        method: 'DELETE',
        url: `/tasks/${doomedId}`,
        headers: { cookie },
      }),
    ]);
    assert.equal(raceDelete.statusCode, 200);
    // Whichever transaction enters BEGIN IMMEDIATE first wins: PATCH before
    // DELETE returns 200; PATCH after DELETE returns 404 (never 500).
    assert.ok(
      racePatch.statusCode === 200 || racePatch.statusCode === 404,
      `expected 200 or 404 from PATCH during delete race, got ${racePatch.statusCode}`,
    );

    const postDeletePatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${doomedId}`,
      headers: { cookie },
      payload: { projectId, priority: 'high' },
    });
    assert.equal(postDeletePatch.statusCode, 404);
  } finally {
    await ctx.cleanup();
  }
});

test('POST /tasks/:id/restore restores unfiled tasks sharing the same deletedAt batch (DATA-4)', async () => {
  const ctx = await createAuthedApp();

  try {
    const cookie = await signUpAndGetCookie(`data4-batch-restore-${randomUUID()}@example.com`);

    const createOne = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Unfiled Batch A' },
    });
    const createTwo = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'Unfiled Batch B' },
    });
    assert.equal(createOne.statusCode, 201);
    assert.equal(createTwo.statusCode, 201);
    const idA = createOne.json().id as string;
    const idB = createTwo.json().id as string;

    const sharedDeletedAt = new Date().toISOString();
    const { db } = await import('../db/client.js');
    const { inArray } = await import('drizzle-orm');
    db.update(tasks)
      .set({ deletedAt: sharedDeletedAt })
      .where(inArray(tasks.id, [idA, idB]))
      .run();

    const restoreRes = await ctx.app.inject({
      method: 'POST',
      url: `/tasks/${idA}/restore`,
      headers: { cookie },
    });
    assert.equal(restoreRes.statusCode, 200);

    const fetchA = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${idA}`,
      headers: { cookie },
    });
    const fetchB = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${idB}`,
      headers: { cookie },
    });
    assert.equal(fetchA.statusCode, 200);
    assert.equal(fetchB.statusCode, 200);
  } finally {
    await ctx.cleanup();
  }
});

test('tasks endpoints enforce ownership across direct mutations, batch updates, and foreign FKs (IDOR)', async () => {
  const ctx = await createAuthedApp();

  try {
    const ownerCookie = await signUpAndGetCookie(`idor-task-owner-${randomUUID()}@example.com`);
    const attackerCookie = await signUpAndGetCookie(
      `idor-task-attacker-${randomUUID()}@example.com`,
    );

    const ownerProjectRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { cookie: ownerCookie },
      payload: { name: 'Owner Project' },
    });
    assert.equal(ownerProjectRes.statusCode, 201);
    const ownerProjectId = ownerProjectRes.json().id as string;

    const ownerSectionRes = await ctx.app.inject({
      method: 'POST',
      url: `/projects/${ownerProjectId}/sections`,
      headers: { cookie: ownerCookie },
      payload: { name: 'Owner Section' },
    });
    assert.equal(ownerSectionRes.statusCode, 201);
    const ownerSectionId = ownerSectionRes.json().id as string;

    const ownerLabelRes = await ctx.app.inject({
      method: 'POST',
      url: '/labels',
      headers: { cookie: ownerCookie },
      payload: { name: 'OwnerSecretLabel' },
    });
    assert.equal(ownerLabelRes.statusCode, 201);
    const ownerLabelId = ownerLabelRes.json().id as string;

    const ownerTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: ownerCookie },
      payload: {
        title: 'Owner Task',
        projectId: ownerProjectId,
        sectionId: ownerSectionId,
        labels: [ownerLabelId],
      },
    });
    assert.equal(ownerTaskRes.statusCode, 201);
    const ownerTaskId = ownerTaskRes.json().id as string;

    const ownerTrashedRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: ownerCookie },
      payload: { title: 'Owner Trashed Task' },
    });
    assert.equal(ownerTrashedRes.statusCode, 201);
    const ownerTrashedId = ownerTrashedRes.json().id as string;
    const { db } = await import('../db/client.js');
    db.update(tasks)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(tasks.id, ownerTrashedId))
      .run();

    const attackerTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: { title: 'Attacker Task' },
    });
    assert.equal(attackerTaskRes.statusCode, 201);
    const attackerTaskId = attackerTaskRes.json().id as string;

    // Cross-user direct task operations must return 404
    const crossGet = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: attackerCookie },
    });
    assert.equal(crossGet.statusCode, 404);

    const crossPatch = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: attackerCookie },
      payload: { title: 'Hijacked', completed: true },
    });
    assert.equal(crossPatch.statusCode, 404);

    const crossDelete = await ctx.app.inject({
      method: 'DELETE',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: attackerCookie },
    });
    assert.equal(crossDelete.statusCode, 404);

    const crossRestore = await ctx.app.inject({
      method: 'POST',
      url: `/tasks/${ownerTrashedId}/restore`,
      headers: { cookie: attackerCookie },
    });
    assert.equal(crossRestore.statusCode, 404);

    // Cross-user query filters must not expose owner's tasks
    const filterByForeignProject = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?projectId=${ownerProjectId}`,
      headers: { cookie: attackerCookie },
    });
    assert.equal(filterByForeignProject.statusCode, 200);
    assert.equal(filterByForeignProject.json().data.length, 0);

    const filterByForeignParent = await ctx.app.inject({
      method: 'GET',
      url: `/tasks?parentId=${ownerTaskId}`,
      headers: { cookie: attackerCookie },
    });
    assert.equal(filterByForeignParent.statusCode, 200);
    assert.equal(filterByForeignParent.json().data.length, 0);

    // Creating a task with foreign parentId returns 404; foreign labels are ignored
    const createForeignParent = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: { title: 'Subtask attack', parentId: ownerTaskId },
    });
    assert.equal(createForeignParent.statusCode, 404);

    const createForeignLabel = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: { title: 'Label probe', labels: [ownerLabelId] },
    });
    assert.equal(createForeignLabel.statusCode, 201);
    assert.deepEqual(createForeignLabel.json().labels, []);

    // Updating a task with foreign sectionId returns 400; foreign labels are ignored
    const patchForeignSection = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${attackerTaskId}`,
      headers: { cookie: attackerCookie },
      payload: { sectionId: ownerSectionId },
    });
    assert.equal(patchForeignSection.statusCode, 400);

    const patchForeignLabel = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${attackerTaskId}`,
      headers: { cookie: attackerCookie },
      payload: { labels: [ownerLabelId] },
    });
    assert.equal(patchForeignLabel.statusCode, 200);
    assert.deepEqual(patchForeignLabel.json().labels, []);

    // Batch PATCH skips foreign taskIds without mutating them and rejects foreign patch FKs
    const batchForeignTask = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: {
        taskIds: [ownerTaskId],
        patch: { completed: true },
      },
    });
    assert.equal(batchForeignTask.statusCode, 200);
    assert.equal(batchForeignTask.json().updated, 0);
    assert.deepEqual(batchForeignTask.json().missing, [ownerTaskId]);

    const batchForeignProject = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: {
        taskIds: [attackerTaskId],
        patch: { projectId: ownerProjectId },
      },
    });
    assert.equal(batchForeignProject.statusCode, 404);

    const batchForeignSection = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: {
        taskIds: [attackerTaskId],
        patch: { sectionId: ownerSectionId },
      },
    });
    assert.equal(batchForeignSection.statusCode, 400);

    const batchForeignLabel = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { cookie: attackerCookie },
      payload: {
        taskIds: [attackerTaskId],
        patch: { labels: [ownerLabelId] },
      },
    });
    assert.equal(batchForeignLabel.statusCode, 200);
    const verifyAttackerTask = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${attackerTaskId}`,
      headers: { cookie: attackerCookie },
    });
    assert.equal(verifyAttackerTask.statusCode, 200);
    assert.deepEqual(verifyAttackerTask.json().labels, []);

    // Owner's active and trashed tasks remain untouched
    const verifyOwnerTask = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${ownerTaskId}`,
      headers: { cookie: ownerCookie },
    });
    assert.equal(verifyOwnerTask.statusCode, 200);
    assert.equal(verifyOwnerTask.json().title, 'Owner Task');
    assert.equal(verifyOwnerTask.json().completed, false);
    assert.deepEqual(verifyOwnerTask.json().labels, [ownerLabelId]);

    const verifyOwnerTrashed = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${ownerTrashedId}`,
      headers: { cookie: ownerCookie },
    });
    assert.equal(
      verifyOwnerTrashed.statusCode,
      404,
      'trashed task must not be restored by attacker',
    );
  } finally {
    await ctx.cleanup();
  }
});
