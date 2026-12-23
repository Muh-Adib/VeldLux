import * as THREE from 'three';
import { computeAtmosphereExtinction } from './atmosphere';
import {
  computeKeystonePixelRetention,
  effectiveHeadLumens,
  effectiveHeadVShiftPct,
  getProjectorSpec,
  hydrateProjectorHead,
  resolveEffectiveCornerPin,
  resolveProjectorSpec,
  validateHeadAgainstSpec,
} from './catalog';
import { checkClearance, findNearestTruss, raycastVenue } from './geometry';
import type {
  LensDistribution13Pt,
  LensSamplePoint,
  ProjectorHead,
  ProjectorSpec,
  ThrowTelemetry,
  Vec3,
  Venue,
} from './types';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface ProjectorBasis {
  right: Vec3;
  up: Vec3;
  backward: Vec3; // -forward (OpenGL camera +Z)
  forward: Vec3; // Optical axis
}

export interface ProjectorMatrices {
  basis: ProjectorBasis;
  viewMatrix: THREE.Matrix4;
  projMatrix: THREE.Matrix4;
  viewProjMatrix: THREE.Matrix4;
  shiftedCenterRay: Vec3;
  cornerRays: [Vec3, Vec3, Vec3, Vec3]; // SW, SE, NE, NW
}

/**
 * Computes gimbal-lock-free orthonormal basis for a ProjectorHead.
 * - `nadir`: locks optical axis strictly to (0, -1, 0) and rotates cleanly around World-Y by `yawDeg`.
 * - `wall`: uses YXZ Euler (`yawDeg`, `pitchDeg`, `rollDeg + portrait`).
 */
export function computeProjectorBasis(head: ProjectorHead): ProjectorBasis {
  if (head.mountMode === 'nadir') {
    const psi = (head.yawDeg + (head.isPortrait ? 90 : 0)) * DEG2RAD;
    const c = Math.cos(psi);
    const s = Math.sin(psi);
    // Right x Up = (c,0,s) x (s,0,-c) = (0, +1, 0) = backward (-forward)!
    return {
      right: { x: c, y: 0, z: s },
      up: { x: s, y: 0, z: -c },
      backward: { x: 0, y: 1, z: 0 },
      forward: { x: 0, y: -1, z: 0 },
    };
  }

  const rollTotal = (head.rollDeg ?? 0) + (head.isPortrait ? 90 : 0);
  const euler = new THREE.Euler(
    head.pitchDeg * DEG2RAD,
    head.yawDeg * DEG2RAD,
    rollTotal * DEG2RAD,
    'YXZ',
  );
  const m = new THREE.Matrix4().makeRotationFromEuler(euler);
  const e = m.elements;
  const right = { x: e[0], y: e[1], z: e[2] };
  const up = { x: e[4], y: e[5], z: e[6] };
  const backward = { x: e[8], y: e[9], z: e[10] };
  return {
    right,
    up,
    backward,
    forward: { x: -backward.x, y: -backward.y, z: -backward.z },
  };
}

/**
 * Computes unit optical-axis forward vector for a ProjectorHead.
 */
export function headForwardVector(head: ProjectorHead): Vec3 {
  return computeProjectorBasis(head).forward;
}

/**
 * Computes exact `[qx, qy, qz, qw]` quaternion from `computeProjectorBasis(head)` (`'YXZ'` / Nadir),
 * guaranteeing that 3D projector visual meshes & rotation gizmos NEVER suffer from `'XYZ'` sideways roll!
 */
export function computeProjectorQuaternion(head: ProjectorHead): [number, number, number, number] {
  const basis = computeProjectorBasis(head);
  const m = new THREE.Matrix4().set(
    basis.right.x, basis.up.x, basis.backward.x, 0,
    basis.right.y, basis.up.y, basis.backward.y, 0,
    basis.right.z, basis.up.z, basis.backward.z, 0,
    0, 0, 0, 1,
  );
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  return [q.x, q.y, q.z, q.w];
}

/**
 * Decomposes a rotated world quaternion back into VeldLux `'YXZ'` `(pitchDeg, yawDeg, rollDeg)`
 * and automatically unlocks `nadir -> wall` if the user pitches a nadir projector away from -90°.
 */
export function decomposeProjectorQuaternion(
  quat: [number, number, number, number],
  currentHead: Pick<ProjectorHead, 'mountMode' | 'isPortrait'>,
): { mountMode: 'wall' | 'nadir'; pitchDeg: number; yawDeg: number; rollDeg: number } {
  const q = new THREE.Quaternion(quat[0], quat[1], quat[2], quat[3]).normalize();
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);

  if (currentHead.mountMode === 'nadir' && fwd.y < -0.9985) {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const rawHeading = Math.atan2(right.z, right.x) * RAD2DEG - (currentHead.isPortrait ? 90 : 0);
    return {
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: Math.round(rawHeading * 10) / 10,
      rollDeg: 0,
    };
  }

  const euler = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  const pitchDeg = Math.round(euler.x * RAD2DEG * 10) / 10;
  const yawDeg = Math.round(euler.y * RAD2DEG * 10) / 10;
  const rollDeg = Math.round((euler.z * RAD2DEG - (currentHead.isPortrait ? 90 : 0)) * 10) / 10;
  return {
    mountMode: 'wall',
    pitchDeg,
    yawDeg,
    rollDeg,
  };
}

/**
 * Computes exact world-space unit ray direction for normalized raster coordinate (u, v) in [0..1]^2,
 * accounting for off-axis lens shift (`hShiftPct`, `vShiftPct`, and `nativeVOffsetPct`) WITHOUT tilting the optical axis!
 * (u=0 left, u=1 right, v=0 bottom, v=1 top).
 */
