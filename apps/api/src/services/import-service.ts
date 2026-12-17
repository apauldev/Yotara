import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  DEFAULT_LABEL_ICON,
  formatImportWarnings,
  isLabelIcon,
  nameKey,
  pickLabelColorForName,
  type ImportLabelInput,
  type ImportProjectInput,
  type ImportTaskInput,
  type LabelIcon,
  type Priority,
  type TaskStatus,
  type YotaraImportPayload,
  type YotaraImportResult,
} from '@yotara/shared';
import { db, type Database } from '../db/client.js';
import { importRuns, labels, projectSections, projects, taskLabels, tasks } from '../db/schema.js';
import { AppError, BadRequestError } from '../lib/app-error.js';
import { labelNameKey } from '../lib/label-name.js';
import { normalizeHexColor } from '../lib/label-values.js';
import { normalizeProjectCreatePayload } from '../lib/project-normalizers.js';
import { nowIsoTimestamp } from '../lib/timestamps.js';
import { normalizeCreatePayload, normalizeStatusOnCompletion } from './task-policy.js';

function isImportRunUniqueConstraintError(error: unknown): boolean {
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

  const message = (error as { message?: string }).message ?? '';
  return (
    /UNIQUE constraint failed/i.test(message) &&
    /idx_import_runs_user_key|import_runs\./i.test(message)
  );
}

/**
 * Looks up a completed import run by `(ownerId, idempotencyKey)` so
 * retries return the cached result without consuming rate-limit quota.
 */
export function findImportRun(
  ownerId: string,
  idempotencyKey: string,
  client: Database = db,
): YotaraImportResult | null {
  const [row] = client
    .select({ resultJson: importRuns.resultJson })
    .from(importRuns)
    .where(and(eq(importRuns.userId, ownerId), eq(importRuns.idempotencyKey, idempotencyKey)))
    .limit(1)
    .all();

  if (!row) {
    return null;
  }

  return JSON.parse(row.resultJson) as YotaraImportResult;
}

function validateTaskHierarchyServerSide(taskList: readonly ImportTaskInput[]): void {
  const bySourceId = new Map<string, ImportTaskInput>();

  for (const task of taskList) {
    if (bySourceId.has(task.sourceId)) {
      throw new BadRequestError(`Duplicate task sourceId "${task.sourceId}" in import payload`);
    }
    bySourceId.set(task.sourceId, task);

    if (task.dueTime && !task.dueDate) {
      throw new BadRequestError(`Task "${task.title}" has dueTime without dueDate`);
    }
    if (task.simpleMode && (task.dueDate || task.dueTime)) {
      throw new BadRequestError(`Simple mode task "${task.title}" cannot have dueDate or dueTime`);
    }
  }

  for (const task of taskList) {
    if (!task.parentSourceId) continue;

    if (task.parentSourceId === task.sourceId) {
      throw new BadRequestError(`Task "${task.title}" cannot be its own parent`);
    }

    const parent = bySourceId.get(task.parentSourceId);
    if (!parent) {
      throw new BadRequestError(
        `Subtask "${task.title}" references unknown parentSourceId "${task.parentSourceId}"`,
      );
    }
    if (parent.parentSourceId) {
      throw new BadRequestError(`Subtask "${task.title}" exceeds Yotara's 1-level subtask limit`);
    }

    const childProjKey = task.projectName ? nameKey(task.projectName) : '';
    const parentProjKey = parent.projectName ? nameKey(parent.projectName) : '';
    if (childProjKey !== parentProjKey) {
      throw new BadRequestError(
        `Subtask "${task.title}" project does not match parent task "${parent.title}" project`,
      );
    }
  }
}

