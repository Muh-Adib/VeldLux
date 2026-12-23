import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  exportFlxJson,
  findSceneItem,
  importFlxJson,
  listSceneItems,
  planDuplicateSceneItemIds,
  ProjectStore,
  type LedWallGroup,
  type VeldLuxProject,
} from '../src';

function seededProject(): VeldLuxProject {
  const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  const store = new ProjectStore(base);
  store.dispatch({
    type: 'ADD_PROJECTOR',
    projectors: [{ id: 'pj-a', name: 'PJ A', groupId: '', position: { x: 1, y: 3, z: 0 } }],
  });
  store.dispatch({
    type: 'UPSERT_FIXTURES',
    fixtures: [
      {
        id: 'fx-par',
        name: 'PAR 1',
        kind: 'led-par',
        position: { x: 0, y: 3.8, z: 0 },
        target: { x: 0, y: 0, z: -1 },
      },
      {
        id: 'fx-fog',
        name: 'Hazer 1',
        kind: 'fog-machine',
        position: { x: 2, y: 0.35, z: 0 },
        target: { x: 2, y: 0.1, z: -1 },
      },
    ],
  });
  const wall: LedWallGroup = {
    id: 'led-1',
    name: 'LED Wall 1',
    specId: 'indoor-p26-500x500',
    cols: 4,
    rows: 3,
    origin: { x: -2, y: 0, z: -3 },
    rotationDeg: 0,
    processorCount: 1,
    power: true,
  };
  store.dispatch({ type: 'UPSERT_LED_WALLS', ledWalls: [wall] });
  return store.getState();
}

