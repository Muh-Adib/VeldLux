/**
 * ProjectLibrary — persistent multi-project store for VeldLux Studio.
 *
 * Mirrors FieldLux's cloud Projects modal, implemented locally (IndexedDB)
 * so projects survive reload and can be listed/renamed/deleted.
 * Schema researched in docs/research/BROWSER-MEDIA-PERSISTENCE.md.
 *
 * db: 'veldlux-projects' v2 (F-04)
 *   store 'projects' (keyPath 'id'):
 *     { id, name, updatedAt, createdAt, snapshot: VeldLuxProject (JSON) }
 *   store 'versions' (keyPath 'id', index 'projectId'):
 *     { id, projectId, label, savedAt, snapshot: VeldLuxProject (JSON) }
 *
 * v1 → v2 migration: opening a v1 database with version 2 creates the
 * `versions` store in-place; existing `projects` records are untouched so
 * legacy snapshots keep loading.
 */

import { fallbackProjectName, validateProjectSnapshot } from './projectValidation';

const DB_NAME = 'veldlux-projects';
const DB_VERSION = 2;
const STORE = 'projects';
const VERSIONS = 'versions';

export interface ProjectRecordMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectRecord extends ProjectRecordMeta {
  snapshot: unknown;
}

export interface ProjectVersionRecord {
  id: string;
  projectId: string;
  label: string;
  savedAt: number;
  snapshot: unknown;
}

export class ProjectStorageError extends Error {
  constructor(message: string, readonly kind: 'quota' | 'aborted' | 'invalid') {
    super(message);
    this.name = 'ProjectStorageError';
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(VERSIONS)) {
        const versions = db.createObjectStore(VERSIONS, { keyPath: 'id' });
        versions.createIndex('projectId', 'projectId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** Map raw IDB failures to typed ProjectStorageError (quota / abort). */
function toStorageError(err: unknown, context: string): ProjectStorageError {
  const domErr = err as { name?: string } | null | undefined;
  if (domErr?.name === 'QuotaExceededError') {
    return new ProjectStorageError(`${context}: storage quota exceeded`, 'quota');
  }
  if (domErr?.name === 'AbortError') {
    return new ProjectStorageError(`${context}: transaction aborted`, 'aborted');
  }
  return new ProjectStorageError(
    `${context}: ${err instanceof Error ? err.message : String(err)}`,
    'aborted',
  );
}

/** Save (upsert) a project snapshot under a stable id. */
export async function saveProject(
  id: string,
  name: string,
  snapshot: unknown,
): Promise<ProjectRecordMeta> {
  const validation = validateProjectSnapshot(snapshot);
  if (!validation.ok) {
    throw new ProjectStorageError(
      `saveProject rejected invalid snapshot: ${validation.reason}`,
      'invalid',
    );
  }
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch (err) {
    throw toStorageError(err, 'openDb');
  }
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const existing = await new Promise<ProjectRecord | undefined>((resolve) => {
    const r = store.get(id);
    r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
  });
  const rec: ProjectRecord = {
    id,
    name,
    createdAt: existing?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    snapshot,
  };
  store.put(rec);
  try {
    await txDone(tx);
  } catch (err) {
    db.close();
    throw toStorageError(err, 'saveProject');
  }
  db.close();
  const { snapshot: _s, ...meta } = rec;
  return meta;
}

/** List all saved projects (metadata only, newest first). */
export async function listProjects(): Promise<ProjectRecordMeta[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).getAll();
  const recs = await new Promise<ProjectRecord[]>((resolve, reject) => {
    req.onsuccess = () => resolve((req.result as ProjectRecord[]) ?? []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return recs
    .map(({ snapshot: _s, ...meta }) => meta)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** List all saved project snapshots (for reference safety checks). */
export async function listSavedProjectSnapshots(): Promise<
  Array<{ id: string; name: string; snapshot: unknown }>
> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    const recs = await new Promise<ProjectRecord[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as ProjectRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    return recs.map((r) => ({ id: r.id, name: r.name, snapshot: r.snapshot }));
  } finally {
    db.close();
  }
}

/** Load a full project snapshot by id, with snapshot validation on load. */
export async function loadProject(id: string): Promise<ProjectRecord | null> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).get(id);
  const rec = await new Promise<ProjectRecord | undefined>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as ProjectRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!rec) return null;
  if (!validateProjectSnapshot(rec.snapshot).ok) {
    // Legacy v1 records may lack a usable snapshot.name; patch it from id
    // so downstream UI keeps a stable label instead of crashing.
    rec.snapshot = {
      ...(rec.snapshot as Record<string, unknown> | null),
      name: fallbackProjectName(rec.snapshot, rec.id),
    };
  }
  return rec;
}

/** Rename a saved project and sync the name inside its snapshot payload. */
export async function renameProject(id: string, name: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const existing = await new Promise<ProjectRecord | undefined>((resolve) => {
    const r = store.get(id);
    r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
  });
  if (existing) {
    const inner = existing.snapshot as Record<string, unknown> | null;
    store.put({
      ...existing,
      name,
      updatedAt: Date.now(),
      // F-04 fix: keep snapshot.name in sync with the record name.
      snapshot:
        inner && typeof inner === 'object' ? { ...inner, name } : inner,
    });
  }
  try {
    await txDone(tx);
  } catch (err) {
    db.close();
    throw toStorageError(err, 'renameProject');
  }
  db.close();
}

/** Delete a saved project (project record only; versions are GC'd too). */
export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE, VERSIONS], 'readwrite');
  tx.objectStore(STORE).delete(id);
  const versions = tx.objectStore(VERSIONS);
  const idx = versions.index('projectId');
  const req = idx.openCursor(IDBKeyRange.only(id));
  req.onsuccess = () => {
    const cursor = req.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
  try {
    await txDone(tx);
  } catch (err) {
    db.close();
    throw toStorageError(err, 'deleteProject');
  }
  db.close();
}

