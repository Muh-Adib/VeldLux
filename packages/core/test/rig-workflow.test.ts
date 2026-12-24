import { describe, expect, test } from 'bun:test';
import {
  buildCable,
  buildUnifiedTree,
  cableSpecOptions,
  createProjectFromPreset,
  defaultPortUniverses,
  describeRigFinding,
  fixtureFieldsFromCatalog,
  hydrateStageFixture,
  listCablePortOptions,
  listCatalogFixtureOptions,
  planAutoChainDmx,
  ProjectStore,
  withAutoPatch,
  type ControlPowerDevice,
  type ProductionRigFindingCode,
  type StageFixture,
  type VeldLuxProject,
} from '../src';

const par = (id: string, x: number, extra: Partial<StageFixture> = {}): StageFixture =>
  hydrateStageFixture({
    id,
    name: id,
    kind: 'led-par',
    specId: 'chauvet-slimpar-q12-bt',
    dmxModeName: '12ch',
    position: { x, y: 4, z: 0 },
    target: { x, y: 0, z: 0 },
    ...extra,
  });

const desk: ControlPowerDevice = {
  id: 'desk',
  name: 'grandMA3 compact',
  kind: 'lighting-console',
  specId: 'ma-grandma3-compact',
  position: { x: 0, y: 1, z: 10 },
  portUniverses: { 'dmx-out-1': 1 },
};

function rig(fixtures: StageFixture[], devices: ControlPowerDevice[] = [desk]): VeldLuxProject {
  const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  return { ...base, fixtures, controlDevices: devices, cables: [] };
}

describe('cable port options', () => {
  test('offers only free, compatible ports (same signal, opposite direction)', () => {
    const p = rig([par('a', 0), par('b', 2)]);
    const opts = listCablePortOptions(p, 'a');
    const dmxIn = opts.find((o) => o.port === 'dmx-in')!;
    expect(dmxIn.targets.some((t) => t.itemId === 'desk' && t.port === 'dmx-out-1')).toBe(true);
    expect(dmxIn.targets.some((t) => t.itemId === 'b' && t.port === 'dmx-thru')).toBe(true);
    expect(dmxIn.targets.every((t) => !t.port.startsWith('power') && t.port !== 'dmx-in')).toBe(true);
    const powerIn = opts.find((o) => o.port === 'power-in')!;
    expect(powerIn.targets.every((t) => t.port === 'power-out' || t.port.startsWith('circuit-'))).toBe(true);
  });

  test('a used port is no longer offered', () => {
    const p = rig([par('a', 0), par('b', 2)]);
    const built = buildCable(p, { itemId: 'desk', port: 'dmx-out-1' }, { itemId: 'a', port: 'dmx-in' });
    expect(built.ok).toBe(true);
    const withCable = { ...p, cables: built.ok ? [built.cable] : [] };
    expect(listCablePortOptions(withCable, 'a').some((o) => o.port === 'dmx-in')).toBe(false);
    const bIn = listCablePortOptions(withCable, 'b').find((o) => o.port === 'dmx-in')!;
    expect(bIn.targets.some((t) => t.itemId === 'desk' && t.port === 'dmx-out-1')).toBe(false);
    expect(bIn.targets.some((t) => t.itemId === 'desk' && t.port === 'dmx-out-2')).toBe(true);
  });

  test('buildCable orients out → in and rejects invalid pairs', () => {
    const p = rig([par('a', 0)]);
    const r = buildCable(p, { itemId: 'a', port: 'dmx-in' }, { itemId: 'desk', port: 'dmx-out-1' }, { lengthM: 12 });
    expect(r.ok && r.cable.from).toEqual({ itemId: 'desk', port: 'dmx-out-1' });
    expect(r.ok && r.cable.lengthM).toBe(12);
    expect(buildCable(p, { itemId: 'a', port: 'dmx-in' }, { itemId: 'desk', port: 'power-in' }).ok).toBe(false);
    expect(buildCable(p, { itemId: 'a', port: 'dmx-in' }, { itemId: 'a', port: 'dmx-thru' }).ok).toBe(false);
  });

  test('power cable types come from the catalog; DMX has none yet', () => {
    expect(cableSpecOptions('power').map((c) => c.id)).toContain('conn-neutrik-nac3f-true1-s');
    expect(cableSpecOptions('dmx')).toEqual([]);
  });
});

describe('auto-chain plan', () => {
  test('from a console: first free port, every receiver without DMX', () => {
    const plan = planAutoChainDmx(rig([par('a', 0), par('b', 2)]), 'desk');
    expect(plan).toEqual({ ok: true, sourceId: 'desk', port: 'dmx-out-1', fixtureIds: ['a', 'b'] });
  });

  test('from a fixture: uses an available source; explains when there is none', () => {
    const plan = planAutoChainDmx(rig([par('a', 0)]), 'a');
    expect(plan.ok && plan.sourceId).toBe('desk');
    const none = planAutoChainDmx(rig([par('a', 0)], []), 'a');
    expect(none.ok).toBe(false);
  });

  test('store AUTO_CHAIN_DMX with the plan terminates the last fixture', () => {
    const store = new ProjectStore(rig([par('a', 0), par('b', 2)]));
    const plan = planAutoChainDmx(store.getState(), 'desk');
    if (!plan.ok) throw new Error(plan.error);
    store.dispatch({ type: 'AUTO_CHAIN_DMX', sourceId: plan.sourceId, port: plan.port, fixtureIds: plan.fixtureIds });
    const s = store.getState();
    expect(s.cables?.length).toBe(2);
    expect(s.fixtures.filter((f) => f.dmxTerminated).length).toBe(1);
  });
});

