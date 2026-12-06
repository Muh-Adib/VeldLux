/**
 * F-08 provenance contract — estimated:simulation labeling + assumptions.
 * Extended after independent review (2026-12-05):
 *  - assumptions use the COERCED reflectance fallback (not raw undefined)
 *  - fogDensity is listed as an assumption (fog attenuates lux ~18% at 1.0)
 *  - flx round-trip preserves minThrowClearanceM + lockedAxes (F-07 review P1)
 */
import { describe, expect, test } from 'bun:test';
import {
  createMagicSplashPreset,
  evaluateSurfacePhotometrics,
  exportFlxJson,
  importFlxJson,
  ProjectStore,
  type VeldLuxProject,
} from '../src/index';

describe('F-08 photometry provenance', () => {
  test('grid report marks all values as estimated with model provenance', () => {
    const proj = createMagicSplashPreset();
    const report = evaluateSurfacePhotometrics(proj, 'lux', 3.0);
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.provenance).toBe('estimated:simulation');
    for (const cell of report.cells) {
      expect(cell.provenance).toBe('estimated:simulation');
      expect(cell.assumptions.length).toBeGreaterThan(0);
    }
  });

  test('QC audit report carries provenance + assumptions', () => {
    const proj = createMagicSplashPreset();
    const store = new ProjectStore(proj);
    const qc = store.runQcAudit();
    expect(qc.provenance).toBe('estimated:simulation');
    expect(qc.assumptions.length).toBeGreaterThan(0);
    const rider = store.exportTechRiderMarkdown();
    expect(rider).toContain('estimated:simulation');
  });

  test('assumptions use coerced reflectance fallback when venue.reflectance is absent', () => {
    const proj = createMagicSplashPreset();
    const venue = { ...proj.venue } as Record<string, unknown>;
    delete venue.reflectance;
    const stripped = { ...proj, venue: venue as unknown as VeldLuxProject['venue'] };
    const report = evaluateSurfacePhotometrics(stripped, 'lux', 3.0);
    // Review P2: assumption string must reflect the 0.6 fallback actually used
    // in the math, never the literal string "undefined".
    for (const a of [...report.assumptions, ...report.cells[0].assumptions]) {
      expect(a).not.toContain('reflectance=undefined');
    }
    expect(report.assumptions.join(';')).toContain('reflectance=0.6');
  });

  test('fogDensity is listed as an assumption and affects the values it labels', () => {
    const base = createMagicSplashPreset();
    const noFog = { ...base, fogDensity: 0 };
    const withFog = { ...base, fogDensity: 1.0 };
    const rNoFog = evaluateSurfacePhotometrics(noFog, 'lux', 3.0);
    const rWithFog = evaluateSurfacePhotometrics(withFog, 'lux', 3.0);
    // Fog attenuates lux — the label must exist because it matters numerically.
    expect(rNoFog.avgVal).toBeGreaterThan(rWithFog.avgVal);
    expect(rWithFog.assumptions.join(';')).toContain('fogDensity=1');
    expect(rNoFog.assumptions.join(';')).toContain('fogDensity=0');
  });
});

describe('F-07 flx round-trip persistence (review P1 fix)', () => {
  test('minThrowClearanceM and lockedAxes survive export → import', () => {
    const proj = createMagicSplashPreset();
    const store = new ProjectStore(proj);
    const head = store.getState().projectors[0];
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [
        { id: head.id, name: head.name, groupId: head.groupId, position: head.position, minThrowClearanceM: 25, lockedAxes: { px: true } },
      ],
    });
    const exported = exportFlxJson(store.getState());
    const reimported = importFlxJson(
      exported as unknown as Record<string, unknown>,
      store.getState().venue,
    );
    const roundTripped = reimported.projectors.find((h) => h.id === head.id);
    expect(roundTripped).toBeTruthy();
    expect(roundTripped?.minThrowClearanceM).toBe(25);
    expect(roundTripped?.lockedAxes?.px).toBe(true);
  });

  test('UPSERT_PROJECTORS keeps minThrowClearanceM through hydrate (persist path)', () => {
    const proj = createMagicSplashPreset();
    const store = new ProjectStore(proj);
    const head = store.getState().projectors[0];
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [
        { id: head.id, name: head.name, groupId: head.groupId, position: head.position, minThrowClearanceM: 12.5 },
      ],
    });
    expect(store.getState().projectors.find((h) => h.id === head.id)?.minThrowClearanceM).toBe(12.5);
  });
});
