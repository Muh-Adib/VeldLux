/**
 * Draw Floor — user-drawn floor polygons (meters, datum plane) for venues without a 3D model.
 *
 * Pure geometry (validation, snapping, session reducer) plus a deterministic venue
 * integration: every drawn floor is stored as a `FloorPlanRoomPolygon` (`drawn: true`)
 * inside `venue.floorPlan`, so the existing extrusion, hydrator, BVH, `.flx.json`
 * round-trip and LiveSync/MCP replay paths keep working unchanged.
 */
import { extrudeVenueFromFloorPlan, computeRulerScale } from './modeling2d';
import type { FloorPlanRoomPolygon, FloorPlanRuler, FloorPlanSpec, Vec2, Venue, VeldLuxProject } from './types';

export interface FloorPointXZ {
  x: number;
  z: number;
}

export type FloorPolygonIssue =
  | 'too-few-points'
  | 'non-finite'
  | 'duplicate-vertex'
  | 'zero-area'
  | 'self-intersection';

export interface FloorPolygonValidation {
  valid: boolean;
  issues: FloorPolygonIssue[];
  areaM2: number;
  perimeterM: number;
  orientation: 'ccw' | 'cw' | 'degenerate';
  /** Same vertices re-ordered to CCW (positive signed area in X/Z). */
  normalized: FloorPointXZ[];
}

export const DRAWN_FLOOR_ID_PREFIX = 'drawn-floor-';
export const DRAWN_FLOOR_LAYER_PREFIX = 'layer-drawn-floor-';
const MIN_AREA_M2 = 1e-4;
const DUP_EPS_M = 1e-6;

/** Shoelace signed area on the X/Z plane (positive = CCW in X→Z). */
export function signedAreaXZ(points: readonly FloorPointXZ[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

function cross(o: FloorPointXZ, a: FloorPointXZ, b: FloorPointXZ): number {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
}

function onSegment(p: FloorPointXZ, q: FloorPointXZ, r: FloorPointXZ): boolean {
  return (
    Math.min(p.x, r.x) - 1e-12 <= q.x &&
    q.x <= Math.max(p.x, r.x) + 1e-12 &&
    Math.min(p.z, r.z) - 1e-12 <= q.z &&
    q.z <= Math.max(p.z, r.z) + 1e-12
  );
}

/** Closed-segment intersection test (touching counts as intersecting). */
export function segmentsIntersectXZ(
  a1: FloorPointXZ,
  a2: FloorPointXZ,
  b1: FloorPointXZ,
  b2: FloorPointXZ,
): boolean {
  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);
  const eps = 1e-12;
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) {
    return true;
  }
  if (Math.abs(d1) <= eps && onSegment(b1, a1, b2)) return true;
  if (Math.abs(d2) <= eps && onSegment(b1, a2, b2)) return true;
  if (Math.abs(d3) <= eps && onSegment(a1, b1, a2)) return true;
  if (Math.abs(d4) <= eps && onSegment(a1, b2, a2)) return true;
  return false;
}

/** Validates a closed floor polygon: ≥3 finite unique vertices, area > 0, no self-intersection. */
export function validateFloorPolygon(points: readonly FloorPointXZ[]): FloorPolygonValidation {
  const issues: FloorPolygonIssue[] = [];
  const n = points.length;
  if (n < 3) issues.push('too-few-points');
  if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z))) issues.push('non-finite');

  let hasDup = false;
  for (let i = 0; i < n && !hasDup; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.hypot(points[i]!.x - points[j]!.x, points[i]!.z - points[j]!.z) < DUP_EPS_M) {
        hasDup = true;
        break;
      }
    }
  }
  if (hasDup) issues.push('duplicate-vertex');

  const finite = !issues.includes('non-finite');
  const signed = finite && n >= 3 ? signedAreaXZ(points) : 0;
  const areaM2 = Math.abs(signed);
  if (finite && n >= 3 && areaM2 < MIN_AREA_M2) issues.push('zero-area');

  if (finite && n >= 4 && !hasDup) {
    outer: for (let i = 0; i < n; i++) {
      const a1 = points[i]!;
      const a2 = points[(i + 1) % n]!;
      for (let j = i + 1; j < n; j++) {
        // Skip adjacent edges (share a vertex)
        if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
        const b1 = points[j]!;
        const b2 = points[(j + 1) % n]!;
        if (segmentsIntersectXZ(a1, a2, b1, b2)) {
          issues.push('self-intersection');
          break outer;
        }
      }
    }
  }

  let perimeterM = 0;
  if (finite) {
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      const q = points[(i + 1) % n]!;
      perimeterM += Math.hypot(q.x - p.x, q.z - p.z);
    }
  }

  const orientation: FloorPolygonValidation['orientation'] =
    areaM2 < MIN_AREA_M2 ? 'degenerate' : signed > 0 ? 'ccw' : 'cw';
  const copy = points.map((p) => ({ x: p.x, z: p.z }));
  const normalized = orientation === 'cw' ? copy.reverse() : copy;

  return { valid: issues.length === 0, issues, areaM2, perimeterM, orientation, normalized };
}

