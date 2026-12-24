import { describe, expect, test } from 'bun:test';
import {
  auditProductionRig,
  autoChainDmx,
  autoChainPower,
  autoPatchDmx,
  buildProjectInventory,
  collectProjectQualityWarnings,
  CONTROL_POWER_CATALOG,
  createProjectFromPreset,
  CURRENT_SCHEMA_VERSION,
  DMX_MAX_UNIT_LOADS_PER_SEGMENT,
  DMX_SEGMENT_MAX_LENGTH_M,
  exportFlxJson,
  FIXTURE_KINDS,
  CONTROL_POWER_KINDS,
  hydrateStageFixture,
  importFlxJson,
  LIGHTING_CATALOG,
  listDevicePorts,
  productionCategoryOf,
  ProjectSchemaError,
  ProjectStore,
  validateCatalogProvenance,
  type ControlPowerDevice,
  type ProductionCable,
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

const console6: ControlPowerDevice = {
  id: 'desk',
  name: 'grandMA3 full-size',
  kind: 'lighting-console',
  specId: 'ma-grandma3-full-size',
  position: { x: 0, y: 1, z: 10 },
  portUniverses: { 'dmx-out-1': 1, 'dmx-out-2': 2 },
};

const distro: ControlPowerDevice = {
  id: 'distro',
  name: 'Distro A',
  kind: 'power-distro',
  specId: 'generic-distro-3p-32a-6x16a',
  position: { x: 0, y: 0, z: 0 },
};

const dmx = (id: string, fromItem: string, fromPort: string, toItem: string, lengthM = 5): ProductionCable => ({
  id,
  kind: 'dmx',
  from: { itemId: fromItem, port: fromPort },
  to: { itemId: toItem, port: 'dmx-in' },
  lengthM,
});

const pwr = (id: string, fromItem: string, fromPort: string, toItem: string, specId?: string): ProductionCable => ({
  id,
  kind: 'power',
  from: { itemId: fromItem, port: fromPort },
  to: { itemId: toItem, port: 'power-in' },
  lengthM: 3,
  ...(specId ? { specId } : {}),
});

function rig(fixtures: StageFixture[], devices: ControlPowerDevice[], cables: ProductionCable[]): VeldLuxProject {
  const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  return { ...base, fixtures, controlDevices: devices, cables };
}

const codes = (p: VeldLuxProject) => auditProductionRig(p).findings.map((f) => f.code);

describe('Taxonomy (ADR-0006)', () => {
  test('every kind maps to exactly one of the five categories', () => {
    expect(productionCategoryOf('projector')).toBe('display');
    expect(productionCategoryOf('led-wall')).toBe('display');
    expect(productionCategoryOf('led-par')).toBe('lighting');
    expect(productionCategoryOf('wash')).toBe('lighting');
    expect(productionCategoryOf('moving-head')).toBe('lighting');
    expect(productionCategoryOf('fog')).toBe('atmosphere');
    expect(productionCategoryOf('hazer')).toBe('atmosphere');
    expect(productionCategoryOf('speaker')).toBe('audio');
    for (const k of CONTROL_POWER_KINDS) expect(productionCategoryOf(k)).toBe('control-power');
  });

  test('legacy mixed kinds are gone from the fixture taxonomy', () => {
    for (const legacy of ['led-panel', 'led-board', 'dmx-dimmer', 'audio-speaker', 'fog-machine', 'fountain-wash']) {
      expect((FIXTURE_KINDS as readonly string[]).includes(legacy)).toBe(false);
    }
    for (const spec of Object.values(LIGHTING_CATALOG)) {
      expect(['led-par', 'wash', 'moving-head']).toContain(spec.category);
    }
  });
});

describe('Control & Power catalog', () => {
  test('real devices carry datasheet sources and the catalog passes strict audit', () => {
    const ma = CONTROL_POWER_CATALOG['ma-grandma3-full-size'];
    expect(ma.kind).toBe('lighting-console');
    expect(ma.dmxOutputPorts).toBe(6);
    expect(ma.specSources[0].url).toStartWith('https://help.malighting.com/');
    expect(CONTROL_POWER_CATALOG['chamsys-magicq-mq80'].universesMax.value).toBe(48);
    expect(CONTROL_POWER_CATALOG['enttec-ode-mk3'].dmxOutputPorts).toBe(2);
    expect(CONTROL_POWER_CATALOG['enttec-d-split-70579'].optoIsolated).toBe(true);
    expect(CONTROL_POWER_CATALOG['chauvet-dj-dmx-4'].dmxModes?.map((m) => m.channelCount)).toEqual([1, 2, 4]);
    expect(CONTROL_POWER_CATALOG['generic-distro-3p-32a-6x16a'].provenance).toBe('estimated');
    const audit = validateCatalogProvenance({ requireStrictManifests: true, failOnStaleQuotes: true });
    expect(audit.errors).toEqual([]);
  });

  test('listDevicePorts follows the datasheet port counts', () => {
    expect(listDevicePorts(console6).filter((p) => p.direction === 'out' && p.signal === 'dmx')).toHaveLength(6);
    const split: ControlPowerDevice = { id: 's', name: 's', kind: 'dmx-splitter', specId: 'enttec-d-split-70579', position: { x: 0, y: 0, z: 0 } };
    expect(listDevicePorts(split).map((p) => p.id)).toEqual(['dmx-in', 'dmx-thru', 'dmx-out-1', 'dmx-out-2', 'dmx-out-3', 'dmx-out-4', 'power-in']);
    expect(listDevicePorts(distro).filter((p) => p.signal === 'power' && p.direction === 'out')).toHaveLength(6);
  });
});

describe('autoPatchDmx', () => {
  test('assigns sequential non-overlapping addresses by DMX mode footprint', () => {
    const res = autoPatchDmx([par('a', 0), par('b', 1), par('c', 2)], { startUniverse: 1 });
    expect(res.assignments.map((a) => [a.fixtureId, a.universe, a.address])).toEqual([
      ['a', 1, 1],
      ['b', 1, 13],
      ['c', 1, 25],
    ]);
    expect(res.warnings).toEqual([]);
  });

  test('keeps manual overrides and patches around them', () => {
    const manual = par('m', 0, { dmxUniverse: 1, dmxAddress: 1, dmxPatchManual: true });
    const res = autoPatchDmx([manual, par('n', 1)], { startUniverse: 1 });
    expect(res.assignments.find((a) => a.fixtureId === 'm')).toBeUndefined();
    expect(res.assignments[0]).toMatchObject({ fixtureId: 'n', universe: 1, address: 13 });
  });

  test('rolls an unchained fixture into the next universe instead of overflowing 512', () => {
    const many = Array.from({ length: 43 }, (_, i) => par(`p${i}`, i));
    const res = autoPatchDmx(many, { startUniverse: 3 });
    const last = res.assignments.at(-1)!;
    expect(last.universe).toBe(4);
    expect(last.address).toBe(1);
    for (const a of res.assignments) expect(a.address + 11).toBeLessThanOrEqual(512);
  });

  test('fixtures on a chain take the chain universe', () => {
    const p = rig([par('a', 0), par('b', 1)], [console6], [dmx('c1', 'desk', 'dmx-out-2', 'a'), { ...dmx('c2', 'a', 'dmx-thru', 'b') }]);
    const res = autoPatchDmx(p.fixtures, { startUniverse: 1, project: p });
    expect(res.assignments.every((a) => a.universe === 2)).toBe(true);
  });
});

describe('auditProductionRig — DMX', () => {
  test('a clean terminated chain has no findings', () => {
    const fx = [par('a', 0, { dmxUniverse: 1, dmxAddress: 1 }), par('b', 1, { dmxUniverse: 1, dmxAddress: 13, dmxTerminated: true })];
    const p = rig(fx, [console6], [dmx('c1', 'desk', 'dmx-out-1', 'a'), dmx('c2', 'a', 'dmx-thru', 'b')]);
    expect(auditProductionRig(p).findings.filter((f) => f.severity !== 'info')).toEqual([]);
  });

  test('universe overflow and address overlap are errors', () => {
    const fx = [par('a', 0, { dmxUniverse: 1, dmxAddress: 505 }), par('b', 1, { dmxUniverse: 1, dmxAddress: 1 }), par('c', 2, { dmxUniverse: 1, dmxAddress: 5 })];
    const c = codes(rig(fx, [], []));
    expect(c).toContain('dmx-universe-overflow');
    expect(c).toContain('dmx-address-overlap');
  });

  test('missing terminator, Y-split, too long and universe mismatch are flagged', () => {
    const fx = [par('a', 0, { dmxUniverse: 2, dmxAddress: 1 }), par('b', 1, { dmxUniverse: 1, dmxAddress: 13 })];
    const p = rig(fx, [console6], [dmx('c1', 'desk', 'dmx-out-1', 'a', DMX_SEGMENT_MAX_LENGTH_M + 5), dmx('c2', 'desk', 'dmx-out-1', 'b')]);
    const c = codes(p);
    expect(c).toContain('dmx-y-split');
    expect(c).toContain('dmx-missing-terminator');
    expect(c).toContain('dmx-segment-too-long');
    expect(c).toContain('dmx-universe-mismatch');
  });

  test('more than 32 receivers on one segment is an error; a splitter output starts a fresh segment', () => {
    const n = DMX_MAX_UNIT_LOADS_PER_SEGMENT + 1;
    const fx = Array.from({ length: n }, (_, i) =>
      par(`f${i}`, i * 0.5, { dmxUniverse: 1 + Math.floor(i / 40), dmxAddress: 1 + (i % 40) * 12, dmxTerminated: i === n - 1 }),
    );
    const cables: ProductionCable[] = [dmx('c0', 'desk', 'dmx-out-1', 'f0', 1)];
    for (let i = 1; i < n; i++) cables.push(dmx(`c${i}`, `f${i - 1}`, 'dmx-thru', `f${i}`, 1));
    const over = rig(fx, [console6], cables);
    expect(codes(over)).toContain('dmx-segment-overload');

    const split: ControlPowerDevice = { id: 'sp', name: 'Split', kind: 'dmx-splitter', specId: 'enttec-d-split-70579', position: { x: 0, y: 0, z: 5 }, dmxTerminated: true };
    const half = 20;
    const viaSplit: ProductionCable[] = [dmx('s0', 'desk', 'dmx-out-1', 'sp', 1), dmx('a0', 'sp', 'dmx-out-1', 'f0', 1), dmx('b0', 'sp', 'dmx-out-2', `f${half}`, 1)];
    for (let i = 1; i < n; i++) if (i !== half) viaSplit.push(dmx(`x${i}`, `f${i - 1}`, 'dmx-thru', `f${i}`, 1));
    const fx2 = fx.map((f, i) => ({ ...f, dmxTerminated: i === half - 1 || i === n - 1 }));
    const ok = rig(fx2, [console6, split], viaSplit);
    expect(codes(ok)).not.toContain('dmx-segment-overload');
    expect(codes(ok)).not.toContain('dmx-missing-terminator');
  });

  test('invalid ports and loops are errors', () => {
    const fx = [par('a', 0, { dmxUniverse: 1, dmxAddress: 1 }), par('b', 1, { dmxUniverse: 1, dmxAddress: 13 })];
    const p = rig(fx, [console6], [
      dmx('c1', 'desk', 'dmx-out-9', 'a'),
      dmx('c2', 'a', 'dmx-thru', 'b'),
      dmx('c3', 'b', 'dmx-thru', 'a'),
    ]);
    const c = codes(p);
    expect(c).toContain('dmx-port-invalid');
    expect(c).toContain('dmx-loop');
  });
});

describe('auditProductionRig — power', () => {
  const rogue = (id: string, x: number) =>
    hydrateStageFixture({ id, name: id, kind: 'moving-head', specId: 'chauvet-rogue-r2x-wash', position: { x, y: 5, z: 0 }, target: { x, y: 0, z: 0 } });

  test('chain longer than the datasheet link-through limit is an error', () => {
    const fx = Array.from({ length: 9 }, (_, i) => rogue(`r${i}`, i));
    const cables = [pwr('p0', 'distro', 'circuit-1', 'r0')];
    for (let i = 1; i < 9; i++) cables.push(pwr(`p${i}`, `r${i - 1}`, 'power-out', `r${i}`));
    const p = { ...rig(fx, [distro], cables), electricalConfig: { voltageV: 230 } };
    const report = auditProductionRig(p);
    expect(report.findings.find((f) => f.code === 'power-link-limit-exceeded')?.message).toContain('8');
    const circuit = report.circuits.find((c) => c.port === 'circuit-1')!;
    expect(circuit.loadA).toBeCloseTo(9 * 1.488, 2);
  });

  test('circuit over MCB rating and connector over rating are errors', () => {
    const hog = (id: string) => hydrateStageFixture({ id, name: id, kind: 'fog', position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 1 }, powerWatts: 2400 });
    const fx = [hog('h1'), hog('h2')];
    const p = { ...rig(fx, [distro], [pwr('p1', 'distro', 'circuit-1', 'h1', 'conn-schurter-4782-c13'), pwr('p2', 'distro', 'circuit-1', 'h2')]), electricalConfig: { voltageV: 220 } };
    const c = codes(p);
    expect(c).toContain('power-circuit-overload');
    expect(c).toContain('power-connector-overload');
  });

  test('chaining a device without a datasheet power output is invalid', () => {
    const fx = [hydrateStageFixture({ id: 'h', name: 'h', kind: 'hazer', position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 1 } }), par('a', 1)];
    const p = rig(fx, [distro], [pwr('p1', 'distro', 'circuit-1', 'h'), pwr('p2', 'h', 'power-out', 'a')]);
    expect(codes(p)).toContain('power-port-invalid');
  });

  test('unknown link limit is a warning, not a silent pass', () => {
    const fx = [par('a', 0), hydrateStageFixture({ id: 'b', name: 'b', kind: 'wash', position: { x: 1, y: 4, z: 0 }, target: { x: 1, y: 0, z: 0 } })];
    const p = rig(fx, [distro], [pwr('p1', 'distro', 'circuit-1', 'a'), pwr('p2', 'a', 'power-out', 'b')]);
    expect(codes(p)).toContain('power-link-limit-unverified');
  });
});

