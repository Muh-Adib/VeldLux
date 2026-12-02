import { describe, expect, it } from 'bun:test';
import { createMagicSplashPreset, toMediaLibraryRef } from '@veldlux/core';
import { readLocalDraftStatus, verifyAndDeleteMediaAsset } from '../src/lib/mediaDeleteGuard';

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
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => {
        // Simulate MCP LiveSync or concurrent assign bumping revision while IDB is reading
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
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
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
      getProjectState: () => ({ currentProject: project, undoSnapshots: [] }),
      listSavedProjects: async () => [],
      deleteAsset: async (id) => {
        softDeleted.push(id);
        // Simulate MCP LiveSync assigning the asset while IndexedDB soft-delete is in flight
        project = {
          ...project,
          revision: project.revision + 1,
          groups: project.groups.map((g, idx) =>
            idx === 0
              ? { ...g, mediaMode: 'custom-media', mediaUrl: toMediaLibraryRef('asset-race-during-delete') }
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
    expect(res.reason).toContain('dipulihkan');
    expect(softDeleted).toEqual(['asset-race-during-delete']);
    expect(restored).toEqual(['asset-race-during-delete']);
    expect(invalidated).toEqual([]);
  });
});
