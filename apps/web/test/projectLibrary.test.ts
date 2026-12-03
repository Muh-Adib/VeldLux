/**
 * F-04 slice 1 tests — projectLibrary v2: versions store, Save As,
 * rename sync, snapshot validation, quota/abort error typing.
 *
 * Uses fake-indexeddb so the whole IndexedDB flow runs under `bun test`.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import 'fake-indexeddb/auto';
import {
  deleteProject,
  listProjectVersions,
  listProjects,
  loadProject,
  loadProjectVersion,
  ProjectStorageError,
  renameProject,
  saveProject,
  saveProjectAs,
  saveProjectVersion,
} from '../src/lib/projectLibrary';
import { validateProjectSnapshot } from '../src/lib/projectValidation';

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

  test('deleteProject removes project and its versions', async () => {
    await saveProject('d1', 'P', SNAP('P'));
    await saveProjectVersion('d1', 'v1', SNAP('P'));
    await deleteProject('d1');
    expect(await listProjectVersions('d1')).toHaveLength(0);
    expect(await loadProject('d1')).toBeNull();
  });

  test('rejects invalid version snapshot', async () => {
    await expect(saveProjectVersion('v9', 'x', 'not-an-object')).rejects.toThrow(
      ProjectStorageError,
    );
  });
});

describe('saveProjectAs (F-04 Save As)', () => {
  test('duplicates snapshot under new id with new name', async () => {
    await saveProject('src', 'Original', SNAP('Original'));
    const copy = await saveProjectAs('src', 'copy-1', 'Copy');
    expect(copy.id).toBe('copy-1');
    expect(copy.name).toBe('Copy');
    const rec = await loadProject('copy-1');
    expect((rec?.snapshot as { name: string }).name).toBe('Original');
    expect(await loadProject('src')).not.toBeNull();
  });

  test('fails cleanly on missing source', async () => {
    await expect(saveProjectAs('ghost', 'n', 'n')).rejects.toThrow(ProjectStorageError);
  });
});

describe('loadProject validation fallback', () => {
  test('patches legacy record missing snapshot.name via fallbackProjectName', async () => {
    await saveProject('legacy', 'Legacy', { name: 'Legacy', groups: [] });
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
      snapshot: { groups: [] },
    });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
    const rec = await loadProject('legacy');
    expect(rec).not.toBeNull();
    expect((rec?.snapshot as { name: string }).name).toContain('legacy');
  });
});
