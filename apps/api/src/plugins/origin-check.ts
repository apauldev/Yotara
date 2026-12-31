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
const BEARER_HEADER_PATTERN = /^Bearer(?:\s+\S+|$)/i;

export interface OriginCheckOptions {
  /**
   * Reject mutations that carry no Origin and no Referer at all.
   * Defaults to true outside `NODE_ENV=test`, where legacy route tests call
   * app.inject() without browser headers. Security tests can force it on.
   */
  requireOrigin?: boolean;
}

/** `null` means the header was absent; an empty string is a hostile value. */
function headerValues(
  value: string | string[] | undefined,
  { splitCommas = true }: { splitCommas?: boolean } = {},
): string[] | null {
  if (value === undefined) return null;
  const values = Array.isArray(value) ? value : [value];
  // HTTP/1.1 joins duplicate Origin/Sec-Fetch-Site headers with ", "; HTTP/2
  // and injected requests can pass arrays. Referer URLs can legitimately hold
  // commas in query strings, so callers pass splitCommas: false for Referer.
  const entries = splitCommas ? values.flatMap((item) => item.split(',')) : values;
  return entries.map((item) => item.trim());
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

function normalizedPathname(url: string): string {
  const rawPath = url.split('?', 1)[0] ?? url;
  let pathname: string;
  try {
    pathname = new URL(rawPath, 'http://localhost').pathname;
  } catch {
    return rawPath;
  }
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

function isAuthBridgePath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === '/auth' || lower.startsWith('/auth/');
}

function hasBearerAuthorization(authorization: string | string[] | undefined): boolean {
  if (typeof authorization !== 'string') return false;
  return BEARER_HEADER_PATTERN.test(authorization.trim());
}

/**
 * A single, well-formed, allowlisted value is required. Multiple claims are
 * rejected outright so one of them cannot slip past the check.
 */
function isAllowed(values: string[], allowed: Set<string>): boolean {
  if (values.length !== 1) return false;
  const candidate = values[0];
  if (!candidate) return false;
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

    const origin = headerValues(request.headers.origin);

    // Check explicit Origin first so an allowlisted cross-site frontend
    // (TRUSTED_ORIGINS / CORS_ORIGIN / FRONTEND_BASE_URL) works even when
    // the browser sets Sec-Fetch-Site: cross-site. Browsers never allow
    // scripts or forms to spoof Origin, and opaque/tainted Origins ("null")
    // or multiple values are rejected here (including for /mcp and Bearer).
    if (origin !== null) {
      if (!isAllowed(origin, allowed)) return deny(reply);
      return;
    }

    const referer = headerValues(request.headers.referer, { splitCommas: false });
    const pathname = normalizedPathname(request.url);
    const isAuthPath = isAuthBridgePath(pathname);
    const isMcpEndpoint =
      pathname === '/mcp' && (request.method === 'POST' || request.method === 'DELETE');
    const hasBearer = hasBearerAuthorization(request.headers.authorization);

    // Non-browser PAT requests and unauthenticated POST/DELETE /mcp carry no
    // Origin or Referer. Skip Sec-Fetch-Site and requireOrigin so they reach
    // the route and receive 401/WWW-Authenticate or 405 instead of a
    // misleading 403 CSRF error. `/auth/*` is never exempted.
    if (referer === null && !isAuthPath && (hasBearer || isMcpEndpoint)) {
      return;
    }

    // Without Origin, browser Fetch Metadata catches cross-site form posts
    // even if Referer is suppressed or carries a fallback URL.
    const fetchSite = headerValues(request.headers['sec-fetch-site']);
    if (fetchSite?.some((value) => value.toLowerCase() === 'cross-site')) {
      return deny(reply);
    }

    // A header that is present but unusable (empty, malformed, multiple
    // values) is treated as hostile. Only a complete absence of browser
    // origin context gets the non-browser/test exemption below.
    if (referer !== null) {
      if (!isAllowed(referer, allowed)) return deny(reply);
    } else if (requireOrigin) {
      return deny(reply);
    }
  });
}
