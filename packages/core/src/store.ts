import { validateMoveToGroup, isProjectionGroup, type GroupRole } from './sceneTree';
import { resolveGroupMediaKind } from './media';
import {
  auditFloorCoverage,
  auditWallCoverage,
  detectSurfacesAndSlices,
  solveGroupSeams,
} from './blending';
import {
  getProjectorSpec,
  hydrateProjectorHead,
  matchCatalogSpecByModelAndThrow,
} from './catalog';
import { classifyVenueLayers, detectScaleFactor, rescaleVenuePhysical, resolveVenueFloorZones } from './geometry';
import { auditStageFixtures, hydrateStageFixture } from './lighting';
import { extrudeVenueFromFloorPlan } from './modeling2d';
import { applyDrawnFloorsToProject } from './drawFloor';
import { applyVenueCalibrationToProject, type VenueCalibrationTarget } from './modelCalibration';
import { measureHead, snapHeadToNearestTruss, solveFloorGrid, solveWallSpan } from './optics';
import { planVenueProjectorsAndFeasibility, materializePartitionPlanToHeads } from './feasibility';
import { evaluateSurfacePhotometrics } from './photometrics';
import { synthesizeAvRigForProject } from './signalChain';
import { autoChainDmx, autoChainPower, autoPatchDmx, listProductionItems } from './productionRig';
import {
  buildNonProjectorCopies,
  findSceneItem,
  planDuplicateSceneItemIds,
  reassignNonProjectorGroup,
  removeNonProjectorItems,
  renameSceneItemInProject,
  SCENE_ITEM_DUPLICATE_OFFSET_M,
  setNonProjectorItemsGroup,
  setSceneItemFlagsInProject,
} from './sceneItems';
import { FIXTURE_KINDS } from './types';
import type {
  AmbientPreset,
  AtmosphereSettings,
  AudienceTestPoint,
  AudienceZone,
  AvRigLink,
  AvRigNode,
  AvRigState,
  CameraMode,
  ControlPowerDevice,
  CornerPinWarp,
  DisplayUnit,
  FloorPlanRoomPolygon,
  FloorPlanSpec,
  HeatmapMode,
  HeatmapScale,
  InfrastructureMethod,
  LedWallGroup,
  PlayDockStep,
  PolygonMask,
  PowerControlMethod,
  ProductionCable,
  ProjectionTargetPartition,
  ProjectorHead,
  QcAuditReport,
  ScaleFigure,
  ScreenGroup,
  SensorHead,
  ShowCue,
  SoftEdgeCurve,
  StageDatum,
  StageFixture,
  SurfaceMaterialOverride,
  Vec3,
  VeldLuxProject,
  Venue,
  VenueResizeMode,
  WorkspaceMode,
} from './types';

export type PresetId =
  | 'magic-splash-60pj'
  | 'magic-splash-27pj-xcross'
  | 'demo-2d-floorplan'
  | 'blank-studio';

export interface EnvironmentPatch {
  ambientLux?: number;
  ambientPreset?: AmbientPreset;
  layoutBrightness?: number;
  reflectance?: number;
  screenGain?: number;
  fogDensity?: number;
  ventilationAch?: number;
  atmosphere?: AtmosphereSettings;
  ceilingLidHidden?: boolean;
  ceilingClipY?: number;
  wireframeOverlay?: boolean;
  faceNormalOverlay?: boolean;
  humanReferenceVisible?: boolean;
  heatmapMode?: HeatmapMode;
  heatmapScale?: HeatmapScale;
  heatmapTargetLux?: number;
  heatmapMaxLux?: number;
  showHeatmapValues?: boolean;
}

/** Origin of a projector edit; decides which `lockedAxes` apply (see UPSERT_PROJECTORS). */
export type ProjectorEditSource = 'manual' | 'aim' | 'agent';

export type ProjectCommand =
  | { type: 'SET_PROJECT_NAME'; name: string }
  | { type: 'SET_DISPLAY_UNIT'; unit: DisplayUnit }
  | { type: 'SET_CAMERA_MODE'; mode: CameraMode }
  | { type: 'SET_WORKSPACE_MODE'; mode: WorkspaceMode }
  | { type: 'SET_PLAY_STEP'; step: PlayDockStep }
  | { type: 'SET_AMBIENT_LUX'; lux: number }
  | { type: 'SET_LAYOUT_BRIGHTNESS'; brightness: number }
  | { type: 'SET_ENVIRONMENT'; patch: EnvironmentPatch }
  | {
      type: 'UPSERT_PROJECTORS';
      /**
       * Who is editing. `lockedAxes` hold MANUAL transforms only:
       * - 'manual' (default): gizmo drag / numeric input / nudge — every locked axis is held.
       * - 'aim': aim/target (Aim T, set target, auto-aim) — orientation (pitch/yaw/roll,
       *   mountMode) follows the target even if locked; locked position axes are still held.
       * - 'agent': MCP / automation — locks are not applied.
       * Undo/redo restore snapshots and never go through this check.
       */
      source?: ProjectorEditSource;
      projectors: Array<
        Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'name' | 'groupId' | 'position'>
      >;
    }
  | {
      type: 'ADD_PROJECTOR';
      projectors: Array<Partial<ProjectorHead> & { id?: string; name?: string }>;
    }
  | {
      type: 'SET_PROJECTOR_MEDIA';
      projectorId: string;
      mediaMode: NonNullable<ProjectorHead['mediaMode']>;
      mediaUrl?: string;
      mediaName?: string;
      mediaKind?: ProjectorHead['mediaKind'];
      fitMode?: ProjectorHead['fitMode'];
    }
  | { type: 'UNGROUP_PROJECTORS'; projectorIds: string[] }
  | { type: 'ADD_GROUP_MEMBERS'; groupId: string; projectorIds: string[] }
  | { type: 'REMOVE_GROUP_MEMBERS'; groupId: string; projectorIds: string[] }
  | { type: 'REORDER_GROUP_MEMBERS'; groupId: string; orderedProjectorIds: string[] }
  | { type: 'SNAP_PROJECTOR_TO_TRUSS'; id: string }
  | { type: 'UPDATE_HEAD_WARP_AND_MASKS'; id: string; cornerPin?: CornerPinWarp; masks?: PolygonMask[] }
  | { type: 'DELETE_PROJECTOR'; id: string }
  | { type: 'UPSERT_GROUPS'; groups: ScreenGroup[] }
  | { type: 'DELETE_GROUP'; groupId: string; reassignToGroupId?: string }
  | {
      type: 'CREATE_GROUP_FROM_SELECTION';
      groupId: string;
      name: string;
      orientation: ScreenGroup['orientation'];
      color: string;
      projectorIds: string[];
      itemIds?: string[];
      blendEnabled?: boolean;
      parentId?: string;
      role?: GroupRole;
    }
  | {
      type: 'CREATE_FOLDER';
      groupId: string;
      name: string;
      color?: string;
      parentId?: string;
    }
  | {
      type: 'MOVE_GROUP';
      groupId: string;
      targetParentId: string | null;
    }
  | {
      type: 'SET_GROUP_MEDIA';
      groupId: string;
      mediaMode: ScreenGroup['mediaMode'];
      mediaUrl?: string;
      mediaName?: string;
      mediaKind?: ScreenGroup['mediaKind'];
      fitMode?: ScreenGroup['fitMode'];
    }
  | { type: 'SET_GROUP_BLEND'; groupId: string; enabled: boolean; curve: SoftEdgeCurve }
  | { type: 'APPLY_SURFACE_AND_BLEND'; curve: SoftEdgeCurve; groupId?: string }
  | { type: 'ENABLE_CALIBRATION_1TO1' }
  | { type: 'DETECT_ALL_SURFACES' }
  | {
      type: 'UPSERT_FIXTURES';
      fixtures: Array<
        Partial<StageFixture> & Pick<StageFixture, 'id' | 'name' | 'kind' | 'position' | 'target'>
      >;
    }
  | { type: 'DELETE_FIXTURE'; id: string }
  | { type: 'UPSERT_SCALE_FIGURES'; figures: ScaleFigure[] }
  | { type: 'DELETE_SCALE_FIGURE'; id: string }
  | { type: 'UPSERT_LED_WALLS'; ledWalls: LedWallGroup[] }
  | { type: 'DELETE_LED_WALL'; id: string }
  /* Unified scene items: same behaviour for projectors, fixtures (lighting/atmosphere) and LED walls. */
  | { type: 'RENAME_SCENE_ITEM'; id: string; name: string }
  | { type: 'DUPLICATE_SCENE_ITEMS'; ids: string[]; newIds?: string[]; offsetM?: number }
  | { type: 'DELETE_SCENE_ITEMS'; ids: string[] }
  | { type: 'SET_SCENE_ITEM_FLAGS'; ids: string[]; locked?: boolean; hidden?: boolean }
  | { type: 'SET_SCENE_ITEMS_GROUP'; ids: string[]; groupId: string }
  | { type: 'SET_STAGE_DATUM'; stageDatum: StageDatum }
  | { type: 'UPSERT_CUE'; cue: ShowCue }
  | { type: 'DELETE_CUE'; id: string }
  | { type: 'TRIGGER_CUE'; id: string }
  | { type: 'TOGGLE_LAYER_VISIBILITY'; layerId: string; visible: boolean }
  | { type: 'DELETE_VENUE_LAYER'; layerId: string }
  | { type: 'RESTORE_VENUE_LAYER'; layerId: string }
  | { type: 'RESTORE_ALL_VENUE_LAYERS' }
  | { type: 'ISOLATE_LAYER'; layerId: string | null }
  | { type: 'SET_LAYER_ROLE'; layerId: string; role: Venue['layers'][number]['role'] }
  | { type: 'SET_TARGET_PARTITIONS'; partitions: ProjectionTargetPartition[] }
  | { type: 'SET_LAYER_MATERIAL'; layerId: string; material: SurfaceMaterialOverride | undefined }
  | {
      type: 'APPLY_PARTITION_PLAN';
      heads: ProjectorHead[];
      groups?: ScreenGroup[];
      replaceExistingPlanHeads?: boolean;
    }
  | { type: 'SET_VENUE'; venue: Venue }
  | { type: 'RESIZE_VENUE_PHYSICAL'; factor: number; mode: VenueResizeMode }
  | { type: 'VERIFY_VENUE_SCALE'; verified: boolean; reference?: string }
  | { type: 'EXTRUDE_FLOOR_PLAN'; spec: FloorPlanSpec; venueName?: string }
  | { type: 'SET_DRAWN_FLOORS'; rooms: FloorPlanRoomPolygon[] }
  | { type: 'CALIBRATE_VENUE_MODEL'; calibration: VenueCalibrationTarget }
  | { type: 'SET_AV_RIG'; avRig: AvRigState | undefined }
  | { type: 'SET_AV_RIG_LOCKED'; locked: boolean }
  | {
      type: 'UPDATE_AV_RIG_NODE';
      nodeId: string;
      patch: Partial<Pick<AvRigNode, 'label' | 'specId' | 'ipAddress' | 'pjlinkEnabled'>>;
    }
  | {
      type: 'UPDATE_AV_RIG_LINK';
      linkId: string;
      patch: Partial<Pick<AvRigLink, 'cableSpecId' | 'lengthM' | 'connectorFrom' | 'connectorTo'>>;
    }
  | { type: 'SET_RACK_POSITION'; position: Vec3 | undefined }
  | {
      type: 'SET_INFRASTRUCTURE_METHOD';
      method: InfrastructureMethod;
      powerControl?: PowerControlMethod;
      standbyCommunicationOn?: boolean;
      force?: boolean;
    }
  | { type: 'UPSERT_SENSORS'; sensors: SensorHead[] }
  | { type: 'DELETE_SENSOR'; id: string }
  | { type: 'UPSERT_AUDIENCE_ZONES'; zones: AudienceZone[]; replace?: boolean }
  | { type: 'UPSERT_TEST_POINTS'; testPoints: AudienceTestPoint[]; replace?: boolean }
  | { type: 'UPSERT_CONTROL_DEVICES'; devices: ControlPowerDevice[] }
  | { type: 'DELETE_CONTROL_DEVICES'; ids: string[] }
  | { type: 'CONNECT_CABLES'; cables: ProductionCable[] }
  | { type: 'DISCONNECT_CABLES'; ids: string[] }
  | { type: 'AUTO_PATCH_DMX'; startUniverse?: number; fixtureIds?: string[] }
  | { type: 'AUTO_CHAIN_DMX'; sourceId: string; port: string; fixtureIds: string[] }
  | { type: 'AUTO_CHAIN_POWER'; distroId: string; itemIds: string[] }
  | { type: 'REPLACE_PROJECT'; project: VeldLuxProject };

/**
 * ProjectStore:
 * Deep module owning atomic domain state transitions, monotonic revision stamps,
 * undo/redo stack, lossless FieldLux .flx.json round-trip, QC audit, and Tech Rider export.
 */
export class ProjectStore {
  private state: VeldLuxProject;
  private past: VeldLuxProject[] = [];
  private future: VeldLuxProject[] = [];
  private listeners = new Set<(state: VeldLuxProject) => void>();

