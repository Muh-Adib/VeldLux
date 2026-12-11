import * as THREE from 'three';
import { SENSOR_CATALOG } from './catalogs/sensors';
import { raycastVenue } from './geometry';
import type { SensorHead, SensorSpec, Vec3, VeldLuxProject, Venue } from './types';

const DEG2RAD = Math.PI / 180;

export type SensorTrackingGrade = 'optimal' | 'usable' | 'degraded' | 'blind';

export interface SensorCoverageFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category: 'occlusion' | 'range' | 'usb-cable' | 'density' | 'spec';
  message: string;
  sensorId: string;
}

export interface SensorHeadEvaluation {
  sensorId: string;
  name: string;
  specId: string;
  resolved: boolean;
  fovHDeg: number;
  fovVDeg: number;
  rangeMinM: number;
  rangeMaxM: number;
  sampleCount: number;
  coveredCount: number;
  occludedCount: number;
  outOfRangeCount: number;
  coveragePct: number;
  avgDistM: number | null;
  mmPerPxAtAvgDist: number | null;
  pointSpacingMmAtAvgDist: number | null;
  pointsPerM2AtAvgDist: number | null;
  grade: SensorTrackingGrade;
  cableOk: boolean;
}

export interface SensorCoverageReport {
  sensorCount: number;
  activeSensorCount: number;
  totalSamples: number;
  combinedCoveredCount: number;
  combinedCoveragePct: number;
  blindSpotCount: number;
  heads: SensorHeadEvaluation[];
  findings: SensorCoverageFinding[];
  provenance: 'estimated:simulation';
  limitations: string[];
}

export function computeSensorBasis(sensor: Pick<SensorHead, 'yawDeg' | 'pitchDeg'>): {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
} {
  const euler = new THREE.Euler(sensor.pitchDeg * DEG2RAD, sensor.yawDeg * DEG2RAD, 0, 'YXZ');
  const m = new THREE.Matrix4().makeRotationFromEuler(euler);
  const e = m.elements;
  return {
    right: { x: e[0]!, y: e[1]!, z: e[2]! },
    up: { x: e[4]!, y: e[5]!, z: e[6]! },
    forward: { x: -e[8]!, y: -e[9]!, z: -e[10]! },
  };
}

function parseDepthResolution(res: string | null): { w: number; h: number } {
  if (!res) return { w: 640, h: 480 };
  const m = res.match(/(\d{3,4})\s*[x×]\s*(\d{3,4})/i);
  if (m) return { w: Number(m[1]), h: Number(m[2]) };
  const pts = res.match(/(\d{3,4})\s*pts/i);
  if (pts) return { w: Number(pts[1]), h: 1 };
  return { w: 640, h: 480 };
}

export function computeSensorPointDensity(
  spec: SensorSpec | undefined,
  distanceM: number,
): { mmPerPx: number | null; pointSpacingMm: number | null; pointsPerM2: number | null } {
  if (!spec || distanceM <= 0.05) {
    return { mmPerPx: null, pointSpacingMm: null, pointsPerM2: null };
  }
  const fovH = spec.fovHDeg.value;
  const fovV = spec.fovVDeg.value;
  if (fovH == null || fovV == null || fovH <= 0 || fovV <= 0) {
    return { mmPerPx: null, pointSpacingMm: null, pointsPerM2: null };
  }
  const { w, h } = parseDepthResolution(spec.depthResolution);
  const isPlanarScan = spec.scanModel === 'planar-scan' || fovH >= 180;
  if (isPlanarScan) {
    const angResDeg = spec.angularResolutionDeg?.value ?? fovH / Math.max(1, w - 1);
    const spacingM = distanceM * Math.tan(angResDeg * DEG2RAD);
    const pointSpacingMm = Math.round(spacingM * 1000 * 100) / 100;
    const linearPtsPerM = Math.round((1 / Math.max(1e-4, spacingM)) * 10) / 10;
    return { mmPerPx: null, pointSpacingMm, pointsPerM2: linearPtsPerM };
  }
  const spanW = 2 * distanceM * Math.tan(((fovH * 0.5) * Math.PI) / 180);
  const mmPerPx = Math.round(((spanW * 1000) / Math.max(1, w)) * 100) / 100;
  if (h <= 1) {
    const linearPtsPerM = Math.round((w / Math.max(0.05, spanW)) * 10) / 10;
    return { mmPerPx, pointSpacingMm: mmPerPx, pointsPerM2: linearPtsPerM };
  }
  const spanH = 2 * distanceM * Math.tan(((Math.min(179, fovV) * 0.5) * Math.PI) / 180);
  const area = Math.max(0.01, spanW * spanH);
  const pointsPerM2 = Math.round((w * h) / area);
  return { mmPerPx, pointSpacingMm: mmPerPx, pointsPerM2 };
}

