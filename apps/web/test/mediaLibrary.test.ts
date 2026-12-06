/**
 * Batch 2 tests — mediaLibrary quota/abort error handling, Trash listing,
 * restore retaining original ID + Blob, and retry after failure.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import 'fake-indexeddb/auto';
import {
  deleteMediaAsset,
  getMediaAssetRecord,
  listMediaAssets,
  listTrashedMediaAssets,
  MediaStorageError,
  restoreMediaAsset,
  saveMediaAsset,
} from '../src/lib/mediaLibrary';

beforeEach(async () => {
  const { indexedDB } = globalThis as unknown as { indexedDB: IDBFactory };
  const dbs = await indexedDB.databases();
  for (const d of dbs) {
    if (d.name === 'veldlux-media' && d.version) {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase('veldlux-media');
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      });
    }
  }
});

describe('mediaLibrary Trash & Restore (Batch 2)', () => {
  test('soft delete moves asset to Trash and restore preserves exact ID and Blob', async () => {
    const file = new File(['hello-video-bytes'], 'show.webm', { type: 'video/webm' });
    const meta = await saveMediaAsset(file);
    expect(meta.kind).toBe('video');

    await deleteMediaAsset(meta.id);
    expect(await listMediaAssets()).toHaveLength(0);
    const trashed = await listTrashedMediaAssets();
    expect(trashed).toHaveLength(1);
    expect(trashed[0].id).toBe(meta.id);
    expect(trashed[0].deletedAt).toBeGreaterThan(0);

    const ok = await restoreMediaAsset(meta.id);
    expect(ok).toBe(true);
    expect(await listTrashedMediaAssets()).toHaveLength(0);
    const active = await listMediaAssets();
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(meta.id);

    const rec = await getMediaAssetRecord(meta.id);
    expect(rec?.blob.size).toBe(file.size);
  });

  test('detects 3D model files as kind=model', async () => {
    const fbx = new File(['fbx-bytes'], 'venue.fbx', { type: 'application/octet-stream' });
    const meta = await saveMediaAsset(fbx);
    expect(meta.kind).toBe('model');
  });

  test('maps QuotaExceededError to MediaStorageError(quota) and allows retry', async () => {
    const file = new File(['abc'], 'retry.png', { type: 'image/png' });
    // Simulate a QuotaExceededError by temporarily wrapping IDBObjectStore.prototype.put
    const origPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function (...args: unknown[]) {
      if (shouldFail) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      return origPut.apply(this, args as [unknown, IDBValidKey?]);
    };

    try {
      await expect(saveMediaAsset(file)).rejects.toThrow(MediaStorageError);
      try {
        await saveMediaAsset(file);
        expect.unreachable();
      } catch (e) {
        expect((e as MediaStorageError).kind).toBe('quota');
      }

      // Free space and retry
      shouldFail = false;
      const meta = await saveMediaAsset(file);
      expect(meta.name).toBe('retry.png');
    } finally {
      IDBObjectStore.prototype.put = origPut;
    }
  });
});
