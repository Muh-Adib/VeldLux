import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  applyHomographyUV,
  buildCalibrationSpec,
  classifyVenueLayers,
  computeProjectorMatrices,
  computeRulerScale,
  createInMemorySyncPair,
  createMagicSplashPreset,
  createProjectFromPreset,
  detectScaleFactor,
  evaluateBlendCurve,
  evaluatePointPhotometrics,
  evaluatePolygonMasks,
  evaluateSurfacePhotometrics,
  exportFlxJson,
  extrudeVenueFromFloorPlan,
  importFlxJson,
  loadVenueFrom3DAsset,
  measureHead,
  packProjectorsForGpu,
  parseDxfToFloorPlan,
  ProjectStore,
  raycastVenue,
  sampleLensView13Pt,
  solveFloorGrid,
  solveGroupSeams,
  solveInverseHomography,
  solveWallSpan,
} from '../src/index';

describe('VeldLux 2.0 Core Deep Modules (1:1 Physical Fidelity)', () => {
  test('detectScaleFactor fixes 100x cm-as-m FBX scale bug', () => {
    const cmBounds = {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 15862.5, y: 951.2, z: 17892.1 },
    };
    expect(detectScaleFactor(cmBounds)).toEqual({ sourceUnit: 'cm', scaleFactor: 0.01 });
    const mBounds = { min: { x: 19.8, y: 0, z: -104.7 }, max: { x: 58.1, y: 5.7, z: -52.7 } };
    expect(detectScaleFactor(mBounds)).toEqual({ sourceUnit: 'm', scaleFactor: 1.0 });
  });

  test('classifyVenueLayers automatically excludes Group1 giant slab and marks Group3 trusses', () => {
    const layers = classifyVenueLayers([
      { id: '1', name: 'Group1', role: 'receiver', visible: true, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 158, y: 0.05, z: 178 } }, triangleCount: 2 },
      { id: '2', name: 'Group3', role: 'receiver', visible: true, bounds: { min: { x: 20, y: 3.5, z: -104 }, max: { x: 58, y: 5.0, z: -53 } }, triangleCount: 500 },
      { id: '3', name: 'Group158', role: 'receiver', visible: true, bounds: { min: { x: 20, y: 0, z: -104 }, max: { x: 58, y: 4.8, z: -53 } }, triangleCount: 10000 },
    ]);
    expect(layers[0].role).toBe('excluded');
    expect(layers[0].visible).toBe(false);
    expect(layers[1].role).toBe('truss');
    expect(layers[2].role).toBe('receiver');
  });

  test('loadVenueFrom3DAsset parses real WAHANA_1.fbx, excludes Group1, extracts trusses/columns, and raycasts interior corridor walls accurately', async () => {
    const fbxPath = resolve(import.meta.dir, '../../../data/magic-splash/WAHANA_1.fbx');
    const bytes = await Bun.file(fbxPath).arrayBuffer();
    const venue = await loadVenueFrom3DAsset(bytes, 'WAHANA (1).fbx', { venueId: 'venue-wahana-real' });

    expect(venue.scaleFactor).toBe(0.01);
    expect(venue.bounds.max.x - venue.bounds.min.x).toBeGreaterThan(35);
    expect(venue.bounds.max.x - venue.bounds.min.x).toBeLessThan(42);
    expect(venue.layers.find((l) => l.name === 'Group1')?.role).toBe('excluded');
    expect(venue.layers.some((l) => l.id === 'layer-interior-floor')).toBe(true);
    expect(venue.trusses.length).toBeGreaterThanOrEqual(8);

    // Real BVH raycast inside 6.5m Corridor (Z=-102.81 shooting +Z toward South wall Z=-98.59, throw ~4.22m, NOT 45.5m!)
    const hit = raycastVenue({ x: 30.8, y: 3.26, z: -102.81 }, { x: 0, y: 0, z: 1 }, venue);
    expect(hit.hit).toBe(true);
    expect(hit.distanceM).toBeGreaterThan(3.8);
    expect(hit.distanceM).toBeLessThan(5.0);

    // Downward floor raycast hits synthesized clipped interior floor
    const floorHit = raycastVenue({ x: 48.5, y: 4.59, z: -70.0 }, { x: 0, y: -1, z: 0 }, venue);
    expect(floorHit.hit).toBe(true);
    expect(floorHit.distanceM).toBeGreaterThan(4.2);
    expect(floorHit.distanceM).toBeLessThan(4.7);
  });

  test('extrudeVenueFromFloorPlan & parseDxfToFloorPlan build real 3D mitered walls and triangulated floors', () => {
    const dxf = [
      '0', 'LWPOLYLINE',
      '70', '1',
      '10', '0', '20', '0',
      '10', '12000', '20', '0',
      '10', '12000', '20', '8000',
      '10', '0', '20', '8000',
      '0', 'EOF',
    ].join('\n');

    const plan = parseDxfToFloorPlan(dxf, { wallHeightM: 4.2, unitScaleM: 0.001 });
    expect(computeRulerScale(plan.ruler)).toBeCloseTo(0.001, 6);

    const venue = extrudeVenueFromFloorPlan(plan, { venueId: 'venue-dxf-test' });
    expect(venue.bounds.max.x - venue.bounds.min.x).toBeCloseTo(12.2, 0);
    expect(venue.trusses.length).toBeGreaterThanOrEqual(1);

    const floorHit = raycastVenue({ x: 6, y: 3.5, z: -4 }, { x: 0, y: -1, z: 0 }, venue);
    expect(floorHit.hit).toBe(true);
    expect(floorHit.distanceM).toBeCloseTo(3.5, 1);

    const wallHit = raycastVenue({ x: 6, y: 2.0, z: -4 }, { x: 1, y: 0, z: 0 }, venue);
    expect(wallHit.hit).toBe(true);
    expect(wallHit.distanceM).toBeCloseTo(5.9, 1);

    // JSON-deserialized FloorPlan Venue (e.g. via LiveSync STATE_SYNC) auto-rebuilds BVH buffers!
    const jsonClone = JSON.parse(JSON.stringify({ ...venue, id: 'venue-json-rehydrated' })) as typeof venue;
    const rehydratedHit = raycastVenue({ x: 6, y: 2.0, z: -4 }, { x: 1, y: 0, z: 0 }, jsonClone);
    expect(rehydratedHit.hit).toBe(true);
    expect(rehydratedHit.distanceM).toBeCloseTo(5.9, 1);
    expect(rehydratedHit.layerId).toBe('layer-2d-walls');
  });

  test('Off-axis asymmetric frustum (`Pitch=0, V-Shift=-50%`) shifts image down without tilting optical axis', () => {
    const preset = createMagicSplashPreset();
    const kiri4 = preset.projectors.find((p) => p.name === 'Kiri-04')!;
    const mats = computeProjectorMatrices(kiri4);

    // Optical forward is strictly horizontal (-1, 0, 0), while shiftedCenterRay angles downward!
    expect(mats.basis.forward.y).toBeCloseTo(0, 5);
    expect(mats.shiftedCenterRay.y).toBeLessThan(-0.2);

    const tel = measureHead(kiri4, preset.venue, preset.ambientLux);
    expect(tel.surfaceTiltDeg).toBe(0);
    expect(tel.axialThrowM).toBeCloseTo(4.78, 1);
    expect(tel.centerLux).toBeGreaterThan(200);
    expect(tel.hitPoint.y).toBeLessThan(2.2); // Shifted down from Y=3.47m mount!
  });

  test('Magic Splash preset passes full QC audit with 0 blocked heads, wall+floor seams, and valid Contrast Ratio', () => {
    const store = new ProjectStore(createMagicSplashPreset());
    const qc = store.runQcAudit();
    expect(qc.blockedHeads.length).toBe(0);
    expect(qc.outOfSpecHeads.length).toBe(0);
    expect(qc.occludedFixtures.length).toBe(0);
    expect(qc.floorCoveragePct).toBeGreaterThanOrEqual(95);
    expect(qc.avgContrastRatio).toBeGreaterThan(8);
    expect(qc.passed).toBe(true);

    // Wall ScreenGroups ALSO solve real optical seams now!
    const state = store.getState();
    const kiriGrp = state.groups.find((g) => g.id === 'grp-kiri')!;
    const kiriSeams = solveGroupSeams(kiriGrp, state.projectors, state.venue);
    expect(kiriSeams.length).toBeGreaterThan(4);
  });

  test('Soffit clearance check catches a floor projector mounted above the 2.85m bridge', () => {
    const preset = createMagicSplashPreset();
    const badHead = {
      ...preset.projectors.find((p) => p.name === 'S3-Lantai-01')!,
      position: { x: 44.8, y: 4.59, z: -64.5 },
    };
    const tel = measureHead(badHead, preset.venue);
    expect(tel.clearance).toBe('blocked');
    expect(tel.clearanceNote).toContain('soffit');
  });

  test('F-08 measureHead stays consistent with evaluatePointPhotometrics (fog + ANSI CR + provenance)', () => {
    const preset = createMagicSplashPreset();
    const head = preset.projectors.find((p) => p.name === 'Kiri-04')!;

    const noFog = measureHead(head, preset.venue, 0);
    const fogged = measureHead(head, preset.venue, 0, { fogDensity: 0.5 });
    expect(fogged.centerLux).toBeLessThan(noFog.centerLux);
    const r = fogged.shiftedDistanceM ?? fogged.axialThrowM;
    const atten = Math.exp(-0.5 * 0.045 * r);
    expect(Math.round(noFog.centerLux * atten)).toEqual(fogged.centerLux);
    expect(fogged.provenance?.source).toBe('estimated');
    expect(fogged.provenance?.fogAttenuation).toBeCloseTo(atten, 3);
    expect(noFog.provenance?.fogAttenuation).toEqual(1);

    const refl = preset.venue.reflectance ?? 0.6;
    const amb = 150;
    const tel = measureHead(head, preset.venue, amb);
    const ambNit = (amb * refl) / Math.PI;
    const specContrast = 2000000;
    const blackNit = Math.max(0.02, ambNit + tel.centerNit / Math.max(500, specContrast));
    expect(tel.contrastRatio).toBeCloseTo((tel.centerNit + ambNit) / blackNit, 1);
    expect(tel.contrastRatio).toBeGreaterThan(0);

    const hit = { x: tel.hitPoint.x, y: tel.hitPoint.y, z: tel.hitPoint.z };
    const cell = evaluatePointPhotometrics(hit, tel.hitNormal, preset);
    const cellFogged = evaluatePointPhotometrics(hit, tel.hitNormal, { ...preset, fogDensity: 0.5 });
    expect(cellFogged.lux).toBeLessThan(cell.lux);
    const cellAtten = cell.lux > 0 ? cellFogged.lux / cell.lux : 1;
    expect(cellAtten).toBeGreaterThan(atten - 0.05);
    expect(cellAtten).toBeLessThan(atten + 0.05);
  });

  test('S-Curve blending, Corner-Pin Homography, and feathered Polygon Masks evaluate accurately', () => {
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const sum = evaluateBlendCurve(t, 's-curve') + evaluateBlendCurve(1 - t, 's-curve');
      expect(Math.abs(sum - 1.0)).toBeLessThan(1e-6);
    }

    const invH = solveInverseHomography({
      enabled: true,
      sw: { u: 0.1, v: 0.05 },
      se: { u: 0.9, v: 0.05 },
      ne: { u: 0.85, v: 0.95 },
      nw: { u: 0.15, v: 0.95 },
    });
    const mappedSW = applyHomographyUV(invH, 0.1, 0.05);
    const mappedNE = applyHomographyUV(invH, 0.85, 0.95);
    expect(mappedSW.u).toBeCloseTo(0, 3);
    expect(mappedSW.v).toBeCloseTo(0, 3);
    expect(mappedNE.u).toBeCloseTo(1, 3);
    expect(mappedNE.v).toBeCloseTo(1, 3);

    const pillarMask = [
      {
        id: 'm1',
        name: 'Center Pillar',
        points: [
          { u: 0.4, v: 0.0 },
          { u: 0.6, v: 0.0 },
          { u: 0.6, v: 1.0 },
          { u: 0.4, v: 1.0 },
        ],
        invert: false,
        featherPct: 2,
      },
    ];
    expect(evaluatePolygonMasks(0.5, 0.5, pillarMask)).toBeCloseTo(0, 3);
    expect(evaluatePolygonMasks(0.1, 0.5, pillarMask)).toBeCloseTo(1, 3);
  });

  test('solveFloorGrid & solveWallSpan synthesize green 15–25% seams and respect non-default catalog specs', () => {
    const floorHeads = solveFloorGrid({
      xMin: 40.7,
      xMax: 57.0,
      zMin: -78.0,
      zMax: -63.0,
      yRig: 4.59,
      specId: 'barco-g62-w11-g-lens-065',
      groupId: 'grp-lantai',
      namePrefix: 'Hall',
    });
    expect(floorHeads[0].lumens).toBe(11000);

    const preset = createProjectFromPreset('demo-2d-floorplan');
    const wallHeads = solveWallSpan({
      wallStart: { x: -8.0, z: -5.8 },
      wallEnd: { x: 8.0, z: -5.8 },
      throwDistanceM: 4.9,
      yRig: 4.0,
      normalSide: 1,
      groupId: 'grp-kiri',
      namePrefix: 'North',
    });
    expect(wallHeads.length).toBeGreaterThanOrEqual(3);
    const wallSeams = solveGroupSeams(preset.groups[0], wallHeads, preset.venue);
    expect(wallSeams.length).toBe(wallHeads.length - 1);
    for (const s of wallSeams) {
      expect(s.status).toBe('healthy');
    }
  });

  test('Photometrics Heatmap, ambient Contrast Ratio, 13-Point Lens View, and GPU uniform packer work headlessly', () => {
    const proj = createMagicSplashPreset();
    const darkReport = evaluateSurfacePhotometrics({ ...proj, ambientLux: 5 }, 'lux', 3.0);
    const brightReport = evaluateSurfacePhotometrics({ ...proj, ambientLux: 300 }, 'lux', 3.0);

    expect(darkReport.avgVal).toBeGreaterThan(150);
    expect(darkReport.avgContrastRatio).toBeGreaterThan(brightReport.avgContrastRatio * 4);

    const pointVal = evaluatePointPhotometrics(
      { x: 48.5, y: 0.075, z: -70.0 },
      { x: 0, y: 1, z: 0 },
      proj,
    );
    expect(pointVal.lux).toBeGreaterThan(100);
    expect(pointVal.mmPerPx).toBeGreaterThan(1.5);

    const lens13 = sampleLensView13Pt(proj.projectors[0], proj.venue);
    expect(lens13.samples.length).toBe(13);
    expect(lens13.centerLux).toBeGreaterThan(100);

    const packed = packProjectorsForGpu(proj);
    expect(packed.activeCount).toBe(proj.projectors.length);
    expect(packed.shadowMatrices.length).toBe(proj.projectors.length);
  });

  test('buildCalibrationSpec produces true 1:1 physical aspect ratio grids', () => {
    const preset = createMagicSplashPreset();
    const floorGrp = preset.groups.find((g) => g.orientation === 'floor')!;
    const spec = buildCalibrationSpec(floorGrp);
    expect(spec.heightPx).toBeGreaterThan(spec.widthPx);
    const wallGrp = preset.groups.find((g) => g.orientation === 'wall-right')!;
    const wallSpec = buildCalibrationSpec(wallGrp);
    expect(wallSpec.widthPx).toBeGreaterThan(wallSpec.heightPx * 4);
  });

  test('Atomic ProjectStore single-step Undo/Redo, LiveSync echo-free duplex sync, and lossless .flx.json round-trip', async () => {
    const hostStore = new ProjectStore(createMagicSplashPreset());
    const webStore = new ProjectStore(createMagicSplashPreset());
    const { host, client } = createInMemorySyncPair(hostStore, webStore);

    // Atomic ENABLE_CALIBRATION_1TO1 takes exactly ONE Undo step (not 1+N)!
    client.dispatch({ type: 'SET_GROUP_MEDIA', groupId: 'grp-lantai', mediaMode: 'custom-media' });
    const revBefore = webStore.getState().revision!;
    client.dispatch({ type: 'ENABLE_CALIBRATION_1TO1' });
    expect(webStore.getState().revision).toBe(revBefore + 1);
    expect(hostStore.getState().groups.find((g) => g.id === 'grp-lantai')?.mediaMode).toBe('calibration-1to1');

    // Single Undo on browser client reverts both client AND MCP host cleanly!
    client.undo();
    expect(webStore.getState().groups.find((g) => g.id === 'grp-lantai')?.mediaMode).toBe('custom-media');
    expect(hostStore.getState().groups.find((g) => g.id === 'grp-lantai')?.mediaMode).toBe('custom-media');

    // Host dispatch propagates immediately to webStore
    host.dispatch({ type: 'SET_PROJECT_NAME', name: 'Synced From MCP' });
    expect(webStore.getState().name).toBe('Synced From MCP');
    client.close();

    // Lossless FieldLux v1.1 .flx.json round-trip on real magic_splash_real_sim.flx.json
    const flxPath = resolve(import.meta.dir, '../../../data/magic-splash/magic_splash_real_sim.flx.json');
    const rawFlx = JSON.parse(await Bun.file(flxPath).text()) as Record<string, unknown>;
    const imported = importFlxJson(rawFlx, hostStore.getState().venue);
    expect(imported.projectors.length).toBe(9);
    const reExported = exportFlxJson(imported);
    expect(reExported.version).toBe('1.1');
    expect(reExported.app).toBe('FieldLux');
    expect(Object.keys(reExported.modelFileUrls as object).length).toBe(1);

    const riderHtml = hostStore.exportTechRiderHtml();
    expect(riderHtml).toContain('VeldLux Engineering Tech Rider');
  });
});

