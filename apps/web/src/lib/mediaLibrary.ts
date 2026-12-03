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

const DB_NAME = 'veldlux-media';
const DB_VERSION = 1;
const STORE = 'assets';

export interface MediaAssetMeta {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'model';
  mimeType: string;
  sizeBytes: number;
  addedAt: number;
  deletedAt?: number;
}

interface MediaAssetRecord extends MediaAssetMeta {
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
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
export async function saveMediaAsset(file: File): Promise<MediaAssetMeta> {
  await requestPersistentStorage();
  const rec: MediaAssetRecord = {
    id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name,
    kind: detectKind(file.type, file.name),
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    addedAt: Date.now(),
    blob: file,
  };
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec);
    await txDone(tx);
  } finally {
    db.close();
  }
  const { blob: _blob, ...meta } = rec;
  return meta;
}

/** List all active (non-soft-deleted) assets (metadata only, no blobs). */
export async function listMediaAssets(): Promise<MediaAssetMeta[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    const recs: MediaAssetRecord[] = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as MediaAssetRecord[]);
      req.onerror = () => reject(req.error);
    });
    return recs.filter((r) => r.deletedAt == null).map(({ blob: _blob, ...meta }) => meta);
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
export async function deleteMediaAsset(assetId: string): Promise<void> {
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
  } finally {
    db.close();
  }
}

/** Restore a soft-deleted asset so it is active again in Media Library. */
export async function restoreMediaAsset(assetId: string): Promise<boolean> {
  const db = await openDb();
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
  } finally {
    db.close();
  }
  return restored;
}