  constructor(initial: VeldLuxProject) {
    this.state = { ...initial, revision: initial.revision ?? 1 };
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

  getHistorySnapshots(): VeldLuxProject[] {
    return [...this.past, ...this.future];
  }

  undo(): VeldLuxProject {
    const prev = this.past.pop();
    if (!prev) return this.state;
    this.future.push(this.state);
    this.state = { ...prev, revision: (this.state.revision ?? 1) + 1 };
    this.emit();
    return this.state;
  }

  redo(): VeldLuxProject {
    const next = this.future.pop();
    if (!next) return this.state;
    this.past.push(this.state);
    this.state = { ...next, revision: (this.state.revision ?? 1) + 1 };
    this.emit();
    return this.state;
  }

  dispatch(cmd: ProjectCommand): VeldLuxProject {
    const prev = this.state;
    const next = reduceProject(prev, cmd);
    if (next !== prev) {
      this.past.push(prev);
      if (this.past.length > 60) this.past.shift();
      this.future = [];
      this.state = { ...next, revision: (prev.revision ?? 1) + 1 };
      this.emit();
    }
    return this.state;
  }

  /**
   * Applies an authoritative remote snapshot without polluting local Undo history
   * when receiving initial sync or external MCP state updates.
   */
  applyRemoteState(remote: VeldLuxProject): VeldLuxProject {
    if ((remote.revision ?? 0) === (this.state.revision ?? 0) && remote.id === this.state.id) {
      return this.state;
    }
    this.state = remote;
    this.emit();
    return this.state;
  }

  runQcAudit(): QcAuditReport {
    const { venue, groups, projectors, fixtures, ambientLux, fogDensity, atmosphere } = this.state;
    const telemetries = projectors.map((p) =>
      measureHead(p, venue, ambientLux, {
        fogDensity,
        relativeHumidityPct: atmosphere?.relativeHumidityPct,
      }),
    );
    const blockedHeads = telemetries.filter((t) => t.clearance === 'blocked');
    const outOfSpecHeads = telemetries.filter((t) => t.clearance === 'out-of-spec');
    const offFaceHeads = telemetries.filter((t) => (t.offFaceCorners ?? 0) > 2);
    const allSeams = groups.flatMap((g) => solveGroupSeams(g, projectors, venue));
    const unhealthySeams = allSeams.filter((s) => s.status !== 'healthy');
    const fixtureAudits = auditStageFixtures(fixtures, venue);
    const occludedFixtures = fixtureAudits.filter((a) => a.status !== 'ok');

    const floorGroupIds = new Set(
      groups.filter((g) => g.orientation === 'floor').map((g) => g.id),
    );
    const floorHeads = projectors.filter(
      (p) => p.mountMode === 'nadir' || floorGroupIds.has(p.groupId),
    );
    const wallHeads = projectors.filter(
      (p) => p.mountMode === 'wall' && !floorGroupIds.has(p.groupId),
    );

    const { targetPartitions } = this.state;
    const hasExplicitPartitions = Array.isArray(targetPartitions) && targetPartitions.length > 0;
    const hasEnabledFloorPartition = hasExplicitPartitions
      ? targetPartitions.some((p) => p.enabled && p.orientation === 'floor')
      : false;
    const isWallOnlyScene =
      floorHeads.length === 0 &&
      floorGroupIds.size === 0 &&
      wallHeads.length > 0 &&
      (!hasExplicitPartitions || !hasEnabledFloorPartition);

    const cov = isWallOnlyScene
      ? { coveragePct: 100, gaps: [] }
      : auditFloorCoverage(
          floorHeads,
          hasExplicitPartitions ? undefined : resolveVenueFloorZones(venue),
          1.0,
          venue,
          targetPartitions,
        );
    const wallCov = auditWallCoverage(wallHeads, venue);
    const photo = evaluateSurfacePhotometrics(this.state, 'lux', 4.0);

    const passed =
      blockedHeads.length === 0 &&
      outOfSpecHeads.length === 0 &&
      occludedFixtures.length === 0 &&
      (isWallOnlyScene ? wallCov.coveragePct >= 95 : cov.coveragePct >= 95);

    return {
      timestamp: new Date().toISOString(),
      passed,
      projectorCount: projectors.length,
      fixtureCount: fixtures.length,
      blockedHeads,
      outOfSpecHeads,
      offFaceHeads,
      unhealthySeams,
      occludedFixtures,
      floorCoveragePct: cov.coveragePct,
      wallCoveragePct: wallCov.coveragePct,
      avgContrastRatio: photo.avgContrastRatio,
    provenance: 'estimated:simulation',
    assumptions: photo.assumptions,
      floorGaps: cov.gaps.slice(0, 40),
      summary: passed
        ? `QC PASS: ${projectors.length} projectors, ${fixtures.length} fixtures, ${cov.coveragePct}% floor coverage, ${wallCov.coveragePct}% wall alignment, CR ${photo.avgContrastRatio}:1, 0 blocked heads.`
        : `QC ATTENTION: ${blockedHeads.length} blocked, ${outOfSpecHeads.length} out-of-spec, ${occludedFixtures.length} fixture issues, ${cov.coveragePct}% floor coverage.`,
    };
  }

  exportTechRiderMarkdown(): string {
    const p = this.state;
    const qc = this.runQcAudit();
    const seams = p.groups.flatMap((g) => solveGroupSeams(g, p.projectors, p.venue));
    let totalWatts = 0;

    const lines: string[] = [
      `# VeldLux Tech Rider — ${p.name}`,
      ``,
      `- **Venue**: ${p.venue.name} (\`${p.venue.fileName}\`, scale \`${p.venue.scaleFactor}x\`, reflectance \`${Math.round((p.venue.reflectance ?? 0.6) * 100)}%\`, gain \`${(p.venue.screenGain ?? 1.0).toFixed(1)}\`)`,
      `- **Ambient Light**: \`${p.ambientLux} lx\` | **Avg Contrast Ratio**: \`${qc.avgContrastRatio ?? 10}:1\` (estimated:simulation — not measured on site)`,
      `- **Photometry Provenance**: \`estimated:simulation\` — all lux/contrast values assume: ${qc.assumptions.join('; ')}`,
      `- **Projectors**: ${p.projectors.length} units | **Stage Fixtures**: ${p.fixtures.length} units`,
      `- **QC Status**: ${qc.passed ? 'PASS' : 'NEEDS ATTENTION'} (${qc.summary})`,
      ``,
      `## Screen Groups`,
      `| Group | Orientation | Projectors | Soft Edge | Surface (m) | Seams |`,
      `|---|---|---|---|---|---|`,
    ];
    for (const g of p.groups) {
      const count = p.projectors.filter((h) => h.groupId === g.id).length;
      const gSeams = seams.filter((s) => s.groupId === g.id);
      const dim = g.surface ? `${g.surface.widthM} × ${g.surface.heightM} m` : 'Pending detect';
      lines.push(
        `| ${g.name} | ${g.orientation} | ${count} | ${g.blendEnabled ? g.blendCurve : 'OFF'} | ${dim} | ${gSeams.length} |`,
      );
    }

    lines.push(
      ``,
      `## Hardware Bill of Materials`,
      `| Model | Lens | Qty | Lumens | Power/Unit | Subtotal W |`,
      `|---|---|---|---|---|---|`,
    );
    const bySpec = new Map<string, number>();
    for (const h of p.projectors) {
      const mult = Math.max(1, h.stackCount ?? 1);
      bySpec.set(h.specId, (bySpec.get(h.specId) ?? 0) + mult);
    }
    for (const [specId, qty] of bySpec) {
      const s = getProjectorSpec(specId);
      const sub = qty * s.powerWatts;
      totalWatts += sub;
      lines.push(
        `| ${s.brand} ${s.model} | ${s.lens} | ${qty} | ${s.lumens} lm | ${s.powerWatts} W | ${sub} W |`,
      );
    }
    for (const fx of p.fixtures) {
      totalWatts += fx.powerWatts;
    }

    lines.push(
      ``,
      `**Total Estimated Show Electrical Load**: \`${(totalWatts / 1000).toFixed(2)} kW\` (\`${totalWatts} W\`)`,
      ``,
      `## Projector Rigging & Optical Schedule`,
      `| Name | Group | Position (m) | Mount | Pitch / Yaw | TR | V-Shift | Throw (m) | Lux | mm/px |`,
      `|---|---|---|---|---|---|---|---|---|---|`,
    );
    for (const h of p.projectors) {
      const tel = measureHead(h, p.venue, p.ambientLux, {
        fogDensity: p.fogDensity,
        relativeHumidityPct: p.atmosphere?.relativeHumidityPct,
      });
      lines.push(
        `| ${h.name} | ${h.groupId} | (${h.position.x.toFixed(2)}, ${h.position.y.toFixed(2)}, ${h.position.z.toFixed(2)}) | ${h.mountMode} | ${h.pitchDeg}° / ${h.yawDeg}° | ${h.throwRatio.toFixed(2)} | ${h.vShiftPct}% | ${tel.axialThrowM.toFixed(2)} | ${tel.centerLux} lx | ${tel.pixelDensityMmPerPx} |`,
      );
    }

    return lines.join('\n');
  }

  exportTechRiderHtml(): string {
    const esc = (s: unknown): string =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const p = this.state;
    const qc = this.runQcAudit();
    const rows = p.projectors
      .map((h) => {
        const tel = measureHead(h, p.venue, p.ambientLux, {
          fogDensity: p.fogDensity,
          relativeHumidityPct: p.atmosphere?.relativeHumidityPct,
        });
        return `<tr><td>${esc(h.name)}</td><td>${esc(h.mountMode)}</td><td>${h.position.x.toFixed(2)}, ${h.position.y.toFixed(2)}, ${h.position.z.toFixed(2)}</td><td>${h.pitchDeg}° / ${h.yawDeg}°</td><td>${h.throwRatio.toFixed(2)}</td><td>${h.vShiftPct}%</td><td>${tel.axialThrowM.toFixed(2)} m</td><td>${tel.centerLux} lx</td><td>${tel.pixelDensityMmPerPx} mm/px</td></tr>`;
      })
      .join('\n');

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>VeldLux Tech Rider — ${esc(p.name)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 1080px; margin: 28px auto; padding: 0 20px; font-size: 12px; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  h2 { font-size: 15px; margin-top: 22px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
  .meta { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 8px; text-align: left; font-variant-numeric: tabular-nums; }
  th { background: #f1f5f9; font-weight: 600; }
  .pass { color: #047857; font-weight: 700; }
  .warn { color: #b45309; font-weight: 700; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
  <h1>VeldLux Engineering Tech Rider — ${esc(p.name)}</h1>
  <p>Generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC · 1:1 Metric Specification</p>
  <div class="meta">
    <div><strong>Venue:</strong> ${esc(p.venue.name)} (${esc(p.venue.fileName)})</div>
    <div><strong>Projectors / Fixtures:</strong> ${p.projectors.length} PJ / ${p.fixtures.length} FX</div>
    <div><strong>QC Verdict:</strong> <span class="${qc.passed ? 'pass' : 'warn'}">${qc.passed ? 'PASS' : 'ATTENTION'} (${qc.floorCoveragePct}% floor)</span></div>
    <div><strong>Ambient Light:</strong> ${p.ambientLux} lx</div>
    <div><strong>Avg Contrast Ratio:</strong> ${qc.avgContrastRatio ?? 10}:1 (estimated)</div>
    <div><strong>Reflectance / Gain:</strong> ${Math.round((p.venue.reflectance ?? 0.6) * 100)}% / ${(p.venue.screenGain ?? 1.0).toFixed(1)}</div>
  </div>
  <p><strong>Provenance:</strong> All photometric values in this report are <em>estimated:simulation</em> — not measured on site. Assumptions: ${esc(qc.assumptions.join('; '))}.</p>
  <h2>Projector Rigging & Optical Schedule</h2>
  <table>
    <thead><tr><th>Projector</th><th>Mount</th><th>Pos (X, Y, Z) m</th><th>Pitch / Yaw</th><th>TR</th><th>V-Shift</th><th>Throw</th><th>Center Lux</th><th>Density</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
  }

  exportFlxJson(): Record<string, unknown> {
    return exportFlxJson(this.state);
  }

  private emit(): void {
    for (const l of this.listeners) l(this.state);
  }
}

function recomputeSurfacesInState(state: VeldLuxProject): VeldLuxProject {
  const { groups, projectors } = detectSurfacesAndSlices(
    state.groups,
    state.projectors,
    state.venue,
  );
  return { ...state, groups, projectors };
}

/**
 * F-05 (owner decision A02, redesigned): commands that mutate the scene
 * (projectors, groups, fixtures, venue geometry, media assignment). These are
 * blocked fail-closed while workspaceMode === 'simulate': simulate is a
 * playback/verification mode — design edits happen in 'design'. Camera,
 * playback step, ambient/brightness display knobs and the mode switch itself
 * stay available so verification workflows keep working.
 */
const SIMULATE_BLOCKED_COMMANDS: ReadonlySet<ProjectCommand['type']> = new Set([
  'UPSERT_PROJECTORS',
  'ADD_PROJECTOR',
  'SET_PROJECTOR_MEDIA',
  'UNGROUP_PROJECTORS',
  'ADD_GROUP_MEMBERS',
  'REMOVE_GROUP_MEMBERS',
  'REORDER_GROUP_MEMBERS',
  'SNAP_PROJECTOR_TO_TRUSS',
  'UPDATE_HEAD_WARP_AND_MASKS',
  'DELETE_PROJECTOR',
  'UPSERT_GROUPS',
  'DELETE_GROUP',
  'CREATE_GROUP_FROM_SELECTION',
  'SET_GROUP_MEDIA',
  'SET_GROUP_BLEND',
  'APPLY_SURFACE_AND_BLEND',
  'ENABLE_CALIBRATION_1TO1',
  'DETECT_ALL_SURFACES',
  'UPSERT_FIXTURES',
  'DELETE_FIXTURE',
  'UPSERT_SCALE_FIGURES',
  'DELETE_SCALE_FIGURE',
  'UPSERT_LED_WALLS',
  'DELETE_LED_WALL',
  'RENAME_SCENE_ITEM',
  'DUPLICATE_SCENE_ITEMS',
  'DELETE_SCENE_ITEMS',
  'SET_SCENE_ITEM_FLAGS',
  'SET_SCENE_ITEMS_GROUP',
  'SET_STAGE_DATUM',
  'UPSERT_CUE',
  'DELETE_CUE',
  'TOGGLE_LAYER_VISIBILITY',
  'DELETE_VENUE_LAYER',
  'RESTORE_VENUE_LAYER',
  'RESTORE_ALL_VENUE_LAYERS',
  'ISOLATE_LAYER',
  'SET_LAYER_ROLE',
  'SET_TARGET_PARTITIONS',
  'SET_LAYER_MATERIAL',
  'APPLY_PARTITION_PLAN',
  'SET_VENUE',
  'RESIZE_VENUE_PHYSICAL',
  'VERIFY_VENUE_SCALE',
  'EXTRUDE_FLOOR_PLAN',
  'SET_DRAWN_FLOORS',
  'CALIBRATE_VENUE_MODEL',
  'SET_AV_RIG',
  'SET_AV_RIG_LOCKED',
  'UPDATE_AV_RIG_NODE',
  'UPDATE_AV_RIG_LINK',
  'SET_RACK_POSITION',
  'SET_INFRASTRUCTURE_METHOD',
  'UPSERT_SENSORS',
  'DELETE_SENSOR',
  'UPSERT_AUDIENCE_ZONES',
  'UPSERT_TEST_POINTS',
  'UPSERT_CONTROL_DEVICES',
  'DELETE_CONTROL_DEVICES',
  'CONNECT_CABLES',
  'DISCONNECT_CABLES',
  'AUTO_PATCH_DMX',
  'AUTO_CHAIN_DMX',
  'AUTO_CHAIN_POWER',
]);

/** ADR-0006: drops cables whose endpoint item or port no longer exists. */
function pruneDanglingCables(state: VeldLuxProject): VeldLuxProject {
  if (!state.cables?.length) return state;
  const items = listProductionItems(state);
  const ok = (e: { itemId: string; port: string }) => items.get(e.itemId)?.ports.some((p) => p.id === e.port) ?? false;
  const cables = state.cables.filter((c) => ok(c.from) && ok(c.to));
  return cables.length === state.cables.length ? state : { ...state, cables };
}

function reduceProject(state: VeldLuxProject, cmd: ProjectCommand): VeldLuxProject {
  const next = reduceProjectCommand(state, cmd);
  return next === state ? state : pruneDanglingCables(next);
}

function reduceProjectCommand(state: VeldLuxProject, cmd: ProjectCommand): VeldLuxProject {
  // Fail-closed: scene-mutating commands are no-ops in simulate mode.
  if (state.workspaceMode === 'simulate' && SIMULATE_BLOCKED_COMMANDS.has(cmd.type)) {
    return state;
  }
  switch (cmd.type) {
    case 'SET_PROJECT_NAME':
      return { ...state, name: cmd.name };
    case 'SET_DISPLAY_UNIT':
      return { ...state, displayUnit: cmd.unit };
    case 'SET_CAMERA_MODE':
      return { ...state, cameraMode: cmd.mode };
    case 'SET_WORKSPACE_MODE':
      return { ...state, workspaceMode: cmd.mode === 'simulate' ? 'simulate' : 'design' };
    case 'SET_PLAY_STEP':
      return { ...state, activeStep: cmd.step };
    case 'SET_AMBIENT_LUX':
      return { ...state, ambientLux: Math.max(0, cmd.lux), ambientPreset: 'custom' };
    case 'SET_LAYOUT_BRIGHTNESS':
      return { ...state, layoutBrightness: Math.max(0.1, Math.min(2.0, cmd.brightness)) };
    case 'SET_ENVIRONMENT': {
      const p = cmd.patch;
      const nextFog =
        p.fogDensity !== undefined
          ? Math.max(0, Math.min(1, p.fogDensity))
          : p.atmosphere
            ? Math.max(0, Math.min(1, p.atmosphere.fogDensity))
            : state.fogDensity;
      const nextAtmos = p.atmosphere
        ? {
            ...p.atmosphere,
            fogDensity: nextFog ?? p.atmosphere.fogDensity,
          }
        : state.atmosphere && p.fogDensity !== undefined
          ? {
              ...state.atmosphere,
              fogDensity: nextFog ?? state.atmosphere.fogDensity,
            }
          : state.atmosphere;
      return {
        ...state,
        ambientLux: p.ambientLux !== undefined ? Math.max(0, p.ambientLux) : state.ambientLux,
        ambientPreset: p.ambientPreset ?? state.ambientPreset,
        layoutBrightness:
          p.layoutBrightness !== undefined
            ? Math.max(0.05, Math.min(2.0, p.layoutBrightness))
            : state.layoutBrightness,
        fogDensity: nextFog,
        ventilationAch: p.ventilationAch ?? state.ventilationAch,
        atmosphere: nextAtmos,
        wireframeOverlay: p.wireframeOverlay ?? state.wireframeOverlay,
        faceNormalOverlay: p.faceNormalOverlay ?? state.faceNormalOverlay,
        humanReferenceVisible: p.humanReferenceVisible ?? state.humanReferenceVisible,
        heatmapMode: p.heatmapMode ?? state.heatmapMode,
        heatmapScale: p.heatmapScale ?? state.heatmapScale,
        heatmapTargetLux: p.heatmapTargetLux ?? state.heatmapTargetLux,
        heatmapMaxLux: p.heatmapMaxLux ?? state.heatmapMaxLux,
        showHeatmapValues: p.showHeatmapValues ?? state.showHeatmapValues,
        venue: {
          ...state.venue,
          reflectance:
            p.reflectance !== undefined
              ? Math.max(0.05, Math.min(0.98, p.reflectance))
              : state.venue.reflectance,
          screenGain:
            p.screenGain !== undefined
              ? Math.max(0.4, Math.min(3.0, p.screenGain))
              : state.venue.screenGain,
          ceilingLidHidden:
            p.ceilingLidHidden !== undefined ? p.ceilingLidHidden : state.venue.ceilingLidHidden,
          ceilingClipY:
            p.ceilingClipY !== undefined
              ? Math.max(1.2, p.ceilingClipY)
              : state.venue.ceilingClipY,
        },
      };
    }
    case 'UPSERT_PROJECTORS': {
      const map = new Map(state.projectors.map((p) => [p.id, p]));
      for (const raw of cmd.projectors) {
        const prev = map.get(raw.id);
        const merged = prev ? { ...prev, ...raw } : raw;
        // Axis locks hold manual transforms only (see ProjectorEditSource).
        const source = cmd.source ?? 'manual';
        if (prev?.lockedAxes && source !== 'agent') {
          const la = prev.lockedAxes;
          merged.position = {
            x: la.px ? prev.position.x : merged.position.x,
            y: la.py ? prev.position.y : merged.position.y,
            z: la.pz ? prev.position.z : merged.position.z,
          };
          if (source === 'manual') {
            if (la.rx) merged.pitchDeg = prev.pitchDeg;
            if (la.ry) merged.yawDeg = prev.yawDeg;
            if (la.rz) merged.rollDeg = prev.rollDeg;
          }
        }
        map.set(raw.id, hydrateProjectorHead(merged));
      }
      return recomputeSurfacesInState({ ...state, projectors: Array.from(map.values()) });
    }
    case 'ADD_PROJECTOR': {
      const baseIndex = state.projectors.length;
      const newHeads = cmd.projectors.map((raw, idx) => {
        const id =
          raw.id && raw.id.trim().length > 0
            ? raw.id
            : `pj-${Date.now().toString(36)}-${baseIndex + idx + 1}-${Math.random().toString(36).slice(2, 6)}`;
        const name =
          raw.name && raw.name.trim().length > 0
            ? raw.name.trim()
            : `PJ-${String(baseIndex + idx + 1).padStart(2, '0')}`;
        const position = raw.position ?? { x: 0, y: 3.2, z: 0 };
        const resolvedGroupId =
          raw.groupId && state.groups.some((g) => g.id === raw.groupId) ? raw.groupId : '';
        return hydrateProjectorHead({
          ...raw,
          id,
          name,
          groupId: resolvedGroupId,
          position,
          mediaMode: raw.mediaMode ?? (raw.customMediaUrl ? 'custom-media' : 'calibration-1to1'),
          fitMode: raw.fitMode ?? 'stretch',
        });
      });
      return recomputeSurfacesInState({
        ...state,
        projectors: [...state.projectors, ...newHeads],
      });
    }
    case 'SET_PROJECTOR_MEDIA': {
      return {
        ...state,
        projectors: state.projectors.map((p) => {
          if (p.id !== cmd.projectorId) return p;
          const nextMediaUrl =
            cmd.mediaUrl !== undefined
              ? cmd.mediaUrl
              : cmd.mediaMode === 'custom-media'
                ? p.customMediaUrl
                : undefined;
          const nextMediaName =
            cmd.mediaName !== undefined
              ? cmd.mediaName
              : cmd.mediaMode === 'custom-media'
                ? p.mediaName
                : undefined;
          const nextMediaKind = resolveGroupMediaKind({
            explicitKind: cmd.mediaKind,
            mediaMode: cmd.mediaMode,
            mediaUrl: nextMediaUrl,
            previousUrl: p.customMediaUrl,
            previousKind: p.mediaKind,
          });
          return {
            ...p,
            mediaMode: cmd.mediaMode,
            customMediaUrl: nextMediaUrl,
            mediaName: nextMediaName,
            mediaKind: nextMediaKind,
            fitMode: cmd.fitMode ?? p.fitMode ?? 'stretch',
          };
        }),
      };
    }
    case 'SNAP_PROJECTOR_TO_TRUSS': {
      const nextProjectors = state.projectors.map((p) =>
        p.id === cmd.id ? snapHeadToNearestTruss(p, state.venue) : p,
      );
      return recomputeSurfacesInState({ ...state, projectors: nextProjectors });
    }
    case 'UPDATE_HEAD_WARP_AND_MASKS': {
      const nextProjectors = state.projectors.map((p) =>
        p.id === cmd.id
          ? {
              ...p,
              cornerPin: cmd.cornerPin ?? p.cornerPin,
              masks: cmd.masks ?? p.masks,
            }
          : p,
      );
      return { ...state, projectors: nextProjectors };
    }
    case 'DELETE_PROJECTOR':
      return recomputeSurfacesInState({
        ...state,
        projectors: state.projectors.filter((p) => p.id !== cmd.id),
      });
    case 'UPSERT_GROUPS': {
      const map = new Map(state.groups.map((g) => [g.id, g]));
      for (const g of cmd.groups) map.set(g.id, g);
      return recomputeSurfacesInState({ ...state, groups: Array.from(map.values()) });
    }
    case 'DELETE_GROUP': {
      const deleted = state.groups.find((g) => g.id === cmd.groupId);
      if (!deleted) return state;
      // Nested folders: child groups move up to the deleted group's parent (never orphaned).
      const parentId = deleted.parentId && state.groups.some((g) => g.id === deleted.parentId) ? deleted.parentId : undefined;
      const remaining = state.groups
        .filter((g) => g.id !== cmd.groupId)
        .map((g) => (g.parentId === cmd.groupId ? { ...g, parentId } : g));
      const explicitTarget =
        cmd.reassignToGroupId && remaining.some((g) => g.id === cmd.reassignToGroupId)
          ? cmd.reassignToGroupId
          : deleted.role === 'folder' && parentId
            ? parentId
            : null;
      const nextProjectors = state.projectors.map((p) => {
        if (p.groupId !== cmd.groupId) return p;
        if (explicitTarget) {
          return { ...p, groupId: explicitTarget };
        }
        const bkp = p.independentBackup;
        return {
          ...p,
          groupId: '',
          ...(bkp
            ? {
                mediaMode: bkp.mediaMode,
                customMediaUrl: bkp.customMediaUrl,
                mediaName: bkp.mediaName,
                mediaKind: bkp.mediaKind,
                fitMode: bkp.fitMode,
                independentBackup: undefined,
              }
            : {}),
        };
      });
      return recomputeSurfacesInState(
        reassignNonProjectorGroup(
          { ...state, groups: remaining, projectors: nextProjectors },
          cmd.groupId,
          explicitTarget,
        ),
      );
    }
    case 'CREATE_FOLDER': {
      const folder: ScreenGroup = {
        id: cmd.groupId,
        name: cmd.name,
        orientation: 'custom',
        color: cmd.color ?? '#6b7280',
        blendEnabled: false,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
        parentId: cmd.parentId,
        role: 'folder',
      };
      return {
        ...state,
        groups: [...state.groups.filter((g) => g.id !== cmd.groupId), folder],
      };
    }
    case 'MOVE_GROUP': {
      const val = validateMoveToGroup(state, cmd.groupId, 'group', cmd.targetParentId);
      if (!val.ok) return state;
      return {
        ...state,
        groups: state.groups.map((g) =>
          g.id === cmd.groupId ? { ...g, parentId: cmd.targetParentId ?? undefined } : g,
        ),
      };
    }
    case 'CREATE_GROUP_FROM_SELECTION': {
      const newGrp: ScreenGroup = {
        id: cmd.groupId,
        name: cmd.name,
        orientation: cmd.orientation,
        color: cmd.color,
        blendEnabled: cmd.blendEnabled ?? false,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
        ...(cmd.parentId ? { parentId: cmd.parentId } : {}),
        // ADR-0006 §9: a group holding non-projectors is a general folder, never a Projection Group.
        role: cmd.role ?? (cmd.itemIds && cmd.itemIds.length > 0 ? 'folder' : 'screen'),
      };
      if (newGrp.role === 'screen' && cmd.itemIds && cmd.itemIds.length > 0) return state;
      const selSet = new Set(cmd.projectorIds);
      const nextProjectors = state.projectors.map((p) => {
        if (!selSet.has(p.id)) return p;
        const backup =
          p.independentBackup ??
          ({
            mediaMode: p.mediaMode ?? (p.customMediaUrl ? 'custom-media' : 'calibration-1to1'),
            customMediaUrl: p.customMediaUrl,
            mediaName: p.mediaName,
            mediaKind: p.mediaKind,
            fitMode: p.fitMode,
          } as ProjectorHead['independentBackup']);
        return { ...p, groupId: cmd.groupId, independentBackup: backup };
      });
      const grouped: VeldLuxProject = {
        ...state,
        groups: [...state.groups.filter((g) => g.id !== cmd.groupId), newGrp],
        projectors: nextProjectors,
      };
      return recomputeSurfacesInState(
        cmd.itemIds && cmd.itemIds.length > 0
          ? setNonProjectorItemsGroup(grouped, cmd.itemIds, cmd.groupId)
          : grouped,
      );
    }
    case 'ADD_GROUP_MEMBERS': {
      if (!state.groups.some((g) => g.id === cmd.groupId)) return state;
      const addSet = new Set(cmd.projectorIds);
      const nextProjectors = state.projectors.map((p) => {
        if (!addSet.has(p.id)) return p;
        const backup =
          p.independentBackup ??
          ({
            mediaMode: p.mediaMode ?? (p.customMediaUrl ? 'custom-media' : 'calibration-1to1'),
            customMediaUrl: p.customMediaUrl,
            mediaName: p.mediaName,
            mediaKind: p.mediaKind,
            fitMode: p.fitMode,
          } as ProjectorHead['independentBackup']);
        return { ...p, groupId: cmd.groupId, independentBackup: backup };
      });
      return recomputeSurfacesInState({ ...state, projectors: nextProjectors });
    }
    case 'REMOVE_GROUP_MEMBERS': {
      const remSet = new Set(cmd.projectorIds);
      const nextProjectors = state.projectors.map((p) => {
        if (p.groupId !== cmd.groupId || !remSet.has(p.id)) return p;
        const bkp = p.independentBackup;
        return {
          ...p,
          groupId: '',
          ...(bkp
            ? {
                mediaMode: bkp.mediaMode,
                customMediaUrl: bkp.customMediaUrl,
                mediaName: bkp.mediaName,
                mediaKind: bkp.mediaKind,
                fitMode: bkp.fitMode,
                independentBackup: undefined,
              }
            : {}),
        };
      });
      return recomputeSurfacesInState({ ...state, projectors: nextProjectors });
    }
    case 'UNGROUP_PROJECTORS': {
      const setIds = new Set(cmd.projectorIds);
      const nextProjectors = state.projectors.map((p) => {
        if (!setIds.has(p.id)) return p;
        const bkp = p.independentBackup;
        return {
          ...p,
          groupId: '',
          ...(bkp
            ? {
                mediaMode: bkp.mediaMode,
                customMediaUrl: bkp.customMediaUrl,
                mediaName: bkp.mediaName,
                mediaKind: bkp.mediaKind,
                fitMode: bkp.fitMode,
                independentBackup: undefined,
              }
            : {}),
        };
      });
      return recomputeSurfacesInState({ ...state, projectors: nextProjectors });
    }
    case 'REORDER_GROUP_MEMBERS': {
      const memberPositions: number[] = [];
      const memberMap = new Map<string, ProjectorHead>();
      state.projectors.forEach((p, idx) => {
        if (p.groupId === cmd.groupId) {
          memberPositions.push(idx);
          memberMap.set(p.id, p);
        }
      });
      if (memberPositions.length === 0) return state;
      const orderedMembers: ProjectorHead[] = [];
      const placed = new Set<string>();
      for (const id of cmd.orderedProjectorIds) {
        const m = memberMap.get(id);
        if (m && !placed.has(id)) {
          orderedMembers.push(m);
          placed.add(id);
        }
      }
      for (const p of state.projectors) {
        if (p.groupId === cmd.groupId && !placed.has(p.id)) {
          orderedMembers.push(p);
        }
      }
      const nextProjectors = [...state.projectors];
      memberPositions.forEach((slotIdx, i) => {
        nextProjectors[slotIdx] = orderedMembers[i]!;
      });
      return recomputeSurfacesInState({ ...state, projectors: nextProjectors });
    }
    case 'SET_GROUP_MEDIA':
      return {
        ...state,
        groups: state.groups.map((g) => {
          if (g.id !== cmd.groupId) return g;
          const nextMediaUrl =
            cmd.mediaUrl !== undefined
              ? cmd.mediaUrl
              : cmd.mediaMode === 'custom-media'
                ? g.mediaUrl
                : undefined;
          const nextMediaName =
            cmd.mediaName !== undefined
              ? cmd.mediaName
              : cmd.mediaMode === 'custom-media'
                ? g.mediaName
                : undefined;
          const nextMediaKind = resolveGroupMediaKind({
            explicitKind: cmd.mediaKind,
            mediaMode: cmd.mediaMode,
            mediaUrl: nextMediaUrl,
            previousUrl: g.mediaUrl,
            previousKind: g.mediaKind,
          });
          return {
            ...g,
            mediaMode: cmd.mediaMode,
            mediaUrl: nextMediaUrl,
            mediaName: nextMediaName,
            mediaKind: nextMediaKind,
            fitMode: cmd.fitMode ?? g.fitMode,
          };
        }),
      };
    case 'SET_GROUP_BLEND':
      return recomputeSurfacesInState({
        ...state,
        groups: state.groups.map((g) =>
          g.id === cmd.groupId
            ? { ...g, blendEnabled: cmd.enabled, blendCurve: cmd.curve }
            : g,
        ),
      });
    case 'APPLY_SURFACE_AND_BLEND': {
      const updatedGroups = state.groups.map((g) =>
        !cmd.groupId || g.id === cmd.groupId
          ? { ...g, blendEnabled: true, blendCurve: cmd.curve }
          : g,
      );
      return recomputeSurfacesInState({ ...state, groups: updatedGroups });
    }
    case 'ENABLE_CALIBRATION_1TO1': {
      const calGroups = state.groups.map((g) => ({
        ...g,
        mediaMode: 'calibration-1to1' as const,
        fitMode: 'stretch' as const,
      }));
      const calProjectors = state.projectors.map((p) =>
        !p.groupId || !state.groups.some((g) => g.id === p.groupId)
          ? { ...p, mediaMode: 'calibration-1to1' as const, fitMode: 'stretch' as const }
          : p,
      );
      return recomputeSurfacesInState({ ...state, groups: calGroups, projectors: calProjectors });
    }
    case 'DETECT_ALL_SURFACES':
      return recomputeSurfacesInState(state);
    case 'UPSERT_FIXTURES': {
      const map = new Map(state.fixtures.map((f) => [f.id, f]));
      for (const raw of cmd.fixtures) {
        const prev = map.get(raw.id);
        const merged = prev ? { ...prev, ...raw } : raw;
        // Unified scene items: a locked fixture keeps its transform unless the
        // same patch explicitly unlocks it.
        if (prev?.locked && merged.locked !== false) {
          merged.position = prev.position;
          merged.target = prev.target;
        }
        map.set(raw.id, hydrateStageFixture(merged));
      }
      return { ...state, fixtures: Array.from(map.values()) };
    }
    case 'DELETE_FIXTURE':
      return { ...state, fixtures: state.fixtures.filter((f) => f.id !== cmd.id) };

    case 'UPSERT_SCALE_FIGURES': {
      const next = [...(state.scaleFigures ?? [])];
      for (const fig of cmd.figures) {
        const sanitized: ScaleFigure = {
          id: fig.id || `fig-${Date.now().toString(36)}`,
          name: (fig.name ?? '').trim() || 'Person',
          kind: fig.kind === 'child' || fig.kind === 'operator' ? fig.kind : 'adult',
          heightM: Number.isFinite(fig.heightM) ? Math.max(0.6, Math.min(2.4, fig.heightM)) : 1.72,
          position: {
            x: Number.isFinite(fig.position?.x) ? fig.position.x : 0,
            y: Number.isFinite(fig.position?.y) ? fig.position.y : 0,
            z: Number.isFinite(fig.position?.z) ? fig.position.z : 0,
          },
          yawDeg: Number.isFinite(fig.yawDeg) ? fig.yawDeg : 0,
          castsShadow: fig.castsShadow !== false,
        };
        const idx = next.findIndex((x) => x.id === sanitized.id);
        if (idx >= 0) next[idx] = sanitized;
        else next.push(sanitized);
      }
      return { ...state, scaleFigures: next };
    }

    case 'DELETE_SCALE_FIGURE':
      return {
        ...state,
        scaleFigures: (state.scaleFigures ?? []).filter((f) => f.id !== cmd.id),
      };

    case 'UPSERT_LED_WALLS': {
      const next = [...(state.ledWalls ?? [])];
      for (const incoming of cmd.ledWalls) {
        const prevWall = next.find((w) => w.id === incoming.id);
        // Unified scene items: a locked LED wall keeps origin + rotation.
        const wall: LedWallGroup =
          prevWall?.locked && incoming.locked !== false
            ? { ...incoming, origin: prevWall.origin, rotationDeg: prevWall.rotationDeg }
            : incoming;
        const sanitized: LedWallGroup = {
          ...wall,
          name: wall.name.trim() || 'LED Wall',
          cols: Math.max(1, Math.round(Number.isFinite(wall.cols) ? wall.cols : 1)),
          rows: Math.max(1, Math.round(Number.isFinite(wall.rows) ? wall.rows : 1)),
          processorCount: Math.max(
            1,
            Math.round(Number.isFinite(wall.processorCount) ? wall.processorCount : 1),
          ),
          rotationDeg: Number.isFinite(wall.rotationDeg) ? wall.rotationDeg : 0,
          // LED system overrides: positive integers only; anything else falls back to the planner.
          cabinetsPerDataPort: positiveIntOrUndefined(wall.cabinetsPerDataPort),
          cabinetsPerPowerChain: positiveIntOrUndefined(wall.cabinetsPerPowerChain),
          refreshHz: Number.isFinite(wall.refreshHz) && (wall.refreshHz ?? 0) > 0 ? wall.refreshHz : undefined,
          bitDepth: wall.bitDepth === 10 || wall.bitDepth === 12 ? wall.bitDepth : wall.bitDepth === 8 ? 8 : undefined,
          origin: {
            x: Number.isFinite(wall.origin?.x) ? wall.origin.x : 0,
            y: Number.isFinite(wall.origin?.y) ? wall.origin.y : 0,
            z: Number.isFinite(wall.origin?.z) ? wall.origin.z : 0,
          },
        };
        const idx = next.findIndex((w) => w.id === sanitized.id);
        if (idx >= 0) next[idx] = sanitized;
        else next.push(sanitized);
      }
      return { ...state, ledWalls: next };
    }

    case 'DELETE_LED_WALL':
      return {
        ...state,
        ledWalls: (state.ledWalls ?? []).filter((w) => w.id !== cmd.id),
      };

    case 'RENAME_SCENE_ITEM':
      return renameSceneItemInProject(state, cmd.id, cmd.name);

    case 'DUPLICATE_SCENE_ITEMS': {
      const sourceIds = cmd.ids.filter(
        (id, i) => cmd.ids.indexOf(id) === i && findSceneItem(state, id) !== undefined,
      );
      if (sourceIds.length === 0) return state;
      const planned = planDuplicateSceneItemIds(state, sourceIds);
      const taken = new Set([
        ...state.projectors.map((p) => p.id),
        ...state.fixtures.map((f) => f.id),
        ...(state.ledWalls ?? []).map((w) => w.id),
      ]);
      const pairs = sourceIds.map((sourceId, i) => {
        const requested = cmd.newIds?.[i];
        const newId = requested && !taken.has(requested) ? requested : planned[i]!;
        taken.add(newId);
        return { sourceId, newId };
      });
      const offsetM = Number.isFinite(cmd.offsetM) ? cmd.offsetM! : SCENE_ITEM_DUPLICATE_OFFSET_M;
      const projectorCopies = pairs.flatMap(({ sourceId, newId }) => {
        const orig = state.projectors.find((p) => p.id === sourceId);
        return orig
          ? [
              {
                ...orig,
                id: newId,
                name: `${orig.name} Copy`,
                locked: false,
                position: { ...orig.position, x: orig.position.x + offsetM },
              },
            ]
          : [];
      });
      let next =
        projectorCopies.length > 0
          ? reduceProject(state, { type: 'ADD_PROJECTOR', projectors: projectorCopies })
          : state;
      const copies = buildNonProjectorCopies(state, pairs, offsetM);
      if (copies.fixtures.length > 0) {
        next = { ...next, fixtures: [...next.fixtures, ...copies.fixtures.map(hydrateStageFixture)] };
      }
      if (copies.ledWalls.length > 0) {
        next = { ...next, ledWalls: [...(next.ledWalls ?? []), ...copies.ledWalls] };
      }
      return next;
    }

    case 'DELETE_SCENE_ITEMS': {
      const set = new Set(cmd.ids);
      const removesProjector = state.projectors.some((p) => set.has(p.id));
      const next = removeNonProjectorItems(
        removesProjector
          ? { ...state, projectors: state.projectors.filter((p) => !set.has(p.id)) }
          : state,
        cmd.ids,
      );
      return removesProjector ? recomputeSurfacesInState(next) : next;
    }

    case 'SET_SCENE_ITEM_FLAGS':
      return setSceneItemFlagsInProject(state, cmd.ids, {
        locked: cmd.locked,
        hidden: cmd.hidden,
      });

    case 'SET_SCENE_ITEMS_GROUP': {
      if (cmd.groupId && !state.groups.some((g) => g.id === cmd.groupId)) return state;
      // Projection Groups accept projectors only (validateMoveToGroup); invalid ids are skipped.
      const allowed = cmd.ids.filter((id) => validateMoveToGroup(state, id, 'item', cmd.groupId || null).ok);
      if (allowed.length === 0) return state;
      const set = new Set(allowed);
      const projectorIds = state.projectors
        .filter((p) => set.has(p.id) && p.groupId !== cmd.groupId)
        .map((p) => p.id);
      let next = state;
      if (projectorIds.length > 0) {
        next = reduceProject(
          next,
          cmd.groupId
            ? { type: 'ADD_GROUP_MEMBERS', groupId: cmd.groupId, projectorIds }
            : { type: 'UNGROUP_PROJECTORS', projectorIds },
        );
      }
      return setNonProjectorItemsGroup(next, allowed, cmd.groupId);
    }

    case 'SET_STAGE_DATUM': {
      const d = cmd.stageDatum;
      const displayUnit =
        d.displayUnit === 'mm' || d.displayUnit === 'cm' || d.displayUnit === 'm'
          ? d.displayUnit
          : 'm';
      const nextDatum: StageDatum = {
        originM: {
          x: Number.isFinite(d.originM?.x) ? d.originM.x : 0,
          y: Number.isFinite(d.originM?.y) ? d.originM.y : 0,
          z: Number.isFinite(d.originM?.z) ? d.originM.z : 0,
        },
        label: (d.label ?? '').trim() || 'Stage Datum',
        displayUnit,
      };
      const prevD = state.stageDatum;
      if (
        prevD &&
        prevD.label === nextDatum.label &&
        prevD.displayUnit === nextDatum.displayUnit &&
        prevD.originM.x === nextDatum.originM.x &&
        prevD.originM.y === nextDatum.originM.y &&
        prevD.originM.z === nextDatum.originM.z
      ) {
        return state;
      }
      return {
        ...state,
        stageDatum: nextDatum,
      };
    }

    case 'UPSERT_CUE': {
      const cue: ShowCue = {
        ...cmd.cue,
        name: (cmd.cue.name ?? '').trim() || 'Cue',
        fadeSec: Number.isFinite(cmd.cue.fadeSec) ? Math.max(0, cmd.cue.fadeSec) : 1.5,
      };
      const existing = [...(state.cues ?? [])];
      const idx = existing.findIndex((c) => c.id === cue.id);
      if (idx >= 0) existing[idx] = cue;
      else existing.push(cue);
      return {
        ...state,
        cues: existing,
        activeCueId: cue.id,
      };
    }

    case 'DELETE_CUE':
      return {
        ...state,
        cues: (state.cues ?? []).filter((c) => c.id !== cmd.id),
        activeCueId: state.activeCueId === cmd.id ? null : state.activeCueId,
      };

    case 'TRIGGER_CUE': {
      const cue = (state.cues ?? []).find((c) => c.id === cmd.id);
      if (!cue) return state;
      return {
        ...state,
        activeCueId: cue.id,
        ambientLux: Number.isFinite(cue.ambientLux) ? cue.ambientLux : state.ambientLux,
        fogDensity: Number.isFinite(cue.fogDensity) ? cue.fogDensity : state.fogDensity,
        layoutBrightness: Number.isFinite(cue.layoutBrightness)
          ? cue.layoutBrightness
          : state.layoutBrightness,
        fixtures: cue.fixtureStates
          ? state.fixtures.map((fx) => {
              const st = cue.fixtureStates?.[fx.id];
              return st
                ? {
                    ...fx,
                    power: st.power,
                    intensity: Number.isFinite(st.intensity) ? st.intensity : fx.intensity,
                    colorHex: st.colorHex ?? fx.colorHex,
                  }
                : fx;
            })
          : state.fixtures,
        projectors: cue.projectorStates
          ? state.projectors.map((pj) => {
              const st = cue.projectorStates?.[pj.id];
              return st
                ? {
                    ...pj,
                    power: st.power,
                    patternOverlay: st.pattern ?? pj.patternOverlay,
                  }
                : pj;
            })
          : state.projectors,
      };
    }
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
    case 'DELETE_VENUE_LAYER':
      return recomputeSurfacesInState({
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) =>
            l.id === cmd.layerId ? { ...l, deleted: true, visible: false, isolated: false } : l,
          ),
        },
        targetPartitions: state.targetPartitions?.filter((tp) => tp.layerId !== cmd.layerId),
      });
    case 'RESTORE_VENUE_LAYER':
      return recomputeSurfacesInState({
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) =>
            l.id === cmd.layerId ? { ...l, deleted: false, visible: true } : l,
          ),
        },
      });
    case 'RESTORE_ALL_VENUE_LAYERS':
      return recomputeSurfacesInState({
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) =>
            l.deleted ? { ...l, deleted: false, visible: true } : l,
          ),
        },
      });
    case 'ISOLATE_LAYER':
      return {
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) => ({
            ...l,
            isolated: cmd.layerId !== null && l.id === cmd.layerId,
          })),
        },
      };
    case 'SET_LAYER_ROLE':
      return recomputeSurfacesInState({
        ...state,
        venue: {
          ...state.venue,
          layers: state.venue.layers.map((l) =>
            l.id === cmd.layerId
              ? { ...l, role: cmd.role, visible: cmd.role !== 'excluded' }
              : l,
          ),
        },
      });
    case 'SET_TARGET_PARTITIONS':
      return {
        ...state,
        targetPartitions: cmd.partitions,
      };
    case 'SET_LAYER_MATERIAL': {
      const nextLayers = state.venue.layers.map((l) =>
        l.id === cmd.layerId ? { ...l, materialOverride: cmd.material } : l,
      );
      const nextPartitions = state.targetPartitions?.map((tp) =>
        tp.layerId === cmd.layerId && cmd.material
          ? {
              ...tp,
              materialPresetId: cmd.material.presetId,
              reflectance: cmd.material.reflectance,
              screenGain: cmd.material.screenGain,
            }
          : tp,
      );
      return {
        ...state,
        venue: { ...state.venue, layers: nextLayers },
        targetPartitions: nextPartitions,
      };
    }
    case 'APPLY_PARTITION_PLAN': {
      const replaceExisting = cmd.replaceExistingPlanHeads ?? true;
      const incomingHeadIds = new Set(cmd.heads.map((h) => h.id));
      const baseProjectors = replaceExisting
        ? state.projectors.filter(
            (p) => !p.id.startsWith('pj-plan-') && !p.id.startsWith('ms-') && !incomingHeadIds.has(p.id),
          )
        : state.projectors.filter((p) => !incomingHeadIds.has(p.id));
      const incomingGroupIds = new Set((cmd.groups ?? []).map((g) => g.id));
      const baseGroups = replaceExisting
        ? state.groups.filter((g) => !g.id.startsWith('grp-plan-') && !incomingGroupIds.has(g.id))
        : state.groups.filter((g) => !incomingGroupIds.has(g.id));
      return recomputeSurfacesInState({
        ...state,
        projectors: [...baseProjectors, ...cmd.heads],
        groups: [...baseGroups, ...(cmd.groups ?? [])],
      });
    }
    case 'SET_VENUE':
      return recomputeSurfacesInState({ ...state, venue: cmd.venue });
    case 'RESIZE_VENUE_PHYSICAL': {
      const f = cmd.factor;
      if (!Number.isFinite(f) || f <= 0.001 || f >= 1000 || Math.abs(f - 1) < 1e-6) {
        return state;
      }
      const nextVenue = rescaleVenuePhysical(state.venue, f);
      const nextPartitions = state.targetPartitions?.map((tp) => {
        const w = Math.round(tp.widthM * f * 100) / 100;
        const h = Math.round(tp.heightM * f * 100) / 100;
        return {
          ...tp,
          bounds: {
            min: { x: tp.bounds.min.x * f, y: tp.bounds.min.y * f, z: tp.bounds.min.z * f },
            max: { x: tp.bounds.max.x * f, y: tp.bounds.max.y * f, z: tp.bounds.max.z * f },
          },
          widthM: w,
          heightM: h,
          areaM2: Math.round(w * h * 100) / 100,
          availableThrowM: Math.round(tp.availableThrowM * f * 100) / 100,
          mountY: Math.round(tp.mountY * f * 100) / 100,
        };
      });
      const nextDatum = state.stageDatum
        ? {
            ...state.stageDatum,
            originM: {
              x: state.stageDatum.originM.x * f,
              y: state.stageDatum.originM.y * f,
              z: state.stageDatum.originM.z * f,
            },
          }
        : undefined;

      let nextProjectors = state.projectors;
      let nextGroups = state.groups;
      let nextFixtures = state.fixtures;
      let nextScaleFigures = state.scaleFigures;

      if (cmd.mode === 'scale-with-devices') {
        nextProjectors = state.projectors.map((p) => ({
          ...p,
          position: {
            x: p.position.x * f,
            y: p.position.y * f,
            z: p.position.z * f,
          },
        }));
        nextFixtures = state.fixtures.map((fx) => ({
          ...fx,
          position: {
            x: fx.position.x * f,
            y: fx.position.y * f,
            z: fx.position.z * f,
          },
          target: {
            x: fx.target.x * f,
            y: fx.target.y * f,
            z: fx.target.z * f,
          },
        }));
        nextScaleFigures = state.scaleFigures?.map((sf) => ({
          ...sf,
          position: {
            x: sf.position.x * f,
            y: sf.position.y * f,
            z: sf.position.z * f,
          },
        }));
      } else if (cmd.mode === 'reoptimize') {
        const specId = state.projectors[0]?.specId ?? 'epson-eb-l630su';
        const plan = planVenueProjectorsAndFeasibility(
          { ...state, venue: nextVenue, targetPartitions: nextPartitions },
          { specId, partitions: nextPartitions },
        );
        const mat = materializePartitionPlanToHeads(nextVenue, plan, {
          createGroupsPerPartition: state.groups.length > 0,
        });
        nextProjectors = mat.heads;
        nextGroups = mat.groups;
      }

      return recomputeSurfacesInState({
        ...state,
        venue: nextVenue,
        targetPartitions: nextPartitions,
        stageDatum: nextDatum,
        projectors: nextProjectors,
        groups: nextGroups,
        fixtures: nextFixtures,
        scaleFigures: nextScaleFigures,
      });
    }
    case 'VERIFY_VENUE_SCALE':
      return {
        ...state,
        venue: {
          ...state.venue,
          scaleVerified: cmd.verified,
          scaleReference: cmd.reference ?? state.venue.scaleReference,
        },
      };
    case 'EXTRUDE_FLOOR_PLAN': {
      const extruded = extrudeVenueFromFloorPlan(cmd.spec, { venueName: cmd.venueName });
      return recomputeSurfacesInState({ ...state, venue: extruded });
    }
    case 'SET_DRAWN_FLOORS': {
      const next = applyDrawnFloorsToProject(state, cmd.rooms);
      return next === state ? state : recomputeSurfacesInState(next);
    }
    case 'CALIBRATE_VENUE_MODEL': {
      const next = applyVenueCalibrationToProject(state, cmd.calibration);
      return next === state ? state : recomputeSurfacesInState(next);
    }
    case 'SET_AV_RIG':
      return {
        ...state,
        avRig: cmd.avRig,
      };
    case 'SET_AV_RIG_LOCKED': {
      const baseRig = state.avRig ?? synthesizeAvRigForProject(state, 'mediaserver-gpu');
      return {
        ...state,
        avRig: { ...baseRig, locked: cmd.locked },
      };
    }
    case 'UPDATE_AV_RIG_NODE': {
      const baseRig = state.avRig ?? synthesizeAvRigForProject(state, 'mediaserver-gpu');
      let found = false;
      const nextNodes = baseRig.nodes.map((n) => {
        if (n.id !== cmd.nodeId) return n;
        found = true;
        return { ...n, ...cmd.patch };
      });
      if (!found) return state;
      return {
        ...state,
        avRig: { ...baseRig, manualEdits: true, nodes: nextNodes },
      };
    }
    case 'UPDATE_AV_RIG_LINK': {
      const baseRig = state.avRig ?? synthesizeAvRigForProject(state, 'mediaserver-gpu');
      let found = false;
      const nextLinks = baseRig.links.map((l) => {
        if (l.id !== cmd.linkId) return l;
        found = true;
        return {
          ...l,
          ...cmd.patch,
          lengthM:
            typeof cmd.patch.lengthM === 'number' && Number.isFinite(cmd.patch.lengthM)
              ? Math.max(0.1, cmd.patch.lengthM)
              : l.lengthM,
        };
      });
      if (!found) return state;
      return {
        ...state,
        avRig: { ...baseRig, manualEdits: true, links: nextLinks },
      };
    }
    case 'SET_RACK_POSITION':
      return {
        ...state,
        rackPosition: cmd.position ? { ...cmd.position } : undefined,
      };
    case 'SET_INFRASTRUCTURE_METHOD': {
      if (state.avRig?.locked && !cmd.force) {
        return state;
      }
      const nextRig = synthesizeAvRigForProject(state, cmd.method, {
        powerControl: cmd.powerControl ?? state.avRig?.powerControl,
        standbyCommunicationOn: cmd.standbyCommunicationOn ?? state.avRig?.standbyCommunicationOn,
      });
      return {
        ...state,
        avRig: nextRig,
      };
    }
    case 'UPSERT_SENSORS': {
      const existing = [...(state.sensors ?? [])];
      for (const s of cmd.sensors) {
        const idx = existing.findIndex((cur) => cur.id === s.id);
        if (idx >= 0) existing[idx] = { ...s };
        else existing.push({ ...s });
      }
      return {
        ...state,
        sensors: existing,
      };
    }
    case 'DELETE_SENSOR':
      return {
        ...state,
        sensors: (state.sensors ?? []).filter((s) => s.id !== cmd.id),
      };
    case 'UPSERT_AUDIENCE_ZONES': {
      const nextZones = cmd.replace ? [] : [...(state.audienceZones ?? [])];
      for (const z of cmd.zones) {
        const idx = nextZones.findIndex((existing) => existing.id === z.id);
        if (idx >= 0) nextZones[idx] = z;
        else nextZones.push(z);
      }
      return { ...state, audienceZones: nextZones };
    }
    case 'UPSERT_TEST_POINTS': {
      const nextPts = cmd.replace ? [] : [...(state.audienceTestPoints ?? [])];
      for (const pt of cmd.testPoints) {
        const idx = nextPts.findIndex((existing) => existing.id === pt.id);
        if (idx >= 0) nextPts[idx] = pt;
        else nextPts.push(pt);
      }
      return { ...state, audienceTestPoints: nextPts };
    }
    case 'UPSERT_CONTROL_DEVICES': {
      if (!cmd.devices.length) return state;
      const map = new Map((state.controlDevices ?? []).map((d) => [d.id, d]));
      for (const d of cmd.devices) {
        const prev = map.get(d.id);
        const merged = prev ? { ...prev, ...d } : d;
        if (prev?.locked && merged.locked !== false) merged.position = prev.position;
        map.set(d.id, { ...merged, position: { ...merged.position } });
      }
      return { ...state, controlDevices: Array.from(map.values()) };
    }
    case 'DELETE_CONTROL_DEVICES': {
      const ids = new Set(cmd.ids);
      const list = state.controlDevices ?? [];
      if (!list.some((d) => ids.has(d.id))) return state;
      return { ...state, controlDevices: list.filter((d) => !ids.has(d.id)) };
    }
    case 'CONNECT_CABLES': {
      const items = listProductionItems(state);
      const valid = cmd.cables.filter(
        (c) => c.id && items.get(c.from.itemId)?.ports.some((p) => p.id === c.from.port) && items.get(c.to.itemId)?.ports.some((p) => p.id === c.to.port),
      );
      if (!valid.length) return state;
      const map = new Map((state.cables ?? []).map((c) => [c.id, c]));
      for (const c of valid) map.set(c.id, { ...c, from: { ...c.from }, to: { ...c.to } });
      return { ...state, cables: Array.from(map.values()) };
    }
    case 'DISCONNECT_CABLES': {
      const ids = new Set(cmd.ids);
      const list = state.cables ?? [];
      if (!list.some((c) => ids.has(c.id))) return state;
      return { ...state, cables: list.filter((c) => !ids.has(c.id)) };
    }
    case 'AUTO_PATCH_DMX': {
      const res = autoPatchDmx(state.fixtures, { startUniverse: cmd.startUniverse, fixtureIds: cmd.fixtureIds, project: state });
      if (!res.assignments.length) return state;
      const byId = new Map(res.assignments.map((a) => [a.fixtureId, a]));
      return {
        ...state,
        fixtures: state.fixtures.map((f) => {
          const a = byId.get(f.id);
          return a ? { ...f, dmxUniverse: a.universe, dmxAddress: a.address } : f;
        }),
      };
    }
    case 'AUTO_CHAIN_DMX': {
      const res = autoChainDmx(state, cmd);
      if (!res.cables.length) return state;
      const chained = new Set(res.order);
      return {
        ...state,
        cables: [...(state.cables ?? []), ...res.cables],
        fixtures: state.fixtures.map((f) =>
          chained.has(f.id) ? { ...f, dmxTerminated: f.id === res.terminatedId ? true : undefined } : f,
        ),
      };
    }
    case 'AUTO_CHAIN_POWER': {
      const res = autoChainPower(state, cmd);
      if (!res.cables.length) return state;
      return { ...state, cables: [...(state.cables ?? []), ...res.cables] };
    }
    case 'REPLACE_PROJECT':
      return {
        ...cmd.project,
        projectors: (cmd.project.projectors ?? []).map((p) => hydrateProjectorHead(p)),
      };
    default:
      return state;
  }
}

