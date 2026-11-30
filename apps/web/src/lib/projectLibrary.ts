/**
 * ProjectLibrary — persistent multi-project store for VeldLux Studio.
 *
 * Mirrors FieldLux's cloud Projects modal, implemented locally (IndexedDB)
 * so projects survive reload and can be listed/renamed/deleted.
 * Schema researched in docs/research/BROWSER-MEDIA-PERSISTENCE.md.
 *
 * db: 'veldlux-projects' v1
 *   store 'projects' (keyPath 'id'):
 *     { id, name, updatedAt, createdAt, snapshot: VeldLuxProject (JSON) }
 */

const DB_NAME = 'veldlux-projects';
const DB_VERSION = 1;
const STORE = 'projects';

export interface ProjectRecordMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectRecord extends ProjectRecordMeta {
  snapshot: unknown;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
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

/** Save (upsert) a project snapshot under a stable id. */
export async function saveProject(
  id: string,
  name: string,
  snapshot: unknown,
): Promise<ProjectRecordMeta> {
  const db = await openDb();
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
  await txDone(tx);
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

/** Load a full project snapshot by id. */
export async function loadProject(id: string): Promise<ProjectRecord | null> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).get(id);
  const rec = await new Promise<ProjectRecord | undefined>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as ProjectRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rec ?? null;
}

/** Rename a saved project without touching its snapshot. */
export async function renameProject(id: string, name: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const existing = await new Promise<ProjectRecord | undefined>((resolve) => {
    const r = store.get(id);
    r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
  });
  if (existing) {
    store.put({ ...existing, name, updatedAt: Date.now() });
  }
  await txDone(tx);
  db.close();
}

/** Delete a saved project. */
export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
  db.close();
}
