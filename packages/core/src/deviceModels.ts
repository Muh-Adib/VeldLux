/**
 * Device model geometry rules (pure, headless): which procedural 3D model a scene item uses,
 * its real body size in meters (datasheet first, else a per-family estimate), moving-head
 * pan/tilt toward a target, LED wall cabinet layout, and cable sag curves.
 *
 * The web viewport only turns these numbers into three.js meshes.
 */
import { resolveProjectorSpec } from './catalog';
import { AUDIO_CATALOG } from './catalogs/audio';
import { ATMOSPHERE_CATALOG, LED_WALL_CATALOG, LIGHTING_CATALOG } from './equipmentP0';
import type { DeviceDimensionsMm, LedWallGroup, LedWallSpec, StageFixture, Vec3 } from './types';

export type DeviceModelFamily =
  | 'projector'
  | 'led-par'
  | 'moving-head'
  | 'flood-wash'
  | 'fog-machine'
  | 'speaker'
  | 'subwoofer'
  | 'wall-speaker'
  | 'led-panel'
  | 'led-wall-cabinet'
  | 'lighting-console'
  | 'dmx-node'
  | 'dmx-splitter'
  | 'dimmer-pack'
  | 'power-distro'
  | 'generic-box';

/**
 * Fixture kind → model family. Plain string keys on purpose: the `FixtureKind` taxonomy is
 * being extended, so unknown kinds fall back to keyword matching and then a neutral box.
 */
const KIND_FAMILY: Record<string, DeviceModelFamily> = {
  'led-par': 'led-par',
  par: 'led-par',
  'moving-head': 'moving-head',
  'moving-head-wash': 'moving-head',
  'moving-head-spot': 'moving-head',
  'moving-head-beam': 'moving-head',
  'fountain-wash': 'flood-wash',
  wash: 'flood-wash',
  flood: 'flood-wash',
  fog: 'fog-machine',
  'fog-machine': 'fog-machine',
  hazer: 'fog-machine',
  'haze-machine': 'fog-machine',
  'audio-speaker': 'speaker',
  speaker: 'speaker',
  subwoofer: 'subwoofer',
  'led-panel': 'led-panel',
  'led-board': 'led-panel',
  'led-wall': 'led-panel',
  'dmx-dimmer': 'dimmer-pack',
  dimmer: 'dimmer-pack',
  'dimmer-pack': 'dimmer-pack',
  'dimmer-rack': 'dimmer-pack',
  'lighting-console': 'lighting-console',
  console: 'lighting-console',
  'dmx-node': 'dmx-node',
  'artnet-node': 'dmx-node',
  'dmx-splitter': 'dmx-splitter',
  splitter: 'dmx-splitter',
  'power-distro': 'power-distro',
  'power-distribution': 'power-distro',
};

const KEYWORD_FAMILY: Array<[RegExp, DeviceModelFamily]> = [
  [/console|desk/i, 'lighting-console'],
  [/splitter|opto/i, 'dmx-splitter'],
  [/node|art-?net|sacn/i, 'dmx-node'],
  [/dimmer/i, 'dimmer-pack'],
  [/distro|power/i, 'power-distro'],
  [/sub/i, 'subwoofer'],
  [/speaker|audio/i, 'speaker'],
  [/fog|haze/i, 'fog-machine'],
  [/moving|beam|spot/i, 'moving-head'],
  [/wash|flood/i, 'flood-wash'],
  [/par/i, 'led-par'],
  [/led/i, 'led-panel'],
];

export function resolveDeviceModelFamily(kind: string, specId?: string): DeviceModelFamily {
  const k = (kind ?? '').trim().toLowerCase();
  if (k === 'audio-speaker' || k === 'speaker') {
    const audio = specId ? AUDIO_CATALOG[specId] : undefined;
    if (audio?.subkind === 'subwoofer' || /subwoofer/i.test(audio?.model ?? '')) return 'subwoofer';
    if (audio && /wall|ceiling|install|box speaker/i.test(audio.model) && !/2-way passive/i.test(audio.model)) {
      return 'wall-speaker';
    }
  }
  if (k === 'dmx-dimmer' && specId && /node/i.test(specId) && !/dimmer/i.test(specId)) return 'dmx-node';
  const direct = KIND_FAMILY[k];
  if (direct) return direct;
  for (const [re, family] of KEYWORD_FAMILY) if (re.test(k)) return family;
  return 'generic-box';
}

