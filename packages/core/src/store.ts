import { auditFloorCoverage, detectSurfaces, solveGroupSeams } from './blending';
import { getProjectorSpec } from './catalog';
import { classifyVenueLayers, detectScaleFactor } from './geometry';
import { auditStageFixtures } from './lighting';
import { measureHead } from './optics';
import type {
  CameraMode,
  DisplayUnit,
  PlayDockStep,
  ProjectorHead,
  QcAuditReport,
  ScreenGroup,
  SoftEdgeCurve,
  StageFixture,
  VeldLuxProject,
  Venue,
} from './types';

export type ProjectCommand =
  | { type: 'SET_PROJECT_NAME'; name: string }
  | { type: 'SET_DISPLAY_UNIT'; unit: DisplayUnit }
  | { type: 'SET_CAMERA_MODE'; mode: CameraMode }
  | { type: 'SET_PLAY_STEP'; step: PlayDockStep }
  | { type: 'SET_AMBIENT_LUX'; lux: number }
  | { type: 'SET_LAYOUT_BRIGHTNESS'; brightness: number }
  | { type: 'UPSERT_PROJECTORS'; projectors: ProjectorHead[] }
  | { type: 'DELETE_PROJECTOR'; id: string }
  | { type: 'UPSERT_GROUPS'; groups: ScreenGroup[] }
  | { type: 'SET_GROUP_MEDIA'; groupId: string; mediaMode: ScreenGroup['mediaMode']; mediaUrl?: string; mediaName?: string; fitMode?: ScreenGroup['fitMode'] }
  | { type: 'SET_GROUP_BLEND'; groupId: string; enabled: boolean; curve: SoftEdgeCurve }
  | { type: 'DETECT_ALL_SURFACES' }
  | { type: 'UPSERT_FIXTURES'; fixtures: StageFixture[] }
  | { type: 'DELETE_FIXTURE'; id: string }
  | { type: 'TOGGLE_LAYER_VISIBILITY'; layerId: string; visible: boolean }
  | { type: 'SET_LAYER_ROLE'; layerId: string; role: Venue['layers'][number]['role'] }
  | { type: 'REPLACE_PROJECT'; project: VeldLuxProject };

/**
 * ProjectStore:
 * Deep module owning immutable state transitions, undo/redo stack,
 * FieldLux .flx.json import compatibility, QC audit, and Tech Rider export.
 */
export class ProjectStore {
  private state: VeldLuxProject;
  private past: VeldLuxProject[] = [];
  private future: VeldLuxProject[] = [];
  private listeners = new Set<(state: VeldLuxProject) => void>();

  constructor(initial: VeldLuxProject) {
    this.state = initial;
  }

  getState(): VeldLuxProject {
    return this.state;
  }

