#!/usr/bin/env bun
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  assignShowMedia,
  planProjectLedWalls,
  ATMOSPHERE_PRESETS,
  auditProductionRig,
  autoChainDmx,
  autoChainPower,
  autoPatchDmx,
  CONTROL_POWER_KINDS,
  FIXTURE_KINDS,
  ProjectSchemaError,
  auditAudioChain,
  auditSensorCoverage,
  auditSignalChain,
  boundsSize,
  buildCalibrationSpec,
  createProjectFromPreset,
  evaluatePartitionProjectorPlan,
  evaluateSurfacePhotometrics,
  extractVenueTargetPartitions,
  getEquipmentSpecById,
  getProjectorSpec,
  importFlxJson,
  LIGHTING_SCENARIO_PRESETS,
  loadVenueFrom3DAsset,
  materializePartitionPlanToHeads,
  MAX_ADAPTIVE_PLANNER_UNITS,
  measureHead,
  optimizeMagicSplash30UnitPlan,
  parseDxfToFloorPlan,
  planVenueProjectorsAndFeasibility,
  PROJECTOR_CATALOG,
  ProjectStore,
  resolveDefaultAtmosphereSettings,
  resolveProjectorSpec,
  resolveRackPosition,
  resolveVenueFloorZones,
  sampleAcousticSplGrid,
  sampleLensView13Pt,
  searchCatalog,
  solveFloorGrid,
  solveGroupSeams,
  solveWallRectCornerPin,
  solveWallSpan,
  splitTargetPartition,
  summarizeAudienceZoneAcoustics,
  SURFACE_MATERIAL_PRESETS,
  synthesizeAvRigForProject,
  type FloorPlanSpec,
  type PresetId,
} from '@veldlux/core';
import { z } from 'zod';
import { registerLoadedVenueAsset, startLiveSyncBridge } from './bridge';

export const MCP_TOOL_COUNT = 42;

export function registerVeldLuxTools(server: McpServer, store: ProjectStore): McpServer {

server.tool(
  'venue_inspect',
  'Inspect Venue 3D bounds, classified layers (Receiver/Truss/Occluder/Excluded), overhead Rigging Trusses, Soffit Obstacles, and walkable floor zones.',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(store.getState().venue, null, 2) }],
  }),
);

server.tool(
  'venue_load_3d_file',
  'Load a real 3D architectural model (.fbx, .glb, .gltf, .obj) from disk, auto-normalize 100x cm->m scale, classify Group1/Group3/KOL layers, and build MeshBVH.',
  {
    filePath: z.string(),
    forceScale: z.number().optional(),
  },
  async ({ filePath, forceScale }) => {
    const f = Bun.file(filePath);
    if (!(await f.exists())) {
      return { content: [{ type: 'text', text: JSON.stringify({ error: `File not found: ${filePath}` }) }] };
    }
    const buf = await f.arrayBuffer();
    const name = filePath.split('/').pop() ?? 'venue.fbx';
    const venue = await loadVenueFrom3DAsset(buf, name, { forceScale });
    registerLoadedVenueAsset({
      venueId: venue.id,
      filePath,
      fileName: name,
      forceScale: venue.scaleFactor,
    });
    store.dispatch({ type: 'SET_VENUE', venue });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              venueId: venue.id,
              scaleFactor: venue.scaleFactor,
              bounds: venue.bounds,
              layerCount: venue.layers.length,
              trussCount: venue.trusses.length,
              soffitCount: venue.soffits.length,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'floorplan_extrude_2d',
  'Extrude a calibrated 2D Floor Plan (2-point ruler scale + polyline walls + closed room polygons, or raw ASCII DXF text) into a 3D BVH Venue.',
  {
    venueName: z.string().default('Extruded 2D Venue'),
    dxfText: z.string().optional(),
    spec: z
      .object({
        widthUnits: z.number(),
        heightUnits: z.number(),
        ruler: z.object({
          p1: z.object({ u: z.number(), v: z.number() }),
          p2: z.object({ u: z.number(), v: z.number() }),
          realDistanceM: z.number(),
          origin: z.object({ u: z.number(), v: z.number() }),
          rotationDeg: z.number().default(0),
        }),
        walls: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            points: z.array(z.object({ u: z.number(), v: z.number() })),
            closed: z.boolean().default(true),
            heightM: z.number().default(4.0),
            baseElevationM: z.number().default(0),
            thicknessM: z.number().default(0.2),
          }),
        ),
        rooms: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            outer: z.array(z.object({ u: z.number(), v: z.number() })),
            elevationM: z.number().default(0),
          }),
        ),
      })
      .optional(),
  },
  async ({ venueName, dxfText, spec }) => {
    const plan: FloorPlanSpec = dxfText
      ? parseDxfToFloorPlan(dxfText)
      : (spec as FloorPlanSpec);
    store.dispatch({ type: 'EXTRUDE_FLOOR_PLAN', spec: plan, venueName });
    return {
      content: [{ type: 'text', text: JSON.stringify(store.getState().venue, null, 2) }],
    };
  },
);

server.tool(
  'venue_layer_configure',
  'Toggle visibility, isolate, or set role (receiver / truss / occluder / excluded) for any Venue 3D layer.',
  {
    layerId: z.string(),
    role: z.enum(['receiver', 'truss', 'occluder', 'excluded']).optional(),
    visible: z.boolean().optional(),
    isolate: z.boolean().optional(),
  },
  async ({ layerId, role, visible, isolate }) => {
    if (role) store.dispatch({ type: 'SET_LAYER_ROLE', layerId, role });
    if (visible !== undefined) store.dispatch({ type: 'TOGGLE_LAYER_VISIBILITY', layerId, visible });
    if (isolate !== undefined) store.dispatch({ type: 'ISOLATE_LAYER', layerId: isolate ? layerId : null });
    return {
      content: [{ type: 'text', text: JSON.stringify(store.getState().venue.layers, null, 2) }],
    };
  },
);

server.tool(
  'preset_load',
  'Switch active VeldLux project to a verified preset (magic-splash-60pj, magic-splash-27pj-xcross, demo-2d-floorplan, blank-studio).',
  {
    presetId: z.enum([
      'magic-splash-60pj',
      'magic-splash-27pj-xcross',
      'demo-2d-floorplan',
      'blank-studio',
    ]),
  },
  async ({ presetId }) => {
    const next = createProjectFromPreset(presetId as PresetId);
    store.dispatch({ type: 'REPLACE_PROJECT', project: next });
    return {
      content: [{ type: 'text', text: JSON.stringify(store.runQcAudit(), null, 2) }],
    };
  },
);

server.tool(
  'catalog_list',
  'List verified real-manufacturer projector & lens specifications (Epson, Panasonic, Barco, Christie).',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(Object.values(PROJECTOR_CATALOG), null, 2) }],
  }),
);

server.tool(
  'project_state',
  'Get current VeldLux project summary: revision, groups, projector count, fixture count, heatmap/ambient state, camera mode, and Play Dock step.',
  {},
  async () => {
    const s = store.getState();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              id: s.id,
              revision: s.revision,
              name: s.name,
              cameraMode: s.cameraMode,
              activeStep: s.activeStep,
              ambientLux: s.ambientLux,
              heatmapMode: s.heatmapMode,
              groups: s.groups.map((g) => ({
                id: g.id,
                name: g.name,
                orientation: g.orientation,
                mediaMode: g.mediaMode,
                blendCurve: g.blendCurve,
                surface: g.surface,
                headCount: s.projectors.filter((p) => p.groupId === g.id).length,
              })),
              projectorCount: s.projectors.length,
              fixtureCount: s.fixtures.length,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'projector_upsert_batch',
  'Atomically add or update one or more ProjectorHeads (wall or gimbal-lock-free nadir floor) in ONE undo step and return live ThrowTelemetry.',
  {
    projectors: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        specId: z.string().default('epson-eb-pu1007b-elplu03s'),
        groupId: z.string(),
        mountMode: z.enum(['wall', 'nadir']),
        x: z.number(),
        y: z.number(),
        z: z.number(),
        pitchDeg: z.number().default(-90),
        yawDeg: z.number().default(0),
        rollDeg: z.number().optional(),
        isPortrait: z.boolean().optional(),
        throwRatio: z.number().optional(),
        vShiftPct: z.number().default(0),
        hShiftPct: z.number().default(0),
        brightnessFactorPct: z.number().optional(),
        stackCount: z.number().optional(),
      }),
    ),
  },
  async ({ projectors }) => {
    const curGroups = new Set(store.getState().groups.map((g) => g.id));
    const missingGroups = [];
    for (const p of projectors) {
      if (p.groupId && !curGroups.has(p.groupId)) {
        curGroups.add(p.groupId);
        missingGroups.push({
          id: p.groupId,
          name: p.groupId,
          orientation: p.mountMode === 'nadir' ? ('floor' as const) : ('wall-left' as const),
          color: '#38bdf8',
          blendEnabled: true,
          blendCurve: 's-curve' as const,
          mediaMode: 'calibration-1to1' as const,
          fitMode: 'stretch' as const,
        });
      }
    }
    if (missingGroups.length > 0) {
      store.dispatch({ type: 'UPSERT_GROUPS', groups: missingGroups });
    }
    const built = projectors.map((p) => ({
      id: p.id,
      name: p.name,
      specId: p.specId,
      groupId: p.groupId,
      position: { x: p.x, y: p.y, z: p.z },
      mountMode: p.mountMode,
      pitchDeg: p.mountMode === 'nadir' ? -90 : p.pitchDeg,
      yawDeg: p.yawDeg,
      rollDeg: p.rollDeg,
      isPortrait: p.isPortrait,
      throwRatio: p.throwRatio,
      vShiftPct: p.vShiftPct,
      hShiftPct: p.hShiftPct,
      brightnessFactorPct: p.brightnessFactorPct,
      stackCount: p.stackCount,
    }));
    store.dispatch({ type: 'UPSERT_PROJECTORS', source: 'agent', projectors: built });
    const s = store.getState();
    const ids = new Set(built.map((b) => b.id));
    const telemetry = s.projectors
      .filter((h) => ids.has(h.id))
      .map((h) => measureHead(h, s.venue, s.ambientLux));
    return {
      content: [{ type: 'text', text: JSON.stringify({ updated: built.length, telemetry }, null, 2) }],
    };
  },
);

