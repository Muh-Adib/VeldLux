import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { ProjectCommand, ProjectStore, SyncMessage } from '@veldlux/core';
import {
  convertDwgFileToDxfText,
  DwgConverterMissingError,
  evaluateSurfacePhotometrics,
  extractVenueTargetPartitions,
  isBinaryDwg,
  isDwgFileName,
  parseDxfToFloorPlan,
  planVenueProjectorsAndFeasibility,
  resolveDwg2DxfBinary,
} from '@veldlux/core';

export interface LiveSyncBridgeOptions {
  port?: number;
  hostname?: string;
  staticDir?: string;
  includeInternalSamples?: boolean;
  createMcpServer?: () => McpServer;
  toolCount?: number;
}

const MAX_CAD_UPLOAD_BYTES = 50 * 1024 * 1024;

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers':
    'content-type, accept, mcp-session-id, mcp-protocol-version',
};

function withCors(headers: Record<string, string> = {}): Record<string, string> {
  return { ...CORS_HEADERS, ...headers };
}

/**
 * LiveSyncBridge:
 * Local HTTP + WebSocket server (`ws://127.0.0.1:4310/ws`) synchronizing ProjectStore
 * state and bi-directional Undo/Redo between MCP and VeldLux browser tabs with
 * `originClientId` echo suppression!
 */
