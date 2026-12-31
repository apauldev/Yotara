import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  DEFAULT_LABELS,
  DEFAULT_LABEL_ICON,
  pickLabelColorForName,
  type CreateLabelDto,
  type Label,
  type LabelIcon,
  type UpdateLabelDto,
} from '@yotara/shared';
import { db, type Database } from '../db/client.js';
import { labels, taskLabels, tasks } from '../db/schema.js';
import { labelNameKey } from '../lib/label-name.js';
import { normalizeHexColor, normalizeLabelIcon } from '../lib/label-values.js';
import { nowIsoTimestamp } from '../lib/timestamps.js';
import { BadRequestError, ConflictError } from '../lib/app-error.js';

/** A label the onboarding seeder may insert; the server fills omitted fields. */
export interface LabelSeed {
  name: string;
  color?: string;
  icon?: LabelIcon;
}

/**
 * Idempotent under the (user_id, name_norm) unique index: repeated onboarding
 * calls and races are absorbed by ON CONFLICT DO NOTHING. Callers gate this on
 * the onboarding-incomplete → complete transition, so it never resurrects a
 * label the person later deleted or renamed.
 */
export function seedDefaultLabelsForOwner(
  ownerId: string,
  labelsToSeed: readonly LabelSeed[] = DEFAULT_LABELS,
  tx?: Database,
) {
  if (labelsToSeed.length === 0) {
    return;
  }

  const client = tx ?? db;
  const now = nowIsoTimestamp();
  client
    .insert(labels)
    .values(
      labelsToSeed.map((label) => {
        const name = label.name.trim();
        return {
          id: randomUUID(),
          userId: ownerId,
          name,
          nameNorm: labelNameKey(name),
          color: label.color ?? pickLabelColor(name),
          icon: label.icon ?? DEFAULT_LABEL_ICON,
          pinned: false,
          createdAt: now,
          updatedAt: now,
        };
      }),
    )
    .onConflictDoNothing()
    .run();
}

/**
 * Label list with truthful counts: one row per label, joined to tasks once.
 *   openTaskCount      — attached tasks that are not completed and not deleted
 *   completedTaskCount — attached, completed, not deleted
 *   totalTaskCount     — attached, not deleted (open + completed)
 *   taskCount          — legacy alias of totalTaskCount kept for older clients
 * Subtasks are included: the flat all-non-deleted-task scope keeps the
 * directory count, pane counts, and filtered lists in agreement.
 */
