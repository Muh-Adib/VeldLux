import { effectiveHeadVShiftPct } from './catalog';
import { ensureDefaultMagicSplashMesh, raycastVenue, resolveVenueFloorZones } from './geometry';
import {
  computeProjectorBasis,
  floorFootprintXZ,
  measureHead,
  projectorRasterRay,
  resolveHeadFloorY,
} from './optics';
import type {
  CalibrationGridSpec,
  CornerPinWarp,
  CoverageGap,
  PolygonMask,
  ProjectionSurface,
  ProjectionTargetPartition,
  ProjectorHead,
  ScreenGroup,
  SeamMeasurement,
  SharedCanvasSlice,
  SoftEdgeCurve,
  Vec2,
  Vec3,
  Venue,
  WalkableFloorZone,
} from './types';

/**
 * BlendAndMaskEngine:
 * Deep module for wall & floor surface detection, Shared Canvas panoramic UV slicing,
 * S-Curve / Gamma 2.2 seam solving, 3x3 DLT Corner-Pin homography, feathered SDF
 * Polygon Masks, 1:1 physical-aspect calibration grid math, and coverage gap QC.
 */

export function evaluateBlendCurve(t: number, curve: SoftEdgeCurve): number {
  const x = Math.max(0, Math.min(1, t));
  if (curve === 'linear') return x;
  if (curve === 'gamma22') return Math.pow(x, 1 / 2.2);
  // Smooth S-Curve (cosine) so f(t) + f(1-t) = 1.000000 across [0..1]
  return 0.5 - 0.5 * Math.cos(Math.PI * x);
}

/**
 * Evaluates 4-edge soft-edge blend attenuation weight in [0..1] for raster UV (u, v).
 */
export function evaluateQuadEdgeBlend(
  u: number,
  v: number,
  slice: SharedCanvasSlice | undefined,
  enabled: boolean,
  curve: SoftEdgeCurve,
): number {
  if (!enabled || !slice) return 1.0;
  let w = 1.0;
  if (slice.edgeBlendLeft > 0.005 && u < slice.edgeBlendLeft) {
    w *= evaluateBlendCurve(u / slice.edgeBlendLeft, curve);
  }
  if (slice.edgeBlendRight > 0.005 && 1 - u < slice.edgeBlendRight) {
    w *= evaluateBlendCurve((1 - u) / slice.edgeBlendRight, curve);
  }
  if (slice.edgeBlendBottom > 0.005 && v < slice.edgeBlendBottom) {
    w *= evaluateBlendCurve(v / slice.edgeBlendBottom, curve);
  }
  if (slice.edgeBlendTop > 0.005 && 1 - v < slice.edgeBlendTop) {
    w *= evaluateBlendCurve((1 - v) / slice.edgeBlendTop, curve);
  }
  return w;
}

/**
 * Solves the 3x3 projective homography H (row-major 9 floats) mapping unit raster
 * square [(0,0), (1,0), (1,1), (0,1)] -> warped quad [sw, se, ne, nw], and returns
 * its inverse H^-1 so shader & CPU map output raster UV -> unwarped content UV!
 */
export function solveInverseHomography(warp?: CornerPinWarp): number[] {
  if (!warp || !warp.enabled) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  const src: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const dst: Array<[number, number]> = [
    [warp.sw.u, warp.sw.v],
    [warp.se.u, warp.se.v],
    [warp.ne.u, warp.ne.v],
    [warp.nw.u, warp.nw.v],
  ];

  // Solve 8x8 linear system A * h = b mapping dst -> src directly (so H_inv * dst = src!)
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i];
    const [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = gaussianSolve8(A, b);
  if (!h) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomographyUV(mat9: number[], u: number, v: number): Vec2 {
  const denom = mat9[6] * u + mat9[7] * v + mat9[8];
  if (Math.abs(denom) < 1e-6) return { u, v };
  return {
    u: (mat9[0] * u + mat9[1] * v + mat9[2]) / denom,
    v: (mat9[3] * u + mat9[4] * v + mat9[5]) / denom,
  };
}

function gaussianSolve8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-10) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates all PolygonMasks for raster coordinate (u, v) in [0..1]^2.
 * By default (`invert = false`), a PolygonMask blacks out its interior (e.g. pillar or doorway cutout)
 * with smooth feathering over `featherPct`. When `invert = true`, only the interior stays lit!
 */
