import { describe, expect, test } from 'bun:test';
import {
  computeProjectorFrustumGeometry,
  createProjectFromPreset,
  diagonalInches,
  hydrateProjectorHead,
  resolveProjectedImageSize,
  type ImageSizeReadout,
} from '../src/index';

const INCH_PER_M = 39.3700787;

/** Diagonal must always follow from the very width × height that is displayed (2-decimal metres). */
function expectSelfConsistent(r: ImageSizeReadout) {
  expect(r.widthM).toBe(Math.round(r.widthM * 100) / 100);
  expect(r.heightM).toBe(Math.round(r.heightM * 100) / 100);
  expect(r.diagInches).toBe(Math.round(Math.hypot(r.widthM, r.heightM) * INCH_PER_M));
}

function lsd400Head(overrides: Record<string, unknown> = {}) {
  return hydrateProjectorHead({
    id: 'pj-st',
    name: 'PJ-ST',
    specId: 'viewsonic-lsd400hd-st',
    groupId: '',
    position: { x: 0, y: 2.2, z: -2.61 }, // ~3.19 m to North Wall (z = -5.8)
    mountMode: 'wall',
    pitchDeg: 0,
    yawDeg: 0,
    rollDeg: 0,
    throwRatio: 0.5,
    vShiftPct: 0,
    hShiftPct: 0,
    ...overrides,
  });
}

describe('resolveProjectedImageSize — single source of truth for HUD & Inspector screen size', () => {
  test('diagonalInches = round(hypot(w, h) in inches)', () => {
    expect(diagonalInches(6.39, 3.59)).toBe(289);
    expect(diagonalInches(7.58, 3.95)).toBe(337);
    expect(diagonalInches(0, 0)).toBe(0);
  });

  test('regression: ST 0.50:1 with 4-corner warp — on-surface diagonal is NOT the nominal diagonal', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const head = lsd400Head({
      pitchDeg: -12,
      cornerPin: {
        enabled: true,
        nw: { u: 0.05, v: 0.95 },
        ne: { u: 0.95, v: 0.95 },
        se: { u: 0.95, v: 0.05 },
        sw: { u: 0.05, v: 0.05 },
      },
    });
    const f = computeProjectorFrustumGeometry(head, base.venue, 0);
    const size = resolveProjectedImageSize(f);

    expect(size.onSurface.basis).toBe('warp');
    expectSelfConsistent(size.nominal);
    expectSelfConsistent(size.onSurface);
    // Nominal follows throw / TR exactly
    expect(size.nominal.widthM).toBeCloseTo(f.nominalWidthM, 2);
    expect(size.nominal.diagInches).toBe(f.diagInches);
    // Bug was: on-surface width paired with nominal diagonal
    if (Math.abs(size.onSurface.widthM - size.nominal.widthM) > 0.05) {
      expect(size.onSurface.diagInches).not.toBe(size.nominal.diagInches);
    }
  });

  test('without warp the on-surface basis is the raw surface footprint', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const f = computeProjectorFrustumGeometry(lsd400Head(), base.venue, 0);
    const size = resolveProjectedImageSize(f);
    expect(size.onSurface.basis).toBe('surface');
    expectSelfConsistent(size.onSurface);
    // Square-on to a flat wall: footprint ≈ nominal frustum
    expect(size.onSurface.widthM).toBeCloseTo(size.nominal.widthM, 1);
    expect(size.keystoned).toBe(false);
  });

  test('invariant sweep: every readout is self-consistent and width is the mean of top/bottom edges', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    for (const pitchDeg of [-30, -15, 0, 10]) {
      for (const yawDeg of [-20, 0, 25]) {
        for (const throwRatio of [0.5, 1.25, 2.0]) {
          const head = lsd400Head({ pitchDeg, yawDeg, throwRatio, specId: 'viewsonic-lsc601wu' });
          const f = computeProjectorFrustumGeometry(head, base.venue, 0);
          const size = resolveProjectedImageSize(f);
          expectSelfConsistent(size.nominal);
          expectSelfConsistent(size.onSurface);
          expect(size.onSurface.widthM).toBeCloseTo(
            (size.onSurface.topWidthM + size.onSurface.bottomWidthM) / 2,
            1,
          );
          // Same input → identical readout (HUD and Inspector call the same pure function)
          expect(resolveProjectedImageSize(f)).toEqual(size);
        }
      }
    }
  });
});
