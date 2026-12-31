import { and, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { db, type Database } from '../db/client.js';
import { projects, tasks } from '../db/schema.js';
import { nowIsoTimestamp } from '../lib/timestamps.js';
import type { TaskRow } from './task-mapper.js';
import { getTaskForOwnerSync } from './task-query-service.js';
import { getArchiveAutoDeleteForOwner } from './task-policy.js';
import { clearDueNotificationsForTask } from './notification-service.js';

const DELETE_BATCH_SIZE = 500;

/**
 * Collect matching parent task ids first, delete their non-kept subtasks,
 * then delete the matched tasks inside the caller's transaction so SQLite's
 * ON DELETE SET NULL never promotes unkept subtasks to top-level tasks while
 * keeping any subtask explicitly marked `permanentArchive` (which SQLite then
 * detaches via ON DELETE SET NULL).
 */
function deleteTasksWithSubtasks(
  client: Database,
  ownerId: string,
  conditions: [SQL, ...SQL[]],
): number {
  if (conditions.length === 0) {
    throw new Error('deleteTasksWithSubtasks requires at least one filter condition');
  }

  const matched = client
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.userId, ownerId), ...conditions))
    .all();
  if (matched.length === 0) {
    return 0;
  }

  const ids = matched.map((row) => row.id);
  let totalChanges = 0;

  for (let i = 0; i < ids.length; i += DELETE_BATCH_SIZE) {
    const chunk = ids.slice(i, i + DELETE_BATCH_SIZE);
    totalChanges += client
      .delete(tasks)
      .where(
        and(
          inArray(tasks.parentId, chunk),
          eq(tasks.userId, ownerId),
          eq(tasks.permanentArchive, false),
        ),
      )
      .run().changes;
    totalChanges += client
      .delete(tasks)
      .where(and(inArray(tasks.id, chunk), eq(tasks.userId, ownerId)))
      .run().changes;
  }

  return totalChanges;
}

export async function cleanupExpiredArchivedTasks(ownerId: string): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffIso = cutoff.toISOString();

  return db.transaction(
    (tx) => {
      // Soft-deleted tasks stay in Trash for the same 30-day recovery window as
      // completed tasks. Only purge rows that have aged past it — deleting every
      // deletedAt row here made "recover within 30 days" impossible.
      deleteTasksWithSubtasks(tx, ownerId, [
        isNotNull(tasks.deletedAt),
        sql`${tasks.deletedAt} < ${cutoffIso}`,
      ]);

      // Retired projects whose tasks have aged past the recovery window are
      // also purged so soft-deleted projects don't linger in SQLite forever.
      tx.delete(projects)
        .where(
          and(
            eq(projects.ownerId, ownerId),
            isNotNull(projects.retiredAt),
            sql`${projects.retiredAt} < ${cutoffIso}`,
          ),
        )
        .run();

      const archiveAutoDelete = getArchiveAutoDeleteForOwner(ownerId, tx);
      if (!archiveAutoDelete) {
        return 0;
      }

      deleteTasksWithSubtasks(tx, ownerId, [
        eq(tasks.completed, true),
        eq(tasks.permanentArchive, false),
        isNotNull(tasks.archivedAt),
        isNull(tasks.deletedAt),
        sql`${tasks.archivedAt} < ${cutoffIso}`,
      ]);

      return 1;
    },
    { behavior: 'immediate' },
  );
}

/**
 * Remove every completed task that is not marked permanentArchive right now,
 * instead of waiting for the 30-day auto-clear. Kept tasks (permanentArchive)
 * are untouched; tasks soft-deleted elsewhere also go, matching the eventual
 * purge in cleanupExpiredArchivedTasks.
 */
export function clearCompletedTasksForOwner(ownerId: string, tx?: Database): number {
  const run = (client: Database) =>
    deleteTasksWithSubtasks(client, ownerId, [
      eq(tasks.completed, true),
      eq(tasks.permanentArchive, false),
    ]);

  return tx ? run(tx) : db.transaction(run, { behavior: 'immediate' });
}

export function deleteTaskForOwner(
  ownerId: string,
  taskId: string,
  existing?: TaskRow | null,
  tx?: Database,
): boolean | null {
  const run = (client: Database) => {
    const row = existing ?? getTaskForOwnerSync(taskId, ownerId, client);
    if (!row) {
      return null;
    }

    // Remove open due/overdue notifications for this task and any cascaded
    // subtasks/recurring instances before deleting them.
    const childIds = client
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, ownerId),
          sql`(${tasks.parentId} = ${taskId} OR ${tasks.baseTaskId} = ${taskId})`,
        ),
      )
      .all()
      .map((child) => child.id);
    clearDueNotificationsForTask(client, ownerId, [taskId, ...childIds]);

    // Cascade-delete subtasks
    client
      .delete(tasks)
      .where(and(eq(tasks.parentId, taskId), eq(tasks.userId, ownerId)))
      .run();

    // Cascade-delete materialized instances (if this is a recurring template)
    client
      .delete(tasks)
      .where(and(eq(tasks.baseTaskId, taskId), eq(tasks.userId, ownerId)))
      .run();

    client
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, ownerId)))
      .run();

    return true;
  };

  return tx ? run(tx) : db.transaction(run, { behavior: 'immediate' });
}

/**
 * Pick an ISO-8601 deletion/retirement stamp unused by any existing trashed
 * task or retired project owned by `ownerId`.
 *
 * `restoreTaskForOwner` groups deletions by identical `deleted_at` /
 * `retired_at` timestamps; advancing by +1 ms inside an immediate transaction
 * prevents two unrelated trashes (or a concurrent/same-ms project retirement)
 * from colliding and restoring together.
 */
