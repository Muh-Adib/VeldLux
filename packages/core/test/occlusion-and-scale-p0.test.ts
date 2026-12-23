import { describe, expect, test } from 'bun:test';
import {
  ATMOSPHERE_PRESETS,
  computeAtmosphereExtinction,
  createProjectFromPreset,
  detectScaleFactor,
  evaluatePointVisibilityCpu,
  extractVenueTargetPartitions,
  getProjectorSpec,
  measureHead,
  planVenueProjectorsAndFeasibility,
  PROJECTOR_CATALOG,
  ProjectStore,
  registerVenueMeshBuffers,
  validateHeadAgainstSpec,
  type LayerMeshBuffer,
  type Venue,
} from '../src/index';

function buildQuadPositions(
  corners: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]],
): { positions: Float32Array; normals: Float32Array } {
  const [p0, p1, p2, p3] = corners;
  const ax = p1[0] - p0[0];
  const ay = p1[1] - p0[1];
  const az = p1[2] - p0[2];
  const bx = p2[0] - p0[0];
  const by = p2[1] - p0[1];
  const bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  const positions = new Float32Array([
    ...p0, ...p1, ...p2,
    ...p0, ...p2, ...p3,
  ]);
  const normals = new Float32Array([
    nx, ny, nz, nx, ny, nz, nx, ny, nz,
    nx, ny, nz, nx, ny, nz, nx, ny, nz,
  ]);
  return { positions, normals };
}

function makeOcclusionVenue(scale = 1): Venue {
  const s = scale;
  const front = buildQuadPositions([
    [2 * s, 0, -0.8 * s],
    [2 * s, 0, 0.8 * s],
    [2 * s, 4 * s, 0.8 * s],
    [2 * s, 4 * s, -0.8 * s],
  ]);
  const back = buildQuadPositions([
    [5 * s, 0, -4 * s],
    [5 * s, 0, 4 * s],
    [5 * s, 4 * s, 4 * s],
    [5 * s, 4 * s, -4 * s],
  ]);
  // Pillar box front face at x = -1.5s, z in [-0.4s, +0.4s]
  const pillar = buildQuadPositions([
    [-1.5 * s, 0, -0.4 * s],
    [-1.5 * s, 0, 0.4 * s],
    [-1.5 * s, 4 * s, 0.4 * s],
    [-1.5 * s, 4 * s, -0.4 * s],
  ]);
  const leftWall = buildQuadPositions([
    [-4.5 * s, 0, -4 * s],
    [-4.5 * s, 0, 4 * s],
    [-4.5 * s, 4 * s, 4 * s],
    [-4.5 * s, 4 * s, -4 * s],
  ]);
  // Reversed-normal unobstructed tilted wall at z = -4.5s (normal intentionally flipped away from projector)
  const reversedTilted = buildQuadPositions([
    [-3 * s, 0, -4.5 * s],
    [-3 * s, 4 * s, -5.2 * s],
    [3 * s, 4 * s, -5.2 * s],
    [3 * s, 0, -4.5 * s],
  ]);

  const buffers: LayerMeshBuffer[] = [
    { layerId: 'front-wall', name: 'Front Opaque Wall', ...front },
    { layerId: 'back-wall', name: 'Back Hidden Wall', ...back },
    { layerId: 'center-pillar', name: 'KOL Pillar', ...pillar },
    { layerId: 'left-wall', name: 'Left Receiver Wall', ...leftWall },
    { layerId: 'tilted-reversed', name: 'Tilted Reversed Wall', ...reversedTilted },
  ];

  const venueId = `venue-occ-${s}`;
  registerVenueMeshBuffers(venueId, buffers);

  return {
    id: venueId,
    name: `Occlusion Test (${s}x)`,
    fileName: 'occlusion-test.obj',
    sourceUnit: 'm',
    scaleFactor: 1.0,
    reflectance: 0.72,
    screenGain: 1.0,
    ceilingLidHidden: false,
    bounds: {
      min: { x: -5 * s, y: 0, z: -5.5 * s },
      max: { x: 5.5 * s, y: 4.5 * s, z: 4.5 * s },
    },
    layers: [
      {
        id: 'front-wall',
        name: 'Front Opaque Wall',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 1.99 * s, y: 0, z: -1.5 * s }, max: { x: 2.01 * s, y: 4 * s, z: 1.5 * s } },
        triangleCount: 2,
      },
      {
        id: 'back-wall',
        name: 'Back Hidden Wall',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 4.99 * s, y: 0, z: -4 * s }, max: { x: 5.01 * s, y: 4 * s, z: 4 * s } },
        triangleCount: 2,
      },
      {
        id: 'center-pillar',
        name: 'KOL Pillar',
        role: 'occluder',
        visible: true,
        bounds: { min: { x: -1.55 * s, y: 0, z: -0.4 * s }, max: { x: -1.45 * s, y: 4 * s, z: 0.4 * s } },
        triangleCount: 2,
      },
      {
        id: 'left-wall',
        name: 'Left Receiver Wall',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: -4.51 * s, y: 0, z: -4 * s }, max: { x: -4.49 * s, y: 4 * s, z: 4 * s } },
        triangleCount: 2,
      },
      {
        id: 'tilted-reversed',
        name: 'Tilted Reversed Wall',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: -3 * s, y: 0, z: -5.2 * s }, max: { x: 3 * s, y: 4 * s, z: -4.5 * s } },
        triangleCount: 2,
      },
    ],
    trusses: [],
    soffits: [],
  };
}

