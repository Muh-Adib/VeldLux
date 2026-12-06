import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  assignShowMedia,
  auditVideoPlayback,
  createMagicSplashPreset,
  createVideoTransport,
  detectAdditionalObjects,
  loadVenueFrom3DAsset,
  mergeBucketForNode,
  missingShowMediaSurfaces,
  parseFbxHeadless,
  parseObjHeadless,
  pauseVideo,
  playVideo,
  planPillarResponse,
  planThreeSurfaceMapping,
  SAMPLE_SHOW_MEDIA,
  seekVideo,
  summarizeAdditionalObjects,
  summarizeObjMerge,
  syncVideos,
  tickVideos,
  toggleVideo,
  withHeadlessImageShim,
  type ScreenGroup,
  type VeldLuxProject,
} from '../src/index';

function makeGroups(): ScreenGroup[] {
  return [
    { id: 'g1', name: 'Dinding Kanan', orientation: 'wall-right', color: '#38bdf8', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'fill' },
    { id: 'g2', name: 'Dinding Kiri', orientation: 'wall-left', color: '#a78bfa', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'fill' },
    { id: 'g3', name: 'Lantai Interior', orientation: 'floor', color: '#22d3ee', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'fill' },
  ];
}

describe('VeldLux Show Media (real video support)', () => {
  test('assignShowMedia maps LOOPING KANAN/KIRI/Floor.mp4 to the three main surfaces', () => {
    const groups = assignShowMedia(makeGroups());
    const kanan = groups.find((g) => g.orientation === 'wall-right')!;
    const kiri = groups.find((g) => g.orientation === 'wall-left')!;
    const lantai = groups.find((g) => g.orientation === 'floor')!;

    expect(kanan.mediaUrl).toBe(SAMPLE_SHOW_MEDIA[0].url);
    expect(kanan.mediaKind).toBe('video');
    expect(kanan.mediaMode).toBe('custom-media');
    expect(kanan.mediaName).toBe('LOOPING KANAN.mp4');
    expect(kiri.mediaUrl).toBe(SAMPLE_SHOW_MEDIA[1].url);
    expect(kiri.mediaKind).toBe('video');
    expect(lantai.mediaUrl).toBe(SAMPLE_SHOW_MEDIA[2].url);
    expect(lantai.mediaKind).toBe('video');

    // Every one of the three main surfaces got media: nothing missing.
    expect(missingShowMediaSurfaces(groups)).toEqual([]);
  });

  test('video transport: play/pause/seek/loop and tick advance with wrapping', () => {
    let s = createVideoTransport('show.mp4', { duration: 10 });
    expect(s.playing).toBe(false);
    s = playVideo(s);
    expect(s.playing).toBe(true);
    s = tickVideos([s], 4)[0];
    expect(s.currentTime).toBeCloseTo(4, 5);
    s = tickVideos([s], 7)[0];
    // loop wraps at duration 10
    expect(s.currentTime).toBeCloseTo(1, 5);
    s = pauseVideo(s);
    expect(tickVideos([s], 5)[0].currentTime).toBeCloseTo(1, 5);
    s = seekVideo(s, 9.5);
    expect(s.currentTime).toBeCloseTo(9.5, 5);
    s = toggleVideo(s);
    expect(s.playing).toBe(true);
  });

  test('syncVideos aligns all surfaces to the leader timeline', () => {
    const a = { ...createVideoTransport('a.mp4', { duration: 10 }), playing: true, currentTime: 3 };
    const b = { ...createVideoTransport('b.mp4', { duration: 10 }), playing: false, currentTime: 0 };
    const synced = syncVideos([a, b]);
    expect(synced[1].currentTime).toBe(3);
    expect(synced[1].playing).toBe(true);
    expect(synced[1].loop).toBe(true);
  });

  test('auditVideoPlayback passes only when every video group plays at readyState >= 2', () => {
    const groups = assignShowMedia(makeGroups());
    const bad = groups.map(() => createVideoTransport('x.mp4', { duration: 5 }));
    const badAudit = auditVideoPlayback(groups, bad);
    expect(badAudit.passed).toBe(false);
    expect(badAudit.errors.length).toBeGreaterThan(0);

    const good = groups
      .filter((g) => g.mediaUrl)
      .map((g) => ({
        ...createVideoTransport(g.mediaUrl!, { duration: 5, label: g.mediaName }),
        playing: true,
        readyState: 2,
        loop: true,
      }));
    const ok = auditVideoPlayback(groups, good);
    expect(ok.passed).toBe(true);
    expect(ok.totalVideos).toBe(3);
    expect(ok.playingCount).toBe(3);
    expect(ok.errors).toEqual([]);
  });
});

