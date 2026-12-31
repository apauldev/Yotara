import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import corsPlugin from './cors.js';

test('cors plugin allows configured auth origins with credentials', async () => {
  process.env['TRUSTED_ORIGINS'] = 'https://app.example.com';
  process.env['CORS_ORIGIN'] = 'https://docs.example.com';

  const app = Fastify();

  await app.register(corsPlugin);

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/auth/get-session',
      headers: {
        origin: 'https://app.example.com',
        'access-control-request-method': 'GET',
      },
    });

    assert.equal(response.statusCode, 204);
    assert.equal(response.headers['access-control-allow-origin'], 'https://app.example.com');
    assert.equal(response.headers['access-control-allow-credentials'], 'true');
  } finally {
    await app.close();
  }
});

test('cors preflight allows the frontend control headers and MCP protocol headers', async () => {
  const previousTrustedOrigins = process.env['TRUSTED_ORIGINS'];
  process.env['TRUSTED_ORIGINS'] = 'https://app.example.com';

  const app = Fastify();

  await app.register(corsPlugin);

  try {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/me/tokens',
      headers: {
        origin: 'https://app.example.com',
        'access-control-request-method': 'POST',
        'access-control-request-headers':
          'content-type,authorization,x-skip-error,x-skip-loading,mcp-protocol-version',
      },
    });

    assert.equal(response.statusCode, 204);
    const allowed = String(response.headers['access-control-allow-headers'] ?? '')
      .toLowerCase()
      .split(',')
      .map((header) => header.trim());
    for (const header of [
      'content-type',
      'authorization',
      'x-skip-error',
      'x-skip-loading',
      'mcp-protocol-version',
    ]) {
      assert.ok(
        allowed.includes(header),
        `expected access-control-allow-headers to include ${header}`,
      );
    }
  } finally {
    await app.close();
    if (previousTrustedOrigins === undefined) {
      delete process.env['TRUSTED_ORIGINS'];
    } else {
      process.env['TRUSTED_ORIGINS'] = previousTrustedOrigins;
    }
  }
});
