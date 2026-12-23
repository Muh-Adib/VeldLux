import { AUDIO_CATALOG } from './catalogs/audio';
import { LIGHTING_CATALOG } from './equipmentP0';
import { pointInBoxXZ } from './geometry';
import type {
  FixtureAudit,
  FixtureKind,
  LightingFixtureSimResult,
  LightingSpec,
  StageFixture,
  StageLightingSimReport,
  Vec3,
  Venue,
} from './types';

const MAX_SHADOW_CASTING_FIXTURES = 8;

export const FIXTURE_DEFAULTS: Record<
  FixtureKind,
  { powerWatts: number; castsShadow: boolean; beamAngleDeg: number }
> = {
  'led-par': { powerWatts: 180, castsShadow: true, beamAngleDeg: 35 },
  'fountain-wash': { powerWatts: 180, castsShadow: true, beamAngleDeg: 30 },
  'moving-head': { powerWatts: 380, castsShadow: true, beamAngleDeg: 18 },
  'led-panel': { powerWatts: 600, castsShadow: false, beamAngleDeg: 120 },
  'fog-machine': { powerWatts: 1500, castsShadow: false, beamAngleDeg: 60 },
  'led-board': { powerWatts: 900, castsShadow: false, beamAngleDeg: 160 },
  'audio-speaker': { powerWatts: 500, castsShadow: false, beamAngleDeg: 90 },
  'dmx-dimmer': { powerWatts: 1200, castsShadow: false, beamAngleDeg: 0 },
};

/**
 * Hydrates StageFixture hardware power and shadow-budget defaults in ONE place
 * so UI and MCP adapters never duplicate fixture rules.
 */
export function hydrateStageFixture(
  partial: Partial<StageFixture> & Pick<StageFixture, 'id' | 'name' | 'kind' | 'position' | 'target'>,
): StageFixture {
  const defs = FIXTURE_DEFAULTS[partial.kind] ?? FIXTURE_DEFAULTS['led-par'];
  const spec = partial.specId ? LIGHTING_CATALOG[partial.specId] : undefined;
  const audioSpec =
    partial.kind === 'audio-speaker' && partial.specId ? AUDIO_CATALOG[partial.specId] : undefined;
  const derivedAudioSpl =
    audioSpec?.maxSplContinuousDb?.value ??
    (audioSpec?.sensitivityDb1W1M?.value != null && audioSpec?.powerRatingRmsW?.value != null
      ? Math.round((audioSpec.sensitivityDb1W1M.value + 10 * Math.log10(audioSpec.powerRatingRmsW.value)) * 10) / 10
      : undefined);
  return {
    id: partial.id,
    name: partial.name,
    kind: partial.kind,
    sectorId: partial.sectorId,
    power: partial.power ?? true,
    position: { ...partial.position },
    target: { ...partial.target },
    colorHex: partial.colorHex ?? '#38bdf8',
    intensity: partial.intensity ?? 80,
    beamAngleDeg: partial.beamAngleDeg ?? spec?.beamAngleDeg.value ?? audioSpec?.coverageHDeg?.value ?? defs.beamAngleDeg,
    powerWatts:
      partial.powerWatts ??
      (audioSpec ? (audioSpec.powerW?.value ?? 0) : spec ? (spec.powerWattsMax.value ?? 0) : defs.powerWatts),
    castsShadow:
      partial.kind === 'fog-machine'
        ? (partial.castsShadow ?? false)
        : (partial.castsShadow ?? defs.castsShadow),
    panelSize:
      partial.kind === 'led-panel'
        ? (partial.panelSize ?? { widthM: 5.6, heightM: 1.6 })
        : partial.panelSize,
    dmxAddress: partial.dmxAddress,
    dmxUniverse: partial.dmxUniverse,
    specId: partial.specId,
    dmxModeName: partial.dmxModeName,
    fieldAngleDeg: partial.fieldAngleDeg ?? spec?.fieldAngleDeg.value ?? audioSpec?.coverageVDeg?.value ?? undefined,
    lumens: partial.lumens !== undefined ? partial.lumens : (spec ? spec.lumens.value : undefined),
    ipRequired: partial.ipRequired ?? spec?.ipRequired,
    splDbAt1m: partial.splDbAt1m ?? derivedAudioSpl,
    coverageAngleDeg: partial.coverageAngleDeg ?? audioSpec?.coverageHDeg?.value ?? undefined,
    ...(partial.ampChannelId ? { ampChannelId: partial.ampChannelId } : {}),
    ...(partial.tapW !== undefined ? { tapW: partial.tapW } : {}),
    ...(partial.servesZoneId ? { servesZoneId: partial.servesZoneId } : {}),
    ...(partial.groupId ? { groupId: partial.groupId } : {}),
    ...(partial.locked ? { locked: true } : {}),
    ...(partial.hidden ? { hidden: true } : {}),
  };
}

/**
 * StageLightingEngine:
 * Validates LED PAR, LED Panel, Fountain Wash, Moving Head, and Fog Machine
 * placement so no fixture is buried inside an occluder (preventing 0 lx heat-baker
 * warnings) and shadow-casting counts never exceed GPU budgets.
 */
