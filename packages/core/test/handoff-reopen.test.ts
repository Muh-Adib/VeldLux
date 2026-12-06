import { describe, expect, test } from 'bun:test';
import {
  buildHandoffZip,
  classifyAssetDistribution,
  computeEquipmentInventory,
  createProjectFromPreset,
  datumToWorld,
  exportFlxJson,
  extractHandoffProjectSnapshot,
  findMissingMediaGroups,
  formatDatumCoord,
  handoffManifest,
  hydrateStageFixture,
  importFlxJson,
  planToSvg,
  resolveStageDatum,
  riderToText,
  worldToDatum,
  type LedWallGroup,
  type StageDatum,
  type VeldLuxProject,
} from '../src/index';

describe('Tahap 6 — F-09 Stage Datum, F-10 Recovery, & F-11 Coherent Single-Snapshot Handoff', () => {
  test('StageDatum worldToDatum <-> datumToWorld round-trips cleanly across m/cm/mm', () => {
    const datum: StageDatum = {
      originM: { x: 2, y: 0.9, z: -4 },
      label: 'Downstage Center (DSC)',
      displayUnit: 'cm',
    };
    const world = { x: 5.5, y: 3.9, z: -1.5 };
    const rel = worldToDatum(world, datum);
    expect(rel.x).toBeCloseTo(3.5, 5);
    expect(rel.y).toBeCloseTo(3.0, 5);
    expect(rel.z).toBeCloseTo(2.5, 5);

    const restored = datumToWorld(rel, datum);
    expect(restored.x).toBeCloseTo(world.x, 5);
    expect(restored.y).toBeCloseTo(world.y, 5);
    expect(restored.z).toBeCloseTo(world.z, 5);

    expect(formatDatumCoord(world, datum)).toContain('350.0');
    expect(formatDatumCoord(world, datum)).toContain('cm');
  });

  test('PLAN-A3.svg includes Floor Plan, Front Elevation, Side Section, Datum, and Legend from single snapshot', () => {
    const base = createProjectFromPreset('blank-studio');
    const project: VeldLuxProject = {
      ...base,
      stageDatum: { originM: { x: 1, y: 0, z: -2 }, label: 'FOH Zero', displayUnit: 'm' },
      fixtures: [
        hydrateStageFixture({
          id: 'fx-front',
          name: 'FOH Key Wash',
          kind: 'led-par',
          specId: 'generic-led-par-rgbw',
          dmxUniverse: 1,
          dmxAddress: 1,
          position: { x: -2, y: 5.2, z: 3 },
          target: { x: 0, y: 0, z: -3 },
        }),
      ],
    };

    const svg = planToSvg(project, {
      projectName: project.name,
      snapshotDate: '2026-12-06',
      revision: 'r7',
    });
    expect(svg).toContain('width="420mm"');
    expect(svg).toContain('FRONT ELEVATION');
    expect(svg).toContain('SIDE SECTION');
    expect(svg).toContain('LEGEND');
    expect(svg).toContain('FOH Zero');
    expect(svg).toContain('FOH Key Wash');
    expect(svg).toContain('print scale 1:100');
  });

  test('RIDER.txt & MANIFEST.md include Stage Datum, Equipment P0 summary, & Asset Manifest cleanly', () => {
    const base = createProjectFromPreset('blank-studio');
    const ledWall: LedWallGroup = {
      id: 'led-upstage',
      name: 'Upstage LED',
      specId: 'indoor-p26-500x500',
      cols: 6,
      rows: 3,
      origin: { x: 0, y: 1, z: -4 },
      rotationDeg: 0,
      processorCount: 1,
      power: true,
    };
    const project: VeldLuxProject = {
      ...base,
      stageDatum: { originM: { x: 0, y: 0.9, z: -5 }, label: 'Stage Datum', displayUnit: 'mm' },
      ledWalls: [ledWall],
      fixtures: [
        hydrateStageFixture({
          id: 'fx-p1',
          name: 'Spot Mover',
          kind: 'moving-head',
          specId: 'generic-spot-moving-head',
          dmxUniverse: 2,
          dmxAddress: 17,
          position: { x: 2, y: 6, z: -1 },
          target: { x: 0, y: 0, z: -4 },
        }),
      ],
    };

    const inv = computeEquipmentInventory(project.fixtures, project.projectors);
    const rider = riderToText(project, inv, null, {
      projectName: project.name,
      snapshotDate: '2026-12-06',
      revision: 'r7',
    });
    expect(rider).toContain('## Stage Datum & Units');
    expect(rider).toContain('Stage Datum');
    expect(rider).toContain('## Equipment P0 Summary');
    expect(rider).toContain('installed load');
    expect(rider).toContain('Upstage LED');

    const manifest = handoffManifest(project, inv, {
      projectName: project.name,
      snapshotDate: '2026-12-06',
      revision: 'r7',
      projectRevision: 7,
      generatedAtIso: '2026-12-06T07:00:00Z',
    });
    expect(manifest).toContain('## Asset Manifest');
    expect(manifest).toContain(project.venue.fileName);
  });

  test('Offline ZIP reopen round-trip restores fixtures, LED walls, stageDatum, and media refs (F-10/F-11)', () => {
    const base = createProjectFromPreset('blank-studio');
    const customMediaGroups = base.groups.map((g, idx) =>
      idx === 0
        ? {
            ...g,
            mediaMode: 'custom-media' as const,
            mediaKind: 'video' as const,
            mediaUrl: 'media-library://asset-reopen-test-1',
            mediaName: 'cue-loop.webm',
          }
        : g,
    );
    const project: VeldLuxProject = {
      ...base,
      revision: 9,
      stageDatum: { originM: { x: 1.5, y: 0, z: -3 }, label: 'Main Datum', displayUnit: 'm' },
      groups: customMediaGroups,
      ledWalls: [
        {
          id: 'led-reopen',
          name: 'Side LED',
          specId: 'indoor-p26-500x500',
          cols: 4,
          rows: 2,
          origin: { x: 0, y: 1, z: -3 },
          rotationDeg: 0,
          processorCount: 1,
        },
      ],
      fixtures: [
        hydrateStageFixture({
          id: 'fx-reopen',
          name: 'Backlight Wash',
          kind: 'led-par',
          specId: 'generic-led-par-rgbw',
          dmxUniverse: 1,
          dmxAddress: 10,
          position: { x: 0, y: 5, z: -2 },
          target: { x: 0, y: 0, z: 1 },
        }),
      ],
    };

    const inv = computeEquipmentInventory(project.fixtures, project.projectors);
    const zipBytes = buildHandoffZip({
      project,
      inventory: inv,
      meta: {
        projectName: project.name,
        snapshotDate: '2026-12-06',
        revision: 'r9',
        projectRevision: 9,
        generatedAtIso: '2026-12-06T07:00:00Z',
      },
    });

    const extractedRaw = extractHandoffProjectSnapshot(zipBytes);
    expect(extractedRaw).not.toBeNull();
    // Reopen against a completely fresh blank fallback venue (proving clean session recovery)
    const freshFallbackVenue = createProjectFromPreset('blank-studio').venue;
    const projectWithVenueMeta: VeldLuxProject = {
      ...project,
      displayUnit: 'm',
      venue: {
        ...project.venue,
        name: 'Verified Custom Arena',
        modelUrl: '/custom/arena.glb',
        scaleVerified: true,
        scaleReference: 'proscenium 14.0 m',
      },
      groups: project.groups.map((g, idx) =>
        idx === 0 ? { ...g, fitMode: 'fill', blendEnabled: false } : g,
      ),
    };
    const zipBytesWithMeta = buildHandoffZip({
      project: projectWithVenueMeta,
      inventory: inv,
      meta: {
        projectName: projectWithVenueMeta.name,
        snapshotDate: '2026-12-06',
        revision: 'r10',
        projectRevision: 10,
        generatedAtIso: '2026-12-06T07:00:00Z',
      },
    });
    const extractedFull = extractHandoffProjectSnapshot(zipBytesWithMeta);
    expect(extractedFull).not.toBeNull();
    const reopened = importFlxJson(extractedFull!, freshFallbackVenue);

    expect(reopened.displayUnit).toBe('m');
    expect(reopened.venue.name).toBe('Verified Custom Arena');
    expect(reopened.venue.modelUrl).toBe('/custom/arena.glb');
    expect(reopened.venue.scaleVerified).toBe(true);
    expect(reopened.venue.scaleReference).toBe('proscenium 14.0 m');
    expect(reopened.groups[0].fitMode).toBe('fill');
    expect(reopened.groups[0].blendEnabled).toBe(false);
    expect(reopened.fixtures.length).toBe(1);
    expect(reopened.fixtures[0].specId).toBe('generic-led-par-rgbw');
    expect(reopened.fixtures[0].dmxAddress).toBe(10);
    expect(reopened.ledWalls?.length).toBe(1);
    expect(resolveStageDatum(reopened).label).toBe('Main Datum');

    // Truncated ZIP fails closed returning null (no crash)
    expect(extractHandoffProjectSnapshot(zipBytes.slice(0, 18))).toBeNull();

    // F-10 missing-media check after offline reopen when local IndexedDB lacks the asset
    const missing = findMissingMediaGroups(reopened, new Set());
    expect(missing.length).toBe(1);
    expect(missing[0].assetId).toBe('asset-reopen-test-1');

    // Also direct exportFlxJson round-trip preserves stageDatum
    const rawDirect = exportFlxJson(project);
    const reimportedDirect = importFlxJson(rawDirect, freshFallbackVenue);
    expect(reimportedDirect.stageDatum?.originM.x).toBeCloseTo(1.5, 5);
  });

  test('restricted internal assets are classified and excluded from distributable ZIP bundling', () => {
    const restricted = classifyAssetDistribution('/magic-splash/WAHANA_1.fbx');
    expect(restricted.classification).toBe('restricted-internal');
    expect(restricted.includeInDistributableZip).toBe(false);

    const open = classifyAssetDistribution('packages/core/test/fixtures/external/Fox.glb');
    expect(open.classification).toBe('permitted-open');
    expect(open.includeInDistributableZip).toBe(true);

    const userLocal = classifyAssetDistribution('media-library://asset-123');
    expect(userLocal.classification).toBe('user-local');
    expect(userLocal.includeInDistributableZip).toBe(true);
  });
});
