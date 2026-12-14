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
});

test('malformed auth payloads consume no email quota (SEC-7)', async () => {
  const app = await buildApp();
  try {
    const victimEmail = `victim-${randomUUID()}@example.com`;
    const malformedPayloads = [
      { url: '/auth/sign-up/email', payload: { email: victimEmail } },
      { url: '/auth/sign-up/email', payload: { email: victimEmail, password: 'short', name: 'A' } },
      {
        url: '/auth/sign-up/email',
        payload: { email: victimEmail, password: 'Password123!', name: '   ' },
      },
      { url: '/auth/request-password-reset', payload: { email: 'not-an-email' } },
      { url: '/auth/send-verification-email', payload: { email: 'bad@@example.com' } },
    ];

    for (const attempt of malformedPayloads) {
      const res = await app.inject({
        method: 'POST',
        url: attempt.url,
        payload: attempt.payload,
      });
      assert.equal(res.statusCode, 400);
    }

    const rows = sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM email_sends WHERE email = ?')
      .get(victimEmail) as { cnt: number };
    assert.equal(rows.cnt, 0, 'invalid payloads must not record email rate-limit slots');

    const validSignup = await app.inject({
      method: 'POST',
      url: '/auth/sign-up/email',
      payload: { email: victimEmail, password: 'Password123!', name: 'Victim' },
    });
    assert.equal(validSignup.statusCode, 200);
  } finally {
    sqlite.prepare('DELETE FROM email_sends').run();
    await app.close();
  }
});

test('dev-mode bypass still skips email rate limits after validation (SEC-7)', async () => {
  const previousDevMode = process.env['DEV_MODE'];
  process.env['DEV_MODE'] = 'true';
  const app = await buildApp();
  try {
    const email = `dev-bypass-${randomUUID()}@example.com`;
    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/request-password-reset',
        payload: { email, redirectTo: 'http://localhost:4200/reset-password' },
      });
      assert.notEqual(res.statusCode, 429);
    }
  } finally {
    if (previousDevMode === undefined) delete process.env['DEV_MODE'];
    else process.env['DEV_MODE'] = previousDevMode;
    sqlite.prepare('DELETE FROM email_sends').run();
    await app.close();
  }
});

test('auth bridge revokes sessions past SESSION_ABSOLUTE_MAX_DAYS on /auth/get-session and /auth/change-password', async () => {
  const app = await buildApp();
  const previousCap = process.env['SESSION_ABSOLUTE_MAX_DAYS'];
  process.env['SESSION_ABSOLUTE_MAX_DAYS'] = '30';

  try {
    const email = `cap-bridge-${randomUUID()}@example.com`;
    const cookie = await signUp(email);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    assert.ok(user);

    // Fresh session works on /auth/get-session
    const freshRes = await app.inject({
      method: 'GET',
      url: '/auth/get-session',
      headers: { cookie },
    });
    assert.equal(freshRes.statusCode, 200);
    assert.equal(freshRes.json()?.user?.email, email);

    // Backdate createdAt past 30 days while keeping expiresAt in the future
    const nowSec = Math.floor(Date.now() / 1000);
    const oldCreatedSec = nowSec - 31 * 24 * 60 * 60;
    const futureExpiresSec = nowSec + 7 * 24 * 60 * 60;
    sqlite
      .prepare('UPDATE session SET createdAt = ?, expiresAt = ? WHERE userId = ?')
      .run(oldCreatedSec, futureExpiresSec, user.id);

    // /auth/get-session reports signed-out (200 null), clears cookie, and deletes row
    const cappedGetSession = await app.inject({
      method: 'GET',
      url: '/auth/get-session',
      headers: { cookie },
    });
    assert.equal(cappedGetSession.statusCode, 200);
    assert.equal(cappedGetSession.json(), null);
    const setCookie = String(cappedGetSession.headers['set-cookie'] ?? '');
    assert.match(setCookie, /Max-Age=0|expires=Thu, 01 Jan 1970/i);

    const remainingAfterGet = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, user.id));
    assert.equal(remainingAfterGet.length, 0);

    // Sign in again and backdate again to verify POST /auth/change-password rejects 401
    const signInRes = await app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      payload: { email, password: 'Password123!' },
    });
    assert.equal(signInRes.statusCode, 200);
    const secondCookie = String(signInRes.headers['set-cookie']);
    sqlite
      .prepare('UPDATE session SET createdAt = ?, expiresAt = ? WHERE userId = ?')
      .run(oldCreatedSec, futureExpiresSec, user.id);

    const changePwRes = await app.inject({
      method: 'POST',
      url: '/auth/change-password',
      headers: { cookie: secondCookie },
      payload: { currentPassword: 'Password123!', newPassword: 'NewPassword123!' },
    });
    assert.equal(changePwRes.statusCode, 401);

    const remainingAfterPw = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, user.id));
    assert.equal(remainingAfterPw.length, 0);
  } finally {
    if (previousCap === undefined) delete process.env['SESSION_ABSOLUTE_MAX_DAYS'];
    else process.env['SESSION_ABSOLUTE_MAX_DAYS'] = previousCap;
    await app.close();
  }
});

