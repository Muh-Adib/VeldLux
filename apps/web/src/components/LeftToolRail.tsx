import React from 'react';
import {
  Crosshair,
  Film,
  Flame,
  LayoutGrid,
  MousePointer2,
  Move,
  Pentagon,
  Plus,
  RotateCw,
  Ruler,
  Scaling,
  Sparkles,
  SquareDashed,
  User,
} from 'lucide-react';
import type { GizmoTransformMode } from './ProjectionGizmo';
import type { ViewportInteractionTool } from './Viewport3D';

export interface LeftToolRailProps {
  viewportTool: ViewportInteractionTool;
  onChangeViewportTool: (tool: ViewportInteractionTool) => void;
  gizmoMode: GizmoTransformMode;
  onChangeGizmoMode: (mode: GizmoTransformMode) => void;
  measureMode: boolean;
  onToggleMeasure: () => void;
  heatmapOpen: boolean;
  onToggleHeatmap: () => void;
  calibration1to1: boolean;
  onToggleCalibration1to1: () => void;
  onOpenAddProjector: () => void;
  onOpenFloorPlan: () => void;
  onOpenAutoPlace: () => void;
  onAddScaleFigure: () => void;
  onOpenMedia: () => void;
  /** Calibrate tool (scale / unit / up-axis) for imported 3D models & CAD plans. */
  calibrateOpen?: boolean;
  onToggleCalibrate?: () => void;
}

interface RailBtnProps {
  testId: string;
  label: string;
  active?: boolean;
  accent?: 'coral' | 'mint' | 'orchid';
  onClick: () => void;
  children: React.ReactNode;
}

function RailButton({
  testId,
  label,
  active = false,
  accent = 'coral',
  onClick,
  children,
}: RailBtnProps) {
  const activeClass =
    accent === 'mint'
      ? 'bg-[#2EE6A6]/18 text-[#2EE6A6] ring-1 ring-[#2EE6A6]/50 shadow-[0_0_12px_rgba(46,230,166,0.18)]'
      : accent === 'orchid'
        ? 'bg-[#C084FC]/18 text-[#C084FC] ring-1 ring-[#C084FC]/50 shadow-[0_0_12px_rgba(192,132,252,0.18)]'
        : 'bg-[#FF7849]/20 text-[#FF7849] ring-1 ring-[#FF7849]/55 shadow-[0_0_14px_rgba(255,120,73,0.22)]';

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-xl transition-all duration-150 ${
        active
          ? activeClass
          : 'text-[#A6ABB8] hover:bg-white/[0.07] hover:text-[#F5F6FA]'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Floating vertical icon rail on the left edge of the studio canvas.
 * Groups Transform, Create/Plan, and Inspection tools in compact 32x32 hit targets.
 */
export default function LeftToolRail({
  viewportTool,
  onChangeViewportTool,
  gizmoMode,
  onChangeGizmoMode,
  measureMode,
  onToggleMeasure,
  heatmapOpen,
  onToggleHeatmap,
  calibration1to1,
  onToggleCalibration1to1,
  onOpenAddProjector,
  onOpenFloorPlan,
  onOpenAutoPlace,
  onAddScaleFigure,
  onOpenMedia,
  calibrateOpen = false,
  onToggleCalibrate,
}: LeftToolRailProps) {
  return (
    <nav
      aria-label="Primary studio tool rail"
      data-testid="left-tool-rail"
      className="flex w-11 shrink-0 flex-col items-center justify-between rounded-2xl border border-white/[0.09] bg-[#15171C]/92 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      <div className="flex flex-col items-center gap-1" role="toolbar" aria-label="Transform tools">
        <RailButton
          testId="rail-select"
          label="Select tool (V)"
          active={viewportTool === 'select' && !measureMode}
          onClick={() => onChangeViewportTool('select')}
        >
          <MousePointer2 className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-move"
          label="Translate gizmo (G)"
          active={gizmoMode === 'translate'}
          onClick={() => {
            onChangeViewportTool('select');
            onChangeGizmoMode('translate');
          }}
        >
          <Move className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-rotate"
          label="Rotate gizmo (R)"
          active={gizmoMode === 'rotate'}
          onClick={() => {
            onChangeViewportTool('select');
            onChangeGizmoMode('rotate');
          }}
        >
          <RotateCw className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-aim"
          label="Aim target gizmo (T)"
          active={gizmoMode === 'aim'}
          onClick={() => {
            onChangeViewportTool('select');
            onChangeGizmoMode('aim');
          }}
        >
          <Crosshair className="h-4 w-4" />
        </RailButton>

        <div className="my-1 h-px w-6 bg-white/[0.08]" />

        <RailButton
          testId="rail-add-projector"
          label="Add projector"
          accent="coral"
          onClick={onOpenAddProjector}
        >
          <Plus className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-floor-plan"
          label="2D Floor Plan Calibration & 3D Wall Extrusion Studio"
          onClick={onOpenFloorPlan}
        >
          <LayoutGrid className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-draw-floor"
          label="Draw Floor polygon (meters, datum plane)"
          accent="mint"
          active={viewportTool === 'draw-floor'}
          onClick={() => onChangeViewportTool(viewportTool === 'draw-floor' ? 'select' : 'draw-floor')}
        >
          <Pentagon className="h-4 w-4" />
        </RailButton>
        {onToggleCalibrate && (
          <RailButton
            testId="rail-calibrate-model"
            label="Calibrate imported model scale, unit & up-axis"
            accent="orchid"
            active={calibrateOpen}
            onClick={onToggleCalibrate}
          >
            <Scaling className="h-4 w-4" />
          </RailButton>
        )}
        <RailButton
          testId="rail-auto-place"
          label="Smart Auto-Place Projectors"
          accent="orchid"
          onClick={onOpenAutoPlace}
        >
          <Sparkles className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-scale-figure"
          label="Add human scale figure (1.75 m)"
          onClick={onAddScaleFigure}
        >
          <User className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-media"
          label="Media Manager"
          onClick={onOpenMedia}
        >
          <Film className="h-4 w-4" />
        </RailButton>
      </div>

      <div className="flex flex-col items-center gap-1" role="toolbar" aria-label="Inspection tools">
        <div className="mb-1 h-px w-6 bg-white/[0.08]" />
        <RailButton
          testId="rail-measure"
          label="Measure 3D distance"
          accent="mint"
          active={measureMode}
          onClick={onToggleMeasure}
        >
          <Ruler className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-heatmap"
          label="Lux & Coverage Heatmap"
          accent="mint"
          active={heatmapOpen}
          onClick={onToggleHeatmap}
        >
          <Flame className="h-4 w-4" />
        </RailButton>
        <RailButton
          testId="rail-calib-1to1"
          label="1:1 Square Calibration Blueprint"
          accent="orchid"
          active={calibration1to1}
          onClick={onToggleCalibration1to1}
        >
          <SquareDashed className="h-4 w-4" />
        </RailButton>
      </div>
    </nav>
  );
}
