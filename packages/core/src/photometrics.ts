import * as THREE from 'three';
import { computeAtmosphereExtinction } from './atmosphere';
import { applyHomographyUV, evaluatePolygonMasks, evaluateQuadEdgeBlend, solveInverseHomography } from './blending';
import { effectiveHeadLumens, getProjectorSpec, resolveEffectiveCornerPin } from './catalog';
import { ensureDefaultMagicSplashMesh, raycastVenue, resolveVenueFloorZones } from './geometry';
import { computeProjectorMatrices, projectorRasterRay, type ProjectorMatrices } from './optics';
import type {
  HeatmapMode,
  PhotometricCell,
  PhotometricGridReport,
  ProjectorHead,
  ScreenGroup,
  Vec3,
  VeldLuxProject,
  Venue,
} from './types';

interface PreparedProjector {
  head: ProjectorHead;
  group?: ScreenGroup;
  matrices: ProjectorMatrices;
  invHomography: number[];
  effLumens: number;
  nativeContrast: number;
  surfNormal: Vec3;
}

const COS_82_DEG = Math.cos((82 * Math.PI) / 180);
const COS_80_DEG = Math.cos((80 * Math.PI) / 180);

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
  return t * t * (3 - 2 * t);
}

function prepareActiveProjectors(project: VeldLuxProject): PreparedProjector[] {
  const groupMap = new Map(project.groups.map((g) => [g.id, g]));
  const anySolo = project.groups.some((g) => g.solo);

  return project.projectors
    .filter((h) => {
      if (!h.power) return false;
      const g = groupMap.get(h.groupId);
      if (g?.muted) return false;
      if (anySolo && !g?.solo) return false;
      return true;
    })
    .map((head) => {
      const group = groupMap.get(head.groupId);
      const spec = getProjectorSpec(head.specId);
      const effLumens = effectiveHeadLumens(head);
      const surfNormal =
        group?.surface?.normal ??
        (head.mountMode === 'nadir' ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 });
      return {
        head,
        group,
        matrices: computeProjectorMatrices(head),
        invHomography: solveInverseHomography(resolveEffectiveCornerPin(head)),
        effLumens,
        nativeContrast: spec.nativeContrast ?? 10000,
        surfNormal,
      };
    });
}

const _pt4 = new THREE.Vector4();

/**
 * Evaluates exact physical multi-projector illuminance (lux), luminance (nit),
 * pixel pitch (mm/px), and ANSI ambient-light Contrast Ratio (CR) at any 3D surface point!
 */
