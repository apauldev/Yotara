import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';

const dbFile = join(tmpdir(), `yotara-csrf-${randomUUID()}.db`);
const TRUSTED_ORIGIN = 'http://localhost:4200';
const EVIL_ORIGIN = 'https://evil.example';
const TEST_PASSWORD = 'Password123!';

interface TestAppOptions {
  requireOrigin?: boolean;
  /** Build with the default strict behavior by temporarily using production env. */
  productionDefaults?: boolean;
  rateLimitMax?: string;
  corsOrigin?: string;
}

async function createTestApp(options: TestAppOptions = {}) {
  const saved = {
    NODE_ENV: process.env['NODE_ENV'],
    DATABASE_URL: process.env['DATABASE_URL'],
    BETTER_AUTH_SECRET: process.env['BETTER_AUTH_SECRET'],
    APP_BASE_URL: process.env['APP_BASE_URL'],
    TRUSTED_ORIGINS: process.env['TRUSTED_ORIGINS'],
    CORS_ORIGIN: process.env['CORS_ORIGIN'],
    RATE_LIMIT_MAX: process.env['RATE_LIMIT_MAX'],
  };

  process.env['NODE_ENV'] = 'test';
  process.env['DATABASE_URL'] = dbFile;
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  process.env['APP_BASE_URL'] = 'http://localhost:3000';
  process.env['TRUSTED_ORIGINS'] = TRUSTED_ORIGIN;
  if (options.corsOrigin !== undefined) {
    process.env['CORS_ORIGIN'] = options.corsOrigin;
  }
  if (options.rateLimitMax !== undefined) {
    process.env['RATE_LIMIT_MAX'] = options.rateLimitMax;
  }

  const { buildApp } = await import('../server.js');
  let app;
  if (options.productionDefaults) {
    // Only the build reads NODE_ENV for the strict-origin default; restore it
    // before requests so the rest of the app behaves like the other tests.
    // The production secret guard requires canonical hex, not the test phrase.
    process.env['NODE_ENV'] = 'production';
    process.env['BETTER_AUTH_SECRET'] =
      '903d44f75ea956577ae15335bbbef8532a867cdeae599cccac72357d40f14214';
    try {
      app = await buildApp();
    } finally {
      process.env['NODE_ENV'] = 'test';
    }
  } else {
    app = await buildApp(
      options.requireOrigin === undefined ? undefined : { originCheck: options },
    );
  }

  return {
    app,
    async cleanup() {
      await app.close();
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    },
  };
}

async function signUpAndGetCookie(email: string) {
  const { auth } = await import('../lib/auth.js');
  const response = await auth.api.signUpEmail({
    body: { email, password: TEST_PASSWORD, name: email.split('@')[0] },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie;
}

test.after(() => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(`${dbFile}${suffix}`, { force: true });
  }
});

test('CSRF form post with the victim cookie is rejected and creates no task', async () => {
  const ctx = await createTestApp();
  try {
    const cookie = await signUpAndGetCookie(`csrf-victim-${randomUUID()}@example.com`);

    // Simulates a malicious page auto-submitting a form to the API. The browser
    // attaches the victim's session cookie and cross-site fetch metadata.
    const attack = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: {
        cookie,
        origin: EVIL_ORIGIN,
        'sec-fetch-site': 'cross-site',
      },
      payload: { title: 'CSRF planted task', simpleMode: true },
    });
    assert.equal(attack.statusCode, 403);
    assert.match(attack.json().message, /cross-site/i);

    const list = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie, origin: TRUSTED_ORIGIN },
    });
    assert.equal(list.statusCode, 200);
    const titles = list.json().data.map((task: { title: string }) => task.title);
    assert.equal(titles.includes('CSRF planted task'), false);
  } finally {
    await ctx.cleanup();
  }
});

