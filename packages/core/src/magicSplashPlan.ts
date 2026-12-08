import { resolveDefaultAtmosphereSettings } from './atmosphere';
import { getProjectorSpec, hydrateProjectorHead, validateHeadAgainstSpec } from './catalog';
import {
  evaluatePartitionProjectorPlan,
  type PartitionProjectorPlanResult,
} from './feasibility';
import { measureHead } from './optics';
import { evaluatePointVisibilityCpu, type PointVisibilityResult } from './photometrics';
import type {
  AtmosphereSettings,
  PartitionOrientation,
  ProjectionTargetPartition,
  ProjectorHead,
  Venue,
} from './types';

export type MagicSplashAreaId = 'AREA-A' | 'AREA-B' | 'AREA-C' | 'AREA-D';

export type MagicSplashSurfacePolicy = 'walls+floor' | 'walls-only' | 'floor-only';

export type MagicSplashPackageId = 'balanced-4k-c' | 'recommended-26u' | 'max-density-30u';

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
  headChecks: MagicSplashPlacedHeadCheck[];
  scenarioMatrix: MagicSplashScenarioOutcome[];
  summaryNotes: string[];
}

export interface MagicSplashOptimizationResult {
  venueName: string;
  maxUnitsBudget: number;
  selectedPackageId: MagicSplashPackageId;
  selectedPackage: MagicSplashPackageOption;
  packages: MagicSplashPackageOption[];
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
 * Authoritative Magic Splash Areas A–D matching owner floor-plan annotation
 * (`DENAH WAHANA SKALA 1:300`) aligned to `WAHANA_1.fbx` 1:1 meter coordinates:
 * - AREA-A (Yellow): Corridor Sektor E (Walls North + South + Floor overhead nadir), 4,000 lm
 * - AREA-B (Blue): Main Hall Sektor B+C (Walls ONLY — West, East, South return), 6,000 lm
 * - AREA-C (Magenta): Corner Bend Sektor D (Floor ONLY overhead nadir), 4K vs 6K optimized
 * - AREA-D (Green): Kolam Hologram Sektor A (Walls ONLY Left + Right, 9 m), 4,000 lm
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

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

interface AreaSpecPlanInput {
  areaId: MagicSplashAreaId;
  specId: string;
  heads: ProjectorHead[];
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
}): ProjectorHead {
  const spec = getProjectorSpec(opts.specId);
  return hydrateProjectorHead({
    id: opts.id,
    name: opts.name,
    specId: spec.id,
    groupId: '',
    sectorId: opts.areaId.toLowerCase(),
    power: true,
    beamPreview: true,
    position: opts.position,
    mountMode: opts.mountMode,
    yawDeg: opts.yawDeg,
    pitchDeg: opts.mountMode === 'nadir' ? -90 : opts.pitchDeg,
    rollDeg: opts.rollDeg ?? 0,
    throwRatio: opts.throwRatio,
    vShiftPct: opts.vShiftPct ?? 0,
    hShiftPct: opts.hShiftPct ?? 0,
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

function buildAreaAHeads(includeWestEnd: boolean): ProjectorHead[] {
  const heads: ProjectorHead[] = [];
  const xWallStops = [23.2, 27.6, 32.0, 36.4];
  xWallStops.forEach((x, idx) => {
    heads.push(
      makeHead({
        id: `ms-a-north-${idx + 1}`,
        name: `AREA-A North Wall ${idx + 1} (Proposed)`,
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-A',
        targetSurface: 'North Corridor Wall',
        position: { x, y: 3.45, z: -102.25 },
        mountMode: 'wall',
        yawDeg: 0,
        pitchDeg: -14,
        throwRatio: 0.5,
        artworkName: `A_North_${idx + 1}.png`,
      }),
    );
    heads.push(
      makeHead({
        id: `ms-a-south-${idx + 1}`,
        name: `AREA-A South Wall ${idx + 1} (Proposed)`,
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-A',
        targetSurface: 'South Corridor Wall',
        position: { x, y: 3.45, z: -100.65 },
        mountMode: 'wall',
        yawDeg: 180,
        pitchDeg: -14,
        throwRatio: 0.5,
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
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-A',
        targetSurface: 'Corridor Floor (Nadir)',
        position: { x, y: 3.25, z: -101.46 },
        mountMode: 'nadir',
        yawDeg: 90,
        pitchDeg: -90,
        throwRatio: 0.5,
        artworkName: `A_Floor_${idx + 1}.png`,
      }),
    );
  });

  if (includeWestEnd) {
    heads.push(
      makeHead({
        id: 'ms-a-west-end-1',
        name: 'AREA-A West End Portal (Proposed)',
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-A',
        targetSurface: 'West Portal Wall',
        position: { x: 22.8, y: 3.35, z: -101.46 },
        mountMode: 'wall',
        yawDeg: 90,
        pitchDeg: -14,
        throwRatio: 0.5,
        artworkName: 'A_West_Portal.png',
      }),
    );
  }

  return heads;
}

function buildAreaBHeads(highDensity: boolean): ProjectorHead[] {
  const heads: ProjectorHead[] = [];
  const zWestStops = highDensity ? [-89.5, -82.5, -75.5, -69.5] : [-88.0, -79.5, -71.0];
  const zEastStops = highDensity ? [-89.5, -82.5, -75.5, -69.5] : [-88.0, -79.5, -71.0];

  zWestStops.forEach((z, idx) => {
    heads.push(
      makeHead({
        id: `ms-b-west-${idx + 1}`,
        name: `AREA-B Main Hall West ${idx + 1} (Proposed)`,
        specId: 'viewsonic-lsc601wu',
        areaId: 'AREA-B',
        targetSurface: 'Main Hall West Wall (Wall-Only)',
        position: { x: 48.8, y: 4.15, z },
        mountMode: 'wall',
        yawDeg: 90,
        pitchDeg: -10,
        throwRatio: highDensity ? 1.45 : 1.4,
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
        specId: 'viewsonic-lsc601wu',
        areaId: 'AREA-B',
        targetSurface: 'Main Hall East Wall (Wall-Only)',
        position: { x: 48.6, y: 4.15, z },
        mountMode: 'wall',
        yawDeg: -90,
        pitchDeg: -10,
        throwRatio: highDensity ? 1.45 : 1.42,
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
        specId: 'viewsonic-lsc601wu',
        areaId: 'AREA-B',
        targetSurface: 'Main Hall South Bulkhead Wall (Wall-Only)',
        position: { x, y: 4.15, z: -72.6 },
        mountMode: 'wall',
        yawDeg: 180,
        pitchDeg: -10,
        throwRatio: 1.42,
        vShiftPct: 0,
        artworkName: `B_South_Return_${idx + 1}.png`,
      }),
    );
  });

  return heads;
}

function buildAreaCHeads(specId: 'viewsonic-lsd400hd-st' | 'viewsonic-lsc601wu'): ProjectorHead[] {
  if (specId === 'viewsonic-lsd400hd-st') {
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

  // 3 × 6K LSC601WU Zoom nadir at truss Y=4.35 (3.35 m throw, TR 1.08 -> 3.10×1.94 m, 144" <= 300")
  return [
    { x: 42.2, z: -101.6 },
    { x: 44.8, z: -99.1 },
    { x: 47.4, z: -96.6 },
  ].map((pt, idx) =>
    makeHead({
      id: `ms-c-floor-${idx + 1}`,
      name: `AREA-C Corner Floor ${idx + 1} Nadir 6K (Proposed)`,
      specId: 'viewsonic-lsc601wu',
      areaId: 'AREA-C',
      targetSurface: 'Corner Bend Floor (Floor-Only)',
      position: { x: pt.x, y: 4.35, z: pt.z },
      mountMode: 'nadir',
      yawDeg: 45,
      pitchDeg: -90,
      throwRatio: 1.08,
      artworkName: `C_Bend_Floor_${idx + 1}.png`,
    }),
  );
}

function buildAreaDHeads(includePortalArch: boolean): ProjectorHead[] {
  const heads: ProjectorHead[] = [
    makeHead({
      id: 'ms-d-left-1',
      name: 'AREA-D Kolam Left Wall 1 (Proposed)',
      specId: 'viewsonic-lsd400hd-st',
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Left Wall (Wall-Only)',
      position: { x: 51.05, y: 3.65, z: -63.1 },
      mountMode: 'wall',
      yawDeg: 90,
      pitchDeg: -16,
      throwRatio: 0.5,
      artworkName: 'D_Kolam_Left_1.png',
    }),
    makeHead({
      id: 'ms-d-left-2',
      name: 'AREA-D Kolam Left Wall 2 (Proposed)',
      specId: 'viewsonic-lsd400hd-st',
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Left Wall (Wall-Only)',
      position: { x: 51.05, y: 3.65, z: -58.9 },
      mountMode: 'wall',
      yawDeg: 90,
      pitchDeg: -16,
      throwRatio: 0.5,
      artworkName: 'D_Kolam_Left_2.png',
    }),
    makeHead({
      id: 'ms-d-right-1',
      name: 'AREA-D Kolam Right Wall 1 (Proposed)',
      specId: 'viewsonic-lsd400hd-st',
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Right Wall (Wall-Only)',
      position: { x: 55.65, y: 3.65, z: -63.1 },
      mountMode: 'wall',
      yawDeg: -90,
      pitchDeg: -16,
      throwRatio: 0.5,
      artworkName: 'D_Kolam_Right_1.png',
    }),
    makeHead({
      id: 'ms-d-right-2',
      name: 'AREA-D Kolam Right Wall 2 (Proposed)',
      specId: 'viewsonic-lsd400hd-st',
      areaId: 'AREA-D',
      targetSurface: 'Kolam Hologram Right Wall (Wall-Only)',
      position: { x: 55.65, y: 3.65, z: -58.9 },
      mountMode: 'wall',
      yawDeg: -90,
      pitchDeg: -16,
      throwRatio: 0.5,
      artworkName: 'D_Kolam_Right_2.png',
    }),
  ];

  if (includePortalArch) {
    heads.push(
      makeHead({
        id: 'ms-d-left-3',
        name: 'AREA-D Kolam Center Seam Reinforcement (Proposed)',
        specId: 'viewsonic-lsd400hd-st',
        areaId: 'AREA-D',
        targetSurface: 'Kolam Hologram Center Left Wall (Wall-Only)',
        position: { x: 51.05, y: 3.55, z: -61.0 },
        mountMode: 'wall',
        yawDeg: 90,
        pitchDeg: -16,
        throwRatio: 0.5,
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
  venue?: Venue,
): MagicSplashPackageOption {
  const allHeads = areaSpecs.flatMap((a) => a.heads);
  const specMap = new Map<string, { specId: string; model: string; units: number; unitPriceIdr: number; powerWattsEach: number }>();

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
    const def = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === item.areaId)!;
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
    const fallbackThrowM = h.mountMode === 'nadir' ? 2.5 : 3.2;
    const aspect = Math.max(0.5, h.resX / Math.max(1, h.resY));
    const tel = venue ? measureHead(h, venue) : null;
    const axialThrowM = tel ? tel.axialThrowM : fallbackThrowM;
    const beamWidthM = tel ? tel.beamWidthM : round2(axialThrowM / Math.max(0.2, h.throwRatio));
    const beamHeightM = tel ? tel.beamHeightM : round2(beamWidthM / aspect);

    const specCheck = validateHeadAgainstSpec(h.specId, h.throwRatio, h.vShiftPct, h.hShiftPct, {
      beamWidthM,
      beamHeightM,
    });
    let occlusionCheck: PointVisibilityResult | undefined;
    if (venue && tel) {
      const dx = tel.hitPoint.x - h.position.x;
      const dy = tel.hitPoint.y - h.position.y;
      const dz = tel.hitPoint.z - h.position.z;
      const len = Math.max(1e-4, Math.hypot(dx, dy, dz));
      const hitNormal = { x: -dx / len, y: -dy / len, z: -dz / len };
      occlusionCheck = evaluatePointVisibilityCpu(tel.hitPoint, hitNormal, h, venue);
    }
    return {
      headId: h.id,
      areaId: (h.sectorId?.toUpperCase() as MagicSplashAreaId) ?? 'AREA-A',
      validAgainstSpec: specCheck.valid,
      specIssues: specCheck.issues,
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
        const def = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === item.areaId)!;
        const spec = getProjectorSpec(item.specId);
        const evals = def.partitions.map((p) =>
          evaluatePartitionProjectorPlan(p, spec, scAtmos, sc.ambientLux, {
            targetOverlapPct: p.targetOverlapPct,
            viewingDistanceM: 4.5,
          }),
        );
        const avgLux = round1(evals.reduce((s, r) => s + r.projectedLux, 0) / Math.max(1, evals.length));
        const worstCr = round1(Math.min(...evals.map((r) => r.contrastRatio)));
        const transmissionPct = round1(Math.min(...evals.map((r) => r.transmissionPct)));
        const grade = evals.reduce<PartitionProjectorPlanResult['grade']>(
          (w, r) => (r.contrastRatio < 7 ? 'unreadable-fail' : r.contrastRatio < 15 && w !== 'unreadable-fail' ? 'basic-marginal' : w),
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
    headChecks,
    scenarioMatrix,
    summaryNotes: [
      'AREA-A (Kuning) memakai ViewSonic LSD400HD-ST 4.000 lm (dinding utara/selatan + lantai nadir -90°).',
      'AREA-B (Biru) memakai ViewSonic LSC601WU 6.000 lm zoom 1.08–1.76:1 khusus dinding (0 proyektor lantai).',
      'AREA-D (Hijau) memakai ViewSonic LSD400HD-ST 4.000 lm khusus dinding kiri & kanan Kolam Hologram.',
      `Semua ${allHeads.length} unit ditandai status "proposed" hingga verifikasi lapangan / CAD final selesai.`,
    ],
  };
}

function buildSurfaceTradeoffRows(
  partition: ProjectionTargetPartition,
  atmosphere: AtmosphereSettings,
  ambientLux: number,
  verdicts: Record<string, string>,
): MagicSplashModelTradeoffRow[] {
  return (['viewsonic-lsd400hd-st', 'viewsonic-lsc600wu-st', 'viewsonic-lsc601wu'] as const).map(
    (specId) => {
      const spec = getProjectorSpec(specId);
      const res = evaluatePartitionProjectorPlan(partition, spec, atmosphere, ambientLux, {
        targetOverlapPct: partition.targetOverlapPct,
        viewingDistanceM: 4.5,
      });
      const unitPriceIdr = MAGIC_SPLASH_VIEWSONIC_PRICES_IDR[specId] ?? 0;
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
    },
  );
}

/**
 * Optimizes Magic Splash Areas A–D across the exact 3 ViewSonic PDF projector specs
 * strictly respecting surface policies (A: wall+floor, B: wall-only, C: floor-only, D: wall-only)
 * and total fleet cap (`<= 30` units default).
 */
export function optimizeMagicSplash30UnitPlan(
  venue?: Venue,
  options: {
    maxUnits?: number;
    preferAreaCClass?: 'auto' | '4k' | '6k';
    ambientLux?: number;
    fogDensity?: number;
    relativeHumidityPct?: number;
  } = {},
): MagicSplashOptimizationResult {
  const maxUnitsBudget = Math.max(20, Math.min(30, Math.round(options.maxUnits ?? 30)));
  const ambientLux = options.ambientLux ?? 4;
  const fogDensity = options.fogDensity ?? 0.12;
  const baseAtmos = resolveDefaultAtmosphereSettings(ambientLux, fogDensity);
  const atmosphere: AtmosphereSettings = {
    ...baseAtmos,
    relativeHumidityPct: options.relativeHumidityPct ?? 82,
    viewingDistanceM: 4.5,
  };

  const pkg4kC = buildPackageOption(
    'balanced-4k-c',
    'Opsi A — Hemat Optimal 25 Unit (Area C 4K LSD400HD-ST)',
    options.preferAreaCClass === '4k',
    [
      { areaId: 'AREA-A', specId: 'viewsonic-lsd400hd-st', heads: buildAreaAHeads(false) },
      { areaId: 'AREA-B', specId: 'viewsonic-lsc601wu', heads: buildAreaBHeads(false) },
      { areaId: 'AREA-C', specId: 'viewsonic-lsd400hd-st', heads: buildAreaCHeads('viewsonic-lsd400hd-st') },
      { areaId: 'AREA-D', specId: 'viewsonic-lsd400hd-st', heads: buildAreaDHeads(false) },
    ],
    maxUnitsBudget,
    atmosphere,
    ambientLux,
    venue,
  );

  const pkgRec26 = buildPackageOption(
    'recommended-26u',
    'Opsi B — Rekomendasi Teknis 26 Unit (Area C 6K LSC601WU Tajam & Anti-Spill)',
    options.preferAreaCClass !== '4k',
    [
      { areaId: 'AREA-A', specId: 'viewsonic-lsd400hd-st', heads: buildAreaAHeads(false) },
      { areaId: 'AREA-B', specId: 'viewsonic-lsc601wu', heads: buildAreaBHeads(false) },
      { areaId: 'AREA-C', specId: 'viewsonic-lsc601wu', heads: buildAreaCHeads('viewsonic-lsc601wu') },
      { areaId: 'AREA-D', specId: 'viewsonic-lsd400hd-st', heads: buildAreaDHeads(false) },
    ],
    maxUnitsBudget,
    atmosphere,
    ambientLux,
    venue,
  );

  const pkgMax30 = buildPackageOption(
    'max-density-30u',
    'Opsi C — Cakupan Maksimum 30 Unit (+ Portal Koridor & Kolam, Grid Main Hall Lebih Rapat)',
    false,
    [
      { areaId: 'AREA-A', specId: 'viewsonic-lsd400hd-st', heads: buildAreaAHeads(true) },
      { areaId: 'AREA-B', specId: 'viewsonic-lsc601wu', heads: buildAreaBHeads(true) },
      { areaId: 'AREA-C', specId: 'viewsonic-lsc601wu', heads: buildAreaCHeads('viewsonic-lsc601wu') },
      { areaId: 'AREA-D', specId: 'viewsonic-lsd400hd-st', heads: buildAreaDHeads(true) },
    ],
    maxUnitsBudget,
    atmosphere,
    ambientLux,
    venue,
  );

  const areaCPart = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === 'AREA-C')!.partitions[0]!;
  const areaCTradeoff = buildSurfaceTradeoffRows(areaCPart, atmosphere, ambientLux, {
    'viewsonic-lsd400hd-st':
      'Cukup ekonomis (2–3 unit 4K, 285" masih <=300"), cocok bila pencahayaan sekitar terjaga <= 5 lx.',
    'viewsonic-lsc600wu-st':
      'TIDAK DIREKOMENDASIKAN pada elevasi truss 4.35 m: rasio 0.44:1 menghasilkan diagonal melebihi batas maksimum 180" datasheet.',
    'viewsonic-lsc601wu':
      'OPTIMAL TEKNIS di tikungan lembap: zoom 1.08:1 menjaga diagonal <= 150" dalam spek 30–300", ketajaman tinggi & aman dari spill Main Hall.',
  });

  const areaBPart = MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === 'AREA-B')!.partitions[0]!;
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
    maxUnitsBudget,
    selectedPackageId: selectedPackage.id,
    selectedPackage,
    packages,
    areaCTradeoff,
    areaBTradeoff,
    provenance: 'estimated:simulation',
    disclaimer:
      'Seluruh perhitungan lux, kontras, transmisi atmosfer, dan posisi unit berstatus estimated:simulation / proposed hingga survei lapangan, gambar CAD as-built, dan verifikasi daya serta HDBaseT/rigging selesai.',
  };
}