export function evaluatePolygonMasks(u: number, v: number, masks: PolygonMask[]): number {
  if (!masks || masks.length === 0) return 1.0;
  let weight = 1.0;

  for (const mask of masks) {
    const pts = mask.points;
    if (!pts || pts.length < 3) continue;

    let inside = false;
    let minDist = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const pi = pts[i];
      const pj = pts[j];
      if (pi.v > v !== pj.v > v && u < ((pj.u - pi.u) * (v - pi.v)) / (pj.v - pi.v + 1e-12) + pi.u) {
        inside = !inside;
      }
      minDist = Math.min(minDist, pointToSegmentDist(u, v, pj.u, pj.v, pi.u, pi.v));
    }

    const signedInside = inside ? minDist : -minDist; // >0 inside, <0 outside
    const feather = Math.max(0.002, (mask.featherPct ?? 2) / 100);
    // Default mask blacks out interior: 0 inside, 1 outside
    const pass = mask.invert
      ? smoothstep(-feather, feather, signedInside)
      : smoothstep(-feather, feather, -signedInside);
    weight *= pass;
  }

  return weight;
}

interface WallHeadInterval {
  head: ProjectorHead;
  sCenter: number;
  sMin: number;
  sMax: number;
  widthM: number;
  yMin: number;
  yMax: number;
  normal: { x: number; y: number; z: number };
}

function computeWallGroupIntervals(
  members: ProjectorHead[],
  venue: Venue,
): { intervals: WallHeadInterval[]; totalSpanM: number; minY: number; maxY: number; avgNormal: { x: number; y: number; z: number } } {
  ensureDefaultMagicSplashMesh(venue);
  const raw = members.map((head) => {
    const tel = measureHead(head, venue);
    return { head, tel };
  });

  // Compute mean inward horizontal wall normal so viewer left-to-right tangent T = (nz, 0, -nx)
  // orders SharedCanvas UV slices [0 -> 1] strictly left-to-right from the audience perspective
  // on ANY wall orientation (+X, -X, +Z, -Z, or diagonal), instead of hardcoded WAHANA_1 coordinates!
  let sumNx = 0;
  let sumNz = 0;
  for (const item of raw) {
    sumNx += item.tel.hitNormal.x;
    sumNz += item.tel.hitNormal.z;
  }
  const hLen = Math.hypot(sumNx, sumNz);
  const tanX = hLen > 1e-4 ? sumNz / hLen : 1;
  const tanZ = hLen > 1e-4 ? -sumNx / hLen : 0;

  raw.sort((a, b) => {
    const scoreA = a.tel.hitPoint.x * tanX + a.tel.hitPoint.z * tanZ;
    const scoreB = b.tel.hitPoint.x * tanX + b.tel.hitPoint.z * tanZ;
    return scoreA - scoreB;
  });

  const intervals: WallHeadInterval[] = [];
  let sCursor = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let nx = 0,
    ny = 0,
    nz = 0;

  for (let i = 0; i < raw.length; i++) {
    const { head, tel } = raw[i];
    if (i > 0) {
      const prev = raw[i - 1].tel;
      const chord = Math.hypot(
        tel.hitPoint.x - prev.hitPoint.x,
        tel.hitPoint.z - prev.hitPoint.z,
      );
      sCursor += chord;
    }
    const halfW = tel.beamWidthM / 2;
    const halfH = tel.beamHeightM / 2;
    const y0 = Math.max(0, tel.hitPoint.y - halfH);
    const y1 = Math.max(y0 + 0.5, tel.hitPoint.y + halfH);
    minY = Math.min(minY, y0);
    maxY = Math.max(maxY, y1);
    nx += tel.hitNormal.x;
    ny += tel.hitNormal.y;
    nz += tel.hitNormal.z;

    intervals.push({
      head,
      sCenter: sCursor,
      sMin: sCursor - halfW,
      sMax: sCursor + halfW,
      widthM: tel.beamWidthM,
      yMin: y0,
      yMax: y1,
      normal: tel.hitNormal,
    });
  }

  const sGlobalMin = intervals.length > 0 ? Math.min(...intervals.map((iv) => iv.sMin)) : 0;
  const sGlobalMax = intervals.length > 0 ? Math.max(...intervals.map((iv) => iv.sMax)) : 10;
  const span = Math.max(1, sGlobalMax - sGlobalMin);

  for (const iv of intervals) {
    iv.sCenter -= sGlobalMin;
    iv.sMin -= sGlobalMin;
    iv.sMax -= sGlobalMin;
  }

  const nLen = Math.hypot(nx, ny, nz) || 1;
  return {
    intervals,
    totalSpanM: span,
    minY: Number.isFinite(minY) ? minY : 0,
    maxY: Number.isFinite(maxY) ? maxY : 3.8,
    avgNormal: { x: nx / nLen, y: ny / nLen, z: nz / nLen },
  };
}

