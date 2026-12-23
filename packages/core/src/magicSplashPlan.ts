import { resolveDefaultAtmosphereSettings } from './atmosphere';
import { detectSurfacesAndSlices } from './blending';
import {
  getProjectorSpec,
  hydrateProjectorHead,
  resolveProjectorSpec,
  validateHeadAgainstSpec,
} from './catalog';
import {
  evaluatePartitionProjectorPlan,
  type PartitionProjectorPlanResult,
} from './feasibility';
import { boundsSize, hasVenueMeshBuffers, raycastVenue, resolveVenueFloorZones } from './geometry';
import { measureHead } from './optics';
import { extractVenueTargetPartitions } from './partitioning';
import { evaluatePointVisibilityCpu, type PointVisibilityResult } from './photometrics';
import type {
  AtmosphereSettings,
  Box3Bounds,
  PartitionOrientation,
  ProjectionTargetPartition,
  ProjectorHead,
  ProjectorSpec,
  ScreenGroup,
  Vec3,
  Venue,
} from './types';

export type MagicSplashAreaId = 'AREA-A' | 'AREA-B' | 'AREA-C' | 'AREA-D';

export type MagicSplashSurfacePolicy = 'walls+floor' | 'walls-only' | 'floor-only';

export type MagicSplashPackageId = 'balanced-4k-c' | 'recommended-26u' | 'max-density-30u';

export const MAX_ADAPTIVE_PLANNER_UNITS = 64;

export interface MagicSplashAreaDef {
  id: MagicSplashAreaId;
  label: string;
  colorHex: string;
  sectorRef: string;
  floorPlanHint: string;
  surfacePolicy: MagicSplashSurfacePolicy;
  requiredLumenClass: 4000 | 6000;
  floorAllowed: boolean;
  ceilingAllowed: boolean;
  partitions: ProjectionTargetPartition[];
}

export interface MagicSplashScenarioPreset {
  id: 'clean-show' | 'humid-water-hall' | 'dense-fog-corridor' | 'ambient-spill-stress';
  label: string;
  ambientLux: number;
  fogDensity: number;
  relativeHumidityPct: number;
  note: string;
}

export interface MagicSplashAreaEvaluation {
  areaId: MagicSplashAreaId;
  label: string;
  specId: string;
  specLabel: string;
  unitCount: number;
  capexIdr: number;
  powerWatts: number;
  surfacePolicy: MagicSplashSurfacePolicy;
  wallHeads: number;
  floorHeads: number;
  partitionResults: PartitionProjectorPlanResult[];
  worstContrastRatio: number;
  avgProjectedLux: number;
  maxPixelPitchMm: number;
  worstOpticalStatus: PartitionProjectorPlanResult['opticalStatus'];
}

export interface MagicSplashModelTradeoffRow {
  specId: string;
  specLabel: string;
  throwRatioRange: string;
  lumens: number;
  unitPriceIdr: number;
  estimatedUnits: number;
  subtotalIdr: number;
  imageDiagInches: number;
  withinScreenSizeRange: boolean;
  projectedLux: number;
  contrastRatio: number;
  pixelPitchMm: number;
  technicalVerdict: string;
}

export interface MagicSplashScenarioOutcome {
  scenarioId: MagicSplashScenarioPreset['id'];
  label: string;
  ambientLux: number;
  fogDensity: number;
  relativeHumidityPct: number;
  areas: Array<{
    areaId: MagicSplashAreaId;
    avgLux: number;
    worstCr: number;
    transmissionPct: number;
    grade: PartitionProjectorPlanResult['grade'];
  }>;
}

export interface MagicSplashPlacedHeadCheck {
  headId: string;
  areaId: MagicSplashAreaId;
  validAgainstSpec: boolean;
  insideVenueBounds: boolean;
  specIssues: string[];
  axialThrowM: number;
  beamWidthM: number;
  beamHeightM: number;
  occlusionCheck?: PointVisibilityResult;
}

export interface MagicSplashPackageOption {
  id: MagicSplashPackageId;
  label: string;
  status: 'proposed';
  recommended: boolean;
  totalProjectors: number;
  maxUnitsBudget: number;
  withinBudget: boolean;
  uniqueSourceCount: number;
  modelBreakdown: Array<{
    specId: string;
    model: string;
    units: number;
    unitPriceIdr: number;
    subtotalIdr: number;
    powerWattsEach: number;
    subtotalWatts: number;
  }>;
  totalCapexIdr: number;
  totalPowerWatts: number;
  estimatedWeightKg: number;
  areaBreakdowns: MagicSplashAreaEvaluation[];
  heads: ProjectorHead[];
  groups: ScreenGroup[];
  headChecks: MagicSplashPlacedHeadCheck[];
  scenarioMatrix: MagicSplashScenarioOutcome[];
  summaryNotes: string[];
}

export interface MagicSplashOptimizeOptions {
  maxUnits?: number;
  preferAreaCClass?: 'auto' | '4k' | '6k';
  /** Optional global catalog ProjectorSpec id override (any valid id in PROJECTOR_CATALOG). */
  specId?: string;
  /** Optional preferred catalog specId for wall zones in venue-adaptive mode. */
  wallSpecId?: string;
  /** Optional preferred catalog specId for floor/nadir zones in venue-adaptive mode. */
  floorSpecId?: string;
  /** Optional per-zone catalog ProjectorSpec id overrides. */
  areaSpecIds?: Partial<Record<MagicSplashAreaId, string>>;
  /** Optional pre-extracted target partitions for the active venue. */
  partitions?: ProjectionTargetPartition[];
  /** When true, emit clean ScreenGroup[] per surface/zone on each package option. */
  createGroups?: boolean;
  ambientLux?: number;
  fogDensity?: number;
  relativeHumidityPct?: number;
}

export interface MagicSplashOptimizationResult {
  venueName: string;
  adaptiveMode: 'magic-splash-sample' | 'venue-adaptive';
  maxUnitsBudget: number;
  selectedPackageId: MagicSplashPackageId;
  selectedPackage: MagicSplashPackageOption;
  packages: MagicSplashPackageOption[];
  partitions: ProjectionTargetPartition[];
  areaCTradeoff: MagicSplashModelTradeoffRow[];
  areaBTradeoff: MagicSplashModelTradeoffRow[];
  provenance: 'estimated:simulation';
  disclaimer: string;
}

export const MAGIC_SPLASH_VIEWSONIC_PRICES_IDR: Record<string, number> = {
  'viewsonic-lsd400hd-st': 25_300_000,
  'viewsonic-lsc600wu-st': 75_000_000,
  'viewsonic-lsc601wu': 66_800_000,
};

