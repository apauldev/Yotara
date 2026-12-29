import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';

// Ensure the SQLite singleton uses a shared temp DB before any module imports it.
import '../db/test-db.js';

import { db } from '../db/client.js';
import { notifications, projects, tasks, users } from '../db/schema.js';
import { nowIsoTimestamp } from '../lib/timestamps.js';
import { deleteProjectForOwner } from './project-service.js';
import {
  nextUniqueDeletionStamp,
  restoreTaskForOwner,
  trashTaskForOwner,
} from './task-retention-service.js';

function seedUser() {
  const id = `trash-user-${randomUUID()}`;
  const now = new Date();
  db.insert(users)
    .values({
      id,
      name: 'Trash Tester',
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function insertTask(
  overrides: Partial<typeof tasks.$inferInsert> & { userId: string; title: string },
) {
  const id = overrides.id ?? randomUUID();
  const now = nowIsoTimestamp();
  db.insert(tasks)
    .values({
      id,
      status: 'inbox',
      priority: 'medium',
      completed: false,
      order: 0,
      simpleMode: true,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    })
    .run();
  return id;
}

test('trashTaskForOwner cascades direct subtasks, incomplete recurrence instances, and their subtasks, and clears notifications', () => {
  const ownerId = seedUser();
  const otherId = seedUser();
  const now = nowIsoTimestamp();

  const templateId = insertTask({ userId: ownerId, title: 'Recurring template' });
  const directSubtaskId = insertTask({
    userId: ownerId,
    parentId: templateId,
    title: 'Direct subtask',
  });
  const openInstanceId = insertTask({
    userId: ownerId,
    baseTaskId: templateId,
    completed: false,
    title: 'Open instance',
  });
  const instanceSubtaskId = insertTask({
    userId: ownerId,
    parentId: openInstanceId,
    title: 'Subtask of open instance',
  });
  const completedInstanceId = insertTask({
    userId: ownerId,
    baseTaskId: templateId,
    completed: true,
    archivedAt: now,
    title: 'Completed history instance',
  });
  const alreadyTrashedSubtaskId = insertTask({
    userId: ownerId,
    parentId: templateId,
    deletedAt: '2026-01-01T00:00:00.000Z',
    title: 'Already trashed subtask',
  });

  db.insert(notifications)
    .values([
      {
        id: randomUUID(),
        userId: ownerId,
        taskId: templateId,
        type: 'due_today',
        title: 'Template due',
        read: false,
        createdAt: now,
      },
      {
        id: randomUUID(),
        userId: ownerId,
        taskId: instanceSubtaskId,
        type: 'due_today',
        title: 'Instance subtask due',
        read: false,
        createdAt: now,
      },
    ])
    .run();

  // Cross-user and missing tasks return null.
  assert.equal(trashTaskForOwner(otherId, templateId), null);
  assert.equal(trashTaskForOwner(ownerId, randomUUID()), null);

  const result = trashTaskForOwner(ownerId, templateId);
  assert.deepEqual(result, { trashed: 4 });

  // Trashing again returns null.
  assert.equal(trashTaskForOwner(ownerId, templateId), null);

  const read = (id: string) => db.select().from(tasks).where(eq(tasks.id, id)).get();
  const template = read(templateId);
  const directSubtask = read(directSubtaskId);
  const openInstance = read(openInstanceId);
  const instanceSubtask = read(instanceSubtaskId);
  const completedInstance = read(completedInstanceId);
  const oldSubtask = read(alreadyTrashedSubtaskId);

  assert.ok(template?.deletedAt);
  assert.equal(directSubtask?.deletedAt, template.deletedAt);
  assert.equal(openInstance?.deletedAt, template.deletedAt);
  assert.equal(instanceSubtask?.deletedAt, template.deletedAt);
  assert.equal(completedInstance?.deletedAt, null, 'completed history must stay untouched');
  assert.equal(oldSubtask?.deletedAt, '2026-01-01T00:00:00.000Z');

  assert.equal(
    db.select().from(notifications).where(eq(notifications.userId, ownerId)).all().length,
    0,
    'due notifications for trashed tasks must be cleared',
  );

  // Restoring brings back the parent + cascaded children together.
  assert.equal(restoreTaskForOwner(ownerId, templateId), true);
  assert.equal(read(templateId)?.deletedAt, null);
  assert.equal(read(directSubtaskId)?.deletedAt, null);
  assert.equal(read(openInstanceId)?.deletedAt, null);
  assert.equal(read(instanceSubtaskId)?.deletedAt, null);
  assert.equal(read(oldSubtask?.id ?? '')?.deletedAt, '2026-01-01T00:00:00.000Z');
});

test('trashing a single subtask or recurrence instance leaves its parent/template active', () => {
  const ownerId = seedUser();
  const parentId = insertTask({ userId: ownerId, title: 'Parent' });
  const subtaskId = insertTask({ userId: ownerId, parentId, title: 'Subtask' });
  const instanceId = insertTask({ userId: ownerId, baseTaskId: parentId, title: 'Instance' });

  assert.deepEqual(trashTaskForOwner(ownerId, subtaskId), { trashed: 1 });
  assert.deepEqual(trashTaskForOwner(ownerId, instanceId), { trashed: 1 });

  const parent = db.select().from(tasks).where(eq(tasks.id, parentId)).get();
  assert.equal(parent?.deletedAt, null);
});

test('nextUniqueDeletionStamp keeps same-ms unfiled trashes and project retirements distinct', async () => {
  const ownerId = seedUser();
  const taskA = insertTask({ userId: ownerId, title: 'Unfiled A' });
  const taskB = insertTask({ userId: ownerId, title: 'Unfiled B' });
  const projectId = randomUUID();
  const now = nowIsoTimestamp();
  db.insert(projects)
    .values({
      id: projectId,
      ownerId,
      name: 'Retired Project',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  insertTask({ userId: ownerId, projectId, title: 'Project task' });

  const originalNow = Date.now;
  const fixedMs = 1_798_000_000_000;
  Date.now = () => fixedMs;
  try {
    trashTaskForOwner(ownerId, taskA);
    trashTaskForOwner(ownerId, taskB);
    await deleteProjectForOwner(projectId, ownerId, { keepTasks: false });
  } finally {
    Date.now = originalNow;
  }

  const stampA = db.select().from(tasks).where(eq(tasks.id, taskA)).get()?.deletedAt;
  const stampB = db.select().from(tasks).where(eq(tasks.id, taskB)).get()?.deletedAt;
  const retiredStamp = db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .get()?.retiredAt;

  assert.ok(stampA && stampB && retiredStamp);
  assert.equal(new Set([stampA, stampB, retiredStamp]).size, 3);

  // Restoring taskA leaves taskB trashed and project retired.
  assert.equal(restoreTaskForOwner(ownerId, taskA), true);
  assert.equal(db.select().from(tasks).where(eq(tasks.id, taskA)).get()?.deletedAt, null);
  assert.equal(db.select().from(tasks).where(eq(tasks.id, taskB)).get()?.deletedAt, stampB);
  assert.equal(
    db.select().from(projects).where(eq(projects.id, projectId)).get()?.retiredAt,
    retiredStamp,
  );

  // Direct helper call also advances past existing stamps.
  const collisionCheck = db.transaction(
    (tx) => {
      const original = Date.now;
      Date.now = () => fixedMs;
      try {
        return nextUniqueDeletionStamp(tx, ownerId);
      } finally {
        Date.now = original;
      }
    },
    { behavior: 'immediate' },
  );
  assert.ok(!new Set([stampB, retiredStamp]).has(collisionCheck));
});

test('restoring a task whose project was retired separately detaches to unfiled instead of un-retiring it', () => {
  const ownerId = seedUser();
  const projectId = randomUUID();
  const now = nowIsoTimestamp();
  db.insert(projects)
    .values({
      id: projectId,
      ownerId,
      name: 'Separate retirement',
      retiredAt: '2026-12-01T00:00:00.000Z',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const taskId = insertTask({ userId: ownerId, projectId, title: 'Task in project' });
  trashTaskForOwner(ownerId, taskId);
  assert.equal(restoreTaskForOwner(ownerId, taskId), true);

  const restored = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  assert.equal(restored?.deletedAt, null);
  assert.equal(restored?.projectId, null);
  assert.equal(project?.retiredAt, '2026-12-01T00:00:00.000Z');
});
