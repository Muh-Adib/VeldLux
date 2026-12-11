/**
 * A04 equipment P0 (owner-approved) — equipment inventory data contract tests.
 *
 * Pure core aggregation, synthetic fixture only (no real client data):
 *   1. projector grouping by specId with catalog-backed power/lumens + provenance
 *   2. fixture grouping by kind with FIXTURE_DEFAULTS power + provenance
 *   3. powered-OFF fixtures counted but excluded from power draw
 *   4. stackCount respected on projector counts
 *   5. DMX universe collection (sorted unique)
 *   6. disclaimer + provenance labels present (never measured)
 */
import { describe, expect, test } from 'bun:test';
import {
  buildProjectInventory,
  computeEquipmentInventory,
  createProjectFromPreset,
  hydrateProjectorHead,
  hydrateStageFixture,
  validateProjectorLensAssignment,
} from '../src';
import { createMagicSplashPreset } from '../src';
import type { ProjectorHead, StageFixture } from '../src';

const syntheticFixture = (over: Partial<StageFixture> & Pick<StageFixture, 'id' | 'kind'>): StageFixture =>
  hydrateStageFixture({
    position: { x: 0, y: 4, z: 0 },
    target: { x: 0, y: 0, z: 5 },
    name: `synthetic-${over.id}`,
    ...over,
  });

const syntheticHead = (over: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'specId'>): ProjectorHead => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  beamPreview: false,
  position: { x: 0, y: 3, z: 0 },
  mountMode: 'wall',
  pitchDeg: 0,
  yawDeg: 0,
  rollDeg: 0,
  throwRatio: 1,
  vShiftPct: 0,
  hShiftPct: 0,
  lumens: 6000,
  resX: 1920,
  resY: 1200,
  masks: [],
  ...over,
});

describe('A04 equipment inventory data contract', () => {
  test('groups projectors by specId with catalog power, lumens and provenance', () => {
    const heads = [
      syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' }),
      syntheticHead({ id: 'p2', specId: 'epson-eb-l630u' }),
    ];
    const inv = computeEquipmentInventory([], heads);
    const line = inv.lines.find((l) => l.key === 'projector:epson-eb-l630u')!;
    expect(line.count).toBe(2);
    expect(line.unitPowerWatts).toBe(345); // official datasheet value in catalog
    expect(line.totalPowerWatts).toBe(690);
    expect(line.totalLumens).toBe(12400);
    expect(line.provenance).toBe('estimated:catalog');
    expect(line.source).toContain('catalog.ts');
  });

  test('unknown specId produces unresolved line, not invented data', () => {
    const inv = computeEquipmentInventory([], [syntheticHead({ id: 'p9', specId: 'does-not-exist' })]);
    const line = inv.lines[0];
    expect(line.label).toContain('Unknown projector');
    expect(line.unitPowerWatts).toBe(0);
    expect(line.totalLumens).toBeNull();
    expect(line.source).toBe('unresolved-spec');
  });

  test('groups fixtures by kind with defaults power and provenance', () => {
    const fixtures = [
      syntheticFixture({ id: 'f1', kind: 'led-par' }),
      syntheticFixture({ id: 'f2', kind: 'led-par' }),
      syntheticFixture({ id: 'f3', kind: 'fog-machine' }),
    ];
    const inv = computeEquipmentInventory(fixtures, []);
    const par = inv.lines.find((l) => l.key === 'fixture:led-par')!;
    expect(par.count).toBe(2);
    expect(par.unitPowerWatts).toBe(180);
    expect(par.totalPowerWatts).toBe(360);
    expect(par.totalLumens).toBeNull();
    expect(par.provenance).toBe('estimated:defaults');
    const fog = inv.lines.find((l) => l.key === 'fixture:fog-machine')!;
    expect(fog.unitPowerWatts).toBe(1500);
  });

  test('powered-OFF fixture counted in inventory but excluded from power draw', () => {
    const fixtures = [
      syntheticFixture({ id: 'f1', kind: 'moving-head', power: true }),
      syntheticFixture({ id: 'f2', kind: 'moving-head', power: false }),
    ];
    const inv = computeEquipmentInventory(fixtures, []);
    const line = inv.lines.find((l) => l.key === 'fixture:moving-head')!;
    expect(line.count).toBe(2);
    expect(line.totalPowerWatts).toBe(380); // only 1 powered unit
    expect(line.notes).toContain('powered OFF');
  });

  test('stackCount multiplies projector counts', () => {
    const inv = computeEquipmentInventory(
      [],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630su', stackCount: 3 })],
    );
    expect(inv.projectorCount).toBe(3);
    const line = inv.lines[0];
    expect(line.count).toBe(3);
    expect(line.totalPowerWatts).toBe(1035);
  });

  test('collects sorted unique DMX universes from fixtures', () => {
    const fixtures = [
      syntheticFixture({ id: 'f1', kind: 'led-par', dmxUniverse: 2, dmxAddress: 10 }),
      syntheticFixture({ id: 'f2', kind: 'led-par', dmxUniverse: 2, dmxAddress: 30 }),
      syntheticFixture({ id: 'f3', kind: 'led-par', dmxUniverse: 1, dmxAddress: 1 }),
    ];
    const inv = computeEquipmentInventory(fixtures, []);
    expect(inv.dmxUniverses).toEqual([1, 2]);
  });

  test('totals, disclaimer and provenance always present', () => {
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'led-panel' })],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630su' })],
    );
    expect(inv.fixtureCount).toBe(1);
    expect(inv.projectorCount).toBe(1);
    expect(inv.totalPowerWatts).toBe(600 + 345);
    expect(inv.disclaimer).toContain('planning estimates');
    expect(inv.disclaimer).toContain('No value here is a measured field result');
    expect(typeof inv.provenance).toBe('string');
  });

  test('real preset rig aggregates without error (Magic Splash synthetic preset)', () => {
    const store = createMagicSplashPreset();
    const inv = computeEquipmentInventory(store.fixtures, store.projectors);
    expect(inv.fixtureCount).toBe(store.fixtures.length);
    expect(inv.projectorCount).toBe(store.projectors.length);
    expect(inv.lines.length).toBeGreaterThan(0);
    expect(inv.totalPowerWatts).toBeGreaterThan(0);
  });

  test('C5: emits interchangeable lens BOM lines for body-only projectors and validates lens assignment', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const puHead = hydrateProjectorHead({
      id: 'c5-pu1',
      name: 'PU1008B',
      groupId: 'g1',
      specId: 'epson-eb-pu1008b-elplx01s',
      stackCount: 2,
      position: { x: 2, y: 3, z: 2 },
    });
    const inv = buildProjectInventory({ ...base, projectors: [puHead], fixtures: [] });
    const lensLine = inv.lines.find((l) => l.key === 'lens:epson-elplx01s');
    expect(lensLine).toBeDefined();
    expect(lensLine?.count).toBe(2);
    expect(lensLine?.unitPowerWatts).toBe(0);

    expect(validateProjectorLensAssignment({ ...base, projectors: [puHead] }).valid).toBe(true);

    // Stripping lensId on a bodyOnly projector must fail validation
    const strippedHead = { ...puHead, lensId: '' };
    const invalid = validateProjectorLensAssignment({ ...base, projectors: [strippedHead] });
    expect(invalid.valid).toBe(false);
    expect(invalid.issues.length).toBeGreaterThan(0);
  });
});
