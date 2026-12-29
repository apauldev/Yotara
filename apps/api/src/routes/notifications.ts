import type { FastifyInstance } from 'fastify';
import type { Notification } from '@yotara/shared';
import { authCookieSecurity, errorResponseSchema, withJsonResponse } from '../docs/openapi.js';
import { UnauthorizedError } from '../lib/app-error.js';
import { sendNotFound } from '../lib/api-errors.js';
import requireAuthenticatedUser from '../plugins/auth-required.js';
import {
  clearReadForOwner,
  getNextDueInstant,
  getNotificationsForOwner,
  getUnreadCountForOwner,
  markAllReadForOwner,
  markNotificationRead,
  scanDueNotifications,
} from '../services/notification-service.js';

function toNotification(row: import('../db/schema.js').DbNotification): Notification {
  return {
    id: row.id,
    taskId: row.taskId,
    type: row.type as Notification['type'],
    title: row.title,
    body: row.body || null,
    read: row.read,
    readAt: row.readAt || null,
    createdAt: row.createdAt,
  };
}

export default async function notificationRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuthenticatedUser);

  fastify.get<{
    Querystring: { limit?: number; tz?: string };
    Reply: Notification[] | { message: string };
  }>(
    '/notifications',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'List notifications',
        security: authCookieSecurity,
        querystring: {
          type: 'object',
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
            tz: { type: 'string' },
          },
        },
        response: {
          200: {
            description: 'Notifications for the authenticated user',
            type: 'array',
            items: { $ref: 'Notification#' },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const limit = Math.min(200, Math.max(1, request.query.limit ?? 50));
      const rows = getNotificationsForOwner(request.userId, limit);
      return rows.map(toNotification);
    },
  );

  fastify.get<{ Querystring: { tz?: string }; Reply: { count: number } | { message: string } }>(
    '/notifications/unread-count',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'Get unread notification count',
        security: authCookieSecurity,
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        response: {
          200: {
            description: 'Unread count',
            type: 'object',
            required: ['count'],
            properties: {
              count: { type: 'integer', minimum: 0 },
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

      const count = getUnreadCountForOwner(request.userId);
      return { count };
    },
  );

  // Reminder materialization is a mutation so the read endpoints stay pure.
  // The caller supplies its timezone: timed tasks must not be judged against
  // UTC, and the server does not persist one. Keeping the scan here also lets
  // the client drive it from its existing focus/poll scheduler.
  fastify.post<{
    Querystring: { tz?: string };
    Reply: { created: number } | { message: string };
  }>(
    '/notifications/scan',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'Materialize due and overdue reminders',
        security: authCookieSecurity,
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        response: {
          200: {
            description: 'How many reminders the scan created',
            type: 'object',
            required: ['created'],
            properties: {
              created: { type: 'integer', minimum: 0 },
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

      return { created: scanDueNotifications(request.userId, request.query.tz) };
    },
  );

  // Read-only and cheap: a single bounded query, so a client can poll it to
  // learn when the next reminder is owed without materializing anything.
  fastify.get<{
    Querystring: { tz?: string };
    Reply: { at: string | null } | { message: string };
  }>(
    '/notifications/next-due',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'Get the next scheduled due-time reminder',
        security: authCookieSecurity,
        querystring: {
          type: 'object',
          properties: {
            tz: { type: 'string' },
          },
        },
        response: {
          200: {
            description: 'The instant the next timed task becomes due, if any',
            type: 'object',
            required: ['at'],
            properties: {
              // Null whenever nothing timed is scheduled ahead, which is the
              // common case: the client needs to tell "no reminder coming" from
              // a missing value.
              at: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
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

      return { at: getNextDueInstant(request.userId, request.query.tz) };
    },
  );

  fastify.patch<{ Reply: { ok: true } | { message: string } }>(
    '/notifications/read-all',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'Mark all notifications as read',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'All notifications marked as read',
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

      markAllReadForOwner(request.userId);
      return { ok: true };
    },
  );

  fastify.patch<{ Params: { id: string }; Reply: Notification | { message: string } }>(
    '/notifications/:id/read',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'Mark notification as read',
        security: authCookieSecurity,
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string' },
          },
        },
        response: {
          200: {
            description: 'Notification marked as read',
            $ref: 'Notification#',
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          404: errorResponseSchema('Notification was not found', 'Notification not found'),
        },
      }),
    },
    async (request, reply) => {
      if (!request.userId) {
        throw new UnauthorizedError();
      }

      const updated = markNotificationRead(request.params.id, request.userId);
      if (!updated) {
        return sendNotFound(reply, 'Notification not found');
      }

      return toNotification(updated);
    },
  );

  fastify.delete<{ Reply: { ok: true } | { message: string } }>(
    '/notifications/read',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['notifications'],
        summary: 'Clear all read notifications',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'Read notifications cleared',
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

      clearReadForOwner(request.userId);
      return { ok: true };
    },
  );
}
