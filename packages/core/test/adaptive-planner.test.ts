import { describe, expect, test } from 'bun:test';
import {
  createMagicSplashPreset,
  createProjectFromPreset,
  MAX_ADAPTIVE_PLANNER_UNITS,
  optimizeMagicSplash30UnitPlan,
  ProjectStore,
  validateHeadAgainstSpec,
  type Venue,
} from '../src/index';

function makeCustomCenteredVenue(
  widthX = 24,
  depthZ = 16,
  heightY = 5.5,
  name = 'Custom Centered Gallery 24x16m',
): Venue {
  const halfX = widthX / 2;
  const halfZ = depthZ / 2;
  const wallT = 0.25;
  return {
    id: 'venue-custom-centered-gallery',
    name,
    fileName: 'custom-centered-gallery.glb',
    sourceKind: 'glb',
    sourceUnit: 'm',
    scaleFactor: 1,
    scaleVerified: true,
    bounds: {
      min: { x: -halfX, y: 0, z: -halfZ },
      max: { x: halfX, y: heightY, z: halfZ },
    },
    layers: [
      {
        id: 'layer-wall-left',
        name: 'Wall Left',
        role: 'receiver',
        visible: true,
        bounds: {
          min: { x: -halfX, y: 0, z: -halfZ },
          max: { x: -halfX + wallT, y: heightY, z: halfZ },
        },
        triangleCount: 12,
      },
      {
        id: 'layer-wall-right',
        name: 'Wall Right',
        role: 'receiver',
        visible: true,
        bounds: {
          min: { x: halfX - wallT, y: 0, z: -halfZ },
          max: { x: halfX, y: heightY, z: halfZ },
        },
        triangleCount: 12,
      },
      {
        id: 'layer-wall-back',
        name: 'Wall Back',
        role: 'receiver',
        visible: true,
        bounds: {
          min: { x: -halfX, y: 0, z: -halfZ },
          max: { x: halfX, y: heightY, z: -halfZ + wallT },
        },
        triangleCount: 12,
      },
      {
        id: 'layer-wall-front',
        name: 'Wall Front',
        role: 'receiver',
        visible: true,
        bounds: {
          min: { x: -halfX, y: 0, z: halfZ - wallT },
          max: { x: halfX, y: heightY, z: halfZ },
        },
        triangleCount: 12,
      },
      {
        id: 'layer-floor',
        name: 'Interior Floor',
        role: 'receiver',
        visible: true,
        bounds: {
          min: { x: -halfX, y: 0, z: -halfZ },
          max: { x: halfX, y: 0.08, z: halfZ },
        },
        triangleCount: 4,
      },
    ],
    trusses: [
      {
        id: 'truss-main-1',
        name: 'Main Truss 1',
        axis: 'x',
        position: { x: 0, y: heightY - 0.35, z: 0 },
        spanLength: widthX - 1,
        yBottom: heightY - 0.45,
        yRig: heightY - 0.65,
      },
    ],
    soffits: [],
    floorZones: [
      {
        minX: -halfX,
        maxX: halfX,
        minZ: -halfZ,
        maxZ: halfZ,
        floorY: 0.04,
        sector: 'Main Gallery',
      },
    ],
    reflectance: 0.72,
    screenGain: 0.95,
  };
}