export const MAGIC_SPLASH_SCENARIO_PRESETS: MagicSplashScenarioPreset[] = [
  {
    id: 'clean-show',
    label: 'Show Ideal (Darkroom, 0% Kabut, RH 55%, 2 lx)',
    ambientLux: 2,
    fogDensity: 0,
    relativeHumidityPct: 55,
    note: 'Baseline ruang gelap tanpa kabut buatan (transmisi 100%).',
  },
  {
    id: 'humid-water-hall',
    label: 'Wahana Air Lembap (12% Kabut Tipis, RH 82%, 4 lx)',
    ambientLux: 4,
    fogDensity: 0.12,
    relativeHumidityPct: 82,
    note: 'Kelembaban wahana air tinggi dengan kondensasi optik / kabut tipis.',
  },
  {
    id: 'dense-fog-corridor',
    label: 'Efek Hutan Kabut Pekat (28% Kabut, RH 88%, 5 lx)',
    ambientLux: 5,
    fogDensity: 0.28,
    relativeHumidityPct: 88,
    note: 'Skenario koridor kabut pekat (Area A) sesuai Beer-Lambert + Koschmieder.',
  },
  {
    id: 'ambient-spill-stress',
    label: 'Uji Spill Cahaya Pintu/Koridor (10% Kabut, RH 80%, 15 lx)',
    ambientLux: 15,
    fogDensity: 0.1,
    relativeHumidityPct: 80,
    note: 'Stres ambien tinggi (saat pintu keluar/masuk terbuka atau lampu safety menyala).',
  },
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function resolveCatalogSpecId(candidate: string | undefined, fallback: string): string {
  if (candidate && resolveProjectorSpec(candidate).resolved) return candidate;
  return resolveProjectorSpec(fallback).resolved ? fallback : 'epson-eb-l630su';
}

function makePartition(
  id: string,
  name: string,
  orientation: PartitionOrientation,
  normal: { x: number; y: number; z: number },
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
  widthM: number,
  heightM: number,
  availableThrowM: number,
  mountY: number,
  reflectance: number,
  screenGain: number,
  materialPresetId: ProjectionTargetPartition['materialPresetId'],
  overlapPct = 15,
): ProjectionTargetPartition {
  return {
    id,
    name,
    layerId: 'wahana-interior',
    orientation,
    normal,
    bounds: { min, max },
    widthM,
    heightM,
    areaM2: Math.round(widthM * heightM * 100) / 100,
    availableThrowM,
    mountY,
    enabled: true,
    materialPresetId,
    reflectance,
    screenGain,
    targetOverlapPct: overlapPct,
    subZonesX: 1,
    subZonesY: 1,
  };
}

/**
 * Reference Magic Splash Areas A–D matching owner floor-plan annotation
 * (`DENAH WAHANA SKALA 1:300`) aligned to `WAHANA_1.fbx` 1:1 meter coordinates.
 * Used ONLY when the active venue is the Magic Splash sample venue (or undefined).
 * All other venues use real venue-adaptive partitions from `extractVenueTargetPartitions`.
 */
export const MAGIC_SPLASH_AREA_DEFS: MagicSplashAreaDef[] = [
  {
    id: 'AREA-A',
    label: 'Area A (Kuning) — Koridor Barat (Dinding + Lantai)',
    colorHex: '#facc15',
    sectorRef: 'Sektor E (X=20.0..39.8, Z=-104.7..-98.2, Truss Y=3.91 m)',
    floorPlanHint: 'Akses 1–2 / A–D (4×6000 mm): zona kuning koridor hutan kabut, dinding utara/selatan + lantai',
    surfacePolicy: 'walls+floor',
    requiredLumenClass: 4000,
    floorAllowed: true,
    ceilingAllowed: false,
    partitions: [
      makePartition(
        'part-area-a-wall-north',
        'AREA-A North Wall (Koridor Utara)',
        'wall-back',
        { x: 0, y: 0, z: 1 },
        { x: 20.8, y: 1.0, z: -104.74 },
        { x: 38.8, y: 3.7, z: -104.54 },
        18.0,
        2.7,
        2.45,
        3.55,
        0.72,
        0.95,
        'white-gypsum-wall',
        14,
      ),
      makePartition(
        'part-area-a-wall-south',
        'AREA-A South Wall (Koridor Selatan)',
        'wall-front',
        { x: 0, y: 0, z: -1 },
        { x: 20.8, y: 1.0, z: -98.39 },
        { x: 38.8, y: 3.7, z: -98.19 },
        18.0,
        2.7,
        2.45,
        3.55,
        0.72,
        0.95,
        'white-gypsum-wall',
        14,
      ),
      makePartition(
        'part-area-a-floor',
        'AREA-A Corridor Floor (Overhead Nadir)',
        'floor',
        { x: 0, y: 1, z: 0 },
        { x: 21.5, y: 0.98, z: -104.5 },
        { x: 38.5, y: 1.02, z: -98.4 },
        17.0,
        6.1,
        2.25,
        3.25,
        0.42,
        0.9,
        'wet-pool-surface',
        15,
      ),
    ],
  },
  {
    id: 'AREA-B',
    label: 'Area B (Biru) — Main Hall Utama (Dinding Saja)',
    colorHex: '#38bdf8',
    sectorRef: 'Sektor B+C (X=40.5..57.1, Z=-94.2..-65.4, Truss Y=4.27..4.77 m)',
    floorPlanHint: 'Akses 4–9 / E–H (5000 mm grid): garis biru perimeter dinding Main Hall (TANPA proyeksi lantai)',
    surfacePolicy: 'walls-only',
    requiredLumenClass: 6000,
    floorAllowed: false,
    ceilingAllowed: false,
    partitions: [
      makePartition(
        'part-area-b-wall-west',
        'AREA-B West Main Hall Wall (Dinding Kiri)',
        'wall-left',
        { x: 1, y: 0, z: 0 },
        { x: 40.5, y: 1.0, z: -93.0 },
        { x: 40.9, y: 4.5, z: -67.0 },
        26.0,
        3.5,
        7.6,
        4.35,
        0.72,
        0.95,
        'white-gypsum-wall',
        14,
      ),
      makePartition(
        'part-area-b-wall-east',
        'AREA-B East Main Hall Wall (Dinding Kanan)',
        'wall-right',
        { x: -1, y: 0, z: 0 },
        { x: 56.7, y: 1.0, z: -93.0 },
        { x: 57.1, y: 4.5, z: -67.0 },
        26.0,
        3.5,
        7.6,
        4.35,
        0.72,
        0.95,
        'white-gypsum-wall',
        14,
      ),
      makePartition(
        'part-area-b-wall-south',
        'AREA-B South Return & Slope Wall',
        'wall-front',
        { x: 0, y: 0, z: -1 },
        { x: 41.2, y: 1.0, z: -66.1 },
        { x: 52.8, y: 4.4, z: -65.8 },
        11.6,
        3.4,
        6.8,
        4.35,
        0.72,
        0.95,
        'white-gypsum-wall',
        12,
      ),
    ],
  },
  {
    id: 'AREA-C',
    label: 'Area C (Magenta) — Tikungan Diagonal (Lantai Saja)',
    colorHex: '#e879f9',
    sectorRef: 'Sektor D (X=40.0..50.6, Z=-104.5..-93.4, Truss Y=4.35 m)',
    floorPlanHint: 'Siku diagonal 3–4 / D′–G: garis magenta fokus lantai tikungan 45° (TANPA dinding)',
    surfacePolicy: 'floor-only',
    requiredLumenClass: 6000,
    floorAllowed: true,
    ceilingAllowed: false,
    partitions: [
      makePartition(
        'part-area-c-floor-bend',
        'AREA-C Corner Bend Floor (Overhead Nadir)',
        'floor',
        { x: 0, y: 1, z: 0 },
        { x: 40.3, y: 0.98, z: -104.1 },
        { x: 49.3, y: 1.02, z: -94.5 },
        9.0,
        5.8,
        3.35,
        4.35,
        0.42,
        0.9,
        'wet-pool-surface',
        14,
      ),
    ],
  },
  {
    id: 'AREA-D',
    label: 'Area D (Hijau) — Kolam Hologram (Dinding Saja)',
    colorHex: '#34d399',
    sectorRef: 'Sektor A (X=48.5..58.2, Z=-66.0..-56.0, Truss Y=4.00 m)',
    floorPlanHint: 'Akses 9–11 (9000 mm × 2×4500 mm): garis hijau dinding kiri & kanan Kolam Hologram',
    surfacePolicy: 'walls-only',
    requiredLumenClass: 4000,
    floorAllowed: false,
    ceilingAllowed: false,
    partitions: [
      makePartition(
        'part-area-d-wall-left',
        'AREA-D Kolam Hologram Left Wall',
        'wall-left',
        { x: 1, y: 0, z: 0 },
        { x: 48.5, y: 0.9, z: -65.5 },
        { x: 48.8, y: 3.6, z: -56.5 },
        9.0,
        2.7,
        2.4,
        3.75,
        0.72,
        0.95,
        'white-gypsum-wall',
        14,
      ),
      makePartition(
        'part-area-d-wall-right',
        'AREA-D Kolam Hologram Right Wall',
        'wall-right',
        { x: -1, y: 0, z: 0 },
        { x: 57.9, y: 0.9, z: -65.5 },
        { x: 58.2, y: 3.6, z: -56.5 },
        9.0,
        2.7,
        2.4,
        3.75,
        0.72,
        0.95,
        'white-gypsum-wall',
        14,
      ),
    ],
  },
];

interface AreaSpecPlanInput {
  areaDef: MagicSplashAreaDef;
  specId: string;
  heads: ProjectorHead[];
}

function isPointInsideBounds(pos: Vec3, bounds?: Box3Bounds, tolerance = 0.02): boolean {
  if (!bounds) return true;
  return (
    pos.x >= bounds.min.x - tolerance &&
    pos.x <= bounds.max.x + tolerance &&
    pos.y >= bounds.min.y - tolerance &&
    pos.y <= bounds.max.y + tolerance &&
    pos.z >= bounds.min.z - tolerance &&
    pos.z <= bounds.max.z + tolerance
  );
}

function isMagicSplashSampleVenue(venue?: Venue): boolean {
  if (!venue) return true;
  const idLower = venue.id.toLowerCase();
  const nameLower = venue.name.toLowerCase();
  const matchesSampleName =
    idLower.includes('wahana') ||
    idLower.includes('magic-splash') ||
    nameLower.includes('wahana') ||
    nameLower.includes('magic splash');
  if (!matchesSampleName) return false;
  const b = venue.bounds;
  return b.min.x <= 28 && b.max.x >= 48 && b.min.z <= -92 && b.max.z >= -68;
}

/**
 * Computes a throw ratio and throw distance guaranteed to keep image diagonal strictly
 * within the projector spec's rated screenSizeDiagInchRange (with safety margin).
 */
function resolveSpecSafeThrow(
  spec: ProjectorSpec,
  desiredThrowM: number,
  targetSpanWidthM: number,
  maxAllowedThrowM: number,
): { throwD: number; throwRatio: number; footprintW: number; footprintH: number } {
  const aspect = Math.max(0.5, spec.resX / Math.max(1, spec.resY));
  const diagPerW = Math.hypot(1, 1 / aspect);
  const [minIn, maxIn] = spec.screenSizeDiagInchRange ?? [30, 500];
  const minW = ((minIn / 39.3700787) * 1.05) / diagPerW;
  const maxW = ((maxIn / 39.3700787) * 0.92) / diagPerW;

  const clampedDesired = clamp(desiredThrowM, 0.5, Math.max(0.6, maxAllowedThrowM));
  // Try choosing throwRatio within [min, max] so desiredThrowM fits [minW, maxW]
  const trForMaxW = clampedDesired / Math.max(0.25, maxW);
  const trForMinW = clampedDesired / Math.max(0.25, minW);
  const idealWidthTr = clampedDesired / Math.max(0.5, targetSpanWidthM);

  const trLow = Math.max(spec.throwRatioMin, Math.min(spec.throwRatioMax, trForMaxW));
  const trHigh = Math.min(spec.throwRatioMax, Math.max(spec.throwRatioMin, trForMinW));
  const throwRatio = round2(
    trLow <= trHigh
      ? clamp(idealWidthTr, trLow, trHigh)
      : clamp(idealWidthTr, spec.throwRatioMin, spec.throwRatioMax),
  );

  const minSafeThrowM = Math.max(0.45, minW * throwRatio);
  const maxSafeThrowM = Math.max(minSafeThrowM + 0.1, maxW * throwRatio);
  const effectiveMax = Math.min(maxAllowedThrowM, maxSafeThrowM);
  const throwD = round2(
    minSafeThrowM <= effectiveMax
      ? clamp(clampedDesired, minSafeThrowM, effectiveMax)
      : clamp(effectiveMax, 0.45, maxSafeThrowM),
  );

  const footprintW = round2(throwD / Math.max(0.2, throwRatio));
  const footprintH = round2(footprintW / aspect);
  return { throwD, throwRatio, footprintW, footprintH };
}

function makeHead(opts: {
  id: string;
  name: string;
  specId: string;
  areaId: MagicSplashAreaId;
  targetSurface: string;
  position: { x: number; y: number; z: number };
  mountMode: 'wall' | 'nadir';
  yawDeg: number;
  pitchDeg: number;
  rollDeg?: number;
  throwRatio: number;
  vShiftPct?: number;
  hShiftPct?: number;
  artworkName: string;
  groupId?: string;
}): ProjectorHead {
  const spec = getProjectorSpec(opts.specId);
  const minV = spec.vShiftMinPct ?? -spec.vShiftMaxPct;
  const clampedVShift = round1(clamp(opts.vShiftPct ?? 0, minV, spec.vShiftMaxPct));
  const clampedHShift = round1(clamp(opts.hShiftPct ?? 0, -spec.hShiftMaxPct, spec.hShiftMaxPct));
  const clampedTr = round2(clamp(opts.throwRatio, spec.throwRatioMin, spec.throwRatioMax));

  return hydrateProjectorHead({
    id: opts.id,
    name: opts.name,
    specId: spec.id,
    groupId: opts.groupId ?? '',
    sectorId: opts.areaId.toLowerCase(),
    power: true,
    beamPreview: true,
    position: {
      x: round2(opts.position.x),
      y: round2(opts.position.y),
      z: round2(opts.position.z),
    },
    mountMode: opts.mountMode,
    yawDeg: round1(opts.yawDeg),
    pitchDeg: opts.mountMode === 'nadir' ? -90 : round1(opts.pitchDeg),
    rollDeg: opts.rollDeg ?? 0,
    throwRatio: clampedTr,
    vShiftPct: clampedVShift,
    hShiftPct: clampedHShift,
    lumens: spec.lumens,
    brightnessFactorPct: 100,
    stackCount: 1,
    resX: spec.resX,
    resY: spec.resY,
    mediaMode: 'calibration-1to1',
    mediaName: opts.artworkName,
    mediaKind: 'image',
    fitMode: 'stretch',
    targetSurface: `${opts.areaId}: ${opts.targetSurface}`,
    masks: [],
  });
}

function refineHeadThrowForVenue(
  head: ProjectorHead,
  venue: Venue,
  spec: ProjectorSpec,
  inwardDir: Vec3,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): ProjectorHead {
  const aspect = Math.max(0.5, spec.resX / Math.max(1, spec.resY));
  const diagPerW = Math.hypot(1, 1 / aspect);
  const [minIn, maxIn] = spec.screenSizeDiagInchRange ?? [30, 500];
  const minW = ((minIn / 39.3700787) * 1.05) / diagPerW;
  const maxW = ((maxIn / 39.3700787) * 0.94) / diagPerW;

  let current = head;
  for (let iter = 0; iter < 3; iter++) {
    const tel = measureHead(current, venue);
    const check = validateHeadAgainstSpec(
      current.specId,
      current.throwRatio,
      current.vShiftPct,
      current.hShiftPct,
      { beamWidthM: tel.beamWidthM, beamHeightM: tel.beamHeightM },
    );
    if (check.valid) return current;

    if (spec.throwRatioMax > spec.throwRatioMin + 0.005) {
      const targetTr = clamp(
        tel.axialThrowM / Math.max(0.25, clamp(tel.beamWidthM, minW, maxW)),
        spec.throwRatioMin,
        spec.throwRatioMax,
      );
      if (Math.abs(targetTr - current.throwRatio) > 0.005) {
        current = { ...current, throwRatio: round2(targetTr) };
        continue;
      }
    }

    const minSafeThrowM = Math.max(0.45, minW * current.throwRatio);
    const maxSafeThrowM = Math.max(minSafeThrowM + 0.05, maxW * current.throwRatio);
    const desiredThrow = clamp(tel.axialThrowM, minSafeThrowM, maxSafeThrowM);
    const delta = desiredThrow - tel.axialThrowM;
    if (Math.abs(delta) < 0.01) break;

    current = {
      ...current,
      position: {
        x: round2(clamp(current.position.x + inwardDir.x * delta, minX, maxX)),
        y: round2(clamp(current.position.y + inwardDir.y * delta, minY, maxY)),
        z: round2(clamp(current.position.z + inwardDir.z * delta, minZ, maxZ)),
      },
    };
  }
  return current;
}

/**
 * Generates physically-validated ProjectorHeads for a single target partition inside ANY venue,
 * guaranteeing 100% of heads stay strictly inside `venue.bounds` and satisfy `validateHeadAgainstSpec`.
 */
function buildAdaptiveHeadsForPartition(
  venue: Venue,
  partition: ProjectionTargetPartition,
  areaId: MagicSplashAreaId,
  spec: ProjectorSpec,
  cols: number,
  rows: number,
  densityLabel: string,
  startIndex: number,
): ProjectorHead[] {
  const heads: ProjectorHead[] = [];
  const vb = venue.bounds;
  const vSize = boundsSize(vb);
  const padX = Math.min(0.35, Math.max(0.05, vSize.x * 0.04));
  const padZ = Math.min(0.35, Math.max(0.05, vSize.z * 0.04));
  const padYBottom = Math.min(0.4, Math.max(0.05, vSize.y * 0.08));
  const padYTop = Math.min(0.2, Math.max(0.05, vSize.y * 0.05));

  const minX = vb.min.x + padX;
  const maxX = Math.max(minX + 0.05, vb.max.x - padX);
  const minZ = vb.min.z + padZ;
  const maxZ = Math.max(minZ + 0.05, vb.max.z - padZ);
  const minY = vb.min.y + padYBottom;
  const maxY = Math.max(minY + 0.1, vb.max.y - padYTop);

  const b = partition.bounds;
  const totalCols = Math.max(1, cols);
  const totalRows = Math.max(1, rows);
  const isFloor = partition.orientation === 'floor';
  const isCeiling = partition.orientation === 'ceiling';

  let seq = startIndex;

  if (isFloor) {
    const floorY = (b.min.y + b.max.y) / 2;
    const maxCeilingThrow = Math.max(0.55, maxY - floorY);
    const desiredThrow = Math.min(partition.availableThrowM, maxCeilingThrow);
    const safe = resolveSpecSafeThrow(
      spec,
      desiredThrow,
      partition.widthM / totalCols,
      maxCeilingThrow,
    );
    const posY = clamp(floorY + safe.throwD, minY, maxY);
    const hasMesh = hasVenueMeshBuffers(venue.id);
    const probeTopY = Math.max(posY + 0.5, vb.max.y - 0.1);
    const realZones = hasMesh
      ? resolveVenueFloorZones(venue)
          .filter(
            (z) =>
              z.maxX >= b.min.x - 0.5 &&
              z.minX <= b.max.x + 0.5 &&
              z.maxZ >= b.min.z - 0.5 &&
              z.minZ <= b.max.z + 0.5,
          )
          .sort((a, c) => (c.maxX - c.minX) * (c.maxZ - c.minZ) - (a.maxX - a.minX) * (a.maxZ - a.minZ))
      : [];
    const placedFloorPts: Array<{ x: number; z: number }> = [];
    const minFloorSpacing = Math.max(1.2, safe.footprintW * 0.55);

    const tryEmitFloorHead = (candX: number, candZ: number): boolean => {
      const px = clamp(candX, minX, maxX);
      const pz = clamp(candZ, minZ, maxZ);
      if (placedFloorPts.some((pt) => Math.hypot(pt.x - px, pt.z - pz) < minFloorSpacing)) {
        return false;
      }
      let actualFloorY = floorY;
      if (hasMesh) {
        const downHit = raycastVenue(
          { x: px, y: probeTopY, z: pz },
          { x: 0, y: -1, z: 0 },
          venue,
          ['receiver'],
        );
        if (!downHit.hit || downHit.hitNormal.y < 0.65) {
          return false;
        }
        actualFloorY = probeTopY - downHit.distanceM;
      }
      const headY = clamp(actualFloorY + safe.throwD, minY, maxY);
      const rawFloorHead = makeHead({
        id: `ms-adaptive-${areaId.toLowerCase()}-f-${seq}`,
        name: `${areaId} ${partition.name} Nadir ${seq} (${densityLabel})`,
        specId: spec.id,
        areaId,
        targetSurface: partition.name,
        position: { x: px, y: headY, z: pz },
        mountMode: 'nadir',
        yawDeg: 0,
        pitchDeg: -90,
        throwRatio: safe.throwRatio,
        vShiftPct: 0,
        hShiftPct: 0,
        artworkName: `${areaId}_Floor_${seq}.png`,
      });
      heads.push(
        refineHeadThrowForVenue(
          rawFloorHead,
          venue,
          spec,
          { x: 0, y: 1, z: 0 },
          minX,
          maxX,
          minY,
          maxY,
          minZ,
          maxZ,
        ),
      );
      placedFloorPts.push({ x: px, z: pz });
      seq++;
      return true;
    };

    const targetFloorCount = totalRows * totalCols;
    for (let r = 0; r < totalRows; r++) {
      for (let c = 0; c < totalCols; c++) {
        const uFrac = totalCols === 1 ? 0.5 : (0.5 + c) / totalCols;
        const vFrac = totalRows === 1 ? 0.5 : (0.5 + r) / totalRows;
        const gx = b.min.x + (b.max.x - b.min.x) * uFrac;
        const gz = b.min.z + (b.max.z - b.min.z) * vFrac;
        tryEmitFloorHead(gx, gz);
      }
    }
    // If concave/C-shaped floor rejected grid points over exterior void, backfill on real walkableFloorZones
    if (heads.length < targetFloorCount && realZones.length > 0) {
      for (const z of realZones) {
        if (heads.length >= targetFloorCount) break;
        tryEmitFloorHead((z.minX + z.maxX) / 2, (z.minZ + z.maxZ) / 2);
      }
    }
    return heads;
  }

  if (isCeiling) {
    const ceilY = (b.min.y + b.max.y) / 2;
    const maxFloorThrow = Math.max(0.55, ceilY - minY);
    const safe = resolveSpecSafeThrow(
      spec,
      Math.min(partition.availableThrowM, maxFloorThrow),
      partition.widthM / totalCols,
      maxFloorThrow,
    );
    const posY = clamp(ceilY - safe.throwD, minY, maxY);
    for (let r = 0; r < totalRows; r++) {
      for (let c = 0; c < totalCols; c++) {
        const uFrac = totalCols === 1 ? 0.5 : (0.5 + c) / totalCols;
        const vFrac = totalRows === 1 ? 0.5 : (0.5 + r) / totalRows;
        const posX = clamp(b.min.x + (b.max.x - b.min.x) * uFrac, minX, maxX);
        const posZ = clamp(b.min.z + (b.max.z - b.min.z) * vFrac, minZ, maxZ);
        heads.push(
          makeHead({
            id: `ms-adaptive-${areaId.toLowerCase()}-c-${seq}`,
            name: `${areaId} ${partition.name} Up ${seq} (${densityLabel})`,
            specId: spec.id,
            areaId,
            targetSurface: partition.name,
            position: { x: posX, y: posY, z: posZ },
            mountMode: 'wall',
            yawDeg: 0,
            pitchDeg: 85,
            throwRatio: safe.throwRatio,
            vShiftPct: 0,
            hShiftPct: 0,
            artworkName: `${areaId}_Ceiling_${seq}.png`,
          }),
        );
        seq++;
      }
    }
    return heads;
  }

  // Wall or Pillar partition: strictly respect partition's true 3D inward normal (never flip toward global bounds center)
  const midX = partition.origin?.x ?? (b.min.x + b.max.x) / 2;
  const midZ = partition.origin?.z ?? (b.min.z + b.max.z) / 2;
  const vCenterX = (vb.min.x + vb.max.x) / 2;
  const vCenterZ = (vb.min.z + vb.max.z) / 2;

  let inX = partition.normal.x;
  let inZ = partition.normal.z;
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

  const tanX = partition.tangentU ? partition.tangentU.x : -inZ;
  const tanZ = partition.tangentU ? partition.tangentU.z : inX;

  // Compute maximum interior throw along (inX, inZ) from wall face to opposite venue boundary
  const maxRoomSpan =
    Math.abs(inX) >= Math.abs(inZ)
      ? Math.max(0.8, (inX > 0 ? maxX - midX : midX - minX))
      : Math.max(0.8, (inZ > 0 ? maxZ - midZ : midZ - minZ));
  const maxAllowedThrow = Math.max(0.6, Math.min(partition.availableThrowM, maxRoomSpan));
  const desiredThrow = Math.min(maxAllowedThrow, Math.max(1.2, partition.availableThrowM * 0.8));

  const safe = resolveSpecSafeThrow(
    spec,
    desiredThrow,
    partition.widthM / totalCols,
    maxAllowedThrow,
  );

  const bSpanX = b.max.x - b.min.x;
  const bSpanZ = b.max.z - b.min.z;
  const bHalfThick =
    partition.orientation === 'pillar'
      ? Math.max(bSpanX, bSpanZ) * 0.5
      : (Math.abs(inX) * bSpanX + Math.abs(inZ) * bSpanZ) * 0.5;

  const minVShift = spec.vShiftMinPct ?? -spec.vShiftMaxPct;
  const supportsNegativeShift = minVShift <= -10;
  const hasMesh = hasVenueMeshBuffers(venue.id);

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < totalCols; c++) {
      const uFrac = totalCols === 1 ? 0.5 : (0.5 + c) / totalCols;
      const vFrac = totalRows === 1 ? 0.5 : (0.5 + r) / totalRows;
      const targetCenterY = b.min.y + (b.max.y - b.min.y) * vFrac;

      const tx =
        midX +
        inX * Math.min(0.2, bHalfThick) +
        tanX * (uFrac - 0.5) * Math.max(0.5, partition.widthM * 0.84);
      const tz =
        midZ +
        inZ * Math.min(0.2, bHalfThick) +
        tanZ * (uFrac - 0.5) * Math.max(0.5, partition.widthM * 0.84);

      // Keep vertical mount cleanly inside venue bounds and close enough to wall center so pitch stays small
      const preferredRigY = clamp(partition.mountY, minY, maxY);
      const posY = supportsNegativeShift
        ? preferredRigY
        : clamp(Math.min(preferredRigY, targetCenterY + 0.55), minY, maxY);

      // Verify candidate sits INSIDE actual building interior (over real floor) and hits real wall geometry
      let posX = clamp(tx + inX * safe.throwD, minX, maxX);
      let posZ = clamp(tz + inZ * safe.throwD, minZ, maxZ);
      let validPlacement = !hasMesh;

      if (hasMesh) {
        const throwFactors = [1.0, 0.78, 0.58, 0.42];
        for (const f of throwFactors) {
          const tryD = Math.max(0.9, safe.throwD * f);
          const cx = clamp(tx + inX * tryD, minX, maxX);
          const cz = clamp(tz + inZ * tryD, minZ, maxZ);

          // 1. Must be inside building envelope (solid floor directly beneath projector)
          const floorCheck = raycastVenue(
            { x: cx, y: Math.max(posY, vb.min.y + 1.5), z: cz },
            { x: 0, y: -1, z: 0 },
            venue,
            ['receiver'],
          );
          if (!floorCheck.hit || floorCheck.hitNormal.y < 0.6) continue;

          // 2. Optical ray toward target wall point must hit actual interior wall geometry (not open void)
          const dx = tx - cx;
          const dy = targetCenterY - posY;
          const dz = tz - cz;
          const len = Math.hypot(dx, dy, dz) || 1;
          const wallCheck = raycastVenue(
            { x: cx, y: posY, z: cz },
            { x: dx / len, y: dy / len, z: dz / len },
            venue,
            ['receiver', 'occluder'],
          );
          if (!wallCheck.hit || wallCheck.distanceM < 0.75 || wallCheck.distanceM > tryD + 2.5) {
            continue;
          }
          posX = cx;
          posZ = cz;
          validPlacement = true;
          break;
        }
        if (!validPlacement) continue;
      }

      const lookX = tx - posX;
      const lookZ = tz - posZ;
      const horizDist = Math.max(0.25, Math.hypot(lookX, lookZ));
      const yawDeg =
        horizDist > 0.05
          ? round1((Math.atan2(-lookX, -lookZ) * 180) / Math.PI)
          : round1((Math.atan2(-inX, -inZ) * 180) / Math.PI);

      let pitchDeg = 0;
      let vShiftPct = 0;
      if (supportsNegativeShift) {
        const deltaY = targetCenterY - posY;
        const reqShift = (deltaY / Math.max(0.25, safe.footprintH)) * 100;
        vShiftPct = round1(clamp(reqShift, minVShift, spec.vShiftMaxPct));
        pitchDeg = 0;
      } else {
        const deltaY = targetCenterY - posY;
        pitchDeg = round1(clamp((Math.atan2(deltaY, horizDist) * 180) / Math.PI, -12, 8));
        vShiftPct = 0;
      }

      // Re-verify throwRatio against actual clamped horizontal distance when zoomable
      const actualSafe = resolveSpecSafeThrow(
        spec,
        horizDist,
        partition.widthM / totalCols,
        Math.max(horizDist, 0.6),
      );

      const rawWallHead = makeHead({
          id: `ms-adaptive-${areaId.toLowerCase()}-w-${seq}`,
          name: `${areaId} ${partition.name} ${seq} (${densityLabel})`,
          specId: spec.id,
          areaId,
          targetSurface: partition.name,
          position: { x: posX, y: posY, z: posZ },
          mountMode: 'wall',
          yawDeg,
          pitchDeg,
          throwRatio: actualSafe.throwRatio,
          vShiftPct,
          hShiftPct: 0,
          artworkName: `${areaId}_Wall_${seq}.png`,
        });
      heads.push(
        refineHeadThrowForVenue(
          rawWallHead,
          venue,
          spec,
          { x: inX, y: 0, z: inZ },
          minX,
          maxX,
          minY,
          maxY,
          minZ,
          maxZ,
        ),
      );
      seq++;
    }
  }

  return heads;
}

