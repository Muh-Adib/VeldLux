import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  evaluateLedWallGroup,
  exportFlxJson,
  formatDatumCoord,
  importFlxJson,
  ProjectStore,
  resolveStageDatum,
  simulateStageLightingScenario,
  validateDmxPatch,
  type LedWallGroup,
  type StageDatum,
  type StageFixture,
} from '../src/index';

describe('Phase 4 interactive equipment, stage datum & DMX workflows', () => {
  test('SET_STAGE_DATUM updates datum with undo/redo and formatDatumCoord alignment', () => {
    const base = createProjectFromPreset('blank-studio');
    const store = new ProjectStore(base);

    const nextDatum: StageDatum = {
      originM: { x: 2.5, y: 0, z: -1.5 },
      label: 'FOH Downstage Center',
      displayUnit: 'mm',
    };
    store.dispatch({ type: 'SET_STAGE_DATUM', stageDatum: nextDatum });

    const updated = resolveStageDatum(store.getState());
    expect(updated.label).toBe('FOH Downstage Center');
    expect(updated.originM).toEqual({ x: 2.5, y: 0, z: -1.5 });
    expect(updated.displayUnit).toBe('mm');
    expect(formatDatumCoord({ x: 3.5, y: 1.0, z: -1.5 }, updated)).toBe('(1000.0, 1000.0, 0.0) mm');

    store.undo();
    expect(resolveStageDatum(store.getState()).label).toBe('World Origin (0,0,0)');

    store.redo();
    expect(resolveStageDatum(store.getState()).label).toBe('FOH Downstage Center');

    const exported = exportFlxJson(store.getState());
    const reimported = importFlxJson(exported, base.venue);
    expect(reimported.stageDatum).toEqual(nextDatum);
  });

  test('UPSERT_LED_WALLS and DELETE_LED_WALL support undo/redo, live evaluation, and FLX round-trip', () => {
    const base = createProjectFromPreset('blank-studio');
    const store = new ProjectStore(base);

    const wall: LedWallGroup = {
      id: 'led-main',
      name: 'Main Center LED',
      specId: 'indoor-p26-500x500',
      cols: 8,
      rows: 4,
      origin: { x: 0, y: 0, z: 0 },
      rotationDeg: 0,
      processorCount: 1,
      mapping: { sourceGroupId: 'grp-main', u0: 0, v0: 0, u1: 1, v1: 1 },
    };

    store.dispatch({ type: 'UPSERT_LED_WALLS', ledWalls: [wall] });
    expect(store.getState().ledWalls).toHaveLength(1);
    const eval1 = evaluateLedWallGroup(store.getState().ledWalls![0]!);
    expect(eval1.valid).toBe(true);
    expect(eval1.cabinetCount).toBe(32);
    expect(eval1.totalRes).toEqual({ w: 1536, h: 768 });
    expect(eval1.powerWattsMax.value).toBe(5280);

    // Update cols/rows & check round-trip
    store.dispatch({
      type: 'UPSERT_LED_WALLS',
      ledWalls: [{ ...wall, cols: 10, rows: 6 }],
    });
    expect(evaluateLedWallGroup(store.getState().ledWalls![0]!).cabinetCount).toBe(60);

    const exported = exportFlxJson(store.getState());
    const reimported = importFlxJson(exported, base.venue);
    expect(reimported.ledWalls?.[0]?.cols).toBe(10);

    store.dispatch({ type: 'DELETE_LED_WALL', id: 'led-main' });
    expect(store.getState().ledWalls).toHaveLength(0);

    store.undo();
    expect(store.getState().ledWalls).toHaveLength(1);
    store.redo();
    expect(store.getState().ledWalls).toHaveLength(0);
  });

  test('Simulate mode fail-closes SET_STAGE_DATUM, UPSERT_LED_WALLS, DELETE_LED_WALL', () => {
    const base = createProjectFromPreset('blank-studio');
    const store = new ProjectStore(base);
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });

    const before = store.getState();
    store.dispatch({
      type: 'SET_STAGE_DATUM',
      stageDatum: { originM: { x: 5, y: 0, z: 5 }, label: 'Blocked', displayUnit: 'cm' },
    });
    store.dispatch({
      type: 'UPSERT_LED_WALLS',
      ledWalls: [
        {
          id: 'led-blocked',
          name: 'Blocked LED',
          specId: 'indoor-p26-500x500',
          cols: 2,
          rows: 2,
          origin: { x: 0, y: 0, z: 0 },
          rotationDeg: 0,
          processorCount: 1,
        },
      ],
    });
    store.dispatch({ type: 'DELETE_LED_WALL', id: 'led-blocked' });

    expect(store.getState()).toBe(before);
    expect(store.canUndo()).toBe(true); // only SET_WORKSPACE_MODE
  });

  test('Editing fixture DMX universe/address triggers overlap detection and lighting simulation', () => {
    const base = createProjectFromPreset('blank-studio');
    const store = new ProjectStore(base);

    const f1: StageFixture = {
      id: 'fx-1',
      name: 'Par 1',
      kind: 'led-par',
      specId: 'generic-led-par-rgbw',
      dmxUniverse: 1,
      dmxAddress: 1,
      dmxModeName: '8ch-RGBW',
      position: { x: -2, y: 4, z: 0 },
      target: { x: -2, y: 0, z: 0 },
      colorHex: '#00ccff',
      beamAngleDeg: 25,
      powerWatts: 180,
      intensity: 1,
      power: true,
      castsShadow: false,
    };
    const f2: StageFixture = {
      ...f1,
      id: 'fx-2',
      name: 'Par 2',
      dmxUniverse: 1,
      dmxAddress: 4, // Overlaps 1..8!
      position: { x: 2, y: 4, z: 0 },
      target: { x: 2, y: 0, z: 0 },
    };

    store.dispatch({ type: 'UPSERT_FIXTURES', fixtures: [f1, f2] });
    const overlapReport = validateDmxPatch(store.getState().fixtures);
    expect(overlapReport.valid).toBe(false);
    expect(overlapReport.errors.some((e) => e.code === 'dmx-overlap')).toBe(true);

    // Resolve overlap by moving fx-2 to address 9
    store.dispatch({
      type: 'UPSERT_FIXTURES',
      fixtures: [{ ...f2, dmxAddress: 9 }],
    });
    const cleanReport = validateDmxPatch(store.getState().fixtures);
    expect(cleanReport.valid).toBe(true);
    expect(cleanReport.errors).toHaveLength(0);

    const sim = simulateStageLightingScenario(store.getState().fixtures, store.getState().venue);
    expect(sim.results).toHaveLength(2);
    expect(sim.results[0]?.centerIlluminanceLux).toBeGreaterThan(0);
    expect(sim.results[0]?.beamDiameterM).toBeGreaterThan(0);
  });
});
