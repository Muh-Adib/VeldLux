import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  getVenueMeshBuffers,
  GPU_PARAM_TEXELS_PER_ROW,
  importFlxJson,
  MAX_GPU_TEXTURE_SLOTS,
  packProjectorsForGpu,
  ProjectStore,
  registerVenueMeshBuffers,
  resolveProjectorMediaSlots,
  UNMAPPED_MEDIA_SLOT,
} from '../src/index';

describe('Issue #4 & Review P1/P2 — GPU Media Capacity, 6x6 Static Atlas & Live Video Slots', () => {
  test('30 unique independent static PNG images fit cleanly within 11 direct + 6x6 static atlas (slots 0..10, 12..30) with zero overflow', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: Array.from({ length: 30 }, (_, idx) => ({
        id: `st-${idx + 1}`,
        name: `ST-${String(idx + 1).padStart(2, '0')}`,
        position: { x: -8 + (idx % 6) * 3, y: 3.5, z: -4 + Math.floor(idx / 6) * 2 },
        mountMode: 'nadir' as const,
        pitchDeg: -90,
        mediaMode: 'custom-media' as const,
        customMediaUrl: `media-library://static-art-${idx + 1}`,
        mediaName: `Art-${idx + 1}.png`,
        mediaKind: 'image' as const,
      })),
    });

    const project = store.getState();
    const res = resolveProjectorMediaSlots(project);
    expect(res.staticAtlasGrid).toBe(6);
    expect(res.slots).toHaveLength(11);
    expect(res.atlasSlots).toHaveLength(19);
    expect(res.capacityExceeded).toBe(false);
    expect(res.maxSlots).toBe(47);
    expect(res.uniqueSourcesRequired).toBe(30);
    expect(res.unmappedProjectorIds).toEqual([]);

    for (let i = 0; i < 11; i++) {
      expect(res.headSlotMap.get(`st-${i + 1}`)).toBe(i);
    }
    for (let i = 11; i < 30; i++) {
      expect(res.headSlotMap.get(`st-${i + 1}`)).toBe(12 + (i - 11));
    }

    const packed = packProjectorsForGpu(project);
    expect(packed.activeCount).toBe(30);
    const stride = GPU_PARAM_TEXELS_PER_ROW * 4;
    const paramData = packed.paramTexture.image.data as unknown as Float32Array;
    expect(paramData[10 * stride + 44]).toBe(10);
    expect(paramData[11 * stride + 44]).toBe(12);
    expect(paramData[29 * stride + 44]).toBe(30);
  });

  test('13 unique independent custom-media VIDEO sources map 0..11 cleanly and mark 13th as UNMAPPED_MEDIA_SLOT (-1) without aliasing', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: Array.from({ length: 13 }, (_, idx) => ({
        id: `pj-${idx + 1}`,
        name: `PJ-${String(idx + 1).padStart(2, '0')}`,
        position: { x: -6 + idx, y: 3.5, z: 0 },
        mountMode: 'nadir' as const,
        pitchDeg: -90,
        mediaMode: 'custom-media' as const,
        customMediaUrl: `media-library://asset-${idx + 1}`,
        mediaName: `Clip-${idx + 1}.webm`,
        mediaKind: 'video' as const,
      })),
    });

    const project = store.getState();
    const res = resolveProjectorMediaSlots(project);
    expect(res.staticAtlasGrid).toBe(0);
    expect(res.slots).toHaveLength(MAX_GPU_TEXTURE_SLOTS);
    expect(res.capacityExceeded).toBe(true);
    expect(res.maxSlots).toBe(12);
    expect(res.uniqueSourcesRequired).toBe(13);
    expect(res.unmappedProjectorIds).toEqual(['pj-13']);
    expect(res.unmappedGroupIds).toEqual([]);

    for (let i = 0; i < 12; i++) {
      expect(res.headSlotMap.get(`pj-${i + 1}`)).toBe(i);
    }
    expect(res.headSlotMap.get('pj-13')).toBe(UNMAPPED_MEDIA_SLOT);

    // GPU param DataTexture must write -1 (never idx % 12 or 0) for unmapped head row
    const packed = packProjectorsForGpu(project);
    expect(packed.activeCount).toBe(13);
    const stride = GPU_PARAM_TEXELS_PER_ROW * 4;
    const paramData = packed.paramTexture.image.data as unknown as Float32Array;
    expect(paramData[11 * stride + 44]).toBe(11);
    expect(paramData[12 * stride + 44]).toBe(-1);
  });

  test('mixed 12 live videos + 2 static PNGs uses static atlas (max 11 live videos -> 12th video = -1) while static PNGs fit in atlas', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        ...Array.from({ length: 12 }, (_, idx) => ({
          id: `vid-${idx + 1}`,
          name: `VID-${idx + 1}`,
          position: { x: -6 + idx, y: 3.5, z: -2 },
          mediaMode: 'custom-media' as const,
          customMediaUrl: `media-library://vid-${idx + 1}`,
          mediaKind: 'video' as const,
        })),
        ...Array.from({ length: 2 }, (_, idx) => ({
          id: `img-${idx + 1}`,
          name: `IMG-${idx + 1}`,
          position: { x: -1 + idx * 2, y: 3.5, z: 2 },
          mediaMode: 'custom-media' as const,
          customMediaUrl: `media-library://img-${idx + 1}`,
          mediaKind: 'image' as const,
        })),
      ],
    });

    const res = resolveProjectorMediaSlots(store.getState());
    expect(res.staticAtlasGrid).toBe(6);
    expect(res.maxVideoSlots).toBe(11);
    expect(res.capacityExceeded).toBe(true);
    expect(res.unmappedProjectorIds).toEqual(['vid-12']);
    expect(res.headSlotMap.get('vid-11')).toBe(10);
    expect(res.headSlotMap.get('vid-12')).toBe(UNMAPPED_MEDIA_SLOT);
    expect(res.headSlotMap.get('img-1')).toBe(12);
    expect(res.headSlotMap.get('img-2')).toBe(13);
  });

  test('48 unique static PNG sources exceed 47 total (11 direct + 36 atlas) and mark 48th as -1', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: Array.from({ length: 48 }, (_, idx) => ({
        id: `s48-${idx + 1}`,
        name: `S48-${idx + 1}`,
        position: { x: -5 + (idx % 10), y: 3.5, z: Math.floor(idx / 10) },
        mediaMode: 'custom-media' as const,
        customMediaUrl: `media-library://s48-${idx + 1}`,
        mediaKind: 'image' as const,
      })),
    });

    const res = resolveProjectorMediaSlots(store.getState());
    expect(res.capacityExceeded).toBe(true);
    expect(res.unmappedProjectorIds).toEqual(['s48-48']);
    expect(res.headSlotMap.get('s48-47')).toBe(47);
    expect(res.headSlotMap.get('s48-48')).toBe(UNMAPPED_MEDIA_SLOT);
  });

  test('>12 active ScreenGroups map first 12 to 0..11 and mark 13th group member as UNMAPPED_MEDIA_SLOT (-1)', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.groups = Array.from({ length: 13 }, (_, idx) => ({
      id: `grp-${idx + 1}`,
      name: `Group ${idx + 1}`,
      orientation: 'wall-left' as const,
      color: '#38bdf8',
      blendEnabled: false,
      blendCurve: 's-curve' as const,
      mediaMode: 'custom-media' as const,
      mediaUrl: `media-library://grp-clip-${idx + 1}`,
      mediaName: `Grp-${idx + 1}.mp4`,
      mediaKind: 'video' as const,
      fitMode: 'stretch' as const,
    }));

    const store = new ProjectStore(base);
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: Array.from({ length: 13 }, (_, idx) => ({
        id: `gpj-${idx + 1}`,
        name: `GPJ-${idx + 1}`,
        groupId: `grp-${idx + 1}`,
        position: { x: -6 + idx, y: 3, z: 0 },
      })),
    });

    const project = store.getState();
    const res = resolveProjectorMediaSlots(project);
    expect(res.slots).toHaveLength(12);
    expect(res.capacityExceeded).toBe(true);
    expect(res.unmappedGroupIds).toEqual(['grp-13']);
    expect(res.unmappedProjectorIds).toEqual(['gpj-13']);
    expect(res.headSlotMap.get('gpj-1')).toBe(0);
    expect(res.headSlotMap.get('gpj-12')).toBe(11);
    expect(res.headSlotMap.get('gpj-13')).toBe(UNMAPPED_MEDIA_SLOT);
  });

  test('empty groups and powered-off projectors never steal GPU slots from 12 active independent heads', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.groups = Array.from({ length: 5 }, (_, idx) => ({
      id: `empty-grp-${idx + 1}`,
      name: `Empty ${idx + 1}`,
      orientation: 'wall-left' as const,
      color: '#94a3b8',
      blendEnabled: false,
      blendCurve: 's-curve' as const,
      mediaMode: 'test-pattern' as const,
      fitMode: 'stretch' as const,
    }));

    const store = new ProjectStore(base);
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        ...Array.from({ length: 12 }, (_, idx) => ({
          id: `act-${idx + 1}`,
          name: `ACT-${idx + 1}`,
          position: { x: -5 + idx, y: 3.2, z: 0 },
          power: true,
          mediaMode: 'custom-media' as const,
          customMediaUrl: `media-library://active-${idx + 1}`,
          mediaKind: 'image' as const,
        })),
        {
          id: 'off-1',
          name: 'OFF-1',
          position: { x: 0, y: 3.2, z: 2 },
          power: false,
          mediaMode: 'custom-media' as const,
          customMediaUrl: 'media-library://inactive-only',
          mediaKind: 'image' as const,
        },
      ],
    });

    const res = resolveProjectorMediaSlots(store.getState());
    expect(res.slots).toHaveLength(12);
    expect(res.capacityExceeded).toBe(false);
    expect(res.unmappedProjectorIds).toEqual([]);
    for (let i = 0; i < 12; i++) {
      expect(res.headSlotMap.get(`act-${i + 1}`)).toBe(i);
    }
    expect(res.headSlotMap.get('off-1')).toBe(UNMAPPED_MEDIA_SLOT);
  });

  test('getVenueMeshBuffers returns a referentially stable array across reads (Review P1-1)', () => {
    registerVenueMeshBuffers('venue-cache-stability-test', [
      {
        layerId: 'layer-a',
        name: 'Layer A',
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      },
    ]);
    const ref1 = getVenueMeshBuffers('venue-cache-stability-test');
    const ref2 = getVenueMeshBuffers('venue-cache-stability-test');
    expect(ref1).not.toBeNull();
    expect(ref1).toBe(ref2);
  });

  test('ADD_PROJECTOR preserves explicit valid groupId and defaults unknown/omitted groupId to empty string (Review P1-3)', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: false });
    const validGroupId = base.groups[0]!.id;
    const store = new ProjectStore(base);

    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        { id: 'grouped-head', name: 'Grouped Head', groupId: validGroupId, position: { x: 0, y: 3, z: 0 } },
        { id: 'unknown-head', name: 'Unknown Group Head', groupId: 'non-existent', position: { x: 1, y: 3, z: 0 } },
        { id: 'omitted-head', name: 'Omitted Group Head', position: { x: 2, y: 3, z: 0 } },
      ],
    });

    const heads = store.getState().projectors;
    expect(heads.find((h) => h.id === 'grouped-head')?.groupId).toBe(validGroupId);
    expect(heads.find((h) => h.id === 'unknown-head')?.groupId).toBe('');
    expect(heads.find((h) => h.id === 'omitted-head')?.groupId).toBe('');
  });

  test('importFlxJson maps blendGroupId: null to empty string instead of "null" (Review P2-4)', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const imported = importFlxJson(
      {
        name: 'Legacy Null Group Test',
        blendGroups: {},
        objects: {
          'legacy-1': {
            id: 'legacy-1',
            type: 'projector',
            name: 'Legacy Head',
            blendGroupId: null,
            position: { x: 0, y: 3, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
          },
        },
      },
      base.venue,
    );

    expect(imported.projectors).toHaveLength(1);
    expect(imported.projectors[0]!.groupId).toBe('');
  });

  test('blank-studio layer-2d-floor triangles have CCW upward geometric normal matching attribute normals (0, 1, 0)', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const floorBuf = getVenueMeshBuffers(project.venue.id)?.find((b) => b.layerId === 'layer-2d-floor');
    expect(floorBuf).toBeDefined();
    expect(floorBuf!.positions.length).toBeGreaterThanOrEqual(9);
    for (let i = 0; i < floorBuf!.positions.length; i += 9) {
      const ax = floorBuf!.positions[i]!;
      const ay = floorBuf!.positions[i + 1]!;
      const az = floorBuf!.positions[i + 2]!;
      const bx = floorBuf!.positions[i + 3]!;
      const by = floorBuf!.positions[i + 4]!;
      const bz = floorBuf!.positions[i + 5]!;
      const cx = floorBuf!.positions[i + 6]!;
      const cy = floorBuf!.positions[i + 7]!;
      const cz = floorBuf!.positions[i + 8]!;
      // (b - a) x (c - a) y-component
      const e1x = bx - ax;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2z = cz - az;
      const crossY = e1z * e2x - e1x * e2z;
      expect(ay).toBeCloseTo(0, 5);
      expect(by).toBeCloseTo(0, 5);
      expect(cy).toBeCloseTo(0, 5);
      expect(crossY).toBeGreaterThan(0);
      expect(floorBuf!.normals[i + 1]).toBeCloseTo(1, 5);
      expect(floorBuf!.normals[i + 4]).toBeCloseTo(1, 5);
      expect(floorBuf!.normals[i + 7]).toBeCloseTo(1, 5);
    }
  });

  test('mixed active groups + independent VIDEO heads pack 12 slots cleanly and mark 13th video as UNMAPPED_MEDIA_SLOT (-1), while mixed images expand via static atlas', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.groups = Array.from({ length: 4 }, (_, idx) => ({
      id: `mix-grp-${idx + 1}`,
      name: `Mix Group ${idx + 1}`,
      orientation: 'wall-left' as const,
      color: '#38bdf8',
      blendEnabled: false,
      blendCurve: 's-curve' as const,
      mediaMode: 'custom-media' as const,
      mediaUrl: `media-library://mix-grp-${idx + 1}`,
      mediaName: `MixGrp-${idx + 1}.webm`,
      mediaKind: 'video' as const,
      fitMode: 'stretch' as const,
    }));

    const store = new ProjectStore(base);
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        ...Array.from({ length: 4 }, (_, idx) => ({
          id: `grp-pj-${idx + 1}`,
          name: `GRP-PJ-${idx + 1}`,
          groupId: `mix-grp-${idx + 1}`,
          position: { x: -4 + idx, y: 3, z: 0 },
        })),
        ...Array.from({ length: 8 }, (_, idx) => ({
          id: `ind-${idx + 1}`,
          name: `IND-${idx + 1}`,
          position: { x: -4 + idx, y: 3.5, z: 1.5 },
          mountMode: 'nadir' as const,
          pitchDeg: -90,
          mediaMode: 'custom-media' as const,
          customMediaUrl: `media-library://ind-art-${idx + 1}`,
          mediaName: `IndArt-${idx + 1}.webm`,
          mediaKind: 'video' as const,
        })),
      ],
    });

    const fit12 = resolveProjectorMediaSlots(store.getState());
    expect(fit12.slots).toHaveLength(12);
    expect(fit12.capacityExceeded).toBe(false);
    expect(fit12.uniqueSourcesRequired).toBe(12);
    expect(fit12.unmappedProjectorIds).toEqual([]);
    for (let i = 1; i <= 4; i++) expect(fit12.headSlotMap.get(`grp-pj-${i}`)).toBe(i - 1);
    for (let i = 1; i <= 8; i++) expect(fit12.headSlotMap.get(`ind-${i}`)).toBe(3 + i);

    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'ind-9',
          name: 'IND-9',
          position: { x: 4.5, y: 3.5, z: 1.5 },
          mountMode: 'nadir' as const,
          pitchDeg: -90,
          mediaMode: 'custom-media' as const,
          customMediaUrl: 'media-library://ind-art-9',
          mediaName: 'IndArt-9.webm',
          mediaKind: 'video' as const,
        },
      ],
    });

    const overflow13 = resolveProjectorMediaSlots(store.getState());
    expect(overflow13.slots).toHaveLength(12);
    expect(overflow13.capacityExceeded).toBe(true);
    expect(overflow13.uniqueSourcesRequired).toBe(13);
    expect(overflow13.unmappedProjectorIds).toEqual(['ind-9']);
    expect(overflow13.headSlotMap.get('ind-9')).toBe(UNMAPPED_MEDIA_SLOT);
    for (let i = 1; i <= 4; i++) expect(overflow13.headSlotMap.get(`grp-pj-${i}`)).toBe(i - 1);
    for (let i = 1; i <= 8; i++) expect(overflow13.headSlotMap.get(`ind-${i}`)).toBe(3 + i);
  });

  test('shared customMediaUrl deduplicates to 1 slot while preserving fitMode/patternOverlay, and calibration-1to1 gets a distinct slot', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'shared-fit',
          name: 'Shared-Fit',
          position: { x: -2, y: 3.5, z: 0 },
          mountMode: 'nadir' as const,
          pitchDeg: -90,
          mediaMode: 'custom-media' as const,
          customMediaUrl: 'media-library://shared-art',
          mediaName: 'SharedArt.png',
          mediaKind: 'image' as const,
          fitMode: 'fit' as const,
          patternOverlay: 'grid' as const,
        },
        {
          id: 'shared-fill',
          name: 'Shared-Fill',
          position: { x: 0, y: 3.5, z: 0 },
          mountMode: 'nadir' as const,
          pitchDeg: -90,
          mediaMode: 'custom-media' as const,
          customMediaUrl: 'media-library://shared-art',
          mediaName: 'SharedArt.png',
          mediaKind: 'image' as const,
          fitMode: 'fill' as const,
          patternOverlay: 'none' as const,
        },
        {
          id: 'calib-leftover-url',
          name: 'Calib-Leftover',
          position: { x: 2, y: 3.5, z: 0 },
          mountMode: 'nadir' as const,
          pitchDeg: -90,
          mediaMode: 'calibration-1to1' as const,
          customMediaUrl: 'media-library://shared-art',
          mediaName: 'SharedArt.png',
          mediaKind: 'image' as const,
        },
      ],
    });

    const project = store.getState();
    const res = resolveProjectorMediaSlots(project);
    expect(res.slots).toHaveLength(2);
    expect(res.uniqueSourcesRequired).toBe(2);
    expect(res.capacityExceeded).toBe(false);

    const sharedSlotA = res.headSlotMap.get('shared-fit');
    const sharedSlotB = res.headSlotMap.get('shared-fill');
    const calibSlot = res.headSlotMap.get('calib-leftover-url');
    expect(sharedSlotA).toBe(0);
    expect(sharedSlotB).toBe(0);
    expect(calibSlot).toBe(1);
    expect(calibSlot).not.toBe(sharedSlotA);

    const pA = project.projectors.find((p) => p.id === 'shared-fit')!;
    const pB = project.projectors.find((p) => p.id === 'shared-fill')!;
    expect(pA.fitMode).toBe('fit');
    expect(pB.fitMode).toBe('fill');

    const packed = packProjectorsForGpu(project);
    const stride = GPU_PARAM_TEXELS_PER_ROW * 4;
    const paramData = packed.paramTexture.image.data as unknown as Float32Array;
    expect(paramData[0 * stride + 44]).toBe(0);
    expect(paramData[0 * stride + 46]).toBe(2); // grid
    expect(paramData[1 * stride + 44]).toBe(0);
    expect(paramData[1 * stride + 46]).toBe(0); // none
    expect(paramData[2 * stride + 44]).toBe(1);
  });
});