describe('auto chains', () => {
  test('autoChainDmx orders by nearest neighbour and terminates the last device', () => {
    const fx = [par('far', 10), par('near', 1), par('mid', 5)];
    const p = rig(fx, [console6], []);
    const res = autoChainDmx(p, { sourceId: 'desk', port: 'dmx-out-1', fixtureIds: ['far', 'near', 'mid'] });
    expect(res.order).toEqual(['near', 'mid', 'far']);
    expect(res.cables.map((c) => [c.from.itemId, c.from.port, c.to.itemId])).toEqual([
      ['desk', 'dmx-out-1', 'near'],
      ['near', 'dmx-thru', 'mid'],
      ['mid', 'dmx-thru', 'far'],
    ]);
    expect(res.terminatedId).toBe('far');
  });

  test('autoChainPower splits chains at the datasheet link limit', () => {
    const fx = Array.from({ length: 21 }, (_, i) => par(`p${i}`, i * 0.3));
    const p = { ...rig(fx, [distro], []), electricalConfig: { voltageV: 230 } };
    const res = autoChainPower(p, { distroId: 'distro', itemIds: fx.map((f) => f.id) });
    expect(res.chains).toHaveLength(2);
    expect(res.chains[0].itemIds).toHaveLength(20);
    expect(res.chains.map((c) => c.circuitPort)).toEqual(['circuit-1', 'circuit-2']);
    const audited = auditProductionRig({ ...p, cables: res.cables });
    expect(audited.findings.filter((f) => f.severity === 'error')).toEqual([]);
  });
});