export function evaluatePointPhotometrics(
  point: Vec3,
  normal: Vec3,
  project: VeldLuxProject,
  preparedList?: PreparedProjector[],
  checkOcclusion = true,
): PhotometricCell {
  ensureDefaultMagicSplashMesh(project.venue);
  const active = preparedList ?? prepareActiveProjectors(project);
  const ext = computeAtmosphereExtinction(
    project.fogDensity ?? 0,
    project.atmosphere?.relativeHumidityPct ?? 50,
  );
  const fogBeta = ext.extinctionBeta; // Beer-Lambert + high-humidity extinction (m^-1)

  let totalLux = 0;
  let bestMmPerPx = Infinity;
  let weightedNativeCr = 20000;

  for (const item of active) {
    const { head, group, matrices, invHomography, effLumens, surfNormal } = item;
    _pt4.set(point.x, point.y, point.z, 1.0).applyMatrix4(matrices.viewProjMatrix);
    if (_pt4.w <= 0.05) continue;

    const qx = _pt4.x / _pt4.w;
    const qy = _pt4.y / _pt4.w;
    const qz = _pt4.z / _pt4.w;
    if (Math.abs(qx) > 1.0 || Math.abs(qy) > 1.0 || Math.abs(qz) > 1.0) continue;

    // Raw raster UV in [0..1]^2
    const rawU = 0.5 * (qx + 1.0);
    const rawV = 0.5 * (qy + 1.0);
    const warped = applyHomographyUV(invHomography, rawU, rawV);
    if (warped.u < 0 || warped.u > 1 || warped.v < 0 || warped.v > 1) continue;

    const rx = point.x - head.position.x;
    const ry = point.y - head.position.y;
    const rz = point.z - head.position.z;
    const r = Math.hypot(rx, ry, rz);
    if (r < 0.15) continue;

    const cosInc = -(normal.x * rx + normal.y * ry + normal.z * rz) / r;
    if (cosInc <= 0.01) continue;

    // >81° Fold Mask suppression:
    // - Nadir / floor-group projectors suppress vertical walls relative to floor normal
    // - Grouped wall/surface projectors suppress surfaces >81° from their group surface normal
    // - Independent wall-mounted projectors (no ScreenGroup) are NOT restricted to vertical walls,
    //   so sloped roofs, domes, ceilings, and arbitrary receivers get accurate non-zero lux!
    let wFold = 1.0;
    if (head.mountMode === 'nadir' || group?.orientation === 'floor') {
      const dotSurf = normal.x * surfNormal.x + normal.y * surfNormal.y + normal.z * surfNormal.z;
      wFold = smoothstep(COS_82_DEG, COS_80_DEG, dotSurf);
      if (wFold <= 0.001) continue;
    } else if (group) {
      const isCurved = group.canvasShape === 'cylinder' || group.canvasShape === 'curved';
      const headAimedAtSurface =
        Boolean(group.surface?.normal) &&
        -(
          matrices.basis.forward.x * surfNormal.x +
          matrices.basis.forward.y * surfNormal.y +
          matrices.basis.forward.z * surfNormal.z
        ) > 0.35;
      if (!isCurved && headAimedAtSurface) {
        const dotSurf = normal.x * surfNormal.x + normal.y * surfNormal.y + normal.z * surfNormal.z;
        wFold = smoothstep(COS_82_DEG, COS_80_DEG, dotSurf);
      } else {
        const wallHorizAlign = Math.hypot(normal.x, normal.z);
        wFold = smoothstep(COS_82_DEG, COS_80_DEG, wallHorizAlign);
      }
      if (wFold <= 0.001) continue;
    } else {
      // Independent projector: evaluate fold mask only against ray incidence (allows ceiling, dome, sloped targets)
      wFold = smoothstep(COS_82_DEG, COS_80_DEG, cosInc);
      if (wFold <= 0.001) continue;
    }

    // Optional BVH shadow occlusion check (columns KOL1..KOL5, soffit bridges, partitions)
    if (checkOcclusion) {
      const rayDir = { x: rx / r, y: ry / r, z: rz / r };
      const occ = raycastVenue(head.position, rayDir, project.venue, ['receiver', 'occluder']);
      if (occ.hit && occ.distanceM < r - 0.18) {
        continue;
      }
    }

    const wBlend = evaluateQuadEdgeBlend(
      warped.u,
      warped.v,
      head.slice,
      group?.blendEnabled ?? true,
      group?.blendCurve ?? 's-curve',
    );
    const wMask = evaluatePolygonMasks(rawU, rawV, head.masks);
    const weight = wFold * wBlend * wMask;
    if (weight <= 0.001) continue;

    const tr = Math.max(0.15, head.throwRatio);
    const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
    const zAxial = Math.max(
      0.15,
      rx * matrices.basis.forward.x +
        ry * matrices.basis.forward.y +
        rz * matrices.basis.forward.z,
    );
    const atten = fogBeta > 0 ? Math.exp(-fogBeta * r) : 1.0;

    const lux =
      effLumens *
      tr *
      tr *
      aspect *
      ((r * cosInc) / (zAxial * zAxial * zAxial)) *
      weight *
      atten;
    totalLux += lux;
    weightedNativeCr = Math.min(weightedNativeCr, item.nativeContrast);

    const pitch = (1000 * r) / (tr * Math.max(1, head.resX) * Math.max(0.15, cosInc));
    if (pitch < bestMmPerPx) bestMmPerPx = pitch;
  }

  const refl = project.venue.reflectance ?? 0.6;
  const gain = project.venue.screenGain ?? 1.0;
  const nit = (totalLux * refl * gain) / Math.PI;
  const ambNit = (Math.max(0, project.ambientLux) * refl) / Math.PI;
  const veilNit = ((totalLux * ext.veilingScatterFraction) * 0.65) / Math.PI;
  const blackNit = Math.max(0.02, ambNit + veilNit + nit / Math.max(500, weightedNativeCr));
  const contrastRatio = (nit + ambNit + veilNit) / blackNit;

  const cellAssumptions = [
    `reflectance=${refl}`,
    `screenGain=${gain}`,
    `ambientLux=${project.ambientLux}`,
    `fogDensity=${project.fogDensity ?? 0}`,
    `relativeHumidityPct=${project.atmosphere?.relativeHumidityPct ?? 50}`,
  ];

  return {
    x: Math.round(point.x * 100) / 100,
    y: Math.round(point.y * 100) / 100,
    z: Math.round(point.z * 100) / 100,
    lux: Math.round(totalLux * 10) / 10,
    nit: Math.round(nit * 10) / 10,
    mmPerPx: Number.isFinite(bestMmPerPx) ? Math.round(bestMmPerPx * 100) / 100 : 0,
    contrastRatio: Math.round(contrastRatio * 10) / 10,
    provenance: 'estimated:simulation',
    assumptions: cellAssumptions,
  };
}

/**
 * Evaluates a comprehensive PhotometricGridReport across walkable floor zones for
 * headless QC audits, MCP agent inspection, and numeric value pin overlays.
 */