function defaultTargetPointsForVenue(venue: Venue, earHeightM = 1.2): Vec3[] {
  const { min, max } = venue.bounds;
  const y = Math.min(max.y - 0.1, min.y + earHeightM);
  const pts: Vec3[] = [];
  const nx = 6;
  const nz = 6;
  for (let ix = 0; ix < nx; ix++) {
    const x = min.x + ((ix + 0.5) / nx) * (max.x - min.x);
    for (let iz = 0; iz < nz; iz++) {
      const z = min.z + ((iz + 0.5) / nz) * (max.z - min.z);
      pts.push({ x, y, z });
    }
  }
  return pts;
}

/**
 * Evaluates a single 3D depth/LiDAR sensor's FOV frustum, BVH line-of-sight occlusion
 * via `raycastVenue()`, spatial point density, tracking grade, and cable length.
 */
export function evaluateSensorHeadCoverage(
  sensor: SensorHead,
  venue: Venue,
  options: { targetPoints?: Vec3[] } = {},
): { evaluation: SensorHeadEvaluation; coveredFlags: boolean[]; findings: SensorCoverageFinding[] } {
  const spec = SENSOR_CATALOG[sensor.specId];
  const findings: SensorCoverageFinding[] = [];
  const targets = options.targetPoints?.length ? options.targetPoints : defaultTargetPointsForVenue(venue);

  if (!spec) {
    findings.push({
      id: `sensor-spec-missing-${sensor.id}`,
      severity: 'warning',
      category: 'spec',
      message: `Sensor "${sensor.name}" references unknown catalog spec "${sensor.specId}".`,
      sensorId: sensor.id,
    });
  }

  const fovH = spec?.fovHDeg.value ?? 90;
  const fovV = spec?.fovVDeg.value ?? 60;
  const rangeMinM = spec?.rangeMinM.value ?? 0.25;
  const rangeMaxM = spec?.rangeMaxM.value ?? 5.0;
  const basis = computeSensorBasis(sensor);

  const halfHRad = (fovH * 0.5) * DEG2RAD;
  const halfVRad = (fovV * 0.5) * DEG2RAD;

  const isPlanarScan = spec?.scanModel === 'planar-scan' || fovH >= 180;

  let coveredCount = 0;
  let occludedCount = 0;
  let outOfRangeCount = 0;
  let distSum = 0;
  const coveredFlags: boolean[] = targets.map(() => false);

  if (sensor.power) {
    targets.forEach((pt, idx) => {
      const vx = pt.x - sensor.position.x;
      const vy = pt.y - sensor.position.y;
      const vz = pt.z - sensor.position.z;
      const dist = Math.hypot(vx, vy, vz);
      if (dist < 1e-4) return;
      const dir: Vec3 = { x: vx / dist, y: vy / dist, z: vz / dist };

      const fComp = dir.x * basis.forward.x + dir.y * basis.forward.y + dir.z * basis.forward.z;
      const rComp = dir.x * basis.right.x + dir.y * basis.right.y + dir.z * basis.right.z;
      const uComp = dir.x * basis.up.x + dir.y * basis.up.y + dir.z * basis.up.z;

      if (isPlanarScan) {
        const hAng = Math.abs(Math.atan2(rComp, fComp));
        const vAng = Math.abs(Math.atan2(uComp, Math.hypot(fComp, rComp)));
        if (hAng > halfHRad || vAng > halfVRad) return;
      } else {
        if (fComp <= 0) return;
        const hAng = Math.abs(Math.atan2(rComp, fComp));
        const vAng = Math.abs(Math.atan2(uComp, fComp));
        if (hAng > halfHRad || vAng > halfVRad) return;
      }

      if (dist < rangeMinM || dist > rangeMaxM) {
        outOfRangeCount += 1;
        return;
      }

      // Check BVH occlusion along line of sight from sensor to sample point
      const hit = raycastVenue(sensor.position, dir, venue, ['occluder', 'receiver']);
      if (hit.hit && hit.distanceM < dist - 0.12) {
        occludedCount += 1;
        return;
      }

      coveredFlags[idx] = true;
      coveredCount += 1;
      distSum += dist;
    });
  }

  const coveragePct = targets.length > 0 ? Math.round((coveredCount / targets.length) * 1000) / 10 : 0;
  const avgDistM = coveredCount > 0 ? Math.round((distSum / coveredCount) * 100) / 100 : null;
  const density =
    avgDistM !== null
      ? computeSensorPointDensity(spec, avgDistM)
      : { mmPerPx: null, pointSpacingMm: null, pointsPerM2: null };
  const effectiveSpacingMm = density.mmPerPx ?? density.pointSpacingMm;

  let grade: SensorTrackingGrade = 'blind';
  if (!sensor.power || coveredCount === 0) {
    grade = 'blind';
  } else if (
    coveragePct >= 50 &&
    (effectiveSpacingMm === null || effectiveSpacingMm <= 15) &&
    occludedCount <= coveredCount * 0.25
  ) {
    grade = 'optimal';
  } else if (coveragePct >= 20 && (effectiveSpacingMm === null || effectiveSpacingMm <= 35)) {
    grade = 'usable';
  } else {
    grade = 'degraded';
  }

  const cableLimit = spec?.cableLimitM.value ?? null;
  const cableOk = !(
    spec &&
    cableLimit !== null &&
    typeof sensor.cableLengthM === 'number' &&
    sensor.cableLengthM > cableLimit
  );
  if (!cableOk) {
    findings.push({
      id: `sensor-usb-limit-${sensor.id}`,
      severity: 'warning',
      category: 'usb-cable',
      message: `Sensor "${sensor.name}" cable (${sensor.cableLengthM!.toFixed(1)} m) exceeds passive spec limit ${cableLimit} m.`,
      sensorId: sensor.id,
    });
  }
  if (occludedCount > 0) {
    findings.push({
      id: `sensor-bvh-occlusion-${sensor.id}`,
      severity: 'info',
      category: 'occlusion',
      message: `Sensor "${sensor.name}" has ${occludedCount} BVH-occluded sample point(s) caused by interior walls/pillars.`,
      sensorId: sensor.id,
    });
  }
  if (outOfRangeCount > coveredCount && coveredCount === 0 && sensor.power) {
    findings.push({
      id: `sensor-out-of-range-${sensor.id}`,
      severity: 'warning',
      category: 'range',
      message: `Sensor "${sensor.name}" targets fall outside rated working range (${rangeMinM}–${rangeMaxM} m).`,
      sensorId: sensor.id,
    });
  }

  return {
    evaluation: {
      sensorId: sensor.id,
      name: sensor.name,
      specId: sensor.specId,
      resolved: Boolean(spec),
      fovHDeg: fovH,
      fovVDeg: fovV,
      rangeMinM,
      rangeMaxM,
      sampleCount: targets.length,
      coveredCount,
      occludedCount,
      outOfRangeCount,
      coveragePct,
      avgDistM,
      mmPerPxAtAvgDist: density.mmPerPx,
      pointSpacingMmAtAvgDist: density.pointSpacingMm,
      pointsPerM2AtAvgDist: density.pointsPerM2,
      grade,
      cableOk,
    },
    coveredFlags,
    findings,
  };
}

