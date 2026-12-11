import { describe, expect, test } from 'bun:test';
import {
  auditSensorCoverage,
  computeSensorPointDensity,
  createProjectFromPreset,
  evaluateSensorHeadCoverage,
  exportFlxJson,
  hydrateProjectorHead,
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

  test('A8: panoramic LiDAR (hokuyo-ust-10lx 270 deg) covers 120 deg target via planar-scan model and yields positive pointSpacingMm', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue = {
      ...project.venue,
      bounds: { min: { x: -6, y: 0, z: -6 }, max: { x: 6, y: 4, z: 6 } },
    };
    const lidar: SensorHead = {
      id: 'lidar-1',
      name: 'Hokuyo UST-10LX',
      specId: 'hokuyo-ust-10lx',
      position: { x: 0, y: 1.2, z: 0 },
      yawDeg: 0, // forward = -Z, right = +X
      pitchDeg: 0,
      power: true,
      mountMode: 'floor',
      cableLengthM: 10,
    };

    const dist = 3.0;
    const rad120 = (120 * Math.PI) / 180;
    const rad150 = (150 * Math.PI) / 180;
    const pt120 = { x: dist * Math.sin(rad120), y: 1.2, z: -dist * Math.cos(rad120) };
    const pt150 = { x: dist * Math.sin(rad150), y: 1.2, z: -dist * Math.cos(rad150) };

    const cov120 = evaluateSensorHeadCoverage(lidar, project.venue, { targetPoints: [pt120] });
    expect(cov120.evaluation.coveredCount).toBe(1);
    expect(cov120.evaluation.coveragePct).toBe(100);
    expect(cov120.evaluation.mmPerPxAtAvgDist).toBeNull();
    expect(cov120.evaluation.pointSpacingMmAtAvgDist).toBeGreaterThan(0);

    const cov150 = evaluateSensorHeadCoverage(lidar, project.venue, { targetPoints: [pt150] });
    expect(cov150.evaluation.coveredCount).toBe(0);

    for (const spec of Object.values(SENSOR_CATALOG)) {
      const density = computeSensorPointDensity(spec, 3.0);
      if (density.mmPerPx !== null) {
        expect(Number.isFinite(density.mmPerPx)).toBe(true);
        expect(density.mmPerPx).toBeGreaterThan(0);
      }
      expect(Number.isFinite(density.pointSpacingMm)).toBe(true);
      expect(density.pointSpacingMm!).toBeGreaterThan(0);
      expect(Number.isFinite(density.pointsPerM2)).toBe(true);
      expect(density.pointsPerM2!).toBeGreaterThan(0);
    }

    const hokuyoDensity = computeSensorPointDensity(SENSOR_CATALOG['hokuyo-ust-10lx'], 3.0);
    expect(hokuyoDensity.mmPerPx).toBeNull();
    // 3000 mm * tan(0.25 deg) ≈ 13.09 mm
    expect(hokuyoDensity.pointSpacingMm!).toBeGreaterThan(12);
    expect(hokuyoDensity.pointSpacingMm!).toBeLessThan(14.5);
  });

  test('D6: detects IR ToF interference without sync, validates daisy-chain sync, computes overlap & wall+floor calibration', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue = {
      ...project.venue,
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 8, y: 4, z: 8 } },
    };

    // Two overlapping Kinect v2 (iToF, multiSensorSync: null) -> must flag IR ToF interference
    const twoKinectV2: SensorHead[] = [
      {
        id: 'kv2-1',
        name: 'Kinect v2 Left',
        specId: 'microsoft-kinect-v2',
        position: { x: 2.5, y: 2.0, z: 1.0 },
        yawDeg: 180,
        pitchDeg: -10,
        power: true,
        mountMode: 'wall',
      },
      {
        id: 'kv2-2',
        name: 'Kinect v2 Right',
        specId: 'microsoft-kinect-v2',
        position: { x: 4.5, y: 2.0, z: 1.0 },
        yawDeg: 180,
        pitchDeg: -10,
        power: true,
        mountMode: 'wall',
      },
    ];
    const kinectAudit = auditSensorCoverage({ ...project, sensors: twoKinectV2 });
    expect(kinectAudit.overlapPct).toBeGreaterThan(0);
    expect(kinectAudit.findings.some((f) => f.category === 'interference')).toBe(true);

    // Two overlapping Femto Bolt without syncDaisyChained -> warns 'sync'; WITH syncDaisyChained -> warning cleared
    const femtoUnsynced: SensorHead[] = [
      {
        id: 'fb-1',
        name: 'Femto Bolt 1',
        specId: 'orbbec-femto-bolt',
        position: { x: 3.0, y: 2.2, z: 1.0 },
        yawDeg: 180,
        pitchDeg: -15,
        power: true,
        mountMode: 'wall',
        surfaceTarget: 'both',
      },
      {
        id: 'fb-2',
        name: 'Femto Bolt 2',
        specId: 'orbbec-femto-bolt',
        position: { x: 5.0, y: 2.2, z: 1.0 },
        yawDeg: 180,
        pitchDeg: -15,
        power: true,
        mountMode: 'wall',
        surfaceTarget: 'wall',
      },
    ];
    const unsyncedAudit = auditSensorCoverage({ ...project, sensors: femtoUnsynced });
    expect(unsyncedAudit.findings.some((f) => f.category === 'sync')).toBe(true);
    // Wall+floor combined targets > 36 default floor-only targets
    expect(unsyncedAudit.totalSamples).toBeGreaterThan(36);
    // Edge case: 0 projectors -> 0 camera-projector calibration tasks
    expect(unsyncedAudit.calibrationTasks.length).toBe(0);

    // With active projector -> registers 2 calibration tasks
    const withProjectorAudit = auditSensorCoverage({
      ...project,
      projectors: [
        hydrateProjectorHead({
          id: 'd6-pj',
          name: 'D6 PJ',
          groupId: '',
          specId: 'epson-eb-l210sf',
          position: { x: 4, y: 3, z: 2 },
        }),
      ],
      sensors: femtoUnsynced,
    });
    expect(withProjectorAudit.calibrationTasks.length).toBe(2);

    const femtoSynced = femtoUnsynced.map((s) => ({ ...s, syncDaisyChained: true }));
    const syncedAudit = auditSensorCoverage({ ...project, sensors: femtoSynced });
    expect(syncedAudit.findings.some((f) => f.category === 'sync' || f.category === 'interference')).toBe(false);

    // Edge case: powered-off duplicate sensor causes 0 interference and 0 overlap
    const oneOff = [femtoUnsynced[0]!, { ...femtoUnsynced[1]!, power: false }];
    const offAudit = auditSensorCoverage({ ...project, sensors: oneOff });
    expect(offAudit.overlapSampleCount).toBe(0);
    expect(offAudit.findings.some((f) => f.category === 'interference' || f.category === 'sync')).toBe(false);
  });
});
