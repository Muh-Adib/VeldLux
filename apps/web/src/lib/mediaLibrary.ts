/**
 * MediaLibrary — persistent media store for VeldLux Studio.
 *
 * Research basis: docs/research/BROWSER-MEDIA-PERSISTENCE.md
 * - Media bytes stored as Blobs in IndexedDB (reference-clone, near-free);
 *   metadata manifest kept alongside in the same DB.
 * - Project snapshots store only asset IDs (never bytes/base64).
 * - Rehydration: `loadMediaObjectUrl(assetId)` → `URL.createObjectURL(blob)`.
 * - `navigator.storage.persist()` requested on first write.
 *
 * Schema:
 *   db: 'veldlux-media' v1
 *     store 'assets' (keyPath 'id'): { id, name, kind: 'video'|'image',
 *       mimeType, sizeBytes, addedAt, blob: Blob }
 */

import {
  broadcastCrossTabEvent,
  withCoordinationLock,
  type LockContext,
} from './crossTabCoordinator';

const DB_NAME = 'veldlux-media';
const DB_VERSION = 1;
const STORE = 'assets';

import { computeAspectRatioLabel } from '@veldlux/core';

export interface MediaAssetMeta {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'model';
  mimeType: string;
  sizeBytes: number;
  addedAt: number;
  deletedAt?: number;
  width?: number;
  height?: number;
  aspectRatioLabel?: string;
  thumbnailDataUrl?: string;
}

/**
 * Extracts natural dimensions, aspect ratio label, and a 240px thumbnail dataURL
 * for any image or video file (all aspect ratios supported; safe no-op in headless tests).
 */
async function extractMediaThumbnailAndDims(
  file: Blob,
  kind: 'video' | 'image' | 'model',
): Promise<{ width?: number; height?: number; aspectRatioLabel?: string; thumbnailDataUrl?: string }> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || kind === 'model') {
    return {};
  }
  const objUrl = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('image decode failed'));
        el.src = objUrl;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const thumbW = 240;
      const thumbH = Math.max(60, Math.min(320, Math.round(thumbW / Math.max(0.25, w / Math.max(1, h)))));
      const canvas = document.createElement('canvas');
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext('2d');
      let thumbnailDataUrl: string | undefined;
      if (ctx) {
        ctx.drawImage(img, 0, 0, thumbW, thumbH);
        thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.78);
      }
      return { width: w, height: h, aspectRatioLabel: computeAspectRatioLabel(w, h), thumbnailDataUrl };
    }
    if (kind === 'video') {
      const vid = await new Promise<HTMLVideoElement>((resolve, reject) => {
        const el = document.createElement('video');
        el.muted = true;
        el.playsInline = true;
        el.preload = 'metadata';
        const timer = window.setTimeout(() => reject(new Error('video thumb timeout')), 4000);
        el.onloadeddata = () => {
          try {
            el.currentTime = Math.min(0.2, Math.max(0, (el.duration || 0) * 0.1));
          } catch {
            window.clearTimeout(timer);
            resolve(el);
          }
        };
        el.onseeked = () => {
          window.clearTimeout(timer);
          resolve(el);
        };
        el.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('video decode failed'));
        };
        el.src = objUrl;
      });
      const w = vid.videoWidth;
      const h = vid.videoHeight;
      if (w > 0 && h > 0) {
        const thumbW = 240;
        const thumbH = Math.max(60, Math.min(320, Math.round(thumbW / Math.max(0.25, w / h))));
        const canvas = document.createElement('canvas');
        canvas.width = thumbW;
        canvas.height = thumbH;
        const ctx = canvas.getContext('2d');
        let thumbnailDataUrl: string | undefined;
        if (ctx) {
          ctx.drawImage(vid, 0, 0, thumbW, thumbH);
          thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.78);
        }
        return { width: w, height: h, aspectRatioLabel: computeAspectRatioLabel(w, h), thumbnailDataUrl };
      }
    }
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(objUrl);
  }
  return {};
}