test('legitimate same-origin writes work but cross-site deletes are rejected', async () => {
  const ctx = await createTestApp();
  try {
    const cookie = await signUpAndGetCookie(`csrf-delete-${randomUUID()}@example.com`);

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, origin: TRUSTED_ORIGIN },
      payload: { title: 'Keep me', simpleMode: true },
    });
    assert.equal(created.statusCode, 201);
    const taskId = String(created.json().id);

    const attack = await ctx.app.inject({
      method: 'DELETE',
      url: `/tasks/${taskId}`,
      headers: { cookie, origin: EVIL_ORIGIN },
    });
    assert.equal(attack.statusCode, 403);

    const stillThere = await ctx.app.inject({
      method: 'GET',
      url: `/tasks/${taskId}`,
      headers: { cookie, origin: TRUSTED_ORIGIN },
    });
    assert.equal(stillThere.statusCode, 200);
    assert.equal(stillThere.json().title, 'Keep me');
  } finally {
    await ctx.cleanup();
  }
});

test('cross-site sign-in cannot establish a session (forced-login CSRF)', async () => {
  const ctx = await createTestApp();
  try {
    const email = `csrf-login-${randomUUID()}@example.com`;
    await signUpAndGetCookie(email);

    const attack = await ctx.app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      headers: { origin: EVIL_ORIGIN },
      payload: { email, password: TEST_PASSWORD },
    });
    assert.equal(attack.statusCode, 403);
    assert.equal(attack.headers['set-cookie'], undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('lookalike, sibling-host and sibling-port origins are not trusted', async () => {
  const ctx = await createTestApp();
  try {
    const cookie = await signUpAndGetCookie(`csrf-origin-${randomUUID()}@example.com`);

    for (const origin of [
      `${TRUSTED_ORIGIN}.evil.example`,
      'http://sub.localhost:4200',
      'http://localhost:4200@evil.example',
      'http://localhost:4201',
    ]) {
      const attack = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie, origin },
        payload: { title: 'Should not exist', simpleMode: true },
      });
      assert.equal(attack.statusCode, 403, `origin ${origin} must be rejected`);
    }
  } finally {
    await ctx.cleanup();
  }
});

test('cross-site Referer is rejected, and a trusted Referer is accepted as fallback', async () => {
  const ctx = await createTestApp();
  try {
    const cookie = await signUpAndGetCookie(`csrf-referer-${randomUUID()}@example.com`);

    const attack = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, referer: `${EVIL_ORIGIN}/forged` },
      payload: { title: 'Referer attack', simpleMode: true },
    });
    assert.equal(attack.statusCode, 403);

    const legitimate = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, referer: `${TRUSTED_ORIGIN}/tasks` },
      payload: { title: 'Referer fallback task', simpleMode: true },
    });
    assert.equal(legitimate.statusCode, 201);

    const refererWithCommas = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, referer: `${TRUSTED_ORIGIN}/tasks?labels=work,urgent` },
      payload: { title: 'Referer comma query task', simpleMode: true },
    });
    assert.equal(refererWithCommas.statusCode, 201);
  } finally {
    await ctx.cleanup();
  }
});

test('malformed, empty and repeated Origin headers are rejected', async () => {
  const ctx = await createTestApp();
  try {
    const cookie = await signUpAndGetCookie(`csrf-malformed-${randomUUID()}@example.com`);

    // app.inject() types headers as strings; duplicate headers arrive at the
    // server as a comma-joined value (HTTP/1.1) or an array (HTTP/2), and the
    // hook rejects both.
    const origins = [
      '',
      'not a url',
      'null',
      'file:///etc/passwd',
      `${TRUSTED_ORIGIN}, ${EVIL_ORIGIN}`,
    ];
    for (const origin of origins) {
      const attack = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie, origin },
        payload: { title: 'Bad origin', simpleMode: true },
      });
      assert.equal(attack.statusCode, 403, `origin ${JSON.stringify(origin)} must be rejected`);
    }
  } finally {
    await ctx.cleanup();
  }
});

