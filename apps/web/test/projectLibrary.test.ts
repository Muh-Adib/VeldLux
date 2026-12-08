/**
 * F-04 slice 1 tests — projectLibrary v2: versions store, Save As,
 * rename sync, snapshot validation, quota/abort error typing.
 *
 * Uses fake-indexeddb so the whole IndexedDB flow runs under `bun test`.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import 'fake-indexeddb/auto';
import {
  listProjectVersions,
  listProjects,
  listSavedProjectSnapshots,
  listTrashedProjects,
  loadProject,
  loadProjectVersion,
  ProjectStorageError,
  renameProject,
  restoreProjectVersion,
  restoreTrashedProject,
  saveProject,
  saveProjectAs,
  saveProjectVersion,
  saveProjectWithVersion,
  saveSnapshotAs,
  trashProject,
} from '../src/lib/projectLibrary';
import { validateProjectSnapshot } from '../src/lib/projectValidation';
import { canDeleteMediaAsset, collectAllMediaReferences } from '@veldlux/core';

const SNAP = (name: string) => ({ name, groups: [], projectors: [] });

beforeEach(async () => {
  // fake-indexeddb shares one global factory; delete both stores between tests.
  const { indexedDB } = globalThis as unknown as { indexedDB: IDBFactory };
  const dbs = await indexedDB.databases();
  for (const d of dbs) {
    if (d.name === 'veldlux-projects' && d.version) {
      // Recreate fresh: delete then reopen implicitly by next call.
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase('veldlux-projects');
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      });
    }
  }
});

describe('validateProjectSnapshot', () => {
  test('accepts a well-formed snapshot', () => {
    expect(validateProjectSnapshot(SNAP('Veld')).ok).toBe(true);
  });

  test('rejects non-object snapshots', () => {
    for (const bad of [null, 42, 'x', [], undefined]) {
      const r = validateProjectSnapshot(bad);
      expect(r.ok).toBe(false);
      expect(r.reason).toContain('JSON object');
    }
  });

  test('rejects missing / blank / overlong name', () => {
    expect(validateProjectSnapshot({}).ok).toBe(false);
    expect(validateProjectSnapshot({ name: '   ' }).ok).toBe(false);
    expect(validateProjectSnapshot({ name: 'x'.repeat(501) }).ok).toBe(false);
  });
});

describe('saveProject', () => {
  test('persists and lists a project with metadata', async () => {
    const meta = await saveProject('p1', 'First', SNAP('First'));
    expect(meta.id).toBe('p1');
    expect(meta.name).toBe('First');
    const all = await listProjects();
    expect(all).toHaveLength(1);
    expect(all[0].name).toBe('First');
  });

  test('throws typed invalid error on bad snapshot', async () => {
    await expect(saveProject('p2', 'bad', null)).rejects.toThrow(ProjectStorageError);
    try {
      await saveProject('p2', 'bad', { nope: true });
      expect.unreachable();
    } catch (e) {
      expect((e as ProjectStorageError).kind).toBe('invalid');
    }
  });
});

describe('renameProject — snapshot.name sync (F-04 fix)', () => {
  test('renames both record name and snapshot.name', async () => {
    await saveProject('r1', 'Old', SNAP('Old'));
    await renameProject('r1', 'New');
    const rec = await loadProject('r1');
    expect(rec?.name).toBe('New');
    expect((rec?.snapshot as { name: string }).name).toBe('New');
  });
});

describe('version history (veldlux-projects v2)', () => {
  test('save + list versions newest first', async () => {
    await saveProject('v1', 'Proj', SNAP('Proj'));
    await saveProjectVersion('v1', 'v0.1', SNAP('Proj'));
    await new Promise((r) => setTimeout(r, 5));
    await saveProjectVersion('v1', 'v0.2', SNAP('Proj'));
    const versions = await listProjectVersions('v1');
    expect(versions).toHaveLength(2);
    expect(versions[0].label).toBe('v0.2');
    expect(versions[1].label).toBe('v0.1');
    expect(versions[0]).not.toHaveProperty('snapshot');
  });

  test('load a specific version snapshot', async () => {
    await saveProject('v2', 'P', SNAP('P'));
    const v = await saveProjectVersion('v2', 'checkpoint', SNAP('P'));
    const loaded = await loadProjectVersion(v.id);
    expect(loaded?.label).toBe('checkpoint');
    expect((loaded?.snapshot as { name: string }).name).toBe('P');
    expect(await loadProjectVersion('missing:1:0')).toBeNull();
  });

  test('trashProject keeps versions and record (replaces destructive deleteProject)', async () => {
    await saveProject('d1', 'P', SNAP('P'));
    await saveProjectVersion('d1', 'v1', SNAP('P'));
    await trashProject('d1');
    // Non-destructive: versions and record survive the trash
    expect(await listProjectVersions('d1')).toHaveLength(1);
    expect(await loadProject('d1')).not.toBeNull();
    // But the project is hidden from the active list
    expect((await listProjects()).find((p) => p.id === 'd1')).toBeUndefined();
  });

  test('rejects invalid version snapshot', async () => {
    await expect(saveProjectVersion('v9', 'x', 'not-an-object')).rejects.toThrow(
      ProjectStorageError,
    );
  });
});

describe('saveProjectAs (F-04 Save As)', () => {
  test('duplicates snapshot under new id with new name and independent snapshot metadata', async () => {
    await saveProject('src', 'Original', SNAP('Original'));
    const copy = await saveProjectAs('src', 'copy-1', 'Copy');
    expect(copy.id).toBe('copy-1');
    expect(copy.name).toBe('Copy');
    const rec = await loadProject('copy-1');
    expect((rec?.snapshot as { id?: string; name: string }).id).toBe('copy-1');
    expect((rec?.snapshot as { name: string }).name).toBe('Copy');
    const srcRec = await loadProject('src');
    expect((srcRec?.snapshot as { name: string }).name).toBe('Original');
    const copyVersions = await listProjectVersions('copy-1');
    expect(copyVersions).toHaveLength(1);
    expect(copyVersions[0].label).toBe('Save As');
  });

  test('saveSnapshotAs creates independent copy from in-memory snapshot', async () => {
    const { meta, version } = await saveSnapshotAs('copy-2', 'Salinan Baru', SNAP('Lama'));
    expect(meta.id).toBe('copy-2');
    expect(meta.name).toBe('Salinan Baru');
    expect(version.projectId).toBe('copy-2');
    const rec = await loadProject('copy-2');
    expect((rec?.snapshot as { id?: string; name: string }).id).toBe('copy-2');
    expect((rec?.snapshot as { name: string }).name).toBe('Salinan Baru');
  });

  test('saveSnapshotAs is CREATE-ONLY: rejects destination ID collision without overwriting', async () => {
    await saveProject('existing-target', 'Proyek Asli', SNAP('Proyek Asli'));
    try {
      await saveSnapshotAs('existing-target', 'Penimpa', SNAP('Penimpa'));
      expect.unreachable();
    } catch (e) {
      expect((e as ProjectStorageError).kind).toBe('conflict');
      expect((e as ProjectStorageError).message).toContain('sudah dipakai');
    }
    // The original record is untouched
    const rec = await loadProject('existing-target');
    expect(rec?.name).toBe('Proyek Asli');
    expect((rec?.snapshot as { name: string }).name).toBe('Proyek Asli');
    expect(await listProjectVersions('existing-target')).toHaveLength(0);
  });

  test('fails cleanly on missing source', async () => {
    await expect(saveProjectAs('ghost', 'n', 'n')).rejects.toThrow(ProjectStorageError);
  });
});

describe('trashProject is non-destructive (senior-review P1 #1)', () => {
  test('trashed project keeps record + versions; restore brings it back; active list excludes it', async () => {
    await saveProjectWithVersion('tr-1', 'Riwayat Penting', SNAP('Riwayat Penting'), 'v1');
    const versionCountBefore = (await listProjectVersions('tr-1')).length;
    expect(versionCountBefore).toBe(1);

    await trashProject('tr-1');
    // Excluded from active list
    expect((await listProjects()).find((p) => p.id === 'tr-1')).toBeUndefined();
    // Appears in trash list with trashedAt
    const trashed = await listTrashedProjects();
    expect(trashed.find((p) => p.id === 'tr-1')?.trashedAt).toBeGreaterThan(0);
    // Record + snapshot still loadable (protection intact)
    const rec = await loadProject('tr-1');
    expect(rec?.name).toBe('Riwayat Penting');
    // Versions NOT deleted
    expect(await listProjectVersions('tr-1')).toHaveLength(versionCountBefore);
    // Media references from trashed project versions remain protected
    const savedSnaps = await listSavedProjectSnapshots();
    expect(savedSnaps.some((s) => s.id === 'tr-1')).toBe(true);

    await restoreTrashedProject('tr-1');
    expect((await listProjects()).find((p) => p.id === 'tr-1')).toBeDefined();
    expect(await listTrashedProjects()).toHaveLength(0);
  });

  test('loadProject fails CLOSED on corrupt snapshot but still tolerates fixable legacy name', async () => {
    const { indexedDB } = globalThis as unknown as { indexedDB: IDBFactory };

    // (a) LEGACY: structurally valid record missing name → fixable, loads with fallback
    await saveProject('legacy-no-name', 'Legacy', { name: 'Legacy', groups: [], projectors: [] });
    const dbA = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('veldlux-projects');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const txA = dbA.transaction('projects', 'readwrite');
    txA.objectStore('projects').put({
      id: 'legacy-no-name',
      name: 'Legacy',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      snapshot: { groups: [], projectors: [] }, // missing name → fixable
    });
    await new Promise((r) => (txA.oncomplete = r));
    dbA.close();
    const fixed = await loadProject('legacy-no-name');
    expect((fixed?.snapshot as { name: string }).name).toContain('legacy');

    // (b) CORRUPT: wrong-type venue → NOT fixable, throws typed 'corrupt'
    const dbB = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('veldlux-projects');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const txB = dbB.transaction('projects', 'readwrite');
    txB.objectStore('projects').put({
      id: 'corrupt-1',
      name: 'Rusak',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      snapshot: { name: 'Rusak', groups: 'bukan-array', projectors: [] },
    });
    await new Promise((r) => (txB.oncomplete = r));
    dbB.close();
    try {
      await loadProject('corrupt-1');
      expect.unreachable();
    } catch (e) {
      expect((e as ProjectStorageError).kind).toBe('corrupt');
      expect((e as ProjectStorageError).message).toContain('korup');
    }
  });
});

describe('v1 -> v2 migration, atomic save, restore & version ref protection', () => {
  test('migrates veldlux-projects v1 to v2 without losing legacy records', async () => {
    const { indexedDB } = globalThis as unknown as { indexedDB: IDBFactory };
    const db1 = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('veldlux-projects', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('projects', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db1.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      id: 'v1-proj-1',
      name: 'Legacy V1',
      createdAt: 1000,
      updatedAt: 2000,
      snapshot: { name: 'Legacy V1', groups: [], projectors: [] },
    });
    await new Promise((r) => (tx.oncomplete = r));
    db1.close();

    // Opening via projectLibrary upgrades to v2 in-place
    const list = await listProjects();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('v1-proj-1');
    expect(list[0].name).toBe('Legacy V1');
    const loaded = await loadProject('v1-proj-1');
    expect((loaded?.snapshot as { name: string }).name).toBe('Legacy V1');
    expect(await listProjectVersions('v1-proj-1')).toHaveLength(0);
  });

  test('saveProjectWithVersion + restoreProjectVersion preserves full history', async () => {
    const s1 = { ...SNAP('Show'), groups: [{ id: 'g1', name: 'Wall', orientation: 'custom', mediaMode: 'calibration-1to1', projectorIds: [] }], projectors: [] };
    const s2 = { ...SNAP('Show'), groups: [{ id: 'g1', name: 'Wall', orientation: 'custom', mediaMode: 'custom-media', mediaUrl: 'media-library://asset-v2', projectorIds: [] }], projectors: [] };

    const r1 = await saveProjectWithVersion('p-hist', 'Show', s1, 'v1', 'Initial');
    await new Promise((r) => setTimeout(r, 5));
    await saveProjectWithVersion('p-hist', 'Show', s2, 'v2', 'Added media');

    const restored = await restoreProjectVersion('p-hist', r1.version.id);
    expect((restored.project.snapshot as { groups: Array<{ mediaMode: string }> }).groups[0].mediaMode).toBe(
      'calibration-1to1',
    );
    expect(restored.restoredVersion.label).toContain('Restore:');

    // History now has 3 immutable entries (v1, v2, Restore: v1)
    const versions = await listProjectVersions('p-hist');
    expect(versions).toHaveLength(3);
  });

  test('listSavedProjectSnapshots protects media in older versions, venue.modelUrl, and floorPlan.imageUrl', async () => {
    const sWithModel = {
      name: 'VenueProj',
      groups: [
        {
          id: 'g1',
          name: 'Wall',
          orientation: 'custom',
          mediaMode: 'custom-media',
          mediaUrl: 'media-library://asset-old-version',
          projectorIds: [],
        },
      ],
      projectors: [],
      venue: {
        name: 'Hall A',
        modelUrl: 'media-library://asset-venue-fbx',
        floorPlan: { imageUrl: 'media-library://asset-floorplan' },
      },
    };
    const sNew = SNAP('VenueProj');
    await saveProjectWithVersion('p-ref', 'VenueProj', sWithModel, 'v1');
    await saveProjectWithVersion('p-ref', 'VenueProj', sNew, 'v2');

    const savedSnapshots = await listSavedProjectSnapshots();
    const refs = collectAllMediaReferences({ savedProjects: savedSnapshots });

    expect(canDeleteMediaAsset('asset-old-version', refs).allowed).toBe(false);
    expect(canDeleteMediaAsset('asset-venue-fbx', refs).allowed).toBe(false);
    expect(canDeleteMediaAsset('asset-floorplan', refs).allowed).toBe(false);
    expect(canDeleteMediaAsset('asset-unused', refs).allowed).toBe(true);
  });
});

describe('loadProject validation fallback', () => {
  test('patches legacy record missing snapshot.name via fallbackProjectName (fixable class)', async () => {
    await saveProject('legacy', 'Legacy', { name: 'Legacy', groups: [], projectors: [] });
    // Force a malformed inner name by direct IDB write.
    const { indexedDB } = globalThis as unknown as { indexedDB: IDBFactory };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('veldlux-projects');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      id: 'legacy',
      name: 'Legacy',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      snapshot: { groups: [], projectors: [] },
    });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
    const rec = await loadProject('legacy');
    expect(rec).not.toBeNull();
    expect((rec?.snapshot as { name: string }).name).toContain('legacy');
  });
});
