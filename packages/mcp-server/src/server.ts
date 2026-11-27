#!/usr/bin/env bun
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  buildCalibrationSpec,
  createMagicSplashPreset,
  getProjectorSpec,
  measureHead,
  PROJECTOR_CATALOG,
  ProjectStore,
  solveFloorGrid,
  solveGroupSeams,
} from '@veldlux/core';
import { z } from 'zod';
import { startLiveSyncBridge } from './bridge';

const store = new ProjectStore(createMagicSplashPreset());

// Start local WebSocket bridge (non-fatal if port already bound by another instance)
try {
  startLiveSyncBridge(store, Number(process.env.VELDLUX_WS_PORT ?? 4310));
} catch {
  // Port already in use; MCP server still works in headless mode
}

const server = new McpServer({
  name: 'veldlux-mcp',
  version: '1.0.0',
});

server.tool(
  'venue_inspect',
  'Inspect Venue 3D bounds, classified layers (Receiver/Truss/Excluded), overhead Rigging Trusses, and Soffit Obstacles.',
  {},
  async () => {
    const { venue } = store.getState();
    return {
      content: [{ type: 'text', text: JSON.stringify(venue, null, 2) }],
    };
  },
);

server.tool(
  'catalog_list',
  'List verified real-manufacturer projector & lens specifications (Epson, Panasonic, Barco).',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(Object.values(PROJECTOR_CATALOG), null, 2) }],
  }),
);

server.tool(
  'project_state',
  'Get current VeldLux project summary: groups, projector count, fixture count, camera mode, and Play Dock step.',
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
              name: s.name,
              cameraMode: s.cameraMode,
              activeStep: s.activeStep,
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
  'Atomically add or update one or more ProjectorHeads (wall or gimbal-lock-free nadir floor) and return live ThrowTelemetry for each.',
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
        throwRatio: z.number().optional(),
        vShiftPct: z.number().default(0),
        hShiftPct: z.number().default(0),
      }),
    ),
  },
  async ({ projectors }) => {
    const built = projectors.map((p) => {
      const spec = getProjectorSpec(p.specId);
      return {
        id: p.id,
        name: p.name,
        specId: spec.id,
        groupId: p.groupId,
        power: true,
        beamPreview: true,
        position: { x: p.x, y: p.y, z: p.z },
        mountMode: p.mountMode,
        pitchDeg: p.mountMode === 'nadir' ? -90 : p.pitchDeg,
        yawDeg: p.yawDeg,
        rollDeg: 0,
        throwRatio: p.throwRatio ?? spec.throwRatioMin,
        vShiftPct: p.vShiftPct,
        hShiftPct: p.hShiftPct,
        lumens: spec.lumens,
        resX: spec.resX,
        resY: spec.resY,
        masks: [],
      };
    });
    store.dispatch({ type: 'UPSERT_PROJECTORS', projectors: built });
    store.dispatch({ type: 'DETECT_ALL_SURFACES' });
    const venue = store.getState().venue;
    const telemetry = built.map((h) => measureHead(h, venue));
    return {
      content: [{ type: 'text', text: JSON.stringify({ updated: built.length, telemetry }, null, 2) }],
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
    headingDeg: z.union([z.literal(0), z.literal(90)]).default(0),
    groupId: z.string().default('grp-lantai'),
    namePrefix: z.string().default('Floor'),
    applyToScene: z.boolean().default(false),
  },
  async (params) => {
    const heads = solveFloorGrid(params);
    if (params.applyToScene) {
      store.dispatch({ type: 'UPSERT_PROJECTORS', projectors: heads });
      store.dispatch({ type: 'DETECT_ALL_SURFACES' });
    }
    return {
      content: [{ type: 'text', text: JSON.stringify({ count: heads.length, applied: params.applyToScene, heads }, null, 2) }],
    };
  },
);

server.tool(
  'surface_detect_and_blend',
  'Run Detect Surfaces on all ScreenGroups, set SoftEdgeCurve, and return full Seam measurements.',
  {
    curve: z.enum(['linear', 'gamma22', 's-curve']).default('s-curve'),
  },
  async ({ curve }) => {
    store.dispatch({ type: 'DETECT_ALL_SURFACES' });
    for (const g of store.getState().groups) {
      store.dispatch({ type: 'SET_GROUP_BLEND', groupId: g.id, enabled: true, curve });
    }
    const s = store.getState();
    const seams = s.groups.flatMap((g) => solveGroupSeams(g, s.projectors));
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
  'calibration_enable_1to1',
  'Switch all ScreenGroups to true 1:1 physical-aspect high-contrast calibration grids and return exact grid specs.',
  {},
  async () => {
    store.dispatch({ type: 'DETECT_ALL_SURFACES' });
    const specs = store.getState().groups.map((g) => {
      store.dispatch({ type: 'SET_GROUP_MEDIA', groupId: g.id, mediaMode: 'calibration-1to1', fitMode: 'stretch' });
      return { group: g.name, spec: buildCalibrationSpec(g) };
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(specs, null, 2) }],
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
        beamAngleDeg: z.number().default(35),
      }),
    ),
  },
  async ({ fixtures }) => {
    const built = fixtures.map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      power: true,
      position: { x: f.x, y: f.y, z: f.z },
      target: { x: f.targetX, y: f.targetY, z: f.targetZ },
      colorHex: f.colorHex,
      intensity: f.intensity,
      beamAngleDeg: f.beamAngleDeg,
      powerWatts: f.kind === 'fog-machine' ? 1500 : f.kind === 'led-panel' ? 600 : 180,
      castsShadow: f.kind !== 'fog-machine' && f.kind !== 'led-panel',
    }));
    store.dispatch({ type: 'UPSERT_FIXTURES', fixtures: built });
    const qc = store.runQcAudit();
    return {
      content: [{ type: 'text', text: JSON.stringify({ updated: built.length, occludedFixtures: qc.occludedFixtures }, null, 2) }],
    };
  },
);

server.tool(
  'qc_audit',
  'Run complete QC audit: checks blocked soffit/truss heads, out-of-spec lenses, unhealthy seams, occluded fixtures, and 1m-grid floor coverage gaps.',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(store.runQcAudit(), null, 2) }],
  }),
);

server.tool(
  'export_tech_rider',
  'Generate a complete Markdown Tech Rider with BOM, ScreenGroup surface dimensions, and QC status.',
  {},
  async () => ({
    content: [{ type: 'text', text: store.exportTechRiderMarkdown() }],
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
