import type { ProjectCommand, ProjectStore, SyncMessage } from '@veldlux/core';
import { evaluateSurfacePhotometrics } from '@veldlux/core';

/**
 * LiveSyncBridge:
 * Local HTTP + WebSocket server (`ws://127.0.0.1:4310/ws`) synchronizing ProjectStore
 * state and bi-directional Undo/Redo between MCP and VeldLux browser tabs with
 * `originClientId` echo suppression!
 */
export function startLiveSyncBridge(store: ProjectStore, port = 4310) {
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
    hostname: '127.0.0.1',
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === '/ws') {
        const clientId = url.searchParams.get('clientId') ?? `tab-${Date.now()}`;
        if (srv.upgrade(req, { data: { clientId } })) return;
        return new Response('Upgrade failed', { status: 400 });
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
          headers: { 'content-type': 'text/html; charset=utf-8' },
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