describe('catalog → new fixture', () => {
  test('lighting options are real catalog models with specId; estimates are flagged', () => {
    const opts = listCatalogFixtureOptions('lighting');
    const slim = opts.find((o) => o.specId === 'chauvet-slimpar-q12-bt')!;
    expect(slim.kind).toBe('led-par');
    expect(slim.estimated).toBe(false);
    expect(opts.find((o) => o.specId === 'generic-led-par-rgbw')!.estimated).toBe(true);
  });

  test('fields use the default (first) DMX mode and datasheet power', () => {
    const f = fixtureFieldsFromCatalog('chauvet-slimpar-q12-bt', 'led-par');
    expect(f.specId).toBe('chauvet-slimpar-q12-bt');
    expect(f.dmxModeName).toBe('12ch');
    expect(f.powerWatts).toBe(48);
  });

  test('withAutoPatch puts a new fixture after existing ones without overlap', () => {
    const p = rig([par('a', 0, { dmxUniverse: 1, dmxAddress: 1 })]);
    const next = withAutoPatch(p, par('b', 2));
    expect(next.dmxUniverse).toBe(1);
    expect(next.dmxAddress).toBe(13);
  });

  test('console ports get universes 1..N by default', () => {
    expect(defaultPortUniverses({ kind: 'lighting-console', specId: 'ma-grandma3-compact' })).toEqual({
      'dmx-out-1': 1,
      'dmx-out-2': 2,
      'dmx-out-3': 3,
      'dmx-out-4': 4,
      'dmx-out-5': 5,
      'dmx-out-6': 6,
    });
    expect(defaultPortUniverses({ kind: 'power-distro', specId: 'generic-distro-1p-16a' })).toBeUndefined();
  });
});

describe('finding advice', () => {
  test('every finding code has what / why / fix text', () => {
    const codes: ProductionRigFindingCode[] = [
      'dmx-universe-overflow',
      'dmx-address-overlap',
      'dmx-missing-terminator',
      'dmx-unconnected',
      'power-unfed',
      'power-circuit-overload',
    ];
    for (const c of codes) {
      const a = describeRigFinding(c);
      expect(a.title.length).toBeGreaterThan(5);
      expect(a.why.length).toBeGreaterThan(5);
      expect(a.fix.length).toBeGreaterThan(5);
    }
  });
});

describe('group rules in the store (ADR-0006 §9)', () => {
  test('group from selection with non-projectors becomes a folder; Projection Group rejects them', () => {
    const store = new ProjectStore(rig([par('a', 0)]));
    store.dispatch({
      type: 'CREATE_GROUP_FROM_SELECTION',
      groupId: 'g1',
      name: 'Rig',
      orientation: 'custom',
      color: '#fff',
      projectorIds: [],
      itemIds: ['a'],
    });
    expect(store.getState().groups.find((g) => g.id === 'g1')?.role).toBe('folder');
    store.dispatch({ type: 'CREATE_GROUP_FROM_SELECTION', groupId: 's1', name: 'Screen', orientation: 'custom', color: '#fff', projectorIds: [] });
    store.dispatch({ type: 'SET_SCENE_ITEMS_GROUP', ids: ['a'], groupId: 's1' });
    expect(store.getState().fixtures[0]!.groupId).toBe('g1');
  });

  test('deleting a folder moves sub-folders and items up one level', () => {
    const store = new ProjectStore(rig([par('a', 0)]));
    store.dispatch({ type: 'CREATE_FOLDER', groupId: 'top', name: 'Top' });
    store.dispatch({ type: 'CREATE_FOLDER', groupId: 'mid', name: 'Mid', parentId: 'top' });
    store.dispatch({ type: 'CREATE_FOLDER', groupId: 'leaf', name: 'Leaf', parentId: 'mid' });
    store.dispatch({ type: 'SET_SCENE_ITEMS_GROUP', ids: ['a'], groupId: 'mid' });
    store.dispatch({ type: 'DELETE_GROUP', groupId: 'mid' });
    const s = store.getState();
    expect(s.groups.find((g) => g.id === 'leaf')?.parentId).toBe('top');
    expect(s.fixtures[0]!.groupId).toBe('top');
    const tree = buildUnifiedTree(s);
    expect(tree.flatNodes.map((n) => n.id)).toEqual(expect.arrayContaining(['top', 'leaf', 'a']));
    store.undo();
    expect(store.getState().groups.some((g) => g.id === 'mid')).toBe(true);
  });
});
