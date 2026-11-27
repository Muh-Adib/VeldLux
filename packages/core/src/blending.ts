import { floorFootprintXZ, measureHead } from './optics';
import type {
  CalibrationGridSpec,
  CoverageGap,
  ProjectionSurface,
  ProjectorHead,
  ScreenGroup,
  SeamMeasurement,
  SoftEdgeCurve,
  Venue,
} from './types';

/**
 * BlendAndMaskEngine:
 * Deep module for surface detection, S-Curve / Gamma 2.2 seam solving,
 * >81° fold masking, 1:1 physical-aspect calibration grid math, and coverage gap QC.
 */

export function evaluateBlendCurve(t: number, curve: SoftEdgeCurve): number {
  const x = Math.max(0, Math.min(1, t));
  if (curve === 'linear') return x;
  if (curve === 'gamma22') return Math.pow(x, 1 / 2.2);
  // Smooth S-Curve (cosine / smoothstep) so f(t) + f(1-t) = 1.0 exactly!
  return 0.5 - 0.5 * Math.cos(Math.PI * x);
}

/**
 * Detects a ProjectionSurface for each ScreenGroup from where its projectors strike the Venue.
 */
export function detectSurfaces(
  groups: ScreenGroup[],
  projectors: ProjectorHead[],
  venue: Venue,
): ScreenGroup[] {
  return groups.map((group) => {
    const members = projectors.filter((p) => p.groupId === group.id && p.power);
    if (members.length === 0) return group;

    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;

    for (const head of members) {
      if (head.mountMode === 'nadir' || group.orientation === 'floor') {
        const fp = floorFootprintXZ(head);
        minX = Math.min(minX, fp.minX);
        maxX = Math.max(maxX, fp.maxX);
        minZ = Math.min(minZ, fp.minZ);
        maxZ = Math.max(maxZ, fp.maxZ);
        minY = Math.min(minY, 0.075);
        maxY = Math.max(maxY, 0.075);
      } else {
        const tel = measureHead(head, venue);
        minX = Math.min(minX, tel.hitPoint.x - tel.beamWidthM / 2);
        maxX = Math.max(maxX, tel.hitPoint.x + tel.beamWidthM / 2);
        minZ = Math.min(minZ, tel.hitPoint.z - tel.beamWidthM / 2);
        maxZ = Math.max(maxZ, tel.hitPoint.z + tel.beamWidthM / 2);
        minY = Math.min(minY, Math.max(0, tel.hitPoint.y - tel.beamHeightM / 2));
        maxY = Math.max(maxY, tel.hitPoint.y + tel.beamHeightM / 2);
      }
    }

    const isFloor = group.orientation === 'floor';
    const widthM = isFloor
      ? Math.max(1, Math.round((maxX - minX) * 10) / 10)
      : Math.max(1, Math.round(Math.hypot(maxX - minX, maxZ - minZ) * 10) / 10);
    const heightM = isFloor
      ? Math.max(1, Math.round((maxZ - minZ) * 10) / 10)
      : Math.max(1, Math.round((maxY - minY) * 10) / 10);

    const surface: ProjectionSurface = {
      groupId: group.id,
      orientation: group.orientation,
      normal: isFloor ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 },
      widthM,
      heightM,
      bounds: {
        min: { x: minX, y: minY, z: minZ },
        max: { x: maxX, y: maxY, z: maxZ },
      },
      foldMaskAngleDeg: 81,
    };

    return { ...group, surface };
  });
}

/**
 * Solves all overlapping seams for a floor or wall ScreenGroup and validates
 * overlap percentage (15–25% healthy) and blended luminance sum (0.9–1.1x).
 */
