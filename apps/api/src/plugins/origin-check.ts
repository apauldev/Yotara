import type { FastifyInstance, FastifyReply } from 'fastify';
import { getAllowedRequestOrigins } from '../lib/auth-origins.js';

/**
 * CSRF defense: reject state-changing requests that a browser was tricked into
 * sending from another origin.
 *
 * `SameSite=Lax` cookies and the POST/PATCH/DELETE-only mutation surface are
 * the first line of defense; this hook is the second. It is applied to the
 * root Fastify instance (not via `register`) so it also covers `/auth/*`.
 */
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface OriginCheckOptions {
  /**
   * Reject mutations that carry no Origin and no Referer at all.
   * Defaults to true outside `NODE_ENV=test`, where legacy route tests call
   * app.inject() without browser headers. Security tests can force it on.
   */
  requireOrigin?: boolean;
}

/** `null` means the header was absent; an empty string is a hostile value. */
function headerValues(value: string | string[] | undefined): string[] | null {
  if (value === undefined) return null;
  const values = Array.isArray(value) ? value : [value];
  // HTTP/1.1 joins duplicate headers with ", "; HTTP/2 and app.inject can
  // deliver an array. Inspect every value instead of only the first.
  return values.flatMap((item) => item.split(',')).map((item) => item.trim());
}

function toOrigin(value: string): string | undefined {
  if (value === 'null') return undefined;
  try {
    const origin = new URL(value).origin;
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

/**
 * A single, well-formed, allowlisted value is required. Multiple claims are
 * rejected outright so one of them cannot slip past the check.
 */
function isAllowed(values: string[], allowed: Set<string>): boolean {
  if (values.length !== 1) return false;
  const candidate = values[0];
  if (candidate === undefined) return false;
  const origin = toOrigin(candidate);
  return origin !== undefined && allowed.has(origin);
}

function deny(reply: FastifyReply) {
  return reply.code(403).send({ message: 'Forbidden: cross-site request rejected' });
}

export function applyOriginCheck(app: FastifyInstance, options: OriginCheckOptions = {}) {
  const allowed = getAllowedRequestOrigins();
  const requireOrigin = options.requireOrigin ?? process.env['NODE_ENV'] !== 'test';

  app.addHook('onRequest', async (request, reply) => {
    if (!MUTATING_METHODS.has(request.method)) return;

    // Browsers set Sec-Fetch-Site themselves; a malicious page cannot forge it.
    // Check every value case-insensitively so a joined or duplicated value
    // cannot hide the cross-site signal.
    const fetchSite = headerValues(request.headers['sec-fetch-site']);
    if (fetchSite?.some((value) => value.toLowerCase() === 'cross-site')) {
      return deny(reply);
    }

    const origin = headerValues(request.headers.origin);
    const referer = headerValues(request.headers.referer);

    // A header that is present but unusable (empty, malformed, multiple
    // values) is treated as hostile. Only a complete absence of browser
    // origin context gets the non-browser/test exemption below.
    if (origin !== null) {
      if (!isAllowed(origin, allowed)) return deny(reply);
    } else if (referer !== null) {
      if (!isAllowed(referer, allowed)) return deny(reply);
    } else if (requireOrigin) {
      return deny(reply);
    }
  });
}