export function auditStageFixtures(fixtures: StageFixture[], venue: Venue): FixtureAudit[] {
  let shadowCount = 0;
  return fixtures.map((fx) => {
    const dx = fx.target.x - fx.position.x;
    const dy = fx.target.y - fx.position.y;
    const dz = fx.target.z - fx.position.z;
    const dist = Math.round(Math.hypot(dx, dy, dz) * 100) / 100;

    if (fx.kind === 'fog-machine' && fx.castsShadow) {
      return {
        fixtureId: fx.id,
        status: 'shadow-budget-exceeded',
        distanceToTargetM: dist,
        note: 'Fog Machine should have castsShadow=false to avoid FIXTURE SHADOWS warnings.',
      };
    }

    if (fx.power && fx.castsShadow) {
      shadowCount++;
      if (shadowCount > MAX_SHADOW_CASTING_FIXTURES) {
        return {
          fixtureId: fx.id,
          status: 'shadow-budget-exceeded',
          distanceToTargetM: dist,
          note: `Exceeds GPU shadow budget (${shadowCount}/${MAX_SHADOW_CASTING_FIXTURES}). Disable castsShadow on secondary wash lights.`,
        };
      }
    }

    for (const soffit of venue.soffits) {
      if (
        pointInBoxXZ(fx.position, soffit.bounds, 0.1) &&
        fx.position.y > soffit.undersideY &&
        dy < -0.5
      ) {
        return {
          fixtureId: fx.id,
          status: 'occluded',
          distanceToTargetM: dist,
          note: `Fixture "${fx.name}" is above soffit "${soffit.name}" (Y=${soffit.undersideY}m). Lower mount below soffit.`,
        };
      }
    }

    return {
      fixtureId: fx.id,
      status: 'ok',
      distanceToTargetM: dist,
    };
  });
}

export function aimFixtureAt(fixture: StageFixture, target: Vec3): StageFixture {
  return { ...fixture, target: { ...target } };
}

/**
 * Tahap 5 — Analytical stage lighting cone & illuminance planning simulation.
 * Computes geometric beam/field footprints on target and inverse-square center
 * illuminance when datasheet lumens exist; leaves unknowns as null (never 0).
 */
export function simulateStageLightingScenario(
  fixtures: StageFixture[],
  venue: Venue,
  catalog: Record<string, LightingSpec> = LIGHTING_CATALOG,
): StageLightingSimReport {
  const audits = new Map(auditStageFixtures(fixtures, venue).map((a) => [a.fixtureId, a]));

  const results: LightingFixtureSimResult[] = fixtures.map((fx) => {
    const dx = fx.target.x - fx.position.x;
    const dy = fx.target.y - fx.position.y;
    const dz = fx.target.z - fx.position.z;
    const horiz = Math.hypot(dx, dz);
    const distanceM = Math.round(Math.hypot(dx, dy, dz) * 100) / 100;
    const aimElevationDeg = Math.round((Math.atan2(dy, Math.max(1e-4, horiz)) * 180) / Math.PI * 10) / 10;
    const occludedBySoffit = audits.get(fx.id)?.status === 'occluded';

    if (fx.kind === 'fog-machine' || fx.kind === 'dmx-dimmer' || fx.kind === 'audio-speaker') {
      return {
        fixtureId: fx.id,
        fixtureName: fx.name,
        kind: fx.kind,
        modelKind: 'planning-only',
        powerOn: fx.power,
        distanceM,
        aimElevationDeg,
        beamDiameterM: null,
        fieldDiameterM: null,
        centerIlluminanceLux: null,
        occludedBySoffit,
        note: `${fx.kind} is a non-luminaire planning fixture (not optically raytraced).`,
      };
    }

    const spec = fx.specId ? catalog[fx.specId] : undefined;
    const beamDeg = fx.beamAngleDeg ?? spec?.beamAngleDeg.value ?? null;
    const fieldDeg =
      fx.fieldAngleDeg ??
      spec?.fieldAngleDeg.value ??
      (beamDeg !== null ? Math.min(165, Math.round(beamDeg * 1.45 * 10) / 10) : null);

    const beamDiameterM =
      beamDeg !== null && beamDeg > 0 && distanceM > 0.05
        ? Math.round(2 * distanceM * Math.tan(((Math.min(165, beamDeg) / 2) * Math.PI) / 180) * 100) / 100
        : null;
    const fieldDiameterM =
      fieldDeg !== null && fieldDeg > 0 && distanceM > 0.05
        ? Math.round(2 * distanceM * Math.tan(((Math.min(170, fieldDeg) / 2) * Math.PI) / 180) * 100) / 100
        : null;

    // Lumens strictly from fixture override (non-null) or catalog datasheet; never fabricate from wattage!
    const lumens =
      fx.lumens !== undefined ? fx.lumens : (spec?.lumens.value ?? null);
    let centerIlluminanceLux: number | null = null;
    if (lumens !== null && lumens > 0 && beamDiameterM !== null && beamDiameterM > 0.05) {
      if (!fx.power || occludedBySoffit) {
        centerIlluminanceLux = 0;
      } else {
        const radius = beamDiameterM / 2;
        const beamAreaM2 = Math.PI * radius * radius;
        const effLumens = lumens * Math.max(0, Math.min(100, fx.intensity)) / 100;
        centerIlluminanceLux = Math.round(effLumens / Math.max(0.01, beamAreaM2));
      }
    }

    return {
      fixtureId: fx.id,
      fixtureName: fx.name,
      kind: fx.kind,
      modelKind: 'analytical-cone-estimate',
      powerOn: fx.power,
      distanceM,
      aimElevationDeg,
      beamDiameterM,
      fieldDiameterM,
      centerIlluminanceLux,
      occludedBySoffit,
      note:
        lumens === null
          ? 'Lumens unknown in datasheet — illuminance reported as null (Unknown), not zero-padded.'
          : undefined,
    };
  });

  return {
    results,
    provenance: 'estimated:simulation',
    limitations: [
      'Analytical inverse-square cone model: assumes uniform beam distribution inside nominal beam angle.',
      'Does not simulate volumetric beam haze scattering, gobo projection, IES polar candela curves, or CFD dispersion.',
      'Does not constitute rigging load approval or electrical circuit safety certification.',
    ],
  };
}