server.tool(
  'projector_snap_to_truss',
  'Snap a ProjectorHead directly underneath the nearest overhead RiggingTruss chord.',
  { projectorId: z.string() },
  async ({ projectorId }) => {
    store.dispatch({ type: 'SNAP_PROJECTOR_TO_TRUSS', id: projectorId });
    const s = store.getState();
    const head = s.projectors.find((p) => p.id === projectorId);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(head ? measureHead(head, s.venue, s.ambientLux) : { error: 'Not found' }, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'floor_array_solve',
  'Automatically synthesize a gap-free nadir floor projector array for a rectangular zone with guaranteed 18–24% green seams.',
  {
    xMin: z.number(),
    xMax: z.number(),
    zMin: z.number(),
    zMax: z.number(),
    yRig: z.number(),
    specId: z.string().optional(),
    headingDeg: z.union([z.literal(0), z.literal(90)]).default(0),
    groupId: z.string().default('grp-lantai'),
    namePrefix: z.string().default('Floor'),
    applyToScene: z.boolean().default(false),
  },
  async (params) => {
    const heads = solveFloorGrid(params);
    if (params.applyToScene) {
      store.dispatch({ type: 'UPSERT_PROJECTORS', source: 'agent', projectors: heads });
    }
    return {
      content: [{ type: 'text', text: JSON.stringify({ count: heads.length, applied: params.applyToScene, heads }, null, 2) }],
    };
  },
);

server.tool(
  'wall_span_solve',
  'Automatically synthesize a zero-keystone cross-room wall projector array (`Pitch=0, V-Shift=-50%`) along any 2D wall segment with 15–22% green seams.',
  {
    startX: z.number(),
    startZ: z.number(),
    endX: z.number(),
    endZ: z.number(),
    throwDistanceM: z.number(),
    yRig: z.number(),
    normalSide: z.union([z.literal(1), z.literal(-1)]).default(1),
    specId: z.string().default('epson-eb-l630su'),
    groupId: z.string().default('grp-kiri'),
    namePrefix: z.string().default('Wall'),
    applyToScene: z.boolean().default(false),
  },
  async (p) => {
    const heads = solveWallSpan({
      wallStart: { x: p.startX, z: p.startZ },
      wallEnd: { x: p.endX, z: p.endZ },
      throwDistanceM: p.throwDistanceM,
      yRig: p.yRig,
      normalSide: p.normalSide,
      specId: p.specId,
      groupId: p.groupId,
      namePrefix: p.namePrefix,
    });
    if (p.applyToScene) {
      store.dispatch({ type: 'UPSERT_PROJECTORS', source: 'agent', projectors: heads });
    }
    return {
      content: [{ type: 'text', text: JSON.stringify({ count: heads.length, applied: p.applyToScene, heads }, null, 2) }],
    };
  },
);

server.tool(
  'surface_detect_and_blend',
  'Atomically run Detect Surfaces + SharedCanvas UV slicing on all ScreenGroups, set SoftEdgeCurve, and return wall + floor Seam measurements.',
  {
    curve: z.enum(['linear', 'gamma22', 's-curve']).default('s-curve'),
  },
  async ({ curve }) => {
    store.dispatch({ type: 'APPLY_SURFACE_AND_BLEND', curve });
    const s = store.getState();
    const seams = s.groups.flatMap((g) => solveGroupSeams(g, s.projectors, s.venue));
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              surfaces: s.groups.map((g) => ({ group: g.name, surface: g.surface })),
              seamCount: seams.length,
              seams,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'projector_warp_and_mask',
  'Configure 4-corner homography (`CornerPinWarp`) and/or feathered `PolygonMask` cutouts on a ProjectorHead.',
  {
    projectorId: z.string(),
    cornerPin: z
      .object({
        enabled: z.boolean(),
        nw: z.object({ u: z.number(), v: z.number() }),
        ne: z.object({ u: z.number(), v: z.number() }),
        se: z.object({ u: z.number(), v: z.number() }),
        sw: z.object({ u: z.number(), v: z.number() }),
      })
      .optional(),
    rectifyWallCorners3D: z
      .object({
        sw: z.object({ x: z.number(), y: z.number(), z: z.number() }),
        se: z.object({ x: z.number(), y: z.number(), z: z.number() }),
        ne: z.object({ x: z.number(), y: z.number(), z: z.number() }),
        nw: z.object({ x: z.number(), y: z.number(), z: z.number() }),
      })
      .optional(),
    masks: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          points: z.array(z.object({ u: z.number(), v: z.number() })),
          invert: z.boolean().default(false),
          featherPct: z.number().default(3),
        }),
      )
      .optional(),
  },
  async ({ projectorId, cornerPin, rectifyWallCorners3D, masks }) => {
    let resolvedPin = cornerPin;
    let inFrustum: boolean | undefined;
    if (rectifyWallCorners3D) {
      const curHead = store.getState().projectors.find((p) => p.id === projectorId);
      if (curHead) {
        const solved = solveWallRectCornerPin(curHead, rectifyWallCorners3D);
        resolvedPin = solved.cornerPin;
        inFrustum = solved.inFrustum;
      }
    }
    store.dispatch({ type: 'UPDATE_HEAD_WARP_AND_MASKS', id: projectorId, cornerPin: resolvedPin, masks });
    const head = store.getState().projectors.find((p) => p.id === projectorId);
    return {
      content: [{ type: 'text', text: JSON.stringify(head ? { ...head, inFrustum } : { error: 'Not found' }, null, 2) }],
    };
  },
);

server.tool(
  'calibration_enable_1to1',
  'Atomically switch all ScreenGroups to true 1:1 physical-aspect high-contrast calibration grids and return exact grid specs.',
  {},
  async () => {
    store.dispatch({ type: 'ENABLE_CALIBRATION_1TO1' });
    const specs = store.getState().groups.map((g) => ({
      group: g.name,
      spec: buildCalibrationSpec(g),
    }));
    return {
      content: [{ type: 'text', text: JSON.stringify(specs, null, 2) }],
    };
  },
);

server.tool(
  'environment_and_heatmap_configure',
  'Update ambient lux, surface reflectance/gain, fog density, ceiling lid visibility, and live 3D Heatmap mode/scale.',
  {
    ambientLux: z.number().optional(),
    reflectance: z.number().optional(),
    screenGain: z.number().optional(),
    fogDensity: z.number().optional(),
    heatmapMode: z.enum(['off', 'lux', 'nit', 'mm-per-px', 'contrast-ratio']).optional(),
    heatmapScale: z.enum(['absolute', 'normalized', 'deviation']).optional(),
    heatmapTargetLux: z.number().optional(),
    heatmapMaxLux: z.number().optional(),
  },
  async (patch) => {
    store.dispatch({ type: 'SET_ENVIRONMENT', patch });
    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, revision: store.getState().revision, patch }, null, 2) }],
    };
  },
);

