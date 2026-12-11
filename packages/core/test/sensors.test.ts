import { describe, expect, test } from 'bun:test';
import {
  auditSensorCoverage,
  computeSensorPointDensity,
  createProjectFromPreset,
  evaluateSensorHeadCoverage,
  exportFlxJson,
  importFlxJson,
  loadVenueFrom3DAsset,
  ProjectStore,
  SENSOR_CATALOG,
  type SensorHead,
} from '../src';

describe('Phase 7 — 3D Sensor Coverage, BVH Occlusion, Point Density & Store Round-Trip', () => {
  test('computeSensorPointDensity reflects distance falloff and spec resolution differences', () => {
    const bolt = SENSOR_CATALOG['orbbec-femto-bolt']!;
    const d435 = SENSOR_CATALOG['intel-realsense-d435']!;

    const near = computeSensorPointDensity(bolt, 1.5);
    const far = computeSensorPointDensity(bolt, 4.5);
    expect(far.mmPerPx!).toBeGreaterThan(near.mmPerPx! * 2.5);
    expect(far.pointsPerM2!).toBeLessThan(near.pointsPerM2!);

    const d435At2m = computeSensorPointDensity(d435, 2.0);
    expect(d435At2m.mmPerPx).toBeGreaterThan(0);
  });

  test('detects BVH pillar occlusion blind spots using raycastVenue()', async () => {
    // Load synthetic 12x4x10m room with a central pillar acting as an occluder
    const obj = `
v 0 0 0
v 12 0 0
v 12 4 0
v 0 4 0
v 0 0 10
v 12 0 10
v 12 4 10
v 0 4 10
o WALL_ROOM
f 1 2 3 4
o PILLAR_CENTER
v 5.5 0 4.5
v 6.5 0 4.5
v 6.5 4 4.5
v 5.5 4 4.5
v 5.5 0 5.5
v 6.5 0 5.5
v 6.5 4 5.5
v 5.5 4 5.5
f 9 10 11 12
f 13 14 15 16
`;
    const venue = await loadVenueFrom3DAsset(Buffer.from(obj, 'utf8'), 'pillar-sensor-test.obj');
    const sensor: SensorHead = {
      id: 's-1',
      name: 'Femto Bolt Front',
      specId: 'orbbec-femto-bolt',
      position: { x: 6, y: 2.0, z: 0.5 },
      yawDeg: 180, // Aiming +Z into the room toward z=10
      pitchDeg: 0,
      power: true,
      mountMode: 'wall',
      cableLengthM: 4.5, // exceeds 2.0 m USB passive limit -> warning!
    };

    const targetBehindPillar = { x: 6, y: 1.5, z: 5.8 }; // blocked by PILLAR_CENTER at z=4.5..5.5
    const targetOpenLeft = { x: 3.5, y: 1.5, z: 4.0 }; // unoccluded & within 5.46 m range

    const res = evaluateSensorHeadCoverage(sensor, venue, {
      targetPoints: [targetBehindPillar, targetOpenLeft],
    });
    expect(res.evaluation.coveredCount).toBe(1);
    expect(res.evaluation.occludedCount).toBe(1);
    expect(res.evaluation.cableOk).toBe(false);
    expect(res.findings.some((f) => f.category === 'usb-cable')).toBe(true);
    expect(res.findings.some((f) => f.category === 'occlusion')).toBe(true);
  });

  test('ProjectStore UPSERT_SENSORS, DELETE_SENSOR, undo/redo, and .flx.json round-trip persist sensors', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    const mega: SensorHead = {
      id: 'mega-1',
      name: 'Femto Mega PoE',
      specId: 'orbbec-femto-mega',
      position: { x: 2, y: 2.5, z: 1 },
      yawDeg: 180,
      pitchDeg: -10,
      power: true,
      mountMode: 'wall',
      cableLengthM: 25, // PoE+ CAT6 100 m -> ok!
    };

    store.dispatch({ type: 'UPSERT_SENSORS', sensors: [mega] });
    expect(store.getState().sensors?.length).toBe(1);

    const audit = auditSensorCoverage(store.getState());
    expect(audit.sensorCount).toBe(1);
    expect(audit.heads[0]?.cableOk).toBe(true);

    const flx = exportFlxJson(store.getState());
    const reopened = importFlxJson(flx, store.getState().venue);
    expect(reopened.sensors?.length).toBe(1);
    expect(reopened.sensors?.[0]?.specId).toBe('orbbec-femto-mega');

    store.dispatch({ type: 'DELETE_SENSOR', id: 'mega-1' });
    expect(store.getState().sensors?.length).toBe(0);
    store.undo();
    expect(store.getState().sensors?.length).toBe(1);
  });
});
