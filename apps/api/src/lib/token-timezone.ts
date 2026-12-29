import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { BadRequestError } from './app-error.js';
import { resolveIanaTimezone } from './timezone.js';

export const MISSING_TIMEZONE_MESSAGE =
  'Timezone is required: pass ?tz= or set your timezone in Settings.';

/**
 * Resolve the effective IANA timezone for a token-authenticated request.
 *
 * Explicit `?tz=` values are strictly validated (never silently falling back to
 * UTC). When omitted, the user's persisted `user.timezone` is used. Callers
 * handling date-sensitive reads set `required: true` so missing zones fail
 * closed with 400.
 */
export function resolveTokenRequestTimezone(
  userId: string,
  queryTz: string | undefined,
  options: { required: true },
): string;
export function resolveTokenRequestTimezone(
  userId: string,
  queryTz: string | undefined,
  options: { required: false },
): string | undefined;
export function resolveTokenRequestTimezone(
  userId: string,
  queryTz: string | undefined,
  options: { required: boolean },
): string | undefined;
export function resolveTokenRequestTimezone(
  userId: string,
  queryTz: string | undefined,
  options: { required: boolean },
): string | undefined {
  if (queryTz !== undefined) {
    const resolved = resolveIanaTimezone(queryTz);
    if (resolved === null) {
      throw new BadRequestError('tz must be a valid IANA timezone identifier');
    }
    return resolved;
  }

  const [row] = db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
    .all();

  const stored = row?.timezone ? resolveIanaTimezone(row.timezone) : null;
  if (stored !== null) {
    return stored;
  }

  if (options.required) {
    throw new BadRequestError(MISSING_TIMEZONE_MESSAGE);
  }

  return undefined;
}
