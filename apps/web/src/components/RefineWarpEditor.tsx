import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Grid2x2,
  PenTool,
  Plus,
  Scissors,
  Spline,
  Wand2,
} from 'lucide-react';
import {
  createWarpMeshGrid,
  ensureWarpMesh,
  sampleWarpSegmentPolyline,
  subdivideWarpMesh,
  toggleWarpPointCurveMode,
  updateWarpMeshPoint,
  type CameraMode,
  type CornerPinWarp,
  type OutputColorSettings,
  type PolygonMask,
  type ProjectorHead,
  type Vec2,
  type VeldLuxProject,
} from '@veldlux/core';

interface RefineWarpEditorProps {
  project: VeldLuxProject;
  activeHead: ProjectorHead;
  isSimulate: boolean;
  onSelectHead: (id: string) => void;
  onUpdateWarpAndMasks: (
    headId: string,
    cornerPin: CornerPinWarp | undefined,
    masks: PolygonMask[],
  ) => void;
  onUpdateHeadOutput?: (headId: string, outputAdjust: OutputColorSettings) => void;
  onAutoKeystone: () => void;
  onCameraMode?: (mode: CameraMode) => void;
  onOpenLensView?: (head: ProjectorHead) => void;
}

const SVG_W = 360;
const SVG_H = 225;

type DragTarget =
  | { kind: 'mesh-pt'; idx: number }
  | { kind: 'bezier-in'; idx: number }
  | { kind: 'bezier-out'; idx: number }
  | { kind: 'mask-pt'; maskId: string; idx: number };