export function isIndependentProjector(
  head: Pick<ProjectorHead, 'groupId'>,
  groups: ReadonlyArray<Pick<ScreenGroup, 'id'>>,
): boolean {
  return !head.groupId || !groups.some((g) => g.id === head.groupId);
}

/**
 * Detects ProjectionSurfaces AND computes each ProjectorHead's panoramic SharedCanvasSlice
 * + 4-edge Soft Edge neighbor blend fractions for explicitly grouped ScreenGroups ONLY.
 * Independent projectors never get implicitly grouped, sliced, or edge-blended!
 */
export function detectSurfacesAndSlices(
  groups: ScreenGroup[],
  projectors: ProjectorHead[],
  venue: Venue,
): { groups: ScreenGroup[]; projectors: ProjectorHead[] } {
  ensureDefaultMagicSplashMesh(venue);
  const headUpdates = new Map<string, SharedCanvasSlice>();
  const groupSet = new Set(groups.map((g) => g.id));

  const nextGroups = groups.map((group) => {
    const members = projectors.filter((p) => p.groupId === group.id && p.power);
    if (members.length === 0) return group;

    if (group.orientation === 'floor') {
      const fps = members.map((head) => {
        const floorY = resolveHeadFloorY(head, venue);
        return { head, floorY, fp: floorFootprintXZ(head, floorY) };
      });
      const minX = Math.min(...fps.map((f) => f.fp.minX));
      const maxX = Math.max(...fps.map((f) => f.fp.maxX));
      const minZ = Math.min(...fps.map((f) => f.fp.minZ));
      const maxZ = Math.max(...fps.map((f) => f.fp.maxZ));
      const minFloorY = Math.min(...fps.map((f) => f.floorY));
      const maxFloorY = Math.max(...fps.map((f) => f.floorY));
      const spanX = Math.max(1, maxX - minX);
      const spanZ = Math.max(1, maxZ - minZ);

      for (let i = 0; i < fps.length; i++) {
        const a = fps[i];
        let blendMinX = 0,
          blendMaxX = 0,
          blendMinZ = 0,
          blendMaxZ = 0;

        for (let j = 0; j < fps.length; j++) {
          if (i === j) continue;
          const b = fps[j];
          const ox = Math.min(a.fp.maxX, b.fp.maxX) - Math.max(a.fp.minX, b.fp.minX);
          const oz = Math.min(a.fp.maxZ, b.fp.maxZ) - Math.max(a.fp.minZ, b.fp.minZ);
          if (ox <= 0.15 || oz <= 0.15) continue;

          if (ox < oz) {
            const frac = Math.min(0.45, ox / Math.max(0.2, a.fp.widthM));
            if (b.fp.minX < a.fp.minX) blendMinX = Math.max(blendMinX, frac);
            if (b.fp.maxX > a.fp.maxX) blendMaxX = Math.max(blendMaxX, frac);
          } else {
            const frac = Math.min(0.45, oz / Math.max(0.2, a.fp.heightM));
            if (b.fp.minZ < a.fp.minZ) blendMinZ = Math.max(blendMinZ, frac);
            if (b.fp.maxZ > a.fp.maxZ) blendMaxZ = Math.max(blendMaxZ, frac);
          }
        }

        // Map world XZ overlap edges into head's local (u, v) raster axes!
        const rot90 = Math.abs(Math.sin((a.head.yawDeg * Math.PI) / 180)) > 0.7;
        headUpdates.set(a.head.id, {
          uMin: Math.round(((a.fp.minX - minX) / spanX) * 1000) / 1000,
          uMax: Math.round(((a.fp.maxX - minX) / spanX) * 1000) / 1000,
          vMin: Math.round(((maxZ - a.fp.maxZ) / spanZ) * 1000) / 1000,
          vMax: Math.round(((maxZ - a.fp.minZ) / spanZ) * 1000) / 1000,
          edgeBlendLeft: rot90 ? blendMinZ : blendMinX,
          edgeBlendRight: rot90 ? blendMaxZ : blendMaxX,
          edgeBlendBottom: rot90 ? blendMinX : blendMaxZ,
          edgeBlendTop: rot90 ? blendMaxX : blendMinZ,
        });
      }

      const surface: ProjectionSurface = {
        groupId: group.id,
        orientation: group.orientation,
        shape: group.canvasShape ?? 'planar',
        normal: { x: 0, y: 1, z: 0 },
        widthM: Math.round(spanX * 10) / 10,
        heightM: Math.round(spanZ * 10) / 10,
        bounds: {
          min: { x: minX, y: Math.round(minFloorY * 1000) / 1000, z: minZ },
          max: { x: maxX, y: Math.round(Math.max(maxFloorY, minFloorY + 0.05) * 1000) / 1000, z: maxZ },
        },
        foldMaskAngleDeg: 81,
      };
      return { ...group, surface };
    }

    // Wall / Custom / Cylinder ScreenGroup
    const { intervals, totalSpanM, minY, maxY, avgNormal } = computeWallGroupIntervals(
      members,
      venue,
    );
    let bMinX = Infinity,
      bMaxX = -Infinity,
      bMinZ = Infinity,
      bMaxZ = -Infinity;

    for (let i = 0; i < intervals.length; i++) {
      const cur = intervals[i];
      const tel = measureHead(cur.head, venue);
      bMinX = Math.min(bMinX, tel.hitPoint.x - cur.widthM / 2);
      bMaxX = Math.max(bMaxX, tel.hitPoint.x + cur.widthM / 2);
      bMinZ = Math.min(bMinZ, tel.hitPoint.z - cur.widthM / 2);
      bMaxZ = Math.max(bMaxZ, tel.hitPoint.z + cur.widthM / 2);

      let blendL = 0;
      let blendR = 0;
      if (i > 0) {
        const prev = intervals[i - 1];
        const ov = prev.sMax - cur.sMin;
        const nDot =
          prev.normal.x * cur.normal.x +
          prev.normal.y * cur.normal.y +
          prev.normal.z * cur.normal.z;
        if (ov > 0.1 && nDot > 0.5) {
          blendL = Math.min(0.45, ov / Math.max(0.2, cur.widthM));
        }
      }
      if (i < intervals.length - 1) {
        const nxt = intervals[i + 1];
        const ov = cur.sMax - nxt.sMin;
        const nDot =
          nxt.normal.x * cur.normal.x +
          nxt.normal.y * cur.normal.y +
          nxt.normal.z * cur.normal.z;
        if (ov > 0.1 && nDot > 0.5) {
          blendR = Math.min(0.45, ov / Math.max(0.2, cur.widthM));
        }
      }

      headUpdates.set(cur.head.id, {
        uMin: Math.max(0, Math.round((cur.sMin / totalSpanM) * 1000) / 1000),
        uMax: Math.min(1, Math.round((cur.sMax / totalSpanM) * 1000) / 1000),
        vMin: 0,
        vMax: 1,
        edgeBlendLeft: Math.round(blendL * 1000) / 1000,
        edgeBlendRight: Math.round(blendR * 1000) / 1000,
        edgeBlendBottom: 0,
        edgeBlendTop: 0,
      });
    }

    const heightM = Math.max(1.5, Math.round((maxY - minY) * 10) / 10);
    const surface: ProjectionSurface = {
      groupId: group.id,
      orientation: group.orientation,
      shape: group.canvasShape ?? 'planar',
      normal: avgNormal,
      widthM: Math.max(2, Math.round(totalSpanM * 10) / 10),
      heightM,
      bounds: {
        min: { x: bMinX, y: minY, z: bMinZ },
        max: { x: bMaxX, y: maxY, z: bMaxZ },
      },
      foldMaskAngleDeg: 81,
    };

    return { ...group, surface };
  });

  const nextProjectors = projectors.map((p) => {
    if (!p.groupId || !groupSet.has(p.groupId)) {
      return {
        ...p,
        slice: {
          uMin: 0,
          uMax: 1,
          vMin: 0,
          vMax: 1,
          edgeBlendLeft: 0,
          edgeBlendRight: 0,
          edgeBlendTop: 0,
          edgeBlendBottom: 0,
        },
      };
    }
    const slice = headUpdates.get(p.id);
    return slice ? { ...p, slice } : p;
  });

  return { groups: nextGroups, projectors: nextProjectors };
}

