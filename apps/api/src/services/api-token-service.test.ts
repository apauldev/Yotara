import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { db, sqlite } from '../db/client.js';
import { apiTokens, users } from '../db/schema.js';
import { BadRequestError, ConflictError } from '../lib/app-error.js';
import { hashApiToken } from '../lib/api-token.js';
import {
  DEFAULT_API_TOKEN_EXPIRY_DAYS,
  LAST_USED_DEBOUNCE_MS,
  MAX_ACTIVE_API_TOKENS,
  createApiTokenForOwner,
  listApiTokensForOwner,
  revokeAllApiTokensForUser,
  revokeApiTokenForOwner,
  touchApiTokenLastUsed,
  verifyApiToken,
} from './api-token-service.js';

function createTestUser(email = `pat-svc-${randomUUID()}@example.com`): string {
  const id = randomUUID();
  const now = new Date();
  db.insert(users)
    .values({
      id,
      name: 'PAT User',
      email,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

test('createApiTokenForOwner hashes secret at rest and defaults undefined expiry to 90 days', () => {
  const userId = createTestUser();
  const nowMs = Date.parse('2026-06-01T12:00:00.000Z');
  const created = createApiTokenForOwner(
    userId,
    { name: '  CLI Agent  ', scopes: ['tasks:read', 'tasks:read', 'calendar:read'] },
    nowMs,
  );

  assert.equal(created.token.name, 'CLI Agent');
  assert.deepEqual(created.token.scopes, ['tasks:read', 'calendar:read']);
  assert.equal(
    created.token.expiresAt,
    new Date(nowMs + DEFAULT_API_TOKEN_EXPIRY_DAYS * 86_400_000).toISOString(),
  );
  assert.equal(created.token.tokenPrefix, created.secret.slice(0, 16));

  const [row] = db.select().from(apiTokens).where(eq(apiTokens.id, created.token.id)).all();
  assert.ok(row);
  assert.equal(row.tokenHash, hashApiToken(created.secret));
  assert.notEqual(row.tokenHash, created.secret);

  const listed = listApiTokensForOwner(userId);
  assert.equal(listed.length, 1);
  assert.equal('tokenHash' in (listed[0] as unknown as Record<string, unknown>), false);
  assert.equal('secret' in (listed[0] as unknown as Record<string, unknown>), false);
});

test('createApiTokenForOwner supports explicit null (never expires) and 30/365 day options', () => {
  const userId = createTestUser();
  const nowMs = Date.parse('2026-06-01T12:00:00.000Z');

  const never = createApiTokenForOwner(
    userId,
    { name: 'Never expires', scopes: ['tasks:read'], expiresInDays: null },
    nowMs,
  );
  assert.equal(never.token.expiresAt, null);

  const thirty = createApiTokenForOwner(
    userId,
    { name: '30 days', scopes: ['tasks:read'], expiresInDays: 30 },
    nowMs,
  );
  assert.equal(thirty.token.expiresAt, new Date(nowMs + 30 * 86_400_000).toISOString());

  const year = createApiTokenForOwner(
    userId,
    { name: '1 year', scopes: ['tasks:read'], expiresInDays: 365 },
    nowMs,
  );
  assert.equal(year.token.expiresAt, new Date(nowMs + 365 * 86_400_000).toISOString());

  assert.ok(verifyApiToken(never.secret, nowMs + 10 * 365 * 86_400_000));
});

test('createApiTokenForOwner validates name, scopes, expiry, and active cap', () => {
  const userId = createTestUser();
  const nowMs = Date.parse('2026-06-01T12:00:00.000Z');

  assert.throws(
    () => createApiTokenForOwner(userId, { name: '   ', scopes: ['tasks:read'] }, nowMs),
    BadRequestError,
  );
  assert.throws(
    () => createApiTokenForOwner(userId, { name: 'a'.repeat(81), scopes: ['tasks:read'] }, nowMs),
    BadRequestError,
  );
  assert.throws(
    () => createApiTokenForOwner(userId, { name: 'Empty', scopes: [] }, nowMs),
    BadRequestError,
  );
  assert.throws(
    () =>
      createApiTokenForOwner(
        userId,
        { name: 'Bad scope', scopes: ['tasks:delete' as never] },
        nowMs,
      ),
    BadRequestError,
  );
  assert.throws(
    () =>
      createApiTokenForOwner(
        userId,
        { name: 'Bad expiry', scopes: ['tasks:read'], expiresInDays: 7 as never },
        nowMs,
      ),
    BadRequestError,
  );

  for (let i = 0; i < MAX_ACTIVE_API_TOKENS; i++) {
    createApiTokenForOwner(userId, { name: `Token ${i}`, scopes: ['tasks:read'] }, nowMs);
  }
  assert.throws(
    () => createApiTokenForOwner(userId, { name: 'Overflow', scopes: ['tasks:read'] }, nowMs),
    ConflictError,
  );

  // An expired token frees a slot.
  const all = listApiTokensForOwner(userId);
  const firstId = all[0]!.id;
  db.update(apiTokens)
    .set({ expiresAt: new Date(nowMs - 1000).toISOString() })
    .where(eq(apiTokens.id, firstId))
    .run();

  const replacement = createApiTokenForOwner(
    userId,
    { name: 'Replacement', scopes: ['tasks:read'] },
    nowMs,
  );
  assert.ok(replacement.secret.startsWith('yt_pat_'));
});

test('verifyApiToken rejects malformed, revoked, expired, and corrupt-scope tokens', () => {
  const userId = createTestUser();
  const otherUserId = createTestUser();
  const nowMs = Date.parse('2026-06-01T12:00:00.000Z');
  const created = createApiTokenForOwner(
    userId,
    { name: 'Verify me', scopes: ['tasks:read', 'projects:read'], expiresInDays: 30 },
    nowMs,
  );

  assert.equal(verifyApiToken('not-a-token', nowMs), null);
  const verified = verifyApiToken(created.secret, nowMs);
  assert.ok(verified);
  assert.equal(verified.userId, userId);
  assert.deepEqual([...verified.scopes].sort(), ['projects:read', 'tasks:read']);

  // Expired at exact boundary.
  assert.equal(verifyApiToken(created.secret, nowMs + 30 * 86_400_000), null);

  // Cross-user revoke fails; owner revoke succeeds and is idempotent.
  assert.equal(revokeApiTokenForOwner(otherUserId, created.token.id, nowMs + 1000), false);
  assert.equal(revokeApiTokenForOwner(userId, created.token.id, nowMs + 1000), true);
  assert.equal(revokeApiTokenForOwner(userId, created.token.id, nowMs + 5000), true);
  assert.equal(verifyApiToken(created.secret, nowMs + 2000), null);

  const [revokedRow] = db.select().from(apiTokens).where(eq(apiTokens.id, created.token.id)).all();
  assert.equal(revokedRow?.revokedAt, new Date(nowMs + 1000).toISOString());

  // Corrupt scopes fail closed.
  const corrupt = createApiTokenForOwner(
    userId,
    { name: 'Corrupt', scopes: ['tasks:read'] },
    nowMs,
  );
  db.update(apiTokens).set({ scopes: '{not-json' }).where(eq(apiTokens.id, corrupt.token.id)).run();
  assert.equal(verifyApiToken(corrupt.secret, nowMs), null);

  const emptyScopes = createApiTokenForOwner(
    userId,
    { name: 'Unknown scope', scopes: ['tasks:read'] },
    nowMs,
  );
  db.update(apiTokens)
    .set({ scopes: JSON.stringify(['admin:all']) })
    .where(eq(apiTokens.id, emptyScopes.token.id))
    .run();
  assert.equal(verifyApiToken(emptyScopes.secret, nowMs), null);
});

test('revokeAllApiTokensForUser revokes only that user active tokens', () => {
  const userA = createTestUser();
  const userB = createTestUser();
  const nowMs = Date.parse('2026-06-01T12:00:00.000Z');
  const tokenA1 = createApiTokenForOwner(userA, { name: 'A1', scopes: ['tasks:read'] }, nowMs);
  const tokenA2 = createApiTokenForOwner(userA, { name: 'A2', scopes: ['labels:read'] }, nowMs);
  const tokenB1 = createApiTokenForOwner(userB, { name: 'B1', scopes: ['tasks:read'] }, nowMs);

  const count = revokeAllApiTokensForUser(userA, undefined, nowMs + 1000);
  assert.equal(count, 2);
  assert.equal(verifyApiToken(tokenA1.secret, nowMs + 2000), null);
  assert.equal(verifyApiToken(tokenA2.secret, nowMs + 2000), null);
  assert.ok(verifyApiToken(tokenB1.secret, nowMs + 2000));
});

test('touchApiTokenLastUsed debounces writes within 5 minutes', () => {
  const userId = createTestUser();
  const t0 = Date.parse('2026-06-01T12:00:00.000Z');
  const created = createApiTokenForOwner(userId, { name: 'Debounce', scopes: ['tasks:read'] }, t0);

  touchApiTokenLastUsed(created.token.id, t0);
  let [row] = db.select().from(apiTokens).where(eq(apiTokens.id, created.token.id)).all();
  assert.equal(row?.lastUsedAt, new Date(t0).toISOString());

  // Inside debounce window: unchanged.
  touchApiTokenLastUsed(created.token.id, t0 + LAST_USED_DEBOUNCE_MS - 1000);
  [row] = db.select().from(apiTokens).where(eq(apiTokens.id, created.token.id)).all();
  assert.equal(row?.lastUsedAt, new Date(t0).toISOString());

  // At/after debounce window: updated.
  const tLater = t0 + LAST_USED_DEBOUNCE_MS;
  touchApiTokenLastUsed(created.token.id, tLater);
  [row] = db.select().from(apiTokens).where(eq(apiTokens.id, created.token.id)).all();
  assert.equal(row?.lastUsedAt, new Date(tLater).toISOString());
});

test('verifyApiToken returns null if the owning user row no longer exists', () => {
  const userId = createTestUser();
  const created = createApiTokenForOwner(userId, { name: 'Orphan', scopes: ['tasks:read'] });
  sqlite.exec('PRAGMA foreign_keys = OFF');
  try {
    db.delete(users).where(eq(users.id, userId)).run();
  } finally {
    sqlite.exec('PRAGMA foreign_keys = ON');
  }
  assert.equal(verifyApiToken(created.secret), null);
});
