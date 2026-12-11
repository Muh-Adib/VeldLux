import { AUDIO_CATALOG } from './catalogs/audio';
import {
  AVOIP_CATALOG,
  DISPLAY_CONTROLLER_CATALOG,
  MEDIA_SERVER_CATALOG,
} from './catalogs/infrastructure';
import { resolveEquipmentMainsDrawW, resolveProjectorSpec } from './catalog';
import { raycastVenue } from './geometry';
import type { AudienceZone, AudioEquipmentSpec, StageFixture, Vec3, VeldLuxProject, Venue } from './types';

export interface AcousticGridPoint {
  x: number;
  y: number;
  z: number;
  splDb: number;
  peakMaxSplDb?: number;
  headroomDb?: number;
  zoneId?: string;
}

export interface AcousticSimulationReport {
  speakerCount: number;
  activeSpeakerCount: number;
  earHeightM: number;
  targetSplDb: number;
  crestFactorDb?: number;
  operatingLevelDb?: number;
  cellSizeM?: { x: number; z: number };
  clampedByMaxGrid?: boolean;
  points: AcousticGridPoint[];
  minSplDb: number | null;
  avgSplDb: number | null;
  maxSplDb: number | null;
  minHeadroomDb?: number | null;
  avgHeadroomDb?: number | null;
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
  zoneId?: string;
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

export interface AudioAmpChannelLoad {
  channelId: string;
  parallelLoadOhms: number;
  totalRmsW: number;
  ampWattsAtLoad: number;
  headroomRatio: number | null;
  fixtureIds: string[];
}

export interface AudioChainAuditReport {
  speakerCount: number;
  valid: boolean;
  errorCount: number;
  warningCount: number;
  totalAudioPowerWatts: number;
  parallelLoadOhms: number | null;
  tapLoadWatts70v100v: number;
  audioArrivalMs?: number | null;
  videoArrivalMs?: number | null;
  avSkewMs?: number | null;
  avSyncStatus?: 'within-tolerance' | 'out-of-tolerance' | 'unknown';
  channelLoads?: AudioAmpChannelLoad[];
  delays: AudioAlignmentDelay[];
  findings: AudioAuditFinding[];
  limitations: string[];
}

export interface AudioChainAuditOptions {
  amplifierSpecId?: string;
  speakersPerAmpChannel?: number;
  tapWattsPerSpeaker?: number;
  dspLatencyMs?: number;
  ampLatencyMs?: number;
  videoChainLatencyMs?: number;
  referenceListenerPoint?: Vec3;
  audienceZones?: AudienceZone[];
}

export function resolveAudioSpecForFixture(fixture: StageFixture): AudioEquipmentSpec | undefined {
  return fixture.specId ? AUDIO_CATALOG[fixture.specId] : undefined;
}

export interface SpeakerSplOptions {
  operatingLevelDb?: number;
  ampWattsAvailable?: number;
}

function getContinuous1mSplDb(
  fixture: StageFixture,
  spec?: AudioEquipmentSpec,
  options: SpeakerSplOptions = {},
): number {
  const opOffset = typeof options.operatingLevelDb === 'number' && Number.isFinite(options.operatingLevelDb)
    ? Math.min(0, options.operatingLevelDb)
    : 0;
  let base1m: number;
  if (spec) {
    if (!spec.activePowered && spec.sensitivityDb1W1M?.value != null && spec.powerRatingRmsW?.value != null) {
      const rmsW = Math.max(1, spec.powerRatingRmsW.value);
      const driveW =
        typeof options.ampWattsAvailable === 'number' && options.ampWattsAvailable > 0
          ? Math.min(options.ampWattsAvailable, rmsW)
          : rmsW;
      const calc = spec.sensitivityDb1W1M.value + 10 * Math.log10(Math.max(1, driveW));
      const cap = spec.maxSplContinuousDb?.value ?? Infinity;
      base1m = Math.min(calc, cap);
    } else if (spec.maxSplContinuousDb?.value != null) {
      base1m = spec.maxSplContinuousDb.value;
    } else if (spec.maxSplPeakDb?.value != null) {
      base1m = spec.maxSplPeakDb.value - 6;
    } else {
      base1m = fixture.splDbAt1m ?? 116;
    }
  } else {
    base1m = fixture.splDbAt1m ?? 116;
  }
  return base1m + opOffset;
}

function getPeak1mSplDb(
  fixture: StageFixture,
  spec?: AudioEquipmentSpec,
  options: SpeakerSplOptions = {},
): number {
  const contMax1m = getContinuous1mSplDb(fixture, spec, {
    ampWattsAvailable: options.ampWattsAvailable,
    operatingLevelDb: 0,
  });
  if (spec?.maxSplPeakDb?.value != null) {
    let peak = spec.maxSplPeakDb.value;
    if (!spec.activePowered && spec.powerRatingRmsW?.value != null && typeof options.ampWattsAvailable === 'number' && options.ampWattsAvailable > 0) {
      const ratio = Math.min(1, options.ampWattsAvailable / Math.max(1, spec.powerRatingRmsW.value));
      peak += 10 * Math.log10(Math.max(0.01, ratio));
    }
    return peak;
  }
  return contMax1m + 6;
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
 * Direct-field inverse-square SPL with H×V off-axis rolloff (-6 dB at nominal half coverage angle),
 * clamped to 1.0 m minimum far-field distance and optional amp-limited drive / operating level.
 */
export function computeSpeakerPointSplDb(
  fixture: StageFixture,
  listener: Vec3,
  spec: AudioEquipmentSpec | undefined = resolveAudioSpecForFixture(fixture),
  options: SpeakerSplOptions = {},
): number {
  const onAxis1m = getContinuous1mSplDb(fixture, spec, options);
  const toListener = {
    x: listener.x - fixture.position.x,
    y: listener.y - fixture.position.y,
    z: listener.z - fixture.position.z,
  };
  const dist = Math.max(1.0, Math.hypot(toListener.x, toListener.y, toListener.z));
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
    if (!Number.isFinite(s)) continue;
    energy += Math.pow(10, s / 10);
  }
  return energy > 0 ? 10 * Math.log10(energy) : 0;
}

function pointInPolygonXZ(x: number, z: number, poly: Array<{ x: number; z: number }>): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const zi = poly[i]!.z;
    const xj = poly[j]!.x;
    const zj = poly[j]!.z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function resolveAcousticFloorY(x: number, z: number, venue: Venue): number {
  const origin: Vec3 = { x, y: Math.max(venue.bounds.max.y - 0.05, venue.bounds.min.y + 0.5), z };
  const hit = raycastVenue(origin, { x: 0, y: -1, z: 0 }, venue, ['receiver']);
  if (hit.hit && Number.isFinite(hit.hitPoint.y) && hit.hitPoint.y < venue.bounds.max.y - 0.25) {
    return hit.hitPoint.y;
  }
  if (venue.floorZones?.length) {
    const fz = venue.floorZones.find((zone) => x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ);
    if (fz && typeof fz.floorY === 'number' && Number.isFinite(fz.floorY)) return fz.floorY;
  }
  return venue.bounds.min.y;
}

/**
 * Samples audience ear-height SPL across audience zones / walkable floor bounds using incoherent summation.
 */
export function sampleAcousticSplGrid(
  project: VeldLuxProject,
  options: {
    earHeightM?: number;
    earHeightOffsetM?: number;
    posture?: 'seated' | 'standing';
    audienceZones?: AudienceZone[];
    stepM?: number;
    targetSplDb?: number;
    crestFactorDb?: number;
    programType?: 'speech' | 'music';
    operatingLevelDb?: number;
    ampWattsAvailable?: number;
  } = {},
): AcousticSimulationReport {
  const speakers = project.fixtures.filter((f) => f.kind === 'audio-speaker');
  const activeSpeakers = speakers.filter((f) => f.power);
  const defaultOffset =
    options.earHeightOffsetM ??
    (options.posture === 'standing' ? 1.6 : options.posture === 'seated' ? 1.2 : 1.5);
  const earHeightM = options.earHeightM ?? project.venue.bounds.min.y + defaultOffset;
  const stepM = Math.max(0.5, options.stepM ?? 2.0);
  const targetSplDb = options.targetSplDb ?? 85;
  const crestFactorDb = options.crestFactorDb ?? (options.programType === 'speech' ? 12 : 14);
  const operatingLevelDb = typeof options.operatingLevelDb === 'number' ? Math.min(0, options.operatingLevelDb) : 0;

  const { min, max } = project.venue.bounds;
  const spanX = Math.max(1, max.x - min.x);
  const spanZ = Math.max(1, max.z - min.z);
  const rawNx = Math.ceil(spanX / stepM);
  const rawNz = Math.ceil(spanZ / stepM);
  const clampedByMaxGrid = rawNx > 32 || rawNz > 32;
  const nx = Math.min(32, Math.max(3, rawNx));
  const nz = Math.min(32, Math.max(3, rawNz));
  const cellSizeM = {
    x: Math.round((spanX / nx) * 1000) / 1000,
    z: Math.round((spanZ / nz) * 1000) / 1000,
  };

  const zones = options.audienceZones ?? project.audienceZones ?? [];
  const hasExplicitZones = zones.length > 0;
  const floorZones = project.venue.floorZones ?? [];

  const points: AcousticGridPoint[] = [];
  if (activeSpeakers.length > 0) {
    for (let ix = 0; ix < nx; ix++) {
      const x = min.x + ((ix + 0.5) / nx) * spanX;
      for (let iz = 0; iz < nz; iz++) {
        const z = min.z + ((iz + 0.5) / nz) * spanZ;
        let zoneId: string | undefined;
        let ptOffset = defaultOffset;
        if (hasExplicitZones) {
          const matchedZone = zones.find((zn) => pointInPolygonXZ(x, z, zn.polygonXZ));
          if (!matchedZone) continue;
          zoneId = matchedZone.id;
          ptOffset =
            options.earHeightOffsetM ??
            matchedZone.earHeightOffsetM ??
            (matchedZone.posture === 'standing' ? 1.6 : matchedZone.posture === 'seated' ? 1.2 : defaultOffset);
        } else if (floorZones.length > 0) {
          const inFloor = floorZones.some((fz) => x >= fz.minX && x <= fz.maxX && z >= fz.minZ && z <= fz.maxZ);
          if (!inFloor) continue;
        }
        const y =
          options.earHeightM !== undefined
            ? options.earHeightM
            : resolveAcousticFloorY(x, z, project.venue) + ptOffset;
        const listener = { x, y, z };
        const evaluated = evaluateListenerPointSpl(
          listener,
          activeSpeakers,
          targetSplDb,
          crestFactorDb,
          operatingLevelDb,
          options.ampWattsAvailable,
        );
        points.push({
          x: Math.round(x * 100) / 100,
          y: Math.round(y * 100) / 100,
          z: Math.round(z * 100) / 100,
          splDb: evaluated.splDb,
          peakMaxSplDb: evaluated.peakMaxSplDb,
          headroomDb: evaluated.headroomDb,
          ...(zoneId ? { zoneId } : {}),
        });
      }
    }
  }

  const spls = points.map((p) => p.splDb);
  const headrooms = points.map((p) => p.headroomDb).filter((v): v is number => typeof v === 'number');
  const minSplDb = spls.length ? Math.round(Math.min(...spls) * 10) / 10 : null;
  const maxSplDb = spls.length ? Math.round(Math.max(...spls) * 10) / 10 : null;
  const avgSplDb = spls.length
    ? Math.round((spls.reduce((a, b) => a + b, 0) / spls.length) * 10) / 10
    : null;
  const minHeadroomDb = headrooms.length ? Math.round(Math.min(...headrooms) * 10) / 10 : null;
  const avgHeadroomDb = headrooms.length
    ? Math.round((headrooms.reduce((a, b) => a + b, 0) / headrooms.length) * 10) / 10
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
    crestFactorDb,
    operatingLevelDb,
    cellSizeM,
    clampedByMaxGrid,
    points,
    minSplDb,
    avgSplDb,
    maxSplDb,
    minHeadroomDb,
    avgHeadroomDb,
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
  let channelLoads: AudioAmpChannelLoad[] | undefined;
  const passiveSpecs: Array<{ fixture: StageFixture; spec: AudioEquipmentSpec }> = [];
  const constVoltSpecs: Array<{ fixture: StageFixture; spec: AudioEquipmentSpec; tapW?: number }> = [];
  const lowZSpecs: Array<{ fixture: StageFixture; spec: AudioEquipmentSpec }> = [];

  const is70vAmpOnly = Boolean(
    ampSpec?.ampWatts70V100V?.value && !ampSpec.ampWattsPerChAt8Ohm?.value && !ampSpec.ampWattsPerChAt4Ohm?.value,
  );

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
      totalAudioPowerWatts += resolveEquipmentMainsDrawW(spec) ?? 0;
    }
    if (!spec.activePowered) {
      passiveSpecs.push({ fixture: sp, spec });
      const is70vOnlySpeaker = Boolean(spec.transformerTapsW?.length) && spec.nominalImpedanceOhm?.value == null;
      const explicitTap = typeof sp.tapW === 'number' ? sp.tapW : undefined;
      const optionTap =
        spec.transformerTapsW?.length && typeof options.tapWattsPerSpeaker === 'number'
          ? options.tapWattsPerSpeaker
          : undefined;
      const effectiveTapW = explicitTap ?? optionTap;
      const wants70vMode =
        explicitTap !== undefined ||
        (Boolean(spec.transformerTapsW?.length) && (optionTap !== undefined || is70vOnlySpeaker || is70vAmpOnly));

      if (wants70vMode) {
        constVoltSpecs.push({ fixture: sp, spec, tapW: effectiveTapW });
        if (typeof effectiveTapW === 'number') {
          tapLoadWatts70v100v += effectiveTapW;
          if (!spec.transformerTapsW?.length || !spec.transformerTapsW.includes(effectiveTapW)) {
            findings.push({
              id: `tap-mismatch-${sp.id}`,
              severity: 'warning',
              category: '70v-100v-tap',
              message: `Speaker "${sp.name}" does not support ${effectiveTapW} W tap (supported: ${spec.transformerTapsW?.join(', ') ?? 'none'} W).`,
              affectedIds: [sp.id],
            });
          }
        }
      } else {
        lowZSpecs.push({ fixture: sp, spec });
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
    totalAudioPowerWatts += resolveEquipmentMainsDrawW(ampSpec) ?? 0;

    if (constVoltSpecs.length > 0) {
      if (!ampSpec.ampWatts70V100V?.value) {
        findings.push({
          id: 'amp-no-70v',
          severity: 'error',
          category: '70v-100v-tap',
          message: `70V/100V constant-voltage speaker tap mode configured on ${constVoltSpecs.length} speaker(s), but ${ampSpec.brand} ${ampSpec.model} has no 70V/100V transformer output.`,
          affectedIds: constVoltSpecs.map((p) => p.fixture.id),
        });
      } else {
        const safeLimit = ampSpec.ampWatts70V100V.value * 0.8;
        if (tapLoadWatts70v100v > safeLimit) {
          findings.push({
            id: '70v-100v-overload',
            severity: 'error',
            category: '70v-100v-tap',
            message: `70V/100V total tap sum (${tapLoadWatts70v100v} W) exceeds 80% safe continuous rating (${safeLimit} W) of ${ampSpec.brand} ${ampSpec.model}.`,
          });
        }
      }
    }

    if (lowZSpecs.length > 0) {
      if (!ampSpec.ampWattsPerChAt8Ohm?.value && !ampSpec.ampWattsPerChAt4Ohm?.value) {
        findings.push({
          id: 'amp-no-low-z',
          severity: 'error',
          category: 'impedance',
          message: `Low-Z speaker(s) connected to 70V/100V-only amplifier ${ampSpec.brand} ${ampSpec.model} without 4/8 Ω output tap.`,
          affectedIds: lowZSpecs.map((p) => p.fixture.id),
        });
      } else {
        const hasExplicitChannels = lowZSpecs.some((p) => Boolean(p.fixture.ampChannelId));
        const channelBuckets = new Map<string, Array<{ fixture: StageFixture; spec: AudioEquipmentSpec }>>();

        if (hasExplicitChannels) {
          const sortedExplicit = [...lowZSpecs].sort(
            (a, b) =>
              (a.fixture.ampChannelId ?? 'ch-unassigned').localeCompare(b.fixture.ampChannelId ?? 'ch-unassigned') ||
              a.fixture.id.localeCompare(b.fixture.id),
          );
          for (const item of sortedExplicit) {
            const cid = item.fixture.ampChannelId ?? 'ch-unassigned';
            const list = channelBuckets.get(cid) ?? [];
            list.push(item);
            channelBuckets.set(cid, list);
          }
        } else {
          const sortedCanonical = [...lowZSpecs].sort(
            (a, b) =>
              (b.spec.powerRatingRmsW?.value ?? 100) - (a.spec.powerRatingRmsW?.value ?? 100) ||
              (a.spec.nominalImpedanceOhm?.value ?? 8) - (b.spec.nominalImpedanceOhm?.value ?? 8) ||
              a.spec.id.localeCompare(b.spec.id) ||
              a.fixture.id.localeCompare(b.fixture.id),
          );
          if (typeof options.speakersPerAmpChannel === 'number' && options.speakersPerAmpChannel > 0) {
            const perCh = Math.max(1, options.speakersPerAmpChannel);
            sortedCanonical.forEach((item, idx) => {
              const cid = `ch-${Math.floor(idx / perCh) + 1}`;
              const list = channelBuckets.get(cid) ?? [];
              list.push(item);
              channelBuckets.set(cid, list);
            });
          } else {
            const numCh = Math.max(1, ampSpec.ampChannels ?? 1);
            const buckets = Array.from({ length: numCh }, (_, idx) => ({
              channelId: `ch-${idx + 1}`,
              sumRms: 0,
              items: [] as Array<{ fixture: StageFixture; spec: AudioEquipmentSpec }>,
            }));
            for (const item of sortedCanonical) {
              buckets.sort((a, b) => a.sumRms - b.sumRms || a.items.length - b.items.length || a.channelId.localeCompare(b.channelId));
              buckets[0]!.items.push(item);
              buckets[0]!.sumRms += item.spec.powerRatingRmsW?.value ?? 100;
            }
            buckets.sort((a, b) => a.channelId.localeCompare(b.channelId));
            for (const b of buckets) {
              if (b.items.length > 0) channelBuckets.set(b.channelId, b.items);
            }
          }
        }

        channelLoads = [...channelBuckets.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([channelId, items]) => {
            const invZSum = items.reduce(
              (sum, p) => sum + 1 / Math.max(0.5, p.spec.nominalImpedanceOhm?.value ?? 8),
              0,
            );
            const chOhms = Math.round((1 / Math.max(1e-6, invZSum)) * 100) / 100;
            const totalRmsW = Math.round(
              items.reduce((sum, p) => sum + (p.spec.powerRatingRmsW?.value ?? 100), 0),
            );
            const ampWattsAtLoad =
              chOhms <= 4
                ? (ampSpec.ampWattsPerChAt4Ohm?.value ?? ampSpec.ampWattsPerChAt8Ohm?.value ?? 0)
                : (ampSpec.ampWattsPerChAt8Ohm?.value ?? 0);
            const headroomRatio =
              ampWattsAtLoad > 0 && totalRmsW > 0
                ? Math.round((ampWattsAtLoad / totalRmsW) * 100) / 100
                : null;
            return {
              channelId,
              parallelLoadOhms: chOhms,
              totalRmsW,
              ampWattsAtLoad,
              headroomRatio,
              fixtureIds: items.map((p) => p.fixture.id),
            };
          });

        parallelLoadOhms = channelLoads.length
          ? Math.min(...channelLoads.map((c) => c.parallelLoadOhms))
          : null;

        const overloadedCh = channelLoads.filter((c) => c.parallelLoadOhms < 4);
        if (overloadedCh.length > 0) {
          const minZ = Math.min(...overloadedCh.map((c) => c.parallelLoadOhms));
          findings.push({
            id: 'low-z-overload',
            severity: minZ < 2 ? 'error' : 'warning',
            category: 'impedance',
            message: `Channel(s) ${overloadedCh.map((c) => `${c.channelId} (${c.parallelLoadOhms} Ω)`).join(', ')} on ${ampSpec.brand} ${ampSpec.model} drop below 4 Ω — verify thermal stability and cable gauge.`,
            affectedIds: overloadedCh.flatMap((c) => c.fixtureIds),
          });
        }

        const lowHeadroomCh = channelLoads.filter(
          (c) => c.ampWattsAtLoad > 0 && c.ampWattsAtLoad < c.totalRmsW * 1.2,
        );
        if (lowHeadroomCh.length > 0) {
          findings.push({
            id: 'amp-low-headroom',
            severity: 'warning',
            category: 'amp-headroom',
            message: `Amplifier channel(s) ${lowHeadroomCh.map((c) => `${c.channelId} (${c.ampWattsAtLoad} W vs ${c.totalRmsW} W RMS)`).join(', ')} fall below 1.2× headroom (1.5–2× recommended).`,
            affectedIds: lowHeadroomCh.flatMap((c) => c.fixtureIds),
          });
        }
      }
    }
  }

  // Time alignment & A/V sync offset budget (per-zone via servesZoneId when audienceZones exist, else single refPt)
  const refPt = options.referenceListenerPoint ?? {
    x: (project.venue.bounds.min.x + project.venue.bounds.max.x) / 2,
    y: project.venue.bounds.min.y + 1.5,
    z: (project.venue.bounds.min.z + project.venue.bounds.max.z) / 2,
  };
  const zones = options.audienceZones ?? project.audienceZones ?? [];
  const zoneRefById = new Map<string, Vec3>();
  for (const z of zones) {
    if (!z.polygonXZ.length) continue;
    const cx = z.polygonXZ.reduce((s, p) => s + p.x, 0) / z.polygonXZ.length;
    const cz = z.polygonXZ.reduce((s, p) => s + p.z, 0) / z.polygonXZ.length;
    const offset = z.earHeightOffsetM ?? (z.posture === 'standing' ? 1.6 : z.posture === 'seated' ? 1.2 : 1.5);
    const floorY = resolveAcousticFloorY(cx, cz, project.venue);
    zoneRefById.set(z.id, { x: cx, y: floorY + offset, z: cz });
  }

  const dists = speakers.map((sp) => {
    const zoneId = sp.servesZoneId && zoneRefById.has(sp.servesZoneId) ? sp.servesZoneId : undefined;
    const targetRef = zoneId ? zoneRefById.get(zoneId)! : refPt;
    return {
      fixture: sp,
      zoneId,
      d: Math.hypot(sp.position.x - targetRef.x, sp.position.y - targetRef.y, sp.position.z - targetRef.z),
    };
  });

  const maxDByBucket = new Map<string, number>();
  for (const item of dists) {
    const key = item.zoneId ?? '__global__';
    maxDByBucket.set(key, Math.max(maxDByBucket.get(key) ?? 0, item.d));
  }
  const delays: AudioAlignmentDelay[] = dists.map(({ fixture, zoneId, d }) => {
    const maxD = maxDByBucket.get(zoneId ?? '__global__') ?? d;
    const acousticDelayMs = Math.round(((Math.max(0, maxD - d)) / 343) * 1000 * 10) / 10;
    return {
      fixtureId: fixture.id,
      label: fixture.name,
      ...(zoneId ? { zoneId } : {}),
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
  const avgAcousticFlightMs = dists.length
    ? (dists.reduce((sum, x) => sum + x.d, 0) / dists.length / 343) * 1000
    : 0;
  const dspLatencyMs = options.dspLatencyMs ?? 0;
  const ampLatencyMs = options.ampLatencyMs ?? ampSpec?.latencyMs?.value ?? 0;
  const audioArrivalMs =
    dists.length > 0 || dspLatencyMs > 0 || ampLatencyMs > 0
      ? Math.round((dspLatencyMs + ampLatencyMs + avgAcousticFlightMs) * 10) / 10
      : null;

  let videoArrivalMs: number | null = null;
  if (typeof options.videoChainLatencyMs === 'number' && Number.isFinite(options.videoChainLatencyMs)) {
    videoArrivalMs = Math.round(options.videoChainLatencyMs * 10) / 10;
  } else if (project.avRig?.nodes.length) {
    const stageMax = new Map<string, number>();
    for (const node of project.avRig.nodes) {
      if (node.category === 'media-server' && node.specId) {
        const l = MEDIA_SERVER_CATALOG[node.specId]?.latencyMs?.value;
        if (typeof l === 'number') stageMax.set('media-server', Math.max(stageMax.get('media-server') ?? 0, l));
      } else if (node.category === 'display-controller' && node.specId) {
        const l = DISPLAY_CONTROLLER_CATALOG[node.specId]?.latencyMs?.value;
        if (typeof l === 'number') stageMax.set('display-controller', Math.max(stageMax.get('display-controller') ?? 0, l));
      } else if (node.category === 'av-over-ip' && node.specId) {
        const av = AVOIP_CATALOG[node.specId];
        const l = av?.latencyMs?.value;
        if (typeof l === 'number') stageMax.set(`avoip-${av!.role}`, Math.max(stageMax.get(`avoip-${av!.role}`) ?? 0, l));
      } else if (node.category === 'projector-endpoint' && node.specId) {
        const l = resolveProjectorSpec(node.specId).spec.latencyMs?.value;
        if (typeof l === 'number') stageMax.set('projector', Math.max(stageMax.get('projector') ?? 0, l));
      }
    }
    if (stageMax.size > 0) {
      let sum = 0;
      for (const v of stageMax.values()) sum += v;
      videoArrivalMs = Math.round(sum * 10) / 10;
    }
  }

  let avSkewMs: number | null = null;
  let avSyncStatus: 'within-tolerance' | 'out-of-tolerance' | 'unknown' = 'unknown';
  if (audioArrivalMs !== null && videoArrivalMs !== null) {
    avSkewMs = Math.round((audioArrivalMs - videoArrivalMs) * 10) / 10;
    // ITU-R BT.1359 detectability: sound advanced > 45 ms (skew < -45 ms) or sound delayed > 125 ms (skew > +125 ms)
    if (avSkewMs < -45 || avSkewMs > 125) {
      avSyncStatus = 'out-of-tolerance';
      const dir =
        avSkewMs < 0
          ? `Audio arrives ${Math.abs(avSkewMs).toFixed(1)} ms before video (exceeds ITU-R BT.1359 +45 ms sound-advanced detectability limit)`
          : `Audio lags video by ${avSkewMs.toFixed(1)} ms (exceeds ITU-R BT.1359 -125 ms sound-delayed detectability limit)`;
      findings.push({
        id: 'av-lipsync-budget',
        severity: 'warning',
        category: 'av-sync',
        message: `${dir}; audio arrival ${audioArrivalMs} ms vs video ${videoArrivalMs} ms — adjust DSP delay alignment.`,
      });
    } else {
      avSyncStatus = 'within-tolerance';
    }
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
    audioArrivalMs,
    videoArrivalMs,
    avSkewMs,
    avSyncStatus,
    ...(channelLoads ? { channelLoads } : {}),
    delays,
    findings,
    limitations: [
      'Free-field direct arrival timing (343 m/s) and catalog continuous/RMS electrical models only.',
      'Does not model loudspeaker passive crossover phase shift or room reverberant critical distance.',
    ],
  };
}

/**
 * Pure color mapper for 3D SPL heatmap visualization (used by Viewport3D `InstancedMesh`
 * when `heatmapMode === 'spl'`, since `HEATMAP_MODE_ID.spl` renders outside the projection shader).
 * Returns normalized `[r, g, b]` in `[0, 1]`: cool blue below target, emerald near target, warm red/orange when hot.
 */
export function mapSplDbToRgb(splDb: number, targetSplDb = 85): [number, number, number] {
  if (!Number.isFinite(splDb) || !Number.isFinite(targetSplDb)) {
    return [0.25, 0.28, 0.34];
  }
  const delta = splDb - targetSplDb;
  if (delta <= -15) return [0.15, 0.36, 0.88];
  if (delta <= -3) {
    const t = (delta + 15) / 12; // 0..1
    return [0.15 + 0.03 * t, 0.36 + 0.48 * t, 0.88 - 0.14 * t];
  }
  if (delta <= 6) {
    const t = (delta + 3) / 9; // 0..1: cyan-emerald -> bright emerald
    return [0.18 + 0.25 * t, 0.84 + 0.06 * t, 0.74 - 0.32 * t];
  }
  if (delta <= 16) {
    const t = (delta - 6) / 10; // emerald-amber -> orange
    return [0.43 + 0.55 * t, 0.9 - 0.26 * t, 0.42 - 0.26 * t];
  }
  return [0.98, 0.32, 0.22];
}

function evaluateListenerPointSpl(
  listener: Vec3,
  activeSpeakers: StageFixture[],
  targetSplDb: number,
  crestFactorDb: number,
  operatingLevelDb: number,
  ampWattsAvailable?: number,
): { splDb: number; peakMaxSplDb: number; headroomDb: number } {
  const contribs = activeSpeakers.map((sp) =>
    computeSpeakerPointSplDb(sp, listener, resolveAudioSpecForFixture(sp), {
      operatingLevelDb,
      ampWattsAvailable,
    }),
  );
  const peakContribs = activeSpeakers.map((sp) => {
    const spSpec = resolveAudioSpecForFixture(sp);
    const contVal = computeSpeakerPointSplDb(sp, listener, spSpec, {
      operatingLevelDb: 0,
      ampWattsAvailable,
    });
    const peakDelta =
      getPeak1mSplDb(sp, spSpec, { ampWattsAvailable }) -
      getContinuous1mSplDb(sp, spSpec, { ampWattsAvailable, operatingLevelDb: 0 });
    return contVal + peakDelta;
  });
  const splDb = Math.round(sumIncoherentSplDb(contribs) * 10) / 10;
  const peakMaxSplDb = Math.round(sumIncoherentSplDb(peakContribs) * 10) / 10;
  const headroomDb = Math.round((peakMaxSplDb - (targetSplDb + crestFactorDb)) * 10) / 10;
  return { splDb, peakMaxSplDb, headroomDb };
}

export interface AudienceZoneAcousticSummary {
  zoneId: string;
  name: string;
  posture: 'seated' | 'standing';
  pointCount: number;
  minSplDb: number | null;
  avgSplDb: number | null;
  maxSplDb: number | null;
  uniformityDb: number | null;
  minHeadroomDb: number | null;
}

export interface AudienceTestPointResult {
  id: string;
  name: string;
  zoneId?: string;
  position: Vec3;
  splDb: number | null;
  peakMaxSplDb: number | null;
  headroomDb: number | null;
}

export interface AudienceZoneSummaryReport {
  zones: AudienceZoneAcousticSummary[];
  testPoints: AudienceTestPointResult[];
  targetSplDb: number;
  crestFactorDb: number;
}

/**
 * D5: Summarizes per-audience-zone SPL distribution (min/avg/max/uniformity/headroom)
 * and evaluates named listener measurement test points.
 */
export function summarizeAudienceZoneAcoustics(
  project: VeldLuxProject,
  options: {
    targetSplDb?: number;
    crestFactorDb?: number;
    operatingLevelDb?: number;
    ampWattsAvailable?: number;
    stepM?: number;
  } = {},
): AudienceZoneSummaryReport {
  const targetSplDb = options.targetSplDb ?? 85;
  const crestFactorDb = options.crestFactorDb ?? 14;
  const operatingLevelDb = typeof options.operatingLevelDb === 'number' ? Math.min(0, options.operatingLevelDb) : 0;
  const zoneDefs = project.audienceZones ?? [];
  const testPointDefs = project.audienceTestPoints ?? [];
  const activeSpeakers = project.fixtures.filter((f) => f.kind === 'audio-speaker' && f.power);

  const zones: AudienceZoneAcousticSummary[] = zoneDefs.map((z) => {
    if (activeSpeakers.length === 0) {
      return {
        zoneId: z.id,
        name: z.name,
        posture: z.posture ?? 'standing',
        pointCount: 0,
        minSplDb: null,
        avgSplDb: null,
        maxSplDb: null,
        uniformityDb: null,
        minHeadroomDb: null,
      };
    }
    const grid = sampleAcousticSplGrid(project, {
      audienceZones: [z],
      targetSplDb,
      crestFactorDb,
      operatingLevelDb,
      ampWattsAvailable: options.ampWattsAvailable,
      stepM: options.stepM ?? 1.5,
    });
    return {
      zoneId: z.id,
      name: z.name,
      posture: z.posture ?? 'standing',
      pointCount: grid.points.length,
      minSplDb: grid.minSplDb,
      avgSplDb: grid.avgSplDb,
      maxSplDb: grid.maxSplDb,
      uniformityDb: grid.uniformityDb,
      minHeadroomDb: grid.minHeadroomDb ?? null,
    };
  });

  const testPoints: AudienceTestPointResult[] = testPointDefs.map((pt) => {
    if (activeSpeakers.length === 0) {
      return {
        id: pt.id,
        name: pt.name,
        zoneId: pt.zoneId,
        position: pt.position,
        splDb: null,
        peakMaxSplDb: null,
        headroomDb: null,
      };
    }
    const ev = evaluateListenerPointSpl(
      pt.position,
      activeSpeakers,
      targetSplDb,
      crestFactorDb,
      operatingLevelDb,
      options.ampWattsAvailable,
    );
    return {
      id: pt.id,
      name: pt.name,
      zoneId: pt.zoneId,
      position: pt.position,
      splDb: ev.splDb,
      peakMaxSplDb: ev.peakMaxSplDb,
      headroomDb: ev.headroomDb,
    };
  });

  return {
    zones,
    testPoints,
    targetSplDb,
    crestFactorDb,
  };
}