export function nextUniqueDeletionStamp(client: Database, ownerId: string): string {
  let candidateMs = Date.now();
  while (true) {
    const candidate = new Date(candidateMs).toISOString();
    const [taskHit] = client
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.userId, ownerId), eq(tasks.deletedAt, candidate)))
      .limit(1)
      .all();
    if (!taskHit) {
      const [projectHit] = client
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.ownerId, ownerId), eq(projects.retiredAt, candidate)))
        .limit(1)
        .all();
      if (!projectHit) {
        return candidate;
      }
    }
    candidateMs += 1;
  }
}

/**
 * Soft-delete a single task into 30-day Trash.
 *
 * Cascades a single collision-free `deletedAt` stamp to:
 *   1. the target task,
 *   2. its non-deleted direct subtasks (`parentId = taskId`),
 *   3. non-deleted, incomplete materialized recurrence instances (`baseTaskId = taskId`),
 *   4. non-deleted subtasks belonging to those matched recurrence instances.
 *
 * Completed historical recurrence instances are left untouched in Archive.
 * Due/overdue notifications for every trashed row are cleared atomically.
 */
export function trashTaskForOwner(ownerId: string, taskId: string): { trashed: number } | null {
  return db.transaction(
    (client) => {
      const [target] = client
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.userId, ownerId), isNull(tasks.deletedAt)))
        .limit(1)
        .all();

      if (!target) {
        return null;
      }

      const directSubtaskIds = client
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.userId, ownerId), eq(tasks.parentId, taskId), isNull(tasks.deletedAt)))
        .all()
        .map((row) => row.id);

      const instanceIds = client
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, ownerId),
            eq(tasks.baseTaskId, taskId),
            eq(tasks.completed, false),
            isNull(tasks.deletedAt),
          ),
        )
        .all()
        .map((row) => row.id);

      const instanceSubtaskIds: string[] = [];
      for (let i = 0; i < instanceIds.length; i += DELETE_BATCH_SIZE) {
        const chunk = instanceIds.slice(i, i + DELETE_BATCH_SIZE);
        const rows = client
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(eq(tasks.userId, ownerId), inArray(tasks.parentId, chunk), isNull(tasks.deletedAt)),
          )
          .all();
        for (const row of rows) {
          instanceSubtaskIds.push(row.id);
        }
      }

      const allIds = [
        ...new Set([taskId, ...directSubtaskIds, ...instanceIds, ...instanceSubtaskIds]),
      ];
      const deletedAt = nextUniqueDeletionStamp(client, ownerId);

      clearDueNotificationsForTask(client, ownerId, allIds);

      let trashed = 0;
      for (let i = 0; i < allIds.length; i += DELETE_BATCH_SIZE) {
        const chunk = allIds.slice(i, i + DELETE_BATCH_SIZE);
        trashed += client
          .update(tasks)
          .set({ deletedAt, updatedAt: deletedAt })
          .where(and(eq(tasks.userId, ownerId), inArray(tasks.id, chunk), isNull(tasks.deletedAt)))
          .run().changes;
      }

      return { trashed };
    },
    { behavior: 'immediate' },
  );
}

/**
 * Restore a whole deletion from Trash. A project deletion stamps the project
 * and every one of its tasks with the same moment, so restoring any task brings
 * back the project and the complete task batch together.
 */
export function restoreTaskForOwner(ownerId: string, taskId: string): boolean {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffIso = cutoff.toISOString();

  const run = (client: Database) => {
    const [target] = client
      .select({ deletedAt: tasks.deletedAt, projectId: tasks.projectId })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, ownerId), isNotNull(tasks.deletedAt)))
      .limit(1)
      .all();

    if (!target?.deletedAt || target.deletedAt < cutoffIso) {
      return false;
    }

    const now = nowIsoTimestamp();
    let detachFromRetiredProject = false;
    if (target.projectId) {
      const [projectRow] = client
        .select({ retiredAt: projects.retiredAt })
        .from(projects)
        .where(and(eq(projects.id, target.projectId), eq(projects.ownerId, ownerId)))
        .limit(1)
        .all();

      if (projectRow?.retiredAt) {
        if (projectRow.retiredAt === target.deletedAt) {
          // The project was retired with the same stamp; un-retire it so the
          // tasks land back in their original project.
          client
            .update(projects)
            .set({ retiredAt: null, updatedAt: now })
            .where(
              and(
                eq(projects.id, target.projectId),
                eq(projects.ownerId, ownerId),
                eq(projects.retiredAt, target.deletedAt),
              ),
            )
            .run();
        } else {
          // The project was retired separately under another stamp and must stay
          // retired; detach restored tasks rather than leaving active tasks
          // pointing at a retired (404) project.
          detachFromRetiredProject = true;
        }
      }
    }

    const restored = client
      .update(tasks)
      .set(
        detachFromRetiredProject
          ? { deletedAt: null, projectId: null, sectionId: null, updatedAt: now }
          : { deletedAt: null, updatedAt: now },
      )
      .where(
        target.projectId
          ? and(
              eq(tasks.userId, ownerId),
              eq(tasks.projectId, target.projectId),
              eq(tasks.deletedAt, target.deletedAt),
            )
          : and(eq(tasks.userId, ownerId), eq(tasks.deletedAt, target.deletedAt)),
      )
      .run();

    return restored.changes > 0;
  };

  return db.transaction(run, { behavior: 'immediate' });
}
