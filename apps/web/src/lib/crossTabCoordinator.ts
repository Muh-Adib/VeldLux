import type { VeldLuxProject } from '@veldlux/core';

export const COORDINATION_LOCK_NAME = 'veldlux:media-project-coordination';
export const SYNC_CHANNEL_NAME = 'veldlux:sync-channel';
export const TAB_PRESENCE_PREFIX = 'veldlux:tab-presence:';
export const TAB_PRESENCE_TTL_MS = 20_000;

const currentTabId = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function getTabId(): string {
  return currentTabId;
}

export class CoordinationLockError extends Error {
  constructor(
    message: string,
    readonly kind: 'unavailable' | 'failed',
  ) {
    super(message);
    this.name = 'CoordinationLockError';
  }
}

export interface LockManagerLike {
  request<T>(name: string, options: { mode?: 'exclusive' | 'shared' }, callback: () => Promise<T>): Promise<T>;
}

let activeLockDepth = 0;
let inTabTail: Promise<void> = Promise.resolve();

function getDefaultLocks(): LockManagerLike | null {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks as unknown as LockManagerLike;
  }
  return null;
}

/**
 * Runs `fn` under an exclusive cross-tab coordination lock (`navigator.locks`).
 * Re-entrant within the same tab when already holding the lock so nested
 * guard -> store calls do not self-deadlock.
 *
 * When `requireLock` is true (default for delete / permanent GC), missing or
 * failing Web Locks fails CLOSED by throwing `CoordinationLockError`.
 */
export async function withCoordinationLock<T>(
  operation: string,
  fn: () => Promise<T>,
  opts?: {
    requireLock?: boolean;
    locks?: LockManagerLike | null;
  },
): Promise<T> {
  if (activeLockDepth > 0) {
    activeLockDepth++;
    try {
      return await fn();
    } finally {
      activeLockDepth--;
    }
  }

  const requireLock = opts?.requireLock ?? false;
  const locks = opts && 'locks' in opts ? opts.locks : getDefaultLocks();

  if (!locks) {
    if (requireLock) {
      throw new CoordinationLockError(
        `${operation}: Web Locks API tidak tersedia di browser ini. Operasi berisiko dibatalkan demi keamanan data lintas tab.`,
        'unavailable',
      );
    }
    // Non-destructive fallback: serialize within this tab
    const run = inTabTail.then(async () => {
      activeLockDepth++;
      try {
        return await fn();
      } finally {
        activeLockDepth--;
      }
    });
    inTabTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  try {
    return await locks.request(COORDINATION_LOCK_NAME, { mode: 'exclusive' }, async () => {
      activeLockDepth++;
      try {
        return await fn();
      } finally {
        activeLockDepth--;
      }
    });
  } catch (err) {
    if (err instanceof CoordinationLockError) throw err;
    throw new CoordinationLockError(
      `${operation}: gagal memperoleh lock koordinasi lintas tab (${err instanceof Error ? err.message : String(err)}).`,
      'failed',
    );
  }
}

export interface TabPresenceStorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TabPresenceRecord {
  tabId: string;
  updatedAt: number;
  projectId: string;
  projectName: string;
  revision: number;
  snapshot: VeldLuxProject;
}

export type ReadOtherTabsResult =
  | { ok: true; tabs: TabPresenceRecord[] }
  | { ok: false; error: string };

function getDefaultStorage(): TabPresenceStorageLike | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function publishTabPresence(
  project: VeldLuxProject,
  storage: TabPresenceStorageLike | null = getDefaultStorage(),
  now = Date.now(),
  tabId = currentTabId,
): void {
  if (!storage) return;
  try {
    const record: TabPresenceRecord = {
      tabId,
      updatedAt: now,
      projectId: project.id,
      projectName: project.name,
      revision: project.revision ?? 0,
      snapshot: project,
    };
    storage.setItem(`${TAB_PRESENCE_PREFIX}${tabId}`, JSON.stringify(record));
  } catch {
    // Best-effort heartbeat; quota/storage errors are surfaced by save/delete guards
  }
}

export function clearTabPresence(
  storage: TabPresenceStorageLike | null = getDefaultStorage(),
  tabId = currentTabId,
): void {
  if (!storage) return;
  try {
    storage.removeItem(`${TAB_PRESENCE_PREFIX}${tabId}`);
  } catch {
    // ignore on unload
  }
}

/**
 * Reads active project snapshots from all other open tabs.
 * Fails closed (`ok: false`) if storage is unavailable or any active entry
 * cannot be read or parsed, so media deletion never proceeds blind.
 */
export function readActiveOtherTabs(
  storage: TabPresenceStorageLike | null = getDefaultStorage(),
  now = Date.now(),
  selfTabId = currentTabId,
): ReadOtherTabsResult {
  if (!storage) {
    return {
      ok: false,
      error: 'localStorage tidak tersedia untuk memeriksa tab browser lain.',
    };
  }
  const tabs: TabPresenceRecord[] = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(TAB_PRESENCE_PREFIX)) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      if (k === `${TAB_PRESENCE_PREFIX}${selfTabId}`) continue;
      const raw = storage.getItem(k);
      if (!raw) continue;
      let parsed: TabPresenceRecord;
      try {
        parsed = JSON.parse(raw) as TabPresenceRecord;
      } catch {
        return {
          ok: false,
          error: `Data tab lain (${k}) rusak/tidak dapat di-parse.`,
        };
      }
      if (typeof parsed?.updatedAt !== 'number' || !parsed.snapshot) {
        return {
          ok: false,
          error: `Format presence tab lain (${k}) tidak valid.`,
        };
      }
      if (now - parsed.updatedAt > TAB_PRESENCE_TTL_MS) {
        // Dead/stale tab; clean up if very old (> 3x TTL)
        if (now - parsed.updatedAt > TAB_PRESENCE_TTL_MS * 3) {
          try {
            storage.removeItem(k);
          } catch {
            // ignore cleanup failure
          }
        }
        continue;
      }
      tabs.push(parsed);
    }
    return { ok: true, tabs };
  } catch (err) {
    return {
      ok: false,
      error: `Gagal membaca status tab lain (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}

export type CrossTabEvent = {
  kind: 'media-changed' | 'project-changed' | 'version-changed';
  originTabId: string;
  assetId?: string;
  projectId?: string;
  ts: number;
};

export function broadcastCrossTabEvent(
  event: Omit<CrossTabEvent, 'originTabId' | 'ts'>,
  originTabId = currentTabId,
): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    const payload: CrossTabEvent = {
      ...event,
      originTabId,
      ts: Date.now(),
    };
    ch.postMessage(payload);
    ch.close();
  } catch {
    // BroadcastChannel is notification-only; ignore errors
  }
}

export function subscribeCrossTabEvents(
  onEvent: (event: CrossTabEvent) => void,
  selfTabId = currentTabId,
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.onmessage = (ev: MessageEvent<CrossTabEvent>) => {
      const data = ev.data;
      if (!data || data.originTabId === selfTabId) return;
      onEvent(data);
    };
  } catch {
    return () => undefined;
  }
  return () => {
    try {
      ch?.close();
    } catch {
      // ignore
    }
  };
}