/** Per-family size used when no datasheet dimensions exist. All values are class estimates. */
export const FAMILY_FALLBACK_DIMENSIONS_MM: Record<DeviceModelFamily, DeviceDimensionsMm> = {
  projector: { w: 400, h: 150, d: 350, provenance: 'estimated', sourceRef: 'installation projector class' },
  'led-par': { w: 260, h: 300, d: 200, provenance: 'estimated', sourceRef: 'RGBW LED PAR class incl. yoke' },
  'moving-head': { w: 400, h: 560, d: 260, provenance: 'estimated', sourceRef: 'compact LED moving head class' },
  'flood-wash': { w: 360, h: 260, d: 160, provenance: 'estimated', sourceRef: 'IP65 architectural flood class' },
  'fog-machine': { w: 320, h: 320, d: 560, provenance: 'estimated', sourceRef: 'touring hazer class' },
  speaker: { w: 370, h: 610, d: 350, provenance: 'estimated', sourceRef: '12-inch 2-way PA cabinet class' },
  subwoofer: { w: 550, h: 680, d: 700, provenance: 'estimated', sourceRef: '18-inch subwoofer class' },
  'wall-speaker': { w: 180, h: 260, d: 160, provenance: 'estimated', sourceRef: '5-inch install speaker class' },
  'led-panel': { w: 500, h: 500, d: 90, provenance: 'estimated', sourceRef: '500 mm LED cabinet class' },
  'led-wall-cabinet': { w: 500, h: 500, d: 90, provenance: 'estimated', sourceRef: '500 mm LED cabinet class' },
  'lighting-console': { w: 900, h: 200, d: 600, provenance: 'estimated', sourceRef: 'mid-size lighting console class' },
  'dmx-node': { w: 200, h: 50, d: 130, provenance: 'estimated', sourceRef: '2-port DMX/Art-Net node class' },
  'dmx-splitter': { w: 483, h: 44, d: 200, provenance: 'estimated', sourceRef: '19-inch 1U DMX splitter class' },
  'dimmer-pack': { w: 483, h: 133, d: 350, provenance: 'estimated', sourceRef: '19-inch 3U 6ch dimmer class' },
  'power-distro': { w: 483, h: 177, d: 380, provenance: 'estimated', sourceRef: '19-inch 4U power distro class' },
  'generic-box': { w: 300, h: 200, d: 300, provenance: 'estimated', sourceRef: 'unknown device class' },
};

export interface ResolvedBodyDimensions {
  family: DeviceModelFamily;
  wM: number;
  hM: number;
  dM: number;
  provenance: 'datasheet' | 'estimated';
  datasheetUrl?: string;
  sourceRef?: string;
}

function toMeters(family: DeviceModelFamily, d: DeviceDimensionsMm): ResolvedBodyDimensions {
  return {
    family,
    wM: d.w / 1000,
    hM: d.h / 1000,
    dM: d.d / 1000,
    provenance: d.provenance,
    ...(d.datasheetUrl ? { datasheetUrl: d.datasheetUrl } : {}),
    ...(d.sourceRef ? { sourceRef: d.sourceRef } : {}),
  };
}

/** `[W, D, H]` datasheet tuple → dims; datasheet only when the entry is manufacturer-verified. */
function fromTuple(
  family: DeviceModelFamily,
  tuple: [number, number, number] | undefined,
  verified: boolean,
  url: string | undefined,
): ResolvedBodyDimensions | null {
  if (!tuple || !tuple.every((v) => Number.isFinite(v) && v > 0)) return null;
  const [w, d, h] = tuple;
  return toMeters(family, {
    w,
    h,
    d,
    provenance: verified && url ? 'datasheet' : 'estimated',
    ...(url ? { datasheetUrl: url } : {}),
    sourceRef: 'catalog dimensionsMm [W, D, H]',
  });
}