export function startLiveSyncBridge(
  store: ProjectStore,
  portOrOptions: number | LiveSyncBridgeOptions = 4310,
) {
  const opts: LiveSyncBridgeOptions =
    typeof portOrOptions === 'number' ? { port: portOrOptions } : portOrOptions;
  const port = opts.port ?? 4310;
  const hostname = opts.hostname ?? '127.0.0.1';
  const staticDir = opts.staticDir ? resolve(opts.staticDir) : undefined;
  const includeInternalSamples = opts.includeInternalSamples === true;
  const createMcpServer = opts.createMcpServer;
  const toolCount = opts.toolCount ?? 28;
  type WsPeer = { send: (data: string) => void; data?: { clientId?: string } };
  const clients = new Set<WsPeer>();
  let activeOriginId = 'mcp-server';

  const broadcast = () => {
    const state = store.getState();
    const msg: SyncMessage = {
      type: 'STATE_SYNC',
      originClientId: activeOriginId,
      revision: state.revision ?? 1,
      state,
    };
    const payload = JSON.stringify(msg);
    for (const ws of clients) {
      // Suppress echoing back to the exact browser tab that originated the command!
      if (ws.data?.clientId && ws.data.clientId === activeOriginId) {
        continue;
      }
      try {
        ws.send(payload);
      } catch {
        clients.delete(ws);
      }
    }
  };

  store.subscribe(broadcast);

  const server = Bun.serve<{ clientId?: string }>({
    port,
    hostname,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (url.pathname === '/ws') {
        const clientId = url.searchParams.get('clientId') ?? `tab-${Date.now()}`;
        if (srv.upgrade(req, { data: { clientId } })) return;
        return new Response('Upgrade failed', { status: 400 });
      }
      if (url.pathname === '/healthz') {
        return new Response('ok\n', {
          status: 200,
          headers: withCors({ 'content-type': 'text/plain; charset=utf-8' }),
        });
      }
      if (url.pathname === '/mcp') {
        if (!createMcpServer) {
          return Response.json(
            { ok: false, error: 'MCP HTTP transport not configured on this bridge' },
            { status: 501, headers: CORS_HEADERS },
          );
        }
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        const mcpServer = createMcpServer();
        await mcpServer.connect(transport);
        const mcpRes = await transport.handleRequest(req);
        const headers = new Headers(mcpRes.headers);
        for (const [k, v] of Object.entries(CORS_HEADERS)) {
          headers.set(k, v);
        }
        return new Response(mcpRes.body, { status: mcpRes.status, headers });
      }
      if (url.pathname === '/api/health') {
        const s = store.getState();
        const proto = req.headers.get('x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
        const hostHeader =
          req.headers.get('x-forwarded-host') ??
          req.headers.get('host') ??
          `127.0.0.1:${url.port || String(port)}`;
        const wsProto = proto === 'https' ? 'wss' : 'ws';
        const dwgConverterAvailable = Boolean(resolveDwg2DxfBinary());
        return Response.json(
          {
            ok: true,
            service: 'veldlux-mcp-livesync',
            wsUrl: `${wsProto}://${hostHeader}/ws`,
            mcpUrl: `${proto}://${hostHeader}/mcp`,
            mcpHttpPath: '/mcp',
            wsPath: '/ws',
            clients: clients.size,
            venueName: s.venue.name,
            projectorCount: s.projectors.length,
            toolCount,
            dwgConverterAvailable,
          },
          { headers: CORS_HEADERS },
        );
      }
      if (url.pathname === '/api/cad/dwg-to-dxf' && req.method === 'POST') {
        const contentLength = Number(req.headers.get('content-length') ?? '0');
        if (Number.isFinite(contentLength) && contentLength > MAX_CAD_UPLOAD_BYTES) {
          return Response.json(
            { ok: false, code: 'FILE_TOO_LARGE', error: 'CAD file exceeds 50 MB limit' },
            { status: 413, headers: CORS_HEADERS },
          );
        }

        let bytes: Uint8Array;
        let fileName = url.searchParams.get('fileName') ?? 'floorplan.dwg';
        const contentType = req.headers.get('content-type') ?? '';

        try {
          if (contentType.includes('multipart/form-data')) {
            const form = await req.formData();
            const uploaded = form.get('file');
            if (!(uploaded instanceof File)) {
              return Response.json(
                { ok: false, code: 'MISSING_FILE', error: 'Expected multipart field "file"' },
                { status: 400, headers: CORS_HEADERS },
              );
            }
            fileName = uploaded.name || fileName;
            bytes = new Uint8Array(await uploaded.arrayBuffer());
          } else {
            bytes = new Uint8Array(await req.arrayBuffer());
          }
        } catch (err) {
          return Response.json(
            {
              ok: false,
              code: 'INVALID_BODY',
              error: err instanceof Error ? err.message : 'Malformed request payload',
            },
            { status: 400, headers: CORS_HEADERS },
          );
        }

        if (bytes.byteLength === 0) {
          return Response.json(
            { ok: false, code: 'EMPTY_FILE', error: 'Uploaded CAD file is empty' },
            { status: 400, headers: CORS_HEADERS },
          );
        }
        if (bytes.byteLength > MAX_CAD_UPLOAD_BYTES) {
          return Response.json(
            { ok: false, code: 'FILE_TOO_LARGE', error: 'CAD file exceeds 50 MB limit' },
            { status: 413, headers: CORS_HEADERS },
          );
        }

        const safeName = basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'floorplan.dwg';
        const headText = new TextDecoder().decode(bytes.subarray(0, 128));
        if (!isBinaryDwg(bytes) && (!isDwgFileName(safeName) || /\bSECTION\b|\bENTITIES\b/.test(headText))) {
          try {
            const dxfText = new TextDecoder().decode(bytes);
            const plan = parseDxfToFloorPlan(dxfText);
            return Response.json(
              { ok: true, convertedFrom: 'dxf', fileName: safeName, dxfText, plan },
              { headers: CORS_HEADERS },
            );
          } catch (err) {
            return Response.json(
              {
                ok: false,
                code: 'INVALID_DXF',
                error: err instanceof Error ? err.message : 'Failed to parse DXF payload',
              },
              { status: 422, headers: CORS_HEADERS },
            );
          }
        }

        const binary = resolveDwg2DxfBinary();
        if (!binary) {
          return Response.json(
            { ok: false, code: 'DWG_CONVERTER_MISSING', error: new DwgConverterMissingError().message },
            { status: 501, headers: CORS_HEADERS },
          );
        }

        const workDir = mkdtempSync(join(tmpdir(), 'veldlux-dwg-'));
        try {
          const inPath = join(workDir, 'input.dwg');
          const outPath = join(workDir, 'output.dxf');
          await Bun.write(inPath, bytes);
          const dxfText = await convertDwgFileToDxfText(inPath, { outPath, binary });
          const plan = parseDxfToFloorPlan(dxfText);
          return Response.json(
            { ok: true, convertedFrom: 'dwg', fileName: safeName, dxfText, plan },
            { headers: CORS_HEADERS },
          );
        } catch (err) {
          return Response.json(
            {
              ok: false,
              code: 'DWG_CONVERT_FAILED',
              error: err instanceof Error ? err.message : String(err),
            },
            { status: 422, headers: CORS_HEADERS },
          );
        } finally {
          rmSync(workDir, { recursive: true, force: true });
        }
      }
      if (url.pathname === '/api/partitions') {
        const s = store.getState();
        const partitions = s.targetPartitions ?? extractVenueTargetPartitions(s.venue);
        return Response.json(
          { venueId: s.venue.id, venueName: s.venue.name, partitions },
          { headers: { 'access-control-allow-origin': '*' } },
        );
      }
      if (url.pathname === '/api/feasibility') {
        const specId = url.searchParams.get('specId') ?? 'epson-eb-l630su';
        const stackCount = Number(url.searchParams.get('stackCount') ?? 1);
        const targetOverlapPct = url.searchParams.get('overlapPct')
          ? Number(url.searchParams.get('overlapPct'))
          : undefined;
        const plan = planVenueProjectorsAndFeasibility(store.getState(), {
          specId,
          stackCount: Number.isFinite(stackCount) ? stackCount : 1,
          targetOverlapPct:
            targetOverlapPct !== undefined && Number.isFinite(targetOverlapPct)
              ? targetOverlapPct
              : undefined,
        });
        return Response.json(plan, { headers: { 'access-control-allow-origin': '*' } });
      }
      if (url.pathname === '/api/state') {
        return Response.json(store.getState());
      }
      if (url.pathname === '/api/qc') {
        return Response.json(store.runQcAudit());
      }
      if (url.pathname === '/api/photometrics') {
        const mode = (url.searchParams.get('mode') ?? 'lux') as 'lux' | 'nit' | 'mm-per-px' | 'contrast-ratio';
        return Response.json(evaluateSurfacePhotometrics(store.getState(), mode));
      }
      if (url.pathname === '/api/rider.md') {
        return new Response(store.exportTechRiderMarkdown(), {
          headers: { 'content-type': 'text/markdown; charset=utf-8' },
        });
      }
      if (url.pathname === '/api/rider.html') {
        return new Response(store.exportTechRiderHtml(), {
          headers: withCors({ 'content-type': 'text/html; charset=utf-8' }),
        });
      }
      if (staticDir) {
        let reqPath: string;
        try {
          reqPath = decodeURIComponent(url.pathname);
        } catch {
          return new Response('Bad Request', { status: 400 });
        }
        const magicSplashDir = resolve(staticDir, 'magic-splash');
        const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
        const candidate = resolve(staticDir, rel);
        const insideStatic = candidate === staticDir || candidate.startsWith(`${staticDir}/`);
        const targetsMagicSplash =
          candidate === magicSplashDir ||
          candidate.startsWith(`${magicSplashDir}/`) ||
          reqPath === '/magic-splash' ||
          reqPath.startsWith('/magic-splash/');
        if (!includeInternalSamples && targetsMagicSplash) {
          return new Response('Not Found', { status: 404 });
        }
        if (insideStatic) {
          try {
            if (statSync(candidate).isFile()) {
              const cacheControl = reqPath.startsWith('/assets/')
                ? 'public, max-age=31536000, immutable'
                : reqPath === '/version.json' || reqPath === '/' || reqPath === '/index.html'
                  ? 'no-store'
                  : 'public, max-age=3600';
              return new Response(Bun.file(candidate), {
                headers: { 'cache-control': cacheControl },
              });
            }
          } catch {
            // Fall through
          }
        }
        if (
          reqPath.startsWith('/api/') ||
          reqPath.startsWith('/assets/') ||
          reqPath.startsWith('/magic-splash/')
        ) {
          return new Response('Not Found', { status: 404 });
        }
        return new Response(Bun.file(join(staticDir, 'index.html')), {
          headers: { 'cache-control': 'no-store' },
        });
      }
      return new Response('VeldLux LiveSync Bridge 2.0 OK', { status: 200 });
    },
    websocket: {
      open(ws) {
        clients.add(ws);
        const state = store.getState();
        ws.send(
          JSON.stringify({
            type: 'STATE_SYNC',
            originClientId: 'mcp-server',
            revision: state.revision ?? 1,
            state,
          } satisfies SyncMessage),
        );
      },
      message(ws, msg) {
        try {
          const parsed = JSON.parse(String(msg)) as Partial<SyncMessage>;
          const senderId = parsed.originClientId ?? ws.data?.clientId ?? 'browser';
          if (ws.data) ws.data.clientId = senderId;

          activeOriginId = senderId;
          try {
            if (parsed.type === 'COMMAND' && parsed.command) {
              store.dispatch(parsed.command as ProjectCommand);
            } else if (parsed.type === 'UNDO') {
              store.undo();
            } else if (parsed.type === 'REDO') {
              store.redo();
            }
          } finally {
            activeOriginId = 'mcp-server';
          }
        } catch {
          // ignore malformed messages
        }
      },
      close(ws) {
        clients.delete(ws);
      },
    },
  });

  return { server, clientCount: () => clients.size };
}
