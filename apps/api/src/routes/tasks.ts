import type { FastifyInstance } from 'fastify';
import {
  PRIORITIES,
  TASK_STATUSES,
  YOTARA_IMPORT_MAX_PAYLOAD_BYTES,
  type ApiTokenScope,
  type BatchUpdateTasksDto,
  type BatchUpdateTasksResponse,
  type CreateTaskDto,
  type PaginatedResponse,
  type Task,
  type TaskStatus,
  type UpdateTaskDto,
  type YotaraImportPayload,
  type YotaraImportResult,
} from '@yotara/shared';
import {
  authCookieSecurity,
  authSessionOrBearerSecurity,
  errorResponseSchema,
  idParamSchema,
  withJsonResponse,
} from '../docs/openapi.js';
import { UnauthorizedError, BadRequestError } from '../lib/app-error.js';
import { sendBadRequest, sendNotFound } from '../lib/api-errors.js';
import { resolveTokenRequestTimezone } from '../lib/token-timezone.js';
import requireAuthenticatedUser, { SESSION_ONLY_MESSAGE } from '../plugins/auth-required.js';
import { createUserRateLimit } from '../plugins/user-rate-limit.js';
import { findImportRun, importYotaraDataForOwner } from '../services/import-service.js';
import { assertOwnedLabelIds } from '../services/label-service.js';
import { resolveProjectIdForTaskWrite } from '../services/project-service.js';
import {
  clearCompletedTasksForOwner,
  createTaskForOwner,
  cleanupExpiredArchivedTasks,
  deleteTaskForOwner,
  getSubtaskCountsForTask,
  getTaskForOwner,
  listTasksForOwner,
  redactTaskForScopes,
  restoreTaskForOwner,
  toTask,
  trashTaskForOwner,
  updateTaskForOwner,
  updateTasksForOwner,
} from '../services/task-service.js';

/**
 * Upper bound for a single tasks page. The calendar asks for this much and
 * flags truncation to the user when a window returns more than it can hold.
 */
const MAX_PAGE_SIZE = 3000;

/** Upper bound for a single tasks page on personal access token requests. */
const MAX_TOKEN_PAGE_SIZE = 100;

/** Bounds the labelIds filter against absurd query strings. */
const MAX_LABEL_FILTER_IDS = 10;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IMPORT_PAYLOAD_KEYS = new Set(['idempotencyKey', 'projects', 'sections', 'labels', 'tasks']);
const IMPORT_PROJECT_KEYS = new Set([
  'sourceId',
  'name',
  'description',
  'color',
  'kind',
  'targetDate',
  'completed',
  'completedAt',
  'archivedAt',
  'pinned',
  'sortOrder',
]);
const IMPORT_SECTION_KEYS = new Set([
  'sourceId',
  'projectSourceId',
  'projectName',
  'name',
  'sortOrder',
]);
const IMPORT_LABEL_KEYS = new Set(['name', 'color', 'icon', 'pinned']);
const IMPORT_TASK_KEYS = new Set([
  'sourceId',
  'title',
  'description',
  'status',
  'priority',
  'completed',
  'dueDate',
  'dueTime',
  'projectName',
  'sectionName',
  'labels',
  'parentSourceId',
  'recurrenceRule',
  'simpleMode',
  'order',
  'archivedAt',
]);

function assertAllowedKeys(record: unknown, allowed: ReadonlySet<string>, context: string): void {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return;
  }
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new BadRequestError(`Unknown property "${key}" in ${context}`);
    }
  }
}

function assertNoUnknownImportProperties(body: unknown): void {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return;
  }
  assertAllowedKeys(body, IMPORT_PAYLOAD_KEYS, 'import payload');
  const obj = body as Record<string, unknown>;
  if (Array.isArray(obj['projects'])) {
    obj['projects'].forEach((item, idx) =>
      assertAllowedKeys(item, IMPORT_PROJECT_KEYS, `projects[${idx}]`),
    );
  }
  if (Array.isArray(obj['sections'])) {
    obj['sections'].forEach((item, idx) =>
      assertAllowedKeys(item, IMPORT_SECTION_KEYS, `sections[${idx}]`),
    );
  }
  if (Array.isArray(obj['labels'])) {
    obj['labels'].forEach((item, idx) =>
      assertAllowedKeys(item, IMPORT_LABEL_KEYS, `labels[${idx}]`),
    );
  }
  if (Array.isArray(obj['tasks'])) {
    obj['tasks'].forEach((item, idx) => assertAllowedKeys(item, IMPORT_TASK_KEYS, `tasks[${idx}]`));
  }
}

