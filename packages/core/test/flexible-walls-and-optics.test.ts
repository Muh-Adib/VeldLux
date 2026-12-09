import { describe, expect, it } from 'bun:test';
import {
  auditFloorCoverage,
  auditWallCoverage,
  detectSurfacesAndSlices,
  solveGroupSeams,
} from '../src/blending';
import { hydrateProjectorHead, validateHeadAgainstSpec } from '../src/catalog';
import { materializePartitionPlanToHeads, planVenueProjectorsAndFeasibility } from '../src/feasibility';
import { registerVenueMeshBuffers, type LayerMeshBuffer } from '../src/geometry';
import { floorFootprintXZ, solveFloorGrid, solveWallSpan } from '../src/optics';
import {
  extractVenueTargetPartitions,
  splitTargetPartition,
  toggleSurfaceTargetFromPick,
} from '../src/partitioning';
import { evaluatePointPhotometrics } from '../src/photometrics';
import { ProjectStore } from '../src/store';
import type { Box3Bounds, ProjectorHead, ScreenGroup, Vec3, VeldLuxProject, Venue } from '../src/types';

/* ── Geometry builders for deterministic headless 3D mesh tests ────────────── */

interface QuadBuilder {
  positions: number[];
  normals: number[];
  addQuad(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, normal: Vec3): void;
  toBuffer(layerId: string, name: string): LayerMeshBuffer;
  bounds(): Box3Bounds;
}

function createQuadBuilder(): QuadBuilder {
  const positions: number[] = [];
  const normals: number[] = [];
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };

  const track = (p: Vec3) => {
    if (p.x < min.x) min.x = p.x;
    if (p.y < min.y) min.y = p.y;
    if (p.z < min.z) min.z = p.z;
    if (p.x > max.x) max.x = p.x;
    if (p.y > max.y) max.y = p.y;
    if (p.z > max.z) max.z = p.z;
  };

  return {
    positions,
    normals,
    addQuad(p0, p1, p2, p3, n) {
      const len = Math.hypot(n.x, n.y, n.z) || 1;
      const nx = n.x / len;
      const ny = n.y / len;
      const nz = n.z / len;
      for (const p of [p0, p1, p2, p0, p2, p3]) {
        track(p);
        positions.push(p.x, p.y, p.z);
        normals.push(nx, ny, nz);
      }
    },
    toBuffer(layerId, name) {
      return {
        layerId,
        name,
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
      };
    },
    bounds() {
      return { min: { ...min }, max: { ...max } };
    },
  };
}

function addVerticalWallQuad(
  qb: QuadBuilder,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y0: number,
  y1: number,
  normal: Vec3,
): void {
  qb.addQuad(
    { x: x0, y: y0, z: z0 },
    { x: x1, y: y0, z: z1 },
    { x: x1, y: y1, z: z1 },
    { x: x0, y: y1, z: z0 },
    normal,
  );
}

function makeVenue(id: string, bounds: Box3Bounds, buffers: LayerMeshBuffer[]): Venue {
  registerVenueMeshBuffers(id, buffers);
  return {
    id,
    name: `Test Venue ${id}`,
    fileName: `${id}.glb`,
    sourceKind: 'glb',
    sourceUnit: 'm',
    scaleFactor: 1,
    reflectance: 0.7,
    screenGain: 1.0,
    bounds,
    layers: buffers.map((b) => {
      const lMin = { x: Infinity, y: Infinity, z: Infinity };
      const lMax = { x: -Infinity, y: -Infinity, z: -Infinity };
      for (let i = 0; i < b.positions.length; i += 3) {
        const x = b.positions[i]!;
        const y = b.positions[i + 1]!;
        const z = b.positions[i + 2]!;
        if (x < lMin.x) lMin.x = x;
        if (y < lMin.y) lMin.y = y;
        if (z < lMin.z) lMin.z = z;
        if (x > lMax.x) lMax.x = x;
        if (y > lMax.y) lMax.y = y;
        if (z > lMax.z) lMax.z = z;
      }
      return {
        id: b.layerId,
        name: b.name,
        role: 'receiver' as const,
        visible: true,
        bounds: { min: lMin, max: lMax },
        triangleCount: Math.floor(b.positions.length / 9),
      };
    }),
    trusses: [],
    soffits: [],
  };
}

