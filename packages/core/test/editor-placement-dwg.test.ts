import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  createProjectorAtSurfacePick,
  extractPartitionSurfaceTriangles,
  extractVenueTargetPartitions,
  extrudeVenueFromFloorPlan,
  headForwardVector,
  materializePartitionPlanToHeads,
  parseDxfToFloorPlan,
  planVenueProjectorsAndFeasibility,
  ProjectStore,
  raycastVenue,
  toggleSurfaceTargetFromPick,
} from '../src';

const DOUBLE_SIDED_ROOM_DXF = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$INSUNITS', '70', '6', // meters
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  // Perimeter walls 14m x 10m
  '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
  '10', '-7', '20', '-5',
  '10', '7', '20', '-5',
  '10', '7', '20', '5',
  '10', '-7', '20', '5',
  // Structural pillar inside room (diameter 0.8m -> radius 0.4m)
  '0', 'CIRCLE', '8', 'A-COL',
  '10', '0', '20', '0', '40', '0.4',
  // Curved partition arc in millimeter test verified separately below
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

const MM_ARC_AND_WALL_DXF = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$INSUNITS', '70', '4', // millimeters (0.001x m/unit)
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', 'WALLS', '70', '1',
  '10', '0', '20', '0',
  '10', '10000', '20', '0',
  '10', '10000', '20', '8000',
  '10', '0', '20', '8000',
  '0', 'ARC', '8', 'FEATURE-ARC',
  '10', '5000', '20', '4000', '40', '1500', '50', '0', '51', '180',
  '0', 'CIRCLE', '8', 'COLUMNS',
  '10', '2500', '20', '2500', '40', '300', // diameter 600mm = 0.6m pillar
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

