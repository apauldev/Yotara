import type { FastifyReply, FastifyRequest } from 'fastify';

type Bucket = { count: number; resetAt: number };

function createKeyedRateLimit(
  getKey: (request: FastifyRequest) => string | undefined,
  max: number,
  windowMs: number,
) {
  const buckets = new Map<string, Bucket>();
  let nextPruneAt = Date.now() + windowMs;

  return async function keyedRateLimit(request: FastifyRequest, reply: FastifyReply) {
    const key = getKey(request);
    if (!key) return;

    const now = Date.now();
    if (now >= nextPruneAt) {
      for (const [entryKey, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(entryKey);
      }
      nextPruneAt = now + windowMs;
    }

    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    if (bucket.count >= max) {
      reply.header('retry-after', Math.ceil((bucket.resetAt - now) / 1000));
      return reply.code(429).send({ message: 'Too Many Requests' });
    }
    bucket.count += 1;
  };
}

/**
 * Fixed-window limiter keyed by the authenticated user id.
 *
 * The global IP limiter in server.ts stays active on these routes — this adds
 * a stricter per-account cap for sensitive writes. Keying on the verified
 * userId (rather than a raw cookie substring) means callers cannot rotate the
 * bucket by adding dummy cookie headers.
 */
export function createUserRateLimit(max: number, windowMs: number) {
  return createKeyedRateLimit((request) => request.userId, max, windowMs);
}

/**
 * Fixed-window limiter keyed by the verified personal access token id
 * (falling back to userId when unset). Used on `POST /mcp` so one noisy agent
 * token cannot exhaust quota for the user's other tokens.
 */
export function createTokenRateLimit(max: number, windowMs: number) {
  return createKeyedRateLimit((request) => request.tokenId ?? request.userId, max, windowMs);
}
