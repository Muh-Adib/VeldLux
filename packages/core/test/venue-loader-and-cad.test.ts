import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  classifyCadLayerName,
  classifyDxfLayers,
  classifyVenueLayers,
  createProjectFromPreset,
  detectScaleFactor,
  extractFbxMetadata,
  extractPlanArchitecture,
  extrudeVenueFromFloorPlan,
  getVenueMeshBuffers,
  normalizeZUpToYUpBuffers,
  normalizeZUpToYUpObject,
  parseDxfToFloorPlan,
  parseVenueFrom3DBufferSync,
  planToPdf,
  planToSvg,
  raycastVenue,
  registerVenueMeshBuffers,
  resolveVenueFloorZones,
  type Venue,
} from '../src/index';

function buildBoxObj(
  name: string,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  vertexOffset = 0,
): { obj: string; nextOffset: number } {
  const verts = [
    [minX, minY, minZ],
    [maxX, minY, minZ],
    [maxX, maxY, minZ],
    [minX, maxY, minZ],
    [minX, minY, maxZ],
    [maxX, minY, maxZ],
    [maxX, maxY, maxZ],
    [minX, maxY, maxZ],
  ];
  const o = vertexOffset;
  const faces = [
    [1, 2, 3, 4],
    [5, 8, 7, 6],
    [1, 5, 6, 2],
    [2, 6, 7, 3],
    [3, 7, 8, 4],
    [5, 1, 4, 8],
  ];
  const lines = [`o ${name}`];
  for (const [x, y, z] of verts) lines.push(`v ${x} ${y} ${z}`);
  for (const [a, b, c, d] of faces) {
    lines.push(`f ${a! + o} ${b! + o} ${c! + o}`);
    lines.push(`f ${a! + o} ${c! + o} ${d! + o}`);
  }
  return { obj: lines.join('\n'), nextOffset: o + 8 };
}

