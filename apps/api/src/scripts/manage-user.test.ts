import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { verifyPassword } from 'better-auth/crypto';

import '../db/test-db.js';
import { db, sqlite } from '../db/client.js';
import { accounts, sessions, users, verifications } from '../db/schema.js';
import { recordFailedAttempt } from '../lib/login-lockout.js';
import {
  createLocalUser,
  formatUsage,
  listLocalUsers,
  parseManageUserArgs,
  readPassword,
  readPasswordFromStream,
  resetLocalUserPassword,
  runManageUserCli,
  validateCliPassword,
} from './manage-user.js';

const VALID_PW = 'LocalAdmin123!';
const NEXT_PW = 'RotatedAdmin456!';

test('parseManageUserArgs parses commands and rejects insecure or malformed flags', () => {
  assert.match(formatUsage(), /manage-user create/);

  assert.deepEqual(parseManageUserArgs([]), { command: 'help' });
  assert.deepEqual(parseManageUserArgs(['--help']), { command: 'help' });
  assert.deepEqual(parseManageUserArgs(['list']), { command: 'list' });
  assert.deepEqual(
    parseManageUserArgs([
      'create',
      '--username',
      'admin',
      '--name',
      'Admin User',
      '--password-stdin',
    ]),
    {
      command: 'create',
      username: 'admin',
      name: 'Admin User',
      passwordStdin: true,
    },
  );
  assert.deepEqual(parseManageUserArgs(['reset-password', '-u', 'admin']), {
    command: 'reset-password',
    username: 'admin',
    passwordStdin: false,
  });

  assert.throws(
    () => parseManageUserArgs(['create', '--username', 'admin', '--password', 'secret']),
    /Passing passwords on the command line is not supported/,
  );
  assert.throws(
    () => parseManageUserArgs(['create', '--username', 'admin', '--password=secret']),
    /Passing passwords on the command line is not supported/,
  );
  assert.throws(() => parseManageUserArgs(['create']), /Missing required --username/);
  assert.throws(() => parseManageUserArgs(['reset-password']), /Missing required --username/);
  assert.throws(() => parseManageUserArgs(['list', 'extra']), /Unexpected arguments/);
  assert.throws(() => parseManageUserArgs(['unknown']), /Unknown command/);
});

test('validateCliPassword enforces password policy', () => {
  assert.throws(() => validateCliPassword('Ab1!'), /at least 8 characters/);
  assert.throws(() => validateCliPassword('A'.repeat(129)), /at most 128 characters/);
  assert.throws(() => validateCliPassword('lowercase1!'), /uppercase letter/);
  assert.doesNotThrow(() => validateCliPassword(VALID_PW));
});

