export function parseOriginList(value: string | undefined): string[] {
  const origins =
    value
      ?.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean) ?? [];

  // A wildcard origin (e.g. "*") makes origin checks match every site —
  // effectively disabling CSRF/origin protection. Refuse it loudly at boot
  // (this runs from auth module load) rather than silently weakening checks.
  if (origins.some((origin) => origin.includes('*'))) {
    throw new Error(
      'Wildcard origins are not allowed ("*" would match every site and disable ' +
        'origin checks). List explicit origins instead.',
    );
  }

  return origins;
}

export function getAppBaseUrl() {
  return process.env['APP_BASE_URL'] ?? 'http://localhost:3000';
}

export function getFrontendBaseUrl() {
  const configuredUrl = process.env['FRONTEND_BASE_URL']?.trim();
  if (configuredUrl) {
    return configuredUrl.replace(/\/+$/, '');
  }

  if (process.env['NODE_ENV'] !== 'production') {
    return 'http://localhost:4200';
  }

  const appUrl = new URL(getAppBaseUrl());
  const frontendPath = appUrl.pathname.replace(/\/api\/?$/, '') || '/';
  return `${appUrl.origin}${frontendPath}`.replace(/\/+$/, '');
}

export function getFrontendVerificationUrl(apiVerificationUrl: string) {
  const token = new URL(apiVerificationUrl).searchParams.get('token');
  if (!token) {
    throw new Error('Better Auth verification URL is missing its token.');
  }

  return buildFrontendUrl('/verify-email', { token });
}

/**
 * Rewrite a Better Auth password-reset URL into a frontend URL the emailed
 * link can point at directly.
 *
 * Better Auth builds reset links as `${baseURL}/reset-password/<token>?callbackURL=...`
 * (token in the URL path, not the query) and only works when the browser
 * round-trips through the API's GET callback route — which falls back to the
 * bare `${baseURL}/error?error=INVALID_TOKEN` page whenever the callbackURL is
 * empty. The frontend consumes the token from the query string instead, so
 * rebuild the link as `${frontendBase}/reset-password?token=<token>`.
 */
export function getFrontendResetUrl(apiResetUrl: string) {
  const pathSegments = new URL(apiResetUrl).pathname.split('/').filter(Boolean);
  const resetIndex = pathSegments.lastIndexOf('reset-password');
  const token = resetIndex !== -1 ? pathSegments[resetIndex + 1] : undefined;
  if (!token) {
    throw new Error('Better Auth reset URL is missing its token.');
  }

  return buildFrontendUrl('/reset-password', { token });
}

function buildFrontendUrl(path: string, params: Record<string, string>) {
  const frontendUrl = new URL(`${getFrontendBaseUrl()}${path}`);
  for (const [key, value] of Object.entries(params)) {
    frontendUrl.searchParams.set(key, value);
  }
  return frontendUrl.toString();
}

export function getTrustedOrigins() {
  const configuredOrigins = parseOriginList(process.env['TRUSTED_ORIGINS']);
  const isProd = process.env['NODE_ENV'] === 'production';
  const defaultOrigins = isProd ? [] : ['http://localhost:4200', 'http://127.0.0.1:4200'];

  return Array.from(new Set([...defaultOrigins, ...configuredOrigins]));
}

export function getCorsOrigins() {
  const configuredOrigins = parseOriginList(process.env['CORS_ORIGIN']);

  return Array.from(new Set([...getTrustedOrigins(), ...configuredOrigins]));
}

/**
 * Origins allowed to send cookie-authenticated, state-changing requests.
 *
 * The frontend and API origins are included so a normal same-origin POST works
 * without extra configuration; TRUSTED_ORIGINS/CORS_ORIGIN cover split-origin
 * and proxied deployments. Keeping this next to the CORS allowlist means the
 * two checks cannot silently disagree about what a legitimate client is.
 */
export function getAllowedRequestOrigins(): Set<string> {
  const candidates: string[] = [];

  // Read each helper independently: getFrontendBaseUrl() derives from
  // APP_BASE_URL and would throw on a malformed value before the per-value
  // try/catch below if it were evaluated inside the array literal.
  for (const read of [getFrontendBaseUrl, getAppBaseUrl]) {
    try {
      candidates.push(read());
    } catch {
      // Malformed configuration cannot authorize a request.
    }
  }
  try {
    candidates.push(...getCorsOrigins());
  } catch {
    // Wildcards are rejected at boot; any other parse failure contributes no
    // allowed origins, which is the safe direction.
  }

  const allowed = new Set<string>();
  for (const value of candidates) {
    try {
      allowed.add(new URL(value).origin);
    } catch {
      // A malformed configured origin simply cannot authorize a request.
    }
  }
  return allowed;
}