export const RefineWarpEditor: React.FC<RefineWarpEditorProps> = ({
  project,
  activeHead,
  isSimulate,
  onSelectHead,
  onUpdateWarpAndMasks,
  onUpdateHeadOutput,
  onAutoKeystone,
  onCameraMode,
  onOpenLensView,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedPtIdx, setSelectedPtIdx] = useState<number>(0);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [drawingMaskMode, setDrawingMaskMode] = useState(false);
  const [draftMaskPts, setDraftMaskPts] = useState<Vec2[]>([]);
  const [draftMaskName, setDraftMaskName] = useState('Custom Mask');

  const warp = useMemo(() => ensureWarpMesh(activeHead.cornerPin), [activeHead.cornerPin]);
  const cols = warp.gridCols ?? 2;
  const rows = warp.gridRows ?? 2;
  const meshPoints = warp.meshPoints ?? [];
  const safeSelectedIdx = Math.min(Math.max(0, selectedPtIdx), Math.max(0, meshPoints.length - 1));
  const selectedPt = meshPoints[safeSelectedIdx];

  const outAdj: OutputColorSettings = activeHead.outputAdjust ?? {};
  const opacityPct = outAdj.opacityPct ?? 100;
  const brightnessPct = outAdj.brightnessPct ?? 100;
  const contrastPct = outAdj.contrastPct ?? 100;
  const gamma = outAdj.gamma ?? 1.0;
  const blackLevelPct = outAdj.blackLevelPct ?? 0;

  const clientToUv = (clientX: number, clientY: number): Vec2 => {
    const svg = svgRef.current;
    if (!svg) return { u: 0.5, v: 0.5 };
    const rect = svg.getBoundingClientRect();
    const u = Math.max(-0.2, Math.min(1.2, (clientX - rect.left) / Math.max(1, rect.width)));
    const v = Math.max(-0.2, Math.min(1.2, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    return {
      u: Math.round(u * 1000) / 1000,
      v: Math.round(v * 1000) / 1000,
    };
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!drawingMaskMode || isSimulate) return;
    const uv = clientToUv(e.clientX, e.clientY);
    setDraftMaskPts((prev) => [
      ...prev,
      { u: Math.max(0, Math.min(1, uv.u)), v: Math.max(0, Math.min(1, uv.v)) },
    ]);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragTarget || isSimulate) return;
    const uv = clientToUv(e.clientX, e.clientY);

    if (dragTarget.kind === 'mesh-pt') {
      const next = updateWarpMeshPoint(warp, dragTarget.idx, { u: uv.u, v: uv.v });
      onUpdateWarpAndMasks(activeHead.id, next, activeHead.masks);
      return;
    }
    if (dragTarget.kind === 'bezier-in' || dragTarget.kind === 'bezier-out') {
      const anchor = meshPoints[dragTarget.idx];
      if (!anchor) return;
      const du = Math.round((uv.u - anchor.u) * 1000) / 1000;
      const dv = Math.round((uv.v - anchor.v) * 1000) / 1000;
      const patch =
        dragTarget.kind === 'bezier-in'
          ? { curveMode: 'bezier' as const, cpIn: { u: du, v: dv } }
          : { curveMode: 'bezier' as const, cpOut: { u: du, v: dv } };
      const next = updateWarpMeshPoint(warp, dragTarget.idx, patch);
      onUpdateWarpAndMasks(activeHead.id, next, activeHead.masks);
      return;
    }
    if (dragTarget.kind === 'mask-pt') {
      const nextMasks = activeHead.masks.map((m) =>
        m.id !== dragTarget.maskId
          ? m
          : {
              ...m,
              points: m.points.map((pt, i) =>
                i === dragTarget.idx
                  ? { u: Math.max(0, Math.min(1, uv.u)), v: Math.max(0, Math.min(1, uv.v)) }
                  : pt,
              ),
            },
      );
      onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, nextMasks);
    }
  };

  // Precompute horizontal & vertical mesh curve polylines (Linear or Cubic Bezier per point!)
  const meshPaths = useMemo(() => {
    const paths: Array<{ key: string; d: string; isOuter: boolean; isBezier: boolean }> = [];
    if (meshPoints.length !== cols * rows) return paths;

    const toPathD = (pts: Vec2[]) =>
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.u * SVG_W).toFixed(1)} ${((1 - p.v) * SVG_H).toFixed(1)}`)
        .join(' ');

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = meshPoints[r * cols + c]!;
        const b = meshPoints[r * cols + c + 1]!;
        const poly = sampleWarpSegmentPolyline(a, b, 14, 'horizontal');
        paths.push({
          key: `h-${r}-${c}`,
          d: toPathD(poly),
          isOuter: r === 0 || r === rows - 1,
          isBezier: a.curveMode === 'bezier' || b.curveMode === 'bezier',
        });
      }
    }
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows - 1; r++) {
        const a = meshPoints[r * cols + c]!;
        const b = meshPoints[(r + 1) * cols + c]!;
        const poly = sampleWarpSegmentPolyline(a, b, 14, 'vertical');
        paths.push({
          key: `v-${c}-${r}`,
          d: toPathD(poly),
          isOuter: c === 0 || c === cols - 1,
          isBezier: a.curveMode === 'bezier' || b.curveMode === 'bezier',
        });
      }
    }
    return paths;
  }, [meshPoints, cols, rows]);

  const applyPresetGrid = (c: number, r: number, curveMode: 'linear' | 'bezier') => {
    const next = createWarpMeshGrid(c, r, { ...warp, enabled: true }, curveMode);
    setSelectedPtIdx(0);
    onUpdateWarpAndMasks(activeHead.id, next, activeHead.masks);
  };

  const setAllCurveMode = (mode: 'linear' | 'bezier') => {
    const next = {
      ...warp,
      enabled: true,
      mode: (mode === 'bezier' ? 'bezier-mesh' : cols > 2 || rows > 2 ? 'mesh-grid' : '4-corner') as CornerPinWarp['mode'],
      meshPoints: meshPoints.map((p) => ({ ...p, curveMode: mode })),
    };
    onUpdateWarpAndMasks(activeHead.id, next, activeHead.masks);
  };

  const patchOutput = (patch: Partial<OutputColorSettings>) => {
    onUpdateHeadOutput?.(activeHead.id, { ...outAdj, ...patch });
  };

  return (
    <div className="flex w-full items-stretch gap-3 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
      {/* Interactive Multi-Point Poly / Bezier Warp & Mask SVG */}
      <div className="flex shrink-0 flex-col gap-1">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          data-testid="refine-raster-svg"
          onClick={handleSvgClick}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragTarget(null)}
          onPointerLeave={() => setDragTarget(null)}
          className={`h-[188px] w-[300px] rounded border bg-[#0C0D10] select-none ${
            drawingMaskMode ? 'cursor-crosshair border-amber-400/70' : 'border-white/[0.1]'
          }`}
          aria-label={`Multi-point mesh warp and polygon mask canvas for ${activeHead.name}`}
        >
          {/* Reference background grid */}
          {[1, 2, 3].map((i) => (
            <g key={i}>
              <line x1={(i * SVG_W) / 4} y1={0} x2={(i * SVG_W) / 4} y2={SVG_H} stroke="#131d2e" />
              <line x1={0} y1={(i * SVG_H) / 4} x2={SVG_W} y2={(i * SVG_H) / 4} stroke="#131d2e" />
            </g>
          ))}

          {/* Saved Polygon Masks */}
          {activeHead.masks.map((m) => (
            <g key={m.id}>
              <polygon
                points={m.points.map((p) => `${p.u * SVG_W},${(1 - p.v) * SVG_H}`).join(' ')}
                fill={m.invert ? 'rgba(34, 211, 238, 0.22)' : 'rgba(244, 63, 94, 0.44)'}
                stroke={m.invert ? '#22d3ee' : '#fb7185'}
                strokeWidth="1.8"
              />
              {!isSimulate &&
                !drawingMaskMode &&
                m.points.map((p, idx) => (
                  <circle
                    key={`${m.id}-pt-${idx}`}
                    cx={p.u * SVG_W}
                    cy={(1 - p.v) * SVG_H}
                    r="4.5"
                    fill={m.invert ? '#22d3ee' : '#fb7185'}
                    stroke="#0f172a"
                    strokeWidth="1.5"
                    className="cursor-grab"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragTarget({ kind: 'mask-pt', maskId: m.id, idx });
                    }}
                  />
                ))}
            </g>
          ))}

          {/* Draft Freehand Polygon Mask */}
          {draftMaskPts.length > 0 && (
            <g>
              <polyline
                points={draftMaskPts.map((p) => `${p.u * SVG_W},${(1 - p.v) * SVG_H}`).join(' ')}
                fill={draftMaskPts.length >= 3 ? 'rgba(251, 191, 36, 0.22)' : 'none'}
                stroke="#fbbf24"
                strokeWidth="2"
                strokeDasharray="3 2"
              />
              {draftMaskPts.map((p, i) => (
                <circle
                  key={`draft-${i}`}
                  cx={p.u * SVG_W}
                  cy={(1 - p.v) * SVG_H}
                  r="4"
                  fill="#fbbf24"
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
              ))}
            </g>
          )}

          {/* Multi-Point Mesh / Bezier Curve Edges */}
          {meshPaths.map((seg) => (
            <path
              key={seg.key}
              d={seg.d}
              fill="none"
              stroke={seg.isBezier ? '#f59e0b' : seg.isOuter ? '#38bdf8' : '#0ea5e9'}
              strokeWidth={seg.isOuter ? 2 : 1.3}
              strokeDasharray={seg.isBezier ? undefined : seg.isOuter ? '4 2' : '2 2'}
              opacity={seg.isOuter ? 0.95 : 0.72}
            />
          ))}

          {/* Active Point Bezier Handles (when selected point is Bezier) */}
          {!drawingMaskMode && selectedPt && selectedPt.curveMode === 'bezier' && (
            <g>
              {selectedPt.cpIn && (
                <>
                  <line
                    x1={selectedPt.u * SVG_W}
                    y1={(1 - selectedPt.v) * SVG_H}
                    x2={(selectedPt.u + selectedPt.cpIn.u) * SVG_W}
                    y2={(1 - (selectedPt.v + selectedPt.cpIn.v)) * SVG_H}
                    stroke="#fbbf24"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={(selectedPt.u + selectedPt.cpIn.u) * SVG_W}
                    cy={(1 - (selectedPt.v + selectedPt.cpIn.v)) * SVG_H}
                    r="4.5"
                    fill="#fbbf24"
                    stroke="#0f172a"
                    strokeWidth="1.2"
                    className="cursor-grab"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (!isSimulate) setDragTarget({ kind: 'bezier-in', idx: safeSelectedIdx });
                    }}
                  />
                </>
              )}
              {selectedPt.cpOut && (
                <>
                  <line
                    x1={selectedPt.u * SVG_W}
                    y1={(1 - selectedPt.v) * SVG_H}
                    x2={(selectedPt.u + selectedPt.cpOut.u) * SVG_W}
                    y2={(1 - (selectedPt.v + selectedPt.cpOut.v)) * SVG_H}
                    stroke="#fbbf24"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={(selectedPt.u + selectedPt.cpOut.u) * SVG_W}
                    cy={(1 - (selectedPt.v + selectedPt.cpOut.v)) * SVG_H}
                    r="4.5"
                    fill="#fbbf24"
                    stroke="#0f172a"
                    strokeWidth="1.2"
                    className="cursor-grab"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (!isSimulate) setDragTarget({ kind: 'bezier-out', idx: safeSelectedIdx });
                    }}
                  />
                </>
              )}
            </g>
          )}

          {/* Draggable Mesh Control Points */}
          {!drawingMaskMode &&
            meshPoints.map((pt, idx) => {
              const isSelected = idx === safeSelectedIdx;
              const isBezier = pt.curveMode === 'bezier';
              return (
                <circle
                  key={`mesh-pt-${idx}`}
                  cx={pt.u * SVG_W}
                  cy={(1 - pt.v) * SVG_H}
                  r={isSelected ? 7.5 : 5.5}
                  fill={isBezier ? '#f59e0b' : '#22d3ee'}
                  stroke={isSelected ? '#ffffff' : '#0f172a'}
                  strokeWidth={isSelected ? 2.2 : 1.6}
                  className="cursor-grab"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedPtIdx(idx);
                    if (!isSimulate) setDragTarget({ kind: 'mesh-pt', idx });
                  }}
                />
              );
            })}
        </svg>

        <div className="flex items-center justify-between px-0.5 text-[10px] text-slate-400">
          <span>
            Mesh <strong className="text-cyan-300">{cols}×{rows}</strong> ({meshPoints.length} pts)
          </span>
          {selectedPt && (
            <span className="font-mono text-[9.5px] text-slate-300">
              Pt #{safeSelectedIdx + 1}: ({selectedPt.u.toFixed(2)}, {selectedPt.v.toFixed(2)}) ·{' '}
              <span className={selectedPt.curveMode === 'bezier' ? 'text-amber-300' : 'text-cyan-300'}>
                {selectedPt.curveMode === 'bezier' ? 'Bezier' : 'Linear'}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Right Controls: Resolume Arena / MadMapper Warp, Per-Point Curve, Masks & Output Color */}
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        {/* Row 1: Projector Selector, Warp Enabled, Lens Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous projector"
              onClick={() => {
                const idx = project.projectors.findIndex((p) => p.id === activeHead.id);
                const prev =
                  project.projectors[idx <= 0 ? project.projectors.length - 1 : idx - 1];
                if (prev) onSelectHead(prev.id);
              }}
              className="rounded border border-white/[0.1] bg-[#1F222A] p-1 text-slate-200 hover:border-[#2EE6A6]/40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <select
              aria-label="Active projector for warp and masking"
              value={activeHead.id}
              onChange={(e) => onSelectHead(e.target.value)}
              className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-semibold text-white"
            >
              {project.projectors.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.resX}×{p.resY})
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next projector"
              onClick={() => {
                const idx = project.projectors.findIndex((p) => p.id === activeHead.id);
                const next =
                  project.projectors[
                    idx < 0 || idx >= project.projectors.length - 1 ? 0 : idx + 1
                  ];
                if (next) onSelectHead(next.id);
              }}
              className="rounded border border-white/[0.1] bg-[#1F222A] p-1 text-slate-200 hover:border-[#2EE6A6]/40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>

            <label className="ml-1 flex items-center gap-1 text-[11px] text-slate-300">
              <input
                type="checkbox"
                disabled={isSimulate}
                checked={Boolean(activeHead.cornerPin?.enabled)}
                onChange={(e) =>
                  onUpdateWarpAndMasks(
                    activeHead.id,
                    { ...warp, enabled: e.target.checked },
                    activeHead.masks,
                  )
                }
                className="accent-[#2EE6A6]"
              />
              Warp Enabled
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="refine-auto-keystone-btn"
              disabled={isSimulate}
              onClick={onAutoKeystone}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              <Wand2 className="h-3 w-3" />
              Auto-Rectify 3D Keystone
            </button>
            {onCameraMode && (
              <button
                type="button"
                onClick={() => onCameraMode('lens-pov')}
                className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:border-[#2EE6A6]/40"
              >
                Lens POV
              </button>
            )}
            {onOpenLensView && (
              <button
                type="button"
                onClick={() => onOpenLensView(activeHead)}
                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
              >
                <Eye className="h-3.5 w-3.5" />
                Lens 13-Pt
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Multi-Point Poly / 2-Wall Fold & Per-Point Bezier Curve Controls */}
        <div className="flex flex-wrap items-center gap-1.5 rounded border border-white/[0.08] bg-[#0c121e] px-2 py-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            <Grid2x2 className="h-3 w-3 text-cyan-400" />
            Poly Mesh:
          </span>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => applyPresetGrid(2, 2, 'linear')}
            className={`rounded px-2 py-0.5 text-[10px] font-medium ${
              cols === 2 && rows === 2
                ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-500/50'
                : 'bg-[#1F222A] text-slate-300 hover:bg-white/[0.1]'
            }`}
          >
            2×2 Quad
          </button>
          <button
            type="button"
            data-testid="refine-2wall-preset-btn"
            disabled={isSimulate}
            onClick={() => applyPresetGrid(3, 2, 'linear')}
            title="Tambahkan titik tengah vertikal untuk 1 proyektor yang menembak 2 tembok bersudut"
            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
              cols === 3 && rows === 2
                ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-500/50'
                : 'bg-[#1F222A] text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            3×2 (2-Wall Fold)
          </button>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => applyPresetGrid(4, 3, 'bezier')}
            title="Grid 4×3 Bezier untuk dinding melengkung / kolom / dome"
            className={`rounded px-2 py-0.5 text-[10px] font-medium ${
              cols === 4 && rows === 3
                ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-500/50'
                : 'bg-[#1F222A] text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            4×3 Curved
          </button>
          <button
            type="button"
            data-testid="refine-add-col-btn"
            disabled={isSimulate || cols >= 8}
            onClick={() =>
              onUpdateWarpAndMasks(activeHead.id, subdivideWarpMesh(warp, 'col'), activeHead.masks)
            }
            className="inline-flex items-center gap-0.5 rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-white/[0.1] disabled:opacity-40"
          >
            <Plus className="h-3 w-3" /> Col
          </button>
          <button
            type="button"
            data-testid="refine-add-row-btn"
            disabled={isSimulate || rows >= 8}
            onClick={() =>
              onUpdateWarpAndMasks(activeHead.id, subdivideWarpMesh(warp, 'row'), activeHead.masks)
            }
            className="inline-flex items-center gap-0.5 rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-white/[0.1] disabled:opacity-40"
          >
            <Plus className="h-3 w-3" /> Row
          </button>

          <span className="mx-1 h-3.5 w-px bg-slate-700" />

          <button
            type="button"
            data-testid="refine-toggle-point-curve-btn"
            disabled={isSimulate || !selectedPt}
            onClick={() =>
              onUpdateWarpAndMasks(
                activeHead.id,
                toggleWarpPointCurveMode(warp, safeSelectedIdx),
                activeHead.masks,
              )
            }
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${
              selectedPt?.curveMode === 'bezier'
                ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60'
                : 'bg-[#1F222A] text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            <Spline className="h-3 w-3" />
            Pt #{safeSelectedIdx + 1}: {selectedPt?.curveMode === 'bezier' ? 'Bezier Curve' : 'Linear'}
          </button>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => setAllCurveMode('bezier')}
            className="rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-white/[0.1]"
          >
            All Bezier
          </button>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => setAllCurveMode('linear')}
            className="rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/[0.1]"
          >
            All Linear
          </button>
        </div>

        {/* Row 3: Resolume Arena / MadMapper Output Color & Transform Controls */}
        <div className="flex flex-wrap items-center gap-2 rounded border border-white/[0.07] bg-[#0b101b] px-2 py-1 text-[10px] text-slate-300">
          <label className="flex items-center gap-1">
            <span>Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              disabled={isSimulate}
              value={opacityPct}
              onChange={(e) => patchOutput({ opacityPct: Number(e.target.value) })}
              className="w-14 accent-[#2EE6A6]"
            />
            <span className="w-7 font-mono text-[9.5px] text-cyan-300">{opacityPct}%</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Bright</span>
            <input
              type="range"
              min={20}
              max={180}
              disabled={isSimulate}
              value={brightnessPct}
              onChange={(e) => patchOutput({ brightnessPct: Number(e.target.value) })}
              className="w-14 accent-[#2EE6A6]"
            />
            <span className="w-7 font-mono text-[9.5px]">{brightnessPct}%</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Contrast</span>
            <input
              type="range"
              min={20}
              max={180}
              disabled={isSimulate}
              value={contrastPct}
              onChange={(e) => patchOutput({ contrastPct: Number(e.target.value) })}
              className="w-14 accent-[#2EE6A6]"
            />
            <span className="w-7 font-mono text-[9.5px]">{contrastPct}%</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Gamma</span>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.1}
              disabled={isSimulate}
              value={gamma}
              onChange={(e) => patchOutput({ gamma: Number(e.target.value) })}
              className="w-12 accent-amber-400"
            />
            <span className="w-6 font-mono text-[9.5px]">{gamma.toFixed(1)}</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Black Lvl</span>
            <input
              type="range"
              min={0}
              max={25}
              disabled={isSimulate}
              value={blackLevelPct}
              onChange={(e) => patchOutput({ blackLevelPct: Number(e.target.value) })}
              className="w-12 accent-slate-400"
            />
            <span className="w-6 font-mono text-[9.5px]">{blackLevelPct}%</span>
          </label>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => patchOutput({ flipH: !outAdj.flipH })}
            title="Flip Horizontal"
            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] ${
              outAdj.flipH ? 'bg-cyan-500/25 text-cyan-200' : 'bg-[#1F222A] text-slate-300'
            }`}
          >
            <FlipHorizontal2 className="h-3 w-3" /> Flip H
          </button>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => patchOutput({ flipV: !outAdj.flipV })}
            title="Flip Vertical"
            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] ${
              outAdj.flipV ? 'bg-cyan-500/25 text-cyan-200' : 'bg-[#1F222A] text-slate-300'
            }`}
          >
            <FlipVertical2 className="h-3 w-3" /> Flip V
          </button>
        </div>

        {/* Row 4: Polygon Mask Tools & Reset */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!drawingMaskMode ? (
            <button
              type="button"
              data-testid="refine-draw-mask-btn"
              disabled={isSimulate}
              onClick={() => {
                setDrawingMaskMode(true);
                setDraftMaskPts([]);
              }}
              className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-500/30 disabled:opacity-40"
            >
              <PenTool className="h-3 w-3" />
              Draw Custom Polygon Mask
            </button>
          ) : (
            <div className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/30 px-2 py-0.5">
              <input
                type="text"
                value={draftMaskName}
                onChange={(e) => setDraftMaskName(e.target.value)}
                className="w-28 rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-white"
              />
              <button
                type="button"
                data-testid="refine-finish-mask-btn"
                disabled={draftMaskPts.length < 3}
                onClick={() => {
                  if (draftMaskPts.length < 3) return;
                  const newMask: PolygonMask = {
                    id: `mask-custom-${Date.now().toString(36)}`,
                    name: draftMaskName.trim() || `Mask ${activeHead.masks.length + 1}`,
                    points: draftMaskPts,
                    invert: false,
                    featherPct: 3,
                  };
                  onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, [
                    ...activeHead.masks,
                    newMask,
                  ]);
                  setDraftMaskPts([]);
                  setDrawingMaskMode(false);
                }}
                className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                Finish ({draftMaskPts.length} pts)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftMaskPts([]);
                  setDrawingMaskMode(false);
                }}
                className="rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-300"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={isSimulate}
            onClick={() =>
              onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, [
                ...activeHead.masks,
                {
                  id: `mask-pillar-${Date.now()}`,
                  name: 'Center Pillar Cutout',
                  points: [
                    { u: 0.43, v: 0.0 },
                    { u: 0.57, v: 0.0 },
                    { u: 0.57, v: 1.0 },
                    { u: 0.43, v: 1.0 },
                  ],
                  invert: false,
                  featherPct: 3,
                },
              ])
            }
            className="flex items-center gap-1 rounded bg-rose-500/20 px-2 py-1 font-medium text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/30 disabled:opacity-40"
          >
            <Scissors className="h-3 w-3" />+ Pillar Mask
          </button>

          <button
            type="button"
            disabled={isSimulate}
            onClick={() =>
              onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, [
                ...activeHead.masks,
                {
                  id: `mask-arch-${Date.now()}`,
                  name: 'Doorway Arch Cutout',
                  points: [
                    { u: 0.3, v: 0.0 },
                    { u: 0.7, v: 0.0 },
                    { u: 0.65, v: 0.68 },
                    { u: 0.5, v: 0.78 },
                    { u: 0.35, v: 0.68 },
                  ],
                  invert: false,
                  featherPct: 4,
                },
              ])
            }
            className="rounded bg-[#1F222A] px-2 py-1 text-slate-200 hover:bg-white/[0.1] disabled:opacity-40"
          >
            + Doorway Mask
          </button>

          <button
            type="button"
            disabled={isSimulate}
            onClick={() =>
              onUpdateWarpAndMasks(
                activeHead.id,
                createWarpMeshGrid(2, 2, { enabled: false }, 'linear'),
                activeHead.masks,
              )
            }
            className="rounded bg-[#1F222A] px-2 py-1 text-slate-300 hover:bg-white/[0.1] disabled:opacity-40"
          >
            Reset Warp
          </button>

          <button
            type="button"
            disabled={isSimulate}
            onClick={() =>
              onUpdateWarpAndMasks(
                activeHead.id,
                createWarpMeshGrid(2, 2, { enabled: false }, 'linear'),
                [],
              )
            }
            className="rounded bg-[#1F222A] px-2 py-1 text-slate-300 hover:bg-white/[0.1] disabled:opacity-40"
          >
            Reset Warp &amp; Masks ({activeHead.masks.length})
          </button>
        </div>

        {/* Row 5: Saved Masks Chip Strip */}
        {activeHead.masks.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeHead.masks.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1.5 rounded border border-white/[0.1] bg-[#0d131f] px-2 py-0.5 text-[10px] text-slate-200"
              >
                <span className="font-medium">{m.name}</span>
                <button
                  type="button"
                  disabled={isSimulate}
                  onClick={() =>
                    onUpdateWarpAndMasks(
                      activeHead.id,
                      activeHead.cornerPin,
                      activeHead.masks.map((x) => (x.id === m.id ? { ...x, invert: !x.invert } : x)),
                    )
                  }
                  className="rounded bg-[#1F222A] px-1 py-0.5 text-[9px] text-cyan-300 hover:bg-white/[0.1]"
                >
                  {m.invert ? 'Crop' : 'Cutout'}
                </button>
                <label className="flex items-center gap-0.5 text-[9px] text-slate-400">
                  F
                  <input
                    type="number"
                    min={0}
                    max={25}
                    disabled={isSimulate}
                    value={m.featherPct}
                    onChange={(e) =>
                      onUpdateWarpAndMasks(
                        activeHead.id,
                        activeHead.cornerPin,
                        activeHead.masks.map((x) =>
                          x.id === m.id ? { ...x, featherPct: Number(e.target.value) } : x,
                        ),
                      )
                    }
                    className="w-9 rounded border border-white/[0.1] bg-[#0C0D10] px-1 text-center text-[9px] text-white"
                  />
                  %
                </label>
                <button
                  type="button"
                  disabled={isSimulate}
                  onClick={() =>
                    onUpdateWarpAndMasks(
                      activeHead.id,
                      activeHead.cornerPin,
                      activeHead.masks.filter((x) => x.id !== m.id),
                    )
                  }
                  className="text-rose-400 hover:text-rose-300"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
