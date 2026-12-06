import React, { useRef } from 'react';
import {
  Box,
  Camera,
  CheckCircle2,
  CopyPlus,
  Download,
  FileUp,
  Film,
  Flame,
  FolderOpen,
  Grid3X3,
  HardDriveDownload,
  Layers,
  PlusSquare,
  Radio,
  Redo2,
  RotateCcw,
  Ruler,
  Save,
  Settings,
  ShieldAlert,
  Undo2,
} from 'lucide-react';
import type {
  CameraMode,
  DisplayUnit,
  QcAuditReport,
  VeldLuxProject,
} from '@veldlux/core';
import { getBuildInfo } from '../lib/buildInfo';

interface TopBarProps {
  project: VeldLuxProject;
  qc: QcAuditReport;
  mcpConnected: boolean;
  canUndo: boolean;
  canRedo: boolean;
  measureMode: boolean;
  heatmapOpen: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCameraMode: (mode: CameraMode) => void;
  onDisplayUnit: (unit: DisplayUnit) => void;
  onToggleMeasure: () => void;
  onToggleHeatmap: () => void;
  onOpenFloorPlanStudio: () => void;
  onOpenPlacementTool: () => void;
  onOpenQcModal: () => void;
  onOpenMediaManager: () => void;
  onOpenProjects: () => void;
  onSaveToProjects: () => void;
  onSaveAs: () => void;
  saveStatus: 'unsaved' | 'saving' | 'saved' | 'error';
  lastSavedAt: number | null;
  saveError?: string | null;
  onImport3DModel: (file: File) => void;
  onImportFlx: (file: File) => void;
  onSaveLocal: () => void;
  onRevertLocal: () => void;
  onExportTechRiderMd: () => void;
  onExportTechRiderHtml: () => void;
  onExportTechRiderPdf: () => void;
  onExportFlxJson: () => void;
  onExportHandoffZip: () => void;
  onExportPlanSvg: () => void;
  onExportRiderTxt: () => void;
  onExportRiderPdf?: () => void;
  onExportPlanPdf?: () => void;
  onEnable1to1: () => void;
  onWorkspaceMode: (mode: 'design' | 'simulate') => void;
  onOpenSettings?: () => void;
  activeProfileLabel?: string;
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
  measureMode,
  heatmapOpen,
  onUndo,
  onRedo,
  onCameraMode,
  onDisplayUnit,
  onToggleMeasure,
  onToggleHeatmap,
  onOpenFloorPlanStudio,
  onOpenMediaManager,
  onOpenProjects,
  onSaveToProjects,
  onSaveAs,
  saveStatus,
  lastSavedAt,
  saveError,
  onOpenPlacementTool,
  onOpenQcModal,
  onImport3DModel,
  onImportFlx,
  onSaveLocal,
  onRevertLocal,
  onExportTechRiderMd,
  onExportTechRiderPdf,
  onExportTechRiderHtml,
  onExportFlxJson,
  onExportHandoffZip,
  onExportPlanSvg,
  onExportRiderTxt,
  onExportRiderPdf,
  onExportPlanPdf,
  onEnable1to1,
  onWorkspaceMode,
  onOpenSettings,
  activeProfileLabel,
}) => {
  const jsonFileRef = useRef<HTMLInputElement>(null);
  const meshFileRef = useRef<HTMLInputElement>(null);
  const buildInfo = getBuildInfo();

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-1 overflow-x-auto border-b border-slate-800 bg-[#0f141e] px-2 text-[11px]">
      {/* Brand, Preset Switcher & Undo/Redo */}
      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center gap-1">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/40">
            <Layers className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-semibold tracking-tight text-white">VeldLux</span>
          <span className="rounded bg-cyan-500/15 px-1 py-0.5 text-[9px] font-medium text-cyan-300">
            2.0
          </span>
          <span
            data-testid="build-revision-badge"
            title={`Build ${buildInfo.sha} (${buildInfo.builtAt})`}
            className="rounded border border-slate-700/80 bg-slate-900/90 px-1 py-0.5 font-mono text-[9px] text-slate-400"
          >
            {buildInfo.sha}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenProjects}
          className="flex items-center gap-1.5 rounded border border-slate-700 bg-[#090d14] px-2 py-1 text-xs font-medium text-slate-200 hover:border-cyan-600 hover:text-white"
          title="Open Projects — switch, manage, or start a project"
        >
          <span className="max-w-[165px] truncate">{project.name}</span>
          {saveStatus === 'unsaved' && (
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Belum disimpan" />
          )}
          {saveStatus === 'saving' && (
            <span className="text-[9px] text-cyan-400">Menyimpan…</span>
          )}
          {saveStatus === 'saved' && lastSavedAt && (
            <span
              className="text-[9px] text-emerald-400"
              title={`Tersimpan ${new Date(lastSavedAt).toLocaleTimeString('id-ID')}`}
            >
              ✓
            </span>
          )}
          {saveStatus === 'error' && (
            <span className="text-[9px] text-rose-400" title={saveError ?? 'Gagal menyimpan'}>
              !
            </span>
          )}
          <span className="text-[9px] text-slate-500">▼</span>
        </button>

        <div className="flex items-center gap-0.5">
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
          <button
            type="button"
            onClick={onOpenProjects}
            aria-label="Open projects library"
            title="Projects — open, rename, delete saved projects"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveToProjects}
            aria-label="Save project to library"
            title="Save project & version (Ctrl+S)"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <HardDriveDownload className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveAs}
            aria-label="Save project as copy"
            title="Save As new project (Ctrl+Shift+S)"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <CopyPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenMediaManager}
            aria-label="Open media manager"
            title="Media Manager — upload & assign media"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <Film className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveLocal}
            aria-label="Save snapshot"
            title="Save project snapshot (Ctrl+S)"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRevertLocal}
            aria-label="Revert to saved snapshot"
            title="Revert to saved snapshot"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Persistent Camera Modes */}
      <div
        role="group"
        aria-label="Camera modes"
        title="Camera modes — keyboard: 1 Free 3D, 2 Top, 3 Section, 4 Walk (WASD/Q/E to move in Walk mode)"
        className="flex shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-[#090d14] p-0.5"
      >
        <Camera className="ml-1.5 mr-1 h-3.5 w-3.5 text-slate-400" />
        {CAMERA_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onCameraMode(m.id)}
            aria-pressed={project.cameraMode === m.id}
            className={`min-h-[24px] rounded px-2 py-1 font-medium transition ${
              project.cameraMode === m.id
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* F-05 Design/Simulate workspace toggle (independent of camera modes) */}
      <div
        role="group"
        aria-label="Workspace mode"
        data-testid="workspace-toggle"
        className="flex shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-[#090d14] p-0.5"
      >
        <button
          type="button"
          onClick={() => onWorkspaceMode('design')}
          aria-pressed={project.workspaceMode === 'design'}
          data-testid="workspace-mode-design"
          title="Design Workspace — editing enabled"
          className={`min-h-[24px] rounded px-2 py-1 font-medium transition ${
            project.workspaceMode === 'design'
              ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Design
        </button>
        <button
          type="button"
          onClick={() => onWorkspaceMode('simulate')}
          aria-pressed={project.workspaceMode === 'simulate'}
          data-testid="workspace-mode-simulate"
          title="Simulate Workspace — playback & verification, design edits locked"
          className={`min-h-[24px] rounded px-2 py-1 font-medium transition ${
            project.workspaceMode === 'simulate'
              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Simulate
        </button>
      </div>

      {/* Modeling, Optics, Heatmap, QC & Export Tools */}
      <div className="flex shrink-0 items-center gap-1">
        <input
          ref={meshFileRef}
          type="file"
          accept=".fbx,.glb,.gltf,.obj"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport3DModel(f);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => meshFileRef.current?.click()}
          title="Import real 3D Venue model (.fbx, .glb, .obj)"
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <Box className="h-3.5 w-3.5 text-violet-400" />
          3D Mesh
        </button>

        <button
          type="button"
          onClick={onOpenFloorPlanStudio}
          title="2D Floor Plan Calibration & 3D Wall Extrusion Studio"
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <Ruler className="h-3.5 w-3.5 text-cyan-400" />
          2D Plan
        </button>

        <button
          type="button"
          onClick={onOpenPlacementTool}
          title="Automated Floor Grid & Cross-Room Wall Array Solver"
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <PlusSquare className="h-3.5 w-3.5 text-emerald-400" />
          + Array
        </button>

        <button
          type="button"
          onClick={onEnable1to1}
          title="Switch all Screen Groups to true 1:1 square metric calibration grids"
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <Grid3X3 className="h-3.5 w-3.5 text-cyan-300" />
          1:1 Grid
        </button>

        <button
          type="button"
          onClick={onToggleHeatmap}
          aria-pressed={heatmapOpen || (project.heatmapMode ?? 'off') !== 'off'}
          title="Photometric Heatmap (Surface Lux, Nit, mm/px, Contrast Ratio)"
          className={`flex items-center gap-1 rounded-md border px-2 py-1 font-medium ${
            heatmapOpen || (project.heatmapMode ?? 'off') !== 'off'
              ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
              : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-amber-500/40'
          }`}
        >
          <Flame className="h-3.5 w-3.5 text-amber-400" />
          Heatmap
        </button>

        <button
          type="button"
          onClick={onToggleMeasure}
          aria-pressed={measureMode}
          title="Interactive 3D 2-Point Distance Ruler"
          className={`rounded-md border px-2 py-1 font-medium ${
            measureMode
              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
              : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-slate-500'
          }`}
        >
          Measure
        </button>

        <button
          type="button"
          onClick={() => onDisplayUnit(project.displayUnit === 'mm' ? 'm' : 'mm')}
          title="Toggle display unit (mm / m)"
          className="rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 font-mono text-[11px] text-slate-200 hover:border-slate-500"
        >
          {project.displayUnit}
        </button>

        <button
          type="button"
          onClick={onOpenQcModal}
          className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium ${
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
        </button>

        <div
          className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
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
          ref={jsonFileRef}
          type="file"
          accept=".json,.flx.json,.zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportFlx(f);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => jsonFileRef.current?.click()}
          className="flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 text-slate-200 hover:border-slate-500"
          title="Open FieldLux .flx.json or VeldLux JSON / Handoff ZIP"
        >
          <FileUp className="h-3.5 w-3.5" />
          Open
        </button>

        <button
          type="button"
          onClick={onExportFlxJson}
          className="whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 text-slate-200 hover:border-slate-500"
          title="Export FieldLux v1.1 compatible .flx.json"
        >
          .FLX
        </button>

        <button
          type="button"
          onClick={onExportTechRiderPdf}
          onContextMenu={(e) => {
            e.preventDefault();
            onExportTechRiderMd();
          }}
          className="flex items-center gap-1 whitespace-nowrap rounded-md bg-cyan-600 px-2 py-1 font-medium text-white hover:bg-cyan-500"
          title="Export Tech Rider PDF (opens print dialog — Save as PDF)"
        >
          <Download className="h-3.5 w-3.5" />
          Rider
        </button>

        <button
          type="button"
          data-testid="topbar-export-rider-txt"
          onClick={onExportRiderTxt}
          className="whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 text-slate-200 hover:border-slate-500"
          title="Export A4 Technical Rider (.txt)"
        >
          A4 TXT
        </button>

        <button
          type="button"
          data-testid="topbar-export-plan-svg"
          onClick={onExportPlanSvg}
          className="whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 text-slate-200 hover:border-slate-500"
          title="Export A3 Scaled Floor Plan (.svg)"
        >
          A3 SVG
        </button>

        {onExportRiderPdf && (
          <button
            type="button"
            data-testid="topbar-export-rider-pdf"
            onClick={onExportRiderPdf}
            className="whitespace-nowrap rounded-md border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-1 font-medium text-cyan-200 hover:bg-cyan-500/25"
            title="Export A4 Technical Rider (Vector PDF 1.4)"
          >
            A4 PDF
          </button>
        )}

        {onExportPlanPdf && (
          <button
            type="button"
            data-testid="topbar-export-plan-pdf"
            onClick={onExportPlanPdf}
            className="whitespace-nowrap rounded-md border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-1 font-medium text-cyan-200 hover:bg-cyan-500/25"
            title="Export A3 Scaled Engineering Plan (Vector PDF 1.4)"
          >
            A3 PDF
          </button>
        )}

        <button
          type="button"
          data-testid="topbar-export-handoff-zip"
          onClick={onExportHandoffZip}
          className="flex items-center gap-1 whitespace-nowrap rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-1 font-medium text-amber-200 hover:bg-amber-500/25"
          title="Export Offline Handoff Package (.zip: project, BOM CSV/XLSX, Rider TXT/PDF, Plan A3 SVG/PDF)"
        >
          <Download className="h-3.5 w-3.5" />
          ZIP
        </button>

        {onOpenSettings && (
          <button
            type="button"
            data-testid="open-settings-btn"
            onClick={onOpenSettings}
            className="flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 text-slate-200 hover:border-cyan-500/60"
            title={`Account & Studio Settings (${activeProfileLabel ?? 'Local Profile'})`}
          >
            <Settings className="h-3.5 w-3.5 text-cyan-300" />
            <span className="max-w-[72px] truncate">{activeProfileLabel ?? 'Settings'}</span>
          </button>
        )}
      </div>
    </header>
  );
};
