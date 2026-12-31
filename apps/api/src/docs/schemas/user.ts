import { dateTimeSchema, authTimestampSchema } from './common.js';
import {
  CAPTURE_BEHAVIORS,
  LABEL_ICON_KEYS,
  NOTIFICATION_TYPES,
  WORKSPACE_MODES,
} from '@yotara/shared';

export const appUserSchema = {
  $id: 'AppUser',
  type: 'object',
  required: [
    'id',
    'email',
    'name',
    'image',
    'emailVerified',
    'passwordSetupRequired',
    'workspaceMode',
    'onboardingCompleted',
    'archiveAutoDelete',
    'captureBehavior',
    'timezone',
    'mcpEnabled',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string' },
    email: { type: 'string', format: 'email' },
    name: { type: 'string' },
    image: { anyOf: [{ type: 'string', maxLength: 200000 }, { type: 'null' }] },
    emailVerified: { type: 'boolean' },
    passwordSetupRequired: { type: 'boolean' },
    workspaceMode: {
      anyOf: [{ type: 'string', enum: [...WORKSPACE_MODES] }, { type: 'null' }],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: [...CAPTURE_BEHAVIORS] },
    timezone: { anyOf: [{ type: 'string', minLength: 1, maxLength: 64 }, { type: 'null' }] },
    mcpEnabled: { type: 'boolean' },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

export const userSchema = {
  $id: 'User',
  type: 'object',
  // workspaceMode/onboardingCompleted/archiveAutoDelete/captureBehavior are
  // DB columns surfaced by GET /me (AppUser) but are not returned by Better
  // Auth responses, so they stay optional here (see ProfileResponse).
  required: ['id', 'email', 'name', 'image', 'emailVerified', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'string' },
    email: { type: 'string', format: 'email' },
    name: { type: 'string' },
    image: { anyOf: [{ type: 'string', maxLength: 200000 }, { type: 'null' }] },
    emailVerified: { type: 'boolean' },
    passwordSetupRequired: { type: 'boolean' },
    workspaceMode: {
      anyOf: [{ type: 'string', enum: [...WORKSPACE_MODES] }, { type: 'null' }],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: [...CAPTURE_BEHAVIORS] },
    createdAt: authTimestampSchema,
    updatedAt: authTimestampSchema,
  },
} as const;

export const sessionSchema = {
  $id: 'Session',
  type: 'object',
  required: ['id', 'userId', 'expiresAt', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'string' },
    userId: { type: 'string' },
    expiresAt: authTimestampSchema,
    createdAt: authTimestampSchema,
    updatedAt: authTimestampSchema,
    token: { type: 'string' },
    ipAddress: { type: 'string' },
    userAgent: { type: 'string' },
  },
} as const;

export const meResponseSchema = {
  $id: 'MeResponse',
  type: 'object',
  required: ['user'],
  properties: {
    user: { $ref: 'AppUser#' },
  },
} as const;

export const starterContentSchema = {
  $id: 'StarterContent',
  type: 'object',
  required: ['projects', 'labels'],
  properties: {
    projects: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          description: { type: 'string', maxLength: 200 },
          color: { $ref: 'ProjectColor#' },
        },
        additionalProperties: false,
      },
    },
    labels: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          color: { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' },
          icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
} as const;

export const updateProfileSchema = {
  $id: 'UpdateProfile',
  type: 'object',
  properties: {
    workspaceMode: {
      type: 'string',
      enum: [...WORKSPACE_MODES],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: [...CAPTURE_BEHAVIORS] },
    timezone: { type: 'string', minLength: 1, maxLength: 64 },
    mcpEnabled: { type: 'boolean' },
    starterContent: { $ref: 'StarterContent#' },
    image: { type: ['string', 'null'], maxLength: 200000 },
  },
  additionalProperties: false,
} as const;

export const deleteAccountSchema = {
  $id: 'DeleteAccount',
  type: 'object',
  required: ['password'],
  properties: {
    password: { type: 'string', minLength: 1, maxLength: 1024 },
  },
  additionalProperties: false,
} as const;

export const notificationSchema = {
  $id: 'Notification',
  type: 'object',
  required: ['id', 'type', 'title', 'read', 'createdAt'],
  properties: {
    id: { type: 'string' },
    taskId: { type: 'string' },
    type: { type: 'string', enum: [...NOTIFICATION_TYPES] },
    title: { type: 'string' },
    body: { type: 'string' },
    read: { type: 'boolean' },
    readAt: { type: 'string', format: 'date-time' },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;
