import { describe, expect, test } from 'bun:test';
import { sampleLensView13Pt } from '@veldlux/core';
import { createMagicSplashPreset } from '@veldlux/core';

describe('F-08 slice3: lens_view_13pt provenance', () => {
  test('13-point distribution carries estimated:simulation provenance + assumptions', () => {
    const proj = createMagicSplashPreset();
    const head = proj.projectors[0];
    expect(head).toBeTruthy();
    const dist = sampleLensView13Pt(head!, proj.venue);
    expect(dist.provenance).toBe('estimated:simulation');
    expect(dist.assumptions.length).toBeGreaterThan(0);
    expect(dist.assumptions.some((a) => a.includes('not measured on site'))).toBe(true);
    expect(dist.samples.length).toBe(13);
  });
});
