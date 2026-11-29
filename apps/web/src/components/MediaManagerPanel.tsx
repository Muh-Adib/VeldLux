import React, { useCallback, useEffect, useState } from 'react';
import { Film, Image as ImageIcon, Trash2, X, HardDrive } from 'lucide-react';
import {
  listMediaAssets,
  saveMediaAsset,
  deleteMediaAsset,
  type MediaAssetMeta,
} from '../lib/mediaLibrary';

/**
 * MediaManagerPanel — centralized media library for VeldLux Studio.
 * Stores uploads in IndexedDB (persistent across reloads) and lets the user
 * assign an asset to a Screen Group (SET_GROUP_MEDIA) or unassign it.
 */

interface MediaManagerPanelProps {
  open: boolean;
  onClose: () => void;
  groups: Array<{ id: string; name: string; mediaUrl?: string; mediaName?: string }>;
  onAssign: (groupId: string, url: string, name: string, kind: 'video' | 'image') => void;
}

const fmtSize = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

export const MediaManagerPanel: React.FC<MediaManagerPanelProps> = ({
  open,
  onClose,
  groups,
  onAssign,
}) => {
  const [assets, setAssets] = useState<MediaAssetMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [quota, setQuota] = useState<string | null>(null);

  const refresh = useCallback(() => {
    listMediaAssets()
      .then(setAssets)
      .catch(() => setAssets([]));
    navigator.storage?.estimate?.().then((e) => {
      if (e.quota) setQuota(`${fmtSize(e.usage ?? 0)} / ${fmtSize(e.quota)}`);
    });
  }, []);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);

  if (!open) return null;

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      try {
        await saveMediaAsset(f);
      } catch (err) {
        console.error('Failed to store media asset', err);
      }
    }
    setBusy(false);
    refresh();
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
              Media tersimpan permanen di browser (IndexedDB) — tetap ada setelah reload.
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
              onChange={(e) => handleFiles(e.target.files)}
            />
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {assets.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500">
              Belum ada media. Upload video atau gambar untuk memulai.
            </p>
          )}
          <ul className="space-y-2">
            {assets.map((a) => (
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
                    <p className="truncate text-xs font-medium text-white">{a.name}</p>
                    <p className="text-[10px] text-slate-400">
                      {a.kind === 'video' ? 'Video' : 'Gambar'} · {fmtSize(a.sizeBytes)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Assign ${a.name} to screen group`}
                    className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-slate-700"
                    onClick={() => setAssigning(assigning === a.id ? null : a.id)}
                  >
                    Assign
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${a.name}`}
                    className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                    onClick={async () => {
                      await deleteMediaAsset(a.id);
                      refresh();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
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
                    className="rounded-md bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-cyan-600 hover:text-white"
                    onClick={() => {
                      const a = assets.find((x) => x.id === assigning);
                      if (a) onAssign(g.id, `media-library://${a.id}`, a.name, a.kind);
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
