import { nonEmptyTextSchema, dateTimeSchema } from './common.js';
import { LABEL_ICON_KEYS } from '@yotara/shared';

export const labelSchema = {
  $id: 'Label',
  type: 'object',
  required: ['id', 'name', 'color', 'icon', 'pinned', 'userId'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    color: { type: 'string' },
    icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
    pinned: { type: 'boolean' },
    userId: { type: 'string' },
    taskCount: { type: 'integer', minimum: 0 },
    openTaskCount: { type: 'integer', minimum: 0 },
    completedTaskCount: { type: 'integer', minimum: 0 },
    totalTaskCount: { type: 'integer', minimum: 0 },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

export const createLabelSchema = {
  $id: 'CreateLabelDto',
  type: 'object',
  required: ['name'],
  properties: {
    name: nonEmptyTextSchema,
    color: { type: 'string' },
    icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

export const updateLabelSchema = {
  $id: 'UpdateLabelDto',
  type: 'object',
  properties: {
    name: nonEmptyTextSchema,
    color: { type: 'string' },
    icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

export const mergeLabelSchema = {
  $id: 'MergeLabelDto',
  type: 'object',
  required: ['targetId'],
  properties: {
    targetId: { type: 'string', format: 'uuid' },
  },
  additionalProperties: false,
} as const;

export const labelMergeResultSchema = {
  $id: 'LabelMergeResult',
  type: 'object',
  required: ['movedTaskCount'],
  properties: {
    movedTaskCount: { type: 'integer', minimum: 0 },
  },
} as const;
