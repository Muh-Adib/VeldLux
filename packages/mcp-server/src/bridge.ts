import type { ProjectCommand, ProjectStore, VeldLuxProject } from '@veldlux/core';

/**
 * LiveSyncBridge:
 * Local WebSocket server (ws://127.0.0.1:4310) synchronizing ProjectStore state
 * in real time between the MCP Server and any open VeldLux browser tabs.
 */
export function startLiveSyncBridge(store: ProjectStore, port = 4310) {
  const clients = new Set<{ send: (data: string) => void }>();

  const broadcast = (state: VeldLuxProject) => {
    const payload = JSON.stringify({ type: 'STATE_SYNC', state });
    for (const ws of clients) {
      try {
        ws.send(payload);
      } catch {
        clients.delete(ws);
      }
    }
  };

  store.subscribe(broadcast);

  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === '/ws') {
        if (srv.upgrade(req)) return;
        return new Response('Upgrade failed', { status: 400 });
      }
      if (url.pathname === '/api/state') {
        return Response.json(store.getState());
      }
      if (url.pathname === '/api/qc') {
        return Response.json(store.runQcAudit());
      }
      return new Response('VeldLux LiveSync Bridge OK', { status: 200 });
    },
    websocket: {
      open(ws) {
        clients.add(ws);
        ws.send(JSON.stringify({ type: 'STATE_SYNC', state: store.getState() }));
      },
      message(_ws, msg) {
        try {
          const parsed = JSON.parse(String(msg));
          if (parsed?.type === 'COMMAND' && parsed.command) {
            store.dispatch(parsed.command as ProjectCommand);
          } else if (parsed?.type === 'UNDO') {
            store.undo();
          } else if (parsed?.type === 'REDO') {
            store.redo();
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
