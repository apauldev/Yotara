import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { API_TOKEN_SCOPES } from '@yotara/shared';
import { buildApp } from '../server.js';
import { db } from '../db/client.js';
import { apiTokens, sessions, users } from '../db/schema.js';
import { SESSION_FRESH_AGE_MS } from '../lib/session-policy.js';
import {
  BEARER_INSUFFICIENT_SCOPE_HEADER,
  BEARER_UNAUTHORIZED_HEADER,
} from '../plugins/auth-required.js';
import { createApiTokenForOwner, verifyApiToken } from '../services/api-token-service.js';
import { deleteAccountForUser, setPasswordForUser } from '../services/user-service.js';

const TEST_PASSWORD = 'Password123!';

async function createAuthedApp() {
  const previousSecret = process.env['BETTER_AUTH_SECRET'];
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  const app = await buildApp();
  return {
    app,
    async cleanup() {
      await app.close();
      if (previousSecret === undefined) {
        delete process.env['BETTER_AUTH_SECRET'];
      } else {
        process.env['BETTER_AUTH_SECRET'] = previousSecret;
      }
    },
  };
}

async function signUpAndGetCookie(email: string) {
  const { auth } = await import('../lib/auth.js');
  const response = await auth.api.signUpEmail({
    body: { email, password: TEST_PASSWORD, name: email.split('@')[0] },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  const data = (await response.json()) as { user: { id: string } };
  return { cookie, userId: data.user.id };
}

test('PAT CRUD enforces session-only, fresh session, no secret leaks, and cross-user 404', async () => {
  const ctx = await createAuthedApp();
  try {
    const owner = await signUpAndGetCookie(`pat-owner-${randomUUID()}@example.com`);
    const other = await signUpAndGetCookie(`pat-other-${randomUUID()}@example.com`);

    const createdRes = await ctx.app.inject({
      method: 'POST',
      url: '/me/tokens',
      headers: { cookie: owner.cookie },
      payload: { name: 'Laptop MCP', scopes: [...API_TOKEN_SCOPES] },
    });
    assert.equal(createdRes.statusCode, 201);
    const created = createdRes.json() as {
      token: { id: string; expiresAt: string | null };
      secret: string;
    };
    assert.ok(created.secret.startsWith('yt_pat_'));
    assert.ok(created.token.expiresAt);

    // Listing never returns secret or tokenHash.
    const listRes = await ctx.app.inject({
      method: 'GET',
      url: '/me/tokens',
      headers: { cookie: owner.cookie },
    });
    assert.equal(listRes.statusCode, 200);
    const listed = listRes.json() as Array<Record<string, unknown>>;
    assert.equal(listed.length, 1);
    assert.equal('tokenHash' in listed[0]!, false);
    assert.equal('secret' in listed[0]!, false);

    // PATs receive 403 (not 401 from unset sessionCreatedAt) on session-only and fresh-session routes.
    for (const req of [
      { method: 'GET' as const, url: '/me/tokens' },
      {
        method: 'POST' as const,
        url: '/me/tokens',
        payload: { name: 'X', scopes: ['tasks:read'] },
      },
      { method: 'DELETE' as const, url: `/me/tokens/${created.token.id}` },
      { method: 'DELETE' as const, url: '/me', payload: { password: TEST_PASSWORD } },
    ]) {
      const res = await ctx.app.inject({
        ...req,
        headers: { authorization: `Bearer ${created.secret}` },
      });
      assert.equal(res.statusCode, 403, `${req.method} ${req.url} must reject PAT with 403`);
    }

    // Invalid Bearer fails closed with 401 even alongside a valid session cookie.
    const badBearer = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: {
        cookie: owner.cookie,
        authorization: 'Bearer yt_pat_invalid_token_value',
      },
    });
    assert.equal(badBearer.statusCode, 401);
    assert.equal(badBearer.headers['www-authenticate'], BEARER_UNAUTHORIZED_HEADER);

    // Cross-user revoke is 404.
    const crossRevoke = await ctx.app.inject({
      method: 'DELETE',
      url: `/me/tokens/${created.token.id}`,
      headers: { cookie: other.cookie },
    });
    assert.equal(crossRevoke.statusCode, 404);

    // Stale session gets 403 on token creation and revocation.
    db.update(sessions)
      .set({ createdAt: new Date(Date.now() - SESSION_FRESH_AGE_MS - 60_000) })
      .where(eq(sessions.userId, owner.userId))
      .run();

    const staleCreate = await ctx.app.inject({
      method: 'POST',
      url: '/me/tokens',
      headers: { cookie: owner.cookie },
      payload: { name: 'Stale', scopes: ['tasks:read'] },
    });
    assert.equal(staleCreate.statusCode, 403);

    const staleDelete = await ctx.app.inject({
      method: 'DELETE',
      url: `/me/tokens/${created.token.id}`,
      headers: { cookie: owner.cookie },
    });
    assert.equal(staleDelete.statusCode, 403);

    // Fresh session revokes and token immediately returns 401.
    db.update(sessions)
      .set({ createdAt: new Date() })
      .where(eq(sessions.userId, owner.userId))
      .run();

    const revokeRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/me/tokens/${created.token.id}`,
      headers: { cookie: owner.cookie },
    });
    assert.equal(revokeRes.statusCode, 200);

    const afterRevoke = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { authorization: `Bearer ${created.secret}` },
    });
    assert.equal(afterRevoke.statusCode, 401);
    assert.equal(afterRevoke.headers['www-authenticate'], BEARER_UNAUTHORIZED_HEADER);
  } finally {
    await ctx.cleanup();
  }
});

test('PAT enforces route matrix, export rejection, pageSize cap, dual scopes, timezone, and owned labels', async () => {
  const ctx = await createAuthedApp();
  try {
    const owner = await signUpAndGetCookie(`pat-scope-${randomUUID()}@example.com`);
    const other = await signUpAndGetCookie(`pat-other-lbl-${randomUUID()}@example.com`);

    const allScopes = createApiTokenForOwner(owner.userId, {
      name: 'Full',
      scopes: [...API_TOKEN_SCOPES],
    });
    const projectsOnly = createApiTokenForOwner(owner.userId, {
      name: 'Projects only',
      scopes: ['projects:read'],
    });
    const tasksOnly = createApiTokenForOwner(owner.userId, {
      name: 'Tasks only',
      scopes: ['tasks:read', 'tasks:write'],
    });

    // Session-only endpoints reject even a full-scope PAT.
    const sessionOnlyCalls = [
      { method: 'GET' as const, url: '/me' },
      { method: 'GET' as const, url: '/me/counts' },
      { method: 'PATCH' as const, url: '/me', payload: { timezone: 'UTC' } },
      { method: 'GET' as const, url: '/notifications' },
      { method: 'GET' as const, url: '/notifications/unread-count' },
      { method: 'POST' as const, url: '/notifications/scan' },
      { method: 'GET' as const, url: '/notifications/next-due' },
      { method: 'PATCH' as const, url: '/notifications/read-all' },
      { method: 'DELETE' as const, url: '/notifications/read' },
      { method: 'POST' as const, url: '/tasks/retention/cleanup' },
      { method: 'DELETE' as const, url: '/tasks/completed' },
      { method: 'DELETE' as const, url: `/tasks/${randomUUID()}` },
      { method: 'DELETE' as const, url: `/projects/${randomUUID()}` },
      { method: 'DELETE' as const, url: `/sections/${randomUUID()}` },
      {
        method: 'POST' as const,
        url: `/labels/${randomUUID()}/merge`,
        payload: { targetId: randomUUID() },
      },
      { method: 'DELETE' as const, url: `/labels/${randomUUID()}` },
      { method: 'GET' as const, url: '/calendar/sources' },
    ];
    for (const call of sessionOnlyCalls) {
      const res = await ctx.app.inject({
        ...call,
        headers: { authorization: `Bearer ${allScopes.secret}` },
      });
      assert.equal(res.statusCode, 403, `${call.method} ${call.url} should be session-only`);
    }

    // Export rejected for tokens before 10,000 override.
    const exportRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?export=true',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(exportRes.statusCode, 403);

    // Token pageSize capped to 100.
    const pageRes = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?pageSize=500',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(pageRes.statusCode, 200);
    assert.equal(pageRes.json().meta.pageSize, 100);

    // GET /projects/:id/tasks requires BOTH projects:read and tasks:read.
    const projRes = await ctx.app.inject({
      method: 'POST',
      url: '/projects',
      headers: { authorization: `Bearer ${allScopes.secret}` },
      payload: { name: 'Scoped project' },
    });
    assert.equal(projRes.statusCode, 201);
    const projectId = projRes.json().id as string;

    for (const single of [projectsOnly, tasksOnly]) {
      const denied = await ctx.app.inject({
        method: 'GET',
        url: `/projects/${projectId}/tasks`,
        headers: { authorization: `Bearer ${single.secret}` },
      });
      assert.equal(denied.statusCode, 403);
      assert.equal(denied.headers['www-authenticate'], BEARER_INSUFFICIENT_SCOPE_HEADER);
    }
    const allowedProjTasks = await ctx.app.inject({
      method: 'GET',
      url: `/projects/${projectId}/tasks`,
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(allowedProjTasks.statusCode, 200);

    // Date-sensitive token calls fail closed with 400 when user.timezone and ?tz= are absent.
    const missingTasksTz = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?view=today',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(missingTasksTz.statusCode, 400);

    const missingCalTz = await ctx.app.inject({
      method: 'GET',
      url: '/calendar/events?from=2026-06-01&to=2026-06-02',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(missingCalTz.statusCode, 400);

    // Date/status/completion-touching token writes also fail closed when tz is absent,
    // while undated simple captures still succeed without a timezone.
    const undatedCreate = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { title: 'Undated capture', simpleMode: true },
    });
    assert.equal(undatedCreate.statusCode, 201);
    const undatedId = undatedCreate.json().id as string;

    const scheduledCreateNoTz = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { title: 'Scheduled no tz', dueDate: '2026-06-15' },
    });
    assert.equal(scheduledCreateNoTz.statusCode, 400);

    const patchCompleteNoTz = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${undatedId}`,
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { completed: true },
    });
    assert.equal(patchCompleteNoTz.statusCode, 400);

    const batchDateNoTz = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { taskIds: [undatedId], patch: { dueDate: '2026-06-15' } },
    });
    assert.equal(batchDateNoTz.statusCode, 400);

    // Setting user.timezone enables omitting ?tz=.
    db.update(users).set({ timezone: 'Asia/Kolkata' }).where(eq(users.id, owner.userId)).run();
    const okTasksTz = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?view=today',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(okTasksTz.statusCode, 200);

    const okCalTz = await ctx.app.inject({
      method: 'GET',
      url: '/calendar/events?from=2026-06-01&to=2026-06-02',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(okCalTz.statusCode, 200);

    const badTz = await ctx.app.inject({
      method: 'GET',
      url: '/tasks?view=today&tz=local',
      headers: { authorization: `Bearer ${allScopes.secret}` },
    });
    assert.equal(badTz.statusCode, 400);

    // assertOwnedLabelIds rejects unknown and foreign label IDs on token writes.
    const foreignLabelRes = await ctx.app.inject({
      method: 'POST',
      url: '/labels',
      headers: { cookie: other.cookie },
      payload: { name: 'Foreign' },
    });
    assert.equal(foreignLabelRes.statusCode, 201);
    const foreignLabelId = foreignLabelRes.json().id as string;

    const createWithForeign = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { title: 'Bad label', simpleMode: true, labels: [foreignLabelId] },
    });
    assert.equal(createWithForeign.statusCode, 400);

    const createdTaskRes = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { title: 'Good task', simpleMode: true },
    });
    assert.equal(createdTaskRes.statusCode, 201);
    const taskId = createdTaskRes.json().id as string;

    const patchWithForeign = await ctx.app.inject({
      method: 'PATCH',
      url: `/tasks/${taskId}`,
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { labels: [foreignLabelId] },
    });
    assert.equal(patchWithForeign.statusCode, 400);

    const batchWithForeign = await ctx.app.inject({
      method: 'PATCH',
      url: '/tasks',
      headers: { authorization: `Bearer ${tasksOnly.secret}` },
      payload: { taskIds: [taskId], patch: { labels: [foreignLabelId] } },
    });
    assert.equal(batchWithForeign.statusCode, 400);
  } finally {
    await ctx.cleanup();
  }
});

