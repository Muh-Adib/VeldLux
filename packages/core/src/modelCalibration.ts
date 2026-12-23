/**
 * Calibrate — 1:1 scale / source unit / up-axis calibration for imported venue models
 * (FBX / GLB / OBJ meshes and DXF/DWG floor plans).
 *
 * All math is pure. `applyVenueCalibrationToProject` registers the transformed triangle
 * buffers under a deterministic, content-addressed venue id (`<base>@c<hash>`) and never
 * mutates the previous registry entry, so Undo/Redo, the browser BVH and the MCP server
 * (which replays the same command on its own registry) stay in sync.
 */
import { ensureDefaultMagicSplashMesh, getVenueMeshBuffers, registerVenueMeshBuffers, type LayerMeshBuffer } from './geometry';
import { computeRulerScale, extrudeVenueFromFloorPlan } from './modeling2d';
import type {
  Box3Bounds,
  CalibrationSourceUnit,
  Vec3,
  Venue,
  VenueModelCalibration,
  VeldLuxProject,
} from './types';

export const CALIBRATION_UNIT_METERS: Readonly<Record<CalibrationSourceUnit, number>> = Object.freeze({
  mm: 0.001,
  cm: 0.01,
  m: 1,
  inch: 0.0254,
  ft: 0.3048,
});

export const CALIBRATION_UNITS: readonly CalibrationSourceUnit[] = ['mm', 'cm', 'm', 'inch', 'ft'];

/** Plausible building envelope in meters (outside → warning). */
export const PLAUSIBLE_VENUE_MIN_M = 3;
export const PLAUSIBLE_VENUE_MAX_M = 500;

export type VenueCalibrationTarget = Omit<VenueModelCalibration, 'original'> & {
  original?: VenueModelCalibration['original'];
};

type AxisState = { scaleFactor: number; upAxis: 'Y' | 'Z' };

export function isMeshVenue(venue: Venue): boolean {
  return venue.sourceKind === 'fbx' || venue.sourceKind === 'glb' || venue.sourceKind === 'obj';
}

/** Venues the Calibrate tool can act on (imported mesh models or CAD floor plans). */
export function canCalibrateVenue(venue: Venue): boolean {
  return isMeshVenue(venue) || Boolean(venue.floorPlan);
}

/** Closest named unit for a meters-per-unit factor (exact match within 0.5%). */
export function inferCalibrationUnit(scaleFactor: number): CalibrationSourceUnit | null {
  for (const u of CALIBRATION_UNITS) {
    const m = CALIBRATION_UNIT_METERS[u];
    if (Math.abs(scaleFactor - m) / m < 0.005) return u;
  }
  return null;
}

/** Current calibration of a venue (explicit, or derived from legacy `scaleFactor`/`sourceUnit`). */
export function resolveVenueCalibration(venue: Venue): VenueModelCalibration {
  if (venue.calibration) return venue.calibration;
  const scaleFactor =
    !isMeshVenue(venue) && venue.floorPlan
      ? computeRulerScale(venue.floorPlan.ruler)
      : venue.scaleFactor > 0
        ? venue.scaleFactor
        : 1;
  const sourceUnit = inferCalibrationUnit(scaleFactor) ?? venue.sourceUnit;
  const base = { sourceUnit, scaleFactor, upAxis: 'Y' as const };
  return { ...base, method: 'auto', original: { ...base } };
}

export function calibrationForSourceUnit(
  current: VenueModelCalibration,
  unit: CalibrationSourceUnit,
): VenueCalibrationTarget {
  return {
    ...current,
    sourceUnit: unit,
    scaleFactor: CALIBRATION_UNIT_METERS[unit],
    method: 'unit',
    reference: `Source unit ${unit}`,
  };
}

export type CalibrationComputation =
  | { ok: true; target: VenueCalibrationTarget; ratio: number; measuredM: number }
  | { ok: false; error: 'invalid-real-distance' | 'degenerate-measurement' | 'ratio-out-of-range' };

