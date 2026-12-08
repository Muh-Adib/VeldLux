import {
  encodeVenueMeshBinary,
  getVenueMeshBuffers,
  type LayerMeshBuffer,
  type ProjectCommand,
  type SyncMessage,
  type VeldLuxProject,
} from '@veldlux/core';

export interface LiveSyncSessionInfo {
  sessionId: string;
  token: string;
  mcpUrl: string;
  wsUrl: string;
  authRequired: boolean;
}

export interface LiveSyncClient {
  readonly clientId: string;
  getSessionInfo: () => LiveSyncSessionInfo | null;
  getAuthHeaders: () => Record<string, string>;
  syncSnapshot: (state: VeldLuxProject) => void;
  uploadVenueMesh: (venueId: string, buffers?: LayerMeshBuffer[] | null) => Promise<boolean>;
  rotateToken: () => Promise<LiveSyncSessionInfo | null>;
  createNewSession: (project?: VeldLuxProject) => Promise<LiveSyncSessionInfo | null>;
  sendCommand: (cmd: ProjectCommand) => void;
  sendUndo: () => void;
  sendRedo: () => void;
  close: () => void;
}

export interface LiveSyncOptions {
  baseUrl?: string;
  /** Override host auto-connect detection; defaults to localhost/127.0.0.1 or `?mcp=1`. */
  autoConnect?: boolean;
  /** Initial active project snapshot synced into a newly isolated MCP session. */
  getInitialProject?: () => VeldLuxProject;
  /** Called whenever authenticated MCP session metadata is created, loaded, or rotated. */
  onSessionChange?: (info: LiveSyncSessionInfo | null) => void;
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

const SESSION_STORAGE_KEY = 'veldlux_mcp_session_v1';

interface StoredSessionCreds {
  sessionId: string;
  token: string;
}

function readStoredSession(): StoredSessionCreds | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionCreds>;
    if (typeof parsed.sessionId === 'string' && typeof parsed.token === 'string' && parsed.token.length > 0) {
      return { sessionId: parsed.sessionId, token: parsed.token };
    }
  } catch {
    // ignore storage restriction
  }
  return null;
}

function writeStoredSession(creds: StoredSessionCreds | null): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!creds) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(creds));
  } catch {
    // ignore storage restriction
  }
}

/**
 * Connects VeldLux Studio to the MCP LiveSync WebSocket bridge (`/ws`),
 * using same-origin `wss://.../ws` on unified staging/production containers
 * or `ws://127.0.0.1:4310/ws` during local Vite dev.
 *
 * When `authRequired` is reported by `/api/health`, this client automatically
 * provisions or resumes a per-tab isolated MCP session + 256-bit Bearer token
 * and pushes the browser's active 3D scene snapshot so MCP agents operate on
 * the exact asset currently open in the editor.
 */
