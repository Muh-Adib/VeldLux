/**
 * A03 hard-delete safety gates (owner decision, 2026-12-05).
 *
 * APPROVED ≠ IMPLEMENTED. Trash retention (30 days), automatic deletion OFF,
 * and manual permanent deletion are only allowed after the full gate chain is
 * built AND independently reviewed:
 *   1. version-history integrity (immutable versions, restore verified),
 *   2. Trash flow with retention countdown and restore,
 *   3. cross-tab/concurrency coordination locks on every destructive path,
 *   4. dry-run report + staged explicit confirmation + fresh reference checks
 *      at execution time (fail-closed on any read failure).
 *
 * Until every gate below is enabled, `requestPermanentDeletion` refuses
 * unconditionally: there is no code path in the studio that can physically
 * delete a trashed project. Enabling a gate is an owner/reviewer-controlled
 * change to this file, never a runtime flag.
 */

export interface HardDeletePrecondition {
  id: string;
  enabled: false;
  reason: string;
}

export const HARD_DELETE_PRECONDITIONS: readonly HardDeletePrecondition[] = [
  {
    id: 'version-history-gate',
    enabled: false,
    reason: 'Riwayat versi immutable + restore harus lulus review independen sebelum purge diizinkan.',
  },
  {
    id: 'trash-retention-gate',
    enabled: false,
    reason: 'Retensi Trash 30 hari + penghitung mundur + auto-delete OFF harus terverifikasi.',
  },
  {
    id: 'concurrency-gate',
    enabled: false,
    reason: 'Coordination lock lintas-tab wajib aktif pada seluruh jalur destruktif (fail-closed).',
  },
  {
    id: 'dry-run-confirmation-gate',
    enabled: false,
    reason: 'Dry-run report + konfirmasi bertahap + cek referensi fresh saat eksekusi belum dibangun.',
  },
] as const;

export interface PermanentDeletionRequest {
  projectId: string;
  /** Explicit staged confirmation; irrelevant while gates are disabled. */
  confirmed?: boolean;
  /** Dry-run intent; irrelevant while gates are disabled. */
  dryRun?: boolean;
}

export interface PermanentDeletionResult {
  allowed: boolean;
  /** Always includes "A03" so refusals are greppable in logs/evidence. */
  reason: string;
  missingGates: string[];
}

/**
 * Fail-closed entry point for any future permanent-deletion flow. Returns a
 * refusal while any A03 precondition is disabled; it NEVER performs I/O and
 * NEVER reports success. Callers must surface the refusal verbatim.
 */
export async function requestPermanentDeletion(
  _req: PermanentDeletionRequest,
): Promise<PermanentDeletionResult> {
  const missingGates = HARD_DELETE_PRECONDITIONS.filter((g) => !g.enabled).map((g) => g.id);
  if (missingGates.length > 0) {
    return {
      allowed: false,
      reason:
        `A03 hard delete dinonaktifkan: ${missingGates.length} prasyarat keamanan belum lulus ` +
        `(${missingGates.join(', ')}). Permanent deletion tidak tersedia.`,
      missingGates,
    };
  }
  // Unreachable while every precondition is `enabled: false` (compile-time
  // guarded by the literal type). If a gate is ever enabled without the
  // implementation landing, this still refuses rather than guessing.
  return {
    allowed: false,
    reason: 'A03 gates enabled but the purge executor is not implemented; refusing.',
    missingGates: ['purge-executor'],
  };
}