/**
 * Audits combined multi-sensor 3D coverage across a VeldLuxProject (BVH occlusion + range + USB bounds).
 */
export function auditSensorCoverage(
  project: VeldLuxProject,
  options: { targetPoints?: Vec3[]; earHeightM?: number } = {},
): SensorCoverageReport {
  const sensors = project.sensors ?? [];
  const targets =
    options.targetPoints?.length
      ? options.targetPoints
      : defaultTargetPointsForVenue(project.venue, options.earHeightM ?? 1.2);

  const combinedMask = targets.map(() => false);
  const heads: SensorHeadEvaluation[] = [];
  const findings: SensorCoverageFinding[] = [];

  for (const s of sensors) {
    const res = evaluateSensorHeadCoverage(s, project.venue, { targetPoints: targets });
    heads.push(res.evaluation);
    findings.push(...res.findings);
    res.coveredFlags.forEach((ok, idx) => {
      if (ok) combinedMask[idx] = true;
    });
  }

  const combinedCoveredCount = combinedMask.filter(Boolean).length;
  const combinedCoveragePct =
    targets.length > 0 ? Math.round((combinedCoveredCount / targets.length) * 1000) / 10 : 0;
  const blindSpotCount = targets.length - combinedCoveredCount;

  return {
    sensorCount: sensors.length,
    activeSensorCount: sensors.filter((s) => s.power).length,
    totalSamples: targets.length,
    combinedCoveredCount,
    combinedCoveragePct,
    blindSpotCount,
    heads,
    findings,
    provenance: 'estimated:simulation',
    limitations: [
      'Geometric FOV frustum + BVH occlusion + nominal resolution density estimate.',
      'Does not simulate IR ambient sunlight interference, multipath reflective floor bounce, or dark albedo absorptance.',
    ],
  };
}
