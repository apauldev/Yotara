import { nonEmptyTextSchema, dateTimeSchema } from './common.js';
import { PROJECT_COLORS, PROJECT_KINDS } from '@yotara/shared';

export const projectColorSchema = {
  $id: 'ProjectColor',
  type: 'string',
  enum: [...PROJECT_COLORS],
} as const;

export const projectKindSchema = {
  $id: 'ProjectKind',
  type: 'string',
  enum: [...PROJECT_KINDS],
} as const;

export const projectSchema = {
  $id: 'Project',
  type: 'object',
  required: [
    'id',
    'name',
    'kind',
    'sortOrder',
    'pinned',
    'ownerId',
    'taskCount',
    'completedTaskCount',
    'openTaskCount',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    description: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    completedAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    archivedAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    sortOrder: { type: 'integer' },
    pinned: { type: 'boolean' },
    ownerId: { type: 'string' },
    taskCount: { type: 'integer', minimum: 0 },
    completedTaskCount: { type: 'integer', minimum: 0 },
    openTaskCount: { type: 'integer', minimum: 0 },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

export const createProjectSchema = {
  $id: 'CreateProjectDto',
  type: 'object',
  required: ['name'],
  properties: {
    name: nonEmptyTextSchema,
    description: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

export const updateProjectSchema = {
  $id: 'UpdateProjectDto',
  type: 'object',
  properties: {
    name: nonEmptyTextSchema,
    description: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    color: { anyOf: [{ $ref: 'ProjectColor#' }, { type: 'null' }] },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    pinned: { type: 'boolean' },
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

export const reorderProjectsSchema = {
  $id: 'ReorderProjectsDto',
  type: 'object',
  required: ['ids'],
  properties: {
    ids: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      uniqueItems: true,
    },
  },
  additionalProperties: false,
} as const;

export const projectsListResponseSchema = {
  $id: 'ProjectsListResponse',
  type: 'array',
  items: { $ref: 'Project#' },
} as const;

export const projectSectionSchema = {
  $id: 'ProjectSection',
  type: 'object',
  required: [
    'id',
    'projectId',
    'name',
    'sortOrder',
    'taskCount',
    'completedTaskCount',
    'openTaskCount',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    projectId: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    sortOrder: { type: 'integer' },
    taskCount: { type: 'integer', minimum: 0 },
    completedTaskCount: { type: 'integer', minimum: 0 },
    openTaskCount: { type: 'integer', minimum: 0 },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

export const createProjectSectionSchema = {
  $id: 'CreateProjectSectionDto',
  type: 'object',
  required: ['name'],
  properties: {
    name: nonEmptyTextSchema,
  },
  additionalProperties: false,
} as const;

export const updateProjectSectionSchema = {
  $id: 'UpdateProjectSectionDto',
  type: 'object',
  properties: {
    name: nonEmptyTextSchema,
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

export const reorderProjectSectionsSchema = {
  $id: 'ReorderProjectSectionsDto',
  type: 'object',
  required: ['projectId', 'ids'],
  properties: {
    projectId: { type: 'string', format: 'uuid' },
    ids: {
      type: 'array',
      items: { type: 'string', format: 'uuid' },
      minItems: 1,
      uniqueItems: true,
    },
  },
  additionalProperties: false,
} as const;

export const projectSectionsListResponseSchema = {
  $id: 'ProjectSectionsListResponse',
  type: 'array',
  items: { $ref: 'ProjectSection#' },
} as const;