describe('Venue-Adaptive Multi-Zone Projector Optimization (Issue #24)', () => {
  test('places 100% of projectors inside bounds and passes validateHeadAgainstSpec on a custom venue centered at (0,0,0)', () => {
    const venue = makeCustomCenteredVenue(24, 16, 5.5);
    const res = optimizeMagicSplash30UnitPlan(venue, {
      maxUnits: 30,
      ambientLux: 3,
      fogDensity: 0.05,
      relativeHumidityPct: 55,
    });

    expect(res.adaptiveMode).toBe('venue-adaptive');
    expect(res.venueName).toBe(venue.name);
    expect(res.packages).toHaveLength(3);
    expect(res.partitions.length).toBeGreaterThanOrEqual(5);

    for (const pkg of res.packages) {
      expect(pkg.withinBudget).toBe(true);
      expect(pkg.totalProjectors).toBeGreaterThan(0);
      expect(pkg.totalProjectors).toBeLessThanOrEqual(30);
      expect(pkg.groups).toEqual([]); // independent-first default when createGroups is false

      for (const h of pkg.heads) {
        expect(h.position.x).toBeGreaterThanOrEqual(venue.bounds.min.x);
        expect(h.position.x).toBeLessThanOrEqual(venue.bounds.max.x);
        expect(h.position.y).toBeGreaterThanOrEqual(venue.bounds.min.y);
        expect(h.position.y).toBeLessThanOrEqual(venue.bounds.max.y);
        expect(h.position.z).toBeGreaterThanOrEqual(venue.bounds.min.z);
        expect(h.position.z).toBeLessThanOrEqual(venue.bounds.max.z);
        // Must NOT leak hardcoded WAHANA_1.fbx coordinates
        expect(h.position.z).toBeGreaterThan(-40);
      }

      for (const hc of pkg.headChecks) {
        expect(hc.insideVenueBounds).toBe(true);
        expect(hc.specIssues).toEqual([]);
        expect(hc.validAgainstSpec).toBe(true);
        const head = pkg.heads.find((h) => h.id === hc.headId)!;
        const directCheck = validateHeadAgainstSpec(
          head.specId,
          head.throwRatio,
          head.vShiftPct,
          head.hShiftPct,
          { beamWidthM: hc.beamWidthM, beamHeightM: hc.beamHeightM },
        );
        expect(directCheck.valid).toBe(true);
        expect(directCheck.issues).toEqual([]);
      }
    }
  });

  test('supports maxUnits: 36 (up to 64 GPU cap), specId: viewsonic-lsc600wu-st, and optional ScreenGroups', () => {
    const venue = makeCustomCenteredVenue(28, 18, 5.2, 'Large Hall 28x18m');
    const res = optimizeMagicSplash30UnitPlan(venue, {
      maxUnits: 36,
      specId: 'viewsonic-lsc600wu-st',
      createGroups: true,
      ambientLux: 4,
      fogDensity: 0.08,
      relativeHumidityPct: 65,
    });

    expect(MAX_ADAPTIVE_PLANNER_UNITS).toBe(64);
    expect(res.adaptiveMode).toBe('venue-adaptive');
    expect(res.maxUnitsBudget).toBe(36);

    const densePkg = res.packages.find((p) => p.id === 'max-density-30u')!;
    expect(densePkg.withinBudget).toBe(true);
    expect(densePkg.totalProjectors).toBeGreaterThan(0);
    expect(densePkg.totalProjectors).toBeLessThanOrEqual(36);
    expect(densePkg.groups.length).toBeGreaterThan(0);

    const groupIds = new Set(densePkg.groups.map((g) => g.id));
    for (const h of densePkg.heads) {
      expect(h.specId).toBe('viewsonic-lsc600wu-st');
      expect(groupIds.has(h.groupId)).toBe(true);
      expect(h.position.x).toBeGreaterThanOrEqual(venue.bounds.min.x);
      expect(h.position.x).toBeLessThanOrEqual(venue.bounds.max.x);
      expect(h.position.y).toBeGreaterThanOrEqual(venue.bounds.min.y);
      expect(h.position.y).toBeLessThanOrEqual(venue.bounds.max.y);
      expect(h.position.z).toBeGreaterThanOrEqual(venue.bounds.min.z);
      expect(h.position.z).toBeLessThanOrEqual(venue.bounds.max.z);
    }

    for (const hc of densePkg.headChecks) {
      expect(hc.insideVenueBounds).toBe(true);
      expect(hc.specIssues).toEqual([]);
      expect(hc.validAgainstSpec).toBe(true);
    }

    // Applying to ProjectStore cleanly populates projectors & ScreenGroups
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({ type: 'SET_VENUE', venue });
    store.dispatch({
      type: 'APPLY_PARTITION_PLAN',
      heads: densePkg.heads,
      groups: densePkg.groups,
      replaceExistingPlanHeads: true,
    });
    expect(store.getState().projectors).toHaveLength(densePkg.heads.length);
    expect(store.getState().groups).toHaveLength(densePkg.groups.length);
  });

  test('supports per-zone catalog model overrides (areaSpecIds) and up to 64 maxUnits', () => {
    const blankProject = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const res = optimizeMagicSplash30UnitPlan(blankProject.venue, {
      maxUnits: 64,
      areaSpecIds: {
        'AREA-A': 'viewsonic-lsc600wu-st',
        'AREA-B': 'viewsonic-lsc601wu',
        'AREA-C': 'viewsonic-lsd400hd-st',
      },
      createGroups: false,
    });

    expect(res.adaptiveMode).toBe('venue-adaptive');
    expect(res.maxUnitsBudget).toBe(64);
    const rec = res.selectedPackage;
    expect(rec.withinBudget).toBe(true);
    expect(rec.groups).toEqual([]);

    const areaA = rec.areaBreakdowns.find((a) => a.areaId === 'AREA-A');
    const areaB = rec.areaBreakdowns.find((a) => a.areaId === 'AREA-B');
    const areaC = rec.areaBreakdowns.find((a) => a.areaId === 'AREA-C');
    if (areaA) expect(areaA.specId).toBe('viewsonic-lsc600wu-st');
    if (areaB) expect(areaB.specId).toBe('viewsonic-lsc601wu');
    if (areaC) expect(areaC.specId).toBe('viewsonic-lsd400hd-st');

    for (const hc of rec.headChecks) {
      expect(hc.insideVenueBounds).toBe(true);
      expect(hc.specIssues).toEqual([]);
      expect(hc.validAgainstSpec).toBe(true);
    }
  });

  test('remains 100% backward-compatible on the Magic Splash sample preset', () => {
    const msProject = createMagicSplashPreset();
    const res = optimizeMagicSplash30UnitPlan(msProject.venue, {
      maxUnits: 30,
      preferAreaCClass: 'auto',
      createGroups: true,
    });

    expect(res.adaptiveMode).toBe('magic-splash-sample');
    expect(res.selectedPackageId).toBe('recommended-26u');
    expect(res.selectedPackage.totalProjectors).toBe(26);
    expect(res.selectedPackage.groups.length).toBeGreaterThan(0);

    for (const pkg of res.packages) {
      expect(pkg.withinBudget).toBe(true);
      for (const hc of pkg.headChecks) {
        expect(hc.specIssues).toEqual([]);
        expect(hc.validAgainstSpec).toBe(true);
      }
    }
  });
});