export function projectorRasterRay(head: ProjectorHead, u: number, v: number): Vec3 {
  const basis = computeProjectorBasis(head);
  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const sh = (head.hShiftPct ?? 0) / 100;
  const sv = effectiveHeadVShiftPct(head) / 100;

  const cx = ((2 * u - 1) + 2 * sh) / (2 * tr);
  const cy = ((2 * v - 1) + 2 * sv) / (2 * tr * aspect);
  const cz = -1.0;

  const wx = cx * basis.right.x + cy * basis.up.x + cz * basis.backward.x;
  const wy = cx * basis.right.y + cy * basis.up.y + cz * basis.backward.y;
  const wz = cx * basis.right.z + cy * basis.up.z + cz * basis.backward.z;
  const len = Math.hypot(wx, wy, wz) || 1;
  return { x: wx / len, y: wy / len, z: wz / len };
}

/**
 * Computes full off-axis asymmetric frustum matrices (`viewMatrix`, `projMatrix`, `viewProjMatrix`)
 * matching `THREE.Matrix4.makePerspective(l, r, t, b, near, far)`.
 */
export function computeProjectorMatrices(
  head: ProjectorHead,
  near = 0.2,
  far = 90,
): ProjectorMatrices {
  const basis = computeProjectorBasis(head);
  const worldMat = new THREE.Matrix4().set(
    basis.right.x, basis.up.x, basis.backward.x, head.position.x,
    basis.right.y, basis.up.y, basis.backward.y, head.position.y,
    basis.right.z, basis.up.z, basis.backward.z, head.position.z,
    0, 0, 0, 1,
  );
  const viewMatrix = worldMat.clone().invert();

  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const sh = (head.hShiftPct ?? 0) / 100;
  const sv = effectiveHeadVShiftPct(head) / 100;

  const w0 = near / (2 * tr);
  const h0 = near / (2 * tr * aspect);
  const left = w0 * (-1 + 2 * sh);
  const right = w0 * (1 + 2 * sh);
  const bottom = h0 * (-1 + 2 * sv);
  const top = h0 * (1 + 2 * sv);

  const projMatrix = new THREE.Matrix4().makePerspective(left, right, top, bottom, near, far);
  const viewProjMatrix = new THREE.Matrix4().multiplyMatrices(projMatrix, viewMatrix);

  return {
    basis,
    viewMatrix,
    projMatrix,
    viewProjMatrix,
    shiftedCenterRay: projectorRasterRay(head, 0.5, 0.5),
    cornerRays: [
      projectorRasterRay(head, 0, 0),
      projectorRasterRay(head, 1, 0),
      projectorRasterRay(head, 1, 1),
      projectorRasterRay(head, 0, 1),
    ],
  };
}

export interface MeasureHeadOptions {
  /** 0..1 atmospheric extinction density; enables Beer-Lambert attenuation (F-08 parity). */
  fogDensity?: number;
  /** 0..100% atmospheric relative humidity; adds Mie/mist attenuation above 60% RH. */
  relativeHumidityPct?: number;
  /** Optional target surface reflectance override (defaults to venue.reflectance). */
  surfaceReflectance?: number;
  /** Optional target surface screen gain override (defaults to venue.screenGain). */
  surfaceScreenGain?: number;
}

/**
 * Computes exact optical radiometry, off-axis shifted center hit, corner on-face status,
 * and soffit/spec clearance telemetry for a ProjectorHead against the Venue BVH.
 */