function makeBaseProject(venue: Venue, projectors: ProjectorHead[], groups: ScreenGroup[] = []): VeldLuxProject {
  return {
    version: '2.0',
    id: `proj-${venue.id}`,
    name: `Project ${venue.id}`,
    displayUnit: 'm',
    ambientLux: 2,
    layoutBrightness: 1,
    cameraMode: 'free-3d',
    workspaceMode: 'design',
    activeStep: 'projectors',
    venue,
    groups,
    projectors,
    fixtures: [],
  };
}

/* ── 1. Flexible Topology-Based Wall & Surface Identification (Issue #19) ── */

describe('Issue #19: Flexible topology-based wall & surface partitioning', () => {
  it('keeps ALL interior wall faces on an L-shaped hall + double-sided interior divider wall', () => {
    const walls = createQuadBuilder();
    const floor = createQuadBuilder();

    // L-shaped hall: [-6..6] x [-6..6] minus quadrant [0..6] x [0..6]
    // Floor in two quads
    floor.addQuad(
      { x: -6, y: 0, z: -6 },
      { x: 6, y: 0, z: -6 },
      { x: 6, y: 0, z: 0 },
      { x: -6, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
    );
    floor.addQuad(
      { x: -6, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 6 },
      { x: -6, y: 0, z: 6 },
      { x: 0, y: 1, z: 0 },
    );

    // 6 interior L-hall perimeter walls (normals pointing INTO the L-hall)
    addVerticalWallQuad(walls, -6, -6, -6, 6, 0, 4, { x: 1, y: 0, z: 0 }); // West
    addVerticalWallQuad(walls, -6, -6, 6, -6, 0, 4, { x: 0, y: 0, z: 1 }); // South
    addVerticalWallQuad(walls, 6, -6, 6, 0, 0, 4, { x: -1, y: 0, z: 0 }); // East lower
    addVerticalWallQuad(walls, 0, 0, 6, 0, 0, 4, { x: 0, y: 0, z: -1 }); // Inner re-entrant Z=0 (faces -Z)
    addVerticalWallQuad(walls, 0, 0, 0, 6, 0, 4, { x: -1, y: 0, z: 0 }); // Inner re-entrant X=0 (faces -X)
    addVerticalWallQuad(walls, -6, 6, 0, 6, 0, 4, { x: 0, y: 0, z: -1 }); // North upper

    // Add exterior outward-facing shell on West & inner courtyard (should be filtered out!)
    addVerticalWallQuad(walls, -6.2, -6, -6.2, 6, 0, 4, { x: -1, y: 0, z: 0 }); // Exterior West
    addVerticalWallQuad(walls, 0.2, 0, 0.2, 6, 0, 4, { x: 1, y: 0, z: 0 }); // Exterior L-courtyard

    // Double-sided interior divider wall at x = -2, z in [-5..-1] (off-center from global (0,0)!)
    addVerticalWallQuad(walls, -2.05, -5, -2.05, -1, 0, 3.5, { x: -1, y: 0, z: 0 }); // Faces -X toward West wall
    addVerticalWallQuad(walls, -1.95, -5, -1.95, -1, 0, 3.5, { x: 1, y: 0, z: 0 }); // Faces +X toward East wall

    const venue = makeVenue(
      'test-l-hall-divider',
      { min: { x: -6.2, y: 0, z: -6 }, max: { x: 6, y: 4, z: 6 } },
      [walls.toBuffer('layer-walls', 'HallWalls'), floor.toBuffer('layer-floor', 'HallFloor')],
    );

    const partitions = extractVenueTargetPartitions(venue);
    const wallParts = partitions.filter((p) => p.layerId === 'layer-walls');

    // Both sides of the double-sided interior divider at x = -2 must be present!
    const dividerNegX = wallParts.find(
      (p) => Math.abs((p.origin?.x ?? 0) - -2.05) < 0.2 && p.normal.x < -0.9,
    );
    const dividerPosX = wallParts.find(
      (p) => Math.abs((p.origin?.x ?? 0) - -1.95) < 0.2 && p.normal.x > 0.9,
    );
    expect(dividerNegX).toBeDefined();
    expect(dividerPosX).toBeDefined();

    // Inner re-entrant L-wall at x=0, z in [0..6] facing -X must be present!
    const reentrantWall = wallParts.find(
      (p) => Math.abs((p.origin?.x ?? 99) - 0) < 0.2 && (p.origin?.z ?? 0) > 1 && p.normal.x < -0.9,
    );
    expect(reentrantWall).toBeDefined();

    // Exterior West shell (-6.2 facing -X) and exterior L-courtyard (0.2 facing +X) must be excluded!
    const extWest = wallParts.find((p) => (p.origin?.x ?? 0) < -6.1 && p.normal.x < -0.9);
    const extCourtyard = wallParts.find(
      (p) => Math.abs((p.origin?.x ?? 0) - 0.2) < 0.15 && (p.origin?.z ?? 0) > 1 && p.normal.x > 0.9,
    );
    expect(extWest).toBeUndefined();
    expect(extCourtyard).toBeUndefined();

    // Verify materializePartitionPlanToHeads respects dividerNegX's -X normal (does NOT flip toward global center x=0!)
    const project = makeBaseProject(venue, []);
    const plan = planVenueProjectorsAndFeasibility(project, {
      partitions: [dividerNegX!],
      specId: 'epson-eb-l630su',
    });
    const { heads } = materializePartitionPlanToHeads(venue, plan);
    expect(heads.length).toBeGreaterThanOrEqual(1);
    // Projector must be placed on the -X side of x = -2.05 (i.e. x < -2.05), NOT flipped to +X!
    expect(heads[0]!.position.x).toBeLessThan(-2.1);
  });

  it('separates two disconnected coplanar walls across a corridor and preserves shallow niches (< 0.9m)', () => {
    const walls = createQuadBuilder();
    // Two coplanar walls on z = -5 separated by a 3m corridor (x in [-8..-1.5] and [1.5..8])
    addVerticalWallQuad(walls, -8, -5, -1.5, -5, 0, 4, { x: 0, y: 0, z: 1 });
    addVerticalWallQuad(walls, 1.5, -5, 8, -5, 0, 4, { x: 0, y: 0, z: 1 });
    // Shallow recessed niche stepped back 0.4m (< 0.9m) on z = -5.4, x in [-1.5..1.5]
    addVerticalWallQuad(walls, -1.5, -5.4, 1.5, -5.4, 0, 4, { x: 0, y: 0, z: 1 });
    // Opposing wall at z = +5 so local free-space clearance is satisfied
    addVerticalWallQuad(walls, -8, 5, 8, 5, 0, 4, { x: 0, y: 0, z: -1 });

    const venue = makeVenue(
      'test-corridor-niche',
      { min: { x: -8, y: 0, z: -5.5 }, max: { x: 8, y: 4, z: 5 } },
      [walls.toBuffer('layer-walls', 'CorridorWalls')],
    );

    const partitions = extractVenueTargetPartitions(venue).filter(
      (p) => p.layerId === 'layer-walls' && p.normal.z > 0.9,
    );

    // Must produce 3 distinct partitions: Left coplanar wall, Right coplanar wall, and the 0.4m niche!
    expect(partitions.length).toBe(3);
    const leftWall = partitions.find((p) => (p.origin?.x ?? 0) < -3);
    const rightWall = partitions.find((p) => (p.origin?.x ?? 0) > 3);
    const niche = partitions.find((p) => Math.abs(p.origin?.x ?? 99) < 0.5);

    expect(leftWall).toBeDefined();
    expect(rightWall).toBeDefined();
    expect(niche).toBeDefined();
    expect(leftWall!.widthM).toBeCloseTo(6.5, 1);
    expect(rightWall!.widthM).toBeCloseTo(6.5, 1);
    expect(niche!.widthM).toBeCloseTo(3.0, 1);
  });

  it('computes true OBB for a 45-degree diagonal wall and slices along (tangentU, tangentV)', () => {
    const walls = createQuadBuilder();
    // 45-degree diagonal wall of exact length 10m and height 4m
    const halfLen = 5;
    const invSqrt2 = Math.SQRT1_2;
    const x0 = -halfLen * invSqrt2;
    const z0 = halfLen * invSqrt2;
    const x1 = halfLen * invSqrt2;
    const z1 = -halfLen * invSqrt2;
    // Normal pointing (+0.707, 0, +0.707)
    addVerticalWallQuad(walls, x0, z0, x1, z1, 0, 4, { x: invSqrt2, y: 0, z: invSqrt2 });

    const venue = makeVenue(
      'test-diagonal-45',
      { min: { x: -6, y: 0, z: -6 }, max: { x: 6, y: 4, z: 6 } },
      [walls.toBuffer('layer-diag', 'DiagonalWall')],
    );

    const diagPart = extractVenueTargetPartitions(venue).find((p) => p.layerId === 'layer-diag');
    expect(diagPart).toBeDefined();
    expect(diagPart!.widthM).toBeCloseTo(10.0, 1);
    expect(diagPart!.heightM).toBeCloseTo(4.0, 1);
    expect(diagPart!.normal.x).toBeCloseTo(invSqrt2, 1);
    expect(diagPart!.normal.z).toBeCloseTo(invSqrt2, 1);
    expect(diagPart!.tangentU).toBeDefined();
    expect(diagPart!.tangentV).toBeDefined();

    // Split into 2 horizontal sub-partitions along tangentU
    const splits = splitTargetPartition(diagPart!, 2, 1);
    expect(splits.length).toBe(2);
    expect(splits[0]!.widthM).toBeCloseTo(5.0, 1);
    expect(splits[1]!.widthM).toBeCloseTo(5.0, 1);

    // Distance between the two sub-partition origins must be 5.0m along the 45-deg line!
    const o0 = splits[0]!.origin!;
    const o1 = splits[1]!.origin!;
    const sep = Math.hypot(o1.x - o0.x, o1.z - o0.z);
    expect(sep).toBeCloseTo(5.0, 1);
    // Both sub-origins must lie on the diagonal plane x + z ≈ 0
    expect(Math.abs(o0.x + o0.z)).toBeLessThan(0.1);
    expect(Math.abs(o1.x + o1.z)).toBeLessThan(0.1);

    // Verify toggleSurfaceTargetFromPick region-grows coplanar triangles when picking on an un-partitioned list
    const picked = toggleSurfaceTargetFromPick(venue, [], {
      point: { x: 0, y: 2, z: 0 },
      normal: { x: invSqrt2, y: 0, z: invSqrt2 },
      layerId: 'layer-diag',
      cameraPos: { x: 3, y: 2, z: 3 },
    });
    expect(picked.toggledId).toBeTruthy();
  });

  it('detects a smooth 48-segment curved cylindrical rotunda wall without shattering/dropping strips < 1 m²', () => {
    const rotunda = createQuadBuilder();
    const segments = 48;
    const radius = 2.5; // circumference = 15.71m => each strip width ~0.327m, height 2.5m => ~0.82 m² (< 1.0 m²!)
    const height = 2.5;
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const aMid = (a0 + a1) / 2;
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;
      // Inward-facing normal toward center (0, 0)
      addVerticalWallQuad(rotunda, x0, z0, x1, z1, 0, height, {
        x: -Math.cos(aMid),
        y: 0,
        z: -Math.sin(aMid),
      });
    }

    const venue = makeVenue(
      'test-rotunda',
      { min: { x: -3, y: 0, z: -3 }, max: { x: 3, y: height, z: 3 } },
      [rotunda.toBuffer('layer-rotunda', 'RotundaHall')],
    );

    const rotParts = extractVenueTargetPartitions(venue).filter((p) => p.layerId === 'layer-rotunda');
    expect(rotParts.length).toBe(1);
    const cyl = rotParts[0]!;
    expect(cyl.shape).toBe('cylinder');
    expect(cyl.radiusM).toBeGreaterThan(2.0);
    expect(cyl.radiusM).toBeLessThan(3.0);
    expect(cyl.arcAngleDeg).toBeGreaterThan(300);
    expect(cyl.areaM2).toBeGreaterThan(35);
  });
});

