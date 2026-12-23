import { describe, expect, test } from 'bun:test';
import {
  auditSignalChain,
  computeKeystonePixelRetention,
  computeSensorPointDensity,
  computeSpeakerPointSplDb,
  createProjectFromPreset,
  hydrateProjectorHead,
  hydrateStageFixture,
  measureHead,
  searchCatalog,
  SENSOR_CATALOG,
  sumIncoherentSplDb,
  synthesizeAvRigForProject,
  type InfrastructureMethod,
} from '../src';

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('E4: Property-Based Invariants & Spec-Sensitivity Verification', () => {
  test('property: sumIncoherentSplDb is monotonic, permutation-invariant, and safe on empty/NaN inputs', () => {
    const rng = createPrng(42);
    expect(sumIncoherentSplDb([])).toBe(0);
    expect(sumIncoherentSplDb([Number.NaN, 85])).toBeCloseTo(85, 6);

    for (let trial = 0; trial < 40; trial++) {
      const len = 1 + Math.floor(rng() * 6);
      const base = Array.from({ length: len }, () => 50 + rng() * 65);
      const extra = 35 + rng() * 75;
      const sumBefore = sumIncoherentSplDb(base);
      const sumAfter = sumIncoherentSplDb([...base, extra]);
      expect(sumAfter).toBeGreaterThanOrEqual(sumBefore - 1e-9);

      const reversed = [...base].reverse();
      expect(Math.abs(sumBefore - sumIncoherentSplDb(reversed))).toBeLessThan(1e-9);
    }
  });

  test('property: searchCatalog is idempotent and preserves self-excluding brand/tech facets', () => {
    const queries = ['', 'epson', 'epson short throw', 'laser', 'femto'];
    for (const q of queries) {
      const a = searchCatalog(q, { categories: ['projector'] }, 'brand');
      const b = searchCatalog(q, { categories: ['projector'] }, 'brand');
      expect(a.items.map((x) => x.id)).toEqual(b.items.map((x) => x.id));
      expect(a.facets).toEqual(b.facets);
    }

    const tech3lcd = searchCatalog('', { categories: ['projector'], technologies: ['3LCD'] });
    expect(tech3lcd.facets.technologies.some((f) => f.name.toLowerCase().includes('dlp'))).toBe(true);

    const onlyEpson = searchCatalog('', { categories: ['projector'], brands: ['Epson'] });
    expect(onlyEpson.facets.brands.some((f) => f.name === 'ViewSonic')).toBe(true);
  });

  test('property: synthesized AV signal chain graphs across all 6 topologies have zero dangling links & honor capacity when valid', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 25, y: 5, z: 14 } } };
    base.projectors = Array.from({ length: 6 }, (_, i) =>
      hydrateProjectorHead({
        id: `prop-pj-${i + 1}`,
        name: `PJ ${i + 1}`,
        groupId: 'wall-1',
        specId: 'epson-eb-l210sf',
        position: { x: 2 + i * 2, y: 3.2, z: 2.0 },
      }),
    );

    const methods: InfrastructureMethod[] = [
      'direct-hdmi',
      'mediaserver-gpu',
      'multi-pc-cluster',
      'avoip-sdvoe',
      'distributed-player',
      'lan-streaming',
    ];

    for (const m of methods) {
      const rig = synthesizeAvRigForProject(base, m, { powerControl: 'pjlink' });
      const nodeIds = new Set(rig.nodes.map((n) => n.id));
      for (const link of rig.links) {
        expect(nodeIds.has(link.fromNodeId)).toBe(true);
        expect(nodeIds.has(link.toNodeId)).toBe(true);
        expect(Number.isFinite(link.lengthM)).toBe(true);
        expect(link.lengthM).toBeGreaterThan(0);
      }
      const audit = auditSignalChain(base, rig);
      if (audit.valid) {
        expect(audit.errorCount).toBe(0);
        expect(audit.findings.some((f) => f.severity === 'error')).toBe(false);
      }
    }
  });

  test('property: Sutherland-Hodgman keystone clipping stays bounded [0,100] and monotonic under zoom shrink', () => {
    const rng = createPrng(99);
    for (let i = 0; i < 30; i++) {
      const dzHigh = 0.8 + rng() * 0.2;
      const dzLow = 0.5 + rng() * 0.29;
      const shiftH = (rng() - 0.5) * 40;
      const high = computeKeystonePixelRetention({
        resX: 1920,
        resY: 1200,
        digitalZoom: dzHigh,
        digitalShiftHPct: shiftH,
      });
      const low = computeKeystonePixelRetention({
        resX: 1920,
        resY: 1200,
        digitalZoom: dzLow,
        digitalShiftHPct: shiftH,
      });
      expect(high.retentionPct).toBeGreaterThanOrEqual(0);
      expect(high.retentionPct).toBeLessThanOrEqual(100);
      expect(low.retentionPct).toBeGreaterThanOrEqual(0);
      expect(low.retentionPct).toBeLessThanOrEqual(high.retentionPct + 0.2);
    }
  });

  test('spec-sensitivity: changing lumens, throwRatio, displayTech, powerWattsMax, speaker spec, and sensor FOV alters outputs', () => {
    const proj = createProjectFromPreset('blank-studio', { startWithoutGroups: true });

    // 1. Lumens sensitivity
    const lowLm = hydrateProjectorHead({ id: 's1', name: 'Low', groupId: '', specId: 'epson-eb-l210sf', lumens: 4000, position: { x: 4, y: 3, z: 3 } });
    const highLm = hydrateProjectorHead({ id: 's2', name: 'High', groupId: '', specId: 'epson-eb-l210sf', lumens: 8000, position: { x: 4, y: 3, z: 3 } });
    expect(measureHead(highLm, proj.venue, 50).centerLux).toBeGreaterThan(measureHead(lowLm, proj.venue, 50).centerLux);

    // 2. Throw ratio sensitivity
    const wideThrow = hydrateProjectorHead({ id: 's3', name: 'Wide', groupId: '', specId: 'epson-eb-l210sf', throwRatio: 0.45, position: { x: 4, y: 3, z: 3 } });
    const longThrow = hydrateProjectorHead({ id: 's4', name: 'Long', groupId: '', specId: 'epson-eb-l210sf', throwRatio: 1.5, position: { x: 4, y: 3, z: 3 } });
    expect(measureHead(wideThrow, proj.venue, 50).beamWidthM).toBeGreaterThan(measureHead(longThrow, proj.venue, 50).beamWidthM);

    // 3. DisplayTech sensitivity in blend groups
    const mixedBlend = {
      ...proj,
      groups: [{ id: 'g', name: 'G', orientation: 'wall-front' as const, color: '#fff', blendEnabled: true, blendCurve: 's-curve' as const, mediaMode: 'calibration-1to1' as const, fitMode: 'stretch' as const }],
      projectors: [
        hydrateProjectorHead({ id: 'm1', name: '3LCD', groupId: 'g', specId: 'epson-eb-l630su', position: { x: 2, y: 3, z: 2 } }),
        hydrateProjectorHead({ id: 'm2', name: 'DLP', groupId: 'g', specId: 'benq-lh820st', position: { x: 4, y: 3, z: 2 } }),
      ],
    };
    const sameBlend = {
      ...mixedBlend,
      projectors: [
        mixedBlend.projectors[0]!,
        hydrateProjectorHead({ id: 'm3', name: '3LCD-2', groupId: 'g', specId: 'epson-eb-l630u', position: { x: 4, y: 3, z: 2 } }),
      ],
    };
    expect(auditSignalChain(mixedBlend).findings.some((f) => f.category === 'blend-consistency')).toBe(true);
    expect(auditSignalChain(sameBlend).findings.some((f) => f.id.startsWith('blend-tech-mix'))).toBe(false);

    // 4. Power draw sensitivity
    const lowPowerRig = auditSignalChain({ ...proj, projectors: [hydrateProjectorHead({ id: 'p1', name: 'LowW', groupId: '', specId: 'optoma-zh450st', position: { x: 2, y: 3, z: 2 } })] });
    const highPowerRig = auditSignalChain({ ...proj, projectors: [hydrateProjectorHead({ id: 'p2', name: 'HighW', groupId: '', specId: 'panasonic-pt-rq25k-et-d3lew60', position: { x: 2, y: 3, z: 2 } })] });
    expect(highPowerRig.summary.totalPowerWatts).toBeGreaterThan(lowPowerRig.summary.totalPowerWatts);

    // 5. Speaker SPL sensitivity
    const eon = hydrateStageFixture({ id: 'sp1', name: 'EON', kind: 'audio-speaker', specId: 'jbl-eon712', position: { x: 3, y: 3, z: 1 }, target: { x: 3, y: 1.5, z: 6 } });
    const dzr = hydrateStageFixture({ id: 'sp2', name: 'DZR', kind: 'audio-speaker', specId: 'yamaha-dzr12', position: { x: 3, y: 3, z: 1 }, target: { x: 3, y: 1.5, z: 6 } });
    expect(computeSpeakerPointSplDb(dzr, { x: 3, y: 1.5, z: 6 })).toBeGreaterThan(
      computeSpeakerPointSplDb(eon, { x: 3, y: 1.5, z: 6 }),
    );

    // 6. Sensor FOV / resolution sensitivity
    const d435 = computeSensorPointDensity(SENSOR_CATALOG['intel-realsense-d435'], 2.5);
    const bolt = computeSensorPointDensity(SENSOR_CATALOG['orbbec-femto-bolt'], 2.5);
    expect(d435.pointSpacingMm).not.toBe(bolt.pointSpacingMm);
  });
});