describe('Issues #18, #20, #21, #22, #23 — Core Venue Loader, Geometry, CAD & A3 Plan', () => {
  test('classifyVenueLayers has zero SketchUp Group1/Group3 name hardcodes on normal rooms', () => {
    const normalLayers = classifyVenueLayers([
      {
        id: 'l-1',
        name: 'Group1',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 4, z: 10 } },
        triangleCount: 120,
      },
      {
        id: 'l-2',
        name: 'Group3',
        role: 'receiver',
        visible: true,
        bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 4, z: 0.25 } },
        triangleCount: 80,
      },
    ]);
    expect(normalLayers[0]!.role).toBe('receiver');
    expect(normalLayers[0]!.visible).toBe(true);
    expect(normalLayers[1]!.role).toBe('receiver');
    expect(normalLayers[1]!.visible).toBe(true);
  });

  test('detectScaleFactor supports explicit metadata and smart architectural mm/cm/m heuristics', () => {
    // Explicit unitScaleFactor & upAxis metadata
    const explicit = detectScaleFactor(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 12, y: 8, z: 4 } },
      { unitScaleFactor: 0.001, upAxis: 'Z' },
    );
    expect(explicit.sourceUnit).toBe('mm');
    expect(explicit.scaleFactor).toBe(0.001);
    expect(explicit.upAxis).toBe('Z');

    // 12m x 8m x 4m room in millimeters (12000 x 4000 x 8000): smart heuristic picks mm (0.001), not cm!
    const mmRoom = detectScaleFactor({
      min: { x: 0, y: 0, z: 0 },
      max: { x: 12000, y: 4000, z: 8000 },
    });
    expect(mmRoom).toEqual({ sourceUnit: 'mm', scaleFactor: 0.001 });

    // Compact 4m x 3m x 3m room in centimeters (400 x 300 x 300): smart heuristic picks cm (0.01)
    const cmCompactRoom = detectScaleFactor({
      min: { x: 0, y: 0, z: 0 },
      max: { x: 400, y: 300, z: 300 },
    });
    expect(cmCompactRoom).toEqual({ sourceUnit: 'cm', scaleFactor: 0.01 });

    // 200m x 35m x 150m stadium in meters stays 1.0
    const stadium = detectScaleFactor({
      min: { x: 0, y: 0, z: 0 },
      max: { x: 200, y: 35, z: 150 },
    });
    expect(stadium).toEqual({ sourceUnit: 'm', scaleFactor: 1.0 });
  });

  test('normalizeZUpToYUpBuffers & parseVenueFrom3DBufferSync(upAxis: Z) rotate Z-up models to Y-up 1:1m', () => {
    const pos = new Float32Array([1, 2, 5]); // Z=5 is height in Z-up
    const norm = new Float32Array([0, 0, 1]);
    const out = normalizeZUpToYUpBuffers(pos, norm);
    expect(out.positions[0]).toBeCloseTo(1, 5);
    expect(out.positions[1]).toBeCloseTo(5, 5); // Y=5
    expect(out.positions[2]).toBeCloseTo(-2, 5); // Z=-2
    expect(out.normals![1]).toBeCloseTo(1, 5);

    // Object3D helper
    const grp = new THREE.Group();
    normalizeZUpToYUpObject(grp);
    expect(grp.rotation.x).toBeCloseTo(-Math.PI / 2, 5);

    // OBJ modeled in Z-up: X=0..10 (width), Y=0..8 (depth), Z=0..4 (height)
    const { obj } = buildBoxObj('StudioRoom', 0, 10, 0, 8, 0, 4);
    const venue = parseVenueFrom3DBufferSync(new TextEncoder().encode(obj), 'zup-room.obj', {
      venueId: 'venue-zup-test',
      upAxis: 'Z',
    });
    expect(venue.bounds.max.y - venue.bounds.min.y).toBeCloseTo(4, 1);
    expect(venue.bounds.max.x - venue.bounds.min.x).toBeCloseTo(10, 1);
    expect(venue.bounds.max.z - venue.bounds.min.z).toBeCloseTo(8, 1);
  });

  test('extractFbxMetadata parses ASCII FBX UnitScaleFactor and UpAxis', () => {
    const asciiFbx = [
      '; FBX 7.4.0 project file',
      'GlobalSettings:  {',
      '  Properties70:  {',
      '    P: "UpAxis", "int", "Integer", "",2',
      '    P: "UnitScaleFactor", "double", "Number", "",100',
      '  }',
      '}',
    ].join('\n');
    const meta = extractFbxMetadata(new TextEncoder().encode(asciiFbx).buffer);
    expect(meta.upAxis).toBe('Z');
    expect(meta.unitScaleFactorCm).toBe(100);
    expect(meta.unitScaleFactorM).toBeCloseTo(1.0, 5);
  });

  test('raycastVenue returns hit:false honestly on open doorway / L-shape miss instead of phantom AABB wall', () => {
    // Single vertical wall at X=5, spanning Z=-2..+2, Y=0..4 (open doorway everywhere else)
    const positions = new Float32Array([
      5, 0, -2, 5, 0, 2, 5, 4, 2,
      5, 0, -2, 5, 4, 2, 5, 4, -2,
    ]);
    const normals = new Float32Array([
      -1, 0, 0, -1, 0, 0, -1, 0, 0,
      -1, 0, 0, -1, 0, 0, -1, 0, 0,
    ]);
    const venue: Venue = {
      id: 'venue-open-doorway-test',
      name: 'Open Doorway Room',
      fileName: 'doorway.obj',
      sourceKind: 'obj',
      sourceUnit: 'm',
      scaleFactor: 1,
      reflectance: 0.6,
      bounds: { min: { x: -5, y: 0, z: -5 }, max: { x: 5, y: 4, z: 5 } },
      layers: [
        {
          id: 'layer-wall',
          name: 'East Wall',
          role: 'receiver',
          visible: true,
          bounds: { min: { x: 5, y: 0, z: -2 }, max: { x: 5, y: 4, z: 2 } },
          triangleCount: 2,
        },
      ],
      trusses: [],
      soffits: [],
    };
    registerVenueMeshBuffers(venue.id, [
      { layerId: 'layer-wall', name: 'East Wall', positions, normals },
    ]);

    // Ray toward the real wall at Z=0 hits cleanly
    const hitWall = raycastVenue({ x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 }, venue);
    expect(hitWall.hit).toBe(true);
    expect(hitWall.distanceM).toBeCloseTo(5, 2);

    // Ray shooting through the open west side (-X) MUST miss honestly (no phantom AABB wall!)
    const missOpen = raycastVenue({ x: 0, y: 2, z: 0 }, { x: -1, y: 0, z: 0 }, venue);
    expect(missOpen.hit).toBe(false);

    // Ray shooting through the open doorway at Z=4 (+X) MUST also miss honestly
    const missDoorway = raycastVenue({ x: 0, y: 2, z: 4 }, { x: 1, y: 0, z: 0 }, venue);
    expect(missDoorway.hit).toBe(false);
  });

  test('resolveVenueFloorZones extracts actual L-shaped floor triangles instead of outer AABB', () => {
    // L-shaped floor: Wing A (X: 0..10, Z: 0..4) + Wing B (X: 0..4, Z: 4..10).
    // Exterior notch (X: 5..10, Z: 5..10) has NO floor triangles!
    const positions = new Float32Array([
      // Wing A
      0, 0, 4, 10, 0, 4, 10, 0, 0,
      0, 0, 4, 10, 0, 0, 0, 0, 0,
      // Wing B
      0, 0, 10, 4, 0, 10, 4, 0, 4,
      0, 0, 10, 4, 0, 4, 0, 0, 4,
    ]);
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;

    const venue: Venue = {
      id: 'venue-l-floor-zones-test',
      name: 'L-Shaped Gallery',
      fileName: 'l-gallery.obj',
      sourceKind: 'obj',
      sourceUnit: 'm',
      scaleFactor: 1,
      reflectance: 0.6,
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 4, z: 10 } },
      layers: [
        {
          id: 'layer-floor',
          name: 'Floor',
          role: 'receiver',
          visible: true,
          bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 0.05, z: 10 } },
          triangleCount: 4,
        },
      ],
      trusses: [],
      soffits: [],
    };
    registerVenueMeshBuffers(venue.id, [
      { layerId: 'layer-floor', name: 'Floor', positions, normals },
    ]);

    const zones = resolveVenueFloorZones(venue);
    expect(zones.length).toBeGreaterThanOrEqual(2);
    // No zone should cover the empty exterior notch point (x=8, z=8)
    const coversNotch = zones.some((z) => 8 >= z.minX && 8 <= z.maxX && 8 >= z.minZ && 8 <= z.maxZ);
    expect(coversNotch).toBe(false);
    // Wing A interior (x=7, z=2) and Wing B interior (x=2, z=7) must be covered
    expect(zones.some((z) => 7 >= z.minX && 7 <= z.maxX && 2 >= z.minZ && 2 <= z.maxZ)).toBe(true);
    expect(zones.some((z) => 2 >= z.minX && 2 <= z.maxX && 7 >= z.minZ && 7 <= z.maxZ)).toBe(true);
  });

  test('loaders.ts: dynamic pillar count without triangle duplication, named pillar preservation, no wahana hardcodes, and 3-wall open stage floor synthesis', () => {
    // Model named "my-wahana-custom.obj" with 2 anonymous slender shafts + 1 named pillar and 3 open-stage walls
    let off = 0;
    const wBack = buildBoxObj('Wall_Back', 0, 12, 0, 4.5, 0, 0.25, off);
    off = wBack.nextOffset;
    const wLeft = buildBoxObj('Wall_Left', 0, 0.25, 0, 4.5, 0, 8, off);
    off = wLeft.nextOffset;
    const wRight = buildBoxObj('Wall_Right', 11.75, 12, 0, 4.5, 0, 8, off);
    off = wRight.nextOffset;
    const shaft1 = buildBoxObj('Shaft_1', 3.0, 3.4, 0, 4.5, 3.0, 3.4, off);
    off = shaft1.nextOffset;
    const shaft2 = buildBoxObj('Shaft_2', 8.6, 9.0, 0, 4.5, 3.0, 3.4, off);
    off = shaft2.nextOffset;
    const namedCol = buildBoxObj('KOLOM_Center', 5.8, 6.2, 0, 4.5, 4.0, 4.4, off);
    off = namedCol.nextOffset;

    const objText = [wBack.obj, wLeft.obj, wRight.obj, shaft1.obj, shaft2.obj, namedCol.obj].join('\n');
    const venue = parseVenueFrom3DBufferSync(
      new TextEncoder().encode(objText),
      'my-wahana-custom.obj',
    );

    // Must NOT force venueId='venue-wahana' or inject fake soffit-pool-bridge
    expect(venue.id).not.toBe('venue-wahana');
    expect(venue.soffits.some((s) => s.id === 'soffit-pool-bridge')).toBe(false);

    // Anonymous shafts merge into dynamic pillar count (2 Pillars, never hardcoded '37 Pillars')
    const colLayer = venue.layers.find((l) => l.id === 'layer-columns-kol');
    expect(colLayer).toBeDefined();
    expect(colLayer!.name).toBe('Columns (2 Pillars)');
    expect(colLayer!.role).toBe('occluder');
    expect(colLayer!.triangleCount).toBe(24); // 2 boxes * 12 tris

    // Distinctly named column is preserved as its own occluder layer
    const namedColLayer = venue.layers.find((l) => l.name === 'KOLOM_Center');
    expect(namedColLayer).toBeDefined();
    expect(namedColLayer!.role).toBe('occluder');
    expect(namedColLayer!.triangleCount).toBe(12);

    // Pillar triangles must NOT be duplicated in wall layers
    const buffers = getVenueMeshBuffers(venue.id)!;
    const wallTriCount = buffers
      .filter(
        (b) =>
          b.layerId !== 'layer-columns-kol' &&
          b.layerId !== namedColLayer!.id &&
          b.layerId !== 'layer-interior-floor',
      )
      .reduce((s, b) => s + Math.floor(b.positions.length / 9), 0);
    expect(wallTriCount).toBe(36); // 3 wall boxes * 12 tris, zero pillar duplication

    // 3-wall open stage synthesizes an interior floor cleanly
    expect(venue.layers.some((l) => l.id === 'layer-interior-floor')).toBe(true);
    expect((venue.floorZones ?? []).length).toBeGreaterThan(0);
  });

  test('parseDxfToFloorPlan filters annotation/title-block layers, expands bulge arcs & BLOCK/INSERT, reconstructs LINE rooms & small square pillars', () => {
    expect(classifyCadLayerName('A-DIM')).toBe('annotation');
    expect(classifyCadLayerName('GRID-AXIS')).toBe('annotation');
    expect(classifyCadLayerName('TITLE_BLOCK')).toBe('annotation');
    expect(classifyCadLayerName('A-WALL')).toBe('wall');
    expect(classifyCadLayerName('S-COL')).toBe('pillar');
    expect(classifyCadLayerName('A-DOOR')).toBe('opening');

    const dxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '6', // meters
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'BLOCKS',
      '0', 'BLOCK', '2', 'COL_BLK', '10', '0', '20', '0',
      '0', 'LWPOLYLINE', '8', '0', '70', '1',
      '10', '-0.25', '20', '-0.25',
      '10', '0.25', '20', '-0.25',
      '10', '0.25', '20', '0.25',
      '10', '-0.25', '20', '0.25',
      '0', 'ENDBLK',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      // Closed room built from 4 separate LINE segments on A-WALL (12m x 8m)
      '0', 'LINE', '8', 'A-WALL', '10', '0', '20', '0', '11', '12', '21', '0',
      '0', 'LINE', '8', 'A-WALL', '10', '12', '20', '0', '11', '12', '21', '8',
      '0', 'LINE', '8', 'A-WALL', '10', '12', '20', '8', '11', '0', '21', '8',
      '0', 'LINE', '8', 'A-WALL', '10', '0', '20', '8', '11', '0', '21', '0',
      // Curved interior baffle with LWPOLYLINE bulge (group code 42 = 0.5) on A-BAFFLE
      '0', 'LWPOLYLINE', '8', 'A-BAFFLE', '70', '0',
      '10', '3', '20', '4', '42', '0.5',
      '10', '9', '20', '4',
      // Small 0.6m x 0.6m closed square pillar on layer 0 (< 2.5 m^2 -> pillar!)
      '0', 'LWPOLYLINE', '8', '0', '70', '1',
      '10', '2', '20', '2',
      '10', '2.6', '20', '2',
      '10', '2.6', '20', '2.6',
      '10', '2', '20', '2.6',
      // Second pillar instantiated via BLOCK/INSERT
      '0', 'INSERT', '2', 'COL_BLK', '8', 'S-COL', '10', '8', '20', '6', '41', '1', '42', '1', '50', '0',
      // Annotation / dimension / title block lines (must be excluded from walls!)
      '0', 'LINE', '8', 'DIMENSIONS', '10', '0', '20', '-2', '11', '12', '21', '-2',
      '0', 'LINE', '8', 'TITLE_BLOCK', '10', '500', '20', '500', '11', '550', '21', '500',
      '0', 'LINE', '8', 'A-DOOR', '10', '5', '20', '0', '11', '6', '21', '0',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const plan = parseDxfToFloorPlan(dxf, { wallHeightM: 4.5, fileName: 'hall.dxf' });
    const roles = classifyDxfLayers(plan.layers ?? []);
    expect(roles['DIMENSIONS']).toBe('annotation');
    expect(roles['TITLE_BLOCK']).toBe('annotation');

    // Annotations & doors excluded from walls
    expect(plan.walls.some((w) => w.layerName === 'DIMENSIONS')).toBe(false);
    expect(plan.walls.some((w) => w.layerName === 'TITLE_BLOCK')).toBe(false);
    expect(plan.walls.some((w) => w.layerName === 'A-DOOR')).toBe(false);

    // Bulge arc expanded into >2 points
    const baffle = plan.walls.find((w) => w.layerName === 'A-BAFFLE');
    expect(baffle).toBeDefined();
    expect(baffle!.points.length).toBeGreaterThan(4);

    // Reconstructed room polygon from 4 LINE segments
    expect(plan.rooms.length).toBe(1);
    expect(plan.rooms[0]!.outer.length).toBe(4);

    // Both the small square polyline AND the BLOCK/INSERT column detected as pillars (not rooms!)
    expect(plan.pillars?.length).toBe(2);

    // Extrusion preserves separate wall layers per CAD layer (A-WALL vs A-BAFFLE)
    const venue = extrudeVenueFromFloorPlan(plan, { venueId: 'venue-cad-semantic-test' });
    expect(venue.layers.some((l) => l.id === 'layer-2d-walls-a-wall')).toBe(true);
    expect(venue.layers.some((l) => l.id === 'layer-2d-walls-a-baffle')).toBe(true);
    expect(venue.layers.some((l) => l.id === 'layer-2d-pillars' && l.role === 'occluder')).toBe(true);
  });

  test('extrudeVenueFromFloorPlan clips RiggingTruss spans to actual L-shaped room polygon', () => {
    const lDxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '6',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
      '10', '0', '20', '0',
      '10', '16', '20', '0',
      '10', '16', '20', '6',
      '10', '6', '20', '6',
      '10', '6', '20', '16',
      '10', '0', '20', '16',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const venue = extrudeVenueFromFloorPlan(parseDxfToFloorPlan(lDxf), {
      venueId: 'venue-l-truss-clip',
      trussSpacingM: 4.0,
    });
    expect(venue.trusses.length).toBeGreaterThanOrEqual(2);
    // In the narrow upper wing (world z < -6), trusses must be clipped to ~6m, NOT 16m!
    const narrowWingTrusses = venue.trusses.filter((t) => t.position.z < -6.5);
    expect(narrowWingTrusses.length).toBeGreaterThan(0);
    for (const t of narrowWingTrusses) {
      expect(t.spanLength).toBeLessThanOrEqual(6.5);
    }
  });

  test('planToSvg draws real architectural wall segments, floor polygons, pillars, and soffits', () => {
    const dxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '6',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
      '10', '0', '20', '0',
      '10', '14', '20', '0',
      '10', '14', '20', '10',
      '10', '0', '20', '10',
      '0', 'CIRCLE', '8', 'S-COL', '10', '7', '20', '5', '40', '0.35',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const venue = extrudeVenueFromFloorPlan(parseDxfToFloorPlan(dxf), {
      venueId: 'venue-plan-svg-test',
    });
    venue.soffits = [
      {
        id: 'soffit-test-1',
        name: 'Low Bridge',
        bounds: { min: { x: 4, y: 2.8, z: -6 }, max: { x: 10, y: 3.4, z: -4 } },
        undersideY: 2.8,
      },
    ];

    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue = venue;

    const arch = extractPlanArchitecture(venue);
    expect(arch.wallSegments.length).toBeGreaterThanOrEqual(4);
    expect(arch.floorPolygons.length).toBe(1);
    expect(arch.pillars.length).toBe(1);

    const svg = planToSvg(project, {
      projectName: 'Architectural Plan Test',
      snapshotDate: '2026-12-09',
      revision: 'r1',
    });
    expect(svg).toContain('<g id="plan-walls"');
    expect(svg).toContain('<g id="plan-floors">');
    expect(svg).toContain('<g id="plan-pillars">');
    expect(svg).toContain('<g id="plan-soffits">');
    expect(svg).toContain('<g id="plan-trusses"');
    expect(svg).toContain('SOFFIT Y=2.80m');

    // PLAN-A3.pdf also renders vector floor polygon, wall contours, pillars, and soffits
    const pdfBytes = planToPdf(project, {
      projectName: 'Architectural Plan Test',
      snapshotDate: '2026-12-09',
      revision: 'r1',
    });
    const pdfText = new TextDecoder().decode(pdfBytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('h B'); // filled+stroked floor polygon path
    expect(pdfText).toContain('Pillars: 1 | Soffits: 1');
  });
});
