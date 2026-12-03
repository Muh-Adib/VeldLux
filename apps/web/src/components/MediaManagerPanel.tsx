import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Film, Image as ImageIcon, Trash2, X, HardDrive } from 'lucide-react';
import {
  collectAllMediaReferences,
  findMissingMediaGroups,
  findMissingMediaProjectors,
  toMediaLibraryRef,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  listMediaAssets,
  saveMediaAsset,
  deleteMediaAsset,
  restoreMediaAsset,
  type MediaAssetMeta,
} from '../lib/mediaLibrary';
import { listSavedProjectSnapshots } from '../lib/projectLibrary';
import { readLocalDraftStatus, verifyAndDeleteMediaAsset } from '../lib/mediaDeleteGuard';
import { invalidateMediaTexture } from '../lib/videoTexture';

/**
 * MediaManagerPanel — centralized media library for VeldLux Studio.
 * Stores uploads in IndexedDB (persistent local storage across reloads),
 * checks project/draft/history/saved-project references before deletion,
 * and surfaces missing-asset recovery.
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
  onAssign: (groupId: string, url: string, name: string, kind: 'video' | 'image') => void;
  onResetGroupMedia?: (groupId: string) => void;
}

const fmtSize = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

export const MediaManagerPanel: React.FC<MediaManagerPanelProps> = ({
  open,
  onClose,
  currentProject,
  undoSnapshots,
  getLatestProjectState,
  localDraftKey,
  groups,
  onAssign,
  onResetGroupMedia,
}) => {
  const [assets, setAssets] = useState<MediaAssetMeta[]>([]);
  const [savedProjects, setSavedProjects] = useState<
    Array<{ id: string; name: string; snapshot: unknown }>
  >([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [hasLoadedAssets, setHasLoadedAssets] = useState(false);
  const [libraryLoadError, setLibraryLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [quota, setQuota] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mutatingRef = useRef(false);

  const refresh = useCallback(() => {
    setLoadingAssets(true);
    setLibraryLoadError(null);
    Promise.allSettled([listMediaAssets(), listSavedProjectSnapshots()]).then(([assetsRes, savedRes]) => {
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
      if (savedRes.status === 'fulfilled') {
        setSavedProjects(savedRes.value);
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
      refresh();
    } else {
      setHasLoadedAssets(false);
    }
  }, [open, refresh]);

  const activeAndSavedRefs = useMemo(() => {
    const draftRes = readLocalDraftStatus(
      typeof window !== 'undefined' ? window.localStorage : null,
      localDraftKey,
    );
    const refs = collectAllMediaReferences({
      currentProject,
      undoSnapshots,
      savedProjects,
      localDraft: draftRes.status === 'ok' ? draftRes.draft : null,
    });
    return new Set(refs.map((r) => r.assetId));
  }, [open, currentProject, undoSnapshots, savedProjects, localDraftKey]);

  const missingGroups = useMemo(
    () => findMissingMediaGroups(currentProject, new Set(assets.map((a) => a.id))),
    [currentProject, assets],
  );
  const missingProjectors = useMemo(
    () => findMissingMediaProjectors(currentProject, new Set(assets.map((a) => a.id))),
    [currentProject, assets],
  );

  if (!open) return null;

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setErrorMsg(null);
    for (const f of Array.from(files)) {
      try {
        await saveMediaAsset(f);
      } catch (err) {
        console.error('Failed to store media asset', err);
        setErrorMsg(
          `Gagal menyimpan "${f.name}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    setBusy(false);
    refresh();
  };

  const handleDelete = async (asset: MediaAssetMeta) => {
    if (mutatingRef.current) return;
    mutatingRef.current = true;
    setDeletingId(asset.id);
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
        deleteAsset: deleteMediaAsset,
        restoreAsset: restoreMediaAsset,
        onInvalidated: invalidateMediaTexture,
      });
      if (!res.deleted) {
        setErrorMsg(res.reason ?? 'Aset masih direferensikan dan tidak dapat dihapus.');
        return;
      }
      refresh();
    } catch (err) {
      setErrorMsg(
        `Gagal menghapus "${asset.name}": ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      mutatingRef.current = false;
      setDeletingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Media Manager"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0b0e14] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Media Manager</h2>
            <p className="text-[11px] text-slate-400">
              Media tersimpan lokal di browser (IndexedDB, persisten antar-reload; tunduk pada kuota &amp; pembersihan data browser).
              {quota && (
                <span className="ml-2 inline-flex items-center gap-1">
                  <HardDrive className="inline h-3 w-3" /> {quota}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close media manager"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-800 px-4 py-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-cyan-600/90 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500">
            <Film className="h-4 w-4" />
            {busy ? 'Menyimpan…' : 'Upload Media (video/gambar)'}
            <input
              type="file"
              accept="video/*,image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          {errorMsg && (
            <div
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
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
            <p className="py-8 text-center text-sm text-slate-400">
              Memuat Media Library…
            </p>
          )}
          {!loadingAssets && !libraryLoadError && assets.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500">
              Belum ada media. Upload video atau gambar untuk memulai.
            </p>
          )}
          <ul className="space-y-2">
            {assets.map((a) => {
              const inUse = activeAndSavedRefs.has(a.id);
              const isDeletingThis = deletingId === a.id;
              return (
                <li
                  key={a.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0f1420] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {a.kind === 'video' ? (
                      <Film className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
                    ) : (
                      <ImageIcon className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white">
                        {a.name}{' '}
                        {inUse && (
                          <span className="ml-1 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-300">
                            In Use
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {a.kind === 'video' ? 'Video' : 'Gambar'} · {fmtSize(a.sizeBytes)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={deletingId !== null}
                      aria-label={`Assign ${a.name} to screen group`}
                      className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={() => {
                        if (mutatingRef.current) return;
                        setAssigning(assigning === a.id ? null : a.id);
                      }}
                    >
                      Assign
                    </button>
                    <button
                      type="button"
                      disabled={deletingId !== null}
                      aria-label={`Delete ${a.name}`}
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                      onClick={() => handleDelete(a)}
                    >
                      <Trash2 className={`h-3.5 w-3.5 ${isDeletingThis ? 'animate-pulse text-rose-400' : ''}`} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {assigning && (
            <div className="mt-3 rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-cyan-300">
                Assign ke Screen Group
              </p>
              <div className="flex flex-wrap gap-1.5">
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    disabled={deletingId !== null}
                    className="rounded-md bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-cyan-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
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
      </div>
    </div>
  );
};