/**
 * Lossless import from legacy FieldLux (.flx.json v1.1) into VeldLux v2.0,
 * preserving cloud modelFileUrls, hashes, materials, warping, and settings!
 */
export const CURRENT_SCHEMA_VERSION = '2.2' as const;

/** Thrown by `importFlxJson` when a file cannot be opened under the current schema (no migration, ADR-0006). */
export class ProjectSchemaError extends Error {
  readonly code: 'legacy-fixture-kind';
  readonly details: string[];
  constructor(code: 'legacy-fixture-kind', message: string, details: string[] = []) {
    super(message);
    this.name = 'ProjectSchemaError';
    this.code = code;
    this.details = details;
  }
}

/** Rejects fixtures whose kind was removed by ADR-0006 (no data migration by owner decision). */
export function assertSupportedFixtureKinds(fixtures: unknown): void {
  if (!Array.isArray(fixtures)) return;
  const allowed = new Set<string>(FIXTURE_KINDS);
  const bad = [...new Set(fixtures.map((f) => String((f as { kind?: unknown })?.kind)).filter((k) => !allowed.has(k)))];
  if (bad.length) {
    throw new ProjectSchemaError(
      'legacy-fixture-kind',
      `File proyek memakai jenis fixture lama yang sudah dihapus (${bad.join(', ')}). Skema ${CURRENT_SCHEMA_VERSION} tidak memigrasi data lama; buat ulang fixture dengan kategori Lighting/Atmosphere/Audio atau perangkat Control & Power.`,
      bad,
    );
  }
}

