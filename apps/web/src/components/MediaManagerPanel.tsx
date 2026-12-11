import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Film,
  HardDrive,
  Image as ImageIcon,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  collectAllMediaReferences,
  findMissingMediaGroups,
  findMissingMediaProjectors,
  isIndependentProjector,
  toMediaLibraryRef,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  deleteMediaAsset,
  listMediaAssets,
  listTrashedMediaAssets,
  restoreMediaAsset,
  saveMediaAsset,
  type MediaAssetMeta,
} from '../lib/mediaLibrary';
import { listAllProjectVersionSnapshots, listSavedProjectSnapshots } from '../lib/projectLibrary';
import { readLocalDraftStatus, verifyAndDeleteMediaAsset } from '../lib/mediaDeleteGuard';
import { readActiveOtherTabs, subscribeCrossTabEvents } from '../lib/crossTabCoordinator';
import { invalidateMediaTexture } from '../lib/videoTexture';

/**
 * MediaManagerPanel — centralized media library for VeldLux Studio.
 * Stores uploads in IndexedDB (persistent local storage across reloads),
 * checks project/draft/history/saved-project references before soft-delete,
 * provides Active/Trash tabs with restore (retaining ID + Blob), and
 * surfaces quota/storage errors with retry without clobbering assignments.
 */

interface MediaManagerPanelProps {
  open: boolean;
  onClose: () => void;
  currentProject: VeldLuxProject;
  undoSnapshots: VeldLuxProject[];
  getLatestProjectState?: () => {
    currentProject: VeldLuxProject;
    undoSnapshots: VeldLuxProject[];
  };
  localDraftKey: string;
  groups: Array<{ id: string; name: string; mediaUrl?: string; mediaName?: string }>;
  projectors?: Array<{ id: string; name: string; groupId?: string }>;
  onAssign: (groupId: string, url: string, name: string, kind: 'video' | 'image') => void;
  onAssignProjector?: (projectorId: string, url: string, name: string, kind: 'video' | 'image') => void;
  onResetGroupMedia?: (groupId: string) => void;
}

const fmtSize = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

const fmtDate = (ts: number) =>
  new Date(ts).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });

