import { computeAtmosphereExtinction, resolveDefaultAtmosphereSettings } from './atmosphere';
import { detectSurfacesAndSlices, solveGroupSeams } from './blending';
import { getProjectorSpec, resolveProjectorSpec } from './catalog';
import { raycastVenue } from './geometry';
import { resolveWallHeadVerticalOptics } from './optics';
import { extractVenueTargetPartitions } from './partitioning';
import type {
  AtmosphereSettings,
  FeasibilityGrade,
  ProjectionTargetPartition,
  ProjectorHead,
  ProjectorSpec,
  ScreenGroup,
  VeldLuxProject,
  Venue,
} from './types';

export type OpticalFeasibilityStatus =
  | 'feasible-under-known-inputs'
  | 'conditionally-feasible'
  | 'outside-optical-limits'
  | 'insufficient-data'
  | 'requires-field-verification';

export interface PartitionProjectorPlanResult {
  partition: ProjectionTargetPartition;
  specId: string;
  specLabel: string;
  chosenThrowRatio: number;
  effectiveThrowM: number;
  throwFit: 'ok' | 'too-short' | 'too-long';
  footprintW: number;
  footprintH: number;
  imageDiagInches: number;
  withinScreenSizeRange: boolean;
  cols: number;
  rows: number;
  stackCount: number;
  projectorCount: number;
  effectiveOverlapXPct: number;
  effectiveOverlapYPct: number;
  transmissionPct: number;
  projectedLux: number;
  projectedNit: number;
  ambientNit: number;
  hazeVeilNit: number;
  contrastRatio: number;
  grade: FeasibilityGrade;
  pixelPitchMm: number;
  angularPixelArcmin: number;
  readabilityAssessment: string;
  opticalStatus: OpticalFeasibilityStatus;
  maxAmbientLuxForGoodCr: number;
  totalPowerWatts: number;
  provenance: 'estimated:simulation';
  assumptions: string[];
  recommendations: string[];
}

export interface ModelComparisonRow {
  specId: string;
  brand: string;
  model: string;
  lens: string;
  lumens: number;
  throwRange: string;
  totalProjectors: number;
  totalPowerWatts: number;
  worstContrastRatio: number;
  avgContrastRatio: number;
  overallGrade: FeasibilityGrade;
}

