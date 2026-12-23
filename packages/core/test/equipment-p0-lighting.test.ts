import { describe, expect, test } from 'bun:test';
import {
  ATMOSPHERE_CATALOG,
  checkProjectorLensCompatibility,
  computePowerAndNetworkSummary,
  createProjectFromPreset,
  evaluateLedWallGroup,
  hydrateStageFixture,
  LED_WALL_CATALOG,
  LIGHTING_CATALOG,
  simulateStageLightingScenario,
  summarizeAtmosphereDevices,
  validateCatalogProvenance,
  validateDmxPatch,
  type LedWallGroup,
  type StageFixture,
} from '../src/index';

describe('Tahap 4 — Equipment P0 Data Contract (A04 / A06)', () => {
  test('catalog provenance contract: all specs carry explicit source/provenance and never fake 0 for unknown', () => {
    const audit = validateCatalogProvenance();
    expect(audit.valid).toBe(true);
    expect(audit.errors).toEqual([]);
    expect(Object.keys(LIGHTING_CATALOG).length).toBeGreaterThanOrEqual(4);
    expect(Object.keys(LED_WALL_CATALOG).length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(ATMOSPHERE_CATALOG).length).toBeGreaterThanOrEqual(2);

    // At least one lighting spec models unknown lumens as null (never 0)
    const unknownLumensSpec = Object.values(LIGHTING_CATALOG).find((s) => s.lumens.value === null);
    expect(unknownLumensSpec).toBeDefined();
  });

  test('projector + lens compatibility validates throwRatio and shift limits against catalog', () => {
    const ok = checkProjectorLensCompatibility({
      specId: 'epson-eb-l630su',
      throwRatio: 0.9,
      vShiftPct: -45,
      hShiftPct: 0,
    });
    expect(ok.compatible).toBe(true);

    const badThrow = checkProjectorLensCompatibility({
      specId: 'epson-eb-l630su',
      throwRatio: 2.5,
      vShiftPct: 0,
      hShiftPct: 0,
    });
    expect(badThrow.compatible).toBe(false);
    expect(badThrow.issues.some((i) => i.includes('throw'))).toBe(true);

    const unknownSpec = checkProjectorLensCompatibility({
      specId: 'custom-unlisted',
      throwRatio: 1.0,
      vShiftPct: 0,
      hShiftPct: 0,
    });
    expect(unknownSpec.compatible).toBe(false);
    expect(unknownSpec.provenance).toBe('unknown-spec');
  });

  test('DMX patch validator catches overlap, out-of-range (1..512), and unpatched fixtures', () => {
    const fxA = hydrateStageFixture({
      id: 'fx-a',
      name: 'Wash 1',
      kind: 'led-par',
      specId: 'generic-led-par-rgbw',
      dmxModeName: '8ch-RGBW',
      dmxUniverse: 1,
      dmxAddress: 1,
      position: { x: -2, y: 5, z: 0 },
      target: { x: -2, y: 0, z: 0 },
    });
    const fxOverlap = hydrateStageFixture({
      id: 'fx-b',
      name: 'Wash 2 (Overlap)',
      kind: 'led-par',
      specId: 'generic-led-par-rgbw',
      dmxModeName: '8ch-RGBW',
      dmxUniverse: 1,
      dmxAddress: 5, // overlaps 1..8
      position: { x: 0, y: 5, z: 0 },
      target: { x: 0, y: 0, z: 0 },
    });
    const fxOutOfRange = hydrateStageFixture({
      id: 'fx-c',
      name: 'Mover Boundary',
      kind: 'moving-head',
      specId: 'generic-spot-moving-head',
      dmxModeName: '16ch-Standard',
      dmxUniverse: 1,
      dmxAddress: 505, // 505+16-1 = 520 > 512!
      position: { x: 2, y: 5, z: 0 },
      target: { x: 2, y: 0, z: 0 },
    });
    const fxUnpatched = hydrateStageFixture({
      id: 'fx-d',
      name: 'Unpatched Par',
      kind: 'led-par',
      specId: 'generic-led-par-rgbw',
      position: { x: 4, y: 5, z: 0 },
      target: { x: 4, y: 0, z: 0 },
    });

    const patch = validateDmxPatch([fxA, fxOverlap, fxOutOfRange, fxUnpatched]);
    expect(patch.errors.some((e) => e.code === 'dmx-overlap' && e.universe === 1)).toBe(true);
    expect(patch.errors.some((e) => e.code === 'dmx-out-of-range' && e.fixtureId === 'fx-c')).toBe(true);
    expect(patch.warnings.some((w) => w.code === 'dmx-unpatched' && w.fixtureId === 'fx-d')).toBe(true);
  });

  test('LED wall hierarchy derives resolution/pitch/power and checks pixel-map [0,1] bounds', () => {
    const group: LedWallGroup = {
      id: 'led-main',
      name: 'Upstage Main LED',
      specId: 'absen-pl25-pro-v10',
      cols: 8,
      rows: 4,
      origin: { x: -2, y: 1, z: -5 },
      rotationDeg: 0,
      processorCount: 1,
      mapping: { sourceGroupId: 'grp-kanan', u0: 0, v0: 0, u1: 1, v1: 1 },
    };
    const res = evaluateLedWallGroup(group);
    expect(res.cabinetCount).toBe(32);
    // Absen PL2.5 Pro V10: 200×200 px, 500×500 mm, 680 W/m² max → 170 W/cabinet (derived)
    expect(res.totalRes).toEqual({ w: 8 * 200, h: 4 * 200 });
    expect(res.physicalSizeM).toEqual({ w: 4, h: 2 });
    expect(res.pixelPitchMm).toBeCloseTo(2.5, 2);
    expect(res.powerWattsMax.value).toBe(5440);
    expect(res.powerWattsMax.provenance).toBe('derived');
    expect(res.powerWattsAvg.value).toBe(1840);
    expect(res.weightKg).toBe(281.6);
    expect(res.valid).toBe(true);

    // Invalid processor & pixel-map bounds & unknown spec power stays null
    const badGroup: LedWallGroup = {
      ...group,
      id: 'led-bad',
      specId: 'unknown-cabinet-power',
      processorCount: 0,
      mapping: { sourceGroupId: 'grp-kanan', u0: -0.2, v0: 0, u1: 1.5, v1: 1 },
    };
    const badRes = evaluateLedWallGroup(badGroup);
    expect(badRes.valid).toBe(false);
    expect(badRes.powerWattsMax.value).toBeNull();
    expect(badRes.issues.length).toBeGreaterThanOrEqual(2);
  });

  test('power & network summary separates installed, operating, and unknown loads (never fake 0)', () => {
    const base = createProjectFromPreset('blank-studio');
    const fxOn = hydrateStageFixture({
      id: 'fx-on',
      name: 'Active Par',
      kind: 'led-par',
      power: true,
      powerWatts: 180,
      position: { x: 0, y: 4, z: 0 },
      target: { x: 0, y: 0, z: 0 },
    });
    const fxOff = hydrateStageFixture({
      id: 'fx-off',
      name: 'Standby Dimmer',
      kind: 'dmx-dimmer',
      power: false,
      powerWatts: 1200,
      ipRequired: true,
      position: { x: 2, y: 1, z: 0 },
      target: { x: 2, y: 0, z: 0 },
    });
    const fxUnknownPower: StageFixture = {
      ...hydrateStageFixture({
        id: 'fx-unk',
        name: 'Custom Unknown Load',
        kind: 'moving-head',
        specId: 'unknown-load-fixture',
        position: { x: -2, y: 4, z: 0 },
        target: { x: -2, y: 0, z: 0 },
      }),
      powerWatts: 0, // simulated legacy unknown wattage when paired with unresolved specId
    };
    const ledWall: LedWallGroup = {
      id: 'led-1',
      name: 'Stage Wall',
      specId: 'absen-pl25-pro-v10',
      cols: 4,
      rows: 2,
      origin: { x: 0, y: 1, z: -4 },
      rotationDeg: 0,
      processorCount: 1,
      power: true,
    };

    const summary = computePowerAndNetworkSummary(base.projectors, [fxOn, fxOff, fxUnknownPower], [ledWall]);
    expect(summary.operatingLoadW).toBeGreaterThanOrEqual(180);
    expect(summary.installedLoadW).toBeGreaterThanOrEqual(summary.operatingLoadW + 1200);
    expect(summary.unknownLoadCount).toBeGreaterThanOrEqual(1);
    expect(summary.headroomPct).toBe(20);
    expect(summary.recommendedWithHeadroomW).toBe(Math.round(summary.installedLoadW * 1.2));
    expect(summary.network.ipDeviceCount).toBeGreaterThanOrEqual(2); // dimmer node + LED processor
    expect(summary.disclaimer).toContain('not an electrical circuit audit');
  });

  test('fog/haze atmosphere summary marks planning-only (NOT CFD)', () => {
    const hazer = hydrateStageFixture({
      id: 'fog-1',
      name: 'Stage Hazer',
      kind: 'fog-machine',
      specId: 'generic-touring-hazer',
      position: { x: -4, y: 0.5, z: -3 },
      target: { x: 0, y: 1.5, z: 0 },
    });
    const summary = summarizeAtmosphereDevices([hazer]);
    expect(summary.count).toBe(1);
    expect(summary.cfdSimulated).toBe(false);
    expect(summary.planningNote).toContain('NOT CFD');
  });
});

