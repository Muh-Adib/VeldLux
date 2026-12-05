/**
 * A03 hard-delete safety gates — core policy tests (synthetic data only).
 *
 * The A03 decision (owner, 2026-12-05) approves trash retention 30 days with
 * automatic deletion OFF and manual permanent deletion ONLY after the full
 * gate chain passes. No purgeTrashedProject exists yet; this file pins the
 * fail-closed policy surface so hard delete cannot silently appear:
 *  1. A purge API must not exist on the public storage module surface.
 *  2. requestPermanentDeletion always refuses while the A03 preconditions
 *     (version history + trash + concurrency gates) are not yet built,
 *     whatever options are passed — no code path can bypass it.
 *  3. The refusal reports which precondition gates are still missing, so
 *     the UI can show an honest "not yet available" state.
 */
import { describe, expect, test } from 'bun:test';
import * as projectLibrary from '../src/lib/projectLibrary';
import { requestPermanentDeletion, HARD_DELETE_PRECONDITIONS } from '../src/lib/hardDeleteGate';

describe('A03 hard delete gates (fail-closed)', () => {
  test('no purge/hard-delete API exists on the storage surface yet', () => {
    const forbidden = ['purgeTrashedProject', 'purgeProject', 'hardDeleteProject', 'deleteProject'];
    const found = forbidden.filter(
      (name) => typeof (projectLibrary as unknown as Record<string, unknown>)[name] === 'function',
    );
    expect(found).toEqual([]);
  });

  test('HARD_DELETE_PRECONDITIONS enumerates the A03 gate chain', () => {
    expect(HARD_DELETE_PRECONDITIONS.length).toBeGreaterThanOrEqual(4);
    for (const gate of HARD_DELETE_PRECONDITIONS) {
      expect(typeof gate.id).toBe('string');
      expect(gate.enabled).toBe(false);
      expect(gate.reason.length).toBeGreaterThan(0);
    }
  });

  test('requestPermanentDeletion refuses for any input while gates are disabled', async () => {
    for (const input of [
      { projectId: 'any-project', confirmed: true, dryRun: false },
      { projectId: '', confirmed: false, dryRun: true },
      { projectId: 'tr-1', confirmed: true, dryRun: true },
    ]) {
      const result = await requestPermanentDeletion(input);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('A03');
      expect(result.missingGates.length).toBe(HARD_DELETE_PRECONDITIONS.length);
    }
  });
});
