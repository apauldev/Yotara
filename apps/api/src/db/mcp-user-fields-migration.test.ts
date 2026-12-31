import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { createDbClient } from './client.js';

test('legacy user table gains nullable timezone and default-false mcpEnabled idempotently', () => {
  const dbFile = join(tmpdir(), `yotara-mcp-user-migration-${randomUUID()}.db`);
  try {
    const legacy = new Database(dbFile);
    legacy.exec(`
      CREATE TABLE user (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        emailVerified INTEGER NOT NULL,
        image TEXT,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL
      );
      INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
      VALUES ('u-legacy', 'Legacy', 'legacy@example.com', 1, 1700000000, 1700000000);
    `);
    legacy.close();

    const first = createDbClient(dbFile);
    try {
      const row = first.sqlite
        .prepare('SELECT id, timezone, mcpEnabled FROM user WHERE id = ?')
        .get('u-legacy') as { id: string; timezone: string | null; mcpEnabled: number };
      assert.equal(row.id, 'u-legacy');
      assert.equal(row.timezone, null);
      assert.equal(row.mcpEnabled, 0);
    } finally {
      first.sqlite.close();
    }

    // Re-running bootstrap must be idempotent and preserve user values.
    const update = new Database(dbFile);
    update
      .prepare('UPDATE user SET timezone = ?, mcpEnabled = ? WHERE id = ?')
      .run('Asia/Kolkata', 1, 'u-legacy');
    update.close();

    const second = createDbClient(dbFile);
    try {
      const row = second.sqlite
        .prepare('SELECT timezone, mcpEnabled FROM user WHERE id = ?')
        .get('u-legacy') as { timezone: string | null; mcpEnabled: number };
      assert.equal(row.timezone, 'Asia/Kolkata');
      assert.equal(row.mcpEnabled, 1);
    } finally {
      second.sqlite.close();
    }
  } finally {
    rmSync(dbFile, { force: true });
    rmSync(`${dbFile}-wal`, { force: true });
    rmSync(`${dbFile}-shm`, { force: true });
  }
});
