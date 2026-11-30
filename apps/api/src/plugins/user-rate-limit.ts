import type { FastifyReply, FastifyRequest } from 'fastify';

type Bucket = { count: number; resetAt: number };

/**
 * Fixed-window limiter keyed by the authenticated user id.
 *
 * The global IP limiter in server.ts stays active on these routes — this adds
 * a stricter per-account cap for sensitive writes. Keying on the verified
 * userId (rather than a raw cookie substring) means callers cannot rotate the
 * bucket by adding dummy cookie headers.
 */
export function createUserRateLimit(max: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();
  let nextPruneAt = Date.now() + windowMs;

  return async function userRateLimit(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.userId;
    if (!userId) return; // requireAuthenticatedUser rejects missing sessions

    const now = Date.now();
    if (now >= nextPruneAt) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
      nextPruneAt = now + windowMs;
    }

    const bucket = buckets.get(userId);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(userId, { count: 1, resetAt: now + windowMs });
      return;
    }
    if (bucket.count >= max) {
      reply.header('retry-after', Math.ceil((bucket.resetAt - now) / 1000));
      return reply.code(429).send({ message: 'Too Many Requests' });
    }
    bucket.count += 1;
  };
}
