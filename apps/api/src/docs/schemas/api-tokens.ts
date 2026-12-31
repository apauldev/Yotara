import { API_TOKEN_EXPIRY_DAYS, API_TOKEN_NAME_MAX_LENGTH, API_TOKEN_SCOPES } from '@yotara/shared';
import { dateTimeSchema, nonEmptyTextSchema } from './common.js';

export const apiTokenScopeSchema = {
  $id: 'ApiTokenScope',
  type: 'string',
  enum: [...API_TOKEN_SCOPES],
} as const;

export const apiTokenSummarySchema = {
  $id: 'ApiTokenSummary',
  type: 'object',
  required: [
    'id',
    'name',
    'tokenPrefix',
    'scopes',
    'lastUsedAt',
    'expiresAt',
    'revokedAt',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    tokenPrefix: { type: 'string' },
    scopes: {
      type: 'array',
      items: { $ref: 'ApiTokenScope#' },
    },
    lastUsedAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    expiresAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    revokedAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

export const createApiTokenSchema = {
  $id: 'CreateApiTokenDto',
  type: 'object',
  additionalProperties: false,
  required: ['name', 'scopes'],
  properties: {
    name: {
      ...nonEmptyTextSchema,
      maxLength: API_TOKEN_NAME_MAX_LENGTH,
    },
    scopes: {
      type: 'array',
      minItems: 1,
      maxItems: API_TOKEN_SCOPES.length,
      uniqueItems: true,
      items: { $ref: 'ApiTokenScope#' },
    },
    expiresInDays: {
      anyOf: [{ type: 'integer', enum: [...API_TOKEN_EXPIRY_DAYS] }, { type: 'null' }],
    },
  },
} as const;

export const createApiTokenResponseSchema = {
  $id: 'CreateApiTokenResponse',
  type: 'object',
  required: ['token', 'secret'],
  properties: {
    token: { $ref: 'ApiTokenSummary#' },
    secret: { type: 'string' },
  },
} as const;
