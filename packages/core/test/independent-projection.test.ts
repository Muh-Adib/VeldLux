import { describe, expect, test } from 'bun:test';
import {
  buildHeadCalibrationSpec,
  collectAllMediaReferences,
  createProjectFromPreset,
  detectSurfacesAndSlices,
  exportFlxJson,
  importFlxJson,
  isIndependentProjector,
  normalizePlayDockStep,
  packProjectorsForGpu,
  ProjectStore,
  resolveProjectorMediaSlots,
} from '../src/index';

describe('Wave 1 — Independent-First Projection Architecture & Optional Grouping', () => {
  test('createProjectFromPreset with startWithoutGroups starts with zero mandatory groups', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    expect(project.groups).toHaveLength(0);
    expect(project.projectors).toHaveLength(0);
  });

  test('ADD_PROJECTOR creates truly independent projectors with full slice and no implicit group', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));

    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'ind-1',
          name: 'Ind Wall 1',
          position: { x: 0, y: 3, z: -2 },
          targetSurface: 'north-wall',
          mediaMode: 'test-pattern',
        },
        {
          id: 'ind-2',
          name: 'Ind Floor 1',
          position: { x: 2, y: 4.5, z: 0 },
          mountMode: 'nadir',
          pitchDeg: -90,
          targetSurface: 'floor',
        },
      ],
    });

    const p = store.getState();
    expect(p.groups).toHaveLength(0);
    expect(p.projectors).toHaveLength(2);
    expect(isIndependentProjector(p.projectors[0], p.groups)).toBe(true);
    expect(isIndependentProjector(p.projectors[1], p.groups)).toBe(true);
    expect(p.projectors[0].groupId).toBe('');
    expect(p.projectors[0].slice).toEqual({
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: 0,
      edgeBlendRight: 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    });
    expect(p.projectors[0].mediaMode).toBe('test-pattern');
    expect(p.projectors[1].mountMode).toBe('nadir');
    expect(p.projectors[1].mediaMode).toBe('calibration-1to1');

    // Calibration spec uses projector metadata cleanly without needing a group
    const spec = buildHeadCalibrationSpec(p.projectors[0], 0);
    expect(spec.groupId).toBe('ind-1');
    expect(spec.prefix).toBe('IND WA');
  });

  test('detectSurfacesAndSlices leaves independent projectors ungrouped and full-frame', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const store = new ProjectStore(base);
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        { id: 'p-a', name: 'A', position: { x: -1, y: 3, z: 0 }, yawDeg: 0, pitchDeg: -5 },
        { id: 'p-b', name: 'B', position: { x: 1, y: 3, z: 0 }, yawDeg: 0, pitchDeg: -5 },
      ],
    });

    const cur = store.getState();
    const detected = detectSurfacesAndSlices(cur.groups, cur.projectors, cur.venue);
    expect(detected.groups).toHaveLength(0);
    expect(detected.projectors[0].groupId).toBe('');
    expect(detected.projectors[0].slice).toEqual({
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: 0,
      edgeBlendRight: 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    });
    expect(detected.projectors[1].groupId).toBe('');
    expect(detected.projectors[1].slice).toEqual({
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: 0,
      edgeBlendRight: 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    });
  });

  test('SET_PROJECTOR_MEDIA sets independent media and resolveProjectorMediaSlots deduplicates URLs within 12 slots', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        { id: 'p1', name: 'P1', position: { x: -2, y: 3, z: 0 } },
        { id: 'p2', name: 'P2', position: { x: 0, y: 3, z: 0 } },
        { id: 'p3', name: 'P3', position: { x: 2, y: 3, z: 0 } },
      ],
    });
    store.dispatch({
      type: 'SET_PROJECTOR_MEDIA',
      projectorId: 'p1',
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://shared-loop',
      mediaName: 'Shared Loop.mp4',
      mediaKind: 'video',
      fitMode: 'fit',
    });
    store.dispatch({
      type: 'SET_PROJECTOR_MEDIA',
      projectorId: 'p2',
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://shared-loop',
      mediaName: 'Shared Loop.mp4',
      mediaKind: 'video',
      fitMode: 'fill',
    });
    store.dispatch({
      type: 'SET_PROJECTOR_MEDIA',
      projectorId: 'p3',
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://unique-clip',
      mediaName: 'Unique Clip.mp4',
      mediaKind: 'video',
    });

    const p = store.getState();
    const { slots, headSlotMap } = resolveProjectorMediaSlots(p);
    // p1 and p2 share the same custom URL so they deduplicate to 1 slot, p3 gets a 2nd slot
    expect(headSlotMap.get('p1')).toBe(headSlotMap.get('p2'));
    expect(headSlotMap.get('p3')).not.toBe(headSlotMap.get('p1'));
    expect(slots).toHaveLength(2);

    const packed = packProjectorsForGpu(p);
    expect(packed.activeCount).toBe(3);

    // Referenced media is protected from accidental library purge
    const refs = collectAllMediaReferences({ currentProject: p });
    expect(refs.some((r) => r.assetId === 'shared-loop')).toBe(true);
    expect(refs.some((r) => r.assetId === 'unique-clip')).toBe(true);
  });

  test('Optional Grouping workflow: CREATE_GROUP_FROM_SELECTION (blend off default), REORDER, REMOVE, DELETE_GROUP restores independentBackup & supports undo/redo', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'head-1',
          name: 'Head 1',
          position: { x: -2, y: 3, z: 0 },
          mediaMode: 'custom-media',
          customMediaUrl: 'media-library://solo-1',
          mediaName: 'Solo1.png',
          mediaKind: 'image',
        },
        {
          id: 'head-2',
          name: 'Head 2',
          position: { x: 2, y: 3, z: 0 },
          mediaMode: 'test-pattern',
        },
      ],
    });

    // Optional grouping starts with blend OFF by default unless explicitly enabled
    store.dispatch({
      type: 'CREATE_GROUP_FROM_SELECTION',
      groupId: 'grp-wall',
      name: 'Wall Blend',
      orientation: 'wall-left',
      color: '#22d3ee',
      projectorIds: ['head-1', 'head-2'],
    });

    let state = store.getState();
    expect(state.groups).toHaveLength(1);
    expect(state.groups[0].blendEnabled).toBe(false);
    expect(state.projectors[0].groupId).toBe('grp-wall');
    expect(state.projectors[0].independentBackup?.customMediaUrl).toBe('media-library://solo-1');
    expect(state.projectors[1].groupId).toBe('grp-wall');

    // independentBackup asset reference stays protected while grouped
    expect(collectAllMediaReferences({ currentProject: state }).some((r) => r.assetId === 'solo-1')).toBe(true);

    // Reorder group members preserves explicit member sequence
    store.dispatch({
      type: 'REORDER_GROUP_MEMBERS',
      groupId: 'grp-wall',
      orderedProjectorIds: ['head-2', 'head-1'],
    });
    state = store.getState();
    expect(state.projectors.filter((p) => p.groupId === 'grp-wall').map((p) => p.id)).toEqual(['head-2', 'head-1']);

    // Remove one member back to independent
    store.dispatch({
      type: 'REMOVE_GROUP_MEMBERS',
      groupId: 'grp-wall',
      projectorIds: ['head-2'],
    });
    state = store.getState();
    const h2 = state.projectors.find((h) => h.id === 'head-2')!;
    expect(h2.groupId).toBe('');
    expect(h2.mediaMode).toBe('test-pattern');
    expect(h2.slice).toEqual({
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: 0,
      edgeBlendRight: 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    });

    // Add head-2 back and then delete entire group -> restores all members to independent (allows 0 groups!)
    store.dispatch({
      type: 'ADD_GROUP_MEMBERS',
      groupId: 'grp-wall',
      projectorIds: ['head-2'],
    });
    expect(store.getState().projectors.find((h) => h.id === 'head-2')?.groupId).toBe('grp-wall');

    store.dispatch({ type: 'DELETE_GROUP', groupId: 'grp-wall' });
    state = store.getState();
    expect(state.groups).toHaveLength(0);
    const h1 = state.projectors.find((h) => h.id === 'head-1')!;
    expect(h1.groupId).toBe('');
    expect(h1.mediaMode).toBe('custom-media');
    expect(h1.customMediaUrl).toBe('media-library://solo-1');
    expect(h1.slice).toEqual({
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: 0,
      edgeBlendRight: 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    });

    // Atomic undo brings group back cleanly; redo removes it again
    store.undo();
    expect(store.getState().groups).toHaveLength(1);
    expect(store.getState().projectors.every((h) => h.groupId === 'grp-wall')).toBe(true);
    store.redo();
    expect(store.getState().groups).toHaveLength(0);
    expect(store.getState().projectors.every((h) => h.groupId === '')).toBe(true);
  });

  test('Simulate workspace fail-closes new independent/group mutation commands as atomic no-ops', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({ type: 'ADD_PROJECTOR', projectors: [{ id: 'p1', name: 'P1', position: { x: 0, y: 3, z: 0 } }] });
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    const revBefore = store.getState().revision;

    store.dispatch({ type: 'ADD_PROJECTOR', projectors: [{ id: 'p2', name: 'P2', position: { x: 1, y: 3, z: 0 } }] });
    store.dispatch({ type: 'SET_PROJECTOR_MEDIA', projectorId: 'p1', mediaMode: 'test-pattern' });
    store.dispatch({
      type: 'CREATE_GROUP_FROM_SELECTION',
      groupId: 'g1',
      name: 'G1',
      orientation: 'wall-left',
      color: '#22d3ee',
      projectorIds: ['p1'],
    });
    store.dispatch({ type: 'UNGROUP_PROJECTORS', projectorIds: ['p1'] });
    store.dispatch({ type: 'ADD_GROUP_MEMBERS', groupId: 'g1', projectorIds: ['p1'] });
    store.dispatch({ type: 'REMOVE_GROUP_MEMBERS', groupId: 'g1', projectorIds: ['p1'] });
    store.dispatch({ type: 'REORDER_GROUP_MEMBERS', groupId: 'g1', orderedProjectorIds: ['p1'] });

    const after = store.getState();
    expect(after.revision).toBe(revBefore);
    expect(after.projectors).toHaveLength(1);
    expect(after.groups).toHaveLength(0);
    expect(after.projectors[0].mediaMode).toBe('calibration-1to1');
  });

  test('flx.json round-trip preserves explicit empty groups and independent head fields', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'ind-export',
          name: 'Ind Export',
          position: { x: 0, y: 3, z: -2 },
          mediaMode: 'custom-media',
          customMediaUrl: 'media-library://vid-99',
          mediaName: 'Loop99.mp4',
          mediaKind: 'video',
          fitMode: 'fit',
          targetSurface: 'south-wall',
        },
      ],
    });
    const raw = exportFlxJson(store.getState());
    const reimported = importFlxJson(raw, store.getState().venue);
    expect(reimported.groups).toHaveLength(0);
    expect(reimported.projectors).toHaveLength(1);
    expect(reimported.projectors[0].groupId).toBe('');
    expect(reimported.projectors[0].mediaMode).toBe('custom-media');
    expect(reimported.projectors[0].customMediaUrl).toBe('media-library://vid-99');
    expect(reimported.projectors[0].mediaName).toBe('Loop99.mp4');
    expect(reimported.projectors[0].fitMode).toBe('fit');
    expect(reimported.projectors[0].targetSurface).toBe('south-wall');
  });

  test('normalizePlayDockStep maps both new and legacy step IDs cleanly', () => {
    expect(normalizePlayDockStep('venue')).toBe('venue');
    expect(normalizePlayDockStep('outputs')).toBe('projectors');
    expect(normalizePlayDockStep('surfaces')).toBe('mapping');
    expect(normalizePlayDockStep('input')).toBe('mapping');
    expect(normalizePlayDockStep('soft-edge')).toBe('groups');
    expect(normalizePlayDockStep('masks')).toBe('refine');
    expect(normalizePlayDockStep('show')).toBe('show');
  });
});
