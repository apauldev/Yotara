import { readFileSync } from 'node:fs';
import { getAppBaseUrl, getFrontendBaseUrl } from './auth-origins.js';
import { isProductionLikeEnv } from './runtime-env.js';

/**
 * Dev mode — the single switch for frictionless local/test development.
 *
 * When enabled (via the `dev-mode.json` file and/or the `DEV_MODE` env var),
 * email verification is forced off, emails go to the console instead of
 * Resend, and the anti-abuse guards (email rate limits, global API rate
 * limiting, login lockout, IP ban) are bypassed — so local work and test runs
 * never impede each other.
 *
 * Precedence: the `DEV_MODE` env var (true/false) overrides the file's
 * `enabled` field; the per-feature options always come from the file. The
 * file is resolved relative to this module so it works in dev (`apps/api/`)
 * and in the docker image (`/app/apps/api/`).
 *
 * Production safety: enabling dev mode under NODE_ENV=production requires the
 * explicit `ALLOW_DEV_MODE_IN_PRODUCTION=true` opt-in; otherwise the server
 * refuses to start (dev mode disables auth protections).
 */

export interface DevModeConfig {
  /** Master switch: dev mode on/off. */
  enabled: boolean;
  /** Never send real email — log messages (with links) to the console. */
  emailToConsole: boolean;
  /** Skip the email send rate limits (per-type, hourly, per-IP caps). */
  bypassEmailRateLimits: boolean;
  /** Skip the global API rate limiter (dev traffic bursts from one IP). */
  bypassGlobalRateLimit: boolean;
  /** Never lock an account after repeated failed sign-in attempts. */
  bypassLoginLockout: boolean;
  /** Do not enforce honeypot-triggered IP bans. */
  bypassIpBan: boolean;
}

export const DEFAULT_DEV_MODE_CONFIG: DevModeConfig = {
  enabled: false,
  emailToConsole: true,
  bypassEmailRateLimits: true,
  bypassGlobalRateLimit: true,
  bypassLoginLockout: true,
  bypassIpBan: true,
};

/** Parse and validate the dev-mode config file. Throws on malformed input. */
export function parseDevModeConfig(raw: string): DevModeConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid dev-mode.json: not valid JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid dev-mode.json: expected a JSON object.');
  }

  const input = parsed as Record<string, unknown>;
  const result: DevModeConfig = { ...DEFAULT_DEV_MODE_CONFIG };
  for (const key of Object.keys(DEFAULT_DEV_MODE_CONFIG) as Array<keyof DevModeConfig>) {
    const value = input[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'boolean') {
      throw new Error(`Invalid dev-mode.json: "${key}" must be a boolean.`);
    }
    result[key] = value;
  }
  return result;
}

let cachedFileConfig: DevModeConfig | null = null;

function fileConfig(): DevModeConfig {
  if (cachedFileConfig) {
    return cachedFileConfig;
  }
  try {
    const file = new URL('../../dev-mode.json', import.meta.url);
    cachedFileConfig = parseDevModeConfig(readFileSync(file, 'utf8'));
  } catch {
    // Missing or unreadable file → safe defaults (dev mode off).
    cachedFileConfig = { ...DEFAULT_DEV_MODE_CONFIG };
  }
  return cachedFileConfig;
}

/** Whether dev mode is on: `DEV_MODE` env override, else the file's `enabled`. */
export function devMode(): boolean {
  const env = process.env['DEV_MODE'];
  const enabled = env === 'true' ? true : env === 'false' ? false : fileConfig().enabled;
  if (!enabled) {
    return false;
  }

  // Dev mode disables production auth protections (verification, email
  // sending, anti-abuse). Outside explicit development/test it therefore
  // requires an explicit, deliberate second opt-in so a misconfigured public
  // instance fails loudly at boot instead of silently running unprotected.
  if (isProductionLikeEnv() && process.env['ALLOW_DEV_MODE_IN_PRODUCTION'] !== 'true') {
    throw new Error(
      `Refusing to start: dev mode is enabled outside development/test (NODE_ENV=${process.env['NODE_ENV'] ?? 'unset'}). ` +
        'Dev mode disables email verification, real email sending, and anti-abuse ' +
        'guards. Set ALLOW_DEV_MODE_IN_PRODUCTION=true to confirm this is a test ' +
        'instance, or disable dev mode.',
    );
  }

  return true;
}

export function isLoopbackHostname(hostname: string): boolean {
  // WHATWG URL keeps IPv6 brackets in `.hostname` ("[::1]"), and normalizes
  // IPv4-mapped addresses to hex ("[::ffff:7f00:1]"). Accept both the raw and
  // the URL-parsed forms so loopback detection works regardless of the caller.
  const bracketed = hostname.startsWith('[') && hostname.endsWith(']');
  const normalized = (bracketed ? hostname.slice(1, -1) : hostname).toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:7f00:1' ||
    normalized === '::ffff:127.0.0.1'
  );
}

/**
 * Dev reset links are only available on loopback deployments — a publicly
 * reachable test instance running dev mode must not expose them, since the
 * endpoint is unauthenticated and consumes a user's reset token by email.
 */
export function isLocalDevMode(): boolean {
  if (isProductionLikeEnv() || !devMode()) {
    return false;
  }
  try {
    return (
      isLoopbackHostname(new URL(getAppBaseUrl()).hostname) &&
      isLoopbackHostname(new URL(getFrontendBaseUrl()).hostname)
    );
  } catch {
    return false;
  }
}

/** Emails must be logged to console (never sent via Resend) in dev mode. */
export function emailToConsole(): boolean {
  return devMode() && fileConfig().emailToConsole;
}

/** Email send rate limits are bypassed in dev mode. */
export function bypassEmailRateLimits(): boolean {
  return devMode() && fileConfig().bypassEmailRateLimits;
}

/** The global API rate limiter is bypassed in dev mode. */
export function bypassGlobalRateLimit(): boolean {
  return devMode() && fileConfig().bypassGlobalRateLimit;
}

/** Login lockout is bypassed in dev mode. */
export function bypassLoginLockout(): boolean {
  return devMode() && fileConfig().bypassLoginLockout;
}

/** Honeypot IP bans are not enforced in dev mode. */
export function bypassIpBan(): boolean {
  return devMode() && fileConfig().bypassIpBan;
}
