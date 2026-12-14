import { lt } from 'drizzle-orm';
import { db } from '../db/client.js';
import { sessions } from '../db/schema.js';
import { absoluteSessionMaxMs } from './session-policy.js';

const DEFAULT_SESSION_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily

let cleanupTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Delete expired sessions (`expiresAt < now`) and sessions older than the
 * configured absolute lifetime cap (`createdAt < now - absoluteSessionMaxMs()`).
 *
 * Returns the number of session rows removed.
 */
export function pruneExpiredSessions(now: Date = new Date()): number {
  const capCutoff = new Date(now.getTime() - absoluteSessionMaxMs());
  const expired = db.delete(sessions).where(lt(sessions.expiresAt, now)).run();
  const capped = db.delete(sessions).where(lt(sessions.createdAt, capCutoff)).run();

  return expired.changes + capped.changes;
}

/**
 * Start the periodic session cleanup job. Runs once on boot, then daily.
 */
export function startSessionCleanupJob(intervalMs = DEFAULT_SESSION_CLEANUP_INTERVAL_MS): void {
  if (cleanupTimer) {
    return;
  }

  try {
    pruneExpiredSessions();
  } catch (error) {
    console.error('[cleanup] Expired session cleanup failed on boot:', error);
  }

  cleanupTimer = setInterval(() => {
    try {
      pruneExpiredSessions();
    } catch (error) {
      console.error('[cleanup] Expired session cleanup failed:', error);
    }
  }, intervalMs);

  // Don't keep the process alive just for the cleanup interval.
  cleanupTimer.unref?.();
}

export function stopSessionCleanupJob(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
