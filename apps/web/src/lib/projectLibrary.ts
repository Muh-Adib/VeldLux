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
import { broadcastCrossTabEvent, withCoordinationLock } from './crossTabCoordinator';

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
  summary?: string;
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
  return withCoordinationLock(
    'saveProject',
    async () => {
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
      const existing = await new Promise<ProjectRecord | undefined>((resolve, reject) => {
        const r = store.get(id);
        r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
        r.onerror = () => reject(r.error);
      }).catch((err) => {
        db.close();
        throw toStorageError(err, 'projectStore.get');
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
      broadcastCrossTabEvent({ kind: 'project-changed', projectId: id });
      const { snapshot: _s, ...meta } = rec;
      return meta;
    },
    { requireLock: false },
  );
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

/** List all saved project snapshots + version snapshots (for reference safety checks). */
export async function listSavedProjectSnapshots(): Promise<
  Array<{ id: string; name: string; snapshot: unknown }>
> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE, VERSIONS], 'readonly');
    const projectsReq = tx.objectStore(STORE).getAll();
    const versionsReq = tx.objectStore(VERSIONS).getAll();
    const [projects, versions] = await Promise.all([
      new Promise<ProjectRecord[]>((resolve, reject) => {
        projectsReq.onsuccess = () => resolve((projectsReq.result as ProjectRecord[]) ?? []);
        projectsReq.onerror = () => reject(projectsReq.error);
      }),
      new Promise<ProjectVersionRecord[]>((resolve, reject) => {
        versionsReq.onsuccess = () => resolve((versionsReq.result as ProjectVersionRecord[]) ?? []);
        versionsReq.onerror = () => reject(versionsReq.error);
      }),
    ]);
    const nameById = new Map(projects.map((p) => [p.id, p.name]));
    return [
      ...projects.map((r) => ({ id: r.id, name: r.name, snapshot: r.snapshot })),
      ...versions.map((v) => ({
        id: `${v.projectId}@${v.id}`,
        name: `${nameById.get(v.projectId) ?? v.projectId} (versi: ${v.label})`,
        snapshot: v.snapshot,
      })),
    ];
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
  return withCoordinationLock(
    'renameProject',
    async () => {
      const trimmed = name.trim();
      if (!trimmed) {
        throw new ProjectStorageError('renameProject: name must not be blank', 'invalid');
      }
      const db = await openDb();
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const existing = await new Promise<ProjectRecord | undefined>((resolve, reject) => {
        const r = store.get(id);
        r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
        r.onerror = () => reject(r.error);
      }).catch((err) => {
        db.close();
        throw toStorageError(err, 'projectStore.get');
      });
      if (existing) {
        const inner = existing.snapshot as Record<string, unknown> | null;
        store.put({
          ...existing,
          name: trimmed,
          updatedAt: Date.now(),
          // F-04 fix: keep snapshot.name in sync with the record name.
          snapshot:
            inner && typeof inner === 'object' ? { ...inner, name: trimmed } : inner,
        });
      }
      try {
        await txDone(tx);
      } catch (err) {
        db.close();
        throw toStorageError(err, 'renameProject');
      }
      db.close();
      broadcastCrossTabEvent({ kind: 'project-changed', projectId: id });
    },
    { requireLock: false },
  );
}

/** Delete a saved project (project record only; versions are GC'd too). */
export async function deleteProject(id: string): Promise<void> {
  return withCoordinationLock(
    'deleteProject',
    async () => {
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
      broadcastCrossTabEvent({ kind: 'project-changed', projectId: id });
    },
    { requireLock: false },
  );
}

// ---------------------------------------------------------------------------
// F-04 version history (veldlux-projects v2 `versions` store)
// ---------------------------------------------------------------------------

let versionCounter = 0;

