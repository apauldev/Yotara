import type { FastifyInstance } from 'fastify';
import type { ApiTokenSummary, CreateApiTokenDto, CreateApiTokenResponse } from '@yotara/shared';
import {
  authCookieSecurity,
  errorResponseSchema,
  idParamSchema,
  withJsonResponse,
} from '../docs/openapi.js';
import { sendNotFound, sendUnauthorized } from '../lib/api-errors.js';
import requireAuthenticatedUser, {
  requireFreshSession,
  requireSessionOnly,
} from '../plugins/auth-required.js';
import {
  createApiTokenForOwner,
  listApiTokensForOwner,
  revokeApiTokenForOwner,
} from '../services/api-token-service.js';

export default async function apiTokenRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuthenticatedUser);

  fastify.get<{ Reply: ApiTokenSummary[] | { message: string } }>(
    '/me/tokens',
    {
      config: { tokenAuth: 'session-only' },
      preHandler: [requireSessionOnly],
      schema: withJsonResponse({
        tags: ['api-tokens'],
        summary: 'List personal access tokens for the current user',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'Token metadata (secrets and hashes are never returned)',
            type: 'array',
            items: { $ref: 'ApiTokenSummary#' },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          403: errorResponseSchema(
            'Interactive session required',
            'This action requires an interactive session.',
          ),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendUnauthorized(reply);
      }

      return listApiTokensForOwner(request.userId);
    },
  );

  fastify.post<{ Body: CreateApiTokenDto; Reply: CreateApiTokenResponse | { message: string } }>(
    '/me/tokens',
    {
      config: { tokenAuth: 'session-only' },
      preHandler: [requireSessionOnly, requireFreshSession],
      schema: withJsonResponse({
        tags: ['api-tokens'],
        summary: 'Create a personal access token',
        description:
          'Creates a scoped personal access token and returns the raw secret exactly once. Omitting expiresInDays defaults to 90 days; explicit null creates a non-expiring token.',
        security: authCookieSecurity,
        body: { $ref: 'CreateApiTokenDto#' },
        response: {
          201: {
            description: 'Token created',
            $ref: 'CreateApiTokenResponse#',
          },
          400: errorResponseSchema('Invalid token payload', 'At least one token scope is required'),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          403: errorResponseSchema(
            'Interactive fresh session required',
            'Please sign in again to continue.',
          ),
          409: errorResponseSchema(
            'Active token limit reached',
            'Maximum of 20 active API tokens reached. Revoke an existing token first.',
          ),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendUnauthorized(reply);
      }

      const created = createApiTokenForOwner(request.userId, request.body);
      return reply.code(201).send(created);
    },
  );

  fastify.delete<{ Params: { id: string }; Reply: { ok: true } | { message: string } }>(
    '/me/tokens/:id',
    {
      config: { tokenAuth: 'session-only' },
      preHandler: [requireSessionOnly, requireFreshSession],
      schema: withJsonResponse({
        tags: ['api-tokens'],
        summary: 'Revoke a personal access token',
        security: authCookieSecurity,
        params: idParamSchema('API token identifier'),
        response: {
          200: {
            description: 'Token revoked',
            type: 'object',
            required: ['ok'],
            properties: {
              ok: { type: 'boolean' },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          403: errorResponseSchema(
            'Interactive fresh session required',
            'Please sign in again to continue.',
          ),
          404: errorResponseSchema('Token was not found', 'API token not found'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        return sendUnauthorized(reply);
      }

      const revoked = revokeApiTokenForOwner(request.userId, request.params.id);
      if (!revoked) {
        return sendNotFound(reply, 'API token not found');
      }

      return { ok: true as const };
    },
  );
}
