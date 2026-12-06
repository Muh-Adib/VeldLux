/**
 * A03 slice 2 — Trash retention countdown policy (pure, testable).
 *
 * Owner decision A03 (2026-12-05): trash retention 30 days, automatic
 * deletion OFF. This module is the single source of truth for retention
 * math and policy flags. It performs NO I/O and can never delete anything:
 * it only computes display state ("how many days remain") and the policy
 * invariant that AUTO_DELETE is disabled.
 *
 * All downstream consumers (UI countdown badges, future scheduler, dry-run
 * report) must read from here so the 30-day constant and the auto-delete-OFF
 * invariant live in exactly one place.
 */

/** Retention window in days (A03 owner decision). */
export const TRASH_RETENTION_DAYS = 30;

export const MS_PER_DAY = 86_400_000;

/**
 * A03 invariant: automatic deletion is OFF. Retention countdown is
 * informational only until the full hard-delete gate chain (HARD_DELETE_PRECONDITIONS)
 * is independently reviewed and enabled in code. This must stay `false`;
 * flipping it is an owner/reviewer-controlled source change, never a runtime flag.
 */
export const TRASH_AUTO_DELETE_ENABLED = false as const;

export interface TrashRetentionState {
  /** Days remaining before the retention window elapses (informational). */
  daysRemaining: number;
  /** Fraction of the window elapsed, clamped 0..1 (for progress UI). */
  elapsedRatio: number;
  /**
   * True when the window has elapsed. While TRASH_AUTO_DELETE_ENABLED is
   * false this must never be interpreted as permission to delete; UI must
   * show the pending-gates notice instead.
   */
  windowElapsed: boolean;
  /** ISO-8601 UTC date the window elapses (display only). */
  eligibleOnIso: string;
}

/**
 * Compute retention display state for a soft-deleted item.
 *
 * @param trashedAt epoch ms when the item was moved to trash
 * @param now epoch ms; defaults to Date.now() (injectable for tests)
 */
export function trashRetentionState(trashedAt: number, now: number = Date.now()): TrashRetentionState {
  const elapsedMs = Math.max(0, now - trashedAt);
  const daysRemaining = Math.max(0, TRASH_RETENTION_DAYS - elapsedMs / MS_PER_DAY);
  const elapsedRatio = Math.min(1, Math.max(0, elapsedMs / (TRASH_RETENTION_DAYS * MS_PER_DAY)));
  const eligibleOn = new Date(trashedAt + TRASH_RETENTION_DAYS * MS_PER_DAY);
  return {
    daysRemaining: Math.ceil(daysRemaining),
    elapsedRatio,
    windowElapsed: elapsedMs >= TRASH_RETENTION_DAYS * MS_PER_DAY,
    eligibleOnIso: eligibleOn.toISOString(),
  };
}

/**
 * Policy assertion used by UI and future dry-run report: retention elapsed
 * does NOT authorize deletion while auto-delete is OFF or any A03 hard-delete
 * gate is disabled. Returns a human-readable refusal reason when deletion is
 * not authorized by policy (i.e. always, today).
 */
export function retentionDeletionAuthorization(elapsed: TrashRetentionState): {
  authorized: false;
  reason: string;
} {
  if (!TRASH_AUTO_DELETE_ENABLED) {
    return {
      authorized: false,
      reason:
        'A03: penghapusan otomatis dimatikan (keputusan pemilik). Hitung mundur retensi hanya informasi; ' +
        'penghapusan permanen tetap menunggu seluruh gerbang A03.',
    };
  }
  // Unreachable while TRASH_AUTO_DELETE_ENABLED is a literal false; kept so
  // enabling it without wiring the gates still refuses rather than deleting.
  return {
    authorized: false,
    reason: 'A03: auto-delete flag enabled but gate chain not wired; refusing.',
  };
}
