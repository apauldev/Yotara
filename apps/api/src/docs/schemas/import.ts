import { nonEmptyTextSchema, dateTimeSchema, timeOfDaySchema } from './common.js';
import {
  PRIORITIES,
  TASK_STATUSES,
  YOTARA_IMPORT_MAX_LABELS,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_SECTIONS,
  YOTARA_IMPORT_MAX_TASK_LABELS,
  YOTARA_IMPORT_MAX_TASKS,
} from '@yotara/shared';

export const importProjectInputSchema = {
  $id: 'ImportProjectInput',
  type: 'object',
  required: ['sourceId', 'name', 'kind', 'completed', 'pinned', 'sortOrder'],
  properties: {
    sourceId: nonEmptyTextSchema,
    name: nonEmptyTextSchema,
    description: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    completed: { type: 'boolean' },
    completedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    archivedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    pinned: { type: 'boolean' },
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

export const importSectionInputSchema = {
  $id: 'ImportSectionInput',
  type: 'object',
  required: ['sourceId', 'projectName', 'name', 'sortOrder'],
  properties: {
    sourceId: nonEmptyTextSchema,
    projectSourceId: { type: 'string' },
    projectName: nonEmptyTextSchema,
    name: nonEmptyTextSchema,
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

export const importLabelInputSchema = {
  $id: 'ImportLabelInput',
  type: 'object',
  required: ['name', 'color', 'icon', 'pinned'],
  properties: {
    name: nonEmptyTextSchema,
    color: { type: 'string' },
    icon: { type: 'string' },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

export const importTaskInputSchema = {
  $id: 'ImportTaskInput',
  type: 'object',
  required: [
    'sourceId',
    'title',
    'status',
    'priority',
    'completed',
    'labels',
    'simpleMode',
    'order',
  ],
  properties: {
    sourceId: nonEmptyTextSchema,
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
    completed: { type: 'boolean' },
    dueDate: { type: 'string', format: 'date' },
    dueTime: timeOfDaySchema,
    projectName: nonEmptyTextSchema,
    sectionName: nonEmptyTextSchema,
    labels: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_TASK_LABELS,
      items: nonEmptyTextSchema,
    },
    parentSourceId: nonEmptyTextSchema,
    recurrenceRule: { $ref: 'RecurrenceRule#' },
    simpleMode: { type: 'boolean' },
    order: { type: 'integer' },
    archivedAt: dateTimeSchema,
  },
  additionalProperties: false,
} as const;

export const yotaraImportPayloadSchema = {
  $id: 'YotaraImportPayload',
  type: 'object',
  required: ['idempotencyKey', 'projects', 'sections', 'labels', 'tasks'],
  properties: {
    idempotencyKey: { type: 'string', format: 'uuid' },
    projects: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_PROJECTS,
      items: { $ref: 'ImportProjectInput#' },
    },
    sections: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_SECTIONS,
      items: { $ref: 'ImportSectionInput#' },
    },
    labels: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_LABELS,
      items: { $ref: 'ImportLabelInput#' },
    },
    tasks: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_TASKS,
      items: { $ref: 'ImportTaskInput#' },
    },
  },
  additionalProperties: false,
} as const;

export const yotaraImportResultSchema = {
  $id: 'YotaraImportResult',
  type: 'object',
  required: ['created', 'matched', 'warnings'],
  properties: {
    created: {
      type: 'object',
      required: ['projects', 'sections', 'labels', 'tasks'],
      properties: {
        projects: { type: 'integer', minimum: 0 },
        sections: { type: 'integer', minimum: 0 },
        labels: { type: 'integer', minimum: 0 },
        tasks: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    matched: {
      type: 'object',
      required: ['projects', 'sections', 'labels'],
      properties: {
        projects: { type: 'integer', minimum: 0 },
        sections: { type: 'integer', minimum: 0 },
        labels: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  additionalProperties: false,
} as const;
