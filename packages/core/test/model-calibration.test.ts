import { describe, expect, test } from 'bun:test';
import {
  applyVenueCalibrationToProject,
  assessCalibratedVenueSize,
  CALIBRATION_UNIT_METERS,
  calibrationForSourceUnit,
  computeAxisCalibration,
  computeTwoPointCalibration,
  createProjectFromPreset,
  exportFlxJson,
  getVenueMeshBuffers,
  importFlxJson,
  loadVenueFrom3DAsset,
  measureCalibratedBounds,
  ProjectStore,
  raycastVenue,
  registerVenueMeshBuffers,
  resolveVenueCalibration,
  transformPointForCalibration,
  type LayerMeshBuffer,
  type Venue,
  type VeldLuxProject,
} from '../src';

/** 10×4×6 m box-ish venue made of a floor quad (y=0) and a ceiling quad (y=4), at scale 0.01 (cm). */
function meshProject(id = 'venue-cal-test'): VeldLuxProject {
  const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  const quad = (y: number) =>
    new Float32Array([0, y, 0, 10, y, 0, 10, y, -6, 0, y, 0, 10, y, -6, 0, y, -6]);
  const normals = new Float32Array(18).map((_, i) => (i % 3 === 1 ? 1 : 0));
  const buffers: LayerMeshBuffer[] = [
    { layerId: 'L-floor', name: 'Floor', positions: quad(0), normals },
    { layerId: 'L-roof', name: 'Roof', positions: quad(4), normals },
  ];
  registerVenueMeshBuffers(id, buffers);
  const venue: Venue = {
    id,
    name: 'Cal Test',
    fileName: 'cal.obj',
    sourceKind: 'obj',
    modelUrl: 'media-library://cal',
    sourceUnit: 'cm',
    scaleFactor: 0.01,
    reflectance: 0.6,
    bounds: { min: { x: 0, y: 0, z: -6 }, max: { x: 10, y: 4, z: 0 } },
    layers: [
      { id: 'L-floor', name: 'Floor', role: 'receiver', visible: true, triangleCount: 2, bounds: { min: { x: 0, y: 0, z: -6 }, max: { x: 10, y: 0, z: 0 } } },
      { id: 'L-roof', name: 'Roof', role: 'receiver', visible: true, triangleCount: 2, bounds: { min: { x: 0, y: 4, z: -6 }, max: { x: 10, y: 4, z: 0 } } },
    ],
    trusses: [],
    soffits: [],
  };
  return { ...base, venue, projectors: [], groups: [], targetPartitions: undefined };
}

describe('pure calibration math', () => {
  test('unit table and source-unit preset', () => {
    expect(CALIBRATION_UNIT_METERS).toEqual({ mm: 0.001, cm: 0.01, m: 1, inch: 0.0254, ft: 0.3048 });
    const cur = resolveVenueCalibration(meshProject().venue);
    const t = calibrationForSourceUnit(cur, 'inch');
    expect(t.scaleFactor).toBe(0.0254);
    expect(t.sourceUnit).toBe('inch');
    expect(t.method).toBe('unit');
  });

  test('two-point: measured 2 m but real 4 m doubles the scale', () => {
    const cur = resolveVenueCalibration(meshProject().venue);
    const r = computeTwoPointCalibration(cur, { x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, 4);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.measuredM).toBeCloseTo(2, 9);
    expect(r.ratio).toBeCloseTo(2, 9);
    expect(r.target.scaleFactor).toBeCloseTo(0.02, 12);
    expect(r.target.method).toBe('two-point');
    expect(computeTwoPointCalibration(cur, { x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }, 3).ok).toBe(false);
    expect(computeTwoPointCalibration(cur, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0).ok).toBe(false);
  });

  test('axis dimension: width 10 m → real 25 m', () => {
    const v = meshProject().venue;
    const r = computeAxisCalibration(resolveVenueCalibration(v), v.bounds, 'width', 25);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.ratio).toBeCloseTo(2.5, 9);
    expect(computeAxisCalibration(resolveVenueCalibration(v), v.bounds, 'height', -1).ok).toBe(false);
  });

  test('bounding box W×D×H and plausibility warnings', () => {
    const dims = measureCalibratedBounds({ min: { x: 0, y: 0, z: -6 }, max: { x: 10, y: 4, z: 0 } });
    expect(dims).toEqual({ widthM: 10, depthM: 6, heightM: 4, maxM: 10 });
    expect(assessCalibratedVenueSize(dims)).toEqual([]);
    expect(assessCalibratedVenueSize({ widthM: 2, depthM: 1, heightM: 0.5, maxM: 2 }).map((w) => w.code)).toContain('too-small');
    expect(assessCalibratedVenueSize({ widthM: 900, depthM: 10, heightM: 300, maxM: 900 }).map((w) => w.code)).toContain('too-large');
  });

  test('up-axis transform Y→Z rotates (x,y,z)→(x,z,-y) and back is identity', () => {
    const from = { scaleFactor: 1, upAxis: 'Y' as const };
    const to = { scaleFactor: 1, upAxis: 'Z' as const };
    expect(transformPointForCalibration({ x: 1, y: 2, z: 3 }, from, to)).toEqual({ x: 1, y: 3, z: -2 });
    const back = transformPointForCalibration({ x: 1, y: 3, z: -2 }, to, from);
    expect(back).toEqual({ x: 1, y: 2, z: 3 });
    const scaled = transformPointForCalibration({ x: 1, y: 2, z: 3 }, { scaleFactor: 0.01, upAxis: 'Y' }, { scaleFactor: 0.02, upAxis: 'Y' });
    expect(scaled).toEqual({ x: 2, y: 4, z: 6 });
  });
});

