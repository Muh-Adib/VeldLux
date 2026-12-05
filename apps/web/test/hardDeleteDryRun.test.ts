/**
 * A03 slice 3 tests — hard-delete dry-run report + staged confirmation.
 * Pure functions, no I/O, no IndexedDB, synthetic timestamps/ids only.
 */
import { describe, expect, test } from 'bun:test';
import {
  CONFIRM_FRESHNESS_WINDOW_MS,
  buildHardDeleteDryRun,
  cancelStagedConfirmation,
  checkFreshReferences,
  stageConfirm,
  stageDryRun,
  startStagedConfirmation,
  stagedConfirmationPrerequisitesMet,
  type HardDeleteDryRunReport,
} from '../src/lib/hardDeleteDryRun';
import { HARD_DELETE_PRECONDITIONS } from '../src/lib/hardDeleteGate';

const T0 = 1_760_000_000_000;
const PID = 'p-synth-1';

function synthReport(now = T0): HardDeleteDryRunReport {
  return buildHardDeleteDryRun(
    { id: PID, name: 'Proyek Uji', trashedAt: T0 },
    [
      { id: `${PID}:v1`, projectId: PID, label: 'v1', savedAt: T0 },
      { id: `${PID}:v2`, projectId: PID, label: 'v2', savedAt: T0 + 1000 },
    ],
    [
      { mediaId: 'm1', projectId: PID },
      { mediaId: 'm2', projectId: PID },
    ],
    now,
  );
}

describe('buildHardDeleteDryRun (A03 slice 3)', () => {
  test('reports versions + media refs of the trashed project only', () => {
    const r = synthReport();
    expect(r.trashed).toBe(true);
    expect(r.projectId).toBe(PID);
    expect(r.versionCount).toBe(2);
    expect(r.versionLabels).toEqual(['v1', 'v2']);
    expect(r.mediaRefCount).toBe(2);
    expect(r.mediaIds).toEqual(['m1', 'm2']);
    expect(r.retention?.windowElapsed).toBe(false);
    expect(r.impactSummary).toContain('A03');
  });

  test('ignores records of other projects', () => {
    const r = buildHardDeleteDryRun(
      { id: PID, name: 'P', trashedAt: T0 },
      [
        { id: `${PID}:v1`, projectId: PID, label: 'v1', savedAt: T0 },
        { id: 'other:v1', projectId: 'other', label: 'x', savedAt: T0 },
      ],
      [{ mediaId: 'm1', projectId: 'other' }],
      T0,
    );
    expect(r.versionCount).toBe(1);
    expect(r.mediaRefCount).toBe(0);
  });

  test('unknown project → fail-closed refusal-shaped report', () => {
    const r = buildHardDeleteDryRun(null, [], [], T0);
    expect(r.trashed).toBe(false);
    expect(r.impactSummary).toContain('fail-closed');
    expect(r.purgeGatesOpen).toBe(false);
  });

  test('untrashed project → purge not applicable', () => {
    const r = buildHardDeleteDryRun(
      { id: PID, name: 'P', trashedAt: null },
      [],
      [],
      T0,
    );
    expect(r.trashed).toBe(false);
    expect(r.retention).toBeNull();
    expect(r.impactSummary).toContain('tidak berada di Sampah');
  });

  test('gates stay closed (A03 APPROVED ≠ IMPLEMENTED)', () => {
    const r = synthReport();
    expect(r.purgeGatesOpen).toBe(false);
    expect(r.missingGates.length).toBe(HARD_DELETE_PRECONDITIONS.length);
    expect(r.missingGates).toContain('dry-run-confirmation-gate');
  });
});

