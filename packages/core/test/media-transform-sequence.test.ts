import { describe, expect, test } from 'bun:test';
import {
  collectProjectMediaReferences,
  computeMediaUvParams,
  createProjectFromPreset,
  exportFlxJson,
  GPU_PARAM_TEXELS_PER_ROW,
  importFlxJson,
  packProjectorsForGpu,
  ProjectStore,
  transformCanvasUv,
} from '../src';

describe('MediaTransform, GPU Fit/Fill/Stretch Packing, Per-Projector/Group Media Sequences & Cue Sequencing', () => {
  test('computeMediaUvParams & transformCanvasUv match exact analytical letterbox (fit), cover (fill), pan, scale, and 90-deg rotation', () => {
    // 1. Default stretch -> identity mapping [0..1]
    const idParams = computeMediaUvParams('stretch', 16 / 9, undefined, 4 / 3);
    expect(idParams.effScaleU).toBeCloseTo(1, 5);
    expect(idParams.effScaleV).toBeCloseTo(1, 5);
    expect(transformCanvasUv(0.5, 0.5, idParams)).toEqual({ u: 0.5, v: 0.5, inside: true });
    expect(transformCanvasUv(0.05, 0.95, idParams).inside).toBe(true);

    // 2. Fit mode: wide 2:1 source into 1:1 target -> full width (1.0), half height (0.5) with black bars at top/bottom
    const fitWide = computeMediaUvParams('fit', 1.0, undefined, 2.0);
    expect(fitWide.effScaleU).toBeCloseTo(1.0, 5);
    expect(fitWide.effScaleV).toBeCloseTo(0.5, 5);
    expect(transformCanvasUv(0.5, 0.1, fitWide).inside).toBe(false); // letterbox bar
    expect(transformCanvasUv(0.5, 0.5, fitWide)).toEqual({ u: 0.5, v: 0.5, inside: true });
    expect(transformCanvasUv(0.5, 0.9, fitWide).inside).toBe(false); // letterbox bar

    // 3. Fill mode: wide 2:1 source into 1:1 target -> full height (1.0), 2.0 width (cropped left/right, center fills)
    const fillWide = computeMediaUvParams('fill', 1.0, undefined, 2.0);
    expect(fillWide.effScaleU).toBeCloseTo(2.0, 5);
    expect(fillWide.effScaleV).toBeCloseTo(1.0, 5);
    expect(transformCanvasUv(0.05, 0.5, fillWide).inside).toBe(true);
    expect(transformCanvasUv(0.95, 0.5, fillWide).inside).toBe(true);

    // 4. Pan right by +0.25 and scale down to 0.5x -> canvas center (0.5, 0.5) falls at source (0.5 - 0.5 = 0)
    const panScale = computeMediaUvParams('stretch', 1.0, {
      offsetX: 0.25,
      offsetY: 0,
      scaleX: 0.5,
      scaleY: 0.5,
    });
    const ptAtImageCenter = transformCanvasUv(0.75, 0.5, panScale);
    expect(ptAtImageCenter.inside).toBe(true);
    expect(ptAtImageCenter.u).toBeCloseTo(0.5, 4);
    expect(transformCanvasUv(0.1, 0.5, panScale).inside).toBe(false);

    // 5. 90-degree rotation maps top-center (0.5, 0.75) to left/right side
    const rot90 = computeMediaUvParams('stretch', 1.0, { rotationDeg: 90 });
    const rPt = transformCanvasUv(0.5, 0.75, rot90);
    expect(rPt.u).toBeCloseTo(0.75, 4);
    expect(rPt.v).toBeCloseTo(0.5, 4);
  });

  test('packProjectorsForGpu writes Texels 12..13 independently per head even when sharing the same media URL', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'p-left',
          name: 'PJ-Left',
          position: { x: -2, y: 3.4, z: 0 },
          mountMode: 'nadir',
          pitchDeg: -90,
          mediaMode: 'custom-media',
          customMediaUrl: 'media-library://shared-tex',
          fitMode: 'fit',
          mediaTransform: { offsetX: -0.2, offsetY: 0.1, scaleX: 0.8, scaleY: 0.8, rotationDeg: 0 },
        },
        {
          id: 'p-right',
          name: 'PJ-Right',
          position: { x: 2, y: 3.4, z: 0 },
          mountMode: 'nadir',
          pitchDeg: -90,
          mediaMode: 'custom-media',
          customMediaUrl: 'media-library://shared-tex',
          fitMode: 'stretch',
          mediaTransform: { offsetX: 0.35, offsetY: -0.15, scaleX: 1.4, scaleY: 1.4, rotationDeg: 0 },
        },
      ],
    });

    const aspects = new Map<string, number>([['media-library://shared-tex', 2.0]]);
    const packed = packProjectorsForGpu(store.getState(), undefined, aspects);
    const data = packed.paramTexture.image.data as unknown as Float32Array;
    const stride = GPU_PARAM_TEXELS_PER_ROW * 4;

    // Head 0 (fit, 2.0 src vs 16/10=1.6 target -> scaleU=0.8, scaleV=(1.6/2.0)*0.8=0.64)
    expect(data[0 * stride + 48]).toBeCloseTo(0.8, 3);
    expect(data[0 * stride + 49]).toBeCloseTo(0.64, 3);
    expect(data[0 * stride + 50]).toBeCloseTo(-0.2, 3);
    expect(data[0 * stride + 51]).toBeCloseTo(0.1, 3);

    // Head 1 (stretch, scale=1.4, offset=(0.35, -0.15))
    expect(data[1 * stride + 48]).toBeCloseTo(1.4, 3);
    expect(data[1 * stride + 49]).toBeCloseTo(1.4, 3);
    expect(data[1 * stride + 50]).toBeCloseTo(0.35, 3);
    expect(data[1 * stride + 51]).toBeCloseTo(-0.15, 3);
  });

  test('ProjectStore media transform, media sequence, cue sequence, group backup, Simulate lock, media refs & FLX round-trip', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'p1',
          name: 'PJ-01',
          position: { x: -2, y: 3.4, z: 0 },
          mountMode: 'nadir',
          pitchDeg: -90,
          mediaMode: 'custom-media',
          customMediaUrl: 'media-library://img-1',
          mediaName: 'Art1.png',
          mediaKind: 'image',
        },
        {
          id: 'p2',
          name: 'PJ-02',
          position: { x: 2, y: 3.4, z: 0 },
          mountMode: 'nadir',
          pitchDeg: -90,
        },
      ],
    });

    // 1. Projector media transform + undo/redo
    store.dispatch({
      type: 'SET_PROJECTOR_MEDIA_TRANSFORM',
      projectorId: 'p1',
      transform: { offsetX: 0.22, scaleX: 1.5, scaleY: 1.5 },
    });
    expect(store.getState().projectors[0]?.mediaTransform?.offsetX).toBeCloseTo(0.22, 3);
    store.undo();
    expect(store.getState().projectors[0]?.mediaTransform).toBeUndefined();
    store.redo();
    expect(store.getState().projectors[0]?.mediaTransform?.scaleX).toBeCloseTo(1.5, 3);

    // 2. Grouping -> deleting group restores independentBackup including mediaTransform!
    store.dispatch({
      type: 'CREATE_GROUP_FROM_SELECTION',
      groupId: 'grp-1',
      name: 'Wall Group',
      orientation: 'custom',
      color: '#22d3ee',
      projectorIds: ['p1', 'p2'],
    });
    store.dispatch({
      type: 'SET_GROUP_MEDIA_TRANSFORM',
      groupId: 'grp-1',
      transform: { offsetY: -0.18, scaleX: 0.75, scaleY: 0.75 },
    });
    expect(store.getState().groups[0]?.mediaTransform?.offsetY).toBeCloseTo(-0.18, 3);

    store.dispatch({
      type: 'SET_GROUP_MEDIA_SEQUENCE',
      groupId: 'grp-1',
      sequence: {
        loop: true,
        autoPlay: false,
        activeIndex: 0,
        items: [
          {
            id: 's1',
            mediaMode: 'custom-media',
            mediaUrl: 'media-library://vid-a',
            mediaName: 'ClipA.webm',
            mediaKind: 'video',
            durationSec: 5,
            fitMode: 'fill',
          },
          {
            id: 's2',
            mediaMode: 'custom-media',
            mediaUrl: 'media-library://img-b',
            mediaName: 'StillB.png',
            mediaKind: 'image',
            durationSec: 8,
            fitMode: 'fit',
            mediaTransform: { offsetX: 0.1, offsetY: -0.1, scaleX: 0.9, scaleY: 0.9 },
          },
        ],
      },
    });
    expect(store.getState().groups[0]?.mediaUrl).toBe('media-library://vid-a');
    store.dispatch({ type: 'STEP_MEDIA_SEQUENCE', targetKind: 'group', targetId: 'grp-1', delta: 1 });
    expect(store.getState().groups[0]?.mediaUrl).toBe('media-library://img-b');
    expect(store.getState().groups[0]?.fitMode).toBe('fit');
    expect(store.getState().groups[0]?.mediaTransform?.offsetX).toBeCloseTo(0.1, 3);

    // 3. Independent projector sequence + Show Cues + media reference retention
    store.dispatch({
      type: 'SET_PROJECTOR_MEDIA_SEQUENCE',
      projectorId: 'p1',
      sequence: {
        loop: false,
        autoPlay: true,
        activeIndex: 0,
        items: [
          {
            id: 'ps1',
            mediaMode: 'custom-media',
            mediaUrl: 'media-library://solo-seq-1',
            mediaName: 'Solo1.png',
            mediaKind: 'image',
            durationSec: 4,
          },
          {
            id: 'ps2',
            mediaMode: 'custom-media',
            mediaUrl: 'media-library://solo-seq-2',
            mediaName: 'Solo2.png',
            mediaKind: 'image',
            durationSec: 4,
          },
        ],
      },
    });
    store.dispatch({
      type: 'UPSERT_CUE',
      cue: {
        id: 'cue-1',
        name: 'Cue 1',
        fadeSec: 1.5,
        holdSec: 6,
        ambientLux: 10,
        fogDensity: 0,
        layoutBrightness: 1,
        groupMediaStates: {
          'grp-1': {
            mediaMode: 'custom-media',
            mediaUrl: 'media-library://cue-grp-asset',
            mediaName: 'CueGrp.png',
            mediaKind: 'image',
            fitMode: 'stretch',
          },
        },
      },
    });

    const refs = collectProjectMediaReferences(store.getState()).map((r) => r.assetId);
    expect(refs).toContain('vid-a');
    expect(refs).toContain('img-b');
    expect(refs).toContain('solo-seq-1');
    expect(refs).toContain('solo-seq-2');
    expect(refs).toContain('cue-grp-asset');

    // 4. Simulate mode blocks edits (transform/sequence/reorder) while allowing STEP_MEDIA_SEQUENCE & TRIGGER_CUE
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    const revBeforeBlocked = store.getState().revision;
    store.dispatch({ type: 'SET_GROUP_MEDIA_TRANSFORM', groupId: 'grp-1', transform: { offsetX: 0.9 } });
    expect(store.getState().revision).toBe(revBeforeBlocked);

    // Stepping sequence IS allowed in Simulate mode, without adding undo spam when recordUndo: false
    const undoBeforeTick = store.canUndo();
    store.dispatch({
      type: 'STEP_MEDIA_SEQUENCE',
      targetKind: 'projector',
      targetId: 'p1',
      delta: 1,
      recordUndo: false,
    });
    expect(store.getState().projectors[0]?.customMediaUrl).toBe('media-library://solo-seq-2');
    expect(store.canUndo()).toBe(undoBeforeTick);

    store.dispatch({ type: 'TRIGGER_CUE', id: 'cue-1', recordUndo: false });
    expect(store.getState().groups[0]?.mediaUrl).toBe('media-library://cue-grp-asset');

    // 5. Return to Design, FLX round-trip & ungroup restores independentBackup.mediaTransform
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'design' });
    const flx = exportFlxJson(store.getState());
    const reimported = importFlxJson(flx, store.getState().venue);
    expect(reimported.groups[0]?.mediaSequence?.items).toHaveLength(2);
    expect(reimported.projectors[0]?.mediaSequence?.items).toHaveLength(2);
    expect(reimported.cues?.[0]?.holdSec).toBe(6);

    store.dispatch({ type: 'DELETE_GROUP', groupId: 'grp-1' });
    const restoredP1 = store.getState().projectors.find((p) => p.id === 'p1')!;
    expect(restoredP1.groupId).toBe('');
    expect(restoredP1.mediaTransform?.scaleX).toBeCloseTo(1.5, 3);
  });
});
