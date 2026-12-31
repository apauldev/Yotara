import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import {
  API_TOKEN_EXPIRY_DAYS,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
  type ApiTokenExpiryDays,
  type ApiTokenScope,
  type ApiTokenSummary,
  type CreateApiTokenDto,
  type CreateApiTokenResponse,
} from '@yotara/shared';
import { db, type Database } from '../db/client.js';
import { apiTokens, users } from '../db/schema.js';
import { BadRequestError, ConflictError } from '../lib/app-error.js';
import { generateApiToken, hashApiToken, isApiTokenFormat } from '../lib/api-token.js';

export const MAX_ACTIVE_API_TOKENS = 20;
export const DEFAULT_API_TOKEN_EXPIRY_DAYS = 90;
export const LAST_USED_DEBOUNCE_MS = 5 * 60 * 1000;

const ALLOWED_SCOPE_SET: ReadonlySet<string> = new Set(API_TOKEN_SCOPES);
const ALLOWED_EXPIRY_SET: ReadonlySet<number> = new Set(API_TOKEN_EXPIRY_DAYS);
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface VerifiedApiToken {
  tokenId: string;
  userId: string;
  scopes: ReadonlySet<ApiTokenScope>;
}

function normalizeTokenName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new BadRequestError('Token name is required');
  }
  if (trimmed.length > API_TOKEN_NAME_MAX_LENGTH) {
    throw new BadRequestError(`Token name must be at most ${API_TOKEN_NAME_MAX_LENGTH} characters`);
  }
  return trimmed;
}

function normalizeScopes(scopes: readonly string[]): ApiTokenScope[] {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    throw new BadRequestError('At least one token scope is required');
  }
  const unique: ApiTokenScope[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    if (typeof scope !== 'string' || !ALLOWED_SCOPE_SET.has(scope)) {
      throw new BadRequestError(`Invalid token scope: ${String(scope)}`);
    }
    if (!seen.has(scope)) {
      seen.add(scope);
      unique.push(scope as ApiTokenScope);
    }
  }
  return unique;
}

function resolveExpiryIso(
  expiresInDays: ApiTokenExpiryDays | undefined,
  nowMs: number,
): string | null {
  // `undefined` defaults to 90 days; explicit `null` opts into no expiration.
  if (expiresInDays === null) {
    return null;
  }
  const days = expiresInDays === undefined ? DEFAULT_API_TOKEN_EXPIRY_DAYS : expiresInDays;
  if (typeof days !== 'number' || !ALLOWED_EXPIRY_SET.has(days)) {
    throw new BadRequestError('expiresInDays must be 30, 90, 365, or null');
  }
  return new Date(nowMs + days * MS_PER_DAY).toISOString();
}

function parseStoredScopes(raw: string): ApiTokenScope[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const result: ApiTokenScope[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item === 'string' && ALLOWED_SCOPE_SET.has(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item as ApiTokenScope);
      }
    }
    return result;
  } catch {
    return [];
  }
}