const importRateLimit = createUserRateLimit(
  Number(process.env['IMPORT_RATE_LIMIT_MAX'] ?? 10),
  Number(process.env['IMPORT_RATE_LIMIT_WINDOW_MINUTES'] ?? 15) * 60 * 1000,
);

/**
 * Parses the comma-separated labelIds query parameter. Any malformed id or an
 * over-limit list is a client error rather than silently ignored input, so
 * callers never see a filtered result that does not match their request.
 */
export function parseLabelIdsParam(value: string | undefined): string[] | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }

  const ids = [
    ...new Set(
      value
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  if (ids.length > MAX_LABEL_FILTER_IDS) {
    throw new BadRequestError(`At most ${MAX_LABEL_FILTER_IDS} label ids may be filtered by`);
  }
  const invalid = ids.filter((id) => !UUID_PATTERN.test(id));
  if (invalid.length > 0) {
    throw new BadRequestError('labelIds must be a comma-separated list of label ids');
  }
  return ids;
}

/**
 * Tasks routes backed by SQLite via Drizzle.
 */
export default async function taskRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuthenticatedUser);

  // Retention purges rows, so it is an explicit mutation rather than a hook on
  // the whole router: a task view must never delete data as a side effect.
  fastify.post<{ Reply: { ok: true } | { message: string } }>(
    '/tasks/retention/cleanup',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Purge expired Trash entries and retired projects',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'Expired entries purged for the authenticated user',
            type: 'object',
            required: ['ok'],
            properties: {
              ok: { type: 'boolean' },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      await cleanupExpiredArchivedTasks(request.userId);
      return { ok: true };
    },
  );

  fastify.get<{
    Querystring: {
      page?: number;
      pageSize?: number;
      includeSubtasks?: boolean;
      parentId?: string;
      export?: boolean;
      status?: TaskStatus;
      completed?: string;
      overdue?: string;
      hasDueDate?: string;
      dueFrom?: string;
      dueTo?: string;
      tz?: string;
      view?: 'today' | 'inbox' | 'upcoming';
      completedSince?: string;
      labelIds?: string;
      labelMode?: 'any' | 'all';
      projectId?: string;
      priority?: 'low' | 'medium' | 'high';
      deleted?: string;
      unassigned?: string;
    };
    Reply: PaginatedResponse<Task[]> | { message: string };
  }>(
    '/tasks',
    {
      config: { tokenAuth: { scopes: ['tasks:read'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'List tasks',
        security: authSessionOrBearerSecurity,
        querystring: {
          type: 'object',
          properties: {
            page: { type: 'integer', minimum: 1, default: 1 },
            pageSize: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, default: 50 },
            includeSubtasks: { type: 'boolean', default: false },
            parentId: { type: 'string' },
            export: { type: 'boolean', default: false },
            status: { type: 'string', enum: [...TASK_STATUSES] },
            completed: { type: 'string', enum: ['true', 'false'] },
            overdue: { type: 'string', enum: ['true', 'false'] },
            hasDueDate: { type: 'string', enum: ['true', 'false'] },
            dueFrom: { type: 'string', format: 'date' },
            dueTo: { type: 'string', format: 'date' },
            tz: { type: 'string' },
            view: { type: 'string', enum: ['today', 'inbox', 'upcoming'] },
            completedSince: { type: 'string', format: 'date' },
            labelIds: {
              type: 'string',
              description:
                'Comma-separated label ids; returns tasks carrying any listed label, or every label when labelMode=all',
            },
            labelMode: {
              type: 'string',
              enum: ['any', 'all'],
              default: 'any',
              description: 'With multiple labelIds: any (OR) or all (AND) must match',
            },
            projectId: {
              type: 'string',
              description: 'Only tasks filed under this project',
            },
            priority: {
              type: 'string',
              enum: [...PRIORITIES],
              description: 'Only tasks with this priority',
            },
            deleted: {
              type: 'string',
              enum: ['true', 'false'],
              description: 'When true, list soft-deleted tasks from Trash instead of active tasks',
            },
            unassigned: {
              type: 'string',
              enum: ['true', 'false'],
              description: 'When true, only list tasks with no project assigned',
            },
          },
        },
        response: {
          200: {
            description: 'Tasks for the authenticated user',
            $ref: 'PaginatedTasksResponse#',
          },
          400: errorResponseSchema(
            'labelIds must be comma-separated label ids (max 10)',
            'Bad request',
          ),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const userId = request.userId;
      const isToken = request.authMethod === 'token';
      const isExport = request.query.export === true;
      // Reject bulk export for tokens before applying the 10,000-row override.
      if (isToken && isExport) {
        return reply.code(403).send({ message: SESSION_ONLY_MESSAGE });
      }
      const page = Math.max(1, request.query.page ?? 1);
      const maxPageSize = isToken ? MAX_TOKEN_PAGE_SIZE : MAX_PAGE_SIZE;
      const pageSize = isExport
        ? 10000
        : Math.min(maxPageSize, Math.max(1, request.query.pageSize ?? 50));
      const includeSubtasks = isExport ? true : String(request.query.includeSubtasks) === 'true';
      const parentId = request.query.parentId;
      const isDateSensitive =
        request.query.view !== undefined ||
        request.query.overdue === 'true' ||
        request.query.completedSince !== undefined;
      const tz = isToken
        ? resolveTokenRequestTimezone(userId, request.query.tz, { required: isDateSensitive })
        : request.query.tz;

      let labelIds: string[] | undefined;
      try {
        labelIds = parseLabelIdsParam(request.query.labelIds);
      } catch (error) {
        if (error instanceof BadRequestError) {
          return sendBadRequest(reply, error.message);
        }
        throw error;
      }

      const labelMode: 'any' | 'all' = request.query.labelMode === 'all' ? 'all' : 'any';

      const projectId = request.query.projectId;
      if (projectId !== undefined && !UUID_PATTERN.test(projectId)) {
        return sendBadRequest(reply, 'projectId must be a project id');
      }

      const filters = {
        status: request.query.status,
        completed:
          request.query.completed === 'true'
            ? true
            : request.query.completed === 'false'
              ? false
              : undefined,
        overdue: request.query.overdue === 'true',
        hasDueDate:
          request.query.hasDueDate === 'true'
            ? true
            : request.query.hasDueDate === 'false'
              ? false
              : undefined,
        dueFrom: request.query.dueFrom,
        dueTo: request.query.dueTo,
        tz,
        view: request.query.view,
        completedSince: request.query.completedSince,
        labelIds,
        labelMode,
        projectId,
        priority: request.query.priority,
        deleted: request.query.deleted === 'true',
        unassigned: request.query.unassigned === 'true',
      };

      const result = await listTasksForOwner(
        userId,
        page,
        pageSize,
        includeSubtasks,
        parentId,
        filters,
      );
      if (isToken) {
        const tokenScopes = request.tokenScopes ?? new Set<ApiTokenScope>();
        return {
          ...result,
          data: result.data.map((task) => redactTaskForScopes(task, tokenScopes)),
        };
      }
      return result;
    },
  );

  fastify.get<{ Params: { id: string }; Reply: Task | { message: string } }>(
    '/tasks/:id',
    {
      config: { tokenAuth: { scopes: ['tasks:read'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Fetch a single task',
        security: authSessionOrBearerSecurity,
        params: idParamSchema(),
        response: {
          200: {
            description: 'Task found',
            $ref: 'Task#',
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Task was not found', 'Task not found'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendNotFound(reply, 'Task not found');
      }

      const userId = request.userId;
      const row = await getTaskForOwner(request.params.id, userId);
      if (!row) {
        return sendNotFound(reply, 'Task not found');
      }

      const task = toTask(row, row.labels);
      const subtaskCounts = await getSubtaskCountsForTask(request.params.id, userId);
      task.subtaskCount = subtaskCounts.count;
      task.subtaskCompletedCount = subtaskCounts.completedCount;

      if (request.authMethod === 'token') {
        return redactTaskForScopes(task, request.tokenScopes ?? new Set<ApiTokenScope>());
      }

      return task;
    },
  );

  fastify.post<{
    Body: YotaraImportPayload;
    Querystring: { tz?: string };
    Reply: YotaraImportResult | { message: string };
  }>(
    '/tasks/import',
    {
      config: { tokenAuth: 'session-only' },
      bodyLimit: YOTARA_IMPORT_MAX_PAYLOAD_BYTES,
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Import normalized Yotara CSV data atomically',
        security: authCookieSecurity,
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        body: { $ref: 'YotaraImportPayload#' },
        response: {
          200: {
            description: 'Import summary with created/matched counts and warnings',
            $ref: 'YotaraImportResult#',
          },
          400: errorResponseSchema('Invalid import payload', 'Bad request'),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          429: errorResponseSchema('Too many import attempts', 'Too Many Requests'),
        },
      }),
      // Fastify strips unknown properties by default; reject them loudly so
      // callers/tests see 400 instead of silently dropped fields.
      preValidation: async (request) => {
        assertNoUnknownImportProperties(request.body);
      },
    },
    async (request, reply) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const userId = request.userId;
      const existingRun = findImportRun(userId, request.body.idempotencyKey);
      if (existingRun) {
        return existingRun;
      }

      await importRateLimit(request, reply);
      if (reply.sent) {
        return;
      }

      return importYotaraDataForOwner(userId, request.body, request.query.tz);
    },
  );

  fastify.post<{
    Params: { id: string };
    Reply: { ok: true; trashed: number } | { message: string };
  }>(
    '/tasks/:id/trash',
    {
      config: { tokenAuth: { scopes: ['tasks:write'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Move a task to Trash',
        description:
          'Soft-deletes a task along with its non-deleted direct subtasks, incomplete materialized recurrence instances, and their subtasks into the 30-day Trash recovery window.',
        security: authSessionOrBearerSecurity,
        params: idParamSchema(),
        response: {
          200: {
            description: 'Task moved to Trash',
            type: 'object',
            required: ['ok', 'trashed'],
            properties: {
              ok: { type: 'boolean' },
              trashed: { type: 'integer', minimum: 1 },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Task was not found', 'Task not found'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendNotFound(reply, 'Task not found');
      }

      const result = trashTaskForOwner(request.userId, request.params.id);
      if (!result) {
        return sendNotFound(reply, 'Task not found');
      }

      return { ok: true as const, trashed: result.trashed };
    },
  );

  fastify.post<{ Params: { id: string }; Reply: { ok: true } | { message: string } }>(
    '/tasks/:id/restore',
    {
      config: { tokenAuth: { scopes: ['tasks:write'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Restore a task from Trash',
        description:
          'Restores a whole project deletion: un-retires the project and clears the soft-delete marker on every task removed with it. Only deletions within the 30-day recovery window can be restored.',
        security: authSessionOrBearerSecurity,
        params: idParamSchema(),
        response: {
          200: {
            description: 'Task restored',
            type: 'object',
            required: ['ok'],
            properties: {
              ok: { type: 'boolean' },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Task was not found in Trash', 'Task not found'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendNotFound(reply, 'Task not found');
      }

      const restored = restoreTaskForOwner(request.userId, request.params.id);
      if (!restored) {
        return sendNotFound(reply, 'Task not found');
      }

      return { ok: true };
    },
  );

  fastify.post<{
    Body: CreateTaskDto;
    Querystring: { tz?: string };
    Reply: Task | { message: string };
  }>(
    '/tasks',
    {
      config: { tokenAuth: { scopes: ['tasks:write'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Create a task',
        security: authSessionOrBearerSecurity,
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        body: {
          $ref: 'CreateTaskDto#',
        },
        response: {
          201: {
            description: 'Task created',
            $ref: 'Task#',
          },
          400: errorResponseSchema('Invalid task payload', 'Task title is required'),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Project was not found', 'Project not found'),
          500: errorResponseSchema('Task could not be created', 'Failed to create task'),
        },
      }),
      // Fastify's default Ajv config strips unknown properties silently; reject
      // explicit baseTaskId attempts loudly so callers get a clear 400.
      preValidation: async (request) => {
        if (
          request.body !== null &&
          typeof request.body === 'object' &&
          !Array.isArray(request.body) &&
          Object.hasOwn(request.body, 'baseTaskId')
        ) {
          throw new BadRequestError('baseTaskId is managed internally and cannot be set on create');
        }
      },
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendNotFound(reply, 'Project not found');
      }

      const userId = request.userId;
      if (request.authMethod === 'token') {
        assertOwnedLabelIds(userId, request.body.labels);
      }
      const requiresTz = request.body.dueDate !== undefined || request.body.dueTime !== undefined;
      const tz =
        request.authMethod === 'token'
          ? resolveTokenRequestTimezone(userId, request.query.tz, { required: requiresTz })
          : request.query.tz;
      if (request.body.projectId != null) {
        const project = await resolveProjectIdForTaskWrite(userId, request.body.projectId);
        if (!project.ok) {
          return sendNotFound(reply, 'Project not found');
        }
        // An owned retired project becomes unfiled instead of breaking capture.
        request.body.projectId = project.projectId;
      }

      const created = await createTaskForOwner(userId, request.body, tz);
      if (!created) {
        return reply.code(500).send({ message: 'Failed to create task' });
      }

      const task = toTask(created, created.labels);
      return reply
        .code(201)
        .send(
          request.authMethod === 'token'
            ? redactTaskForScopes(task, request.tokenScopes ?? new Set<ApiTokenScope>())
            : task,
        );
    },
  );

  fastify.delete<{
    Reply: { ok: true; removed: number } | { message: string };
  }>(
    '/tasks/completed',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Clear completed tasks',
        description:
          'Removes every completed task that is not marked permanentArchive. Active work and kept tasks are untouched.',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'Completed tasks cleared',
            type: 'object',
            required: ['ok', 'removed'],
            properties: {
              ok: { type: 'boolean' },
              removed: { type: 'integer', minimum: 0 },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request, _reply) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const removed = await clearCompletedTasksForOwner(request.userId);
      return { ok: true, removed };
    },
  );

  fastify.patch<{
    Body: BatchUpdateTasksDto;
    Querystring: { tz?: string };
    Reply: BatchUpdateTasksResponse | { message: string };
  }>(
    '/tasks',
    {
      config: { tokenAuth: { scopes: ['tasks:write'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Update several tasks at once',
        description:
          'Applies the same patch to every listed task in a single transaction. Missing or trashed tasks are skipped and returned in missing; invalid parameters (such as an invalid section for the target project) fail the entire batch atomically.',
        security: authSessionOrBearerSecurity,
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        body: { $ref: 'BatchUpdateTasksDto#' },
        response: {
          200: {
            description: 'Tasks updated',
            type: 'object',
            required: ['ok', 'updated', 'missing'],
            properties: {
              ok: { type: 'boolean' },
              updated: { type: 'integer', minimum: 0 },
              missing: {
                type: 'array',
                items: { type: 'string', format: 'uuid' },
                description: 'Task IDs that were not found or were in trash and were skipped.',
              },
            },
          },
          400: errorResponseSchema('Invalid batch payload', 'Bad request'),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Project was not found', 'Project not found'),
          500: errorResponseSchema('Tasks could not be updated', 'Failed to update tasks'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const userId = request.userId;
      const patch = request.body.patch;
      if (!patch || Object.keys(patch).length === 0) {
        return sendBadRequest(reply, 'At least one valid patch field must be provided');
      }
      if (request.authMethod === 'token') {
        assertOwnedLabelIds(userId, patch.labels);
      }
      const requiresTz =
        patch.completed !== undefined ||
        patch.dueDate !== undefined ||
        patch.dueTime !== undefined ||
        patch.status !== undefined;
      const tz =
        request.authMethod === 'token'
          ? resolveTokenRequestTimezone(userId, request.query.tz, { required: requiresTz })
          : request.query.tz;
      if (patch.projectId != null) {
        const project = await resolveProjectIdForTaskWrite(userId, patch.projectId);
        if (!project.ok) {
          return sendNotFound(reply, 'Project not found');
        }
        patch.projectId = project.projectId;
      }

      const result = updateTasksForOwner(userId, request.body.taskIds, patch, tz);
      return { ok: true as const, updated: result.updated, missing: result.missing };
    },
  );

  fastify.patch<{
    Params: { id: string };
    Body: UpdateTaskDto;
    Querystring: { tz?: string };
    Reply: Task | { ok: true; id: string } | { message: string };
  }>(
    '/tasks/:id',
    {
      config: { tokenAuth: { scopes: ['tasks:write'] } },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Update a task',
        security: authSessionOrBearerSecurity,
        params: idParamSchema(),
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        body: {
          $ref: 'UpdateTaskDto#',
        },
        response: {
          200: {
            description:
              'Task updated (returns a minimal acknowledgement for tokens lacking tasks:read)',
            anyOf: [
              { $ref: 'Task#' },
              {
                type: 'object',
                required: ['ok', 'id'],
                additionalProperties: false,
                properties: {
                  ok: { type: 'boolean' },
                  id: { type: 'string', format: 'uuid' },
                },
              },
            ],
          },
          400: errorResponseSchema('Invalid update payload', 'Bad request'),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Task was not found', 'Task not found'),
          500: errorResponseSchema('Task could not be updated', 'Failed to update task'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendNotFound(reply, 'Task not found');
      }

      if (!request.body || Object.keys(request.body).length === 0) {
        return sendBadRequest(reply, 'At least one valid patch field must be provided');
      }

      const userId = request.userId;
      if (request.authMethod === 'token') {
        assertOwnedLabelIds(userId, request.body.labels);
      }
      const requiresTz =
        request.body.completed !== undefined ||
        request.body.dueDate !== undefined ||
        request.body.dueTime !== undefined ||
        request.body.status !== undefined ||
        request.body.simpleMode !== undefined;
      const tz =
        request.authMethod === 'token'
          ? resolveTokenRequestTimezone(userId, request.query.tz, { required: requiresTz })
          : request.query.tz;
      if (request.body.projectId != null) {
        const project = await resolveProjectIdForTaskWrite(userId, request.body.projectId);
        if (!project.ok) {
          return sendNotFound(reply, 'Project not found');
        }
        request.body.projectId = project.projectId;
      }

      const updated = await updateTaskForOwner(userId, request.params.id, request.body, tz);
      if (!updated) {
        return sendNotFound(reply, 'Task not found');
      }

      if (request.authMethod === 'token') {
        const tokenScopes = request.tokenScopes ?? new Set<ApiTokenScope>();
        if (!tokenScopes.has('tasks:read')) {
          return { ok: true as const, id: updated.id };
        }
        return redactTaskForScopes(toTask(updated, updated.labels), tokenScopes);
      }

      return toTask(updated, updated.labels);
    },
  );

  fastify.delete<{ Params: { id: string }; Reply: { ok: true } | { message: string } }>(
    '/tasks/:id',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Delete a task forever',
        security: authCookieSecurity,
        params: idParamSchema(),
        response: {
          200: {
            description: 'Task deleted from the database',
            type: 'object',
            required: ['ok'],
            properties: {
              ok: { type: 'boolean' },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Task was not found', 'Task not found'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendNotFound(reply, 'Task not found');
      }

      const userId = request.userId;
      const existing = await getTaskForOwner(request.params.id, userId);
      if (!existing) {
        return sendNotFound(reply, 'Task not found');
      }

      const deleted = await deleteTaskForOwner(userId, request.params.id, existing);
      if (!deleted) {
        return sendNotFound(reply, 'Task not found');
      }

      return { ok: true };
    },
  );
}