export interface VenueFeasibilityPlan {
  specId: string;
  specLabel: string;
  atmosphere: AtmosphereSettings;
  ambientLux: number;
  partitions: PartitionProjectorPlanResult[];
  totalProjectors: number;
  totalAreaM2: number;
  totalPowerWatts: number;
  worstContrastRatio: number;
  avgContrastRatio: number;
  overallGrade: FeasibilityGrade;
  overallSummary: string;
  modelComparisons: ModelComparisonRow[];
  provenance: 'estimated:simulation';
  assumptions: string[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function gradeFromContrastRatio(cr: number): FeasibilityGrade {
  if (cr >= 50) return 'immersive-excellent';
  if (cr >= 15) return 'analytical-good';
  if (cr >= 7) return 'basic-marginal';
  return 'unreadable-fail';
}

function gradeRank(g: FeasibilityGrade): number {
  switch (g) {
    case 'immersive-excellent':
      return 3;
    case 'analytical-good':
      return 2;
    case 'basic-marginal':
      return 1;
    default:
      return 0;
  }
}

export function evaluatePartitionProjectorPlan(
  partition: ProjectionTargetPartition,
  spec: ProjectorSpec,
  atmosphere: AtmosphereSettings,
  ambientLux: number,
  options: {
    stackCount?: number;
    brightnessFactorPct?: number;
    targetOverlapPct?: number;
    viewingDistanceM?: number;
  } = {},
): PartitionProjectorPlanResult {
  const stackCount = clamp(Math.round(options.stackCount ?? 1), 1, 4);
  const brightnessPct = clamp(options.brightnessFactorPct ?? 100, 10, 100);
  const overlapFrac = clamp((options.targetOverlapPct ?? partition.targetOverlapPct ?? 18) / 100, 0, 0.45);

  const aspect = Math.max(0.5, spec.resX / Math.max(1, spec.resY));
  const availableThrowM = Math.max(1.0, partition.availableThrowM);
  const isHorizontal = partition.orientation === 'floor' || partition.orientation === 'ceiling';
  const midTr = (spec.throwRatioMin + spec.throwRatioMax) / 2;
  const heightIdealThrow = Math.max(1.2, partition.heightM) * aspect * midTr;
  const widthIdealThrow = Math.max(1.2, partition.widthM) * midTr;
  const optWallThrow = Math.max(
    1.5,
    Math.min(heightIdealThrow * 1.15, Math.max(heightIdealThrow, Math.min(8.5, widthIdealThrow))),
  );
  const throwD = isHorizontal
    ? round2(availableThrowM)
    : round2(clamp(Math.min(availableThrowM, optWallThrow), Math.min(1.5, availableThrowM), availableThrowM));

  // Desired throw ratio to fill target width cleanly within optical spec bounds
  const idealWidthTr = throwD / Math.max(0.5, partition.widthM);
  const chosenThrowRatio = round2(
    clamp(
      Math.max(spec.throwRatioMin, Math.min(spec.throwRatioMax, idealWidthTr)),
      0.2,
      8.0,
    ),
  );

  const footprintW = throwD / chosenThrowRatio;
  const footprintH = footprintW / aspect;

  let throwFit: 'ok' | 'too-short' | 'too-long' = 'ok';
  if (throwD < partition.heightM * aspect * spec.throwRatioMin * 0.45) {
    throwFit = 'too-short';
  } else if (footprintW > partition.widthM * 1.45 && idealWidthTr > spec.throwRatioMax + 0.05) {
    throwFit = 'too-long';
  }

  const cols =
    partition.widthM <= footprintW * 1.02
      ? 1
      : Math.max(2, Math.ceil((partition.widthM - footprintW * overlapFrac) / Math.max(0.4, footprintW * (1 - overlapFrac))));
  const rows =
    partition.heightM <= footprintH * 1.02
      ? 1
      : Math.max(2, Math.ceil((partition.heightM - footprintH * overlapFrac) / Math.max(0.4, footprintH * (1 - overlapFrac))));

  const projectorCount = cols * rows * stackCount;
  const effectiveOverlapXPct =
    cols <= 1
      ? 0
      : round1(clamp(((cols * footprintW - partition.widthM) / ((cols - 1) * footprintW)) * 100, 0, 65));
  const effectiveOverlapYPct =
    rows <= 1
      ? 0
      : round1(clamp(((rows * footprintH - partition.heightM) / ((rows - 1) * footprintH)) * 100, 0, 65));

  const ext = computeAtmosphereExtinction(atmosphere.fogDensity, atmosphere.relativeHumidityPct);
  const transmission = ext.transmissionAtDistance(throwD);
  const transmissionPct = round1(transmission * 100);

  const headEffLumens = spec.lumens * (brightnessPct / 100) * stackCount;
  const singleAreaM2 = Math.max(0.25, footprintW * footprintH);
  const projectedLux = round1((headEffLumens / singleAreaM2) * transmission);

  const refl = clamp(partition.reflectance, 0.05, 0.98);
  const gain = clamp(partition.screenGain, 0.4, 3.0);
  const projectedNit = round1((projectedLux * refl * gain) / Math.PI);
  const ambientNit = round1((Math.max(0, ambientLux) * refl) / Math.PI);
  const hazeVeilNit = round1(((projectedLux * ext.veilingScatterFraction) * 0.65) / Math.PI);

  const nativeCr = Math.max(500, spec.nativeContrast ?? 10000);
  const blackNit = Math.max(0.02, ambientNit + hazeVeilNit + projectedNit / nativeCr);
  const contrastRatio = round1((projectedNit + ambientNit + hazeVeilNit) / blackNit);
  const grade = gradeFromContrastRatio(contrastRatio);

  // Max ambient lux allowing CR >= 15 (analytical AVIXA threshold)
  const targetBlackFloor = projectedNit / 14 - hazeVeilNit - projectedNit / nativeCr;
  const maxAmbientLuxForGoodCr = Math.max(0, Math.round((Math.max(0, targetBlackFloor) * Math.PI) / refl));

  const pixelPitchMm = round2((footprintW * 1000) / Math.max(1, spec.resX));
  const viewDistM = options.viewingDistanceM ?? atmosphere.viewingDistanceM ?? Math.max(2.5, throwD * 0.8);
  const imageDiagInches = Math.round(Math.hypot(footprintW, footprintH) * 39.3700787);
  const withinScreenSizeRange = spec.screenSizeDiagInchRange
    ? imageDiagInches >= spec.screenSizeDiagInchRange[0] - 1 &&
      imageDiagInches <= spec.screenSizeDiagInchRange[1] + 1
    : true;
  const angularPixelArcmin = round2(
    (pixelPitchMm / 1000 / Math.max(0.5, viewDistM)) * (180 / Math.PI) * 60,
  );
  const totalPowerWatts = projectorCount * spec.powerWatts;

  let readabilityAssessment = 'Terbaca jelas (detail visual & kontras memadai pada jarak pandang asumsi).';
  if (grade === 'unreadable-fail') {
    readabilityAssessment = 'Tidak terbaca oleh mata manusia akibat rasio kontras < 7:1 di bawah ambient saat ini.';
  } else if (grade === 'basic-marginal') {
    readabilityAssessment = 'Keterbacaan marjinal (7–14:1): hanya elemen grafis besar, teks kecil sulit terbaca.';
  } else if (angularPixelArcmin > 4.0) {
    readabilityAssessment = `Kontras memadai (${contrastRatio}:1), namun piksel ${angularPixelArcmin} arcmin (>4') akan tampak kasar dari jarak ${round1(viewDistM)} m.`;
  }

  let opticalStatus: OpticalFeasibilityStatus = 'feasible-under-known-inputs';
  if (throwFit !== 'ok' || !withinScreenSizeRange) {
    opticalStatus = 'outside-optical-limits';
  } else if (grade === 'unreadable-fail' || grade === 'basic-marginal') {
    opticalStatus = 'conditionally-feasible';
  } else if (spec.id === 'custom-free-lens') {
    opticalStatus = 'insufficient-data';
  }

  const recommendations: string[] = [];
  if (grade === 'unreadable-fail' || grade === 'basic-marginal') {
    recommendations.push(
      `Kontras rendah (${contrastRatio}:1). Turunkan cahaya sekitar ke <= ${maxAmbientLuxForGoodCr} lx, naikkan lumen / stack (${stackCount + 1}×), atau pakai permukaan ber-reflectance tinggi (Cat Putih / Screen Matte >= 0.72).`,
    );
  }
  if (!withinScreenSizeRange && spec.screenSizeDiagInchRange) {
    recommendations.push(
      `Ukuran gambar ${imageDiagInches}" di luar rentang rating ${spec.brand} ${spec.model} (${spec.screenSizeDiagInchRange[0]}–${spec.screenSizeDiagInchRange[1]}"). Sesuaikan jarak atau bagi sub-zona.`,
    );
  }
  if (ext.extinctionBeta > 0) {
    recommendations.push(
      `${ext.basis} -> transmisi ${transmissionPct}% pada ${round1(throwD)} m.`,
    );
  }
  if (atmosphere.relativeHumidityPct >= 75) {
    recommendations.push(ext.humidityCaveat);
  }
  if (throwFit === 'too-short') {
    recommendations.push(
      `Jarak tembak ${round1(throwD)} m ketat untuk throw ratio ${spec.throwRatioMin}–${spec.throwRatioMax}:1 — pertimbangkan lensa UST (0.35–0.48:1) atau pecah partisi.`,
    );
  }
  if (pixelPitchMm > Math.max(1.8, viewDistM * 0.65)) {
    recommendations.push(
      `Pixel pitch ${pixelPitchMm} mm/px (${angularPixelArcmin} arcmin) agak besar untuk jarak pandang ${round1(viewDistM)} m — pertimbangkan split grid lebih rapat atau resolusi lebih tinggi.`,
    );
  }

  return {
    partition,
    specId: spec.id,
    specLabel: `${spec.brand} ${spec.model} (${spec.lumens} lm)`,
    chosenThrowRatio,
    effectiveThrowM: throwD,
    throwFit,
    footprintW: round2(footprintW),
    footprintH: round2(footprintH),
    imageDiagInches,
    withinScreenSizeRange,
    cols,
    rows,
    stackCount,
    projectorCount,
    effectiveOverlapXPct,
    effectiveOverlapYPct,
    transmissionPct,
    projectedLux,
    projectedNit,
    ambientNit,
    hazeVeilNit,
    contrastRatio,
    grade,
    pixelPitchMm,
    angularPixelArcmin,
    readabilityAssessment,
    opticalStatus,
    maxAmbientLuxForGoodCr,
    totalPowerWatts,
    provenance: 'estimated:simulation',
    assumptions: [
      `spec=${spec.brand} ${spec.model} (${spec.lumens}lm, TR ${spec.throwRatioMin}-${spec.throwRatioMax}, src=${spec.sourceRef ?? 'catalog'})`,
      `material=${partition.materialPresetId} (refl=${refl}, gain=${gain})`,
      `ambientLux=${ambientLux} (${atmosphere.ambientLuxProvenance})`,
      `atmosphere=${ext.basis}`,
      `viewingDist=${round1(viewDistM)}m (${angularPixelArcmin} arcmin/px)`,
    ],
    recommendations,
  };
}

const DEFAULT_COMPARE_IDS = [
  'viewsonic-lsd400hd-st',
  'viewsonic-lsc600wu-st',
  'viewsonic-lsc601wu',
  'epson-eb-l630su',
  'epson-eb-pu1007b-elplu03s',
  'epson-eb-pu2010b-elplu04',
  'barco-udx-w26-lens-045',
];

/**
 * Evaluates full projector count + optical/environmental feasibility across all active target
 * partitions in a VeldLuxProject and compares alternative projector/lens models side by side.
 */
export function planVenueProjectorsAndFeasibility(
  project: VeldLuxProject,
  options: {
    specId?: string;
    partitions?: ProjectionTargetPartition[];
    atmosphere?: AtmosphereSettings;
    ambientLux?: number;
    stackCount?: number;
    brightnessFactorPct?: number;
    targetOverlapPct?: number;
    compareSpecIds?: string[];
  } = {},
): VenueFeasibilityPlan {
  const spec = getProjectorSpec(options.specId ?? 'epson-eb-l630su');
  const ambientLux = options.ambientLux ?? project.ambientLux ?? 2;
  const atmosphere = resolveDefaultAtmosphereSettings(
    ambientLux,
    project.fogDensity ?? 0,
    options.atmosphere ?? project.atmosphere,
  );
  const allPartitions =
    options.partitions ??
    project.targetPartitions ??
    extractVenueTargetPartitions(project.venue, { targetOverlapPct: options.targetOverlapPct });
  const activePartitions = allPartitions.filter((p) => p.enabled);

  const results = activePartitions.map((part) =>
    evaluatePartitionProjectorPlan(part, spec, atmosphere, ambientLux, {
      stackCount: options.stackCount,
      brightnessFactorPct: options.brightnessFactorPct,
      targetOverlapPct: options.targetOverlapPct,
      viewingDistanceM: atmosphere.viewingDistanceM,
    }),
  );

  const totalProjectors = results.reduce((s, r) => s + r.projectorCount, 0);
  const totalAreaM2 = round2(results.reduce((s, r) => s + r.partition.areaM2, 0));
  const totalPowerWatts = results.reduce((s, r) => s + r.totalPowerWatts, 0);
  const worstContrastRatio =
    results.length > 0 ? round1(Math.min(...results.map((r) => r.contrastRatio))) : 0;
  const avgContrastRatio =
    results.length > 0
      ? round1(results.reduce((s, r) => s + r.contrastRatio, 0) / results.length)
      : 0;
  const overallGrade: FeasibilityGrade =
    results.length > 0
      ? results.reduce<FeasibilityGrade>(
          (worst, r) => (gradeRank(r.grade) < gradeRank(worst) ? r.grade : worst),
          'immersive-excellent',
        )
      : 'unreadable-fail';

  const compareIds = Array.from(
    new Set([spec.id, ...(options.compareSpecIds ?? DEFAULT_COMPARE_IDS)]),
  ).filter((id) => resolveProjectorSpec(id).resolved);

  const modelComparisons: ModelComparisonRow[] = compareIds.map((id) => {
    const cmpSpec = getProjectorSpec(id);
    const cmpRes = activePartitions.map((part) =>
      evaluatePartitionProjectorPlan(part, cmpSpec, atmosphere, ambientLux, {
        stackCount: options.stackCount,
        brightnessFactorPct: options.brightnessFactorPct,
        targetOverlapPct: options.targetOverlapPct,
        viewingDistanceM: atmosphere.viewingDistanceM,
      }),
    );
    const cmpWorst = cmpRes.length > 0 ? round1(Math.min(...cmpRes.map((r) => r.contrastRatio))) : 0;
    const cmpAvg =
      cmpRes.length > 0 ? round1(cmpRes.reduce((s, r) => s + r.contrastRatio, 0) / cmpRes.length) : 0;
    const cmpGrade =
      cmpRes.length > 0
        ? cmpRes.reduce<FeasibilityGrade>(
            (w, r) => (gradeRank(r.grade) < gradeRank(w) ? r.grade : w),
            'immersive-excellent',
          )
        : 'unreadable-fail';
    return {
      specId: cmpSpec.id,
      brand: cmpSpec.brand,
      model: cmpSpec.model,
      lens: cmpSpec.lens,
      lumens: cmpSpec.lumens,
      throwRange: `${cmpSpec.throwRatioMin.toFixed(2)}–${cmpSpec.throwRatioMax.toFixed(2)}:1`,
      totalProjectors: cmpRes.reduce((s, r) => s + r.projectorCount, 0),
      totalPowerWatts: cmpRes.reduce((s, r) => s + r.totalPowerWatts, 0),
      worstContrastRatio: cmpWorst,
      avgContrastRatio: cmpAvg,
      overallGrade: cmpGrade,
    };
  });

  const overallSummary = `${totalProjectors} proyektor (${spec.brand} ${spec.model}) untuk ${results.length} partisi (${totalAreaM2} m²), worst CR ${worstContrastRatio}:1 (${overallGrade}), beban daya ${(totalPowerWatts / 1000).toFixed(2)} kW [estimated:simulation]`;

  return {
    specId: spec.id,
    specLabel: `${spec.brand} ${spec.model}`,
    atmosphere,
    ambientLux,
    partitions: results,
    totalProjectors,
    totalAreaM2,
    totalPowerWatts,
    worstContrastRatio,
    avgContrastRatio,
    overallGrade,
    overallSummary,
    modelComparisons,
    provenance: 'estimated:simulation',
    assumptions: [
      `ambientLux=${ambientLux} (${atmosphere.ambientScenario}, ${atmosphere.ambientLuxProvenance})`,
      `humidity=${atmosphere.relativeHumidityPct}%, fogDensity=${atmosphere.fogDensity}`,
      `model=${spec.brand} ${spec.model} (${spec.lumens} lm)`,
    ],
  };
}

/**
 * Converts a calculated VenueFeasibilityPlan into physically-positioned 1:1 meter
 * ProjectorHead[] (and optional ScreenGroups when createGroupsPerPartition is true).
 */
export function materializePartitionPlanToHeads(
  venue: Venue,
  plan: VenueFeasibilityPlan,
  options: { createGroupsPerPartition?: boolean } = {},
): { heads: ProjectorHead[]; groups: ScreenGroup[] } {
  const spec = getProjectorSpec(plan.specId);
  const heads: ProjectorHead[] = [];
  const groups: ScreenGroup[] = [];
  const vBounds = venue.bounds;
  const clampInside = (val: number, min: number, max: number, pad = 0.25) =>
    max - min > pad * 2 ? clamp(val, min + pad, max - pad) : (min + max) / 2;

  const snapMountY = (targetY: number): number => {
    if (venue.trusses.length === 0) return clampInside(targetY, vBounds.min.y + 1.8, vBounds.max.y - 0.15, 0.05);
    let bestY = targetY;
    let bestDist = Infinity;
    for (const t of venue.trusses) {
      const d = Math.abs(t.yRig - targetY);
      if (d < bestDist) {
        bestDist = d;
        bestY = t.yRig;
      }
    }
    return bestDist <= 1.2 ? bestY : clampInside(targetY, vBounds.min.y + 1.8, vBounds.max.y - 0.15, 0.05);
  };

  let seq = 1;
  for (const res of plan.partitions) {
    const p = res.partition;
    const b = p.bounds;
    const useGroup = Boolean(options.createGroupsPerPartition && res.cols * res.rows > 1);
    const groupId = useGroup ? `grp-plan-${p.id}` : '';
    const oriForGroup: ScreenGroup['orientation'] = p.orientation;

    if (useGroup) {
      groups.push({
        id: groupId,
        name: p.name,
        orientation: oriForGroup,
        canvasShape: p.shape ?? 'planar',
        color: '#22d3ee',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
      });
    }

    const totalCols = Math.max(1, res.cols);
    const totalRows = Math.max(1, res.rows);
    for (let r = 0; r < totalRows; r++) {
      for (let c = 0; c < totalCols; c++) {
        const uFrac = totalCols === 1 ? 0.5 : (0.5 + c) / totalCols;
        const vFrac = totalRows === 1 ? 0.5 : (0.5 + r) / totalRows;

        let posX = (b.min.x + b.max.x) / 2;
        let posY = snapMountY(p.mountY);
        let posZ = (b.min.z + b.max.z) / 2;
        let mountMode: ProjectorHead['mountMode'] = 'wall';
        let mountOrientation: ProjectorHead['mountOrientation'];
        let pitchDeg = 0;
        let yawDeg = 0;
        let vShiftPct = 0;

        if (p.orientation === 'floor') {
          mountMode = 'nadir';
          pitchDeg = -90;
          yawDeg = 0;
          posX = clampInside(b.min.x + (b.max.x - b.min.x) * uFrac, vBounds.min.x, vBounds.max.x);
          posZ = clampInside(b.min.z + (b.max.z - b.min.z) * vFrac, vBounds.min.z, vBounds.max.z);
          posY = snapMountY(b.max.y + p.availableThrowM);
        } else if (p.orientation === 'ceiling') {
          mountMode = 'wall';
          pitchDeg = 90;
          yawDeg = 0;
          posX = clampInside(b.min.x + (b.max.x - b.min.x) * uFrac, vBounds.min.x, vBounds.max.x);
          posZ = clampInside(b.min.z + (b.max.z - b.min.z) * vFrac, vBounds.min.z, vBounds.max.z);
          posY = clampInside(b.min.y - p.availableThrowM, vBounds.min.y + 1.0, vBounds.max.y - 0.5);
        } else {
          // Wall or Pillar: respect partition.normal directly (never forcibly flip toward global venue center)
          const midX = p.origin?.x ?? (b.min.x + b.max.x) / 2;
          const midZ = p.origin?.z ?? (b.min.z + b.max.z) / 2;
          const targetCenterY = b.min.y + (b.max.y - b.min.y) * vFrac;
          const vCenterX = (vBounds.min.x + vBounds.max.x) / 2;
          const vCenterZ = (vBounds.min.z + vBounds.max.z) / 2;

          let inX = p.normal.x;
          let inZ = p.normal.z;
          const nLen = Math.hypot(inX, inZ);
          if (nLen < 1e-4) {
            inX = vCenterX - midX;
            inZ = vCenterZ - midZ;
            const rLen = Math.hypot(inX, inZ) || 1;
            inX /= rLen;
            inZ /= rLen;
          } else {
            inX /= nLen;
            inZ /= nLen;
          }

          // Wall tangent in XZ plane for angled, L-shaped, or diagonal walls
          const tanX = p.tangentU ? p.tangentU.x : -inZ;
          const tanZ = p.tangentU ? p.tangentU.z : inX;
          const tLen = Math.hypot(tanX, tanZ) || 1;
          const uDirX = tanX / tLen;
          const uDirZ = tanZ / tLen;
          const bSpanX = b.max.x - b.min.x;
          const bSpanZ = b.max.z - b.min.z;
          const bThickAlongNorm =
            p.orientation === 'pillar'
              ? Math.max(bSpanX, bSpanZ) * 0.5
              : (Math.abs(inX) * bSpanX + Math.abs(inZ) * bSpanZ) * 0.5;
          const surfOffsetX = midX + inX * Math.min(0.25, bThickAlongNorm) + uDirX * (uFrac - 0.5) * Math.max(0.8, p.widthM * 0.85);
          const surfOffsetZ = midZ + inZ * Math.min(0.25, bThickAlongNorm) + uDirZ * (uFrac - 0.5) * Math.max(0.8, p.widthM * 0.85);
          const tx = surfOffsetX;
          const tz = surfOffsetZ;

          const margin = 0.35;
          const innerMinX = vBounds.min.x + margin;
          const innerMaxX = Math.max(innerMinX + 0.2, vBounds.max.x - margin);
          const innerMinZ = vBounds.min.z + margin;
          const innerMaxZ = Math.max(innerMinZ + 0.2, vBounds.max.z - margin);

          let throwD = res.effectiveThrowM ?? p.availableThrowM;
          posX = clampInside(tx + inX * throwD, innerMinX, innerMaxX);
          posZ = clampInside(tz + inZ * throwD, innerMinZ, innerMaxZ);

          // Check BVH line-of-sight from head -> target; if blocked by column/wall, step inward to clear it
          const checkDirLen = Math.hypot(tx - posX, tz - posZ);
          if (checkDirLen > 0.4) {
            const ray = raycastVenue(
              { x: posX, y: posY, z: posZ },
              { x: (tx - posX) / checkDirLen, y: 0, z: (tz - posZ) / checkDirLen },
              venue,
              ['receiver', 'occluder'],
            );
            if (ray.hit && ray.layerId !== p.layerId && ray.distanceM < checkDirLen - 0.45 && throwD > 1.8) {
              const obstacleDistFromWall = Math.max(0, checkDirLen - ray.distanceM);
              throwD = Math.max(1.4, Math.min(throwD, obstacleDistFromWall - 0.6));
              posX = clampInside(tx + inX * throwD, innerMinX, innerMaxX);
              posZ = clampInside(tz + inZ * throwD, innerMinZ, innerMaxZ);
            }
          }

          const lookX = tx - posX;
          const lookZ = tz - posZ;
          yawDeg =
            Math.hypot(lookX, lookZ) > 0.05
              ? round1((Math.atan2(-lookX, -lookZ) * 180) / Math.PI)
              : round1((Math.atan2(-inX, -inZ) * 180) / Math.PI);
          const deltaY = targetCenterY - posY;
          const requiredShiftPct = (deltaY / Math.max(0.25, res.footprintH)) * 100;
          const vertOptics = resolveWallHeadVerticalOptics(
            spec,
            Math.max(1.0, Math.hypot(lookX, lookZ) || throwD),
            res.footprintH,
            requiredShiftPct,
          );
          vShiftPct = vertOptics.vShiftPct;
          mountOrientation = vertOptics.mountOrientation;
          pitchDeg = vertOptics.pitchDeg;
        }

        heads.push({
          id: `pj-plan-${seq}`,
          name: `PJ-${String(seq).padStart(2, '0')} (${p.orientation})`,
          specId: spec.id,
          groupId,
          power: true,
          beamPreview: true,
          position: { x: round2(posX), y: round2(posY), z: round2(posZ) },
          mountMode,
          mountOrientation,
          pitchDeg,
          yawDeg,
          rollDeg: 0,
          throwRatio: res.chosenThrowRatio,
          vShiftPct,
          hShiftPct: 0,
          lumens: spec.lumens,
          brightnessFactorPct: 100,
          stackCount: res.stackCount,
          resX: spec.resX,
          resY: spec.resY,
          patternOverlay: 'none',
          mediaMode: 'calibration-1to1',
          fitMode: 'stretch',
          targetSurface: p.name,
          masks: [],
        });
        seq++;
      }
    }
  }

  if (groups.length > 0) {
    const detected = detectSurfacesAndSlices(groups, heads, venue);
    for (const g of detected.groups) solveGroupSeams(g, detected.projectors, venue);
    return { heads: detected.projectors, groups: detected.groups };
  }

  return { heads, groups: [] };
}