describe('Unified scene items (projector + Lighting & FX + LED wall)', () => {
  test('listSceneItems exposes every kind through one shared interface', () => {
    const items = listSceneItems(seededProject());
    const byId = new Map(items.map((i) => [i.id, i]));
    expect(byId.get('pj-a')?.kind).toBe('projector');
    expect(byId.get('fx-par')?.kind).toBe('fixture');
    expect(byId.get('fx-fog')?.kind).toBe('fixture');
    expect(byId.get('fx-fog')?.subKind).toBe('fog-machine');
    expect(byId.get('led-1')?.kind).toBe('led-wall');
    expect(byId.get('led-1')?.position).toEqual({ x: -2, y: 0, z: -3 });
    for (const it of items) {
      expect(it.locked).toBe(false);
      expect(it.hidden).toBe(false);
      expect(it.groupId).toBe('');
    }
  });

  test('rename works for every kind and is undoable', () => {
    const store = new ProjectStore(seededProject());
    for (const id of ['pj-a', 'fx-par', 'fx-fog', 'led-1']) {
      store.dispatch({ type: 'RENAME_SCENE_ITEM', id, name: `  Renamed ${id}  ` });
      expect(findSceneItem(store.getState(), id)?.name).toBe(`Renamed ${id}`);
    }
    // Empty names are rejected (no-op, no history entry)
    const before = store.getState();
    store.dispatch({ type: 'RENAME_SCENE_ITEM', id: 'fx-par', name: '   ' });
    expect(store.getState()).toBe(before);

    store.undo();
    expect(findSceneItem(store.getState(), 'led-1')?.name).toBe('LED Wall 1');
    store.redo();
    expect(findSceneItem(store.getState(), 'led-1')?.name).toBe('Renamed led-1');
  });

  test('duplicate copies every kind with deterministic unique ids in one undo step', () => {
    const store = new ProjectStore(seededProject());
    const ids = ['pj-a', 'fx-par', 'fx-fog', 'led-1'];
    const planned = planDuplicateSceneItemIds(store.getState(), ids);
    expect(planned).toEqual(['pj-a-copy', 'fx-par-copy', 'fx-fog-copy', 'led-1-copy']);
    store.dispatch({ type: 'DUPLICATE_SCENE_ITEMS', ids, newIds: planned });
    const s = store.getState();
    expect(s.projectors.map((p) => p.id)).toContain('pj-a-copy');
    expect(s.fixtures.map((f) => f.id)).toEqual(['fx-par', 'fx-fog', 'fx-par-copy', 'fx-fog-copy']);
    expect((s.ledWalls ?? []).map((w) => w.id)).toEqual(['led-1', 'led-1-copy']);
    expect(findSceneItem(s, 'fx-fog-copy')?.name).toBe('Hazer 1 Copy');
    expect(findSceneItem(s, 'fx-fog-copy')?.subKind).toBe('fog-machine');
    // Copies are offset on X so they never overlap the original
    expect(findSceneItem(s, 'led-1-copy')?.position.x).toBeCloseTo(-1.4, 6);
    // A second duplicate never collides
    expect(planDuplicateSceneItemIds(s, ['fx-par'])).toEqual(['fx-par-copy-2']);

    store.undo();
    expect(listSceneItems(store.getState())).toHaveLength(4);
  });

  test('delete removes any mix of kinds through the store (undo restores all)', () => {
    const store = new ProjectStore(seededProject());
    store.dispatch({ type: 'DELETE_SCENE_ITEMS', ids: ['pj-a', 'fx-fog', 'led-1'] });
    expect(listSceneItems(store.getState()).map((i) => i.id)).toEqual(['fx-par']);
    store.undo();
    expect(listSceneItems(store.getState()).map((i) => i.id).sort()).toEqual(
      ['fx-fog', 'fx-par', 'led-1', 'pj-a'],
    );
    // Unknown ids are a no-op (no history pollution)
    const before = store.getState();
    store.dispatch({ type: 'DELETE_SCENE_ITEMS', ids: ['nope'] });
    expect(store.getState()).toBe(before);
  });

  test('lock + hide flags apply to every kind; locked fixture/LED transforms are frozen', () => {
    const store = new ProjectStore(seededProject());
    store.dispatch({
      type: 'SET_SCENE_ITEM_FLAGS',
      ids: ['pj-a', 'fx-par', 'led-1'],
      locked: true,
      hidden: true,
    });
    for (const id of ['pj-a', 'fx-par', 'led-1']) {
      const it = findSceneItem(store.getState(), id)!;
      expect(it.locked).toBe(true);
      expect(it.hidden).toBe(true);
    }
    const par = store.getState().fixtures.find((f) => f.id === 'fx-par')!;
    store.dispatch({
      type: 'UPSERT_FIXTURES',
      fixtures: [{ ...par, position: { x: 9, y: 9, z: 9 }, intensity: 40 }],
    });
    const lockedPar = store.getState().fixtures.find((f) => f.id === 'fx-par')!;
    expect(lockedPar.position).toEqual({ x: 0, y: 3.8, z: 0 });
    expect(lockedPar.intensity).toBe(40);
    expect(lockedPar.hidden).toBe(true);

    const wall = (store.getState().ledWalls ?? [])[0]!;
    store.dispatch({
      type: 'UPSERT_LED_WALLS',
      ledWalls: [{ ...wall, origin: { x: 5, y: 5, z: 5 }, rotationDeg: 45, cols: 6 }],
    });
    const lockedWall = (store.getState().ledWalls ?? [])[0]!;
    expect(lockedWall.origin).toEqual({ x: -2, y: 0, z: -3 });
    expect(lockedWall.rotationDeg).toBe(0);
    expect(lockedWall.cols).toBe(6);

    store.dispatch({ type: 'SET_SCENE_ITEM_FLAGS', ids: ['fx-par'], locked: false });
    const unlocked = store.getState().fixtures.find((f) => f.id === 'fx-par')!;
    store.dispatch({
      type: 'UPSERT_FIXTURES',
      fixtures: [{ ...unlocked, position: { x: 1, y: 2, z: 3 } }],
    });
    expect(store.getState().fixtures.find((f) => f.id === 'fx-par')!.position).toEqual({
      x: 1,
      y: 2,
      z: 3,
    });
  });

  test('grouping mixes projectors with fixtures/LED walls; delete group returns all to independent', () => {
    const store = new ProjectStore(seededProject());
    store.dispatch({
      type: 'CREATE_GROUP_FROM_SELECTION',
      groupId: 'grp-mix',
      name: 'Stage Left',
      orientation: 'custom',
      color: '#c084fc',
      projectorIds: ['pj-a'],
      itemIds: ['fx-par', 'led-1'],
      blendEnabled: false,
    });
    expect(findSceneItem(store.getState(), 'pj-a')?.groupId).toBe('grp-mix');
    expect(findSceneItem(store.getState(), 'fx-par')?.groupId).toBe('grp-mix');
    expect(findSceneItem(store.getState(), 'led-1')?.groupId).toBe('grp-mix');
    expect(findSceneItem(store.getState(), 'fx-fog')?.groupId).toBe('');

    store.dispatch({ type: 'SET_SCENE_ITEMS_GROUP', ids: ['fx-fog'], groupId: 'grp-mix' });
    expect(findSceneItem(store.getState(), 'fx-fog')?.groupId).toBe('grp-mix');
    store.dispatch({ type: 'SET_SCENE_ITEMS_GROUP', ids: ['fx-fog', 'pj-a'], groupId: '' });
    expect(findSceneItem(store.getState(), 'fx-fog')?.groupId).toBe('');
    expect(findSceneItem(store.getState(), 'pj-a')?.groupId).toBe('');
    // Unknown group ids are rejected
    const before = store.getState();
    store.dispatch({ type: 'SET_SCENE_ITEMS_GROUP', ids: ['fx-fog'], groupId: 'grp-missing' });
    expect(store.getState()).toBe(before);

    store.dispatch({ type: 'DELETE_GROUP', groupId: 'grp-mix' });
    for (const it of listSceneItems(store.getState())) expect(it.groupId).toBe('');
    store.undo();
    expect(findSceneItem(store.getState(), 'led-1')?.groupId).toBe('grp-mix');
  });

  test('scene item edits are blocked fail-closed in simulate mode', () => {
    const store = new ProjectStore(seededProject());
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    const before = store.getState();
    store.dispatch({ type: 'DELETE_SCENE_ITEMS', ids: ['fx-par'] });
    store.dispatch({ type: 'RENAME_SCENE_ITEM', id: 'fx-par', name: 'X' });
    store.dispatch({ type: 'DUPLICATE_SCENE_ITEMS', ids: ['fx-par'] });
    store.dispatch({ type: 'SET_SCENE_ITEM_FLAGS', ids: ['fx-par'], hidden: true });
    expect(store.getState()).toBe(before);
  });

  test('.flx.json round-trip preserves name/group/lock/hidden for every kind', () => {
    const store = new ProjectStore(seededProject());
    store.dispatch({
      type: 'CREATE_GROUP_FROM_SELECTION',
      groupId: 'grp-mix',
      name: 'Stage Left',
      orientation: 'custom',
      color: '#c084fc',
      projectorIds: ['pj-a'],
      itemIds: ['fx-fog', 'led-1'],
      blendEnabled: false,
    });
    store.dispatch({
      type: 'SET_SCENE_ITEM_FLAGS',
      ids: ['pj-a', 'fx-fog', 'led-1'],
      locked: true,
      hidden: true,
    });
    store.dispatch({ type: 'RENAME_SCENE_ITEM', id: 'fx-fog', name: 'Hazer Stage Left' });
    const original = store.getState();
    const flx = JSON.parse(JSON.stringify(exportFlxJson(original))) as Record<string, unknown>;
    const reopened = importFlxJson(flx, original.venue);

    const pick = (p: VeldLuxProject) =>
      listSceneItems(p)
        .map(({ id, kind, subKind, name, groupId, locked, hidden, position }) => ({
          id,
          kind,
          subKind,
          name,
          groupId,
          locked,
          hidden,
          position,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
    expect(pick(reopened)).toEqual(pick(original));
    // Second round-trip is stable (lossless)
    const again = importFlxJson(
      JSON.parse(JSON.stringify(exportFlxJson(reopened))) as Record<string, unknown>,
      original.venue,
    );
    expect(pick(again)).toEqual(pick(original));
  });

  test('legacy files without new flags import as visible, unlocked, ungrouped', () => {
    const p = seededProject();
    const flx = JSON.parse(JSON.stringify(exportFlxJson(p))) as Record<string, unknown>;
    const ext = flx.veldluxExtensions as Record<string, unknown>;
    // Simulate a pre-change export: strip any new optional fields
    ext.fixtures = (ext.fixtures as Record<string, unknown>[]).map(
      ({ hidden: _h, locked: _l, groupId: _g, ...rest }) => rest,
    );
    const objects = flx.objects as Record<string, Record<string, unknown>>;
    for (const o of Object.values(objects)) delete o.visible;
    const reopened = importFlxJson(flx, p.venue);
    for (const it of listSceneItems(reopened)) {
      expect(it.hidden).toBe(false);
      expect(it.locked).toBe(false);
      expect(it.groupId).toBe('');
    }
  });
});