export interface FloorSnapContext {
  points: readonly FloorPointXZ[];
  /** Grid size in meters (0 disables grid snapping). */
  gridM: number;
  /** Datum origin on X/Z used as grid origin. */
  originXZ?: FloorPointXZ;
  /** Radius (m) for vertex/edge snapping. */
  snapRadiusM?: number;
  /** Shift held: constrain to horizontal/vertical from the last point. */
  ortho?: boolean;
}

export interface FloorSnapResult {
  point: FloorPointXZ;
  snap: 'vertex' | 'edge' | 'grid' | 'none';
  ortho: boolean;
  vertexIndex?: number;
}

function roundTo(v: number, step: number, origin: number): number {
  return Math.round((v - origin) / step) * step + origin;
}

function closestOnSegment(p: FloorPointXZ, a: FloorPointXZ, b: FloorPointXZ): FloorPointXZ {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-18) return { x: a.x, z: a.z };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return { x: a.x + t * dx, z: a.z + t * dz };
}

/** Snaps a raw datum-plane point: vertex > edge > grid, with optional Shift ortho lock. */
export function snapFloorPoint(raw: FloorPointXZ, ctx: FloorSnapContext): FloorSnapResult {
  const radius = ctx.snapRadiusM ?? 0.25;
  const origin = ctx.originXZ ?? { x: 0, z: 0 };
  const last = ctx.points[ctx.points.length - 1];
  const ortho = Boolean(ctx.ortho && last);

  let candidate = { x: raw.x, z: raw.z };
  if (ortho && last) {
    if (Math.abs(raw.x - last.x) >= Math.abs(raw.z - last.z)) candidate = { x: raw.x, z: last.z };
    else candidate = { x: last.x, z: raw.z };
  }

  // Vertex snap
  let bestIdx = -1;
  let bestD = radius;
  ctx.points.forEach((p, i) => {
    const d = Math.hypot(p.x - candidate.x, p.z - candidate.z);
    if (d <= bestD + 1e-12) {
      // Prefer the first vertex (closing target) on ties.
      if (bestIdx === -1 || d < bestD - 1e-9) {
        bestIdx = i;
        bestD = d;
      }
    }
  });
  if (bestIdx >= 0) {
    const v = ctx.points[bestIdx]!;
    return { point: { x: v.x, z: v.z }, snap: 'vertex', ortho, vertexIndex: bestIdx };
  }

  // Edge snap (not in ortho mode, which already constrains one axis)
  if (!ortho) {
    let bestEdge: FloorPointXZ | null = null;
    let bestEd = radius;
    for (let i = 0; i + 1 < ctx.points.length; i++) {
      const c = closestOnSegment(candidate, ctx.points[i]!, ctx.points[i + 1]!);
      const d = Math.hypot(c.x - candidate.x, c.z - candidate.z);
      if (d <= bestEd) {
        bestEd = d;
        bestEdge = c;
      }
    }
    if (bestEdge) return { point: bestEdge, snap: 'edge', ortho };
  }

  if (ctx.gridM > 0) {
    const g = ctx.gridM;
    const snapped = {
      x: ortho && last && candidate.x === last.x ? last.x : roundTo(candidate.x, g, origin.x),
      z: ortho && last && candidate.z === last.z ? last.z : roundTo(candidate.z, g, origin.z),
    };
    return { point: snapped, snap: 'grid', ortho };
  }
  return { point: candidate, snap: 'none', ortho };
}

/** Point at `lengthM` from `from` in the direction of `toward` (defaults to +X when coincident). */
export function pointAtLength(from: FloorPointXZ, toward: FloorPointXZ, lengthM: number): FloorPointXZ {
  const dx = toward.x - from.x;
  const dz = toward.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-9) return { x: from.x + lengthM, z: from.z };
  return { x: from.x + (dx / len) * lengthM, z: from.z + (dz / len) * lengthM };
}

