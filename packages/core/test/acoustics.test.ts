import { describe, expect, test } from 'bun:test';
import {
  AUDIO_CATALOG,
  auditAudioChain,
  computeEquipmentInventory,
  computePowerAndNetworkSummary,
  computeSpeakerPointSplDb,
  createProjectFromPreset,
  exportFlxJson,
  hydrateStageFixture,
  importFlxJson,
  mapSplDbToRgb,
  ProjectStore,
  sampleAcousticSplGrid,
  sumIncoherentSplDb,
  summarizeAudienceZoneAcoustics,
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
    // 85 ms video minus ~30 ms acoustic flight ≈ -55 ms skew (exceeds ITU-R BT.1359 +45 ms sound-advanced detectability)
    const overloaded = auditAudioChain(project, {
      amplifierSpecId: 'toa-za-2240',
      tapWattsPerSpeaker: 30,
      videoChainLatencyMs: 85,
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

  test('A6: computes order-independent per-channel amp headroom and exact parallel impedance', () => {
    const mkSpeaker = (id: string, specId: string, x: number, ampChannelId?: string) =>
      hydrateStageFixture({
        id,
        name: id,
        kind: 'audio-speaker',
        specId,
        position: { x, y: 3, z: 2 },
        target: { x, y: 1.5, z: 6 },
        ...(ampChannelId ? { ampChannelId } : {}),
      });

    const pForward = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    pForward.fixtures = [
      mkSpeaker('sp-toa', 'toa-zs-1030b', 2),
      mkSpeaker('sp-jbl-1', 'jbl-am5212-95', 5),
      mkSpeaker('sp-jbl-2', 'jbl-am5212-95', 8),
      mkSpeaker('sp-jbl-3', 'jbl-am5212-95', 11),
    ];

    const pReversed = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    pReversed.fixtures = [...pForward.fixtures].reverse();

    const auditFwd = auditAudioChain(pForward, { amplifierSpecId: 'crown-xls-2002' });
    const auditRev = auditAudioChain(pReversed, { amplifierSpecId: 'crown-xls-2002' });

    // Order-independent: both must report 4 ohm and flag amp-low-headroom on the 2x JBL channel (600W vs 650W < 720W)
    expect(auditFwd.parallelLoadOhms).toBe(4);
    expect(auditRev.parallelLoadOhms).toBe(4);
    expect(auditFwd.findings.some((f) => f.id === 'amp-low-headroom')).toBe(true);
    expect(auditRev.findings.some((f) => f.id === 'amp-low-headroom')).toBe(true);
    expect(auditFwd.channelLoads).toEqual(auditRev.channelLoads);

    // Explicit per-channel assignment verification:
    // ch-1: 2x JBL (8||8 = 4 ohm, 600W RMS vs 650W @ 4 ohm) -> low headroom
    // ch-2: 1x TOA (8 ohm, 30W) + 1x JBL (8 ohm, 300W) -> 4 ohm, 330W RMS vs 650W @ 4 ohm -> headroom ~1.97x (ok)
    const pExplicit = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    pExplicit.fixtures = [
      mkSpeaker('e-toa', 'toa-zs-1030b', 2, 'ch-2'),
      mkSpeaker('e-jbl-a', 'jbl-am5212-95', 5, 'ch-1'),
      mkSpeaker('e-jbl-b', 'jbl-am5212-95', 8, 'ch-1'),
      mkSpeaker('e-jbl-c', 'jbl-am5212-95', 11, 'ch-2'),
    ];
    const expAudit = auditAudioChain(pExplicit, { amplifierSpecId: 'crown-xls-2002' });
    const ch1 = expAudit.channelLoads?.find((c) => c.channelId === 'ch-1');
    const ch2 = expAudit.channelLoads?.find((c) => c.channelId === 'ch-2');
    expect(ch1?.parallelLoadOhms).toBe(4);
    expect(ch1?.totalRmsW).toBe(600);
    expect(ch2?.parallelLoadOhms).toBe(4);
    expect(ch2?.totalRmsW).toBe(330);
    expect(expAudit.findings.some((f) => f.id === 'amp-low-headroom')).toBe(true);
  });

  test('A7: enforces strict 70V/100V amp compatibility (error amp-no-70v) and per-fixture tapW sum', () => {
    const mkToa = (id: string, tapW: number, x: number) =>
      hydrateStageFixture({
        id,
        name: id,
        kind: 'audio-speaker',
        specId: 'toa-zs-1030b',
        position: { x, y: 3, z: 2 },
        target: { x, y: 1.5, z: 5 },
        tapW,
      });

    // 70V/100V speakers with per-fixture tapW on a Low-Z-only amp (Crown XLS 2002) MUST fail with error amp-no-70v
    const pLowZAmpMismatch = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    pLowZAmpMismatch.fixtures = [mkToa('t1', 30, 2), mkToa('t2', 15, 5)];
    const badAudit = auditAudioChain(pLowZAmpMismatch, { amplifierSpecId: 'crown-xls-2002' });
    expect(badAudit.valid).toBe(false);
    expect(badAudit.parallelLoadOhms).toBeNull();
    expect(badAudit.findings.some((f) => f.id === 'amp-no-70v' && f.severity === 'error')).toBe(true);

    // Mixed per-fixture tapW on 100V TOA ZA-2240 (30 + 15 + 10 = 55 W <= 192 W ceiling)
    const pMixedTaps = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    pMixedTaps.fixtures = [mkToa('m1', 30, 2), mkToa('m2', 15, 5), mkToa('m3', 10, 8)];
    const okAudit = auditAudioChain(pMixedTaps, { amplifierSpecId: 'toa-za-2240' });
    expect(okAudit.tapLoadWatts70v100v).toBe(55);
    expect(okAudit.valid).toBe(true);
    expect(okAudit.parallelLoadOhms).toBeNull();
  });

  test('B1: enforces 1m distance floor, operatingLevelDb, amp-limited drive power, and peak headroom', () => {
    const jbl = hydrateStageFixture({
      id: 'b1-jbl',
      name: 'JBL Passive',
      kind: 'audio-speaker',
      specId: 'jbl-am5212-95', // 96 dB 1W/1m, 300 W RMS
      position: { x: 5, y: 2.0, z: 2 },
      target: { x: 5, y: 2.0, z: 8 },
    });

    // 1.0 m minimum distance clamp (0.3 m must equal 1.0 m, never +6 dB near-field inflation)
    const spl03 = computeSpeakerPointSplDb(jbl, { x: 5, y: 2.0, z: 2.3 });
    const spl10 = computeSpeakerPointSplDb(jbl, { x: 5, y: 2.0, z: 3.0 });
    expect(Math.abs(spl03 - spl10)).toBeLessThan(0.05);

    // operatingLevelDb reduces SPL by exact dB offset
    const splMinus10 = computeSpeakerPointSplDb(jbl, { x: 5, y: 2.0, z: 6.0 }, undefined, {
      operatingLevelDb: -10,
    });
    const splFull = computeSpeakerPointSplDb(jbl, { x: 5, y: 2.0, z: 6.0 });
    expect(Math.abs((splFull - splMinus10) - 10)).toBeLessThan(0.05);

    // ampWattsAvailable = 100 W (< 300 W RMS) reduces SPL by 10*log10(300/100) ≈ 4.77 dB
    const spl100W = computeSpeakerPointSplDb(jbl, { x: 5, y: 2.0, z: 6.0 }, undefined, {
      ampWattsAvailable: 100,
    });
    expect(Math.abs((splFull - spl100W) - 10 * Math.log10(3))).toBeLessThan(0.1);

    // sampleAcousticSplGrid reports crestFactorDb, operatingLevelDb, and per-point headroomDb
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.fixtures = [jbl];
    const report = sampleAcousticSplGrid(project, {
      targetSplDb: 85,
      crestFactorDb: 14,
      operatingLevelDb: -6,
    });
    expect(report.crestFactorDb).toBe(14);
    expect(report.operatingLevelDb).toBe(-6);
    expect(report.minHeadroomDb).not.toBeNull();
    expect(report.avgHeadroomDb).not.toBeNull();
    expect(typeof report.points[0]?.headroomDb).toBe('number');
  });

  test('B2: filters grid by audienceZones polygon, computes seated/standing ear height & reports grid cell clamping', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue = {
      ...project.venue,
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 30, y: 5, z: 30 } },
    };
    project.fixtures = [
      hydrateStageFixture({
        id: 'b2-spk',
        name: 'B2 Main',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        position: { x: 15, y: 4, z: 2 },
        target: { x: 15, y: 1.5, z: 15 },
      }),
    ];
    project.audienceZones = [
      {
        id: 'zone-seats',
        name: 'Seated Audience',
        posture: 'seated',
        polygonXZ: [
          { x: 4, z: 8 },
          { x: 16, z: 8 },
          { x: 16, z: 22 },
          { x: 4, z: 22 },
        ],
      },
    ];

    // stepM=0.5 over 30x30m exceeds 32x32 max -> clampedByMaxGrid=true, cellSizeM ≈ 0.94m
    const report = sampleAcousticSplGrid(project, { stepM: 0.5 });
    expect(report.clampedByMaxGrid).toBe(true);
    expect(report.cellSizeM!.x).toBeGreaterThan(0.9);
    expect(report.points.length).toBeGreaterThan(0);
    for (const pt of report.points) {
      expect(pt.x).toBeGreaterThanOrEqual(4);
      expect(pt.x).toBeLessThanOrEqual(16);
      expect(pt.z).toBeGreaterThanOrEqual(8);
      expect(pt.z).toBeLessThanOrEqual(22);
      // seated posture = floor 0 + 1.2 m
      expect(pt.y).toBeCloseTo(1.2, 2);
    }

    // standing posture = floor 0 + 1.6 m
    const standingReport = sampleAcousticSplGrid(project, {
      stepM: 2.0,
      audienceZones: [{ ...project.audienceZones[0]!, posture: 'standing' }],
    });
    expect(standingReport.clampedByMaxGrid).toBe(false);
    expect(standingReport.points[0]!.y).toBeCloseTo(1.6, 2);
  });

  test('B3: computes audioArrivalMs, catalog videoArrivalMs, avSkewMs & ITU-R BT.1359 thresholds (never inventing 16 ms)', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.fixtures = [
      hydrateStageFixture({
        id: 'b3-spk',
        name: 'B3 Main',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        position: { x: 0, y: 1.5, z: 0 },
        target: { x: 0, y: 1.5, z: 10 },
      }),
    ];
    const refPt = { x: 0, y: 1.5, z: 6.86 }; // 6.86 m / 343 m/s = 20.0 ms acoustic flight

    // Case 1: Audio arrives 53 ms before video -> exceeds +45 ms sound-advanced ITU-R BT.1359 detectability
    const earlyAudio = auditAudioChain(project, {
      referenceListenerPoint: refPt,
      dspLatencyMs: 5,
      ampLatencyMs: 2,
      videoChainLatencyMs: 80,
    });
    expect(earlyAudio.audioArrivalMs).toBeCloseTo(27, 1);
    expect(earlyAudio.videoArrivalMs).toBe(80);
    expect(earlyAudio.avSkewMs).toBeCloseTo(-53, 1);
    expect(earlyAudio.avSyncStatus).toBe('out-of-tolerance');
    const warnEarly = earlyAudio.findings.find((f) => f.id === 'av-lipsync-budget');
    expect(warnEarly?.severity).toBe('warning');
    expect(warnEarly?.message).toContain('ITU-R BT.1359');

    // Case 2: Audio delayed +140 ms behind video -> exceeds -125 ms sound-delayed detectability
    const lateAudio = auditAudioChain(project, {
      referenceListenerPoint: refPt,
      dspLatencyMs: 140,
      ampLatencyMs: 0,
      videoChainLatencyMs: 20,
    });
    expect(lateAudio.audioArrivalMs).toBeCloseTo(160, 1);
    expect(lateAudio.avSkewMs).toBeCloseTo(140, 1);
    expect(lateAudio.findings.some((f) => f.id === 'av-lipsync-budget')).toBe(true);

    // Case 3: No explicit or catalog video latency -> returns null / 'unknown' (never fabricates 16 ms)
    const unknownVid = auditAudioChain(project, { referenceListenerPoint: refPt });
    expect(unknownVid.videoArrivalMs).toBeNull();
    expect(unknownVid.avSkewMs).toBeNull();
    expect(unknownVid.avSyncStatus).toBe('unknown');
  });

  test('B4: aligns speaker acoustic delays independently per audience zone via servesZoneId', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.audienceZones = [
      {
        id: 'zone-main',
        name: 'Main Floor',
        polygonXZ: [
          { x: 0, z: 6 },
          { x: 10, z: 6 },
          { x: 10, z: 14 },
          { x: 0, z: 14 },
        ],
      },
      {
        id: 'zone-balcony',
        name: 'Balcony Fill',
        polygonXZ: [
          { x: 0, z: 18 },
          { x: 10, z: 18 },
          { x: 10, z: 26 },
          { x: 0, z: 26 },
        ],
      },
    ];

    project.fixtures = [
      hydrateStageFixture({
        id: 'main-far',
        name: 'Main Far',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        servesZoneId: 'zone-main',
        position: { x: 5, y: 3, z: 0 }, // 10 m to centroid (5,10)
        target: { x: 5, y: 1.5, z: 10 },
      }),
      hydrateStageFixture({
        id: 'main-near',
        name: 'Main Near',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        servesZoneId: 'zone-main',
        position: { x: 5, y: 3, z: 6.57 }, // 3.43 m closer to zone-main centroid
        target: { x: 5, y: 1.5, z: 10 },
      }),
      hydrateStageFixture({
        id: 'balc-far',
        name: 'Balcony Far',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        servesZoneId: 'zone-balcony',
        position: { x: 5, y: 4, z: 10 }, // ~12 m to centroid (5,22)
        target: { x: 5, y: 1.5, z: 22 },
      }),
      hydrateStageFixture({
        id: 'balc-near',
        name: 'Balcony Near',
        kind: 'audio-speaker',
        specId: 'jbl-eon712',
        servesZoneId: 'zone-balcony',
        position: { x: 5, y: 4, z: 18 }, // closer to zone-balcony centroid
        target: { x: 5, y: 1.5, z: 22 },
      }),
    ];

    const report = auditAudioChain(project);
    const mainFar = report.delays.find((d) => d.fixtureId === 'main-far');
    const mainNear = report.delays.find((d) => d.fixtureId === 'main-near');
    const balcFar = report.delays.find((d) => d.fixtureId === 'balc-far');
    const balcNear = report.delays.find((d) => d.fixtureId === 'balc-near');

    expect(mainFar?.zoneId).toBe('zone-main');
    expect(mainNear?.zoneId).toBe('zone-main');
    expect(balcFar?.zoneId).toBe('zone-balcony');
    expect(balcNear?.zoneId).toBe('zone-balcony');

    // Both zones independently set their farthest serving speaker to 0 ms
    expect(mainFar?.acousticDelayMs).toBe(0);
    expect(mainNear?.acousticDelayMs).toBeGreaterThan(10);
    expect(balcFar?.acousticDelayMs).toBe(0);
    expect(balcNear?.acousticDelayMs).toBeGreaterThan(15);
  });

  test('B5: separates passive audio power rating from AC mains draw to avoid double-counting on MCB', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.fixtures = [
      hydrateStageFixture({
        id: 'p1',
        name: 'Passive JBL 1',
        kind: 'audio-speaker',
        specId: 'jbl-am5212-95', // 300 W passive AES, 0 W mains
        position: { x: 2, y: 3, z: 2 },
        target: { x: 2, y: 1.5, z: 8 },
      }),
      hydrateStageFixture({
        id: 'p2',
        name: 'Passive JBL 2',
        kind: 'audio-speaker',
        specId: 'jbl-am5212-95',
        position: { x: 6, y: 3, z: 2 },
        target: { x: 6, y: 1.5, z: 8 },
      }),
    ];

    // Passive speaker rated audio power must NOT add to AC mains draw (only amplifier 450 W counts on mains)
    const audit = auditAudioChain(project, { amplifierSpecId: 'crown-xls-2002' });
    expect(audit.totalAudioPowerWatts).toBe(450);

    const powerNet = computePowerAndNetworkSummary(project.projectors, project.fixtures, project.ledWalls ?? []);
    expect(powerNet.installedLoadW).toBe(0);
    expect(AUDIO_CATALOG['jbl-am5212-95']!.mainsDrawW?.max).toBe(0);
  });

  test('D4: mapSplDbToRgb maps low/target/hot SPL levels deterministically and handles NaN cleanly', () => {
    const [rLow, gLow, bLow] = mapSplDbToRgb(60, 85);
    const [rMid, gMid, bMid] = mapSplDbToRgb(85, 85);
    const [rHigh, gHigh, bHigh] = mapSplDbToRgb(105, 85);
    // Low SPL shifts cool/blue, target shifts green/emerald, hot shifts warm/red-amber
    expect(bLow).toBeGreaterThan(rLow);
    expect(gMid).toBeGreaterThan(rMid);
    expect(rHigh).toBeGreaterThan(bHigh);
    // NaN/non-finite fallback stays bounded [0,1]
    const [rn, gn, bn] = mapSplDbToRgb(Number.NaN, 85);
    for (const c of [rn, gn, bn, rLow, gLow, bLow, rMid, gMid, bMid, rHigh, gHigh, bHigh]) {
      expect(Number.isFinite(c)).toBe(true);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  });

  test('D5: summarizes per-audience-zone SPL/uniformity/headroom & named test points with store + round-trip', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 24, y: 6, z: 24 } } };
    const store = new ProjectStore({
      ...base,
      fixtures: [
        hydrateStageFixture({
          id: 'd5-spk',
          name: 'D5 Main PA',
          kind: 'audio-speaker',
          specId: 'jbl-eon712',
          position: { x: 12, y: 4, z: 2 },
          target: { x: 12, y: 1.5, z: 12 },
        }),
      ],
    });

    // Edge case: empty zones & 0 test points
    const emptySummary = summarizeAudienceZoneAcoustics(store.getState());
    expect(emptySummary.zones).toEqual([]);
    expect(emptySummary.testPoints).toEqual([]);

    store.dispatch({
      type: 'UPSERT_AUDIENCE_ZONES',
      zones: [
        {
          id: 'z-front',
          name: 'Front Floor',
          posture: 'standing',
          polygonXZ: [
            { x: 6, z: 6 },
            { x: 18, z: 6 },
            { x: 18, z: 12 },
            { x: 6, z: 12 },
          ],
        },
        {
          id: 'z-rear',
          name: 'Rear Seated',
          posture: 'seated',
          polygonXZ: [
            { x: 6, z: 15 },
            { x: 18, z: 15 },
            { x: 18, z: 22 },
            { x: 6, z: 22 },
          ],
        },
      ],
    });
    store.dispatch({
      type: 'UPSERT_TEST_POINTS',
      testPoints: [
        { id: 'tp-foh', name: 'FOH Mix Desk', position: { x: 12, y: 1.5, z: 16 }, zoneId: 'z-rear' },
        { id: 'tp-front', name: 'Front Row Center', position: { x: 12, y: 1.6, z: 7 }, zoneId: 'z-front' },
      ],
    });

    const summary = summarizeAudienceZoneAcoustics(store.getState(), { targetSplDb: 85 });
    expect(summary.zones.length).toBe(2);
    const front = summary.zones.find((z) => z.zoneId === 'z-front')!;
    const rear = summary.zones.find((z) => z.zoneId === 'z-rear')!;
    expect(front.pointCount).toBeGreaterThan(0);
    expect(rear.pointCount).toBeGreaterThan(0);
    expect(front.avgSplDb!).toBeGreaterThan(rear.avgSplDb!);
    expect(typeof front.uniformityDb).toBe('number');
    expect(typeof front.minHeadroomDb).toBe('number');

    expect(summary.testPoints.length).toBe(2);
    const tpFront = summary.testPoints.find((t) => t.id === 'tp-front')!;
    const tpFoh = summary.testPoints.find((t) => t.id === 'tp-foh')!;
    expect(tpFront.splDb!).toBeGreaterThan(tpFoh.splDb!);

    // .flx.json round-trip & undo/redo
    const flx = exportFlxJson(store.getState());
    const reopened = importFlxJson(flx, store.getState().venue);
    expect(reopened.audienceZones?.length).toBe(2);
    expect(reopened.audienceTestPoints?.length).toBe(2);

    store.undo();
    expect(store.getState().audienceTestPoints ?? []).toEqual([]);
    store.redo();
    expect(store.getState().audienceTestPoints?.length).toBe(2);

    // Edge case: 0 powered speakers returns null SPL/headroom safely
    const noSpkProject = { ...store.getState(), fixtures: [] };
    const quiet = summarizeAudienceZoneAcoustics(noSpkProject);
    expect(quiet.zones[0]?.minSplDb).toBeNull();
    expect(quiet.testPoints[0]?.splDb).toBeNull();
  });
});
