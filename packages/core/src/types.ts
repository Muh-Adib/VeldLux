export type Vec2 = { u: number; v: number };

export type Vec3 = { x: number; y: number; z: number };

export type LayerRole = 'receiver' | 'truss' | 'occluder' | 'excluded';

export type SoftEdgeCurve = 'linear' | 'gamma22' | 's-curve';

export type ViewportVisualMode = 'studio' | 'original' | 'simulation';

export type PlayDockStep =
  | 'venue'
  | 'projectors'
  | 'mapping'
  | 'refine'
  | 'groups'
  | 'show'
  | 'outputs'
  | 'surfaces'
  | 'input'
  | 'soft-edge'
  | 'masks';

export type CameraMode =
  | 'free-3d'
  | 'drone'
  | 'top-ortho'
  | 'front-ortho'
  | 'back-ortho'
  | 'left-ortho'
  | 'right-ortho'
  | 'section'
  | 'walkthrough'
  | 'lens-pov';

/**
 * F-05 Workspace Mode — independent of CameraMode.
 * `design` allows scene mutations; `simulate` (Ctrl+2) is read-only: gizmo
 * hidden and UI mutators locked, while camera navigation stays functional.
 */
export type WorkspaceMode = 'design' | 'simulate';

export type DisplayUnit = 'm' | 'cm' | 'mm';

export type VenueResizeMode = 'venue-only' | 'scale-with-devices' | 'reoptimize';

export type HeatmapMode = 'off' | 'lux' | 'nit' | 'mm-per-px' | 'contrast-ratio' | 'spl';

export type HeatmapScale = 'absolute' | 'normalized' | 'deviation';

export type AmbientPreset =
  | 'full-blackout'
  | 'dark-ride'
  | 'dim-indoor'
  | 'work-lights'
  | 'custom';

export type AtmospherePreset =
  | 'dry-indoor'
  | 'humid-waterpark'
  | 'stage-haze'
  | 'heavy-fog'
  | 'outdoor-mist'
  | 'custom';

export type LightingScenarioPreset =
  | 'dark-room'
  | 'indoor-dim'
  | 'indoor-bright'
  | 'outdoor-night'
  | 'dusk-twilight'
  | 'overcast-daylight'
  | 'bright-daylight'
  | 'custom';

export type SurfaceMaterialPresetId =
  | 'matte-white-screen'
  | 'white-gypsum-wall'
  | 'concrete-grey'
  | 'dark-charcoal'
  | 'wet-pool-surface'
  | 'matte-wood'
  | 'custom';

export interface SurfaceMaterialOverride {
  presetId: SurfaceMaterialPresetId;
  label: string;
  reflectance: number;
  screenGain: number;
  provenance: 'estimated:preset' | 'measured:user';
}

export interface AtmosphereSettings {
  preset: AtmospherePreset;
  relativeHumidityPct: number;
  fogDensity: number;
  temperatureC?: number;
  ambientScenario: LightingScenarioPreset;
  ambientLuxProvenance: 'estimated:preset' | 'measured:user';
  viewingDistanceM?: number;
}

export type PartitionOrientation =
  | 'wall-left'
  | 'wall-right'
  | 'wall-front'
  | 'wall-back'
  | 'floor'
  | 'ceiling'
  | 'pillar'
  | 'custom';

export type SurfaceShape = 'planar' | 'cylinder' | 'curved';

export interface ProjectionTargetPartition {
  id: string;
  name: string;
  layerId: string;
  orientation: PartitionOrientation;
  normal: Vec3;
  /** True OBB center/origin in 1:1 world meters (Y-up). */
  origin?: Vec3;
  /** Unit primary horizontal/span tangent vector in world space. */
  tangentU?: Vec3;
  /** Unit secondary vertical/span tangent vector in world space. */
  tangentV?: Vec3;
  /** Surface geometry shape ('planar' default, 'cylinder'/'curved' for rotundas & arcs). */
  shape?: SurfaceShape;
  /** Estimated cylinder/arc radius in meters when shape is 'cylinder' or 'curved'. */
  radiusM?: number;
  /** Angular sweep in degrees for curved/cylindrical surfaces. */
  arcAngleDeg?: number;
  bounds: Box3Bounds;
  widthM: number;
  heightM: number;
  areaM2: number;
  availableThrowM: number;
  mountY: number;
  enabled: boolean;
  materialPresetId: SurfaceMaterialPresetId;
  reflectance: number;
  screenGain: number;
  targetOverlapPct: number;
  subZonesX: number;
  subZonesY: number;
  note?: string;
}

export type FeasibilityGrade =
  | 'immersive-excellent'
  | 'analytical-good'
  | 'basic-marginal'
  | 'unreadable-fail';

export type ProjectorPatternOverlay =
  | 'none'
  | 'border'
  | 'grid'
  | 'checkerboard'
  | 'crosshair';

/**
 * ADR-0006 production taxonomy. Five categories; every placeable kind maps to one.
 * Display kinds (`projector`, `led-wall`) live in their own collections.
 */
export type ProductionCategory = 'display' | 'lighting' | 'atmosphere' | 'audio' | 'control-power';

/** Aimable devices stored in `project.fixtures` (Lighting, Atmosphere, Audio). */
export const FIXTURE_KINDS = ['led-par', 'wash', 'moving-head', 'fog', 'hazer', 'speaker'] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];

/** Control & Power devices stored in `project.controlDevices`. */
export const CONTROL_POWER_KINDS = [
  'lighting-console',
  'dmx-node',
  'dmx-splitter',
  'dimmer-pack',
  'power-distro',
] as const;
export type ControlPowerKind = (typeof CONTROL_POWER_KINDS)[number];

export type ProductionKind = 'projector' | 'led-wall' | FixtureKind | ControlPowerKind;

export const PRODUCTION_KIND_CATEGORY: Readonly<Record<ProductionKind, ProductionCategory>> = {
  projector: 'display',
  'led-wall': 'display',
  'led-par': 'lighting',
  wash: 'lighting',
  'moving-head': 'lighting',
  fog: 'atmosphere',
  hazer: 'atmosphere',
  speaker: 'audio',
  'lighting-console': 'control-power',
  'dmx-node': 'control-power',
  'dmx-splitter': 'control-power',
  'dimmer-pack': 'control-power',
  'power-distro': 'control-power',
};

export function productionCategoryOf(kind: ProductionKind): ProductionCategory {
  return PRODUCTION_KIND_CATEGORY[kind];
}

/** Datasheet power link-through data (powerCON TRUE1 / IEC in → out). */
export interface PowerLinkSpec {
  inputConnector: string;
  /** Power output connector; null = datasheet lists no power output (cannot be chained onward). */
  outputConnector: string | null;
  /** Max units in one power chain at a nominal voltage. */
  linkMaxUnits?: Array<{ voltageV: number; units: ProvenancedValue<number> }>;
  /** Datasheet current draw at a nominal voltage. */
  currentA?: Array<{ voltageV: number; amps: ProvenancedValue<number> }>;
}

