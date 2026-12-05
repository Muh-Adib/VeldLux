/**
 * A03 slice 2 tests — trash retention countdown policy.
 * Pure functions, no I/O, synthetic timestamps only.
 */
import { describe, expect, test } from 'bun:test';
import {
  MS_PER_DAY,
  TRASH_AUTO_DELETE_ENABLED,
  TRASH_RETENTION_DAYS,
  retentionDeletionAuthorization,
  trashRetentionState,
} from '../src/lib/trashRetention';

const T0 = 1_760_000_000_000; // fixed synthetic epoch ms

describe('trashRetentionState (A03 slice 2)', () => {
  test('30-day constant matches owner decision', () => {
    expect(TRASH_RETENTION_DAYS).toBe(30);
  });

  test('freshly trashed item has 30 days remaining, ratio 0, not elapsed', () => {
    const s = trashRetentionState(T0, T0);
    expect(s.daysRemaining).toBe(30);
    expect(s.elapsedRatio).toBe(0);
    expect(s.windowElapsed).toBe(false);
    expect(s.eligibleOnIso).toBe(new Date(T0 + 30 * MS_PER_DAY).toISOString());
  });

  test('half of the window elapsed → 15 days remaining, ratio 0.5', () => {
    const s = trashRetentionState(T0, T0 + 15 * MS_PER_DAY);
    expect(s.daysRemaining).toBe(15);
    expect(s.elapsedRatio).toBeCloseTo(0.5);
    expect(s.windowElapsed).toBe(false);
  });

  test('exactly 30 days elapsed → window elapsed, 0 remaining', () => {
    const s = trashRetentionState(T0, T0 + 30 * MS_PER_DAY);
    expect(s.daysRemaining).toBe(0);
    expect(s.windowElapsed).toBe(true);
    expect(s.elapsedRatio).toBe(1);
  });

  test('window long elapsed clamps at 0 days and ratio 1', () => {
    const s = trashRetentionState(T0, T0 + 365 * MS_PER_DAY);
    expect(s.daysRemaining).toBe(0);
    expect(s.elapsedRatio).toBe(1);
    expect(s.windowElapsed).toBe(true);
  });

  test('future/invalid trashedAt clamps to fresh state (no negative days)', () => {
    const s = trashRetentionState(T0 + MS_PER_DAY, T0);
    expect(s.daysRemaining).toBe(30);
    expect(s.elapsedRatio).toBe(0);
    expect(s.windowElapsed).toBe(false);
  });
});

describe('retentionDeletionAuthorization (A03 invariant)', () => {
  test('auto-delete is OFF (owner decision A03)', () => {
    expect(TRASH_AUTO_DELETE_ENABLED).toBe(false);
  });

  test('even an elapsed window NEVER authorizes deletion', () => {
    const elapsed = trashRetentionState(T0, T0 + 60 * MS_PER_DAY);
    const r = retentionDeletionAuthorization(elapsed);
    expect(r.authorized).toBe(false);
    expect(r.reason).toContain('A03');
  });
});