export function resolveFixtureBodyDimensions(
  fixture: { kind: string; specId?: string; panelSize?: { widthM: number; heightM: number } },
): ResolvedBodyDimensions {
  const family = resolveDeviceModelFamily(fixture.kind, fixture.specId);
  const specId = fixture.specId;
  if (family === 'led-panel') {
    const fb = FAMILY_FALLBACK_DIMENSIONS_MM['led-panel'];
    return {
      family,
      wM: fixture.panelSize?.widthM ?? 5.6,
      hM: fixture.panelSize?.heightM ?? 1.6,
      dM: fb.d / 1000,
      provenance: 'estimated',
      sourceRef: 'panelSize (user) + LED cabinet depth class estimate',
    };
  }
  if (specId) {
    const light = LIGHTING_CATALOG[specId]?.dimensionsMm;
    if (light) return toMeters(family, light);
    const atmo = ATMOSPHERE_CATALOG[specId]?.dimensionsMm;
    if (atmo) return toMeters(family, atmo);
    const audio = AUDIO_CATALOG[specId];
    if (audio) {
      const r = fromTuple(
        family,
        audio.dimensionsMm,
        audio.provenance === 'manufacturer-verified',
        audio.specSources?.[0]?.url,
      );
      if (r) return r;
    }
  }
  return toMeters(family, FAMILY_FALLBACK_DIMENSIONS_MM[family]);
}

export interface ProjectorModelGeometry extends ResolvedBodyDimensions {
  /** Lens center offset from chassis center, meters, in chassis-local X (right) / Y (up). */
  lensOffsetXM: number;
  lensOffsetYM: number;
  lensRadiusM: number;
  /** Ultra-short-throw: light exits a top-front mirror window instead of a front barrel. */
  ultraShortThrow: boolean;
  /** Large-venue chassis get carry handles + rigging frame corners. */
  largeVenue: boolean;
}

export function resolveProjectorModelGeometry(specId: string): ProjectorModelGeometry {
  const resolved = resolveProjectorSpec(specId);
  const spec = resolved.resolved ? resolved.spec : undefined;
  const base =
    fromTuple(
      'projector',
      spec?.dimensionsMm,
      spec?.provenance === 'manufacturer-verified',
      spec?.specSources?.[0]?.url,
    ) ?? toMeters('projector', FAMILY_FALLBACK_DIMENSIONS_MM.projector);
  const ust = (spec?.throwRatioMax ?? 1) <= 0.4;
  const largeVenue = (spec?.lumens ?? 0) >= 9000 || base.wM >= 0.48;
  // Fixed-offset DLP/short-throw lenses sit off the vertical center; bodies with lens shift keep it centered.
  const fixedOffset = (spec?.nativeVOffsetPct ?? 0) > 0 && (spec?.vShiftMaxPct ?? 0) === 0;
  const lensRadiusM = Math.min(base.hM * 0.36, base.wM * 0.16);
  return {
    ...base,
    lensOffsetXM: largeVenue || ust ? 0 : -base.wM * 0.18,
    lensOffsetYM: fixedOffset ? -base.hM * 0.12 : 0,
    lensRadiusM,
    ultraShortThrow: ust,
    largeVenue,
  };
}

/** Fixtures above this height are rigged hanging (base up) from truss/pipe; below they stand on the floor. */
export const HUNG_FIXTURE_MIN_HEIGHT_M = 1.8;

export function isHungFixture(position: Vec3): boolean {
  return position.y >= HUNG_FIXTURE_MIN_HEIGHT_M;
}

/**
 * Pan/tilt (radians) so a yoke fixture's beam points from `position` to `target`.
 * Model frame: base on local -Y, beam at tilt 0 along local +Y; pan rotates the yoke about local Y,
 * tilt rotates the head about the yoke's X axis. Hung fixtures are flipped by π about local Z.
 */
export function computeYokePanTilt(position: Vec3, target: Vec3, hung = isHungFixture(position)) {
  let dx = target.x - position.x;
  let dy = target.y - position.y;
  const dz = target.z - position.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return { panRad: 0, tiltRad: 0, hung, distanceM: 0 };
  if (hung) {
    // Rotation by π about Z maps (x, y, z) → (-x, -y, z).
    dx = -dx;
    dy = -dy;
  }
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  const tiltRad = Math.acos(Math.max(-1, Math.min(1, uy)));
  const panRad = Math.hypot(ux, uz) < 1e-9 ? 0 : Math.atan2(ux, uz);
  return { panRad, tiltRad, hung, distanceM: len };
}

/** Yaw (radians about +Y) and pitch (about local X) so a box's front (-Z) faces the target. */
export function computeFaceTargetYawPitch(position: Vec3, target: Vec3) {
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const dz = target.z - position.z;
  const horiz = Math.hypot(dx, dz);
  if (horiz < 1e-9 && Math.abs(dy) < 1e-9) return { yawRad: 0, pitchRad: 0 };
  return { yawRad: Math.atan2(-dx, -dz), pitchRad: Math.atan2(dy, Math.max(horiz, 1e-9)) };
}

