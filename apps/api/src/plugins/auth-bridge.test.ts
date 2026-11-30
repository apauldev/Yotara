import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';

const dbFile = join(tmpdir(), `yotara-auth-bridge-${randomUUID()}.db`);
process.env['DATABASE_URL'] = dbFile;
process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
process.env['APP_BASE_URL'] = 'http://localhost:3000';
process.env['NODE_ENV'] = 'test';

const { buildApp } = await import('../server.js');
const { auth } = await import('../lib/auth.js');
const { db, sqlite } = await import('../db/client.js');
const { users, sessions } = await import('../db/schema.js');

async function signUp(email: string) {
  const response = await auth.api.signUpEmail({
    body: { email, password: 'Password123!', name: email.split('@')[0] },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie;
}

test('auth bridge blocks /auth/update-user passwordSetupRequired writes', async () => {
  const app = await buildApp();
  try {
    const email = `update-user-${randomUUID()}@example.com`;
    const cookie = await signUp(email);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/update-user',
      headers: { cookie },
      payload: { passwordSetupRequired: true },
    });
    assert.equal(response.statusCode, 403);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    assert.equal(user?.passwordSetupRequired, false);
  } finally {
    await app.close();
  }
});

test('passwordSetupRequired is not writable through the Better Auth API', async () => {
  const email = `direct-update-${randomUUID()}@example.com`;
  const cookie = await signUp(email);
  const userId = (
    await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
  )[0]?.id;
  assert.ok(userId);

  await assert.rejects(
    auth.api.updateUser({
      headers: new Headers({ cookie }),
      // Cast: `input: false` removes this key from the typed input, which is
      // exactly what we are verifying at runtime against a hostile client.
      body: { passwordSetupRequired: true } as never,
    }),
    /not allowed to be set/,
  );

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  assert.equal(user?.passwordSetupRequired, false);
});

test('scalar JSON sign-up bodies get a validation response, not a 500', async () => {
  const app = await buildApp();
  try {
    for (const payload of ['"hello"', '42', '[]']) {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/sign-up/email',
        headers: { 'content-type': 'application/json' },
        payload,
      });
      assert.ok(
        response.statusCode >= 400 && response.statusCode < 500,
        `${payload} should be a client error, got ${response.statusCode}`,
      );
    }
  } finally {
    await app.close();
  }
});

test('auth bridge rejects an unvalidated sign-up image', async () => {
  const app = await buildApp();
  try {
    const email = `image-${randomUUID()}@example.com`;
    const response = await app.inject({
      method: 'POST',
      url: '/auth/sign-up/email',
      payload: {
        email,
        password: 'Password123!',
        name: 'Image User',
        image: 'javascript:alert(1)',
      },
    });
    assert.equal(response.statusCode, 400);

    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    assert.equal(rows.length, 0);
  } finally {
    await app.close();
  }
});

test('email-first signup still marks passwordSetupRequired after input: false', async () => {
  const previousFlag = process.env['REQUIRE_EMAIL_VERIFICATION'];
  process.env['REQUIRE_EMAIL_VERIFICATION'] = 'true';
  const app = await buildApp();
  try {
    const email = `email-first-${randomUUID()}@example.com`;
    const response = await app.inject({
      method: 'POST',
      url: '/auth/sign-up/email',
      payload: { email, password: 'Password123!', name: 'Email First' },
    });
    assert.equal(response.statusCode, 200);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    assert.equal(
      user?.passwordSetupRequired,
      true,
      'the verification hook must still set the flag',
    );
  } finally {
    await app.close();
    if (previousFlag === undefined) delete process.env['REQUIRE_EMAIL_VERIFICATION'];
    else process.env['REQUIRE_EMAIL_VERIFICATION'] = previousFlag;
  }
});

test('auth bridge uses the validated client IP for Better Auth session ipAddress', async () => {
  const app = await buildApp();
  try {
    const email = `ip-${randomUUID()}@example.com`;
    await signUp(email);
    // The sign-up API call creates a session with no request headers. Clear it
    // so the only session we inspect comes from the HTTP sign-in below.
    await db.delete(sessions).run();

    const response = await app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      headers: { 'x-forwarded-for': '203.0.113.7' },
      payload: { email, password: 'Password123!' },
    });
    assert.equal(response.statusCode, 200);

    const rows = await db.select({ ipAddress: sessions.ipAddress }).from(sessions);
    assert.ok(rows.length > 0);
    assert.equal(
      rows[0]?.ipAddress,
      '127.0.0.1',
      'spoofed x-forwarded-for must not reach Better Auth',
    );
  } finally {
    await app.close();
  }

  sqlite.prepare('DELETE FROM email_sends').run();
  rmSync(dbFile, { force: true });
});