describe('3D Object Editor, Interior Wall/Floor Target Picker, Click-to-Place & Upgraded DXF/DWG CAD', () => {
  test('DELETE_VENUE_LAYER / RESTORE_VENUE_LAYER / RESTORE_ALL_VENUE_LAYERS support Undo/Redo, BVH exclusion & Simulate lock', () => {
    const plan = parseDxfToFloorPlan(DOUBLE_SIDED_ROOM_DXF);
    const baseVenue = extrudeVenueFromFloorPlan(plan, { venueName: 'Test Hall' });
    const proj = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    proj.venue = baseVenue;
    const store = new ProjectStore(proj);

    const colLayer = store.getState().venue.layers.find((l) => l.role === 'occluder' || /col/i.test(l.name));
    expect(colLayer).toBeDefined();
    const targetId = colLayer!.id;

    // BVH omits deleted layer: raycast directly toward column bounds hits column when active, skips it when deleted!
    const colCenterX = (colLayer!.bounds.min.x + colLayer!.bounds.max.x) / 2;
    const colCenterZ = (colLayer!.bounds.min.z + colLayer!.bounds.max.z) / 2;
    const beforeHit = raycastVenue(
      { x: colCenterX - 1.5, y: 1.5, z: colCenterZ },
      { x: 1, y: 0, z: 0 },
      store.getState().venue,
    );
    expect(beforeHit.hit).toBe(true);
    expect(beforeHit.layerId).toBe(targetId);

    // Delete layer in design mode
    store.dispatch({ type: 'DELETE_VENUE_LAYER', layerId: targetId });
    expect(store.getState().venue.layers.find((l) => l.id === targetId)?.deleted).toBe(true);

    const afterDeleteHit = raycastVenue(
      { x: colCenterX - 1.5, y: 1.5, z: colCenterZ },
      { x: 1, y: 0, z: 0 },
      store.getState().venue,
    );
    expect(afterDeleteHit.layerId).not.toBe(targetId);

    // Undo restores layer
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(Boolean(store.getState().venue.layers.find((l) => l.id === targetId)?.deleted)).toBe(false);

    // Redo re-deletes layer, then RESTORE_ALL restores
    store.redo();
    expect(store.getState().venue.layers.find((l) => l.id === targetId)?.deleted).toBe(true);
    store.dispatch({ type: 'RESTORE_ALL_VENUE_LAYERS' });
    expect(store.getState().venue.layers.some((l) => l.deleted)).toBe(false);

    // Fail-closed in simulate mode
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    store.dispatch({ type: 'DELETE_VENUE_LAYER', layerId: targetId });
    expect(Boolean(store.getState().venue.layers.find((l) => l.id === targetId)?.deleted)).toBe(false);
  });

  test('materializePartitionPlanToHeads places all wall projectors strictly inside double-sided wall bounds (zero exterior orbiting)', () => {
    const plan = parseDxfToFloorPlan(DOUBLE_SIDED_ROOM_DXF);
    const venue = extrudeVenueFromFloorPlan(plan, { venueName: 'Inward Room' });
    const proj = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    proj.venue = venue;

    const feasPlan = planVenueProjectorsAndFeasibility(proj, {
      specId: 'viewsonic-lsd400hd-st',
    });
    const materialized = materializePartitionPlanToHeads(venue, feasPlan, {
      createGroupsPerPartition: false,
    });

    expect(materialized.heads.length).toBeGreaterThan(0);
    const b = venue.bounds;
    for (const head of materialized.heads) {
      // Must stay strictly inside the interior hall footprint, never orbiting outside exterior walls
      expect(head.position.x).toBeGreaterThanOrEqual(b.min.x - 0.05);
      expect(head.position.x).toBeLessThanOrEqual(b.max.x + 0.05);
      expect(head.position.z).toBeGreaterThanOrEqual(b.min.z - 0.05);
      expect(head.position.z).toBeLessThanOrEqual(b.max.z + 0.05);
      expect(head.mountMode).not.toBe('floor-up');
    }
  });

  test('toggleSurfaceTargetFromPick & createProjectorAtSurfacePick handle wall 1-click, floor nadir 1-click, and 2-click mount->aim', () => {
    const plan = parseDxfToFloorPlan(DOUBLE_SIDED_ROOM_DXF);
    const venue = extrudeVenueFromFloorPlan(plan, { venueName: 'Interactive Hall' });
    const wallLayer = venue.layers.find((l) => l.role === 'receiver' && !l.id.includes('floor'));
    const floorLayer = venue.layers.find((l) => l.id.includes('floor'));
    expect(wallLayer).toBeDefined();
    expect(floorLayer).toBeDefined();

    // 1. Pick wall surface twice -> toggles enabled off then on
    const wallPick = {
      point: { x: 6.89, y: 2.1, z: 0 },
      normal: { x: 1, y: 0, z: 0 }, // deliberately flipped outward normal to verify camera-facing flip!
      layerId: wallLayer!.id,
      cameraPos: { x: 0, y: 2.2, z: 0 },
    };
    const t1 = toggleSurfaceTargetFromPick(venue, [], wallPick);
    expect(t1.partitions.length).toBeGreaterThanOrEqual(4);
    expect(t1.enabled).toBe(false);
    const t2 = toggleSurfaceTargetFromPick(venue, t1.partitions, wallPick);
    expect(t2.enabled).toBe(true);

    // 2. 1-Click wall placement aims at picked point from inside the room
    const headWall = createProjectorAtSurfacePick(venue, wallPick, {
      specId: 'viewsonic-lsd400hd-st',
      existingCount: 0,
    });
    expect(headWall.position.x).toBeLessThan(6.89); // pulled inward toward camera at x=0!
    expect(headForwardVector(headWall).x).toBeGreaterThan(0.7);

    // 3. 1-Click floor placement creates nadir downward projector above floor click
    const floorPick = {
      point: { x: 1.5, y: 0.0, z: -1.0 },
      normal: { x: 0, y: 1, z: 0 },
      layerId: floorLayer!.id,
      cameraPos: { x: 0, y: 8, z: 6 },
    };
    const headFloor = createProjectorAtSurfacePick(venue, floorPick, {
      specId: 'epson-eb-l630su',
      existingCount: 1,
    });
    expect(headFloor.mountMode).toBe('nadir');
    expect(headFloor.pitchDeg).toBe(-90);
    expect(headFloor.position.x).toBeCloseTo(1.5, 2);
    expect(headFloor.position.z).toBeCloseTo(-1.0, 2);

    // 4. 2-Click Mount -> Aim preserves explicit mountPoint and aims at target wall point
    const headCustom = createProjectorAtSurfacePick(venue, wallPick, {
      specId: 'viewsonic-lsd400hd-st',
      mountPoint: { x: -2.0, y: 3.9, z: 1.0 },
      existingCount: 2,
    });
    expect(headCustom.position.x).toBeCloseTo(-2.0, 2);
    expect(headCustom.position.y).toBeCloseTo(3.9, 2);
    expect(headCustom.position.z).toBeCloseTo(1.0, 2);
    expect(headForwardVector(headCustom).x).toBeGreaterThan(0.7);
  });

  test('parseDxfToFloorPlan parses $INSUNITS=4 (mm->m 0.001x), LWPOLYLINE, ARC, CIRCLE pillars, and DXF layers', () => {
    const parsed = parseDxfToFloorPlan(MM_ARC_AND_WALL_DXF);
    expect(parsed.detectedUnitScaleM).toBeCloseTo(0.001, 5);
    expect(parsed.layers).toContain('WALLS');
    expect(parsed.layers).toContain('FEATURE-ARC');
    expect(parsed.layers).toContain('COLUMNS');
    expect(parsed.walls.length).toBe(2); // LWPOLYLINE + ARC
    expect(parsed.pillars?.length).toBe(1);

    const extruded = extrudeVenueFromFloorPlan(parsed, { venueName: 'MM CAD Hall' });
    const widthX = extruded.bounds.max.x - extruded.bounds.min.x;
    const depthZ = extruded.bounds.max.z - extruded.bounds.min.z;
    expect(widthX).toBeGreaterThan(9.5);
    expect(widthX).toBeLessThan(11.0);
    expect(depthZ).toBeGreaterThan(7.5);
    expect(depthZ).toBeLessThan(9.0);
  });

  test('parallel separated walls stay planar-split, extract real surface triangles, cap effectiveThrowM & aim diagonal inward', () => {
    // 1. Two parallel 6m walls at Z=-6m and Z=+6m + diagonal diamond walls
    const TWO_HALL_DXF = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '6',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      // Outer 22m x 14m hall so parallel walls sit 12m apart
      '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
      '10', '-11', '20', '-7',
      '10', '11', '20', '-7',
      '10', '11', '20', '7',
      '10', '-11', '20', '7',
      // Interior parallel baffle wall at Z = -1m spanning X=-6..+6
      '0', 'LWPOLYLINE', '8', 'A-BAFFLE', '70', '0',
      '10', '-6', '20', '-1',
      '10', '6', '20', '-1',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const venue = extrudeVenueFromFloorPlan(parseDxfToFloorPlan(TWO_HALL_DXF), {
      venueName: 'Planar Split Test',
    });
    const wallLayerIds = venue.layers
      .filter((l) => l.role === 'receiver' && l.bounds.max.y - l.bounds.min.y > 1.0)
      .map((l) => l.id);
    expect(wallLayerIds.length).toBeGreaterThan(0);

    const scopedPartitions = extractVenueTargetPartitions(venue, { layerIds: wallLayerIds });
    expect(scopedPartitions.length).toBeGreaterThan(0);
    // Scoped partitions must contain real mesh triangles extracted on the baffle itself
    const meshTris = extractPartitionSurfaceTriangles(venue, scopedPartitions[0]!);
    expect(meshTris).not.toBeNull();
    expect(meshTris!.length).toBeGreaterThanOrEqual(9); // at least 1 triangle (9 floats)

    // Evaluate feasibility plan with capped effectiveThrowM & height constraint
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue = venue;
    const plan = planVenueProjectorsAndFeasibility(project, {
      specId: 'epson-eb-l630su',
      partitions: scopedPartitions,
      ambientLux: 80,
      targetOverlapPct: 12,
    });
    for (const item of plan.partitions) {
      expect(item.effectiveThrowM).toBeGreaterThan(0.5);
      expect(item.effectiveThrowM).toBeLessThanOrEqual(item.partition.availableThrowM + 0.05);
      expect(item.effectiveThrowM).toBeLessThan(15);
    }

    const { heads } = materializePartitionPlanToHeads(venue, plan);
    expect(heads.length).toBeGreaterThan(0);

    // 2. Diagonal 45-degree diamond room -> heads aim inward perpendicular to angled faces
    const DIAMOND_DXF = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '6',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'DIAG-WALL', '70', '1',
      '10', '0', '20', '-6',
      '10', '6', '20', '0',
      '10', '0', '20', '6',
      '10', '-6', '20', '0',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');
    const diagVenue = extrudeVenueFromFloorPlan(parseDxfToFloorPlan(DIAMOND_DXF), {
      venueName: 'Diagonal Room',
    });
    const diagProject = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    diagProject.venue = diagVenue;
    const diagPlan = planVenueProjectorsAndFeasibility(diagProject, {
      specId: 'viewsonic-lsd400hd-st',
    });
    const diagMat = materializePartitionPlanToHeads(diagVenue, diagPlan);
    expect(diagMat.heads.length).toBeGreaterThan(0);
    const vcx = (diagVenue.bounds.min.x + diagVenue.bounds.max.x) / 2;
    const vcz = (diagVenue.bounds.min.z + diagVenue.bounds.max.z) / 2;
    for (const h of diagMat.heads) {
      const fwd = headForwardVector(h);
      const len = Math.hypot(fwd.x, fwd.y, fwd.z);
      expect(len).toBeCloseTo(1, 2);
      if (h.mountMode === 'wall') {
        expect(Math.hypot(h.position.x - vcx, h.position.z - vcz)).toBeLessThan(5.9);
      }
    }

    // 3. Layer-scoped extraction on pillar MUST NOT synthesize global part-synthetic-floor,
    //    and BVH obstacle nudge places wall heads IN FRONT OF a blocking pillar (clear LOS)
    const PILLAR_BLOCK_DXF = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '6',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
      '10', '-7', '20', '-5',
      '10', '7', '20', '-5',
      '10', '7', '20', '5',
      '10', '-7', '20', '5',
      '0', 'CIRCLE', '8', 'A-COL',
      '10', '-3.5', '20', '0', '40', '0.5',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');
    const occVenue = extrudeVenueFromFloorPlan(parseDxfToFloorPlan(PILLAR_BLOCK_DXF), {
      venueName: 'Pillar Occluder Hall',
    });
    const pillarLayer = occVenue.layers.find((l) => l.role === 'occluder');
    expect(pillarLayer).toBeDefined();

    const pillarOnlyParts = extractVenueTargetPartitions(occVenue, {
      includePillars: true,
      layerIds: [pillarLayer!.id],
    });
    expect(pillarOnlyParts.some((p) => p.id === 'part-synthetic-floor')).toBe(false);
    expect(pillarOnlyParts.length).toBeGreaterThan(0);

    const wallLayer = occVenue.layers.find((l) => l.role === 'receiver' && l.bounds.max.y > 1.0);
    expect(wallLayer).toBeDefined();
    const wallParts = extractVenueTargetPartitions(occVenue, {
      layerIds: [wallLayer!.id],
    });
    expect(wallParts.some((p) => p.id === 'part-synthetic-floor')).toBe(false);

    const occProject = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    occProject.venue = occVenue;
    const occPlan = planVenueProjectorsAndFeasibility(occProject, {
      specId: 'epson-eb-l630su',
      partitions: wallParts,
    });
    const occMat = materializePartitionPlanToHeads(occVenue, occPlan);
    for (const h of occMat.heads) {
      const fwd = headForwardVector(h);
      const ray = raycastVenue(h.position, fwd, occVenue, ['receiver', 'occluder']);
      if (ray.hit) {
        // Must not be blocked right in front of the lens by the pillar occluder
        expect(ray.layerId).not.toBe(pillarLayer!.id);
      }
    }
  });
});