test('originless cross-site Sec-Fetch-Site is rejected, while allowlisted cross-site Origin succeeds', async () => {
  const crossSiteFrontend = 'https://app.other-vendor.example';
  const ctx = await createTestApp({ corsOrigin: crossSiteFrontend });
  try {
    const cookie = await signUpAndGetCookie(`csrf-fetch-site-${randomUUID()}@example.com`);

    for (const secFetchSite of ['cross-site', 'CROSS-SITE', 'same-origin, cross-site']) {
      const noOrigin = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie, 'sec-fetch-site': secFetchSite },
        payload: { title: 'Metadata attack', simpleMode: true },
      });
      assert.equal(noOrigin.statusCode, 403, `${secFetchSite} without Origin must be rejected`);

      const refererOnly = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie, referer: `${TRUSTED_ORIGIN}/tasks`, 'sec-fetch-site': secFetchSite },
        payload: { title: 'Metadata attack with referer', simpleMode: true },
      });
      assert.equal(
        refererOnly.statusCode,
        403,
        `${secFetchSite} with Referer only must be rejected`,
      );
    }

    const untrustedWithSameOriginMeta = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, origin: EVIL_ORIGIN, 'sec-fetch-site': 'same-origin' },
      payload: { title: 'Evil origin even with same-origin metadata', simpleMode: true },
    });
    assert.equal(untrustedWithSameOriginMeta.statusCode, 403);

    const allowlistedCrossSite = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, origin: crossSiteFrontend, 'sec-fetch-site': 'cross-site' },
      payload: { title: 'Allowlisted cross-site task', simpleMode: true },
    });
    assert.equal(allowlistedCrossSite.statusCode, 201);
  } finally {
    await ctx.cleanup();
  }
});

test('PUT and PATCH mutations are covered and legitimate PATCH still works', async () => {
  const ctx = await createTestApp();
  try {
    const cookie = await signUpAndGetCookie(`csrf-methods-${randomUUID()}@example.com`);

    const methods: Array<'PUT' | 'PATCH'> = ['PUT', 'PATCH'];
    for (const method of methods) {
      const attack = await ctx.app.inject({
        method,
        url: '/tasks',
        headers: { cookie, origin: EVIL_ORIGIN },
        payload: { title: 'Should not exist' },
      });
      assert.equal(attack.statusCode, 403, `${method} must be gated`);
    }

    const legitimate = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: { cookie, origin: TRUSTED_ORIGIN },
      payload: { workspaceMode: 'personal' },
    });
    assert.equal(legitimate.statusCode, 200);
  } finally {
    await ctx.cleanup();
  }
});

test('safe GET requests are never blocked by the origin check', async () => {
  const ctx = await createTestApp();
  try {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/config',
      headers: { origin: EVIL_ORIGIN },
    });
    assert.equal(response.statusCode, 200);
  } finally {
    await ctx.cleanup();
  }
});

test('production default rejects originless mutations but allows trusted origins', async () => {
  const ctx = await createTestApp({ productionDefaults: true });
  try {
    const cookie = await signUpAndGetCookie(`csrf-prod-${randomUUID()}@example.com`);

    const originless = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'No origin', simpleMode: true },
    });
    assert.equal(originless.statusCode, 403);

    const trusted = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, origin: TRUSTED_ORIGIN },
      payload: { title: 'With origin', simpleMode: true },
    });
    assert.equal(trusted.statusCode, 201);
  } finally {
    await ctx.cleanup();
  }
});

test('strict override rejects originless mutations while GETs stay available', async () => {
  const ctx = await createTestApp({ requireOrigin: true });
  try {
    const cookie = await signUpAndGetCookie(`csrf-strict-${randomUUID()}@example.com`);

    const mutation = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie },
      payload: { title: 'No origin', simpleMode: true },
    });
    assert.equal(mutation.statusCode, 403);

    const read = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { cookie },
    });
    assert.equal(read.statusCode, 200);
  } finally {
    await ctx.cleanup();
  }
});

