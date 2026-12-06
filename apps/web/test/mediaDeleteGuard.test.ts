import { describe, expect, it } from 'bun:test';
import { createMagicSplashPreset, toMediaLibraryRef } from '@veldlux/core';
import { readLocalDraftStatus, verifyAndDeleteMediaAsset } from '../src/lib/mediaDeleteGuard';
import {
  clearTabPresence,
  publishTabPresence,
  readActiveOtherTabs,
  TAB_PRESENCE_TTL_MS,
  withCoordinationLock,
  type LockManagerLike,
  type TabPresenceStorageLike,
} from '../src/lib/crossTabCoordinator';

function createMemoryStorage(): TabPresenceStorageLike {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

function createMutexLocks(): LockManagerLike {
  let tail: Promise<void> = Promise.resolve();
  return {
    request<T>(_name: string, _opts: { mode?: 'exclusive' | 'shared' }, cb: () => Promise<T>) {
      const next = tail.then(() => cb());
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}

const cleanTabs = () => ({ ok: true as const, tabs: [] });

describe('P1-01 & P1-02 fail-safe media deletion guard', () => {
  it('distinguishes ok, not-found, and corrupt/unreadable localStorage draft', () => {
    const okStore = { getItem: () => JSON.stringify({ id: 'p1' }) };
    const emptyStore = { getItem: () => null };
    const corruptStore = { getItem: () => '{bad-json' };
    const throwingStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };

    expect(readLocalDraftStatus(okStore, 'k').status).toBe('ok');
    expect(readLocalDraftStatus(emptyStore, 'k').status).toBe('not-found');
    expect(readLocalDraftStatus(corruptStore, 'k').status).toBe('error');
    expect(readLocalDraftStatus(throwingStore, 'k').status).toBe('error');
    expect(readLocalDraftStatus(null, 'k').status).toBe('error');
  });

  it('P1-01: blocks deletion when local draft is corrupt or unreadable', async () => {
    const project = createMagicSplashPreset();
    let deleteCalled = false;

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'unused-asset',
      localDraftKey: 'veldlux_draft',
      storage: { getItem: () => '{corrupt-json' },
      locks: createMutexLocks(),
      readOtherTabs: cleanTabs,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('draft lokal');
    expect(deleteCalled).toBe(false);
  });

  it('P1-01: blocks deletion when savedProjects verification throws', async () => {
    const project = createMagicSplashPreset();
    let deleteCalled = false;

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'unused-asset',
      localDraftKey: 'veldlux_draft',
      storage: { getItem: () => null },
      locks: createMutexLocks(),
      readOtherTabs: cleanTabs,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => {
        throw new Error('IDB blocked');
      },
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('IDB blocked');
    expect(deleteCalled).toBe(false);
  });

  it('P1-02: aborts deletion if project revision changes during async verification (LiveSync / concurrent assign)', async () => {
    let project = createMagicSplashPreset();
    let deleteCalled = false;

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-race',
      localDraftKey: 'veldlux_draft',
      storage: { getItem: () => null },
      locks: createMutexLocks(),
      readOtherTabs: cleanTabs,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => {
        project = {
          ...project,
          revision: project.revision + 1,
          groups: project.groups.map((g, idx) =>
            idx === 0
              ? { ...g, mediaMode: 'custom-media', mediaUrl: toMediaLibraryRef('asset-race') }
              : g,
          ),
        };
        return [];
      },
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('Proyek berubah');
    expect(deleteCalled).toBe(false);
  });

  it('deletes unused asset safely when all sources verify clean and revision is unchanged', async () => {
    const project = createMagicSplashPreset();
    const deletedIds: string[] = [];
    const invalidated: string[] = [];

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-free',
      localDraftKey: 'veldlux_draft',
      storage: { getItem: () => null },
      locks: createMutexLocks(),
      readOtherTabs: cleanTabs,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      listProjectVersions: async () => [],
      deleteAsset: async (id) => {
        deletedIds.push(id);
      },
      onInvalidated: (ref) => invalidated.push(ref),
    });

    expect(res.deleted).toBe(true);
    expect(deletedIds).toEqual(['asset-free']);
    expect(invalidated).toEqual([toMediaLibraryRef('asset-free')]);
  });

  it('rolls back soft-delete via restoreAsset if project revision changes during async delete', async () => {
    let project = createMagicSplashPreset();
    const softDeleted: string[] = [];
    const restored: string[] = [];
    const invalidated: string[] = [];

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-race-during-delete',
      localDraftKey: 'veldlux_draft',
      storage: { getItem: () => null },
      locks: createMutexLocks(),
      readOtherTabs: cleanTabs,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async (id) => {
        softDeleted.push(id);
        project = {
          ...project,
          revision: project.revision + 1,
          groups: project.groups.map((g, idx) =>
            idx === 0
              ? {
                  ...g,
                  mediaMode: 'custom-media',
                  mediaUrl: toMediaLibraryRef('asset-race-during-delete'),
                }
              : g,
          ),
        };
      },
      restoreAsset: async (id) => {
        restored.push(id);
        return true;
      },
      onInvalidated: (ref) => invalidated.push(ref),
    });

    expect(res.deleted).toBe(false);
    expect(res.rollbackFailed).toBeUndefined();
    expect(res.reason).toContain('dipulihkan');
    expect(softDeleted).toEqual(['asset-race-during-delete']);
    expect(restored).toEqual(['asset-race-during-delete']);
    expect(invalidated).toEqual([]);
  });
});

