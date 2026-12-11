import React, { useCallback, useEffect, useState } from 'react';
import {
  CopyPlus,
  FolderOpen,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  listProjectVersions,
  listProjects,
  listTrashedProjects,
  loadProject,
  renameProject,
  restoreProjectVersion,
  restoreTrashedProject,
  trashProject,
  type ProjectRecordMeta,
  type ProjectVersionRecord,
} from '../lib/projectLibrary';
import { validateProjectSnapshot } from '../lib/projectValidation';
import { subscribeCrossTabEvents } from '../lib/crossTabCoordinator';
import { trashRetentionState } from '../lib/trashRetention';
import { runStagedPreviewFlow, type StagedFlowVerdict } from '../lib/hardDeleteStagedUI';
import type { HardDeleteDryRunReport } from '../lib/hardDeleteDryRun';

/**
 * ProjectsModal — project management dialog (FieldLux "File → Open…" parity).
 * Lists all saved projects from IndexedDB with rename/delete/version-history,
 * and lets the user open, restore a revision, Save As, or start a New Project.
 */

interface ProjectsModalProps {
  open: boolean;
  onClose: () => void;
  onOpenProject: (snapshot: unknown) => void;
  onNewProject: () => void;
  onOpenSample: () => void;
  onSaveAs: () => void;
  onProjectRenamed?: (id: string, newName: string) => void;
  currentProjectId: string;
  hasUnsavedChanges?: boolean;
}

