import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  auditFloorCoverage,
  buildCalibrationSpec,
  computeBomQc,
  computeProjectorMatrices,
  createProjectFromPreset,
  detectAdditionalObjects,
  detectSurfacesAndSlices,
  evaluatePointPhotometrics,
  evaluatePolygonMasks,
  evaluateQuadEdgeBlend,
  evaluateSurfacePhotometrics,
  loadVenueFrom3DAsset,
  measureHead,
  planPillarResponse,
  planThreeSurfaceMapping,
  ProjectStore,
  sampleLensView13Pt,
  withHeadlessImageShim,
  type VeldLuxProject,
} from '../src/index';

const FIXTURES_DIR = resolve(import.meta.dir, 'fixtures');

const VENUE_MATRIX = [
  {
    category: 'Simple box interior',
    file: 'box-interior.obj',
    expectedMinW: 11.5,
    expectedMinD: 9.5,
    expectedCols: 0,
  },
  {
    category: 'Column / pillar hall (Z-up fixture)',
    file: 'column-room.obj',
    expectedMinW: 19.5,
    expectedMinD: 5.5,
    expectedMinH: 19.5,
    expectedCols: 4,
  },
  {
    category: 'Blackbox / auditorium stage',
    file: 'blackbox-stage.obj',
    expectedMinW: 15.5,
    expectedMinD: 13.5,
    expectedCols: 0,
  },
  {
    category: 'Wall + floor wrap gallery',
    file: 'l-wrap-gallery.obj',
    expectedMinW: 13.5,
    expectedMinD: 9.5,
    expectedCols: 0,
  },
  {
    category: 'Complex stepped rotunda + columns',
    file: 'complex-stepped-rotunda.obj',
    expectedMinW: 13.5,
    expectedMinD: 11.5,
    expectedCols: 2,
  },
] as const;

