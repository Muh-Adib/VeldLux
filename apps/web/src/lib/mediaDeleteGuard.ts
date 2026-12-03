import {
  canDeleteMediaAsset,
  collectAllMediaReferences,
  toMediaLibraryRef,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  broadcastCrossTabEvent,
  CoordinationLockError,
  readActiveOtherTabs,
  withCoordinationLock,
  type LockContext,
  type LockManagerLike,
  type ReadOtherTabsResult,
  type TabPresenceStorageLike,
} from './crossTabCoordinator';

export type LocalDraftReadResult =
  | { status: 'ok'; draft: unknown }
  | { status: 'not-found' }
  | { status: 'error'; message: string };

export interface StorageLike {
  getItem(key: string): string | null;
}

export function readLocalDraftStatus(
  storage: StorageLike | null | undefined,
  key: string,
): LocalDraftReadResult {
  if (!storage) {
    return { status: 'error', message: 'localStorage tidak tersedia untuk memverifikasi draft lokal.' };
  }
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch (err) {
    return {
      status: 'error',
      message: `Gagal membaca draft lokal (${err instanceof Error ? err.message : String(err)})`,
    };
  }
  if (raw === null) {
    return { status: 'not-found' };
  }
  try {
    return { status: 'ok', draft: JSON.parse(raw) };
  } catch (err) {
    return {
      status: 'error',
      message: `Draft lokal rusak/tidak dapat di-parse (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

export interface VerifyAndDeleteMediaOptions {
  assetId: string;
  localDraftKey: string;
  storage?: (StorageLike & Partial<TabPresenceStorageLike>) | null;
  getProjectState: () => {
    currentProject: VeldLuxProject;
    undoSnapshots: VeldLuxProject[];
  };
  listSavedProjects: () => Promise<Array<{ id: string; name: string; snapshot: unknown }>>;
  listProjectVersions?: () => Promise<
    Array<{ id: string; projectId: string; label?: string; snapshot: unknown }>
  >;
  readOtherTabs?: () => ReadOtherTabsResult;
  locks?: LockManagerLike | null;
  requireLock?: boolean;
  deleteAsset: (assetId: string, ctx?: LockContext) => Promise<void>;
  restoreAsset?: (assetId: string, ctx?: LockContext) => Promise<boolean | void>;
  onInvalidated?: (logicalUrl: string) => void;
}

export interface VerifyAndDeleteMediaResult {
  deleted: boolean;
  rollbackFailed?: boolean;
  reason?: string;
}

function defaultReadOtherTabs(
  storage: (StorageLike & Partial<TabPresenceStorageLike>) | null | undefined,
): ReadOtherTabsResult {
  if (
    storage &&
    typeof storage.length === 'number' &&
    typeof storage.key === 'function' &&
    typeof storage.setItem === 'function' &&
    typeof storage.removeItem === 'function'
  ) {
    return readActiveOtherTabs(storage as TabPresenceStorageLike);
  }
  if (storage === null) {
    return {
      ok: false,
      error: 'localStorage tidak tersedia untuk memeriksa tab browser lain.',
    };
  }
  return readActiveOtherTabs();
}

/**
 * Fail-closed, cross-tab locked, revision-checked media deletion guard.
 *
 * Guarantees:
 * 1. Acquires exclusive cross-tab coordination lock (`navigator.locks`) before
 *    verifying or mutating; if lock is unavailable or fails, fails CLOSED.
 * 2. Checks all reference sources: current project (latest revision), Undo/Redo
 *    snapshots, local draft, saved projects, ALL saved project versions, and all
 *    active other browser tabs. If ANY source fails to read/parse, fails CLOSED.
 * 3. Checks active project identity & revision before and after async reads and
 *    after `deleteAsset`. If LiveSync or a concurrent edit changes revision during
 *    deletion, rolls back via `restoreAsset`.
 * 4. If rollback itself throws or returns `false`, surfaces `rollbackFailed: true`
 *    so the UI alerts the user and permanent deletion remains blocked.
 */
export async function verifyAndDeleteMediaAsset(
  opts: VerifyAndDeleteMediaOptions,
): Promise<VerifyAndDeleteMediaResult> {
  const requireLock = opts.requireLock ?? true;
  // P2 (senior review): preserve the ORIGINAL error from operations that run
  // inside the coordination lock. A quota/abort inside the locked body must
  // NOT be re-wrapped as a lock-acquisition error.
  let lockOwned = false;
  try {
    const result = await withCoordinationLock(
      'verifyAndDeleteMediaAsset',
      async (ctx) => {
        lockOwned = true;
        return runVerifyAndDelete(opts, ctx);
      },
      {
        requireLock,
        locks: opts.locks,
      },
    );
    return result;
  } catch (err) {
    if (lockOwned) {
      // The failure came from INSIDE the locked body: rethrow the original error.
      throw err;
    }
    if (err instanceof CoordinationLockError) {
      return { deleted: false, reason: err.message };
    }
    // P2 (storage-integrity review): a typed error escaping the UNSETTLED body
    // (e.g. quota from deleteAsset) now propagates verbatim instead of being
    // rewrapped — surface it fail-closed with its original message too.
    return { deleted: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

async function runVerifyAndDelete(
  opts: VerifyAndDeleteMediaOptions,
  ctx: LockContext,
): Promise<VerifyAndDeleteMediaResult> {
  const initial = opts.getProjectState();
  const initialRevision = initial.currentProject.revision;
  const initialProjectId = initial.currentProject.id;

  const draftBefore = readLocalDraftStatus(opts.storage, opts.localDraftKey);
  if (draftBefore.status === 'error') {
    return {
      deleted: false,
      reason: `Tidak dapat memverifikasi draft lokal: ${draftBefore.message}. Penghapusan dibatalkan demi keamanan data.`,
    };
  }

  const otherTabsBefore = opts.readOtherTabs
    ? opts.readOtherTabs()
    : defaultReadOtherTabs(opts.storage);
  if (!otherTabsBefore.ok) {
    return {
      deleted: false,
      reason: `Tidak dapat memverifikasi tab browser lain: ${otherTabsBefore.error}. Penghapusan dibatalkan demi keamanan data.`,
    };
  }

  let savedProjects: Array<{ id: string; name: string; snapshot: unknown }> = [];
  let versionSnapshots: Array<{
    id: string;
    projectId: string;
    label?: string;
    snapshot: unknown;
  }> = [];
  let verificationError: string | null = null;
  try {
    savedProjects = await opts.listSavedProjects();
    if (opts.listProjectVersions) {
      versionSnapshots = await opts.listProjectVersions();
    }
  } catch (err) {
    verificationError = err instanceof Error ? err.message : String(err);
  }

  if (verificationError) {
    const check = canDeleteMediaAsset(opts.assetId, [], verificationError);
    return { deleted: false, reason: check.reason };
  }

  const latest = opts.getProjectState();
  if (
    latest.currentProject.revision !== initialRevision ||
    latest.currentProject.id !== initialProjectId
  ) {
    return {
      deleted: false,
      reason:
        'Proyek berubah saat verifikasi referensi (LiveSync atau edit aktif). Penghapusan dibatalkan, silakan coba lagi.',
    };
  }

  const draftAfter = readLocalDraftStatus(opts.storage, opts.localDraftKey);
  if (draftAfter.status === 'error') {
    return {
      deleted: false,
      reason: `Tidak dapat memverifikasi draft lokal: ${draftAfter.message}. Penghapusan dibatalkan demi keamanan data.`,
    };
  }

  const otherTabsAfter = opts.readOtherTabs
    ? opts.readOtherTabs()
    : defaultReadOtherTabs(opts.storage);
  if (!otherTabsAfter.ok) {
    return {
      deleted: false,
      reason: `Tidak dapat memverifikasi tab browser lain: ${otherTabsAfter.error}. Penghapusan dibatalkan demi keamanan data.`,
    };
  }

  const allRefs = collectAllMediaReferences({
    currentProject: latest.currentProject,
    undoSnapshots: latest.undoSnapshots,
    savedProjects,
    versionSnapshots,
    otherTabProjects: otherTabsAfter.tabs.map((t) => ({
      tabId: t.tabId,
      projectId: t.projectId,
      projectName: t.projectName,
      snapshot: t.snapshot,
    })),
    localDraft: draftAfter.status === 'ok' ? draftAfter.draft : null,
  });

  const check = canDeleteMediaAsset(opts.assetId, allRefs);
  if (!check.allowed) {
    return {
      deleted: false,
      reason: check.reason ?? 'Aset masih direferensikan dan tidak dapat dihapus.',
    };
  }

  await opts.deleteAsset(opts.assetId, ctx);

  const postDelete = opts.getProjectState();
  if (
    postDelete.currentProject.revision !== initialRevision ||
    postDelete.currentProject.id !== initialProjectId
  ) {
    try {
      const restored = opts.restoreAsset ? await opts.restoreAsset(opts.assetId, ctx) : false;
      if (restored === false) {
        return {
          deleted: false,
          rollbackFailed: true,
          reason:
            'KRITIS: Proyek berubah saat penghapusan (LiveSync/edit aktif) dan rollback otomatis gagal memulihkan aset. Buka tab Sampah untuk memulihkan aset secara manual.',
        };
      }
      return {
        deleted: false,
        reason:
          'Proyek berubah saat penghapusan (LiveSync atau edit aktif). Penghapusan dibatalkan dan aset dipulihkan.',
      };
    } catch (rollbackErr) {
      return {
        deleted: false,
        rollbackFailed: true,
        reason: `KRITIS: Proyek berubah saat penghapusan dan rollback gagal (${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}). Buka tab Sampah untuk memulihkan aset secara manual.`,
      };
    }
  }

  opts.onInvalidated?.(toMediaLibraryRef(opts.assetId));
  broadcastCrossTabEvent({ kind: 'media-changed', assetId: opts.assetId });
  return { deleted: true };
}