export function measureHead(
  head: ProjectorHead,
  venue: Venue,
  ambientLux = 0,
  options: MeasureHeadOptions = {},
): ThrowTelemetry {
  const basis = computeProjectorBasis(head);
  const shiftedRay = projectorRasterRay(head, 0.5, 0.5);
  const minThrowClearance =
    typeof head.minThrowClearanceM === 'number' &&
    Number.isFinite(head.minThrowClearanceM) &&
    head.minThrowClearanceM >= 0
      ? head.minThrowClearanceM
      : 1.5;
  const clearanceCheck = checkClearance(
    head.position,
    basis.forward,
    venue,
    minThrowClearance,
  );
  const specCheck = validateHeadAgainstSpec(
    head.specId,
    head.throwRatio,
    head.vShiftPct,
    head.hShiftPct,
    undefined,
    {
      keystoneVDeg: head.keystoneVDeg,
      keystoneHDeg: head.keystoneHDeg,
      digitalZoom: head.digitalZoom,
      digitalShiftHPct: head.digitalShiftHPct,
      digitalShiftVPct: head.digitalShiftVPct,
    },
  );

  // Raycast along shifted center ray first; if extreme V-shift (-50%) grazes floor edge,
  // also measure axial depth along optical forward axis onto the target plane.
  const shiftedHit = raycastVenue(head.position, shiftedRay, venue);
  const axialHit = raycastVenue(head.position, basis.forward, venue);

  const useHit = shiftedHit.hit ? shiftedHit : axialHit;
  const dx = useHit.hitPoint.x - head.position.x;
  const dy = useHit.hitPoint.y - head.position.y;
  const dz = useHit.hitPoint.z - head.position.z;

  // Axial perpendicular depth along optical axis f: z_axial = (hit - pos) . f
  const rawAxial = dx * basis.forward.x + dy * basis.forward.y + dz * basis.forward.z;
  const axialThrowM = Math.max(0.2, rawAxial > 0.2 ? rawAxial : axialHit.distanceM);
  const shiftedDistanceM = useHit.distanceM;

  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const beamWidthM = axialThrowM / tr;
  const beamHeightM = beamWidthM / aspect;
  const areaM2 = Math.max(0.01, beamWidthM * beamHeightM);

  // Surface Tilt = angle between optical axis (-forward) and surface normal!
  // With Pitch=0° and V-Shift=-50% on a vertical wall, forward is perpendicular -> Surface Tilt = 0°!
  const cosOptical = Math.max(
    0,
    Math.min(
      1,
      Math.abs(
        -basis.forward.x * useHit.hitNormal.x -
          basis.forward.y * useHit.hitNormal.y -
          basis.forward.z * useHit.hitNormal.z,
      ),
    ),
  );
  const surfaceTiltDeg = Math.round(Math.acos(cosOptical) * RAD2DEG * 10) / 10;

  // Incidence cosine of actual shifted ray at hit point for radiometry
  const cosIncidence = Math.max(
    0.05,
    Math.min(
      1,
      -shiftedRay.x * useHit.hitNormal.x -
        shiftedRay.y * useHit.hitNormal.y -
        shiftedRay.z * useHit.hitNormal.z,
    ),
  );

  const effLumens = effectiveHeadLumens(head);

  const ext = computeAtmosphereExtinction(options.fogDensity ?? 0, options.relativeHumidityPct ?? 50);
  const atten = ext.extinctionBeta > 0 ? ext.transmissionAtDistance(shiftedDistanceM) : 1.0;

  const centerLux = Math.round((effLumens / areaM2) * cosIncidence * atten);
  const gain = options.surfaceScreenGain ?? venue.screenGain ?? 1.0;
  const refl = options.surfaceReflectance ?? venue.reflectance ?? 0.6;
  const centerNit = Math.round(((centerLux * refl * gain) / Math.PI) * 10) / 10;
  const resolvedSpec = resolveProjectorSpec(head.specId);
  const spec = resolvedSpec.spec;
  const nativeContrast = spec.nativeContrast ?? 10000;
  const ambNit = (Math.max(0, ambientLux) * refl) / Math.PI;
  const veilNit = ((centerLux * ext.veilingScatterFraction) * 0.65) / Math.PI;
  const blackNit = Math.max(0.02, ambNit + veilNit + centerNit / Math.max(500, nativeContrast));
  const contrastRatio = Math.round(((centerNit + ambNit + veilNit) / blackNit) * 10) / 10;
  const pixelDensityMmPerPx = Math.round(((beamWidthM * 1000) / Math.max(1, head.resX)) * 100) / 100;
  const pixelRetention = computeKeystonePixelRetention(head);
  const effectiveMmPerPx =
    Math.round(((beamWidthM * 1000) / Math.max(1, pixelRetention.effectiveResX)) * 100) / 100;

  // Check 4 inset corners (0.04, 0.96) for off-face misses
  let offFaceCorners = 0;
  for (const [cu, cv] of [
    [0.04, 0.08],
    [0.96, 0.08],
    [0.96, 0.92],
    [0.04, 0.92],
  ]) {
    const cr = projectorRasterRay(head, cu, cv);
    const ch = raycastVenue(head.position, cr, venue);
    if (!ch.hit || ch.distanceM > 60) offFaceCorners++;
  }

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
    shiftedDistanceM: Math.round(shiftedDistanceM * 1000) / 1000,
    beamWidthM: Math.round(beamWidthM * 1000) / 1000,
    beamHeightM: Math.round(beamHeightM * 1000) / 1000,
    centerLux,
    centerNit,
    contrastRatio,
    provenance: {
      source: 'estimated',
      fogAttenuation: Math.round(atten * 10000) / 10000,
      note: 'Simulated estimate from spec lumens — not a field measurement.',
    },
    pixelDensityMmPerPx,
    keystonePixelRetentionPct: pixelRetention.retentionPct,
    effectiveResX: pixelRetention.effectiveResX,
    effectiveResY: pixelRetention.effectiveResY,
    effectiveMmPerPx,
    keystoneQualityWarning: pixelRetention.warning,
    specResolved: resolvedSpec.resolved,
    specWarning: resolvedSpec.warning,
    surfaceTiltDeg,
    offFaceCorners,
    clearance,
    clearanceNote,
    hitPoint: useHit.hitPoint,
    hitNormal: useHit.hitNormal,
    hitLayerId: useHit.layerId,
  };
}

/**
 * Samples the 13-point ANSI + Extreme-Corner optical distribution (`Lens View`)
 * from a ProjectorHead's perspective.
 */
