import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';

test('unverified account cleanup', async () => {
  const dbFile = join(tmpdir(), `yotara-cleanup-test-${randomUUID()}.db`);
  process.env['DATABASE_URL'] = dbFile;
  const previousEnv = process.env['NODE_ENV'];
  const previousFlag = process.env['REQUIRE_EMAIL_VERIFICATION'];
  process.env['NODE_ENV'] = 'test';
  delete process.env['REQUIRE_EMAIL_VERIFICATION'];

  try {
    const { db, sqlite } = await import('../db/client.js');
    const { users } = await import('../db/schema.js');

    // Seed users through Drizzle so createdAt is written in the same Unix
    // SECONDS format production uses. Raw millisecond inserts hid SEC-1.
    const now = Date.now();
    const insertUser = (values: {
      id: string;
      name: string;
      email: string;
      emailVerified: boolean;
      passwordSetupRequired: boolean;
      createdAt: number;
    }) =>
      db.insert(users).values({
        ...values,
        createdAt: new Date(values.createdAt),
        updatedAt: new Date(now),
      });

    await insertUser({
      id: `verified-${randomUUID()}`,
      name: 'Verified',
      email: `v-${randomUUID()}@test.com`,
      emailVerified: true,
      passwordSetupRequired: false,
      createdAt: now - 48 * 3600_000,
    });
    // Legacy unverified user: passwordSetupRequired = 0 → must survive cleanup.
    await insertUser({
      id: `legacy-unverified-${randomUUID()}`,
      name: 'Legacy Unverified',
      email: `l-${randomUUID()}@test.com`,
      emailVerified: false,
      passwordSetupRequired: false,
      createdAt: now - 48 * 3600_000,
    });
    // Email-first pending: passwordSetupRequired = 1, old → must be deleted.
    const staleId = `stale-${randomUUID()}`;
    const staleEmail = `stale-${randomUUID()}@test.com`;
    await insertUser({
      id: staleId,
      name: 'Stale',
      email: staleEmail,
      emailVerified: false,
      passwordSetupRequired: true,
      createdAt: now - 48 * 3600_000,
    });
    // Orphan-prone related rows (NO ACTION FKs).
    sqlite
      .prepare(
        `INSERT INTO session (id, userId, token, expiresAt, createdAt, updatedAt)
                VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(`sess-${randomUUID()}`, staleId, 'tok', now + 3600_000, now, now);
    sqlite
      .prepare(
        `INSERT INTO account (id, userId, accountId, providerId, createdAt, updatedAt)
                VALUES (?, ?, ?, 'credential', ?, ?)`,
      )
      .run(`acct-${randomUUID()}`, staleId, staleId, now, now);
    sqlite
      .prepare(
        `INSERT INTO projects (id, owner_id, name, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        `proj-${randomUUID()}`,
        staleId,
        'P',
        new Date(now).toISOString(),
        new Date(now).toISOString(),
      );
    // New email-first pending: passwordSetupRequired = 1, recent → must survive.
    await insertUser({
      id: `new-pending-${randomUUID()}`,
      name: 'New Pending',
      email: `n-${randomUUID()}@test.com`,
      emailVerified: false,
      passwordSetupRequired: true,
      createdAt: now - 1 * 3600_000,
    });

    // Default (no flag): verification not required → cleanup is a no-op.
    const { cleanupUnverifiedAccounts } = await import('./email-cleanup.js');
    assert.equal(cleanupUnverifiedAccounts(), 0);
    const countUnverified = () =>
      (
        sqlite.prepare(`SELECT COUNT(*) AS c FROM user WHERE emailVerified = 0`).get() as {
          c: number;
        }
      ).c;
    const countVerified = () =>
      (
        sqlite.prepare(`SELECT COUNT(*) AS c FROM user WHERE emailVerified = 1`).get() as {
          c: number;
        }
      ).c;
    assert.equal(countUnverified(), 3, 'no users deleted when verification not required');

    // With the override flag: only the email-first pending account older than 24h is deleted.
    // Legacy unverified (passwordSetupRequired = 0) and recent pending survive.
    process.env['REQUIRE_EMAIL_VERIFICATION'] = 'true';
    const deleted = cleanupUnverifiedAccounts();
    assert.equal(deleted, 1, 'only the old email-first pending account is deleted');
    assert.equal(countUnverified(), 2, 'legacy and recent pending accounts survive');
    assert.equal(countVerified(), 1, 'verified account survives');

    // Related rows (NO ACTION FKs) must be cleaned up, not orphaned.
    const count = (table: string, where: string) =>
      (
        sqlite.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`).get() as {
          c: number;
        }
      ).c;
    assert.equal(count('session', `userId = '${staleId}'`), 0, 'sessions removed');
    assert.equal(count('account', `userId = '${staleId}'`), 0, 'accounts removed');
    assert.equal(count('projects', `owner_id = '${staleId}'`), 0, 'projects removed');
    assert.equal(count('verification', `identifier = '${staleEmail}'`), 0, 'verifications removed');
    assert.equal(count('user', `id = '${staleId}'`), 0, 'user removed');

    // Job lifecycle: start runs once on boot, then on an interval; stop clears it.
    const { startUnverifiedCleanupJob, stopUnverifiedCleanupJob } =
      await import('./email-cleanup.js');
    startUnverifiedCleanupJob(10_000); // long interval; boot run happens synchronously
    startUnverifiedCleanupJob(10_000); // idempotent — no second timer
    stopUnverifiedCleanupJob();
  } finally {
    delete process.env['DATABASE_URL'];
    if (previousEnv === undefined) {
      delete process.env['NODE_ENV'];
    } else {
      process.env['NODE_ENV'] = previousEnv;
    }
    if (previousFlag === undefined) {
      delete process.env['REQUIRE_EMAIL_VERIFICATION'];
    } else {
      process.env['REQUIRE_EMAIL_VERIFICATION'] = previousFlag;
    }
    rmSync(dbFile, { force: true });
  }
});
