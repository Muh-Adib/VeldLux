/**
 * Unified Scene Items — one read/write seam over the three placeable equipment
 * collections that used to be managed separately:
 *   - `project.projectors`  (ProjectorHead)
 *   - `project.fixtures`    (StageFixture: lighting, fog/hazer atmosphere, audio, DMX)
 *   - `project.ledWalls`    (LedWallGroup)
 *
 * Storage stays per-kind (no schema change, lossless .flx.json). This module only
 * adds a shared `SceneItem` view plus per-kind adapters so list, rename,
 * duplicate, delete, lock/hide and grouping behave identically for every kind.
 * ProjectStore reducer commands (RENAME_SCENE_ITEM, DUPLICATE_SCENE_ITEMS,
 * DELETE_SCENE_ITEMS, SET_SCENE_ITEM_FLAGS, SET_SCENE_ITEMS_GROUP) build on it.
 */
import type { LedWallGroup, ProjectorHead, StageFixture, Vec3, VeldLuxProject } from './types';

export type SceneItemKind = 'projector' | 'fixture' | 'led-wall';

export interface SceneItem {
  id: string;
  kind: SceneItemKind;
  /** Fixture kind (e.g. 'led-par', 'fog-machine'), or 'projector' / 'led-wall'. */
  subKind: string;
  name: string;
  /** World-space anchor in meters (projector/fixture position, LED wall origin). */
  position: Vec3;
  /** ScreenGroup id, '' when independent. */
  groupId: string;
  locked: boolean;
  hidden: boolean;
  power: boolean;
}

/** Default X offset (meters) applied to duplicated items so copies never overlap. */
export const SCENE_ITEM_DUPLICATE_OFFSET_M = 0.6;

function fromProjector(p: ProjectorHead): SceneItem {
  return {
    id: p.id,
    kind: 'projector',
    subKind: 'projector',
    name: p.name,
    position: p.position,
    groupId: p.groupId ?? '',
    locked: Boolean(p.locked),
    hidden: Boolean(p.hidden),
    power: p.power,
  };
}

function fromFixture(f: StageFixture): SceneItem {
  return {
    id: f.id,
    kind: 'fixture',
    subKind: f.kind,
    name: f.name,
    position: f.position,
    groupId: f.groupId ?? '',
    locked: Boolean(f.locked),
    hidden: Boolean(f.hidden),
    power: f.power,
  };
}

function fromLedWall(w: LedWallGroup): SceneItem {
  return {
    id: w.id,
    kind: 'led-wall',
    subKind: 'led-wall',
    name: w.name,
    position: w.origin,
    groupId: w.groupId ?? '',
    locked: Boolean(w.locked),
    hidden: Boolean(w.hidden),
    power: w.power !== false,
  };
}

/** All placeable scene items in stable order: projectors, fixtures, LED walls. */
export function listSceneItems(project: VeldLuxProject): SceneItem[] {
  return [
    ...project.projectors.map(fromProjector),
    ...project.fixtures.map(fromFixture),
    ...(project.ledWalls ?? []).map(fromLedWall),
  ];
}

export function findSceneItem(project: VeldLuxProject, id: string): SceneItem | undefined {
  const pj = project.projectors.find((p) => p.id === id);
  if (pj) return fromProjector(pj);
  const fx = project.fixtures.find((f) => f.id === id);
  if (fx) return fromFixture(fx);
  const w = (project.ledWalls ?? []).find((x) => x.id === id);
  return w ? fromLedWall(w) : undefined;
}

export function sceneItemKindOf(project: VeldLuxProject, id: string): SceneItemKind | undefined {
  return findSceneItem(project, id)?.kind;
}

/**
 * Deterministic, collision-free ids for duplicates: `<id>-copy`, `<id>-copy-2`, ...
 * Unknown ids are skipped. Call before dispatching DUPLICATE_SCENE_ITEMS so the UI
 * can select the copy afterwards.
 */
export function planDuplicateSceneItemIds(project: VeldLuxProject, ids: string[]): string[] {
  const taken = new Set(listSceneItems(project).map((i) => i.id));
  const out: string[] = [];
  for (const id of ids) {
    if (!taken.has(id) || out.includes(id)) continue;
    let n = 1;
    let candidate = `${id}-copy`;
    while (taken.has(candidate)) {
      n += 1;
      candidate = `${id}-copy-${n}`;
    }
    taken.add(candidate);
    out.push(candidate);
  }
  return out;
}

export interface SceneItemFlagsPatch {
  locked?: boolean;
  hidden?: boolean;
}

function applyFlags<T extends { locked?: boolean; hidden?: boolean }>(
  obj: T,
  patch: SceneItemFlagsPatch,
): T {
  const next = { ...obj };
  if (patch.locked !== undefined) next.locked = patch.locked;
  if (patch.hidden !== undefined) next.hidden = patch.hidden;
  return next;
}

