export type Vec3 = { x: number; y: number; z: number };

export type LayerRole = 'receiver' | 'truss' | 'occluder' | 'excluded';

export type SoftEdgeCurve = 'linear' | 'gamma22' | 's-curve';

export type PlayDockStep =
  | 'outputs'
  | 'surfaces'
  | 'input'
  | 'soft-edge'
  | 'masks'
  | 'show';

export type CameraMode = 'free-3d' | 'top-ortho' | 'section' | 'walkthrough';

export type DisplayUnit = 'm' | 'mm';

export type FixtureKind =
  | 'led-par'
  | 'led-panel'
  | 'fountain-wash'
  | 'moving-head'
  | 'fog-machine';

export interface Box3Bounds {
  min: Vec3;
  max: Vec3;
}

export interface VenueLayer {
  id: string;
  name: string;
  role: LayerRole;
  visible: boolean;
  bounds: Box3Bounds;
  triangleCount: number;
}

export interface RiggingTruss {
  id: string;
  name: string;
  axis: 'x' | 'z';
  position: Vec3;
  spanLength: number;
  yBottom: number; // Bottom chord elevation (m)
  yRig: number; // Recommended projector mount elevation (yBottom - bracketDrop)
  sectorId?: string;
}

export interface SoffitObstacle {
  id: string;
  name: string;
  bounds: Box3Bounds;
  undersideY: number;
}

export interface Venue {
  id: string;
  name: string;
  fileName: string;
  sourceUnit: 'm' | 'cm' | 'mm';
  scaleFactor: number; // Auto-normalized so 1 unit = 1 real-world meter
  reflectance: number; // 0..1 (e.g. 0.60 Base Clay, 0.35 Concrete)
  bounds: Box3Bounds;
  layers: VenueLayer[];
  trusses: RiggingTruss[];
  soffits: SoffitObstacle[];
}

export interface ProjectorSpec {
  id: string;
  brand: string;
  model: string;
  lens: string;
  lumens: number;
  resX: number;
  resY: number;
  throwRatioMin: number;
  throwRatioMax: number;
  vShiftMaxPct: number;
  hShiftMaxPct: number;
  powerWatts: number;
  notes?: string;
}

export interface PolygonMask {
  id: string;
  name: string;
  /** Normalized 0..1 coordinates in projector raster space */
  points: Array<{ u: number; v: number }>;
  invert: boolean;
  featherPct: number;
}

export interface ProjectorHead {
  id: string;
  name: string;
  specId: string;
  groupId: string;
  sectorId?: string;
  power: boolean;
  beamPreview: boolean;
  /** World-space position in meters (Y-up) */
  position: Vec3;
  /** Orientation mode: 'nadir' locks Pitch=-90° and uses headingDeg (zero gimbal lock) */
  mountMode: 'wall' | 'nadir';
  /** Wall mode: Euler degrees (pitch=0 for zero-keystone). Nadir mode: headingDeg around World-Y */
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number;
  throwRatio: number;
  vShiftPct: number;
  hShiftPct: number;
  lumens: number;
  resX: number;
  resY: number;
  masks: PolygonMask[];
}

export interface ThrowTelemetry {
  headId: string;
  axialThrowM: number;
  beamWidthM: number;
  beamHeightM: number;
  centerLux: number;
  centerNit: number;
  pixelDensityMmPerPx: number;
  surfaceTiltDeg: number;
  clearance: 'ok' | 'blocked' | 'out-of-spec';
  clearanceNote?: string;
  hitPoint: Vec3;
  hitNormal: Vec3;
}

export interface SeamMeasurement {
  id: string;
  groupId: string;
  headA: string;
  headB: string;
  overlapPct: number;
  overlapMeters: number;
  status: 'healthy' | 'tight' | 'excessive';
  featherPct: number;
  luminanceSumMin: number;
  luminanceSumMax: number;
}

export interface ProjectionSurface {
  groupId: string;
  orientation: 'floor' | 'wall-left' | 'wall-right' | 'custom';
  normal: Vec3;
  widthM: number;
  heightM: number;
  bounds: Box3Bounds;
  foldMaskAngleDeg: number; // Default 81°
}

export interface CalibrationGridSpec {
  groupId: string;
  widthPx: number;
  heightPx: number;
  cellPx: number;
  cellMeters: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  prefix: string;
}

export interface ScreenGroup {
  id: string;
  name: string;
  orientation: 'floor' | 'wall-left' | 'wall-right' | 'custom';
  color: string;
  blendEnabled: boolean;
  blendCurve: SoftEdgeCurve;
  mediaMode: 'calibration-1to1' | 'custom-media' | 'test-pattern';
  mediaUrl?: string;
  mediaName?: string;
  fitMode: 'fill' | 'fit' | 'stretch';
  surface?: ProjectionSurface;
}

export interface StageFixture {
  id: string;
  name: string;
  kind: FixtureKind;
  sectorId?: string;
  power: boolean;
  position: Vec3;
  target: Vec3;
  colorHex: string;
  intensity: number; // 0..100%
  beamAngleDeg: number;
  powerWatts: number;
  /** Fog machines never cast spotlight shadows (prevents FIXTURE SHADOWS warnings) */
  castsShadow: boolean;
  /** Custom dimensions for LED Panel (meters) */
  panelSize?: { widthM: number; heightM: number };
}

export interface FixtureAudit {
  fixtureId: string;
  status: 'ok' | 'occluded' | 'shadow-budget-exceeded';
  distanceToTargetM: number;
  note?: string;
}

export interface CoverageGap {
  x: number;
  z: number;
  sectorHint: string;
}

export interface QcAuditReport {
  timestamp: string;
  passed: boolean;
  projectorCount: number;
  fixtureCount: number;
  blockedHeads: ThrowTelemetry[];
  outOfSpecHeads: ThrowTelemetry[];
  unhealthySeams: SeamMeasurement[];
  occludedFixtures: FixtureAudit[];
  floorCoveragePct: number;
  floorGaps: CoverageGap[];
  summary: string;
}

export interface VeldLuxProject {
  version: '2.0';
  id: string;
  name: string;
  displayUnit: DisplayUnit;
  ambientLux: number;
  layoutBrightness: number; // 0.1..2.0
  cameraMode: CameraMode;
  activeStep: PlayDockStep;
  venue: Venue;
  groups: ScreenGroup[];
  projectors: ProjectorHead[];
  fixtures: StageFixture[];
}