function finishScale(
  current: VenueModelCalibration,
  measuredM: number,
  realM: number,
  method: 'two-point' | 'axis',
  reference: string,
): CalibrationComputation {
  if (!Number.isFinite(realM) || realM <= 0) return { ok: false, error: 'invalid-real-distance' };
  if (!Number.isFinite(measuredM) || measuredM < 1e-6) return { ok: false, error: 'degenerate-measurement' };
  const ratio = realM / measuredM;
  if (!(ratio > 1e-4 && ratio < 1e4)) return { ok: false, error: 'ratio-out-of-range' };
  const scaleFactor = current.scaleFactor * ratio;
  return {
    ok: true,
    ratio,
    measuredM,
    target: {
      ...current,
      scaleFactor,
      sourceUnit: inferCalibrationUnit(scaleFactor) ?? current.sourceUnit,
      method,
      reference,
    },
  };
}

/** (a) Two picked model points (current world meters) + real distance → uniform scale. */
export function computeTwoPointCalibration(
  current: VenueModelCalibration,
  p1: Vec3,
  p2: Vec3,
  realDistanceM: number,
): CalibrationComputation {
  const measured = Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
  return finishScale(current, measured, realDistanceM, 'two-point', `2-point ${realDistanceM} m`);
}

export type CalibrationAxis = 'width' | 'depth' | 'height';

/** (b) Real dimension of one bounding-box axis (W = X, D = Z, H = Y) → uniform scale. */
export function computeAxisCalibration(
  current: VenueModelCalibration,
  bounds: Box3Bounds,
  axis: CalibrationAxis,
  realM: number,
): CalibrationComputation {
  const d = measureCalibratedBounds(bounds);
  const measured = axis === 'width' ? d.widthM : axis === 'depth' ? d.depthM : d.heightM;
  return finishScale(current, measured, realM, 'axis', `${axis} ${realM} m`);
}

