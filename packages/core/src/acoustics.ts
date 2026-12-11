import { AUDIO_CATALOG } from './catalogs/audio';
import type { AudioEquipmentSpec, StageFixture, Vec3, VeldLuxProject } from './types';

export interface AcousticGridPoint {
  x: number;
  y: number;
  z: number;
  splDb: number;
}

export interface AcousticSimulationReport {
  speakerCount: number;
  activeSpeakerCount: number;
  earHeightM: number;
  targetSplDb: number;
  points: AcousticGridPoint[];
  minSplDb: number | null;
  avgSplDb: number | null;
  maxSplDb: number | null;
  uniformityDb: number | null;
  targetCoveragePct: number;
  hotSpotCount: number;
  deadZoneCount: number;
  provenance: 'estimated:simulation';
  limitations: string[];
}

export interface AudioAlignmentDelay {
  fixtureId: string;
  label: string;
  distanceToRefM: number;
  acousticDelayMs: number;
}

export interface AudioAuditFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category: 'amp-headroom' | 'impedance' | '70v-100v-tap' | 'time-alignment' | 'av-sync' | 'spec';
  message: string;
  affectedIds?: string[];
}

export interface AudioChainAuditReport {
  speakerCount: number;
  valid: boolean;
  errorCount: number;
  warningCount: number;
  totalAudioPowerWatts: number;
  parallelLoadOhms: number | null;
  tapLoadWatts70v100v: number;
  delays: AudioAlignmentDelay[];
  findings: AudioAuditFinding[];
  limitations: string[];
}

export interface AudioChainAuditOptions {
  amplifierSpecId?: string;
  speakersPerAmpChannel?: number;
  tapWattsPerSpeaker?: number;
  videoChainLatencyMs?: number;
  referenceListenerPoint?: Vec3;
}

export function resolveAudioSpecForFixture(fixture: StageFixture): AudioEquipmentSpec | undefined {
  return fixture.specId ? AUDIO_CATALOG[fixture.specId] : undefined;
}

function getContinuous1mSplDb(fixture: StageFixture, spec?: AudioEquipmentSpec): number {
  if (spec) {
    if (!spec.activePowered && spec.sensitivityDb1W1M?.value != null && spec.powerRatingRmsW?.value != null) {
      const calc = spec.sensitivityDb1W1M.value + 10 * Math.log10(Math.max(1, spec.powerRatingRmsW.value));
      const cap = spec.maxSplContinuousDb?.value ?? Infinity;
      return Math.min(calc, cap);
    }
    if (spec.maxSplContinuousDb?.value != null) return spec.maxSplContinuousDb.value;
    if (spec.maxSplPeakDb?.value != null) return spec.maxSplPeakDb.value - 6;
  }
  return fixture.splDbAt1m ?? 116;
}

