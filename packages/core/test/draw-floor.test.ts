import { describe, expect, test } from 'bun:test';
import {
  applyDrawnFloorsToProject,
  canDrawFloorOnVenue,
  createDrawnFloorRoom,
  createProjectFromPreset,
  drawFloorReducer,
  evaluateSurfacePhotometrics,
  exportFlxJson,
  getVenueMeshBuffers,
  importFlxJson,
  INITIAL_DRAW_FLOOR_SESSION,
  listDrawnFloors,
  mapPlanPointToWorldXZ,
  pointAtLength,
  ProjectStore,
  raycastVenue,
  signedAreaXZ,
  snapFloorPoint,
  validateFloorPolygon,
  worldXZToPlanPoint,
  type FloorPointXZ,
  type Venue,
} from '../src';

const square = (s = 4, ox = 0, oz = 0): FloorPointXZ[] => [
  { x: ox, z: oz },
  { x: ox + s, z: oz },
  { x: ox + s, z: oz + s },
  { x: ox, z: oz + s },
];

describe('validateFloorPolygon (pure)', () => {
  test('accepts a simple square with area and orientation', () => {
    const v = validateFloorPolygon(square(4));
    expect(v.valid).toBe(true);
    expect(v.issues).toEqual([]);
    expect(v.areaM2).toBeCloseTo(16, 6);
    expect(v.perimeterM).toBeCloseTo(16, 6);
    expect(['ccw', 'cw']).toContain(v.orientation);
  });

  test('rejects < 3 points, zero area, duplicates, non-finite and self-intersection', () => {
    expect(validateFloorPolygon([{ x: 0, z: 0 }, { x: 1, z: 0 }]).issues).toContain('too-few-points');
    expect(
      validateFloorPolygon([{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 2, z: 0 }]).issues,
    ).toContain('zero-area');
    expect(
      validateFloorPolygon([{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 1 }]).issues,
    ).toContain('duplicate-vertex');
    expect(
      validateFloorPolygon([{ x: 0, z: 0 }, { x: Number.NaN, z: 0 }, { x: 1, z: 1 }]).issues,
    ).toContain('non-finite');
    // Bow-tie
    const bow = validateFloorPolygon([
      { x: 0, z: 0 },
      { x: 2, z: 2 },
      { x: 2, z: 0 },
      { x: 0, z: 2 },
    ]);
    expect(bow.valid).toBe(false);
    expect(bow.issues).toContain('self-intersection');
  });

  test('normalized orientation is consistent (CCW = positive signed area)', () => {
    const cw = [...square(3)].reverse();
    const v = validateFloorPolygon(cw);
    expect(v.valid).toBe(true);
    expect(signedAreaXZ(v.normalized)).toBeGreaterThan(0);
    expect(validateFloorPolygon(square(3)).normalized.length).toBe(4);
  });
});

describe('snapFloorPoint & pointAtLength', () => {
  test('grid snap rounds to grid relative to origin', () => {
    const r = snapFloorPoint({ x: 1.12, z: -0.87 }, { points: [], gridM: 0.5 });
    expect(r.point).toEqual({ x: 1, z: -1 });
    expect(r.snap).toBe('grid');
  });

  test('vertex snap wins inside radius (first vertex = closing target)', () => {
    const pts = square(4).slice(0, 3);
    const r = snapFloorPoint({ x: 0.1, z: 0.12 }, { points: pts, gridM: 0.5, snapRadiusM: 0.3 });
    expect(r.snap).toBe('vertex');
    expect(r.point).toEqual({ x: 0, z: 0 });
    expect(r.vertexIndex).toBe(0);
  });

  test('edge snap projects onto previous edges', () => {
    const pts: FloorPointXZ[] = [{ x: 0, z: 0 }, { x: 10, z: 0 }];
    const r = snapFloorPoint({ x: 3.33, z: 0.1 }, { points: pts, gridM: 0, snapRadiusM: 0.25 });
    expect(r.snap).toBe('edge');
    expect(r.point.z).toBeCloseTo(0, 9);
    expect(r.point.x).toBeCloseTo(3.33, 9);
  });

  test('ortho (Shift) locks to dominant axis from last point', () => {
    const pts: FloorPointXZ[] = [{ x: 1, z: 1 }];
    const r = snapFloorPoint({ x: 4.2, z: 1.6 }, { points: pts, gridM: 0.5, ortho: true });
    expect(r.ortho).toBe(true);
    expect(r.point.z).toBe(1);
    expect(r.point.x).toBe(4);
  });

  test('pointAtLength walks numeric side length along the cursor direction', () => {
    const p = pointAtLength({ x: 0, z: 0 }, { x: 3, z: 4 }, 10);
    expect(p.x).toBeCloseTo(6, 9);
    expect(p.z).toBeCloseTo(8, 9);
    expect(pointAtLength({ x: 1, z: 1 }, { x: 1, z: 1 }, 2)).toEqual({ x: 3, z: 1 });
  });
});