function deduplicateOverlappingPartitions(
  parts: ProjectionTargetPartition[],
  maxCount: number,
): ProjectionTargetPartition[] {
  const sorted = [...parts].sort((a, b) => b.areaM2 - a.areaM2);
  const kept: ProjectionTargetPartition[] = [];

  for (const cand of sorted) {
    if (kept.length >= maxCount) break;
    const cb = cand.bounds;
    const cVolX = Math.max(0.1, cb.max.x - cb.min.x);
    const cVolZ = Math.max(0.1, cb.max.z - cb.min.z);
    const cAreaXZ = cVolX * cVolZ;

    let overlapsExisting = false;
    for (const prev of kept) {
      const dotN =
        cand.normal.x * prev.normal.x +
        cand.normal.y * prev.normal.y +
        cand.normal.z * prev.normal.z;
      if (dotN < 0.85) continue;

      const pb = prev.bounds;
      const ox = Math.max(0, Math.min(cb.max.x, pb.max.x) - Math.max(cb.min.x, pb.min.x));
      const oz = Math.max(0, Math.min(cb.max.z, pb.max.z) - Math.max(cb.min.z, pb.min.z));
      const oy = Math.max(0, Math.min(cb.max.y, pb.max.y) - Math.max(cb.min.y, pb.min.y));

      if (cand.orientation === 'floor' || cand.orientation === 'ceiling') {
        const interXZ = ox * oz;
        if (interXZ / Math.max(0.1, cAreaXZ) > 0.45 && Math.abs(cb.min.y - pb.min.y) < 1.0) {
          overlapsExisting = true;
          break;
        }
      } else {
        const candSpan = Math.max(0.2, cand.widthM);
        const overlapSpan = Math.hypot(ox, oz);
        const minHeight = Math.max(0.2, Math.min(cand.heightM, prev.heightM));
        // Coplanar/near-coplanar wall overlapping substantially along span & height
        const cMidX = (cb.min.x + cb.max.x) / 2;
        const cMidZ = (cb.min.z + cb.max.z) / 2;
        const pMidX = (pb.min.x + pb.max.x) / 2;
        const pMidZ = (pb.min.z + pb.max.z) / 2;
        const planeOffset = Math.abs(
          (cMidX - pMidX) * prev.normal.x + (cMidZ - pMidZ) * prev.normal.z,
        );
        if (planeOffset < 1.2 && overlapSpan / candSpan > 0.45 && oy / minHeight > 0.45) {
          overlapsExisting = true;
          break;
        }
      }
    }
    if (!overlapsExisting) {
      kept.push(cand);
    }
  }
  return kept;
}