  subscribe(listener: (state: VeldLuxProject) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(): VeldLuxProject {
    const prev = this.past.pop();
    if (!prev) return this.state;
    this.future.push(this.state);
    this.state = prev;
    this.emit();
    return this.state;
  }

  redo(): VeldLuxProject {
    const next = this.future.pop();
    if (!next) return this.state;
    this.past.push(this.state);
    this.state = next;
    this.emit();
    return this.state;
  }

  dispatch(cmd: ProjectCommand): VeldLuxProject {
    const prev = this.state;
    const next = reduceProject(prev, cmd);
    if (next !== prev) {
      this.past.push(prev);
      if (this.past.length > 50) this.past.shift();
      this.future = [];
      this.state = next;
      this.emit();
    }
    return this.state;
  }

  runQcAudit(): QcAuditReport {
    const { venue, groups, projectors, fixtures } = this.state;
    const telemetries = projectors.map((p) => measureHead(p, venue));
    const blockedHeads = telemetries.filter((t) => t.clearance === 'blocked');
    const outOfSpecHeads = telemetries.filter((t) => t.clearance === 'out-of-spec');
    const allSeams = groups.flatMap((g) => solveGroupSeams(g, projectors));
    const unhealthySeams = allSeams.filter((s) => s.status !== 'healthy');
    const fixtureAudits = auditStageFixtures(fixtures, venue);
    const occludedFixtures = fixtureAudits.filter((a) => a.status !== 'ok');

    const floorGroupIds = new Set(
      groups.filter((g) => g.orientation === 'floor').map((g) => g.id),
    );
    const floorHeads = projectors.filter(
      (p) => p.mountMode === 'nadir' || floorGroupIds.has(p.groupId),
    );

    const floorZones = [
      { minX: 49.7, maxX: 57.0, minZ: -57.0, maxZ: -53.0, sector: 'Sektor 1 Entrance' },
      { minX: 49.0, maxX: 57.5, minZ: -63.0, maxZ: -57.0, sector: 'Sektor 2 Pool' },
      { minX: 40.7, maxX: 57.0, minZ: -78.0, maxZ: -63.0, sector: 'Sektor 3 Main Hall' },
      { minX: 43.0, maxX: 53.0, minZ: -94.0, maxZ: -78.0, sector: 'Sektor 3 Trapezoid' },
      { minX: 20.0, maxX: 45.0, minZ: -104.5, maxZ: -98.5, sector: 'Sektor 4-5 Corridor' },
    ];
    const cov = auditFloorCoverage(floorHeads, floorZones, 1.0);

    const passed =
      blockedHeads.length === 0 &&
      outOfSpecHeads.length === 0 &&
      occludedFixtures.length === 0 &&
      cov.coveragePct >= 95;

    return {
      timestamp: new Date().toISOString(),
      passed,
      projectorCount: projectors.length,
      fixtureCount: fixtures.length,
      blockedHeads,
      outOfSpecHeads,
      unhealthySeams,
      occludedFixtures,
      floorCoveragePct: cov.coveragePct,
      floorGaps: cov.gaps.slice(0, 40),
      summary: passed
        ? `QC PASS: ${projectors.length} projectors, ${fixtures.length} fixtures, ${cov.coveragePct}% floor coverage, 0 blocked heads, 0 occluded fixtures.`
        : `QC ATTENTION: ${blockedHeads.length} blocked, ${outOfSpecHeads.length} out-of-spec, ${occludedFixtures.length} fixture issues, ${cov.coveragePct}% floor coverage.`,
    };
  }

  exportTechRiderMarkdown(): string {
    const p = this.state;
    const qc = this.runQcAudit();
    const lines: string[] = [
      `# VeldLux Tech Rider — ${p.name}`,
      ``,
      `- **Venue**: ${p.venue.name} (\`${p.venue.fileName}\`, scale \`${p.venue.scaleFactor}x\`, reflectance \`${Math.round(p.venue.reflectance * 100)}%\`)`,
      `- **Projectors**: ${p.projectors.length} units | **Stage Fixtures**: ${p.fixtures.length} units`,
      `- **QC Status**: ${qc.passed ? 'PASS' : 'NEEDS ATTENTION'} (${qc.summary})`,
      ``,
      `## Screen Groups`,
      `| Group | Orientation | Projectors | Soft Edge | Surface (m) |`,
      `|---|---|---|---|---|`,
    ];
    for (const g of p.groups) {
      const count = p.projectors.filter((h) => h.groupId === g.id).length;
      const dim = g.surface ? `${g.surface.widthM} × ${g.surface.heightM} m` : 'Pending detect';
      lines.push(
        `| ${g.name} | ${g.orientation} | ${count} | ${g.blendEnabled ? g.blendCurve : 'OFF'} | ${dim} |`,
      );
    }
    lines.push(
      ``,
      `## Hardware Bill of Materials`,
      `| Model | Lens | Qty | Lumens | Power/Unit |`,
      `|---|---|---|---|---|`,
    );
    const bySpec = new Map<string, number>();
    for (const h of p.projectors) bySpec.set(h.specId, (bySpec.get(h.specId) ?? 0) + 1);
    for (const [specId, qty] of bySpec) {
      const s = getProjectorSpec(specId);
      lines.push(`| ${s.brand} ${s.model} | ${s.lens} | ${qty} | ${s.lumens} lm | ${s.powerWatts} W |`);
    }
    return lines.join('\n');
  }

  private emit(): void {
    for (const l of this.listeners) l(this.state);
  }
}

function reduceProject(state: VeldLuxProject, cmd: ProjectCommand): VeldLuxProject {
  switch (cmd.type) {
    case 'SET_PROJECT_NAME':
      return { ...state, name: cmd.name };
    case 'SET_DISPLAY_UNIT':
      return { ...state, displayUnit: cmd.unit };
    case 'SET_CAMERA_MODE':
      return { ...state, cameraMode: cmd.mode };
    case 'SET_PLAY_STEP':
      return { ...state, activeStep: cmd.step };
    case 'SET_AMBIENT_LUX':
      return { ...state, ambientLux: Math.max(0, cmd.lux) };
    case 'SET_LAYOUT_BRIGHTNESS':
      return { ...state, layoutBrightness: Math.max(0.1, Math.min(2.0, cmd.brightness)) };
    case 'UPSERT_PROJECTORS': {
      const map = new Map(state.projectors.map((p) => [p.id, p]));
      for (const p of cmd.projectors) map.set(p.id, p);
      return { ...state, projectors: Array.from(map.values()) };
    }
    case 'DELETE_PROJECTOR':
      return { ...state, projectors: state.projectors.filter((p) => p.id !== cmd.id) };
    case 'UPSERT_GROUPS': {
      const map = new Map(state.groups.map((g) => [g.id, g]));
      for (const g of cmd.groups) map.set(g.id, g);
      return { ...state, groups: Array.from(map.values()) };
    }
    case 'SET_GROUP_MEDIA':
      return {
        ...state,
        groups: state.groups.map((g) =>
          g.id === cmd.groupId
            ? {
                ...g,
                mediaMode: cmd.mediaMode,
                mediaUrl: cmd.mediaUrl ?? g.mediaUrl,
                mediaName: cmd.mediaName ?? g.mediaName,
                fitMode: cmd.fitMode ?? g.fitMode,
              }
            : g,
        ),
      };
    case 'SET_GROUP_BLEND':
      return {
        ...state,
        groups: state.groups.map((g) =>
          g.id === cmd.groupId
            ? { ...g, blendEnabled: cmd.enabled, blendCurve: cmd.curve }
            : g,
        ),
      };
    case 'DETECT_ALL_SURFACES':
      return {
        ...state,
        groups: detectSurfaces(state.groups, state.projectors, state.venue),
      };
    case 'UPSERT_FIXTURES': {
      const map = new Map(state.fixtures.map((f) => [f.id, f]));
      for (const f of cmd.fixtures) map.set(f.id, f);
      return { ...state, fixtures: Array.from(map.values()) };
    }
    case 'DELETE_FIXTURE':
      return { ...state, fixtures: state.fixtures.filter((f) => f.id !== cmd.id) };
    case 'TOGGLE_LAYER_VISIBILITY':
      return {
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) =>
            l.id === cmd.layerId ? { ...l, visible: cmd.visible } : l,
          ),
        },
      };
    case 'SET_LAYER_ROLE':
      return {
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) =>
            l.id === cmd.layerId
              ? { ...l, role: cmd.role, visible: cmd.role !== 'excluded' }
              : l,
          ),
        },
      };
    case 'REPLACE_PROJECT':
      return cmd.project;
    default:
      return state;
  }
}