describe('Tahap 3 — Multi-Category Non-Magic-Splash Simulation Validation Matrix', () => {
  for (const spec of VENUE_MATRIX) {
    test(`${spec.category} (${spec.file}): 1:1 scale, Y-up, placement, coverage, lens view, & estimated provenance`, async () => {
      const file = Bun.file(resolve(FIXTURES_DIR, spec.file));
      expect(await file.exists()).toBe(true);
      const venue = await loadVenueFrom3DAsset(await file.arrayBuffer(), spec.file, {
        venueId: `venue-${spec.file}`,
        venueName: spec.category,
      });

      // 1. Scale 1:1 & Y-up orientation
      const sizeX = venue.bounds.max.x - venue.bounds.min.x;
      const sizeY = venue.bounds.max.y - venue.bounds.min.y;
      const sizeZ = venue.bounds.max.z - venue.bounds.min.z;
      expect(venue.scaleFactor).toBe(1);
      expect(sizeX).toBeGreaterThanOrEqual(spec.expectedMinW);
      expect(sizeZ).toBeGreaterThanOrEqual(spec.expectedMinD);
      expect(sizeY).toBeGreaterThanOrEqual(4.0);
      expect(venue.bounds.min.y).toBeLessThanOrEqual(0.2);

      // 2. Proactive pillar detection + placement + slice/soft-edge detection
      const objects = detectAdditionalObjects(venue);
      const columns = objects.filter((o) => o.kind === 'column');
      expect(columns.length).toBe(spec.expectedCols);

      const plan = planThreeSurfaceMapping(venue);
      expect(plan.heads.length).toBeGreaterThan(0);
      const floorHeads = plan.heads.filter((h) => h.groupId === plan.floorGroupId);
      const wallLeftHeads = plan.heads.filter((h) => h.groupId === plan.wallLeftGroupId);
      const wallRightHeads = plan.heads.filter((h) => h.groupId === plan.wallRightGroupId);
      expect(floorHeads.length).toBeGreaterThan(0);
      expect(wallLeftHeads.length).toBeGreaterThan(0);
      expect(wallRightHeads.length).toBeGreaterThan(0);

      const sliced = detectSurfacesAndSlices(plan.groups, plan.heads, venue);
      expect(sliced.groups.length).toBe(plan.groups.length);

      // Calibration 1:1 metric grid spec per group
      for (const g of sliced.groups) {
        const cal = buildCalibrationSpec(g);
        expect(cal.widthPx).toBeGreaterThanOrEqual(256);
        expect(cal.heightPx).toBeGreaterThanOrEqual(256);
        expect(cal.cellPx).toBeGreaterThanOrEqual(24);
        expect(cal.cellMeters).toBeGreaterThan(0);
      }

      // Off-axis optical throw / shift / pitch check (floor nadir, wall horizontal shift)
      for (const head of sliced.projectors) {
        const mats = computeProjectorMatrices(head);
        expect(mats.cornerRays.length).toBe(4);
        const telemetry = measureHead(head, venue);
        expect(telemetry.axialThrowM).toBeGreaterThan(0.2);
        expect(telemetry.beamWidthM).toBeGreaterThan(0.2);
        if (head.mountMode === 'nadir') {
          expect(head.pitchDeg).toBe(-90);
        }
      }

      // 3. Floor coverage check across venue zones
      const floorAudit = auditFloorCoverage(floorHeads, undefined, 1.0, venue);
      expect(floorAudit.coveragePct).toBeGreaterThanOrEqual(80);

      // 4. Overlap S-curve soft-edge blending check
      const midBlend = evaluateQuadEdgeBlend(0.5, 0.5, {
        uMin: 0,
        uMax: 1,
        vMin: 0,
        vMax: 1,
        edgeBlendLeft: 0.2,
        edgeBlendRight: 0.2,
        edgeBlendTop: 0,
        edgeBlendBottom: 0,
      }, true, 's-curve');
      expect(midBlend).toBeCloseTo(1, 5);
      const edgeBlend = evaluateQuadEdgeBlend(0.05, 0.5, {
        uMin: 0,
        uMax: 1,
        vMin: 0,
        vMax: 1,
        edgeBlendLeft: 0.2,
        edgeBlendRight: 0.2,
        edgeBlendTop: 0,
        edgeBlendBottom: 0,
      }, true, 's-curve');
      expect(edgeBlend).toBeGreaterThan(0);
      expect(edgeBlend).toBeLessThan(1);

      // 5. 13-pt Lens View sampling on representative head
      const sampleHead = sliced.projectors[0];
      const lensView = sampleLensView13Pt(sampleHead, venue);
      expect(lensView.samples.length).toBe(13);
      expect(lensView.provenance).toBe('estimated:simulation');

      // 6. Photometry & QC provenance (strictly estimated:simulation, NOT measured)
      const project: VeldLuxProject = {
        ...createProjectFromPreset('blank-studio'),
        id: `proj-${spec.file}`,
        name: spec.category,
        venue,
        groups: sliced.groups,
        projectors: sliced.projectors,
      };
      const photo = evaluateSurfacePhotometrics(project, 'lux', 2.0);
      expect(photo.provenance).toBe('estimated:simulation');
      expect(photo.assumptions.some((a) => a.includes('not measured'))).toBe(true);
      expect(photo.sampleCount).toBeGreaterThan(0);
      expect(photo.maxVal).toBeGreaterThan(0);

      const bomQc = computeBomQc(project.projectors, project.venue);
      expect(bomQc.lines.length).toBe(project.projectors.length);
      expect(bomQc.disclaimer).toContain('No value here is a measured field result');

      const storeQc = new ProjectStore(project).runQcAudit();
      expect(storeQc.floorCoveragePct).toBeGreaterThanOrEqual(80);
      expect(storeQc.provenance).toBe('estimated:simulation');
    });
  }

  test('Complex rotunda occlusion & feathered masking: pillar response masks and BVH occlusion work', async () => {
    const file = Bun.file(resolve(FIXTURES_DIR, 'complex-stepped-rotunda.obj'));
    const venue = await loadVenueFrom3DAsset(await file.arrayBuffer(), 'complex-stepped-rotunda.obj');
    const plan = planThreeSurfaceMapping(venue);
    const response = planPillarResponse(venue, plan.heads, {
      floorGroupId: plan.floorGroupId,
      yRig: plan.yRig,
    });
    expect(response.wrapGroups.length).toBe(2);
    expect(response.crossHeads.length).toBe(2);

    // Feathered polygon mask suppresses target interior point cleanly
    const maskAtten = evaluatePolygonMasks(0.5, 0.5, [
      {
        id: 'mask-kolom',
        name: 'KOLOM_North',
        invert: false,
        featherPct: 0.2,
        points: [
          { u: 0.4, v: 0.4 },
          { u: 0.6, v: 0.4 },
          { u: 0.6, v: 0.6 },
          { u: 0.4, v: 0.6 },
        ],
      },
    ]);
    expect(maskAtten).toBe(0);

    // BVH occlusion test: wall head at (0, 3.2, -1.5) aiming toward +Z occluded by KOLOM_North (-2.2, 2.3)
    const wallProject: VeldLuxProject = {
      ...createProjectFromPreset('blank-studio'),
      venue,
      groups: plan.groups,
      projectors: [
        {
          id: 'occ-test-head',
          name: 'Test Wall Head',
          groupId: plan.wallLeftGroupId,
          specId: 'epson-eb-pu2010b-elplu04',
          throwRatio: 1.44,
          resX: 1920,
          resY: 1200,
          lumens: 10000,
          power: true,
          beamPreview: false,
          stackCount: 1,
          mountMode: 'wall',
          position: { x: -2.2, y: 2.5, z: -2.0 },
          yawDeg: 180,
          pitchDeg: 0,
          rollDeg: 0,
          vShiftPct: 0,
          hShiftPct: 0,
          brightnessFactorPct: 100,
          cornerPin: {
            enabled: false,
            nw: { u: 0, v: 0 },
            ne: { u: 1, v: 0 },
            se: { u: 1, v: 1 },
            sw: { u: 0, v: 1 },
          },
          masks: [],
        },
      ],
    };

    // Unoccluded receiver probe on floor/front vs occluded probe behind KOLOM_North at z = 4.5
    const unoccluded = evaluatePointPhotometrics(
      { x: -2.2, y: 2.5, z: 1.5 },
      { x: 0, y: 0, z: -1 },
      wallProject,
      undefined,
      true,
    );
    const occluded = evaluatePointPhotometrics(
      { x: -2.2, y: 2.5, z: 4.5 },
      { x: 0, y: 0, z: -1 },
      wallProject,
      undefined,
      true,
    );
    expect(unoccluded.lux).toBeGreaterThan(0);
    expect(occluded.lux).toBe(0);
  });

  test('External CC0/CC-BY asset Fox.glb loads headlessly with Y-up bounding geometry', async () => {
    const glbFile = Bun.file(resolve(FIXTURES_DIR, 'external/Fox.glb'));
    expect(await glbFile.exists()).toBe(true);
    const buf = await glbFile.arrayBuffer();
    const venue = await withHeadlessImageShim(async () =>
      loadVenueFrom3DAsset(buf, 'Fox.glb', {
        venueId: 'ext-fox-glb',
        venueName: 'Khronos Fox Receiver Object',
      }),
    );
    expect(venue.layers.length).toBeGreaterThan(0);
    expect(venue.bounds.max.y).toBeGreaterThan(venue.bounds.min.y);
    expect(venue.scaleFactor).toBeGreaterThan(0);
  });
});
