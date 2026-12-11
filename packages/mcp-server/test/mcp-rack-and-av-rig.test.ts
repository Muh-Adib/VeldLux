import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  hydrateProjectorHead,
  ProjectStore,
  resolveRackPosition,
  synthesizeAvRigForProject,
} from '@veldlux/core';
import { startLiveSyncBridge } from '../src/bridge';
import { createVeldLuxMcpServer, MCP_TOOL_COUNT } from '../src/server';

async function callMcpTool(
  base: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe('D1: MCP set_rack_position & resolveRackPosition', () => {
  test('set_rack_position updates ProjectStore rackPosition, shortens cables, and supports resetToDefault', async () => {
    const baseProject = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    baseProject.projectors = [
      hydrateProjectorHead({
        id: 'rack-pj-1',
        name: 'Rack Test PJ',
        groupId: '',
        specId: 'epson-eb-l210sf',
        position: { x: 10, y: 3, z: 6 },
      }),
    ];
    const store = new ProjectStore(baseProject);
    const bridge = startLiveSyncBridge(store, {
      port: 0,
      requireAuth: false,
      createMcpServer: (s) => createVeldLuxMcpServer(s),
      toolCount: MCP_TOOL_COUNT,
    });

    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;
      const defaultPos = resolveRackPosition(store.getState());
      const defaultRig = synthesizeAvRigForProject(store.getState(), 'direct-hdmi');
      const defaultLen = defaultRig.links.find((l) => l.signal === 'video')!.lengthM;

      // Move rack near projector
      const moveRes = await callMcpTool(base, 'set_rack_position', { x: 9.5, y: 1.0, z: 5.5 });
      expect(moveRes.status).toBe(200);
      expect(store.getState().rackPosition).toEqual({ x: 9.5, y: 1.0, z: 5.5 });
      expect(resolveRackPosition(store.getState())).toEqual({ x: 9.5, y: 1.0, z: 5.5 });

      const movedRig = synthesizeAvRigForProject(store.getState(), 'direct-hdmi');
      const movedLen = movedRig.links.find((l) => l.signal === 'video')!.lengthM;
      expect(movedLen).toBeLessThan(defaultLen);

      // Reset to corner default
      const resetRes = await callMcpTool(base, 'set_rack_position', { resetToDefault: true });
      expect(resetRes.status).toBe(200);
      expect(store.getState().rackPosition).toBeUndefined();
      expect(resolveRackPosition(store.getState())).toEqual(defaultPos);

      // D5: manage_audience_zones upserts zones and named test points
      const zoneRes = await callMcpTool(base, 'manage_audience_zones', {
        zones: [
          {
            id: 'vip-floor',
            name: 'VIP Floor',
            posture: 'standing',
            polygonXZ: [
              { x: 2, z: 2 },
              { x: 8, z: 2 },
              { x: 8, z: 8 },
              { x: 2, z: 8 },
            ],
          },
        ],
        testPoints: [{ id: 'foh', name: 'FOH', position: { x: 5, y: 1.6, z: 5 }, zoneId: 'vip-floor' }],
      });
      expect(zoneRes.status).toBe(200);
      expect(store.getState().audienceZones?.length).toBe(1);
      expect(store.getState().audienceTestPoints?.length).toBe(1);
    } finally {
      bridge.server.stop(true);
    }
  });
});
