import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Plus, Trash2, X, Pencil, RefreshCw } from 'lucide-react';
import {
  listProjects,
  loadProject,
  renameProject,
  deleteProject,
  type ProjectRecordMeta,
} from '../lib/projectLibrary';

/**
 * ProjectsModal — project management dialog (FieldLux "File → Open…" parity).
 * Lists all saved projects from IndexedDB with rename/delete, and lets the
 * user open one into the studio or start a New Project.
 */

interface ProjectsModalProps {
  open: boolean;
  onClose: () => void;
  onOpenProject: (snapshot: unknown) => void;
  onNewProject: () => void;
  onOpenSample: () => void;
  currentProjectId: string;
}

const fmtDate = (ts: number) =>
  new Date(ts).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  onClose,
  onOpenProject,
  onNewProject,
  onOpenSample,
  currentProjectId,
}) => {
  const [projects, setProjects] = useState<ProjectRecordMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const refresh = useCallback(() => {
    setBusy(true);
    listProjects()
      .then(setProjects)
      .catch(() => setProjects([]))
      .finally(() => setBusy(false));
  }, []);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);

  if (!open) return null;

  const handleOpen = async (id: string) => {
    setBusy(true);
    const rec = await loadProject(id);
    setBusy(false);
    if (rec) {
      onOpenProject(rec.snapshot);
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Projects"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0b0e14] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <FolderOpen className="h-4 w-4 text-cyan-400" aria-hidden="true" /> Projects
            </h2>
            <p className="text-[11px] text-slate-400">
              Proyek tersimpan permanen di browser (IndexedDB) — buka, ganti nama, atau hapus.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close projects dialog"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              onNewProject();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600/90 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <Plus className="h-4 w-4" /> New Project
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenSample();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            title="Open the bundled Magic Splash sample as an editable project"
          >
            <FolderOpen className="h-4 w-4" /> Open Sample: Magic Splash
          </button>
          <button
            type="button"
            aria-label="Refresh project list"
            onClick={refresh}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {busy && <p className="py-6 text-center text-sm text-slate-400">Memuat…</p>}
          {!busy && projects.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500">
              Belum ada proyek tersimpan. Gunakan <strong>Save to Projects</strong> di TopBar
              untuk menyimpan proyek saat ini, atau mulai <strong>New Project</strong>.
            </p>
          )}
          <ul className="space-y-2">
            {projects.map((p) => (
              <li
                key={p.id}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                  p.id === currentProjectId
                    ? 'border-cyan-500/50 bg-cyan-950/20'
                    : 'border-slate-800 bg-[#0f1420]'
                }`}
              >
                {renaming === p.id ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await renameProject(p.id, renameValue);
                      setRenaming(null);
                      refresh();
                    }}
                  >
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      autoFocus
                      aria-label="New project name"
                      className="min-w-0 flex-1 rounded border border-slate-600 bg-[#090d14] px-2 py-1 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="rounded bg-cyan-600 px-2 py-1 text-[11px] font-semibold text-white"
                    >
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenaming(null)}
                      className="rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-300"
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
                        className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-slate-700"
                        onClick={() => handleOpen(p.id)}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        aria-label={`Rename project ${p.name}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                        onClick={() => {
                          setRenaming(p.id);
                          setRenameValue(p.name);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete project ${p.name}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                        onClick={async () => {
                          await deleteProject(p.id);
                          refresh();
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
