import { describe, expect, test } from 'bun:test';
import { createProjectFromPreset, hydrateStageFixture, ProjectStore } from '@veldlux/core';
import { startLiveSyncBridge } from '../src/bridge';
import { createVeldLuxMcpServer, MCP_TOOL_COUNT } from '../src/server';

async function call(base: string, name: string, args: Record<string, unknown>) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args } }),
  });
  const json = (await res.json()) as { result?: { content?: Array<{ text: string }> } };
  return { status: res.status, body: JSON.parse(json.result?.content?.[0]?.text ?? '{}') as Record<string, unknown> };
}

describe('ADR-0006 MCP: manage_production_cabling & audit_production_rig', () => {
  test('devices, auto-chain, auto-patch and audit round-trip through the live store', async () => {
    const base0 = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base0.fixtures = [0, 1, 2].map((i) =>
      hydrateStageFixture({
        id: `par-${i}`,
        name: `PAR ${i}`,
        kind: 'led-par',
        specId: 'chauvet-slimpar-q12-bt',
        position: { x: i, y: 4, z: 0 },
        target: { x: i, y: 0, z: 0 },
      }),
    );
    const store = new ProjectStore(base0);
    const bridge = startLiveSyncBridge(store, {
      port: 0,
      requireAuth: false,
      createMcpServer: (s) => createVeldLuxMcpServer(s),
      toolCount: MCP_TOOL_COUNT,
    });
    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;
      const up = await call(base, 'manage_production_cabling', {
        action: 'upsert_devices',
        devices: [
          { id: 'desk', name: 'MQ80', kind: 'lighting-console', specId: 'chamsys-magicq-mq80', position: { x: 0, y: 1, z: 8 }, portUniverses: { 'dmx-out-1': 1 } },
          { id: 'dist', name: 'Distro', kind: 'power-distro', specId: 'generic-distro-1p-16a', position: { x: 0, y: 0, z: 0 } },
        ],
      });
      expect(up.status).toBe(200);
      expect(up.body.controlDevices).toBe(2);

      const chain = await call(base, 'manage_production_cabling', { action: 'auto_chain_dmx', sourceId: 'desk', port: 'dmx-out-1', itemIds: ['par-0', 'par-1', 'par-2'] });
      expect(chain.body.cables).toBe(3);
      await call(base, 'manage_production_cabling', { action: 'auto_chain_power', sourceId: 'dist', itemIds: ['par-0', 'par-1', 'par-2'] });
      const patch = await call(base, 'manage_production_cabling', { action: 'auto_patch' });
      expect(patch.body.changed).toBe(true);
      expect(store.getState().fixtures.map((f) => f.dmxAddress)).toEqual([1, 13, 25]);

      const audit = await call(base, 'audit_production_rig', {});
      expect(audit.body.valid).toBe(true);
      expect((audit.body.segments as unknown[]).length).toBe(1);

      const bad = await call(base, 'manage_production_cabling', { action: 'auto_chain_dmx', sourceId: 'desk' });
      expect(bad.body.error).toContain('required');
    } finally {
      bridge.server.stop(true);
    }
  });
});
