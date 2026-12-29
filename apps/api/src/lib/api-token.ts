import { createHash, randomBytes } from 'node:crypto';

export const API_TOKEN_PREFIX = 'yt_pat_';
export const API_TOKEN_SECRET_BYTES = 32;
export const API_TOKEN_DISPLAY_PREFIX_LENGTH = 16;

// 32 random bytes encoded with unpadded base64url is always 43 characters.
const API_TOKEN_PATTERN = /^yt_pat_[A-Za-z0-9_-]{43}$/;

export interface GeneratedApiToken {
  secret: string;
  tokenPrefix: string;
  tokenHash: string;
}

/** Return the lowercase SHA-256 hex digest of a raw personal access token. */
export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/** Validate the structural format of a personal access token before hashing/lookup. */
export function isApiTokenFormat(rawToken: string): boolean {
  return API_TOKEN_PATTERN.test(rawToken);
}

/** Generate a new 256-bit personal access token along with its display prefix and hash. */
export function generateApiToken(): GeneratedApiToken {
  const randomPart = randomBytes(API_TOKEN_SECRET_BYTES).toString('base64url');
  const secret = `${API_TOKEN_PREFIX}${randomPart}`;
  return {
    secret,
    tokenPrefix: secret.slice(0, API_TOKEN_DISPLAY_PREFIX_LENGTH),
    tokenHash: hashApiToken(secret),
  };
}
