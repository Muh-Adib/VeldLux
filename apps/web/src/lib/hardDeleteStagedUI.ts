/**
 * A03 slice 4 — UI wiring for the staged confirmation dry-run preview.
 *
 * Owner decision A03 (2026-12-05): manual permanent deletion only after a
 * dry-run impact preview, explicit staged confirmation and fresh reference
 * checks — fail-closed. This adapter glues the pure state machine
 * (hardDeleteDryRun.ts) to async library reads. It NEVER deletes:
 *   - Even a fully-confirmed, fresh-checked flow only ever produces a
 *     `StagedFlowVerdict` with `deletionExecutable: false`.
 *   - The purge itself stays blocked by HARD_DELETE_PRECONDITIONS
 *     (hardDeleteGate.ts): APPROVED ≠ IMPLEMENTED.
 *
 * The staged UI flow is PREVIEW-ONLY: it surfaces the same impact report a
 * future purge executor would consume, so reviewers can verify the chain
 * before any gate is enabled.
 */

import {
  buildHardDeleteDryRun,
  cancelStagedConfirmation,
  checkFreshReferences,
  CONFIRM_FRESHNESS_WINDOW_MS,
  stageConfirm,
  stageDryRun,
  startStagedConfirmation,
  type ConfirmationStagedState,
  type DryRunMediaRefInput,
  type DryRunProjectInput,
  type DryRunVersionInput,
  type HardDeleteDryRunReport,
} from './hardDeleteDryRun';
import { collectProjectMediaReferences } from '@veldlux/core';
import {
  listProjectVersions,
  loadProject,
  type ProjectRecord,
} from './projectLibrary';
import { listMediaAssets } from './mediaLibrary';

/**
 * The trashed-project record the Sampah view already has in hand, plus the
 * same shape `listTrashedProjects` returns.
 */
export type TrashedProjectMeta = ProjectRecord & { trashedAt: number };

/** Read the current records for dry-run inputs. Never mutates anything. */
export async function readDryRunInputs(
  projectId: string,
): Promise<{
  project: DryRunProjectInput | null;
  versions: DryRunVersionInput[];
  mediaRefs: DryRunMediaRefInput[];
} | null> {
  try {
    const rec: ProjectRecord | null = await loadProject(projectId);
    if (!rec) return null;
    const versions = await listProjectVersions(projectId);
    const mediaAssets = await listMediaAssets();
    const assetIds = new Set(mediaAssets.map((a) => a.id));
    const mediaRefs = collectProjectMediaReferences(rec.snapshot, 'current-project', {
      projectId: rec.id,
      projectName: rec.name,
    })
      .filter((ref) => typeof ref.assetId === 'string')
      .map((ref) => ({ mediaId: ref.assetId, projectId: rec.id }))
      .filter((ref) => assetIds.has(ref.mediaId));
    return {
      project: { id: rec.id, name: rec.name, trashedAt: rec.trashedAt ?? null },
      versions: versions.map((v) => ({
        id: v.id,
        projectId: v.projectId,
        label: v.label,
        savedAt: v.savedAt,
      })),
      mediaRefs,
    };
  } catch {
    // Fail-closed: any read failure yields "unknown project" (no dry-run).
    return null;
  }
}

/** Build a dry-run report from live records; null project = refusal shape. */
export async function buildLiveDryRunReport(
  projectId: string,
  now: number = Date.now(),
): Promise<HardDeleteDryRunReport> {
  const inputs = await readDryRunInputs(projectId);
  if (!inputs) {
    return buildHardDeleteDryRun(null, [], [], now);
  }
  return buildHardDeleteDryRun(inputs.project, inputs.versions, inputs.mediaRefs, now);
}

export type StagedFlowVerdict =
  | {
      ok: true;
      /** Always false today — purge is gated by hardDeleteGate.ts. */
      deletionExecutable: false;
      summary: string;
      report: HardDeleteDryRunReport;
    }
  | {
      ok: false;
      deletionExecutable: false;
      reason: string;
      report: HardDeleteDryRunReport | null;
    };

/**
 * Full staged preview flow (preview-only, never deletes):
 *  1. dry-run from live records → staged attach,
 *  2. explicit confirmation (caller passes `confirmed: true` from a second
 *     user action — a single click must never reach this point),
 *  3. fresh reference check against re-read records inside the 60 s window.
 */
export async function runStagedPreviewFlow(
  projectId: string,
  confirmed: boolean,
  now: number = Date.now(),
): Promise<StagedFlowVerdict> {
  let state: ConfirmationStagedState = startStagedConfirmation();
  const inputs = await readDryRunInputs(projectId);
  if (!inputs) {
    return {
      ok: false,
      deletionExecutable: false,
      reason: 'A03: proyek tidak dapat dibaca; dry-run ditolak (fail-closed).',
      report: null,
    };
  }
  const report = buildHardDeleteDryRun(
    inputs.project,
    inputs.versions,
    inputs.mediaRefs,
    now,
  );
  state = stageDryRun(state, report);
  if (state.phase === 'blocked') {
    return {
      ok: false,
      deletionExecutable: false,
      reason: state.blockedReason ?? 'A03: dry-run ditolak.',
      report,
    };
  }
  if (!confirmed) {
    // Preview-only stop: the user has not confirmed yet. No deletion either
    // way; the UI shows the impact report and asks for explicit confirmation.
    return {
      ok: true,
      deletionExecutable: false,
      summary: `${report.impactSummary} Konfirmasi eksplisit diperlukan sebelum fresh check.`,
      report,
    };
  }
  state = stageConfirm(state, now);
  if (state.phase === 'blocked') {
    return {
      ok: false,
      deletionExecutable: false,
      reason: state.blockedReason ?? 'A03: konfirmasi ditolak.',
      report,
    };
  }
  // Fresh reference check: re-read CURRENT records right now.
  const fresh = await readDryRunInputs(projectId);
  const verdict = checkFreshReferences(state, {
    currentProject: fresh?.project ?? null,
    currentVersions: fresh?.versions ?? [],
    currentMediaRefs: fresh?.mediaRefs ?? [],
    confirmedReport: report,
    confirmedVersionLabels: report.versionLabels,
    confirmedMediaIds: report.mediaIds,
    now,
  });
  if (!verdict.ok) {
    return { ok: false, deletionExecutable: false, reason: verdict.reason, report };
  }
  return {
    ok: true,
    deletionExecutable: false,
    summary: verdict.summary,
    report,
  };
}

export {
  cancelStagedConfirmation,
  CONFIRM_FRESHNESS_WINDOW_MS,
  startStagedConfirmation,
  stageConfirm,
  stageDryRun,
};