describe('drawFloorReducer (session)', () => {
  test('add → backspace → close → cancel', () => {
    let s = INITIAL_DRAW_FLOOR_SESSION;
    for (const p of square(5)) s = drawFloorReducer(s, { type: 'add-point', point: p });
    expect(s.points.length).toBe(4);
    s = drawFloorReducer(s, { type: 'remove-last' });
    expect(s.points.length).toBe(3);
    s = drawFloorReducer(s, { type: 'add-point', point: { x: 0, z: 5 } });
    s = drawFloorReducer(s, { type: 'close' });
    expect(s.status).toBe('closed');
    expect(s.validation?.valid).toBe(true);
    s = drawFloorReducer(s, { type: 'cancel' });
    expect(s).toEqual(INITIAL_DRAW_FLOOR_SESSION);
  });

  test('clicking the first vertex closes the polygon', () => {
    let s = INITIAL_DRAW_FLOOR_SESSION;
    for (const p of square(5).slice(0, 3)) s = drawFloorReducer(s, { type: 'add-point', point: p });
    s = drawFloorReducer(s, { type: 'add-point', point: { x: 0, z: 0 } });
    expect(s.status).toBe('closed');
    expect(s.points.length).toBe(3);
  });

  test('closing an invalid polygon stays in drawing with issues', () => {
    let s = INITIAL_DRAW_FLOOR_SESSION;
    for (const p of [{ x: 0, z: 0 }, { x: 2, z: 2 }, { x: 2, z: 0 }, { x: 0, z: 2 }]) {
      s = drawFloorReducer(s, { type: 'add-point', point: p });
    }
    s = drawFloorReducer(s, { type: 'close' });
    expect(s.status).toBe('drawing');
    expect(s.validation?.issues).toContain('self-intersection');
  });

  test('add-length appends a point at numeric distance', () => {
    let s = drawFloorReducer(INITIAL_DRAW_FLOOR_SESSION, { type: 'add-point', point: { x: 0, z: 0 } });
    s = drawFloorReducer(s, { type: 'add-length', lengthM: 7.5, toward: { x: 0, z: 1 } });
    expect(s.points[1]).toEqual({ x: 0, z: 7.5 });
  });
});

describe('plan ↔ world mapping', () => {
  test('worldXZToPlanPoint is the inverse of mapPlanPointToWorldXZ', () => {
    const ruler = {
      p1: { u: 0, v: 0 },
      p2: { u: 500, v: 0 },
      realDistanceM: 10,
      origin: { u: 20, v: 40 },
      rotationDeg: 30,
    };
    const w = { x: 3.25, z: -7.5 };
    const plan = worldXZToPlanPoint(w, ruler);
    const back = mapPlanPointToWorldXZ(plan, ruler);
    expect(back.x).toBeCloseTo(w.x, 9);
    expect(back.z).toBeCloseTo(w.z, 9);
  });
});

