/**
 * Regression tests for storage-integrity review findings verified REAL at
 * a17df4d (adversarial verification, 2026-12-03):
 * - F1 P1: preset factories reused hardcoded ids -> Ctrl+S overwrote another
 *   saved project and merged version history.
 * - F2 P1: validateProjectSnapshot accepted snapshots missing groups/
 *   projectors (or with null elements) -> studio render crash (runQcAudit)
 *   after REPLACE_PROJECT, blank screen.
 * - F3 P2: withCoordinationLock rewrapped typed body errors (quota/conflict)
 *   as CoordinationLockError('failed').
 * - F4 P2: save/restore-version dropped trashedAt -> silently un-trashed.
 * - F5 P2: readActiveOtherTabs deleted very-stale presence during read; the
 *   delete guard's second read lost the tab's references.
 * - F6 P2: renameProject wrote overlong names -> loadProject fail-closed.
 * - F7 was STALE (Sampah tab already implemented at a17df4d) — covered by
 *   existing trash tests.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import 'fake-indexeddb/auto';
import {
  listProjectVersions,
  listProjects,
  listTrashedProjects,
  loadProject,
  ProjectStorageError,
  renameProject,
  restoreProjectVersion,
  saveProject,
  saveProjectVersion,
  saveProjectWithVersion,
  saveSnapshotAs,
  trashProject,
} from '../src/lib/projectLibrary';
import { validateProjectSnapshot, validateProjectName } from '../src/lib/projectValidation';
import {
  readActiveOtherTabs,
  TAB_PRESENCE_TTL_MS,
  withCoordinationLock,
  type TabPresenceStorageLike,
} from '../src/lib/crossTabCoordinator';
import { createMagicSplashPreset, createProjectFromPreset, ProjectStore } from '@veldlux/core';

const SNAP = (name: string) => ({ name, groups: [], projectors: [] });

beforeEach(async () => {
  const { indexedDB } = globalThis as unknown as { indexedDB: IDBFactory };
  const dbs = await indexedDB.databases();
  for (const d of dbs) {
    if (d.name === 'veldlux-projects') {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase('veldlux-projects');
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      });
    }
  }
});

describe('F1: preset instance ids are unique', () => {
  test('two New Project instances never share a persistence key', () => {
    const a = createProjectFromPreset('blank-studio');
    const b = createProjectFromPreset('blank-studio');
    expect(a.id).not.toBe(b.id);
  });

  test('two Open Sample instances never share a persistence key', () => {
    const a = createMagicSplashPreset();
    const b = createMagicSplashPreset();
    expect(a.id).not.toBe(b.id);
  });

  test('saving two successive blank-studio projects keeps both records', async () => {
    const a = createProjectFromPreset('blank-studio');
    await saveProjectWithVersion(a.id, a.name, { ...a, venue: a.venue }, 'Rev 1');
    const b = createProjectFromPreset('blank-studio');
    await saveProjectWithVersion(b.id, b.name, { ...b, venue: b.venue }, 'Rev 1');
    const all = await listProjects();
    expect(all.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
  });

  test('preset instances remain studio-usable (runQcAudit safe)', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio'));
    expect(() => store.runQcAudit()).not.toThrow();
  });
});

describe('F2: structural validation is fail-closed', () => {
  test('rejects snapshot missing groups/projectors', () => {
    const r = validateProjectSnapshot({ name: 'X' });
    expect(r.ok).toBe(false);
    expect(r.fixable).toBeUndefined();
  });

  test('rejects null array elements', () => {
    expect(validateProjectSnapshot({ name: 'X', groups: [null], projectors: [] }).ok).toBe(false);
    expect(validateProjectSnapshot({ name: 'X', groups: [], projectors: [null] }).ok).toBe(false);
    expect(validateProjectSnapshot({ name: 'X', groups: ['nope'], projectors: [] }).ok).toBe(false);
  });

  test('still accepts well-formed snapshots and legacy missing-name', () => {
    expect(validateProjectSnapshot(SNAP('Veld')).ok).toBe(true);
    const legacy = validateProjectSnapshot({ groups: [], projectors: [] });
    expect(legacy.ok).toBe(false);
    expect(legacy.fixable).toBe('missing-name');
  });
});

describe('F3: typed errors survive the cross-tab lock', () => {
  test('quota error thrown in body keeps class and kind (locks present)', async () => {
    class QuotaError extends Error {
      constructor() {
        super('quota exceeded');
      }
    }
    const fakeLocks = {
      request: (_n: string, _o: unknown, cb: () => Promise<void>) => cb(),
    };
    let caught: unknown = null;
    await withCoordinationLock(
      'test',
      async () => {
        throw new ProjectStorageError('saveProject: quota exceeded', 'quota');
      },
      { locks: fakeLocks as never },
    ).catch((e) => {
      caught = e;
    });
    expect(caught).toBeInstanceOf(ProjectStorageError);
    expect((caught as ProjectStorageError).kind).toBe('quota');
  });

  test('lock-acquisition failure is still rewrapped (fail-closed)', async () => {
    const failingLocks = {
      request: () => Promise.reject(new Error('Lock aborted')),
    };
    await expect(
      withCoordinationLock('test', async () => 1, { locks: failingLocks as never }),
    ).rejects.toThrow('Lock aborted');
  });

  test('validateProjectName gates rename and Save As lengths', () => {
    expect(validateProjectName('ok')).toBeNull();
    expect(validateProjectName('   ')).toContain('blank');
    expect(validateProjectName('x'.repeat(501))).toContain('500');
    expect(validateProjectName(42 as unknown)).toContain('string');
  });

  test('renameProject rejects overlong names with typed invalid error', async () => {
    await saveProject('f6', 'Proj', SNAP('Proj'));
    await expect(renameProject('f6', 'x'.repeat(600))).rejects.toMatchObject({ kind: 'invalid' });
  });

  test('saveSnapshotAs rejects overlong names with typed invalid error', async () => {
    await expect(saveSnapshotAs('f6b', 'x'.repeat(600), SNAP('X'))).rejects.toMatchObject({
      kind: 'invalid',
    });
  });
});

describe('F4: trash state survives saves and version restores', () => {
  test('saveProjectWithVersion on a trashed project does NOT un-trash it', async () => {
    await saveProject('a1', 'Proj A', SNAP('Proj A'));
    await trashProject('a1');
    await saveProjectWithVersion('a1', 'Proj A', SNAP('Proj A'), 'Rev 2');
    expect((await listProjects()).map((p) => p.id)).not.toContain('a1');
    expect((await listTrashedProjects()).map((p) => p.id)).toContain('a1');
  });

  test('restoreProjectVersion on a trashed project does NOT resurrect it', async () => {
    await saveProject('b1', 'Proj B', SNAP('Proj B'));
    const v = await saveProjectVersion('b1', 'Rev 1', SNAP('Proj B'));
    await trashProject('b1');
    await restoreProjectVersion('b1', v.id);
    expect((await listProjects()).map((p) => p.id)).not.toContain('b1');
    expect((await listTrashedProjects()).map((p) => p.id)).toContain('b1');
    // history still grew
    expect((await listProjectVersions('b1')).length).toBe(2);
  });

  test('saveProject on a trashed project does NOT un-trash it', async () => {
    await saveProject('c1', 'Proj C', SNAP('Proj C'));
    await trashProject('c1');
    await saveProject('c1', 'Proj C', SNAP('Proj C'));
    expect((await listProjects()).map((p) => p.id)).not.toContain('c1');
  });
});

describe('F5: presence reads are side-effect free', () => {
  test('very-stale record survives repeated reads (delete guard reads twice)', () => {
    const m = new Map<string, string>();
    const storage: TabPresenceStorageLike = {
      get length() {
        return m.size;
      },
      key: (i) => Array.from(m.keys())[i] ?? null,
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
      removeItem: (k) => void m.delete(k),
    };
    const now = 1_000_000;
    const record = {
      tabId: 'tab-stale',
      updatedAt: now - TAB_PRESENCE_TTL_MS * 3 - 1000,
      projectId: 'p1',
      projectName: 'P1',
      revision: 1,
      snapshot: { name: 'P1', groups: [], projectors: [] },
    };
    storage.setItem('veldlux:tab-presence:tab-stale', JSON.stringify(record));
    const r1 = readActiveOtherTabs(storage, now, 'tab-self');
    expect(r1.ok && r1.tabs.length === 1).toBe(true);
    const r2 = readActiveOtherTabs(storage, now, 'tab-self');
    // The second read (delete guard's otherTabsAfter) must still see the tab.
    expect(r2.ok && r2.tabs.length === 1).toBe(true);
    expect(m.has('veldlux:tab-presence:tab-stale')).toBe(true);
  });
});

describe('F6: overlong names never reach persistence', () => {
  test('loadProject stays openable after a legal rename round-trip', async () => {
    await saveProject('d1', 'Proj D', SNAP('Proj D'));
    await renameProject('d1', 'Renamed D');
    const rec = await loadProject('d1');
    expect(rec?.name).toBe('Renamed D');
    expect((rec?.snapshot as { name?: string }).name).toBe('Renamed D');
  });
});