test('rejected cross-site requests do not consume rate-limit quota', async () => {
  const ctx = await createTestApp({ rateLimitMax: '1' });
  try {
    const cookie = await signUpAndGetCookie(`csrf-quota-${randomUUID()}@example.com`);

    for (let attempt = 0; attempt < 3; attempt++) {
      const attack = await ctx.app.inject({
        method: 'POST',
        url: '/tasks',
        headers: { cookie, origin: EVIL_ORIGIN },
        payload: { title: 'Quota attack', simpleMode: true },
      });
      assert.equal(attack.statusCode, 403);
    }

    const firstLegit = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, origin: TRUSTED_ORIGIN },
      payload: { title: 'First legit', simpleMode: true },
    });
    assert.equal(firstLegit.statusCode, 201);

    const secondLegit = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { cookie, origin: TRUSTED_ORIGIN },
      payload: { title: 'Second legit', simpleMode: true },
    });
    assert.equal(secondLegit.statusCode, 429);
  } finally {
    await ctx.cleanup();
  }
});

test('Bearer CSRF exemption skips missing-origin and cross-site Fetch Metadata on API routes but never on /auth/*', async () => {
  const ctx = await createTestApp({ requireOrigin: true });
  try {
    const email = `csrf-bearer-${randomUUID()}@example.com`;
    await signUpAndGetCookie(email);

    // Originless Bearer request with Sec-Fetch-Site: cross-site passes CSRF and reaches auth (401 on invalid token).
    const bearerApi = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: {
        authorization: 'Bearer yt_pat_not_a_real_token_value',
        'sec-fetch-site': 'cross-site',
      },
      payload: { title: 'Should hit auth', simpleMode: true },
    });
    assert.equal(bearerApi.statusCode, 401);

    // Bearer request carrying a disallowed Origin is still rejected with 403.
    const bearerEvilOrigin = await ctx.app.inject({
      method: 'POST',
      url: '/tasks',
      headers: {
        authorization: 'Bearer yt_pat_not_a_real_token_value',
        origin: EVIL_ORIGIN,
      },
      payload: { title: 'Evil origin', simpleMode: true },
    });
    assert.equal(bearerEvilOrigin.statusCode, 403);

    // /auth/* is NEVER exempted even with a Bearer header.
    const authWithBearer = await ctx.app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      headers: {
        authorization: 'Bearer yt_pat_not_a_real_token_value',
        'sec-fetch-site': 'cross-site',
      },
      payload: { email, password: TEST_PASSWORD },
    });
    assert.equal(authWithBearer.statusCode, 403);

    const authEncodedWithBearer = await ctx.app.inject({
      method: 'POST',
      url: '/%61uth/sign-in/email',
      headers: {
        authorization: 'Bearer yt_pat_not_a_real_token_value',
      },
      payload: { email, password: TEST_PASSWORD },
    });
    assert.equal(authEncodedWithBearer.statusCode, 403);

    // Unauthenticated POST/DELETE /mcp without Origin/Referer pass CSRF and
    // reach the route (401 + WWW-Authenticate / 405 Allow: POST), while an
    // evil Origin returns 403.
    const mcpNoOrigin = await ctx.app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { 'sec-fetch-site': 'cross-site' },
      payload: {},
    });
    assert.equal(mcpNoOrigin.statusCode, 401);
    assert.match(String(mcpNoOrigin.headers['www-authenticate']), /^Bearer /);

    const mcpDeleteNoOrigin = await ctx.app.inject({
      method: 'DELETE',
      url: '/mcp',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(mcpDeleteNoOrigin.statusCode, 405);
    assert.equal(mcpDeleteNoOrigin.headers['allow'], 'POST');

    const mcpDeleteEvilOrigin = await ctx.app.inject({
      method: 'DELETE',
      url: '/mcp',
      headers: { origin: EVIL_ORIGIN },
    });
    assert.equal(mcpDeleteEvilOrigin.statusCode, 403);

    const mcpEvilOrigin = await ctx.app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { origin: EVIL_ORIGIN },
      payload: {},
    });
    assert.equal(mcpEvilOrigin.statusCode, 403);
  } finally {
    await ctx.cleanup();
  }
});