function normalizeImportedTaskStatus(
  task: ImportTaskInput,
  nowIso: string,
  tz?: string,
): { status: TaskStatus; completed: boolean; archivedAt: string | null } {
  if (task.archivedAt) {
    if (task.status === 'done' && task.completed) {
      return { status: 'done', completed: true, archivedAt: task.archivedAt };
    }
    return { status: 'archived', completed: true, archivedAt: task.archivedAt };
  }

  if (task.status === 'archived') {
    if (task.completed) {
      return { status: 'archived', completed: true, archivedAt: nowIso };
    }
    const resolved = normalizeStatusOnCompletion('done', false, task.dueDate, tz);
    return { status: resolved, completed: false, archivedAt: null };
  }

  if (task.completed) {
    return { status: 'done', completed: true, archivedAt: null };
  }

  if (task.status === 'done') {
    const resolved = normalizeStatusOnCompletion('done', false, task.dueDate, tz);
    return { status: resolved, completed: false, archivedAt: null };
  }

  return { status: task.status, completed: false, archivedAt: null };
}

function resolveLabelAppearance(
  input: ImportLabelInput,
  warnings: string[],
): { color: string; icon: LabelIcon } {
  let color: string;
  try {
    color = normalizeHexColor(input.color, `Label "${input.name}" color`);
  } catch {
    color = pickLabelColorForName(input.name);
    warnings.push(`Label "${input.name}" had invalid color "${input.color}"; used palette color.`);
  }

  let icon: LabelIcon = DEFAULT_LABEL_ICON;
  if (isLabelIcon(input.icon)) {
    icon = input.icon;
  } else {
    warnings.push(
      `Label "${input.name}" had unknown icon "${input.icon}"; used "${DEFAULT_LABEL_ICON}".`,
    );
  }

  return { color, icon };
}

