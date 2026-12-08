import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createProjectFromPreset,
  loadVenueFrom3DAsset,
  MAGIC_SPLASH_AREA_DEFS,
  MAGIC_SPLASH_VIEWSONIC_PRICES_IDR,
  optimizeMagicSplash30UnitPlan,
  ProjectStore,
  resolveProjectorMediaSlots,
} from '../src/index';

const WAHANA_FBX = resolve(import.meta.dir, '../../../data/magic-splash/WAHANA_1.fbx');

describe('Magic Splash Areas A–D <=30-Unit ViewSonic Optimization & Surface Policies', () => {
  test('synthesizes 25u, 26u, and 30u packages respecting Area A–D policies and static atlas fitting', () => {
    const res = optimizeMagicSplash30UnitPlan(undefined, {
      maxUnits: 30,
      preferAreaCClass: 'auto',
      ambientLux: 4,
      fogDensity: 0.12,
      relativeHumidityPct: 82,
    });

    expect(res.provenance).toBe('estimated:simulation');
    expect(res.packages).toHaveLength(3);
    expect(res.selectedPackageId).toBe('recommended-26u');

    for (const pkg of res.packages) {
      expect(pkg.status).toBe('proposed');
      expect(pkg.withinBudget).toBe(true);
      expect(pkg.totalProjectors).toBeLessThanOrEqual(30);
      expect(pkg.totalCapexIdr).toBeGreaterThan(0);
      expect(pkg.totalPowerWatts).toBeGreaterThan(0);

      for (const hc of pkg.headChecks) {
        expect(hc.specIssues).toEqual([]);
        expect(hc.validAgainstSpec).toBe(true);
      }

      const areaA = pkg.areaBreakdowns.find((a) => a.areaId === 'AREA-A')!;
      const areaB = pkg.areaBreakdowns.find((a) => a.areaId === 'AREA-B')!;
      const areaC = pkg.areaBreakdowns.find((a) => a.areaId === 'AREA-C')!;
      const areaD = pkg.areaBreakdowns.find((a) => a.areaId === 'AREA-D')!;

      expect(areaA.wallHeads).toBeGreaterThan(0);
      expect(areaA.floorHeads).toBeGreaterThan(0);
      expect(areaB.floorHeads).toBe(0);
      expect(areaB.wallHeads).toBeGreaterThan(0);
      expect(areaC.wallHeads).toBe(0);
      expect(areaC.floorHeads).toBeGreaterThan(0);
      expect(areaD.floorHeads).toBe(0);
      expect(areaD.wallHeads).toBeGreaterThan(0);

      // Floor heads use nadir mode (-90 pitch, 0 gimbal lock)
      const floorHeads = pkg.heads.filter((h) => h.mountMode === 'nadir');
      expect(floorHeads.length).toBe(areaA.floorHeads + areaC.floorHeads);
      for (const fh of floorHeads) {
        expect(fh.pitchDeg).toBe(-90);
      }

      // All 25/26/30 independent artwork heads fit via 6x6 static atlas with ZERO GPU overflow
      const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
      store.dispatch({
        type: 'APPLY_PARTITION_PLAN',
        heads: pkg.heads,
        groups: [],
        replaceExistingPlanHeads: true,
      });
      const slotRes = resolveProjectorMediaSlots(store.getState());
      expect(slotRes.capacityExceeded).toBe(false);
      expect(slotRes.staticAtlasGrid).toBe(6);
      expect(slotRes.unmappedProjectorIds).toEqual([]);
    }

    // ViewSonic PDF exact pricing check
    expect(MAGIC_SPLASH_VIEWSONIC_PRICES_IDR['viewsonic-lsd400hd-st']).toBe(25_300_000);
    expect(MAGIC_SPLASH_VIEWSONIC_PRICES_IDR['viewsonic-lsc600wu-st']).toBe(75_000_000);
    expect(MAGIC_SPLASH_VIEWSONIC_PRICES_IDR['viewsonic-lsc601wu']).toBe(66_800_000);

    // Area C explicitly flags LSC600WU-ST as exceeding its 180" datasheet limit at truss height
    const lsc600RowC = res.areaCTradeoff.find((r) => r.specId === 'viewsonic-lsc600wu-st')!;
    expect(lsc600RowC.withinScreenSizeRange).toBe(false);
    expect(lsc600RowC.imageDiagInches).toBeGreaterThan(180);

    // Scenario matrix shows strict monotonic Beer-Lambert transmission drop as fogDensity rises
    const rec = res.selectedPackage;
    const clean = rec.scenarioMatrix.find((s) => s.scenarioId === 'clean-show')!;
    const humid = rec.scenarioMatrix.find((s) => s.scenarioId === 'humid-water-hall')!;
    const fog = rec.scenarioMatrix.find((s) => s.scenarioId === 'dense-fog-corridor')!;
    expect(clean.areas[0]!.transmissionPct).toBe(100);
    expect(humid.areas[0]!.transmissionPct).toBeLessThan(clean.areas[0]!.transmissionPct);
    expect(fog.areas[0]!.transmissionPct).toBeLessThan(humid.areas[0]!.transmissionPct);
  });

  test('validates 26-unit & 30-unit placements directly against real WAHANA_1.fbx geometry when available', async () => {
    if (!existsSync(WAHANA_FBX)) {
      return;
    }
    const buf = await Bun.file(WAHANA_FBX).arrayBuffer();
    const venue = await loadVenueFrom3DAsset(buf, 'WAHANA_1.fbx', {
      venueId: 'venue-wahana-ms30-test',
      venueName: 'WAHANA Magic Splash (1:1 Test)',
      modelUrl: '/magic-splash/WAHANA_1.fbx',
    });

    const opt = optimizeMagicSplash30UnitPlan(venue, {
      maxUnits: 30,
      ambientLux: 4,
      fogDensity: 0.12,
      relativeHumidityPct: 82,
    });
    expect(opt.selectedPackage.totalProjectors).toBe(26);
    expect(opt.selectedPackage.areaBreakdowns).toHaveLength(MAGIC_SPLASH_AREA_DEFS.length);
    for (const pkg of opt.packages) {
      for (const hc of pkg.headChecks) {
        expect(hc.specIssues).toEqual([]);
        expect(hc.validAgainstSpec).toBe(true);
        expect(hc.axialThrowM).toBeGreaterThan(1.0);
      }
    }
  });

  test('APPLY_PARTITION_PLAN clears prior ms-* heads cleanly when switching between 30u and 25u packages', () => {
    const opt = optimizeMagicSplash30UnitPlan();
    const pkg30 = opt.packages.find((p) => p.id === 'max-density-30u')!;
    const pkg25 = opt.packages.find((p) => p.id === 'balanced-4k-c')!;

    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({ type: 'APPLY_PARTITION_PLAN', heads: pkg30.heads, groups: [], replaceExistingPlanHeads: true });
    expect(store.getState().projectors).toHaveLength(30);

    store.dispatch({ type: 'APPLY_PARTITION_PLAN', heads: pkg25.heads, groups: [], replaceExistingPlanHeads: true });
    expect(store.getState().projectors).toHaveLength(25);
    expect(store.getState().projectors.map((p) => p.id)).toEqual(pkg25.heads.map((h) => h.id));
  });
});