// ---------------------------------------------------------------------------
// F-04 version history (veldlux-projects v2 `versions` store)
// ---------------------------------------------------------------------------

let versionCounter = 0;

/**
 * Append a version snapshot for a project. Versions are immutable; each call
 * creates a new record. `label` is a human-readable version name.
 */
export async function saveProjectVersion(
  projectId: string,
  label: string,
  snapshot: unknown,
): Promise<ProjectVersionRecord> {
  const validation = validateProjectSnapshot(snapshot);
  if (!validation.ok) {
    throw new ProjectStorageError(
      `saveProjectVersion rejected invalid snapshot: ${validation.reason}`,
      'invalid',
    );
  }
  const db = await openDb();
  const tx = db.transaction(VERSIONS, 'readwrite');
  const rec: ProjectVersionRecord = {
    id: `${projectId}:${Date.now()}:${versionCounter++}`,
    projectId,
    label,
    savedAt: Date.now(),
    snapshot,
  };
  tx.objectStore(VERSIONS).put(rec);
  try {
    await txDone(tx);
  } catch (err) {
    db.close();
    throw toStorageError(err, 'saveProjectVersion');
  }
  db.close();
  return rec;
}

/** List versions of a project, newest first (snapshot stripped). */
export async function listProjectVersions(
  projectId: string,
): Promise<Array<Omit<ProjectVersionRecord, 'snapshot'>>> {
  const db = await openDb();
  const tx = db.transaction(VERSIONS, 'readonly');
  const idx = tx.objectStore(VERSIONS).index('projectId');
  const req = idx.openCursor(IDBKeyRange.only(projectId));
  const recs = await new Promise<ProjectVersionRecord[]>((resolve, reject) => {
    const out: ProjectVersionRecord[] = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        out.push(cursor.value as ProjectVersionRecord);
        cursor.continue();
      } else {
        resolve(out);
      }
    };
    req.onerror = () => reject(req.error);
  });
  db.close();
  return recs
    .sort((a, b) => b.savedAt - a.savedAt)
    .map(({ snapshot: _s, ...meta }) => meta);
}

/** Load a specific version's snapshot by version id. */
export async function loadProjectVersion(
  versionId: string,
): Promise<ProjectVersionRecord | null> {
  const db = await openDb();
  const tx = db.transaction(VERSIONS, 'readonly');
  const req = tx.objectStore(VERSIONS).get(versionId);
  const rec = await new Promise<ProjectVersionRecord | undefined>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as ProjectVersionRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rec ?? null;
}

/**
 * Duplicate a saved project under a new id ("Save As…"). Copies the source
 * snapshot, gives the copy the provided name, and records it as a fresh
 * project (new createdAt).
 */
export async function saveProjectAs(
  sourceId: string,
  newId: string,
  newName: string,
): Promise<ProjectRecordMeta> {
  const source = await loadProject(sourceId);
  if (!source) {
    throw new ProjectStorageError(`saveProjectAs: source ${sourceId} not found`, 'invalid');
  }
  return saveProject(newId, newName, source.snapshot);
}