// ---------------------------------------------------------------------------
// Draw session reducer (pure; the UI keeps it in React state)
// ---------------------------------------------------------------------------

export interface DrawFloorSession {
  status: 'drawing' | 'closed';
  points: FloorPointXZ[];
  validation: FloorPolygonValidation | null;
}

export type DrawFloorAction =
  | { type: 'add-point'; point: FloorPointXZ }
  | { type: 'add-length'; lengthM: number; toward: FloorPointXZ }
  | { type: 'remove-last' }
  | { type: 'close' }
  | { type: 'cancel' };

export const INITIAL_DRAW_FLOOR_SESSION: DrawFloorSession = Object.freeze({
  status: 'drawing',
  points: [],
  validation: null,
}) as DrawFloorSession;

function tryClose(points: FloorPointXZ[]): DrawFloorSession {
  const validation = validateFloorPolygon(points);
  if (!validation.valid) return { status: 'drawing', points, validation };
  return { status: 'closed', points: validation.normalized, validation };
}

export function drawFloorReducer(state: DrawFloorSession, action: DrawFloorAction): DrawFloorSession {
  switch (action.type) {
    case 'cancel':
      return INITIAL_DRAW_FLOOR_SESSION;
    case 'remove-last':
      if (state.status === 'closed') return { status: 'drawing', points: state.points, validation: null };
      if (state.points.length === 0) return state;
      return { status: 'drawing', points: state.points.slice(0, -1), validation: null };
    case 'close':
      if (state.status === 'closed') return state;
      return tryClose(state.points);
    case 'add-point': {
      if (state.status === 'closed') return state;
      const p = action.point;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return state;
      const first = state.points[0];
      if (first && state.points.length >= 3 && Math.hypot(first.x - p.x, first.z - p.z) < DUP_EPS_M) {
        return tryClose(state.points);
      }
      const last = state.points[state.points.length - 1];
      if (last && Math.hypot(last.x - p.x, last.z - p.z) < DUP_EPS_M) return state;
      return { status: 'drawing', points: [...state.points, { x: p.x, z: p.z }], validation: null };
    }
    case 'add-length': {
      const last = state.points[state.points.length - 1];
      if (!last || state.status === 'closed') return state;
      if (!Number.isFinite(action.lengthM) || action.lengthM <= 0) return state;
      return drawFloorReducer(state, {
        type: 'add-point',
        point: pointAtLength(last, action.toward, action.lengthM),
      });
    }
    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Venue integration
// ---------------------------------------------------------------------------

const IDENTITY_RULER: FloorPlanRuler = {
  p1: { u: 0, v: 0 },
  p2: { u: 1, v: 0 },
  realDistanceM: 1,
  origin: { u: 0, v: 0 },
  rotationDeg: 0,
};

/** Inverse of `mapPlanPointToWorldXZ`: world meters (x, z) → plan units (u, v). */
export function worldXZToPlanPoint(pt: FloorPointXZ, ruler: FloorPlanRuler): Vec2 {
  const s = computeRulerScale(ruler);
  const a = ((ruler.rotationDeg ?? 0) * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // x = s(ca du - sa dv); -z = s(sa du + ca dv)
  const X = pt.x / s;
  const Z = -pt.z / s;
  const du = ca * X + sa * Z;
  const dv = -sa * X + ca * Z;
  return { u: du + ruler.origin.u, v: dv + ruler.origin.v };
}

function planToWorld(pt: Vec2, ruler: FloorPlanRuler): FloorPointXZ {
  const s = computeRulerScale(ruler);
  const a = ((ruler.rotationDeg ?? 0) * Math.PI) / 180;
  const du = pt.u - ruler.origin.u;
  const dv = pt.v - ruler.origin.v;
  return { x: s * (Math.cos(a) * du - Math.sin(a) * dv), z: -s * (Math.sin(a) * du + Math.cos(a) * dv) };
}

export function isDrawnFloorRoom(room: FloorPlanRoomPolygon): boolean {
  return room.drawn === true;
}

/** True when the venue is not backed by an imported mesh model (FBX/GLB/OBJ). */
export function canDrawFloorOnVenue(venue: Venue): boolean {
  if (venue.sourceKind === 'fbx' || venue.sourceKind === 'glb' || venue.sourceKind === 'obj') return false;
  return venue.sourceKind === 'floor-plan' || Boolean(venue.floorPlan) || !venue.modelUrl;
}

export function createDrawnFloorRoom(
  points: readonly FloorPointXZ[],
  opts: { id: string; name: string; elevationM: number; ruler?: FloorPlanRuler },
): FloorPlanRoomPolygon {
  const ruler = opts.ruler ?? IDENTITY_RULER;
  const id = opts.id.startsWith(DRAWN_FLOOR_ID_PREFIX) ? opts.id : `${DRAWN_FLOOR_ID_PREFIX}${opts.id}`;
  return {
    id,
    name: opts.name,
    outer: points.map((p) => worldXZToPlanPoint(p, ruler)),
    elevationM: opts.elevationM,
    sectorHint: opts.name,
    drawn: true,
  };
}

export interface DrawnFloorSummary {
  id: string;
  layerId: string;
  name: string;
  elevationM: number;
  points: FloorPointXZ[];
  areaM2: number;
  room: FloorPlanRoomPolygon;
}

export function drawnFloorLayerId(roomId: string): string {
  return `layer-${roomId}`;
}

export function listDrawnFloors(venue: Venue): DrawnFloorSummary[] {
  const fp = venue.floorPlan;
  if (!fp) return [];
  return fp.rooms.filter(isDrawnFloorRoom).map((room) => {
    const points = room.outer.map((p) => planToWorld(p, fp.ruler));
    return {
      id: room.id,
      layerId: drawnFloorLayerId(room.id),
      name: room.name,
      elevationM: room.elevationM,
      points,
      areaM2: Math.abs(signedAreaXZ(points)),
      room,
    };
  });
}

/** Re-projects world-meter vertices into an existing drawn room (vertex edit). */
export function updateDrawnFloorRoomPoints(
  room: FloorPlanRoomPolygon,
  points: readonly FloorPointXZ[],
  ruler: FloorPlanRuler,
): FloorPlanRoomPolygon {
  return { ...room, outer: points.map((p) => worldXZToPlanPoint(p, ruler)) };
}

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function baseVenueId(id: string): string {
  return id.replace(/@f[0-9a-z]+$/, '');
}

/**
 * Pure (besides registering BVH buffers under a deterministic, content-addressed venue id)
 * application of drawn floors to a project. Invalid rooms → the original project is
 * returned unchanged (fail-closed). Previous buffers stay registered under the previous id
 * so Undo/Redo always restore matching geometry.
 */
export function applyDrawnFloorsToProject(
  project: VeldLuxProject,
  drawnRooms: readonly FloorPlanRoomPolygon[],
): VeldLuxProject {
  const venue = project.venue;
  if (!canDrawFloorOnVenue(venue)) return project;
  const spec: FloorPlanSpec = venue.floorPlan ?? {
    fileName: 'drawn-floors.json',
    widthUnits: 0,
    heightUnits: 0,
    ruler: IDENTITY_RULER,
    walls: [],
    rooms: [],
  };

  const ids = new Set<string>();
  for (const room of drawnRooms) {
    if (!room.id.startsWith(DRAWN_FLOOR_ID_PREFIX) || ids.has(room.id)) return project;
    ids.add(room.id);
    const world = room.outer.map((p) => planToWorld(p, spec.ruler));
    if (!validateFloorPolygon(world).valid || !Number.isFinite(room.elevationM)) return project;
  }

  const rooms = [
    ...spec.rooms.filter((r) => !isDrawnFloorRoom(r)),
    ...drawnRooms.map((r) => ({ ...r, drawn: true as const })),
  ];
  const nextSpec: FloorPlanSpec = { ...spec, rooms };
  const drawnOnly = rooms.filter(isDrawnFloorRoom);
  const base = baseVenueId(venue.id);
  const nextId = drawnOnly.length === 0 ? base : `${base}@f${fnv1a(JSON.stringify(drawnOnly))}`;
  const extruded = extrudeVenueFromFloorPlan(nextSpec, { venueId: nextId, venueName: venue.name });

  const prevLayers = new Map(venue.layers.map((l) => [l.id, l]));
  const layers = extruded.layers.map((l) => {
    const prev = prevLayers.get(l.id);
    return prev
      ? { ...l, visible: prev.visible, role: prev.role, locked: prev.locked, deleted: prev.deleted, materialOverride: prev.materialOverride }
      : l;
  });

  return {
    ...project,
    venue: {
      ...venue,
      id: nextId,
      sourceKind: 'floor-plan',
      bounds: extruded.bounds,
      layers,
      trusses: extruded.trusses,
      floorZones: extruded.floorZones,
      floorPlan: nextSpec,
    },
  };
}
