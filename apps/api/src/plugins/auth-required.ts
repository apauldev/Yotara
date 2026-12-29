import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiTokenScope } from '@yotara/shared';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.js';
import {
  SESSION_NOT_FRESH_MESSAGE,
  isFreshSession,
  revokeSessionIfPastCap,
} from '../lib/session-policy.js';
import { touchApiTokenLastUsed, verifyApiToken } from '../services/api-token-service.js';

export type TokenAuthPolicy =
  | 'session-only'
  | {
      scopes: readonly ApiTokenScope[];
      mode?: 'all' | 'any';
    };

export const SESSION_ONLY_MESSAGE = 'This action requires an interactive session.';
export const INSUFFICIENT_SCOPE_MESSAGE = 'Insufficient token scope.';
export const BEARER_UNAUTHORIZED_HEADER = 'Bearer realm="yotara"';
export const BEARER_INSUFFICIENT_SCOPE_HEADER = 'Bearer realm="yotara", error="insufficient_scope"';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
    sessionCreatedAt?: Date;
    authMethod?: 'session' | 'token';
    tokenId?: string;
    tokenScopes?: ReadonlySet<ApiTokenScope>;
  }

  interface FastifyContextConfig {
    tokenAuth?: TokenAuthPolicy;
  }
}

const BEARER_HEADER_PATTERN = /^Bearer(?:\s+(.*))?$/i;

function extractBearerToken(authorization: string | string[] | undefined): {
  present: boolean;
  token: string;
} {
  if (authorization === undefined) {
    return { present: false, token: '' };
  }
  if (typeof authorization !== 'string') {
    return { present: true, token: '' };
  }
  const match = BEARER_HEADER_PATTERN.exec(authorization.trim());
  if (!match) {
    return { present: false, token: '' };
  }
  return { present: true, token: (match[1] ?? '').trim() };
}

function hasRequiredScopes(
  granted: ReadonlySet<ApiTokenScope>,
  policy: Exclude<TokenAuthPolicy, 'session-only'>,
): boolean {
  if (policy.scopes.length === 0) {
    return false;
  }
  const mode = policy.mode ?? 'all';
  return mode === 'any'
    ? policy.scopes.some((scope) => granted.has(scope))
    : policy.scopes.every((scope) => granted.has(scope));
}

function rejectUnauthorizedBearer(reply: FastifyReply) {
  return reply
    .code(401)
    .header('WWW-Authenticate', BEARER_UNAUTHORIZED_HEADER)
    .send({ message: 'Unauthorized' });
}

export async function requireAuthenticatedUser(request: FastifyRequest, reply: FastifyReply) {
  const bearer = extractBearerToken(request.headers.authorization);

  if (bearer.present) {
    const verified = bearer.token ? verifyApiToken(bearer.token) : null;
    if (!verified) {
      // Never fall back to session cookies when an explicit Bearer header fails.
      return rejectUnauthorizedBearer(reply);
    }

    request.authMethod = 'token';
    request.userId = verified.userId;
    request.tokenId = verified.tokenId;
    request.tokenScopes = verified.scopes;

    // Default-deny: omitted or 'session-only' policies always reject PATs.
    const policy = request.routeOptions.config?.tokenAuth;
    if (!policy || policy === 'session-only') {
      return reply.code(403).send({ message: SESSION_ONLY_MESSAGE });
    }

    if (!hasRequiredScopes(verified.scopes, policy)) {
      return reply
        .code(403)
        .header('WWW-Authenticate', BEARER_INSUFFICIENT_SCOPE_HEADER)
        .send({ message: INSUFFICIENT_SCOPE_MESSAGE });
    }

    // Record lastUsedAt only after policy and scope authorization succeed.
    touchApiTokenLastUsed(verified.tokenId);

    return;
  }

  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!session?.user.id) {
    return reply.code(401).send({ message: 'Unauthorized' });
  }

  if (revokeSessionIfPastCap(session.session)) {
    return reply.code(401).send({ message: 'Unauthorized' });
  }

  request.authMethod = 'session';
  request.userId = session.user.id;
  request.sessionCreatedAt = new Date(session.session.createdAt);
}

/**
 * Reject personal access tokens and require an interactive browser session.
 * Always place before `requireFreshSession` so PATs receive 403 rather than 401.
 */
export async function requireSessionOnly(request: FastifyRequest, reply: FastifyReply) {
  if (request.authMethod !== 'session') {
    return reply.code(403).send({ message: SESSION_ONLY_MESSAGE });
  }
}

/**
 * Require a recently established session (`<= SESSION_FRESH_AGE_SECONDS`).
 * Must run after `requireAuthenticatedUser` (and after `requireSessionOnly` on
 * session-only routes).
 */
export async function requireFreshSession(request: FastifyRequest, reply: FastifyReply) {
  if (!request.userId || !request.sessionCreatedAt) {
    return reply.code(401).send({ message: 'Unauthorized' });
  }

  if (!isFreshSession(request.sessionCreatedAt)) {
    return reply.code(403).send({ message: SESSION_NOT_FRESH_MESSAGE });
  }
}

export default requireAuthenticatedUser;
