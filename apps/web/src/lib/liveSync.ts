import type { ProjectCommand, SyncMessage, VeldLuxProject } from '@veldlux/core';

export interface LiveSyncClient {
  readonly clientId: string;
  sendCommand: (cmd: ProjectCommand) => void;
  sendUndo: () => void;
  sendRedo: () => void;
  close: () => void;
}

export interface LiveSyncOptions {
  baseUrl?: string;
  /** Override host auto-connect detection; defaults to localhost/127.0.0.1 or `?mcp=1`. */
  autoConnect?: boolean;
}

export function shouldAutoConnectLiveSync(hostname: string, search = ''): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]') {
    return true;
  }
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    return params.get('mcp') === '1';
  } catch {
    return false;
  }
}

export interface BrowserLocationLike {
  protocol: string;
  hostname: string;
  host: string;
  port?: string;
}

const LOCAL_DEV_PORTS = new Set(['5175', '5176', '4173']);

export function resolveMcpApiBaseUrl(loc?: BrowserLocationLike): string {
  const l =
    loc ??
    (typeof window !== 'undefined'
      ? {
          protocol: window.location.protocol,
          hostname: window.location.hostname,
          host: window.location.host,
          port: window.location.port,
        }
      : undefined);
  if (!l) return 'http://127.0.0.1:4310';
  const host = l.hostname.trim().toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (isLocal && (!l.port || LOCAL_DEV_PORTS.has(l.port))) {
    return 'http://127.0.0.1:4310';
  }
  return '';
}

export function resolveLiveSyncWsUrl(loc?: BrowserLocationLike): string {
  const l =
    loc ??
    (typeof window !== 'undefined'
      ? {
          protocol: window.location.protocol,
          hostname: window.location.hostname,
          host: window.location.host,
          port: window.location.port,
        }
      : undefined);
  if (!l) return 'ws://127.0.0.1:4310/ws';
  const host = l.hostname.trim().toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (isLocal && (!l.port || LOCAL_DEV_PORTS.has(l.port))) {
    return 'ws://127.0.0.1:4310/ws';
  }
  const wsProto = l.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${l.host}/ws`;
}

/**
 * Connects VeldLux Studio to the MCP LiveSync WebSocket bridge (`/ws`),
 * using same-origin `wss://.../ws` on unified staging/production containers
 * or `ws://127.0.0.1:4310/ws` during local Vite dev.
 *
 * On public remote origins without `?mcp=1`, a quiet `/api/health` probe checks
 * if unified MCP HTTP+WS is active before opening a WebSocket (preventing noisy
 * connection errors on static-only previews).
 */
export function connectLiveSync(
  onRemoteState: (state: VeldLuxProject) => void,
  onStatus: (connected: boolean) => void,
  baseUrlOrOptions: string | LiveSyncOptions = {},
): LiveSyncClient {
  const opts = typeof baseUrlOrOptions === 'string' ? { baseUrl: baseUrlOrOptions } : baseUrlOrOptions;
  const baseUrl = opts.baseUrl ?? resolveLiveSyncWsUrl();
  const apiBase = resolveMcpApiBaseUrl();
  const explicitAuto = opts.autoConnect;
  const hostImmediate =
    explicitAuto ??
    (typeof window !== 'undefined'
      ? shouldAutoConnectLiveSync(window.location.hostname, window.location.search)
      : true);

  const clientId = `web-${Math.random().toString(36).slice(2, 10)}`;
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    try {
      const sep = baseUrl.includes('?') ? '&' : '?';
      ws = new WebSocket(`${baseUrl}${sep}clientId=${encodeURIComponent(clientId)}`);
      ws.onopen = () => onStatus(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Partial<SyncMessage>;
          if (msg.type === 'STATE_SYNC' && msg.state) {
            // Never apply self-originated echoes
            if (msg.originClientId === clientId) return;
            onRemoteState(msg.state);
          }
        } catch {
          // ignore malformed payload
        }
      };
      ws.onclose = () => {
        onStatus(false);
        if (!closed) {
          retryTimer = window.setTimeout(connect, 4500);
        }
      };
      ws.onerror = () => {
        onStatus(false);
      };
    } catch {
      onStatus(false);
    }
  };

  if (hostImmediate) {
    connect();
  } else if (explicitAuto === undefined && typeof fetch === 'function') {
    // Silent same-origin /api/health probe on remote staging/production hosts
    void fetch(`${apiBase}/api/health`, { method: 'GET' })
      .then(async (res) => {
        if (!res.ok || closed) return;
        const data = (await res.json()) as { ok?: boolean; mcpHttpPath?: string };
        if (data?.ok && data?.mcpHttpPath && !closed) {
          connect();
        }
      })
      .catch(() => {
        // Static-only host without MCP bridge — stay silently offline
      });
  }

  const sendRaw = (payload: SyncMessage) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  return {
    clientId,
    sendCommand(cmd: ProjectCommand) {
      sendRaw({ type: 'COMMAND', originClientId: clientId, command: cmd });
    },
    sendUndo() {
      sendRaw({ type: 'UNDO', originClientId: clientId });
    },
    sendRedo() {
      sendRaw({ type: 'REDO', originClientId: clientId });
    },
    close() {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    },
  };
}
