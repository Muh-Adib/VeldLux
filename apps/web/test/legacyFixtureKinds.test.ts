import { describe, expect, test } from 'bun:test';
import { validateProjectSnapshot } from '../src/lib/projectValidation';

describe('ADR-0006 legacy fixture kinds', () => {
  const base = { name: 'P', groups: [], projectors: [], venue: {} };

  test('snapshots with removed kinds are rejected with a clear reason (no crash)', () => {
    const res = validateProjectSnapshot({ ...base, fixtures: [{ id: 'f', kind: 'led-board' }, { id: 'g', kind: 'dmx-dimmer' }] });
    expect(res.ok).toBe(false);
    expect(res.fixable).toBeUndefined();
    expect(res.reason).toContain('led-board');
    expect(res.reason).toContain('dmx-dimmer');
  });

  test('snapshots with current kinds pass', () => {
    expect(validateProjectSnapshot({ ...base, fixtures: [{ id: 'f', kind: 'hazer' }, { id: 's', kind: 'speaker' }] }).ok).toBe(true);
  });
});
