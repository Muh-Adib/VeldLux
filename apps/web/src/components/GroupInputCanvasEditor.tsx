import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Maximize2, SlidersHorizontal, Wand2 } from 'lucide-react';
import {
  distributeGroupSlicesEvenly,
  resolveCanvasAspectRatio,
  type CanvasAspectPreset,
  type ProjectorHead,
  type ScreenGroup,
  type SharedCanvasSlice,
} from '@veldlux/core';
import { loadMediaObjectUrl } from '../lib/mediaLibrary';

interface GroupInputCanvasEditorProps {
  group: ScreenGroup;
  members: ProjectorHead[];
  selectedHeadId?: string | null;
  disabled?: boolean;
  onSelectHead: (headId: string) => void;
  onUpdateGroup: (groupId: string, patch: Partial<ScreenGroup>) => void;
  onUpdateHeadSlice: (headId: string, slice: SharedCanvasSlice) => void;
}

const SLICE_COLORS = ['#22d3ee', '#facc15', '#e879f9', '#34d399', '#fb923c', '#60a5fa'];

type SliceDragMode =
  | { headId: string; mode: 'move' | 'left' | 'right' | 'top' | 'bottom'; startU: number; startV: number; orig: SharedCanvasSlice }
  | null;

const ASPECT_PRESETS: Array<{ value: CanvasAspectPreset; label: string }> = [
  { value: 'auto', label: 'Auto (Media / Surface)' },
  { value: '16:9', label: '16:9 (HD / 4K)' },
  { value: '16:10', label: '16:10 (WUXGA)' },
  { value: '21:9', label: '21:9 (Ultrawide)' },
  { value: '32:9', label: '32:9 (Dual Wide)' },
  { value: '4:3', label: '4:3 (Classic)' },
  { value: '1:1', label: '1:1 (Square)' },
  { value: '9:16', label: '9:16 (Portrait)' },
  { value: 'custom', label: 'Custom (W×H px)' },
];

