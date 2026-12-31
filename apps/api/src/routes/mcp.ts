import { createMcpHandler, validateHostHeader } from '@modelcontextprotocol/server';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ApiTokenScope } from '@yotara/shared';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { extractBearerToken } from '../lib/api-token.js';
import {
  getMcpAllowedHosts,
  getMcpRateLimitMax,
  getMcpRateLimitWindowMs,
  mcpServerEnabled,
} from '../lib/mcp-config.js';
import { createYotaraMcpServer } from '../lib/mcp-server.js';
import { BEARER_UNAUTHORIZED_HEADER } from '../plugins/auth-required.js';
import { createTokenRateLimit } from '../plugins/user-rate-limit.js';
import { touchApiTokenLastUsed, verifyApiToken } from '../services/api-token-service.js';

const MCP_DISABLED_MESSAGE =
  'MCP access is disabled for this account. Enable it in Settings → Integrations & AI (MCP).';

function buildWebHeaders(rawHeaders: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    // Skip hop-by-hop headers that conflict with a bodyless Request wrapper.
    if (lower === 'content-length' || lower === 'transfer-encoding') {
      continue;
    }
    if (Array.isArray(value)) {
      for (const entry of value) {
        headers.append(key, entry);
      }
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

/**
 * Stateless Streamable HTTP MCP endpoint (`/mcp`).
 *
 * Uses `@modelcontextprotocol/server`'s `createMcpHandler` directly via
 * `handler.fetch(bodylessRequest, { authInfo, parsedBody })` — avoiding
 * `reply.hijack()` so Fastify's `onSend` security headers and CORS remain intact.
 */
export default async function mcpRoutes(fastify: FastifyInstance) {
  const mcpRateLimit = createTokenRateLimit(getMcpRateLimitMax(), getMcpRateLimitWindowMs());

  const mcpHandler = createMcpHandler((ctx) => {
    const authInfo = ctx.authInfo;
    if (!authInfo?.clientId) {
      throw new Error('Missing verified MCP authentication context.');
    }
    const scopes = new Set(authInfo.scopes as ApiTokenScope[]);
    const tokenId =
      typeof authInfo.extra?.['tokenId'] === 'string' ? authInfo.extra['tokenId'] : null;
    return createYotaraMcpServer(
      {
        userId: authInfo.clientId,
        scopes,
      },
      fastify.log,
      tokenId ? () => touchApiTokenLastUsed(tokenId) : undefined,
    );
  });

  fastify.addHook('onClose', async () => {
    await mcpHandler.close();
  });

  fastify.post(
    '/mcp',
    {
      schema: { hide: true },
    },
    async (request, reply) => {
      if (!mcpServerEnabled()) {
        return reply.code(404).send({ message: 'Not found' });
      }

      const hostCheck = validateHostHeader(request.headers.host, getMcpAllowedHosts());
      if (!hostCheck.ok) {
        return reply.code(403).send({ message: 'Forbidden: invalid Host header' });
      }

      // Bearer-only: cookies are never accepted on /mcp.
      const bearer = extractBearerToken(request.headers.authorization);
      const verified = bearer.present && bearer.token ? verifyApiToken(bearer.token) : null;
      if (!verified) {
        return reply
          .code(401)
          .header('WWW-Authenticate', BEARER_UNAUTHORIZED_HEADER)
          .send({ message: 'Unauthorized' });
      }

      request.authMethod = 'token';
      request.userId = verified.userId;
      request.tokenId = verified.tokenId;
      request.tokenScopes = verified.scopes;

      await mcpRateLimit(request, reply);
      if (reply.sent) {
        return;
      }

      const [user] = db
        .select({ mcpEnabled: users.mcpEnabled })
        .from(users)
        .where(eq(users.id, verified.userId))
        .limit(1)
        .all();

      if (!user?.mcpEnabled) {
        return reply.code(403).send({ message: MCP_DISABLED_MESSAGE });
      }

      const url = `http://${request.headers.host ?? 'localhost'}${request.url}`;
      const webRequest = new Request(url, {
        method: 'POST',
        headers: buildWebHeaders(request.headers),
      });

      const webResponse = await mcpHandler.fetch(webRequest, {
        authInfo: {
          token: bearer.token,
          clientId: verified.userId,
          scopes: [...verified.scopes],
          extra: { tokenId: verified.tokenId },
        },
        parsedBody: request.body,
      });

      reply.code(webResponse.status);
      webResponse.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (lower === 'content-length' || lower === 'transfer-encoding') {
          return;
        }
        reply.header(key, value);
      });

      // Intentionally buffers the full response before sending so Fastify's
      // onSend security headers stay intact. Safe for synchronous tools with no
      // mid-call progress events; switch to streaming before emitting progress.
      const bodyText = await webResponse.text();
      return reply.send(bodyText);
    },
  );

  fastify.get('/mcp', { schema: { hide: true } }, async (_request, reply) => {
    if (!mcpServerEnabled()) {
      return reply.code(404).send({ message: 'Not Found' });
    }
    return reply.code(405).header('Allow', 'POST').send({ message: 'Method Not Allowed' });
  });

  fastify.delete('/mcp', { schema: { hide: true } }, async (_request, reply) => {
    if (!mcpServerEnabled()) {
      return reply.code(404).send({ message: 'Not Found' });
    }
    return reply.code(405).header('Allow', 'POST').send({ message: 'Method Not Allowed' });
  });
}
