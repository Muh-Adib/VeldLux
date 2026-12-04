import { describe, expect, test } from 'bun:test';
import { createMagicSplashPreset, measureHead } from '../src/index';

/**
 * F-07 slice 1 (Batch 4): configurable min throw clearance (no hardcoded 1.5 m).
 * Synthetic preset only (Magic Splash fixture); no real client data.
 */
describe('F-07 slice1: configurable min throw clearance', () => {
  test('default remains 1.5 m when minThrowClearanceM is absent', () => {
    const preset = createMagicSplashPreset();
    const kiri4 = preset.projectors.find((p) => p.name === 'Kiri-04')!;
    const tel = measureHead(kiri4, preset.venue, preset.ambientLux);
    // Existing behavior unchanged: wall head clears with 1.5 m default.
    expect(tel.clearance).toBe('ok');
  });

  test('explicit larger minThrowClearanceM flags a downward-aim head whose throw is too short', () => {
    // checkClearance evaluates min-throw on downward rays (dir.y < -0.5);
    // nadir floor projector S3-Lantai-01 shoots straight down (dir.y = -1).
    const preset = createMagicSplashPreset();
    const floorHead = preset.projectors.find((p) => p.name === 'S3-Lantai-01')!;
    const base = measureHead(floorHead, preset.venue, preset.ambientLux);
    expect(base.clearance).toBe('ok');
    expect(base.axialThrowM).toBeLessThan(25);
    const tightened = { ...floorHead, minThrowClearanceM: 25 };
    const tel = measureHead(tightened, preset.venue, preset.ambientLux);
    expect(tel.clearance).toBe('blocked');
    expect(tel.clearanceNote).toContain('below minimum 25');
    expect(tel.clearanceNote).toContain('obstructed');
  });

  test('smaller minThrowClearanceM (0.5 m) still passes and is per-head only', () => {
    const preset = createMagicSplashPreset();
    const kiri4 = preset.projectors.find((p) => p.name === 'Kiri-04')!;
    const relaxed = { ...kiri4, minThrowClearanceM: 0.5 };
    const tel = measureHead(relaxed, preset.venue, preset.ambientLux);
    expect(tel.clearance).toBe('ok');
    // Other heads (no field set) keep the 1.5 m default — sibling unchanged.
    const sibling = preset.projectors.find(
      (p) => p.name === 'Kiri-03' && p !== kiri4,
    );
    expect(sibling?.minThrowClearanceM).toBeUndefined();
  });

  test('non-finite or negative minThrowClearanceM falls back to the 1.5 m default', () => {
    const preset = createMagicSplashPreset();
    const kiri4 = preset.projectors.find((p) => p.name === 'Kiri-04')!;
    for (const bad of [NaN, -3, Infinity]) {
      const tel = measureHead({ ...kiri4, minThrowClearanceM: bad }, preset.venue);
      expect(tel.clearance).toBe('ok');
    }
  });
});