const KNOWN_FLX_TOP_KEYS = new Set([
  'version',
  'app',
  'savedAt',
  'projectId',
  'name',
  'objects',
  'blendGroups',
  'bindings',
  'modelFileUrls',
  'objectMaterials',
  'cameraSnapshot',
  'settings',
  'veldluxExtensions',
]);

const KNOWN_FLX_EXT_KEYS = new Set([
  'schemaVersion',
  'hasExplicitGroupList',
  'blendEnabledByGroup',
  'displayUnit',
  'humanReferenceVisible',
  'scaleFigures',
  'fixtures',
  'ledWalls',
  'stageDatum',
  'cues',
  'activeCueId',
  'avRig',
  'rackPosition',
  'audienceZones',
  'audienceTestPoints',
  'electricalConfig',
  'sensors',
  'controlDevices',
  'cables',
  'venueMeta',
  'groupMedia',
]);

/**
 * Imports FieldLux `.flx` / `.flx.json` files (including v1.1 cloud saves and legacy 2.0.x extensions)
 * into a 1:1 Y-up meter VeldLuxProject, preserving unknown top-level and extension fields losslessly.
 */
export function importFlxJson(raw: Record<string, unknown>, fallbackVenue: Venue): VeldLuxProject {
  const unknownTopLevel: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!KNOWN_FLX_TOP_KEYS.has(k)) unknownTopLevel[k] = v;
  }
  const unknownExtensions: Record<string, unknown> = {};
  if (raw.veldluxExtensions && typeof raw.veldluxExtensions === 'object') {
    for (const [k, v] of Object.entries(raw.veldluxExtensions as Record<string, unknown>)) {
      if (!KNOWN_FLX_EXT_KEYS.has(k)) unknownExtensions[k] = v;
    }
  }
  const objectsMap = (raw.objects ?? {}) as Record<string, Record<string, unknown>>;
  const rawObjs = Array.isArray(objectsMap) ? objectsMap : Object.values(objectsMap);
  const rawGroups = (raw.blendGroups ?? {}) as Record<string, Record<string, unknown>>;
  const settings = (raw.settings ?? {}) as Record<string, unknown>;

  const groups: ScreenGroup[] = Object.entries(rawGroups).map(([id, g], idx) => {
    const name = String(g.name ?? `Screen Group ${idx + 1}`);
    const lower = name.toLowerCase();
    const orientation: ScreenGroup['orientation'] =
      lower.includes('lantai') || lower.includes('floor')
        ? 'floor'
        : lower.includes('kiri') || lower.includes('left')
          ? 'wall-left'
          : lower.includes('kanan') || lower.includes('right')
            ? 'wall-right'
            : 'custom';
    const colors = ['#00ebff', '#8cff3c', '#ffbe28', '#c084fc'];
    const rawCurve = String(g.blendCurve ?? 's-curve').toLowerCase();
    const blendCurve: SoftEdgeCurve =
      rawCurve === 'linear' ? 'linear' : rawCurve.includes('gamma') ? 'gamma22' : 's-curve';
    return {
      id,
      name,
      orientation,
      color: colors[idx % colors.length],
      blendEnabled: true,
      blendCurve,
      mediaMode: 'calibration-1to1',
      fitMode: 'stretch',
    };
  });

  const rawExt =
    raw.veldluxExtensions && typeof raw.veldluxExtensions === 'object'
      ? (raw.veldluxExtensions as {
          hasExplicitGroupList?: boolean;
          blendEnabledByGroup?: Record<string, boolean>;
        })
      : undefined;
  const hasExplicitGroupList = rawExt?.hasExplicitGroupList === true;

  if (groups.length === 0 && !hasExplicitGroupList) {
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
  let modelObj: Record<string, unknown> | undefined;

  for (const o of rawObjs) {
    if (o.type === 'model' && !modelObj) {
      modelObj = o;
      continue;
    }
    if (o.type !== 'projector') continue;

    const p = (o.position as { x?: number; y?: number; z?: number }) ?? {};
    const r = (o.rotation as { x?: number; y?: number; z?: number }) ?? {};
    const rx = Number(r.x ?? 0);
    const ry = Number(r.y ?? 0);
    const rz = Number(r.z ?? 0);
    const isRad = Math.abs(rx) <= 6.3 && Math.abs(ry) <= 6.3 && Math.abs(rz) <= 6.3;
    const pitchDeg = Math.round((isRad ? rx * RAD2DEG : rx) * 10) / 10;
    const yawDeg = Math.round((isRad ? ry * RAD2DEG : ry) * 10) / 10;
    const rollDeg = Math.round((isRad ? rz * RAD2DEG : rz) * 10) / 10;
    const isNadir = pitchDeg <= -80;
    const tr = Number(o.throwRatio ?? (isNadir ? 0.48 : 0.8));

    const selProj = (o.selectedProjector as Record<string, unknown> | undefined) ?? {};
    const modelHint = String(selProj.model ?? o.name ?? '');
    const matchedSpec = matchCatalogSpecByModelAndThrow(modelHint, tr, isNadir);
    const lumens = Number(selProj.lumens ?? matchedSpec.lumens);

    const warpRaw = (o.warping as Record<string, unknown> | undefined)?.corners as
      | Record<string, { x?: number; y?: number; u?: number; v?: number }>
      | undefined;

    projectors.push(
      hydrateProjectorHead({
        id: String(o.id ?? `pj-${projectors.length + 1}`),
        name: String(o.name ?? `Projector ${projectors.length + 1}`),
        specId: matchedSpec.id,
        groupId:
          typeof o.blendGroupId === 'string'
            ? o.blendGroupId
            : o.blendGroupId === null
              ? ''
              : groups.length > 0
                ? (isNadir ? groups[groups.length - 1]!.id : groups[0]!.id)
                : '',
        power: o.isPoweredOn !== false && o.power !== false,
        beamPreview: o.beamVisible !== false,
        locked: Boolean(o.isLocked),
        ...(o.visible === false ? { hidden: true } : {}),
        minThrowClearanceM:
          o.minThrowClearanceM === undefined
            ? undefined
            : Number(o.minThrowClearanceM),
        lockedAxes: (o.lockedAxes as ProjectorHead['lockedAxes']) ?? undefined,
        position: { x: Number(p.x ?? 0), y: Number(p.y ?? 3.4), z: Number(p.z ?? 0) },
        mountMode: isNadir ? 'nadir' : 'wall',
        mountOrientation:
          o.mountOrientation === 'ceiling-inverted' || o.mountOrientation === 'tabletop'
            ? o.mountOrientation
            : undefined,
        powerMode:
          o.powerMode === 'normal' || o.powerMode === 'eco' || o.powerMode === 'custom'
            ? o.powerMode
            : undefined,
        brightnessFactorPct:
          typeof o.brightnessFactorPct === 'number' ? o.brightnessFactorPct : undefined,
        stackCount: typeof o.stackCount === 'number' ? o.stackCount : undefined,
        pitchDeg: isNadir ? -90 : pitchDeg,
        yawDeg,
        rollDeg: isNadir ? 0 : rollDeg,
        isPortrait: Boolean(o.isPortrait),
        throwRatio: tr,
        vShiftPct: Number(o.verticalShift ?? o.lensShiftV ?? (isNadir ? 0 : -50)),
        hShiftPct: Number(o.horizontalShift ?? o.lensShiftH ?? 0),
        keystoneVDeg: typeof o.keystoneVDeg === 'number' ? o.keystoneVDeg : 0,
        keystoneHDeg: typeof o.keystoneHDeg === 'number' ? o.keystoneHDeg : 0,
        digitalZoom: typeof o.digitalZoom === 'number' ? o.digitalZoom : 1,
        digitalShiftHPct: typeof o.digitalShiftHPct === 'number' ? o.digitalShiftHPct : 0,
        digitalShiftVPct: typeof o.digitalShiftVPct === 'number' ? o.digitalShiftVPct : 0,
        lumens,
        customMediaUrl: typeof o.customMediaUrl === 'string' ? o.customMediaUrl : undefined,
        mediaMode: o.mediaMode as ProjectorHead['mediaMode'],
        mediaName: typeof o.mediaName === 'string' ? o.mediaName : undefined,
        mediaKind: o.mediaKind as ProjectorHead['mediaKind'],
        fitMode: o.fitMode as ProjectorHead['fitMode'],
        targetSurface: typeof o.targetSurface === 'string' ? o.targetSurface : undefined,
        independentBackup: o.independentBackup as ProjectorHead['independentBackup'],
        masks: Array.isArray(o.masks) ? (o.masks as PolygonMask[]) : [],
        cornerPin: warpRaw
          ? {
              enabled: true,
              nw: { u: Number(warpRaw.nw?.u ?? warpRaw.nw?.x ?? 0), v: Number(warpRaw.nw?.v ?? warpRaw.nw?.y ?? 1) },
              ne: { u: Number(warpRaw.ne?.u ?? warpRaw.ne?.x ?? 1), v: Number(warpRaw.ne?.v ?? warpRaw.ne?.y ?? 1) },
              se: { u: Number(warpRaw.se?.u ?? warpRaw.se?.x ?? 1), v: Number(warpRaw.se?.v ?? warpRaw.se?.y ?? 0) },
              sw: { u: Number(warpRaw.sw?.u ?? warpRaw.sw?.x ?? 0), v: Number(warpRaw.sw?.v ?? warpRaw.sw?.y ?? 0) },
            }
          : undefined,
      }),
    );
  }

  const ext =
    raw.veldluxExtensions && typeof raw.veldluxExtensions === 'object'
      ? (raw.veldluxExtensions as {
          displayUnit?: VeldLuxProject['displayUnit'];
          fixtures?: VeldLuxProject['fixtures'];
          scaleFigures?: VeldLuxProject['scaleFigures'];
          humanReferenceVisible?: boolean;
          ledWalls?: VeldLuxProject['ledWalls'];
          stageDatum?: VeldLuxProject['stageDatum'];
          cues?: VeldLuxProject['cues'];
          activeCueId?: VeldLuxProject['activeCueId'];
          venueMeta?: {
            id?: string;
            name?: string;
            fileName?: string;
            sourceKind?: Venue['sourceKind'];
            modelUrl?: string;
            scaleVerified?: boolean;
            scaleReference?: string;
            ceilingLidHidden?: boolean;
            ceilingClipY?: number;
            floorPlan?: Venue['floorPlan'];
            calibration?: Venue['calibration'];
            trusses?: Venue['trusses'];
            soffits?: Venue['soffits'];
          };
          groupMedia?: Record<
            string,
            Pick<
              ScreenGroup,
              | 'mediaMode'
              | 'mediaKind'
              | 'mediaUrl'
              | 'mediaName'
              | 'fitMode'
              | 'blendEnabled'
              | 'canvasShape'
              | 'solo'
              | 'muted'
            >
          >;
        })
      : undefined;
  assertSupportedFixtureKinds(ext?.fixtures);

  const vMeta = ext?.venueMeta;
  const venueNameStr = String(vMeta?.name ?? modelObj?.name ?? fallbackVenue.name);
  const fp = vMeta?.floorPlan ?? fallbackVenue.floorPlan;
  const hasReconstructableFloorPlan =
    Boolean(fp) &&
    ((vMeta?.sourceKind ?? fallbackVenue.sourceKind) === 'floor-plan' ||
      (fp?.rooms?.length ?? 0) > 0 ||
      (fp?.walls?.length ?? 0) > 0);
  const structuralVenue =
    hasReconstructableFloorPlan && fp
      ? extrudeVenueFromFloorPlan(fp, { venueName: venueNameStr })
      : fallbackVenue;
  const normalizedScale = detectScaleFactor(structuralVenue.bounds);
  const venue: Venue = {
    ...structuralVenue,
    id: vMeta?.id ?? structuralVenue.id,
    name: venueNameStr,
    fileName: String(vMeta?.fileName ?? modelObj?.fileName ?? structuralVenue.fileName),
    sourceKind: vMeta?.sourceKind ?? structuralVenue.sourceKind,
    modelUrl: vMeta?.modelUrl ?? structuralVenue.modelUrl,
    scaleVerified: vMeta?.scaleVerified ?? structuralVenue.scaleVerified,
    scaleReference: vMeta?.scaleReference ?? structuralVenue.scaleReference,
    ceilingLidHidden: vMeta?.ceilingLidHidden ?? structuralVenue.ceilingLidHidden,
    ceilingClipY:
      typeof vMeta?.ceilingClipY === 'number' ? vMeta.ceilingClipY : structuralVenue.ceilingClipY,
    floorPlan: fp,
    trusses: Array.isArray(vMeta?.trusses) ? vMeta.trusses : structuralVenue.trusses,
    soffits: Array.isArray(vMeta?.soffits) ? vMeta.soffits : structuralVenue.soffits,
    ...normalizedScale,
    ...(vMeta?.calibration
      ? { calibration: vMeta.calibration, scaleFactor: vMeta.calibration.scaleFactor }
      : {}),
    reflectance: Number(settings.physicalPreviewSurfaceReflectance ?? structuralVenue.reflectance ?? 0.6),
    screenGain: Number(settings.physicalPreviewScreenGain ?? structuralVenue.screenGain ?? 1.0),
    layers: classifyVenueLayers(structuralVenue.layers),
    rawFlxMeta: {
      modelObject: modelObj,
      modelFileUrls: raw.modelFileUrls,
      objectMaterials: raw.objectMaterials,
      cameraSnapshot: raw.cameraSnapshot,
      bindings: raw.bindings,
      settings,
      unknownTopLevel,
      unknownExtensions,
    },
  };

  const detected = detectSurfacesAndSlices(groups, projectors, venue);

  const restoredGroups = ext?.groupMedia
    ? detected.groups.map((g) => {
        const gm = ext.groupMedia?.[g.id];
        return gm ? { ...g, ...gm } : g;
      })
    : detected.groups;

  return {
    version: '2.0',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: 1,
    id: String(raw.projectId ?? 'imported-veldlux'),
    name: String(raw.name ?? 'Imported FieldLux Project'),
    displayUnit:
      ext?.displayUnit === 'm' || ext?.displayUnit === 'cm' || ext?.displayUnit === 'mm'
        ? ext.displayUnit
        : 'mm',
    ambientLux: Number(settings.ambientLux ?? 50),
    layoutBrightness: Number(settings.layoutViewBrightness ?? 0.45),
    heatmapMaxLux: Number(settings.heatmapMaxLux ?? 300),
    heatmapTargetLux: Number(settings.heatmapReferenceLux ?? 220),
    humanReferenceVisible: Boolean(ext?.humanReferenceVisible ?? false),
    scaleFigures: Array.isArray(ext?.scaleFigures) ? ext.scaleFigures : [],
    cameraMode: 'free-3d',
    workspaceMode: 'design',
    activeStep: 'surfaces',
    venue,
    groups: restoredGroups,
    projectors: detected.projectors,
    fixtures: Array.isArray(ext?.fixtures) ? ext.fixtures : [],
    ledWalls: Array.isArray(ext?.ledWalls) ? ext.ledWalls : undefined,
    stageDatum: ext?.stageDatum,
    cues: Array.isArray(ext?.cues) ? ext.cues : undefined,
    activeCueId: ext?.activeCueId ?? null,
    avRig: (ext as { avRig?: AvRigState } | undefined)?.avRig,
    rackPosition: (ext as { rackPosition?: Vec3 } | undefined)?.rackPosition,
    audienceZones: Array.isArray((ext as { audienceZones?: VeldLuxProject['audienceZones'] } | undefined)?.audienceZones)
      ? (ext as { audienceZones?: VeldLuxProject['audienceZones'] }).audienceZones
      : undefined,
    audienceTestPoints: Array.isArray(
      (ext as { audienceTestPoints?: VeldLuxProject['audienceTestPoints'] } | undefined)?.audienceTestPoints,
    )
      ? (ext as { audienceTestPoints?: VeldLuxProject['audienceTestPoints'] }).audienceTestPoints
      : undefined,
    electricalConfig: (ext as { electricalConfig?: VeldLuxProject['electricalConfig'] } | undefined)?.electricalConfig,
    sensors: Array.isArray((ext as { sensors?: VeldLuxProject['sensors'] } | undefined)?.sensors)
      ? (ext as { sensors?: VeldLuxProject['sensors'] }).sensors
      : undefined,
    ...(Array.isArray((ext as { controlDevices?: unknown } | undefined)?.controlDevices)
      ? { controlDevices: (ext as { controlDevices: ControlPowerDevice[] }).controlDevices }
      : {}),
    ...(Array.isArray((ext as { cables?: unknown } | undefined)?.cables)
      ? { cables: (ext as { cables: ProductionCable[] }).cables }
      : {}),
  };
}