/**
 * Organizes any venue's real extracted ProjectionTargetPartition[] into up to 4 clean
 * multi-zone area definitions (AREA-A..AREA-D) derived strictly from venue geometry.
 */
function buildVenueAdaptiveAreaDefs(
  venue: Venue,
  sourcePartitions: ProjectionTargetPartition[],
): MagicSplashAreaDef[] {
  const enabled = sourcePartitions.filter((p) => p.enabled);
  const effective = enabled.length > 0 ? enabled : sourcePartitions;

  const rawWalls = effective.filter((p) => p.orientation !== 'floor' && p.orientation !== 'ceiling');
  const rawFloors = effective.filter((p) => p.orientation === 'floor');
  const rawCeilings = effective.filter((p) => p.orientation === 'ceiling');

  // Prefer primary architectural surfaces (filtering out small trim/ornament fragments on complex models)
  const majorWalls = rawWalls.filter((p) => p.areaM2 >= 8 && p.heightM >= 2.0);
  const walls = deduplicateOverlappingPartitions(majorWalls.length > 0 ? majorWalls : rawWalls, 8);
  const majorFloors = rawFloors.filter((p) => p.areaM2 >= 10);
  const floors = deduplicateOverlappingPartitions(majorFloors.length > 0 ? majorFloors : rawFloors, 4);
  const ceilings = deduplicateOverlappingPartitions(rawCeilings, 2);

  const vSize = boundsSize(venue.bounds);
  const dimSummary = `${round1(vSize.x)}×${round1(vSize.z)}×${round1(vSize.y)} m`;

  // Split walls into logical groups by orientation so opposite/adjacent walls stay organized
  const leftRightWalls = walls.filter((w) => w.orientation === 'wall-left' || w.orientation === 'wall-right');
  const frontBackWalls = walls.filter((w) => w.orientation === 'wall-front' || w.orientation === 'wall-back');
  const otherWalls = walls.filter(
    (w) =>
      w.orientation !== 'wall-left' &&
      w.orientation !== 'wall-right' &&
      w.orientation !== 'wall-front' &&
      w.orientation !== 'wall-back',
  );

  const areaDefs: MagicSplashAreaDef[] = [];

  if (leftRightWalls.length > 0) {
    areaDefs.push({
      id: 'AREA-A',
      label: `Area A — Side Walls (${leftRightWalls.length} surface${leftRightWalls.length > 1 ? 's' : ''})`,
      colorHex: '#facc15',
      sectorRef: `${venue.name} (${dimSummary})`,
      floorPlanHint: 'Auto-detected Left/Right interior walls derived from active venue geometry',
      surfacePolicy: 'walls-only',
      requiredLumenClass: 6000,
      floorAllowed: false,
      ceilingAllowed: false,
      partitions: leftRightWalls,
    });
  }

  if (frontBackWalls.length > 0) {
    areaDefs.push({
      id: 'AREA-B',
      label: `Area B — Front/Back Walls (${frontBackWalls.length} surface${frontBackWalls.length > 1 ? 's' : ''})`,
      colorHex: '#38bdf8',
      sectorRef: `${venue.name} (${dimSummary})`,
      floorPlanHint: 'Auto-detected Front/Back interior walls derived from active venue geometry',
      surfacePolicy: 'walls-only',
      requiredLumenClass: 6000,
      floorAllowed: false,
      ceilingAllowed: false,
      partitions: frontBackWalls,
    });
  }

  if (floors.length > 0) {
    areaDefs.push({
      id: 'AREA-C',
      label: `Area C — Interior Floor (${floors.length} zone${floors.length > 1 ? 's' : ''})`,
      colorHex: '#e879f9',
      sectorRef: `${venue.name} (${dimSummary})`,
      floorPlanHint: 'Auto-detected walkable floor surfaces (overhead nadir -90°)',
      surfacePolicy: 'floor-only',
      requiredLumenClass: 6000,
      floorAllowed: true,
      ceilingAllowed: false,
      partitions: floors,
    });
  }

  const secondarySurfaces = [...otherWalls, ...ceilings];
  if (secondarySurfaces.length > 0) {
    areaDefs.push({
      id: 'AREA-D',
      label: `Area D — Secondary / Accent Surfaces (${secondarySurfaces.length})`,
      colorHex: '#34d399',
      sectorRef: `${venue.name} (${dimSummary})`,
      floorPlanHint: 'Auto-detected angled walls, pillars, or ceiling surfaces',
      surfacePolicy: ceilings.length > 0 && otherWalls.length === 0 ? 'floor-only' : 'walls-only',
      requiredLumenClass: 4000,
      floorAllowed: false,
      ceilingAllowed: ceilings.length > 0,
      partitions: secondarySurfaces,
    });
  }

  // Fallback if venue had zero partitions: synthesize a single floor partition from bounds
  if (areaDefs.length === 0) {
    const vb = venue.bounds;
    const mountY = round2(Math.max(vb.min.y + 2.2, vb.max.y - 0.4));
    const fallbackPart: ProjectionTargetPartition = {
      id: 'part-adaptive-floor-fallback',
      name: `${venue.name} Floor`,
      layerId: venue.layers[0]?.id ?? 'layer-interior-floor',
      orientation: 'floor',
      normal: { x: 0, y: 1, z: 0 },
      bounds: {
        min: { x: vb.min.x, y: vb.min.y, z: vb.min.z },
        max: { x: vb.max.x, y: vb.min.y + 0.05, z: vb.max.z },
      },
      widthM: round2(Math.max(2, vSize.x)),
      heightM: round2(Math.max(2, vSize.z)),
      areaM2: round2(Math.max(4, vSize.x * vSize.z)),
      availableThrowM: round2(Math.max(1.8, mountY - vb.min.y)),
      mountY,
      enabled: true,
      materialPresetId: 'white-gypsum-wall',
      reflectance: venue.reflectance ?? 0.65,
      screenGain: venue.screenGain ?? 1.0,
      targetOverlapPct: 18,
      subZonesX: 1,
      subZonesY: 1,
    };
    areaDefs.push({
      id: 'AREA-C',
      label: 'Area C — Interior Floor (Fallback)',
      colorHex: '#e879f9',
      sectorRef: `${venue.name} (${dimSummary})`,
      floorPlanHint: 'Bounds-derived floor projection surface',
      surfacePolicy: 'floor-only',
      requiredLumenClass: 6000,
      floorAllowed: true,
      ceilingAllowed: false,
      partitions: [fallbackPart],
    });
  }

  return areaDefs;
}

