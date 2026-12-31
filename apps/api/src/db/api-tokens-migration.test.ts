import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { createDbClient } from './client.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('upgrading a legacy DB creates api_tokens with expected indexes and ON DELETE CASCADE', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yotara-api-tokens-mig-'));
  const dbPath = join(dir, 'legacy.db');
  try {
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE user (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        emailVerified INTEGER NOT NULL,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL
      );
      INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
        VALUES ('u1', 'Legacy User', 'legacy@example.com', 1, 1700000000, 1700000000);
    `);
    legacy.close();

    const { sqlite } = createDbClient(dbPath);
    try {
      const indexes = sqlite.prepare(`PRAGMA index_list('api_tokens')`).all() as Array<{
        name: string;
        unique: number;
      }>;
      const hashIndex = indexes.find((idx) => idx.name === 'idx_api_tokens_token_hash');
      assert.ok(hashIndex);
      assert.equal(hashIndex.unique, 1);
      assert.ok(indexes.some((idx) => idx.name === 'idx_api_tokens_user_id'));
      assert.ok(indexes.some((idx) => idx.name === 'idx_api_tokens_expires_at'));

      sqlite
        .prepare(
          `INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, scopes, created_at, updated_at)
           VALUES ('t1', 'u1', 'CLI', 'yt_pat_123456789', 'hash1', '["tasks:read"]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        )
        .run();

      sqlite.prepare(`DELETE FROM user WHERE id = 'u1'`).run();
      const remaining = sqlite.prepare(`SELECT COUNT(*) AS count FROM api_tokens`).get() as {
        count: number;
      };
      assert.equal(remaining.count, 0);
    } finally {
      sqlite.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