function toSummary(row: {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}): ApiTokenSummary {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    scopes: parseStoredScopes(row.scopes),
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createApiTokenForOwner(
  ownerId: string,
  dto: CreateApiTokenDto,
  nowMs: number = Date.now(),
): CreateApiTokenResponse {
  const name = normalizeTokenName(dto.name);
  const scopes = normalizeScopes(dto.scopes);
  const expiresAt = resolveExpiryIso(dto.expiresInDays, nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const generated = generateApiToken();
  const id = randomUUID();

  db.transaction(
    (tx) => {
      const [activeCount] = tx
        .select({ value: sql<number>`count(*)` })
        .from(apiTokens)
        .where(
          and(
            eq(apiTokens.userId, ownerId),
            isNull(apiTokens.revokedAt),
            or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, nowIso)),
          ),
        )
        .all();

      if ((activeCount?.value ?? 0) >= MAX_ACTIVE_API_TOKENS) {
        throw new ConflictError(
          `Maximum of ${MAX_ACTIVE_API_TOKENS} active API tokens reached. Revoke an existing token first.`,
        );
      }

      tx.insert(apiTokens)
        .values({
          id,
          userId: ownerId,
          name,
          tokenPrefix: generated.tokenPrefix,
          tokenHash: generated.tokenHash,
          scopes: JSON.stringify(scopes),
          lastUsedAt: null,
          expiresAt,
          revokedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .run();
    },
    { behavior: 'immediate' },
  );

  return {
    token: {
      id,
      name,
      tokenPrefix: generated.tokenPrefix,
      scopes,
      lastUsedAt: null,
      expiresAt,
      revokedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    secret: generated.secret,
  };
}

export function listApiTokensForOwner(ownerId: string): ApiTokenSummary[] {
  const rows = db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      tokenPrefix: apiTokens.tokenPrefix,
      scopes: apiTokens.scopes,
      lastUsedAt: apiTokens.lastUsedAt,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
      createdAt: apiTokens.createdAt,
      updatedAt: apiTokens.updatedAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, ownerId))
    .orderBy(desc(apiTokens.createdAt), desc(apiTokens.id))
    .all();

  return rows.map(toSummary);
}

/**
 * Soft-revoke a token owned by `ownerId`. Returns `false` when the token does
 * not exist or belongs to another user. Repeated revokes of an owned token are
 * idempotent and preserve the original `revokedAt` timestamp.
 */
export function revokeApiTokenForOwner(
  ownerId: string,
  tokenId: string,
  nowMs: number = Date.now(),
): boolean {
  const [existing] = db
    .select({ id: apiTokens.id, revokedAt: apiTokens.revokedAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, ownerId)))
    .limit(1)
    .all();

  if (!existing) {
    return false;
  }

  if (existing.revokedAt !== null) {
    return true;
  }

  const nowIso = new Date(nowMs).toISOString();
  db.update(apiTokens)
    .set({ revokedAt: nowIso, updatedAt: nowIso })
    .where(
      and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, ownerId), isNull(apiTokens.revokedAt)),
    )
    .run();

  return true;
}

/** Revoke every active personal access token owned by `userId`. */
export function revokeAllApiTokensForUser(
  userId: string,
  tx?: Database,
  nowMs: number = Date.now(),
): number {
  const client = tx ?? db;
  const nowIso = new Date(nowMs).toISOString();
  const result = client
    .update(apiTokens)
    .set({ revokedAt: nowIso, updatedAt: nowIso })
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .run();
  return result.changes;
}

/** Verify a raw Bearer PAT and return its identity and allowed scopes, or `null`. */
export function verifyApiToken(
  rawToken: string,
  nowMs: number = Date.now(),
): VerifiedApiToken | null {
  if (!isApiTokenFormat(rawToken)) {
    return null;
  }

  const tokenHash = hashApiToken(rawToken);
  const [row] = db
    .select({
      id: apiTokens.id,
      userId: apiTokens.userId,
      scopes: apiTokens.scopes,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(eq(apiTokens.tokenHash, tokenHash))
    .limit(1)
    .all();

  if (!row || row.revokedAt !== null) {
    return null;
  }

  const nowIso = new Date(nowMs).toISOString();
  if (row.expiresAt !== null && row.expiresAt <= nowIso) {
    return null;
  }

  const scopes = parseStoredScopes(row.scopes);
  if (scopes.length === 0) {
    return null;
  }

  return {
    tokenId: row.id,
    userId: row.userId,
    scopes: new Set(scopes),
  };
}

/**
 * Record `last_used_at` only if unset or older than `LAST_USED_DEBOUNCE_MS`.
 * Executed as a single conditional UPDATE to avoid write amplification and races.
 */
export function touchApiTokenLastUsed(tokenId: string, nowMs: number = Date.now()): void {
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - LAST_USED_DEBOUNCE_MS).toISOString();

  db.update(apiTokens)
    .set({ lastUsedAt: nowIso })
    .where(
      and(
        eq(apiTokens.id, tokenId),
        or(isNull(apiTokens.lastUsedAt), lte(apiTokens.lastUsedAt, cutoffIso)),
      ),
    )
    .run();
}
