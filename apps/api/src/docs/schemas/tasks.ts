import { nonEmptyTextSchema, dateTimeSchema, timeOfDaySchema } from './common.js';
import { PRIORITIES, RECURRENCE_FREQUENCIES, TASK_STATUSES } from '@yotara/shared';

export const taskSchema = {
  $id: 'Task',
  type: 'object',
  required: ['id', 'title', 'status', 'priority', 'completed', 'order', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string' },
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
    },
    completed: { type: 'boolean' },
    dueDate: { type: 'string', format: 'date' },
    dueTime: timeOfDaySchema,
    simpleMode: {
      type: 'boolean',
      description:
        'Per-task unscheduled flag. When true, the task carries no dueDate or dueTime; it does not hide notes, priorities, labels, subtasks, projects, or recurrence.',
    },
    projectId: { type: 'string', format: 'uuid' },
    sectionId: { type: 'string', format: 'uuid' },
    parentId: { type: 'string' },
    recurrenceRule: { $ref: 'RecurrenceRule#' },
    baseTaskId: { type: 'string' },
    subtaskCount: { type: 'integer', minimum: 0 },
    subtaskCompletedCount: { type: 'integer', minimum: 0 },
    archivedAt: { type: 'string', format: 'date-time' },
    deletedAt: { type: 'string', format: 'date-time' },
    deletedProjectName: { type: 'string' },
    permanentArchive: { type: 'boolean' },
    labels: {
      type: 'array',
      items: { type: 'string' },
    },
    order: { type: 'integer' },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

export const createTaskSchema = {
  $id: 'CreateTaskDto',
  type: 'object',
  required: ['title'],
  properties: {
    title: nonEmptyTextSchema,
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
    },
    dueDate: { type: 'string', format: 'date' },
    dueTime: timeOfDaySchema,
    simpleMode: {
      type: 'boolean',
      description:
        'Per-task unscheduled flag. When true, the task carries no dueDate or dueTime; it does not hide notes, priorities, labels, subtasks, projects, or recurrence.',
    },
    projectId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    sectionId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    parentId: { type: 'string' },
    recurrenceRule: { $ref: 'RecurrenceRule#' },
    labels: {
      type: 'array',
      maxItems: 50,
      items: { type: 'string' },
    },
    subtasks: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string' },
          completed: { type: 'boolean' },
        },
      },
    },
  },
  additionalProperties: false,
} as const;

export const updateTaskSchema = {
  $id: 'UpdateTaskDto',
  type: 'object',
  properties: {
    title: nonEmptyTextSchema,
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
    },
    dueDate: {
      anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
    },
    dueTime: {
      anyOf: [timeOfDaySchema, { type: 'null' }],
    },
    simpleMode: {
      type: 'boolean',
      description:
        'Per-task unscheduled flag. When true, the task carries no dueDate or dueTime; it does not hide notes, priorities, labels, subtasks, projects, or recurrence.',
    },
    projectId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    sectionId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    parentId: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
    },
    recurrenceRule: {
      anyOf: [{ $ref: 'RecurrenceRule#' }, { type: 'null' }],
    },
    labels: {
      type: 'array',
      maxItems: 50,
      items: { type: 'string' },
    },
    completed: { type: 'boolean' },
    order: { type: 'integer' },
    permanentArchive: { type: 'boolean' },
    subtasks: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string' },
          completed: { type: 'boolean' },
        },
      },
    },
  },
  additionalProperties: false,
} as const;

export const batchTaskPatchSchema = {
  $id: 'BatchTaskPatchDto',
  type: 'object',
  minProperties: 1,
  properties: {
    status: {
      type: 'string',
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
    },
    dueDate: {
      anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
    },
    dueTime: {
      anyOf: [timeOfDaySchema, { type: 'null' }],
    },
    projectId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    sectionId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    labels: {
      type: 'array',
      maxItems: 50,
      items: { type: 'string' },
    },
    completed: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

export const batchUpdateTasksSchema = {
  $id: 'BatchUpdateTasksDto',
  type: 'object',
  required: ['taskIds', 'patch'],
  properties: {
    taskIds: {
      type: 'array',
      items: { type: 'string', format: 'uuid' },
      minItems: 1,
      maxItems: 100,
      uniqueItems: true,
    },
    patch: { $ref: 'BatchTaskPatchDto#' },
  },
  additionalProperties: false,
} as const;

export const recurrenceFrequencySchema = {
  $id: 'RecurrenceFrequency',
  type: 'string',
  enum: [...RECURRENCE_FREQUENCIES],
} as const;

export const recurrenceRuleSchema = {
  $id: 'RecurrenceRule',
  type: 'object',
  required: ['frequency', 'interval'],
  properties: {
    frequency: { $ref: 'RecurrenceFrequency#' },
    interval: { type: 'integer', minimum: 1 },
    endDate: { type: 'string', format: 'date' },
    daysOfWeek: {
      type: 'array',
      items: { type: 'integer', minimum: 0, maximum: 6 },
    },
  },
} as const;

export const paginatedTasksResponseSchema = {
  $id: 'PaginatedTasksResponse',
  type: 'object',
  required: ['data', 'meta'],
  properties: {
    data: {
      type: 'array',
      items: { $ref: 'Task#' },
    },
    meta: { $ref: 'PaginationMeta#' },
  },
} as const;