export const MediaManagerPanel: React.FC<MediaManagerPanelProps> = ({
  open,
  onClose,
  currentProject,
  undoSnapshots,
  getLatestProjectState,
  localDraftKey,
  groups,
  projectors = [],
  onAssign,
  onAssignProjector,
  onResetGroupMedia,
}) => {
  const [tab, setTab] = useState<'active' | 'trash'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [assets, setAssets] = useState<MediaAssetMeta[]>([]);
  const [trashedAssets, setTrashedAssets] = useState<MediaAssetMeta[]>([]);
  const [savedProjects, setSavedProjects] = useState<
    Array<{ id: string; name: string; snapshot: unknown }>
  >([]);
  const [versionSnapshots, setVersionSnapshots] = useState<
    Array<{ id: string; projectId: string; label?: string; snapshot: unknown }>
  >([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [hasLoadedAssets, setHasLoadedAssets] = useState(false);
  const [libraryLoadError, setLibraryLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [quota, setQuota] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const mutatingRef = useRef(false);

  const refresh = useCallback(() => {
    setLoadingAssets(true);
    setLibraryLoadError(null);
    Promise.allSettled([
      listMediaAssets(),
      listTrashedMediaAssets(),
      listSavedProjectSnapshots(),
      listAllProjectVersionSnapshots(),
    ]).then(([assetsRes, trashRes, savedRes, versionsRes]) => {
      if (assetsRes.status === 'fulfilled') {
        setAssets(assetsRes.value);
        setHasLoadedAssets(true);
      } else {
        setAssets([]);
        setHasLoadedAssets(false);
        setLibraryLoadError(
          `Gagal memuat Media Library: ${assetsRes.reason instanceof Error ? assetsRes.reason.message : String(assetsRes.reason)}`,
        );
      }
      if (trashRes.status === 'fulfilled') {
        setTrashedAssets(trashRes.value);
      }
      if (savedRes.status === 'fulfilled') {
        setSavedProjects(savedRes.value);
      }
      if (versionsRes.status === 'fulfilled') {
        setVersionSnapshots(versionsRes.value);
      }
      setLoadingAssets(false);
    });
    navigator.storage?.estimate?.().then((e) => {
      if (e.quota) setQuota(`${fmtSize(e.usage ?? 0)} / ${fmtSize(e.quota)}`);
    });
  }, []);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setAssigning(null);
      setConfirmTrashId(null);
      refresh();
      return subscribeCrossTabEvents((ev) => {
        if (ev.kind === 'media-changed' && ev.assetId) {
          invalidateMediaTexture(toMediaLibraryRef(ev.assetId));
        }
        refresh();
      });
    } else {
      setHasLoadedAssets(false);
    }
  }, [open, refresh]);

  const activeAndSavedRefs = useMemo(() => {
    const draftRes = readLocalDraftStatus(
      typeof window !== 'undefined' ? window.localStorage : null,
      localDraftKey,
    );
    const otherTabs = readActiveOtherTabs();
    const refs = collectAllMediaReferences({
      currentProject,
      undoSnapshots,
      savedProjects,
      versionSnapshots,
      otherTabProjects: otherTabs.ok
        ? otherTabs.tabs.map((t) => ({
            tabId: t.tabId,
            projectId: t.projectId,
            projectName: t.projectName,
            snapshot: t.snapshot,
          }))
        : [],
      localDraft: draftRes.status === 'ok' ? draftRes.draft : null,
    });
    return new Set(refs.map((r) => r.assetId));
  }, [open, currentProject, undoSnapshots, savedProjects, versionSnapshots, localDraftKey]);

  const missingGroups = useMemo(
    () => findMissingMediaGroups(currentProject, new Set(assets.map((a) => a.id))),
    [currentProject, assets],
  );
  const missingProjectors = useMemo(
    () => findMissingMediaProjectors(currentProject, new Set(assets.map((a) => a.id))),
    [currentProject, assets],
  );

  const filteredList = useMemo(() => {
    const list = tab === 'active' ? assets : trashedAssets;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((a) => a.name.toLowerCase().includes(q) || a.kind.toLowerCase().includes(q));
  }, [tab, assets, trashedAssets, searchQuery]);

  if (!open) return null;

  const uploadFileList = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setErrorMsg(null);
    const stillFailed: File[] = [];
    const errors: string[] = [];
    for (const f of files) {
      try {
        await saveMediaAsset(f);
      } catch (err) {
        stillFailed.push(f);
        errors.push(`"${f.name}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    setFailedFiles(stillFailed);
    if (errors.length > 0) {
      setErrorMsg(`Gagal menyimpan media (${errors.join('; ')})`);
    }
    setBusy(false);
    refresh();
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    await uploadFileList(Array.from(files));
  };

  const handleDelete = async (asset: MediaAssetMeta) => {
    if (mutatingRef.current) return;
    mutatingRef.current = true;
    setDeletingId(asset.id);
    setConfirmTrashId(null);
    setAssigning(null);
    setErrorMsg(null);
    try {
      const res = await verifyAndDeleteMediaAsset({
        assetId: asset.id,
        localDraftKey,
        storage: typeof window !== 'undefined' ? window.localStorage : null,
        getProjectState: () =>
          getLatestProjectState
            ? getLatestProjectState()
            : { currentProject, undoSnapshots },
        listSavedProjects: listSavedProjectSnapshots,
        listProjectVersions: listAllProjectVersionSnapshots,
        deleteAsset: deleteMediaAsset,
        restoreAsset: restoreMediaAsset,
        onInvalidated: invalidateMediaTexture,
      });
      if (!res.deleted) {
        setErrorMsg(res.reason ?? 'Aset masih direferensikan dan tidak dapat dipindah ke Sampah.');
        return;
      }
      refresh();
    } catch (err) {
      setErrorMsg(
        `Gagal memindahkan "${asset.name}" ke Sampah: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      mutatingRef.current = false;
      setDeletingId(null);
    }
  };

  const handleRestore = async (asset: MediaAssetMeta) => {
    if (mutatingRef.current) return;
    mutatingRef.current = true;
    setRestoringId(asset.id);
    setErrorMsg(null);
    try {
      const ok = await restoreMediaAsset(asset.id);
      if (!ok) {
        setErrorMsg(
          `Aset "${asset.name}" tidak ditemukan di Sampah atau Blob sudah hilang. Gunakan Relink pada proyek jika diperlukan.`,
        );
        return;
      }
      // Clear cached missing/error state so Viewport3D and OutputMappingPreview recover without reload
      invalidateMediaTexture(toMediaLibraryRef(asset.id));
      refresh();
    } catch (err) {
      setErrorMsg(
        `Gagal memulihkan "${asset.name}": ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      mutatingRef.current = false;
      setRestoringId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Media Manager"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15171C] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F5F6FA]">Media Manager</h2>
            <p className="text-[11px] text-[#A6ABB8]">
              Media tersimpan lokal di IndexedDB. Soft delete di Sampah belum mengurangi ruang penyimpanan.
              {quota && (
                <span className="ml-2 inline-flex items-center gap-1 text-[#F5F6FA]">
                  <HardDrive className="inline h-3 w-3 text-[#2EE6A6]" /> {quota}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close media manager"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-white/[0.08] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#FF7849] px-3 py-2 text-xs font-semibold text-[#0C0D10] hover:bg-[#ff8a61]">
                <Film className="h-4 w-4" />
                {busy ? 'Menyimpan…' : 'Upload Media (video/gambar)'}
                <input
                  type="file"
                  accept="video/*,image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              <div className="flex rounded-md border border-white/[0.08] bg-[#0C0D10] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTab('active')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    tab === 'active'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Aktif ({assets.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('trash')}
                  className={`rounded px-2.5 py-1 font-medium ${
                    tab === 'trash'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sampah ({trashedAssets.length})
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari aset…"
                aria-label="Search media assets"
                className="w-44 rounded-md border border-white/[0.1] bg-[#0C0D10] py-1.5 pl-7 pr-2 text-xs text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-2 flex items-start justify-between gap-2 rounded-md border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
              {failedFiles.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void uploadFileList(failedFiles)}
                  className="shrink-0 rounded bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
                >
                  Coba Lagi ({failedFiles.length})
                </button>
              )}
            </div>
          )}

          {hasLoadedAssets &&
            !loadingAssets &&
            !libraryLoadError &&
            (missingGroups.length > 0 || missingProjectors.length > 0) && (
              <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                <p className="font-semibold">
                  Missing Media Asset pada proyek aktif ({missingGroups.length + missingProjectors.length} item):
                </p>
                <ul className="mt-1 space-y-1">
                  {missingGroups.map((m) => (
                    <li key={m.groupId} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {m.groupName}: {m.mediaName ?? m.assetId}
                      </span>
                      {onResetGroupMedia && (
                        <button
                          type="button"
                          onClick={() => onResetGroupMedia(m.groupId)}
                          className="shrink-0 rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-500/30"
                        >
                          Reset 1:1 Grid
                        </button>
                      )}
                    </li>
                  ))}
                  {missingProjectors.map((p) => (
                    <li key={p.headId} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        Projector {p.headName}: {p.assetId}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {libraryLoadError && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{libraryLoadError}</span>
            </div>
          )}
          {loadingAssets && (
            <p className="py-8 text-center text-sm text-slate-400">Memuat Media Library…</p>
          )}
          {!loadingAssets && !libraryLoadError && filteredList.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500">
              {tab === 'active'
                ? 'Belum ada media aktif. Upload video atau gambar untuk memulai.'
                : 'Sampah kosong. Hapus permanen belum diaktifkan demi keamanan data.'}
            </p>
          )}

          <ul className="space-y-2">
            {filteredList.map((a) => {
              const inUse = activeAndSavedRefs.has(a.id);
              const isDeletingThis = deletingId === a.id;
              const isRestoringThis = restoringId === a.id;
              return (
                <li
                  key={a.id}
                  className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#1F222A] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {/* Mandatory visual thumbnail for every media asset (all aspect ratios) */}
                    <div className="relative flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded border border-white/[0.1] bg-[#0C0D10]">
                      {a.thumbnailDataUrl ? (
                        <img
                          src={a.thumbnailDataUrl}
                          alt={`Thumbnail ${a.name}`}
                          className="h-full w-full object-contain"
                        />
                      ) : a.kind === 'video' ? (
                        <Film className="h-5 w-5 text-cyan-400" aria-hidden="true" />
                      ) : a.kind === 'model' ? (
                        <Box className="h-5 w-5 text-violet-400" aria-hidden="true" />
                      ) : (
                        <ImageIcon className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                      )}
                      {a.aspectRatioLabel && (
                        <span className="absolute right-0.5 bottom-0.5 rounded bg-[#0C0D10]/85 px-1 font-mono text-[8px] font-bold text-cyan-300">
                          {a.aspectRatioLabel}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white">
                        {a.name}{' '}
                        {inUse && (
                          <span className="ml-1 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-300">
                            Dipakai
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {a.kind === 'video' ? 'Video' : a.kind === 'model' ? 'Model 3D' : 'Gambar'}
                        {a.width && a.height ? ` · ${a.width}×${a.height}px (${a.aspectRatioLabel ?? 'Free'})` : ''} ·{' '}
                        {fmtSize(a.sizeBytes)}
                        {a.deletedAt != null ? ` · Dihapus ${fmtDate(a.deletedAt)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {tab === 'active' ? (
                      <>
                        {a.kind !== 'model' && (
                          <button
                            type="button"
                            disabled={deletingId !== null}
                            aria-label={`Assign ${a.name} to screen group`}
                            className="rounded bg-[#1F222A] px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() => {
                              if (mutatingRef.current) return;
                              setAssigning(assigning === a.id ? null : a.id);
                            }}
                          >
                            Assign
                          </button>
                        )}
                        {confirmTrashId === a.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleDelete(a)}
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
                            disabled={deletingId !== null}
                            aria-label={`Delete ${a.name}`}
                            title={
                              inUse
                                ? 'Aset sedang dipakai proyek/versi — dilindungi'
                                : 'Pindahkan ke Sampah'
                            }
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() => {
                              if (inUse) {
                                void handleDelete(a);
                              } else {
                                setConfirmTrashId(a.id);
                              }
                            }}
                          >
                            <Trash2
                              className={`h-3.5 w-3.5 ${isDeletingThis ? 'animate-pulse text-rose-400' : ''}`}
                            />
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={restoringId !== null}
                        aria-label={`Restore ${a.name}`}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600/90 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                        onClick={() => void handleRestore(a)}
                      >
                        <RotateCcw className={`h-3 w-3 ${isRestoringThis ? 'animate-spin' : ''}`} />
                        Pulihkan
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {assigning && tab === 'active' && (() => {
            const independentProjectors = projectors.filter((pj) =>
              isIndependentProjector({ groupId: pj.groupId ?? '' }, groups),
            );
            return (
            <div className="mt-3 rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-3 space-y-2">
              {(!onAssignProjector || independentProjectors.length === 0) && groups.length === 0 && (
                <p className="text-[11px] text-amber-200">
                  Belum ada proyektor independen atau grup target — tambahkan proyektor terlebih dahulu.
                </p>
              )}
              {onAssignProjector && independentProjectors.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-cyan-300">
                    Assign ke Proyektor Independen
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {independentProjectors.map((pj) => (
                      <button
                        key={pj.id}
                        type="button"
                        disabled={deletingId !== null}
                        className="rounded-md bg-[#1F222A] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-[#FF7849] hover:text-[#0C0D10] disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => {
                          if (mutatingRef.current) return;
                          const a = assets.find((x) => x.id === assigning);
                          if (a && a.kind !== 'model') {
                            onAssignProjector(pj.id, toMediaLibraryRef(a.id), a.name, a.kind);
                          }
                          setAssigning(null);
                        }}
                      >
                        {pj.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {groups.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-purple-300">
                    Assign ke Screen Group (Opsional)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {groups.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        disabled={deletingId !== null}
                        className="rounded-md bg-[#1F222A] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-purple-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => {
                          if (mutatingRef.current) return;
                          const a = assets.find((x) => x.id === assigning);
                          if (a && a.kind !== 'model') onAssign(g.id, toMediaLibraryRef(a.id), a.name, a.kind);
                          setAssigning(null);
                        }}
                      >
                        {g.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
