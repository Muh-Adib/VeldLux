import * as THREE from 'three';
import { SENSOR_CATALOG } from './catalogs/sensors';
import { raycastVenue } from './geometry';
import type { SensorHead, SensorSpec, Vec3, VeldLuxProject, Venue } from './types';

const DEG2RAD = Math.PI / 180;

export type SensorTrackingGrade = 'optimal' | 'usable' | 'degraded' | 'blind';

export interface SensorCoverageFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category:
    | 'occlusion'
    | 'range'
    | 'usb-cable'
    | 'density'
    | 'spec'
    | 'interference'
    | 'sync'
    | 'calibration';
  message: string;
  sensorId: string;
}

export interface SensorCalibrationTask {
  id: string;
  sensorId: string;
  sensorName: string;
  targetProjectorIds: string[];
  surfaceTarget: 'floor' | 'wall' | 'both';
  description: string;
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
  overlapSampleCount: number;
  overlapPct: number;
  blindSpotCount: number;
  heads: SensorHeadEvaluation[];
  findings: SensorCoverageFinding[];
  calibrationTasks: SensorCalibrationTask[];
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

function defaultWallTargetPointsForVenue(venue: Venue): Vec3[] {
  const { min, max } = venue.bounds;
  const pts: Vec3[] = [];
  const ny = 3;
  const nu = 4;
  const yLo = min.y + 0.5;
  const yHi = Math.max(yLo + 0.4, Math.min(max.y - 0.3, min.y + 2.3));
  for (let iy = 0; iy < ny; iy++) {
    const y = yLo + ((iy + 0.5) / ny) * (yHi - yLo);
    for (let iu = 0; iu < nu; iu++) {
      const u = (iu + 0.5) / nu;
      const x = min.x + u * (max.x - min.x);
      const z = min.z + u * (max.z - min.z);
      // Interior perimeter sample offsets (0.05m inward so boundary BVH rays stay unobstructed)
      pts.push({ x, y, z: min.z + 0.05 });
      pts.push({ x, y, z: max.z - 0.05 });
      pts.push({ x: min.x + 0.05, y, z });
      pts.push({ x: max.x - 0.05, y, z });
    }
  }
  return pts;
}

function resolveCombinedSurfaceTarget(sensors: SensorHead[], explicit?: 'floor' | 'wall' | 'both'): 'floor' | 'wall' | 'both' {
  if (explicit) return explicit;
  const targets = new Set(sensors.map((s) => s.surfaceTarget ?? 'floor'));
  if (targets.has('both') || (targets.has('floor') && targets.has('wall'))) return 'both';
  if (targets.has('wall')) return 'wall';
  return 'floor';
}

/**
 * Audits combined multi-sensor 3D coverage across a VeldLuxProject:
 * BVH occlusion, range, USB cable limits, floor/wall surface coverage,
 * multi-sensor IR ToF interference, hardware sync requirements, and camera↔projector calibration tasks.
 */
export function auditSensorCoverage(
  project: VeldLuxProject,
  options: { targetPoints?: Vec3[]; earHeightM?: number; surfaceTarget?: 'floor' | 'wall' | 'both' } = {},
): SensorCoverageReport {
  const sensors = project.sensors ?? [];
  const effectiveTarget = resolveCombinedSurfaceTarget(sensors, options.surfaceTarget);
  const targets = options.targetPoints?.length
    ? options.targetPoints
    : effectiveTarget === 'wall'
      ? defaultWallTargetPointsForVenue(project.venue)
      : effectiveTarget === 'both'
        ? [
            ...defaultTargetPointsForVenue(project.venue, options.earHeightM ?? 1.2),
            ...defaultWallTargetPointsForVenue(project.venue),
          ]
        : defaultTargetPointsForVenue(project.venue, options.earHeightM ?? 1.2);

  const coverageCounts = targets.map(() => 0);
  const heads: SensorHeadEvaluation[] = [];
  const findings: SensorCoverageFinding[] = [];
  const perSensorResults: Array<{ sensor: SensorHead; coveredFlags: boolean[]; spec?: SensorSpec }> = [];

  for (const s of sensors) {
    const res = evaluateSensorHeadCoverage(s, project.venue, { targetPoints: targets });
    heads.push(res.evaluation);
    findings.push(...res.findings);
    perSensorResults.push({
      sensor: s,
      coveredFlags: res.coveredFlags,
      spec: SENSOR_CATALOG[s.specId],
    });
    res.coveredFlags.forEach((ok, idx) => {
      if (ok) coverageCounts[idx] = (coverageCounts[idx] ?? 0) + 1;
    });
  }

  // Pairwise active ToF IR interference & daisy-chain hardware sync validation
  const activeResults = perSensorResults.filter((r) => r.sensor.power);
  for (let i = 0; i < activeResults.length; i++) {
    for (let j = i + 1; j < activeResults.length; j++) {
      const a = activeResults[i]!;
      const b = activeResults[j]!;
      let sharedSamples = 0;
      for (let k = 0; k < targets.length; k++) {
        if (a.coveredFlags[k] && b.coveredFlags[k]) sharedSamples += 1;
      }
      if (sharedSamples === 0) continue;

      const isTofA = Boolean(a.spec?.technology.toLowerCase().includes('tof'));
      const isTofB = Boolean(b.spec?.technology.toLowerCase().includes('tof'));
      if (isTofA && isTofB) {
        const lacksSyncHw = !a.spec?.multiSensorSync || !b.spec?.multiSensorSync;
        if (lacksSyncHw) {
          findings.push({
            id: `ir-tof-interference-${a.sensor.id}-${b.sensor.id}`,
            severity: 'error',
            category: 'interference',
            message: `IR ToF crosstalk interference between "${a.sensor.name}" and "${b.sensor.name}" (${sharedSamples} shared sample(s)): hardware lacks multi-sensor IR sync trigger.`,
            sensorId: a.sensor.id,
          });
        } else if (!(a.sensor.syncDaisyChained && b.sensor.syncDaisyChained)) {
          findings.push({
            id: `sensor-sync-required-${a.sensor.id}-${b.sensor.id}`,
            severity: 'warning',
            category: 'sync',
            message: `Overlapping ToF sensors "${a.sensor.name}" & "${b.sensor.name}" require hardware daisy-chain sync cable (${a.spec!.multiSensorSync}) to prevent IR interference.`,
            sensorId: a.sensor.id,
          });
        }
      }
    }
  }

  // Registered camera/depth <-> projector calibration checklist tasks
  const activeProjectorIds = project.projectors.filter((p) => p.power).map((p) => p.id);
  const calibrationTasks: SensorCalibrationTask[] = [];
  if (activeProjectorIds.length > 0) {
    for (const r of activeResults) {
      const covered = r.coveredFlags.some(Boolean);
      if (!covered) continue;
      const targetKind = r.sensor.surfaceTarget ?? 'floor';
      calibrationTasks.push({
        id: `calib-${r.sensor.id}`,
        sensorId: r.sensor.id,
        sensorName: r.sensor.name,
        targetProjectorIds: activeProjectorIds,
        surfaceTarget: targetKind,
        description: `Perform 4-point camera/depth-to-projector calibration & latency offset alignment for "${r.sensor.name}" (${targetKind}) against ${activeProjectorIds.length} active projector(s).`,
      });
    }
  }

  const combinedCoveredCount = coverageCounts.filter((c) => c >= 1).length;
  const overlapSampleCount = coverageCounts.filter((c) => c >= 2).length;
  const combinedCoveragePct =
    targets.length > 0 ? Math.round((combinedCoveredCount / targets.length) * 1000) / 10 : 0;
  const overlapPct =
    targets.length > 0 ? Math.round((overlapSampleCount / targets.length) * 1000) / 10 : 0;
  const blindSpotCount = targets.length - combinedCoveredCount;

  return {
    sensorCount: sensors.length,
    activeSensorCount: activeResults.length,
    totalSamples: targets.length,
    combinedCoveredCount,
    combinedCoveragePct,
    overlapSampleCount,
    overlapPct,
    blindSpotCount,
    heads,
    findings,
    calibrationTasks,
    provenance: 'estimated:simulation',
    limitations: [
      'Geometric FOV frustum + BVH occlusion + nominal resolution density estimate.',
      'Does not simulate IR ambient sunlight interference, multipath reflective floor bounce, or dark albedo absorptance.',
    ],
  };
}