describe('Additional interior objects (KOLOM/PINTU/KOMPONEN_ISI/ASEMU) response', () => {
  // PRIMARY: deterministic synthetic fixture checked into the repo — runs on
  // every clean checkout (senior-review remediation; the Sample Project Test/
  // asset is OPTIONAL multi-asset QA and is skipped there, not here).
  const fixturePath = resolve(import.meta.dir, 'fixtures/column-room.obj');
  // OPTIONAL: real multi-asset sample (local-only; never committed).
  const samplePath = resolve(
    import.meta.dir,
    '../../../Sample Project Test/Sample 2/wahana_3d_v3_m.obj',
  );

  test('detectAdditionalObjects finds synthetic fixture columns and reports a strategy note', async () => {
    const file = Bun.file(fixturePath);
    expect(await file.exists()).toBe(true);
    const venue: VeldLuxProject['venue'] = await loadVenueFrom3DAsset(
      await file.arrayBuffer(),
      'column-room.obj',
    );

    const objects = detectAdditionalObjects(venue);
    const columns = objects.filter((o) => o.kind === 'column');
    // Fixture defines exactly 4 KOLOM_* pillars
    expect(columns.length).toBe(4);
    for (const c of columns) {
      expect(c.heightM).toBeGreaterThan(0);
      expect(c.isObstacle).toBe(true);
      expect(c.note.length).toBeGreaterThan(10);
    }
    const summary = summarizeAdditionalObjects(venue);
    expect(summary.total).toBe(objects.length);
    expect(summary.summary).toContain('tiang');
  });

  test('planPillarResponse builds wrap groups, cross heads, and feathered masks on synthetic fixture', async () => {
    const file = Bun.file(fixturePath);
    const venue: VeldLuxProject['venue'] = await loadVenueFrom3DAsset(
      await file.arrayBuffer(),
      'column-room.obj',
    );

    const plan = planThreeSurfaceMapping(venue);
    const response = planPillarResponse(venue, plan.heads, {
      floorGroupId: plan.floorGroupId,
      yRig: plan.yRig,
    });
    const columns = detectAdditionalObjects(venue).filter((o) => o.kind === 'column');
    expect(response.wrapGroups.length).toBe(columns.length);
    expect(response.crossHeads.length).toBe(columns.length);
    for (const g of response.wrapGroups) {
      expect(g.canvasShape).toBe('cylinder');
      expect(g.orientation).toBe('custom');
    }
    for (const head of response.crossHeads) {
      expect(head.mountMode).toBe('nadir');
      expect(head.pitchDeg).toBe(-90);
    }
    // Feathered masks exist for at least some heads (columns inside wall frustums)
    const maskCount = Object.values(response.masksByHeadId).flat().length;
    expect(maskCount).toBeGreaterThan(0);
    for (const masks of Object.values(response.masksByHeadId)) {
      for (const m of masks) {
        expect(m.featherPct).toBeGreaterThan(0);
        expect(m.points.length).toBe(4);
        for (const p of m.points) {
          expect(p.u).toBeGreaterThanOrEqual(0);
          expect(p.u).toBeLessThanOrEqual(1);
          expect(p.v).toBeGreaterThanOrEqual(0);
          expect(p.v).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(response.summary).toContain('tiang');
  });

  test('OPTIONAL multi-asset sample QA: real Sample 2 asset behaves like the fixture (skipped when sample not present)', async () => {
    const file = Bun.file(samplePath);
    if (!(await file.exists())) {
      // Deterministic skip with an explicit reason — the fixture tests above
      // already cover the logic on a clean checkout.
      expect('Sample Project Test/Sample 2 not present in this checkout').toContain('Sample');
      return;
    }
    const venue: VeldLuxProject['venue'] = await loadVenueFrom3DAsset(
      await file.arrayBuffer(),
      'wahana_3d_v3_m.obj',
    );
    const objects = detectAdditionalObjects(venue);
    const columns = objects.filter((o) => o.kind === 'column');
    expect(columns.length).toBeGreaterThan(0);
    for (const c of columns) {
      expect(c.heightM).toBeGreaterThan(0);
      expect(c.isObstacle).toBe(true);
    }
    const plan = planThreeSurfaceMapping(venue);
    const response = planPillarResponse(venue, plan.heads, {
      floorGroupId: plan.floorGroupId,
      yRig: plan.yRig,
    });
    expect(response.wrapGroups.length).toBe(columns.length);
  });
});

describe('Headless FBX loading & large OBJ merging', () => {
  test('withHeadlessImageShim provides an inert document then removes it', () => {
    expect((globalThis as { document?: unknown }).document).toBeUndefined();
    const result = withHeadlessImageShim(() => {
      const doc = (globalThis as { document?: { createElement: (t: string) => unknown } }).document!;
      const img = doc.createElement('img') as { src: string; width: number };
      img.src = 'texture.png';
      return img.src;
    });
    expect(result).toBe('texture.png');
    expect((globalThis as { document?: unknown }).document).toBeUndefined();
  });

  test('parseObjHeadless + summarizeObjMerge folds thousands of anonymous parts into semantic buckets', () => {
    const parts: string[] = ['mtllib model.mtl'];
    const N = 400;
    for (let i = 0; i < N; i++) {
      parts.push(`o empty_${i + 1}`);
      parts.push('v 0 0 0', 'v 1 0 0', 'v 0 1 0', `f ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}`);
    }
    const root = parseObjHeadless(parts.join('\n'));
    const stats = summarizeObjMerge(root);
    expect(stats.sourceMeshes).toBe(N);
    expect(stats.buckets).toBeLessThanOrEqual(2);
    expect(stats.triangles).toBe(N);
    expect(stats.bucketNames.every((b) => b === 'Architecture' || b === 'KOL_Columns')).toBe(true);
  });

  test('mergeBucketForNode preserves semantic names and folds anonymous leaves by role', () => {
    expect(mergeBucketForNode('Group1', '')).toBe('Group1');
    expect(mergeBucketForNode('TEMBOK_SAMPING', 'TEMBOK_SAMPING')).toBe('TEMBOK_SAMPING');
    expect(mergeBucketForNode('empty_42', 'KOL1')).toBe('KOL_Columns');
    expect(mergeBucketForNode('empty_7', 'PINTU_UTAMA')).toBe('PINTU_Doors');
    expect(mergeBucketForNode('empty_9', 'KOMPONEN_ISI_A')).toBe('KOMPONEN_ISI_Props');
    expect(mergeBucketForNode('empty_11', 'ASEMU')).toBe('KOMPONEN_ISI_Props');
    expect(mergeBucketForNode('Group3', 'Truss_A')).toBe('Group3');
    expect(mergeBucketForNode('empty_3', 'Truss_A')).toBe('Trusses');
    expect(mergeBucketForNode('Group3', 'Beam_Steel')).toBe('Group3');
    // semantic named top group preserved
    expect(mergeBucketForNode('KOLOM', 'KOLOM')).toBe('KOLOM');
    expect(mergeBucketForNode('PINTU', 'PINTU')).toBe('PINTU');
    expect(mergeBucketForNode('KOMPONEN_ISI', 'KOMPONEN_ISI')).toBe('KOMPONEN_ISI');
    expect(mergeBucketForNode('ASEMU', 'ASEMU')).toBe('ASEMU');
  });

  test('parseFbxHeadless parses a real textured FBX without a DOM', async () => {
    const path = resolve(
      import.meta.dir,
      '../../../Sample Project Test/MagicSplash/Magic_Splash_NoRoof.fbx',
    );
    const file = Bun.file(path);
    if (!(await file.exists())) {
      console.warn('FBX fixture not present, skipping');
      return;
    }
    const bytes = await file.arrayBuffer();
    const root = parseFbxHeadless(bytes);
    let meshes = 0;
    root.traverse((o) => {
      if ((o as { isMesh?: boolean }).isMesh) meshes++;
    });
    expect(meshes).toBeGreaterThan(0);
  });
});

import {
  canDeleteMediaAsset,
  collectAllMediaReferences,
  collectProjectMediaReferences,
  createProjectFromPreset,
  findMissingMediaGroups,
  findMissingMediaProjectors,
  isMediaLibraryRef,
  parseMediaLibraryRef,
  ProjectStore,
  resolveGroupMediaKind,
  toMediaLibraryRef,
} from '../src/index';

describe('Batch 1 Media Persistence & Reference Safety (F-01, F-02, F-03)', () => {
  test('parseMediaLibraryRef / toMediaLibraryRef / isMediaLibraryRef handle stable logical IDs', () => {
    expect(toMediaLibraryRef('asset-123')).toBe('media-library://asset-123');
    expect(isMediaLibraryRef('media-library://asset-123')).toBe(true);
    expect(isMediaLibraryRef('/show-media/Floor.mp4')).toBe(false);
    expect(isMediaLibraryRef('blob:http://localhost:5175/abc')).toBe(false);
    expect(parseMediaLibraryRef('media-library://asset-123')).toBe('asset-123');
    expect(parseMediaLibraryRef('media-library://')).toBeNull();
    expect(parseMediaLibraryRef(undefined)).toBeNull();
  });

  test('resolveGroupMediaKind & SET_GROUP_MEDIA preserve video mediaKind on extensionless media-library:// refs', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio'));
    const groupId = store.getState().groups[0].id;

    // Assign an extensionless media-library:// video with explicit mediaKind
    store.dispatch({
      type: 'SET_GROUP_MEDIA',
      groupId,
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://asset-vid-1',
      mediaName: 'ShowLoop.webm',
      mediaKind: 'video',
      fitMode: 'fill',
    });
    expect(store.getState().groups[0].mediaKind).toBe('video');

    // Changing fitMode without re-specifying mediaKind must NOT overwrite video -> image
    store.dispatch({
      type: 'SET_GROUP_MEDIA',
      groupId,
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://asset-vid-1',
      mediaName: 'ShowLoop.webm',
      fitMode: 'fit',
    });
    expect(store.getState().groups[0].mediaKind).toBe('video');
    expect(store.getState().groups[0].fitMode).toBe('fit');

    // Pure helper directly tested
    expect(
      resolveGroupMediaKind({
        mediaMode: 'custom-media',
        mediaUrl: 'media-library://asset-vid-1',
        previousUrl: 'media-library://asset-vid-1',
        previousKind: 'video',
      }),
    ).toBe('video');

    // Switching to another media-library:// ref without explicitKind must NOT misclassify as 'image'
    expect(
      resolveGroupMediaKind({
        mediaMode: 'custom-media',
        mediaUrl: 'media-library://asset-vid-2',
        previousUrl: 'media-library://asset-vid-1',
        previousKind: 'video',
      }),
    ).toBeUndefined();

    // Resetting back to calibration-1to1 clears stale mediaUrl & mediaKind so asset is no longer In Use
    store.dispatch({
      type: 'SET_GROUP_MEDIA',
      groupId,
      mediaMode: 'calibration-1to1',
    });
    expect(store.getState().groups[0].mediaUrl).toBeUndefined();
    expect(store.getState().groups[0].mediaKind).toBeUndefined();
    expect(collectAllMediaReferences({ currentProject: store.getState() })).toHaveLength(0);
  });

  test('collectAllMediaReferences detects references across current, saved, draft, and undo/redo history', () => {
    const current = createProjectFromPreset('blank-studio');
    current.id = 'proj-current';
    current.name = 'Current Show';
    current.groups[0] = {
      ...current.groups[0],
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://asset-active',
      mediaKind: 'video',
    };

    const undoSnap = createProjectFromPreset('blank-studio');
    undoSnap.id = 'proj-current';
    undoSnap.projectors = [
      {
        id: 'pj-1',
        name: 'PJ-1',
        specId: 'epson-eb-pu2220b',
        groupId: undoSnap.groups[0].id,
        position: { x: 0, y: 3, z: 0 },
        mountMode: 'wall',
        pitchDeg: 0,
        yawDeg: 0,
        rollDeg: 0,
        throwRatio: 1.2,
        vShiftPct: 0,
        hShiftPct: 0,
        lumens: 20000,
        resX: 1920,
        resY: 1200,
        power: true,
        beamPreview: true,
        customMediaUrl: 'media-library://asset-undo',
        masks: [],
      },
    ];

    const savedProj = createProjectFromPreset('blank-studio');
    savedProj.id = 'proj-saved';
    savedProj.name = 'Festival Main';
    savedProj.groups[0] = {
      ...savedProj.groups[0],
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://asset-saved',
      mediaKind: 'image',
    };

    const draftProj = createProjectFromPreset('blank-studio');
    draftProj.id = 'proj-draft';
    draftProj.groups[0] = {
      ...draftProj.groups[0],
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://asset-draft',
      mediaKind: 'image',
    };

    expect(collectProjectMediaReferences(current).map((r) => r.assetId)).toEqual(['asset-active']);

    const allRefs = collectAllMediaReferences({
      currentProject: current,
      undoSnapshots: [undoSnap],
      savedProjects: [{ id: 'proj-saved', name: 'Festival Main', snapshot: savedProj }],
      localDraft: draftProj,
    });

    expect(canDeleteMediaAsset('asset-active', allRefs).allowed).toBe(false);
    expect(canDeleteMediaAsset('asset-undo', allRefs).allowed).toBe(false);
    const savedCheck = canDeleteMediaAsset('asset-saved', allRefs);
    expect(savedCheck.allowed).toBe(false);
    expect(savedCheck.reason).toContain('Festival Main');
    expect(canDeleteMediaAsset('asset-draft', allRefs).allowed).toBe(false);
    expect(canDeleteMediaAsset('asset-unused', allRefs).allowed).toBe(true);

    // Verification failure must block deletion
    const failedCheck = canDeleteMediaAsset('asset-unused', allRefs, 'IndexedDB unavailable');
    expect(failedCheck.allowed).toBe(false);
    expect(failedCheck.reason).toContain('IndexedDB unavailable');
  });

  test('findMissingMediaGroups identifies custom-media groups whose library asset is missing', () => {
    const project = createProjectFromPreset('blank-studio');
    project.groups[0] = {
      ...project.groups[0],
      mediaMode: 'custom-media',
      mediaUrl: 'media-library://asset-gone',
      mediaName: 'DeletedLoop.mp4',
      mediaKind: 'video',
    };
    const available = new Set(['asset-present']);
    const missing = findMissingMediaGroups(project, available);
    expect(missing).toHaveLength(1);
    expect(missing[0].assetId).toBe('asset-gone');
    expect(missing[0].groupId).toBe(project.groups[0].id);

    project.projectors.push({
      id: 'pj-missing-1',
      name: 'PJ Missing',
      specId: 'epson-eb-pu1007b-elplu03s',
      groupId: project.groups[0].id,
      mountMode: 'wall',
      position: { x: 0, y: 3, z: 0 },
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      throwRatio: 0.7,
      lumens: 7000,
      resX: 1920,
      resY: 1200,
      vShiftPct: 0,
      hShiftPct: 0,
      power: true,
      beamPreview: true,
      customMediaUrl: 'media-library://asset-pj-gone',
      locked: false,
      cornerPin: {
        enabled: false,
        nw: { u: 0, v: 1 },
        ne: { u: 1, v: 1 },
        se: { u: 1, v: 0 },
        sw: { u: 0, v: 0 },
      },
      masks: [],
    });
    const missingPjs = findMissingMediaProjectors(project, available);
    expect(missingPjs).toHaveLength(1);
    expect(missingPjs[0].assetId).toBe('asset-pj-gone');
    expect(missingPjs[0].headId).toBe('pj-missing-1');
  });
});