describe('staged confirmation state machine (A03 slice 3)', () => {
  test('prerequisites: auto-delete stays OFF', () => {
    expect(stagedConfirmationPrerequisitesMet()).toBe(true);
  });

  test('full happy path ends coherent — but never executes deletion', () => {
    const report = synthReport();
    let st = startStagedConfirmation();
    st = stageDryRun(st, report);
    expect(st.phase).toBe('dry-run-ready');
    st = stageConfirm(st, T0 + 1000);
    expect(st.phase).toBe('confirmed-awaiting-fresh-check');
    const fresh = checkFreshReferences(st, {
      currentProject: { id: PID, name: 'Proyek Uji', trashedAt: T0 },
      currentVersions: [
        { id: `${PID}:v1`, projectId: PID, label: 'v1', savedAt: T0 },
        { id: `${PID}:v2`, projectId: PID, label: 'v2', savedAt: T0 + 1000 },
      ],
      currentMediaRefs: [
        { mediaId: 'm1', projectId: PID },
        { mediaId: 'm2', projectId: PID },
      ],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: T0 + 2000,
    });
    expect(fresh.ok).toBe(true);
    if (fresh.ok) expect(fresh.summary).toContain('A03');
  });

  test('stageDryRun refuses untrashed project', () => {
    const st = stageDryRun(
      startStagedConfirmation(),
      buildHardDeleteDryRun({ id: PID, name: 'P', trashedAt: null }, [], [], T0),
    );
    expect(st.phase).toBe('blocked');
    expect(st.blockedReason).toContain('A03');
  });

  test('stageConfirm refuses without dry-run attached', () => {
    const st = stageConfirm(startStagedConfirmation(), T0);
    expect(st.phase).toBe('blocked');
    expect(st.blockedReason).toContain('A03');
  });

  test('fresh check fails when project was restored in the meantime', () => {
    const report = synthReport();
    let st = startStagedConfirmation();
    st = stageConfirm(stageDryRun(st, report), T0);
    const fresh = checkFreshReferences(st, {
      currentProject: { id: PID, name: 'Proyek Uji', trashedAt: null },
      currentVersions: [],
      currentMediaRefs: [],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: T0 + 100,
    });
    expect(fresh.ok).toBe(false);
    if (!fresh.ok) expect(fresh.reason).toContain('dipulihkan');
  });

  test('fresh check fails when versions changed since dry-run', () => {
    const report = synthReport();
    let st = startStagedConfirmation();
    st = stageConfirm(stageDryRun(st, report), T0);
    const fresh = checkFreshReferences(st, {
      currentProject: { id: PID, name: 'Proyek Uji', trashedAt: T0 },
      currentVersions: [
        { id: `${PID}:v1`, projectId: PID, label: 'v1', savedAt: T0 },
        { id: `${PID}:v3`, projectId: PID, label: 'v3-baru', savedAt: T0 + 500 },
      ],
      currentMediaRefs: report.mediaIds.map((m) => ({ mediaId: m, projectId: PID })),
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: T0 + 100,
    });
    expect(fresh.ok).toBe(false);
    if (!fresh.ok) expect(fresh.reason).toContain('versi');
  });

  test('fresh check fails when media refs changed since dry-run', () => {
    const report = synthReport();
    let st = startStagedConfirmation();
    st = stageConfirm(stageDryRun(st, report), T0);
    const fresh = checkFreshReferences(st, {
      currentProject: { id: PID, name: 'Proyek Uji', trashedAt: T0 },
      currentVersions: report.versionLabels.map((l, i) => ({
        id: `${PID}:v${i + 1}`,
        projectId: PID,
        label: l,
        savedAt: T0,
      })),
      currentMediaRefs: [{ mediaId: 'm1', projectId: PID }],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: T0 + 100,
    });
    expect(fresh.ok).toBe(false);
    if (!fresh.ok) expect(fresh.reason).toContain('media');
  });

  test('fresh check fails when project vanished', () => {
    const report = synthReport();
    let st = startStagedConfirmation();
    st = stageConfirm(stageDryRun(st, report), T0);
    const fresh = checkFreshReferences(st, {
      currentProject: null,
      currentVersions: [],
      currentMediaRefs: [],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: T0 + 100,
    });
    expect(fresh.ok).toBe(false);
    if (!fresh.ok) expect(fresh.reason).toContain('fail-closed');
  });

  test('stale confirmation beyond window refuses', () => {
    const report = synthReport();
    let st = startStagedConfirmation();
    st = stageConfirm(stageDryRun(st, report), T0);
    const fresh = checkFreshReferences(st, {
      currentProject: { id: PID, name: 'Proyek Uji', trashedAt: T0 },
      currentVersions: report.versionLabels.map((l, i) => ({
        id: `${PID}:v${i + 1}`,
        projectId: PID,
        label: l,
        savedAt: T0,
      })),
      currentMediaRefs: report.mediaIds.map((m) => ({ mediaId: m, projectId: PID })),
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: T0 + CONFIRM_FRESHNESS_WINDOW_MS + 1,
    });
    expect(fresh.ok).toBe(false);
    if (!fresh.ok) expect(fresh.reason).toContain('kedaluwarsa');
  });

  test('fresh check refuses outside the confirmed phase', () => {
    const fresh = checkFreshReferences(startStagedConfirmation(), {
      currentProject: { id: PID, name: 'P', trashedAt: T0 },
      currentVersions: [],
      currentMediaRefs: [],
      confirmedReport: synthReport(),
      confirmedVersionLabels: [],
      confirmedMediaIds: [],
      now: T0,
    });
    expect(fresh.ok).toBe(false);
  });

  test('cancel resets to idle', () => {
    let st = startStagedConfirmation();
    st = stageDryRun(st, synthReport());
    st = cancelStagedConfirmation(st);
    expect(st.phase).toBe('idle');
    expect(st.projectId).toBeNull();
  });
});
