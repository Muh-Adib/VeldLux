import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { createProjectFromPreset, ProjectStore, resolveDwg2DxfBinary } from '@veldlux/core';
import { startLiveSyncBridge } from '../src/bridge';
import { createVeldLuxMcpServer, MCP_TOOL_COUNT } from '../src/server';

const SAMPLE_DXF = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
  '10', '0', '20', '0',
  '10', '12', '20', '0',
  '10', '12', '20', '8',
  '10', '0', '20', '8',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

describe('Unified HTTP MCP (/mcp), CAD Converter (/api/cad/dwg-to-dxf), and Static Privacy Isolation', () => {
  test('serves /healthz, /api/health, Streamable HTTP POST /mcp (28 tools + venue_delete_layer), CAD endpoint & /magic-splash 404 gate', async () => {
    const tempStatic = mkdtempSync(join(tmpdir(), 'veldlux-static-test-'));
    mkdirSync(join(tempStatic, 'assets'), { recursive: true });
    mkdirSync(join(tempStatic, 'magic-splash'), { recursive: true });
    writeFileSync(join(tempStatic, 'index.html'), '<!doctype html><html><body>VeldLux</body></html>');
    writeFileSync(join(tempStatic, 'version.json'), JSON.stringify({ app: 'veldlux', sha: 'test123' }));
    writeFileSync(join(tempStatic, 'magic-splash', 'WAHANA_1.fbx'), 'dummy-fbx-bytes');

    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    const bridge = startLiveSyncBridge(store, {
      port: 0,
      staticDir: tempStatic,
      includeInternalSamples: false,
      createMcpServer: () => createVeldLuxMcpServer(store),
      toolCount: MCP_TOOL_COUNT,
    });

    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;

      // 1. Health endpoints
      const healthz = await fetch(`${base}/healthz`);
      expect(healthz.status).toBe(200);
      expect((await healthz.text()).trim()).toBe('ok');

      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as {
        ok: boolean;
        toolCount: number;
        mcpHttpPath: string;
        wsPath: string;
      };
      expect(health.ok).toBe(true);
      expect(health.toolCount).toBe(28);
      expect(health.mcpHttpPath).toBe('/mcp');
      expect(health.wsPath).toBe('/ws');

      // 2. Privacy isolation & malformed path hardening: /magic-splash/* (direct + encoded traversal) MUST return 404
      const secretRes = await fetch(`${base}/magic-splash/WAHANA_1.fbx`);
      expect(secretRes.status).toBe(404);
      const traversalRes = await fetch(`${base}/x/%2e%2e/magic-splash/WAHANA_1.fbx`);
      expect(traversalRes.status).toBe(404);
      const malformedRes = await fetch(`${base}/%ZZ`);
      expect(malformedRes.status).toBe(400);

      // 3. Streamable HTTP MCP tools/list -> 28 tools including venue_delete_layer
      const mcpListRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      });
      expect(mcpListRes.status).toBe(200);
      const mcpListJson = (await mcpListRes.json()) as {
        result?: { tools?: Array<{ name: string }> };
      };
      const toolNames = (mcpListJson.result?.tools ?? []).map((t) => t.name);
      expect(toolNames.length).toBe(28);
      expect(toolNames).toContain('venue_delete_layer');

      // 4. Call venue_delete_layer -> deletes then restores layer cleanly
      const firstLayerId = store.getState().venue.layers[0]?.id;
      expect(firstLayerId).toBeDefined();

      const delRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'venue_delete_layer',
            arguments: { layerId: firstLayerId, restore: false },
          },
        }),
      });
      expect(delRes.status).toBe(200);
      expect(store.getState().venue.layers.find((l) => l.id === firstLayerId)?.deleted).toBe(true);

      const restRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'venue_delete_layer',
            arguments: { layerId: firstLayerId, restore: true },
          },
        }),
      });
      expect(restRes.status).toBe(200);
      expect(store.getState().venue.layers.find((l) => l.id === firstLayerId)?.deleted).toBe(false);

      // 5. CAD endpoint: DXF passthrough succeeds; binary DWG handles missing vs invalid gracefully
      const formDxf = new FormData();
      formDxf.append('file', new File([SAMPLE_DXF], 'sample.dxf', { type: 'text/plain' }));
      const cadDxfRes = await fetch(`${base}/api/cad/dwg-to-dxf`, {
        method: 'POST',
        body: formDxf,
      });
      expect(cadDxfRes.status).toBe(200);
      const cadDxfJson = (await cadDxfRes.json()) as {
        ok: boolean;
        convertedFrom: string;
        plan: { walls: unknown[]; layers: string[] };
      };
      expect(cadDxfJson.ok).toBe(true);
      expect(cadDxfJson.convertedFrom).toBe('dxf');
      expect(cadDxfJson.plan.walls.length).toBe(1);
      expect(cadDxfJson.plan.layers).toContain('A-WALL');

      const fakeDwg = new Uint8Array([0x41, 0x43, 0x31, 0x30, 0x33, 0x32, 0x00, 0x00]); // AC1032
      const formDwg = new FormData();
      formDwg.append('file', new File([fakeDwg], 'test.dwg', { type: 'application/acad' }));
      const cadDwgRes = await fetch(`${base}/api/cad/dwg-to-dxf`, {
        method: 'POST',
        body: formDwg,
      });
      if (resolveDwg2DxfBinary()) {
        expect([200, 422]).toContain(cadDwgRes.status);
      } else {
        expect(cadDwgRes.status).toBe(501);
        const errJson = (await cadDwgRes.json()) as { code: string };
        expect(errJson.code).toBe('DWG_CONVERTER_MISSING');
      }
    } finally {
      bridge.server.stop(true);
      rmSync(tempStatic, { recursive: true, force: true });
    }
  });
});
