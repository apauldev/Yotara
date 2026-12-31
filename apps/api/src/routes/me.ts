import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { CaptureBehavior, StarterContent, WorkspaceMode } from '@yotara/shared';
import { db } from '../db/client.js';
import { labels, projects, tasks, users } from '../db/schema.js';
import { authCookieSecurity, errorResponseSchema, withJsonResponse } from '../docs/openapi.js';
import { sendBadRequest, sendUnauthorized } from '../lib/api-errors.js';
import { normalizeAvatarImage } from '../lib/avatar.js';
import { mcpServerEnabled } from '../lib/mcp-config.js';
import { normalizeStarterContent, type NormalizedStarterContent } from '../lib/starter-content.js';
import { resolveIanaTimezone } from '../lib/timezone.js';
import requireAuthenticatedUser, {
  requireFreshSession,
  requireSessionOnly,
} from '../plugins/auth-required.js';
import { createUserRateLimit } from '../plugins/user-rate-limit.js';
import { toPublicUser } from '../lib/public-user.js';
import { seedDefaultLabelsForOwner } from '../services/label-service.js';
import { seedDefaultProjectsForOwner } from '../services/project-service.js';
import { deleteAccountForUser, setPasswordForUser } from '../services/user-service.js';

const deleteAccountRateLimit = createUserRateLimit(
  Number(process.env['DELETE_ACCOUNT_RATE_LIMIT_MAX'] ?? 5),
  Number(process.env['DELETE_ACCOUNT_RATE_LIMIT_WINDOW_MINUTES'] ?? 15) * 60 * 1000,
);