export interface CalibratedDimensions {
  widthM: number;
  depthM: number;
  heightM: number;
  maxM: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function measureCalibratedBounds(bounds: Box3Bounds): CalibratedDimensions {
  const widthM = r3(bounds.max.x - bounds.min.x);
  const heightM = r3(bounds.max.y - bounds.min.y);
  const depthM = r3(bounds.max.z - bounds.min.z);
  return { widthM, depthM, heightM, maxM: Math.max(widthM, depthM, heightM) };
}

export interface CalibrationWarning {
  code: 'too-small' | 'too-large';
  message: string;
}

export function assessCalibratedVenueSize(d: CalibratedDimensions): CalibrationWarning[] {
  const out: CalibrationWarning[] = [];
  if (d.maxM < PLAUSIBLE_VENUE_MIN_M) {
    out.push({
      code: 'too-small',
      message: `Model hanya ${d.maxM.toFixed(2)} m — terlalu kecil untuk gedung (< ${PLAUSIBLE_VENUE_MIN_M} m). Cek satuan sumber.`,
    });
  }
  if (d.maxM > PLAUSIBLE_VENUE_MAX_M) {
    out.push({
      code: 'too-large',
      message: `Model ${d.maxM.toFixed(1)} m — terlalu besar untuk gedung (> ${PLAUSIBLE_VENUE_MAX_M} m). Cek satuan sumber.`,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Transforms: current = s0 · R0 · raw  →  target = (s1/s0) · R1 · R0⁻¹ · current
// R(Y) = I, R(Z) = (x, y, z) → (x, z, -y)
// ---------------------------------------------------------------------------

function rotateUp(x: number, y: number, z: number, from: 'Y' | 'Z', to: 'Y' | 'Z'): [number, number, number] {
  if (from === to) return [x, y, z];
  // Undo Z→Y if needed, then apply.
  if (from === 'Z' && to === 'Y') return [x, -z, y];
  return [x, z, -y];
}

export function transformPointForCalibration(p: Vec3, from: AxisState, to: AxisState): Vec3 {
  const k = to.scaleFactor / from.scaleFactor;
  const [x, y, z] = rotateUp(p.x, p.y, p.z, from.upAxis, to.upAxis);
  const fix = (v: number) => (Object.is(v * k, -0) ? 0 : v * k);
  return { x: fix(x), y: fix(y), z: fix(z) };
}

export function transformBoundsForCalibration(b: Box3Bounds, from: AxisState, to: AxisState): Box3Bounds {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) {
        const q = transformPointForCalibration({ x, y, z }, from, to);
        min.x = Math.min(min.x, q.x);
        min.y = Math.min(min.y, q.y);
        min.z = Math.min(min.z, q.z);
        max.x = Math.max(max.x, q.x);
        max.y = Math.max(max.y, q.y);
        max.z = Math.max(max.z, q.z);
      }
  const r = (v: number) => Math.round(v * 1000) / 1000 || 0;
  return { min: { x: r(min.x), y: r(min.y), z: r(min.z) }, max: { x: r(max.x), y: r(max.y), z: r(max.z) } };
}

export function transformMeshBuffersForCalibration(
  buffers: readonly LayerMeshBuffer[],
  from: AxisState,
  to: AxisState,
): LayerMeshBuffer[] {
  const k = to.scaleFactor / from.scaleFactor;
  return buffers.map((buf) => {
    const pos = new Float32Array(buf.positions.length);
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = rotateUp(buf.positions[i]!, buf.positions[i + 1]!, buf.positions[i + 2]!, from.upAxis, to.upAxis);
      pos[i] = x * k;
      pos[i + 1] = y * k;
      pos[i + 2] = z * k;
    }
    let normals = buf.normals;
    if (from.upAxis !== to.upAxis) {
      normals = new Float32Array(buf.normals.length);
      for (let i = 0; i < normals.length; i += 3) {
        const [x, y, z] = rotateUp(buf.normals[i]!, buf.normals[i + 1]!, buf.normals[i + 2]!, from.upAxis, to.upAxis);
        normals[i] = x;
        normals[i + 1] = y;
        normals[i + 2] = z;
      }
    }
    return { ...buf, positions: pos, normals };
  });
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
  return id.replace(/@c[0-9a-z]+$/, '');
}

function sameState(a: AxisState, b: AxisState): boolean {
  return a.upAxis === b.upAxis && Math.abs(a.scaleFactor - b.scaleFactor) <= Math.abs(a.scaleFactor) * 1e-9;
}

function legacyUnit(u: CalibrationSourceUnit, fallback: Venue['sourceUnit']): Venue['sourceUnit'] {
  return u === 'mm' || u === 'cm' || u === 'm' ? u : fallback;
}

/**
 * Applies a calibration target to the project venue (fail-closed on invalid input).
 * Devices (projectors, fixtures) keep their world positions; scale-dependent venue
 * metadata (bounds, layers, trusses, soffits, floor zones, target partitions, stage
 * datum) follow. An up-axis change clears auto-detected trusses/soffits/zones since
 * their axes are no longer meaningful.
 */
export function applyVenueCalibrationToProject(
  project: VeldLuxProject,
  target: VenueCalibrationTarget,
): VeldLuxProject {
  const venue = project.venue;
  if (!canCalibrateVenue(venue)) return project;
  if (!Number.isFinite(target.scaleFactor) || target.scaleFactor <= 0) return project;
  if (target.upAxis !== 'Y' && target.upAxis !== 'Z') return project;
  if (!CALIBRATION_UNITS.includes(target.sourceUnit)) return project;

  const current = resolveVenueCalibration(venue);
  const mesh = isMeshVenue(venue);
  const to: AxisState = { scaleFactor: target.scaleFactor, upAxis: mesh ? target.upAxis : 'Y' };
  const from: AxisState = { scaleFactor: current.scaleFactor, upAxis: mesh ? current.upAxis : 'Y' };
  const ratio = to.scaleFactor / from.scaleFactor;
  if (!(ratio > 1e-4 && ratio < 1e4)) return project;
  if (sameState(from, to)) return project;

  const original = target.original ?? current.original;
  const calibration: VenueModelCalibration = {
    sourceUnit: target.sourceUnit,
    scaleFactor: to.scaleFactor,
    upAxis: to.upAxis,
    method: target.method,
    ...(target.reference ? { reference: target.reference } : {}),
    original,
  };
  const base = baseVenueId(venue.id);
  const isOriginal = sameState(to, { scaleFactor: original.scaleFactor, upAxis: mesh ? original.upAxis : 'Y' });
  const nextId = isOriginal ? base : `${base}@c${fnv1a(`${to.scaleFactor.toPrecision(12)}|${to.upAxis}`)}`;
  const rotated = from.upAxis !== to.upAxis;
  const verified =
    target.method === 'two-point' || target.method === 'axis'
      ? { scaleVerified: true, scaleReference: target.reference ?? venue.scaleReference }
      : {};

  let nextVenue: Venue;
  if (!mesh && venue.floorPlan) {
    // CAD floor plan: scale the plan footprint via its ruler; wall/pillar heights stay in meters.
    const spec = {
      ...venue.floorPlan,
      ruler: { ...venue.floorPlan.ruler, realDistanceM: venue.floorPlan.ruler.realDistanceM * ratio },
    };
    const ex = extrudeVenueFromFloorPlan(spec, { venueId: nextId, venueName: venue.name });
    const prevLayers = new Map(venue.layers.map((l) => [l.id, l]));
    nextVenue = {
      ...venue,
      ...verified,
      id: nextId,
      scaleFactor: to.scaleFactor,
      sourceUnit: legacyUnit(target.sourceUnit, venue.sourceUnit),
      bounds: ex.bounds,
      layers: ex.layers.map((l) => {
        const prev = prevLayers.get(l.id);
        return prev ? { ...l, visible: prev.visible, role: prev.role, deleted: prev.deleted, locked: prev.locked } : l;
      }),
      trusses: ex.trusses,
      floorZones: ex.floorZones,
      floorPlan: spec,
      calibration,
    };
  } else {
    ensureDefaultMagicSplashMesh(venue);
    const buffers = getVenueMeshBuffers(venue.id);
    if (buffers && buffers.length > 0) {
      registerVenueMeshBuffers(nextId, transformMeshBuffersForCalibration(buffers, from, to));
    }
    const tb = (b: Box3Bounds) => transformBoundsForCalibration(b, from, to);
    nextVenue = {
      ...venue,
      ...verified,
      id: nextId,
      scaleFactor: to.scaleFactor,
      sourceUnit: legacyUnit(target.sourceUnit, venue.sourceUnit),
      bounds: tb(venue.bounds),
      layers: venue.layers.map((l) => ({ ...l, bounds: tb(l.bounds) })),
      ceilingClipY: rotated || venue.ceilingClipY === undefined ? undefined : venue.ceilingClipY * ratio,
      trusses: rotated
        ? []
        : venue.trusses.map((t) => ({
            ...t,
            position: { x: t.position.x * ratio, y: t.position.y * ratio, z: t.position.z * ratio },
            spanLength: t.spanLength * ratio,
            yBottom: t.yBottom * ratio,
            yRig: t.yRig * ratio,
          })),
      soffits: rotated
        ? []
        : venue.soffits.map((s) => ({ ...s, bounds: tb(s.bounds), undersideY: s.undersideY * ratio })),
      floorZones: rotated
        ? undefined
        : venue.floorZones?.map((fz) => ({
            ...fz,
            minX: fz.minX * ratio,
            maxX: fz.maxX * ratio,
            minZ: fz.minZ * ratio,
            maxZ: fz.maxZ * ratio,
            floorY: fz.floorY !== undefined ? fz.floorY * ratio : undefined,
          })),
      calibration,
    };
  }

  const targetPartitions = rotated
    ? undefined
    : project.targetPartitions?.map((tp) => {
        const w = Math.round(tp.widthM * ratio * 100) / 100;
        const h = Math.round(tp.heightM * ratio * 100) / 100;
        return {
          ...tp,
          bounds: transformBoundsForCalibration(tp.bounds, from, to),
          widthM: w,
          heightM: h,
          areaM2: Math.round(w * h * 100) / 100,
          availableThrowM: Math.round(tp.availableThrowM * ratio * 100) / 100,
          mountY: Math.round(tp.mountY * ratio * 100) / 100,
        };
      });
  const stageDatum = project.stageDatum
    ? { ...project.stageDatum, originM: transformPointForCalibration(project.stageDatum.originM, from, to) }
    : undefined;

  return { ...project, venue: nextVenue, targetPartitions, stageDatum };
}
