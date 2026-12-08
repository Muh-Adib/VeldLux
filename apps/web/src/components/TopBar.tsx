import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Camera,
  CheckCircle2,
  ChevronDown,
  CopyPlus,
  Download,
  FileUp,
  Film,
  Flame,
  FolderOpen,
  Grid3X3,
  HardDriveDownload,
  Layers,
  Plus,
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
  onOpenFeasibilityPlanner?: () => void;
  onOpenAddProjector?: () => void;
  onOpenQcModal: () => void;
  onOpenMcpModal?: () => void;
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

const CAMERA_MODES: Array<{ id: CameraMode; label: string; tip: string }> = [
  { id: 'free-3d', label: '3D', tip: 'Free 3D Orbit + WASD/QE Fly (1)' },
  { id: 'drone', label: 'Drone', tip: '6-DOF Free-Fly Drone View — WASD + Q/E + Shift + Mouse Drag Look (V / 7)' },
  { id: 'top-ortho', label: 'Top', tip: 'Top 1:1 Plan Orthographic (2)' },
  { id: 'walkthrough', label: 'Walk', tip: 'Visitor 1.65m Eye-Level Walkthrough (8)' },
];

const EXTRA_CAMERA_MODES: Array<{ id: CameraMode; label: string; keyHint: string }> = [
  { id: 'front-ortho', label: 'Front Elevation', keyHint: '3' },
  { id: 'right-ortho', label: 'Right Elevation', keyHint: '4' },
  { id: 'left-ortho', label: 'Left Elevation', keyHint: '5' },
  { id: 'back-ortho', label: 'Back Elevation', keyHint: '6' },
  { id: 'section', label: 'Section Ortho', keyHint: '0' },
  { id: 'lens-pov', label: 'Projector Lens POV', keyHint: 'P' },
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
  onOpenFeasibilityPlanner,
  onOpenAddProjector,
  onOpenQcModal,
  onOpenMcpModal,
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
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const camMenuRef = useRef<HTMLDivElement>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [camMenuOpen, setCamMenuOpen] = useState(false);
  const buildInfo = getBuildInfo();

  useEffect(() => {
    if (!exportMenuOpen && !camMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
        setCamMenuOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
      if (camMenuRef.current && !camMenuRef.current.contains(e.target as Node)) {
        setCamMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [exportMenuOpen, camMenuOpen]);

  return (
    <header className="relative z-30 flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-1 border-b border-slate-800 bg-[#0f141e] px-2 py-1 text-[11px]">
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
          <span className="max-w-[125px] truncate">{project.name}</span>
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

      {/* Persistent Camera Modes + Fast Elevation / Lens POV Dropdown */}
      <div
        ref={camMenuRef}
        role="group"
        aria-label="Camera modes"
        title="Camera modes — 1:3D, V:Drone, 2:Top, 3:Front, 4:Right, 5:Left, 6:Back, 8:Walk, P:Lens POV, F:Focus"
        className="relative flex shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-[#090d14] p-0.5"
      >
        <Camera className="ml-1.5 mr-1 h-3.5 w-3.5 text-slate-400" />
        {CAMERA_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.tip}
            onClick={() => onCameraMode(m.id)}
            aria-pressed={project.cameraMode === m.id}
            className={`min-h-[24px] rounded px-1.5 py-1 font-medium transition ${
              project.cameraMode === m.id
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
        <button
          type="button"
          data-testid="topbar-more-views-btn"
          aria-label="More camera views"
          aria-expanded={camMenuOpen}
          onClick={() => setCamMenuOpen((o) => !o)}
          className={`min-h-[24px] rounded px-1 py-1 transition ${
            EXTRA_CAMERA_MODES.some((m) => m.id === project.cameraMode)
              ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Front, Side, Back, Section & Projector Lens POV views"
        >
          <ChevronDown className="h-3 w-3" />
        </button>

        {camMenuOpen && (
          <div
            role="menu"
            data-testid="topbar-camera-menu"
            className="absolute left-0 top-full z-50 mt-1 w-48 rounded-lg border border-slate-700 bg-[#0d121b] p-1 text-xs shadow-2xl space-y-0.5"
          >
            {EXTRA_CAMERA_MODES.map((em) => (
              <button
                key={em.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onCameraMode(em.id);
                  setCamMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left ${
                  project.cameraMode === em.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                <span>{em.label}</span>
                <span className="font-mono text-[10px] text-slate-400">{em.keyHint}</span>
              </button>
            ))}
          </div>
        )}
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
          accept=".fbx,.glb,.gltf,.obj,.dxf,.dwg"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport3DModel(f);
            e.target.value = '';
          }}
        />
        {onOpenAddProjector && (
          <button
            type="button"
            disabled={project.workspaceMode === 'simulate'}
            data-testid="topbar-add-projector-btn"
            onClick={onOpenAddProjector}
            title="Add Independent Projector (no group required)"
            className="flex items-center gap-1 whitespace-nowrap rounded-md bg-cyan-600 px-2 py-1 font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Projector
          </button>
        )}
        <button
          type="button"
          disabled={project.workspaceMode === 'simulate'}
          data-testid="topbar-import-3d-btn"
          onClick={() => meshFileRef.current?.click()}
          title="Import 3D Venue model (.fbx, .glb, .gltf, .obj, .dxf)"
          className="flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 font-medium text-slate-200 hover:border-cyan-500/50 disabled:opacity-40"
        >
          <Box className="h-3.5 w-3.5 text-violet-400" />
          3D
        </button>

        <button
          type="button"
          onClick={onOpenFloorPlanStudio}
          title="2D Floor Plan Calibration & 3D Wall Extrusion Studio"
          className="flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <Ruler className="h-3.5 w-3.5 text-cyan-400" />
          2D
        </button>

        <button
          type="button"
          onClick={onOpenPlacementTool}
          title="Automated Floor Grid & Cross-Room Wall Array Solver"
          className="flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <PlusSquare className="h-3.5 w-3.5 text-emerald-400" />
          Array
        </button>

        {onOpenFeasibilityPlanner && (
          <button
            type="button"
            data-testid="topbar-feasibility-btn"
            onClick={onOpenFeasibilityPlanner}
            title="Partisi Target 3D, Hitung Jumlah Proyektor & Simulasi Atmosfer/Kelayakan"
            className="flex items-center gap-1 whitespace-nowrap rounded-md border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-1 font-medium text-cyan-200 hover:bg-cyan-500/25"
          >
            Plan
          </button>
        )}

        <button
          type="button"
          onClick={onEnable1to1}
          title="Switch all Projectors & Groups to true 1:1 square metric calibration grids"
          className="flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/70 px-1.5 py-1 font-medium text-slate-200 hover:border-cyan-500/50"
        >
          <Grid3X3 className="h-3.5 w-3.5 text-cyan-300" />
          1:1
        </button>

        <button
          type="button"
          onClick={onToggleHeatmap}
          aria-pressed={heatmapOpen || (project.heatmapMode ?? 'off') !== 'off'}
          title="Photometric Heatmap (Surface Lux, Nit, mm/px, Contrast Ratio)"
          className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-1 font-medium ${
            heatmapOpen || (project.heatmapMode ?? 'off') !== 'off'
              ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
              : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-amber-500/40'
          }`}
        >
          <Flame className="h-3.5 w-3.5 text-amber-400" />
          Heat
        </button>

        <button
          type="button"
          onClick={onToggleMeasure}
          aria-pressed={measureMode}
          title="Interactive 3D 2-Point Distance Ruler"
          className={`whitespace-nowrap rounded-md border px-1.5 py-1 font-medium ${
            measureMode
              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
              : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-slate-500'
          }`}
        >
          Ruler
        </button>

        <button
          type="button"
          onClick={() =>
            onDisplayUnit(
              project.displayUnit === 'm'
                ? 'cm'
                : project.displayUnit === 'cm'
                  ? 'mm'
                  : 'm',
            )
          }
          title="Toggle display unit (m / cm / mm)"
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

        <button
          type="button"
          data-testid="topbar-mcp-btn"
          onClick={onOpenMcpModal}
          className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
            mcpConnected
              ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30 hover:bg-cyan-500/25'
              : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
          }`}
          title={
            mcpConnected
              ? 'MCP Live connected — click for HTTP/WS endpoints & DWG converter status'
              : 'MCP offline or static preview — click for connection details'
          }
        >
          <Radio className="h-3 w-3" />
          <span>{mcpConnected ? 'MCP Live' : 'MCP'}</span>
        </button>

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

        <div ref={exportMenuRef} className="relative">
          <button
            type="button"
            data-testid="topbar-export-menu-btn"
            aria-expanded={exportMenuOpen}
            aria-haspopup="menu"
            onClick={() => setExportMenuOpen((o) => !o)}
            className="flex items-center gap-1 whitespace-nowrap rounded-md border border-cyan-500/45 bg-cyan-600/20 px-2 py-1 font-semibold text-cyan-200 hover:bg-cyan-600/35"
            title="Export project documents (.ZIP, A4/A3 PDF, SVG, TXT, .FLX)"
          >
            <Download className="h-3.5 w-3.5" />
            Export
            <ChevronDown className="h-3 w-3 opacity-80" />
          </button>

          {exportMenuOpen && (
            <div
              role="menu"
              data-testid="topbar-export-menu"
              className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border border-slate-700 bg-[#0d121b] p-1.5 text-xs shadow-2xl space-y-0.5"
            >
              <button
                type="button"
                role="menuitem"
                data-testid="topbar-export-handoff-zip"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportHandoffZip();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left font-semibold text-amber-200 hover:bg-amber-500/15"
              >
                <span>Offline Handoff Package</span>
                <span className="font-mono text-[10px]">.ZIP</span>
              </button>
              {onExportRiderPdf && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="topbar-export-rider-pdf"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportRiderPdf();
                  }}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-cyan-200 hover:bg-slate-800"
                >
                  <span>Technical Rider</span>
                  <span className="font-mono text-[10px]">A4 PDF</span>
                </button>
              )}
              {onExportPlanPdf && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="topbar-export-plan-pdf"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportPlanPdf();
                  }}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-cyan-200 hover:bg-slate-800"
                >
                  <span>Engineering Plan</span>
                  <span className="font-mono text-[10px]">A3 PDF</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                data-testid="topbar-export-rider-txt"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportRiderTxt();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
              >
                <span>Technical Rider</span>
                <span className="font-mono text-[10px]">A4 TXT</span>
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="topbar-export-plan-svg"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportPlanSvg();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
              >
                <span>Scaled Floor Plan</span>
                <span className="font-mono text-[10px]">A3 SVG</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportFlxJson();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
              >
                <span>FieldLux Snapshot</span>
                <span className="font-mono text-[10px]">.FLX</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportTechRiderPdf();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-300 hover:bg-slate-800"
              >
                <span>Print HTML Rider</span>
                <span className="font-mono text-[10px]">PRINT</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportTechRiderMd();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-slate-300 hover:bg-slate-800"
              >
                <span>Markdown Rider</span>
                <span className="font-mono text-[10px]">.MD</span>
              </button>
            </div>
          )}
        </div>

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