export interface LedWallModelLayout {
  cols: number;
  rows: number;
  cabinetWM: number;
  cabinetHM: number;
  cabinetDM: number;
  widthM: number;
  heightM: number;
  provenance: 'datasheet' | 'estimated';
  sourceRef: string;
  /** Cabinet centers in wall-local meters: origin = bottom-center, +X right, +Y up, face toward +Z. */
  centers: Array<{ x: number; y: number }>;
}

/** Hard cap so a typo (e.g. 400×400) cannot freeze the viewport; real walls stay far below. */
export const LED_WALL_MAX_RENDERED_CABINETS = 4096;

export function computeLedWallModelLayout(
  group: Pick<LedWallGroup, 'cols' | 'rows' | 'specId'>,
  catalog: Record<string, LedWallSpec> = LED_WALL_CATALOG,
): LedWallModelLayout {
  const spec = catalog[group.specId];
  const fb = FAMILY_FALLBACK_DIMENSIONS_MM['led-wall-cabinet'];
  const cols = Number.isInteger(group.cols) && group.cols > 0 ? group.cols : 1;
  const rows = Number.isInteger(group.rows) && group.rows > 0 ? group.rows : 1;
  const wMm = spec?.cabinetSizeMm.w ?? fb.w;
  const hMm = spec?.cabinetSizeMm.h ?? fb.h;
  const dMm = spec?.dimensionsMm?.d ?? fb.d;
  const depthFromDatasheet = spec?.dimensionsMm?.provenance === 'datasheet';
  const cabinetWM = wMm / 1000;
  const cabinetHM = hMm / 1000;
  const widthM = cols * cabinetWM;
  const centers: Array<{ x: number; y: number }> = [];
  outer: for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (centers.length >= LED_WALL_MAX_RENDERED_CABINETS) break outer;
      centers.push({ x: -widthM / 2 + (c + 0.5) * cabinetWM, y: (r + 0.5) * cabinetHM });
    }
  }
  return {
    cols,
    rows,
    cabinetWM,
    cabinetHM,
    cabinetDM: dMm / 1000,
    widthM,
    heightM: rows * cabinetHM,
    provenance: spec && depthFromDatasheet ? 'datasheet' : 'estimated',
    sourceRef: spec
      ? `${spec.id} cabinetSizeMm ${wMm}x${hMm}${depthFromDatasheet ? '' : ` + ${dMm} mm depth estimate`}`
      : `unknown spec "${group.specId}" → ${fb.sourceRef}`,
    centers,
  };
}

export type CableSignalKind = 'video' | 'dmx' | 'power' | 'data' | 'audio';

/** Jacket colors per signal (common rental-house coding; purely visual). */
export const CABLE_SIGNAL_COLORS: Record<CableSignalKind, string> = {
  video: '#38BDF8',
  dmx: '#C084FC',
  power: '#FB923C',
  data: '#2EE6A6',
  audio: '#FACC15',
};

export const CABLE_SIGNAL_RADIUS_M: Record<CableSignalKind, number> = {
  video: 0.006,
  dmx: 0.0045,
  power: 0.009,
  data: 0.003,
  audio: 0.0045,
};

export function cableSignalFromAvLink(signal: 'video' | 'audio' | 'control' | 'sync'): CableSignalKind {
  if (signal === 'audio') return 'audio';
  if (signal === 'control') return 'data';
  return 'video';
}

/**
 * Sagging cable path between two points (parabolic approximation of a catenary).
 * Midpoint drop = `sagRatio × span`; points never go below `floorY` when given.
 */
export function computeCableSagPoints(
  a: Vec3,
  b: Vec3,
  opts: { sagRatio?: number; segments?: number; floorY?: number } = {},
): Vec3[] {
  const segments = Math.max(2, Math.min(64, Math.round(opts.segments ?? 16)));
  const span = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const sag = Math.max(0, opts.sagRatio ?? 0.06) * span;
  const pts: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    let y = a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t);
    if (opts.floorY !== undefined) y = Math.max(opts.floorY, y);
    pts.push({ x: a.x + (b.x - a.x) * t, y, z: a.z + (b.z - a.z) * t });
  }
  return pts;
}