server.tool(
  'photometrics_audit',
  'Evaluate point-by-point surface photometrics (`lux`, `nit`, `mm-per-px`, or `contrast-ratio`) across the Venue.',
  {
    mode: z.enum(['lux', 'nit', 'mm-per-px', 'contrast-ratio']).default('lux'),
    stepM: z.number().default(3.0),
  },
  async ({ mode, stepM }) => {
    const report = evaluateSurfacePhotometrics(store.getState(), mode, stepM);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ ...report, cells: report.cells.slice(0, 36) }, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'lens_view_13pt',
  'Inspect the 13-point ANSI + Extreme-Corner optical distribution (`Center`, `Avg`, `Uniformity`, `off-face`) from a ProjectorHead perspective. All values are estimated:simulation, not measured on site.',
  { projectorId: z.string() },
  async ({ projectorId }) => {
    const s = store.getState();
    const head = s.projectors.find((p) => p.id === projectorId);
    if (!head) {
      return { content: [{ type: 'text', text: JSON.stringify({ error: 'Projector not found' }) }] };
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            sampleLensView13Pt(head, s.venue, {
              fogDensity: s.fogDensity,
              relativeHumidityPct: s.atmosphere?.relativeHumidityPct,
            }),
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'lighting_upsert_batch',
  'Add or update Stage Fixtures (Lighting: led-par/wash/moving-head, Atmosphere: fog/hazer, Audio: speaker) with optional datasheet specId/DMX mode and automatic soffit/shadow-budget validation.',
  {
    fixtures: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(FIXTURE_KINDS),
        specId: z.string().max(120).optional(),
        dmxModeName: z.string().max(60).optional(),
        x: z.number(),
        y: z.number(),
        z: z.number(),
        targetX: z.number(),
        targetY: z.number(),
        targetZ: z.number(),
        colorHex: z.string().default('#38bdf8'),
        intensity: z.number().default(80),
        beamAngleDeg: z.number().optional(),
      }),
    ),
  },
  async ({ fixtures }) => {
    const built = fixtures.map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      position: { x: f.x, y: f.y, z: f.z },
      target: { x: f.targetX, y: f.targetY, z: f.targetZ },
      colorHex: f.colorHex,
      intensity: f.intensity,
      beamAngleDeg: f.beamAngleDeg,
      ...(f.specId ? { specId: f.specId } : {}),
      ...(f.dmxModeName ? { dmxModeName: f.dmxModeName } : {}),
    }));
    store.dispatch({ type: 'UPSERT_FIXTURES', fixtures: built });
    const qc = store.runQcAudit();
    return {
      content: [{ type: 'text', text: JSON.stringify({ updated: built.length, occludedFixtures: qc.occludedFixtures }, null, 2) }],
    };
  },
);

server.tool(
  'flx_import_export',
  'Import or export a FieldLux v1.1 `.flx.json` file with lossless metadata preservation.',
  {
    action: z.enum(['import', 'export']),
    filePath: z.string(),
  },
  async ({ action, filePath }) => {
    if (action === 'import') {
      const raw = JSON.parse(await Bun.file(filePath).text()) as Record<string, unknown>;
      let converted;
      try {
        converted = importFlxJson(raw, store.getState().venue);
      } catch (err) {
        if (err instanceof ProjectSchemaError) {
          return { content: [{ type: 'text', text: JSON.stringify({ error: err.message, code: err.code, details: err.details }, null, 2) }] };
        }
        throw err;
      }
      store.dispatch({ type: 'REPLACE_PROJECT', project: converted });
      return {
        content: [{ type: 'text', text: JSON.stringify({ imported: converted.projectors.length, name: converted.name }, null, 2) }],
      };
    }
    const flx = store.exportFlxJson();
    await Bun.write(filePath, JSON.stringify(flx, null, 2));
    return {
      content: [{ type: 'text', text: JSON.stringify({ exported: filePath, objectCount: Object.keys(flx.objects as object).length }, null, 2) }],
    };
  },
);

server.tool(
  'show_media_assign',
  'Assign the real looping show videos from Sample Project Test to the three main surfaces (LOOPING KANAN.mp4 -> Dinding Kanan, LOOPING KIRI.mp4 -> Dinding Kiri, Floor.mp4 -> Lantai Interior) and audit playback states.',
  {},
  async () => {
    const state = store.getState();
    const patched = assignShowMedia(state.groups);
    for (const g of patched) {
      store.dispatch({
        type: 'SET_GROUP_MEDIA',
        groupId: g.id,
        mediaMode: g.mediaMode,
        mediaUrl: g.mediaUrl,
        mediaName: g.mediaName,
        mediaKind: g.mediaKind,
        fitMode: g.fitMode,
      });
    }
    const next = store.getState().groups.map((g) => ({
      group: g.name,
      mediaUrl: g.mediaUrl ?? null,
      mediaKind: g.mediaKind ?? 'image',
    }));
    return { content: [{ type: 'text', text: JSON.stringify(next, null, 2) }] };
  },
);

server.tool(
  'qc_audit',
  'Run complete QC audit: checks blocked soffit/truss heads, out-of-spec lenses, off-face corners, wall+floor seams, occluded fixtures, Contrast Ratio, and 1m-grid floor coverage gaps.',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(store.runQcAudit(), null, 2) }],
  }),
);

server.tool(
  'export_tech_rider',
  'Generate a complete Engineering Tech Rider in Markdown or printable HTML format.',
  {
    format: z.enum(['markdown', 'html']).default('markdown'),
  },
  async ({ format }) => ({
    content: [
      {
        type: 'text',
        text: format === 'html' ? store.exportTechRiderHtml() : store.exportTechRiderMarkdown(),
      },
    ],
  }),
);