/**
 * Exports a VeldLuxProject back into a valid FieldLux v1.1 `.flx.json` structure,
 * preserving cloud `modelFileUrls`, `sourceHash`, `assetCacheKey`, and `objectMaterials`!
 */
export function exportFlxJson(project: VeldLuxProject): Record<string, unknown> {
  const DEG2RAD = Math.PI / 180;
  const meta = (project.venue.rawFlxMeta ?? {}) as Record<string, unknown>;
  const objects: Record<string, unknown> = {};

  if (meta.modelObject && typeof meta.modelObject === 'object') {
    const mObj = meta.modelObject as Record<string, unknown>;
    objects[String(mObj.id ?? 'model_venue')] = mObj;
  } else {
    objects['model_venue'] = {
      id: 'model_venue',
      type: 'model',
      name: project.venue.name,
      fileName: project.venue.fileName,
      sourceUnit: 'm',
      sourceUpAxis: 'Y',
      visible: true,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, order: 'XYZ' },
      scale: { x: 1, y: 1, z: 1 },
    };
  }

  for (const h of project.projectors) {
    const spec = getProjectorSpec(h.specId);
    objects[h.id] = {
      id: h.id,
      type: 'projector',
      name: h.name,
      visible: !h.hidden,
      isLocked: Boolean(h.locked),
      isPoweredOn: h.power,
      beamVisible: h.beamPreview,
      beamConeMode: 'imagePlane',
      position: { ...h.position },
      rotation: {
        x: (h.mountMode === 'nadir' ? -90 : h.pitchDeg) * DEG2RAD,
        y: h.yawDeg * DEG2RAD,
        z: h.rollDeg * DEG2RAD,
        order: 'YXZ',
      },
      scale: { x: 1, y: 1, z: 1 },
      selectedProjector: {
        id: spec.id,
        brand: spec.brand,
        model: spec.model,
        lumens: h.lumens,
        resolution: 'WUXGA',
        resolutionPixels: `${h.resX}x${h.resY}`,
        aspect: h.resX / Math.max(1, h.resY),
        minTR: spec.throwRatioMin,
        maxTR: spec.throwRatioMax,
        lensShiftV: [-spec.vShiftMaxPct, spec.vShiftMaxPct],
        lensShiftH: [-spec.hShiftMaxPct, spec.hShiftMaxPct],
      },
      throwRatio: h.throwRatio,
      isPortrait: Boolean(h.isPortrait),
      lensShiftV: h.vShiftPct,
      lensShiftH: h.hShiftPct,
      blendGroupId: h.groupId,
      edgeBlending: {
        enabled: true,
        overlapPercent: Math.round((h.slice?.edgeBlendLeft || h.slice?.edgeBlendRight || 0.18) * 100),
        blendCurve: 'linear',
      },
      warping: h.cornerPin?.enabled
        ? {
            perspective: true,
            corners: {
              nw: h.cornerPin.nw,
              ne: h.cornerPin.ne,
              se: h.cornerPin.se,
              sw: h.cornerPin.sw,
            },
          }
        : undefined,
      // VeldLux extension (review P1 fix): per-head clearance + axis locks + independent
      // media/masks must survive a .flx round-trip. Unknown to FieldLux consumers, ignored there.
      minThrowClearanceM: h.minThrowClearanceM,
      lockedAxes: h.lockedAxes,
      mountOrientation: h.mountOrientation,
      powerMode: h.powerMode,
      brightnessFactorPct: h.brightnessFactorPct,
      stackCount: h.stackCount,
      keystoneVDeg: h.keystoneVDeg,
      keystoneHDeg: h.keystoneHDeg,
      digitalZoom: h.digitalZoom,
      digitalShiftHPct: h.digitalShiftHPct,
      digitalShiftVPct: h.digitalShiftVPct,
      customMediaUrl: h.customMediaUrl,
      mediaMode: h.mediaMode,
      mediaName: h.mediaName,
      mediaKind: h.mediaKind,
      fitMode: h.fitMode,
      targetSurface: h.targetSurface,
      independentBackup: h.independentBackup,
      masks: h.masks,
    };
  }

  const blendGroups: Record<string, unknown> = {};
  for (const g of project.groups) {
    blendGroups[g.id] = {
      id: g.id,
      name: g.name,
      blendCurve: g.blendCurve === 'linear' ? 'linear' : 'cosine',
    };
  }

  const unknownTopLevel =
    meta.unknownTopLevel && typeof meta.unknownTopLevel === 'object'
      ? (meta.unknownTopLevel as Record<string, unknown>)
      : {};
  const unknownExtensions =
    meta.unknownExtensions && typeof meta.unknownExtensions === 'object'
      ? (meta.unknownExtensions as Record<string, unknown>)
      : {};

  return {
    ...unknownTopLevel,
    version: '1.1',
    app: 'FieldLux',
    savedAt: new Date().toISOString(),
    name: project.name,
    objects,
    blendGroups,
    bindings: meta.bindings ?? {},
    modelFileUrls: meta.modelFileUrls ?? {},
    objectMaterials: meta.objectMaterials ?? {},
    cameraSnapshot: meta.cameraSnapshot ?? {
      position: { x: 68, y: 34, z: -36 },
      target: { x: 44, y: 1.5, z: -79 },
      up: { x: 0, y: 1, z: 0 },
      zoom: 1,
      mode: 'Perspective',
    },
    settings: {
      ...(typeof meta.settings === 'object' && meta.settings ? meta.settings : {}),
      ambientLux: project.ambientLux,
      layoutViewBrightness: project.layoutBrightness,
      heatmapMaxLux: project.heatmapMaxLux ?? 350,
      heatmapReferenceLux: project.heatmapTargetLux ?? 220,
      physicalPreviewSurfaceReflectance: project.venue.reflectance,
      physicalPreviewScreenGain: project.venue.screenGain ?? 1.0,
    },
    veldluxExtensions: {
      ...unknownExtensions,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      hasExplicitGroupList: true,
      displayUnit: project.displayUnit,
      humanReferenceVisible: Boolean(project.humanReferenceVisible),
      scaleFigures: project.scaleFigures ?? [],
      fixtures: project.fixtures,
      ledWalls: project.ledWalls ?? [],
      stageDatum: project.stageDatum,
      cues: project.cues ?? [],
      activeCueId: project.activeCueId ?? null,
      avRig: project.avRig,
      rackPosition: project.rackPosition,
      audienceZones: project.audienceZones,
      audienceTestPoints: project.audienceTestPoints,
      electricalConfig: project.electricalConfig,
      sensors: project.sensors,
      controlDevices: project.controlDevices,
      cables: project.cables,
      venueMeta: {
        id: project.venue.id,
        name: project.venue.name,
        fileName: project.venue.fileName,
        sourceKind: project.venue.sourceKind,
        modelUrl: project.venue.modelUrl,
        scaleVerified: project.venue.scaleVerified,
        scaleReference: project.venue.scaleReference,
        ceilingLidHidden: project.venue.ceilingLidHidden,
        ceilingClipY: project.venue.ceilingClipY,
        floorPlan: project.venue.floorPlan,
        calibration: project.venue.calibration,
        trusses: project.venue.trusses,
        soffits: project.venue.soffits,
      },
      groupMedia: Object.fromEntries(
        project.groups.map((g) => [
          g.id,
          {
            mediaMode: g.mediaMode,
            mediaKind: g.mediaKind,
            mediaUrl: g.mediaUrl,
            mediaName: g.mediaName,
            fitMode: g.fitMode,
            blendEnabled: g.blendEnabled,
            canvasShape: g.canvasShape,
            solo: g.solo,
            muted: g.muted,
          },
        ]),
      ),
    },
  };
}

