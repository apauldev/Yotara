import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { sessions } from '../db/schema.js';

export const DEFAULT_SESSION_ABSOLUTE_MAX_DAYS = 30;
export const MIN_SESSION_ABSOLUTE_MAX_DAYS = 1;
export const MAX_SESSION_ABSOLUTE_MAX_DAYS = 365;
export const SESSION_FRESH_AGE_SECONDS = 60 * 60 * 24; // 24 hours
export const SESSION_FRESH_AGE_MS = SESSION_FRESH_AGE_SECONDS * 1000;
export const SESSION_NOT_FRESH_MESSAGE = 'Please sign in again to continue.';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Parse and clamp `SESSION_ABSOLUTE_MAX_DAYS` (1–365 days, default 30).
 * Read dynamically so tests and runtime overrides take effect without module reload.
 */
export function absoluteSessionMaxDays(
  rawValue: string | undefined = process.env['SESSION_ABSOLUTE_MAX_DAYS'],
): number {
  if (!rawValue) {
    return DEFAULT_SESSION_ABSOLUTE_MAX_DAYS;
  }

  const trimmed = rawValue.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return DEFAULT_SESSION_ABSOLUTE_MAX_DAYS;
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_SESSION_ABSOLUTE_MAX_DAYS;
  }

  return Math.min(MAX_SESSION_ABSOLUTE_MAX_DAYS, Math.max(MIN_SESSION_ABSOLUTE_MAX_DAYS, parsed));
}

/** Absolute maximum session lifetime in milliseconds. */
export function absoluteSessionMaxMs(
  rawValue: string | undefined = process.env['SESSION_ABSOLUTE_MAX_DAYS'],
): number {
  return absoluteSessionMaxDays(rawValue) * MS_PER_DAY;
}

function toEpochMs(value: Date | number | string): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === 'number') {
    // Normalize Unix seconds (e.g. raw SQLite integer columns) to milliseconds.
    return value < 1e12 ? value * 1000 : value;
  }
  return new Date(value).getTime();
}

/** Return true when `createdAt` is older than the configured absolute session cap. */
export function isSessionPastAbsoluteCap(
  createdAt: Date | number | string,
  nowMs: number = Date.now(),
  maxMs: number = absoluteSessionMaxMs(),
): boolean {
  const createdMs = toEpochMs(createdAt);
  if (!Number.isFinite(createdMs)) {
    return true;
  }
  return nowMs - createdMs > maxMs;
}

/**
 * Return true when `createdAt` is within the fresh-session window (`<= 24h`)
 * required for destructive or credential-changing actions.
 */
export function isFreshSession(
  createdAt: Date | number | string,
  nowMs: number = Date.now(),
): boolean {
  const createdMs = toEpochMs(createdAt);
  if (!Number.isFinite(createdMs)) {
    return false;
  }
  return nowMs - createdMs <= SESSION_FRESH_AGE_MS;
}

/**
 * Delete the session row and return `true` if the session has exceeded the
 * absolute lifetime cap; otherwise return `false`.
 */
export function revokeSessionIfPastCap(
  session: { id: string; createdAt: Date | number | string },
  nowMs: number = Date.now(),
): boolean {
  if (!isSessionPastAbsoluteCap(session.createdAt, nowMs)) {
    return false;
  }

  db.delete(sessions).where(eq(sessions.id, session.id)).run();
  return true;
}