interface MediaAssetRecord extends MediaAssetMeta {
  blob: Blob;
}

export class MediaStorageError extends Error {
  constructor(
    message: string,
    readonly kind: 'quota' | 'aborted' | 'unavailable' | 'blocked',
  ) {
    super(message);
    this.name = 'MediaStorageError';
  }
}

function toMediaStorageError(err: unknown, context: string): MediaStorageError {
  const domErr = err as { name?: string } | null | undefined;
  if (domErr?.name === 'QuotaExceededError') {
    return new MediaStorageError(
      `${context}: kuota penyimpanan browser penuh. Hapus proyek/versi yang tidak perlu atau ekspor proyek Anda (soft delete di Sampah belum mengurangi ruang).`,
      'quota',
    );
  }
  if (domErr?.name === 'AbortError') {
    return new MediaStorageError(
      `${context}: transaksi penyimpanan dibatalkan. Data lama tetap aman; silakan coba lagi.`,
      'aborted',
    );
  }
  return new MediaStorageError(
    `${context}: gagal mengakses penyimpanan browser (${err instanceof Error ? err.message : String(err)}).`,
    'unavailable',
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    let blockedFired = false;
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onblocked = () => {
      blockedFired = true;
      reject(
        new MediaStorageError(
          'Upgrade database media diblokir tab lain yang masih terbuka. Tutup tab lain lalu coba lagi.',
          'blocked',
        ),
      );
    };
    req.onsuccess = () => {
      if (blockedFired) {
        req.result.close();
        reject(new MediaStorageError('openDb: upgrade race resolved after blocked; retry', 'aborted'));
        return;
      }
      const db = req.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* persist() is best-effort */
  }
}

function detectKind(mimeType: string, name: string): 'video' | 'image' | 'model' {
  if (mimeType.startsWith('video/')) return 'video';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'webm', 'mov', 'm4v', 'avi'].includes(ext)) return 'video';
  if (['fbx', 'glb', 'gltf', 'obj'].includes(ext)) return 'model';
  return 'image';
}

/** Store a user-uploaded file. Returns the asset metadata (without blob). */
export async function saveMediaAsset(file: File, ctx?: LockContext): Promise<MediaAssetMeta> {
  return withCoordinationLock(
    'saveMediaAsset',
    async () => {
      await requestPersistentStorage();
      const kind = detectKind(file.type, file.name);
      const probed = await extractMediaThumbnailAndDims(file, kind);
      const rec: MediaAssetRecord = {
        id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        kind,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        addedAt: Date.now(),
        ...probed,
        blob: file,
      };
      const db = await openDb().catch((err) => {
        throw toMediaStorageError(err, 'saveMediaAsset');
      });
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(rec);
        await txDone(tx);
      } catch (err) {
        throw toMediaStorageError(err, `saveMediaAsset("${file.name}")`);
      } finally {
        db.close();
      }
      broadcastCrossTabEvent({ kind: 'media-changed', assetId: rec.id });
      const { blob: _blob, ...meta } = rec;
      return meta;
    },
    { requireLock: false, ctx },
  );
}

/** List all active (non-soft-deleted) assets (metadata only, no blobs). */
export async function listMediaAssets(): Promise<MediaAssetMeta[]> {
  const db = await openDb().catch((err) => {
    throw toMediaStorageError(err, 'listMediaAssets');
  });
  try {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    const recs: MediaAssetRecord[] = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as MediaAssetRecord[]);
      req.onerror = () => reject(req.error);
    });
    return recs.filter((r) => r.deletedAt == null).map(({ blob: _blob, ...meta }) => meta);
  } catch (err) {
    throw toMediaStorageError(err, 'listMediaAssets');
  } finally {
    db.close();
  }
}

