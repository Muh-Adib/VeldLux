/**
 * A03 slice 3 — hard-delete dry-run report + staged confirmation (pure).
 *
 * Owner decision A03 (2026-12-05): manual permanent deletion only after
 * dry-run, explicit staged confirmation, fresh reference checks and
 * fail-closed behavior. This module computes the dry-run report and drives a
 * staged confirmation state machine. It performs NO I/O and NEVER deletes
 * anything — even a fully-confirmed, fresh run only yields a report summary;
 * the actual purge remains blocked by HARD_DELETE_PRECONDITIONS in
 * hardDeleteGate.ts until every gate is independently reviewed and enabled.
 *
 * All downstream consumers (UI confirmation dialog, future purge executor)
 * must read from here so the dry-run shape and the confirmation freshness
 * rules live in exactly one place.
 */

import {
  HARD_DELETE_PRECONDITIONS,
  type PermanentDeletionRequest,
} from './hardDeleteGate';
import {
  TRASH_AUTO_DELETE_ENABLED,
  trashRetentionState,
  type TrashRetentionState,
} from './trashRetention';

/** Synthetic/preview shape of one project about to be inspected. */
export interface DryRunProjectInput {
  id: string;
  name: string;
  trashedAt: number | null | undefined;
}

/** Preview of an immutable version record that would be destroyed. */
export interface DryRunVersionInput {
  id: string;
  projectId: string;
  label: string;
  savedAt: number;
}

/** Preview of a media reference that points into the project. */
export interface DryRunMediaRefInput {
  mediaId: string;
  projectId: string;
}

export interface HardDeleteDryRunReport {
  projectId: string;
  projectName: string;
  /** Epoch ms the dry-run was computed at (freshness reference). */
  computedAt: number;
  /** True when the project record exists and is soft-trashed. */
  trashed: boolean;
  retention: TrashRetentionState | null;
  /** Number of immutable version snapshots that would be destroyed. */
  versionCount: number;
  versionLabels: string[];
  /** Media references that would be orphaned by a purge. */
  mediaRefCount: number;
  mediaIds: string[];
  /**
   * Human-readable preview of what a purge would affect. Informational
   * only; presence of this report is never permission to delete.
   */
  impactSummary: string;
  /**
   * Whether the gate chain currently allows a purge to proceed at all.
   * Always false today (A03 fail-closed); see hardDeleteGate.ts.
   */
  purgeGatesOpen: boolean;
  missingGates: string[];
}

/**
 * Build a dry-run report for a hypothetical permanent deletion. Pure:
 * callers pass already-read records; this function never opens storage and
 * never mutates anything. Fail-closed: a missing/unreadable project yields
 * a refusal-shaped report (`trashed: false`) rather than an optimistic one.
 */
export function buildHardDeleteDryRun(
  project: DryRunProjectInput | null | undefined,
  versions: readonly DryRunVersionInput[],
  mediaRefs: readonly DryRunMediaRefInput[],
  now: number = Date.now(),
): HardDeleteDryRunReport {
  const missingGates = HARD_DELETE_PRECONDITIONS.filter((g) => !g.enabled).map((g) => g.id);
  if (!project) {
    return {
      projectId: '(unknown)',
      projectName: '(unknown)',
      computedAt: now,
      trashed: false,
      retention: null,
      versionCount: 0,
      versionLabels: [],
      mediaRefCount: 0,
      mediaIds: [],
      impactSummary:
        'A03 dry-run: proyek tidak ditemukan/tidak dapat dibaca. Purge tidak dapat dilanjutkan (fail-closed).',
      purgeGatesOpen: false,
      missingGates,
    };
  }
  const projectVersions = versions.filter((v) => v.projectId === project.id);
  const refs = mediaRefs.filter((r) => r.projectId === project.id);
  const trashed = project.trashedAt != null;
  const retention = trashed ? trashRetentionState(project.trashedAt as number, now) : null;
  const impact = trashed
    ? `A03 dry-run: purge "${project.name}" akan menghapus permanen ${projectVersions.length} versi ` +
      `immutable dan melepas ${refs.length} referensi media. Penghapusan otomatis dimatikan; ` +
      `aksi manual membutuhkan seluruh gerbang A03 + konfirmasi bertahap.`
    : `A03 dry-run: proyek "${project.name}" tidak berada di Sampah; purge tidak berlaku.`;
  return {
    projectId: project.id,
    projectName: project.name,
    computedAt: now,
    trashed,
    retention,
    versionCount: projectVersions.length,
    versionLabels: projectVersions.map((v) => v.label),
    mediaRefCount: refs.length,
    mediaIds: refs.map((r) => r.mediaId),
    impactSummary: impact,
    purgeGatesOpen: missingGates.length === 0,
    missingGates,
  };
}

// ---------------------------------------------------------------------------
// Staged confirmation state machine (pure)
// ---------------------------------------------------------------------------

export type ConfirmationPhase =
  | 'idle'
  | 'dry-run-ready'
  | 'armed-awaiting-confirm'
  | 'confirmed-awaiting-fresh-check'
  | 'blocked';

export interface ConfirmationStagedState {
  phase: ConfirmationPhase;
  projectId: string | null;
  /** Epoch ms of the dry-run the user confirmed against. */
  dryRunAt: number | null;
  /** Epoch ms of the explicit user confirmation (phase 2). */
  confirmedAt: number | null;
  /** Human-readable reason when phase is 'blocked'. */
  blockedReason: string | null;
}