/**
 * Legacy-compatible wrapper returning updated ScreenGroups.
 */
export function detectSurfaces(
  groups: ScreenGroup[],
  projectors: ProjectorHead[],
  venue: Venue,
): ScreenGroup[] {
  return detectSurfacesAndSlices(groups, projectors, venue).groups;
}

function computeCurveLuminanceBounds(
  blendEnabled: boolean,
  curve: SoftEdgeCurve,
): { sumMin: number; sumMax: number } {
  if (!blendEnabled) return { sumMin: 2.0, sumMax: 2.0 };
  let sumMin = 1.0;
  let sumMax = 1.0;
  for (let s = 0; s <= 10; s++) {
    const t = s / 10;
    const val = evaluateBlendCurve(t, curve) + evaluateBlendCurve(1 - t, curve);
    sumMin = Math.min(sumMin, val);
    sumMax = Math.max(sumMax, val);
  }
  return {
    sumMin: Math.round(sumMin * 100) / 100,
    sumMax: Math.round(sumMax * 100) / 100,
  };
}

/**
 * Solves overlapping optical seams for BOTH floor AND wall ScreenGroups!
 */
export function solveGroupSeams(
  group: ScreenGroup,
  projectors: ProjectorHead[],
  venue?: Venue,
): SeamMeasurement[] {
  const members = projectors.filter((p) => p.groupId === group.id && p.power);
  const seams: SeamMeasurement[] = [];
  const { sumMin, sumMax } = computeCurveLuminanceBounds(group.blendEnabled, group.blendCurve);

  if (group.orientation === 'floor') {
    const fps = members.map((m) => ({
      head: m,
      fp: floorFootprintXZ(m, resolveHeadFloorY(m, venue)),
    }));
    for (let i = 0; i < fps.length; i++) {
      for (let j = i + 1; j < fps.length; j++) {
        const a = fps[i];
        const b = fps[j];
        const ox = Math.min(a.fp.maxX, b.fp.maxX) - Math.max(a.fp.minX, b.fp.minX);
        const oz = Math.min(a.fp.maxZ, b.fp.maxZ) - Math.max(a.fp.minZ, b.fp.minZ);
        if (ox <= 0.15 || oz <= 0.15) continue;

        const overlapMeters = Math.min(ox, oz);
        const refSpan =
          ox < oz
            ? Math.min(a.fp.widthM, b.fp.widthM)
            : Math.min(a.fp.heightM, b.fp.heightM);
        const overlapPct = Math.round((overlapMeters / Math.max(0.1, refSpan)) * 1000) / 10;
        if (overlapPct < 3) continue;

        const status: SeamMeasurement['status'] =
          overlapPct < 12 ? 'tight' : overlapPct > 35 ? 'excessive' : 'healthy';

        seams.push({
          id: `seam-${a.head.id}-${b.head.id}`,
          groupId: group.id,
          headA: a.head.name,
          headB: b.head.name,
          axis: ox < oz ? 'horizontal' : 'vertical',
          overlapPct,
          overlapMeters: Math.round(overlapMeters * 100) / 100,
          status,
          featherPct: Math.min(45, Math.round(overlapPct)),
          luminanceSumMin: sumMin,
          luminanceSumMax: sumMax,
        });
      }
    }
    return seams;
  }

  // Wall ScreenGroup seam calculation!
  if (!venue || members.length < 2) return seams;
  const { intervals } = computeWallGroupIntervals(members, venue);
  for (let i = 0; i < intervals.length - 1; i++) {
    const a = intervals[i];
    const b = intervals[i + 1];
    // Only form a physical seam when adjacent heads project onto co-directional wall planes
    const nDot =
      a.normal.x * b.normal.x + a.normal.y * b.normal.y + a.normal.z * b.normal.z;
    if (nDot < 0.55) continue;

    const overlapMeters = a.sMax - b.sMin;
    if (overlapMeters <= 0.12) continue;

    const refSpan = Math.min(a.widthM, b.widthM);
    const overlapPct = Math.round((overlapMeters / Math.max(0.2, refSpan)) * 1000) / 10;
    if (overlapPct < 3 || overlapPct > 85) continue;

    const status: SeamMeasurement['status'] =
      overlapPct < 10 ? 'tight' : overlapPct > 35 ? 'excessive' : 'healthy';

    seams.push({
      id: `seam-${a.head.id}-${b.head.id}`,
      groupId: group.id,
      headA: a.head.name,
      headB: b.head.name,
      axis: 'horizontal',
      overlapPct,
      overlapMeters: Math.round(overlapMeters * 100) / 100,
      status,
      featherPct: Math.min(45, Math.round(overlapPct)),
      luminanceSumMin: sumMin,
      luminanceSumMax: sumMax,
    });
  }

  return seams;
}