/** Placed Control & Power device (console, node, splitter, dimmer pack, distro). */
export interface ControlPowerDevice {
  id: string;
  name: string;
  kind: ControlPowerKind;
  specId?: string;
  position: Vec3;
  power?: boolean;
  /** Universe carried by each DMX output port, e.g. `{ 'dmx-out-1': 1 }`. */
  portUniverses?: Record<string, number>;
  /** Dimmer pack patch (DMX receiver). */
  dmxUniverse?: number;
  dmxAddress?: number;
  dmxModeName?: string;
  dmxPatchManual?: boolean;
  /** 120 Ω terminator plugged into this device's `dmx-thru`. */
  dmxTerminated?: boolean;
  groupId?: string;
  locked?: boolean;
  hidden?: boolean;
}

export type ProductionCableKind = 'dmx' | 'power';

export interface CableEndpoint {
  itemId: string;
  port: string;
}

/** A real DMX or mains cable between two device ports (ADR-0006). */
export interface ProductionCable {
  id: string;
  kind: ProductionCableKind;
  from: CableEndpoint;
  to: CableEndpoint;
  /** Measured/planned length (m); estimated from positions when absent. */
  lengthM?: number;
  /** Optional CABLE_CATALOG id (connector rating / reach). */
  specId?: string;
}

export interface Box3Bounds {
  min: Vec3;
  max: Vec3;
}

export interface VenueLayer {
  id: string;
  name: string;
  role: LayerRole;
  visible: boolean;
  deleted?: boolean;
  locked?: boolean;
  isolated?: boolean;
  bounds: Box3Bounds;
  triangleCount: number;
  materialOverride?: SurfaceMaterialOverride;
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

export interface WalkableFloorZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY?: number;
  sector: string;
}

export interface FloorPlanRuler {
  p1: Vec2;
  p2: Vec2;
  realDistanceM: number;
  origin: Vec2;
  rotationDeg: number;
}

export interface FloorPlanWallChain {
  id: string;
  name: string;
  layerName?: string;
  points: Vec2[];
  closed: boolean;
  heightM: number;
  baseElevationM: number;
  thicknessM: number;
}

export interface FloorPlanRoomPolygon {
  id: string;
  name: string;
  outer: Vec2[];
  holes?: Vec2[][];
  elevationM: number;
  sectorHint?: string;
  /** Draw Floor: user-drawn floor polygon, extruded into its own `layer-<id>` receiver layer. */
  drawn?: boolean;
}

export interface FloorPlanPillar {
  id: string;
  name: string;
  layerName?: string;
  center: Vec2;
  widthM: number;
  depthM: number;
  heightM: number;
  baseElevationM?: number;
}

export interface FloorPlanSpec {
  fileName?: string;
  imageUrl?: string;
  widthUnits: number;
  heightUnits: number;
  layers?: string[];
  detectedUnitScaleM?: number;
  ruler: FloorPlanRuler;
  walls: FloorPlanWallChain[];
  rooms: FloorPlanRoomPolygon[];
  pillars?: FloorPlanPillar[];
}

export type CalibrationSourceUnit = 'mm' | 'cm' | 'm' | 'inch' | 'ft';

/** Per-model 1:1 calibration of an imported venue (scale, source unit, source up-axis). */
export interface VenueModelCalibration {
  sourceUnit: CalibrationSourceUnit;
  /** Meters per raw model unit applied to the source file. */
  scaleFactor: number;
  /** Source file up-axis ('Z' rotates (x, y, z) → (x, z, -y) into Y-up). */
  upAxis: 'Y' | 'Z';
  method: 'auto' | 'unit' | 'two-point' | 'axis' | 'reset';
  reference?: string;
  /** Baseline produced by the loader (used by Reset). */
  original: { sourceUnit: CalibrationSourceUnit; scaleFactor: number; upAxis: 'Y' | 'Z' };
}

export interface Venue {
  id: string;
  name: string;
  fileName: string;
  sourceKind?: 'fbx' | 'glb' | 'obj' | 'floor-plan' | 'procedural';
  modelUrl?: string;
  sourceUnit: 'm' | 'cm' | 'mm';
  scaleFactor: number; // Auto-normalized so 1 unit = 1 real-world meter
  /** Calibration gate: true once the operator confirmed the 1:1 meter scale against a real dimension. */
  scaleVerified?: boolean;
  /** Real-world reference used to confirm the scale (e.g. "door width 2.1 m", "stage depth 12 m"). */
  scaleReference?: string;
  reflectance: number; // 0..1 (e.g. 0.60 Base Clay, 0.35 Concrete)
  screenGain?: number; // 0.5..2.5 (default 1.0 Lambertian)
  ceilingLidHidden?: boolean;
  /** Optional cutaway height (m, Y-up) when ceilingLidHidden is true; defaults to bounds.max.y - 0.45 */
  ceilingClipY?: number;
  bounds: Box3Bounds;
  layers: VenueLayer[];
  trusses: RiggingTruss[];
  soffits: SoffitObstacle[];
  floorZones?: WalkableFloorZone[];
  floorPlan?: FloorPlanSpec;
  /** Calibrate tool: per-model scale / unit / up-axis (persisted in `.flx.json` venueMeta). */
  calibration?: VenueModelCalibration;
  rawFlxMeta?: Record<string, unknown>;
}

export interface PriceQuote {
  amount: number;
  currency: 'IDR' | 'USD' | 'EUR';
  priceType: 'retail' | 'distributor' | 'marketplace' | 'msrp';
  sourceUrl: string;
  sourceName: string;
  checkedAt: string;
  /** Whether quoted amount includes Indonesian PPN (VAT); 'unknown' when storefront omits tax breakdown. */
  vatIncluded?: boolean | 'unknown';
  /** Applicable VAT/PPN percentage used for basis normalization (e.g. 11 under PMK 131/2024). */
  vatRatePct?: number;
  variantNote?: string;
  inStock?: boolean;
}

export interface SpecSource {
  url: string;
  kind: 'official' | 'datasheet' | 'manual' | 'retailer';
  checkedAt: string;
}

export interface PortSpec {
  connector: string;
  direction: 'in' | 'out' | 'bidir';
  count: number;
  signal: 'video' | 'audio' | 'control' | 'data' | 'usb' | 'sync' | 'power';
  max?: string;
}

export type EquipmentCategory =
  | 'projector'
  | 'sensor'
  | 'media-server'
  | 'display-controller'
  | 'av-over-ip'
  | 'switch'
  | 'audio'
  | 'cable'
  | 'power'
  | 'control-device'
  | 'lighting'
  | 'led-wall'
  | 'atmosphere'
  | 'rigging'
  | 'projection-screen'
  | 'signal-processor'
  | 'led-processor';

export interface MainsDrawSpec {
  idle?: number;
  typical?: number;
  max: number;
  provenance: FieldProvenance;
  sourceRef?: string;
}