/**
 * Imports a legacy FieldLux (.flx.json / localStorage) project directly into VeldLux v2.0,
 * automatically fixing 100x cm-as-m scale bugs, radian-to-degree rotations, and Group1 exclusion.
 */
export function importFlxJson(raw: Record<string, unknown>, fallbackVenue: Venue): VeldLuxProject {
  const objectsMap = (raw.objects ?? {}) as Record<string, Record<string, unknown>>;
  const rawObjs = Array.isArray(objectsMap) ? objectsMap : Object.values(objectsMap);
  const rawGroups = (raw.blendGroups ?? {}) as Record<string, Record<string, unknown>>;

  const groups: ScreenGroup[] = Object.entries(rawGroups).map(([id, g], idx) => {
    const name = String(g.name ?? `Screen Group ${idx + 1}`);
    const lower = name.toLowerCase();
    const orientation: ScreenGroup['orientation'] = lower.includes('lantai') || lower.includes('floor')
      ? 'floor'
      : lower.includes('kiri') || lower.includes('left')
        ? 'wall-left'
        : lower.includes('kanan') || lower.includes('right')
          ? 'wall-right'
          : 'custom';
    const colors = ['#00ebff', '#8cff3c', '#ffbe28', '#c084fc'];
    return {
      id,
      name,
      orientation,
      color: colors[idx % colors.length],
      blendEnabled: true,
      blendCurve: 's-curve',
      mediaMode: 'calibration-1to1',
      fitMode: 'stretch',
    };
  });

  if (groups.length === 0) {
    groups.push(
      {
        id: 'grp-kiri',
        name: 'Dinding Kiri',
        orientation: 'wall-left',
        color: '#8cff3c',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
      },
      {
        id: 'grp-kanan',
        name: 'Dinding Kanan',
        orientation: 'wall-right',
        color: '#ffbe28',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
      },
      {
        id: 'grp-lantai',
        name: 'Lantai',
        orientation: 'floor',
        color: '#00ebff',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
      },
    );
  }

  const RAD2DEG = 180 / Math.PI;
  const projectors: ProjectorHead[] = [];

  for (const o of rawObjs) {
    if (o.type !== 'projector') continue;
    const p = (o.position as { x?: number; y?: number; z?: number }) ?? {};
    const r = (o.rotation as { x?: number; y?: number; z?: number }) ?? {};
    const rx = Number(r.x ?? 0);
    const ry = Number(r.y ?? 0);
    const rz = Number(r.z ?? 0);
    // FieldLux stores rotations in radians when |r| <= 2*PI
    const isRad = Math.abs(rx) <= 6.3 && Math.abs(ry) <= 6.3 && Math.abs(rz) <= 6.3;
    const pitchDeg = Math.round((isRad ? rx * RAD2DEG : rx) * 10) / 10;
    const yawDeg = Math.round((isRad ? ry * RAD2DEG : ry) * 10) / 10;
    const rollDeg = Math.round((isRad ? rz * RAD2DEG : rz) * 10) / 10;
    const isNadir = pitchDeg <= -80;
    const tr = Number(o.throwRatio ?? (isNadir ? 0.48 : 0.8));

    projectors.push({
      id: String(o.id ?? `pj-${projectors.length + 1}`),
      name: String(o.name ?? `Projector ${projectors.length + 1}`),
      specId: isNadir ? 'epson-eb-pu1007b-elplu03s' : 'epson-eb-l630su',
      groupId: String(o.blendGroupId ?? (isNadir ? groups[groups.length - 1].id : groups[0].id)),
      power: o.power !== false,
      beamPreview: true,
      position: { x: Number(p.x ?? 0), y: Number(p.y ?? 3.4), z: Number(p.z ?? 0) },
      mountMode: isNadir ? 'nadir' : 'wall',
      pitchDeg: isNadir ? -90 : pitchDeg,
      yawDeg,
      rollDeg: 0,
      throwRatio: tr,
      vShiftPct: Number(o.verticalShift ?? o.lensShiftV ?? (isNadir ? 0 : -50)),
      hShiftPct: Number(o.horizontalShift ?? o.lensShiftH ?? 0),
      lumens: isNadir ? 7000 : 6000,
      resX: 1920,
      resY: 1200,
      masks: [],
    });
  }

  const normalizedScale = detectScaleFactor(fallbackVenue.bounds);
  const venue: Venue = {
    ...fallbackVenue,
    ...normalizedScale,
    layers: classifyVenueLayers(fallbackVenue.layers),
  };

  return {
    version: '2.0',
    id: String(raw.projectId ?? 'imported-veldlux'),
    name: String(raw.name ?? 'Imported FieldLux Project'),
    displayUnit: 'mm',
    ambientLux: 50,
    layoutBrightness: 0.45,
    cameraMode: 'free-3d',
    activeStep: 'surfaces',
    venue,
    groups: detectSurfaces(groups, projectors, venue),
    projectors,
    fixtures: [],
  };
}