const fmtDate = (ts: number) =>
  new Date(ts).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  onClose,
  onOpenProject,
  onNewProject,
  onOpenSample,
  onSaveAs,
  onProjectRenamed,
  currentProjectId,
  hasUnsavedChanges = false,
}) => {
  const [projects, setProjects] = useState<ProjectRecordMeta[]>([]);
  const [trashedProjects, setTrashedProjects] = useState<
    Array<ProjectRecordMeta & { trashedAt: number }>
  >([]);
  const [view, setView] = useState<'active' | 'trash'>('active');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);

  // A03 slice 5 — staged permanent-deletion PREVIEW (never deletes):
  // dry-run impact report surfaced in the Sampah view for explicit
  // two-step confirmation; the verdict is always deletionExecutable:false.
  const [deletePreviewFor, setDeletePreviewFor] = useState<string | null>(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deletePreviewVerdict, setDeletePreviewVerdict] = useState<StagedFlowVerdict | null>(null);

  // Version history state
  const [historyFor, setHistoryFor] = useState<{ id: string; name: string } | null>(null);
  const [versions, setVersions] = useState<Array<Omit<ProjectVersionRecord, 'snapshot'>>>([]);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  // Unsaved discard confirmation
  const [pendingAction, setPendingAction] = useState<{ label: string; run: () => void } | null>(
    null,
  );

  const refresh = useCallback(() => {
    setBusy(true);
    setErrorMsg(null);
    Promise.allSettled([listProjects(), listTrashedProjects()]).then(([activeRes, trashRes]) => {
      if (activeRes.status === 'fulfilled') {
        setProjects(activeRes.value);
      } else {
        setProjects([]);
        setErrorMsg(
          `Gagal memuat daftar proyek: ${activeRes.reason instanceof Error ? activeRes.reason.message : String(activeRes.reason)}`,
        );
      }
      if (trashRes.status === 'fulfilled') {
        setTrashedProjects(trashRes.value);
      }
      setBusy(false);
    });
  }, []);

  useEffect(() => {
    if (open) {
      setHistoryFor(null);
      setConfirmRestoreId(null);
      setConfirmTrashId(null);
      setDeletePreviewFor(null);
      setDeletePreviewVerdict(null);
      setPendingAction(null);
      setErrorMsg(null);
      setView('active');
      refresh();
      return subscribeCrossTabEvents((ev) => {
        if (ev.kind === 'project-changed' || ev.kind === 'version-changed') {
          refresh();
        }
      });
    }
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (renaming) {
          setRenaming(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, renaming, onClose]);

  if (!open) return null;

  const runWithUnsavedGuard = (label: string, action: () => void) => {
    if (hasUnsavedChanges) {
      setPendingAction({ label, run: action });
    } else {
      action();
    }
  };

  // A03 slice 5 — preview-only staged flow. Step 1: load the dry-run impact
  // report (confirmed=false → preview-only stop). Step 2 (second click):
  // confirmed=true → staged confirmation + fresh reference check; the result
  // NEVER executes deletion (deletionExecutable is always false).
  const openDeletePreview = async (id: string) => {
    setDeletePreviewFor(id);
    setDeletePreviewLoading(true);
    setDeletePreviewVerdict(null);
    try {
      const verdict = await runStagedPreviewFlow(id, false);
      setDeletePreviewVerdict(verdict);
    } catch (err) {
      setDeletePreviewVerdict({
        ok: false,
        deletionExecutable: false,
        reason: `A03: pratinjau gagal: ${err instanceof Error ? err.message : String(err)}`,
        report: null,
      });
    } finally {
      setDeletePreviewLoading(false);
    }
  };

  const confirmDeletePreview = async (id: string) => {
    setDeletePreviewLoading(true);
    try {
      const verdict = await runStagedPreviewFlow(id, true);
      setDeletePreviewVerdict(verdict);
    } catch (err) {
      setDeletePreviewVerdict({
        ok: false,
        deletionExecutable: false,
        reason: `A03: konfirmasi gagal (fail-closed): ${err instanceof Error ? err.message : String(err)}`,
        report: null,
      });
    } finally {
      setDeletePreviewLoading(false);
    }
  };

  const handleOpen = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const rec = await loadProject(id);
      if (!rec) {
        setErrorMsg(`Proyek "${id}" tidak ditemukan di penyimpanan.`);
        return;
      }
      const check = validateProjectSnapshot(rec.snapshot);
      if (!check.ok) {
        setErrorMsg(`Snapshot proyek rusak (${check.reason}). Proyek aktif tidak diubah.`);
        return;
      }
      onOpenProject(rec.snapshot);
      onClose();
    } catch (err) {
      setErrorMsg(
        `Gagal membuka proyek: ${err instanceof Error ? err.message : String(err)}. Proyek aktif tidak diubah.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const openHistory = async (id: string, name: string) => {
    setBusy(true);
    setErrorMsg(null);
    setConfirmRestoreId(null);
    try {
      const list = await listProjectVersions(id);
      setVersions(list);
      setHistoryFor({ id, name });
    } catch (err) {
      setErrorMsg(`Gagal memuat riwayat versi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!historyFor) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await restoreProjectVersion(historyFor.id, versionId);
      onOpenProject(res.project.snapshot);
      onClose();
    } catch (err) {
      setErrorMsg(
        `Gagal memulihkan versi: ${err instanceof Error ? err.message : String(err)}. Proyek aktif tidak diubah.`,
      );
    } finally {
      setBusy(false);
      setConfirmRestoreId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Projects"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15171C] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F6FA]">
              <FolderOpen className="h-4 w-4 text-[#FF7849]" aria-hidden="true" />
              {historyFor ? `Version History — ${historyFor.name}` : 'Projects'}
            </h2>
            <p className="text-[11px] text-[#A6ABB8]">
              {historyFor
                ? 'Pilih versi untuk dipulihkan. Restore membuat versi baru tanpa menimpa sejarah.'
                : 'Proyek PrismLux tersimpan permanen di browser (IndexedDB) — buka, ganti nama, riwayat versi, atau hapus.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close projects dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] px-4 py-3">
          {historyFor ? (
            <button
              type="button"
              onClick={() => {
                setHistoryFor(null);
                setConfirmRestoreId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1F222A] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.1]"
            >
              ← Kembali ke Daftar Proyek
            </button>
          ) : (
            <>
              <div className="flex rounded-md border border-white/[0.08] bg-[#0C0D10] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setView('active')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    view === 'active'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Aktif ({projects.length})
                </button>
                <button
                  type="button"
                  onClick={() => setView('trash')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    view === 'trash'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sampah ({trashedProjects.length})
                </button>
              </div>
              {view === 'active' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      runWithUnsavedGuard('buat New Project', () => {
                        onNewProject();
                        onClose();
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7849] px-3 py-2 text-xs font-semibold text-[#0C0D10] hover:bg-[#ff8a61]"
                  >
                    <Plus className="h-4 w-4" /> New Project
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSaveAs();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1F222A] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.1]"
                    title="Simpan salinan proyek aktif dengan ID dan nama baru (Ctrl+Shift+S)"
                  >
                    <CopyPlus className="h-3.5 w-3.5 text-cyan-400" /> Save As…
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runWithUnsavedGuard('buka Sample: Magic Splash', () => {
                        onOpenSample();
                        onClose();
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1F222A] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.1]"
                    title="Open the bundled Magic Splash sample as an editable project"
                  >
                    <FolderOpen className="h-4 w-4" /> Open Sample: Magic Splash
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="Refresh project list"
                onClick={refresh}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1F222A] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.1]"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </>
          )}
        </div>

        {errorMsg && (
          <div className="border-b border-rose-500/40 bg-rose-950/50 px-4 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {pendingAction && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-500/40 bg-amber-950/50 px-4 py-2.5 text-xs text-amber-200">
            <span>Perubahan proyek saat ini belum disimpan. Tetap lanjut {pendingAction.label}?</span>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const act = pendingAction.run;
                  setPendingAction(null);
                  act();
                }}
                className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
              >
                Lanjutkan
              </button>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="rounded bg-[#1F222A] px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/[0.1]"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {busy && <p className="py-6 text-center text-sm text-slate-400">Memuat…</p>}

          {!busy && historyFor && (
            <>
              {versions.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Belum ada riwayat versi tersimpan untuk proyek ini. Tekan{' '}
                  <strong>Ctrl+S</strong> untuk menyimpan versi baru.
                </p>
              ) : (
                <ul className="space-y-2">
                  {versions.map((v, idx) => (
                    <li
                      key={v.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#1F222A] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-white">
                          {v.label}
                          {idx === 0 && (
                            <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                              TERBARU
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {fmtDate(v.savedAt)}
                          {v.summary ? ` · ${v.summary}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {confirmRestoreId === v.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                runWithUnsavedGuard(`restore versi "${v.label}"`, () => {
                                  void handleRestoreVersion(v.id);
                                })
                              }
                              className="rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
                            >
                              Konfirmasi Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreId(null)}
                              className="rounded bg-[#1F222A] px-2 py-1 text-[11px] text-slate-300"
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreId(v.id)}
                            className="inline-flex items-center gap-1 rounded bg-[#1F222A] px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-white/[0.1]"
                          >
                            <RotateCcw className="h-3 w-3" /> Restore
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {!busy && !historyFor && view === 'active' && projects.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500">
              Belum ada proyek tersimpan. Gunakan <strong>Save (Ctrl+S)</strong> di TopBar untuk
              menyimpan proyek saat ini, atau mulai <strong>New Project</strong>.
            </p>
          )}

          {!busy && !historyFor && view === 'trash' && trashedProjects.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500">
              Sampah proyek kosong. Proyek yang dipindah ke Sampah tetap menyimpan riwayat versi dan
              dapat dipulihkan di sini; penghapusan permanen menunggu kebijakan retensi.
            </p>
          )}

          {!busy && !historyFor && view === 'trash' && trashedProjects.length > 0 && (
            <ul className="space-y-2">
              {trashedProjects.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-[#171106] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">{p.name}</p>
                    <p className="text-[10px] text-slate-400">
                      Di-Sampah {fmtDate(p.trashedAt)} · riwayat versi & referensi media tetap
                      dilindungi
                    </p>
                    <p className="mt-0.5 text-[10px] font-medium text-amber-300">
                      {(() => {
                        const r = trashRetentionState(p.trashedAt);
                        return r.windowElapsed
                          ? 'Retensi 30 hari terlewati — penghapusan permanen tetap nonaktif (gerbang A03).'
                          : `Hitung mundur retensi: ${r.daysRemaining} hari tersisa (penghapusan otomatis dimatikan).`;
                      })()}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Restore project ${p.name} from trash`}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600/90 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    onClick={async () => {
                      try {
                        const ok = await restoreTrashedProject(p.id);
                        if (!ok) {
                          setErrorMsg(`Proyek "${p.name}" tidak ada di Sampah.`);
                        }
                      } catch (err) {
                        setErrorMsg(
                          `Gagal memulihkan "${p.name}": ${err instanceof Error ? err.message : String(err)}`,
                        );
                      }
                      refresh();
                    }}
                  >
                    <RotateCcw className="h-3 w-3" /> Pulihkan
                  </button>
                  <button
                    type="button"
                    aria-label={`Preview permanent-deletion impact for ${p.name} (dry-run only, does not delete)`}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/50 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-950/40"
                    onClick={() => {
                      if (deletePreviewFor === p.id) {
                        setDeletePreviewFor(null);
                        setDeletePreviewVerdict(null);
                      } else {
                        void openDeletePreview(p.id);
                      }
                    }}
                  >
                    <Trash2 className="h-3 w-3" /> Pratinjau Hapus
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* A03 slice 5 — staged confirmation preview panel (PREVIEW-ONLY).
              Renders the dry-run impact report and the staged verdict; even a
              fully confirmed, fresh-checked pass never deletes anything. */}
          {view === 'trash' && deletePreviewFor && (
            <div
              className="rounded-lg border border-rose-500/40 bg-rose-950/20 px-3 py-3"
              data-testid="a03-delete-preview"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-rose-200">
                  Pratinjau penghapusan permanen (dry-run, tidak menghapus apa pun)
                </p>
                <button
                  type="button"
                  aria-label="Tutup pratinjau penghapusan"
                  className="text-[11px] text-slate-400 hover:text-white"
                  onClick={() => {
                    setDeletePreviewFor(null);
                    setDeletePreviewVerdict(null);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {deletePreviewLoading && (
                <p className="mt-2 text-[11px] text-slate-300">Memuat dry-run…</p>
              )}
              {!deletePreviewLoading && deletePreviewVerdict && (
                <div className="mt-2 space-y-2">
                  {!deletePreviewVerdict.ok ? (
                    <p className="text-[11px] font-medium text-amber-300">
                      {deletePreviewVerdict.reason}
                    </p>
                  ) : null}
                  {deletePreviewVerdict.report ? (
                    <ul className="space-y-1 text-[11px] text-slate-300">
                      <li>Proyek: {deletePreviewVerdict.report.projectName}</li>
                      <li>Soft-trashed: {deletePreviewVerdict.report.trashed ? 'ya' : 'tidak'}</li>
                      <li>Snapshot versi yang akan hilang: {deletePreviewVerdict.report.versionCount}</li>
                      <li>Referensi media yang akan yatim: {deletePreviewVerdict.report.mediaRefCount}</li>
                      <li>Gerbang purge terbuka: {deletePreviewVerdict.report.purgeGatesOpen ? 'ya' : 'tidak (A03 fail-closed)'}</li>
                      {deletePreviewVerdict.report.missingGates.length > 0 && (
                        <li>Gerbang belum terpenuhi: {deletePreviewVerdict.report.missingGates.join(', ')}</li>
                      )}
                      <li>{deletePreviewVerdict.report.impactSummary}</li>
                    </ul>
                  ) : null}
                  {deletePreviewVerdict.ok && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="rounded bg-rose-700/90 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-600"
                        disabled={deletePreviewLoading}
                        onClick={() => void confirmDeletePreview(deletePreviewFor)}
                      >
                        Konfirmasi (langkah 2 — fresh check)
                      </button>
                      <span className="text-[10px] text-slate-400">
                        Konfirmasi hanya menjalankan fresh-check; penghapusan tetap nonaktif.
                      </span>
                    </div>
                  )}
                  {deletePreviewVerdict.ok && (
                    <p className="text-[11px] font-medium text-emerald-300">
                      {deletePreviewVerdict.summary}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {!busy && !historyFor && view === 'active' && projects.length > 0 && (
            <ul className="space-y-2">
              {projects.map((p) => (
                <li
                  key={p.id}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                    p.id === currentProjectId
                      ? 'border-cyan-500/50 bg-cyan-950/20'
                      : 'border-white/[0.08] bg-[#1F222A]'
                  }`}
                >
                  {renaming === p.id ? (
                    <form
                      className="flex min-w-0 flex-1 items-center gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await renameProject(p.id, renameValue);
                          onProjectRenamed?.(p.id, renameValue.trim());
                          setRenaming(null);
                          refresh();
                        } catch (err) {
                          setErrorMsg(
                            `Gagal mengganti nama: ${err instanceof Error ? err.message : String(err)}`,
                          );
                        }
                      }}
                    >
                      <input
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        autoFocus
                        maxLength={500}
                        aria-label="New project name"
                        className="min-w-0 flex-1 rounded border border-slate-600 bg-[#0C0D10] px-2 py-1 text-xs text-white"
                      />
                      <button
                        type="submit"
                        className="rounded bg-[#FF7849] px-2 py-1 text-[11px] font-semibold text-[#0C0D10]"
                      >
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenaming(null)}
                        className="rounded bg-[#1F222A] px-2 py-1 text-[11px] text-slate-300"
                      >
                        Batal
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-white">
                          {p.name}
                          {p.id === currentProjectId && (
                            <span className="ml-2 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-300">
                              AKTIF
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          Diperbarui {fmtDate(p.updatedAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Open project ${p.name}`}
                          className="rounded bg-[#1F222A] px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-white/[0.1]"
                          onClick={() =>
                            runWithUnsavedGuard(`buka "${p.name}"`, () => handleOpen(p.id))
                          }
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          aria-label={`Version history for ${p.name}`}
                          title="Riwayat versi & Restore"
                          className="rounded p-1.5 text-slate-400 hover:bg-[#1F222A] hover:text-cyan-300"
                          onClick={() => openHistory(p.id, p.name)}
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Rename project ${p.name}`}
                          className="rounded p-1.5 text-slate-400 hover:bg-[#1F222A] hover:text-white"
                          onClick={() => {
                            setRenaming(p.id);
                            setRenameValue(p.name);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {confirmTrashId === p.id ? (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await trashProject(p.id);
                                } catch (err) {
                                  setErrorMsg(
                                    `Gagal memindahkan "${p.name}" ke Sampah: ${err instanceof Error ? err.message : String(err)}`,
                                  );
                                }
                                setConfirmTrashId(null);
                                refresh();
                              }}
                              className="rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
                            >
                              Ke Sampah
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmTrashId(null)}
                              className="rounded bg-[#1F222A] px-2 py-1 text-[11px] text-slate-300"
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Move project ${p.name} to trash`}
                            title="Pindahkan ke Sampah — riwayat versi tetap dilindungi, dapat dipulihkan dari tab Sampah (penghapusan permanen menunggu kebijakan retensi)"
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                            onClick={() => setConfirmTrashId(p.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
