import { isValidEmail, normalizeEmail } from '@yotara/shared';

export const DEFAULT_LOCAL_ACCOUNT_DOMAIN = 'yotara.local';

const USERNAME_CHAR_PATTERN = /^[a-z0-9._-]{1,32}$/;
const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Whether local accounts mode is active (`LOCAL_ACCOUNTS=true`).
 *
 * Self-hosted instances without an email provider set `LOCAL_ACCOUNTS=true`
 * so accounts are managed via the operator CLI and users sign in with a
 * username instead of verifying emails. Never inferred from `NODE_ENV`.
 */
export function localAccountsEnabled(): boolean {
  return process.env['LOCAL_ACCOUNTS'] === 'true';
}

/**
 * Validate and return the internal domain suffix appended to bare usernames.
 *
 * Better Auth identifies users by email and enforces `z.email()` syntax
 * (which requires at least one dot and a >=2-character alphabetic TLD).
 */
export function validateLocalAccountDomain(rawDomain: string): string {
  const normalized = rawDomain.trim().toLowerCase();
  if (!DOMAIN_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid LOCAL_ACCOUNT_DOMAIN "${rawDomain}": must be a valid domain with at least one dot and a >=2-letter TLD (for example, "${DEFAULT_LOCAL_ACCOUNT_DOMAIN}").`,
    );
  }
  return normalized;
}

export function localAccountDomain(): string {
  const configured = process.env['LOCAL_ACCOUNT_DOMAIN'];
  if (configured === undefined || configured.trim() === '') {
    return DEFAULT_LOCAL_ACCOUNT_DOMAIN;
  }
  return validateLocalAccountDomain(configured);
}

/**
 * Normalize and validate a bare username for local accounts mode.
 *
 * Trims and lowercases, rejects `@`, allows `[a-z0-9._-]` (1–32 chars), and
 * ensures the resulting `<username>@<domain>` satisfies `isValidEmail()`.
 */
export function normalizeUsername(
  rawUsername: string,
  domain = DEFAULT_LOCAL_ACCOUNT_DOMAIN,
): string {
  const normalized = rawUsername.trim().toLowerCase();
  const validatedDomain = validateLocalAccountDomain(domain);
  if (!normalized) {
    throw new Error('Username is required.');
  }
  if (normalized.includes('@')) {
    throw new Error('Username must not contain "@". Pass a bare username or full email.');
  }
  if (!USERNAME_CHAR_PATTERN.test(normalized)) {
    throw new Error(
      'Username must be 1-32 characters using only lowercase letters, numbers, ".", "_", or "-".',
    );
  }
  if (!isValidEmail(`${normalized}@${validatedDomain}`)) {
    throw new Error('Username cannot start/end with "." or contain consecutive dots.');
  }
  return normalized;
}

/**
 * Convert a username or full email into the canonical email stored in `user.email`.
 *
 * Inputs containing `@` are normalized (`trim().toLowerCase()`) and passed
 * through verbatim so existing email accounts remain usable across mode switches.
 */
export function toLocalEmail(input: string, domain = localAccountDomain()): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Username or email is required.');
  }
  if (trimmed.includes('@')) {
    const email = normalizeEmail(trimmed);
    if (!isValidEmail(email)) {
      throw new Error('Enter a valid email address.');
    }
    return email;
  }
  const validatedDomain = validateLocalAccountDomain(domain);
  const username = normalizeUsername(trimmed, validatedDomain);
  return `${username}@${validatedDomain}`;
}

/** Validate `LOCAL_ACCOUNT_DOMAIN` at boot when local accounts mode is enabled. */
export function assertLocalAccountsConfigured(): void {
  if (localAccountsEnabled()) {
    localAccountDomain();
  }
}

// Evaluated at module load so misconfigured `LOCAL_ACCOUNT_DOMAIN` fails fast.
assertLocalAccountsConfigured();