export async function listLabelsForOwner(ownerId: string): Promise<Label[]> {
  const rows = await db
    .select({
      id: labels.id,
      userId: labels.userId,
      name: labels.name,
      color: labels.color,
      icon: labels.icon,
      pinned: labels.pinned,
      createdAt: labels.createdAt,
      updatedAt: labels.updatedAt,
      openTaskCount: sql<number>`coalesce(sum(case when ${tasks.completed} = 0 then 1 else 0 end), 0)`,
      completedTaskCount: sql<number>`coalesce(sum(case when ${tasks.completed} = 1 then 1 else 0 end), 0)`,
      totalTaskCount: sql<number>`coalesce(count(${tasks.id}), 0)`,
    })
    .from(labels)
    .leftJoin(taskLabels, eq(taskLabels.labelId, labels.id))
    .leftJoin(tasks, and(eq(taskLabels.taskId, tasks.id), sql`${tasks.deletedAt} IS NULL`))
    .where(eq(labels.userId, ownerId))
    .groupBy(
      labels.id,
      labels.userId,
      labels.name,
      labels.color,
      labels.icon,
      labels.pinned,
      labels.createdAt,
      labels.updatedAt,
    )
    .orderBy(desc(labels.pinned), asc(labels.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    icon: row.icon as LabelIcon,
    pinned: row.pinned,
    userId: row.userId,
    openTaskCount: row.openTaskCount,
    completedTaskCount: row.completedTaskCount,
    totalTaskCount: row.totalTaskCount,
    taskCount: row.totalTaskCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export function getLabelForOwner(labelId: string, ownerId: string, tx?: Database) {
  const client = tx ?? db;
  const [row] = client
    .select()
    .from(labels)
    .where(and(eq(labels.id, labelId), eq(labels.userId, ownerId)))
    .limit(1)
    .all();
  return row ?? null;
}

/** Unicode case/whitespace-insensitive duplicate lookup within one owner's labels. */
function findLabelByNameForOwner(ownerId: string, name: string, tx?: Database) {
  const client = tx ?? db;
  const [row] = client
    .select({ id: labels.id, name: labels.name })
    .from(labels)
    .where(and(eq(labels.userId, ownerId), eq(labels.nameNorm, labelNameKey(name))))
    .limit(1)
    .all();
  return row ?? null;
}

/**
 * Re-throws the pre-insert constraint race as a 409. The startup migration
 * adds UNIQUE INDEX labels(user_id, name_norm), so two rapid
 * create/open-combos cannot both succeed; one loser gets this error.
 */
function isLabelUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const code = (error as { code?: string }).code;
  if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return true;
  }
  if (code !== 'SQLITE_CONSTRAINT') {
    return false;
  }

  // Older SQLite/better-sqlite3 combinations only expose the base constraint
  // code. In that case the message is the only safe way to distinguish this
  // index from an unrelated FK/CHECK failure.
  const message = (error as { message?: string }).message ?? '';
  return (
    /UNIQUE constraint failed/i.test(message) &&
    /idx_labels_user_name_unique|labels\./i.test(message)
  );
}

export async function createLabelForOwner(ownerId: string, body: CreateLabelDto) {
  const name = body.name.trim();
  if (!name) {
    throw new BadRequestError('A label name is required');
  }

  const match = findLabelByNameForOwner(ownerId, name);
  if (match) {
    throw new ConflictError(`A label named "${match.name}" already exists`, {
      existingLabel: match,
    });
  }

  const color = body.color?.trim() ? normalizeHexColor(body.color, 'Color') : pickLabelColor(name);
  const icon = normalizeLabelIcon(body.icon);
  const pinned = body.pinned ?? false;

  const now = nowIsoTimestamp();
  const id = randomUUID();
  try {
    await db.insert(labels).values({
      id,
      userId: ownerId,
      name,
      nameNorm: labelNameKey(name),
      color,
      icon,
      pinned,
      createdAt: now,
      updatedAt: now,
    });
  } catch (error) {
    if (isLabelUniqueConstraintError(error)) {
      const winner = findLabelByNameForOwner(ownerId, name);
      throw new ConflictError(`A label named "${winner?.name ?? name}" already exists`, {
        existingLabel: winner ?? null,
      });
    }
    throw error;
  }

  const [label] = await db.select().from(labels).where(eq(labels.id, id)).limit(1);
  return label ?? null;
}

export async function updateLabelForOwner(ownerId: string, labelId: string, body: UpdateLabelDto) {
  const current = await getLabelForOwner(labelId, ownerId);
  if (!current) {
    return null;
  }

  const name = body.name !== undefined ? body.name.trim() : current.name;
  if (name === '' && body.name !== undefined) {
    throw new BadRequestError('A label name is required');
  }

  // Renaming may collide with another of the owner's labels. Unchanged names
  // (and unchanged legacy colors) are never re-validated.
  if (body.name !== undefined && name !== current.name) {
    const match = findLabelByNameForOwner(ownerId, name);
    if (match && match.id !== current.id) {
      throw new ConflictError(`A label named "${match.name}" already exists`, {
        existingLabel: match,
      });
    }
  }

  const color =
    body.color !== undefined && body.color.trim() !== current.color
      ? normalizeHexColor(body.color, 'Color')
      : current.color;
  const icon = body.icon !== undefined ? normalizeLabelIcon(body.icon) : current.icon;
  const pinned = body.pinned !== undefined ? body.pinned : current.pinned;

  try {
    await db
      .update(labels)
      .set({
        name,
        nameNorm: labelNameKey(name),
        color,
        icon,
        pinned,
        updatedAt: nowIsoTimestamp(),
      })
      .where(and(eq(labels.id, labelId), eq(labels.userId, ownerId)));
  } catch (error) {
    if (isLabelUniqueConstraintError(error)) {
      const winner = findLabelByNameForOwner(ownerId, name);
      throw new ConflictError(`A label named "${winner?.name ?? name}" already exists`, {
        existingLabel: winner ?? null,
      });
    }
    throw error;
  }

  const [label] = await db.select().from(labels).where(eq(labels.id, labelId)).limit(1);
  return label ?? null;
}

export function deleteLabelForOwner(ownerId: string, labelId: string, tx?: Database) {
  const run = (client: Database) => {
    const current = getLabelForOwner(labelId, ownerId, client);
    if (!current) {
      return null;
    }

    client.delete(taskLabels).where(eq(taskLabels.labelId, labelId)).run();
    client
      .delete(labels)
      .where(and(eq(labels.id, labelId), eq(labels.userId, ownerId)))
      .run();
    return true;
  };

  return tx ? run(tx) : db.transaction(run, { behavior: 'immediate' });
}

/**
 * Merge `sourceId` into `targetId`: every task association moves to the
 * target (deduplicating tasks that already had it), then the source label is
 * deleted. The whole operation is one immediate transaction so a failure can
 * never orphan associations. Returns the number of associations actually
 * moved (source associations already on the target are deduplicated, not
 * counted), or null when either label is missing for this owner.
 */
export function mergeLabelForOwner(
  ownerId: string,
  sourceId: string,
  targetId: string,
): { movedTaskCount: number } | null {
  if (sourceId === targetId) {
    throw new BadRequestError('A label cannot be merged into itself');
  }

  return db.transaction(
    (client) => {
      const source = getLabelForOwner(sourceId, ownerId, client);
      const target = getLabelForOwner(targetId, ownerId, client);
      if (!source || !target) {
        return null;
      }

      const sourceRows = client
        .select({ taskId: taskLabels.taskId })
        .from(taskLabels)
        .where(eq(taskLabels.labelId, sourceId))
        .all();
      const targetTaskIds = new Set(
        client
          .select({ taskId: taskLabels.taskId })
          .from(taskLabels)
          .where(eq(taskLabels.labelId, targetId))
          .all()
          .map((row) => row.taskId),
      );

      const toMove = sourceRows.filter((row) => !targetTaskIds.has(row.taskId));
      if (toMove.length > 0) {
        client
          .insert(taskLabels)
          .values(toMove.map((row) => ({ taskId: row.taskId, labelId: targetId })))
          .run();
      }

      client.delete(taskLabels).where(eq(taskLabels.labelId, sourceId)).run();
      client
        .delete(labels)
        .where(and(eq(labels.id, sourceId), eq(labels.userId, ownerId)))
        .run();

      return { movedTaskCount: toMove.length };
    },
    { behavior: 'immediate' },
  );
}

/**
 * Verify that every supplied label ID exists and belongs to `ownerId`.
 * Token-authenticated task writes call this so unowned/missing labels fail
 * loudly with 400 rather than being silently dropped by `syncTaskLabels`.
 */
export function assertOwnedLabelIds(
  ownerId: string,
  labelIds: readonly string[] | undefined,
  tx?: Database,
): void {
  if (labelIds === undefined || labelIds.length === 0) {
    return;
  }

  const uniqueIds = [...new Set(labelIds)];
  if (uniqueIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
    throw new BadRequestError('Label ids must be non-empty strings');
  }

  const client = tx ?? db;
  const ownedLabels = client
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.userId, ownerId), inArray(labels.id, uniqueIds)))
    .all();

  const ownedSet = new Set(ownedLabels.map((row) => row.id));
  const missing = uniqueIds.filter((id) => !ownedSet.has(id));
  if (missing.length > 0) {
    throw new BadRequestError(`Unknown or unauthorized label id(s): ${missing.join(', ')}`);
  }
}