export const GroupInputCanvasEditor: React.FC<GroupInputCanvasEditorProps> = ({
  group,
  members,
  selectedHeadId,
  disabled = false,
  onSelectHead,
  onUpdateGroup,
  onUpdateHeadSlice,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<SliceDragMode>(null);
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  const [autoOverlapPct, setAutoOverlapPct] = useState(18);

  const activeHead =
    members.find((m) => m.id === selectedHeadId) ?? members[0] ?? null;

  const fallbackAspect = useMemo(() => {
    if (group.surface && group.surface.widthM > 0 && group.surface.heightM > 0) {
      return group.surface.widthM / group.surface.heightM;
    }
    return Math.max(1, members.length) * (16 / 9);
  }, [group.surface, members.length]);

  const canvasAspect = resolveCanvasAspectRatio(
    group.canvasAspectMode,
    group.canvasWidthPx,
    group.canvasHeightPx,
    fallbackAspect,
  );

  // Load background media thumbnail/image for visual Input Selection
  useEffect(() => {
    const url = group.mediaUrl ?? '';
    if (group.mediaMode !== 'custom-media' || !url || group.mediaKind === 'video') {
      setBgUrl(null);
      return;
    }
    let revoked: string | null = null;
    let cancelled = false;
    if (url.startsWith('media-library://')) {
      loadMediaObjectUrl(url.slice('media-library://'.length)).then((u) => {
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        revoked = u;
        setBgUrl(u);
      });
    } else {
      setBgUrl(url);
    }
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [group.mediaUrl, group.mediaMode, group.mediaKind]);

  const getSlice = (head: ProjectorHead, idx: number): SharedCanvasSlice => {
    if (head.slice) return head.slice;
    const def = distributeGroupSlicesEvenly(members.length, autoOverlapPct);
    return (
      def[idx] ?? {
        uMin: 0,
        uMax: 1,
        vMin: 0,
        vMax: 1,
        edgeBlendLeft: 0,
        edgeBlendRight: 0,
        edgeBlendTop: 0,
        edgeBlendBottom: 0,
      }
    );
  };

  const clientToUv = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { u: 0.5, v: 0.5 };
    const r = el.getBoundingClientRect();
    return {
      u: Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))),
      v: Math.max(0, Math.min(1, 1 - (clientY - r.top) / Math.max(1, r.height))),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || disabled) return;
    const cur = clientToUv(e.clientX, e.clientY);
    const du = cur.u - drag.startU;
    const dv = cur.v - drag.startV;
    const o = drag.orig;
    const minSpan = 0.08;
    const r3 = (x: number) => Math.round(x * 1000) / 1000;

    let next: SharedCanvasSlice = { ...o };
    if (drag.mode === 'move') {
      const w = o.uMax - o.uMin;
      const h = o.vMax - o.vMin;
      const uMin = Math.max(0, Math.min(1 - w, o.uMin + du));
      const vMin = Math.max(0, Math.min(1 - h, o.vMin + dv));
      next = { ...o, uMin: r3(uMin), uMax: r3(uMin + w), vMin: r3(vMin), vMax: r3(vMin + h) };
    } else if (drag.mode === 'left') {
      next.uMin = r3(Math.max(0, Math.min(o.uMax - minSpan, o.uMin + du)));
    } else if (drag.mode === 'right') {
      next.uMax = r3(Math.min(1, Math.max(o.uMin + minSpan, o.uMax + du)));
    } else if (drag.mode === 'top') {
      next.vMax = r3(Math.min(1, Math.max(o.vMin + minSpan, o.vMax + dv)));
    } else if (drag.mode === 'bottom') {
      next.vMin = r3(Math.max(0, Math.min(o.vMax - minSpan, o.vMin + dv)));
    }
    onUpdateHeadSlice(drag.headId, next);
  };

  // Compute overlap rectangles between adjacent slices for real-time green blend visualization
  const overlapRects = useMemo(() => {
    const rects: Array<{ key: string; uMin: number; uMax: number; vMin: number; vMax: number; pct: number }> = [];
    const slices = members.map((m, i) => ({ id: m.id, s: getSlice(m, i) }));
    for (let i = 0; i < slices.length; i++) {
      for (let j = i + 1; j < slices.length; j++) {
        const a = slices[i]!.s;
        const b = slices[j]!.s;
        const uMin = Math.max(a.uMin, b.uMin);
        const uMax = Math.min(a.uMax, b.uMax);
        const vMin = Math.max(a.vMin, b.vMin);
        const vMax = Math.min(a.vMax, b.vMax);
        if (uMax - uMin > 0.005 && vMax - vMin > 0.005) {
          const avgW = ((a.uMax - a.uMin) + (b.uMax - b.uMin)) / 2;
          const pct = Math.round(((uMax - uMin) / Math.max(0.01, avgW)) * 100);
          rects.push({ key: `${slices[i]!.id}-${slices[j]!.id}`, uMin, uMax, vMin, vMax, pct });
        }
      }
    }
    return rects;
  }, [members]);

  const activeSlice = activeHead
    ? getSlice(activeHead, Math.max(0, members.findIndex((m) => m.id === activeHead.id)))
    : null;

  const blendGamma = group.blendGamma ?? 2.2;
  const blendPower = group.blendPower ?? 2.0;
  const blendLuminance = group.blendLuminance ?? 0.5;
  const blackLevelPct = group.blackLevelPct ?? 0;

  return (
    <div
      data-testid={`group-input-canvas-${group.id}`}
      className="space-y-2 rounded-md border border-white/[0.08] bg-[#0b101b] p-2.5"
    >
      {/* Header: Free Aspect Ratio + Auto-Distribute */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
          <Layers className="h-3.5 w-3.5 text-cyan-400" />
          <span>Input Selection &amp; Blending Canvas — {group.name}</span>
          <span className="rounded bg-[#1F222A] px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-300">
            {canvasAspect.toFixed(2)}:1
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <label className="flex items-center gap-1 text-slate-300">
            <Maximize2 className="h-3 w-3 text-slate-400" />
            <span>Canvas Ratio:</span>
            <select
              aria-label="Composition canvas aspect ratio"
              disabled={disabled}
              value={group.canvasAspectMode ?? 'auto'}
              onChange={(e) =>
                onUpdateGroup(group.id, {
                  canvasAspectMode: e.target.value as CanvasAspectPreset,
                })
              }
              className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-white"
            >
              {ASPECT_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          {group.canvasAspectMode === 'custom' && (
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={320}
                max={16384}
                disabled={disabled}
                value={group.canvasWidthPx ?? 3840}
                onChange={(e) =>
                  onUpdateGroup(group.id, { canvasWidthPx: Number(e.target.value) || 3840 })
                }
                className="w-14 rounded border border-white/[0.1] bg-[#1F222A] px-1 py-0.5 font-mono text-[10px] text-white"
                title="Composition Width (px)"
              />
              <span className="text-slate-500">×</span>
              <input
                type="number"
                min={240}
                max={8192}
                disabled={disabled}
                value={group.canvasHeightPx ?? 1080}
                onChange={(e) =>
                  onUpdateGroup(group.id, { canvasHeightPx: Number(e.target.value) || 1080 })
                }
                className="w-14 rounded border border-white/[0.1] bg-[#1F222A] px-1 py-0.5 font-mono text-[10px] text-white"
                title="Composition Height (px)"
              />
            </div>
          )}

          <div className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              max={40}
              disabled={disabled}
              value={autoOverlapPct}
              onChange={(e) => setAutoOverlapPct(Number(e.target.value))}
              className="w-11 rounded border border-white/[0.1] bg-[#1F222A] px-1 py-0.5 text-center font-mono text-[10px] text-emerald-300"
              title="Overlap %"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const dist = distributeGroupSlicesEvenly(members.length, autoOverlapPct);
                members.forEach((m, i) => {
                  if (dist[i]) onUpdateHeadSlice(m.id, dist[i]!);
                });
                onUpdateGroup(group.id, { blendEnabled: autoOverlapPct > 0 });
              }}
              className="inline-flex items-center gap-1 rounded bg-cyan-500/20 px-2 py-0.5 font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30 disabled:opacity-40"
            >
              <Wand2 className="h-3 w-3" />
              Auto-Slice ({autoOverlapPct}%)
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Master Canvas with Draggable / Resizable Projector Input Slices */}
      <div className="flex justify-center rounded border border-white/[0.08] bg-[#0C0D10] p-2">
        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDrag(null)}
          onPointerLeave={() => setDrag(null)}
          style={{
            aspectRatio: `${Math.max(0.4, Math.min(5.0, canvasAspect))}`,
            width: '100%',
            maxWidth: '720px',
            maxHeight: '190px',
          }}
          className="relative overflow-hidden rounded border border-white/[0.1] bg-[#0C0D10] select-none"
        >
          {/* Background media or calibration grid */}
          {bgUrl ? (
            <img
              src={bgUrl}
              alt={`${group.name} master canvas`}
              className={`pointer-events-none h-full w-full ${
                group.fitMode === 'fit'
                  ? 'object-contain'
                  : group.fitMode === 'stretch'
                    ? 'object-fill'
                    : group.fitMode === 'native'
                      ? 'object-none'
                      : 'object-cover'
              }`}
            />
          ) : (
            <div
              className="pointer-events-none h-full w-full opacity-35"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #334155 1px, transparent 1px), linear-gradient(to bottom, #334155 1px, transparent 1px)',
                backgroundSize: '24px 24px',
              }}
            />
          )}

          {/* Green Soft-Edge Overlap Zones */}
          {overlapRects.map((ov) => (
            <div
              key={ov.key}
              className="pointer-events-none absolute flex items-center justify-center border border-emerald-400/70 bg-emerald-500/25"
              style={{
                left: `${ov.uMin * 100}%`,
                width: `${(ov.uMax - ov.uMin) * 100}%`,
                top: `${(1 - ov.vMax) * 100}%`,
                height: `${(ov.vMax - ov.vMin) * 100}%`,
              }}
            >
              <span className="rounded bg-emerald-950/90 px-1 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                Blend {ov.pct}%
              </span>
            </div>
          ))}

          {/* Draggable / Resizable Projector Input Slices */}
          {members.map((m, idx) => {
            const s = getSlice(m, idx);
            const color = SLICE_COLORS[idx % SLICE_COLORS.length]!;
            const isSel = activeHead?.id === m.id;
            return (
              <div
                key={m.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectHead(m.id);
                  if (disabled) return;
                  const uv = clientToUv(e.clientX, e.clientY);
                  setDrag({ headId: m.id, mode: 'move', startU: uv.u, startV: uv.v, orig: s });
                }}
                style={{
                  left: `${s.uMin * 100}%`,
                  width: `${(s.uMax - s.uMin) * 100}%`,
                  top: `${(1 - s.vMax) * 100}%`,
                  height: `${(s.vMax - s.vMin) * 100}%`,
                  borderColor: color,
                  backgroundColor: isSel ? `${color}22` : `${color}10`,
                }}
                className={`absolute cursor-move border-2 transition-shadow ${
                  isSel ? 'z-20 ring-1 ring-white/80' : 'z-10 hover:z-20'
                }`}
              >
                <div
                  className="pointer-events-none inline-block px-1 py-0.5 font-mono text-[9px] font-bold text-slate-950"
                  style={{ backgroundColor: color }}
                >
                  {m.name} ({m.resX}×{m.resY})
                </div>

                {/* Resize handles: Left, Right, Top, Bottom */}
                {!disabled && (
                  <>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectHead(m.id);
                        const uv = clientToUv(e.clientX, e.clientY);
                        setDrag({ headId: m.id, mode: 'left', startU: uv.u, startV: uv.v, orig: s });
                      }}
                      className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/40"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectHead(m.id);
                        const uv = clientToUv(e.clientX, e.clientY);
                        setDrag({ headId: m.id, mode: 'right', startU: uv.u, startV: uv.v, orig: s });
                      }}
                      className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/40"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectHead(m.id);
                        const uv = clientToUv(e.clientX, e.clientY);
                        setDrag({ headId: m.id, mode: 'top', startU: uv.u, startV: uv.v, orig: s });
                      }}
                      className="absolute top-0 right-0 left-0 h-2 cursor-ns-resize bg-white/10 hover:bg-white/40"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectHead(m.id);
                        const uv = clientToUv(e.clientX, e.clientY);
                        setDrag({ headId: m.id, mode: 'bottom', startU: uv.u, startV: uv.v, orig: s });
                      }}
                      className="absolute right-0 bottom-0 left-0 h-2 cursor-ns-resize bg-white/10 hover:bg-white/40"
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Resolume Arena / MadMapper Soft-Edge Blending & Per-Slice Fine Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/[0.08] bg-[#0C0D10] px-2 py-1.5 text-[10px] text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
            <SlidersHorizontal className="h-3 w-3" /> Soft Edge:
          </span>
          <label className="flex items-center gap-1">
            <span>Gamma</span>
            <input
              type="range"
              min={1.0}
              max={3.5}
              step={0.1}
              disabled={disabled}
              value={blendGamma}
              onChange={(e) => onUpdateGroup(group.id, { blendGamma: Number(e.target.value) })}
              className="w-14 accent-emerald-400"
            />
            <span className="w-6 font-mono">{blendGamma.toFixed(1)}</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Power</span>
            <input
              type="range"
              min={1.0}
              max={4.0}
              step={0.1}
              disabled={disabled}
              value={blendPower}
              onChange={(e) => onUpdateGroup(group.id, { blendPower: Number(e.target.value) })}
              className="w-14 accent-emerald-400"
            />
            <span className="w-6 font-mono">{blendPower.toFixed(1)}</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Lum</span>
            <input
              type="range"
              min={0.2}
              max={1.0}
              step={0.05}
              disabled={disabled}
              value={blendLuminance}
              onChange={(e) => onUpdateGroup(group.id, { blendLuminance: Number(e.target.value) })}
              className="w-12 accent-emerald-400"
            />
            <span className="w-7 font-mono">{blendLuminance.toFixed(2)}</span>
          </label>
          <label className="flex items-center gap-1">
            <span>Black Comp</span>
            <input
              type="range"
              min={0}
              max={25}
              disabled={disabled}
              value={blackLevelPct}
              onChange={(e) => onUpdateGroup(group.id, { blackLevelPct: Number(e.target.value) })}
              className="w-12 accent-slate-400"
            />
            <span className="w-6 font-mono">{blackLevelPct}%</span>
          </label>
        </div>

        {activeHead && activeSlice && (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] text-slate-300">
            <span className="text-cyan-300">{activeHead.name}:</span>
            <span>
              U[{activeSlice.uMin.toFixed(2)}..{activeSlice.uMax.toFixed(2)}]
            </span>
            <span>
              V[{activeSlice.vMin.toFixed(2)}..{activeSlice.vMax.toFixed(2)}]
            </span>
            <label className="flex items-center gap-0.5">
              L
              <input
                type="number"
                min={0}
                max={45}
                disabled={disabled}
                value={Math.round(activeSlice.edgeBlendLeft * 100)}
                onChange={(e) =>
                  onUpdateHeadSlice(activeHead.id, {
                    ...activeSlice,
                    edgeBlendLeft: Math.max(0, Math.min(0.45, Number(e.target.value) / 100)),
                  })
                }
                className="w-10 rounded border border-white/[0.1] bg-[#0C0D10] px-1 text-center text-white"
              />
              %
            </label>
            <label className="flex items-center gap-0.5">
              R
              <input
                type="number"
                min={0}
                max={45}
                disabled={disabled}
                value={Math.round(activeSlice.edgeBlendRight * 100)}
                onChange={(e) =>
                  onUpdateHeadSlice(activeHead.id, {
                    ...activeSlice,
                    edgeBlendRight: Math.max(0, Math.min(0.45, Number(e.target.value) / 100)),
                  })
                }
                className="w-10 rounded border border-white/[0.1] bg-[#0C0D10] px-1 text-center text-white"
              />
              %
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
