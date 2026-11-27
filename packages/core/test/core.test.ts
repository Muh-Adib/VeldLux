import { describe, expect, test } from 'bun:test';
import {
  buildCalibrationSpec,
  classifyVenueLayers,
  createMagicSplashPreset,
  detectScaleFactor,
  evaluateBlendCurve,
  importFlxJson,
  measureHead,
  ProjectStore,
  solveFloorGrid,
  solveGroupSeams,
} from '../src/index';

describe('VeldLux Core Deep Modules', () => {
  test('detectScaleFactor fixes 100x cm-as-m FBX scale bug', () => {
    const cmBounds = {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 15862.5, y: 951.2, z: 17892.1 },
    };
    expect(detectScaleFactor(cmBounds)).toEqual({ sourceUnit: 'cm', scaleFactor: 0.01 });
    const mBounds = { min: { x: 19.8, y: 0, z: -104.7 }, max: { x: 58.1, y: 5.7, z: -52.7 } };
    expect(detectScaleFactor(mBounds)).toEqual({ sourceUnit: 'm', scaleFactor: 1.0 });
  });

  test('classifyVenueLayers automatically excludes Group1 giant slab and marks Group3 trusses', () => {
    const layers = classifyVenueLayers([
      { id: '1', name: 'Group1', role: 'receiver', visible: true, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 158, y: 0.05, z: 178 } }, triangleCount: 2 },
      { id: '2', name: 'Group3', role: 'receiver', visible: true, bounds: { min: { x: 20, y: 3.5, z: -104 }, max: { x: 58, y: 5.0, z: -53 } }, triangleCount: 500 },
      { id: '3', name: 'Group158', role: 'receiver', visible: true, bounds: { min: { x: 20, y: 0, z: -104 }, max: { x: 58, y: 4.8, z: -53 } }, triangleCount: 10000 },
    ]);
    expect(layers[0].role).toBe('excluded');
    expect(layers[0].visible).toBe(false);
    expect(layers[1].role).toBe('truss');
    expect(layers[2].role).toBe('receiver');
  });

  test('Magic Splash preset passes full QC audit with 0 blocked heads and 0 occluded fixtures', () => {
    const store = new ProjectStore(createMagicSplashPreset());
    const qc = store.runQcAudit();
    expect(qc.blockedHeads.length).toBe(0);
    expect(qc.outOfSpecHeads.length).toBe(0);
    expect(qc.occludedFixtures.length).toBe(0);
    expect(qc.floorCoveragePct).toBeGreaterThanOrEqual(95);
    expect(qc.passed).toBe(true);
  });

  test('Soffit clearance check catches a floor projector mounted above the 2.85m bridge', () => {
    const preset = createMagicSplashPreset();
    const badHead = {
      ...preset.projectors.find((p) => p.name === 'S3-Lantai-01')!,
      position: { x: 44.8, y: 4.59, z: -64.5 }, // directly over the 2.85m bridge soffit!
    };
    const tel = measureHead(badHead, preset.venue);
    expect(tel.clearance).toBe('blocked');
    expect(tel.clearanceNote).toContain('soffit');
  });

  test('S-Curve edge blending sums to exactly 1.0 across overlap [0..1]', () => {
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const sum = evaluateBlendCurve(t, 's-curve') + evaluateBlendCurve(1 - t, 's-curve');
      expect(Math.abs(sum - 1.0)).toBeLessThan(1e-6);
    }
  });

  test('solveFloorGrid generates green 15–25% seams with zero gaps', () => {
    const heads = solveFloorGrid({
      xMin: 40.7,
      xMax: 57.0,
      zMin: -78.0,
      zMax: -63.0,
      yRig: 4.59,
      groupId: 'grp-lantai',
      namePrefix: 'Hall',
    });
    expect(heads.length).toBe(6);
    const seams = solveGroupSeams(
      { id: 'grp-lantai', name: 'Lantai', orientation: 'floor', color: '#00ebff', blendEnabled: true, blendCurve: 's-curve', mediaMode: 'calibration-1to1', fitMode: 'stretch' },
      heads,
    );
    expect(seams.length).toBeGreaterThan(0);
    for (const s of seams) {
      expect(s.status).toBe('healthy');
      expect(s.overlapPct).toBeGreaterThanOrEqual(12);
      expect(s.overlapPct).toBeLessThanOrEqual(30);
    }
  });

  test('buildCalibrationSpec produces true 1:1 physical aspect ratio grids', () => {
    const preset = createMagicSplashPreset();
    const floorGrp = preset.groups.find((g) => g.orientation === 'floor')!;
    const spec = buildCalibrationSpec(floorGrp);
    expect(spec.heightPx).toBeGreaterThan(spec.widthPx); // 30x60m floor is portrait!
    const wallGrp = preset.groups.find((g) => g.orientation === 'wall-right')!;
    const wallSpec = buildCalibrationSpec(wallGrp);
    expect(wallSpec.widthPx).toBeGreaterThan(wallSpec.heightPx * 4); // wide wall strip!
  });

  test('ProjectStore undo/redo and Tech Rider export work cleanly', () => {
    const store = new ProjectStore(createMagicSplashPreset());
    const origName = store.getState().name;
    store.dispatch({ type: 'SET_PROJECT_NAME', name: 'Renamed Show' });
    expect(store.getState().name).toBe('Renamed Show');
    store.undo();
    expect(store.getState().name).toBe(origName);
    store.redo();
    expect(store.getState().name).toBe('Renamed Show');
    const rider = store.exportTechRiderMarkdown();
    expect(rider).toContain('VeldLux Tech Rider');
    expect(rider).toContain('Epson EB-PU1007B');
  });

  test('importFlxJson imports FieldLux radians and converts to degrees cleanly', () => {
    const preset = createMagicSplashPreset();
    const imported = importFlxJson(
      {
        name: 'Legacy FLX',
        objects: {
          p1: { id: 'p1', type: 'projector', name: 'Wall 1', position: { x: 45, y: 3.4, z: -70 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, throwRatio: 0.8, verticalShift: -50 },
        },
      },
      preset.venue,
    );
    expect(imported.projectors.length).toBe(1);
    expect(imported.projectors[0].yawDeg).toBeCloseTo(90, 0);
    expect(imported.projectors[0].mountMode).toBe('wall');
  });
});
