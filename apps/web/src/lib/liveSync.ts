import type { ProjectCommand, SyncMessage, VeldLuxProject } from '@veldlux/core';

export interface LiveSyncClient {
  readonly clientId: string;
  sendCommand: (cmd: ProjectCommand) => void;
  sendUndo: () => void;
  sendRedo: () => void;
  close: () => void;
}

/**
 * Connects VeldLux Studio to the local MCP LiveSync WebSocket bridge
 * (`ws://127.0.0.1:4310/ws`) with unique `originClientId` filtering so commands
 * never echo back to duplicate local Undo history, and Undo/Redo syncs bi-directionally.
 */
export function connectLiveSync(
  onRemoteState: (state: VeldLuxProject) => void,
  onStatus: (connected: boolean) => void,
  baseUrl = 'ws://127.0.0.1:4310/ws',
): LiveSyncClient {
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

  connect();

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