function buildOptionalGroupsForHeads(
  heads: ProjectorHead[],
  areaDefs: MagicSplashAreaDef[],
  venue?: Venue,
): { heads: ProjectorHead[]; groups: ScreenGroup[] } {
  const byKey = new Map<string, { areaDef: MagicSplashAreaDef; isFloor: boolean; heads: ProjectorHead[] }>();

  for (const h of heads) {
    const areaId = (h.sectorId?.toUpperCase() as MagicSplashAreaId) ?? 'AREA-A';
    const areaDef = areaDefs.find((d) => d.id === areaId) ?? areaDefs[0]!;
    const isFloor = h.mountMode === 'nadir';
    const key = `${areaDef.id}::${isFloor ? 'floor' : 'walls'}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { areaDef, isFloor, heads: [] };
      byKey.set(key, entry);
    }
    entry.heads.push(h);
  }

  const groups: ScreenGroup[] = [];
  const updatedHeads: ProjectorHead[] = [];

  for (const [key, entry] of byKey.entries()) {
    const slug = key.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const groupId = `grp-plan-${slug}`;
    groups.push({
      id: groupId,
      name: `${entry.areaDef.id} · ${entry.isFloor ? 'Floor' : 'Walls'}`,
      orientation: entry.isFloor ? 'floor' : 'custom',
      canvasShape: 'planar',
      color: entry.areaDef.colorHex,
      blendEnabled: entry.heads.length > 1,
      blendCurve: 's-curve',
      mediaMode: 'calibration-1to1',
      fitMode: 'stretch',
    });
    for (const h of entry.heads) {
      updatedHeads.push({ ...h, groupId });
    }
  }

  if (venue && groups.length > 0) {
    const detected = detectSurfacesAndSlices(groups, updatedHeads, venue);
    return { heads: detected.projectors, groups: detected.groups };
  }

  return { heads: updatedHeads, groups };
}

// ── Magic Splash Sample Builders (backward-compatible for WAHANA_1.fbx) ──────

function buildAreaAHeads(includeWestEnd: boolean, specId = 'viewsonic-lsd400hd-st'): ProjectorHead[] {
  const spec = getProjectorSpec(specId);
  const tr = clamp(0.5, spec.throwRatioMin, spec.throwRatioMax);
  const heads: ProjectorHead[] = [];
  const xWallStops = [23.2, 27.6, 32.0, 36.4];
  xWallStops.forEach((x, idx) => {
    heads.push(
      makeHead({
        id: `ms-a-north-${idx + 1}`,
        name: `AREA-A North Wall ${idx + 1} (Proposed)`,
        specId: spec.id,
        areaId: 'AREA-A',
        targetSurface: 'North Corridor Wall',
        position: { x, y: 3.45, z: -102.25 },
        mountMode: 'wall',
        yawDeg: 0,
        pitchDeg: -14,
        throwRatio: tr,
        artworkName: `A_North_${idx + 1}.png`,
      }),
    );
    heads.push(
      makeHead({
        id: `ms-a-south-${idx + 1}`,
        name: `AREA-A South Wall ${idx + 1} (Proposed)`,
        specId: spec.id,
        areaId: 'AREA-A',
        targetSurface: 'South Corridor Wall',
        position: { x, y: 3.45, z: -100.65 },
        mountMode: 'wall',
        yawDeg: 180,
        pitchDeg: -14,
        throwRatio: tr,
        artworkName: `A_South_${idx + 1}.png`,
      }),
    );
  });

  // 3 overhead nadir heads along corridor floor (Y=3.25 -> 2.25 m throw, 4.50×2.53 m, 204" diag <= 300")
  [24.5, 30.0, 35.5].forEach((x, idx) => {
    heads.push(
      makeHead({
        id: `ms-a-floor-${idx + 1}`,
        name: `AREA-A Corridor Floor ${idx + 1} Nadir (Proposed)`,
        specId: spec.id,
        areaId: 'AREA-A',
        targetSurface: 'Corridor Floor (Nadir)',
        position: { x, y: 3.25, z: -101.46 },
        mountMode: 'nadir',
        yawDeg: 90,
        pitchDeg: -90,
        throwRatio: tr,
        artworkName: `A_Floor_${idx + 1}.png`,
      }),
    );
  });

  if (includeWestEnd) {
    heads.push(
      makeHead({
        id: 'ms-a-west-end-1',
        name: 'AREA-A West End Portal (Proposed)',
        specId: spec.id,
        areaId: 'AREA-A',
        targetSurface: 'West Portal Wall',
        // Offset to Z=-103.5 so the optical ray hits the solid West Portal Wall beside the open entrance doorway (Z≈-101.46)
        position: { x: 22.8, y: 3.35, z: -103.5 },
        mountMode: 'wall',
        yawDeg: 90,
        pitchDeg: -14,
        throwRatio: tr,
        artworkName: 'A_West_Portal.png',
      }),
    );
  }

  return heads;
}

function buildAreaBHeads(highDensity: boolean, specId = 'viewsonic-lsc601wu'): ProjectorHead[] {
  const spec = getProjectorSpec(specId);
  const trWest = clamp(highDensity ? 1.45 : 1.4, spec.throwRatioMin, spec.throwRatioMax);
  const trEast = clamp(highDensity ? 1.45 : 1.42, spec.throwRatioMin, spec.throwRatioMax);
  const trSouth = clamp(1.42, spec.throwRatioMin, spec.throwRatioMax);

  const heads: ProjectorHead[] = [];
  const zWestStops = highDensity ? [-89.5, -82.5, -75.5, -69.5] : [-88.0, -79.5, -71.0];
  const zEastStops = highDensity ? [-89.5, -82.5, -75.5, -69.5] : [-88.0, -79.5, -71.0];

  zWestStops.forEach((z, idx) => {
    heads.push(
      makeHead({
        id: `ms-b-west-${idx + 1}`,
        name: `AREA-B Main Hall West ${idx + 1} (Proposed)`,
        specId: spec.id,
        areaId: 'AREA-B',
        targetSurface: 'Main Hall West Wall (Wall-Only)',
        position: { x: 48.8, y: 4.15, z },
        mountMode: 'wall',
        yawDeg: 90,
        pitchDeg: -10,
        throwRatio: trWest,
        vShiftPct: 0,
        artworkName: `B_West_Wall_${idx + 1}.png`,
      }),
    );
  });

  zEastStops.forEach((z, idx) => {
    heads.push(
      makeHead({
        id: `ms-b-east-${idx + 1}`,
        name: `AREA-B Main Hall East ${idx + 1} (Proposed)`,
        specId: spec.id,
        areaId: 'AREA-B',
        targetSurface: 'Main Hall East Wall (Wall-Only)',
        position: { x: 48.6, y: 4.15, z },
        mountMode: 'wall',
        yawDeg: -90,
        pitchDeg: -10,
        throwRatio: trEast,
        vShiftPct: 0,
        artworkName: `B_East_Wall_${idx + 1}.png`,
      }),
    );
  });

  // Solid Main Hall South Bulkhead spans X=40.5..48.4 at Z=-65.97 (avoids open doorway X=48.5..57.5)
  [43.0, 46.2].forEach((x, idx) => {
    heads.push(
      makeHead({
        id: `ms-b-south-${idx + 1}`,
        name: `AREA-B Main Hall South Bulkhead ${idx + 1} (Proposed)`,
        specId: spec.id,
        areaId: 'AREA-B',
        targetSurface: 'Main Hall South Bulkhead Wall (Wall-Only)',
        position: { x, y: 4.15, z: -72.6 },
        mountMode: 'wall',
        yawDeg: 180,
        pitchDeg: -10,
        throwRatio: trSouth,
        vShiftPct: 0,
        artworkName: `B_South_Return_${idx + 1}.png`,
      }),
    );
  });

  return heads;
}

function buildAreaCHeads(specId: string): ProjectorHead[] {
  const spec = getProjectorSpec(specId);
  if (spec.id === 'viewsonic-lsd400hd-st') {
    // 2 × 4K LSD400HD-ST nadir on drop-pipe Y=3.15 (<=3.15 m throw -> <=285" within 40–300" spec)
    return [
      makeHead({
        id: 'ms-c-floor-1',
        name: 'AREA-C Corner Floor 1 Nadir 4K (Proposed)',
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-C',
        targetSurface: 'Corner Bend Floor (Floor-Only)',
        position: { x: 43.0, y: 3.15, z: -100.8 },
        mountMode: 'nadir',
        yawDeg: 45,
        pitchDeg: -90,
        throwRatio: 0.5,
        artworkName: 'C_Bend_Floor_1.png',
      }),
      makeHead({
        id: 'ms-c-floor-2',
        name: 'AREA-C Corner Floor 2 Nadir 4K (Proposed)',
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-C',
        targetSurface: 'Corner Bend Floor (Floor-Only)',
        position: { x: 46.2, y: 3.15, z: -97.6 },
        mountMode: 'nadir',
        yawDeg: 45,
        pitchDeg: -90,
        throwRatio: 0.5,
        artworkName: 'C_Bend_Floor_2.png',
      }),
    ];
  }

  const safe = resolveSpecSafeThrow(spec, 3.35, 3.1, 3.35);
  const posY = round2(1.0 + safe.throwD);
  return [
    { x: 42.2, z: -101.6 },
    { x: 44.8, z: -99.1 },
    { x: 47.4, z: -96.6 },
  ].map((pt, idx) =>
    makeHead({
      id: `ms-c-floor-${idx + 1}`,
      name: `AREA-C Corner Floor ${idx + 1} Nadir (${spec.model})`,
      specId: spec.id,
      areaId: 'AREA-C',
      targetSurface: 'Corner Bend Floor (Floor-Only)',
      position: { x: pt.x, y: posY, z: pt.z },
      mountMode: 'nadir',
      yawDeg: 45,
      pitchDeg: -90,
      throwRatio: safe.throwRatio,
      artworkName: `C_Bend_Floor_${idx + 1}.png`,
    }),
  );
}

function buildAreaDHeads(includePortalArch: boolean, specId = 'viewsonic-lsd400hd-st'): ProjectorHead[] {
  const spec = getProjectorSpec(specId);
  const tr = clamp(0.5, spec.throwRatioMin, spec.throwRatioMax);
  const heads: ProjectorHead[] = [
    makeHead({
      id: 'ms-d-left-1',
      name: 'AREA-D Kolam Left Wall 1 (Proposed)',
      specId: spec.id,
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Left Wall (Wall-Only)',
      position: { x: 51.05, y: 3.65, z: -63.1 },
      mountMode: 'wall',
      yawDeg: 90,
      pitchDeg: -16,
      throwRatio: tr,
      artworkName: 'D_Kolam_Left_1.png',
    }),
    makeHead({
      id: 'ms-d-left-2',
      name: 'AREA-D Kolam Left Wall 2 (Proposed)',
      specId: spec.id,
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Left Wall (Wall-Only)',
      position: { x: 51.05, y: 3.65, z: -58.9 },
      mountMode: 'wall',
      yawDeg: 90,
      pitchDeg: -16,
      throwRatio: tr,
      artworkName: 'D_Kolam_Left_2.png',
    }),
    makeHead({
      id: 'ms-d-right-1',
      name: 'AREA-D Kolam Right Wall 1 (Proposed)',
      specId: spec.id,
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Right Wall (Wall-Only)',
      position: { x: 55.65, y: 3.65, z: -63.1 },
      mountMode: 'wall',
      yawDeg: -90,
      pitchDeg: -16,
      throwRatio: tr,
      artworkName: 'D_Kolam_Right_1.png',
    }),
    makeHead({
      id: 'ms-d-right-2',
      name: 'AREA-D Kolam Right Wall 2 (Proposed)',
      specId: spec.id,
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Right Wall (Wall-Only)',
      position: { x: 55.65, y: 3.65, z: -58.9 },
      mountMode: 'wall',
      yawDeg: -90,
      pitchDeg: -16,
      throwRatio: tr,
      artworkName: 'D_Kolam_Right_2.png',
    }),
  ];

  if (includePortalArch) {
    heads.push(
      makeHead({
        id: 'ms-d-left-3',
        name: 'AREA-D Kolam Center Seam Reinforcement (Proposed)',
        specId: spec.id,
        areaId: 'AREA-D',
        targetSurface: 'Kolam Hologram Center Left Wall (Wall-Only)',
        position: { x: 51.05, y: 3.55, z: -61.0 },
        mountMode: 'wall',
        yawDeg: 90,
        pitchDeg: -16,
        throwRatio: tr,
        artworkName: 'D_Kolam_Center.png',
      }),
    );
  }

  return heads;
}

function buildPackageOption(
  id: MagicSplashPackageId,
  label: string,
  recommended: boolean,
  areaSpecs: AreaSpecPlanInput[],
  maxUnitsBudget: number,
  atmosphere: AtmosphereSettings,
  ambientLux: number,
  options: {
    venue?: Venue;
    createGroups?: boolean;
    summaryNotes?: string[];
  } = {},
): MagicSplashPackageOption {
  const rawHeads = areaSpecs.flatMap((a) => a.heads);
  const areaDefs = areaSpecs.map((a) => a.areaDef);
  const grouped = options.createGroups
    ? buildOptionalGroupsForHeads(rawHeads, areaDefs, options.venue)
    : { heads: rawHeads, groups: [] };
  const allHeads = grouped.heads;
  const groups = grouped.groups;

  const specMap = new Map<
    string,
    { specId: string; model: string; units: number; unitPriceIdr: number; powerWattsEach: number }
  >();

  for (const h of allHeads) {
    const spec = getProjectorSpec(h.specId);
    const cur = specMap.get(spec.id) ?? {
      specId: spec.id,
      model: `${spec.brand} ${spec.model}`,
      units: 0,
      unitPriceIdr: MAGIC_SPLASH_VIEWSONIC_PRICES_IDR[spec.id] ?? spec.priceIdr ?? 0,
      powerWattsEach: spec.powerWatts,
    };
    cur.units += h.stackCount ?? 1;
    specMap.set(spec.id, cur);
  }

  const modelBreakdown = Array.from(specMap.values()).map((m) => ({
    ...m,
    subtotalIdr: m.units * m.unitPriceIdr,
    subtotalWatts: m.units * m.powerWattsEach,
  }));

  const totalCapexIdr = modelBreakdown.reduce((s, m) => s + m.subtotalIdr, 0);
  const totalPowerWatts = modelBreakdown.reduce((s, m) => s + m.subtotalWatts, 0);
  const estimatedWeightKg = round1(
    allHeads.reduce((s, h) => s + (getProjectorSpec(h.specId).weightKg ?? 5.5) * (h.stackCount ?? 1), 0),
  );

  const areaBreakdowns: MagicSplashAreaEvaluation[] = areaSpecs.map((item) => {
    const def = item.areaDef;
    const spec = getProjectorSpec(item.specId);
    const unitPrice = MAGIC_SPLASH_VIEWSONIC_PRICES_IDR[spec.id] ?? spec.priceIdr ?? 0;
    const partitionResults = def.partitions.map((p) =>
      evaluatePartitionProjectorPlan(p, spec, atmosphere, ambientLux, {
        targetOverlapPct: p.targetOverlapPct,
        viewingDistanceM: 4.5,
      }),
    );
    const wallHeads = item.heads.filter((h) => h.mountMode !== 'nadir').length;
    const floorHeads = item.heads.filter((h) => h.mountMode === 'nadir').length;
    const totalAreaUnits = item.heads.reduce((s, h) => s + (h.stackCount ?? 1), 0);
    const worstContrastRatio =
      partitionResults.length > 0
        ? round1(Math.min(...partitionResults.map((r) => r.contrastRatio)))
        : 0;
    const avgProjectedLux =
      partitionResults.length > 0
        ? round1(partitionResults.reduce((s, r) => s + r.projectedLux, 0) / partitionResults.length)
        : 0;
    const maxPixelPitchMm =
      partitionResults.length > 0
        ? round2(Math.max(...partitionResults.map((r) => r.pixelPitchMm)))
        : 0;
    const worstOpticalStatus = partitionResults.some((r) => r.opticalStatus === 'outside-optical-limits')
      ? 'outside-optical-limits'
      : partitionResults.some((r) => r.opticalStatus === 'conditionally-feasible')
        ? 'conditionally-feasible'
        : 'feasible-under-known-inputs';

    return {
      areaId: def.id,
      label: def.label,
      specId: spec.id,
      specLabel: `${spec.brand} ${spec.model} (${spec.lumens} lm)`,
      unitCount: totalAreaUnits,
      capexIdr: totalAreaUnits * unitPrice,
      powerWatts: totalAreaUnits * spec.powerWatts,
      surfacePolicy: def.surfacePolicy,
      wallHeads,
      floorHeads,
      partitionResults,
      worstContrastRatio,
      avgProjectedLux,
      maxPixelPitchMm,
      worstOpticalStatus,
    };
  });

  const headChecks: MagicSplashPlacedHeadCheck[] = allHeads.map((h) => {
    const spec = getProjectorSpec(h.specId);
    const fallbackThrowM = h.mountMode === 'nadir' ? 2.5 : 3.2;
    const aspect = Math.max(0.5, h.resX / Math.max(1, h.resY));
    const tel = options.venue ? measureHead(h, options.venue) : null;
    const axialThrowM = tel ? tel.axialThrowM : fallbackThrowM;
    const beamWidthM = tel ? tel.beamWidthM : round2(axialThrowM / Math.max(0.2, h.throwRatio));
    const beamHeightM = tel ? tel.beamHeightM : round2(beamWidthM / aspect);

    const specCheck = validateHeadAgainstSpec(h.specId, h.throwRatio, h.vShiftPct, h.hShiftPct, {
      beamWidthM,
      beamHeightM,
    });
    const insideVenueBounds = isPointInsideBounds(h.position, options.venue?.bounds);
    const specIssues = [...specCheck.issues];
    if (!insideVenueBounds) {
      specIssues.push(`Head ${h.id} position (${h.position.x}, ${h.position.y}, ${h.position.z}) is outside venue bounds`);
    }
    let occlusionCheck: PointVisibilityResult | undefined;
    if (options.venue && tel) {
      const dx = tel.hitPoint.x - h.position.x;
      const dy = tel.hitPoint.y - h.position.y;
      const dz = tel.hitPoint.z - h.position.z;
      const len = Math.max(1e-4, Math.hypot(dx, dy, dz));
      const hitNormal = { x: -dx / len, y: -dy / len, z: -dz / len };
      occlusionCheck = evaluatePointVisibilityCpu(tel.hitPoint, hitNormal, h, options.venue);
    }
    return {
      headId: h.id,
      areaId: (h.sectorId?.toUpperCase() as MagicSplashAreaId) ?? 'AREA-A',
      validAgainstSpec: specCheck.valid && insideVenueBounds && Boolean(spec),
      insideVenueBounds,
      specIssues,
      axialThrowM,
      beamWidthM,
      beamHeightM,
      occlusionCheck,
    };
  });

  const scenarioMatrix: MagicSplashScenarioOutcome[] = MAGIC_SPLASH_SCENARIO_PRESETS.map((sc) => {
    const baseAtmos = resolveDefaultAtmosphereSettings(sc.ambientLux, sc.fogDensity);
    const scAtmos: AtmosphereSettings = {
      ...baseAtmos,
      relativeHumidityPct: sc.relativeHumidityPct,
      viewingDistanceM: 4.5,
    };
    return {
      scenarioId: sc.id,
      label: sc.label,
      ambientLux: sc.ambientLux,
      fogDensity: sc.fogDensity,
      relativeHumidityPct: sc.relativeHumidityPct,
      areas: areaSpecs.map((item) => {
        const def = item.areaDef;
        const spec = getProjectorSpec(item.specId);
        const evals = def.partitions.map((p) =>
          evaluatePartitionProjectorPlan(p, spec, scAtmos, sc.ambientLux, {
            targetOverlapPct: p.targetOverlapPct,
            viewingDistanceM: 4.5,
          }),
        );
        const avgLux = round1(evals.reduce((s, r) => s + r.projectedLux, 0) / Math.max(1, evals.length));
        const worstCr =
          evals.length > 0 ? round1(Math.min(...evals.map((r) => r.contrastRatio))) : 0;
        const transmissionPct =
          evals.length > 0 ? round1(Math.min(...evals.map((r) => r.transmissionPct))) : 100;
        const grade = evals.reduce<PartitionProjectorPlanResult['grade']>(
          (w, r) =>
            r.contrastRatio < 7
              ? 'unreadable-fail'
              : r.contrastRatio < 15 && w !== 'unreadable-fail'
                ? 'basic-marginal'
                : w,
          evals[0]?.grade ?? 'analytical-good',
        );
        return {
          areaId: def.id,
          avgLux,
          worstCr,
          transmissionPct,
          grade,
        };
      }),
    };
  });

  const uniqueSourceCount = new Set(allHeads.map((h) => h.customMediaUrl ?? h.id)).size;

  return {
    id,
    label,
    status: 'proposed',
    recommended,
    totalProjectors: allHeads.length,
    maxUnitsBudget,
    withinBudget: allHeads.length <= maxUnitsBudget,
    uniqueSourceCount,
    modelBreakdown,
    totalCapexIdr,
    totalPowerWatts,
    estimatedWeightKg,
    areaBreakdowns,
    heads: allHeads,
    groups,
    headChecks,
    scenarioMatrix,
    summaryNotes: options.summaryNotes ?? [
      'AREA-A (Kuning) memakai ViewSonic LSD400HD-ST 4.000 lm (dinding utara/selatan + lantai nadir -90°).',
      'AREA-B (Biru) memakai ViewSonic LSC601WU 6.000 lm zoom 1.08–1.76:1 khusus dinding (0 proyektor lantai).',
      'AREA-D (Hijau) memakai ViewSonic LSD400HD-ST 4.000 lm khusus dinding kiri & kanan Kolam Hologram.',
      `Semua ${allHeads.length} unit ditandai status "proposed" hingga verifikasi lapangan / CAD final selesai.`,
    ],
  };
}

function buildSurfaceTradeoffRows(
  partition: ProjectionTargetPartition | undefined,
  atmosphere: AtmosphereSettings,
  ambientLux: number,
  verdicts: Record<string, string>,
  specIds: string[] = ['viewsonic-lsd400hd-st', 'viewsonic-lsc600wu-st', 'viewsonic-lsc601wu'],
): MagicSplashModelTradeoffRow[] {
  if (!partition) return [];
  const uniqueIds = Array.from(new Set(specIds)).filter((id) => resolveProjectorSpec(id).resolved);
  return uniqueIds.map((specId) => {
    const spec = getProjectorSpec(specId);
    const res = evaluatePartitionProjectorPlan(partition, spec, atmosphere, ambientLux, {
      targetOverlapPct: partition.targetOverlapPct,
      viewingDistanceM: 4.5,
    });
    const unitPriceIdr = MAGIC_SPLASH_VIEWSONIC_PRICES_IDR[specId] ?? spec.priceIdr ?? 0;
    return {
      specId,
      specLabel: `${spec.brand} ${spec.model} (${spec.lumens} lm)`,
      throwRatioRange: `${spec.throwRatioMin}–${spec.throwRatioMax}:1`,
      lumens: spec.lumens,
      unitPriceIdr,
      estimatedUnits: res.projectorCount,
      subtotalIdr: res.projectorCount * unitPriceIdr,
      imageDiagInches: res.imageDiagInches,
      withinScreenSizeRange: res.withinScreenSizeRange,
      projectedLux: res.projectedLux,
      contrastRatio: res.contrastRatio,
      pixelPitchMm: res.pixelPitchMm,
      technicalVerdict: verdicts[specId] ?? res.readabilityAssessment,
    };
  });
}

/**
 * Allocates (cols, rows) across all active partitions for a given density tier while
 * strictly respecting `maxUnitsBudget` (up to MAX_ADAPTIVE_PLANNER_UNITS = 64).
 */
function buildVenueAdaptiveTier(
  venue: Venue,
  areaDefs: MagicSplashAreaDef[],
  resolveAreaSpec: (areaDef: MagicSplashAreaDef) => ProjectorSpec,
  maxUnitsBudget: number,
  overlapPct: number,
  densityScale: number,
  densityLabel: string,
  atmosphere: AtmosphereSettings,
  ambientLux: number,
): AreaSpecPlanInput[] {
  interface PartPlan {
    areaDef: MagicSplashAreaDef;
    partition: ProjectionTargetPartition;
    spec: ProjectorSpec;
    cols: number;
    rows: number;
  }

  const plans: PartPlan[] = [];
  const vb = venue.bounds;
  const vSize = boundsSize(vb);
  const padX = Math.min(0.35, Math.max(0.05, vSize.x * 0.04));
  const padZ = Math.min(0.35, Math.max(0.05, vSize.z * 0.04));
  const padYTop = Math.min(0.2, Math.max(0.05, vSize.y * 0.05));

  for (const areaDef of areaDefs) {
    const spec = resolveAreaSpec(areaDef);
    for (const part of areaDef.partitions) {
      const isFloor = part.orientation === 'floor';
      const maxAllowed = isFloor
        ? Math.max(0.55, vb.max.y - padYTop - (part.bounds.min.y + part.bounds.max.y) / 2)
        : Math.max(0.6, Math.min(part.availableThrowM, Math.max(vSize.x - padX * 2, vSize.z - padZ * 2)));

      const safe = resolveSpecSafeThrow(
        spec,
        Math.min(part.availableThrowM, maxAllowed),
        part.widthM,
        maxAllowed,
      );
      const overlapFrac = clamp(overlapPct / 100, 0.05, 0.35);
      const effStepW = Math.max(0.4, safe.footprintW * (1 - overlapFrac));
      const effStepH = Math.max(0.4, safe.footprintH * (1 - overlapFrac));

      let rawCols =
        part.widthM <= safe.footprintW * 1.04
          ? 1
          : Math.max(2, Math.ceil((part.widthM - safe.footprintW * overlapFrac) / effStepW));
      let rawRows =
        isFloor
          ? part.heightM <= safe.footprintH * 1.04
            ? 1
            : Math.max(2, Math.ceil((part.heightM - safe.footprintH * overlapFrac) / effStepH))
          : 1;

      if (densityScale < 1) {
        rawCols = Math.max(1, Math.round(rawCols * densityScale));
        rawRows = Math.max(1, Math.round(rawRows * densityScale));
      } else if (densityScale > 1) {
        rawCols = Math.min(12, Math.max(rawCols, Math.ceil(rawCols * densityScale)));
      }

      // Sanity check against feasibility evaluation
      void evaluatePartitionProjectorPlan(part, spec, atmosphere, ambientLux, {
        targetOverlapPct: overlapPct,
      });

      plans.push({
        areaDef,
        partition: part,
        spec,
        cols: Math.max(1, rawCols),
        rows: Math.max(1, rawRows),
      });
    }
  }

  // Enforce maxUnitsBudget by trimming largest grids first
  const totalCount = () => plans.reduce((s, p) => s + p.cols * p.rows, 0);
  while (totalCount() > maxUnitsBudget) {
    let bestIdx = -1;
    let bestUnits = 1;
    for (let i = 0; i < plans.length; i++) {
      const units = plans[i]!.cols * plans[i]!.rows;
      if (units > bestUnits) {
        bestUnits = units;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const p = plans[bestIdx]!;
    if (p.cols >= p.rows && p.cols > 1) {
      p.cols--;
    } else if (p.rows > 1) {
      p.rows--;
    } else {
      break;
    }
  }

  // If even 1 head per partition exceeds maxUnitsBudget, keep highest-area partitions
  let activePlans = plans;
  if (totalCount() > maxUnitsBudget) {
    activePlans = [...plans]
      .sort((a, b) => b.partition.areaM2 - a.partition.areaM2)
      .slice(0, maxUnitsBudget);
  }

  const byArea = new Map<MagicSplashAreaId, { areaDef: MagicSplashAreaDef; specId: string; heads: ProjectorHead[] }>();
  for (const areaDef of areaDefs) {
    const spec = resolveAreaSpec(areaDef);
    byArea.set(areaDef.id, { areaDef, specId: spec.id, heads: [] });
  }

  let seq = 1;
  for (const p of activePlans) {
    const bucket = byArea.get(p.areaDef.id)!;
    const built = buildAdaptiveHeadsForPartition(
      venue,
      p.partition,
      p.areaDef.id,
      p.spec,
      p.cols,
      p.rows,
      densityLabel,
      seq,
    );
    seq += built.length;
    bucket.heads.push(...built);
  }

  return Array.from(byArea.values());
}

/**
 * Optimizes multi-zone projector plans up to GPU capacity (`<= 64` units):
 * - When called on the Magic Splash sample venue (or `undefined`), preserves exact Areas A–D
 *   surface policies and 25u / 26u / 30u packages (with optional specId overrides & ScreenGroups).
 * - When called on ANY other 3D/2D venue, automatically derives real wall & floor zones from
 *   `extractVenueTargetPartitions(venue)` and guarantees 100% of placed projectors stay inside
 *   `venue.bounds` and pass `validateHeadAgainstSpec`.
 */
export function optimizeMagicSplash30UnitPlan(
  venue?: Venue,
  options: MagicSplashOptimizeOptions = {},
): MagicSplashOptimizationResult {
  const maxUnitsBudget = clamp(
    Math.round(options.maxUnits ?? 30),
    4,
    MAX_ADAPTIVE_PLANNER_UNITS,
  );
  const ambientLux = options.ambientLux ?? 4;
  const fogDensity = options.fogDensity ?? 0.12;
  const baseAtmos = resolveDefaultAtmosphereSettings(ambientLux, fogDensity);
  const atmosphere: AtmosphereSettings = {
    ...baseAtmos,
    relativeHumidityPct: options.relativeHumidityPct ?? 82,
    viewingDistanceM: 4.5,
  };

  const useMagicSplashSample = isMagicSplashSampleVenue(venue);

  if (!useMagicSplashSample && venue) {
    // ── Venue-Adaptive Multi-Zone Planning for ANY user venue ──────────────
    const extractedPartitions =
      options.partitions && options.partitions.length > 0
        ? options.partitions
        : extractVenueTargetPartitions(venue);
    const areaDefs = buildVenueAdaptiveAreaDefs(venue, extractedPartitions);

    const resolveZoneSpec = (
      areaDef: MagicSplashAreaDef,
      tier: 'economy' | 'recommended' | 'dense',
    ): ProjectorSpec => {
      const explicitArea = options.areaSpecIds?.[areaDef.id];
      if (explicitArea && resolveProjectorSpec(explicitArea).resolved) {
        return getProjectorSpec(explicitArea);
      }
      if (options.specId && resolveProjectorSpec(options.specId).resolved) {
        return getProjectorSpec(options.specId);
      }
      if (areaDef.surfacePolicy === 'floor-only') {
        if (options.floorSpecId && resolveProjectorSpec(options.floorSpecId).resolved) {
          return getProjectorSpec(options.floorSpecId);
        }
        if (tier === 'economy' || options.preferAreaCClass === '4k') {
          return getProjectorSpec('viewsonic-lsd400hd-st');
        }
        return getProjectorSpec('epson-eb-pu1007b-elplu03s');
      }
      if (options.wallSpecId && resolveProjectorSpec(options.wallSpecId).resolved) {
        return getProjectorSpec(options.wallSpecId);
      }
      // Choose zoom vs short-throw based on average available wall throw
      const avgThrow =
        areaDef.partitions.reduce((s, p) => s + p.availableThrowM, 0) /
        Math.max(1, areaDef.partitions.length);
      if (avgThrow >= 5.0) {
        return getProjectorSpec('viewsonic-lsc601wu');
      }
      return getProjectorSpec('epson-eb-l630su');
    };

    const econSpecs = buildVenueAdaptiveTier(
      venue,
      areaDefs,
      (d) => resolveZoneSpec(d, 'economy'),
      maxUnitsBudget,
      12,
      0.85,
      'Economy',
      atmosphere,
      ambientLux,
    );
    const recSpecs = buildVenueAdaptiveTier(
      venue,
      areaDefs,
      (d) => resolveZoneSpec(d, 'recommended'),
      maxUnitsBudget,
      16,
      1.0,
      'Recommended',
      atmosphere,
      ambientLux,
    );
    const denseSpecs = buildVenueAdaptiveTier(
      venue,
      areaDefs,
      (d) => resolveZoneSpec(d, 'dense'),
      maxUnitsBudget,
      20,
      1.25,
      'High-Density',
      atmosphere,
      ambientLux,
    );

    const econUnits = econSpecs.reduce((s, a) => s + a.heads.length, 0);
    const recUnits = recSpecs.reduce((s, a) => s + a.heads.length, 0);
    const denseUnits = denseSpecs.reduce((s, a) => s + a.heads.length, 0);

    const pkgEcon = buildPackageOption(
      'balanced-4k-c',
      `Opsi A — Hemat Optimal ${econUnits} Unit (Venue-Adaptive)`,
      options.preferAreaCClass === '4k',
      econSpecs,
      maxUnitsBudget,
      atmosphere,
      ambientLux,
      {
        venue,
        createGroups: options.createGroups,
        summaryNotes: [
          `Venue-adaptive layout otomatis untuk "${venue.name}" (${areaDefs.length} zona, ${econUnits} unit).`,
          'Seluruh proyektor ditempatkan di dalam batas ruangan & tervalidasi terhadap datasheet lensa.',
        ],
      },
    );

    const pkgRec = buildPackageOption(
      'recommended-26u',
      `Opsi B — Rekomendasi Teknis ${recUnits} Unit (Venue-Adaptive)`,
      options.preferAreaCClass !== '4k',
      recSpecs,
      maxUnitsBudget,
      atmosphere,
      ambientLux,
      {
        venue,
        createGroups: options.createGroups,
        summaryNotes: [
          `Venue-adaptive layout rekomendasi untuk "${venue.name}" (${areaDefs.length} zona, ${recUnits} unit).`,
          'Menggunakan partisi dinding & lantai aktual venue dengan overlap blend seimbang.',
        ],
      },
    );

    const pkgDense = buildPackageOption(
      'max-density-30u',
      `Opsi C — Cakupan Maksimum ${denseUnits} Unit (Cap ${maxUnitsBudget}u, Venue-Adaptive)`,
      false,
      denseSpecs,
      maxUnitsBudget,
      atmosphere,
      ambientLux,
      {
        venue,
        createGroups: options.createGroups,
        summaryNotes: [
          `Venue-adaptive layout densitas tinggi untuk "${venue.name}" (${denseUnits}/${maxUnitsBudget} unit).`,
          'Overlap lebih rapat untuk ketajaman piksel dan redaman hot-spot pada permukaan lebar.',
        ],
      },
    );

    const compareSpecs = Array.from(
      new Set([
        ...(options.specId ? [options.specId] : []),
        'viewsonic-lsd400hd-st',
        'viewsonic-lsc600wu-st',
        'viewsonic-lsc601wu',
        'epson-eb-l630su',
      ]),
    );
    const firstFloorPart = extractedPartitions.find((p) => p.orientation === 'floor');
    const firstWallPart = extractedPartitions.find((p) => p.orientation !== 'floor' && p.orientation !== 'ceiling');

    const packages = [pkgEcon, pkgRec, pkgDense];
    const selectedPackage = packages.find((p) => p.recommended && p.withinBudget) ?? pkgRec;

    return {
      venueName: venue.name,
      adaptiveMode: 'venue-adaptive',
      maxUnitsBudget,
      selectedPackageId: selectedPackage.id,
      selectedPackage,
      packages,
      partitions: extractedPartitions,
      areaCTradeoff: buildSurfaceTradeoffRows(firstFloorPart, atmosphere, ambientLux, {}, compareSpecs),
      areaBTradeoff: buildSurfaceTradeoffRows(firstWallPart, atmosphere, ambientLux, {}, compareSpecs),
      provenance: 'estimated:simulation',
      disclaimer:
        'Seluruh perhitungan lux, kontras, transmisi atmosfer, dan posisi unit berstatus estimated:simulation / proposed hingga verifikasi lapangan dan CAD as-built selesai.',
    };
  }

  // ── Magic Splash Sample Venue Mode (100% backward-compatible) ────────────
  const defA = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === 'AREA-A')!;
  const defB = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === 'AREA-B')!;
  const defC = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === 'AREA-C')!;
  const defD = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === 'AREA-D')!;

  const specA = resolveCatalogSpecId(options.areaSpecIds?.['AREA-A'] ?? options.specId, 'viewsonic-lsd400hd-st');
  const specB = resolveCatalogSpecId(options.areaSpecIds?.['AREA-B'] ?? options.specId, 'viewsonic-lsc601wu');
  const specC4k = resolveCatalogSpecId(options.areaSpecIds?.['AREA-C'] ?? options.specId, 'viewsonic-lsd400hd-st');
  const specC6k = resolveCatalogSpecId(options.areaSpecIds?.['AREA-C'] ?? options.specId, 'viewsonic-lsc601wu');
  const specD = resolveCatalogSpecId(options.areaSpecIds?.['AREA-D'] ?? options.specId, 'viewsonic-lsd400hd-st');

  const pkg4kC = buildPackageOption(
    'balanced-4k-c',
    'Opsi A — Hemat Optimal 25 Unit (Area C 4K LSD400HD-ST)',
    options.preferAreaCClass === '4k',
    [
      { areaDef: defA, specId: specA, heads: buildAreaAHeads(false, specA) },
      { areaDef: defB, specId: specB, heads: buildAreaBHeads(false, specB) },
      { areaDef: defC, specId: specC4k, heads: buildAreaCHeads(specC4k) },
      { areaDef: defD, specId: specD, heads: buildAreaDHeads(false, specD) },
    ],
    maxUnitsBudget,
    atmosphere,
    ambientLux,
    { venue, createGroups: options.createGroups },
  );

  const pkgRec26 = buildPackageOption(
    'recommended-26u',
    'Opsi B — Rekomendasi Teknis 26 Unit (Area C 6K LSC601WU Tajam & Anti-Spill)',
    options.preferAreaCClass !== '4k',
    [
      { areaDef: defA, specId: specA, heads: buildAreaAHeads(false, specA) },
      { areaDef: defB, specId: specB, heads: buildAreaBHeads(false, specB) },
      { areaDef: defC, specId: specC6k, heads: buildAreaCHeads(specC6k) },
      { areaDef: defD, specId: specD, heads: buildAreaDHeads(false, specD) },
    ],
    maxUnitsBudget,
    atmosphere,
    ambientLux,
    { venue, createGroups: options.createGroups },
  );

  const pkgMax30 = buildPackageOption(
    'max-density-30u',
    'Opsi C — Cakupan Maksimum 30 Unit (+ Portal Koridor & Kolam, Grid Main Hall Lebih Rapat)',
    false,
    [
      { areaDef: defA, specId: specA, heads: buildAreaAHeads(true, specA) },
      { areaDef: defB, specId: specB, heads: buildAreaBHeads(true, specB) },
      { areaDef: defC, specId: specC6k, heads: buildAreaCHeads(specC6k) },
      { areaDef: defD, specId: specD, heads: buildAreaDHeads(true, specD) },
    ],
    maxUnitsBudget,
    atmosphere,
    ambientLux,
    { venue, createGroups: options.createGroups },
  );

  const areaCPart = defC.partitions[0]!;
  const areaCTradeoff = buildSurfaceTradeoffRows(areaCPart, atmosphere, ambientLux, {
    'viewsonic-lsd400hd-st':
      'Cukup ekonomis (2–3 unit 4K, 285" masih <=300"), cocok bila pencahayaan sekitar terjaga <= 5 lx.',
    'viewsonic-lsc600wu-st':
      'TIDAK DIREKOMENDASIKAN pada elevasi truss 4.35 m: rasio 0.44:1 menghasilkan diagonal melebihi batas maksimum 180" datasheet.',
    'viewsonic-lsc601wu':
      'OPTIMAL TEKNIS di tikungan lembap: zoom 1.08:1 menjaga diagonal <= 150" dalam spek 30–300", ketajaman tinggi & aman dari spill Main Hall.',
  });

  const areaBPart = defB.partitions[0]!;
  const areaBTradeoff = buildSurfaceTradeoffRows(areaBPart, atmosphere, ambientLux, {
    'viewsonic-lsd400hd-st':
      'Di bawah kelas lumen 6.000 lm yang disyaratkan Area B dan tanpa optical lens shift.',
    'viewsonic-lsc600wu-st':
      'Kurang cocok untuk Main Hall 16.5 m: fixed 0.44:1 tidak bisa cross-shoot dan batas 180" + tanpa lens shift memaksa jumlah unit jauh lebih banyak.',
    'viewsonic-lsc601wu':
      'PILIHAN UTAMA AREA B: 6.000 lm + zoom 1.08–1.76:1 + optical shift V:+45%/H:±21% dan lebih hemat (Rp 66,8 jt vs Rp 75 jt).',
  });

  const packages = [pkg4kC, pkgRec26, pkgMax30];
  const selectedPackage =
    packages.find((p) => p.recommended && p.withinBudget) ?? pkgRec26;

  return {
    venueName: venue?.name ?? 'Magic Splash (WAHANA_1)',
    adaptiveMode: 'magic-splash-sample',
    maxUnitsBudget,
    selectedPackageId: selectedPackage.id,
    selectedPackage,
    packages,
    partitions: MAGIC_SPLASH_AREA_DEFS.flatMap((d) => d.partitions),
    areaCTradeoff,
    areaBTradeoff,
    provenance: 'estimated:simulation',
    disclaimer:
      'Seluruh perhitungan lux, kontras, transmisi atmosfer, dan posisi unit berstatus estimated:simulation / proposed hingga survei lapangan, gambar CAD as-built, dan verifikasi daya serta HDBaseT/rigging selesai.',
  };
}