/**
 * A03 invariant test helper: the auto-delete flag must stay OFF and the
 * gate chain must stay closed for this machine to ever be constructed.
 */
export function stagedConfirmationPrerequisitesMet(): boolean {
  return !TRASH_AUTO_DELETE_ENABLED;
}

export function startStagedConfirmation(): ConfirmationStagedState {
  return { phase: 'idle', projectId: null, dryRunAt: null, confirmedAt: null, blockedReason: null };
}

/**
 * Stage 1: attach a dry-run report. Refuses (blocked) unless the project is
 * actually trashed — an untrashed or unknown project can never enter the
 * confirmation flow.
 */
export function stageDryRun(
  state: ConfirmationStagedState,
  report: HardDeleteDryRunReport,
): ConfirmationStagedState {
  if (state.phase !== 'idle') {
    return blocked(state, 'stageDryRun: flow sudah berjalan; mulai ulang dari idle.');
  }
  if (!report.trashed) {
    return blocked(state, 'A03: dry-run menolak — proyek tidak berada di Sampah.');
  }
  return {
    phase: 'dry-run-ready',
    projectId: report.projectId,
    dryRunAt: report.computedAt,
    confirmedAt: null,
    blockedReason: null,
  };
}

/** Stage 2: explicit user confirmation (staged, not single-click). */
export function stageConfirm(
  state: ConfirmationStagedState,
  now: number = Date.now(),
): ConfirmationStagedState {
  if (state.phase !== 'dry-run-ready') {
    return blocked(state, 'A03: konfirmasi hanya sah setelah dry-run terlampir.');
  }
  return { ...state, phase: 'confirmed-awaiting-fresh-check', confirmedAt: now };
}

/**
 * Stage 3 (execution-time fresh reference check). The caller re-reads the
 * CURRENT records right before a hypothetical purge; this function compares
 * them to the confirmed dry-run. Fail-closed: any mismatch (project gone,
 * un-trashed, versions changed, media refs changed) or stale elapsed
 * confirm window refuses with an A03 reason. Even on success the result
 * NEVER executes deletion — it only says the confirmation chain is coherent;
 * the purge itself remains gated by hardDeleteGate.ts.
 */
export const CONFIRM_FRESHNESS_WINDOW_MS = 60_000;

export interface FreshReferenceCheckInput {
  /** Project record re-read NOW, or null if it vanished. */
  currentProject: DryRunProjectInput | null | undefined;
  /** Version records re-read NOW. */
  currentVersions: readonly DryRunVersionInput[];
  /** Media references re-read NOW. */
  currentMediaRefs: readonly DryRunMediaRefInput[];
  /** The report the user confirmed against. */
  confirmedReport: HardDeleteDryRunReport;
  /** Version counts/labels only (dry-run omitted by callers by design). */
  confirmedVersionLabels: readonly string[];
  confirmedMediaIds: readonly string[];
  now: number;
}

export function checkFreshReferences(
  state: ConfirmationStagedState,
  input: FreshReferenceCheckInput,
): { ok: true; summary: string } | { ok: false; reason: string } {
  if (state.phase !== 'confirmed-awaiting-fresh-check') {
    return { ok: false, reason: 'A03: fresh check hanya sah pada fase confirmed-awaiting-fresh-check.' };
  }
  if (state.confirmedAt == null || input.now - state.confirmedAt > CONFIRM_FRESHNESS_WINDOW_MS) {
    return { ok: false, reason: 'A03: konfirmasi kedaluwarsa (>60s); mulai ulang dry-run.' };
  }
  const cur = input.currentProject;
  if (!cur || cur.id !== state.projectId) {
    return { ok: false, reason: 'A03 fresh check: proyek tidak ada lagi atau ID berubah — tolak (fail-closed).' };
  }
  if (cur.trashedAt == null) {
    return { ok: false, reason: 'A03 fresh check: proyek sudah dipulihkan dari Sampah — tolak.' };
  }
  const curVersionLabels = input.currentVersions
    .filter((v) => v.projectId === cur.id)
    .map((v) => v.label);
  if (
    curVersionLabels.length !== input.confirmedVersionLabels.length ||
    curVersionLabels.some((l, i) => l !== input.confirmedVersionLabels[i])
  ) {
    return { ok: false, reason: 'A03 fresh check: versi berubah sejak dry-run — tolak (fail-closed).' };
  }
  const curMediaIds = input.currentMediaRefs
    .filter((r) => r.projectId === cur.id)
    .map((r) => r.mediaId);
  if (
    curMediaIds.length !== input.confirmedMediaIds.length ||
    curMediaIds.some((m, i) => m !== input.confirmedMediaIds[i])
  ) {
    return { ok: false, reason: 'A03 fresh check: referensi media berubah sejak dry-run — tolak (fail-closed).' };
  }
  return {
    ok: true,
    summary:
      'A03 fresh check lulus: rantai konfirmasi koheren. Purge tetap menunggu gerbang ' +
      'hardDeleteGate (APPROVED ≠ IMPLEMENTED); tidak ada penghapusan yang dieksekusi.',
  };
}

/** Reset/cancel the staged flow at any point. */
export function cancelStagedConfirmation(_state: ConfirmationStagedState): ConfirmationStagedState {
  return startStagedConfirmation();
}

/** An explicit PermanentDeletionRequest shape kept for type-alignment. */
export type { PermanentDeletionRequest };

function blocked(state: ConfirmationStagedState, reason: string): ConfirmationStagedState {
  return { ...state, phase: 'blocked', blockedReason: reason };
}