/**
 * Generates exact 1:1 physical-aspect CalibrationGridSpec so grid cells are
 * true 1:1 squares with perfect circles regardless of surface aspect ratio.
 */
export function buildCalibrationSpec(group: ScreenGroup): CalibrationGridSpec {
  const wM = group.surface?.widthM ?? (group.orientation === 'floor' ? 30 : 60);
  const hM = group.surface?.heightM ?? (group.orientation === 'floor' ? 60 : 4.2);
  const ratio = wM / Math.max(0.5, hM);

  let widthPx: number;
  let heightPx: number;
  if (ratio >= 1) {
    widthPx = 2048;
    heightPx = Math.max(256, Math.round(2048 / ratio));
  } else {
    heightPx = 2048;
    widthPx = Math.max(256, Math.round(2048 * ratio));
  }

  const cellMeters = group.orientation === 'floor' ? 2.0 : 1.0;
  const cellPx = Math.max(24, Math.round((cellMeters / wM) * widthPx));

  const palette =
    group.orientation === 'floor'
      ? { c1: '#00ebff', c2: '#dcffff', accent: '#ff00c8', prefix: 'F' }
      : group.orientation === 'wall-left'
        ? { c1: '#8cff3c', c2: '#ebffc8', accent: '#ff3c00', prefix: 'L' }
        : { c1: '#ffbe28', c2: '#fff5c8', accent: '#0050ff', prefix: 'R' };

  return {
    groupId: group.id,
    widthPx,
    heightPx,
    cellPx,
    cellMeters,
    primaryColor: palette.c1,
    secondaryColor: palette.c2,
    accentColor: palette.accent,
    prefix: palette.prefix,
  };
}