export function sampleLensView13Pt(
  head: ProjectorHead,
  venue: Venue,
  options: { fogDensity?: number; relativeHumidityPct?: number } = {},
): LensDistribution13Pt {
  const basis = computeProjectorBasis(head);
  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const effLumens = effectiveHeadLumens(head);
  const gain = venue.screenGain ?? 1.0;
  const fogDensity = options.fogDensity ?? 0;
  const rh = options.relativeHumidityPct ?? 50;
  const ext = computeAtmosphereExtinction(fogDensity, rh);

  const gridSpec: Array<[string, string, number, number]> = [
    ['tl', 'TL', 0.1, 0.9],
    ['tc', 'TC', 0.5, 0.9],
    ['tr', 'TR', 0.9, 0.9],
    ['ml', 'ML', 0.1, 0.5],
    ['c', 'C', 0.5, 0.5],
    ['mr', 'MR', 0.9, 0.5],
    ['bl', 'BL', 0.1, 0.1],
    ['bc', 'BC', 0.5, 0.1],
    ['br', 'BR', 0.9, 0.1],
    ['ext-nw', 'NW', 0.02, 0.98],
    ['ext-ne', 'NE', 0.98, 0.98],
    ['ext-se', 'SE', 0.98, 0.04],
    ['ext-sw', 'SW', 0.02, 0.04],
  ];

  const samples: LensSamplePoint[] = [];
  let offFaceCount = 0;

  for (const [id, label, u, v] of gridSpec) {
    const dir = projectorRasterRay(head, u, v);
    const hit = raycastVenue(head.position, dir, venue);
    const onFace = hit.hit && hit.distanceM < 55;
    if (!onFace) offFaceCount++;

    const r = Math.max(0.2, hit.distanceM);
    const zAxial = Math.max(
      0.2,
      (hit.hitPoint.x - head.position.x) * basis.forward.x +
        (hit.hitPoint.y - head.position.y) * basis.forward.y +
        (hit.hitPoint.z - head.position.z) * basis.forward.z,
    );
    const cosInc = Math.max(
      0,
      -dir.x * hit.hitNormal.x - dir.y * hit.hitNormal.y - dir.z * hit.hitNormal.z,
    );

    // Exact flux-conserving rectilinear Jacobian + Beer-Lambert atmospheric extinction:
    // E = Phi * TR^2 * AR * (r * cos(theta_inc) / z_axial^3) * exp(-beta * r)
    const atten = ext.extinctionBeta > 0 ? ext.transmissionAtDistance(r) : 1.0;
    const lux = onFace
      ? Math.round(effLumens * tr * tr * aspect * ((r * cosInc) / (zAxial * zAxial * zAxial)) * atten)
      : 0;
    const nit = Math.round(((lux * venue.reflectance * gain) / Math.PI) * 10) / 10;
    const mmPerPx = Math.round(
      ((1000 * r) / (tr * Math.max(1, head.resX) * Math.max(0.15, cosInc))) * 100,
    ) / 100;

    samples.push({
      id,
      label,
      u,
      v,
      onFace,
      distanceM: Math.round(r * 100) / 100,
      lux,
      nit,
      mmPerPx,
      hitPoint: hit.hitPoint,
    });
  }

  const ansi9 = samples.slice(0, 9);
  const luxVals = ansi9.map((s) => s.lux);
  const centerLux = samples[4].lux;
  const averageLux = Math.round(luxVals.reduce((a, b) => a + b, 0) / luxVals.length);
  const minLux = Math.min(...luxVals);
  const maxLux = Math.max(...luxVals);
  const uniformity = averageLux > 0 ? Math.round((minLux / averageLux) * 100) / 100 : 0;

  return {
    headId: head.id,
    headName: head.name,
    centerLux,
    averageLux,
    minLux,
    maxLux,
    uniformity,
    offFaceCount,
    provenance: 'estimated:simulation',
    assumptions: [
      `reflectance=${venue.reflectance ?? 0.6}`,
      `screenGain=${gain}`,
      `fogDensity=${fogDensity}`,
      `relativeHumidityPct=${rh}`,
      'all values are estimated by simulation, not measured on site',
    ],
    samples,
  };
}

const INCHES_PER_METER = 39.3700787;

/** Screen diagonal in whole inches from width × height in metres: `round(hypot(w, h) · 39.37)`. */
export function diagonalInches(widthM: number, heightM: number): number {
  return Math.round(Math.hypot(widthM, heightM) * INCHES_PER_METER);
}

/**
 * - `nominal`: perpendicular frustum slice at axial throw (width = throw / TR). Datasheet basis.
 * - `surface`: real footprint of the full raster on the hit surface (keystone/tilt/lens shift).
 * - `warp`: footprint of the active 4-corner warp quad on the surface.
 */
export type ImageSizeBasis = 'nominal' | 'surface' | 'warp';

export interface ImageSizeReadout {
  basis: ImageSizeBasis;
  /** Mean of top & bottom edge, rounded to cm. */
  widthM: number;
  /** Mean of left & right edge, rounded to cm. */
  heightM: number;
  topWidthM: number;
  bottomWidthM: number;
  /** Always `diagonalInches(widthM, heightM)` of the rounded values shown. */
  diagInches: number;
}

export interface ProjectedImageSize {
  nominal: ImageSizeReadout;
  /** What lands on the surface: warp quad when 4-corner warp is on, else the raw footprint. */
  onSurface: ImageSizeReadout;
  /** True when top and bottom edges differ by more than 2% (trapezoid). */
  keystoned: boolean;
}

const roundCm = (m: number) => Math.round(m * 100) / 100;

function readoutFromQuad(
  basis: ImageSizeBasis,
  [sw, se, ne, nw]: readonly [Vec3, Vec3, Vec3, Vec3],
): ImageSizeReadout {
  const d = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const bottomWidthM = roundCm(d(sw, se));
  const topWidthM = roundCm(d(nw, ne));
  const widthM = roundCm((d(sw, se) + d(nw, ne)) / 2);
  const heightM = roundCm((d(sw, nw) + d(se, ne)) / 2);
  return { basis, widthM, heightM, topWidthM, bottomWidthM, diagInches: diagonalInches(widthM, heightM) };
}

/**
 * Single source of truth for every screen-size readout (viewport HUD, Inspector, PlayDock).
 * Pure: depends only on the frustum geometry passed in.
 */
export function resolveProjectedImageSize(
  frustum: Pick<ProjectorFrustumGeometry, 'nominalWidthM' | 'nominalHeightM' | 'rawCorners3D' | 'activeQuad3D'>,
): ProjectedImageSize {
  const nw = roundCm(frustum.nominalWidthM);
  const nh = roundCm(frustum.nominalHeightM);
  const nominal: ImageSizeReadout = {
    basis: 'nominal',
    widthM: nw,
    heightM: nh,
    topWidthM: nw,
    bottomWidthM: nw,
    diagInches: diagonalInches(nw, nh),
  };
  const onSurface = frustum.activeQuad3D
    ? readoutFromQuad('warp', frustum.activeQuad3D)
    : readoutFromQuad('surface', frustum.rawCorners3D);
  const maxEdge = Math.max(onSurface.topWidthM, onSurface.bottomWidthM, 1e-6);
  const keystoned = Math.abs(onSurface.topWidthM - onSurface.bottomWidthM) / maxEdge > 0.02;
  return { nominal, onSurface, keystoned };
}