test('createLocalUser, listLocalUsers, and resetLocalUserPassword manage DB state cleanly', async () => {
  const username = `cli_${randomUUID().slice(0, 8)}`;
  const externalEmail = `ext_${randomUUID().slice(0, 8)}@example.com`;
  let createdId = '';
  let externalId = '';

  try {
    const created = await createLocalUser(
      { username, name: 'CLI Admin', password: VALID_PW },
      'yotara.local',
    );
    createdId = created.id;
    assert.equal(created.email, `${username}@yotara.local`);
    assert.equal(created.name, 'CLI Admin');

    const [userRow] = db.select().from(users).where(eq(users.id, created.id)).all();
    assert.equal(userRow?.emailVerified, true);
    assert.equal(userRow?.passwordSetupRequired, false);
    assert.equal(userRow?.onboardingCompleted, false);

    const [acctRow] = db.select().from(accounts).where(eq(accounts.userId, created.id)).all();
    assert.equal(acctRow?.providerId, 'credential');
    assert.equal(acctRow?.accountId, created.id);
    assert.ok(acctRow?.password);
    assert.equal(await verifyPassword({ hash: acctRow.password, password: VALID_PW }), true);

    // Duplicate user is rejected
    await assert.rejects(
      () => createLocalUser({ username, password: VALID_PW }, 'yotara.local'),
      /already exists/,
    );

    // Full email without --name defaults display name to local part
    const ext = await createLocalUser(
      { username: externalEmail, password: VALID_PW },
      'yotara.local',
    );
    externalId = ext.id;
    assert.equal(ext.email, externalEmail);
    assert.equal(ext.name, externalEmail.split('@')[0]);

    // listLocalUsers strips matching local domain and preserves external domains
    const listed = listLocalUsers('yotara.local');
    const localListed = listed.find((u) => u.id === created.id);
    const extListed = listed.find((u) => u.id === externalId);
    assert.equal(localListed?.identifier, username);
    assert.equal(extListed?.identifier, externalEmail);

    // Seed an active session and a login_attempts row, then reset password
    const now = new Date();
    db.insert(sessions)
      .values({
        id: randomUUID(),
        userId: created.id,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(verifications)
      .values({
        id: randomUUID(),
        identifier: created.email,
        value: 'stale-token',
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    recordFailedAttempt('127.0.0.1', created.email);

    const reset = await resetLocalUserPassword({ username, password: NEXT_PW }, 'yotara.local');
    assert.equal(reset.sessionsRevoked, 1);

    const remainingSessions = db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, created.id))
      .all();
    assert.equal(remainingSessions.length, 0);

    const remainingVerifications = db
      .select()
      .from(verifications)
      .where(eq(verifications.identifier, created.email))
      .all();
    assert.equal(remainingVerifications.length, 0);

    const attempts = sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM login_attempts WHERE email = ?')
      .get(created.email);
    assert.deepEqual(attempts, { cnt: 0 });

    const [updatedAcct] = db.select().from(accounts).where(eq(accounts.userId, created.id)).all();
    assert.ok(updatedAcct?.password);
    assert.equal(await verifyPassword({ hash: updatedAcct.password, password: NEXT_PW }), true);

    // Defensive path: if credential account row is missing, reset inserts one
    db.delete(accounts).where(eq(accounts.userId, externalId)).run();
    await resetLocalUserPassword({ username: externalEmail, password: NEXT_PW }, 'yotara.local');
    const [recreatedAcct] = db.select().from(accounts).where(eq(accounts.userId, externalId)).all();
    assert.ok(recreatedAcct?.password);
    assert.equal(await verifyPassword({ hash: recreatedAcct.password, password: NEXT_PW }), true);

    // Unknown user throws
    await assert.rejects(
      () => resetLocalUserPassword({ username: 'nobody_here', password: NEXT_PW }, 'yotara.local'),
      /No account found/,
    );
  } finally {
    for (const id of [createdId, externalId].filter(Boolean)) {
      sqlite.prepare('DELETE FROM session WHERE userId = ?').run(id);
      sqlite.prepare('DELETE FROM account WHERE userId = ?').run(id);
      sqlite.prepare('DELETE FROM user WHERE id = ?').run(id);
    }
    sqlite
      .prepare('DELETE FROM login_attempts WHERE email IN (?, ?)')
      .run(`${username}@yotara.local`, externalEmail);
  }
});

test('CLI subprocess creates, lists, and resets users against a temp DB without RESEND_API_KEY', () => {
  const dbFile = join(tmpdir(), `yotara-cli-e2e-${randomUUID()}.db`);
  const cwd = join(import.meta.dirname, '..', '..');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    LOCAL_ACCOUNTS: 'true',
    DATABASE_URL: dbFile,
  };
  delete env['RESEND_API_KEY'];
  delete env['BETTER_AUTH_SECRET'];

  try {
    const disabledRes = spawnSync(
      'pnpm',
      [
        'exec',
        'tsx',
        'src/scripts/manage-user.ts',
        'create',
        '--username',
        'admin',
        '--password-stdin',
      ],
      {
        cwd,
        env: { ...env, LOCAL_ACCOUNTS: 'false' },
        input: `${VALID_PW}\n`,
        encoding: 'utf8',
        shell: process.platform === 'win32',
      },
    );
    assert.notEqual(disabledRes.status, 0);
    assert.match(disabledRes.stderr, /LOCAL_ACCOUNTS=true is required/);

    const createRes = spawnSync(
      'pnpm',
      [
        'exec',
        'tsx',
        'src/scripts/manage-user.ts',
        'create',
        '--username',
        'admin',
        '--name',
        'Admin',
        '--password-stdin',
      ],
      { cwd, env, input: `${VALID_PW}\n`, encoding: 'utf8', shell: process.platform === 'win32' },
    );
    assert.equal(createRes.status, 0, createRes.stderr);
    assert.match(createRes.stdout, /Created user admin@yotara\.local/);

    const listRes = spawnSync('pnpm', ['exec', 'tsx', 'src/scripts/manage-user.ts', 'list'], {
      cwd,
      env,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    assert.equal(listRes.status, 0, listRes.stderr);
    assert.match(listRes.stdout, /admin\tAdmin\tadmin@yotara\.local/);

    const resetRes = spawnSync(
      'pnpm',
      [
        'exec',
        'tsx',
        'src/scripts/manage-user.ts',
        'reset-password',
        '--username',
        'admin',
        '--password-stdin',
      ],
      { cwd, env, input: `${NEXT_PW}\n`, encoding: 'utf8', shell: process.platform === 'win32' },
    );
    assert.equal(resetRes.status, 0, resetRes.stderr);
    assert.match(resetRes.stdout, /Updated password for admin@yotara\.local/);
  } finally {
    rmSync(dbFile, { force: true });
    rmSync(`${dbFile}-wal`, { force: true });
    rmSync(`${dbFile}-shm`, { force: true });
  }
});

test('runManageUserCli and readPassword handle help, list, stdin, and interactive prompts in-process', async () => {
  const username = `inproc_${randomUUID().slice(0, 8)}`;
  const previousLocal = process.env['LOCAL_ACCOUNTS'];
  let createdId = '';

  const makeIo = (stdinInput = '', tty = false, promptReplies: string[] = []) => {
    let out = '';
    let promptIdx = 0;
    const stdin = Readable.from(stdinInput ? [stdinInput] : []) as Readable & { isTTY?: boolean };
    stdin.isTTY = tty;
    return {
      stdin,
      stdout: {
        write(chunk: string | Uint8Array) {
          out += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
          return true;
        },
      },
      prompt: async () => promptReplies[promptIdx++] ?? '',
      output: () => out,
    };
  };

  try {
    // readPasswordFromStream handles Buffer + string chunks and strips trailing newline
    assert.equal(
      await readPasswordFromStream(Readable.from([Buffer.from('Sec'), 'ret1!\r\n'])),
      'Secret1!',
    );
    await assert.rejects(() => readPassword(true, makeIo('\n')), /No password provided on stdin/);
    await assert.rejects(
      () => readPassword(false, makeIo('', true, ['One1!Pass', 'Two2!Pass'])),
      /Passwords do not match/,
    );
    assert.equal(await readPassword(false, makeIo('', true, [VALID_PW, VALID_PW])), VALID_PW);

    // help command
    const helpIo = makeIo();
    await runManageUserCli(['--help'], helpIo);
    assert.match(helpIo.output(), /Usage:/);

    // list command when no users exist in DB vs populated
    const emptyListIo = makeIo();
    await runManageUserCli(['list'], emptyListIo);
    const emptyOrPopulated = emptyListIo.output();
    assert.ok(emptyOrPopulated.length > 0);

    // create requires LOCAL_ACCOUNTS=true
    process.env['LOCAL_ACCOUNTS'] = 'false';
    await assert.rejects(
      () =>
        runManageUserCli(
          ['create', '--username', username, '--password-stdin'],
          makeIo(`${VALID_PW}\n`),
        ),
      /LOCAL_ACCOUNTS=true is required/,
    );

    process.env['LOCAL_ACCOUNTS'] = 'true';
    const createIo = makeIo(`${VALID_PW}\n`);
    await runManageUserCli(
      ['create', '--username', username, '--name', 'InProc User', '--password-stdin'],
      createIo,
    );
    assert.match(createIo.output(), new RegExp(`Created user ${username}@yotara\\.local`));

    const [row] = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, `${username}@yotara.local`))
      .all();
    createdId = row?.id ?? '';
    assert.ok(createdId);

    const listIo = makeIo();
    await runManageUserCli(['list'], listIo);
    assert.match(
      listIo.output(),
      new RegExp(`${username}\\tInProc User\\t${username}@yotara\\.local`),
    );

    const resetIo = makeIo(`${NEXT_PW}\n`);
    await runManageUserCli(['reset-password', '--username', username, '--password-stdin'], resetIo);
    assert.match(resetIo.output(), new RegExp(`Updated password for ${username}@yotara\\.local`));
  } finally {
    if (previousLocal === undefined) {
      delete process.env['LOCAL_ACCOUNTS'];
    } else {
      process.env['LOCAL_ACCOUNTS'] = previousLocal;
    }
    if (createdId) {
      sqlite.prepare('DELETE FROM session WHERE userId = ?').run(createdId);
      sqlite.prepare('DELETE FROM account WHERE userId = ?').run(createdId);
      sqlite.prepare('DELETE FROM user WHERE id = ?').run(createdId);
    }
    sqlite.prepare('DELETE FROM login_attempts WHERE email = ?').run(`${username}@yotara.local`);
  }
});
