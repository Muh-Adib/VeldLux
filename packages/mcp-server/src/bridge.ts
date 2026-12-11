import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { ProjectCommand, ProjectStore, SyncMessage, VeldLuxProject } from '@veldlux/core';
import {
  convertDwgFileToDxfText,
  decodeVenueMeshBinary,
  DwgConverterMissingError,
  evaluateSurfacePhotometrics,
  extractVenueTargetPartitions,
  hasVenueMeshBuffers,
  isBinaryDwg,
  isDwgFileName,
  parseDxfToFloorPlan,
  planVenueProjectorsAndFeasibility,
  registerVenueMeshBuffers,
  resolveDwg2DxfBinary,
} from '@veldlux/core';
import { extractBearerToken, SessionManager, type McpSessionRecord } from './sessions';

export interface LoadedVenueAssetMeta {
  venueId: string;
  filePath: string;
  fileName: string;
  forceScale?: number;
}

export interface ServedBuildInfo {
  app: 'veldlux';
  version: string;
  sha: string;
  builtAt: string;
}

export function resolveServedBuildInfo(
  staticDir: string,
  env: Record<string, string | undefined> = process.env,
): ServedBuildInfo {
  let fileVersion = '';
  let fileSha = '';
  let fileBuiltAt = '';
  try {
    const raw = readFileSync(join(staticDir, 'version.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServedBuildInfo>;
    if (typeof parsed.version === 'string') fileVersion = parsed.version.trim();
    if (typeof parsed.sha === 'string') fileSha = parsed.sha.trim();
    if (typeof parsed.builtAt === 'string') fileBuiltAt = parsed.builtAt.trim();
  } catch {
    // Missing or malformed version.json falls back cleanly
  }

  let pkgVersion = '';
  if (!fileVersion) {
    try {
      const rootPkg = JSON.parse(
        readFileSync(resolve(import.meta.dir, '../../../package.json'), 'utf8'),
      ) as { version?: unknown };
      if (typeof rootPkg.version === 'string') pkgVersion = rootPkg.version.trim();
    } catch {
      // ignore
    }
  }

  const runtimeShaRaw = (env.SOURCE_COMMIT || env.VITE_BUILD_SHA || '').trim();
  const runtimeSha =
    runtimeShaRaw && runtimeShaRaw !== 'unknown' ? runtimeShaRaw.slice(0, 7) : '';
  const sha =
    fileSha && fileSha !== 'dev' && fileSha !== 'unknown'
      ? fileSha
      : runtimeSha || fileSha || 'dev';

  return {
    app: 'veldlux',
    version: fileVersion || pkgVersion || '2.0.1',
    sha,
    builtAt: fileBuiltAt || new Date().toISOString(),
  };
}

function serveHtmlWithBuildInfo(staticDir: string): Response {
  try {
    const html = readFileSync(join(staticDir, 'index.html'), 'utf8');
    const buildInfo = resolveServedBuildInfo(staticDir);
    const inlineScript = `<script>window.__VELDLUX_BUILD__=${JSON.stringify(buildInfo).replace(/</g, '\\u003c')};</script>`;
    const injected = html.includes('</head>')
      ? html.replace('</head>', `  ${inlineScript}\n</head>`)
      : `${inlineScript}\n${html}`;
    return new Response(injected, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  } catch {
    return new Response('Not Found', { status: 404 });
  }
}

const loadedVenueAssets = new Map<string, LoadedVenueAssetMeta>();

export function registerLoadedVenueAsset(meta: LoadedVenueAssetMeta): void {
  loadedVenueAssets.set(meta.venueId, meta);
}

export function getLoadedVenueAsset(venueId: string): LoadedVenueAssetMeta | undefined {
  return loadedVenueAssets.get(venueId);
}

export interface LiveSyncBridgeOptions {
  port?: number;
  hostname?: string;
  staticDir?: string;
  includeInternalSamples?: boolean;
  createMcpServer?: (targetStore: ProjectStore) => McpServer;
  toolCount?: number;
  requireAuth?: boolean;
  adminToken?: string;
}

const MAX_CAD_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_VENUE_MESH_BYTES = 80 * 1024 * 1024;

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers':
    'content-type, accept, authorization, x-veldlux-session, mcp-session-id, mcp-protocol-version',
};

function withCors(headers: Record<string, string> = {}): Record<string, string> {
  return { ...CORS_HEADERS, ...headers };
}

function unauthorizedResponse(message = 'Missing or invalid Bearer token / session'): Response {
  return Response.json(
    { ok: false, code: 'UNAUTHORIZED', error: message },
    {
      status: 401,
      headers: withCors({ 'www-authenticate': 'Bearer realm="veldlux-mcp"' }),
    },
  );
}

/**
 * LiveSyncBridge:
 * HTTP + WebSocket (`/ws`) + Streamable HTTP MCP (`/mcp`) + CAD converter (`/api/cad/dwg-to-dxf`)
 * + isolated per-user Bearer-authenticated sessions (`/api/sessions`)
 * + optional SPA static serving (`staticDir`) with strict `/magic-splash/*` sample isolation.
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
  const requireAuth = opts.requireAuth ?? (Boolean(staticDir) || process.env.VELDLUX_REQUIRE_AUTH === '1');
  const sessions = new SessionManager({ adminToken: opts.adminToken ?? process.env.VELDLUX_ADMIN_TOKEN });

  type WsData = { clientId?: string; sessionId?: string; syncFromClient?: boolean };
  type WsPeer = {
    send: (data: string) => void;
    close: (code?: number, reason?: string) => void;
    data?: WsData;
  };
  const clients = new Set<WsPeer>();
  const sessionUnsubscribed = new Set<string>();
  let activeOriginId = 'mcp-server';

  const broadcastFor = (targetStore: ProjectStore, sessionId?: string) => {
    const state = targetStore.getState();
    const msg: SyncMessage = {
      type: 'STATE_SYNC',
      originClientId: activeOriginId,
      revision: state.revision ?? 1,
      state,
    };
    const payload = JSON.stringify(msg);
    for (const ws of clients) {
      if ((ws.data?.sessionId ?? undefined) !== sessionId) {
        continue;
      }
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

  const attachSessionBroadcast = (rec: McpSessionRecord) => {
    if (sessionUnsubscribed.has(rec.id)) return;
    sessionUnsubscribed.add(rec.id);
    rec.store.subscribe(() => broadcastFor(rec.store, rec.id));
  };

  store.subscribe(() => broadcastFor(store, undefined));

  const buildRequestOriginUrls = (req: Request, url: URL, sessionId?: string) => {
    const proto = req.headers.get('x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
    const hostHeader =
      req.headers.get('x-forwarded-host') ??
      req.headers.get('host') ??
      `127.0.0.1:${url.port || String(port)}`;
    const wsProto = proto === 'https' ? 'wss' : 'ws';
    const qs = sessionId ? `?session=${encodeURIComponent(sessionId)}` : '';
    return {
      mcpUrl: `${proto}://${hostHeader}/mcp${qs}`,
      wsUrl: `${wsProto}://${hostHeader}/ws${qs}`,
    };
  };

  const resolveAuthorizedStore = (req: Request, url: URL): {
    authorized: boolean;
    session?: McpSessionRecord;
    targetStore: ProjectStore;
  } => {
    const sessionId =
      url.searchParams.get('session')?.trim() ||
      req.headers.get('x-veldlux-session')?.trim() ||
      '';
    const token = extractBearerToken(req, url);

    if (sessionId) {
      const rec = sessions.verify(sessionId, token);
      if (!rec) return { authorized: false, targetStore: store };
      attachSessionBroadcast(rec);
      return { authorized: true, session: rec, targetStore: rec.store };
    }

    if (requireAuth) {
      return { authorized: false, targetStore: store };
    }
    return { authorized: true, targetStore: store };
  };

  const server = Bun.serve<WsData>({
    port,
    hostname,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (url.pathname === '/ws') {
        const clientId = url.searchParams.get('clientId') ?? `tab-${Date.now()}`;
        const sessionId = url.searchParams.get('session')?.trim() || undefined;
        const token = extractBearerToken(req, url);
        const syncFromClient = url.searchParams.get('syncFromClient') === '1';

        if (requireAuth || sessionId) {
          const rec = sessions.verify(sessionId, token);
          if (!rec) return unauthorizedResponse('WebSocket requires valid session & Bearer token');
          attachSessionBroadcast(rec);
        }
        if (srv.upgrade(req, { data: { clientId, sessionId, syncFromClient } })) return;
        return new Response('Upgrade failed', { status: 400 });
      }
      if (url.pathname === '/healthz') {
        return new Response('ok\n', {
          status: 200,
          headers: withCors({ 'content-type': 'text/plain; charset=utf-8' }),
        });
      }
      if (url.pathname === '/api/health') {
        const dwgConverterAvailable = Boolean(resolveDwg2DxfBinary());
        const { wsUrl, mcpUrl } = buildRequestOriginUrls(req, url);
        if (requireAuth) {
          return Response.json(
            {
              ok: true,
              service: 'veldlux-mcp-livesync',
              authRequired: true,
              activeSessionCount: sessions.size,
              mcpHttpPath: '/mcp',
              wsPath: '/ws',
              toolCount,
              dwgConverterAvailable,
            },
            { headers: CORS_HEADERS },
          );
        }
        const s = store.getState();
        return Response.json(
          {
            ok: true,
            service: 'veldlux-mcp-livesync',
            authRequired: false,
            activeSessionCount: sessions.size,
            wsUrl,
            mcpUrl,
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
      if (url.pathname === '/api/sessions' && req.method === 'POST') {
        const MAX_SESSION_BODY_BYTES = 10 * 1024 * 1024;
        const contentLength = Number(req.headers.get('content-length') ?? '0');
        if (Number.isFinite(contentLength) && contentLength > MAX_SESSION_BODY_BYTES) {
          return Response.json(
            { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Session project payload exceeds 10 MB limit' },
            { status: 413, headers: CORS_HEADERS },
          );
        }
        let initialProject: VeldLuxProject | undefined;
        try {
          const rawText = await req.text();
          if (rawText.length > MAX_SESSION_BODY_BYTES) {
            return Response.json(
              { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Session project payload exceeds 10 MB limit' },
              { status: 413, headers: CORS_HEADERS },
            );
          }
          if (rawText.trim()) {
            const parsed = JSON.parse(rawText) as { project?: VeldLuxProject };
            if (parsed?.project && parsed.project.venue && Array.isArray(parsed.project.projectors)) {
              initialProject = parsed.project;
            }
          }
        } catch {
          return Response.json(
            { ok: false, code: 'INVALID_BODY', error: 'Invalid session initialization JSON' },
            { status: 400, headers: CORS_HEADERS },
          );
        }
        const rec = sessions.createSession(initialProject);
        attachSessionBroadcast(rec);
        const urls = buildRequestOriginUrls(req, url, rec.id);
        return Response.json(
          {
            ok: true,
            sessionId: rec.id,
            token: rec.token,
            mcpUrl: urls.mcpUrl,
            wsUrl: urls.wsUrl,
            createdAt: rec.createdAt,
            expiresAt: rec.createdAt + 12 * 60 * 60 * 1000,
          },
          { status: 201, headers: CORS_HEADERS },
        );
      }

      const sessionMatch = url.pathname.match(
        /^\/api\/sessions\/([^/]+?)(?:\/(rotate-token|venue-mesh))?$/,
      );
      if (sessionMatch) {
        let sid: string;
        try {
          sid = decodeURIComponent(sessionMatch[1]!);
        } catch {
          return Response.json(
            { ok: false, code: 'BAD_REQUEST', error: 'Malformed session ID encoding' },
            { status: 400, headers: CORS_HEADERS },
          );
        }
        const action = sessionMatch[2];
        const token = extractBearerToken(req, url);
        const rec = sessions.verify(sid, token);
        if (!rec) return unauthorizedResponse('Session not found or token invalid');
        attachSessionBroadcast(rec);

        if (action === 'venue-mesh') {
          if (req.method === 'GET') {
            const curVenueId = rec.store.getState().venue.id;
            return Response.json(
              {
                ok: true,
                sessionId: rec.id,
                venueId: curVenueId,
                hasVenueMeshBvh: hasVenueMeshBuffers(curVenueId),
              },
              { headers: CORS_HEADERS },
            );
          }
          if (req.method === 'POST') {
            const contentLength = Number(req.headers.get('content-length') ?? '0');
            if (Number.isFinite(contentLength) && contentLength > MAX_VENUE_MESH_BYTES) {
              return Response.json(
                { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Venue mesh binary exceeds 80 MB limit' },
                { status: 413, headers: CORS_HEADERS },
              );
            }
            try {
              const rawBuf = await req.arrayBuffer();
              if (rawBuf.byteLength > MAX_VENUE_MESH_BYTES) {
                return Response.json(
                  { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Venue mesh binary exceeds 80 MB limit' },
                  { status: 413, headers: CORS_HEADERS },
                );
              }
              const decoded = decodeVenueMeshBinary(rawBuf);
              const sessionVenueId = rec.store.getState().venue.id;
              const targetVenueId = decoded.venueId || sessionVenueId;
              registerVenueMeshBuffers(targetVenueId, decoded.buffers);
              if (sessionVenueId && sessionVenueId !== targetVenueId) {
                registerVenueMeshBuffers(sessionVenueId, decoded.buffers);
              }
              const triangleCount = decoded.buffers.reduce(
                (sum, b) =>
                  sum + Math.floor((b.indices ? b.indices.length : b.positions.length / 3) / 3),
                0,
              );
              return Response.json(
                {
                  ok: true,
                  sessionId: rec.id,
                  venueId: targetVenueId,
                  layerCount: decoded.buffers.length,
                  triangleCount,
                  hasVenueMeshBvh: true,
                },
                { headers: CORS_HEADERS },
              );
            } catch (err) {
              return Response.json(
                {
                  ok: false,
                  code: 'INVALID_VENUE_MESH',
                  error: err instanceof Error ? err.message : 'Failed to decode VLM1 venue mesh payload',
                },
                { status: 400, headers: CORS_HEADERS },
              );
            }
          }
          return new Response('Method Not Allowed', { status: 405, headers: CORS_HEADERS });
        }

        if (action === 'rotate-token' && req.method === 'POST') {
          const updated = sessions.rotateToken(sid)!;
          for (const ws of clients) {
            if (ws.data?.sessionId === sid) {
              try {
                ws.close(4001, 'Token rotated');
              } catch {
                // ignore
              }
              clients.delete(ws);
            }
          }
          const urls = buildRequestOriginUrls(req, url, updated.id);
          return Response.json(
            {
              ok: true,
              sessionId: updated.id,
              token: updated.token,
              mcpUrl: urls.mcpUrl,
              wsUrl: urls.wsUrl,
            },
            { headers: CORS_HEADERS },
          );
        }

        if (!action && req.method === 'GET') {
          const s = rec.store.getState();
          let sessionClients = 0;
          for (const ws of clients) {
            if (ws.data?.sessionId === rec.id) sessionClients++;
          }
          const urls = buildRequestOriginUrls(req, url, rec.id);
          return Response.json(
            {
              ok: true,
              sessionId: rec.id,
              venueId: s.venue.id,
              venueName: s.venue.name,
              hasVenueMeshBvh: hasVenueMeshBuffers(s.venue.id),
              projectorCount: s.projectors.length,
              clients: sessionClients,
              toolCount,
              mcpUrl: urls.mcpUrl,
              wsUrl: urls.wsUrl,
              createdAt: rec.createdAt,
              lastActiveAt: rec.lastActiveAt,
            },
            { headers: CORS_HEADERS },
          );
        }
      }

      if (url.pathname === '/mcp') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) {
          return unauthorizedResponse('MCP requires valid ?session=<id> and Authorization: Bearer <token>');
        }
        if (req.method === 'GET') {
          return Response.json(
            { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Stateless Streamable HTTP MCP endpoint does not open standalone GET SSE streams; use POST /mcp or LiveSync /ws.' },
            { status: 405, headers: withCors({ allow: 'POST, OPTIONS' }) },
          );
        }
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
        const mcpServer = createMcpServer(auth.targetStore);
        await mcpServer.connect(transport);
        const mcpRes = await transport.handleRequest(req);
        const headers = new Headers(mcpRes.headers);
        for (const [k, v] of Object.entries(CORS_HEADERS)) {
          headers.set(k, v);
        }
        return new Response(mcpRes.body, { status: mcpRes.status, headers });
      }
      if (url.pathname === '/api/cad/dwg-to-dxf' && req.method === 'POST') {
        if (requireAuth) {
          const token = extractBearerToken(req, url);
          if (!sessions.verifyAnyToken(token)) {
            return unauthorizedResponse('CAD converter requires valid Bearer session token');
          }
        }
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
      if (url.pathname === '/api/venue-asset' && req.method === 'GET') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        const venueId = url.searchParams.get('venueId') || auth.targetStore.getState().venue.id;
        const meta = loadedVenueAssets.get(venueId);
        if (!meta) {
          return Response.json(
            { ok: false, error: `No registered 3D asset for venueId: ${venueId}` },
            { status: 404, headers: CORS_HEADERS },
          );
        }
        const f = Bun.file(meta.filePath);
        if (!(await f.exists())) {
          return Response.json(
            { ok: false, error: `Asset file missing on disk for venueId: ${venueId}` },
            { status: 404, headers: CORS_HEADERS },
          );
        }
        return new Response(f, {
          status: 200,
          headers: withCors({
            'content-type': 'application/octet-stream',
            'x-veldlux-filename': encodeURIComponent(meta.fileName),
            'x-veldlux-scalefactor': meta.forceScale !== undefined ? String(meta.forceScale) : '',
            'cache-control': 'no-store',
          }),
        });
      }
      if (url.pathname === '/api/partitions') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        const s = auth.targetStore.getState();
        const partitions = s.targetPartitions ?? extractVenueTargetPartitions(s.venue);
        return Response.json(
          { venueId: s.venue.id, venueName: s.venue.name, partitions },
          { headers: CORS_HEADERS },
        );
      }
      if (url.pathname === '/api/feasibility') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        const specId = url.searchParams.get('specId') ?? 'epson-eb-l630su';
        const stackCount = Number(url.searchParams.get('stackCount') ?? 1);
        const targetOverlapPct = url.searchParams.get('overlapPct')
          ? Number(url.searchParams.get('overlapPct'))
          : undefined;
        const plan = planVenueProjectorsAndFeasibility(auth.targetStore.getState(), {
          specId,
          stackCount: Number.isFinite(stackCount) ? stackCount : 1,
          targetOverlapPct:
            targetOverlapPct !== undefined && Number.isFinite(targetOverlapPct)
              ? targetOverlapPct
              : undefined,
        });
        return Response.json(plan, { headers: CORS_HEADERS });
      }
      if (url.pathname === '/api/state') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        return Response.json(auth.targetStore.getState(), { headers: CORS_HEADERS });
      }
      if (url.pathname === '/api/qc') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        return Response.json(auth.targetStore.runQcAudit(), { headers: CORS_HEADERS });
      }
      if (url.pathname === '/api/photometrics') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        const mode = (url.searchParams.get('mode') ?? 'lux') as
          | 'lux'
          | 'nit'
          | 'mm-per-px'
          | 'contrast-ratio';
        return Response.json(evaluateSurfacePhotometrics(auth.targetStore.getState(), mode), {
          headers: CORS_HEADERS,
        });
      }
      if (url.pathname === '/api/rider.md') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        return new Response(auth.targetStore.exportTechRiderMarkdown(), {
          headers: withCors({ 'content-type': 'text/markdown; charset=utf-8' }),
        });
      }
      if (url.pathname === '/api/rider.html') {
        const auth = resolveAuthorizedStore(req, url);
        if (!auth.authorized) return unauthorizedResponse();
        return new Response(auth.targetStore.exportTechRiderHtml(), {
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
        if (reqPath === '/version.json') {
          const buildInfo = resolveServedBuildInfo(staticDir);
          return new Response(`${JSON.stringify(buildInfo, null, 2)}\n`, {
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
            },
          });
        }
        if (reqPath === '/' || reqPath === '/index.html') {
          return serveHtmlWithBuildInfo(staticDir);
        }
        if (insideStatic) {
          try {
            if (statSync(candidate).isFile()) {
              const cacheControl = reqPath.startsWith('/assets/')
                ? 'public, max-age=31536000, immutable'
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
        return serveHtmlWithBuildInfo(staticDir);
      }
      return new Response('VeldLux LiveSync Bridge 2.0 OK', { status: 200 });
    },
    websocket: {
      open(ws) {
        let targetStore = store;
        if (requireAuth || ws.data?.sessionId) {
          const rec = ws.data?.sessionId ? sessions.getSession(ws.data.sessionId) : undefined;
          if (!rec) {
            ws.close(4004, 'Session expired');
            return;
          }
          targetStore = rec.store;
        }
        clients.add(ws);
        // When a browser tab creates/resumes a session with syncFromClient=1, do not overwrite its open asset
        if (ws.data?.syncFromClient) return;
        const state = targetStore.getState();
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

          let targetStore = store;
          if (requireAuth || ws.data?.sessionId) {
            const rec = ws.data?.sessionId ? sessions.getSession(ws.data.sessionId) : undefined;
            if (!rec) {
              ws.close(4004, 'Session expired');
              clients.delete(ws);
              return;
            }
            targetStore = rec.store;
          }

          activeOriginId = senderId;
          try {
            if (parsed.type === 'COMMAND' && parsed.command) {
              targetStore.dispatch(parsed.command as ProjectCommand);
            } else if (
              parsed.type === 'SYNC_SNAPSHOT' &&
              parsed.state?.venue &&
              Array.isArray(parsed.state?.projectors)
            ) {
              targetStore.applyRemoteState(parsed.state);
            } else if (parsed.type === 'UNDO') {
              targetStore.undo();
            } else if (parsed.type === 'REDO') {
              targetStore.redo();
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

  return { server, clientCount: () => clients.size, sessions };
}