export default async function meRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuthenticatedUser);

  fastify.get(
    '/me',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['auth'],
        summary: 'Get the current authenticated user',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'Authenticated user',
            $ref: 'MeResponse#',
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request, reply) => {
      const userId = request.userId;
      if (!userId) {
        return sendUnauthorized(reply);
      }

      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) {
        return sendUnauthorized(reply);
      }

      return { user: toPublicUser(user) };
    },
  );

  fastify.get(
    '/me/counts',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['auth'],
        summary: 'Get counts of data that will be deleted with the account',
        security: authCookieSecurity,
        response: {
          200: {
            description: 'Data counts',
            type: 'object',
            required: ['tasks', 'projects', 'labels'],
            properties: {
              tasks: { type: 'integer', minimum: 0 },
              projects: { type: 'integer', minimum: 0 },
              labels: { type: 'integer', minimum: 0 },
            },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
        },
      }),
    },
    async (request, reply) => {
      const userId = request.userId;
      /* istanbul ignore next — defensive guard, preHandler guarantees userId */
      if (!userId) {
        return sendUnauthorized(reply);
      }

      const [taskCount] = await db
        .select({ value: sql<number>`count(*)` })
        .from(tasks)
        .where(eq(tasks.userId, userId));

      const [projectCount] = await db
        .select({ value: sql<number>`count(*)` })
        .from(projects)
        .where(eq(projects.ownerId, userId));

      const [labelCount] = await db
        .select({ value: sql<number>`count(*)` })
        .from(labels)
        .where(eq(labels.userId, userId));

      return {
        tasks: taskCount?.value ?? 0,
        projects: projectCount?.value ?? 0,
        labels: labelCount?.value ?? 0,
      };
    },
  );

  fastify.patch<{
    Body: {
      workspaceMode?: WorkspaceMode;
      onboardingCompleted?: boolean;
      archiveAutoDelete?: boolean;
      captureBehavior?: CaptureBehavior;
      timezone?: string;
      mcpEnabled?: boolean;
      starterContent?: StarterContent;
      image?: string | null;
    };
    Reply: { user: ReturnType<typeof toPublicUser> } | { message: string };
  }>(
    '/me',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['auth'],
        summary: 'Update the current authenticated user',
        security: authCookieSecurity,
        body: {
          $ref: 'UpdateProfile#',
        },
        response: {
          200: {
            description: 'Updated user profile',
            $ref: 'MeResponse#',
          },
          400: errorResponseSchema(
            'Invalid profile field (for example, unknown timezone)',
            'timezone must be a valid IANA timezone identifier',
          ),
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          403: errorResponseSchema(
            'MCP is disabled by the instance administrator',
            'MCP access is disabled by the instance administrator.',
          ),
        },
      }),
    },
    async (request, reply) => {
      const userId = request.userId;
      if (!userId) {
        return sendUnauthorized(reply);
      }

      if (request.body.timezone !== undefined) {
        const resolved = resolveIanaTimezone(request.body.timezone);
        if (resolved === null) {
          return sendBadRequest(reply, 'timezone must be a valid IANA timezone identifier');
        }
        request.body.timezone = resolved;
      }

      if (request.body.mcpEnabled === true && !mcpServerEnabled()) {
        return reply
          .code(403)
          .send({ message: 'MCP access is disabled by the instance administrator.' });
      }

      const [currentUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!currentUser) {
        return sendUnauthorized(reply);
      }

      const profilePatch = {
        ...(request.body.workspaceMode !== undefined
          ? { workspaceMode: request.body.workspaceMode }
          : {}),
        ...(request.body.onboardingCompleted !== undefined
          ? { onboardingCompleted: request.body.onboardingCompleted }
          : {}),
        ...(request.body.archiveAutoDelete !== undefined
          ? { archiveAutoDelete: request.body.archiveAutoDelete }
          : {}),
        ...(request.body.captureBehavior !== undefined
          ? { captureBehavior: request.body.captureBehavior }
          : {}),
        ...(request.body.timezone !== undefined ? { timezone: request.body.timezone } : {}),
        ...(request.body.mcpEnabled !== undefined ? { mcpEnabled: request.body.mcpEnabled } : {}),
        ...(request.body.image !== undefined
          ? { image: normalizeAvatarImage(request.body.image) }
          : {}),
        updatedAt: new Date(),
      };

      // Seed starters only on the onboarding-incomplete → complete transition
      // for a personal workspace. Repeated profile saves must not recreate
      // projects or labels the user renamed or removed.
      const nextWorkspaceMode = request.body.workspaceMode ?? currentUser.workspaceMode;
      const onboardingJustCompleted =
        request.body.onboardingCompleted === true && !currentUser.onboardingCompleted;
      const shouldSeed = onboardingJustCompleted && nextWorkspaceMode === 'personal';

      let starterContent: NormalizedStarterContent | null = null;
      if (request.body.starterContent !== undefined) {
        // Starter content only seeds on the onboarding-incomplete → complete
        // transition for personal workspaces. A team workspace or a
        // non-transition save ignores it (the person manages projects and
        // labels on their own pages after completion). Only a malformed
        // payload on a seeding transition is rejected.
        if (shouldSeed) {
          starterContent = normalizeStarterContent(request.body.starterContent);
        }
      }

      // Seed and persist in one transaction. A failure between project and
      // label insertion leaves neither set behind, and the completion marker
      // is never persisted unless both seeders succeed.
      db.transaction(
        (tx) => {
          if (shouldSeed) {
            seedDefaultProjectsForOwner(userId, starterContent?.projects, tx);
            seedDefaultLabelsForOwner(userId, starterContent?.labels, tx);
          }
          tx.update(users).set(profilePatch).where(eq(users.id, userId)).run();
        },
        { behavior: 'immediate' },
      );

      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) {
        return sendUnauthorized(reply);
      }

      return { user: toPublicUser(user) };
    },
  );

  fastify.post<{
    Body: { newPassword: string };
    Reply: { ok: true } | { message: string };
  }>(
    '/me/password/set',
    {
      config: { tokenAuth: 'session-only' },
      schema: withJsonResponse({
        tags: ['auth'],
        summary: 'Set a new password after email verification (no current password required)',
        security: authCookieSecurity,
        body: {
          type: 'object',
          required: ['newPassword'],
          properties: {
            newPassword: {
              type: 'string',
              minLength: 8,
              maxLength: 128,
              pattern: '^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,128}$',
            },
          },
        },
        response: {
          200: {
            description: 'Password set',
            type: 'object',
            required: ['ok'],
            properties: { ok: { type: 'boolean' } },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          403: errorResponseSchema('Email must be verified first', 'Email not verified'),
        },
      }),
    },
    async (request, reply) => {
      const userId = request.userId;
      if (!userId) {
        return sendUnauthorized(reply);
      }

      // Only allow the one-time initial password step for verified users marked
      // by the verification-required email-first signup flow.
      const [user] = await db
        .select({
          emailVerified: users.emailVerified,
          passwordSetupRequired: users.passwordSetupRequired,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!user) {
        return sendUnauthorized(reply);
      }
      if (!user.emailVerified || !user.passwordSetupRequired) {
        return reply
          .code(403)
          .send({ message: 'Password setup is only available after email verification.' });
      }

      const ok = await setPasswordForUser(userId, request.body.newPassword);
      if (!ok) {
        return sendUnauthorized(reply);
      }
      return { ok: true };
    },
  );

  fastify.delete<{
    Body: { password: string };
    Reply: { ok: true } | { message: string };
  }>(
    '/me',
    {
      config: { tokenAuth: 'session-only' },
      // Must not use config.rateLimit: that replaces the global IP limiter on
      // this route. requireSessionOnly runs before requireFreshSession so PATs
      // receive 403 (not 401 from unset sessionCreatedAt), and fresh-session
      // checks run before the per-user limiter so stale 403s do not burn quota.
      preHandler: [requireSessionOnly, requireFreshSession, deleteAccountRateLimit],
      schema: withJsonResponse({
        tags: ['auth'],
        summary: 'Permanently delete the current user account and all data',
        security: authCookieSecurity,
        body: { $ref: 'DeleteAccount#' },
        response: {
          200: {
            description: 'Account deleted',
            type: 'object',
            required: ['ok'],
            properties: { ok: { type: 'boolean' } },
          },
          401: errorResponseSchema('Authentication required', 'Unauthorized'),
          403: errorResponseSchema(
            'Password verification failed or session not fresh',
            'Incorrect password',
          ),
          429: errorResponseSchema('Too many deletion attempts', 'Too Many Requests'),
        },
      }),
    },
    async (request, reply) => {
      const userId = request.userId;
      if (!userId) return sendUnauthorized(reply);

      const result = await deleteAccountForUser(userId, request.body.password);

      if (result.ok) return { ok: true };
      if (result.reason === 'invalid_password') {
        return reply.code(403).send({ message: 'Incorrect password' });
      }
      /* istanbul ignore next — defensive guard, user exists after auth check */
      return sendUnauthorized(reply);
    },
  );
}
