import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword } from 'better-auth/crypto';

import '../db/test-db.js';
import { db, sqlite } from '../db/client.js';
import { accounts, users } from '../db/schema.js';
import {
  DEFAULT_LOCAL_ACCOUNT_DOMAIN,
  assertLocalAccountsConfigured,
  localAccountDomain,
  localAccountsEnabled,
  normalizeUsername,
  toLocalEmail,
  validateLocalAccountDomain,
} from './local-accounts.js';

type BootResult = {
  code: number | null;
  stderr: string;
  timedOut: boolean;
};

function spawnTsx(execArgv: string[], env: NodeJS.ProcessEnv) {
  return spawn('pnpm', ['exec', 'tsx', ...execArgv], {
    cwd: join(import.meta.dirname, '..', '..'),
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
    shell: process.platform === 'win32',
  });
}

function bootProcess(
  execArgv: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = 15_000,
): Promise<BootResult> {
  return new Promise((resolve) => {
    const child = spawnTsx(execArgv, env);
    let stderr = '';
    let timedOut = false;
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr, timedOut });
    });
  });
}

function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  const restore = () => {
    for (const [key, val] of Object.entries(prev)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  };
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res.finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

test('localAccountsEnabled and localAccountDomain read and validate env', () => {
  withEnv({ LOCAL_ACCOUNTS: undefined, LOCAL_ACCOUNT_DOMAIN: undefined }, () => {
    assert.equal(localAccountsEnabled(), false);
    assert.equal(localAccountDomain(), DEFAULT_LOCAL_ACCOUNT_DOMAIN);
    assert.doesNotThrow(() => assertLocalAccountsConfigured());
  });

  withEnv({ LOCAL_ACCOUNTS: 'true', LOCAL_ACCOUNT_DOMAIN: '  Team.Internal.Org  ' }, () => {
    assert.equal(localAccountsEnabled(), true);
    assert.equal(localAccountDomain(), 'team.internal.org');
    assert.doesNotThrow(() => assertLocalAccountsConfigured());
  });

  assert.throws(() => validateLocalAccountDomain('localhost'), /Invalid LOCAL_ACCOUNT_DOMAIN/);
  assert.throws(
    () => validateLocalAccountDomain('bad domain.local'),
    /Invalid LOCAL_ACCOUNT_DOMAIN/,
  );
  assert.throws(() => validateLocalAccountDomain('yotara.1'), /Invalid LOCAL_ACCOUNT_DOMAIN/);
});

test('normalizeUsername and toLocalEmail normalize usernames and pass through emails', () => {
  assert.equal(normalizeUsername('  Alice_01-dev.2 '), 'alice_01-dev.2');
  assert.throws(() => normalizeUsername('   '), /Username is required/);
  assert.throws(() => normalizeUsername('alice@yotara.local'), /must not contain "@"/);
  assert.throws(() => normalizeUsername('alice!'), /Username must be 1-32 characters/);
  assert.throws(() => normalizeUsername('a'.repeat(33)), /Username must be 1-32 characters/);
  assert.throws(() => normalizeUsername('.alice'), /consecutive dots/);
  assert.throws(() => normalizeUsername('alice..bob'), /consecutive dots/);

  assert.equal(toLocalEmail('  Admin ', 'yotara.local'), 'admin@yotara.local');
  assert.equal(toLocalEmail('  Alice@Example.COM ', 'yotara.local'), 'alice@example.com');
  assert.throws(() => toLocalEmail('   ', 'yotara.local'), /Username or email is required/);
  assert.throws(() => toLocalEmail('bad@notadomain', 'yotara.local'), /Enter a valid email/);
});

test('emailVerificationRequired returns false in local accounts mode even in production', async () => {
  await withEnv(
    {
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
      APP_BASE_URL: 'http://localhost:3000',
    },
    async () => {
      const { emailVerificationRequired } = await import('./auth.js');
      await withEnv(
        {
          NODE_ENV: 'production',
          DEV_MODE: 'false',
          LOCAL_ACCOUNTS: 'true',
          REQUIRE_EMAIL_VERIFICATION: 'true',
        },
        () => {
          assert.equal(emailVerificationRequired(), false);
        },
      );
    },
  );
});

test('email.ts sendEmail throws in local mode even when RESEND_API_KEY or DEV_MODE is set', async () => {
  await withEnv(
    {
      NODE_ENV: 'production',
      DEV_MODE: 'true',
      ALLOW_DEV_MODE_IN_PRODUCTION: 'true',
      RESEND_API_KEY: 're_dummy_should_never_send',
      LOCAL_ACCOUNTS: 'true',
    },
    async () => {
      const { getResend, sendVerificationEmail } = await import('./email.js');
      assert.equal(getResend(), null);
      await assert.rejects(
        () =>
          sendVerificationEmail(
            { email: 'admin@yotara.local', name: 'Admin' },
            'http://localhost/v',
          ),
        /Email delivery is disabled in local accounts mode/,
      );
    },
  );
});

test('auth-bridge blocks signup, reset, and verify in local mode while sign-in works', async () => {
  await withEnv(
    {
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-secret-with-enough-entropy-1234567890',
      APP_BASE_URL: 'http://localhost:3000',
      LOCAL_ACCOUNTS: 'true',
      LOCAL_ACCOUNT_DOMAIN: 'yotara.local',
    },
    async () => {
      const { buildApp } = await import('../server.js');
      const app = await buildApp();
      const username = `localuser-${randomUUID().slice(0, 8)}`;
      const email = `${username}@yotara.local`;
      const externalEmail = `ext-${randomUUID().slice(0, 8)}@example.com`;
      const password = 'LocalUser123!';
      const userId = randomUUID();
      const externalUserId = randomUUID();

      const now = new Date();
      const hashed = await hashPassword(password);
      db.insert(users)
        .values([
          {
            id: userId,
            name: 'Local User',
            email,
            emailVerified: true,
            passwordSetupRequired: false,
            onboardingCompleted: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: externalUserId,
            name: 'External User',
            email: externalEmail,
            emailVerified: true,
            passwordSetupRequired: false,
            onboardingCompleted: true,
            createdAt: now,
            updatedAt: now,
          },
        ])
        .run();
      db.insert(accounts)
        .values([
          {
            id: randomUUID(),
            userId,
            accountId: userId,
            providerId: 'credential',
            password: hashed,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: randomUUID(),
            userId: externalUserId,
            accountId: externalUserId,
            providerId: 'credential',
            password: hashed,
            createdAt: now,
            updatedAt: now,
          },
        ])
        .run();

      try {
        const configRes = await app.inject({ method: 'GET', url: '/config' });
        assert.equal(configRes.statusCode, 200);
        assert.deepEqual(configRes.json(), {
          requireEmailVerification: false,
          devMode: false,
          accountMode: 'local',
          localAccountDomain: 'yotara.local',
          signupsDisabled: true,
          passwordResetAvailable: false,
          mcpAvailable: true,
        });

        sqlite.prepare('DELETE FROM email_sends').run();

        const blockedRequests: Array<[string, Record<string, string>]> = [
          ['/auth/sign-up/email', { email, password, name: 'Blocked' }],
          ['/auth/request-password-reset', { email }],
          ['/auth/reset-password', { newPassword: 'RotatedPassword1!', token: 'pre-switch-token' }],
          ['/auth/send-verification-email', { email }],
          ['/auth/verify-email', { token: 'pre-switch-token' }],
        ];
        for (const [path, payload] of blockedRequests) {
          const blockedRes = await app.inject({
            method: 'POST',
            url: path,
            headers: { origin: 'http://localhost:4200' },
            payload,
          });
          assert.equal(blockedRes.statusCode, 403, `POST ${path} should return 403`);
        }

        for (const path of [
          '/auth/reset-password/pre-switch-token',
          '/auth/verify-email?token=pre-switch-token',
        ]) {
          const blockedGet = await app.inject({ method: 'GET', url: path });
          assert.equal(blockedGet.statusCode, 403, `GET ${path} should return 403`);
        }

        const sendRows = sqlite.prepare('SELECT COUNT(*) AS cnt FROM email_sends').get();
        assert.deepEqual(
          sendRows,
          { cnt: 0 },
          'blocked requests must not consume email rate-limit quota',
        );

        // Bare username sign-in works via auth-bridge normalization (including mixed case/whitespace)
        const loginRes = await app.inject({
          method: 'POST',
          url: '/auth/sign-in/email',
          headers: { origin: 'http://localhost:4200' },
          payload: { email: `  ${username.toUpperCase()}  `, password },
        });
        assert.equal(loginRes.statusCode, 200);

        // Full email passthrough also works in local mode for pre-existing accounts
        const extLoginRes = await app.inject({
          method: 'POST',
          url: '/auth/sign-in/email',
          headers: { origin: 'http://localhost:4200' },
          payload: { email: `  ${externalEmail.toUpperCase()}  `, password },
        });
        assert.equal(extLoginRes.statusCode, 200);

        // Wrong password returns local-mode message
        const badLoginRes = await app.inject({
          method: 'POST',
          url: '/auth/sign-in/email',
          headers: { origin: 'http://localhost:4200' },
          payload: { email: username, password: 'WrongPassword1!' },
        });
        assert.equal(badLoginRes.statusCode, 401);
        assert.equal(badLoginRes.json().message, 'Invalid username or password.');

        // Invalid username syntax falls back cleanly to Better Auth validation (400, never 500)
        const invalidUserLoginRes = await app.inject({
          method: 'POST',
          url: '/auth/sign-in/email',
          headers: { origin: 'http://localhost:4200' },
          payload: { email: 'bad user!', password: 'WrongPassword1!' },
        });
        assert.equal(invalidUserLoginRes.statusCode, 400);
      } finally {
        for (const id of [userId, externalUserId]) {
          sqlite.prepare('DELETE FROM session WHERE userId = ?').run(id);
          sqlite.prepare('DELETE FROM account WHERE userId = ?').run(id);
          sqlite.prepare('DELETE FROM user WHERE id = ?').run(id);
        }
        sqlite
          .prepare('DELETE FROM login_attempts WHERE email IN (?, ?)')
          .run(email, externalEmail);
        await app.close();
      }
    },
  );
});

test('production boot succeeds in local mode without RESEND_API_KEY and fails in normal mode or with invalid domain', async () => {
  const dbFile = join(tmpdir(), `yotara-local-boot-${randomUUID()}.db`);
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    DEV_MODE: 'false',
    DATABASE_URL: dbFile,
    APP_BASE_URL: 'http://localhost:3000',
    TRUSTED_ORIGINS: 'http://localhost:3000',
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  };
  delete baseEnv['RESEND_API_KEY'];

  try {
    // 1. Normal production without RESEND_API_KEY still fails closed
    const normalBoot = await bootProcess(['src/server.ts'], {
      ...baseEnv,
      LOCAL_ACCOUNTS: 'false',
    });
    assert.notEqual(normalBoot.code, 0);
    assert.match(normalBoot.stderr, /RESEND_API_KEY must be set/);

    // 2. Local mode with invalid LOCAL_ACCOUNT_DOMAIN fails fast
    const badDomainBoot = await bootProcess(['src/server.ts'], {
      ...baseEnv,
      LOCAL_ACCOUNTS: 'true',
      LOCAL_ACCOUNT_DOMAIN: 'localhost',
    });
    assert.notEqual(badDomainBoot.code, 0);
    assert.match(badDomainBoot.stderr, /Invalid LOCAL_ACCOUNT_DOMAIN/);

    // 3. Local mode without RESEND_API_KEY boots cleanly, serves /config, blocks email routes,
    //    and enforces Better Auth create-hook + omitted-callback defense-in-depth.
    const localBoot = await bootProcess(
      [
        '-e',
        `import('./src/server.ts').then(async ({ buildApp }) => {
          const app = await buildApp();
          try {
            const cfgRes = await app.inject({ method: 'GET', url: '/config' });
            if (cfgRes.statusCode !== 200) process.exit(10);
            const cfg = cfgRes.json();
            if (cfg.accountMode !== 'local' || cfg.requireEmailVerification !== false || !cfg.signupsDisabled || cfg.passwordResetAvailable) {
              process.exit(11);
            }
            const signupRes = await app.inject({
              method: 'POST',
              url: '/auth/sign-up/email',
              headers: { origin: 'http://localhost:3000' },
              payload: { email: 'hacker@yotara.local', password: 'Password123!', name: 'Hacker' },
            });
            if (signupRes.statusCode !== 403) process.exit(12);
          } finally {
            await app.close();
          }
        }).then(async () => {
          const { auth } = await import('./src/lib/auth.ts');
          let blocked = false;
          try {
            await auth.api.signUpEmail({ body: { email: 'x@yotara.local', password: 'Password123!', name: 'X' } });
          } catch {
            blocked = true;
          }
          if (!blocked) process.exit(2);
          if (auth.options.emailAndPassword?.sendResetPassword) process.exit(3);
          if (auth.options.emailVerification?.sendVerificationEmail) process.exit(4);
        });`,
      ],
      {
        ...baseEnv,
        LOCAL_ACCOUNTS: 'true',
      },
    );
    assert.equal(localBoot.code, 0, `local production boot failed: ${localBoot.stderr}`);
  } finally {
    rmSync(dbFile, { force: true });
    rmSync(`${dbFile}-wal`, { force: true });
    rmSync(`${dbFile}-shm`, { force: true });
  }
});