describe('P0 Physical Scale/Resize, First-Hit Occlusion, ViewSonic Spec Master & Scientific Atmosphere', () => {
  test('displayUnit (m/cm/mm) invariance & 2x physical resize scales area 4x, lux ~0.25x, keeps hardware unchanged, and supports atomic Undo', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'pj-scale',
          name: 'Scale Head',
          specId: 'viewsonic-lsc601wu',
          mountMode: 'nadir',
          pitchDeg: -90,
          position: { x: 0, y: 4.0, z: 0 },
          throwRatio: 1.2,
          vShiftPct: 0,
        },
      ],
    });

    const p0 = store.getState().projectors[0]!;
    const tel1x = measureHead(p0, store.getState().venue, store.getState().ambientLux);

    // Changing display unit MUST NOT affect internal coordinates, image size, or lux
    for (const unit of ['cm', 'mm', 'm'] as const) {
      store.dispatch({ type: 'SET_DISPLAY_UNIT', unit });
      const cur = store.getState();
      const telUnit = measureHead(cur.projectors[0]!, cur.venue, cur.ambientLux);
      expect(cur.displayUnit).toBe(unit);
      expect(telUnit.beamWidthM).toBe(tel1x.beamWidthM);
      expect(telUnit.centerLux).toBe(tel1x.centerLux);
      expect(cur.projectors[0]!.position.y).toBe(4.0);
    }

    // 2x physical resize with devices scaled proportionally: 2x width, 4x area, ~0.25x lux, hardware unchanged
    store.dispatch({ type: 'RESIZE_VENUE_PHYSICAL', factor: 2, mode: 'scale-with-devices' });
    const doubled = store.getState();
    const p2x = doubled.projectors[0]!;
    const tel2x = measureHead(p2x, doubled.venue, doubled.ambientLux);
    expect(p2x.position.y).toBeCloseTo(8.0, 5);
    expect(p2x.lumens).toBe(p0.lumens);
    expect(p2x.throwRatio).toBe(p0.throwRatio);
    expect(tel2x.beamWidthM).toBeCloseTo(tel1x.beamWidthM * 2, 2);
    expect(tel2x.beamHeightM).toBeCloseTo(tel1x.beamHeightM * 2, 2);
    expect(tel2x.centerLux).toBeGreaterThan(tel1x.centerLux * 0.22);
    expect(tel2x.centerLux).toBeLessThan(tel1x.centerLux * 0.28);

    // Atomic Undo restores original venue + mesh buffers + coordinates
    store.undo();
    const restored = store.getState();
    expect(restored.projectors[0]!.position.y).toBeCloseTo(4.0, 5);
    const telRestored = measureHead(restored.projectors[0]!, restored.venue, restored.ambientLux);
    expect(telRestored.centerLux).toBe(tel1x.centerLux);
  });

  test('CPU first-hit occlusion blocks back wall behind front wall, casts column shadow, and preserves reversed-normal & scaled (0.01x/1x/100x) walls', () => {
    // 1) Calibrated 1:1 meter geometry (plus 2x & 0.5x multi-scale calibrated throws inside 0.2..90m lens range)
    for (const s of [0.5, 1, 2]) {
      const venue = makeOcclusionVenue(s);
      const pjRight = {
        id: 'pj-r',
        name: 'Right Wall PJ',
        specId: 'viewsonic-lsc601wu',
        groupId: '',
        power: true,
        beamPreview: true,
        position: { x: 0, y: 2 * s, z: 0 },
        mountMode: 'wall' as const,
        pitchDeg: 0,
        yawDeg: -90, // aims +X
        rollDeg: 0,
        throwRatio: 0.7,
        vShiftPct: 0,
        hShiftPct: 0,
        lumens: 6000,
        resX: 1920,
        resY: 1200,
        masks: [],
      };

      // Front wall center at x = 2s is visible
      const hitFront = evaluatePointVisibilityCpu({ x: 2 * s, y: 2 * s, z: 0 }, { x: -1, y: 0, z: 0 }, pjRight, venue);
      expect(hitFront.visible).toBe(true);
      // Back wall center at x = 5s (directly behind Front Wall) MUST BE OCCLUDED!
      const hitBackBlocked = evaluatePointVisibilityCpu({ x: 5 * s, y: 2 * s, z: 0 }, { x: -1, y: 0, z: 0 }, pjRight, venue);
      expect(hitBackBlocked.visible).toBe(false);
      expect(hitBackBlocked.reason).toBe('occluded');
      expect(hitBackBlocked.occluderLayerId).toBe('front-wall');
      // Back wall flank OUTSIDE Front Wall (z = +2.3s) IS VISIBLE!
      const hitBackFlank = evaluatePointVisibilityCpu({ x: 5 * s, y: 2 * s, z: 2.3 * s }, { x: -1, y: 0, z: 0 }, pjRight, venue);
      expect(hitBackFlank.visible).toBe(true);

      // Pillar shadow check on Left Wall (aiming -X)
      const pjLeft = { ...pjRight, id: 'pj-l', yawDeg: 90, throwRatio: 0.5 };
      const shadowBehindPillar = evaluatePointVisibilityCpu({ x: -4.5 * s, y: 2 * s, z: 0 }, { x: 1, y: 0, z: 0 }, pjLeft, venue);
      expect(shadowBehindPillar.visible).toBe(false);
      expect(shadowBehindPillar.reason).toBe('occluded');
      expect(shadowBehindPillar.occluderLayerId).toBe('center-pillar');
      const flankClear = evaluatePointVisibilityCpu({ x: -4.5 * s, y: 2 * s, z: 2.2 * s }, { x: 1, y: 0, z: 0 }, pjLeft, venue);
      expect(flankClear.visible).toBe(true);

      // Unobstructed tilted reversed-normal wall aims -Z (yaw=0) -> remains VISIBLE!
      const pjTilted = { ...pjRight, id: 'pj-tilt', yawDeg: 0, throwRatio: 0.8 };
      const hitReversed = evaluatePointVisibilityCpu({ x: 0, y: 2 * s, z: -4.85 * s }, { x: 0, y: 0.17, z: -0.98 }, pjTilted, venue);
      expect(hitReversed.visible).toBe(true);
    }

    // 2) Unit normalization check for 0.01x (cm->m), 1x (m->m), and 0.001x (mm->m) source scales
    expect(detectScaleFactor({ min: { x: 0, y: 0, z: 0 }, max: { x: 4000, y: 500, z: 5000 } }).scaleFactor).toBe(0.01);
    expect(detectScaleFactor({ min: { x: 0, y: 0, z: 0 }, max: { x: 15, y: 5, z: 12 } }).scaleFactor).toBe(1.0);
    expect(detectScaleFactor({ min: { x: 0, y: 0, z: 0 }, max: { x: 65000, y: 6000, z: 45000 } }).scaleFactor).toBe(0.001);
  });

  test('ViewSonic PDF catalog specs, asymmetric shift & screen size bounds, and Koschmieder atmosphere audit', async () => {
    const lsd400 = getProjectorSpec('viewsonic-lsd400hd-st');
    expect(lsd400.lumens).toBe(4000);
    expect(lsd400.centerLumens).toBe(4800);
    expect(lsd400.resX).toBe(1920);
    expect(lsd400.resY).toBe(1080);
    expect(lsd400.throwRatioMin).toBe(0.5);
    expect(lsd400.focalLengthMmRange).toBeNull();
    expect(lsd400.vShiftMaxPct).toBe(0);
    expect(lsd400.provenance).toBe('manufacturer-verified');

    const lsc600 = PROJECTOR_CATALOG['viewsonic-lsc600wu-st']!;
    expect(lsc600.lumens).toBe(6000);
    expect(lsc600.resX).toBe(1920);
    expect(lsc600.resY).toBe(1200);
    expect(lsc600.throwRatioMin).toBe(0.44);
    expect(lsc600.screenSizeDiagInchRange).toEqual([55, 180]);
    const overSize = validateHeadAgainstSpec(lsc600.id, 0.44, 0, 0, { beamWidthM: 6.0, beamHeightM: 3.75 });
    expect(overSize.valid).toBe(false);
    expect(overSize.issues.some((m) => m.includes('180'))).toBe(true);

    const lsc601 = PROJECTOR_CATALOG['viewsonic-lsc601wu']!;
    expect(lsc601.vShiftMinPct).toBe(0);
    expect(lsc601.vShiftMaxPct).toBe(45);
    expect(validateHeadAgainstSpec(lsc601.id, 1.4, -10, 0).valid).toBe(false);
    expect(validateHeadAgainstSpec(lsc601.id, 1.4, 30, 15).valid).toBe(true);

    // Scientific atmosphere check: RH alone with clear air (fogDensity = 0) yields 0 extinction + warning
    const humidClear = computeAtmosphereExtinction(0, 88);
    expect(humidClear.extinctionBeta).toBe(0);
    expect(humidClear.aerosolState).toBe('clear-air');
    expect(humidClear.humidityCaveat).toContain('RH 88%');
    expect(ATMOSPHERE_PRESETS['heavy-fog'].visibilityM!).toBeLessThan(ATMOSPHERE_PRESETS['humid-waterpark'].visibilityM!);

    // Feasibility advisor populates opticalStatus, imageDiagInches, angularPixelArcmin & compares ViewSonic PDF models
    const blank = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const parts = extractVenueTargetPartitions(blank.venue);
    expect(parts.length).toBeGreaterThan(0);
    const plan = planVenueProjectorsAndFeasibility(blank, { specId: 'viewsonic-lsd400hd-st' });
    expect(plan.modelComparisons.some((r) => r.specId === 'viewsonic-lsc600wu-st')).toBe(true);
    expect(plan.partitions[0]!.imageDiagInches).toBeGreaterThan(0);
    expect(plan.partitions[0]!.angularPixelArcmin).toBeGreaterThan(0);
    expect(plan.partitions[0]!.readabilityAssessment.length).toBeGreaterThan(10);

    // materializePartitionPlanToHeads must respect vShiftMaxPct === 0 and asymmetric vShiftMinPct
    const { materializePartitionPlanToHeads } = await import('../src/index');
    for (const sid of ['viewsonic-lsd400hd-st', 'viewsonic-lsc600wu-st', 'viewsonic-lsc601wu'] as const) {
      const pSpec = planVenueProjectorsAndFeasibility(blank, { specId: sid });
      const mat = materializePartitionPlanToHeads(blank.venue, pSpec);
      const specObj = getProjectorSpec(sid);
      const minV = specObj.vShiftMinPct ?? -specObj.vShiftMaxPct;
      for (const h of mat.heads) {
        expect(h.vShiftPct).toBeGreaterThanOrEqual(minV);
        expect(h.vShiftPct).toBeLessThanOrEqual(specObj.vShiftMaxPct);
      }
    }
  });
});