const HEAD_CALIBRATION_COLORS = [
  { c1: '#00ebff', c2: '#e0faff', accent: '#f43f5e' },
  { c1: '#a3e635', c2: '#f4fce3', accent: '#ea580c' },
  { c1: '#fbbf24', c2: '#fef9c3', accent: '#2563eb' },
  { c1: '#e879f9', c2: '#fae8ff', accent: '#10b981' },
  { c1: '#38bdf8', c2: '#e0f2fe', accent: '#f59e0b' },
  { c1: '#fb7185', c2: '#ffe4e6', accent: '#06b6d4' },
];

/**
 * Generates an independent 1:1 physical-aspect CalibrationGridSpec for a single projector head.
 */
export function buildHeadCalibrationSpec(
  head: ProjectorHead,
  index = 0,
): CalibrationGridSpec {
  const aspect = head.resX / Math.max(1, head.resY);
  const widthPx = aspect >= 1 ? 1280 : Math.max(512, Math.round(1280 * aspect));
  const heightPx = aspect >= 1 ? Math.max(512, Math.round(1280 / aspect)) : 1280;
  const pal = HEAD_CALIBRATION_COLORS[Math.abs(index) % HEAD_CALIBRATION_COLORS.length]!;
  return {
    groupId: head.id,
    widthPx,
    heightPx,
    cellPx: 80,
    cellMeters: 1.0,
    primaryColor: pal.c1,
    secondaryColor: pal.c2,
    accentColor: pal.accent,
    prefix: head.name.slice(0, 6).toUpperCase() || `PJ${index + 1}`,
  };
}