export interface EquipmentBase {
  id: string;
  category: EquipmentCategory;
  brand: string;
  model: string;
  skus?: string[];
  aliases?: string[];
  status: 'active' | 'discontinued';
  ports: PortSpec[];
  powerW?: ProvenancedValue<number>;
  /** True AC mains electrical draw (distinct from passive loudspeaker rated audio power). */
  mainsDrawW?: MainsDrawSpec;
  latencyMs?: ProvenancedValue<number>;
  prices: PriceQuote[];
  /** D7: Append-only historical price quotes retained across periodic verification refreshes. */
  priceHistory?: PriceQuote[];
  specSources: SpecSource[];
  provenance: 'manufacturer-verified' | 'user-provided' | 'estimated';
  sourceRef: string;
  notes?: string;
}

export interface ProjectorLensOption {
  id: string;
  sku: string;
  model: string;
  throwRatioMin: number;
  throwRatioMax: number;
  prices?: PriceQuote[];
}

export interface ProjectorSpec {
  id: string;
  brand: string;
  model: string;
  lens: string;
  skus?: string[];
  status?: 'active' | 'discontinued' | 'deprecated';
  aliases?: string[];
  lumens: number;
  centerLumens?: number;
  resX: number;
  resY: number;
  aspectRatioLabel?: string;
  technology?: string;
  /** Structured display panel architecture used for homogeneous edge-blending checks. */
  displayTech?: '3LCD' | 'DLP' | 'LCoS' | 'LCD' | 'other';
  lightSource?: string;
  lightSourceLifeHours?: number;
  throwRatioMin: number;
  throwRatioMax: number;
  lensType?: 'fixed' | 'interchangeable';
  /** True when the chassis SKU ships without a bundled lens and requires a companion lens BOM item. */
  bodyOnly?: boolean;
  defaultLensId?: string;
  compatibleLenses?: ProjectorLensOption[];
  opticalZoom?: number;
  focalLengthMmRange?: [number, number] | null;
  fNumberRange?: [number, number] | null;
  vShiftMinPct?: number;
  vShiftMaxPct: number;
  hShiftMaxPct: number;
  /** Manufacturer datasheet Projection Offset % (e.g. 132% on ViewSonic LSD400HD-ST, 98% on LSC600WU-ST; 100% = bottom edge at lens center). */
  projectionOffsetPct?: number;
  /** Fixed built-in vertical optical center offset % relative to image height H (e.g. 132% datasheet offset -> +66% upright / -66% ceiling-inverted). */
  nativeVOffsetPct?: number;
  /** Digital Vertical Keystone correction range in degrees (±deg, e.g. 15 on LSD400HD-ST/LSC600WU-ST, 30 on LSC601WU/EB-L630SU, 45 on EB-PU1007B). */
  keystoneVMaxDeg?: number;
  /** Digital Horizontal Keystone correction range in degrees (±deg, e.g. 15, 30, 40). */
  keystoneHMaxDeg?: number;
  /** Supports built-in 4-Corner geometric adjustment / Quick Corner / 4-Corner Correction. */
  has4CornerAdjustment?: boolean;
  /** Supports multi-point curved/grid warping (e.g. Panasonic Free Grid, Barco PToolset, Christie Twist, Epson Point Correction). */
  hasGridWarping?: boolean;
  /** Digital Zoom factor range [minFactor, maxFactor] (e.g. [0.8, 2.0] shrink+magnify or [1.0, 4.0]). */
  digitalZoomRange?: [number, number];
  /** Supports Digital Image Shift (H/V digital raster or zoomed-content shifting). */
  hasDigitalImageShift?: boolean;
  /** Maximum Digital Image Shift range (±% of raster width/height). */
  digitalShiftMaxPct?: number;
  /** Eco / quiet mode output percentage relative to normal lumens (default 70%). */
  ecoLumensPct?: number;
  screenSizeDiagInchRange?: [number, number];
  throwDistance100InchM?: [number, number];
  powerWatts: number;
  /** Maximum / peak datasheet AC mains draw (W) used for electrical circuit sizing when higher than normal continuous powerWatts. */
  powerWattsMax?: number;
  /** Optional turn-on inrush multiplier relative to continuous draw (e.g. 1.5). */
  inrushFactor?: number;
  nativeContrast?: number;
  /** Chassis size from the datasheet as `[W, D, H]` mm (width, depth along the optical axis, height). */
  dimensionsMm?: [number, number, number];
  weightKg?: number;
  priceIdr?: number;
  ipRating?: string;
  connectivity?: string[];
  ports?: PortSpec[];
  control?: {
    pjlink?: 'class1' | 'class2';
    rs232?: boolean;
    lan?: boolean;
    protocols?: string[];
  };
  audio?: {
    speakerW?: number;
    channels?: 'mono' | 'stereo';
  };
  prices?: PriceQuote[];
  /** D7: Append-only historical price quotes retained across periodic verification refreshes. */
  priceHistory?: PriceQuote[];
  specSources?: SpecSource[];
  latencyMs?: ProvenancedValue<number>;
  provenance?: 'manufacturer-verified' | 'user-provided' | 'estimated';
  sourceRef?: string;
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

export interface WarpMeshPoint {
  /** Target output U coordinate (0..1) */
  u: number;
  /** Target output V coordinate (0..1) */
  v: number;
  /** Per-point interpolation mode: straight line vs smooth cubic Bezier curve */
  curveMode?: 'linear' | 'bezier';
  /** Incoming Bezier control handle offset (du, dv) */
  cpIn?: Vec2;
  /** Outgoing Bezier control handle offset (du, dv) */
  cpOut?: Vec2;
}

export interface CornerPinWarp {
  enabled: boolean;
  nw: Vec2;
  ne: Vec2;
  se: Vec2;
  sw: Vec2;
  /** Resolume Arena / MadMapper multi-point mesh & per-point Bezier warp */
  mode?: '4-corner' | 'mesh-grid' | 'bezier-mesh';
  /** Subdivision columns (>=2; 3 = 2-wall corner fold, 4..6 = curved surfaces) */
  gridCols?: number;
  /** Subdivision rows (>=2) */
  gridRows?: number;
  /** Row-major gridCols * gridRows control points (top-to-bottom, left-to-right) */
  meshPoints?: WarpMeshPoint[];
  /** Default Bezier curve tension (0.1..0.6, default 0.33) */
  curveTension?: number;
}

export interface OutputColorSettings {
  /** Output opacity 0..100% (default 100) */
  opacityPct?: number;
  /** Brightness 0..200% (default 100) */
  brightnessPct?: number;
  /** Contrast 0..200% (default 100) */
  contrastPct?: number;
  /** Output gamma 0.5..3.0 (default 1.0) */
  gamma?: number;
  /** Black level floor lift 0..30% (default 0) */
  blackLevelPct?: number;
  flipH?: boolean;
  flipV?: boolean;
  rotationDeg?: number;
}

export interface SharedCanvasSlice {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  edgeBlendLeft: number;
  edgeBlendRight: number;
  edgeBlendTop: number;
  edgeBlendBottom: number;
}

export interface LockedAxes {
  px?: boolean;
  py?: boolean;
  pz?: boolean;
  rx?: boolean;
  ry?: boolean;
  rz?: boolean;
}

export interface ProjectorHead {
  id: string;
  name: string;
  specId: string;
  /** Selected interchangeable lens option ID (for body-only projectors). */
  lensId?: string;
  groupId: string;
  sectorId?: string;
  power: boolean;
  beamPreview: boolean;
  locked?: boolean;
  lockedAxes?: LockedAxes;
  /** World-space position in meters (Y-up) */
  position: Vec3;
  /** Orientation mode: 'nadir' locks Pitch=-90° and uses headingDeg (zero gimbal lock) */
  mountMode: 'wall' | 'nadir';
  /** Physical chassis orientation for fixed-offset DLP/UST lenses ('ceiling-inverted' flips nativeVOffsetPct downward). */
  mountOrientation?: 'ceiling-inverted' | 'tabletop';
  /** Light source output preset: normal (100%), eco (~70%), or custom dimmer %. */
  powerMode?: 'normal' | 'eco' | 'custom';
  /** Wall mode: Euler degrees (pitch=0 for zero-keystone). Nadir mode: headingDeg around World-Y */
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number;
  isPortrait?: boolean;
  throwRatio: number;
  /** Configurable minimum throw clearance in meters; default 1.5 m (F-07 slice 1) */
  minThrowClearanceM?: number;
  vShiftPct: number;
  hShiftPct: number;
  /** Digital Vertical Keystone correction in degrees (within ±spec.keystoneVMaxDeg). */
  keystoneVDeg?: number;
  /** Digital Horizontal Keystone correction in degrees (within ±spec.keystoneHMaxDeg). */
  keystoneHDeg?: number;
  /** Digital Zoom factor (<1.0 shrinks active raster frame inside optical cone; >1.0 magnifies content UV). */
  digitalZoom?: number;
  /** Digital Horizontal Image Shift % (±spec.digitalShiftMaxPct). */
  digitalShiftHPct?: number;
  /** Digital Vertical Image Shift % (±spec.digitalShiftMaxPct). */
  digitalShiftVPct?: number;
  lumens: number;
  brightnessFactorPct?: number; // 10..100 (default 100)
  stackCount?: number; // 1..4 stacked units (default 1)
  resX: number;
  resY: number;
  patternOverlay?: ProjectorPatternOverlay;
  cornerPin?: CornerPinWarp;
  outputAdjust?: OutputColorSettings;
  slice?: SharedCanvasSlice;
  customMediaUrl?: string;
  /** Independent projector media & target surface (default when groupId === ''). */
  mediaMode?: 'calibration-1to1' | 'custom-media' | 'test-pattern';
  mediaName?: string;
  mediaKind?: 'image' | 'video';
  fitMode?: 'fill' | 'fit' | 'stretch' | 'native';
  targetSurface?: string;
  /** Preserves independent media/fit settings when temporarily joining a ScreenGroup. */
  independentBackup?: {
    mediaMode: 'calibration-1to1' | 'custom-media' | 'test-pattern';
    customMediaUrl?: string;
    mediaName?: string;
    mediaKind?: 'image' | 'video';
    fitMode?: 'fill' | 'fit' | 'stretch' | 'native';
  };
  masks: PolygonMask[];
  /** Unified scene item: hide body/beam helper visuals in the viewport (projected light still follows `power`). */
  hidden?: boolean;
}

export interface ThrowTelemetry {
  headId: string;
  axialThrowM: number;
  shiftedDistanceM?: number;
  beamWidthM: number;
  beamHeightM: number;
  centerLux: number;
  centerNit: number;
  contrastRatio?: number;
  /** F-08 estimated-vs-measured separation for head telemetry. */
  provenance?: {
    source: 'estimated' | 'measured';
    fogAttenuation: number;
    note?: string;
  };
  pixelDensityMmPerPx: number;
  /** C9 Keystone / Digital Shrink pixel retention percentage (0..100). */
  keystonePixelRetentionPct?: number;
  /** Effective horizontal raster resolution after digital keystone / shrink resampling. */
  effectiveResX?: number;
  /** Effective vertical raster resolution after digital keystone / shrink resampling. */
  effectiveResY?: number;
  /** Effective physical pixel pitch (mm/px) accounting for keystone pixel loss. */
  effectiveMmPerPx?: number;
  /** Quality warning when digital warp/keystone loses >15% active raster pixels. */
  keystoneQualityWarning?: string;
  /** True when specId resolved directly from catalog; false when using explicit default fallback. */
  specResolved?: boolean;
  /** Warning surfaced when specId was unknown/unresolved. */
  specWarning?: string;
  surfaceTiltDeg: number;
  offFaceCorners?: number;
  clearance: 'ok' | 'blocked' | 'out-of-spec';
  clearanceNote?: string;
  hitPoint: Vec3;
  hitNormal: Vec3;
  hitLayerId?: string;
}

export interface LensSamplePoint {
  id: string;
  label: string;
  u: number;
  v: number;
  onFace: boolean;
  distanceM: number;
  lux: number;
  nit: number;
  mmPerPx: number;
  hitPoint: Vec3;
}

export interface LensDistribution13Pt {
  headId: string;
  headName: string;
  centerLux: number;
  averageLux: number;
  minLux: number;
  maxLux: number;
  uniformity: number;
  offFaceCount: number;
  /** Explicit provenance: all 13-point values are simulation estimates, never measured. */
  provenance: 'estimated:simulation';
  /** Venue/surface assumptions these 13-point numbers depend on. */
  assumptions: string[];
  samples: LensSamplePoint[];
}

export interface SeamMeasurement {
  id: string;
  groupId: string;
  headA: string;
  headB: string;
  axis?: 'horizontal' | 'vertical';
  overlapPct: number;
  overlapMeters: number;
  status: 'healthy' | 'tight' | 'excessive';
  featherPct: number;
  luminanceSumMin: number;
  luminanceSumMax: number;
}

export interface ProjectionSurface {
  groupId: string;
  orientation: PartitionOrientation;
  shape?: SurfaceShape;
  normal: Vec3;
  origin?: Vec3;
  tangentU?: Vec3;
  tangentV?: Vec3;
  radiusM?: number;
  arcAngleDeg?: number;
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

export type CanvasAspectPreset =
  | 'auto'
  | '16:9'
  | '16:10'
  | '21:9'
  | '32:9'
  | '4:3'
  | '1:1'
  | '9:16'
  | 'custom';

export interface MediaTransform2D {
  scaleX?: number;
  scaleY?: number;
  offsetX?: number;
  offsetY?: number;
  rotationDeg?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface ScreenGroup {
  id: string;
  /** Parent folder/group id if nested in a folder; undefined/'' for top-level. */
  parentId?: string;
  /** Group role: 'screen' (Projection group: blend/canvas/media) or 'folder' (General group). Defaults to 'screen'. */
  role?: 'screen' | 'folder';
  /** Optional UI collapsed state in tree view. */
  collapsed?: boolean;
  name: string;
  orientation: PartitionOrientation;
  canvasShape?: SurfaceShape;
  color: string;
  solo?: boolean;
  muted?: boolean;
  blendEnabled: boolean;
  blendCurve: SoftEdgeCurve;
  /** Resolume Arena / MadMapper soft-edge blending curve controls */
  blendGamma?: number;
  blendPower?: number;
  blendLuminance?: number;
  blackLevelPct?: number;
  /** Free-aspect composition canvas for visual Input Selection */
  canvasAspectMode?: CanvasAspectPreset;
  canvasWidthPx?: number;
  canvasHeightPx?: number;
  mediaTransform?: MediaTransform2D;
  mediaMode: 'calibration-1to1' | 'custom-media' | 'test-pattern';
  mediaUrl?: string;
  mediaName?: string;
  /** Explicit media kind so video (VideoTexture) and image paths never guess. */
  mediaKind?: 'image' | 'video';
  fitMode: 'fill' | 'fit' | 'stretch' | 'native';
  surface?: ProjectionSurface;
}

export type VenueAdditionalObjectKind =
  | 'column'
  | 'door'
  | 'prop'
  | 'soffit'
  | 'rotunda'
  | 'stair'
  | 'niche';

/**
 * One additional interior element (outside the 3 main planes) that was detected
 * proactively: KOLOM/tiang, PINTU, KOMPONEN_ISI, ASEMU, soffit bridges, rotundas.
 */
export interface VenueAdditionalObject {
  id: string;
  name: string;
  kind: VenueAdditionalObjectKind;
  layerId: string;
  role: VenueLayer['role'];
  bounds: Box3Bounds;
  widthM: number;
  depthM: number;
  heightM: number;
  /** True when it blocks projector light (needs masking or cross projection). */
  isObstacle: boolean;
  note: string;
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
  /** Patch: DMX start address + universe (1..512 per universe). */
  dmxAddress?: number;
  dmxUniverse?: number;
  /** Patch set by the operator; auto-patch keeps it. */
  dmxPatchManual?: boolean;
  /** 120 Ω terminator plugged into this fixture's `dmx-thru` (end of a DMX segment). */
  dmxTerminated?: boolean;
  /** Optional A04 DeviceSpec catalog ID, DMX mode, optical field angle, datasheet lumens (null = Unknown), and IP flag. */
  specId?: string;
  dmxModeName?: string;
  fieldAngleDeg?: number;
  lumens?: number | null;
  ipRequired?: boolean;
  /** Audio fixtures: nominal SPL at 1 m (dB) and horizontal coverage angle. */
  splDbAt1m?: number;
  coverageAngleDeg?: number;
  /** Optional explicit amplifier channel assignment (e.g. 'ch-1', 'ch-2'). */
  ampChannelId?: string;
  /** Optional per-fixture 70V/100V transformer tap setting in watts. */
  tapW?: number;
  /** Optional target audience zone ID served by this speaker for per-zone time alignment. */
  servesZoneId?: string;
  /** Unified scene item: optional organisational ScreenGroup id ('' / undefined = independent). */
  groupId?: string;
  /** Unified scene item: freezes position + target against transform edits. */
  locked?: boolean;
  /** Unified scene item: hides the fixture visual in the viewport. */
  hidden?: boolean;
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
  y?: number;
  sectorHint: string;
}

export interface PhotometricCell {
  x: number;
  y: number;
  z: number;
  lux: number;
  nit: number;
  mmPerPx: number;
  contrastRatio: number;
  /** Explicit provenance: these are simulation estimates, never measured values. */
  provenance: 'estimated:simulation';
  /** Surface assumptions this cell's numbers depend on (reflectance, gain, ambient). */
  assumptions: string[];
}

export interface PhotometricGridReport {
  mode: HeatmapMode;
  sampleCount: number;
  minVal: number;
  avgVal: number;
  maxVal: number;
  uniformity: number;
  ambientLux: number;
  avgContrastRatio: number;
  /** Explicit provenance: all values are simulation estimates, never measured. */
  provenance: 'estimated:simulation';
  /** Venue/surface assumptions the whole report depends on. */
  assumptions: string[];
  cells: PhotometricCell[];
}

export interface QcAuditReport {
  timestamp: string;
  passed: boolean;
  projectorCount: number;
  fixtureCount: number;
  blockedHeads: ThrowTelemetry[];
  outOfSpecHeads: ThrowTelemetry[];
  offFaceHeads?: ThrowTelemetry[];
  unhealthySeams: SeamMeasurement[];
  occludedFixtures: FixtureAudit[];
  floorCoveragePct: number;
  wallCoveragePct?: number;
  avgContrastRatio?: number;
  /** Explicit provenance: QC photometric values are simulation estimates, never measured. */
  provenance: 'estimated:simulation';
  /** Venue/surface assumptions the QC photometric values depend on. */
  assumptions: string[];
  floorGaps: CoverageGap[];
  summary: string;
}

export type ScaleFigureKind = 'adult' | 'child' | 'operator';

export interface ScaleFigure {
  id: string;
  name: string;
  kind: ScaleFigureKind;
  heightM: number;
  position: Vec3;
  yawDeg: number;
  castsShadow?: boolean;
}

export interface AudienceZone {
  id: string;
  name: string;
  polygonXZ: Array<{ x: number; z: number }>;
  posture?: 'seated' | 'standing';
  earHeightOffsetM?: number;
}

export interface AudienceTestPoint {
  id: string;
  name: string;
  position: Vec3;
  zoneId?: string;
}

export interface ElectricalConfig {
  voltageV?: number;
  breakerAmps?: number;
  phase?: '1P' | '3P';
  continuousFactor?: number;
}

export interface VeldLuxProject {
  version: '2.0';
  /** D8: Semantic storage schema revision stamped during export/migration (e.g. '2.1'). */
  schemaVersion?: string;
  revision?: number;
  id: string;
  /** F1 storage integrity: stable preset slug when created from a preset (distinct from unique id). */
  presetId?: string;
  name: string;
  displayUnit: DisplayUnit;
  ambientLux: number;
  ambientPreset?: AmbientPreset;
  layoutBrightness: number; // 0.1..2.0
  heatmapMode?: HeatmapMode;
  heatmapScale?: HeatmapScale;
  heatmapTargetLux?: number;
  heatmapMaxLux?: number;
  showHeatmapValues?: boolean;
  fogDensity?: number; // 0..1 atmospheric extinction
  ventilationAch?: number;
  atmosphere?: AtmosphereSettings;
  targetPartitions?: ProjectionTargetPartition[];
  wireframeOverlay?: boolean;
  faceNormalOverlay?: boolean;
  humanReferenceVisible?: boolean;
  /** User-placed & draggable human scale figures (replaces hardcoded center mannequin). */
  scaleFigures?: ScaleFigure[];
  cameraMode: CameraMode;
  /** F-05: design (mutable) vs simulate (read-only). Default 'design'. */
  workspaceMode: WorkspaceMode;
  activeStep: PlayDockStep;
  venue: Venue;
  groups: ScreenGroup[];
  projectors: ProjectorHead[];
  fixtures: StageFixture[];
  /** A04: Optional LED Wall groups referenced by ScreenGroups or standalone stage walls. */
  ledWalls?: LedWallGroup[];
  /** F-09: Optional Stage Datum coordinate reference (internal geometry remains 1:1 Y-up m). */
  stageDatum?: StageDatum;
  /** F-10: Production Show Cues with per-fixture & per-projector states + fade timing. */
  cues?: ShowCue[];
  activeCueId?: string | null;
  /** Phase 5: Optional AV signal chain rig & infrastructure topology. */
  avRig?: AvRigState;
  /** Phase 7: Optional 3D tracking/depth sensors placed in venue. */
  sensors?: SensorHead[];
  /** Optional acoustic/audience polygon zones for zonal SPL & delay alignment. */
  audienceZones?: AudienceZone[];
  /** D5: Named acoustic measurement points (e.g. FOH Mix, VIP Balcony) evaluated in zone acoustics summaries. */
  audienceTestPoints?: AudienceTestPoint[];
  /** Optional electrical supply configuration (voltage, MCB rating, single/3-phase) for circuit bin-packing. */
  electricalConfig?: ElectricalConfig;
  /** Persistent AV rack / signal origin position (meters, world 1:1 Y-up) used for cable run estimation. */
  rackPosition?: Vec3;
  /** ADR-0006: Control & Power devices (consoles, nodes, splitters, dimmer packs, distros). */
  controlDevices?: ControlPowerDevice[];
  /** ADR-0006: real DMX and power cables between device ports. */
  cables?: ProductionCable[];
}

export interface SensorSpec extends EquipmentBase {
  category: 'sensor';
  scanModel?: 'frustum' | 'planar-scan';
  angularResolutionDeg?: ProvenancedValue<number>;
  technology: string;
  depthResolution: string | null;
  depthFpsMax: number | null;
  colorResolution: string | null;
  fovHDeg: ProvenancedValue<number>;
  fovVDeg: ProvenancedValue<number>;
  rangeMinM: ProvenancedValue<number>;
  rangeMaxM: ProvenancedValue<number>;
  interfaceType: string;
  supportedOs: string[];
  sdk: string[];
  hasMicArray: boolean;
  hasImu: boolean;
  cableLimitM: ProvenancedValue<number>;
  multiSensorSync: string | null;
}

export interface MediaServerSpec extends EquipmentBase {
  category: 'media-server';
  role: 'software' | 'hardware-server';
  gpuOutputsMax: number | null;
  cpuSpec?: string;
  ramGb?: number | null;
  gpuSpec?: string;
  syncCardSupported: boolean;
  supportedFormats: string[];
}

export interface DisplayControllerSpec extends EquipmentBase {
  category: 'display-controller';
  inputConnector: string;
  maxInputRes: string;
  outputCount: number;
  outputConnector: string;
  maxOutputRes: string;
  genlockSupported: boolean;
}

export interface AvOverIpSpec extends EquipmentBase {
  category: 'av-over-ip';
  role: 'encoder' | 'decoder' | 'transceiver';
  protocol: 'SDVoE' | 'NDI' | 'DanteAV' | 'Proprietary';
  bandwidthGbps: ProvenancedValue<number>;
  poeRequired: boolean;
  poeWatts: ProvenancedValue<number>;
  latencyNote: string;
  fiberCapable: boolean;
  copperLimitM: number;
}

export interface NetworkSwitchSpec extends EquipmentBase {
  category: 'switch';
  portCount1G: number;
  portCount10G: number;
  poeBudgetWatts: ProvenancedValue<number>;
  totalSwitchingGbps: ProvenancedValue<number>;
  igmpSnooping: boolean;
}

export interface AudioEquipmentSpec extends EquipmentBase {
  category: 'audio';
  subkind: 'speaker' | 'subwoofer' | 'amplifier' | 'dsp-mixer' | 'aoip' | 'microphone' | 'accessory';
  activePowered?: boolean;
  driverConfig?: string;
  freqResponseHz?: ProvenancedValue<string>;
  sensitivityDb1W1M?: ProvenancedValue<number>;
  maxSplContinuousDb?: ProvenancedValue<number>;
  maxSplPeakDb?: ProvenancedValue<number>;
  powerRatingRmsW?: ProvenancedValue<number>;
  powerRatingProgramW?: ProvenancedValue<number>;
  powerRatingPeakW?: ProvenancedValue<number>;
  nominalImpedanceOhm?: ProvenancedValue<number>;
  coverageHDeg?: ProvenancedValue<number>;
  coverageVDeg?: ProvenancedValue<number>;
  transformerTapsW?: number[];
  ampChannels?: number;
  ampWattsPerChAt8Ohm?: ProvenancedValue<number>;
  ampWattsPerChAt4Ohm?: ProvenancedValue<number>;
  ampWatts70V100V?: ProvenancedValue<number>;
  dspInternal?: boolean;
  audioNetwork?: string[];
  dspIoCount?: { in: number; out: number };
  sampleRateKhz?: number | null;
  latencyMs?: ProvenancedValue<number>;
  ipRating?: string;
  riggingNotes?: string;
  /** Enclosure size from the datasheet as `[W, D, H]` mm (same order as `ProjectorSpec.dimensionsMm`). */
  dimensionsMm?: [number, number, number];
  weightKg?: number | null;
}

/** Video signal format carried by a link (1:1 pixel raster + refresh). `chroma` omitted = unknown. */
export interface VideoFormatSpec {
  resX: number;
  resY: number;
  refreshHz: number;
  chroma?: '444' | '422' | '420';
}

export type CableClass =
  | 'hdmi'
  | 'displayport'
  | 'sdi'
  | 'hdbaset'
  | 'fiber'
  | 'lan'
  | 'rs232'
  | 'dmx'
  | 'power'
  | 'audio'
  | 'usb'
  | 'other';

/**
 * One datasheet-published reach tier: the cable/device is rated for `format` (and every
 * lower-payload format) up to `maxLengthM`. `connector` scopes device-side rules (e.g. an
 * extender's HDMI input vs. its HDBaseT link).
 */
export interface CableReachRule {
  label: string;
  format: VideoFormatSpec;
  maxLengthM: ProvenancedValue<number>;
  connector?: string;
}

export interface CableSpec extends EquipmentBase {
  category: 'cable';
  signal: PortSpec['signal'];
  connectorA: string;
  connectorB: string;
  maxLengthM: ProvenancedValue<number>;
  bandwidthNote: string;
  activeOrOptical: boolean;
  cableClass?: CableClass;
  /** Datasheet format→length tiers; when present `maxLengthM` must equal the longest tier. */
  reachRules?: CableReachRule[];
  /** Rated current per contact (A) for power / loudspeaker / audio connectors. */
  ratedCurrentA?: ProvenancedValue<number>;
  ratedVoltageV?: ProvenancedValue<number>;
}

export type SignalProcessorRole =
  | 'video-switcher'
  | 'scaler'
  | 'matrix-router'
  | 'extender-tx'
  | 'extender-rx'
  | 'distribution-amp'
  | 'warp-blend-processor';

/** Mapping / signal-path processors (switchers, scalers, routers, extenders, DAs). */
export interface SignalProcessorSpec extends EquipmentBase {
  category: 'signal-processor';
  role: SignalProcessorRole;
  /** Total video inputs (must equal the sum of video `in` ports). */
  inputCount: number;
  /** Total video outputs (must equal the sum of video `out` ports). */
  outputCount: number;
  maxFormatNote: string;
  /** Device-side datasheet reach limits (e.g. HDBaseT link length, HDMI input cable length). */
  reachRules?: CableReachRule[];
}

export interface PowerDistroSpec extends EquipmentBase {
  category: 'power';
  voltageV: number;
  phase: '1P' | '3P';
  breakerAmps: number;
  maxContinuousW: number;
  outlets: number;
}

/** ADR-0006 Control & Power catalog entry (console, node, splitter, dimmer pack, distro). */
export interface ControlPowerSpec extends EquipmentBase {
  category: 'control-device' | 'power';
  kind: ControlPowerKind;
  /** Physical DMX output ports (`dmx-out-1..N`). For splitters: isolated outputs. */
  dmxOutputPorts: number;
  /** Physical DMX input ports (`dmx-in`). */
  dmxInputPorts: number;
  /** Datasheet lists a DMX THRU / link (`dmx-thru`). */
  dmxThru: boolean;
  /** Max universes the device can output (null = not stated on datasheet). */
  universesMax: ProvenancedValue<number>;
  rdm: boolean | null;
  optoIsolated: boolean | null;
  /** DMX receiver footprint options (dimmer packs). */
  dmxModes?: DmxModeSpec[];
  /** Distro circuits (`circuit-1..N`): MCB rating and phase. */
  circuits?: Array<{ breakerA: number; phase: 'L1' | 'L2' | 'L3' }>;
  /** Distro supply rating per phase (A). */
  supplyCurrentA?: ProvenancedValue<number>;
  /** Dimmer pack total output load (A). */
  maxLoadA?: ProvenancedValue<number>;
  powerLink?: PowerLinkSpec;
}

export interface ControlDeviceSpec extends EquipmentBase {
  category: 'control-device';
  serialPortCount: number;
  serialProtocols: Array<'RS-232' | 'RS-422' | 'RS-485'>;
  uplinkInterface: 'RJ45' | 'USB';
}

export type InfrastructureMethod =
  | 'direct-hdmi'
  | 'mediaserver-gpu'
  | 'multi-pc-cluster'
  | 'avoip-sdvoe'
  | 'distributed-player'
  | 'lan-streaming';

export type PowerControlMethod = 'pjlink' | 'rs232' | 'vendor-software' | 'companion' | 'manual';

export interface AvRigNode {
  id: string;
  label: string;
  category: EquipmentCategory | 'projector-endpoint' | 'sensor-endpoint' | 'audio-endpoint';
  specId?: string;
  refEntityId?: string;
  ipAddress?: string;
  pjlinkEnabled?: boolean;
}

export interface AvRigLink {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  signal: 'video' | 'audio' | 'control' | 'sync';
  connectorFrom: string;
  connectorTo: string;
  cableSpecId?: string;
  lengthM: number;
  /** Optional explicit format on this link; otherwise derived from the destination projector at 60 Hz. */
  videoFormat?: VideoFormatSpec;
}

export interface AvRigState {
  method: InfrastructureMethod;
  powerControl: PowerControlMethod;
  standbyCommunicationOn: boolean;
  nodes: AvRigNode[];
  links: AvRigLink[];
  /** D2: When true, auto-synthesis (`SET_INFRASTRUCTURE_METHOD` without `force: true`) preserves manual rig edits. */
  locked?: boolean;
  /** D2: Indicates the rig has user/agent node or link customizations diverging from synthesized defaults. */
  manualEdits?: boolean;
  notes?: string;
}

export interface SensorHead {
  id: string;
  name: string;
  specId: string;
  position: Vec3;
  yawDeg: number;
  pitchDeg: number;
  power: boolean;
  mountMode: 'wall' | 'ceiling' | 'truss' | 'floor';
  cableLengthM?: number;
  /** D6: Target tracking plane(s) for interactive sensor coverage audit. */
  surfaceTarget?: 'floor' | 'wall' | 'both';
  /** D6: True when hardware sync trigger cable (8-pin / 3.5mm) is daisy-chained across sensors. */
  syncDaisyChained?: boolean;
}

export interface ShowCue {
  id: string;
  name: string;
  fadeSec: number;
  ambientLux: number;
  fogDensity: number;
  layoutBrightness: number;
  walkthroughProgress?: number;
  fixtureStates?: Record<string, { power: boolean; intensity: number; colorHex?: string }>;
  projectorStates?: Record<string, { power: boolean; pattern?: ProjectorPatternOverlay }>;
}

/** `estimated` = planning assumption without an opened primary source ("belum diverifikasi"). */
export type FieldProvenance = 'datasheet' | 'user-provided' | 'derived' | 'estimated';

export interface ProvenancedValue<T> {
  value: T | null;
  provenance: FieldProvenance;
  sourceRef?: string;
}

/**
 * Physical body size in millimetres, measured as the device stands upright:
 * `w` = width (left-right), `h` = height, `d` = depth (front-back / along the beam or nozzle).
 * `provenance: 'datasheet'` requires an https `datasheetUrl`; `'estimated'` marks a class fallback.
 */
export interface DeviceDimensionsMm {
  w: number;
  h: number;
  d: number;
  provenance: 'datasheet' | 'estimated';
  datasheetUrl?: string;
  sourceRef?: string;
}

export interface DmxModeSpec {
  name: string;
  channelCount: number;
  footprint?: string[];
}

export interface LightingSpec {
  id: string;
  brand: string;
  model: string;
  category: FixtureKind;
  datasheetUrl: string;
  lumens: ProvenancedValue<number>;
  powerWattsMax: ProvenancedValue<number>;
  beamAngleDeg: ProvenancedValue<number>;
  fieldAngleDeg: ProvenancedValue<number>;
  colorSystem: 'fixed' | 'cto' | 'rgb' | 'rgbw' | 'cmy';
  panRangeDeg: [number, number] | null;
  tiltRangeDeg: [number, number] | null;
  dmxModes: DmxModeSpec[] | null;
  ipRequired: boolean;
  /** Datasheet power link-through (absent = unverified). */
  powerLink?: PowerLinkSpec;
  specSources?: SpecSource[];
  /** Optional physical body size for the 3D model (see `DeviceDimensionsMm`). */
  dimensionsMm?: DeviceDimensionsMm;
}

/**
 * LED cabinet ("LED Panel") — one physical module of an LED wall. Every number is read from the
 * cited manufacturer datasheet (`datasheet`), computed from datasheet values (`derived`, e.g.
 * W/m² × cabinet area) or marked `estimated` ("belum diverifikasi").
 */
export interface LedWallSpec extends EquipmentBase {
  category: 'led-wall';
  datasheetUrl: string;
  /** Cabinet outer size in mm (W × H × D). */
  cabinetSizeMm: { w: number; h: number; d: number };
  /** Native pixels per cabinet. */
  nativeRes: { w: number; h: number };
  pixelPitchMm: ProvenancedValue<number>;
  weightKgPerCabinet: ProvenancedValue<number>;
  powerWPerCabinetMax: ProvenancedValue<number>;
  powerWPerCabinetAvg: ProvenancedValue<number>;
  brightnessNitMax: ProvenancedValue<number>;
  refreshHz?: ProvenancedValue<number>;
  ipRating?: string;
  /** AC operating voltage range (V). */
  acInputV: { min: number; max: number };
  /** Datasheet "max rigging qty" (cabinets hung in one vertical column). */
  maxHangCount: ProvenancedValue<number>;
  /** Cabinet power in/thru connector as a cable-catalog id; null = not stated on the datasheet. */
  powerConnectorSpecId: string | null;
  /** Cabinet data in/out connector; null = not stated on the datasheet. */
  dataConnector: string | null;
  /** LED processors whose receiving card is confirmed for this cabinet; [] = not stated (verify with vendor). */
  compatibleProcessorIds: string[];
  /** Optional cabinet size incl. depth for the 3D model; `w`/`h` must match `cabinetSizeMm`. */
  dimensionsMm?: DeviceDimensionsMm;
}

/** One video input of an LED processor / sending box. */
export interface LedProcessorVideoInput {
  connector: 'HDMI' | 'DisplayPort' | 'SDI' | 'DVI';
  cableClass: CableClass;
  count: number;
  maxFormat: VideoFormatSpec;
  note?: string;
}

/**
 * LED processor / sending box (NovaStar, Brompton, …) or a data distribution unit.
 * Pixel capacities are per 1G data port at 60 Hz.
 */
export interface LedProcessorSpec extends EquipmentBase {
  category: 'led-processor';
  role: 'sending-box' | 'processor' | 'distribution-unit';
  /** 1G data outputs that feed cabinet chains per processor (for SX40 these live on Tessera XD units). */
  dataPortCount: number;
  /** Max pixels per data port for 8-bit sources @ 60 Hz. */
  pixelsPerPort: ProvenancedValue<number>;
  /** Max pixels per data port for 10/12-bit sources @ 60 Hz. */
  pixelsPerPortHighBit: ProvenancedValue<number>;
  /** Max pixels one processor drives. */
  totalPixelCapacity: ProvenancedValue<number>;
  /** Largest canvas width/height in pixels. */
  maxCanvasPx: { w: number; h: number };
  videoInputs: LedProcessorVideoInput[];
  /** Max copper run from a data port to the first cabinet. */
  dataPortLinkMaxM: ProvenancedValue<number>;
  /** Distribution unit fed by this processor's trunks (SX40 → Tessera XD). */
  distributionUnitId?: string;
  /** Data ports per distribution unit. */
  distributionPortsPerUnit?: number;
  /** Max copper trunk length processor → distribution unit (Cat6A). */
  trunkCopperMaxM?: ProvenancedValue<number>;
  /** Max single-mode fibre trunk length. */
  trunkFiberMaxM?: ProvenancedValue<number>;
}

/** Video source feeding an LED wall's processor. */
export interface LedWallSource {
  kind: 'media-server' | 'computer';
  label?: string;
  /** Optional catalog id (MEDIA_SERVER_CATALOG). */
  specId?: string;
  /** World position (m); defaults to the AV rack. */
  position?: Vec3;
}

export interface LedWallGroup {
  id: string;
  name: string;
  /** LED cabinet spec id (LED_WALL_CATALOG). */
  specId: string;
  cols: number;
  rows: number;
  /** World position (m, Y-up) of the bottom-centre of the wall face. */
  origin: Vec3;
  /** Yaw about +Y in degrees (0 = wall faces +Z). */
  rotationDeg: number;
  /** Processors installed (validated against the port/canvas/input plan). */
  processorCount: number;
  /** LED processor spec id (LED_PROCESSOR_CATALOG); defaults to the first compatible/known processor. */
  processorSpecId?: string;
  /** World position of the processor; defaults to the AV rack position. */
  processorPosition?: Vec3;
  /** Computer / media server feeding the processor. */
  source?: LedWallSource;
  /** Processor input used by the source. Default HDMI. */
  inputConnector?: 'HDMI' | 'DisplayPort' | 'SDI';
  /** Source bit depth (8 default; 10/12 halves NovaStar port capacity). */
  bitDepth?: 8 | 10 | 12;
  /** Refresh in Hz (default 60). */
  refreshHz?: number;
  /** Serpentine direction for data and power chains (default 'columns'). */
  chainOrder?: 'columns' | 'rows';
  /** Manual override: cabinets per data port (validated against port capacity). */
  cabinetsPerDataPort?: number;
  /** Manual override: cabinets per power chain (validated against connector / MCB rating). */
  cabinetsPerPowerChain?: number;
  /** Power link connector (cable-catalog id). Default powerCON TRUE1 NAC3F-TRUE1-S (16 A). */
  powerConnectorSpecId?: string;
  /** Mounting: hung from truss (checks max hang count) or ground-stacked. Default 'hung'. */
  mounting?: 'hung' | 'ground-stacked';
  power?: boolean;
  /** Unified scene item: optional organisational ScreenGroup id ('' / undefined = independent). */
  groupId?: string;
  /** Unified scene item: freezes origin + rotation against transform edits. */
  locked?: boolean;
  /** Unified scene item: hides the wall in the viewport. */
  hidden?: boolean;
  mapping?: {
    sourceGroupId: string;
    u0: number;
    v0: number;
    u1: number;
    v1: number;
  };
}

export interface AtmosphereDeviceSpec {
  id: string;
  brand: string;
  model: string;
  datasheetUrl: string;
  fluidType: 'water-based' | 'oil' | 'haze-fluid' | null;
  outputM3Min: ProvenancedValue<number>;
  warmupTimeMin: ProvenancedValue<number>;
  powerWattsMax: ProvenancedValue<number>;
  coverageRadiusM: number;
  fogDensityModelHint: number | null;
  powerLink?: PowerLinkSpec;
  /** Optional physical machine size for the 3D model (see `DeviceDimensionsMm`). */
  dimensionsMm?: DeviceDimensionsMm;
}

export interface StageDatum {
  originM: Vec3;
  label: string;
  displayUnit: 'm' | 'cm' | 'mm';
}

export interface LightingFixtureSimResult {
  fixtureId: string;
  fixtureName: string;
  kind: FixtureKind;
  modelKind: 'analytical-cone-estimate' | 'planning-only';
  powerOn: boolean;
  distanceM: number;
  aimElevationDeg: number;
  beamDiameterM: number | null;
  fieldDiameterM: number | null;
  /** Inverse-square center illuminance (lux); null when datasheet lumens are Unknown — never fake 0. */
  centerIlluminanceLux: number | null;
  occludedBySoffit: boolean;
  note?: string;
}

export interface StageLightingSimReport {
  results: LightingFixtureSimResult[];
  provenance: 'estimated:simulation';
  limitations: string[];
}