test('password change revokes PATs, setPasswordForUser revokes PATs, and deleteAccount removes rows', async () => {
  const ctx = await createAuthedApp();
  try {
    const user1 = await signUpAndGetCookie(`pat-chg-${randomUUID()}@example.com`);
    const pat1 = createApiTokenForOwner(user1.userId, {
      name: 'Before change',
      scopes: ['tasks:read'],
    });

    const changeRes = await ctx.app.inject({
      method: 'POST',
      url: '/auth/change-password',
      headers: { cookie: user1.cookie },
      payload: {
        currentPassword: TEST_PASSWORD,
        newPassword: 'NewPassword456!',
        revokeOtherSessions: false,
      },
    });
    assert.equal(changeRes.statusCode, 200);
    assert.equal(verifyApiToken(pat1.secret), null);

    // setPasswordForUser also revokes PATs.
    const user2 = await signUpAndGetCookie(`pat-setpw-${randomUUID()}@example.com`);
    db.update(users).set({ passwordSetupRequired: true }).where(eq(users.id, user2.userId)).run();
    const pat2 = createApiTokenForOwner(user2.userId, {
      name: 'Before set',
      scopes: ['tasks:read'],
    });
    const setOk = await setPasswordForUser(user2.userId, 'AnotherPass789!');
    assert.equal(setOk, true);
    assert.equal(verifyApiToken(pat2.secret), null);

    // deleteAccountForUser explicitly removes api_tokens rows.
    const delResult = await deleteAccountForUser(user2.userId, 'AnotherPass789!');
    assert.deepEqual(delResult, { ok: true });
    const leftover = db.select().from(apiTokens).where(eq(apiTokens.userId, user2.userId)).all();
    assert.equal(leftover.length, 0);
  } finally {
    await ctx.cleanup();
  }
});