describe('Batch 2 cross-tab & LiveSync safety contract', () => {
  it('fails closed when Web Locks API is unavailable (requireLock=true)', async () => {
    const project = createMagicSplashPreset();
    let deleteCalled = false;

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-no-lock',
      localDraftKey: 'veldlux_draft',
      storage: createMemoryStorage(),
      locks: null,
      requireLock: true,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('Web Locks API');
    expect(deleteCalled).toBe(false);
  });

  it('fails closed when lock acquisition rejects', async () => {
    const project = createMagicSplashPreset();
    let deleteCalled = false;
    const failingLocks: LockManagerLike = {
      request: async () => {
        throw new Error('Lock aborted');
      },
    };

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-lock-fail',
      localDraftKey: 'veldlux_draft',
      storage: createMemoryStorage(),
      locks: failingLocks,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('Lock aborted');
    expect(deleteCalled).toBe(false);
  });

  it('protects assets referenced in project version history', async () => {
    const project = createMagicSplashPreset();
    const versionSnap = {
      ...createMagicSplashPreset(),
      groups: project.groups.map((g, idx) =>
        idx === 0
          ? { ...g, mediaMode: 'custom-media' as const, mediaUrl: toMediaLibraryRef('asset-in-v1') }
          : g,
      ),
    };
    let deleteCalled = false;

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-in-v1',
      localDraftKey: 'veldlux_draft',
      storage: createMemoryStorage(),
      locks: createMutexLocks(),
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      listProjectVersions: async () => [
        { id: 'v1', projectId: project.id, label: 'v1', snapshot: versionSnap },
      ],
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('Riwayat versi');
    expect(deleteCalled).toBe(false);
  });

  it('protects assets open/unsaved in another active browser tab and ignores expired dead tabs', async () => {
    const storage = createMemoryStorage();
    const tabAProject = createMagicSplashPreset();
    const tabBProject = {
      ...createMagicSplashPreset(),
      id: 'proj-tab-b',
      name: 'Tab B Show',
      groups: tabAProject.groups.map((g, idx) =>
        idx === 0
          ? { ...g, mediaMode: 'custom-media' as const, mediaUrl: toMediaLibraryRef('asset-tab-b') }
          : g,
      ),
    };
    const deadTabProject = {
      ...createMagicSplashPreset(),
      id: 'proj-dead',
      groups: tabAProject.groups.map((g, idx) =>
        idx === 0
          ? { ...g, mediaMode: 'custom-media' as const, mediaUrl: toMediaLibraryRef('asset-dead-tab') }
          : g,
      ),
    };

    const now = 1_700_000_000_000;
    publishTabPresence(tabBProject, storage, now - 2_000, 'tab-b');
    publishTabPresence(deadTabProject, storage, now - TAB_PRESENCE_TTL_MS - 5_000, 'tab-dead');

    const otherTabs = readActiveOtherTabs(storage, now, 'tab-a');
    expect(otherTabs.ok).toBe(true);
    if (otherTabs.ok) {
      // Suspended/throttled tabs keep protection: BOTH the fresh tab AND the
      // stale (heartbeat-expired) one still count as referencing. Only an
      // explicit unload (clearTabPresence) removes protection.
      expect(otherTabs.tabs).toHaveLength(2);
      const ids = otherTabs.tabs.map((t) => t.tabId).sort();
      expect(ids).toEqual(['tab-b', 'tab-dead']);
    }

    let deleteCalled = false;
    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-tab-b',
      localDraftKey: 'veldlux_draft',
      storage,
      locks: createMutexLocks(),
      readOtherTabs: () => readActiveOtherTabs(storage, now, 'tab-a'),
      getProjectState: () => ({ currentProject: tabAProject, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async () => {
        deleteCalled = true;
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.reason).toContain('Tab browser lain');
    expect(deleteCalled).toBe(false);

    // Explicit unload cleanup removes protection (simulates real tab termination)
    clearTabPresence(storage, 'tab-dead');
    clearTabPresence(storage, 'tab-b');
    const afterUnload = readActiveOtherTabs(storage, now, 'tab-a');
    expect(afterUnload.ok && afterUnload.tabs).toHaveLength(0);
  });

  it('serializes concurrent two-tab assign/save and delete under shared lock so no used asset is lost', async () => {
    const locks = createMutexLocks();
    const storage = createMemoryStorage();
    let tabAProject = createMagicSplashPreset();
    const tabBProject = createMagicSplashPreset();

    // Tab A acquires lock to assign & publish presence; Tab B tries to delete the same asset concurrently
    const opA = withCoordinationLock(
      'tabA-assign',
      async () => {
        await new Promise((r) => setTimeout(r, 15));
        tabAProject = {
          ...tabAProject,
          revision: tabAProject.revision + 1,
          groups: tabAProject.groups.map((g, idx) =>
            idx === 0
              ? {
                  ...g,
                  mediaMode: 'custom-media',
                  mediaUrl: toMediaLibraryRef('asset-concurrent'),
                }
              : g,
          ),
        };
        publishTabPresence(tabAProject, storage, Date.now(), 'tab-a');
      },
      { requireLock: true, locks },
    );

    let deletedInTabB = false;
    const opB = verifyAndDeleteMediaAsset({
      assetId: 'asset-concurrent',
      localDraftKey: 'veldlux_draft',
      storage,
      locks,
      readOtherTabs: () => readActiveOtherTabs(storage, Date.now(), 'tab-b'),
      getProjectState: () => ({ currentProject: tabBProject, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async () => {
        deletedInTabB = true;
      },
    });

    const [, resB] = await Promise.all([opA, opB]);
    expect(resB.deleted).toBe(false);
    expect(resB.reason).toContain('Tab browser lain');
    expect(deletedInTabB).toBe(false);
  });

  it('surfaces rollbackFailed=true when LiveSync bumps revision during delete and restoreAsset fails', async () => {
    let project = createMagicSplashPreset();

    const res = await verifyAndDeleteMediaAsset({
      assetId: 'asset-rollback-fail',
      localDraftKey: 'veldlux_draft',
      storage: createMemoryStorage(),
      locks: createMutexLocks(),
      readOtherTabs: cleanTabs,
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async () => {
        project = { ...project, revision: project.revision + 1 };
      },
      restoreAsset: async () => {
        throw new Error('IDB write aborted during rollback');
      },
    });

    expect(res.deleted).toBe(false);
    expect(res.rollbackFailed).toBe(true);
    expect(res.reason).toContain('KRITIS');
  });
});
