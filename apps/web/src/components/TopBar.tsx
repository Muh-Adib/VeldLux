import React, { useRef } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  FileUp,
  Grid3X3,
  Layers,
  Radio,
  Redo2,
  ShieldAlert,
  Undo2,
} from 'lucide-react';
import type { CameraMode, DisplayUnit, QcAuditReport, VeldLuxProject } from '@veldlux/core';

interface TopBarProps {
  project: VeldLuxProject;
  qc: QcAuditReport;
  mcpConnected: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCameraMode: (mode: CameraMode) => void;
  onDisplayUnit: (unit: DisplayUnit) => void;
  onImportFlx: (file: File) => void;
  onExportTechRider: () => void;
  onExportJson: () => void;
  onEnable1to1: () => void;
}

const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'free-3d', label: '3D' },
  { id: 'top-ortho', label: 'Top 1:1' },
  { id: 'section', label: 'Section' },
  { id: 'walkthrough', label: 'Walk 1.65m' },
];

export const TopBar: React.FC<TopBarProps> = ({
  project,
  qc,
  mcpConnected,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCameraMode,
  onDisplayUnit,
  onImportFlx,
  onExportTechRider,
  onExportJson,
  onEnable1to1,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 bg-[#0f141e] px-3 text-xs">
      {/* Brand & Project Name */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/40">
            <Layers className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-white">VeldLux</span>
          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
            STUDIO 2.0
          </span>
        </div>

        <span className="text-slate-600">/</span>
        <span className="max-w-[240px] truncate font-medium text-slate-200">{project.name}</span>

        <div className="ml-2 flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Camera Mode Switcher (Persistent, Never Hijacked by Focus) */}
      <div
        role="group"
        aria-label="Camera modes"
        className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#090d14] p-0.5"
      >
        <Camera className="ml-1.5 mr-1 h-3.5 w-3.5 text-slate-400" />
        {CAMERA_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onCameraMode(m.id)}
            className={`rounded px-2.5 py-1 font-medium transition ${
              project.cameraMode === m.id
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Right Actions: 1:1 Calibration, Unit Toggle, QC Status, MCP Live Badge, Import/Export */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onEnable1to1}
          title="Switch all groups to true 1:1 square calibration grids"
          className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1 font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300"
        >
          <Grid3X3 className="h-3.5 w-3.5" />
          1:1 Grid
        </button>

        <button
          type="button"
          onClick={() => onDisplayUnit(project.displayUnit === 'mm' ? 'm' : 'mm')}
          title="Toggle display unit (mm / m)"
          className="rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-mono text-[11px] text-slate-200 hover:border-slate-500"
        >
          {project.displayUnit}
        </button>

        <div
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
            qc.passed
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
              : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/35'
          }`}
          title={qc.summary}
        >
          {qc.passed ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5" />
          )}
          <span>QC {qc.floorCoveragePct}%</span>
        </div>

        <div
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium ${
            mcpConnected
              ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30'
              : 'bg-slate-800 text-slate-400'
          }`}
          title={
            mcpConnected
              ? 'Connected live to veldlux-mcp (ws://127.0.0.1:4310)'
              : 'MCP bridge offline (run `bun run mcp` to connect agents live)'
          }
        >
          <Radio className="h-3 w-3" />
          <span>MCP</span>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".json,.flx.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportFlx(f);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-slate-200 hover:border-slate-500"
          title="Import FieldLux .flx.json or VeldLux JSON"
        >
          <FileUp className="h-3.5 w-3.5" />
          Import
        </button>

        <button
          type="button"
          onClick={onExportTechRider}
          className="flex items-center gap-1 rounded-md bg-cyan-600 px-2.5 py-1 font-medium text-white hover:bg-cyan-500"
          title="Export Markdown Tech Rider & BOM"
        >
          <Download className="h-3.5 w-3.5" />
          Rider
        </button>

        <button
          type="button"
          onClick={onExportJson}
          className="rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-slate-200 hover:border-slate-500"
          title="Export VeldLux JSON"
        >
          JSON
        </button>
      </div>
    </header>
  );
};