describe('applyDrawnFloorsToProject → valid receiver Surface', () => {
  const base = () => createProjectFromPreset('blank-studio', { startWithoutGroups: true });

  test('blank studio allows drawing; mesh venues do not', () => {
    const p = base();
    expect(canDrawFloorOnVenue(p.venue)).toBe(true);
    const fbx = { ...p.venue, sourceKind: 'fbx', floorPlan: undefined, modelUrl: 'x.fbx' } as Venue;
    expect(canDrawFloorOnVenue(fbx)).toBe(false);
  });

  test('drawn floor becomes its own receiver layer with BVH-hit and lux', () => {
    const p = base();
    const room = createDrawnFloorRoom(square(6, 30, -6), {
      id: 'drawn-floor-a',
      name: 'Stage Floor A',
      elevationM: 0,
      ruler: p.venue.floorPlan!.ruler,
    });
    const next = applyDrawnFloorsToProject(p, [room]);
    const layer = next.venue.layers.find((l) => l.id === 'layer-drawn-floor-a');
    expect(layer).toBeDefined();
    expect(layer!.role).toBe('receiver');
    expect(layer!.triangleCount).toBe(2);
    expect(next.venue.id).not.toBe(p.venue.id);
    const bufs = getVenueMeshBuffers(next.venue.id)!;
    expect(bufs.some((b) => b.layerId === 'layer-drawn-floor-a')).toBe(true);
    // Original venue buffers remain intact (undo safety)
    expect(getVenueMeshBuffers(p.venue.id)!.some((b) => b.layerId === 'layer-drawn-floor-a')).toBe(false);

    const hit = raycastVenue({ x: 33, y: 5, z: -3 }, { x: 0, y: -1, z: 0 }, next.venue);
    expect(hit.hit).toBe(true);
    expect(hit.hitPoint.y).toBeCloseTo(0, 3);
    expect(hit.layerId).toBe('layer-drawn-floor-a');

    const listed = listDrawnFloors(next.venue);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.areaM2).toBeCloseTo(36, 4);
    expect(listed[0]!.points[0]!.x).toBeCloseTo(30, 6);

    // A nadir projector over the drawn floor yields lux on it
    const report = evaluateSurfacePhotometrics(next, 'lux', 6);
    expect(report).toBeTruthy();
  });

  test('deterministic venue id: same rooms → same id; delete all → base id', () => {
    const p = base();
    const room = createDrawnFloorRoom(square(4, 2, -4), {
      id: 'drawn-floor-b',
      name: 'B',
      elevationM: 0,
      ruler: p.venue.floorPlan!.ruler,
    });
    const a = applyDrawnFloorsToProject(p, [room]);
    const b = applyDrawnFloorsToProject(p, [room]);
    expect(a.venue.id).toBe(b.venue.id);
    const cleared = applyDrawnFloorsToProject(a, []);
    expect(cleared.venue.id).toBe(p.venue.id);
    expect(cleared.venue.layers.some((l) => l.id.startsWith('layer-drawn-'))).toBe(false);
  });

  test('invalid rooms are rejected fail-closed', () => {
    const p = base();
    const bow = createDrawnFloorRoom(
      [{ x: 0, z: 0 }, { x: 2, z: 2 }, { x: 2, z: 0 }, { x: 0, z: 2 }],
      { id: 'drawn-floor-bad', name: 'bad', elevationM: 0, ruler: p.venue.floorPlan!.ruler },
    );
    const next = applyDrawnFloorsToProject(p, [bow]);
    expect(next).toBe(p);
  });

  test('store SET_DRAWN_FLOORS: undo/redo restore geometry, simulate blocks', () => {
    const store = new ProjectStore(base());
    const before = store.getState().venue.id;
    const room = createDrawnFloorRoom(square(5, 1, -5), {
      id: 'drawn-floor-c',
      name: 'C',
      elevationM: 0,
      ruler: store.getState().venue.floorPlan!.ruler,
    });
    store.dispatch({ type: 'SET_DRAWN_FLOORS', rooms: [room] });
    const after = store.getState().venue.id;
    expect(after).not.toBe(before);
    store.undo();
    expect(store.getState().venue.id).toBe(before);
    expect(store.getState().venue.layers.some((l) => l.id === 'layer-drawn-floor-c')).toBe(false);
    store.redo();
    expect(store.getState().venue.id).toBe(after);
    expect(getVenueMeshBuffers(after)!.some((b) => b.layerId === 'layer-drawn-floor-c')).toBe(true);

    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    store.dispatch({ type: 'SET_DRAWN_FLOORS', rooms: [] });
    expect(store.getState().venue.id).toBe(after);
  });

  test('.flx.json round-trip keeps drawn floors lossless', () => {
    const p = base();
    const room = createDrawnFloorRoom(square(4, 3, -9), {
      id: 'drawn-floor-d',
      name: 'Lantai D',
      elevationM: 0.3,
      ruler: p.venue.floorPlan!.ruler,
    });
    const next = applyDrawnFloorsToProject(p, [room]);
    const raw = JSON.parse(JSON.stringify(exportFlxJson(next))) as Record<string, unknown>;
    const back = importFlxJson(raw, p.venue);
    const floors = listDrawnFloors(back.venue);
    expect(floors).toHaveLength(1);
    expect(floors[0]!.name).toBe('Lantai D');
    expect(floors[0]!.elevationM).toBe(0.3);
    expect(back.venue.layers.some((l) => l.id === 'layer-drawn-floor-d')).toBe(true);
  });
});
