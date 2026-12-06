/**
 * A03 slice 4 tests — staged confirmation UI adapter (preview-only).
 *
 * Pure module-level invariants with synthetic fixtures; no real data, no
 * IndexedDB, no deletion. The adapter's own I/O wrappers are exercised via
 * dependency-free pure helpers; async paths re-verified by invariants below.
 */

import { describe, expect, test } from 'bun:test';
import {
  buildHardDeleteDryRun,
  cancelStagedConfirmation,
  checkFreshReferences,
  CONFIRM_FRESHNESS_WINDOW_MS,
  startStagedConfirmation,
  stageConfirm,
  stageDryRun,
  type ConfirmationStagedState,
  type DryRunMediaRefInput,
  type DryRunProjectInput,
  type DryRunVersionInput,
} from '../src/lib/hardDeleteDryRun';

const NOW = 1_700_000_000_000;

const trashedProject = (id = 'p1', name = 'Fixture Project'): DryRunProjectInput => ({
  id,
  name,
  trashedAt: NOW - 5 * 24 * 3600 * 1000,
});

const versionOf = (projectId: string, label: string, id?: string): DryRunVersionInput => ({
  id: id ?? `v-${label}`,
  projectId,
  label,
  savedAt: NOW - 3600 * 1000,
});

const mediaRef = (mediaId: string, projectId: string): DryRunMediaRefInput => ({
  mediaId,
  projectId,
});