function normalizeVec(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) return { x: 0, y: 0, z: 1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Direct-field inverse-square SPL with H×V off-axis rolloff (-6 dB at nominal half coverage angle).
 */
export function computeSpeakerPointSplDb(
  fixture: StageFixture,
  listener: Vec3,
  spec: AudioEquipmentSpec | undefined = resolveAudioSpecForFixture(fixture),
): number {
  const onAxis1m = getContinuous1mSplDb(fixture, spec);
  const toListener = {
    x: listener.x - fixture.position.x,
    y: listener.y - fixture.position.y,
    z: listener.z - fixture.position.z,
  };
  const dist = Math.max(0.5, Math.hypot(toListener.x, toListener.y, toListener.z));
  const distLoss = 20 * Math.log10(dist);

  const covH = spec?.coverageHDeg?.value ?? fixture.coverageAngleDeg ?? 90;
  const covV = spec?.coverageVDeg?.value ?? fixture.coverageAngleDeg ?? 60;

  let offAxisLoss = 0;
  if (covH < 300 || covV < 300) {
    const fwd = normalizeVec({
      x: fixture.target.x - fixture.position.x,
      y: fixture.target.y - fixture.position.y,
      z: fixture.target.z - fixture.position.z,
    });
    const dir = normalizeVec(toListener);
    const worldUp: Vec3 = Math.abs(fwd.y) > 0.96 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
    const right = normalizeVec(cross(worldUp, fwd));
    const up = normalizeVec(cross(fwd, right));

    const fComp = dot(dir, fwd);
    const rComp = dot(dir, right);
    const uComp = dot(dir, up);

    const hAngleDeg = Math.abs((Math.atan2(rComp, Math.max(1e-4, fComp)) * 180) / Math.PI);
    const vAngleDeg = Math.abs((Math.atan2(uComp, Math.max(1e-4, fComp)) * 180) / Math.PI);

    const hRatio = hAngleDeg / Math.max(5, covH * 0.5);
    const vRatio = vAngleDeg / Math.max(5, covV * 0.5);
    const combinedRatio = Math.hypot(hRatio, vRatio);
    if (fComp <= 0) {
      offAxisLoss = 18;
    } else {
      offAxisLoss = Math.min(18, 6 * combinedRatio * combinedRatio);
    }
  }

  return onAxis1m - distLoss - offAxisLoss;
}

export function sumIncoherentSplDb(splValues: number[]): number {
  if (splValues.length === 0) return 0;
  let energy = 0;
  for (const s of splValues) {
    energy += Math.pow(10, s / 10);
  }
  return energy > 0 ? 10 * Math.log10(energy) : 0;
}

/**
 * Samples audience ear-height SPL across venue floor XZ bounds using incoherent summation.
 */
export function sampleAcousticSplGrid(
  project: VeldLuxProject,
  options: { earHeightM?: number; stepM?: number; targetSplDb?: number } = {},
): AcousticSimulationReport {
  const speakers = project.fixtures.filter((f) => f.kind === 'audio-speaker');
  const activeSpeakers = speakers.filter((f) => f.power);
  const earHeightM = options.earHeightM ?? project.venue.bounds.min.y + 1.5;
  const stepM = Math.max(0.5, options.stepM ?? 2.0);
  const targetSplDb = options.targetSplDb ?? 85;

  const { min, max } = project.venue.bounds;
  const spanX = Math.max(1, max.x - min.x);
  const spanZ = Math.max(1, max.z - min.z);
  const nx = Math.min(32, Math.max(3, Math.ceil(spanX / stepM)));
  const nz = Math.min(32, Math.max(3, Math.ceil(spanZ / stepM)));

  const points: AcousticGridPoint[] = [];
  if (activeSpeakers.length > 0) {
    for (let ix = 0; ix < nx; ix++) {
      const x = min.x + ((ix + 0.5) / nx) * spanX;
      for (let iz = 0; iz < nz; iz++) {
        const z = min.z + ((iz + 0.5) / nz) * spanZ;
        const contribs = activeSpeakers.map((sp) =>
          computeSpeakerPointSplDb(sp, { x, y: earHeightM, z }, resolveAudioSpecForFixture(sp)),
        );
        points.push({
          x: Math.round(x * 100) / 100,
          y: Math.round(earHeightM * 100) / 100,
          z: Math.round(z * 100) / 100,
          splDb: Math.round(sumIncoherentSplDb(contribs) * 10) / 10,
        });
      }
    }
  }

  const spls = points.map((p) => p.splDb);
  const minSplDb = spls.length ? Math.round(Math.min(...spls) * 10) / 10 : null;
  const maxSplDb = spls.length ? Math.round(Math.max(...spls) * 10) / 10 : null;
  const avgSplDb = spls.length
    ? Math.round((spls.reduce((a, b) => a + b, 0) / spls.length) * 10) / 10
    : null;
  const uniformityDb = minSplDb !== null && maxSplDb !== null ? Math.round((maxSplDb - minSplDb) * 10) / 10 : null;
  const meetingTarget = spls.filter((s) => s >= targetSplDb).length;
  const targetCoveragePct = spls.length ? Math.round((meetingTarget / spls.length) * 1000) / 10 : 0;
  const hotSpotCount = spls.filter((s) => s >= 105).length;
  const deadZoneCount = spls.filter((s) => s < targetSplDb - 6).length;

  return {
    speakerCount: speakers.length,
    activeSpeakerCount: activeSpeakers.length,
    earHeightM,
    targetSplDb,
    points,
    minSplDb,
    avgSplDb,
    maxSplDb,
    uniformityDb,
    targetCoveragePct,
    hotSpotCount,
    deadZoneCount,
    provenance: 'estimated:simulation',
    limitations: [
      'Direct-field free-field SPL inverse-square + nominal H×V dispersion estimate only.',
      'Excludes early reflections, RT60 reverberation time, room modal resonances, and coherent comb filtering.',
      'Does not substitute for EASE/Mapp/Soundvision or calibrated Class-1 RTA measurement.',
    ],
  };
}

export function auditAudioChain(
  project: VeldLuxProject,
  options: AudioChainAuditOptions = {},
): AudioChainAuditReport {
  const speakers = project.fixtures.filter((f) => f.kind === 'audio-speaker');
  const findings: AudioAuditFinding[] = [];
  const ampSpec = options.amplifierSpecId ? AUDIO_CATALOG[options.amplifierSpecId] : undefined;

  let totalAudioPowerWatts = 0;
  let tapLoadWatts70v100v = 0;
  let parallelLoadOhms: number | null = null;
  const passiveSpecs: Array<{ fixture: StageFixture; spec: AudioEquipmentSpec }> = [];

  for (const sp of speakers) {
    const spec = resolveAudioSpecForFixture(sp);
    if (!spec) {
      totalAudioPowerWatts += sp.power ? sp.powerWatts : 0;
      findings.push({
        id: `audio-unlinked-${sp.id}`,
        severity: 'info',
        category: 'spec',
        message: `Speaker "${sp.name}" uses generic defaults; assign a verified AUDIO_CATALOG specId for datasheet SPL & impedance checks.`,
        affectedIds: [sp.id],
      });
      continue;
    }
    if (sp.power) {
      totalAudioPowerWatts += spec.powerW?.value ?? sp.powerWatts;
    }
    if (!spec.activePowered) {
      passiveSpecs.push({ fixture: sp, spec });
      if (typeof options.tapWattsPerSpeaker === 'number' && spec.transformerTapsW?.length) {
        tapLoadWatts70v100v += options.tapWattsPerSpeaker;
        if (!spec.transformerTapsW.includes(options.tapWattsPerSpeaker)) {
          findings.push({
            id: `tap-mismatch-${sp.id}`,
            severity: 'warning',
            category: '70v-100v-tap',
            message: `Speaker "${sp.name}" does not support ${options.tapWattsPerSpeaker} W tap (supported: ${spec.transformerTapsW.join(', ')} W).`,
            affectedIds: [sp.id],
          });
        }
      }
    }
  }

  if (passiveSpecs.length > 0 && !ampSpec && !options.amplifierSpecId) {
    findings.push({
      id: 'passive-needs-amp',
      severity: 'warning',
      category: 'amp-headroom',
      message: `${passiveSpecs.length} passive speaker(s) present — select external amplifier (e.g., Crown XTi 2002 / TOA ZA-2240) to verify headroom and impedance.`,
      affectedIds: passiveSpecs.map((p) => p.fixture.id),
    });
  }

  if (ampSpec) {
    totalAudioPowerWatts += ampSpec.powerW?.value ?? 0;
    const perChCount = Math.max(1, options.speakersPerAmpChannel ?? Math.ceil(passiveSpecs.length / Math.max(1, ampSpec.ampChannels ?? 1)));

    if (tapLoadWatts70v100v > 0 && ampSpec.ampWatts70V100V?.value) {
      const safeLimit = ampSpec.ampWatts70V100V.value * 0.8;
      if (tapLoadWatts70v100v > safeLimit) {
        findings.push({
          id: '70v-100v-overload',
          severity: 'error',
          category: '70v-100v-tap',
          message: `70V/100V total tap sum (${tapLoadWatts70v100v} W) exceeds 80% safe continuous rating (${safeLimit} W) of ${ampSpec.brand} ${ampSpec.model}.`,
        });
      }
    } else if (passiveSpecs.length > 0) {
      const sampleSp = passiveSpecs[0]!.spec;
      const nomOhm = sampleSp.nominalImpedanceOhm?.value ?? 8;
      parallelLoadOhms = Math.round((nomOhm / perChCount) * 100) / 100;
      if (parallelLoadOhms < 4) {
        findings.push({
          id: 'low-z-overload',
          severity: parallelLoadOhms < 2 ? 'error' : 'warning',
          category: 'impedance',
          message: `${perChCount}× ${nomOhm} Ω parallel load gives ${parallelLoadOhms} Ω per channel on ${ampSpec.brand} ${ampSpec.model} — verify 2 Ω thermal stability and cable gauge.`,
        });
      }
      const ampW =
        parallelLoadOhms <= 4
          ? (ampSpec.ampWattsPerChAt4Ohm?.value ?? ampSpec.ampWattsPerChAt8Ohm?.value ?? 0)
          : (ampSpec.ampWattsPerChAt8Ohm?.value ?? 0);
      const spRms = (sampleSp.powerRatingRmsW?.value ?? 100) * perChCount;
      if (ampW > 0 && ampW < spRms * 1.2) {
        findings.push({
          id: 'amp-low-headroom',
          severity: 'warning',
          category: 'amp-headroom',
          message: `Amplifier delivers ${ampW} W vs ${spRms} W parallel RMS (<1.2× headroom; 1.5–2× recommended to avoid clipping).`,
        });
      }
    }
  }

  // Time alignment & A/V sync offset budget
  const refPt = options.referenceListenerPoint ?? {
    x: (project.venue.bounds.min.x + project.venue.bounds.max.x) / 2,
    y: project.venue.bounds.min.y + 1.5,
    z: (project.venue.bounds.min.z + project.venue.bounds.max.z) / 2,
  };
  const dists = speakers.map((sp) => ({
    fixture: sp,
    d: Math.hypot(sp.position.x - refPt.x, sp.position.y - refPt.y, sp.position.z - refPt.z),
  }));
  const maxD = dists.length ? Math.max(...dists.map((x) => x.d)) : 0;
  const delays: AudioAlignmentDelay[] = dists.map(({ fixture, d }) => {
    const acousticDelayMs = Math.round(((Math.max(0, maxD - d)) / 343) * 1000 * 10) / 10;
    return {
      fixtureId: fixture.id,
      label: fixture.name,
      distanceToRefM: Math.round(d * 100) / 100,
      acousticDelayMs,
    };
  });
  const maxDelay = delays.length ? Math.max(...delays.map((d) => d.acousticDelayMs)) : 0;
  if (maxDelay > 15) {
    findings.push({
      id: 'speaker-delay-alignment',
      severity: 'info',
      category: 'time-alignment',
      message: `Speakers span up to ${maxDelay.toFixed(1)} ms acoustic offset (speed of sound 343 m/s) — apply DSP delay to fill speakers.`,
    });
  }
  const vidLatency = options.videoChainLatencyMs ?? (project.avRig?.method === 'lan-streaming' ? 65 : 16);
  if (vidLatency > 40) {
    findings.push({
      id: 'av-lipsync-budget',
      severity: 'warning',
      category: 'av-sync',
      message: `Estimated video latency (${vidLatency} ms) minus audio chain latency exceeds 40 ms ITU/SMPTE lip-sync threshold — add audio bus delay.`,
    });
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;

  return {
    speakerCount: speakers.length,
    valid: errorCount === 0,
    errorCount,
    warningCount,
    totalAudioPowerWatts: Math.round(totalAudioPowerWatts),
    parallelLoadOhms,
    tapLoadWatts70v100v,
    delays,
    findings,
    limitations: [
      'Free-field direct arrival timing (343 m/s) and catalog continuous/RMS electrical models only.',
      'Does not model loudspeaker passive crossover phase shift or room reverberant critical distance.',
    ],
  };
}
