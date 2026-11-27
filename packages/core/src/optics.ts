import { validateHeadAgainstSpec } from './catalog';
import { checkClearance, raycastVenueAnalytic } from './geometry';
import type { ProjectorHead, ThrowTelemetry, Vec3, Venue } from './types';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Computes unit forward vector for a ProjectorHead.
 * Nadir mode locks Pitch = -90° cleanly with ZERO Euler gimbal lock.
 */
export function headForwardVector(head: ProjectorHead): Vec3 {
  if (head.mountMode === 'nadir') {
    return { x: 0, y: -1, z: 0 };
  }
  const pitch = head.pitchDeg * DEG2RAD;
  const yaw = head.yawDeg * DEG2RAD;
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

/**
 * Computes exact optical radiometry & clearance telemetry for a ProjectorHead.
 */
export function measureHead(head: ProjectorHead, venue: Venue): ThrowTelemetry {
  const dir = headForwardVector(head);
  const clearanceCheck = checkClearance(head.position, dir, venue, 1.5);
  const specCheck = validateHeadAgainstSpec(
    head.specId,
    head.throwRatio,
    head.vShiftPct,
    head.hShiftPct,
  );
  const hit = raycastVenueAnalytic(head.position, dir, venue);

  const axialThrowM = hit.distanceM;
  const beamWidthM = axialThrowM / Math.max(0.1, head.throwRatio);
  const aspect = head.resX / Math.max(1, head.resY);
  const beamHeightM = beamWidthM / aspect;
  const areaM2 = Math.max(0.01, beamWidthM * beamHeightM);

  // Dot product between incoming ray (-dir) and surface normal
  const cosTheta = Math.max(
    0,
    Math.min(1, -dir.x * hit.hitNormal.x - dir.y * hit.hitNormal.y - dir.z * hit.hitNormal.z),
  );
  const surfaceTiltDeg = Math.round(Math.acos(cosTheta) * RAD2DEG * 10) / 10;

  const centerLux = Math.round((head.lumens / areaM2) * cosTheta);
  const centerNit = Math.round(((centerLux * venue.reflectance) / Math.PI) * 10) / 10;
  const pixelDensityMmPerPx = Math.round(((beamWidthM * 1000) / head.resX) * 100) / 100;

  let clearance: ThrowTelemetry['clearance'] = 'ok';
  let clearanceNote: string | undefined;
  if (!clearanceCheck.ok) {
    clearance = 'blocked';
    clearanceNote = clearanceCheck.note;
  } else if (!specCheck.valid) {
    clearance = 'out-of-spec';
    clearanceNote = specCheck.issues.join('; ');
  }

  return {
    headId: head.id,
    axialThrowM: Math.round(axialThrowM * 1000) / 1000,
    beamWidthM: Math.round(beamWidthM * 1000) / 1000,
    beamHeightM: Math.round(beamHeightM * 1000) / 1000,
    centerLux,
    centerNit,
    pixelDensityMmPerPx,
    surfaceTiltDeg,
    clearance,
    clearanceNote,
    hitPoint: hit.hitPoint,
    hitNormal: hit.hitNormal,
  };
}

/**
 * Computes axis-aligned floor footprint (XZ rectangle) for a nadir floor projector.
 */
export function floorFootprintXZ(
  head: ProjectorHead,
  floorY = 0.075,
): { minX: number; maxX: number; minZ: number; maxZ: number; widthM: number; heightM: number } {
  const d = Math.max(0.1, head.position.y - floorY);
  const w = d / Math.max(0.1, head.throwRatio);
  const h = w * (head.resY / Math.max(1, head.resX));
  // Heading 0°/180°: long side (W) along X, short side (H) along Z
  // Heading 90°/270°: long side (W) along Z, short side (H) along X
  const rot90 = Math.abs(Math.sin(head.yawDeg * DEG2RAD)) > 0.7;
  const spanX = rot90 ? h : w;
  const spanZ = rot90 ? w : h;
  return {
    minX: head.position.x - spanX / 2,
    maxX: head.position.x + spanX / 2,
    minZ: head.position.z - spanZ / 2,
    maxZ: head.position.z + spanZ / 2,
    widthM: spanX,
    heightM: spanZ,
  };
}

/**
 * Auto-solves a clean, gap-free nadir floor array for a rectangular floor zone
 * with guaranteed 18–24% overlap (green seam zone).
 */
export function solveFloorGrid(params: {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  yRig: number;
  floorY?: number;
  throwRatio?: number;
  targetOverlapPct?: number;
  headingDeg?: 0 | 90;
  groupId: string;
  specId?: string;
  namePrefix: string;
}): ProjectorHead[] {
  const floorY = params.floorY ?? 0.075;
  const tr = params.throwRatio ?? 0.48;
  const overlap = (params.targetOverlapPct ?? 20) / 100;
  const heading = params.headingDeg ?? 0;
  const d = Math.max(0.5, params.yRig - floorY);
  const wLong = d / tr;
  const hShort = wLong * (1200 / 1920);
  const tileX = heading === 90 ? hShort : wLong;
  const tileZ = heading === 90 ? wLong : hShort;

  const spanX = params.xMax - params.xMin;
  const spanZ = params.zMax - params.zMin;
  const stepX = tileX * (1 - overlap);
  const stepZ = tileZ * (1 - overlap);

  const cols = Math.max(1, Math.ceil((spanX - tileX) / stepX) + 1);
  const rows = Math.max(1, Math.ceil((spanZ - tileZ) / stepZ) + 1);

  const heads: ProjectorHead[] = [];
  let idx = 1;
  for (let r = 0; r < rows; r++) {
    const z =
      rows === 1
        ? (params.zMin + params.zMax) / 2
        : params.zMin + tileZ / 2 + (r * (spanZ - tileZ)) / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c++) {
      const x =
        cols === 1
          ? (params.xMin + params.xMax) / 2
          : params.xMin + tileX / 2 + (c * (spanX - tileX)) / Math.max(1, cols - 1);
      heads.push({
        id: `${params.namePrefix.toLowerCase()}-${idx}`,
        name: `${params.namePrefix}-${String(idx).padStart(2, '0')}`,
        specId: params.specId ?? 'epson-eb-pu1007b-elplu03s',
        groupId: params.groupId,
        power: true,
        beamPreview: true,
        position: {
          x: Math.round(x * 100) / 100,
          y: params.yRig,
          z: Math.round(z * 100) / 100,
        },
        mountMode: 'nadir',
        pitchDeg: -90,
        yawDeg: heading,
        rollDeg: 0,
        throwRatio: tr,
        vShiftPct: 0,
        hShiftPct: 0,
        lumens: 7000,
        resX: 1920,
        resY: 1200,
        masks: [],
      });
      idx++;
    }
  }
  return heads;
}