function createWahanaBaseVenue(): Venue {
  return {
    id: 'venue-wahana',
    name: 'WAHANA Magic Splash — The Jungle',
    fileName: 'WAHANA (1).fbx',
    sourceKind: 'fbx',
    modelUrl: '/magic-splash/WAHANA_1.fbx',
    sourceUnit: 'm',
    scaleFactor: 1.0,
    reflectance: 0.6,
    screenGain: 1.0,
    ceilingLidHidden: true,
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
        triangleCount: 12,
      },
      {
        id: 'layer-group3',
        name: 'Group3',
        role: 'truss',
        visible: true,
        bounds: { min: { x: 19.8, y: 3.5, z: -104.7 }, max: { x: 58.1, y: 6.4, z: -52.8 } },
        triangleCount: 5402,
      },
      {
        id: 'layer-group158',
        name: 'Group158',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 19.8, y: 0.0, z: -104.7 }, max: { x: 58.1, y: 6.16, z: -52.7 } },
        triangleCount: 8812,
      },
      {
        id: 'layer-magic-splash1',
        name: 'MAGIC_SPLASH1',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 50.0, y: 2.2, z: -53.2 }, max: { x: 56.6, y: 4.2, z: -52.7 } },
        triangleCount: 1368,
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
}

/**
 * Built-in verified Magic Splash — WAHANA (1).fbx Production Preset
 * (56 projectors: 14 Dinding Kiri + 15 Dinding Kanan + 27 Lantai + 9 Stage/FX Fixtures).
 */