export interface ProjectorFrustumGeometry {
  origin: Vec3;
  opticalAxisEnd: Vec3;
  shiftedCenterEnd: Vec3;
  /** 3D surface hit corners in [SW (0,0), SE (1,0), NE (1,1), NW (0,1)] order */
  rawCorners3D: [Vec3, Vec3, Vec3, Vec3];
  /** Active CornerPin warped quad 3D corners in [SW, SE, NE, NW] order when cornerPin.enabled */
  activeQuad3D: [Vec3, Vec3, Vec3, Vec3] | null;
  axialThrowM: number;
  shiftedThrowM: number;
  nominalWidthM: number;
  nominalHeightM: number;
  actualBottomWidthM: number;
  actualTopWidthM: number;
  actualHeightM: number;
  diagInches: number;
  fovHorizDeg: number;
  fovVertDeg: number;
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number;
  effectiveVShiftPct: number;
  surfaceTiltDeg: number;
  pixelDensityMmPerPx: number;
  centerLux: number;
  specValid: boolean;
  specIssues: string[];
  clearance: ThrowTelemetry['clearance'];
}

/**
 * Computes exact 3D projection frustum rays, surface hit footprint, active CornerPin quad,
 * and real physical throw/width/height/FOV/pitch telemetry in 1:1 meters.
 */
export function computeProjectorFrustumGeometry(
  head: ProjectorHead,
  venue: Venue,
  ambientLux = 0,
): ProjectorFrustumGeometry {
  const basis = computeProjectorBasis(head);
  const tel = measureHead(head, venue, ambientLux);
  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const maxCornerDist = Math.max(tel.axialThrowM * 2.4, 14);

  const traceRasterPt = (u: number, v: number): Vec3 => {
    const dir = projectorRasterRay(head, u, v);
    const hit = raycastVenue(head.position, dir, venue);
    if (hit.hit && hit.distanceM > 0.15 && hit.distanceM <= maxCornerDist) {
      return hit.hitPoint;
    }
    // Intersect with target hit plane `(P - hitPoint) . hitNormal = 0` so open-edge corners stay finite
    const denom =
      dir.x * tel.hitNormal.x + dir.y * tel.hitNormal.y + dir.z * tel.hitNormal.z;
    if (Math.abs(denom) > 0.08) {
      const tPlane =
        ((tel.hitPoint.x - head.position.x) * tel.hitNormal.x +
          (tel.hitPoint.y - head.position.y) * tel.hitNormal.y +
          (tel.hitPoint.z - head.position.z) * tel.hitNormal.z) /
        denom;
      if (tPlane > 0.2 && tPlane <= maxCornerDist) {
        return {
          x: head.position.x + dir.x * tPlane,
          y: head.position.y + dir.y * tPlane,
          z: head.position.z + dir.z * tPlane,
        };
      }
    }
    // Fallback to perpendicular axial throw plane `(P - origin) . forward = axialThrowM`
    const fDot = Math.max(
      0.15,
      dir.x * basis.forward.x + dir.y * basis.forward.y + dir.z * basis.forward.z,
    );
    const tAxial = Math.min(maxCornerDist, tel.axialThrowM / fDot);
    return {
      x: head.position.x + dir.x * tAxial,
      y: head.position.y + dir.y * tAxial,
      z: head.position.z + dir.z * tAxial,
    };
  };

  const sw = traceRasterPt(0, 0);
  const se = traceRasterPt(1, 0);
  const ne = traceRasterPt(1, 1);
  const nw = traceRasterPt(0, 1);

  const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const actualBottomWidthM = Math.round(dist3(sw, se) * 1000) / 1000;
  const actualTopWidthM = Math.round(dist3(nw, ne) * 1000) / 1000;
  const actualHeightM = Math.round(((dist3(sw, nw) + dist3(se, ne)) * 0.5) * 1000) / 1000;

  let activeQuad3D: [Vec3, Vec3, Vec3, Vec3] | null = null;
  const effCp = resolveEffectiveCornerPin(head);
  if (effCp.enabled) {
    activeQuad3D = [
      traceRasterPt(effCp.sw.u, effCp.sw.v),
      traceRasterPt(effCp.se.u, effCp.se.v),
      traceRasterPt(effCp.ne.u, effCp.ne.v),
      traceRasterPt(effCp.nw.u, effCp.nw.v),
    ];
  }

  const opticalAxisEnd: Vec3 = {
    x: head.position.x + basis.forward.x * tel.axialThrowM,
    y: head.position.y + basis.forward.y * tel.axialThrowM,
    z: head.position.z + basis.forward.z * tel.axialThrowM,
  };

  const specCheck = validateHeadAgainstSpec(
    head.specId,
    head.throwRatio,
    head.vShiftPct,
    head.hShiftPct,
    { beamWidthM: tel.beamWidthM, beamHeightM: tel.beamHeightM },
    {
      keystoneVDeg: head.keystoneVDeg,
      keystoneHDeg: head.keystoneHDeg,
      digitalZoom: head.digitalZoom,
      digitalShiftHPct: head.digitalShiftHPct,
      digitalShiftVPct: head.digitalShiftVPct,
    },
  );

  return {
    origin: { ...head.position },
    opticalAxisEnd,
    shiftedCenterEnd: tel.hitPoint,
    rawCorners3D: [sw, se, ne, nw],
    activeQuad3D,
    axialThrowM: tel.axialThrowM,
    shiftedThrowM: tel.shiftedDistanceM ?? tel.axialThrowM,
    nominalWidthM: tel.beamWidthM,
    nominalHeightM: tel.beamHeightM,
    actualBottomWidthM,
    actualTopWidthM,
    actualHeightM,
    // Same cm-rounded basis as resolveProjectedImageSize().nominal so every readout agrees
    diagInches: diagonalInches(roundCm(tel.beamWidthM), roundCm(tel.beamHeightM)),
    fovHorizDeg: Math.round(2 * Math.atan(1 / (2 * tr)) * RAD2DEG * 10) / 10,
    fovVertDeg: Math.round(2 * Math.atan(1 / (2 * tr * aspect)) * RAD2DEG * 10) / 10,
    pitchDeg: head.mountMode === 'nadir' ? -90 : head.pitchDeg,
    yawDeg: head.yawDeg,
    rollDeg: head.rollDeg,
    effectiveVShiftPct: effectiveHeadVShiftPct(head),
    surfaceTiltDeg: tel.surfaceTiltDeg,
    pixelDensityMmPerPx: tel.pixelDensityMmPerPx,
    centerLux: tel.centerLux,
    specValid: specCheck.valid,
    specIssues: specCheck.issues,
    clearance: tel.clearance,
  };
}

