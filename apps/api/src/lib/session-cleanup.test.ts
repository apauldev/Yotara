import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';

import { cleanupTestDb } from '../db/test-db.js';
import { db, sqlite } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import {
  pruneExpiredSessions,
  startSessionCleanupJob,
  stopSessionCleanupJob,
} from './session-cleanup.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

test('session table includes idx_session_expires_at and idx_session_created_at indexes', () => {
  for (const name of ['idx_session_expires_at', 'idx_session_created_at']) {
    const row = sqlite
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?`)
      .get(name) as { name: string } | undefined;

    assert.equal(row?.name, name);
  }
});

test('pruneExpiredSessions removes expired and capped sessions while keeping valid ones', async () => {
  const previousCap = process.env['SESSION_ABSOLUTE_MAX_DAYS'];
  process.env['SESSION_ABSOLUTE_MAX_DAYS'] = '30';

  try {
    // Idempotent on empty table
    assert.equal(pruneExpiredSessions(), 0);

    const now = new Date();
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      name: 'Cleanup User',
      email: `cleanup-${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });

    const expiredId = randomUUID();
    const cappedId = randomUUID();
    const validId = randomUUID();

    await db.insert(sessions).values([
      {
        id: expiredId,
        userId,
        token: `tok-${expiredId}`,
        expiresAt: new Date(now.getTime() - 60_000),
        createdAt: new Date(now.getTime() - 2 * MS_PER_DAY),
        updatedAt: now,
      },
      {
        id: cappedId,
        userId,
        token: `tok-${cappedId}`,
        expiresAt: new Date(now.getTime() + 5 * MS_PER_DAY),
        createdAt: new Date(now.getTime() - 31 * MS_PER_DAY),
        updatedAt: now,
      },
      {
        id: validId,
        userId,
        token: `tok-${validId}`,
        expiresAt: new Date(now.getTime() + 5 * MS_PER_DAY),
        createdAt: new Date(now.getTime() - 5 * MS_PER_DAY),
        updatedAt: now,
      },
    ]);

    const removed = pruneExpiredSessions(now);
    assert.equal(removed, 2);

    const remaining = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    assert.deepEqual(
      remaining.map((row) => row.id),
      [validId],
    );

    // Subsequent run is idempotent
    assert.equal(pruneExpiredSessions(now), 0);

    // Job lifecycle: runs synchronously on boot, repeated start is a no-op, stop clears timer
    const bootExpiredId = randomUUID();
    await db.insert(sessions).values({
      id: bootExpiredId,
      userId,
      token: `tok-${bootExpiredId}`,
      expiresAt: new Date(now.getTime() - 60_000),
      createdAt: new Date(now.getTime() - MS_PER_DAY),
      updatedAt: now,
    });

    startSessionCleanupJob(60_000);
    startSessionCleanupJob(60_000);
    stopSessionCleanupJob();

    const remainingAfterBoot = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    assert.deepEqual(
      remainingAfterBoot.map((row) => row.id),
      [validId],
    );
  } finally {
    stopSessionCleanupJob();
    if (previousCap === undefined) {
      delete process.env['SESSION_ABSOLUTE_MAX_DAYS'];
    } else {
      process.env['SESSION_ABSOLUTE_MAX_DAYS'] = previousCap;
    }
  }
});

test.after(() => {
  cleanupTestDb();
});