export function importYotaraDataForOwner(
  ownerId: string,
  payload: YotaraImportPayload,
  tz?: string,
): YotaraImportResult {
  validateTaskHierarchyServerSide(payload.tasks);

  return db.transaction(
    (tx) => {
      const existingRun = findImportRun(ownerId, payload.idempotencyKey, tx);
      if (existingRun) {
        return existingRun;
      }

      const nowIso = nowIsoTimestamp();
      const warnings: string[] = [];

      // 1. Load ALL non-retired projects for the owner (including archived & completed)
      const existingProjects = tx
        .select({
          id: projects.id,
          name: projects.name,
          sortOrder: projects.sortOrder,
        })
        .from(projects)
        .where(and(eq(projects.ownerId, ownerId), isNull(projects.retiredAt)))
        .all();

      const projectIdByKey = new Map<string, string>();
      let maxProjectSortOrder = -1;
      for (const proj of existingProjects) {
        projectIdByKey.set(nameKey(proj.name), proj.id);
        if (proj.sortOrder > maxProjectSortOrder) {
          maxProjectSortOrder = proj.sortOrder;
        }
      }

      const orderedProjects = [...payload.projects].sort((a, b) => a.sortOrder - b.sortOrder);
      let createdProjects = 0;
      let matchedProjects = 0;

      const ensureProject = (projInput: ImportProjectInput): string => {
        const key = nameKey(projInput.name);
        const existingId = projectIdByKey.get(key);
        if (existingId) {
          matchedProjects += 1;
          return existingId;
        }

        const normalized = normalizeProjectCreatePayload({
          name: projInput.name,
          description: projInput.description,
          color: projInput.color,
          kind: projInput.kind,
          targetDate: projInput.targetDate ?? null,
          pinned: projInput.pinned,
        });

        maxProjectSortOrder += 1;
        const id = randomUUID();
        tx.insert(projects)
          .values({
            id,
            ownerId,
            name: normalized.name,
            description: normalized.description ?? null,
            color: normalized.color ?? null,
            kind: normalized.kind ?? 'project',
            targetDate: normalized.targetDate ?? null,
            completedAt: projInput.completed ? (projInput.completedAt ?? nowIso) : null,
            archivedAt: projInput.archivedAt ?? null,
            sortOrder: maxProjectSortOrder,
            pinned: normalized.pinned ?? false,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();

        projectIdByKey.set(key, id);
        createdProjects += 1;
        return id;
      };

      for (const proj of orderedProjects) {
        ensureProject(proj);
      }

      // 2. Match or create sections within each project
      const existingProjectIds = [...new Set(projectIdByKey.values())];
      const existingSectionMap = new Map<string, string>(); // `${projectId}\0${nameKey}` -> sectionId
      const maxSectionOrderByProject = new Map<string, number>();

      if (existingProjectIds.length > 0) {
        const existingSections = tx
          .select({
            id: projectSections.id,
            projectId: projectSections.projectId,
            name: projectSections.name,
            sortOrder: projectSections.sortOrder,
          })
          .from(projectSections)
          .innerJoin(projects, eq(projectSections.projectId, projects.id))
          .where(and(eq(projects.ownerId, ownerId), isNull(projects.retiredAt)))
          .all();

        for (const sec of existingSections) {
          existingSectionMap.set(`${sec.projectId}\u0000${nameKey(sec.name)}`, sec.id);
          const prevMax = maxSectionOrderByProject.get(sec.projectId) ?? -1;
          if (sec.sortOrder > prevMax) {
            maxSectionOrderByProject.set(sec.projectId, sec.sortOrder);
          }
        }
      }

      let createdSections = 0;
      let matchedSections = 0;
      const orderedSections = [...payload.sections].sort((a, b) => a.sortOrder - b.sortOrder);

      const ensureSection = (
        projectId: string,
        secName: string,
        countAsImported: boolean,
      ): string => {
        const secKey = `${projectId}\u0000${nameKey(secName)}`;
        const existingId = existingSectionMap.get(secKey);
        if (existingId) {
          if (countAsImported) matchedSections += 1;
          return existingId;
        }

        const nextOrder = (maxSectionOrderByProject.get(projectId) ?? -1) + 1;
        maxSectionOrderByProject.set(projectId, nextOrder);

        const id = randomUUID();
        tx.insert(projectSections)
          .values({
            id,
            projectId,
            name: secName.trim(),
            sortOrder: nextOrder,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();

        existingSectionMap.set(secKey, id);
        createdSections += 1;
        return id;
      };

      const ensureSynthesizedProject = (projectName: string): string => {
        const key = nameKey(projectName);
        const existingId = projectIdByKey.get(key);
        if (existingId) return existingId;

        return ensureProject({
          sourceId: `server-synth-proj-${key}`,
          name: projectName,
          kind: 'project',
          targetDate: null,
          completed: false,
          completedAt: null,
          archivedAt: null,
          pinned: false,
          sortOrder: orderedProjects.length,
        });
      };

      for (const sec of orderedSections) {
        const projectId = ensureSynthesizedProject(sec.projectName);
        ensureSection(projectId, sec.name, true);
      }

      // 3. Match or create labels by labelNameKey
      const existingLabels = tx
        .select({
          id: labels.id,
          nameNorm: labels.nameNorm,
        })
        .from(labels)
        .where(eq(labels.userId, ownerId))
        .all();

      const labelIdByKey = new Map<string, string>(
        existingLabels.map((lbl) => [lbl.nameNorm, lbl.id]),
      );

      let createdLabels = 0;
      let matchedLabels = 0;

      const ensureLabel = (lblInput: ImportLabelInput, countAsImported: boolean): string => {
        const key = labelNameKey(lblInput.name);
        const existingId = labelIdByKey.get(key);
        if (existingId) {
          if (countAsImported) matchedLabels += 1;
          return existingId;
        }

        const { color, icon } = resolveLabelAppearance(lblInput, warnings);
        const trimmedName = lblInput.name.trim();
        const id = randomUUID();
        tx.insert(labels)
          .values({
            id,
            userId: ownerId,
            name: trimmedName,
            nameNorm: key,
            color,
            icon,
            pinned: lblInput.pinned ?? false,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();

        labelIdByKey.set(key, id);
        createdLabels += 1;
        return id;
      };

      for (const lbl of payload.labels) {
        ensureLabel(lbl, true);
      }

      // 4. Insert tasks (parents before subtasks), offsetting `order` past current max
      const [{ maxOrder }] = tx
        .select({
          maxOrder: sql<number>`coalesce(max(${tasks.order}), -1)`,
        })
        .from(tasks)
        .where(eq(tasks.userId, ownerId))
        .all();

      let nextTaskOrder = (maxOrder ?? -1) + 1;
      const orderedTasks = [...payload.tasks].sort((a, b) => a.order - b.order);
      const parents = orderedTasks.filter((t) => !t.parentSourceId);
      const children = orderedTasks.filter((t) => Boolean(t.parentSourceId));
      const newTaskIdBySourceId = new Map<string, string>();
      let createdTasks = 0;

      const insertTaskRow = (taskInput: ImportTaskInput, parentId: string | null) => {
        const resolvedStatus = normalizeImportedTaskStatus(taskInput, nowIso, tz);
        const normalizedDto = normalizeCreatePayload({
          title: taskInput.title,
          description: taskInput.description,
          status: resolvedStatus.status,
          priority: taskInput.priority as Priority,
          dueDate: taskInput.dueDate,
          dueTime: taskInput.dueTime,
          simpleMode: taskInput.simpleMode,
          recurrenceRule: taskInput.recurrenceRule,
        });

        let projectId: string | null = null;
        let sectionId: string | null = null;
        if (taskInput.projectName) {
          projectId = ensureSynthesizedProject(taskInput.projectName);
          if (taskInput.sectionName) {
            sectionId = ensureSection(projectId, taskInput.sectionName, false);
          }
        }

        const newId = randomUUID();
        const orderValue = nextTaskOrder;
        nextTaskOrder += 1;

        tx.insert(tasks)
          .values({
            id: newId,
            userId: ownerId,
            title: normalizedDto.title,
            description: normalizedDto.description ?? null,
            status: normalizedDto.status ?? 'inbox',
            priority: normalizedDto.priority ?? 'medium',
            dueDate: normalizedDto.dueDate ?? null,
            dueTime: normalizedDto.dueTime ?? null,
            simpleMode: normalizedDto.simpleMode ?? false,
            projectId,
            sectionId,
            parentId,
            recurrenceRule: normalizedDto.recurrenceRule
              ? JSON.stringify(normalizedDto.recurrenceRule)
              : null,
            baseTaskId: null,
            completed: resolvedStatus.completed,
            archivedAt: resolvedStatus.archivedAt,
            permanentArchive: false,
            order: orderValue,
            deletedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();

        if (taskInput.labels.length > 0) {
          const uniqueLabelIds = [
            ...new Set(
              taskInput.labels.map((labelName) =>
                ensureLabel(
                  {
                    name: labelName,
                    color: pickLabelColorForName(labelName),
                    icon: DEFAULT_LABEL_ICON,
                    pinned: false,
                  },
                  false,
                ),
              ),
            ),
          ];
          if (uniqueLabelIds.length > 0) {
            tx.insert(taskLabels)
              .values(uniqueLabelIds.map((labelId) => ({ taskId: newId, labelId })))
              .onConflictDoNothing()
              .run();
          }
        }

        newTaskIdBySourceId.set(taskInput.sourceId, newId);
        createdTasks += 1;
      };

      for (const parent of parents) {
        insertTaskRow(parent, null);
      }

      for (const child of children) {
        const parentNewId = child.parentSourceId
          ? (newTaskIdBySourceId.get(child.parentSourceId) ?? null)
          : null;
        if (!parentNewId) {
          throw new AppError(500, 'Parent task mapping missing during import');
        }
        insertTaskRow(child, parentNewId);
      }

      const result: YotaraImportResult = {
        created: {
          projects: createdProjects,
          sections: createdSections,
          labels: createdLabels,
          tasks: createdTasks,
        },
        matched: {
          projects: matchedProjects,
          sections: matchedSections,
          labels: matchedLabels,
        },
        warnings: formatImportWarnings(warnings),
      };

      try {
        tx.insert(importRuns)
          .values({
            id: randomUUID(),
            userId: ownerId,
            idempotencyKey: payload.idempotencyKey,
            resultJson: JSON.stringify(result),
            createdAt: nowIso,
          })
          .run();
      } catch (error) {
        if (isImportRunUniqueConstraintError(error)) {
          const raced = findImportRun(ownerId, payload.idempotencyKey, tx);
          if (raced) {
            return raced;
          }
        }
        throw error;
      }

      return result;
    },
    { behavior: 'immediate' },
  );
}