/**
 * Dynamically resolves the physical floor elevation (Y in meters) directly underneath
 * a nadir projector head by raycasting downward onto the Venue BVH, falling back to
 * explicit `fallbackY`, `venue.floorZones`, `venue.bounds.min.y`, or `0`.
 */
export function resolveHeadFloorY(
  head: Pick<ProjectorHead, 'position'>,
  venue?: Venue,
  fallbackY?: number,
): number {
  if (venue) {
    const downHit = raycastVenue(head.position, { x: 0, y: -1, z: 0 }, venue, ['receiver']);
    if (downHit.hit && Number.isFinite(downHit.hitPoint.y) && downHit.hitPoint.y < head.position.y - 0.1) {
      return Math.round(downHit.hitPoint.y * 1000) / 1000;
    }
    if (venue.floorZones && venue.floorZones.length > 0) {
      const containing = venue.floorZones.find(
        (z) =>
          head.position.x >= z.minX - 0.5 &&
          head.position.x <= z.maxX + 0.5 &&
          head.position.z >= z.minZ - 0.5 &&
          head.position.z <= z.maxZ + 0.5,
      );
      const zoneY = containing?.floorY ?? venue.floorZones[0]?.floorY;
      if (typeof zoneY === 'number' && Number.isFinite(zoneY)) return zoneY;
    }
    if (typeof fallbackY === 'number' && Number.isFinite(fallbackY)) return fallbackY;
    if (Number.isFinite(venue.bounds.min.y)) return venue.bounds.min.y;
  }
  return typeof fallbackY === 'number' && Number.isFinite(fallbackY) ? fallbackY : 0;
}

/**
 * Computes floor footprint (XZ rectangle) for a nadir floor projector,
 * respecting `hShiftPct`, `vShiftPct`, and `nativeVOffsetPct` offsets!
 * Accepts actual floor elevation (or dynamically resolves it from `venue` when omitted; defaults to 0).
 */
export function floorFootprintXZ(
  head: ProjectorHead,
  floorY?: number,
  venue?: Venue,
): { minX: number; maxX: number; minZ: number; maxZ: number; widthM: number; heightM: number } {
  const basis = computeProjectorBasis(head);
  const resolvedFloorY =
    typeof floorY === 'number' && Number.isFinite(floorY)
      ? floorY
      : resolveHeadFloorY(head, venue, 0);
  const d = Math.max(0.1, head.position.y - resolvedFloorY);
  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const w = d / tr;
  const h = w / aspect;

  const sh = (head.hShiftPct ?? 0) / 100;
  const sv = effectiveHeadVShiftPct(head) / 100;
  const cx = head.position.x + basis.right.x * (w * sh) + basis.up.x * (h * sv);
  const cz = head.position.z + basis.right.z * (w * sh) + basis.up.z * (h * sv);

  const spanX = Math.abs(basis.right.x) * w + Math.abs(basis.up.x) * h;
  const spanZ = Math.abs(basis.right.z) * w + Math.abs(basis.up.z) * h;

  return {
    minX: cx - spanX / 2,
    maxX: cx + spanX / 2,
    minZ: cz - spanZ / 2,
    maxZ: cz + spanZ / 2,
    widthM: spanX,
    heightM: spanZ,
  };
}

/**
 * Snaps a ProjectorHead directly underneath the nearest overhead RiggingTruss.
 */
export function snapHeadToNearestTruss(head: ProjectorHead, venue: Venue): ProjectorHead {
  const truss = findNearestTruss(head.position, venue.trusses);
  if (!truss) return head;
  const pos = { ...head.position, y: truss.yRig };
  if (truss.axis === 'x') pos.z = truss.position.z;
  else pos.x = truss.position.x;
  return { ...head, position: pos };
}

/**
 * Auto-solves a clean, gap-free nadir floor array for a rectangular floor zone
 * with guaranteed 18–24% overlap (green seam zone) and true catalog hydration.
 */
