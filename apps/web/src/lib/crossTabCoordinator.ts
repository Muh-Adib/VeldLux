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

/**
 * Explicit lock ownership context (senior-review P1 #4).
 * A global counter treats two INDEPENDENT async operations started inside one
 * another's async window as "nested" and lets them run unlocked. Instead, an
 * operation that already holds the real Web Lock (or the tab-local mutex)
 * passes its own `LockContext` down; only calls that present the SAME live
 * token are treated as nested. Everything else queues.
 */
export interface LockContext {
  readonly token: symbol;
}

const currentContexts = new Set<LockContext>();

let tabMutex: Promise<void> = Promise.resolve();

function getDefaultLocks(): LockManagerLike | null {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks as unknown as LockManagerLike;
  }
  return null;
}

/**
 * Runs `fn` under an exclusive cross-tab coordination lock (`navigator.locks`).
 *
 * Nesting rule: `ctx` (returned via fn's argument) MUST be threaded into nested
 * store calls — a call that receives the SAME live `LockContext` runs inline
 * (re-entrant); anything else waits on the real lock.
 *
 * `requireLock: true` (delete / permanent GC) fails CLOSED with
 * `CoordinationLockError` when Web Locks is missing or acquisition fails.
 */
export async function withCoordinationLock<T>(
  operation: string,
  fn: (ctx: LockContext) => Promise<T>,
  opts?: {
    requireLock?: boolean;
    locks?: LockManagerLike | null;
    /** Present the context returned by an enclosing withCoordinationLock to run inline. */
    ctx?: LockContext;
  },
): Promise<T> {
  const parent = opts?.ctx;
  if (parent && currentContexts.has(parent)) {
    // Genuine nested call: the enclosing operation already holds the real lock.
    return fn(parent);
  }

  const requireLock = opts?.requireLock ?? false;
  const locks = opts && opts.locks !== undefined ? opts.locks : getDefaultLocks();

  if (!locks) {
    if (requireLock) {
      throw new CoordinationLockError(
        `${operation}: Web Locks API tidak tersedia di browser ini. Operasi berisiko dibatalkan demi keamanan data lintas tab.`,
        'unavailable',
      );
    }
    // Non-destructive fallback: serialize within this tab via a real promise chain.
    const run = tabMutex.then(async () => {
      const ctx: LockContext = { token: Symbol(operation) };
      currentContexts.add(ctx);
      try {
        return await fn(ctx);
      } finally {
        currentContexts.delete(ctx);
      }
    });
    tabMutex = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  // P2 (storage-integrity review): errors thrown by the LOCKED BODY (quota,
  // conflict, corrupt, abort — typed ProjectStorageError/MediaStorageError/
  // projectValidation errors) must keep their class and `kind`. Only failures
  // of the lock acquisition/release itself are rewrapped as
  // CoordinationLockError. `bodySettled` distinguishes the two: the callback
  // sets it in its own finally BEFORE control returns to the lock manager, so
  // anything thrown after it (lock manager release/release failures) rewraps,
  // while anything that never reached the callback's finally propagates as-is.
  let bodySettled = false;
  let bodyThrew = false;
  let bodyError: unknown = null;
  try {
    return await locks.request(COORDINATION_LOCK_NAME, { mode: 'exclusive' }, async () => {
      const ctx: LockContext = { token: Symbol(operation) };
      currentContexts.add(ctx);
      try {
        return await fn(ctx);
      } catch (bodyErr) {
        // The body threw: capture the original error and flag it BEFORE the
        // finally, so the outer catch preserves the typed error instead of
        // rewrapping it as a lock failure. Re-throwing inside the lock
        // callback makes the Web Locks request itself reject with our marker,
        // which the outer catch translates back to the captured error.
        bodyThrew = true;
        bodyError = bodyErr;
        throw new Error('__VLX_BODY_THROW__');
      } finally {
        currentContexts.delete(ctx);
        bodySettled = true;
      }
    });
  } catch (err) {
    if (err instanceof CoordinationLockError) throw err;
    if (bodyThrew) {
      // The callback body threw — rethrow the captured original typed error
      // (quota/conflict/corrupt/...), never the marker, never a rewrap.
      throw bodyError;
    }
    // The callback completed (or never ran); the failure came from the lock
    // acquisition/release itself — a genuine lock-boundary failure.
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
}export type ReadOtherTabsResult =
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
 *
 * Senior-review P1 #5: TTL alone does NOT prove a tab is dead — a suspended /
 * throttled background tab stops its heartbeat but its project is still open
 * and its references still matter. Therefore:
 * - Young (< TTL): treated ALIVE and protected.
 * - Stale (TTL .. 3xTTL): treated as UNVERIFIABLE — caller decides; the
 *   delete guard treats it as still-referencing (fail-safe), and presence
 *   is NOT removed.
 * - Very stale (> 3xTTL): almost certainly dead; STILL returned to the
 *   caller as protected references (a crash may have lost the heartbeat
 *   long before the process died). The read itself is side-effect free —
 *   stale records are only removed by explicit clear/publish, never during
 *   a protective read (the delete guard reads twice).
 * Only an explicit `clearTabPresence` (unload/terminate) removes protection.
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
      // VERY stale (> 3x TTL): almost certainly a dead/crashed tab, but it is
      // STILL returned as a protected reference. P2 (storage-integrity review):
      // this read path must be SIDE-EFFECT FREE — the delete guard reads
      // presence twice, and deleting the record here made the second read lose
      // a very-stale tab's media references (its asset could then be deleted
      // even though that tab still had the project open). Housekeeping of
      // truly dead records happens in explicit clearTabPresence /
      // publishTabPresence overwrites, never during a protective read.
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
