import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { and, asc, eq } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { db, sqlite } from '../db/client.js';
import { accounts, sessions, users, verifications } from '../db/schema.js';
import {
  localAccountDomain,
  localAccountsEnabled,
  normalizeUsername,
  toLocalEmail,
} from '../lib/local-accounts.js';

const PASSWORD_POLICY_REGEX = /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,128}$/;

export type ManageUserCommand =
  | {
      command: 'create';
      username: string;
      name?: string;
      passwordStdin: boolean;
    }
  | {
      command: 'reset-password';
      username: string;
      passwordStdin: boolean;
    }
  | {
      command: 'list';
    }
  | {
      command: 'help';
    };

export function validateCliPassword(password: string): void {
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  if (password.length > 128) {
    throw new Error('Password must be at most 128 characters.');
  }
  if (!PASSWORD_POLICY_REGEX.test(password)) {
    throw new Error(
      'Password must include at least one uppercase letter, lowercase letter, number, and symbol.',
    );
  }
}

export function formatUsage(): string {
  return [
    'Usage:',
    '  manage-user create --username <user> [--name <display-name>] [--password-stdin]',
    '  manage-user reset-password --username <user> [--password-stdin]',
    '  manage-user list',
  ].join('\n');
}

export function parseManageUserArgs(argv: string[]): ManageUserCommand {
  for (const arg of argv) {
    if (arg === '--password' || arg.startsWith('--password=')) {
      throw new Error(
        'Passing passwords on the command line is not supported; use --password-stdin or the interactive prompt.',
      );
    }
  }

  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      username: { type: 'string', short: 'u' },
      name: { type: 'string', short: 'n' },
      'password-stdin': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help || positionals.length === 0) {
    return { command: 'help' };
  }

  const [subcommand, ...extra] = positionals;
  if (extra.length > 0) {
    throw new Error(`Unexpected arguments: ${extra.join(' ')}`);
  }

  if (subcommand === 'list') {
    return { command: 'list' };
  }

  if (subcommand === 'create') {
    const username = values.username?.trim();
    if (!username) {
      throw new Error('Missing required --username option.');
    }
    return {
      command: 'create',
      username,
      name: values.name,
      passwordStdin: values['password-stdin'] ?? false,
    };
  }

  if (subcommand === 'reset-password') {
    const username = values.username?.trim();
    if (!username) {
      throw new Error('Missing required --username option.');
    }
    return {
      command: 'reset-password',
      username,
      passwordStdin: values['password-stdin'] ?? false,
    };
  }

  throw new Error(`Unknown command "${subcommand}".\n\n${formatUsage()}`);
}