/**
 * Samples a grid across active floor zones (respecting enabled floor `targetPartitions`
 * when supplied, or derived dynamically from `Venue` when omitted) to detect ANY uncovered floor hole.
 */
export function auditFloorCoverage(
  floorHeads: ProjectorHead[],
  sampleBoxes?: WalkableFloorZone[],
  stepM = 1.0,
  venue?: Venue,
  targetPartitions?: ProjectionTargetPartition[],
): { coveragePct: number; gaps: CoverageGap[] } {
  let boxes: WalkableFloorZone[];
  if (sampleBoxes !== undefined) {
    boxes = sampleBoxes;
  } else if (targetPartitions && targetPartitions.length > 0) {
    boxes = targetPartitions
      .filter((p) => p.enabled && p.orientation === 'floor')
      .map((p) => ({
        minX: p.bounds.min.x,
        maxX: p.bounds.max.x,
        minZ: p.bounds.min.z,
        maxZ: p.bounds.max.z,
        floorY: (p.bounds.min.y + p.bounds.max.y) / 2,
        sector: p.name,
      }));
  } else {
    boxes = venue ? resolveVenueFloorZones(venue) : [];
  }

  const poweredHeads = floorHeads.filter((h) => h.power);
  const venueDefaultFloorY = venue && Number.isFinite(venue.bounds.min.y) ? venue.bounds.min.y : 0;
  let total = 0;
  let covered = 0;
  const gaps: CoverageGap[] = [];

  for (const box of boxes) {
    const boxFloorY =
      typeof box.floorY === 'number' && Number.isFinite(box.floorY)
        ? box.floorY
        : venueDefaultFloorY;
    const fps = poweredHeads.map((h) => ({
      head: h,
      fp: floorFootprintXZ(h, boxFloorY),
    }));
    for (let x = box.minX + stepM / 2; x < box.maxX; x += stepM) {
      for (let z = box.minZ + stepM / 2; z < box.maxZ; z += stepM) {
        total++;
        const hit = fps.some(
          ({ fp }) => x >= fp.minX && x <= fp.maxX && z >= fp.minZ && z <= fp.maxZ,
        );
        if (hit) {
          covered++;
        } else {
          gaps.push({
            x: Math.round(x * 10) / 10,
            z: Math.round(z * 10) / 10,
            y: Math.round(boxFloorY * 100) / 100,
            sectorHint: box.sector,
          });
        }
      }
    }
  }

  return {
    coveragePct: total === 0 ? 100 : Math.round((covered / total) * 1000) / 10,
    gaps,
  };
}