export function solveFloorGrid(params: {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  yRig: number;
  floorY?: number;
  venue?: Venue;
  throwRatio?: number;
  targetOverlapPct?: number;
  headingDeg?: 0 | 90;
  groupId: string;
  specId?: string;
  namePrefix: string;
}): ProjectorHead[] {
  const spec = getProjectorSpec(params.specId ?? 'epson-eb-pu1007b-elplu03s');
  const floorY =
    typeof params.floorY === 'number' && Number.isFinite(params.floorY)
      ? params.floorY
      : params.venue
        ? resolveHeadFloorY(
            {
              position: {
                x: (params.xMin + params.xMax) / 2,
                y: params.yRig,
                z: (params.zMin + params.zMax) / 2,
              },
            },
            params.venue,
            params.venue.bounds.min.y,
          )
        : 0;
  const tr = params.throwRatio ?? spec.throwRatioMin;
  const overlap = (params.targetOverlapPct ?? 20) / 100;
  const heading = params.headingDeg ?? 0;
  const d = Math.max(0.5, params.yRig - floorY);
  const wLong = d / tr;
  const hShort = wLong * (spec.resY / Math.max(1, spec.resX));
  const tileX = heading === 90 ? hShort : wLong;
  const tileZ = heading === 90 ? wLong : hShort;

  const spanX = Math.max(0.5, params.xMax - params.xMin);
  const spanZ = Math.max(0.5, params.zMax - params.zMin);
  const stepX = tileX * (1 - overlap);
  const stepZ = tileZ * (1 - overlap);

  const cols = spanX <= tileX ? 1 : Math.max(1, Math.ceil((spanX - tileX) / stepX) + 1);
  const rows = spanZ <= tileZ ? 1 : Math.max(1, Math.ceil((spanZ - tileZ) / stepZ) + 1);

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
      heads.push(
        hydrateProjectorHead({
          id: `${params.namePrefix.toLowerCase()}-${idx}`,
          name: `${params.namePrefix}-${String(idx).padStart(2, '0')}`,
          specId: spec.id,
          groupId: params.groupId,
          position: {
            x: Math.round(x * 100) / 100,
            y: params.yRig,
            z: Math.round(z * 100) / 100,
          },
          mountMode: 'nadir',
          pitchDeg: -90,
          yawDeg: heading,
          throwRatio: tr,
          vShiftPct: 0,
          hShiftPct: 0,
        }),
      );
      idx++;
    }
  }
  return heads;
}

/**
 * Computes datasheet-compliant vertical shift, chassis mountOrientation ('ceiling-inverted' vs 'tabletop'),
 * and minimal pitchDeg for a wall-aimed projector so `vShiftPct` NEVER exceeds `[vShiftMinPct..vShiftMaxPct]`.
 */
export function resolveWallHeadVerticalOptics(
  spec: ProjectorSpec,
  throwDistanceM: number,
  beamHeightM: number,
  desiredEffShiftPct: number,
  explicitVShiftPct?: number,
): {
  vShiftPct: number;
  mountOrientation?: 'ceiling-inverted' | 'tabletop';
  pitchDeg: number;
} {
  const minV = spec.vShiftMinPct ?? -spec.vShiftMaxPct;
  const maxV = spec.vShiftMaxPct;
  const nativeOff = spec.nativeVOffsetPct ?? 0;
  const isAsymmetricPositive = minV >= 0 && maxV > 0;
  const isFixedOffset = minV === 0 && maxV === 0;
  const clampV = (v: number) => Math.round(Math.max(minV, Math.min(maxV, v)) * 10) / 10;

  let mountOrientation: 'ceiling-inverted' | 'tabletop' | undefined;
  let vShiftPct: number;

  if (typeof explicitVShiftPct === 'number' && Number.isFinite(explicitVShiftPct)) {
    if (explicitVShiftPct < 0 && (isFixedOffset || isAsymmetricPositive)) {
      mountOrientation = 'ceiling-inverted';
      vShiftPct = isFixedOffset ? 0 : clampV(-explicitVShiftPct - nativeOff);
    } else {
      vShiftPct = clampV(explicitVShiftPct);
    }
  } else if (desiredEffShiftPct < -1) {
    // Ceiling-mounted downward drop
    if (isFixedOffset || isAsymmetricPositive || nativeOff > 0) {
      mountOrientation = 'ceiling-inverted';
      if (isFixedOffset) {
        vShiftPct = 0;
      } else if (isAsymmetricPositive) {
        // effectiveHeadVShiftPct = -vShiftPct - nativeOff => solve for vShiftPct
        vShiftPct = clampV(-desiredEffShiftPct - nativeOff);
      } else {
        // Symmetric shift + fixed native offset
        vShiftPct = clampV(desiredEffShiftPct + nativeOff);
      }
    } else {
      vShiftPct = clampV(desiredEffShiftPct);
    }
  } else if (desiredEffShiftPct > 1) {
    // Tabletop upward projection
    if (nativeOff > 0) {
      mountOrientation = 'tabletop';
      vShiftPct = isFixedOffset ? 0 : clampV(desiredEffShiftPct - nativeOff);
    } else {
      vShiftPct = clampV(desiredEffShiftPct);
    }
  } else {
    vShiftPct = clampV(0);
  }

  // Evaluate achieved effective vertical shift from catalog rules and add minimal pitch only if mechanical shift falls short
  const achievedEffShiftPct = effectiveHeadVShiftPct({
    specId: spec.id,
    vShiftPct,
    mountOrientation,
  });
  const residualShiftPct = desiredEffShiftPct - achievedEffShiftPct;
  let pitchDeg = 0;
  if (Math.abs(residualShiftPct) > 8 && throwDistanceM > 0.25 && beamHeightM > 0.2) {
    const deltaY = (residualShiftPct / 100) * beamHeightM;
    const rawPitch = Math.atan2(deltaY, throwDistanceM) * RAD2DEG;
    const maxTilt = Math.min(30, spec.keystoneVMaxDeg ?? 25);
    pitchDeg = Math.round(Math.max(-maxTilt, Math.min(maxTilt, rawPitch)) * 10) / 10;
  }

  return { vShiftPct, mountOrientation, pitchDeg };
}

/**
 * Auto-solves a cross-room wall projector array along any arbitrary 2D wall segment
 * `(startX, startZ) -> (endX, endZ)` with 15–22% green seams and strict datasheet
 * compliance (`vShiftMinPct..vShiftMaxPct`, `nativeVOffsetPct`, `mountOrientation`).
 */