/** List all soft-deleted assets in Trash (metadata only, newest deleted first). */
export async function listTrashedMediaAssets(): Promise<MediaAssetMeta[]> {
  const db = await openDb().catch((err) => {
    throw toMediaStorageError(err, 'listTrashedMediaAssets');
  });
  try {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    const recs: MediaAssetRecord[] = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as MediaAssetRecord[]);
      req.onerror = () => reject(req.error);
    });
    return recs
      .filter((r) => r.deletedAt != null)
      .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
      .map(({ blob: _blob, ...meta }) => meta);
  } catch (err) {
    throw toMediaStorageError(err, 'listTrashedMediaAssets');
  } finally {
    db.close();
  }
}

/** Get the full record (metadata + Blob) for an asset. */
export async function getMediaAssetRecord(assetId: string): Promise<MediaAssetRecord | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(assetId);
    const rec = await new Promise<MediaAssetRecord | undefined>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as MediaAssetRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    return rec ?? null;
  } finally {
    db.close();
  }
}

/** Get the raw Blob for an asset (for createObjectURL). */
export async function getMediaBlob(assetId: string): Promise<Blob | null> {
  const rec = await getMediaAssetRecord(assetId);
  return rec?.blob ?? null;
}

/** Resolve metadata + object URL in one IndexedDB read; caller must revoke objectUrl. */
export async function resolveMediaAsset(
  assetId: string,
): Promise<{ objectUrl: string; meta: MediaAssetMeta } | null> {
  const rec = await getMediaAssetRecord(assetId);
  if (!rec?.blob || rec.deletedAt != null) return null;
  const { blob, ...meta } = rec;
  return {
    objectUrl: URL.createObjectURL(blob),
    meta,
  };
}

/** Create an object URL for playback; caller must URL.revokeObjectURL it. */
export async function loadMediaObjectUrl(assetId: string): Promise<string | null> {
  const rec = await getMediaAssetRecord(assetId);
  if (!rec?.blob || rec.deletedAt != null) return null;
  return URL.createObjectURL(rec.blob);
}

/**
 * Soft-delete an asset by id (sets `deletedAt`, keeping Blob recoverable).
 * Permanent physical deletion and garbage collection are scheduled for Batch 2 (F-04).
 */
export async function deleteMediaAsset(assetId: string, ctx?: LockContext): Promise<void> {
  return withCoordinationLock(
    'deleteMediaAsset',
    async () => {
      const db = await openDb();
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const req = store.get(assetId);
        const rec = await new Promise<MediaAssetRecord | undefined>((resolve, reject) => {
          req.onsuccess = () => resolve(req.result as MediaAssetRecord | undefined);
          req.onerror = () => reject(req.error);
        });
        if (rec && rec.deletedAt == null) {
          store.put({ ...rec, deletedAt: Date.now() });
        }
        await txDone(tx);
      } catch (err) {
        throw toMediaStorageError(err, 'deleteMediaAsset');
      } finally {
        db.close();
      }
      broadcastCrossTabEvent({ kind: 'media-changed', assetId });
    },
    { requireLock: false, ctx },
  );
}

/** Restore a soft-deleted asset so it is active again in Media Library. */
export async function restoreMediaAsset(assetId: string, ctx?: LockContext): Promise<boolean> {
  return withCoordinationLock(
    'restoreMediaAsset',
    async () => {
      const db = await openDb().catch((err) => {
        throw toMediaStorageError(err, 'restoreMediaAsset');
      });
      let restored = false;
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const req = store.get(assetId);
        const rec = await new Promise<MediaAssetRecord | undefined>((resolve, reject) => {
          req.onsuccess = () => resolve(req.result as MediaAssetRecord | undefined);
          req.onerror = () => reject(req.error);
        });
        if (rec && rec.deletedAt != null) {
          const { deletedAt: _deletedAt, ...activeRec } = rec;
          store.put(activeRec);
          restored = true;
        }
        await txDone(tx);
      } catch (err) {
        throw toMediaStorageError(err, 'restoreMediaAsset');
      } finally {
        db.close();
      }
      if (restored) {
        broadcastCrossTabEvent({ kind: 'media-changed', assetId });
      }
      return restored;
    },
    { requireLock: false, ctx },
  );
}
