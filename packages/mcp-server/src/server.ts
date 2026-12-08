#!/usr/bin/env bun
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ATMOSPHERE_PRESETS,
  assignShowMedia,
  buildCalibrationSpec,
  createMagicSplashPreset,
  createProjectFromPreset,
  evaluateSurfacePhotometrics,
  extractVenueTargetPartitions,
  importFlxJson,
  LIGHTING_SCENARIO_PRESETS,
  loadVenueFrom3DAsset,
  materializePartitionPlanToHeads,
  MAGIC_SPLASH_AREA_DEFS,
  measureHead,
  optimizeMagicSplash30UnitPlan,
  parseDxfToFloorPlan,
  planVenueProjectorsAndFeasibility,
  PROJECTOR_CATALOG,
  ProjectStore,
  resolveDefaultAtmosphereSettings,
  sampleLensView13Pt,
  solveFloorGrid,
  solveGroupSeams,
  solveWallRectCornerPin,
  solveWallSpan,
  splitTargetPartition,
  SURFACE_MATERIAL_PRESETS,
  type FloorPlanSpec,
  type PresetId,
} from '@veldlux/core';
import { z } from 'zod';
import { startLiveSyncBridge } from './bridge';

export const MCP_TOOL_COUNT = 28;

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
    store.dispatch({ type: 'UPSERT_PROJECTORS', projectors: built });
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
      store.dispatch({ type: 'UPSERT_PROJECTORS', projectors: heads });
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
      store.dispatch({ type: 'UPSERT_PROJECTORS', projectors: heads });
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
  'Add or update StageFixtures (LED PAR, LED Panel, Fountain Wash, Moving Head, Fog Machine) with automatic soffit/shadow-budget validation.',
  {
    fixtures: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(['led-par', 'led-panel', 'fountain-wash', 'moving-head', 'fog-machine']),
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
      const converted = importFlxJson(raw, store.getState().venue);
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
  'Optimize Magic Splash Areas A–D (A=Yellow corridor wall+floor 4K, B=Blue main hall wall-only 6K, C=Magenta corner bend floor-only, D=Green hologram pool wall-only 4K) within <=30 ViewSonic laser units and optionally apply to active scene.',
  {
    packageId: z.enum(['balanced-4k-c', 'recommended-26u', 'max-density-30u']).default('recommended-26u'),
    maxUnits: z.number().int().min(20).max(30).default(30),
    preferAreaCClass: z.enum(['auto', '4k', '6k']).default('auto'),
    ambientLux: z.number().min(0).max(200).optional(),
    fogDensity: z.number().min(0).max(1).optional(),
    relativeHumidityPct: z.number().min(10).max(100).optional(),
    applyToScene: z.boolean().default(false),
  },
  async ({
    packageId,
    maxUnits,
    preferAreaCClass,
    ambientLux,
    fogDensity,
    relativeHumidityPct,
    applyToScene,
  }) => {
    const s = store.getState();
    const result = optimizeMagicSplash30UnitPlan(s.venue, {
      maxUnits,
      preferAreaCClass,
      ambientLux,
      fogDensity,
      relativeHumidityPct,
    });
    const chosen =
      result.packages.find((p) => p.id === packageId) ?? result.selectedPackage;
    const blockedInSimulate = s.workspaceMode === 'simulate';
    let appliedToScene = false;
    if (applyToScene && !blockedInSimulate) {
      const partitions = MAGIC_SPLASH_AREA_DEFS.flatMap((a) => a.partitions);
      store.dispatch({ type: 'SET_TARGET_PARTITIONS', partitions });
      store.dispatch({
        type: 'APPLY_PARTITION_PLAN',
        heads: chosen.heads,
        groups: [],
        replaceExistingPlanHeads: true,
      });
      appliedToScene = true;
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              venueName: result.venueName,
              chosenPackageId: chosen.id,
              totalProjectors: chosen.totalProjectors,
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
  const store = new ProjectStore(createMagicSplashPreset());

  // Auto-hydrate real WAHANA_1.fbx triangles if present in repo data/magic-splash/
  try {
    const defaultFbxPath = resolve(import.meta.dir, '../../../data/magic-splash/WAHANA_1.fbx');
    const file = Bun.file(defaultFbxPath);
    if (await file.exists()) {
      const buf = await file.arrayBuffer();
      const realVenue = await loadVenueFrom3DAsset(buf, 'WAHANA (1).fbx', {
        venueId: 'venue-wahana',
        venueName: 'WAHANA Magic Splash — The Jungle',
        modelUrl: '/magic-splash/WAHANA_1.fbx',
      });
      store.dispatch({ type: 'SET_VENUE', venue: realVenue });
    }
  } catch {
    // Fallback analytic/BVH mesh remains active
  }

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
