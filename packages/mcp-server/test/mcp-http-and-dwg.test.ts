import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { createProjectFromPreset, ProjectStore, resolveDwg2DxfBinary } from '@veldlux/core';
import { resolveServedBuildInfo, startLiveSyncBridge } from '../src/bridge';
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
  test('serves /healthz, /api/health, Streamable HTTP POST /mcp (29 tools + venue_delete_layer + venue_smart_analyze), CAD endpoint & /magic-splash 404 gate', async () => {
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
      requireAuth: false,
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
      expect(health.toolCount).toBe(MCP_TOOL_COUNT);
      expect(health.mcpHttpPath).toBe('/mcp');
      expect(health.wsPath).toBe('/ws');

      // 2. Privacy isolation & malformed path hardening: /magic-splash/* (direct + encoded traversal) MUST return 404
      const secretRes = await fetch(`${base}/magic-splash/WAHANA_1.fbx`);
      expect(secretRes.status).toBe(404);
      const traversalRes = await fetch(`${base}/x/%2e%2e/magic-splash/WAHANA_1.fbx`);
      expect(traversalRes.status).toBe(404);
      const malformedRes = await fetch(`${base}/%ZZ`);
      expect(malformedRes.status).toBe(400);

      // 3. Streamable HTTP MCP tools/list -> 29 tools including venue_delete_layer & venue_smart_analyze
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
      expect(toolNames.length).toBe(MCP_TOOL_COUNT);
      expect(toolNames).toContain('venue_delete_layer');
      expect(toolNames).toContain('venue_smart_analyze');
      expect(toolNames).toContain('search_equipment_catalog');
      expect(toolNames).toContain('get_equipment_spec');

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

  test('requireAuth enforces 401 on /mcp /ws /api/state /api/cad, redacts /api/health, isolates sessions & rotates tokens', async () => {
    const tempStatic = mkdtempSync(join(tmpdir(), 'veldlux-auth-test-'));
    mkdirSync(join(tempStatic, 'assets'), { recursive: true });
    writeFileSync(join(tempStatic, 'index.html'), '<!doctype html><html><body>VeldLux Auth</body></html>');

    const rootStore = new ProjectStore(createProjectFromPreset('magic-splash', { startWithoutGroups: true }));
    const bridge = startLiveSyncBridge(rootStore, {
      port: 0,
      staticDir: tempStatic,
      includeInternalSamples: false,
      requireAuth: true,
      createMcpServer: (targetStore) => createVeldLuxMcpServer(targetStore),
      toolCount: MCP_TOOL_COUNT,
    });

    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;

      // 1. Public /api/health must advertise authRequired=true and NEVER leak rootStore venueName/projectorCount
      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as Record<string, unknown>;
      expect(health.ok).toBe(true);
      expect(health.authRequired).toBe(true);
      expect(health.venueName).toBeUndefined();
      expect(health.projectorCount).toBeUndefined();

      // 2. Unauthenticated requests MUST fail closed with 401
      expect((await fetch(`${base}/api/state`)).status).toBe(401);
      expect(
        (
          await fetch(`${base}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
          })
        ).status,
      ).toBe(401);
      const unauthCad = new FormData();
      unauthCad.append('file', new File([SAMPLE_DXF], 's.dxf', { type: 'text/plain' }));
      expect((await fetch(`${base}/api/cad/dwg-to-dxf`, { method: 'POST', body: unauthCad })).status).toBe(401);

      // 3. Mint isolated Session A and Session B
      const sessARes = await fetch(`${base}/api/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(sessARes.status).toBe(201);
      const sessA = (await sessARes.json()) as { sessionId: string; token: string };
      expect(sessA.sessionId.startsWith('vlx-')).toBe(true);
      expect(sessA.token.length).toBeGreaterThanOrEqual(32);

      // Session A starts on clean blank-studio (NOT rootStore's magic-splash!)
      const stateARes = await fetch(`${base}/api/state?session=${encodeURIComponent(sessA.sessionId)}`, {
        headers: { authorization: `Bearer ${sessA.token}` },
      });
      expect(stateARes.status).toBe(200);
      const stateA = (await stateARes.json()) as {
        venue: { id: string; layers: Array<{ id: string }> };
      };
      expect(stateA.venue.id).toBe('venue-blank-studio');
      const targetLayerId = stateA.venue.layers[0]?.id;
      expect(targetLayerId).toBeDefined();

      // Custom project loaded in Session B
      const projB = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
      projB.name = 'Client Asset B';
      const sessBRes = await fetch(`${base}/api/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project: projB }),
      });
      expect(sessBRes.status).toBe(201);
      const sessB = (await sessBRes.json()) as { sessionId: string; token: string };

      // 4. Cross-session token MUST be rejected with 401
      const crossRes = await fetch(`${base}/mcp?session=${encodeURIComponent(sessA.sessionId)}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${sessB.token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      expect(crossRes.status).toBe(401);

      // 5. Session A MCP tools/call mutates ONLY Session A, never Session B or rootStore
      const addRes = await fetch(`${base}/mcp?session=${encodeURIComponent(sessA.sessionId)}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${sessA.token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'venue_delete_layer',
            arguments: { layerId: targetLayerId, restore: false },
          },
        }),
      });
      expect(addRes.status).toBe(200);

      const stateBRes = await fetch(`${base}/api/state?session=${encodeURIComponent(sessB.sessionId)}`, {
        headers: { authorization: `Bearer ${sessB.token}` },
      });
      expect(stateBRes.status).toBe(200);
      const stateB = (await stateBRes.json()) as { name: string; venue: { layers: Array<{ deleted?: boolean }> } };
      expect(stateB.name).toBe('Client Asset B');
      expect(stateB.venue.layers.some((l) => l.deleted)).toBe(false);

      // 6. Token rotation invalidates old token and preserves Session A access with new token
      const rotRes = await fetch(`${base}/api/sessions/${encodeURIComponent(sessA.sessionId)}/rotate-token`, {
        method: 'POST',
        headers: { authorization: `Bearer ${sessA.token}` },
      });
      expect(rotRes.status).toBe(200);
      const rotJson = (await rotRes.json()) as { token: string };
      expect(rotJson.token).not.toBe(sessA.token);

      const staleRes = await fetch(`${base}/api/state?session=${encodeURIComponent(sessA.sessionId)}`, {
        headers: { authorization: `Bearer ${sessA.token}` },
      });
      expect(staleRes.status).toBe(401);

      const freshRes = await fetch(`${base}/api/state?session=${encodeURIComponent(sessA.sessionId)}`, {
        headers: { authorization: `Bearer ${rotJson.token}` },
      });
      expect(freshRes.status).toBe(200);

      // 7. Authorized CAD DXF passthrough succeeds
      const authCad = new FormData();
      authCad.append('file', new File([SAMPLE_DXF], 's.dxf', { type: 'text/plain' }));
      const cadOk = await fetch(`${base}/api/cad/dwg-to-dxf`, {
        method: 'POST',
        headers: { authorization: `Bearer ${rotJson.token}`, 'x-veldlux-session': sessA.sessionId },
        body: authCad,
      });
      expect(cadOk.status).toBe(200);
    } finally {
      bridge.server.stop(true);
      rmSync(tempStatic, { recursive: true, force: true });
    }
  });

  test('resolveServedBuildInfo and static server override dev/unknown sha from runtime SOURCE_COMMIT', async () => {
    const tempStatic = mkdtempSync(join(tmpdir(), 'veldlux-buildinfo-runtime-'));
    writeFileSync(
      join(tempStatic, 'index.html'),
      '<!doctype html><html><head><title>PrismLux</title></head><body>App</body></html>',
    );
    writeFileSync(
      join(tempStatic, 'version.json'),
      JSON.stringify({ app: 'veldlux', version: '2.0.1', sha: 'dev', builtAt: '2026-12-11T00:00:00.000Z' }),
    );

    const direct = resolveServedBuildInfo(tempStatic, {
      SOURCE_COMMIT: '97f1fda43ce3a5f12974a387efef955085e27bed',
    });
    expect(direct.sha).toBe('97f1fda');
    expect(direct.version).toBe('2.0.1');

    const prevSourceCommit = process.env.SOURCE_COMMIT;
    process.env.SOURCE_COMMIT = 'abc1234deadbeef';
    const rootStore = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    const bridge = startLiveSyncBridge(rootStore, {
      port: 0,
      staticDir: tempStatic,
      requireAuth: false,
      createMcpServer: (targetStore) => createVeldLuxMcpServer(targetStore),
      toolCount: MCP_TOOL_COUNT,
    });

    try {
      const base = `http://127.0.0.1:${bridge.server.port}`;
      const verRes = await fetch(`${base}/version.json`);
      expect(verRes.status).toBe(200);
      const verJson = (await verRes.json()) as { app: string; version: string; sha: string };
      expect(verJson.app).toBe('veldlux');
      expect(verJson.version).toBe('2.0.1');
      expect(verJson.sha).toBe('abc1234');

      const htmlRes = await fetch(`${base}/`);
      expect(htmlRes.status).toBe(200);
      const html = await htmlRes.text();
      expect(html).toContain('window.__VELDLUX_BUILD__=');
      expect(html).toContain('"sha":"abc1234"');
    } finally {
      bridge.server.stop(true);
      rmSync(tempStatic, { recursive: true, force: true });
      if (prevSourceCommit === undefined) {
        delete process.env.SOURCE_COMMIT;
      } else {
        process.env.SOURCE_COMMIT = prevSourceCommit;
      }
    }
  });
});