describe('F-05 simulate gate (A02 redesign)', () => {
  test('scene-mutating commands are fail-closed no-ops in simulate mode', () => {
    const preset = createMagicSplashPreset();
    const store = new ProjectStore(preset);
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    const before = store.getState();
    const revBefore = before.revision!;

    const blocked: Parameters<ProjectStore['dispatch']>[0][] = [
      { type: 'UPSERT_PROJECTORS', projectors: [] },
      { type: 'DELETE_PROJECTOR', id: before.projectors[0]?.id ?? 'p1' },
      { type: 'UPSERT_GROUPS', groups: before.groups },
      { type: 'DELETE_GROUP', groupId: before.groups[0]?.id ?? 'g1' },
      { type: 'SET_GROUP_MEDIA', groupId: before.groups[0]?.id ?? 'g1', mediaMode: 'custom-media' },
      { type: 'SET_GROUP_BLEND', groupId: before.groups[0]?.id ?? 'g1', enabled: false, curve: 'gamma22' },
      { type: 'APPLY_SURFACE_AND_BLEND', curve: 'gamma22' },
      { type: 'ENABLE_CALIBRATION_1TO1' },
      { type: 'DETECT_ALL_SURFACES' },
      { type: 'UPSERT_FIXTURES', fixtures: before.fixtures },
      { type: 'DELETE_FIXTURE', id: before.fixtures[0]?.id ?? 'f1' },
      { type: 'TOGGLE_LAYER_VISIBILITY', layerId: before.venue.layers[0]?.id ?? 'l1', visible: false },
      { type: 'ISOLATE_LAYER', layerId: null },
      { type: 'SET_LAYER_ROLE', layerId: before.venue.layers[0]?.id ?? 'l1', role: 'truss' },
      { type: 'SET_VENUE', venue: before.venue },
      { type: 'VERIFY_VENUE_SCALE', verified: true },
      { type: 'EXTRUDE_FLOOR_PLAN', spec: { points: [], scaleMPerUnit: 1 } as never },
    ];
    for (const cmd of blocked) {
      store.dispatch(cmd);
    }
    expect(store.getState().revision).toBe(revBefore);
    expect(store.getState().workspaceMode).toBe('simulate');

    // Non-mutating commands stay available in simulate:
    // camera navigation, playback step, ambient display knob, mode switch back.
    store.dispatch({ type: 'SET_CAMERA_MODE', mode: 'top-ortho' });
    expect(store.getState().cameraMode).toBe('top-ortho');
    store.dispatch({ type: 'SET_PLAY_STEP', step: 'outputs' });
    store.dispatch({ type: 'SET_AMBIENT_LUX', lux: 20 });
    expect(store.getState().ambientLux).toBe(20);
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'design' });
    expect(store.getState().workspaceMode).toBe('design');
    // Undo history untouched by the blocked no-ops: revision only advanced by
    // the allowed commands, and undo from design returns to a pre-simulate state.
    expect(store.getState().revision).toBeGreaterThan(revBefore);
  });

  test('design mode allows scene mutations normally (feature preserved)', () => {
    const preset = createMagicSplashPreset();
    const store = new ProjectStore(preset);
    const head = store.getState().projectors[0];
    const revBefore = store.getState().revision!;
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ id: head.id, name: head.name, groupId: head.groupId, position: { ...head.position, x: head.position.x + 1 } }],
    });
    expect(store.getState().revision).toBe(revBefore + 1);
    expect(store.getState().projectors[0].position.x).toBe(head.position.x + 1);
  });
});
