import type { FastifySchema } from 'fastify';
import { examples } from '../examples.js';

export const nonEmptyTextSchema = {
  type: 'string',
  minLength: 1,
  pattern: '.*\\S.*',
} as const;

export const dateTimeSchema = {
  type: 'string',
  format: 'date-time',
} as const;

export const timeOfDaySchema = {
  type: 'string',
  pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
} as const;

export const authTimestampSchema = {
  anyOf: [dateTimeSchema, { type: 'integer' }],
} as const;

export const paginationMetaSchema = {
  $id: 'PaginationMeta',
  type: 'object',
  required: ['total', 'page', 'pageSize', 'totalPages', 'hasNextPage', 'hasPreviousPage'],
  properties: {
    total: { type: 'integer', minimum: 0 },
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1 },
    totalPages: { type: 'integer', minimum: 0 },
    hasNextPage: { type: 'boolean' },
    hasPreviousPage: { type: 'boolean' },
  },
} as const;

export const apiErrorSchema = {
  $id: 'ApiError',
  type: 'object',
  required: ['message'],
  properties: {
    message: { type: 'string' },
    // Present on duplicate-label 409s: points the caller at the conflicting
    // label so the UI can offer a path to it instead of a dead-end error.
    existingLabel: {
      type: ['object', 'null'],
      required: ['id', 'name'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
      },
    },
  },
} as const;

export const authCookieSecurity = [{ cookieAuth: [] }] as const;
export const authSessionOrBearerSecurity = [{ cookieAuth: [] }, { bearerAuth: [] }] as const;

export function errorResponseSchema(
  description: string,
  message: string,
): {
  description: string;
  content: { 'application/json': { schema: { $ref: string }; example: { message: string } } };
} {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: 'ApiError#' },
        example: examples.apiError(message),
      },
    },
  };
}

export function idParamSchema(description = 'Task identifier'): FastifySchema['params'] {
  return {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', description },
    },
  };
}