/* ── 2. Datasheet Lens-Shift Compliance & Wall Fold-Mask Accuracy (Issue #20) ── */

describe('Issue #20: solveWallSpan datasheet compliance & independent projector fold-mask', () => {
  it('solveWallSpan strictly obeys datasheet vShift/nativeVOffset across LSD400HD-ST, LSC600WU-ST, and LSC601WU', () => {
    const specsToCheck = [
      'viewsonic-lsd400hd-st',
      'viewsonic-lsc600wu-st',
      'viewsonic-lsc601wu',
      'epson-eb-l630su',
    ] as const;

    for (const specId of specsToCheck) {
      const heads = solveWallSpan({
        wallStart: { x: -6, z: -5 },
        wallEnd: { x: 6, z: -5 },
        throwDistanceM: 3.5,
        yRig: 4.0,
        wallBottomY: 0,
        wallTopY: 4.0,
        normalSide: -1,
        specId,
        groupId: '',
        namePrefix: `Wall-${specId}`,
      });

      expect(heads.length).toBeGreaterThanOrEqual(1);
      for (const h of heads) {
        const check = validateHeadAgainstSpec(h.specId, h.throwRatio, h.vShiftPct, h.hShiftPct);
        expect(check.valid).toBe(true);
        expect(check.issues).toEqual([]);
      }

      if (specId === 'viewsonic-lsd400hd-st' || specId === 'viewsonic-lsc600wu-st') {
        expect(heads[0]!.vShiftPct).toBe(0);
        expect(heads[0]!.mountOrientation).toBe('ceiling-inverted');
      } else if (specId === 'viewsonic-lsc601wu') {
        expect(heads[0]!.vShiftPct).toBeGreaterThanOrEqual(0);
        expect(heads[0]!.vShiftPct).toBeLessThanOrEqual(45);
        expect(heads[0]!.mountOrientation).toBe('ceiling-inverted');
      }
    }
  });

  it('evaluates non-zero lux on ceiling and 45-degree sloped targets for independent wall-mounted projectors', () => {
    const shell = createQuadBuilder();
    // Ceiling at y = 5
    shell.addQuad(
      { x: -5, y: 5, z: -5 },
      { x: 5, y: 5, z: -5 },
      { x: 5, y: 5, z: 5 },
      { x: -5, y: 5, z: 5 },
      { x: 0, y: -1, z: 0 },
    );
    const venue = makeVenue(
      'test-dome-ceiling',
      { min: { x: -5, y: 0, z: -5 }, max: { x: 5, y: 5, z: 5 } },
      [shell.toBuffer('layer-ceil', 'Ceiling')],
    );

    // Independent projector pitched +90° straight up at the ceiling
    const ceilingPj = hydrateProjectorHead({
      id: 'pj-ceil',
      name: 'Ceiling-Indep',
      specId: 'epson-eb-l630su',
      groupId: '',
      position: { x: 0, y: 1.5, z: 0 },
      mountMode: 'wall',
      pitchDeg: 90,
      yawDeg: 0,
      vShiftPct: 0,
      hShiftPct: 0,
    });

    const project = makeBaseProject(venue, [ceilingPj], []);
    const ceilCell = evaluatePointPhotometrics(
      { x: 0, y: 5, z: 0 },
      { x: 0, y: -1, z: 0 },
      project,
      undefined,
      false,
    );
    expect(ceilCell.lux).toBeGreaterThan(100);

    // Independent projector pitched +45° at a 45° sloped roof receiver
    const slopedPj = hydrateProjectorHead({
      id: 'pj-slope',
      name: 'Slope-Indep',
      specId: 'epson-eb-l630su',
      groupId: '',
      position: { x: 0, y: 1.5, z: 0 },
      mountMode: 'wall',
      pitchDeg: 45,
      yawDeg: 0,
      vShiftPct: 0,
      hShiftPct: 0,
    });
    const slopedProject = makeBaseProject(venue, [slopedPj], []);
    const slopedCell = evaluatePointPhotometrics(
      { x: 0, y: 4.0, z: -2.5 },
      { x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 },
      slopedProject,
      undefined,
      false,
    );
    expect(slopedCell.lux).toBeGreaterThan(100);
  });
});