export async function createLocalUser(
  input: { username: string; name?: string; password: string },
  domain = localAccountDomain(),
  hash: (password: string) => Promise<string> = (pw) => hashPassword(pw),
): Promise<{ id: string; email: string; name: string }> {
  const email = toLocalEmail(input.username, domain);
  const defaultName = input.username.includes('@')
    ? (email.split('@')[0] ?? email)
    : normalizeUsername(input.username);
  const displayName = input.name?.trim() || defaultName;

  validateCliPassword(input.password);
  const passwordHash = await hash(input.password);

  return db.transaction(
    (tx) => {
      const [existing] = tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1)
        .all();

      if (existing) {
        throw new Error(`An account for "${email}" already exists.`);
      }

      const userId = randomUUID();
      const now = new Date();

      tx.insert(users)
        .values({
          id: userId,
          name: displayName,
          email,
          emailVerified: true,
          passwordSetupRequired: false,
          onboardingCompleted: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      tx.insert(accounts)
        .values({
          id: randomUUID(),
          userId,
          accountId: userId,
          providerId: 'credential',
          password: passwordHash,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      return { id: userId, email, name: displayName };
    },
    { behavior: 'immediate' },
  );
}

export async function resetLocalUserPassword(
  input: { username: string; password: string },
  domain = localAccountDomain(),
  hash: (password: string) => Promise<string> = (pw) => hashPassword(pw),
): Promise<{ id: string; email: string; sessionsRevoked: number }> {
  const email = toLocalEmail(input.username, domain);
  validateCliPassword(input.password);
  const passwordHash = await hash(input.password);

  return db.transaction(
    (tx) => {
      const [user] = tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1)
        .all();

      if (!user) {
        throw new Error(`No account found for "${email}".`);
      }

      const now = new Date();
      tx.update(users)
        .set({
          emailVerified: true,
          passwordSetupRequired: false,
          updatedAt: now,
        })
        .where(eq(users.id, user.id))
        .run();

      const updatedAccount = tx
        .update(accounts)
        .set({ password: passwordHash, updatedAt: now })
        .where(and(eq(accounts.userId, user.id), eq(accounts.providerId, 'credential')))
        .run();

      if (updatedAccount.changes === 0) {
        tx.insert(accounts)
          .values({
            id: randomUUID(),
            userId: user.id,
            accountId: user.id,
            providerId: 'credential',
            password: passwordHash,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }

      const deletedSessions = tx.delete(sessions).where(eq(sessions.userId, user.id)).run();
      tx.delete(verifications).where(eq(verifications.identifier, email)).run();
      sqlite.prepare('DELETE FROM login_attempts WHERE email = ?').run(email);

      return {
        id: user.id,
        email,
        sessionsRevoked: deletedSessions.changes,
      };
    },
    { behavior: 'immediate' },
  );
}

export function listLocalUsers(domain = localAccountDomain()): Array<{
  id: string;
  identifier: string;
  email: string;
  name: string;
  onboardingCompleted: boolean;
  createdAt: Date;
}> {
  const suffix = `@${domain}`;
  const rows = db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      onboardingCompleted: users.onboardingCompleted,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.createdAt))
    .all();

  return rows.map((row) => ({
    ...row,
    identifier: row.email.endsWith(suffix)
      ? row.email.slice(0, row.email.length - suffix.length)
      : row.email,
  }));
}

export async function readPasswordFromStream(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '');
}

/* c8 ignore start — interactive raw-TTY keystroke prompt */
async function promptHiddenPassword(
  promptText: string,
  stdin: NodeJS.ReadStream = process.stdin,
  stderr: NodeJS.WritableStream = process.stderr,
): Promise<string> {
  stderr.write(promptText);

  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return await readPasswordFromStream(stdin);
  }

  return await new Promise<string>((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    let buffer = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (ch: string) => {
      for (const char of ch) {
        if (char === '\r' || char === '\n') {
          cleanup();
          stderr.write('\n');
          resolve(buffer);
          return;
        }
        if (char === '\u0003') {
          cleanup();
          stderr.write('\n');
          reject(new Error('Cancelled.'));
          return;
        }
        if (char === '\u007f' || char === '\b') {
          if (buffer.length > 0) {
            buffer = buffer.slice(0, -1);
          }
          continue;
        }
        buffer += char;
      }
    };

    stdin.on('data', onData);
  });
}
/* c8 ignore stop */

export interface ManageUserCliIo {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  stdout: Pick<NodeJS.WritableStream, 'write'>;
  prompt?: (promptText: string) => Promise<string>;
}

export async function readPassword(
  passwordStdin: boolean,
  io: Pick<ManageUserCliIo, 'stdin' | 'prompt'> = { stdin: process.stdin },
): Promise<string> {
  if (passwordStdin || !io.stdin.isTTY) {
    const password = await readPasswordFromStream(io.stdin);
    if (!password) {
      throw new Error('No password provided on stdin.');
    }
    return password;
  }

  const promptFn = io.prompt ?? ((label: string) => promptHiddenPassword(label));
  const first = await promptFn('Password: ');
  const second = await promptFn('Confirm password: ');
  if (first !== second) {
    throw new Error('Passwords do not match.');
  }
  return first;
}

export async function runManageUserCli(
  argv: string[],
  io: ManageUserCliIo = { stdin: process.stdin, stdout: process.stdout },
): Promise<void> {
  const parsed = parseManageUserArgs(argv);
  if (parsed.command === 'help') {
    io.stdout.write(`${formatUsage()}\n`);
    return;
  }

  if (parsed.command === 'list') {
    const rows = listLocalUsers();
    if (rows.length === 0) {
      io.stdout.write('No users found.\n');
      return;
    }
    for (const row of rows) {
      io.stdout.write(
        `${row.identifier}\t${row.name}\t${row.email}\tonboarded=${row.onboardingCompleted}\n`,
      );
    }
    return;
  }

  if (!localAccountsEnabled()) {
    throw new Error(
      'LOCAL_ACCOUNTS=true is required to create accounts or reset passwords with manage-user.',
    );
  }

  const password = await readPassword(parsed.passwordStdin, io);

  if (parsed.command === 'create') {
    const created = await createLocalUser({
      username: parsed.username,
      name: parsed.name,
      password,
    });
    io.stdout.write(`Created user ${created.email} (${created.name}, id=${created.id}).\n`);
    return;
  }

  const reset = await resetLocalUserPassword({
    username: parsed.username,
    password,
  });
  io.stdout.write(
    `Updated password for ${reset.email} (revoked ${reset.sessionsRevoked} session(s)).\n`,
  );
}

const isEntryPoint = process.argv[1] === fileURLToPath(import.meta.url);
/* c8 ignore start — process entrypoint */
if (isEntryPoint) {
  runManageUserCli(process.argv.slice(2)).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    process.exit(1);
  });
}
/* c8 ignore stop */