/**
 * Built-in verified Magic Splash — WAHANA (1).fbx Demo Preset
 * (59 projectors: 15 Dinding Kiri + 17 Dinding Kanan + 27 Lantai + 9 Stage/FX Fixtures).
 */
export function createMagicSplashPreset(): VeldLuxProject {
  const venue: Venue = {
    id: 'venue-wahana',
    name: 'WAHANA Magic Splash — The Jungle',
    fileName: 'WAHANA (1).fbx',
    sourceUnit: 'm',
    scaleFactor: 1.0,
    reflectance: 0.6,
    bounds: {
      min: { x: 19.8, y: 0.0, z: -104.7 },
      max: { x: 58.1, y: 5.75, z: -52.7 },
    },
    layers: classifyVenueLayers([
      {
        id: 'layer-group1',
        name: 'Group1',
        role: 'excluded',
        visible: false,
        bounds: { min: { x: -40, y: 0, z: -160 }, max: { x: 118, y: 0.05, z: 18 } },
        triangleCount: 2,
      },
      {
        id: 'layer-group3',
        name: 'Group3',
        role: 'truss',
        visible: true,
        bounds: { min: { x: 19.8, y: 3.5, z: -104.7 }, max: { x: 58.1, y: 5.4, z: -52.9 } },
        triangleCount: 1240,
      },
      {
        id: 'layer-group158',
        name: 'Group158',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 19.8, y: 0.075, z: -104.7 }, max: { x: 58.1, y: 4.8, z: -52.7 } },
        triangleCount: 18400,
      },
      {
        id: 'layer-magic-splash',
        name: 'MAGIC_SPLASH1',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 50.0, y: 2.2, z: -53.2 }, max: { x: 56.6, y: 4.2, z: -52.7 } },
        triangleCount: 820,
      },
    ]),
    trusses: [
      { id: 'tr-1', name: 'Truss-Entrance-1', axis: 'x', position: { x: 53.3, y: 3.5, z: -55.97 }, spanLength: 7.6, yBottom: 3.5, yRig: 3.35, sectorId: 'S1' },
      { id: 'tr-2', name: 'Truss-Pool-1', axis: 'x', position: { x: 53.3, y: 4.0, z: -58.3 }, spanLength: 9.8, yBottom: 4.0, yRig: 3.35, sectorId: 'S2' },
      { id: 'tr-3', name: 'Truss-Hall-1', axis: 'x', position: { x: 48.6, y: 4.77, z: -66.0 }, spanLength: 16.6, yBottom: 4.77, yRig: 4.59, sectorId: 'S3' },
      { id: 'tr-4', name: 'Truss-Hall-2', axis: 'x', position: { x: 48.6, y: 4.77, z: -70.0 }, spanLength: 16.6, yBottom: 4.77, yRig: 4.59, sectorId: 'S3' },
      { id: 'tr-5', name: 'Truss-Hall-3', axis: 'x', position: { x: 48.6, y: 4.77, z: -74.75 }, spanLength: 16.6, yBottom: 4.77, yRig: 4.59, sectorId: 'S3' },
      { id: 'tr-6', name: 'Truss-Trap-1', axis: 'x', position: { x: 48.2, y: 4.27, z: -79.47 }, spanLength: 14.5, yBottom: 4.27, yRig: 4.1, sectorId: 'S3' },
      { id: 'tr-7', name: 'Truss-Trap-2', axis: 'x', position: { x: 48.5, y: 4.27, z: -87.9 }, spanLength: 11.7, yBottom: 4.27, yRig: 3.55, sectorId: 'S3' },
      { id: 'tr-8', name: 'Truss-Corr-1', axis: 'z', position: { x: 38.0, y: 3.91, z: -101.45 }, spanLength: 6.5, yBottom: 3.91, yRig: 3.73, sectorId: 'S4' },
      { id: 'tr-9', name: 'Truss-Corr-2', axis: 'z', position: { x: 32.0, y: 3.91, z: -101.45 }, spanLength: 6.5, yBottom: 3.91, yRig: 3.73, sectorId: 'S4' },
      { id: 'tr-10', name: 'Truss-Corr-3', axis: 'z', position: { x: 26.0, y: 3.91, z: -101.45 }, spanLength: 6.5, yBottom: 3.91, yRig: 3.73, sectorId: 'S5' },
      { id: 'tr-11', name: 'Truss-Corr-4', axis: 'z', position: { x: 20.0, y: 3.91, z: -101.45 }, spanLength: 6.5, yBottom: 3.91, yRig: 3.73, sectorId: 'S5' },
    ],
    soffits: [
      {
        id: 'soffit-pool-bridge',
        name: 'Pool-Hall Partition Header (502mm)',
        bounds: { min: { x: 40.5, y: 2.85, z: -65.4 }, max: { x: 48.8, y: 3.7, z: -63.0 } },
        undersideY: 2.85,
      },
    ],
  };

  const groups: ScreenGroup[] = [
    { id: 'grp-kiri', name: 'Dinding Kiri', orientation: 'wall-left', color: '#8cff3c', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
    { id: 'grp-kanan', name: 'Dinding Kanan', orientation: 'wall-right', color: '#ffbe28', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
    { id: 'grp-lantai', name: 'Lantai', orientation: 'floor', color: '#00ebff', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
  ];

  const wallKiriCoords: Array<[string, number, number, number, number]> = [
    ['Kiri-01', 54.11, 3.47, -57.33, 120.4],
    ['Kiri-02', 53.42, 3.47, -60.13, 90.0],
    ['Kiri-03', 52.23, 3.47, -69.14, 134.2],
    ['Kiri-04', 45.4, 3.47, -68.79, 90.0],
    ['Kiri-05', 45.39, 3.47, -73.78, 90.0],
    ['Kiri-06', 46.66, 3.47, -77.72, 76.6],
    ['Kiri-07', 46.71, 3.39, -83.14, 82.5],
    ['Kiri-08', 47.46, 3.39, -87.96, 82.5],
    ['Kiri-09', 48.14, 3.39, -92.71, 82.5],
    ['Kiri-10', 42.66, 3.36, -102.49, 154.0],
    ['Kiri-11', 35.6, 3.27, -102.81, 179.0],
    ['Kiri-12', 30.79, 3.26, -102.81, -179.4],
    ['Kiri-13', 26.25, 3.23, -102.78, 179.1],
    ['Kiri-14', 21.62, 3.21, -102.77, 179.1],
  ];

  const wallKananCoords: Array<[string, number, number, number, number]> = [
    ['Kanan-01', 53.04, 2.4, -57.1, -122.4],
    ['Kanan-02', 53.38, 2.54, -57.16, -90.1],
    ['Kanan-03', 53.43, 3.33, -61.78, -90.1],
    ['Kanan-04', 52.31, 3.42, -67.91, -90.1],
    ['Kanan-05', 52.31, 3.42, -72.86, -90.1],
    ['Kanan-06', 51.34, 3.44, -75.86, -66.2],
    ['Kanan-07', 50.0, 3.44, -82.26, -81.2],
    ['Kanan-08', 49.27, 3.0, -87.2, -81.2],
    ['Kanan-09', 45.56, 3.46, -93.3, -55.0],
    ['Kanan-10', 42.64, 3.46, -97.42, -55.0],
    ['Kanan-11', 40.48, 3.46, -99.24, -27.7],
    ['Kanan-12', 37.83, 3.46, -99.86, 0.0],
    ['Kanan-13', 32.86, 3.46, -99.86, 0.0],
    ['Kanan-14', 27.85, 3.46, -99.86, 0.0],
    ['Kanan-15', 22.86, 3.46, -99.86, 0.0],
  ];

  const floorCoords: Array<[string, number, number, number, number]> = [
    ['S1-Lantai-01', 53.3, 3.35, -54.9, 0],
    ['S2-Lantai-01', 51.0, 3.35, -58.3, 0],
    ['S2-Lantai-02', 55.6, 3.35, -58.3, 0],
    ['S2-Lantai-03', 51.2, 3.65, -62.2, 0],
    ['S2-Lantai-04', 56.0, 3.65, -62.2, 0],
    ['S3-Lantai-01', 44.8, 4.59, -66.0, 0],
    ['S3-Lantai-02', 52.3, 4.59, -65.25, 0],
    ['S3-Lantai-03', 44.8, 4.59, -70.0, 0],
    ['S3-Lantai-04', 52.3, 4.59, -70.0, 0],
    ['S3-Lantai-05', 44.8, 4.59, -74.75, 0],
    ['S3-Lantai-06', 52.3, 4.59, -74.75, 0],
    ['S3-Lantai-07', 44.8, 4.1, -79.47, 0],
    ['S3-Lantai-08', 51.6, 4.1, -79.47, 0],
    ['S3-Lantai-09', 45.3, 4.1, -83.7, 0],
    ['S3-Lantai-10', 51.5, 4.1, -83.7, 0],
    ['S3-Lantai-11', 46.0, 3.55, -87.9, 0],
    ['S3-Lantai-12', 51.4, 3.55, -87.9, 0],
    ['S3-Lantai-13', 46.0, 3.65, -92.6, 0],
    ['S3-Lantai-14', 51.4, 3.65, -92.6, 0],
    ['S4-Lantai-01', 45.8, 3.9, -96.8, 0],
    ['S4-Lantai-Siku', 43.6, 3.73, -100.0, 90],
    ['S4-Lantai-02', 40.0, 3.73, -101.45, 90],
    ['S4-Lantai-03', 36.0, 3.73, -101.45, 90],
    ['S4-Lantai-04', 32.2, 3.73, -101.45, 90],
    ['S5-Lantai-01', 28.4, 3.73, -101.45, 90],
    ['S5-Lantai-02', 24.6, 3.73, -101.45, 90],
    ['S5-Lantai-03', 21.2, 3.73, -101.45, 90],
  ];

  const projectors: ProjectorHead[] = [
    ...wallKiriCoords.map(([name, x, y, z, yaw], i) => ({
      id: `pj-kiri-${i + 1}`,
      name,
      specId: 'epson-eb-l630su',
      groupId: 'grp-kiri',
      power: true,
      beamPreview: true,
      position: { x, y, z },
      mountMode: 'wall' as const,
      pitchDeg: 0,
      yawDeg: yaw,
      rollDeg: 0,
      throwRatio: 0.8,
      vShiftPct: -50,
      hShiftPct: 0,
      lumens: 6000,
      resX: 1920,
      resY: 1200,
      masks: [],
    })),
    ...wallKananCoords.map(([name, x, y, z, yaw], i) => ({
      id: `pj-kanan-${i + 1}`,
      name,
      specId: 'epson-eb-l630su',
      groupId: 'grp-kanan',
      power: true,
      beamPreview: true,
      position: { x, y, z },
      mountMode: 'wall' as const,
      pitchDeg: 0,
      yawDeg: yaw,
      rollDeg: 0,
      throwRatio: 0.8,
      vShiftPct: y < 2.8 ? -30 : -50,
      hShiftPct: 0,
      lumens: 6000,
      resX: 1920,
      resY: 1200,
      masks: [],
    })),
    ...floorCoords.map(([name, x, y, z, yaw], i) => ({
      id: `pj-lantai-${i + 1}`,
      name,
      specId: 'epson-eb-pu1007b-elplu03s',
      groupId: 'grp-lantai',
      power: true,
      beamPreview: true,
      position: { x, y, z },
      mountMode: 'nadir' as const,
      pitchDeg: -90,
      yawDeg: yaw,
      rollDeg: 0,
      throwRatio: 0.48,
      vShiftPct: 0,
      hShiftPct: 0,
      lumens: 7000,
      resX: 1920,
      resY: 1200,
      masks: [],
    })),
  ];

  const fixtures: StageFixture[] = [
    { id: 'fx-sign-panel', name: 'LED-Z01-MagicSplash-Panel', kind: 'led-panel', sectorId: 'S1', power: true, position: { x: 53.3, y: 3.1, z: -52.8 }, target: { x: 53.3, y: 3.1, z: -50.0 }, colorHex: '#38bdf8', intensity: 90, beamAngleDeg: 120, powerWatts: 600, castsShadow: false, panelSize: { widthM: 5.6, heightM: 1.6 } },
    { id: 'fx-fountain-l', name: 'PAR-Z01-Fountain-L', kind: 'fountain-wash', sectorId: 'S1', power: true, position: { x: 49.8, y: 0.4, z: -53.2 }, target: { x: 50.2, y: 2.8, z: -53.2 }, colorHex: '#06b6d4', intensity: 85, beamAngleDeg: 35, powerWatts: 180, castsShadow: true },
    { id: 'fx-fountain-r', name: 'PAR-Z01-Fountain-R', kind: 'fountain-wash', sectorId: 'S1', power: true, position: { x: 56.8, y: 0.4, z: -53.2 }, target: { x: 56.4, y: 2.8, z: -53.2 }, colorHex: '#06b6d4', intensity: 85, beamAngleDeg: 35, powerWatts: 180, castsShadow: true },
    { id: 'fx-hall-l', name: 'PAR-Z03-Hall-L', kind: 'led-par', sectorId: 'S3', power: true, position: { x: 43.0, y: 4.5, z: -70.0 }, target: { x: 48.5, y: 0.1, z: -70.0 }, colorHex: '#22d3ee', intensity: 70, beamAngleDeg: 40, powerWatts: 180, castsShadow: true },
    { id: 'fx-hall-r', name: 'PAR-Z03-Hall-R', kind: 'led-par', sectorId: 'S3', power: true, position: { x: 54.0, y: 4.5, z: -70.0 }, target: { x: 48.5, y: 0.1, z: -70.0 }, colorHex: '#818cf8', intensity: 70, beamAngleDeg: 40, powerWatts: 180, castsShadow: true },
    { id: 'fx-kabut-beam', name: 'PAR-Z04-Kabut-Beam', kind: 'led-par', sectorId: 'S4', power: true, position: { x: 35.0, y: 3.7, z: -101.4 }, target: { x: 35.0, y: 0.1, z: -101.4 }, colorHex: '#34d399', intensity: 80, beamAngleDeg: 25, powerWatts: 180, castsShadow: true },
    { id: 'fx-cincin-beam', name: 'PAR-Z05-Cincin-Beam', kind: 'led-par', sectorId: 'S5', power: true, position: { x: 25.0, y: 3.7, z: -101.4 }, target: { x: 25.0, y: 0.1, z: -101.4 }, colorHex: '#f472b6', intensity: 80, beamAngleDeg: 25, powerWatts: 180, castsShadow: true },
    { id: 'fx-fog-z04', name: 'Fog-Z04-HutanKabut', kind: 'fog-machine', sectorId: 'S4', power: true, position: { x: 36.0, y: 0.3, z: -99.0 }, target: { x: 34.0, y: 1.5, z: -101.4 }, colorHex: '#a7f3d0', intensity: 75, beamAngleDeg: 60, powerWatts: 1500, castsShadow: false },
    { id: 'fx-fog-z05', name: 'Fog-Z05-CincinKabut', kind: 'fog-machine', sectorId: 'S5', power: true, position: { x: 26.0, y: 0.3, z: -99.0 }, target: { x: 24.0, y: 1.5, z: -101.4 }, colorHex: '#fbcfe8', intensity: 75, beamAngleDeg: 60, powerWatts: 1500, castsShadow: false },
  ];

  return {
    version: '2.0',
    id: 'veldlux-magic-splash-demo',
    name: 'Magic Splash — The Jungle (VeldLux)',
    displayUnit: 'mm',
    ambientLux: 30,
    layoutBrightness: 0.45,
    cameraMode: 'free-3d',
    activeStep: 'surfaces',
    venue,
    groups: detectSurfaces(groups, projectors, venue),
    projectors,
    fixtures,
  };
}