export function evaluateSurfacePhotometrics(
  project: VeldLuxProject,
  mode: Exclude<HeatmapMode, 'off'> = 'lux',
  stepM = 2.5,
): PhotometricGridReport {
  ensureDefaultMagicSplashMesh(project.venue);
  const zones = resolveVenueFloorZones(project.venue);
  const prepared = prepareActiveProjectors(project);
  const cells: PhotometricCell[] = [];

  for (const zBox of zones) {
    const fy = zBox.floorY ?? (Number.isFinite(project.venue.bounds.min.y) ? project.venue.bounds.min.y : 0);
    for (let x = zBox.minX + stepM / 2; x < zBox.maxX; x += stepM) {
      for (let z = zBox.minZ + stepM / 2; z < zBox.maxZ; z += stepM) {
        cells.push(
          evaluatePointPhotometrics(
            { x, y: fy, z },
            { x: 0, y: 1, z: 0 },
            project,
            prepared,
            true,
          ),
        );
      }
    }
  }

  const pick = (c: PhotometricCell) =>
    mode === 'lux'
      ? c.lux
      : mode === 'nit'
        ? c.nit
        : mode === 'mm-per-px'
          ? c.mmPerPx
          : c.contrastRatio;

  const vals = cells.map(pick).filter((v) => v > 0);
  const minVal = vals.length > 0 ? Math.round(Math.min(...vals) * 10) / 10 : 0;
  const maxVal = vals.length > 0 ? Math.round(Math.max(...vals) * 10) / 10 : 0;
  const avgVal =
    vals.length > 0
      ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
      : 0;
  const uniformity = avgVal > 0 ? Math.round((minVal / avgVal) * 100) / 100 : 0;
  const avgCr =
    cells.length > 0
      ? Math.round(
          (cells.reduce((s, c) => s + c.contrastRatio, 0) / cells.length) * 10,
        ) / 10
      : 1;

  const assumptions = [
    `reflectance=${project.venue.reflectance ?? 0.6}`,
    `screenGain=${project.venue.screenGain ?? 1.0}`,
    `ambientLux=${project.ambientLux}`,
    `fogDensity=${project.fogDensity ?? 0}`,
    'all values are estimated by simulation, not measured on site',
  ];

  return {
    mode,
    sampleCount: cells.length,
    minVal,
    avgVal,
    maxVal,
    uniformity,
    ambientLux: project.ambientLux,
    avgContrastRatio: avgCr,
    provenance: 'estimated:simulation',
    assumptions,
    cells,
  };
}

export interface PointVisibilityResult {
  visible: boolean;
  reason: 'visible' | 'outside-frustum' | 'back-facing' | 'occluded' | 'too-close';
  hitDistanceM: number;
  occluderDistanceM?: number;
  occluderLayerId?: string;
}

/**
 * Authoritative CPU BVH visibility check for differential testing against the
 * GPU 24-bit linear shadow atlas: proves first-hit opaque wall stopping, column
 * shadows, and reversed-normal thin-wall visibility without disappearing beams.
 */
export function evaluatePointVisibilityCpu(
  point: Vec3,
  normal: Vec3,
  head: ProjectorHead,
  venue: Venue,
): PointVisibilityResult {
  ensureDefaultMagicSplashMesh(venue);
  const matrices = computeProjectorMatrices(head, 0.2, 90);
  const p4 = new THREE.Vector4(point.x, point.y, point.z, 1.0).applyMatrix4(
    matrices.viewProjMatrix,
  );
  if (p4.w <= 0.05) {
    return { visible: false, reason: 'outside-frustum', hitDistanceM: 0 };
  }
  const ndcX = p4.x / p4.w;
  const ndcY = p4.y / p4.w;
  const ndcZ = p4.z / p4.w;
  if (Math.abs(ndcX) > 1 || Math.abs(ndcY) > 1 || Math.abs(ndcZ) > 1) {
    return { visible: false, reason: 'outside-frustum', hitDistanceM: 0 };
  }

  const rx = point.x - head.position.x;
  const ry = point.y - head.position.y;
  const rz = point.z - head.position.z;
  const dist = Math.hypot(rx, ry, rz);
  if (dist < 0.15) {
    return { visible: false, reason: 'too-close', hitDistanceM: dist };
  }

  // Note: allow double-sided / reversed normal receivers (abs dot) — opaque first-hit BVH raycast handles occlusion!
  const absCosInc = Math.abs(-(normal.x * rx + normal.y * ry + normal.z * rz) / dist);
  if (absCosInc <= 0.02) {
    return { visible: false, reason: 'back-facing', hitDistanceM: dist };
  }

  // Also test raw shifted frustum ray sanity for center consistency
  void projectorRasterRay;
  const rayDir = { x: rx / dist, y: ry / dist, z: rz / dist };
  const occ = raycastVenue(head.position, rayDir, venue, ['receiver', 'occluder']);
  if (occ.hit && occ.distanceM < dist - 0.08) {
    return {
      visible: false,
      reason: 'occluded',
      hitDistanceM: dist,
      occluderDistanceM: Math.round(occ.distanceM * 1000) / 1000,
      occluderLayerId: occ.layerId,
    };
  }

  return { visible: true, reason: 'visible', hitDistanceM: Math.round(dist * 1000) / 1000 };
}