export function createMagicSplashPreset(): VeldLuxProject {
  const venue = createWahanaBaseVenue();

  const groups: ScreenGroup[] = [
    {
      id: 'grp-kiri',
      name: 'Dinding Kiri',
      orientation: 'wall-left',
      color: '#8cff3c',
      blendEnabled: true,
      blendCurve: 's-curve',
      mediaMode: 'calibration-1to1',
      mediaUrl: '/magic-splash/assets/02_hologram_pool_ocean.png',
      mediaName: '02_hologram_pool_ocean.png',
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
      mediaUrl: '/magic-splash/assets/04_hutan_kabut_forest_clean.png',
      mediaName: '04_hutan_kabut_forest_clean.png',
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
      mediaUrl: '/magic-splash/assets/03_floor_water_caustics.png',
      mediaName: '03_floor_water_caustics.png',
      fitMode: 'stretch',
    },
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
    ...wallKiriCoords.map(([name, x, y, z, yaw], i) =>
      hydrateProjectorHead({
        id: `pj-kiri-${i + 1}`,
        name,
        specId: 'epson-eb-l630su',
        groupId: 'grp-kiri',
        position: { x, y, z },
        mountMode: 'wall',
        pitchDeg: 0,
        yawDeg: yaw,
        throwRatio: 0.8,
        vShiftPct: -50,
        hShiftPct: 0,
      }),
    ),
    ...wallKananCoords.map(([name, x, y, z, yaw], i) =>
      hydrateProjectorHead({
        id: `pj-kanan-${i + 1}`,
        name,
        specId: 'epson-eb-l630su',
        groupId: 'grp-kanan',
        position: { x, y, z },
        mountMode: 'wall',
        pitchDeg: 0,
        yawDeg: yaw,
        throwRatio: 0.8,
        vShiftPct: y < 2.8 ? -30 : -50,
        hShiftPct: 0,
      }),
    ),
    ...floorCoords.map(([name, x, y, z, yaw], i) =>
      hydrateProjectorHead({
        id: `pj-lantai-${i + 1}`,
        name,
        specId: 'epson-eb-pu1007b-elplu03s',
        groupId: 'grp-lantai',
        position: { x, y, z },
        mountMode: 'nadir',
        pitchDeg: -90,
        yawDeg: yaw,
        throwRatio: 0.48,
        vShiftPct: 0,
        hShiftPct: 0,
      }),
    ),
  ];

  const fixtures: StageFixture[] = [
    hydrateStageFixture({ id: 'fx-fountain-l', name: 'PAR-Z01-Fountain-L', kind: 'wash', sectorId: 'S1', position: { x: 49.8, y: 0.4, z: -53.2 }, target: { x: 50.2, y: 2.8, z: -53.2 }, colorHex: '#06b6d4', intensity: 85 }),
    hydrateStageFixture({ id: 'fx-fountain-r', name: 'PAR-Z01-Fountain-R', kind: 'wash', sectorId: 'S1', position: { x: 56.8, y: 0.4, z: -53.2 }, target: { x: 56.4, y: 2.8, z: -53.2 }, colorHex: '#06b6d4', intensity: 85 }),
    hydrateStageFixture({ id: 'fx-hall-l', name: 'PAR-Z03-Hall-L', kind: 'led-par', sectorId: 'S3', position: { x: 43.0, y: 4.5, z: -70.0 }, target: { x: 48.5, y: 0.1, z: -70.0 }, colorHex: '#22d3ee', intensity: 70 }),
    hydrateStageFixture({ id: 'fx-hall-r', name: 'PAR-Z03-Hall-R', kind: 'led-par', sectorId: 'S3', position: { x: 54.0, y: 4.5, z: -70.0 }, target: { x: 48.5, y: 0.1, z: -70.0 }, colorHex: '#818cf8', intensity: 70 }),
    hydrateStageFixture({ id: 'fx-kabut-beam', name: 'PAR-Z04-Kabut-Beam', kind: 'led-par', sectorId: 'S4', position: { x: 35.0, y: 3.7, z: -101.4 }, target: { x: 35.0, y: 0.1, z: -101.4 }, colorHex: '#34d399', intensity: 80, beamAngleDeg: 25 }),
    hydrateStageFixture({ id: 'fx-cincin-beam', name: 'PAR-Z05-Cincin-Beam', kind: 'led-par', sectorId: 'S5', position: { x: 25.0, y: 3.7, z: -101.4 }, target: { x: 25.0, y: 0.1, z: -101.4 }, colorHex: '#f472b6', intensity: 80, beamAngleDeg: 25 }),
    hydrateStageFixture({ id: 'fx-fog-z04', name: 'Fog-Z04-HutanKabut', kind: 'fog', sectorId: 'S4', position: { x: 36.0, y: 0.3, z: -99.0 }, target: { x: 34.0, y: 1.5, z: -101.4 }, colorHex: '#a7f3d0', intensity: 75 }),
    hydrateStageFixture({ id: 'fx-fog-z05', name: 'Fog-Z05-CincinKabut', kind: 'fog', sectorId: 'S5', position: { x: 26.0, y: 0.3, z: -99.0 }, target: { x: 24.0, y: 1.5, z: -101.4 }, colorHex: '#fbcfe8', intensity: 75 }),
  ];

  const detected = detectSurfacesAndSlices(groups, projectors, venue);

  const instanceId = `vlx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    version: '2.0',
    revision: 1,
    id: instanceId,
    presetId: 'magic-splash',
    name: 'Magic Splash — The Jungle (VeldLux)',
    displayUnit: 'mm',
    ambientLux: 15,
    ambientPreset: 'dark-ride',
    layoutBrightness: 0.45,
    heatmapMode: 'off',
    heatmapScale: 'absolute',
    heatmapTargetLux: 220,
    heatmapMaxLux: 380,
    fogDensity: 0.12,
    ventilationAch: 6,
    humanReferenceVisible: false,
    scaleFigures: [],
    cameraMode: 'free-3d',
    workspaceMode: 'design',
    activeStep: 'surfaces',
    venue,
    groups: detected.groups,
    projectors: detected.projectors,
    fixtures,
  };
}

/**
 * Additional verified presets so all Magic Splash plans + 2D Floor Plan Extrusion
 * are accessible in 1 click from Web Studio and MCP!
 */
export function normalizePlayDockStep(step: PlayDockStep): 'venue' | 'projectors' | 'mapping' | 'refine' | 'groups' | 'show' {
  switch (step) {
    case 'venue':
    case 'projectors':
    case 'mapping':
    case 'refine':
    case 'groups':
    case 'show':
      return step;
    case 'outputs':
      return 'projectors';
    case 'surfaces':
    case 'input':
      return 'mapping';
    case 'soft-edge':
      return 'groups';
    case 'masks':
      return 'refine';
    default:
      return 'venue';
  }
}

export function createProjectFromPreset(
  presetId: PresetId,
  options?: { startWithoutGroups?: boolean },
): VeldLuxProject {
  if (presetId === 'magic-splash-60pj') {
    return createMagicSplashPreset();
  }

  if (presetId === 'magic-splash-27pj-xcross') {
    const base = createMagicSplashPreset();
    const xCrossRows: Array<[string, string, number, number, number, number, number, number, string]> = [
      ['A-L1', 'grp-kiri', 54.2, 3.85, -58.5, 90, -8, 0.9, 'epson-eb-l630su'],
      ['A-L2', 'grp-kiri', 54.2, 3.85, -63.4, 90, -8, 0.9, 'epson-eb-l630su'],
      ['A-R1', 'grp-kanan', 52.5, 3.85, -58.5, -90, -8, 0.9, 'epson-eb-l630su'],
      ['A-R2', 'grp-kanan', 52.5, 3.85, -63.4, -90, -8, 0.9, 'epson-eb-l630su'],
      ['B-L1', 'grp-kiri', 50.5, 4.45, -68.6, 90, -9, 1.35, 'epson-eb-l630u'],
      ['B-L2', 'grp-kiri', 50.5, 4.45, -73.8, 90, -9, 1.35, 'epson-eb-l630u'],
      ['B-R1', 'grp-kanan', 47.2, 4.45, -68.6, -90, -9, 1.35, 'epson-eb-l630u'],
      ['B-R2', 'grp-kanan', 47.2, 4.45, -73.8, -90, -9, 1.35, 'epson-eb-l630u'],
      ['B-South', 'grp-kiri', 45.0, 4.45, -70.47, 180, -10, 0.8, 'epson-eb-l630su'],
      ['C-L1', 'grp-kiri', 50.2, 4.1, -79.47, 80, -9, 1.05, 'epson-eb-l630su'],
      ['C-L2', 'grp-kiri', 50.0, 4.1, -86.98, 80, -9, 1.05, 'epson-eb-l630su'],
      ['C-L3', 'grp-kiri', 49.4, 4.1, -92.0, 80, -9, 0.9, 'epson-eb-l630su'],
      ['C-R1', 'grp-kanan', 46.6, 4.1, -79.47, -76.5, -9, 1.05, 'epson-eb-l630su'],
      ['C-R2', 'grp-kanan', 46.4, 4.1, -86.98, -76.5, -9, 1.05, 'epson-eb-l630su'],
      ['C-R3', 'grp-kanan', 46.8, 4.1, -92.0, -76.5, -9, 0.9, 'epson-eb-l630su'],
      ['D-Inner', 'grp-kiri', 46.2, 3.85, -97.0, 127, -9, 0.8, 'epson-eb-l630su'],
      ['D-Outer1', 'grp-kanan', 44.2, 3.85, -95.2, -54, -9, 0.8, 'epson-eb-l630su'],
      ['D-Outer2', 'grp-kanan', 41.2, 3.85, -99.4, -54, -9, 0.8, 'epson-eb-l630su'],
      ['E-N1', 'grp-kanan', 38.0, 3.75, -99.2, 0, -9, 0.8, 'epson-eb-l630su'],
      ['E-N2', 'grp-kanan', 32.0, 3.75, -99.2, 0, -9, 0.8, 'epson-eb-l630su'],
      ['E-N3', 'grp-kanan', 26.0, 3.75, -99.2, 0, -9, 0.8, 'epson-eb-l630su'],
      ['E-N4', 'grp-kanan', 21.8, 3.75, -99.2, 0, -9, 0.8, 'epson-eb-l630su'],
      ['E-S1', 'grp-kiri', 38.0, 3.75, -103.7, 180, -9, 0.8, 'epson-eb-l630su'],
      ['E-S2', 'grp-kiri', 32.0, 3.75, -103.7, 180, -9, 0.8, 'epson-eb-l630su'],
      ['E-S3', 'grp-kiri', 26.0, 3.75, -103.7, 180, -9, 0.8, 'epson-eb-l630su'],
      ['E-S4', 'grp-kiri', 21.8, 3.75, -103.7, 180, -9, 0.8, 'epson-eb-l630su'],
      ['E-End', 'grp-kiri', 26.0, 3.75, -101.4, 90, -9, 0.9, 'epson-eb-l630su'],
    ];
    const wallPjs = xCrossRows.map(([name, grp, x, y, z, yaw, pitch, tr, specId], idx) =>
      hydrateProjectorHead({
        id: `xc-${idx + 1}`,
        name,
        specId,
        groupId: grp,
        position: { x, y, z },
        mountMode: 'wall',
        pitchDeg: pitch,
        yawDeg: yaw,
        throwRatio: tr,
        vShiftPct: -20,
      }),
    );
    const floorPjs = base.projectors.filter((p) => p.mountMode === 'nadir');
    const allPjs = [...wallPjs, ...floorPjs];
    const detected = detectSurfacesAndSlices(base.groups, allPjs, base.venue);
    return {
      ...base,
      id: 'veldlux-magic-splash-xcross',
      name: 'Magic Splash — 27-PJ True X-Crossing + Floor',
      groups: detected.groups,
      projectors: detected.projectors,
    };
  }

  // Extruded 2D Floor Plan Demo OR Blank Studio
  const isBlank = presetId === 'blank-studio';
  const planSpec: FloorPlanSpec = {
    fileName: isBlank ? 'blank-room-20x14m.json' : 'immersive-gallery-18x12m.json',
    widthUnits: 900,
    heightUnits: 600,
    ruler: {
      p1: { u: 0, v: 0 },
      p2: { u: 500, v: 0 },
      realDistanceM: 10.0, // 50 px = 1.00 meter!
      origin: { u: 450, v: 300 },
      rotationDeg: 0,
    },
    walls: [
      {
        id: 'w-perimeter',
        name: 'Gallery Perimeter Walls',
        points: [
          { u: 0, v: 0 },
          { u: 900, v: 0 },
          { u: 900, v: 600 },
          { u: 0, v: 600 },
        ],
        closed: true,
        heightM: 4.4,
        baseElevationM: 0,
        thicknessM: 0.22,
      },
    ],
    rooms: [
      {
        id: 'rm-main',
        name: 'Main Gallery Floor',
        outer: [
          { u: 0, v: 0 },
          { u: 900, v: 0 },
          { u: 900, v: 600 },
          { u: 0, v: 600 },
        ],
        elevationM: 0,
        sectorHint: 'Gallery Hall',
      },
    ],
    pillars: isBlank
      ? []
      : [
          { id: 'pil-1', name: 'Pillar-West', center: { u: 300, v: 300 }, widthM: 0.45, depthM: 0.45, heightM: 4.4 },
          { id: 'pil-2', name: 'Pillar-East', center: { u: 600, v: 300 }, widthM: 0.45, depthM: 0.45, heightM: 4.4 },
        ],
  };

  const venue = extrudeVenueFromFloorPlan(planSpec, {
    venueId: isBlank ? 'venue-blank-studio' : 'venue-2d-gallery',
    venueName: isBlank ? 'Blank 18×12m Studio' : '2D Floor Plan Extruded Gallery (18×12m)',
  });

  const groups: ScreenGroup[] =
    isBlank && options?.startWithoutGroups
      ? []
      : [
          { id: 'grp-kiri', name: 'North Wall', orientation: 'wall-left', color: '#8cff3c', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
          { id: 'grp-kanan', name: 'South Wall', orientation: 'wall-right', color: '#ffbe28', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
          { id: 'grp-lantai', name: 'Gallery Floor', orientation: 'floor', color: '#00ebff', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
        ];

  const projectors = isBlank
    ? []
    : [
        ...solveWallSpan({
          wallStart: { x: -8.8, z: -5.8 },
          wallEnd: { x: 8.8, z: -5.8 },
          throwDistanceM: 4.9,
          yRig: 4.05,
          normalSide: 1,
          groupId: 'grp-kiri',
          namePrefix: 'NorthWall',
        }),
        ...solveWallSpan({
          wallStart: { x: -8.8, z: 5.8 },
          wallEnd: { x: 8.8, z: 5.8 },
          throwDistanceM: 4.9,
          yRig: 4.05,
          normalSide: -1,
          groupId: 'grp-kanan',
          namePrefix: 'SouthWall',
        }),
        ...solveFloorGrid({
          xMin: -8.6,
          xMax: 8.6,
          zMin: -5.6,
          zMax: 5.6,
          yRig: 3.3,
          floorY: 0,
          groupId: 'grp-lantai',
          namePrefix: 'Floor',
        }),
      ];

  const detected = detectSurfacesAndSlices(groups, projectors, venue);
  const instanceId = `vlx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    version: '2.0',
    revision: 1,
    id: instanceId,
    presetId: isBlank ? 'blank-studio' : '2d-gallery-demo',
    name: isBlank ? 'New Blank Studio (18×12m)' : 'Extruded 2D Gallery Demo (18×12m)',
    displayUnit: 'm',
    ambientLux: 10,
    ambientPreset: 'dark-ride',
    layoutBrightness: 0.5,
    heatmapMode: 'off',
    heatmapScale: 'absolute',
    heatmapTargetLux: 220,
    heatmapMaxLux: 350,
    humanReferenceVisible: false,
    scaleFigures: [],
    cameraMode: 'free-3d',
    workspaceMode: 'design',
    activeStep: 'surfaces',
    venue,
    groups: detected.groups,
    projectors: detected.projectors,
    fixtures: [],
  };
}

function positiveIntOrUndefined(v: number | undefined): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : undefined;
}
