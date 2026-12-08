import type { ProjectCommand, ProjectStore } from './store';
import type { VeldLuxProject } from './types';

export type SyncMessage =
  | {
      type: 'COMMAND';
      originClientId: string;
      command: ProjectCommand;
    }
  | {
      type: 'UNDO';
      originClientId: string;
    }
  | {
      type: 'REDO';
      originClientId: string;
    }
  | {
      type: 'STATE_SYNC';
      originClientId: string;
      revision: number;
      state: VeldLuxProject;
    }
  | {
      type: 'SYNC_SNAPSHOT';
      originClientId: string;
      state: VeldLuxProject;
    };

export interface SyncAdapter {
  readonly clientId: string;
  dispatch: (cmd: ProjectCommand) => VeldLuxProject;
  undo: () => VeldLuxProject;
  redo: () => VeldLuxProject;
  close: () => void;
}

/**
 * Deterministic in-memory duplex adapter connecting two ProjectStore instances
 * (e.g. Browser Studio <-> MCP Server) with originClientId filtering so neither side
 * suffers from STATE_SYNC echo loops or double-recorded undo frames!
 */
export function createInMemorySyncPair(
  hostStore: ProjectStore,
  clientStore: ProjectStore,
): { host: SyncAdapter; client: SyncAdapter } {
  const hostId = 'mcp-host';
  const clientId = 'web-client';
  let closed = false;
  let suppressBroadcast = false;

  const broadcastFromHost = (originId: string) => {
    if (closed || suppressBroadcast) return;
    if (originId === clientId) return; // Never echo back to originating client!
    const state = hostStore.getState();
    clientStore.applyRemoteState(state);
  };

  const unsubHost = hostStore.subscribe(() => {
    broadcastFromHost(hostId);
  });

  const host: SyncAdapter = {
    clientId: hostId,
    dispatch(cmd) {
      return hostStore.dispatch(cmd);
    },
    undo() {
      return hostStore.undo();
    },
    redo() {
      return hostStore.redo();
    },
    close() {
      closed = true;
      unsubHost();
    },
  };

  const client: SyncAdapter = {
    clientId,
    dispatch(cmd) {
      const next = clientStore.dispatch(cmd);
      if (!closed) {
        suppressBroadcast = true;
        try {
          hostStore.dispatch(cmd);
        } finally {
          suppressBroadcast = false;
        }
      }
      return next;
    },
    undo() {
      const next = clientStore.undo();
      if (!closed) {
        suppressBroadcast = true;
        try {
          hostStore.undo();
        } finally {
          suppressBroadcast = false;
        }
      }
      return next;
    },
    redo() {
      const next = clientStore.redo();
      if (!closed) {
        suppressBroadcast = true;
        try {
          hostStore.redo();
        } finally {
          suppressBroadcast = false;
        }
      }
      return next;
    },
    close() {
      closed = true;
      unsubHost();
    },
  };

  return { host, client };
}
