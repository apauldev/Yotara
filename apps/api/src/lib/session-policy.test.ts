import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';

import '../db/test-db.js';
import { db } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import {
  DEFAULT_SESSION_ABSOLUTE_MAX_DAYS,
  MAX_SESSION_ABSOLUTE_MAX_DAYS,
  MIN_SESSION_ABSOLUTE_MAX_DAYS,
  SESSION_FRESH_AGE_MS,
  absoluteSessionMaxDays,
  absoluteSessionMaxMs,
  isFreshSession,
  isSessionPastAbsoluteCap,
  revokeSessionIfPastCap,
} from './session-policy.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

test('absoluteSessionMaxDays defaults to 30 and clamps to 1–365', () => {
  assert.equal(absoluteSessionMaxDays(undefined), DEFAULT_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxDays(''), DEFAULT_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxDays('abc'), DEFAULT_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxDays('14.5'), DEFAULT_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxDays(' 14 '), 14);
  assert.equal(absoluteSessionMaxDays('0'), MIN_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxDays('-5'), MIN_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxDays('999'), MAX_SESSION_ABSOLUTE_MAX_DAYS);
  assert.equal(absoluteSessionMaxMs('2'), 2 * MS_PER_DAY);
});

test('isSessionPastAbsoluteCap checks elapsed age against the cap', () => {
  const now = 1_700_000_000_000;
  const maxMs = 30 * MS_PER_DAY;

  assert.equal(isSessionPastAbsoluteCap(new Date(now - maxMs), now, maxMs), false);
  assert.equal(isSessionPastAbsoluteCap(new Date(now - maxMs - 1), now, maxMs), true);
  assert.equal(isSessionPastAbsoluteCap('invalid-date', now, maxMs), true);
});

test('revokeSessionIfPastCap deletes capped sessions and keeps valid ones', async () => {
  const userId = randomUUID();
  const cappedSessionId = randomUUID();
  const validSessionId = randomUUID();
  const now = new Date();
  const future = new Date(now.getTime() + 7 * MS_PER_DAY);

  await db.insert(users).values({
    id: userId,
    name: 'Policy User',
    email: `policy-${userId}@example.com`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(sessions).values([
    {
      id: cappedSessionId,
      userId,
      token: `tok-${cappedSessionId}`,
      expiresAt: future,
      createdAt: new Date(now.getTime() - 31 * MS_PER_DAY),
      updatedAt: now,
    },
    {
      id: validSessionId,
      userId,
      token: `tok-${validSessionId}`,
      expiresAt: future,
      createdAt: new Date(now.getTime() - 5 * MS_PER_DAY),
      updatedAt: now,
    },
  ]);

  assert.equal(
    revokeSessionIfPastCap(
      { id: cappedSessionId, createdAt: new Date(now.getTime() - 31 * MS_PER_DAY) },
      now.getTime(),
    ),
    true,
  );
  assert.equal(
    revokeSessionIfPastCap(
      { id: validSessionId, createdAt: new Date(now.getTime() - 5 * MS_PER_DAY) },
      now.getTime(),
    ),
    false,
  );

  const remainingCapped = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.id, cappedSessionId));
  const remainingValid = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.id, validSessionId));

  assert.equal(remainingCapped.length, 0);
  assert.equal(remainingValid.length, 1);
});

test('isFreshSession checks elapsed age against the 24h freshness window', () => {
  const now = 1_700_000_000_000;

  assert.equal(isFreshSession(new Date(now - SESSION_FRESH_AGE_MS), now), true);
  assert.equal(isFreshSession(new Date(now - SESSION_FRESH_AGE_MS - 1), now), false);
  assert.equal(isFreshSession(Math.floor((now - 60_000) / 1000), now), true);
  assert.equal(
    isFreshSession(Math.floor((now - SESSION_FRESH_AGE_MS - 60_000) / 1000), now),
    false,
  );
  assert.equal(isFreshSession('invalid-date', now), false);
});