describe('A03 slice 4 — staged preview chain (UI adapter invariants)', () => {
  test('prerequisite invariant: auto-delete stays OFF before any staged flow', () => {
    const mod = require('../src/lib/trashRetention') as {
      TRASH_AUTO_DELETE_ENABLED: boolean;
    };
    expect(mod.TRASH_AUTO_DELETE_ENABLED).toBe(false);
    const dry = require('../src/lib/hardDeleteDryRun') as {
      stagedConfirmationPrerequisitesMet: () => boolean;
    };
    expect(dry.stagedConfirmationPrerequisitesMet()).toBe(true);
  });

  test('full happy chain: dry-run → confirm → fresh check passes but deletionExecutable stays false', () => {
    const report = buildHardDeleteDryRun(
      trashedProject(),
      [versionOf('p1', 'Rev A'), versionOf('p1', 'Rev B')],
      [mediaRef('m1', 'p1')],
      NOW,
    );
    expect(report.trashed).toBe(true);
    expect(report.purgeGatesOpen).toBe(false); // APPROVED ≠ IMPLEMENTED
    let state = stageDryRun(startStagedConfirmation(), report);
    expect(state.phase).toBe('dry-run-ready');
    state = stageConfirm(state, NOW + 1000);
    expect(state.phase).toBe('confirmed-awaiting-fresh-check');
    const verdict = checkFreshReferences(state, {
      currentProject: trashedProject(),
      currentVersions: [versionOf('p1', 'Rev A'), versionOf('p1', 'Rev B')],
      currentMediaRefs: [mediaRef('m1', 'p1')],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: NOW + 2000,
    });
    expect(verdict.ok).toBe(true);
    if (verdict.ok) {
      // The chain is coherent, but purge remains impossible.
      expect(verdict.summary).toContain('tidak ada penghapusan yang dieksekusi');
    }
  });

  test('confirm without dry-run is blocked (no UI shortcut possible)', () => {
    const state = stageConfirm(startStagedConfirmation(), NOW);
    expect(state.phase).toBe('blocked');
    expect(state.blockedReason).toContain('dry-run');
  });

  test('stale confirmation beyond freshness window refuses fresh check', () => {
    const report = buildHardDeleteDryRun(trashedProject(), [versionOf('p1', 'Rev A')], [], NOW);
    let state = stageDryRun(startStagedConfirmation(), report);
    state = stageConfirm(state, NOW);
    const verdict = checkFreshReferences(state, {
      currentProject: trashedProject(),
      currentVersions: [versionOf('p1', 'Rev A')],
      currentMediaRefs: [],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: NOW + CONFIRM_FRESHNESS_WINDOW_MS + 1,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain('kedaluwarsa');
  });

  test('fresh check catches version added after dry-run (fail-closed)', () => {
    const report = buildHardDeleteDryRun(trashedProject(), [versionOf('p1', 'Rev A')], [], NOW);
    let state = stageDryRun(startStagedConfirmation(), report);
    state = stageConfirm(state, NOW + 500);
    const verdict = checkFreshReferences(state, {
      currentProject: trashedProject(),
      currentVersions: [versionOf('p1', 'Rev A'), versionOf('p1', 'Rev B', 'v-new')],
      currentMediaRefs: [],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: NOW + 1000,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain('versi berubah');
  });

  test('fresh check catches project restored out of trash after dry-run', () => {
    const report = buildHardDeleteDryRun(trashedProject(), [versionOf('p1', 'Rev A')], [], NOW);
    let state = stageDryRun(startStagedConfirmation(), report);
    state = stageConfirm(state, NOW + 500);
    const restored = { ...trashedProject(), trashedAt: null };
    const verdict = checkFreshReferences(state, {
      currentProject: restored,
      currentVersions: [versionOf('p1', 'Rev A')],
      currentMediaRefs: [],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: NOW + 1000,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain('dipulihkan');
  });

  test('fresh check catches vanished project', () => {
    const report = buildHardDeleteDryRun(trashedProject(), [versionOf('p1', 'Rev A')], [], NOW);
    let state = stageDryRun(startStagedConfirmation(), report);
    state = stageConfirm(state, NOW + 500);
    const verdict = checkFreshReferences(state, {
      currentProject: null,
      currentVersions: [],
      currentMediaRefs: [],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: NOW + 1000,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain('tidak ada lagi');
  });

  test('fresh check on wrong phase refuses', () => {
    const state: ConfirmationStagedState = { ...startStagedConfirmation(), phase: 'dry-run-ready' };
    const verdict = checkFreshReferences(state, {
      currentProject: trashedProject(),
      currentVersions: [],
      currentMediaRefs: [],
      confirmedReport: buildHardDeleteDryRun(trashedProject(), [], [], NOW),
      confirmedVersionLabels: [],
      confirmedMediaIds: [],
      now: NOW,
    });
    expect(verdict.ok).toBe(false);
  });

  test('dry-run on untrashed project can never enter staged flow', () => {
    const active = { id: 'p2', name: 'Active', trashedAt: null };
    const report = buildHardDeleteDryRun(active, [versionOf('p2', 'Rev A')], [], NOW);
    expect(report.trashed).toBe(false);
    const state = stageDryRun(startStagedConfirmation(), report);
    expect(state.phase).toBe('blocked');
    expect(state.blockedReason).toContain('tidak berada di Sampah');
  });

  test('unreadable project yields refusal-shaped dry-run (fail-closed adapter contract)', () => {
    const report = buildHardDeleteDryRun(null, [], [], NOW);
    expect(report.trashed).toBe(false);
    expect(report.projectId).toBe('(unknown)');
    expect(report.purgeGatesOpen).toBe(false);
  });

  test('cancel resets to idle from any phase', () => {
    const report = buildHardDeleteDryRun(trashedProject(), [], [], NOW);
    const armed = stageDryRun(startStagedConfirmation(), report);
    expect(armed.phase).toBe('dry-run-ready');
    const reset = cancelStagedConfirmation(armed);
    expect(reset.phase).toBe('idle');
    expect(reset.projectId).toBe(null);
  });

  test('media ref changes are caught by fresh check', () => {
    const report = buildHardDeleteDryRun(trashedProject(), [], [mediaRef('m1', 'p1')], NOW);
    let state = stageDryRun(startStagedConfirmation(), report);
    state = stageConfirm(state, NOW + 500);
    const verdict = checkFreshReferences(state, {
      currentProject: trashedProject(),
      currentVersions: [],
      currentMediaRefs: [mediaRef('m2', 'p1')],
      confirmedReport: report,
      confirmedVersionLabels: report.versionLabels,
      confirmedMediaIds: report.mediaIds,
      now: NOW + 1000,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain('referensi media berubah');
  });
});