describe('Store commands, undo/redo and schema', () => {
  test('connect / disconnect cables are undoable and deleting a fixture drops its cables', () => {
    const store = new ProjectStore(rig([par('a', 0)], [], []));
    store.dispatch({ type: 'UPSERT_CONTROL_DEVICES', devices: [console6] });
    store.dispatch({ type: 'CONNECT_CABLES', cables: [dmx('c1', 'desk', 'dmx-out-1', 'a')] });
    expect(store.getState().cables).toHaveLength(1);
    store.undo();
    expect(store.getState().cables ?? []).toHaveLength(0);
    store.redo();
    expect(store.getState().cables).toHaveLength(1);
    store.dispatch({ type: 'DELETE_FIXTURE', id: 'a' });
    expect(store.getState().cables).toHaveLength(0);
    store.dispatch({ type: 'CONNECT_CABLES', cables: [dmx('c9', 'desk', 'dmx-out-1', 'ghost')] });
    expect(store.getState().cables).toHaveLength(0);
  });

  test('AUTO_PATCH_DMX writes patches; DELETE_CONTROL_DEVICES removes device cables; simulate blocks edits', () => {
    const store = new ProjectStore(rig([par('a', 0), par('b', 1)], [console6], [dmx('c1', 'desk', 'dmx-out-1', 'a')]));
    store.dispatch({ type: 'AUTO_PATCH_DMX', startUniverse: 1 });
    expect(store.getState().fixtures.map((f) => [f.dmxUniverse, f.dmxAddress])).toEqual([[1, 1], [1, 13]]);
    store.dispatch({ type: 'DELETE_CONTROL_DEVICES', ids: ['desk'] });
    expect(store.getState().controlDevices).toHaveLength(0);
    expect(store.getState().cables).toHaveLength(0);
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    store.dispatch({ type: 'UPSERT_CONTROL_DEVICES', devices: [console6] });
    expect(store.getState().controlDevices).toHaveLength(0);
  });

  test('schema 2.2 round-trips devices and cables; legacy kinds are rejected with a clear error', () => {
    const p = rig([par('a', 0, { dmxTerminated: true })], [console6], [dmx('c1', 'desk', 'dmx-out-1', 'a')]);
    const raw = exportFlxJson(p);
    expect((raw.veldluxExtensions as { schemaVersion: string }).schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe('2.2');
    const back = importFlxJson(raw, p.venue);
    expect(back.controlDevices).toEqual([console6]);
    expect(back.cables).toEqual(p.cables);
    expect(back.fixtures[0].dmxTerminated).toBe(true);

    const legacy = structuredClone(raw) as { veldluxExtensions: { fixtures: Array<{ kind: string }> } };
    legacy.veldluxExtensions.fixtures[0].kind = 'led-board';
    let caught: unknown;
    try {
      importFlxJson(legacy as unknown as Record<string, unknown>, p.venue);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ProjectSchemaError);
    expect((caught as ProjectSchemaError).code).toBe('legacy-fixture-kind');
    expect((caught as Error).message).toContain('led-board');
  });
});

describe('Quality warnings & BOM integration', () => {
  test('DMX/power findings surface as quality warnings and devices/cables appear in BOM', () => {
    const fx = [par('a', 0, { dmxUniverse: 1, dmxAddress: 1 })];
    const p = rig(fx, [console6, distro], [dmx('c1', 'desk', 'dmx-out-1', 'a'), pwr('p1', 'distro', 'circuit-1', 'a', 'conn-neutrik-nac3f-true1-s')]);
    const qw = collectProjectQualityWarnings(p);
    expect(qw.some((w) => w.category === 'dmx' && w.group === 'dmx')).toBe(true);
    const inv = buildProjectInventory(p);
    expect(inv.lines.find((l) => l.key === 'control-power:ma-grandma3-full-size')?.count).toBe(1);
    expect(inv.lines.find((l) => l.key === 'production-cable:dmx')?.count).toBe(1);
    expect(inv.lines.find((l) => l.key === 'cable:conn-neutrik-nac3f-true1-s')?.count).toBe(1);
  });
});
