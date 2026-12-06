import { pointInBoxXZ } from './geometry';
import type { FixtureAudit, FixtureKind, StageFixture, Vec3, Venue } from './types';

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
    beamAngleDeg: partial.beamAngleDeg ?? defs.beamAngleDeg,
    powerWatts: partial.powerWatts ?? defs.powerWatts,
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
    splDbAt1m: partial.splDbAt1m,
    coverageAngleDeg: partial.coverageAngleDeg,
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
