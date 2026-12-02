import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { projects, tasks, users } from '../db/schema.js';
import { nowIsoTimestamp } from '../lib/timestamps.js';

async function setupTestDb() {
  const dbFile = join(tmpdir(), `yotara-retention-test-${randomUUID()}.db`);
  process.env['DATABASE_URL'] = dbFile;

  const { db, sqlite } = await import('../db/client.js');
  const taskRetentionService = await import('./task-retention-service.js');
  const taskQueryService = await import('./task-query-service.js');

  return {
    db,
    sqlite,
    taskRetentionService,
    taskQueryService,
    cleanup() {
      sqlite.close();
      rmSync(dbFile, { force: true });
      delete process.env['DATABASE_URL'];
    },
  };
}

test('Task Retention Service Lifecycle', async (t) => {
  const ctx = await setupTestDb();
  const ownerId = randomUUID();
  const now = nowIsoTimestamp();

  try {
    await ctx.db.insert(users).values({
      id: ownerId,
      name: 'Retention Test User',
      email: `${ownerId}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await t.test('deleteTaskForOwner cascades to subtasks and recurring instances', async () => {
      const parentTaskId = randomUUID();
      const subtaskId = randomUUID();
      const instanceTaskId = randomUUID();

      await ctx.db.insert(tasks).values([
        {
          id: parentTaskId,
          userId: ownerId,
          title: 'Parent Task',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          simpleMode: false,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: subtaskId,
          userId: ownerId,
          parentId: parentTaskId,
          title: 'Subtask',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          simpleMode: false,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: instanceTaskId,
          userId: ownerId,
          baseTaskId: parentTaskId,
          title: 'Recurring Instance',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          simpleMode: false,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const deleted = ctx.taskRetentionService.deleteTaskForOwner(ownerId, parentTaskId);
      assert.equal(deleted, true);

      // Verify all rows are gone
      const parentCheck = ctx.taskQueryService.getTaskForOwnerSync(parentTaskId, ownerId);
      const subtaskCheck = ctx.taskQueryService.getTaskForOwnerSync(subtaskId, ownerId);
      const instanceCheck = ctx.taskQueryService.getTaskForOwnerSync(instanceTaskId, ownerId);
      assert.equal(parentCheck, null);
      assert.equal(subtaskCheck, null);
      assert.equal(instanceCheck, null);
    });

    await t.test('clearCompletedTasksForOwner preserves permanentArchive tasks', async () => {
      const normalCompletedId = randomUUID();
      const permanentCompletedId = randomUUID();

      await ctx.db.insert(tasks).values([
        {
          id: normalCompletedId,
          userId: ownerId,
          title: 'Normal Completed',
          status: 'done',
          priority: 'medium',
          completed: true,
          permanentArchive: false,
          simpleMode: false,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: permanentCompletedId,
          userId: ownerId,
          title: 'Permanent Completed',
          status: 'done',
          priority: 'medium',
          completed: true,
          permanentArchive: true,
          simpleMode: false,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const clearedCount = ctx.taskRetentionService.clearCompletedTasksForOwner(ownerId);
      assert.equal(clearedCount, 1);

      const normalCheck = ctx.taskQueryService.getTaskForOwnerSync(normalCompletedId, ownerId);
      const permanentCheck = ctx.taskQueryService.getTaskForOwnerSync(
        permanentCompletedId,
        ownerId,
      );
      assert.equal(normalCheck, null);
      assert.ok(permanentCheck);
      assert.equal(permanentCheck.id, permanentCompletedId);
    });

    await t.test('restoreTaskForOwner un-retires deleted project and restores tasks', async () => {
      const projectId = randomUUID();
      const taskId = randomUUID();
      const deletedAt = new Date().toISOString();

      await ctx.db.insert(projects).values({
        id: projectId,
        ownerId,
        name: 'Restorable Project',
        retiredAt: deletedAt,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.insert(tasks).values({
        id: taskId,
        userId: ownerId,
        projectId,
        title: 'Project Task in Trash',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: false,
        deletedAt,
        order: 0,
        createdAt: now,
        updatedAt: now,
      });

      const restored = ctx.taskRetentionService.restoreTaskForOwner(ownerId, taskId);
      assert.equal(restored, true);

      // Verify task deletedAt is null
      const taskCheck = ctx.taskQueryService.getTaskForOwnerSync(taskId, ownerId);
      assert.ok(taskCheck);
      assert.equal(taskCheck.deletedAt, null);

      // Verify project retiredAt is null
      const [projectCheck] = ctx.db.select().from(projects).where(eq(projects.id, projectId)).all();
      assert.equal(projectCheck.retiredAt, null);
    });

    await t.test(
      'restoreTaskForOwner does not un-retire a project with a different retiredAt stamp (DATA-4)',
      async () => {
        const projectId = randomUUID();
        const earlierTaskId = randomUUID();
        const laterTaskId = randomUUID();
        const t1 = new Date(Date.now() - 60_000).toISOString();
        const t2 = new Date().toISOString();

        await ctx.db.insert(projects).values({
          id: projectId,
          ownerId,
          name: 'Retired Later Project',
          retiredAt: t2,
          createdAt: now,
          updatedAt: now,
        });

        await ctx.db.insert(tasks).values([
          {
            id: earlierTaskId,
            userId: ownerId,
            projectId,
            title: 'Task deleted earlier',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            simpleMode: false,
            deletedAt: t1,
            order: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: laterTaskId,
            userId: ownerId,
            projectId,
            title: 'Task deleted with project',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            simpleMode: false,
            deletedAt: t2,
            order: 0,
            createdAt: now,
            updatedAt: now,
          },
        ]);

        const restored = ctx.taskRetentionService.restoreTaskForOwner(ownerId, earlierTaskId);
        assert.equal(restored, true);

        const [projectCheck] = ctx.db
          .select()
          .from(projects)
          .where(eq(projects.id, projectId))
          .all();
        assert.equal(
          projectCheck.retiredAt,
          t2,
          'project retired at T2 must stay retired when restoring a task deleted at T1',
        );

        const restoredTask = ctx.taskQueryService.getTaskForOwnerSync(earlierTaskId, ownerId);
        assert.ok(restoredTask);
        assert.equal(
          restoredTask.projectId,
          null,
          'restored task must be detached from a project that remains retired',
        );
      },
    );

    await t.test(
      'clearCompletedTasksForOwner cascades to subtasks instead of promoting them (DATA-4)',
      async () => {
        const parentId = randomUUID();
        const childId = randomUUID();

        await ctx.db.insert(tasks).values([
          {
            id: parentId,
            userId: ownerId,
            title: 'Completed Parent',
            status: 'done',
            priority: 'medium',
            completed: true,
            permanentArchive: false,
            simpleMode: false,
            archivedAt: now,
            order: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: childId,
            userId: ownerId,
            parentId,
            title: 'Incomplete Child Subtask',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            permanentArchive: false,
            simpleMode: false,
            order: 0,
            createdAt: now,
            updatedAt: now,
          },
        ]);

        const cleared = ctx.taskRetentionService.clearCompletedTasksForOwner(ownerId);
        assert.equal(cleared, 2);

        const childRows = ctx.db.select().from(tasks).where(eq(tasks.id, childId)).all();
        assert.equal(childRows.length, 0, 'subtask must be deleted with its cleared parent');
      },
    );

    await t.test(
      'cleanupExpiredArchivedTasks cascades subtasks on both expired archived and expired trashed parents (DATA-4)',
      async () => {
        const expiredIso = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
        const archivedParentId = randomUUID();
        const archivedChildId = randomUUID();
        const trashedParentId = randomUUID();
        const trashedChildId = randomUUID();

        await ctx.db.insert(tasks).values([
          {
            id: archivedParentId,
            userId: ownerId,
            title: 'Expired Archived Parent',
            status: 'done',
            priority: 'medium',
            completed: true,
            permanentArchive: false,
            simpleMode: false,
            archivedAt: expiredIso,
            order: 0,
            createdAt: expiredIso,
            updatedAt: expiredIso,
          },
          {
            id: archivedChildId,
            userId: ownerId,
            parentId: archivedParentId,
            title: 'Archived Parent Subtask',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            permanentArchive: false,
            simpleMode: false,
            order: 0,
            createdAt: expiredIso,
            updatedAt: expiredIso,
          },
          {
            id: trashedParentId,
            userId: ownerId,
            title: 'Expired Trashed Parent',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            simpleMode: false,
            deletedAt: expiredIso,
            order: 0,
            createdAt: expiredIso,
            updatedAt: expiredIso,
          },
          {
            id: trashedChildId,
            userId: ownerId,
            parentId: trashedParentId,
            title: 'Trashed Parent Subtask',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            simpleMode: false,
            order: 0,
            createdAt: expiredIso,
            updatedAt: expiredIso,
          },
        ]);

        await ctx.taskRetentionService.cleanupExpiredArchivedTasks(ownerId);

        assert.equal(
          ctx.db.select().from(tasks).where(eq(tasks.id, archivedChildId)).all().length,
          0,
          'subtask of expired archived parent must be deleted, not promoted',
        );
        assert.equal(
          ctx.db.select().from(tasks).where(eq(tasks.id, trashedChildId)).all().length,
          0,
          'subtask of expired trashed parent must be deleted, not promoted',
        );
      },
    );

    await t.test(
      'clearCompletedTasksForOwner and cleanupExpiredArchivedTasks preserve permanentArchive subtasks',
      async () => {
        const expiredIso = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
        const clearParentId = randomUUID();
        const keptClearSubtaskId = randomUUID();

        await ctx.db.insert(tasks).values([
          {
            id: clearParentId,
            userId: ownerId,
            title: 'Cleared Parent',
            status: 'done',
            priority: 'medium',
            completed: true,
            permanentArchive: false,
            simpleMode: false,
            archivedAt: now,
            order: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: keptClearSubtaskId,
            userId: ownerId,
            parentId: clearParentId,
            title: 'Kept Completed Subtask (Clear)',
            status: 'done',
            priority: 'medium',
            completed: true,
            permanentArchive: true,
            simpleMode: false,
            archivedAt: now,
            order: 0,
            createdAt: now,
            updatedAt: now,
          },
        ]);

        const cleared = ctx.taskRetentionService.clearCompletedTasksForOwner(ownerId);
        assert.equal(cleared, 1);

        const [keptClearRow] = ctx.db
          .select()
          .from(tasks)
          .where(eq(tasks.id, keptClearSubtaskId))
          .all();
        assert.ok(keptClearRow, 'kept subtask must survive clearCompletedTasksForOwner');
        assert.equal(keptClearRow.parentId, null);

        const expiredParentId = randomUUID();
        const keptExpiredSubtaskId = randomUUID();
        await ctx.db.insert(tasks).values([
          {
            id: expiredParentId,
            userId: ownerId,
            title: 'Expired Parent',
            status: 'done',
            priority: 'medium',
            completed: true,
            permanentArchive: false,
            simpleMode: false,
            archivedAt: expiredIso,
            order: 0,
            createdAt: expiredIso,
            updatedAt: expiredIso,
          },
          {
            id: keptExpiredSubtaskId,
            userId: ownerId,
            parentId: expiredParentId,
            title: 'Kept Completed Subtask (Expired)',
            status: 'done',
            priority: 'medium',
            completed: true,
            permanentArchive: true,
            simpleMode: false,
            archivedAt: expiredIso,
            order: 0,
            createdAt: expiredIso,
            updatedAt: expiredIso,
          },
        ]);

        await ctx.taskRetentionService.cleanupExpiredArchivedTasks(ownerId);

        const [keptExpiredRow] = ctx.db
          .select()
          .from(tasks)
          .where(eq(tasks.id, keptExpiredSubtaskId))
          .all();
        assert.ok(keptExpiredRow, 'kept subtask must survive cleanupExpiredArchivedTasks');
        assert.equal(keptExpiredRow.parentId, null);
      },
    );
  } finally {
    ctx.cleanup();
  }
});
