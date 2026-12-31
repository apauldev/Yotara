import type { FastifyInstance } from 'fastify';
import type { SearchResponse } from '@yotara/shared';
import {
  authSessionOrBearerSecurity,
  errorResponseSchema,
  withJsonResponse,
} from '../docs/openapi.js';
import { UnauthorizedError } from '../lib/app-error.js';
import requireAuthenticatedUser from '../plugins/auth-required.js';
import { ALL_SEARCH_SECTIONS, searchForOwner } from '../services/search-service.js';

export default async function searchRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuthenticatedUser);

  fastify.get<{
    Querystring: {
      q?: string;
      page?: number;
      pageSize?: number;
      completed?: 'true' | 'false' | 'all';
    };
    Reply: SearchResponse | { message: string };
  }>(
    '/tasks/search',
    {
      config: {
        tokenAuth: {
          scopes: ['tasks:read', 'projects:read', 'labels:read'],
          mode: 'any',
        },
      },
      schema: withJsonResponse({
        tags: ['tasks'],
        summary: 'Search tasks, projects, and labels',
        description:
          'Full-text search across task titles, descriptions, project names, ' +
          'and label names. Results are sorted by relevance score.',
        security: authSessionOrBearerSecurity,
        querystring: {
          type: 'object',
          properties: {
            q: { type: 'string', minLength: 1 },
            page: { type: 'integer', minimum: 1, default: 1 },
            pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
            completed: { type: 'string', enum: ['true', 'false', 'all'] },
          },
          required: ['q'],
        },
        response: {
          200: {
            description: 'Search results',
            type: 'object',
            properties: {
              query: { type: 'string' },
              normalizedQuery: { type: 'string' },
              tasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    task: { $ref: 'Task#' },
                    project: { anyOf: [{ $ref: 'Project#' }, { type: 'null' }] },
                    score: { type: 'integer' },
                    matchReasons: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
              projects: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    project: { $ref: 'Project#' },
                    score: { type: 'integer' },
                    matchReasons: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
              labels: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { $ref: 'Label#' },
                    score: { type: 'integer' },
                    matchReasons: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          400: errorResponseSchema(
            'Missing or invalid search query',
            'Query parameter q is required',
          ),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const allowed =
        request.authMethod === 'token'
          ? {
              tasks: request.tokenScopes?.has('tasks:read') ?? false,
              projects: request.tokenScopes?.has('projects:read') ?? false,
              labels: request.tokenScopes?.has('labels:read') ?? false,
            }
          : ALL_SEARCH_SECTIONS;

      return searchForOwner(request.userId, request.query, allowed);
    },
  );
}
