import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  ATMOSPHERE_PRESETS,
  computeAtmosphereExtinction,
  createProjectFromPreset,
  evaluatePartitionProjectorPlan,
  extractVenueTargetPartitions,
  getProjectorSpec,
  LIGHTING_SCENARIO_PRESETS,
  loadVenueFrom3DAsset,
  materializePartitionPlanToHeads,
  planVenueProjectorsAndFeasibility,
  ProjectStore,
  splitTargetPartition,
  SURFACE_MATERIAL_PRESETS,
  withHeadlessImageShim,
} from '../src/index';

const FIXTURES_DIR = resolve(import.meta.dir, 'fixtures');
const WAHANA_FBX = resolve(import.meta.dir, '../../../data/magic-splash/WAHANA_1.fbx');

describe('Target Surface Partitioning, Projector Count & Realistic Atmosphere Feasibility', () => {
  test('extractVenueTargetPartitions extracts walls + floor in meters on box-interior.obj and column-room.obj, with pillar toggle & split area conservation', async () => {
    const boxBuf = await Bun.file(resolve(FIXTURES_DIR, 'box-interior.obj')).arrayBuffer();
    const boxVenue = await withHeadlessImageShim(() =>
      loadVenueFrom3DAsset(boxBuf, 'box-interior.obj'),
    );
    const boxParts = extractVenueTargetPartitions(boxVenue);
    expect(boxParts.some((p) => p.orientation === 'floor' && p.enabled)).toBe(true);
    expect(boxParts.filter((p) => p.orientation.startsWith('wall-') && p.enabled).length).toBeGreaterThanOrEqual(3);
    for (const p of boxParts) {
      expect(p.widthM).toBeGreaterThan(0.5);
      expect(p.heightM).toBeGreaterThan(0.5);
      expect(p.areaM2).toBeCloseTo(p.widthM * p.heightM, 1);
    }

    // Split a partition into 3x2 and verify area conservation
    const floorPart = boxParts.find((p) => p.orientation === 'floor')!;
    const subParts = splitTargetPartition(floorPart, 3, 2);
    expect(subParts).toHaveLength(6);
    const summedArea = subParts.reduce((s, sp) => s + sp.areaM2, 0);
    expect(summedArea).toBeCloseTo(floorPart.areaM2, 1);

    // Pillar hall: pillar partitions disabled by default unless includePillars=true
    const colBuf = await Bun.file(resolve(FIXTURES_DIR, 'column-room.obj')).arrayBuffer();
    const colVenue = await withHeadlessImageShim(() =>
      loadVenueFrom3DAsset(colBuf, 'column-room.obj'),
    );
    const defaultCol = extractVenueTargetPartitions(colVenue);
    const withPillars = extractVenueTargetPartitions(colVenue, { includePillars: true });
    expect(defaultCol.filter((p) => p.orientation === 'pillar' && p.enabled)).toHaveLength(0);
    expect(withPillars.filter((p) => p.orientation === 'pillar' && p.enabled).length).toBeGreaterThan(0);
  });

  test('extractVenueTargetPartitions works on real WAHANA_1.fbx (cm -> m 1:1)', async () => {
    const buf = await Bun.file(WAHANA_FBX).arrayBuffer();
    const venue = await withHeadlessImageShim(() =>
      loadVenueFrom3DAsset(buf, 'WAHANA_1.fbx', { venueId: 'venue-wahana-partition-test' }),
    );
    const parts = extractVenueTargetPartitions(venue);
    const enabled = parts.filter((p) => p.enabled);
    expect(enabled.length).toBeGreaterThanOrEqual(2);
    expect(parts.some((p) => p.orientation === 'floor')).toBe(true);
  });

  test('computeAtmosphereExtinction preserves backward compatibility for RH <= 60% and reduces contrast monotonically for high humidity/fog', () => {
    const baseline = computeAtmosphereExtinction(0, 45);
    const at60 = computeAtmosphereExtinction(0, 60);
    expect(baseline.extinctionBeta).toBe(0);
    expect(at60.extinctionBeta).toBe(0);
    expect(baseline.transmissionAtDistance(8)).toBe(1);

    const humid = computeAtmosphereExtinction(
      ATMOSPHERE_PRESETS['humid-waterpark'].fogDensity,
      ATMOSPHERE_PRESETS['humid-waterpark'].relativeHumidityPct,
    );
    const heavy = computeAtmosphereExtinction(
      ATMOSPHERE_PRESETS['heavy-fog'].fogDensity,
      ATMOSPHERE_PRESETS['heavy-fog'].relativeHumidityPct,
    );
    expect(humid.extinctionBeta).toBeGreaterThan(0);
    expect(heavy.extinctionBeta).toBeGreaterThan(humid.extinctionBeta);
    expect(heavy.transmissionAtDistance(6)).toBeLessThan(humid.transmissionAtDistance(6));
  });

  test('evaluatePartitionProjectorPlan distinguishes dark-room vs bright-daylight, matte-white vs dark-charcoal, and computes modelComparisons', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const parts = extractVenueTargetPartitions(project.venue);
    const wall = parts.find((p) => p.orientation.startsWith('wall-')) ?? parts[0]!;
    const spec = getProjectorSpec('epson-eb-l630su');

    const whiteWall = {
      ...wall,
      materialPresetId: 'matte-white-screen' as const,
      reflectance: SURFACE_MATERIAL_PRESETS['matte-white-screen'].reflectance,
      screenGain: SURFACE_MATERIAL_PRESETS['matte-white-screen'].screenGain,
    };
    const darkWall = {
      ...wall,
      materialPresetId: 'dark-charcoal' as const,
      reflectance: SURFACE_MATERIAL_PRESETS['dark-charcoal'].reflectance,
      screenGain: SURFACE_MATERIAL_PRESETS['dark-charcoal'].screenGain,
    };

    const dryAtmos = {
      preset: 'dry-indoor' as const,
      relativeHumidityPct: 45,
      fogDensity: 0,
      ambientScenario: 'dark-room' as const,
      ambientLuxProvenance: 'estimated:preset' as const,
    };

    const specHigh = getProjectorSpec('epson-eb-l630u');
    const resDarkGood = evaluatePartitionProjectorPlan(
      whiteWall,
      specHigh,
      dryAtmos,
      LIGHTING_SCENARIO_PRESETS['dark-room'].ambientLux,
    );
    expect(resDarkGood.grade).toBe('immersive-excellent');
    expect(resDarkGood.contrastRatio).toBeGreaterThanOrEqual(50);

    const resDaylightFail = evaluatePartitionProjectorPlan(
      whiteWall,
      spec,
      { ...dryAtmos, ambientScenario: 'bright-daylight' },
      LIGHTING_SCENARIO_PRESETS['bright-daylight'].ambientLux,
    );
    expect(resDaylightFail.grade).toBe('unreadable-fail');
    expect(resDaylightFail.contrastRatio).toBeLessThan(7);
    expect(resDaylightFail.recommendations.length).toBeGreaterThan(0);

    // Dim indoor: matte white produces higher projectedNit than dark charcoal
    const resWhiteDim = evaluatePartitionProjectorPlan(
      whiteWall,
      spec,
      { ...dryAtmos, ambientScenario: 'indoor-dim' },
      LIGHTING_SCENARIO_PRESETS['indoor-dim'].ambientLux,
    );
    const resDarkDim = evaluatePartitionProjectorPlan(
      darkWall,
      spec,
      { ...dryAtmos, ambientScenario: 'indoor-dim' },
      LIGHTING_SCENARIO_PRESETS['indoor-dim'].ambientLux,
    );
    expect(resWhiteDim.projectedNit).toBeGreaterThan(resDarkDim.projectedNit);

    // Stacking doubles projected lux
    const stacked2 = evaluatePartitionProjectorPlan(
      whiteWall,
      specHigh,
      dryAtmos,
      LIGHTING_SCENARIO_PRESETS['dark-room'].ambientLux,
      { stackCount: 2 },
    );
    expect(stacked2.projectorCount).toBe(resDarkGood.projectorCount * 2);
    expect(stacked2.projectedLux).toBeCloseTo(resDarkGood.projectedLux * 2, 0);

    // Full plan + modelComparisons
    const fullPlan = planVenueProjectorsAndFeasibility(project, { specId: 'epson-eb-l630su' });
    expect(fullPlan.totalProjectors).toBeGreaterThan(0);
    expect(fullPlan.modelComparisons.length).toBeGreaterThanOrEqual(4);
    expect(fullPlan.provenance).toBe('estimated:simulation');
  });

  test('materializePartitionPlanToHeads + APPLY_PARTITION_PLAN places valid nadir/wall heads with Undo/Redo & fail-closed Simulate lock', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    const plan = planVenueProjectorsAndFeasibility(store.getState(), {
      specId: 'epson-eb-pu1007b-elplu03s',
    });
    const mat = materializePartitionPlanToHeads(store.getState().venue, plan, {
      createGroupsPerPartition: false,
    });
    expect(mat.heads.length).toBe(plan.totalProjectors);
    expect(mat.heads.some((h) => h.mountMode === 'nadir' && h.pitchDeg === -90)).toBe(true);
    expect(mat.heads.some((h) => h.mountMode === 'wall' && h.pitchDeg === 0)).toBe(true);

    store.dispatch({
      type: 'APPLY_PARTITION_PLAN',
      heads: mat.heads,
      groups: mat.groups,
      replaceExistingPlanHeads: true,
    });
    expect(store.getState().projectors).toHaveLength(mat.heads.length);

    store.undo();
    expect(store.getState().projectors).toHaveLength(0);
    store.redo();
    expect(store.getState().projectors).toHaveLength(mat.heads.length);

    // Simulate lock check
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    const revBefore = store.getState().revision;
    store.dispatch({
      type: 'APPLY_PARTITION_PLAN',
      heads: [],
      groups: [],
      replaceExistingPlanHeads: true,
    });
    expect(store.getState().revision).toBe(revBefore);
    expect(store.getState().projectors).toHaveLength(mat.heads.length);
  });
});
