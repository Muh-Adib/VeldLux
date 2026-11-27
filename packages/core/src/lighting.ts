import { pointInBoxXZ } from './geometry';
import type { FixtureAudit, StageFixture, Vec3, Venue } from './types';

const MAX_SHADOW_CASTING_FIXTURES = 8;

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

    // Fog machines should never consume spotlight shadow slots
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

    // Check if fixture sits above a soffit while aiming downward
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