/** Pure per-kind adapters. Each returns the same project reference when nothing changed. */
export function renameSceneItemInProject(
  project: VeldLuxProject,
  id: string,
  rawName: string,
): VeldLuxProject {
  const name = rawName.trim();
  const current = findSceneItem(project, id);
  if (!name || !current || current.name === name) return project;
  switch (current.kind) {
    case 'projector':
      return {
        ...project,
        projectors: project.projectors.map((p) => (p.id === id ? { ...p, name } : p)),
      };
    case 'fixture':
      return {
        ...project,
        fixtures: project.fixtures.map((f) => (f.id === id ? { ...f, name } : f)),
      };
    case 'led-wall':
      return {
        ...project,
        ledWalls: (project.ledWalls ?? []).map((w) => (w.id === id ? { ...w, name } : w)),
      };
  }
}

export function setSceneItemFlagsInProject(
  project: VeldLuxProject,
  ids: string[],
  patch: SceneItemFlagsPatch,
): VeldLuxProject {
  if (patch.locked === undefined && patch.hidden === undefined) return project;
  const set = new Set(ids);
  const touches = listSceneItems(project).some((i) => set.has(i.id));
  if (!touches) return project;
  return {
    ...project,
    projectors: project.projectors.map((p) => (set.has(p.id) ? applyFlags(p, patch) : p)),
    fixtures: project.fixtures.map((f) => (set.has(f.id) ? applyFlags(f, patch) : f)),
    ledWalls: project.ledWalls?.map((w) => (set.has(w.id) ? applyFlags(w, patch) : w)),
  };
}

/** Fixture / LED wall group assignment (projector grouping stays in the store's group commands). */
export function setNonProjectorItemsGroup(
  project: VeldLuxProject,
  ids: string[],
  groupId: string,
): VeldLuxProject {
  const set = new Set(ids);
  const hasFx = project.fixtures.some((f) => set.has(f.id));
  const hasWall = (project.ledWalls ?? []).some((w) => set.has(w.id));
  if (!hasFx && !hasWall) return project;
  const assign = <T extends { id: string; groupId?: string }>(x: T): T => {
    if (!set.has(x.id)) return x;
    const next = { ...x };
    if (groupId) next.groupId = groupId;
    else delete next.groupId;
    return next;
  };
  return {
    ...project,
    fixtures: hasFx ? project.fixtures.map(assign) : project.fixtures,
    ledWalls: hasWall ? (project.ledWalls ?? []).map(assign) : project.ledWalls,
  };
}

/** Removes fixtures / LED walls by id (projector removal goes through DELETE_PROJECTOR semantics). */
export function removeNonProjectorItems(project: VeldLuxProject, ids: string[]): VeldLuxProject {
  const set = new Set(ids);
  const hasFx = project.fixtures.some((f) => set.has(f.id));
  const hasWall = (project.ledWalls ?? []).some((w) => set.has(w.id));
  if (!hasFx && !hasWall) return project;
  return {
    ...project,
    fixtures: hasFx ? project.fixtures.filter((f) => !set.has(f.id)) : project.fixtures,
    ledWalls: hasWall ? (project.ledWalls ?? []).filter((w) => !set.has(w.id)) : project.ledWalls,
  };
}

/** Clears fixture / LED wall membership of a deleted group (or moves it to `reassignTo`). */
export function reassignNonProjectorGroup(
  project: VeldLuxProject,
  fromGroupId: string,
  reassignTo: string | null,
): VeldLuxProject {
  const ids = [
    ...project.fixtures.filter((f) => f.groupId === fromGroupId).map((f) => f.id),
    ...(project.ledWalls ?? []).filter((w) => w.groupId === fromGroupId).map((w) => w.id),
  ];
  return ids.length === 0 ? project : setNonProjectorItemsGroup(project, ids, reassignTo ?? '');
}

/** Plain-data copies of fixtures / LED walls (projector copies are hydrated by the store). */
export function buildNonProjectorCopies(
  project: VeldLuxProject,
  pairs: Array<{ sourceId: string; newId: string }>,
  offsetM: number,
): { fixtures: StageFixture[]; ledWalls: LedWallGroup[] } {
  const fixtures: StageFixture[] = [];
  const ledWalls: LedWallGroup[] = [];
  for (const { sourceId, newId } of pairs) {
    const fx = project.fixtures.find((f) => f.id === sourceId);
    if (fx) {
      fixtures.push({
        ...fx,
        id: newId,
        name: `${fx.name} Copy`,
        position: { ...fx.position, x: fx.position.x + offsetM },
        target: { ...fx.target, x: fx.target.x + offsetM },
        // Copies start unlocked so they can be moved away from the original.
        locked: undefined,
      });
      continue;
    }
    const w = (project.ledWalls ?? []).find((x) => x.id === sourceId);
    if (w) {
      ledWalls.push({
        ...w,
        id: newId,
        name: `${w.name} Copy`,
        origin: { ...w.origin, x: w.origin.x + offsetM },
        locked: undefined,
      });
    }
  }
  return { fixtures, ledWalls };
}
