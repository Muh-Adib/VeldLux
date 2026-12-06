/**
 * A04 slice 4 — BOM QC lens clearance & setup feasibility cross-check tests.
 * Synthetic fixtures only (Magic Splash preset + synthetic heads).
 * Verifies: in-range ok, out-of-range detection, unresolved-spec Unknown,
 * clearance-verbatim pass-through, ok/issue counts, disclaimer present.
 */
import { describe, expect, test } from 'bun:test';
import { createMagicSplashPreset, computeBomQc, hydrateProjectorHead } from '../src';
import type { ProjectorHead } from '../src';

const syntheticHead = (over: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'specId'>): ProjectorHead => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  beamPreview: false,
  position: { x: 45.4, y: 3.47, z: -68.79 },
  mountMode: 'wall',
  pitchDeg: 0,
  yawDeg: 90,
  rollDeg: 0,
  throwRatio: 1.0,
  vShiftPct: 0,
  hShiftPct: 0,
  lumens: 6000,
  resX: 1920,
  resY: 1200,
  masks: [],
  ...over,
});

describe('A04 BOM QC lens clearance cross-check', () => {
  test('configured throw inside published spec window yields ok/Clearance-Ok', () => {
    const preset = createMagicSplashPreset();
    const qc = computeBomQc(preset.projectors, preset.venue, preset.ambientLux);
    expect(qc.lines.length).toBe(preset.projectors.length);
    expect(qc.issueCount).toBe(0);
    expect(qc.okCount).toBe(preset.projectors.length);
    expect(qc.disclaimer).toContain('No value here is a measured field result');
    // every line has a resolved catalog spec (preset uses real catalog specs)
    for (const l of qc.lines) {
      expect(l.spec).not.toContain('Unknown');
      expect(l.throwRange).not.toBeNull();
    }
  });

  test('configured throw outside the spec window flags out-of-range with the published range in notes', () => {
    const preset = createMagicSplashPreset();
    const qc = computeBomQc(
      [syntheticHead({ id: 'p1', specId: 'epson-eb-pu1007b-elplu03s', throwRatio: 2.5 })],
      preset.venue,
    );
    const line = qc.lines[0];
    expect(line.status).toBe('out-of-range');
    expect(line.notes).toContain('outside 0.48–0.57');
    expect(qc.issueCount).toBe(1);
    expect(qc.okCount).toBe(0);
  });

  test('unresolved spec degrades to Unknown, never invented data or zero-fake', () => {
    const preset = createMagicSplashPreset();
    const qc = computeBomQc(
      [syntheticHead({ id: 'p9', specId: 'no-such-spec', throwRatio: 1.2 })],
      preset.venue,
    );
    expect(qc.lines[0].spec).toBe('Unknown (unresolved-spec)');
    expect(qc.lines[0].lens).toBe('Unknown');
    expect(qc.lines[0].throwRange).toBeNull();
    expect(qc.lines[0].status).toBe('out-of-range');
    expect(qc.lines[0].notes).toContain('unresolved-spec');
  });

  test('clearance telemetry passes through verbatim: tightened clearance flags Clearance-Blocked', () => {
    const preset = createMagicSplashPreset();
    const floorHead = preset.projectors.find((p) => p.mountMode === 'nadir')!;
    const tightened: ProjectorHead = { ...floorHead, minThrowClearanceM: 25 };
    const qc = computeBomQc([tightened], preset.venue);
    expect(qc.lines[0].status).toBe('Clearance-Blocked');
    expect(qc.lines[0].notes).toContain('Clearance-Blocked');
    expect(qc.issueCount).toBe(1);
  });

  test('report includes aggregated equipment inventory lines for BOM cross-check', () => {
    const preset = createMagicSplashPreset();
    const qc = computeBomQc(preset.projectors, preset.venue);
    expect(qc.inventory.projectorCount).toBe(preset.projectors.length);
    expect(qc.inventory.lines.length).toBeGreaterThan(0);
    expect(qc.inventory.disclaimer).toContain('planning estimates');
  });

  test('mixed rig: counts stay consistent (ok + issues = total lines)', () => {
    const preset = createMagicSplashPreset();
    const heads = [
      syntheticHead({ id: 'a', specId: 'epson-eb-pu1007b-elplu03s', throwRatio: 0.5 }),
      syntheticHead({ id: 'b', specId: 'epson-eb-pu1007b-elplu03s', throwRatio: 2.5 }),
    ];
    const qc = computeBomQc(heads, preset.venue);
    expect(qc.okCount + qc.issueCount).toBe(qc.lines.length);
    expect(qc.okCount).toBe(1);
    expect(qc.issueCount).toBe(1);
  });
});