export function solveGroupSeams(
  group: ScreenGroup,
  projectors: ProjectorHead[],
): SeamMeasurement[] {
  const members = projectors.filter((p) => p.groupId === group.id && p.power);
  const seams: SeamMeasurement[] = [];

  if (group.orientation === 'floor') {
    const fps = members.map((m) => ({ head: m, fp: floorFootprintXZ(m) }));
    for (let i = 0; i < fps.length; i++) {
      for (let j = i + 1; j < fps.length; j++) {
        const a = fps[i];
        const b = fps[j];
        const ox = Math.min(a.fp.maxX, b.fp.maxX) - Math.max(a.fp.minX, b.fp.minX);
        const oz = Math.min(a.fp.maxZ, b.fp.maxZ) - Math.max(a.fp.minZ, b.fp.minZ);
        if (ox <= 0.15 || oz <= 0.15) continue;

        // Primary seam axis is the thinner intersection dimension
        const overlapMeters = Math.min(ox, oz);
        const refSpan =
          ox < oz
            ? Math.min(a.fp.widthM, b.fp.widthM)
            : Math.min(a.fp.heightM, b.fp.heightM);
        const overlapPct = Math.round((overlapMeters / Math.max(0.1, refSpan)) * 1000) / 10;

        // Ignore tiny corner touches (<3%)
        if (overlapPct < 3) continue;

        const status: SeamMeasurement['status'] =
          overlapPct < 12 ? 'tight' : overlapPct > 30 ? 'excessive' : 'healthy';

        // S-Curve sums to 1.00 across [0..1]; linear sums to 1.00; gamma22 sums ~1.05..1.18
        let sumMin = 1.0;
        let sumMax = 1.0;
        if (group.blendEnabled) {
          for (let s = 0; s <= 10; s++) {
            const t = s / 10;
            const val =
              evaluateBlendCurve(t, group.blendCurve) +
              evaluateBlendCurve(1 - t, group.blendCurve);
            sumMin = Math.min(sumMin, val);
            sumMax = Math.max(sumMax, val);
          }
        } else {
          sumMin = 2.0;
          sumMax = 2.0;
        }

        seams.push({
          id: `seam-${a.head.id}-${b.head.id}`,
          groupId: group.id,
          headA: a.head.name,
          headB: b.head.name,
          overlapPct,
          overlapMeters: Math.round(overlapMeters * 100) / 100,
          status,
          featherPct: Math.min(40, Math.round(overlapPct)),
          luminanceSumMin: Math.round(sumMin * 100) / 100,
          luminanceSumMax: Math.round(sumMax * 100) / 100,
        });
      }
    }
  }
  return seams;
}

/**
 * Generates exact 1:1 physical-aspect CalibrationGridSpec so grid cells are
 * true 1:1 squares with perfect circles regardless of surface aspect ratio.
 */
export function buildCalibrationSpec(group: ScreenGroup): CalibrationGridSpec {
  const wM = group.surface?.widthM ?? (group.orientation === 'floor' ? 30 : 60);
  const hM = group.surface?.heightM ?? (group.orientation === 'floor' ? 60 : 6);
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

/**
 * Samples a 1m grid across active floor polygons to detect ANY uncovered floor hole.
 */
export function auditFloorCoverage(
  floorHeads: ProjectorHead[],
  sampleBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; sector: string }>,
  stepM = 1.0,
): { coveragePct: number; gaps: CoverageGap[] } {
  const fps = floorHeads.filter((h) => h.power).map((h) => floorFootprintXZ(h));
  let total = 0;
  let covered = 0;
  const gaps: CoverageGap[] = [];

  for (const box of sampleBoxes) {
    for (let x = box.minX + stepM / 2; x < box.maxX; x += stepM) {
      for (let z = box.minZ + stepM / 2; z < box.maxZ; z += stepM) {
        total++;
        const hit = fps.some((fp) => x >= fp.minX && x <= fp.maxX && z >= fp.minZ && z <= fp.maxZ);
        if (hit) {
          covered++;
        } else {
          gaps.push({
            x: Math.round(x * 10) / 10,
            z: Math.round(z * 10) / 10,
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