export function connectLiveSync(
  onRemoteState: (state: VeldLuxProject) => void,
  onStatus: (connected: boolean) => void,
  baseUrlOrOptions: string | LiveSyncOptions = {},
): LiveSyncClient {
  const opts = typeof baseUrlOrOptions === 'string' ? { baseUrl: baseUrlOrOptions } : baseUrlOrOptions;
  const baseUrl = opts.baseUrl ?? resolveLiveSyncWsUrl();
  const apiBase = resolveMcpApiBaseUrl();
  const originBase =
    apiBase || (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4310');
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
  let sessionInfo: LiveSyncSessionInfo | null = null;

  const setSessionInfo = (next: LiveSyncSessionInfo | null) => {
    sessionInfo = next;
    opts.onSessionChange?.(next);
  };

  const buildSessionInfo = (
    sessionId: string,
    token: string,
    authRequired: boolean,
  ): LiveSyncSessionInfo => {
    const qSep = baseUrl.includes('?') ? '&' : '?';
    return {
      sessionId,
      token,
      mcpUrl: `${originBase}/mcp?session=${encodeURIComponent(sessionId)}`,
      wsUrl: `${baseUrl}${qSep}session=${encodeURIComponent(sessionId)}`,
      authRequired,
    };
  };

  const createSessionOnServer = async (
    projectSnapshot?: VeldLuxProject,
  ): Promise<LiveSyncSessionInfo | null> => {
    if (typeof fetch !== 'function') return null;
    try {
      const res = await fetch(`${apiBase}/api/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project: projectSnapshot ?? opts.getInitialProject?.(),
        }),
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as {
        ok?: boolean;
        sessionId?: string;
        token?: string;
      };
      if (!payload.ok || !payload.sessionId || !payload.token) return null;
      writeStoredSession({ sessionId: payload.sessionId, token: payload.token });
      const info = buildSessionInfo(payload.sessionId, payload.token, true);
      setSessionInfo(info);
      return info;
    } catch {
      return null;
    }
  };

  const ensureAuthenticatedSession = async (): Promise<LiveSyncSessionInfo | null> => {
    const saved = readStoredSession();
    if (saved && typeof fetch === 'function') {
      try {
        const verifyRes = await fetch(
          `${apiBase}/api/sessions/${encodeURIComponent(saved.sessionId)}`,
          {
            method: 'GET',
            headers: { authorization: `Bearer ${saved.token}` },
          },
        );
        if (verifyRes.ok) {
          const info = buildSessionInfo(saved.sessionId, saved.token, true);
          setSessionInfo(info);
          return info;
        }
      } catch {
        // Fall through to minting a fresh session
      }
      writeStoredSession(null);
    }
    return createSessionOnServer();
  };

  const sendRaw = (payload: SyncMessage) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const openSocket = (activeSession: LiveSyncSessionInfo | null) => {
    if (closed) return;
    if (retryTimer) {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
    }
    if (ws) {
      try {
        ws.onclose = null;
        ws.close();
      } catch {
        // ignore close failure
      }
      ws = null;
    }
    try {
      const sep = baseUrl.includes('?') ? '&' : '?';
      const authSuffix = activeSession
        ? `&session=${encodeURIComponent(activeSession.sessionId)}&token=${encodeURIComponent(activeSession.token)}&syncFromClient=1`
        : '';
      ws = new WebSocket(`${baseUrl}${sep}clientId=${encodeURIComponent(clientId)}${authSuffix}`);
      ws.onopen = () => {
        onStatus(true);
        if (activeSession && opts.getInitialProject) {
          const initialProj = opts.getInitialProject();
          sendRaw({
            type: 'SYNC_SNAPSHOT',
            originClientId: clientId,
            state: initialProj,
          });
          void pushVenueMeshToSession(activeSession, initialProj.venue.id);
        }
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Partial<SyncMessage>;
          if (msg.type === 'STATE_SYNC' && msg.state) {
            if (msg.originClientId === clientId) return;
            onRemoteState(msg.state);
          }
        } catch {
          // ignore malformed payload
        }
      };
      ws.onclose = (ev) => {
        onStatus(false);
        if (!closed) {
          const authReconnect = Boolean(sessionInfo?.authRequired || ev.code === 4001 || ev.code === 4004);
          if (ev.code === 4004 || ev.code === 4001) {
            writeStoredSession(null);
          }
          retryTimer = window.setTimeout(() => {
            if (authReconnect) {
              void ensureAuthenticatedSession().then((next) => {
                if (next && !closed) openSocket(next);
              });
            } else {
              openSocket(sessionInfo);
            }
          }, 4500);
        }
      };
      ws.onerror = () => {
        onStatus(false);
      };
    } catch {
      onStatus(false);
    }
  };

  let lastUploadedMeshKey = '';

  const pushVenueMeshToSession = async (
    targetSession: LiveSyncSessionInfo | null,
    venueId: string,
    explicitBuffers?: LayerMeshBuffer[] | null,
  ): Promise<boolean> => {
    if (!targetSession?.sessionId || !targetSession.token || typeof fetch !== 'function') {
      return false;
    }
    const buffers = explicitBuffers ?? getVenueMeshBuffers(venueId);
    if (!buffers || buffers.length === 0) return false;
    const totalFloats = buffers.reduce((s, b) => s + b.positions.length, 0);
    const uploadKey = `${targetSession.sessionId}::${venueId}::${buffers.length}::${totalFloats}`;
    if (lastUploadedMeshKey === uploadKey) return true;

    try {
      const binary = encodeVenueMeshBinary(venueId, buffers);
      const res = await fetch(
        `${apiBase}/api/sessions/${encodeURIComponent(targetSession.sessionId)}/venue-mesh`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${targetSession.token}`,
            'content-type': 'application/octet-stream',
          },
          body: binary as unknown as BodyInit,
        },
      );
      if (res.ok) {
        lastUploadedMeshKey = uploadKey;
        return true;
      }
    } catch {
      // Non-fatal: JSON state sync continues even if binary upload is interrupted
    }
    return false;
  };

  const bootstrap = async () => {
    if (closed) return;
    if (typeof fetch === 'function') {
      try {
        const res = await fetch(`${apiBase}/api/health`, { method: 'GET' });
        if (res.ok && !closed) {
          const data = (await res.json()) as {
            ok?: boolean;
            mcpHttpPath?: string;
            authRequired?: boolean;
          };
          if (data?.ok && data?.mcpHttpPath && !closed) {
            if (data.authRequired) {
              const info = await ensureAuthenticatedSession();
              if (info && !closed) {
                openSocket(info);
              }
            } else {
              setSessionInfo(null);
              openSocket(null);
            }
            return;
          }
        }
      } catch {
        // Fallback below for local dev when bridge starts slightly later
      }
    }
    if (hostImmediate && !closed) {
      openSocket(null);
    }
  };

  if (opts.baseUrl && hostImmediate && typeof fetch !== 'function') {
    openSocket(null);
  } else if (explicitAuto !== false) {
    void bootstrap();
  }

  return {
    clientId,
    getSessionInfo() {
      return sessionInfo;
    },
    getAuthHeaders(): Record<string, string> {
      if (!sessionInfo?.token) return {};
      return {
        authorization: `Bearer ${sessionInfo.token}`,
        'x-veldlux-session': sessionInfo.sessionId,
      };
    },
    syncSnapshot(state: VeldLuxProject) {
      sendRaw({ type: 'SYNC_SNAPSHOT', originClientId: clientId, state });
      void pushVenueMeshToSession(sessionInfo, state.venue.id);
    },
    uploadVenueMesh(venueId: string, buffers?: LayerMeshBuffer[] | null) {
      return pushVenueMeshToSession(sessionInfo, venueId, buffers);
    },
    async rotateToken() {
      if (!sessionInfo || typeof fetch !== 'function') return sessionInfo;
      try {
        const res = await fetch(
          `${apiBase}/api/sessions/${encodeURIComponent(sessionInfo.sessionId)}/rotate-token`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${sessionInfo.token}` },
          },
        );
        if (!res.ok) return null;
        const payload = (await res.json()) as { ok?: boolean; token?: string };
        if (!payload.ok || !payload.token) return null;
        writeStoredSession({ sessionId: sessionInfo.sessionId, token: payload.token });
        const nextInfo = buildSessionInfo(sessionInfo.sessionId, payload.token, true);
        setSessionInfo(nextInfo);
        openSocket(nextInfo);
        return nextInfo;
      } catch {
        return null;
      }
    },
    async createNewSession(projectSnapshot?: VeldLuxProject) {
      const nextInfo = await createSessionOnServer(projectSnapshot);
      if (nextInfo && !closed) {
        openSocket(nextInfo);
      }
      return nextInfo;
    },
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