server.tool(
  'venue_partition_targets',
  'Auto-detect, split, or enable/disable 3D projection target partitions (walls, floor, optional pillars/ceiling) on the active venue and sync via LiveSync.',
  {
    includePillars: z.boolean().optional(),
    includeCeiling: z.boolean().optional(),
    targetOverlapPct: z.number().min(0).max(45).optional(),
    splitPartitionId: z.string().optional(),
    cols: z.number().int().min(1).max(6).optional(),
    rows: z.number().int().min(1).max(4).optional(),
    enablePartitionIds: z.array(z.string()).optional(),
    disablePartitionIds: z.array(z.string()).optional(),
    reextract: z.boolean().default(false),
  },
  async ({
    includePillars,
    includeCeiling,
    targetOverlapPct,
    splitPartitionId,
    cols,
    rows,
    enablePartitionIds,
    disablePartitionIds,
    reextract,
  }) => {
    const s = store.getState();
    let partitions =
      reextract || !s.targetPartitions || s.targetPartitions.length === 0
        ? extractVenueTargetPartitions(s.venue, {
            includePillars,
            includeCeiling,
            targetOverlapPct,
          })
        : s.targetPartitions.map((p) => ({ ...p }));

    if (splitPartitionId && ((cols ?? 1) > 1 || (rows ?? 1) > 1)) {
      partitions = partitions.flatMap((p) =>
        p.id === splitPartitionId ? splitTargetPartition(p, cols ?? 1, rows ?? 1) : [p],
      );
    }

    const enableSet = new Set(enablePartitionIds ?? []);
    const disableSet = new Set(disablePartitionIds ?? []);
    partitions = partitions.map((p) => ({
      ...p,
      targetOverlapPct: targetOverlapPct ?? p.targetOverlapPct,
      enabled: enableSet.has(p.id) ? true : disableSet.has(p.id) ? false : p.enabled,
    }));

    const blockedInSimulate = s.workspaceMode === 'simulate';
    if (!blockedInSimulate) {
      store.dispatch({ type: 'SET_TARGET_PARTITIONS', partitions });
    }
    const postPartitions = store.getState().targetPartitions ?? [];
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              venueName: s.venue.name,
              applied: !blockedInSimulate,
              blockedByWorkspaceMode: blockedInSimulate ? 'simulate' : undefined,
              partitionCount: postPartitions.length,
              enabledCount: postPartitions.filter((p) => p.enabled).length,
              partitions: postPartitions,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'venue_surface_material_set',
  'Assign realistic physical reflectance & screen gain (preset or user-measured) to a venue layer & matching projection target partitions.',
  {
    layerId: z.string(),
    presetId: z
      .enum([
        'matte-white-screen',
        'white-gypsum-wall',
        'concrete-grey',
        'dark-charcoal',
        'wet-pool-surface',
        'matte-wood',
        'custom',
      ])
      .optional(),
    reflectance: z.number().min(0.05).max(0.98).optional(),
    screenGain: z.number().min(0.4).max(3.0).optional(),
    provenance: z.enum(['estimated:preset', 'measured:user']).default('estimated:preset'),
    reset: z.boolean().default(false),
  },
  async ({ layerId, presetId, reflectance, screenGain, provenance, reset }) => {
    if (reset) {
      store.dispatch({ type: 'SET_LAYER_MATERIAL', layerId, material: undefined });
    } else {
      const pid = presetId ?? 'white-gypsum-wall';
      const preset = pid !== 'custom' ? SURFACE_MATERIAL_PRESETS[pid] : undefined;
      store.dispatch({
        type: 'SET_LAYER_MATERIAL',
        layerId,
        material: {
          presetId: pid,
          label: preset?.label ?? 'Custom Surface Material',
          reflectance: reflectance ?? preset?.reflectance ?? 0.65,
          screenGain: screenGain ?? preset?.screenGain ?? 1.0,
          provenance,
        },
      });
    }
    const next = store.getState();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              layer: next.venue.layers.find((l) => l.id === layerId) ?? null,
              matchingPartitions: (next.targetPartitions ?? []).filter((p) => p.layerId === layerId),
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'environment_atmosphere_configure',
  'Configure realistic humidity (% RH), fog density, lighting scenario (dark-room to bright-daylight), and viewing distance for atmospheric extinction & contrast simulation.',
  {
    atmospherePreset: z
      .enum(['dry-indoor', 'humid-waterpark', 'stage-haze', 'heavy-fog', 'outdoor-mist', 'custom'])
      .optional(),
    relativeHumidityPct: z.number().min(0).max(100).optional(),
    fogDensity: z.number().min(0).max(1).optional(),
    lightingScenario: z
      .enum([
        'dark-room',
        'indoor-dim',
        'indoor-bright',
        'outdoor-night',
        'dusk-twilight',
        'overcast-daylight',
        'bright-daylight',
        'custom',
      ])
      .optional(),
    ambientLux: z.number().min(0).optional(),
    ambientLuxProvenance: z.enum(['estimated:preset', 'measured:user']).optional(),
    viewingDistanceM: z.number().min(0.5).max(100).optional(),
  },
  async ({
    atmospherePreset,
    relativeHumidityPct,
    fogDensity,
    lightingScenario,
    ambientLux,
    ambientLuxProvenance,
    viewingDistanceM,
  }) => {
    const s = store.getState();
    const curAtmos = resolveDefaultAtmosphereSettings(s.ambientLux, s.fogDensity ?? 0, s.atmosphere);
    const atmMeta =
      atmospherePreset && atmospherePreset !== 'custom'
        ? ATMOSPHERE_PRESETS[atmospherePreset]
        : undefined;
    const lightMeta =
      lightingScenario && lightingScenario !== 'custom'
        ? LIGHTING_SCENARIO_PRESETS[lightingScenario]
        : undefined;

    const nextLux = ambientLux ?? lightMeta?.ambientLux ?? s.ambientLux;
    const nextFog = fogDensity ?? atmMeta?.fogDensity ?? s.fogDensity ?? 0;
    const nextRh = relativeHumidityPct ?? atmMeta?.relativeHumidityPct ?? curAtmos.relativeHumidityPct;
    const nextAtmos = {
      ...curAtmos,
      preset: atmospherePreset ?? curAtmos.preset,
      relativeHumidityPct: nextRh,
      fogDensity: nextFog,
      ambientScenario: lightingScenario ?? curAtmos.ambientScenario,
      ambientLuxProvenance:
        ambientLuxProvenance ?? (ambientLux !== undefined ? 'measured:user' : 'estimated:preset'),
      viewingDistanceM: viewingDistanceM ?? curAtmos.viewingDistanceM,
    };

    store.dispatch({
      type: 'SET_ENVIRONMENT',
      patch: {
        ambientLux: nextLux,
        fogDensity: nextFog,
        atmosphere: nextAtmos,
      },
    });
    const next = store.getState();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ambientLux: next.ambientLux,
              fogDensity: next.fogDensity,
              atmosphere: next.atmosphere,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'projector_feasibility_plan',
  'Calculate exact projector counts across all partitioned 3D target surfaces, model comparisons, AVIXA contrast feasibility (ambient light + humidity + surface reflectance), and optionally apply placed projectors to the 3D scene.',
  {
    specId: z.string().default('epson-eb-l630su'),
    compareSpecIds: z.array(z.string()).optional(),
    stackCount: z.number().int().min(1).max(4).default(1),
    brightnessFactorPct: z.number().min(10).max(100).default(100),
    targetOverlapPct: z.number().min(0).max(45).optional(),
    applyToScene: z.boolean().default(false),
    createGroupsPerPartition: z.boolean().default(false),
  },
  async ({
    specId,
    compareSpecIds,
    stackCount,
    brightnessFactorPct,
    targetOverlapPct,
    applyToScene,
    createGroupsPerPartition,
  }) => {
    const s = store.getState();
    const plan = planVenueProjectorsAndFeasibility(s, {
      specId,
      compareSpecIds,
      stackCount,
      brightnessFactorPct,
      targetOverlapPct,
    });
    const blockedInSimulate = s.workspaceMode === 'simulate';
    let appliedHeads = 0;
    let appliedGroups = 0;
    let appliedToScene = false;
    if (applyToScene && !blockedInSimulate) {
      const mat = materializePartitionPlanToHeads(s.venue, plan, { createGroupsPerPartition });
      store.dispatch({
        type: 'APPLY_PARTITION_PLAN',
        heads: mat.heads,
        groups: mat.groups,
        replaceExistingPlanHeads: true,
      });
      appliedHeads = mat.heads.length;
      appliedGroups = mat.groups.length;
      appliedToScene = true;
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ...plan,
              appliedToScene,
              blockedByWorkspaceMode: applyToScene && blockedInSimulate ? 'simulate' : undefined,
              appliedHeads,
              appliedGroups,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'magic_splash_optimize_areas',
  'Venue-adaptive multi-zone projector optimizer (up to 64 units) supporting any active 3D/2D venue, per-zone catalog projector models (e.g. viewsonic-lsc600wu-st, viewsonic-lsc601wu, epson-eb-l630su), optional ScreenGroup creation, and backward-compatible Magic Splash Areas A–D.',
  {
    packageId: z.enum(['balanced-4k-c', 'recommended-26u', 'max-density-30u']).default('recommended-26u'),
    maxUnits: z.number().int().min(4).max(MAX_ADAPTIVE_PLANNER_UNITS).default(30),
    preferAreaCClass: z.enum(['auto', '4k', '6k']).default('auto'),
    specId: z.string().optional(),
    wallSpecId: z.string().optional(),
    floorSpecId: z.string().optional(),
    areaSpecIds: z
      .record(z.enum(['AREA-A', 'AREA-B', 'AREA-C', 'AREA-D']), z.string())
      .optional(),
    createGroups: z.boolean().default(false),
    ambientLux: z.number().min(0).max(200).optional(),
    fogDensity: z.number().min(0).max(1).optional(),
    relativeHumidityPct: z.number().min(10).max(100).optional(),
    applyToScene: z.boolean().default(false),
  },
  async ({
    packageId,
    maxUnits,
    preferAreaCClass,
    specId,
    wallSpecId,
    floorSpecId,
    areaSpecIds,
    createGroups,
    ambientLux,
    fogDensity,
    relativeHumidityPct,
    applyToScene,
  }) => {
    const s = store.getState();
    const result = optimizeMagicSplash30UnitPlan(s.venue, {
      maxUnits,
      preferAreaCClass,
      specId,
      wallSpecId,
      floorSpecId,
      areaSpecIds,
      createGroups,
      partitions: s.targetPartitions && s.targetPartitions.length > 0 ? s.targetPartitions : undefined,
      ambientLux,
      fogDensity,
      relativeHumidityPct,
    });
    const chosen =
      result.packages.find((p) => p.id === packageId) ?? result.selectedPackage;
    const blockedInSimulate = s.workspaceMode === 'simulate';
    let appliedToScene = false;
    if (applyToScene && !blockedInSimulate) {
      store.dispatch({ type: 'SET_TARGET_PARTITIONS', partitions: result.partitions });
      store.dispatch({
        type: 'APPLY_PARTITION_PLAN',
        heads: chosen.heads,
        groups: chosen.groups,
        replaceExistingPlanHeads: true,
      });
      appliedToScene = true;
    }
    const validHeadsCount = chosen.headChecks.filter((c) => c.validAgainstSpec).length;
    const insideBoundsCount = chosen.headChecks.filter((c) => c.insideVenueBounds).length;
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              venueName: result.venueName,
              adaptiveMode: result.adaptiveMode,
              chosenPackageId: chosen.id,
              maxUnitsBudget: result.maxUnitsBudget,
              totalProjectors: chosen.totalProjectors,
              groupsCreated: chosen.groups.length,
              validHeadsCount,
              insideBoundsCount,
              totalCapexIdr: chosen.totalCapexIdr,
              totalPowerWatts: chosen.totalPowerWatts,
              estimatedWeightKg: chosen.estimatedWeightKg,
              uniqueSourceCount: chosen.uniqueSourceCount,
              areaBreakdowns: chosen.areaBreakdowns,
              areaCTradeoff: result.areaCTradeoff,
              areaBTradeoff: result.areaBTradeoff,
              scenarioMatrix: chosen.scenarioMatrix,
              appliedToScene,
              blockedByWorkspaceMode: applyToScene && blockedInSimulate ? 'simulate' : undefined,
              provenance: result.provenance,
              disclaimer: result.disclaimer,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'venue_smart_analyze',
  'Smart venue-agnostic diagnostic analyzer for ANY 3D/2D project: returns real detected wall/floor partitions (dimensions, normals, available throw), pillar/soffit/truss counts & clearances, scale/orientation sanity warnings, and recommended projector model & placement strategies.',
  {
    includePillars: z.boolean().default(false),
    includeCeiling: z.boolean().default(false),
    ambientLux: z.number().min(0).max(500).optional(),
    targetOverlapPct: z.number().min(0).max(45).default(18),
  },
  async ({ includePillars, includeCeiling, ambientLux, targetOverlapPct }) => {
    const s = store.getState();
    const venue = s.venue;
    const b = venue.bounds;
    const size = boundsSize(b);
    const center = {
      x: Math.round(((b.min.x + b.max.x) / 2) * 100) / 100,
      y: Math.round(((b.min.y + b.max.y) / 2) * 100) / 100,
      z: Math.round(((b.min.z + b.max.z) / 2) * 100) / 100,
    };
    const maxDim = Math.max(size.x, size.y, size.z);
    const horizMax = Math.max(size.x, size.z);

    const partitions =
      s.targetPartitions && s.targetPartitions.length > 0 && !includePillars && !includeCeiling
        ? s.targetPartitions
        : extractVenueTargetPartitions(venue, {
            includePillars,
            includeCeiling,
            targetOverlapPct,
          });

    const floorZones = resolveVenueFloorZones(venue);
    const floorY = floorZones[0]?.floorY ?? b.min.y;

    const wallPartitions = partitions.filter(
      (p) =>
        p.orientation === 'wall-left' ||
        p.orientation === 'wall-right' ||
        p.orientation === 'wall-front' ||
        p.orientation === 'wall-back' ||
        p.orientation === 'custom',
    );
    const floorPartitions = partitions.filter((p) => p.orientation === 'floor');
    const pillarPartitions = partitions.filter((p) => p.orientation === 'pillar');
    const ceilingPartitions = partitions.filter((p) => p.orientation === 'ceiling');

    const activeLayers = venue.layers.filter((l) => !l.deleted);
    const pillarLayers = activeLayers.filter(
      (l) => l.role === 'occluder' || /kol\d*|kolom|pillar|tiang|column/i.test(l.name),
    );
    const layersByRole = {
      receiver: activeLayers.filter((l) => l.role === 'receiver').length,
      truss: activeLayers.filter((l) => l.role === 'truss').length,
      occluder: activeLayers.filter((l) => l.role === 'occluder').length,
      excluded: activeLayers.filter((l) => l.role === 'excluded').length,
      deleted: venue.layers.filter((l) => l.deleted).length,
    };

    const trussClearances = venue.trusses.map((t) => ({
      id: t.id,
      name: t.name,
      axis: t.axis,
      yBottom: t.yBottom,
      yRig: t.yRig,
      clearanceAboveFloorM: Math.round((t.yRig - floorY) * 100) / 100,
    }));
    const soffitClearances = venue.soffits.map((sf) => ({
      id: sf.id,
      name: sf.name,
      undersideY: sf.undersideY,
      clearanceAboveFloorM: Math.round((sf.undersideY - floorY) * 100) / 100,
    }));

    const sanityWarnings: Array<{ code: string; severity: 'warn' | 'info'; message: string }> = [];
    if (maxDim > 300) {
      sanityWarnings.push({
        code: 'SCALE_TOO_LARGE',
        severity: 'warn',
        message: `Venue max dimension is ${Math.round(maxDim)} m (>300 m). Verify cm/mm import scale factor (currently ${venue.scaleFactor}).`,
      });
    } else if (maxDim < 1.5) {
      sanityWarnings.push({
        code: 'SCALE_TOO_SMALL',
        severity: 'warn',
        message: `Venue max dimension is ${maxDim.toFixed(2)} m (<1.5 m). Model may be scaled down or in wrong units.`,
      });
    }
    if (size.y > Math.max(2, horizMax * 2.2)) {
      sanityWarnings.push({
        code: 'POSSIBLE_Z_UP_ORIENTATION',
        severity: 'warn',
        message: `Venue height (${size.y.toFixed(2)} m) greatly exceeds horizontal footprint (${size.x.toFixed(2)}×${size.z.toFixed(2)} m). Model may be Z-up instead of Y-up.`,
      });
    }
    if (Math.hypot(center.x, center.z) > 500) {
      sanityWarnings.push({
        code: 'FAR_FROM_ORIGIN',
        severity: 'info',
        message: `Venue center (${center.x}, ${center.z}) is >500 m from world origin. Coordinates are handled in 1:1 meters, though recentering improves precision.`,
      });
    }
    if (venue.trusses.length === 0) {
      sanityWarnings.push({
        code: 'NO_TRUSSES_DETECTED',
        severity: 'info',
        message: 'No overhead rigging trusses detected; mount heights will derive from ceiling/venue bounds.',
      });
    }
    if (floorPartitions.length === 0) {
      sanityWarnings.push({
        code: 'NO_FLOOR_PARTITION',
        severity: 'info',
        message: 'No horizontal floor partition detected (open-bottom mesh or walls-only venue).',
      });
    }

    const effAmbientLux = ambientLux ?? s.ambientLux ?? 4;
    const atmosphere = resolveDefaultAtmosphereSettings(
      effAmbientLux,
      s.fogDensity ?? 0,
      s.atmosphere,
    );

    const candidateSpecIds = [
      'viewsonic-lsd400hd-st',
      'viewsonic-lsc600wu-st',
      'viewsonic-lsc601wu',
      'epson-eb-l630su',
      'epson-eb-pu1007b-elplu03s',
      'epson-eb-pu2010b-elplu04',
    ].filter((id) => resolveProjectorSpec(id).resolved);

    const rankModelsForPartitions = (targetParts: typeof partitions) => {
      if (targetParts.length === 0) return null;
      const scored = candidateSpecIds.map((specId) => {
        const spec = getProjectorSpec(specId);
        const evals = targetParts.map((p) =>
          evaluatePartitionProjectorPlan(p, spec, atmosphere, effAmbientLux, {
            targetOverlapPct,
          }),
        );
        const totalUnits = evals.reduce((sum, r) => sum + r.projectorCount, 0);
        const feasibleCount = evals.filter(
          (r) => r.opticalStatus === 'feasible-under-known-inputs',
        ).length;
        const outsideCount = evals.filter(
          (r) => r.opticalStatus === 'outside-optical-limits',
        ).length;
        const worstCr = Math.round(Math.min(...evals.map((r) => r.contrastRatio)) * 10) / 10;
        const avgLux =
          Math.round((evals.reduce((sum, r) => sum + r.projectedLux, 0) / evals.length) * 10) / 10;
        const score = feasibleCount * 100 - outsideCount * 150 + Math.min(40, worstCr) - totalUnits * 1.5;
        return {
          specId: spec.id,
          model: `${spec.brand} ${spec.model}`,
          lumens: spec.lumens,
          throwRatioRange: `${spec.throwRatioMin}–${spec.throwRatioMax}:1`,
          estimatedUnits: totalUnits,
          worstContrastRatio: worstCr,
          avgProjectedLux: avgLux,
          opticalFeasiblePartitions: `${feasibleCount}/${evals.length}`,
          score,
        };
      });
      scored.sort((a, b) => b.score - a.score);
      const best = scored[0]!;
      return {
        specId: best.specId,
        model: best.model,
        lumens: best.lumens,
        throwRatioRange: best.throwRatioRange,
        estimatedUnits: best.estimatedUnits,
        worstContrastRatio: best.worstContrastRatio,
        avgProjectedLux: best.avgProjectedLux,
        opticalFeasiblePartitions: best.opticalFeasiblePartitions,
      };
    };

    const sortByAreaDesc = <T extends { areaM2: number }>(arr: T[]) =>
      [...arr].sort((a, b) => b.areaM2 - a.areaM2);

    const sortedWalls = sortByAreaDesc(wallPartitions);
    const sortedFloors = sortByAreaDesc(floorPartitions);
    const sortedPillars = sortByAreaDesc(pillarPartitions);
    const sortedCeilings = sortByAreaDesc(ceilingPartitions);

    const majorWalls = sortedWalls.filter((p) => p.areaM2 >= 8 && p.heightM >= 2.0);
    const primaryWalls = (majorWalls.length > 0 ? majorWalls : sortedWalls).slice(0, 30);
    const majorFloors = sortedFloors.filter((p) => p.areaM2 >= 10);
    const primaryFloors = (majorFloors.length > 0 ? majorFloors : sortedFloors).slice(0, 20);

    const wallBestModel = rankModelsForPartitions(primaryWalls);
    const floorBestModel = rankModelsForPartitions(primaryFloors);

    const placementStrategies: string[] = [];
    if (primaryWalls.length > 0) {
      const avgWallThrow =
        primaryWalls.reduce((sum, p) => sum + p.availableThrowM, 0) / primaryWalls.length;
      if (avgWallThrow >= 5.0) {
        placementStrategies.push(
          `Wide wall throw (~${avgWallThrow.toFixed(1)} m across ${primaryWalls.length} primary walls): cross-room standard zoom (e.g. viewsonic-lsc601wu or epson-eb-l630su) with Pitch=0° and optical V-Shift minimizes keystone and unit count.`,
        );
      } else {
        placementStrategies.push(
          `Tight wall throw (~${avgWallThrow.toFixed(1)} m across ${primaryWalls.length} primary walls): short-throw optics (0.44–0.80:1, e.g. epson-eb-l630su or viewsonic-lsd400hd-st) keep beams clear of opposite walls.`,
        );
      }
    }
    if (primaryFloors.length > 0) {
      const avgFloorThrow =
        primaryFloors.reduce((sum, p) => sum + p.availableThrowM, 0) / primaryFloors.length;
      placementStrategies.push(
        `Floor mapping (~${avgFloorThrow.toFixed(1)} m ceiling clearance across ${primaryFloors.length} primary floors): mount overhead in gimbal-lock-free nadir mode (Pitch=-90°) with 15–20% soft-edge overlap.`,
      );
    }
    if (pillarLayers.length > 0) {
      placementStrategies.push(
        `Detected ${pillarLayers.length} pillar/occluder layer(s): check line-of-sight occlusion and apply polygon masks or enable pillar-wrap targeting.`,
      );
    }
    if (soffitClearances.length > 0) {
      const minSoffit = Math.min(...soffitClearances.map((sf) => sf.clearanceAboveFloorM));
      placementStrategies.push(
        `Detected ${soffitClearances.length} soffit obstacle(s) (min clearance ${minSoffit.toFixed(2)} m): hang projectors below soffit underside or offset axial throw.`,
      );
    }

    // Spatial room / area clustering from connected walkableFloorZones (3D spatial awareness)
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const zoneVisited = new Uint8Array(floorZones.length);
    const spatialAreas: Array<{
      areaId: string;
      boundsXZ: { minX: number; maxX: number; minZ: number; maxZ: number };
      sizeM: { widthX: number; depthZ: number };
      floorY: number;
      floorAreaM2: number;
      zoneCount: number;
      nearbyWallIds: string[];
    }> = [];
    for (let i = 0; i < floorZones.length; i++) {
      if (zoneVisited[i]) continue;
      zoneVisited[i] = 1;
      const q = [i];
      const members = [floorZones[i]!];
      while (q.length > 0) {
        const cur = floorZones[q.shift()!]!;
        for (let j = 0; j < floorZones.length; j++) {
          if (zoneVisited[j]) continue;
          const nb = floorZones[j]!;
          const gapX = Math.max(0, Math.max(cur.minX - nb.maxX, nb.minX - cur.maxX));
          const gapZ = Math.max(0, Math.max(cur.minZ - nb.maxZ, nb.minZ - cur.maxZ));
          if (gapX <= 1.5 && gapZ <= 1.5) {
            zoneVisited[j] = 1;
            q.push(j);
            members.push(nb);
          }
        }
      }
      const minX = Math.min(...members.map((m) => m.minX));
      const maxX = Math.max(...members.map((m) => m.maxX));
      const minZ = Math.min(...members.map((m) => m.minZ));
      const maxZ = Math.max(...members.map((m) => m.maxZ));
      const areaM2 = members.reduce((sum, m) => sum + Math.max(0, m.maxX - m.minX) * Math.max(0, m.maxZ - m.minZ), 0);
      const avgY = members.reduce((sum, m) => sum + (m.floorY ?? floorY), 0) / members.length;
      const nearbyWallIds = primaryWalls
        .filter(
          (w) =>
            w.bounds.max.x >= minX - 2.0 &&
            w.bounds.min.x <= maxX + 2.0 &&
            w.bounds.max.z >= minZ - 2.0 &&
            w.bounds.min.z <= maxZ + 2.0,
        )
        .slice(0, 10)
        .map((w) => w.id);
      spatialAreas.push({
        areaId: `spatial-area-${spatialAreas.length + 1}`,
        boundsXZ: { minX: r2(minX), maxX: r2(maxX), minZ: r2(minZ), maxZ: r2(maxZ) },
        sizeM: { widthX: r2(maxX - minX), depthZ: r2(maxZ - minZ) },
        floorY: r2(avgY),
        floorAreaM2: r2(areaM2),
        zoneCount: members.length,
        nearbyWallIds,
      });
    }
    spatialAreas.sort((a, b) => b.floorAreaM2 - a.floorAreaM2);

    const summarizePartition = (p: (typeof partitions)[number]) => ({
      id: p.id,
      name: p.name,
      layerId: p.layerId,
      orientation: p.orientation,
      shape: p.shape ?? 'planar',
      normal: p.normal,
      center: {
        x: r2((p.bounds.min.x + p.bounds.max.x) / 2),
        y: r2((p.bounds.min.y + p.bounds.max.y) / 2),
        z: r2((p.bounds.min.z + p.bounds.max.z) / 2),
      },
      bounds: {
        min: { x: r2(p.bounds.min.x), y: r2(p.bounds.min.y), z: r2(p.bounds.min.z) },
        max: { x: r2(p.bounds.max.x), y: r2(p.bounds.max.y), z: r2(p.bounds.max.z) },
      },
      widthM: p.widthM,
      heightM: p.heightM,
      areaM2: p.areaM2,
      availableThrowM: p.availableThrowM,
      mountY: p.mountY,
      enabled: p.enabled,
      materialPresetId: p.materialPresetId,
      reflectance: p.reflectance,
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              venue: {
                id: venue.id,
                name: venue.name,
                fileName: venue.fileName,
                sourceKind: venue.sourceKind ?? 'procedural',
                sourceUnit: venue.sourceUnit,
                scaleFactor: venue.scaleFactor,
                scaleVerified: Boolean(venue.scaleVerified),
                bounds: venue.bounds,
                dimensionsM: {
                  widthX: Math.round(size.x * 100) / 100,
                  heightY: Math.round(size.y * 100) / 100,
                  depthZ: Math.round(size.z * 100) / 100,
                },
                center,
                floorAreaEstimateM2:
                  Math.round(
                    (primaryFloors.reduce((sum, p) => sum + p.areaM2, 0) || size.x * size.z) * 100,
                  ) / 100,
              },
              sanityWarnings,
              spatialAreas: spatialAreas.slice(0, 12),
              structure: {
                layersByRole,
                pillarCount: pillarLayers.length,
                pillars: pillarLayers.map((l) => {
                  const ps = boundsSize(l.bounds);
                  return {
                    id: l.id,
                    name: l.name,
                    role: l.role,
                    widthM: Math.round(ps.x * 100) / 100,
                    heightM: Math.round(ps.y * 100) / 100,
                    depthM: Math.round(ps.z * 100) / 100,
                  };
                }),
                trussCount: venue.trusses.length,
                trusses: trussClearances,
                soffitCount: venue.soffits.length,
                soffits: soffitClearances,
                walkableFloorZoneCount: floorZones.length,
                walkableFloorZones: floorZones.slice(0, 20),
              },
              partitions: {
                total: partitions.length,
                enabled: partitions.filter((p) => p.enabled).length,
                totalWallCount: wallPartitions.length,
                primaryWallCount: primaryWalls.length,
                minorWallFragmentCount: Math.max(0, wallPartitions.length - primaryWalls.length),
                totalFloorCount: floorPartitions.length,
                primaryFloorCount: primaryFloors.length,
                walls: primaryWalls.map(summarizePartition),
                floors: primaryFloors.map(summarizePartition),
                pillars: sortedPillars.slice(0, 20).map(summarizePartition),
                ceilings: sortedCeilings.slice(0, 10).map(summarizePartition),
              },
              recommendations: {
                wallBestModel,
                floorBestModel,
                placementStrategies,
                nextSteps: [
                  'Run magic_splash_optimize_areas (with maxUnits up to 64, optional specId / wallSpecId / floorSpecId, createGroups, applyToScene: true) for venue-adaptive multi-zone placement.',
                  'Or run projector_feasibility_plan for single-model side-by-side comparison across all enabled partitions.',
                ],
              },
              provenance: 'estimated:simulation',
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'venue_delete_layer',
  'Soft-delete or restore a 3D Venue layer by layerId (respects Undo/Redo; blocked in Simulate mode).',
  {
    layerId: z.string(),
    restore: z.boolean().default(false),
  },
  async ({ layerId, restore }) => {
    const s = store.getState();
    if (s.workspaceMode === 'simulate') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { ok: false, blockedByWorkspaceMode: 'simulate', layerId },
              null,
              2,
            ),
          },
        ],
      };
    }
    store.dispatch(
      restore
        ? { type: 'RESTORE_VENUE_LAYER', layerId }
        : { type: 'DELETE_VENUE_LAYER', layerId },
    );
    const next = store.getState();
    const layer = next.venue.layers.find((l) => l.id === layerId);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: Boolean(layer),
              layerId,
              deleted: Boolean(layer?.deleted),
              activeLayerCount: next.venue.layers.filter((l) => !l.deleted).length,
              deletedLayerCount: next.venue.layers.filter((l) => l.deleted).length,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'search_equipment_catalog',
  'Search VeldLux equipment catalog (projectors, sensors, infrastructure, audio) with Brand Mode facets, normalized SKU/model matching, and attribute filters.',
  {
    query: z.string().max(160).optional(),
    brands: z.array(z.string().max(80)).max(32).optional(),
    categories: z
      .array(
        z.enum([
          'projector',
          'sensor',
          'media-server',
          'display-controller',
          'av-over-ip',
          'switch',
          'audio',
          'cable',
          'power',
          'control-device',
          'lighting',
          'led-wall',
          'atmosphere',
          'rigging',
          'projection-screen',
        ]),
      )
      .max(15)
      .optional(),
    minLumens: z.number().finite().min(0).max(500_000).optional(),
    maxThrowRatio: z.number().finite().min(0.05).max(20).optional(),
    hasLan: z.boolean().optional(),
    pjlink: z.boolean().optional(),
    hasOpticalShift: z.boolean().optional(),
    verifiedOnly: z.boolean().optional(),
    sort: z.enum(['brand', 'lumens', 'throw', 'price', 'recent']).optional(),
  },
  async ({ query, brands, categories, minLumens, maxThrowRatio, hasLan, pjlink, hasOpticalShift, verifiedOnly, sort }) => {
    const res = searchCatalog(
      query ?? '',
      {
        brands,
        categories,
        lumens: minLumens !== undefined ? [minLumens, undefined] : undefined,
        throwRatio: maxThrowRatio !== undefined ? [undefined, maxThrowRatio] : undefined,
        hasLan,
        pjlink,
        hasOpticalShift,
        verifiedOnly,
      },
      sort ?? 'brand',
    );
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              totalCount: res.totalCount,
              facets: res.facets,
              items: res.items.map((it) => ({
                id: it.id,
                category: it.category,
                brand: it.brand,
                model: it.model,
                subtitle: it.subtitle,
                skus: it.skus,
                lumens: it.lumens,
                throwRatioMin: it.throwRatioMin,
                throwRatioMax: it.throwRatioMax,
                resolution: it.resolutionLabel,
                powerWatts: it.powerWatts,
                hasLan: it.hasLan,
                hasPjlink: it.hasPjlink,
                hasOpticalShift: it.hasOpticalShift,
                provenance: it.provenance,
                priceSummary: it.priceSummary.label,
              })),
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'get_equipment_spec',
  'Get complete manufacturer-sourced specs, ports, control capabilities, source URLs, and IDR price quotes for an equipment catalog ID.',
  {
    specId: z.string().min(1).max(120),
  },
  async ({ specId }) => {
    const item = getEquipmentSpecById(specId);
    if (!item) {
      const projFallback = resolveProjectorSpec(specId);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                found: false,
                resolved: false,
                requestedSpecId: specId,
                warning: projFallback.warning,
              },
              null,
              2,
            ),
          },
        ],
      };
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ found: true, resolved: true, item }, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'get_signal_chain',
  'Return the current AV signal chain topology (nodes, video/control/sync links, power circuits) or synthesize a preview for the active rig, plus per-LED-wall system plans (cabinet layout, processor data ports, power chains per MCB, rigging weight, source→processor cable, issues).',
  {},
  async () => {
    const project = store.getState();
    const rig = project.avRig ?? synthesizeAvRigForProject(project, 'mediaserver-gpu');
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              persisted: Boolean(project.avRig),
              avRig: rig,
              audit: auditSignalChain(project, rig),
              ledWalls: planProjectLedWalls(project).map(({ layout, ...plan }) => ({
                ...plan,
                layout: layout ? { ...layout, cabinets: undefined } : null,
              })),
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'set_infrastructure_method',
  'Switch the active project AV infrastructure topology (direct-hdmi, mediaserver-gpu, multi-pc-cluster, avoip-sdvoe, distributed-player, lan-streaming) and parallel power control.',
  {
    method: z.enum([
      'direct-hdmi',
      'mediaserver-gpu',
      'multi-pc-cluster',
      'avoip-sdvoe',
      'distributed-player',
      'lan-streaming',
    ]),
    powerControl: z
      .enum(['pjlink', 'rs232', 'vendor-software', 'companion', 'manual'])
      .optional(),
    standbyCommunicationOn: z.boolean().optional(),
    force: z.boolean().optional(),
  },
  async ({ method, powerControl, standbyCommunicationOn, force }) => {
    store.dispatch({
      type: 'SET_INFRASTRUCTURE_METHOD',
      method,
      powerControl,
      standbyCommunicationOn,
      force,
    });
    const next = store.getState();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              revision: next.revision,
              avRig: next.avRig,
              audit: auditSignalChain(next),
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'audit_signal_chain',
  'Audit the active AV signal chain for passive copper cable limit violations, GPU/switch port capacity, 10GbE bandwidth, 220V/16A MCB circuit count, mixed 3LCD/DLP blend groups, and PJLink/LAN gaps.',
  {
    method: z
      .enum([
        'direct-hdmi',
        'mediaserver-gpu',
        'multi-pc-cluster',
        'avoip-sdvoe',
        'distributed-player',
        'lan-streaming',
      ])
      .optional(),
  },
  async ({ method }) => {
    const project = store.getState();
    const rig = method ? synthesizeAvRigForProject(project, method) : project.avRig;
    const report = auditSignalChain(project, rig);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(report, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'simulate_acoustics',
  'Simulate direct-field SPL coverage across the venue audience zone (with off-axis HxV rolloff and incoherent multi-speaker summation) plus explicit physical limitations.',
  {
    earHeightM: z.number().finite().min(0.1).max(20).optional(),
    stepM: z.number().finite().min(0.25).max(20).optional(),
    targetSplDb: z.number().finite().min(30).max(140).optional(),
  },
  async ({ earHeightM, stepM, targetSplDb }) => {
    const report = sampleAcousticSplGrid(store.getState(), { earHeightM, stepM, targetSplDb });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(report, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'audit_audio_chain',
  'Audit loudspeakers and external amplifier headroom, low-Z parallel impedance, 70V/100V transformer tap sum, time-alignment delays (343 m/s), and A/V lip-sync budget.',
  {
    amplifierSpecId: z.string().max(120).optional(),
    speakersPerAmpChannel: z.number().int().min(1).max(64).optional(),
    tapWattsPerSpeaker: z.number().finite().positive().max(2000).optional(),
    videoChainLatencyMs: z.number().finite().min(0).max(5000).optional(),
  },
  async ({ amplifierSpecId, speakersPerAmpChannel, tapWattsPerSpeaker, videoChainLatencyMs }) => {
    const report = auditAudioChain(store.getState(), {
      amplifierSpecId,
      speakersPerAmpChannel,
      tapWattsPerSpeaker,
      videoChainLatencyMs,
    });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(report, null, 2),
          },
        ],
      };
    },
  );

  server.tool(
    'audit_sensor_coverage',
    'Audit 3D depth/LiDAR sensors for FOV frustum coverage, BVH line-of-sight occlusion, spatial point density (mm/px), IR ToF interference, hardware sync, and USB cable length limits.',
    {
      earHeightM: z.number().finite().min(0.1).max(20).optional(),
      surfaceTarget: z.enum(['floor', 'wall', 'both']).optional(),
    },
    async ({ earHeightM, surfaceTarget }) => {
      const report = auditSensorCoverage(store.getState(), { earHeightM, surfaceTarget });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(report, null, 2),
          },
        ],
      };
    },
  );

  const vec3 = z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() });
  const endpoint = z.object({ itemId: z.string().min(1).max(120), port: z.string().min(1).max(40) });

  server.tool(
    'manage_production_cabling',
    'ADR-0006 real DMX and power cabling: upsert/delete Control & Power devices (lighting-console, dmx-node, dmx-splitter, dimmer-pack, power-distro), connect/disconnect DMX or power cables between ports, auto-patch DMX addresses, and auto-chain DMX (nearest daisy chain + terminator) or power (distro circuits, datasheet link limits). Undoable.',
    {
      action: z.enum(['upsert_devices', 'delete_devices', 'connect', 'disconnect', 'auto_patch', 'auto_chain_dmx', 'auto_chain_power']),
      devices: z
        .array(
          z.object({
            id: z.string().min(1).max(120),
            name: z.string().min(1).max(120),
            kind: z.enum(CONTROL_POWER_KINDS),
            specId: z.string().max(120).optional(),
            position: vec3,
            portUniverses: z.record(z.string(), z.number().int().min(1).max(63999)).optional(),
            dmxUniverse: z.number().int().min(1).optional(),
            dmxAddress: z.number().int().min(1).max(512).optional(),
            dmxTerminated: z.boolean().optional(),
          }),
        )
        .max(200)
        .optional(),
      cables: z
        .array(
          z.object({
            id: z.string().min(1).max(120),
            kind: z.enum(['dmx', 'power']),
            from: endpoint,
            to: endpoint,
            lengthM: z.number().finite().positive().max(2000).optional(),
            specId: z.string().max(120).optional(),
          }),
        )
        .max(500)
        .optional(),
      ids: z.array(z.string().max(120)).max(500).optional(),
      startUniverse: z.number().int().min(1).max(63999).optional(),
      sourceId: z.string().max(120).optional(),
      port: z.string().max(40).optional(),
      itemIds: z.array(z.string().max(120)).max(500).optional(),
    },
    async ({ action, devices, cables, ids, startUniverse, sourceId, port, itemIds }) => {
      const before = store.getState();
      let preview: unknown;
      switch (action) {
        case 'upsert_devices':
          store.dispatch({ type: 'UPSERT_CONTROL_DEVICES', devices: devices ?? [] });
          break;
        case 'delete_devices':
          store.dispatch({ type: 'DELETE_CONTROL_DEVICES', ids: ids ?? [] });
          break;
        case 'connect':
          store.dispatch({ type: 'CONNECT_CABLES', cables: cables ?? [] });
          break;
        case 'disconnect':
          store.dispatch({ type: 'DISCONNECT_CABLES', ids: ids ?? [] });
          break;
        case 'auto_patch':
          preview = autoPatchDmx(before.fixtures, { startUniverse, fixtureIds: itemIds, project: before });
          store.dispatch({ type: 'AUTO_PATCH_DMX', startUniverse, fixtureIds: itemIds });
          break;
        case 'auto_chain_dmx':
          if (!sourceId || !port) return { content: [{ type: 'text', text: JSON.stringify({ error: 'sourceId and port are required' }) }] };
          preview = autoChainDmx(before, { sourceId, port, fixtureIds: itemIds ?? [] });
          store.dispatch({ type: 'AUTO_CHAIN_DMX', sourceId, port, fixtureIds: itemIds ?? [] });
          break;
        case 'auto_chain_power':
          if (!sourceId) return { content: [{ type: 'text', text: JSON.stringify({ error: 'sourceId (distro id) is required' }) }] };
          preview = autoChainPower(before, { distroId: sourceId, itemIds: itemIds ?? [] });
          store.dispatch({ type: 'AUTO_CHAIN_POWER', distroId: sourceId, itemIds: itemIds ?? [] });
          break;
      }
      const after = store.getState();
      const audit = auditProductionRig(after);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                action,
                changed: after !== before,
                controlDevices: after.controlDevices?.length ?? 0,
                cables: after.cables?.length ?? 0,
                result: preview,
                errors: audit.findings.filter((f) => f.severity === 'error').length,
                warnings: audit.findings.filter((f) => f.severity === 'warning').length,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.tool(
    'audit_production_rig',
    'ADR-0006 audit of DMX chains (512-slot overflow, address overlap, 32 unit loads per segment, terminator, Y-split, 300 m segment length, universe mismatch) and power chains (MCB circuit load, connector rating, datasheet link-through limits).',
    {},
    async () => {
      const report = auditProductionRig(store.getState());
      return { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] };
    },
  );

  server.tool(
    'set_rack_position',
    'Set or reset the 3D AV Rack / server corner coordinate (in meters) used for orthogonal cable-run estimation.',
    {
      x: z.number().finite().min(-1000).max(1000).optional(),
      y: z.number().finite().min(-100).max(200).optional(),
      z: z.number().finite().min(-1000).max(1000).optional(),
      resetToDefault: z.boolean().optional(),
    },
    async ({ x, y, z: zCoord, resetToDefault }) => {
      if (resetToDefault) {
        store.dispatch({ type: 'SET_RACK_POSITION', position: undefined });
        const next = store.getState();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  revision: next.revision,
                  rackPosition: null,
                  effectiveRackPosition: resolveRackPosition(next),
                },
                null,
                2,
              ),
            },
          ],
        };
      }
      if (x === undefined || y === undefined || zCoord === undefined) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'Provide finite x, y, z coordinates in meters, or set resetToDefault: true.',
              }),
            },
          ],
        };
      }
      const position = { x, y, z: zCoord };
      store.dispatch({ type: 'SET_RACK_POSITION', position });
      const next = store.getState();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                revision: next.revision,
                rackPosition: next.rackPosition,
                effectiveRackPosition: resolveRackPosition(next),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.tool(
    'manage_audience_zones',
    'Upsert or inspect acoustic audience polygon zones and named listener test points, returning per-zone min/avg/max/uniformity/headroom SPL summaries.',
    {
      zones: z
        .array(
          z.object({
            id: z.string().min(1).max(80),
            name: z.string().min(1).max(120),
            posture: z.enum(['seated', 'standing']).optional(),
            earHeightOffsetM: z.number().finite().min(0.4).max(2.5).optional(),
            polygonXZ: z
              .array(
                z.object({
                  x: z.number().finite().min(-1000).max(1000),
                  z: z.number().finite().min(-1000).max(1000),
                }),
              )
              .min(3)
              .max(64),
          }),
        )
        .optional(),
      replaceZones: z.boolean().optional(),
      testPoints: z
        .array(
          z.object({
            id: z.string().min(1).max(80),
            name: z.string().min(1).max(120),
            zoneId: z.string().max(80).optional(),
            position: z.object({
              x: z.number().finite().min(-1000).max(1000),
              y: z.number().finite().min(-100).max(200),
              z: z.number().finite().min(-1000).max(1000),
            }),
          }),
        )
        .optional(),
      replaceTestPoints: z.boolean().optional(),
      targetSplDb: z.number().finite().min(40).max(130).optional(),
    },
    async ({ zones, replaceZones, testPoints, replaceTestPoints, targetSplDb }) => {
      if (zones !== undefined) {
        store.dispatch({ type: 'UPSERT_AUDIENCE_ZONES', zones, replace: replaceZones });
      }
      if (testPoints !== undefined) {
        store.dispatch({ type: 'UPSERT_TEST_POINTS', testPoints, replace: replaceTestPoints });
      }
      const next = store.getState();
      const summary = summarizeAudienceZoneAcoustics(next, { targetSplDb });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                revision: next.revision,
                audienceZones: next.audienceZones ?? [],
                audienceTestPoints: next.audienceTestPoints ?? [],
                summary,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.tool(
    'update_av_rig',
    'Manually edit a node or cable link in the active AV signal-chain rig and toggle rig lock protection against auto-resynthesis.',
    {
      locked: z.boolean().optional(),
      nodeId: z.string().min(1).max(120).optional(),
      nodePatch: z
        .object({
          label: z.string().min(1).max(120).optional(),
          specId: z.string().min(1).max(80).optional(),
          ipAddress: z.string().min(1).max(64).optional(),
          pjlinkEnabled: z.boolean().optional(),
        })
        .optional(),
      linkId: z.string().min(1).max(120).optional(),
      linkPatch: z
        .object({
          cableSpecId: z.string().min(1).max(80).optional(),
          lengthM: z.number().finite().min(0.1).max(2000).optional(),
          connectorFrom: z.string().min(1).max(40).optional(),
          connectorTo: z.string().min(1).max(40).optional(),
        })
        .optional(),
    },
    async ({ locked, nodeId, nodePatch, linkId, linkPatch }) => {
      if (nodeId && nodePatch) {
        const curRig = store.getState().avRig;
        if (!curRig || !curRig.nodes.some((n) => n.id === nodeId)) {
          return {
            content: [{ type: 'text', text: JSON.stringify({ error: `AV rig node "${nodeId}" not found.` }) }],
          };
        }
        store.dispatch({ type: 'UPDATE_AV_RIG_NODE', nodeId, patch: nodePatch });
      }
      if (linkId && linkPatch) {
        const curRig = store.getState().avRig;
        if (!curRig || !curRig.links.some((l) => l.id === linkId)) {
          return {
            content: [{ type: 'text', text: JSON.stringify({ error: `AV rig link "${linkId}" not found.` }) }],
          };
        }
        store.dispatch({ type: 'UPDATE_AV_RIG_LINK', linkId, patch: linkPatch });
      }
      if (typeof locked === 'boolean') {
        store.dispatch({ type: 'SET_AV_RIG_LOCKED', locked });
      }
      const next = store.getState();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                revision: next.revision,
                avRig: next.avRig,
                audit: auditSignalChain(next),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

return server;
}

export function createVeldLuxMcpServer(store: ProjectStore): McpServer {
  const srv = new McpServer({
    name: 'veldlux-mcp',
    version: '2.0.0',
  });
  return registerVeldLuxTools(srv, store);
}

if (import.meta.main) {
  const store = new ProjectStore(
    createProjectFromPreset('blank-studio', { startWithoutGroups: true }),
  );

  const port = Number(process.env.VELDLUX_PORT ?? process.env.VELDLUX_WS_PORT ?? 4310);
  const staticDir = process.env.VELDLUX_STATIC_DIR
    ? resolve(process.env.VELDLUX_STATIC_DIR)
    : undefined;
  const hostname = process.env.VELDLUX_HOST ?? (staticDir ? '0.0.0.0' : '127.0.0.1');
  const includeInternalSamples = process.env.INCLUDE_INTERNAL_SAMPLES === 'true';
  const requireAuth = process.env.VELDLUX_REQUIRE_AUTH === '1' || Boolean(staticDir);

  try {
    startLiveSyncBridge(store, {
      port,
      hostname,
      staticDir,
      includeInternalSamples,
      requireAuth,
      createMcpServer: (targetStore) => createVeldLuxMcpServer(targetStore),
      toolCount: MCP_TOOL_COUNT,
    });
  } catch {
    // Port already bound; STDIO MCP remains active
  }

  const bridgeOnly =
    process.env.VELDLUX_BRIDGE_ONLY === '1' || process.argv.includes('--daemon');

  if (bridgeOnly) {
    console.log(
      `[veldlux-mcp-daemon] LiveSync bridge ready at http://${hostname}:${port} (tools: ${MCP_TOOL_COUNT}, staticDir: ${staticDir ?? 'none'})`,
    );
    setInterval(() => {}, 60_000);
  } else {
    const transport = new StdioServerTransport();
    await createVeldLuxMcpServer(store).connect(transport);
  }
}
