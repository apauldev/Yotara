import type { FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.js';
import {
  SESSION_NOT_FRESH_MESSAGE,
  isFreshSession,
  revokeSessionIfPastCap,
} from '../lib/session-policy.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
    sessionCreatedAt?: Date;
  }
}

export async function requireAuthenticatedUser(request: FastifyRequest, reply: FastifyReply) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!session?.user.id) {
    return reply.code(401).send({ message: 'Unauthorized' });
  }

  if (revokeSessionIfPastCap(session.session)) {
    return reply.code(401).send({ message: 'Unauthorized' });
  }

  request.userId = session.user.id;
  request.sessionCreatedAt = new Date(session.session.createdAt);
}

/**
 * Require a recently established session (`<= SESSION_FRESH_AGE_SECONDS`).
 * Must run after `requireAuthenticatedUser`.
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
