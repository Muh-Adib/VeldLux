/**
 * A04 slice 7 — A4 rider + A3 scaled plan document tests (synthetic data only).
 * Verifies: rider content/traceability/Unknown/N-A vocabulary, deterministic
 * output, scale-not-verified reporting, SVG structure, print scale, scale bar,
 * title block, determinism, and XML escaping.
 */
import { describe, expect, test } from 'bun:test';
import {
  riderToText,
  planToSvg,
  computeEquipmentInventory,
  computeBomQc,
  hydrateStageFixture,
} from '../src';
import type { ProjectorHead, StageFixture, VeldLuxProject } from '../src';

const syntheticFixture = (over: Partial<StageFixture> & Pick<StageFixture, 'id' | 'kind'>): StageFixture =>
  hydrateStageFixture({
    position: { x: 0, y: 4, z: 0 },
    target: { x: 0, y: 0, z: 5 },
    name: `synthetic-${over.id}`,
    ...over,
  });

const syntheticHead = (over: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'specId'>): ProjectorHead => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  beamPreview: false,
  position: { x: 0, y: 3, z: 0 },
  mountMode: 'wall',
  pitchDeg: 0,
  yawDeg: 0,
  rollDeg: 0,
  throwRatio: 1,
  vShiftPct: 0,
  hShiftPct: 0,
  lumens: 6000,
  resX: 1920,
  resY: 1200,
  masks: [],
  ...over,
});

const META = {
  projectName: 'synthetic-demo',
  snapshotDate: '2026-12-05',
  revision: 'r1',
};

const blankProject = (): VeldLuxProject => {
  const p: VeldLuxProject = {
    version: '2.0',
    id: 'synthetic-project',
    name: 'synthetic-demo',
    displayUnit: 'm',
    ambientLux: 100,
    layoutBrightness: 1,
    cameraMode: 'free-3d',
    workspaceMode: 'design',
    activeStep: 'outputs',
    venue: {
      id: 'venue-1',
      name: 'Synthetic Hall',
      fileName: 'synthetic-hall.flx',
      sourceUnit: 'm',
      scaleFactor: 1,
      reflectance: 0.6,
      bounds: { min: { x: -10, y: 0, z: -8 }, max: { x: 10, y: 6, z: 8 } },
      layers: [],
      trusses: [],
      soffits: [],
    },
    groups: [],
    projectors: [],
    fixtures: [],
  };
  return p;
};

describe('A04 rider document (slice 7a)', () => {
  test('rider contains venue, equipment, QC, assumptions and disclaimer', () => {
    const project = blankProject();
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'led-par', dmxUniverse: 1 })],
      [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })],
    );
    const qc = computeBomQc(project.projectors, project.venue, project.ambientLux);
    const t = riderToText(project, inv, qc, META);
    expect(t).toContain('# VeldLux A4 rider');
    expect(t).toContain('Synthetic Hall');
    expect(t).toContain('size (X x Y x Z): 20.00 m x 6.00 m x 16.00 m');
    expect(t).toContain('scale verified: Unknown');
    expect(t).toContain('LED PAR x1');
    expect(t).toContain('totals: projectors 1, fixtures 1');
    expect(t).toContain(inv.disclaimer);
    expect(t).toContain('estimated, not measured field results');
    expect(t).toContain('revision: r1');
    expect(t).toContain('Assumptions');
  });

  test('verified scale is reported with its reference; missing fields stay Unknown', () => {
    const project = blankProject();
    project.venue.scaleVerified = true;
    project.venue.scaleReference = 'door width 2.1 m';
    const inv = computeEquipmentInventory([], []);
    const t = riderToText(project, inv, null, META);
    expect(t).toContain('YES (operator confirmed 1:1 meter scale)');
    expect(t).toContain('door width 2.1 m');
    expect(t).toContain('QC report: N/A');
    expect(t).toContain('screen gain: Unknown');
  });

  test('rider is deterministic for identical inputs', () => {
    const project = blankProject();
    const inv = computeEquipmentInventory(
      [syntheticFixture({ id: 'f1', kind: 'fog-machine' })],
      [],
    );
    const a = riderToText(project, inv, null, META);
    const b = riderToText(project, inv, null, META);
    expect(a).toBe(b);
  });
});

describe('A04 A3 scaled plan SVG (slice 7b)', () => {
  test('svg is well-formed A3 landscape with scale bar, rig markers and title block', () => {
    const project = blankProject();
    project.projectors = [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })];
    project.projectors[0].position = { x: -5, y: 3, z: 0 };
    project.fixtures = [syntheticFixture({ id: 'f1', kind: 'led-par' })];
    project.fixtures[0].position = { x: 4, y: 4, z: 2 };
    project.venue.floorZones = [
      { minX: -8, maxX: 8, minZ: -6, maxZ: 6, sector: 'main-floor' },
    ];
    const svg = planToSvg(project, META);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width="420mm"');
    expect(svg).toContain('height="297mm"');
    expect(svg).toContain('2 m');
    expect(svg).toContain('Synthetic Hall');
    expect(svg).toContain('synthetic-p1');
    expect(svg).toContain('synthetic-f1');
    expect(svg).toContain('main-floor');
    expect(svg).toContain('A3 SCALED PLAN');
    expect(svg).toContain('print scale 1:100');
    expect(svg).toContain('scale verified: NOT VERIFIED');
    expect(svg).toContain('Planning estimate, not a measured field result');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  test('svg is deterministic and escapes special characters in labels', () => {
    const project = blankProject();
    project.projectors = [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })];
    project.projectors[0].name = 'HEAD <A>&"B"';
    const a = planToSvg(project, META);
    const b = planToSvg(project, META);
    expect(a).toBe(b);
    expect(a).toContain('HEAD &lt;A&gt;&amp;&quot;B&quot;');
    expect(a).not.toContain('HEAD <A>');
  });

  test('venue smaller than the exact print scale never up-scales past 1:N target', () => {
    const project = blankProject();
    project.venue.bounds = { min: { x: -2, y: 0, z: -2 }, max: { x: 2, y: 4, z: 2 } };
    const svg = planToSvg(project, META, { printScale: 100 });
    // 4 m venue at 1:100 fits easily (40 mm wide), so target scale holds.
    expect(svg).toContain('print scale 1:100 (target 1:100)');
  });
});
