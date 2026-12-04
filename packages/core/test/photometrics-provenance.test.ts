import { describe, expect, test } from 'bun:test';
import { evaluateSurfacePhotometrics } from '../src/photometrics';
import { createMagicSplashPreset } from '../src/store';

describe('F-08 photometry provenance', () => {
  test('grid report marks all values as estimated with model provenance', () => {
    const proj = createMagicSplashPreset();
    const report = evaluateSurfacePhotometrics(proj, 'lux', 3.0);
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.assumptions).toContain('reflectance=0.6');
    expect(report.assumptions).toContain('screenGain=1');
    expect(report.assumptions).toContain('ambientLux=' + proj.ambientLux);
    expect(report.provenance).toBe('estimated:simulation');
    for (const c of report.cells) {
      expect(c.provenance).toBe('estimated:simulation');
      expect(c.assumptions.length).toBeGreaterThan(0);
    }
  });
});