export function solveWallSpan(params: {
  wallStart: { x: number; z: number };
  wallEnd: { x: number; z: number };
  throwDistanceM: number;
  yRig: number;
  wallBottomY?: number;
  wallTopY?: number;
  normalSide?: 1 | -1; // +1 left-hand inward normal, -1 right-hand inward normal
  specId?: string;
  throwRatio?: number;
  vShiftPct?: number;
  targetOverlapPct?: number;
  groupId: string;
  namePrefix: string;
}): ProjectorHead[] {
  const spec = getProjectorSpec(params.specId ?? 'epson-eb-l630su');
  const rawTr = params.throwRatio ?? spec.throwRatioMin;
  const tr =
    spec.id === 'custom-free-lens'
      ? rawTr
      : Math.max(spec.throwRatioMin, Math.min(spec.throwRatioMax, rawTr));
  const overlap = (params.targetOverlapPct ?? 18) / 100;
  const side = params.normalSide ?? 1;

  const dx = params.wallEnd.x - params.wallStart.x;
  const dz = params.wallEnd.z - params.wallStart.z;
  const wallLen = Math.max(0.5, Math.hypot(dx, dz));
  const tx = dx / wallLen;
  const tz = dz / wallLen;

  // Inward normal pointing from wall into the room where projectors hang
  const nx = -tz * side;
  const nz = tx * side;

  // Projector forward points opposite to inward normal (from room -> wall): (-nx, 0, -nz)
  // Since forward = (-sin(yaw), 0, -cos(yaw)), yaw = atan2(nx, nz)!
  const yawDeg = Math.round(Math.atan2(nx, nz) * RAD2DEG * 10) / 10;

  const d = Math.max(1.5, params.throwDistanceM);
  const wBeam = d / tr;
  const aspect = Math.max(0.25, spec.resX / Math.max(1, spec.resY));
  const hBeam = wBeam / aspect;
  const step = wBeam * (1 - overlap);
  const count = wallLen <= wBeam ? 1 : Math.max(1, Math.ceil((wallLen - wBeam) / step) + 1);

  const desiredEffShiftPct =
    typeof params.wallBottomY === 'number' && typeof params.wallTopY === 'number'
      ? (((params.wallBottomY + params.wallTopY) * 0.5 - params.yRig) / Math.max(0.25, hBeam)) * 100
      : -50;
  const vertOptics = resolveWallHeadVerticalOptics(
    spec,
    d,
    hBeam,
    desiredEffShiftPct,
    params.vShiftPct,
  );

  const heads: ProjectorHead[] = [];
  for (let i = 0; i < count; i++) {
    const s =
      count === 1
        ? wallLen / 2
        : wBeam / 2 + (i * (wallLen - wBeam)) / Math.max(1, count - 1);
    const wx = params.wallStart.x + tx * s;
    const wz = params.wallStart.z + tz * s;
    const px = wx + nx * d;
    const pz = wz + nz * d;

    heads.push(
      hydrateProjectorHead({
        id: `${params.namePrefix.toLowerCase()}-${i + 1}`,
        name: `${params.namePrefix}-${String(i + 1).padStart(2, '0')}`,
        specId: spec.id,
        groupId: params.groupId,
        position: {
          x: Math.round(px * 100) / 100,
          y: params.yRig,
          z: Math.round(pz * 100) / 100,
        },
        mountMode: 'wall',
        mountOrientation: vertOptics.mountOrientation,
        pitchDeg: vertOptics.pitchDeg,
        yawDeg,
        throwRatio: tr,
        vShiftPct: vertOptics.vShiftPct,
        hShiftPct: 0,
      }),
    );
  }

  return heads;
}

/**
 * Circular array: N projector heads evenly spaced on a circle of the given
 * radius, all aimed (nadir) at the circle center. Rigging height `yRig`.
 */
export function solveCircularArray(params: {
  centerX: number;
  centerZ: number;
  radiusM: number;
  count: number;
  yRig: number;
  specId?: string;
  groupId: string;
  namePrefix: string;
}): ProjectorHead[] {
  const spec = getProjectorSpec(params.specId ?? 'epson-eb-pu1007b-elplu03s');
  const heads: ProjectorHead[] = [];
  const n = Math.max(1, Math.round(params.count));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = params.centerX + params.radiusM * Math.cos(a);
    const z = params.centerZ + params.radiusM * Math.sin(a);
    const yawDeg = Math.round(((Math.atan2(params.centerZ - z, params.centerX - x) * 180) / Math.PI) * 10) / 10;
    heads.push(
      hydrateProjectorHead({
        id: `${params.namePrefix.toLowerCase()}-${i + 1}`,
        name: `${params.namePrefix}-${String(i + 1).padStart(2, '0')}`,
        specId: spec.id,
        groupId: params.groupId,
        position: { x: Math.round(x * 100) / 100, y: params.yRig, z: Math.round(z * 100) / 100 },
        mountMode: 'nadir',
        pitchDeg: -90,
        yawDeg,
        throwRatio: spec.throwRatioMin,
        vShiftPct: 0,
        hShiftPct: 0,
      }),
    );
  }
  return heads;
}

/**
 * Mirror an existing set of projector heads across the X axis (Z -> -Z) or the
 * Z axis (X -> -X), producing a symmetric second array with renamed ids.
 */
export function solveMirrorArray(
  heads: ProjectorHead[],
  axis: 'x' | 'z',
  nameSuffix = 'M',
): ProjectorHead[] {
  return heads.map((h, i) =>
    hydrateProjectorHead({
      ...h,
      id: `${h.id}-${nameSuffix.toLowerCase()}`,
      name: `${h.name}-${nameSuffix}`,
      position:
        axis === 'x'
          ? { x: h.position.x, y: h.position.y, z: -h.position.z }
          : { x: -h.position.x, y: h.position.y, z: h.position.z },
      yawDeg: axis === 'x' ? h.yawDeg : 180 - h.yawDeg,
    }),
  );
}
