import { describe, expect, test } from 'bun:test';
import {
  AUDIO_CATALOG,
  auditAudioChain,
  computeEquipmentInventory,
  computeSpeakerPointSplDb,
  createProjectFromPreset,
  hydrateStageFixture,
  sampleAcousticSplGrid,
  sumIncoherentSplDb,
  summarizePriceQuotes,
} from '../src';

describe('Phase 6 — Audio catalog, direct-field SPL grid, 70V/100V & C9 sensitivity tests', () => {
  test('AUDIO_CATALOG resolves active/passive speakers, subwoofers, amps & mixers with verified IDR quotes', () => {
    expect(Object.keys(AUDIO_CATALOG).length).toBeGreaterThanOrEqual(16);
    for (const key of ['jbl-eon712', 'yamaha-dzr12'] as const) {
      const spec = AUDIO_CATALOG[key]!;
      expect(spec.prices.length).toBeGreaterThan(0);
      expect(spec.prices[0]!.currency).toBe('IDR');
      expect(spec.prices[0]!.amount).toBeGreaterThan(0);
      expect(spec.prices[0]!.sourceUrl).toMatch(/^https:\/\//);
    }
    expect(AUDIO_CATALOG['crown-cdi-2000']?.ampWatts70V100V?.value).toBe(1600);
  });

  test('C9 sensitivity: changing speaker spec (EON712 vs DZR12), distance & off-axis angle changes SPL measurably', () => {
    const basePos = { x: 0, y: 3, z: 0 };
    const aim = { x: 0, y: 1.5, z: 6 };
    const eon = hydrateStageFixture({
      id: 'spk-1',
      name: 'EON712',
      kind: 'audio-speaker',
      specId: 'jbl-eon712',
      position: basePos,
      target: aim,
    });
    const dzr = hydrateStageFixture({
      id: 'spk-2',
      name: 'DZR12',
      kind: 'audio-speaker',
      specId: 'yamaha-dzr12',
      position: basePos,
      target: aim,
    });

    const listenerNear = { x: 0, y: 1.5, z: 4 };
    const listenerFar = { x: 0, y: 1.5, z: 8 };
    const listenerOffAxis = { x: 5, y: 1.5, z: 2 };

    const splEonNear = computeSpeakerPointSplDb(eon, listenerNear);
    const splDzrNear = computeSpeakerPointSplDb(dzr, listenerNear);
    expect(splDzrNear).toBeGreaterThan(splEonNear + 8); // DZR12 133dB cont vs EON712 121dB cont

    const splEonFar = computeSpeakerPointSplDb(eon, listenerFar);
    expect(splEonNear - splEonFar).toBeGreaterThan(4); // inverse square falloff

    const splOffAxis = computeSpeakerPointSplDb(eon, listenerOffAxis);
    expect(splEonNear - splOffAxis).toBeGreaterThan(5); // off-axis directivity rolloff

    const sumTwoEqual = sumIncoherentSplDb([95, 95]);
    expect(Math.round((sumTwoEqual - 95) * 10) / 10).toBe(3.0);
  });

  test('sampleAcousticSplGrid & BOM integrate AUDIO_CATALOG power and IDR pricing', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue.bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 16, y: 5, z: 12 } };
    project.fixtures = [
      hydrateStageFixture({
        id: 'pa-l',
        name: 'FOH Left',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        position: { x: 3, y: 3, z: 1 },
        target: { x: 4, y: 1.5, z: 9 },
      }),
      hydrateStageFixture({
        id: 'pa-r',
        name: 'FOH Right',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        position: { x: 13, y: 3, z: 1 },
        target: { x: 12, y: 1.5, z: 9 },
      }),
    ];

    const grid = sampleAcousticSplGrid(project);
    expect(grid.activeSpeakerCount).toBe(2);
    expect(grid.avgSplDb).toBeGreaterThan(95);
    expect(grid.targetCoveragePct).toBeGreaterThan(80);
    expect(grid.limitations.length).toBeGreaterThan(0);

    const inv = computeEquipmentInventory(project.fixtures, project.projectors);
    const expectedUnit = summarizePriceQuotes(AUDIO_CATALOG['jbl-eon712']!.prices).idrMedian!;
    const audioLine = inv.lines.find((l) => l.kind === 'jbl-eon712');
    expect(audioLine?.unitPriceIdr).toBe(expectedUnit);
    expect(audioLine?.totalPriceIdr).toBe(expectedUnit * 2);
    expect(inv.estimatedBudgetIdr).toBe(expectedUnit * 2);
  });

  test('auditAudioChain checks 70V/100V tap ceiling (TOA ZA-2240), low-Z impedance & A/V lip-sync latency', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.fixtures = Array.from({ length: 10 }, (_, i) =>
      hydrateStageFixture({
        id: `toa-${i + 1}`,
        name: `Zone Spk ${i + 1}`,
        kind: 'audio-speaker',
        specId: 'toa-zs-1030b',
        position: { x: 1 + i * 2, y: 3, z: 2 },
        target: { x: 1 + i * 2, y: 1.5, z: 4 },
      }),
    );

    // 10 × 30 W = 300 W > 80% of 240 W (192 W) -> error!
    const overloaded = auditAudioChain(project, {
      amplifierSpecId: 'toa-za-2240',
      tapWattsPerSpeaker: 30,
      videoChainLatencyMs: 70,
    });
    expect(overloaded.valid).toBe(false);
    expect(overloaded.findings.some((f) => f.category === '70v-100v-tap' && f.severity === 'error')).toBe(true);
    expect(overloaded.findings.some((f) => f.category === 'av-sync' && f.severity === 'warning')).toBe(true);

    // 10 × 15 W = 150 W <= 192 W -> passes!
    const ok = auditAudioChain(project, {
      amplifierSpecId: 'toa-za-2240',
      tapWattsPerSpeaker: 15,
      videoChainLatencyMs: 20,
    });
    expect(ok.valid).toBe(true);
    expect(ok.tapLoadWatts70v100v).toBe(150);
  });
});
