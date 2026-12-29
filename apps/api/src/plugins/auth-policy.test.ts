import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { RouteOptions } from 'fastify';
import { API_TOKEN_SCOPES } from '@yotara/shared';
import { buildApp } from '../server.js';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { apiTokens, users } from '../db/schema.js';
import requireAuthenticatedUser, {
  BEARER_INSUFFICIENT_SCOPE_HEADER,
  type TokenAuthPolicy,
} from './auth-required.js';
import { createApiTokenForOwner } from '../services/api-token-service.js';

const PUBLIC_ROUTES = new Set([
  'GET /',
  'GET /health',
  'GET /config',
  'GET /dev/reset-link',
  'GET /docs/openapi.json',
]);

// /mcp runs its own Bearer-only auth, Host validation, rate limiting, and
// per-account mcpEnabled gate (cookies rejected with 401; GET/DELETE return 405).
const MCP_ROUTES = new Set(['POST /mcp', 'GET /mcp', 'DELETE /mcp']);

function serializePolicy(policy: TokenAuthPolicy | undefined): string {
  if (!policy) return 'MISSING';
  if (policy === 'session-only') return 'session-only';
  return `${policy.mode ?? 'all'}:${[...policy.scopes].sort().join(',')}`;
}

const EXPECTED_POLICY_MATRIX: Record<string, string> = {
  // Account & tokens (session-only)
  'GET /me': 'session-only',
  'GET /me/counts': 'session-only',
  'PATCH /me': 'session-only',
  'POST /me/password/set': 'session-only',
  'DELETE /me': 'session-only',
  'GET /me/tokens': 'session-only',
  'POST /me/tokens': 'session-only',
  'DELETE /me/tokens/:id': 'session-only',
  // Tasks & search
  'POST /tasks/retention/cleanup': 'session-only',
  'GET /tasks': 'all:tasks:read',
  'GET /tasks/:id': 'all:tasks:read',
  'POST /tasks/import': 'session-only',
  'POST /tasks/:id/trash': 'all:tasks:write',
  'POST /tasks/:id/restore': 'all:tasks:write',
  'POST /tasks': 'all:tasks:write',
  'DELETE /tasks/completed': 'session-only',
  'PATCH /tasks': 'all:tasks:write',
  'PATCH /tasks/:id': 'all:tasks:write',
  'DELETE /tasks/:id': 'session-only',
  'GET /tasks/search': 'any:labels:read,projects:read,tasks:read',
  // Projects
  'GET /projects': 'all:projects:read',
  'PATCH /projects/reorder': 'all:projects:write',
  'POST /projects': 'all:projects:write',
  'GET /projects/:id': 'all:projects:read',
  'PATCH /projects/:id': 'all:projects:write',
  'POST /projects/:id/complete': 'all:projects:write',
  'POST /projects/:id/reopen': 'all:projects:write',
  'POST /projects/:id/archive': 'all:projects:write',
  'POST /projects/:id/unarchive': 'all:projects:write',
  'DELETE /projects/:id': 'session-only',
  'GET /projects/:id/tasks': 'all:projects:read,tasks:read',
  // Sections
  'GET /projects/:projectId/sections': 'all:projects:read',
  'POST /projects/:projectId/sections': 'all:projects:write',
  'PATCH /sections/reorder': 'all:projects:write',
  'PATCH /sections/:id': 'all:projects:write',
  'DELETE /sections/:id': 'session-only',
  // Labels
  'GET /labels': 'all:labels:read',
  'POST /labels': 'all:labels:write',
  'PATCH /labels/:id': 'all:labels:write',
  'POST /labels/:id/merge': 'session-only',
  'DELETE /labels/:id': 'session-only',
  // Calendar
  'GET /calendar/sources': 'session-only',
  'POST /calendar/sources': 'session-only',
  'PATCH /calendar/sources/:id': 'session-only',
  'DELETE /calendar/sources/:id': 'session-only',
  'POST /calendar/sources/:id/refresh': 'session-only',
  'GET /calendar/events': 'all:calendar:read',
  // Notifications
  'GET /notifications': 'session-only',
  'GET /notifications/unread-count': 'session-only',
  'POST /notifications/scan': 'session-only',
  'GET /notifications/next-due': 'session-only',
  'PATCH /notifications/read-all': 'session-only',
  'PATCH /notifications/:id/read': 'session-only',
  'DELETE /notifications/read': 'session-only',
};

test('every non-public app route explicitly declares the expected §3.7 tokenAuth policy', async () => {
  const previousSecret = process.env['BETTER_AUTH_SECRET'];
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  const routes: RouteOptions[] = [];
  const app = await buildApp({ onRoute: (route) => routes.push(route) });
  try {
    const actual: Record<string, string> = {};
    for (const route of routes) {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        if (method === 'HEAD' || method === 'OPTIONS') continue;
        const key = `${method} ${route.url}`;
        if (
          PUBLIC_ROUTES.has(key) ||
          MCP_ROUTES.has(key) ||
          route.url.startsWith('/auth') ||
          route.url.startsWith('/docs')
        ) {
          continue;
        }
        actual[key] = serializePolicy(route.config?.tokenAuth);
      }
    }

    assert.deepEqual(actual, EXPECTED_POLICY_MATRIX);
  } finally {
    await app.close();
    if (previousSecret === undefined) {
      delete process.env['BETTER_AUTH_SECRET'];
    } else {
      process.env['BETTER_AUTH_SECRET'] = previousSecret;
    }
  }
});

test('omitted tokenAuth defaults to deny for valid PATs and wrong-scope PATs get insufficient_scope', async () => {
  const previousSecret = process.env['BETTER_AUTH_SECRET'];
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  const userId = randomUUID();
  const now = new Date();
  db.insert(users)
    .values({
      id: userId,
      name: 'Policy User',
      email: `policy-${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const fullToken = createApiTokenForOwner(userId, {
    name: 'All scopes',
    scopes: [...API_TOKEN_SCOPES],
  });
  const calendarToken = createApiTokenForOwner(userId, {
    name: 'Calendar only',
    scopes: ['calendar:read'],
  });

  const app = await buildApp();
  app.get(
    '/__test/unannotated-default-deny',
    { preHandler: requireAuthenticatedUser },
    async () => ({
      ok: true,
    }),
  );
  try {
    const denied = await app.inject({
      method: 'GET',
      url: '/__test/unannotated-default-deny',
      headers: { authorization: `Bearer ${fullToken.secret}` },
    });
    assert.equal(denied.statusCode, 403);

    const wrongScope = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { authorization: `Bearer ${calendarToken.secret}` },
      payload: { title: 'Should fail', simpleMode: true },
    });
    assert.equal(wrongScope.statusCode, 403);
    assert.equal(wrongScope.headers['www-authenticate'], BEARER_INSUFFICIENT_SCOPE_HEADER);

    // Denied calls must not stamp lastUsedAt.
    const [fullRow] = db.select().from(apiTokens).where(eq(apiTokens.id, fullToken.token.id)).all();
    const [calRow] = db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.id, calendarToken.token.id))
      .all();
    assert.equal(fullRow?.lastUsedAt, null);
    assert.equal(calRow?.lastUsedAt, null);
  } finally {
    await app.close();
    if (previousSecret === undefined) {
      delete process.env['BETTER_AUTH_SECRET'];
    } else {
      process.env['BETTER_AUTH_SECRET'] = previousSecret;
    }
  }
});