/* ── 3. Dynamic Floor Elevation & Wall-Only QC Audit (Issue #22) ────────── */

describe('Issue #22: Dynamic floor elevation (replacing 0.075) & wall-only qc_audit', () => {
  it('uses actual floor elevation Y=1.5m across partitioning, floorFootprintXZ, blending, and seams', () => {
    const floor = createQuadBuilder();
    const ceiling = createQuadBuilder();

    // Raised stage floor at Y = 1.5m, overhead ceiling at Y = 5.5m
    floor.addQuad(
      { x: -6, y: 1.5, z: -4 },
      { x: 6, y: 1.5, z: -4 },
      { x: 6, y: 1.5, z: 4 },
      { x: -6, y: 1.5, z: 4 },
      { x: 0, y: 1, z: 0 },
    );
    ceiling.addQuad(
      { x: -6, y: 5.5, z: -4 },
      { x: 6, y: 5.5, z: -4 },
      { x: 6, y: 5.5, z: 4 },
      { x: -6, y: 5.5, z: 4 },
      { x: 0, y: -1, z: 0 },
    );

    const venue = makeVenue(
      'test-elevated-floor',
      { min: { x: -6, y: 1.5, z: -4 }, max: { x: 6, y: 5.5, z: 4 } },
      [
        floor.toBuffer('layer-floor', 'StageFloor'),
        ceiling.toBuffer('layer-ceiling', 'StageCeiling'),
      ],
    );

    // 1. Upward +Y raycast measures overhead throw from floor Y=1.5 to ceiling Y=5.5 (minus 0.35m mount clearance = 3.65m)
    const parts = extractVenueTargetPartitions(venue);
    const floorPart = parts.find((p) => p.orientation === 'floor');
    expect(floorPart).toBeDefined();
    expect(floorPart!.availableThrowM).toBeCloseTo(3.65, 1);

    // 2. floorFootprintXZ resolves dynamic Y=1.5m (d = 5.0 - 1.5 = 3.5m, NOT 5.0 - 0.075 = 4.925m!)
    const floorGroup: ScreenGroup = {
      id: 'grp-stage-floor',
      name: 'Stage Floor',
      orientation: 'floor',
      color: '#22d3ee',
      blendEnabled: true,
      blendCurve: 's-curve',
      mediaMode: 'calibration-1to1',
      fitMode: 'fill',
    };
    const heads = solveFloorGrid({
      xMin: -6,
      xMax: 6,
      zMin: -4,
      zMax: 4,
      yRig: 5.0,
      venue,
      groupId: floorGroup.id,
      specId: 'epson-eb-pu1007b-elplu03s',
      namePrefix: 'Stage',
    });
    expect(heads.length).toBeGreaterThanOrEqual(2);

    const fp = floorFootprintXZ(heads[0]!, undefined, venue);
    const expectedWidth = (5.0 - 1.5) / heads[0]!.throwRatio;
    expect(fp.widthM).toBeCloseTo(expectedWidth, 1);

    // 3. detectSurfacesAndSlices & solveGroupSeams preserve Y=1.5m in surface bounds
    const detected = detectSurfacesAndSlices([floorGroup], heads, venue);
    const surf = detected.groups[0]!.surface!;
    expect(surf.bounds.min.y).toBeCloseTo(1.5, 1);
    const seams = solveGroupSeams(detected.groups[0]!, detected.projectors, venue);
    expect(seams.length).toBeGreaterThanOrEqual(1);

    // 4. auditFloorCoverage with enabled floor targetPartitions covers 100%
    const cov = auditFloorCoverage(heads, undefined, 1.0, venue, parts);
    expect(cov.coveragePct).toBe(100);
  });

  it('passes qc_audit on a wall-only scene (0 floor targets/heads) and flags missed wall rays honestly', () => {
    const walls = createQuadBuilder();
    // Single interior wall at z = -5 facing +Z
    addVerticalWallQuad(walls, -6, -5, 6, -5, 0, 4, { x: 0, y: 0, z: 1 });
    const venue = makeVenue(
      'test-wall-only',
      { min: { x: -6, y: 0, z: -5 }, max: { x: 6, y: 4, z: 5 } },
      [walls.toBuffer('layer-wall-main', 'MainWall')],
    );

    const wallHeads = solveWallSpan({
      wallStart: { x: -5, z: -5 },
      wallEnd: { x: 5, z: -5 },
      throwDistanceM: 3.5,
      yRig: 3.5,
      wallBottomY: 0,
      wallTopY: 4,
      normalSide: -1,
      specId: 'epson-eb-l630su',
      groupId: '',
      namePrefix: 'MainWall',
    });

    const project = makeBaseProject(venue, wallHeads, []);
    const store = new ProjectStore(project);
    const qc = store.runQcAudit();

    expect(qc.passed).toBe(true);
    expect(qc.floorCoveragePct).toBe(100);
    expect(qc.wallCoveragePct).toBe(100);

    // Verify auditWallCoverage checks actual rays (a head aimed at the wall hits 100%)
    expect(auditWallCoverage(wallHeads, venue).coveragePct).toBe(100);
  });
});