describe('applyVenueCalibrationToProject keeps BVH in sync', () => {
  test('scale ×2: bounds, layers, BVH buffers and raycast follow; original buffers untouched', () => {
    const p = meshProject('venue-cal-a');
    const cur = resolveVenueCalibration(p.venue);
    const next = applyVenueCalibrationToProject(p, { ...cur, scaleFactor: 0.02, method: 'axis' });
    expect(next.venue.id).not.toBe('venue-cal-a');
    expect(next.venue.id.startsWith('venue-cal-a@c')).toBe(true);
    expect(next.venue.bounds.max.y).toBeCloseTo(8, 6);
    expect(next.venue.bounds.max.x).toBeCloseTo(20, 6);
    expect(next.venue.layers.find((l) => l.id === 'L-roof')!.bounds.min.y).toBeCloseTo(8, 6);
    expect(next.venue.scaleFactor).toBeCloseTo(0.02, 12);
    expect(next.venue.calibration?.method).toBe('axis');
    expect(next.venue.calibration?.original.scaleFactor).toBe(0.01);

    const scaledRoof = getVenueMeshBuffers(next.venue.id)!.find((b) => b.layerId === 'L-roof')!;
    expect(scaledRoof.positions[1]).toBeCloseTo(8, 6);
    const origRoof = getVenueMeshBuffers('venue-cal-a')!.find((b) => b.layerId === 'L-roof')!;
    expect(origRoof.positions[1]).toBeCloseTo(4, 6);

    const hit = raycastVenue({ x: 5, y: 1, z: -3 }, { x: 0, y: 1, z: 0 }, next.venue);
    expect(hit.hit).toBe(true);
    expect(hit.hitPoint.y).toBeCloseTo(8, 3);
  });

  test('reset (target = original) returns to base id and original geometry', () => {
    const p = meshProject('venue-cal-b');
    const cur = resolveVenueCalibration(p.venue);
    const scaled = applyVenueCalibrationToProject(p, { ...cur, scaleFactor: 0.03, method: 'unit', sourceUnit: 'cm' });
    const reset = applyVenueCalibrationToProject(scaled, { ...scaled.venue.calibration!.original, method: 'reset' });
    expect(reset.venue.id).toBe('venue-cal-b');
    expect(reset.venue.bounds.max.y).toBeCloseTo(4, 6);
    expect(getVenueMeshBuffers('venue-cal-b')!.find((b) => b.layerId === 'L-roof')!.positions[1]).toBeCloseTo(4, 5);
  });

  test('up-axis Z: model height becomes old depth; trusses cleared; normals rotate', () => {
    const p = meshProject('venue-cal-c');
    const cur = resolveVenueCalibration(p.venue);
    const next = applyVenueCalibrationToProject(p, { ...cur, upAxis: 'Z', method: 'unit' });
    const d = measureCalibratedBounds(next.venue.bounds);
    expect(d.heightM).toBeCloseTo(6, 6);
    expect(d.depthM).toBeCloseTo(4, 6);
    const floor = getVenueMeshBuffers(next.venue.id)!.find((b) => b.layerId === 'L-floor')!;
    expect(floor.normals[1]).toBeCloseTo(0, 6);
    expect(floor.normals[2]).toBeCloseTo(-1, 6);
  });

  test('invalid targets are fail-closed', () => {
    const p = meshProject('venue-cal-d');
    const cur = resolveVenueCalibration(p.venue);
    expect(applyVenueCalibrationToProject(p, { ...cur, scaleFactor: 0 })).toBe(p);
    expect(applyVenueCalibrationToProject(p, { ...cur, scaleFactor: Number.NaN })).toBe(p);
    expect(applyVenueCalibrationToProject(p, cur)).toBe(p);
  });

  test('floor-plan venues calibrate via the plan ruler (DXF/DWG)', () => {
    const p = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const cur = resolveVenueCalibration(p.venue);
    const next = applyVenueCalibrationToProject(p, { ...cur, scaleFactor: cur.scaleFactor * 2, method: 'axis' });
    const before = measureCalibratedBounds(p.venue.bounds);
    const after = measureCalibratedBounds(next.venue.bounds);
    expect(after.widthM).toBeCloseTo(before.widthM * 2, 1);
    expect(after.heightM).toBeCloseTo(before.heightM, 6);
    expect(next.venue.floorPlan!.ruler.realDistanceM).toBeCloseTo(p.venue.floorPlan!.ruler.realDistanceM * 2, 9);
  });

  test('store CALIBRATE_VENUE_MODEL: undo/redo restore ids + buffers; simulate blocks', () => {
    const store = new ProjectStore(meshProject('venue-cal-e'));
    const cur = resolveVenueCalibration(store.getState().venue);
    store.dispatch({ type: 'CALIBRATE_VENUE_MODEL', calibration: { ...cur, scaleFactor: 0.02, method: 'two-point' } });
    const calibratedId = store.getState().venue.id;
    expect(store.getState().venue.bounds.max.y).toBeCloseTo(8, 6);
    store.undo();
    expect(store.getState().venue.id).toBe('venue-cal-e');
    expect(store.getState().venue.bounds.max.y).toBeCloseTo(4, 6);
    expect(getVenueMeshBuffers('venue-cal-e')!.find((b) => b.layerId === 'L-roof')!.positions[1]).toBeCloseTo(4, 6);
    store.redo();
    expect(store.getState().venue.id).toBe(calibratedId);
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    store.dispatch({ type: 'CALIBRATE_VENUE_MODEL', calibration: { ...cur, scaleFactor: 0.05, method: 'unit' } });
    expect(store.getState().venue.id).toBe(calibratedId);
  });

  test('.flx.json round-trip keeps per-model calibration lossless', () => {
    const p = meshProject('venue-cal-f');
    const cur = resolveVenueCalibration(p.venue);
    const next = applyVenueCalibrationToProject(p, {
      ...cur,
      scaleFactor: 0.0254,
      sourceUnit: 'inch',
      upAxis: 'Z',
      method: 'unit',
      reference: 'inch export',
    });
    const raw = JSON.parse(JSON.stringify(exportFlxJson(next))) as Record<string, unknown>;
    const back = importFlxJson(raw, next.venue);
    expect(back.venue.calibration).toEqual(next.venue.calibration);
    expect(back.venue.scaleFactor).toBeCloseTo(0.0254, 12);
  });
});

describe('loader records an auto calibration baseline', () => {
  test('OBJ in centimeters → auto calibration (cm, Y-up)', async () => {
    const obj = [
      'v 0 0 0', 'v 1200 0 0', 'v 1200 0 -800', 'v 0 0 -800',
      'v 0 450 0', 'v 1200 450 0',
      'f 1 2 3', 'f 1 3 4', 'f 1 2 6', 'f 1 6 5',
    ].join('\n');
    const buf = new TextEncoder().encode(obj).buffer as ArrayBuffer;
    const venue = await loadVenueFrom3DAsset(buf, 'room.obj', { venueId: 'venue-obj-cal' });
    expect(venue.calibration?.method).toBe('auto');
    expect(venue.calibration?.sourceUnit).toBe('cm');
    expect(venue.calibration?.upAxis).toBe('Y');
    expect(venue.calibration?.original.scaleFactor).toBe(0.01);
  });
});