test('POST /auth/change-password requires a fresh session (<= 24h)', async () => {
  const app = await buildApp();

  try {
    const email = `fresh-pw-${randomUUID()}@example.com`;
    const cookie = await signUp(email);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    assert.ok(user);

    // Backdate createdAt to 25h ago (stale for freshAge=24h, still within 30d cap)
    const nowSec = Math.floor(Date.now() / 1000);
    sqlite
      .prepare('UPDATE session SET createdAt = ?, expiresAt = ? WHERE userId = ?')
      .run(nowSec - 25 * 60 * 60, nowSec + 7 * 24 * 60 * 60, user.id);

    const staleRes = await app.inject({
      method: 'POST',
      url: '/auth/change-password',
      headers: { cookie },
      payload: { currentPassword: 'Password123!', newPassword: 'NewPassword123!' },
    });
    assert.equal(staleRes.statusCode, 403);
    assert.equal(staleRes.json().message, 'Please sign in again to continue.');

    // Sign in again -> fresh session succeeds
    const signInRes = await app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      payload: { email, password: 'Password123!' },
    });
    assert.equal(signInRes.statusCode, 200);
    const freshCookie = String(signInRes.headers['set-cookie']);

    const freshRes = await app.inject({
      method: 'POST',
      url: '/auth/change-password',
      headers: { cookie: freshCookie },
      payload: { currentPassword: 'Password123!', newPassword: 'NewPassword123!' },
    });
    assert.equal(freshRes.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('verified passwordSetupRequired accounts can recover via password reset after absolute session cap', async () => {
  const previousCap = process.env['SESSION_ABSOLUTE_MAX_DAYS'];
  process.env['SESSION_ABSOLUTE_MAX_DAYS'] = '30';
  const app = await buildApp();

  try {
    const email = `recover-setup-${randomUUID()}@example.com`;
    const cookie = await signUp(email);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    assert.ok(user);

    // Simulate a verified email-first account whose session aged past the 30d cap
    // before completing /me/password/set.
    const nowSec = Math.floor(Date.now() / 1000);
    sqlite
      .prepare('UPDATE user SET emailVerified = 1, passwordSetupRequired = 1 WHERE id = ?')
      .run(user.id);
    sqlite
      .prepare('UPDATE session SET createdAt = ?, expiresAt = ? WHERE userId = ?')
      .run(nowSec - 31 * 24 * 60 * 60, nowSec + 7 * 24 * 60 * 60, user.id);

    // Session is revoked by the cap, and sign-in is blocked while passwordSetupRequired is true.
    const getSessionRes = await app.inject({
      method: 'GET',
      url: '/auth/get-session',
      headers: { cookie },
    });
    assert.equal(getSessionRes.statusCode, 200);
    assert.equal(getSessionRes.json(), null);

    const blockedSignInRes = await app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      payload: { email, password: 'Password123!' },
    });
    assert.equal(blockedSignInRes.statusCode, 401);

    // Self-service recovery via password reset sets a real password and clears passwordSetupRequired.
    const requestResetRes = await app.inject({
      method: 'POST',
      url: '/auth/request-password-reset',
      payload: { email, redirectTo: 'http://localhost:4200/reset-password' },
    });
    assert.equal(requestResetRes.statusCode, 200);

    const verificationRow = sqlite
      .prepare(
        "SELECT identifier FROM verification WHERE value = ? AND identifier LIKE 'reset-password:%' LIMIT 1",
      )
      .get(user.id) as { identifier: string } | undefined;
    assert.ok(verificationRow, 'reset-password verification token should be created');
    const token = verificationRow.identifier.replace(/^reset-password:/, '');

    const resetRes = await app.inject({
      method: 'POST',
      url: '/auth/reset-password',
      payload: { token, newPassword: 'RecoveredPassword123!' },
    });
    assert.equal(resetRes.statusCode, 200);

    const [updatedUser] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    assert.equal(updatedUser?.passwordSetupRequired, false);

    // User can now sign in with the newly set password.
    const recoveredSignInRes = await app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      payload: { email, password: 'RecoveredPassword123!' },
    });
    assert.equal(recoveredSignInRes.statusCode, 200);
    assert.ok(recoveredSignInRes.headers['set-cookie']);

    // Unverified accounts keep passwordSetupRequired=true on password reset.
    const unverifiedEmail = `recover-unverified-${randomUUID()}@example.com`;
    await signUp(unverifiedEmail);
    const [unverifiedUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, unverifiedEmail))
      .limit(1);
    assert.ok(unverifiedUser);
    sqlite
      .prepare('UPDATE user SET emailVerified = 0, passwordSetupRequired = 1 WHERE id = ?')
      .run(unverifiedUser.id);

    const unverifiedReqRes = await app.inject({
      method: 'POST',
      url: '/auth/request-password-reset',
      payload: { email: unverifiedEmail, redirectTo: 'http://localhost:4200/reset-password' },
    });
    assert.equal(unverifiedReqRes.statusCode, 200);

    const unverifiedTokenRow = sqlite
      .prepare(
        "SELECT identifier FROM verification WHERE value = ? AND identifier LIKE 'reset-password:%' LIMIT 1",
      )
      .get(unverifiedUser.id) as { identifier: string } | undefined;
    assert.ok(unverifiedTokenRow);
    const unverifiedToken = unverifiedTokenRow.identifier.replace(/^reset-password:/, '');

    const unverifiedResetRes = await app.inject({
      method: 'POST',
      url: '/auth/reset-password',
      payload: { token: unverifiedToken, newPassword: 'RecoveredPassword123!' },
    });
    assert.equal(unverifiedResetRes.statusCode, 200);

    const [stillPendingUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, unverifiedUser.id))
      .limit(1);
    assert.equal(stillPendingUser?.passwordSetupRequired, true);
  } finally {
    if (previousCap === undefined) delete process.env['SESSION_ABSOLUTE_MAX_DAYS'];
    else process.env['SESSION_ABSOLUTE_MAX_DAYS'] = previousCap;
    sqlite.prepare('DELETE FROM email_sends').run();
    await app.close();
  }
});

test.after(() => {
  sqlite.prepare('DELETE FROM email_sends').run();
  rmSync(dbFile, { force: true });
});