describe('Tahap 5 — Analytical Stage Lighting Simulation Across Scenarios', () => {
  test('computes beam/field cone footprints & illuminance bounds across 4 scenarios without faking unknowns', () => {
    const base = createProjectFromPreset('blank-studio');
    const scenarios = [
      // 1. Front Wash (LED PAR)
      hydrateStageFixture({
        id: 'sc-wash',
        name: 'FOH Warm Wash',
        kind: 'led-par',
        specId: 'generic-led-par-rgbw',
        position: { x: 0, y: 6, z: 4 },
        target: { x: 0, y: 1, z: -2 },
        beamAngleDeg: 25,
        intensity: 100,
        lumens: 4500,
      }),
      // 2. Narrow Moving Head Backlight / Beam
      hydrateStageFixture({
        id: 'sc-beam',
        name: 'Upstage Spot Beam',
        kind: 'moving-head',
        specId: 'generic-spot-moving-head',
        position: { x: 3, y: 6, z: -4 },
        target: { x: 0, y: 0, z: 0 },
        beamAngleDeg: 14,
        fieldAngleDeg: 20,
        intensity: 80,
        lumens: 12000,
      }),
      // 3. Unknown Lumen Fixture -> centerIlluminanceLux must be null, NOT 0
      hydrateStageFixture({
        id: 'sc-unk',
        name: 'No-Datasheet Wash',
        kind: 'fountain-wash',
        specId: 'unknown-lumens-fixture',
        position: { x: -3, y: 5, z: 0 },
        target: { x: -3, y: 0, z: 0 },
        beamAngleDeg: 30,
        intensity: 100,
        lumens: null,
      }),
      // 4. Fog / planning-only fixture (not an illumination emitter)
      hydrateStageFixture({
        id: 'sc-fog',
        name: 'Floor Fogger',
        kind: 'fog-machine',
        specId: 'generic-touring-hazer',
        position: { x: -5, y: 0.4, z: -2 },
        target: { x: 0, y: 1, z: 0 },
      }),
    ];

    const report = simulateStageLightingScenario(scenarios, base.venue);
    expect(report.results.length).toBe(4);

    const wash = report.results.find((r) => r.fixtureId === 'sc-wash')!;
    expect(wash.modelKind).toBe('analytical-cone-estimate');
    expect(wash.beamDiameterM).toBeGreaterThan(2);
    expect(wash.fieldDiameterM).toBeGreaterThanOrEqual(wash.beamDiameterM!);
    expect(wash.centerIlluminanceLux).toBeGreaterThan(0);

    const beam = report.results.find((r) => r.fixtureId === 'sc-beam')!;
    expect(beam.beamDiameterM).toBeLessThan(wash.beamDiameterM!); // tighter beam cone

    const unk = report.results.find((r) => r.fixtureId === 'sc-unk')!;
    expect(unk.centerIlluminanceLux).toBeNull(); // Unknown is null, never fake 0!

    const fog = report.results.find((r) => r.fixtureId === 'sc-fog')!;
    expect(fog.modelKind).toBe('planning-only');

    expect(report.provenance).toBe('estimated:simulation');
    expect(report.limitations.some((l) => l.toLowerCase().includes('volumetric'))).toBe(true);
    expect(report.limitations.some((l) => l.toLowerCase().includes('safety'))).toBe(true);
  });

  test('review regression: catalog beam/power inheritance, unknown DMX mode, and NaN fail-closed guards', () => {
    const base = createProjectFromPreset('blank-studio');
    // 1. hydrateStageFixture with specId but no beamAngleDeg must inherit catalog 14° (not FIXTURE_DEFAULTS 18°)
    const hydratedSpot = hydrateStageFixture({
      id: 'hyd-spot',
      name: 'Catalog Spot',
      kind: 'moving-head',
      specId: 'generic-spot-moving-head',
      position: { x: 0, y: 6, z: 0 },
      target: { x: 0, y: 0, z: 0 },
    });
    expect(hydratedSpot.beamAngleDeg).toBe(14);
    expect(hydratedSpot.powerWatts).toBe(380);

    // 2. Unknown DMX mode & NaN universe/address fail cleanly
    const dmxCheck = validateDmxPatch([
      { ...hydratedSpot, dmxUniverse: 1, dmxAddress: 1, dmxModeName: 'nonexistent-mode' },
      { ...hydratedSpot, id: 'nan-fx', name: 'NaN Addr', dmxUniverse: Number.NaN, dmxAddress: 1, dmxModeName: '16ch-Standard' },
    ]);
    expect(dmxCheck.warnings.some((w) => w.code === 'dmx-unpatched' && w.fixtureId === 'hyd-spot')).toBe(true);
    expect(dmxCheck.errors.some((e) => e.code === 'dmx-out-of-range' && e.fixtureId === 'nan-fx')).toBe(true);

    // 3. NaN LED wall cols/UV fail validation
    const nanWall = evaluateLedWallGroup({
      id: 'led-nan',
      name: 'NaN Wall',
      specId: 'absen-pl25-pro-v10',
      cols: Number.NaN,
      rows: 2,
      origin: { x: 0, y: 1, z: -2 },
      rotationDeg: 0,
      processorCount: 1,
      mapping: { sourceGroupId: 'g1', u0: Number.NaN, v0: 0, u1: 1, v1: 1 },
    });
    expect(nanWall.valid).toBe(false);

    // 4. simulateStageLightingScenario uses inherited 14° beam cone without override
    const sim = simulateStageLightingScenario([hydratedSpot], base.venue);
    expect(sim.results[0].beamDiameterM).toBeCloseTo(2 * 6 * Math.tan((7 * Math.PI) / 180), 1);
  });
});