/**
 * Audits wall coverage by raycasting sample rays across powered wall ProjectorHeads
 * against actual Venue receiver/occluder geometry, honestly flagging missed rays (`hit: false`).
 */
export function auditWallCoverage(
  wallHeads: ProjectorHead[],
  venue: Venue,
): { coveragePct: number } {
  const active = wallHeads.filter((h) => h.power);
  if (active.length === 0) return { coveragePct: 100 };
  let validRays = 0;
  let totalRays = 0;
  for (const head of active) {
    for (const u of [0.15, 0.5, 0.85]) {
      totalRays++;
      const dir = projectorRasterRay(head, u, 0.5);
      const hit = raycastVenue(head.position, dir, venue, ['receiver', 'occluder']);
      if (hit.hit && hit.distanceM > 0.5 && hit.distanceM < 50) {
        validRays++;
      }
    }
  }
  return {
    coveragePct: Math.round((validRays / Math.max(1, totalRays)) * 1000) / 10,
  };
}


/**
 * Analytically computes a 4-corner homography (`CornerPinWarp`) that morphs a tilted or oblique
 * wall projector's trapezoid footprint onto an exact axis-aligned 3D rectangle `(sw, se, ne, nw)`.
 * Eliminates vertical/horizontal keystone distortion, aligns top/bottom horizons across neighboring
 * heads in a ScreenGroup, and clips ceiling/floor overshoot outside `[0..1]^2`.
 */
export function solveWallRectCornerPin(
  head: ProjectorHead,
  corners3D: { sw: Vec3; se: Vec3; ne: Vec3; nw: Vec3 },
): { cornerPin: CornerPinWarp; inFrustum: boolean } {
  const basis = computeProjectorBasis(head);
  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const sh = (head.hShiftPct ?? 0) / 100;
  const sv = effectiveHeadVShiftPct(head) / 100;

  const projectPt = (pt: Vec3): Vec2 | null => {
    const dx = pt.x - head.position.x;
    const dy = pt.y - head.position.y;
    const dz = pt.z - head.position.z;
    const xc = dx * basis.right.x + dy * basis.right.y + dz * basis.right.z;
    const yc = dx * basis.up.x + dy * basis.up.y + dz * basis.up.z;
    const zc = dx * basis.backward.x + dy * basis.backward.y + dz * basis.backward.z;
    const d = -zc;
    if (d <= 0.05) return null;
    const u = Math.round((0.5 - sh + (tr * xc) / d) * 10000) / 10000;
    const v = Math.round((0.5 - sv + (tr * aspect * yc) / d) * 10000) / 10000;
    return { u, v };
  };

  const sw = projectPt(corners3D.sw);
  const se = projectPt(corners3D.se);
  const ne = projectPt(corners3D.ne);
  const nw = projectPt(corners3D.nw);

  if (!sw || !se || !ne || !nw) {
    return {
      cornerPin: {
        enabled: false,
        sw: { u: 0, v: 0 },
        se: { u: 1, v: 0 },
        ne: { u: 1, v: 1 },
        nw: { u: 0, v: 1 },
      },
      inFrustum: false,
    };
  }

  const inFrustum = [sw, se, ne, nw].every(
    (p) => p.u >= 0.002 && p.u <= 0.998 && p.v >= 0.002 && p.v <= 0.998,
  );

  return {
    cornerPin: { enabled: true, sw, se, ne, nw },
    inFrustum,
  };
}