function makeVersionId(projectId: string, now: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${projectId}:${now}:${versionCounter++}:${rand}`;
}

/**
 * Append a version snapshot for a project. Versions are immutable; each call
 * creates a new record. `label` is a human-readable version name.
 */
export async function saveProjectVersion(
  projectId: string,
  label: string,
  snapshot: unknown,
  summary?: string,
): Promise<ProjectVersionRecord> {
  return withCoordinationLock(
    'saveProjectVersion',
    async () => {
      const validation = validateProjectSnapshot(snapshot);
      if (!validation.ok) {
        throw new ProjectStorageError(
          `saveProjectVersion rejected invalid snapshot: ${validation.reason}`,
          'invalid',
        );
      }
      const db = await openDb();
      const tx = db.transaction(VERSIONS, 'readwrite');
      const now = Date.now();
      const rec: ProjectVersionRecord = {
        id: makeVersionId(projectId, now),
        projectId,
        label,
        summary,
        savedAt: now,
        snapshot,
      };
      tx.objectStore(VERSIONS).add(rec);
      try {
        await txDone(tx);
      } catch (err) {
        db.close();
        throw toStorageError(err, 'saveProjectVersion');
      }
      db.close();
      broadcastCrossTabEvent({ kind: 'version-changed', projectId });
      return rec;
    },
    { requireLock: false },
  );
}

/**
 * Atomically save the project record AND append a version snapshot in a single
 * readwrite transaction (`[STORE, VERSIONS]`). If either write fails or aborts,
 * both roll back together.
 */
export async function saveProjectWithVersion(
  id: string,
  name: string,
  snapshot: unknown,
  label: string,
  summary?: string,
): Promise<{ meta: ProjectRecordMeta; version: ProjectVersionRecord }> {
  return withCoordinationLock(
    'saveProjectWithVersion',
    async () => {
      const validation = validateProjectSnapshot(snapshot);
      if (!validation.ok) {
        throw new ProjectStorageError(
          `saveProjectWithVersion rejected invalid snapshot: ${validation.reason}`,
          'invalid',
        );
      }
      const db = await openDb();
      const tx = db.transaction([STORE, VERSIONS], 'readwrite');
      const store = tx.objectStore(STORE);
      const versions = tx.objectStore(VERSIONS);
      const existing = await new Promise<ProjectRecord | undefined>((resolve, reject) => {
        const r = store.get(id);
        r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
        r.onerror = () => reject(r.error);
      }).catch((err) => {
        db.close();
        throw toStorageError(err, 'saveProjectWithVersion');
      });
      const now = Date.now();
      const rec: ProjectRecord = {
        id,
        name,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        snapshot,
      };
      const version: ProjectVersionRecord = {
        id: makeVersionId(id, now),
        projectId: id,
        label,
        summary,
        savedAt: now,
        snapshot,
      };
      store.put(rec);
      versions.add(version);
      try {
        await txDone(tx);
      } catch (err) {
        db.close();
        throw toStorageError(err, 'saveProjectWithVersion');
      }
      db.close();
      broadcastCrossTabEvent({ kind: 'project-changed', projectId: id });
      broadcastCrossTabEvent({ kind: 'version-changed', projectId: id });
      const { snapshot: _s, ...meta } = rec;
      return { meta, version };
    },
    { requireLock: false },
  );
}

/**
 * Restore a historical version by creating a NEW version entry (never
 * overwriting history) and updating the active project record atomically.
 */
export async function restoreProjectVersion(
  projectId: string,
  versionId: string,
): Promise<{ project: ProjectRecord; restoredVersion: ProjectVersionRecord }> {
  return withCoordinationLock(
    'restoreProjectVersion',
    async () => {
      const db = await openDb();
      const tx = db.transaction([STORE, VERSIONS], 'readwrite');
      const store = tx.objectStore(STORE);
      const versions = tx.objectStore(VERSIONS);

      const [existingProject, targetVersion] = await Promise.all([
        new Promise<ProjectRecord | undefined>((resolve, reject) => {
          const r = store.get(projectId);
          r.onsuccess = () => resolve(r.result as ProjectRecord | undefined);
          r.onerror = () => reject(r.error);
        }),
        new Promise<ProjectVersionRecord | undefined>((resolve, reject) => {
          const r = versions.get(versionId);
          r.onsuccess = () => resolve(r.result as ProjectVersionRecord | undefined);
          r.onerror = () => reject(r.error);
        }),
      ]);

      if (!targetVersion || targetVersion.projectId !== projectId) {
        tx.abort();
        db.close();
        throw new ProjectStorageError(
          `restoreProjectVersion: version ${versionId} not found for project ${projectId}`,
          'invalid',
        );
      }

      const validation = validateProjectSnapshot(targetVersion.snapshot);
      if (!validation.ok) {
        tx.abort();
        db.close();
        throw new ProjectStorageError(
          `restoreProjectVersion rejected corrupt version snapshot: ${validation.reason}`,
          'invalid',
        );
      }

      const now = Date.now();
      const snapObj = targetVersion.snapshot as Record<string, unknown>;
      const projectName =
        existingProject?.name ??
        (typeof snapObj.name === 'string' && snapObj.name.trim()
          ? snapObj.name.trim()
          : fallbackProjectName(snapObj, projectId));
      const restoredSnap = {
        ...snapObj,
        id: projectId,
        name: projectName,
      };
      const updatedProject: ProjectRecord = {
        id: projectId,
        name: projectName,
        createdAt: existingProject?.createdAt ?? now,
        updatedAt: now,
        snapshot: restoredSnap,
      };
      const newVersion: ProjectVersionRecord = {
        id: makeVersionId(projectId, now),
        projectId,
        label: `Restore: ${targetVersion.label}`,
        summary: `Dipulihkan dari versi "${targetVersion.label}"`,
        savedAt: now,
        snapshot: restoredSnap,
      };

      store.put(updatedProject);
      versions.add(newVersion);
      try {
        await txDone(tx);
      } catch (err) {
        db.close();
        throw toStorageError(err, 'restoreProjectVersion');
      }
      db.close();
      broadcastCrossTabEvent({ kind: 'project-changed', projectId });
      broadcastCrossTabEvent({ kind: 'version-changed', projectId });
      return { project: updatedProject, restoredVersion: newVersion };
    },
    { requireLock: false },
  );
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

/** Load all version snapshots across all projects (for media reference safety checks). */
export async function listAllProjectVersionSnapshots(): Promise<
  Array<{ id: string; projectId: string; label: string; snapshot: unknown }>
> {
  const db = await openDb();
  const tx = db.transaction(VERSIONS, 'readonly');
  const req = tx.objectStore(VERSIONS).getAll();
  const recs = await new Promise<ProjectVersionRecord[]>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as ProjectVersionRecord[]);
    req.onerror = () => reject(req.error);
  }).catch((err) => {
    db.close();
    throw toStorageError(err, 'listAllProjectVersionSnapshots');
  });
  db.close();
  return recs.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    label: r.label,
    snapshot: r.snapshot,
  }));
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
 * Save a snapshot as a brand-new independent project ("Save As…").
 * Updates `snapshot.id` and `snapshot.name` so the copy is self-consistent
 * and never mutates the source project.
 */
export async function saveSnapshotAs(
  newId: string,
  newName: string,
  snapshot: unknown,
  label = 'Save As',
): Promise<{ meta: ProjectRecordMeta; version: ProjectVersionRecord }> {
  const trimmed = newName.trim();
  if (!trimmed) {
    throw new ProjectStorageError('saveSnapshotAs: name must not be blank', 'invalid');
  }
  const validation = validateProjectSnapshot(snapshot);
  if (!validation.ok) {
    throw new ProjectStorageError(
      `saveSnapshotAs rejected invalid snapshot: ${validation.reason}`,
      'invalid',
    );
  }
  const cloned = {
    ...(snapshot as Record<string, unknown>),
    id: newId,
    name: trimmed,
  };
  return saveProjectWithVersion(newId, trimmed, cloned, label, `Salinan proyek "${trimmed}"`);
}

/**
 * Duplicate a saved project under a new id ("Save As…"). Copies the source
 * snapshot, gives the copy the provided id/name, and records it as a fresh
 * project (new createdAt) with an initial version.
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
  const { meta } = await saveSnapshotAs(newId, newName, source.snapshot);
  return meta;
}
