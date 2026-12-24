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
  FolderOpen,
  HardDriveDownload,
  HelpCircle,
  Plus,
  Radio,
  Redo2,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  Sparkles,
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
  onOpenHelp?: () => void;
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

/**
 * TopBar organized as three compact Prism Carbon floating pill capsules:
 * 1) Brand (PrismLux 2.0) + Project switcher + History/File actions
 * 2) Design/Simulate mode switch + Camera view pills
 * 3) Primary Add/Import/Plan CTA + QC/MCP telemetry + Export/Settings
 */
export const TopBar: React.FC<TopBarProps> = ({
  project,
  qc,
  mcpConnected,
  canUndo,
  canRedo,
  measureMode: _measureMode,
  heatmapOpen: _heatmapOpen,
  onUndo,
  onRedo,
  onCameraMode,
  onDisplayUnit,
  onToggleMeasure: _onToggleMeasure,
  onToggleHeatmap: _onToggleHeatmap,
  onOpenFloorPlanStudio: _onOpenFloorPlanStudio,
  onOpenMediaManager,
  onOpenProjects,
  onSaveToProjects,
  onSaveAs,
  saveStatus,
  lastSavedAt,
  saveError,
  onOpenPlacementTool: _onOpenPlacementTool,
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
  onExportTechRiderHtml: _onExportTechRiderHtml,
  onExportFlxJson,
  onExportHandoffZip,
  onExportPlanSvg,
  onExportRiderTxt,
  onExportRiderPdf,
  onExportPlanPdf,
  onEnable1to1: _onEnable1to1,
  onWorkspaceMode,
  onOpenSettings,
  onOpenHelp,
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

  const iconBtnCls =
    'flex h-6 w-[22px] items-center justify-center rounded-full text-[#A6ABB8] transition hover:bg-white/[0.08] hover:text-[#F5F6FA] disabled:opacity-35';
  const capsuleCls =
    'flex shrink-0 items-center gap-0.5 rounded-full border border-white/[0.09] bg-[#15171C]/92 px-1.5 py-0.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md';

  return (
    <header className="relative z-30 flex min-h-10 shrink-0 items-center justify-between gap-1 bg-transparent px-0.5 py-0.5 text-[10px]">
      {/* Capsule 1: PrismLux Brand, Project Switcher & History/File Icons */}
      <div className={capsuleCls}>
        <div className="flex items-center gap-[3px]">
          <div
            className="flex h-5 w-5 items-center justify-center rounded-full bg-[#FF7849]/18 text-[#FF7849] ring-1 ring-[#FF7849]/45 shadow-[0_0_12px_rgba(255,120,73,0.22)]"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
              <path
                d="M12 3.5L20 18.5H4L12 3.5Z"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinejoin="round"
              />
              <path
                d="M12 3.5L15.5 18.5"
                stroke="#2EE6A6"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <path
                d="M12 3.5L8.5 18.5"
                stroke="#C084FC"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <span className="text-[11px] font-bold tracking-tight text-[#F5F6FA]">PrismLux</span>
          <span
            data-testid="release-version-badge"
            className="rounded-full bg-[#FF7849]/15 px-1 py-0.5 text-[9px] font-semibold text-[#FF7849]"
          >
            v{buildInfo.version}
          </span>
          <span
            data-testid="build-revision-badge"
            title={`v${buildInfo.version} · Build ${buildInfo.sha} (${buildInfo.builtAt})`}
            className="rounded-full border border-white/[0.08] bg-[#0C0D10]/90 px-1 py-0.5 font-mono text-[9px] text-[#A6ABB8]"
          >
            {buildInfo.sha}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenProjects}
          className="flex items-center gap-0.5 rounded-full border border-white/[0.09] bg-[#1F222A] px-1.5 py-0.5 text-[10px] font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/60"
          title="Open Projects — switch, manage, or start a project"
        >
          <span className="max-w-[34px] truncate">{project.name}</span>
          {saveStatus === 'unsaved' && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#FACC15]" title="Belum disimpan" />
          )}
          {saveStatus === 'saving' && (
            <span className="text-[9px] text-[#2EE6A6]">…</span>
          )}
          {saveStatus === 'saved' && lastSavedAt && (
            <span
              className="text-[9px] text-[#2EE6A6]"
              title={`Tersimpan ${new Date(lastSavedAt).toLocaleTimeString('id-ID')}`}
            >
              ✓
            </span>
          )}
          {saveStatus === 'error' && (
            <span className="text-[9px] text-[#FB7185]" title={saveError ?? 'Gagal menyimpan'}>
              !
            </span>
          )}
          <span className="text-[9px] text-[#A6ABB8]">▼</span>
        </button>

        <div className="flex items-center gap-0 border-l border-white/[0.08] pl-0.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className={iconBtnCls}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className={iconBtnCls}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenProjects}
            aria-label="Open projects library"
            title="Projects — open, rename, delete saved projects"
            className={iconBtnCls}
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveToProjects}
            aria-label="Save project to library"
            title="Save project & version (Ctrl+S)"
            className={iconBtnCls}
          >
            <HardDriveDownload className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveAs}
            aria-label="Save project as copy"
            title="Save As new project (Ctrl+Shift+S)"
            className={iconBtnCls}
          >
            <CopyPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenMediaManager}
            aria-label="Open media manager"
            title="Media Manager — upload & assign media"
            className={iconBtnCls}
          >
            <Film className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveLocal}
            aria-label="Save snapshot"
            title="Save project snapshot (Ctrl+S)"
            className={iconBtnCls}
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRevertLocal}
            aria-label="Revert to saved snapshot"
            title="Revert to saved snapshot"
            className={iconBtnCls}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Capsule 2: Design/Simulate Workspace Toggle & Camera Modes */}
      <div className={capsuleCls}>
        <div
          role="group"
          aria-label="Workspace mode"
          data-testid="workspace-toggle"
          className="flex items-center gap-0.5 rounded-full bg-[#0C0D10]/85 p-0.5"
        >
          <button
            type="button"
            onClick={() => onWorkspaceMode('design')}
            aria-pressed={project.workspaceMode === 'design'}
            data-testid="workspace-mode-design"
            title="Design Workspace — editing enabled"
            className={`min-h-[24px] rounded-full px-1.5 py-0.5 font-semibold transition ${
              project.workspaceMode === 'design'
                ? 'bg-[#FF7849] text-[#0C0D10] shadow-sm'
                : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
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
            className={`min-h-[24px] rounded-full px-1.5 py-0.5 font-semibold transition ${
              project.workspaceMode === 'simulate'
                ? 'bg-[#C084FC] text-[#0C0D10] shadow-sm'
                : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
            }`}
          >
            Simulate
          </button>
        </div>

        <div className="h-4 w-px bg-white/[0.08]" />

        <div
          ref={camMenuRef}
          role="group"
          aria-label="Camera modes"
          title="Camera modes — 1:3D, V:Drone, 2:Top, 3:Front, 4:Right, 5:Left, 6:Back, 8:Walk, P:Lens POV, F:Focus"
          className="relative flex items-center gap-0.5 rounded-full bg-[#0C0D10]/85 p-0.5"
        >
          <Camera className="ml-1 mr-0.5 h-3 w-3 text-[#A6ABB8]" />
          {CAMERA_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              title={m.tip}
              onClick={() => onCameraMode(m.id)}
              aria-pressed={project.cameraMode === m.id}
              className={`min-h-[24px] rounded-full px-1.5 py-0.5 font-medium transition ${
                project.cameraMode === m.id
                  ? 'bg-[#2EE6A6]/20 text-[#2EE6A6] ring-1 ring-[#2EE6A6]/45'
                  : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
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
            className={`min-h-[24px] rounded-full px-1 py-0.5 transition ${
              EXTRA_CAMERA_MODES.some((m) => m.id === project.cameraMode)
                ? 'bg-[#2EE6A6]/20 text-[#2EE6A6] ring-1 ring-[#2EE6A6]/45'
                : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
            }`}
            title="Front, Side, Back, Section & Projector Lens POV views"
          >
            <ChevronDown className="h-3 w-3" />
          </button>

          {camMenuOpen && (
            <div
              role="menu"
              data-testid="topbar-camera-menu"
              className="absolute left-0 top-full z-50 mt-2 w-48 space-y-0.5 rounded-2xl border border-white/[0.1] bg-[#15171C]/98 p-1.5 text-xs shadow-2xl backdrop-blur-xl"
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
                  className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition ${
                    project.cameraMode === em.id
                      ? 'bg-[#2EE6A6]/18 text-[#2EE6A6]'
                      : 'text-[#F5F6FA] hover:bg-white/[0.06]'
                  }`}
                >
                  <span>{em.label}</span>
                  <span className="font-mono text-[10px] text-[#A6ABB8]">{em.keyHint}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Capsule 3: Quick Add, Telemetry Badges, Open/Export & Profile Settings */}
      <div className={capsuleCls}>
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
            className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full bg-[#FF7849] px-2 py-0.5 font-semibold text-[#0C0D10] shadow-sm transition hover:bg-[#ff8a61] disabled:opacity-40"
          >
            <Plus className="h-3 w-3" />
            Projector
          </button>
        )}

        <button
          type="button"
          disabled={project.workspaceMode === 'simulate'}
          data-testid="topbar-import-3d-btn"
          onClick={() => meshFileRef.current?.click()}
          title="Import 3D Venue model (.fbx, .glb, .gltf, .obj, .dxf)"
          className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.09] bg-[#1F222A] px-1.5 py-0.5 font-medium text-[#F5F6FA] transition hover:border-[#C084FC]/60 disabled:opacity-40"
        >
          <Box className="h-3 w-3 text-[#C084FC]" />
          3D
        </button>

        {onOpenFeasibilityPlanner && (
          <button
            type="button"
            data-testid="topbar-feasibility-btn"
            onClick={onOpenFeasibilityPlanner}
            title="Partisi Target 3D, Hitung Jumlah Proyektor & Simulasi Atmosfer/Kelayakan"
            className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full border border-[#C084FC]/35 bg-[#C084FC]/14 px-1.5 py-0.5 font-medium text-[#E9D5FF] transition hover:bg-[#C084FC]/25"
          >
            <Sparkles className="h-3 w-3 text-[#C084FC]" />
            Plan
          </button>
        )}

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
          className="min-h-[24px] rounded-full border border-white/[0.09] bg-[#1F222A] px-1.5 py-0.5 font-mono text-[10px] text-[#F5F6FA] transition hover:border-[#2EE6A6]/50"
        >
          {project.displayUnit}
        </button>

        <button
          type="button"
          onClick={onOpenQcModal}
          className={`flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 font-medium transition ${
            qc.passed
              ? 'bg-[#2EE6A6]/15 text-[#2EE6A6] ring-1 ring-[#2EE6A6]/35'
              : 'bg-[#FACC15]/15 text-[#FACC15] ring-1 ring-[#FACC15]/35'
          }`}
          title={qc.summary}
        >
          {qc.passed ? (
            <CheckCircle2 className="h-3 w-3" />
          ) : (
            <ShieldAlert className="h-3 w-3" />
          )}
          <span>QC {qc.floorCoveragePct}%</span>
        </button>

        <button
          type="button"
          data-testid="topbar-mcp-btn"
          onClick={onOpenMcpModal}
          className={`flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium transition ${
            mcpConnected
              ? 'bg-[#2EE6A6]/15 text-[#2EE6A6] ring-1 ring-[#2EE6A6]/35 hover:bg-[#2EE6A6]/25'
              : 'bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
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
          className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.09] bg-[#1F222A] px-1.5 py-0.5 text-[#F5F6FA] transition hover:border-white/25"
          title="Open FieldLux .flx.json or PrismLux JSON / Handoff ZIP"
        >
          <FileUp className="h-3 w-3 text-[#A6ABB8]" />
          Open
        </button>

        <div ref={exportMenuRef} className="relative">
          <button
            type="button"
            data-testid="topbar-export-menu-btn"
            aria-expanded={exportMenuOpen}
            aria-haspopup="menu"
            onClick={() => setExportMenuOpen((o) => !o)}
            className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full border border-[#2EE6A6]/40 bg-[#2EE6A6]/14 px-1.5 py-0.5 font-semibold text-[#2EE6A6] transition hover:bg-[#2EE6A6]/25"
            title="Export project documents (.ZIP, A4/A3 PDF, SVG, TXT, .FLX)"
          >
            <Download className="h-3 w-3" />
            Export
            <ChevronDown className="h-3 w-3 opacity-80" />
          </button>

          {exportMenuOpen && (
            <div
              role="menu"
              data-testid="topbar-export-menu"
              className="absolute right-0 top-full z-50 mt-2 w-56 space-y-0.5 rounded-2xl border border-white/[0.1] bg-[#15171C]/98 p-1.5 text-xs shadow-2xl backdrop-blur-xl"
            >
              <button
                type="button"
                role="menuitem"
                data-testid="topbar-export-handoff-zip"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportHandoffZip();
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left font-semibold text-[#FF7849] hover:bg-[#FF7849]/15"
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
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#2EE6A6] hover:bg-white/[0.06]"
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
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#2EE6A6] hover:bg-white/[0.06]"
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
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#F5F6FA] hover:bg-white/[0.06]"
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
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#F5F6FA] hover:bg-white/[0.06]"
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
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#F5F6FA] hover:bg-white/[0.06]"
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
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]"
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
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]"
              >
                <span>Markdown Rider</span>
                <span className="font-mono text-[10px]">.MD</span>
              </button>
            </div>
          )}
        </div>

        {onOpenHelp && (
          <button
            type="button"
            data-testid="topbar-help-btn"
            onClick={onOpenHelp}
            className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.09] bg-[#1F222A] px-1.5 py-0.5 text-[#F5F6FA] transition hover:border-[#FF7849]/60 hover:text-[#FF7849]"
            title="Bantuan & Panduan Pengguna (F1)"
          >
            <HelpCircle className="h-3 w-3 text-[#FF7849]" />
            <span>Bantuan (F1)</span>
          </button>
        )}

        {onOpenSettings && (
          <button
            type="button"
            data-testid="open-settings-btn"
            onClick={onOpenSettings}
            className="flex min-h-[24px] items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.09] bg-[#1F222A] px-1.5 py-0.5 text-[#F5F6FA] transition hover:border-[#FF7849]/60"
            title={`Account & Studio Settings (${activeProfileLabel ?? 'Local Profile'})`}
          >
            <Settings className="h-3 w-3 text-[#FF7849]" />
            <span className="max-w-[54px] truncate">{activeProfileLabel ?? 'Settings'}</span>
          </button>
        )}
      </div>
    </header>
  );
};
