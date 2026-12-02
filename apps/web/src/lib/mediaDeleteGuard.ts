import {
  canDeleteMediaAsset,
  collectAllMediaReferences,
  toMediaLibraryRef,
  type VeldLuxProject,
} from '@veldlux/core';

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
  storage?: StorageLike | null;
  getProjectState: () => {
    currentProject: VeldLuxProject;
    undoSnapshots: VeldLuxProject[];
  };
  listSavedProjects: () => Promise<Array<{ id: string; name: string; snapshot: unknown }>>;
  deleteAsset: (assetId: string) => Promise<void>;
  restoreAsset?: (assetId: string) => Promise<boolean | void>;
  onInvalidated?: (logicalUrl: string) => void;
}

export interface VerifyAndDeleteMediaResult {
  deleted: boolean;
  reason?: string;
}

/**
 * Fail-safe, revision-checked media deletion guard with recoverable soft-delete fallback.
 * Blocks deletion if any reference source fails to read/parse OR if the active
 * project revision changes (e.g., via MCP LiveSync or UI assign) while verifying.
 * If revision changes during the async soft-delete write itself, `restoreAsset`
 * rolls back the soft-delete automatically.
 * Note: IndexedDB `veldlux-media` and `veldlux-projects` are separate DBs without
 * cross-tab atomic locking; permanent deletion / GC is deferred to Batch 2 (F-04).
 */
export async function verifyAndDeleteMediaAsset(
  opts: VerifyAndDeleteMediaOptions,
): Promise<VerifyAndDeleteMediaResult> {
  const initial = opts.getProjectState();
  const initialRevision = initial.currentProject.revision;

  const draftBefore = readLocalDraftStatus(opts.storage, opts.localDraftKey);
  if (draftBefore.status === 'error') {
    return {
      deleted: false,
      reason: `Tidak dapat memverifikasi draft lokal: ${draftBefore.message}. Penghapusan dibatalkan demi keamanan data.`,
    };
  }

  let savedProjects: Array<{ id: string; name: string; snapshot: unknown }> = [];
  let verificationError: string | null = null;
  try {
    savedProjects = await opts.listSavedProjects();
  } catch (err) {
    verificationError = err instanceof Error ? err.message : String(err);
  }

  if (verificationError) {
    const check = canDeleteMediaAsset(opts.assetId, [], verificationError);
    return { deleted: false, reason: check.reason };
  }

  const latest = opts.getProjectState();
  if (latest.currentProject.revision !== initialRevision) {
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

  const allRefs = collectAllMediaReferences({
    currentProject: latest.currentProject,
    undoSnapshots: latest.undoSnapshots,
    savedProjects,
    localDraft: draftAfter.status === 'ok' ? draftAfter.draft : null,
  });

  const check = canDeleteMediaAsset(opts.assetId, allRefs);
  if (!check.allowed) {
    return {
      deleted: false,
      reason: check.reason ?? 'Aset masih direferensikan dan tidak dapat dihapus.',
    };
  }

  await opts.deleteAsset(opts.assetId);
  if (opts.getProjectState().currentProject.revision !== initialRevision) {
    await opts.restoreAsset?.(opts.assetId);
    return {
      deleted: false,
      reason:
        'Proyek berubah saat penghapusan (LiveSync atau edit aktif). Penghapusan dibatalkan dan aset dipulihkan.',
    };
  }
  opts.onInvalidated?.(toMediaLibraryRef(opts.assetId));
  return { deleted: true };
}
