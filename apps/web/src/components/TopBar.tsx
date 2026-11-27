import React, { useRef } from 'react';
import {
  Box,
  Camera,
  CheckCircle2,
  Download,
  FileUp,
  Flame,
  Grid3X3,
  Layers,
  PlusSquare,
  Radio,
  Redo2,
  RotateCcw,
  Ruler,
  Save,
  ShieldAlert,
  Undo2,
} from 'lucide-react';
import type {
  CameraMode,
  DisplayUnit,
  PresetId,
  QcAuditReport,
  VeldLuxProject,
} from '@veldlux/core';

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
  onSelectPreset: (presetId: PresetId) => void;
  onCameraMode: (mode: CameraMode) => void;
  onDisplayUnit: (unit: DisplayUnit) => void;
  onToggleMeasure: () => void;
  onToggleHeatmap: () => void;
  onOpenFloorPlanStudio: () => void;
  onOpenPlacementTool: () => void;
  onOpenQcModal: () => void;
  onImport3DModel: (file: File) => void;
  onImportFlx: (file: File) => void;
  onSaveLocal: () => void;
  onRevertLocal: () => void;
  onExportTechRiderMd: () => void;
  onExportTechRiderHtml: () => void;
  onExportFlxJson: () => void;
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
  measureMode,
  heatmapOpen,
  onUndo,
  onRedo,
  onSelectPreset,
  onCameraMode,
  onDisplayUnit,
  onToggleMeasure,
  onToggleHeatmap,
  onOpenFloorPlanStudio,
  onOpenPlacementTool,
  onOpenQcModal,
  onImport3DModel,
  onImportFlx,
  onSaveLocal,
  onRevertLocal,
  onExportTechRiderMd,
  onExportTechRiderHtml,
  onExportFlxJson,
  onEnable1to1,
}) => {
  const jsonFileRef = useRef<HTMLInputElement>(null);
  const meshFileRef = useRef<HTMLInputElement>(null);

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-1.5 border-b border-slate-800 bg-[#0f141e] px-2.5 text-[11px]">
      {/* Brand, Preset Switcher & Undo/Redo */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="flex items-center gap-1">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/40">
            <Layers className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-semibold tracking-tight text-white">VeldLux</span>
          <span className="rounded bg-cyan-500/15 px-1 py-0.5 text-[9px] font-medium text-cyan-300">
            2.0
          </span>
        </div>

        {(() => {
          const presetValue =
            project.id.includes('xcross') && project.venue.id === 'venue-wahana'
              ? 'magic-splash-27pj-xcross'
              : project.id.includes('2d-gallery') && project.venue.id === 'venue-2d-gallery'
                ? 'demo-2d-floorplan'
                : project.id.includes('blank')
                  ? 'blank-studio'
                  : project.venue.id === 'venue-wahana'
                    ? 'magic-splash-60pj'
                    : 'custom-venue';
          return (
            <select
              aria-label="Select studio preset"
              value={presetValue}
              onChange={(e) => {
                if (e.target.value !== 'custom-venue') {
                  onSelectPreset(e.target.value as PresetId);
                }
              }}
              className="max-w-[185px] rounded border border-slate-700 bg-[#090d14] px-1.5 py-1 font-medium text-slate-100"
            >
              {presetValue === 'custom-venue' && (
                <option value="custom-venue">Custom · {project.venue.name}</option>
              )}
              <option value="magic-splash-60pj">Magic Splash · 56-PJ 3-Screen</option>
              <option value="magic-splash-27pj-xcross">Magic Splash · 27-PJ X-Cross</option>
              <option value="demo-2d-floorplan">2D Extruded Gallery (18×12m)</option>
              <option value="blank-studio">Blank Studio (18×12m)</option>
            </select>
          );
        })()}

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
        className="flex shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-[#090d14] p-0.5"
      >
        <Camera className="ml-1.5 mr-1 h-3.5 w-3.5 text-slate-400" />
        {CAMERA_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onCameraMode(m.id)}
            className={`rounded px-2 py-1 font-medium transition ${
              project.cameraMode === m.id
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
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
          onClick={() => jsonFileRef.current?.click()}
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-slate-200 hover:border-slate-500"
          title="Open FieldLux .flx.json or VeldLux JSON"
        >
          <FileUp className="h-3.5 w-3.5" />
          Open
        </button>

        <button
          type="button"
          onClick={onExportFlxJson}
          className="rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-slate-200 hover:border-slate-500"
          title="Export FieldLux v1.1 compatible .flx.json"
        >
          .FLX
        </button>

        <button
          type="button"
          onClick={onExportTechRiderHtml}
          onContextMenu={(e) => {
            e.preventDefault();
            onExportTechRiderMd();
          }}
          className="flex items-center gap-1 rounded-md bg-cyan-600 px-2.5 py-1 font-medium text-white hover:bg-cyan-500"
          title="Export Printable Tech Rider Report (Right-click for .md)"
        >
          <Download className="h-3.5 w-3.5" />
          Rider
        </button>
      </div>
    </header>
  );
};
