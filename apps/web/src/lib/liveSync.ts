import type { ProjectCommand, VeldLuxProject } from '@veldlux/core';

export interface LiveSyncClient {
  sendCommand: (cmd: ProjectCommand) => void;
  close: () => void;
}

/**
 * Connects VeldLux web studio to the local MCP Server LiveSync WebSocket bridge
 * (ws://127.0.0.1:4310/ws). Gracefully falls back to local-only mode if MCP server is offline.
 */
export function connectLiveSync(
  onState: (state: VeldLuxProject) => void,
  onStatus: (connected: boolean) => void,
  wsUrl = 'ws://127.0.0.1:4310/ws',
): LiveSyncClient {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => onStatus(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg?.type === 'STATE_SYNC' && msg.state) {
            onState(msg.state as VeldLuxProject);
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        onStatus(false);
        if (!closed) {
          retryTimer = window.setTimeout(connect, 4000);
        }
      };
      ws.onerror = () => {
        onStatus(false);
      };
    } catch {
      onStatus(false);
    }
  };

  connect();

  return {
    sendCommand(cmd: ProjectCommand) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'COMMAND', command: cmd }));
      }
    },
    close() {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    },
  };
}