export function syncTaskLabels(
  ownerId: string,
  taskId: string,
  labelIds: string[] | undefined,
  tx?: Database,
) {
  if (labelIds === undefined) {
    return;
  }

  const client = tx ?? db;
  client.delete(taskLabels).where(eq(taskLabels.taskId, taskId)).run();

  const uniqueIds = [...new Set(labelIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    return;
  }

  const ownedLabels = client
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.userId, ownerId), inArray(labels.id, uniqueIds)))
    .all();

  if (ownedLabels.length === 0) {
    return;
  }

  client
    .insert(taskLabels)
    .values(
      ownedLabels.map((label) => ({
        taskId,
        labelId: label.id,
      })),
    )
    .run();
}

export function getTaskLabels(taskId: string, tx?: Database) {
  const client = tx ?? db;
  const rows = client
    .select({
      id: labels.id,
      userId: labels.userId,
      name: labels.name,
      color: labels.color,
      icon: labels.icon,
      pinned: labels.pinned,
      createdAt: labels.createdAt,
      updatedAt: labels.updatedAt,
    })
    .from(taskLabels)
    .innerJoin(labels, eq(taskLabels.labelId, labels.id))
    .where(eq(taskLabels.taskId, taskId))
    .orderBy(desc(labels.pinned), asc(labels.name))
    .all();

  return rows.map((row) => ({
    ...row,
    taskCount: 0,
  }));
}

/**
 * Batch-fetch label IDs for multiple tasks in a single query.
 * Chunks taskIds to stay within SQLite's 999-parameter limit ($SQLITE_LIMIT_VARIABLE_NUMBER).
 * Returns a Map<taskId, labelId[]>. Tasks without labels are absent from the map.
 */
const IN_ARRAY_BATCH = 999;
export async function getLabelsForTasks(taskIds: string[]): Promise<Map<string, string[]>> {
  if (taskIds.length === 0) return new Map();

  const map = new Map<string, string[]>();
  for (let i = 0; i < taskIds.length; i += IN_ARRAY_BATCH) {
    const batch = taskIds.slice(i, i + IN_ARRAY_BATCH);
    const rows = await db
      .select({ taskId: taskLabels.taskId, labelId: labels.id })
      .from(taskLabels)
      .innerJoin(labels, eq(taskLabels.labelId, labels.id))
      .where(inArray(taskLabels.taskId, batch))
      .orderBy(asc(labels.name));

    for (const row of rows) {
      const existing = map.get(row.taskId);
      if (existing) {
        existing.push(row.labelId);
      } else {
        map.set(row.taskId, [row.labelId]);
      }
    }
  }
  return map;
}

/** Same palette the label editor offers; deterministic per name hash. */
export function pickLabelColor(name: string) {
  return pickLabelColorForName(name);
}
