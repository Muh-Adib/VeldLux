import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Grid,
  Plus,
  Radio,
  RefreshCw,
  Ruler,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  computeRulerScale,
  parseDxfToFloorPlan,
  PROJECTOR_CATALOG,
  resolveProjectorSpec,
  sampleLensView13Pt,
  solveCircularArray,
  solveFloorGrid,
  solveMirrorArray,
  solveWallSpan,
  type EnvironmentPatch,
  type FloorPlanPillar,
  type FloorPlanRoomPolygon,
  type FloorPlanSpec,
  type FloorPlanWallChain,
  type HeatmapMode,
  type HeatmapScale,
  type ProjectorHead,
  type QcAuditReport,
  type Vec2,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  resolveLiveSyncWsUrl,
  resolveMcpApiBaseUrl,
  type LiveSyncSessionInfo,
} from '../lib/liveSync';

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

/* ============================================================================
 * 1. Floating Heatmap Control Panel
 * ========================================================================== */
export const HeatmapOverlayPanel: React.FC<{
  project: VeldLuxProject;
  onPatchEnvironment: (patch: EnvironmentPatch) => void;
  onClose: () => void;
}> = ({ project, onPatchEnvironment, onClose }) => {
  const mode = project.heatmapMode ?? 'off';
  const scale = project.heatmapScale ?? 'absolute';

  return (
    <div
      role="region"
      aria-label="Photometric Heatmap controls"
      className="pointer-events-auto absolute right-3 top-14 z-20 w-72 rounded-lg border border-white/[0.1] bg-[#15171C]/95 p-3 text-xs shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
        <span className="flex items-center gap-1.5 font-semibold text-white">
          <Flame className="h-3.5 w-3.5 text-amber-400" />
          Photometric Heatmap
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Heatmap panel"
          className="rounded p-1 text-slate-400 hover:bg-[#1F222A] hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 space-y-2.5">
        <div>
          <span className="text-[11px] text-slate-400">Radiometric Metric</span>
          <div className="mt-1 grid grid-cols-2 gap-1">
            {(
              [
                ['off', 'Optical Sim'],
                ['lux', 'Surface Lux (lx)'],
                ['nit', 'Luminance (nit)'],
                ['mm-per-px', 'Pitch (mm/px)'],
                ['contrast-ratio', 'Contrast (CR)'],
                ['spl', 'Acoustic SPL (dB)'],
              ] as Array<[HeatmapMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => onPatchEnvironment({ heatmapMode: m })}
                className={`rounded px-2 py-1.5 text-left text-[11px] font-medium transition ${
                  mode === m
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                    : 'bg-[#1F222A] text-slate-300 hover:bg-[#1F222A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="text-[11px] text-slate-400">Scale Mode</span>
          <div className="mt-1 grid grid-cols-3 gap-1">
            {(
              [
                ['absolute', 'Absolute'],
                ['normalized', 'Norm'],
                ['deviation', 'Deviation'],
              ] as Array<[HeatmapScale, string]>
            ).map(([sc, label]) => (
              <button
                key={sc}
                type="button"
                onClick={() => onPatchEnvironment({ heatmapScale: sc })}
                className={`rounded px-2 py-1 font-medium ${
                  scale === sc
                    ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                    : 'bg-[#1F222A] text-slate-300 hover:bg-[#1F222A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Max Lux</span>
            <input
              type="number"
              min={20}
              max={5000}
              step={25}
              value={project.heatmapMaxLux ?? 380}
              onChange={(e) => onPatchEnvironment({ heatmapMaxLux: Number(e.target.value) })}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Target Lux</span>
            <input
              type="number"
              min={20}
              max={2000}
              step={10}
              value={project.heatmapTargetLux ?? 220}
              onChange={(e) => onPatchEnvironment({ heatmapTargetLux: Number(e.target.value) })}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
            />
          </label>
        </div>

        {/* False-color legend */}
        <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
          <div
            className="h-2.5 w-full rounded"
            style={{
              background:
                'linear-gradient(90deg, #1d107a 0%, #08b9e8 25%, #3feb64 50%, #fcd125 75%, #ef2a25 100%)',
            }}
          />
          <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
            <span>0</span>
            <span>{Math.round((project.heatmapMaxLux ?? 380) * 0.5)}</span>
            <span>{project.heatmapMaxLux ?? 380}+</span>
          </div>
        </div>

        {/* Estimated-value provenance notice — F-08: estimated vs measured separation */}
        <p className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1.5 text-[10px] leading-snug text-amber-200">
          All heatmap values are <span className="font-semibold">estimated:simulation</span> — computed
          from reflectance / screenGain / ambientLux assumptions, not measured on site.
        </p>

        <label className="flex cursor-pointer items-center justify-between pt-0.5 text-slate-200">
          <span>Show 3D Numeric Probes</span>
          <input
            type="checkbox"
            checked={Boolean(project.showHeatmapValues)}
            onChange={(e) => onPatchEnvironment({ showHeatmapValues: e.target.checked })}
            className="accent-[#2EE6A6]"
          />
        </label>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. 13-Point Lens View Distribution Modal
 * ========================================================================== */
export const LensViewModal: React.FC<{
  head: ProjectorHead;
  project: VeldLuxProject;
  onClose: () => void;
}> = ({ head, project, onClose }) => {
  useEscapeClose(onClose);
  const dist = sampleLensView13Pt(head, project.venue, {
    fogDensity: project.fogDensity,
    relativeHumidityPct: project.atmosphere?.relativeHumidityPct,
  });
  const ansi9 = dist.samples.slice(0, 9);
  const corners4 = dist.samples.slice(9);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`13-Point Lens View for ${head.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-xs shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F6FA]">
              <Eye className="h-4 w-4 text-[#FF7849]" />
              Lens View · 13-Point Distribution — {head.name}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              TR {head.throwRatio.toFixed(2)} · V-Shift {head.vShiftPct}% · H-Shift {head.hShiftPct}% ·{' '}
              {head.resX}×{head.resY}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Lens View"
            className="rounded p-1.5 text-slate-400 hover:bg-[#1F222A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary KPIs */}
        <div className="mt-3 grid grid-cols-4 gap-2">
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] uppercase text-slate-400">Center (C)</div>
            <div className="font-mono text-sm font-semibold text-amber-300">{dist.centerLux} lx</div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] uppercase text-slate-400">ANSI 9 Avg</div>
            <div className="font-mono text-sm font-semibold text-white">{dist.averageLux} lx</div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] uppercase text-slate-400">Uniformity (U)</div>
            <div className="font-mono text-sm font-semibold text-cyan-300">
              {Math.round(dist.uniformity * 100)}%
            </div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] uppercase text-slate-400">Off-Face Rays</div>
            <div
              className={`font-mono text-sm font-semibold ${
                dist.offFaceCount === 0 ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {dist.offFaceCount} / 13
            </div>
          </div>
        </div>

        {/* Estimated-value provenance notice — F-08: estimated vs measured separation */}
        <p className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1.5 text-[10px] leading-snug text-amber-200">
          All 13-point values are <span className="font-semibold">estimated:simulation</span> — computed
          from reflectance / screenGain assumptions, not measured on site.
        </p>

        {/* Optical Raster Reticle */}
        <div className="relative mt-3 aspect-[16/10] w-full rounded-lg border-2 border-cyan-500/40 bg-[#070b11] p-4">
          <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-2">
            {ansi9.map((s) => (
              <div
                key={s.id}
                className={`flex flex-col items-center justify-center rounded border p-1.5 ${
                  s.onFace
                    ? 'border-white/[0.1] bg-[#0C0D10]/80 text-slate-100'
                    : 'border-rose-500/60 bg-rose-950/40 text-rose-200'
                }`}
              >
                <span className="font-mono text-[10px] font-bold text-cyan-300">{s.label}</span>
                <span className="font-mono text-sm font-semibold">{s.lux} lx</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {s.nit} nit · {s.mmPerPx} mm/px
                </span>
              </div>
            ))}
          </div>

          {/* 4 Extreme Corner Badges */}
          {corners4.map((c) => {
            const posCls =
              c.label === 'NW'
                ? 'left-1.5 top-1.5'
                : c.label === 'NE'
                  ? 'right-1.5 top-1.5'
                  : c.label === 'SE'
                    ? 'bottom-1.5 right-1.5'
                    : 'bottom-1.5 left-1.5';
            return (
              <div
                key={c.id}
                className={`absolute ${posCls} rounded px-1.5 py-0.5 font-mono text-[10px] ${
                  c.onFace
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/50'
                }`}
              >
                {c.label}: {c.onFace ? `${c.lux}lx` : 'OFF-FACE'}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. 2D Floor Plan Calibration & 3D Wall Extrusion Studio Modal
 * ========================================================================== */
export const FloorPlanStudioModal: React.FC<{
  initialPlan?: FloorPlanSpec;
  initialDxfText?: string;
  initialVenueName?: string;
  getAuthHeaders?: () => Record<string, string>;
  onExtrude: (spec: FloorPlanSpec, venueName: string) => void;
  onClose: () => void;
}> = ({ initialPlan, initialDxfText, initialVenueName, getAuthHeaders, onExtrude, onClose }) => {
  useEscapeClose(onClose);

  const [venueName, setVenueName] = useState(
    initialVenueName ?? initialPlan?.fileName?.replace(/\.[^.]+$/, '') ?? 'Custom Extruded 2D Venue',
  );
  const [bgImageUrl, setBgImageUrl] = useState<string | undefined>(initialPlan?.imageUrl);
  const [rulerP1, setRulerP1] = useState<Vec2>(initialPlan?.ruler.p1 ?? { u: 100, v: 460 });
  const [rulerP2, setRulerP2] = useState<Vec2>(initialPlan?.ruler.p2 ?? { u: 500, v: 460 });
  const [realDistanceM, setRealDistanceM] = useState<number>(initialPlan?.ruler.realDistanceM ?? 16.0);
  const [wallHeightM, setWallHeightM] = useState<number>(4.2);
  const [wallThicknessM, setWallThicknessM] = useState<number>(0.22);
  const [tool, setTool] = useState<'trace-room' | 'ruler-p1' | 'ruler-p2' | 'add-pillar'>('trace-room');
  const [polyPts, setPolyPts] = useState<Vec2[]>(
    initialPlan?.walls[0]?.points ?? [
      { u: 100, v: 90 },
      { u: 500, v: 90 },
      { u: 500, v: 390 },
      { u: 280, v: 390 },
      { u: 280, v: 460 },
      { u: 100, v: 460 },
    ],
  );
  const [pillars, setPillars] = useState<Array<{ u: number; v: number }>>([
    { u: 300, v: 230 },
  ]);

  // CAD (.dwg / .dxf) multi-chain & layer import state
  const [rawDxfText, setRawDxfText] = useState<string | null>(initialDxfText ?? null);
  const [cadUnitOverride, setCadUnitOverride] = useState<'auto' | '1' | '0.01' | '0.001'>('auto');
  const [cadSpec, setCadSpec] = useState<FloorPlanSpec | null>(() => {
    if (initialDxfText) {
      return parseDxfToFloorPlan(initialDxfText, { wallHeightM: 4.2, wallThicknessM: 0.22 });
    }
    return null;
  });
  const [enabledCadLayers, setEnabledCadLayers] = useState<Record<string, boolean>>(() => {
    if (!cadSpec?.layers?.length) return {};
    return Object.fromEntries(cadSpec.layers.map((l) => [l, true]));
  });
  const [cadLoading, setCadLoading] = useState(false);
  const [cadNotice, setCadNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(
    initialDxfText && cadSpec
      ? {
          tone: 'info',
          text: `CAD loaded: ${cadSpec.walls.length} wall chains, ${cadSpec.pillars?.length ?? 0} pillars across ${cadSpec.layers?.length ?? 1} layers`,
        }
      : null,
  );

  const reparseCad = (
    dxfText: string,
    unitOverride: 'auto' | '1' | '0.01' | '0.001',
    heightM = wallHeightM,
    thicknessM = wallThicknessM,
  ) => {
    const unitScaleM = unitOverride === 'auto' ? undefined : Number(unitOverride);
    const parsed = parseDxfToFloorPlan(dxfText, {
      unitScaleM,
      wallHeightM: heightM,
      wallThicknessM: thicknessM,
    });
    setCadSpec(parsed);
    const layerNames = parsed.layers && parsed.layers.length > 0 ? parsed.layers : ['0'];
    setEnabledCadLayers((prev) => {
      const next: Record<string, boolean> = {};
      for (const ln of layerNames) {
        next[ln] = prev[ln] ?? true;
      }
      return next;
    });
    setCadNotice({
      tone: 'info',
      text: `CAD parsed: ${parsed.walls.length} wall chains, ${parsed.pillars?.length ?? 0} columns (scale ${parsed.detectedUnitScaleM ?? 1}× m/unit)`,
    });
    return parsed;
  };

  useEffect(() => {
    if (rawDxfText) {
      reparseCad(rawDxfText, cadUnitOverride, wallHeightM, wallThicknessM);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadUnitOverride]);

  const scaleMPerPx = computeRulerScale({
    p1: rulerP1,
    p2: rulerP2,
    realDistanceM,
    origin: { u: 300, v: 275 },
    rotationDeg: 0,
  });

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (cadSpec) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.round(((e.clientX - rect.left) / rect.width) * 600);
    const v = Math.round(((e.clientY - rect.top) / rect.height) * 520);
    if (tool === 'ruler-p1') {
      setRulerP1({ u, v });
      setTool('ruler-p2');
    } else if (tool === 'ruler-p2') {
      setRulerP2({ u, v });
      setTool('trace-room');
    } else if (tool === 'add-pillar') {
      setPillars((p) => [...p, { u, v }]);
    } else {
      setPolyPts((pts) => [...pts, { u, v }]);
    }
  };

  const handleUploadDrawing = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, '');
    if (ext === 'dxf') {
      const txt = await file.text();
      setVenueName(`CAD — ${baseName}`);
      setRawDxfText(txt);
      reparseCad(txt, cadUnitOverride, wallHeightM, wallThicknessM);
      return;
    }
    if (ext === 'dwg') {
      setCadLoading(true);
      setCadNotice({ tone: 'info', text: `Converting binary "${file.name}" via LibreDWG on MCP bridge…` });
      try {
        const form = new FormData();
        form.append('file', file);
        const res = await fetch(`${resolveMcpApiBaseUrl()}/api/cad/dwg-to-dxf`, {
          method: 'POST',
          headers: getAuthHeaders?.(),
          body: form,
        });
        const payload = (await res.json()) as {
          ok?: boolean;
          dxfText?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok || !payload.dxfText) {
          setCadNotice({
            tone: 'error',
            text: payload.error ?? `Gagal mengonversi DWG (${res.status})`,
          });
          return;
        }
        setVenueName(`DWG — ${baseName}`);
        setRawDxfText(payload.dxfText);
        reparseCad(payload.dxfText, cadUnitOverride, wallHeightM, wallThicknessM);
      } catch (err) {
        setCadNotice({
          tone: 'error',
          text: `Koneksi ke server konverter DWG gagal: ${err instanceof Error ? err.message : String(err)}`,
        });
      } finally {
        setCadLoading(false);
      }
      return;
    }
    const url = URL.createObjectURL(file);
    setCadSpec(null);
    setRawDxfText(null);
    setCadNotice(null);
    setBgImageUrl(url);
    setVenueName(`2D Plan — ${baseName}`);
  };

  const filteredCadSpec = useMemo((): FloorPlanSpec | null => {
    if (!cadSpec) return null;
    const activeLayers = new Set(
      Object.entries(enabledCadLayers)
        .filter(([, on]) => on)
        .map(([name]) => name),
    );
    const keepLayer = (layerName?: string) =>
      activeLayers.size === 0 || activeLayers.has(layerName ?? '0');
    const walls: FloorPlanWallChain[] = cadSpec.walls
      .filter((w) => keepLayer(w.layerName))
      .map((w) => ({
        ...w,
        heightM: wallHeightM,
        thicknessM: wallThicknessM,
      }));
    const cadPillars: FloorPlanPillar[] = (cadSpec.pillars ?? [])
      .filter((p) => keepLayer(p.layerName))
      .map((p) => ({ ...p, heightM: wallHeightM }));
    const rooms: FloorPlanRoomPolygon[] = cadSpec.rooms.map((r) => ({ ...r }));
    return {
      ...cadSpec,
      walls,
      pillars: cadPillars,
      rooms,
    };
  }, [cadSpec, enabledCadLayers, wallHeightM, wallThicknessM]);

  const handleApplyExtrude = () => {
    if (filteredCadSpec) {
      if (filteredCadSpec.walls.length === 0 && (filteredCadSpec.pillars?.length ?? 0) === 0) return;
      onExtrude(filteredCadSpec, venueName);
      onClose();
      return;
    }
    if (polyPts.length < 3) return;
    const spec: FloorPlanSpec = {
      fileName: `${venueName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
      imageUrl: bgImageUrl,
      widthUnits: 600,
      heightUnits: 520,
      ruler: {
        p1: rulerP1,
        p2: rulerP2,
        realDistanceM: Math.max(0.5, realDistanceM),
        origin: { u: 300, v: 260 },
        rotationDeg: 0,
      },
      walls: [
        {
          id: 'wall-perimeter-2d',
          name: 'Perimeter Walls',
          points: polyPts,
          closed: true,
          heightM: wallHeightM,
          baseElevationM: 0,
          thicknessM: wallThicknessM,
        },
      ],
      rooms: [
        {
          id: 'room-floor-2d',
          name: 'Interior Floor',
          outer: polyPts,
          elevationM: 0,
          sectorHint: venueName,
        },
      ],
      pillars: pillars.map((p, idx) => ({
        id: `pil-2d-${idx + 1}`,
        name: `Column-${idx + 1}`,
        center: p,
        widthM: 0.45,
        depthM: 0.45,
        heightM: wallHeightM,
      })),
    };
    onExtrude(spec, venueName);
    onClose();
  };

  const cadSvgView = useMemo(() => {
    if (!filteredCadSpec) return null;
    const allPts: Vec2[] = [];
    for (const w of filteredCadSpec.walls) allPts.push(...w.points);
    for (const p of filteredCadSpec.pillars ?? []) allPts.push(p.center);
    if (allPts.length === 0) return null;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const pt of allPts) {
      if (pt.u < minU) minU = pt.u;
      if (pt.u > maxU) maxU = pt.u;
      if (pt.v < minV) minV = pt.v;
      if (pt.v > maxV) maxV = pt.v;
    }
    const spanU = Math.max(1, maxU - minU);
    const spanV = Math.max(1, maxV - minV);
    const scale = Math.min(540 / spanU, 460 / spanV);
    const mapPt = (pt: Vec2) => ({
      x: 30 + (pt.u - minU) * scale,
      y: 30 + (pt.v - minV) * scale,
    });
    return {
      chains: filteredCadSpec.walls.map((w) => ({
        id: w.id,
        closed: w.closed,
        pts: w.points.map(mapPt),
      })),
      pillars: (filteredCadSpec.pillars ?? []).map((p) => ({
        id: p.id,
        ...mapPt(p.center),
      })),
    };
  }, [filteredCadSpec]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="2D Floor Plan to 3D Wall Extrusion Studio"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-4xl flex-col rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-xs shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Ruler className="h-4 w-4 text-cyan-400" />
              2D Floor Plan Calibration & 3D Wall Extrusion (`Modeling`)
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Upload a CAD `.dwg` / `.dxf` floorplan or 2D image (`PNG`, `JPG`, `SVG`), calibrate real
              meters or CAD layers, and extrude directly into a 1:1 BVH 3D Venue.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 2D Floor Plan Studio"
            className="rounded p-1.5 text-slate-400 hover:bg-[#1F222A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-[1fr_270px]">
          {/* Interactive 2D CAD Canvas */}
          <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#070a10]">
            <svg
              viewBox="0 0 600 520"
              onClick={handleSvgClick}
              className="h-[380px] w-full cursor-crosshair select-none"
              aria-label="Interactive 2D floor plan tracing canvas"
            >
              <defs>
                <pattern id="cadGrid" width="30" height="30" patternUnits="userSpaceOnUse">
                  <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#1e293b" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="600" height="520" fill="url(#cadGrid)" />
              {bgImageUrl && (
                <image href={bgImageUrl} x="0" y="0" width="600" height="520" opacity="0.45" />
              )}

              {cadSvgView ? (
                <>
                  {cadSvgView.chains.map((ch) =>
                    ch.closed ? (
                      <polygon
                        key={ch.id}
                        points={ch.pts.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="rgba(6, 182, 212, 0.12)"
                        stroke="#22d3ee"
                        strokeWidth="2.5"
                      />
                    ) : (
                      <polyline
                        key={ch.id}
                        points={ch.pts.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="2.5"
                      />
                    ),
                  )}
                  {cadSvgView.pillars.map((p) => (
                    <circle
                      key={p.id}
                      cx={p.x}
                      cy={p.y}
                      r="5"
                      fill="#f59e0b"
                      stroke="#fffbeb"
                      strokeWidth="1.5"
                    />
                  ))}
                </>
              ) : (
                <>
                  {/* Closed Room Polygon */}
                  {polyPts.length >= 2 && (
                    <polygon
                      points={polyPts.map((p) => `${p.u},${p.v}`).join(' ')}
                      fill="rgba(6, 182, 212, 0.14)"
                      stroke="#22d3ee"
                      strokeWidth="3"
                    />
                  )}
                  {polyPts.map((p, idx) => (
                    <g key={idx}>
                      <circle cx={p.u} cy={p.v} r="5" fill="#f8fafc" stroke="#0891b2" strokeWidth="2" />
                      <text x={p.u + 7} y={p.v - 6} fill="#cbd5e1" fontSize="10" fontFamily="monospace">
                        W{idx + 1}
                      </text>
                    </g>
                  ))}

                  {/* Structural Pillars */}
                  {pillars.map((p, idx) => (
                    <rect
                      key={idx}
                      x={p.u - 7}
                      y={p.v - 7}
                      width="14"
                      height="14"
                      fill="#f59e0b"
                      stroke="#fffbeb"
                      strokeWidth="1.5"
                    />
                  ))}

                  {/* 2-Point Calibration Ruler */}
                  <line
                    x1={rulerP1.u}
                    y1={rulerP1.v}
                    x2={rulerP2.u}
                    y2={rulerP2.v}
                    stroke="#f43f5e"
                    strokeWidth="2.5"
                    strokeDasharray="6 4"
                  />
                  <circle cx={rulerP1.u} cy={rulerP1.v} r="5.5" fill="#f43f5e" />
                  <circle cx={rulerP2.u} cy={rulerP2.v} r="5.5" fill="#f43f5e" />
                  <text
                    x={(rulerP1.u + rulerP2.u) / 2}
                    y={(rulerP1.v + rulerP2.v) / 2 - 8}
                    fill="#fda4af"
                    fontSize="12"
                    fontWeight="bold"
                    textAnchor="middle"
                    fontFamily="monospace"
                  >
                    Ruler: {realDistanceM}m ({(scaleMPerPx * 100).toFixed(2)} cm/px)
                  </text>
                </>
              )}
            </svg>
          </div>

          {/* Controls Sidebar */}
          <div className="flex flex-col justify-between space-y-3">
            <div className="space-y-2.5">
              <label className="block">
                <span className="text-[11px] text-slate-400">Venue Name</span>
                <input
                  type="text"
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2.5 py-1.5 text-white"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-400">Upload CAD / Drawing (`.dwg/.dxf/PNG/SVG`)</span>
                <input
                  type="file"
                  data-testid="floorplan-upload-input"
                  accept=".dwg,.dxf,.png,.jpg,.jpeg,.webp,.svg"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadDrawing(f);
                  }}
                  className="mt-1 block w-full text-[11px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-[#1F222A] file:px-2.5 file:py-1 file:text-xs file:text-cyan-300"
                />
              </label>

              {cadNotice && (
                <div
                  data-testid="floorplan-cad-status"
                  className={`rounded border px-2 py-1.5 text-[11px] leading-snug ${
                    cadNotice.tone === 'error'
                      ? 'border-rose-500/50 bg-rose-950/50 text-rose-200'
                      : 'border-cyan-500/40 bg-cyan-950/30 text-cyan-100'
                  }`}
                >
                  {cadLoading ? 'Converting CAD… ' : ''}
                  {cadNotice.text}
                </div>
              )}

              {cadSpec ? (
                <div className="space-y-2 rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">CAD Scale Unit</span>
                    <select
                      aria-label="CAD unit scale"
                      data-testid="floorplan-cad-unit-select"
                      value={cadUnitOverride}
                      onChange={(e) =>
                        setCadUnitOverride(e.target.value as 'auto' | '1' | '0.01' | '0.001')
                      }
                      className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-0.5 text-[11px] text-cyan-200"
                    >
                      <option value="auto">Auto ($INSUNITS)</option>
                      <option value="0.001">Millimeters (0.001×)</option>
                      <option value="0.01">Centimeters (0.01×)</option>
                      <option value="1">Meters (1×)</option>
                    </select>
                  </div>
                  {(cadSpec.layers?.length ?? 0) > 0 && (
                    <div>
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        CAD Layers ({cadSpec.layers?.length})
                      </div>
                      <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                        {cadSpec.layers?.map((ln) => (
                          <label
                            key={ln}
                            className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={enabledCadLayers[ln] ?? true}
                              onChange={(e) =>
                                setEnabledCadLayers((prev) => ({ ...prev, [ln]: e.target.checked }))
                              }
                              className="accent-[#2EE6A6]"
                            />
                            <span className="truncate font-mono">{ln}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCadSpec(null);
                      setRawDxfText(null);
                      setCadNotice(null);
                    }}
                    className="w-full rounded bg-[#1F222A] py-1 text-[10px] text-slate-300 hover:bg-white/[0.1]"
                  >
                    Switch Back to Manual 2D Trace
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                  <div className="font-semibold text-slate-200">Active Canvas Tool</div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setTool('trace-room')}
                      className={`rounded px-2 py-1 font-medium ${
                        tool === 'trace-room' ? 'bg-cyan-500/25 text-cyan-200' : 'bg-[#1F222A] text-slate-300'
                      }`}
                    >
                      + Wall Vertex
                    </button>
                    <button
                      type="button"
                      onClick={() => setTool('ruler-p1')}
                      className={`rounded px-2 py-1 font-medium ${
                        tool.startsWith('ruler') ? 'bg-rose-500/25 text-rose-200' : 'bg-[#1F222A] text-slate-300'
                      }`}
                    >
                      Pick 2-Pt Ruler
                    </button>
                    <button
                      type="button"
                      onClick={() => setTool('add-pillar')}
                      className={`rounded px-2 py-1 font-medium ${
                        tool === 'add-pillar' ? 'bg-amber-500/25 text-amber-200' : 'bg-[#1F222A] text-slate-300'
                      }`}
                    >
                      + Column
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPolyPts([]);
                        setPillars([]);
                      }}
                      className="rounded bg-[#1F222A] px-2 py-1 text-slate-300 hover:bg-white/[0.1]"
                    >
                      Clear Trace
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Ruler (m)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    disabled={Boolean(cadSpec)}
                    value={realDistanceM}
                    onChange={(e) => setRealDistanceM(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white disabled:opacity-40"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Height (m)</span>
                  <input
                    type="number"
                    step="0.2"
                    min="1.5"
                    value={wallHeightM}
                    onChange={(e) => setWallHeightM(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Thick (m)</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.08"
                    value={wallThicknessM}
                    onChange={(e) => setWallThicknessM(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              data-testid="floorplan-extrude-btn"
              disabled={
                cadLoading ||
                (filteredCadSpec
                  ? filteredCadSpec.walls.length === 0 &&
                    (filteredCadSpec.pillars?.length ?? 0) === 0
                  : polyPts.length < 3)
              }
              onClick={handleApplyExtrude}
              className="w-full rounded-md bg-[#FF7849] py-2 font-semibold text-[#0C0D10] hover:bg-[#ff8a61] disabled:opacity-40"
            >
              {filteredCadSpec
                ? `Extrude CAD to 3D Venue (${filteredCadSpec.walls.length} walls)`
                : `Extrude Mitered 3D Venue (${polyPts.length} pts)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. Automated Projector Array Placement Tool Modal
 * ========================================================================== */
export const PlacementToolModal: React.FC<{
  project: VeldLuxProject;
  onApplyHeads: (heads: ProjectorHead[]) => void;
  onClose: () => void;
}> = ({ project, onApplyHeads, onClose }) => {
  useEscapeClose(onClose);
  const b = project.venue.bounds;
  const [kind, setKind] = useState<'floor-grid' | 'wall-span' | 'circular' | 'mirror'>('floor-grid');
  const [groupId, setGroupId] = useState('');
  const [specId, setSpecId] = useState('epson-eb-pu1007b-elplu03s');
  const [namePrefix, setNamePrefix] = useState('AutoPJ');
  const defaultRigY =
    project.venue.trusses.length > 0
      ? Math.round(
          (project.venue.trusses.reduce((sum, t) => sum + t.yRig, 0) /
            project.venue.trusses.length) *
            10,
        ) / 10
      : Math.round(
          Math.min(
            b.max.y - 0.3,
            Math.max(b.min.y + 2.2, b.min.y + (b.max.y - b.min.y) * 0.8),
          ) * 10,
        ) / 10;
  const [yRig, setYRig] = useState(defaultRigY);
  const selectedPlacementResolved = resolveProjectorSpec(specId);
  const selectedPlacementSpec = selectedPlacementResolved.resolved ? selectedPlacementResolved.spec : undefined;
  const [xMin, setXMin] = useState(Math.round((b.min.x + 1) * 10) / 10);
  const [xMax, setXMax] = useState(Math.round((b.max.x - 1) * 10) / 10);
  const [zMin, setZMin] = useState(Math.round((b.min.z + 1) * 10) / 10);
  const [zMax, setZMax] = useState(Math.round((b.max.z - 1) * 10) / 10);
  const [throwDist, setThrowDist] = useState(5.0);
  const [circRadius, setCircRadius] = useState(6);
  const [circCount, setCircCount] = useState(6);
  const [circCenterX, setCircCenterX] = useState(Math.round(((b.min.x + b.max.x) / 2) * 10) / 10);
  const [circCenterZ, setCircCenterZ] = useState(Math.round(((b.min.z + b.max.z) / 2) * 10) / 10);
  const [mirrorAxis, setMirrorAxis] = useState<'x' | 'z'>('z');
  const [mirrorSelection, setMirrorSelection] = useState<string[]>([]);

  const previewHeads = useMemo(() => {
    if (kind === 'floor-grid') {
      return solveFloorGrid({
        xMin, xMax, zMin, zMax, yRig, specId, groupId, namePrefix,
      });
    }
    if (kind === 'wall-span') {
      return solveWallSpan({
        wallStart: { x: xMin, z: zMin },
        wallEnd: { x: xMax, z: zMin },
        throwDistanceM: throwDist,
        yRig,
        normalSide: -1,
        specId,
        groupId,
        namePrefix,
      });
    }
    if (kind === 'circular') {
      return solveCircularArray({
        centerX: circCenterX,
        centerZ: circCenterZ,
        radiusM: circRadius,
        count: circCount,
        yRig,
        specId,
        groupId,
        namePrefix,
      });
    }
    // mirror: mirror the heads of the currently selected group across an axis
    const source = project.projectors.filter((p) =>
      mirrorSelection.length > 0 ? mirrorSelection.includes(p.id) : p.groupId === groupId,
    );
    return solveMirrorArray(source, mirrorAxis, 'M');
  }, [kind, xMin, xMax, zMin, zMax, yRig, specId, groupId, namePrefix, throwDist, circCenterX, circCenterZ, circRadius, circCount, mirrorAxis, mirrorSelection, project.projectors]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Automated Projector Array Placement Tool"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-xs shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Grid className="h-4 w-4 text-cyan-400" />
            Projector Array Placement Solver
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Placement Tool"
            className="rounded p-1 text-slate-400 hover:bg-[#1F222A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setKind('floor-grid');
                setSpecId('epson-eb-pu1007b-elplu03s');
              }}
              className={`rounded py-1.5 font-medium ${
                kind === 'floor-grid'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                  : 'bg-[#1F222A] text-slate-300'
              }`}
            >
              Nadir Floor Grid (18–24%)
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('wall-span');
                setSpecId('epson-eb-l630su');
              }}
              className={`rounded py-1.5 font-medium ${
                kind === 'wall-span'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                  : 'bg-[#1F222A] text-slate-300'
              }`}
            >
              Zero-Keystone Wall Span
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('circular');
                setSpecId('epson-eb-pu1007b-elplu03s');
              }}
              className={`rounded py-1.5 font-medium ${
                kind === 'circular'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                  : 'bg-[#1F222A] text-slate-300'
              }`}
            >
              Circular Array
            </button>
            <button
              type="button"
              onClick={() => setKind('mirror')}
              className={`rounded py-1.5 font-medium ${
                kind === 'mirror'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                  : 'bg-[#1F222A] text-slate-300'
              }`}
            >
              Mirror Existing
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] text-slate-400">Target Screen Group (Optional)</span>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
              >
                <option value="">Independent (No Group)</option>
                {project.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-400">Projector Spec</span>
              <select
                value={specId}
                onChange={(e) => setSpecId(e.target.value)}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
              >
                {Object.values(PROJECTOR_CATALOG).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.brand} {s.model}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {selectedPlacementSpec && (
            <div
              data-testid="placement-spec-bounds"
              className="flex flex-wrap items-center justify-between gap-1 rounded border border-white/[0.08] bg-[#0C0D10] px-2 py-1 font-mono text-[10px] text-slate-300"
            >
              <span className="text-cyan-300">
                TR{' '}
                {selectedPlacementSpec.throwRatioMin === selectedPlacementSpec.throwRatioMax
                  ? `${selectedPlacementSpec.throwRatioMin.toFixed(2)}:1 Fixed`
                  : `${selectedPlacementSpec.throwRatioMin.toFixed(2)}–${selectedPlacementSpec.throwRatioMax.toFixed(2)}:1`}
              </span>
              <span>
                V-Shift{' '}
                {selectedPlacementSpec.vShiftMaxPct > 0
                  ? `${selectedPlacementSpec.vShiftMinPct ?? -selectedPlacementSpec.vShiftMaxPct}..+${selectedPlacementSpec.vShiftMaxPct}%`
                  : `Fixed ${selectedPlacementSpec.projectionOffsetPct ?? 0}%`}
              </span>
              <span className="text-amber-300">
                {selectedPlacementSpec.lumens.toLocaleString()} lm
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Prefix</span>
              <input
                type="text"
                value={namePrefix}
                onChange={(e) => setNamePrefix(e.target.value)}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Rig Y (m)</span>
              <input
                type="number"
                step="0.1"
                value={yRig}
                onChange={(e) => setYRig(Number(e.target.value))}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
              />
            </label>
            {kind === 'wall-span' && (
              <label className="block">
                <span className="text-[10px] text-slate-400">Throw D (m)</span>
                <input
                  type="number"
                  step="0.2"
                  value={throwDist}
                  onChange={(e) => setThrowDist(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                />
              </label>
            )}
          </div>

          {kind === 'circular' && (
            <div className="grid grid-cols-4 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Center X</span>
                <input
                  type="number"
                  value={circCenterX}
                  onChange={(e) => setCircCenterX(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Center Z</span>
                <input
                  type="number"
                  value={circCenterZ}
                  onChange={(e) => setCircCenterZ(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Radius (m)</span>
                <input
                  type="number"
                  step="0.5"
                  value={circRadius}
                  onChange={(e) => setCircRadius(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Count</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={circCount}
                  onChange={(e) => setCircCount(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
                />
              </label>
            </div>
          )}

          {kind === 'mirror' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Mirror Axis</span>
                <select
                  value={mirrorAxis}
                  onChange={(e) => setMirrorAxis(e.target.value as 'x' | 'z')}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="z">Z (X → -X)</option>
                  <option value="x">X (Z → -Z)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Source Heads</span>
                <select
                  value={mirrorSelection.length > 0 ? mirrorSelection[0] : groupId}
                  onChange={(e) => setMirrorSelection([])}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value={groupId}>All heads in selected group</option>
                </select>
              </label>
            </div>
          )}

          <div className="grid grid-cols-4 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">X Min</span>
              <input
                type="number"
                value={xMin}
                onChange={(e) => setXMin(Number(e.target.value))}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">X Max</span>
              <input
                type="number"
                value={xMax}
                onChange={(e) => setXMax(Number(e.target.value))}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Z Min</span>
              <input
                type="number"
                value={zMin}
                onChange={(e) => setZMin(Number(e.target.value))}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Z Max</span>
              <input
                type="number"
                value={zMax}
                onChange={(e) => setZMax(Number(e.target.value))}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
              />
            </label>
          </div>

          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2.5 text-slate-300">
            Synthesizes <strong className="font-mono text-cyan-300">{previewHeads.length}</strong>{' '}
            calibrated Projector Heads with healthy 18–22% seams.
          </div>

          <button
            type="button"
            onClick={() => {
              onApplyHeads(previewHeads);
              onClose();
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#FF7849] py-2 font-semibold text-[#0C0D10] hover:bg-[#ff8a61]"
          >
            <Plus className="h-4 w-4" />
            Add {previewHeads.length} Projectors to Scene
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. QC Audit & Gap Diagnostic Modal
 * ========================================================================== */
export const QcAuditModal: React.FC<{
  qc: QcAuditReport;
  onSelectHead: (id: string) => void;
  onClose: () => void;
}> = ({ qc, onSelectHead, onClose }) => {
  useEscapeClose(onClose);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Engineering QC Audit Report"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-xs shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            {qc.passed ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-amber-400" />
            )}
            1:1 Engineering QC Audit Report
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QC Audit Report"
            className="rounded p-1 text-slate-400 hover:bg-[#1F222A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 rounded border border-white/[0.08] bg-[#0C0D10] p-2.5 text-slate-200">
          {qc.summary}
        </p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] text-slate-400">Floor Coverage</div>
            <div className="font-mono text-sm font-semibold text-cyan-300">{qc.floorCoveragePct}%</div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] text-slate-400">Wall Alignment</div>
            <div className="font-mono text-sm font-semibold text-emerald-300">
              {qc.wallCoveragePct ?? 100}%
            </div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] text-slate-400">Avg Contrast (CR)</div>
            <div className="font-mono text-sm font-semibold text-amber-300">
              {qc.avgContrastRatio ?? 12}:1
            </div>
          </div>
        </div>

        {/* F-08: provenance notice — QC photometric values are simulation estimates */}
        <p className="mt-2 rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1.5 text-[10px] leading-snug text-amber-200">
          All photometric values are <span className="font-semibold">estimated:simulation</span> — not
          measured on site. Assumptions: {qc.assumptions.join('; ')}
        </p>

        {qc.blockedHeads.length > 0 && (
          <div className="mt-3 space-y-1">
            <div className="font-semibold text-rose-300">Blocked Projectors ({qc.blockedHeads.length})</div>
            {qc.blockedHeads.map((b) => (
              <button
                key={b.headId}
                type="button"
                onClick={() => {
                  onSelectHead(b.headId);
                  onClose();
                }}
                className="block w-full rounded bg-rose-950/40 px-2.5 py-1.5 text-left text-rose-200 hover:bg-rose-900/50"
              >
                {b.headId}: {b.clearanceNote}
              </button>
            ))}
          </div>
        )}

        {qc.floorGaps.length > 0 && (
          <div className="mt-3 max-h-32 overflow-y-auto rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="font-semibold text-amber-300">
              Uncovered Floor Sample Coordinates ({qc.floorGaps.length})
            </div>
            <div className="mt-1 flex flex-wrap gap-1 font-mono text-[10px] text-slate-400">
              {qc.floorGaps.slice(0, 16).map((g, i) => (
                <span key={i} className="rounded bg-[#1F222A] px-1.5 py-0.5">
                  ({g.x}m, {g.z}m · {g.sectorHint})
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 6. Live MCP HTTP + WebSocket Endpoint Modal
 * ========================================================================== */
export const McpStatusModal: React.FC<{
  mcpConnected: boolean;
  sessionInfo: LiveSyncSessionInfo | null;
  onRotateToken?: () => Promise<LiveSyncSessionInfo | null>;
  onCreateNewSession?: () => Promise<LiveSyncSessionInfo | null>;
  onClose: () => void;
}> = ({ mcpConnected, sessionInfo, onRotateToken, onCreateNewSession, onClose }) => {
  useEscapeClose(onClose);
  const [health, setHealth] = useState<{
    ok?: boolean;
    toolCount?: number;
    clients?: number;
    mcpUrl?: string;
    wsUrl?: string;
    authRequired?: boolean;
    activeSessionCount?: number;
    dwgConverterAvailable?: boolean;
    venueName?: string;
    projectorCount?: number;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [revealToken, setRevealToken] = useState(false);
  const [busyAction, setBusyAction] = useState<'rotate' | 'new' | null>(null);

  const apiBase = resolveMcpApiBaseUrl();
  const originBase =
    apiBase || (typeof window !== 'undefined' ? window.location.origin : 'https://staging-veldlux.udp.co.id');
  const authActive = Boolean(sessionInfo?.authRequired || health?.authRequired);
  const mcpUrl = sessionInfo?.mcpUrl ?? health?.mcpUrl ?? `${originBase}/mcp`;
  const wsUrl = sessionInfo?.wsUrl ?? health?.wsUrl ?? resolveLiveSyncWsUrl();
  const maskedToken = sessionInfo?.token
    ? revealToken
      ? sessionInfo.token
      : `${sessionInfo.token.slice(0, 6)}••••••••••••••••••••••••${sessionInfo.token.slice(-4)}`
    : authActive
      ? 'Menyiapkan token sesi…'
      : 'Local dev (no bearer token required)';

  const snippet = useMemo(() => {
    const serverConfig: Record<string, unknown> = {
      type: 'http',
      url: mcpUrl,
    };
    if (sessionInfo?.token) {
      serverConfig.headers = {
        Authorization: `Bearer ${sessionInfo.token}`,
      };
    }
    return JSON.stringify(
      {
        mcpServers: {
          veldlux: serverConfig,
        },
      },
      null,
      2,
    );
  }, [mcpUrl, sessionInfo?.token]);

  useEffect(() => {
    let active = true;
    void fetch(`${apiBase}/api/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setHealth(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [apiBase]);

  const copyText = (label: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(null), 1800);
  };

  const handleRotate = async () => {
    if (!onRotateToken || busyAction) return;
    setBusyAction('rotate');
    try {
      await onRotateToken();
    } finally {
      setBusyAction(null);
    }
  };

  const handleNewSession = async () => {
    if (!onCreateNewSession || busyAction) return;
    setBusyAction('new');
    try {
      await onCreateNewSession();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="MCP Server & LiveSync Status"
      data-testid="mcp-status-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-xs shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
          <div className="flex items-center gap-2">
            <Radio className={`h-4 w-4 ${mcpConnected || health?.ok ? 'text-[#2EE6A6]' : 'text-[#A6ABB8]'}`} />
            <h2 className="text-sm font-semibold text-[#F5F6FA]">
              PrismLux MCP Bridge & Streamable HTTP
            </h2>
            <span
              data-testid="mcp-auth-badge"
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                authActive
                  ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border border-white/[0.1] bg-[#1F222A] text-slate-300'
              }`}
            >
              <ShieldCheck className="h-3 w-3" />
              {authActive ? 'Bearer Auth Active' : 'Local Dev No-Auth'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MCP Status Modal"
            className="rounded p-1 text-slate-400 hover:bg-[#1F222A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] text-slate-400">LiveSync WS</div>
            <div className={`font-mono text-xs font-semibold ${mcpConnected ? 'text-cyan-300' : 'text-slate-400'}`}>
              {mcpConnected ? 'CONNECTED' : health?.ok ? 'READY' : 'OFFLINE'}
            </div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] text-slate-400">MCP Tools</div>
            <div className="font-mono text-xs font-semibold text-emerald-300">
              {health?.toolCount ?? 28} Tools
            </div>
          </div>
          <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2">
            <div className="text-[10px] text-slate-400">DWG Converter</div>
            <div
              className={`font-mono text-xs font-semibold ${
                health?.dwgConverterAvailable ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {health?.dwgConverterAvailable ? 'LibreDWG Ready' : 'Not Installed'}
            </div>
          </div>
        </div>

        {authActive && (
          <div className="mt-3 space-y-2 rounded-lg border border-cyan-500/25 bg-[#0C0D10] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] text-slate-400">Isolated Session ID (Terikat ke Aset 3D Tab Ini)</div>
                <div data-testid="mcp-session-id" className="font-mono text-[11px] font-semibold text-cyan-200">
                  {sessionInfo?.sessionId ?? 'Menginisialisasi sesi…'}
                </div>
              </div>
              {onCreateNewSession && (
                <button
                  type="button"
                  data-testid="mcp-new-session-btn"
                  disabled={busyAction !== null}
                  onClick={() => void handleNewSession()}
                  className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[10px] text-slate-200 hover:bg-white/[0.1] disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  {busyAction === 'new' ? 'Membuat…' : 'New Session'}
                </button>
              )}
            </div>

            <div>
              <div className="mb-0.5 text-[10px] text-slate-400">Session Bearer Token</div>
              <div className="flex items-center gap-1.5 rounded border border-white/[0.08] bg-[#070a10] px-2 py-1.5 font-mono text-[11px] text-emerald-200">
                <span data-testid="mcp-bearer-token" className="min-w-0 flex-1 truncate">
                  {maskedToken}
                </span>
                {sessionInfo?.token && (
                  <>
                    <button
                      type="button"
                      data-testid="mcp-toggle-token-btn"
                      onClick={() => setRevealToken((v) => !v)}
                      className="inline-flex items-center gap-1 rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.1]"
                    >
                      {revealToken ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      {revealToken ? 'Hide' : 'Reveal'}
                    </button>
                    <button
                      type="button"
                      data-testid="mcp-copy-token-btn"
                      onClick={() => copyText('token', sessionInfo.token)}
                      className="inline-flex items-center gap-1 rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.1]"
                    >
                      <Copy className="h-3 w-3" />
                      {copied === 'token' ? 'Copied' : 'Copy'}
                    </button>
                    {onRotateToken && (
                      <button
                        type="button"
                        data-testid="mcp-rotate-token-btn"
                        disabled={busyAction !== null}
                        onClick={() => void handleRotate()}
                        className="inline-flex items-center gap-1 rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-white/[0.1] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${busyAction === 'rotate' ? 'animate-spin' : ''}`} />
                        Rotate
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-2">
          <div>
            <div className="mb-0.5 text-[10px] text-slate-400">Streamable HTTP MCP Endpoint</div>
            <div className="flex items-center gap-1.5 rounded border border-white/[0.08] bg-[#0C0D10] px-2.5 py-1.5 font-mono text-[11px] text-cyan-200">
              <span data-testid="mcp-endpoint-url" className="min-w-0 flex-1 truncate">{mcpUrl}</span>
              <button
                type="button"
                onClick={() => copyText('mcp', mcpUrl)}
                className="inline-flex items-center gap-1 rounded bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.1]"
              >
                <Copy className="h-3 w-3" />
                {copied === 'mcp' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div>
            <div className="mb-0.5 text-[10px] text-slate-400">LiveSync WebSocket Endpoint</div>
            <div className="flex items-center gap-1.5 rounded border border-white/[0.08] bg-[#0C0D10] px-2.5 py-1.5 font-mono text-[11px] text-slate-200">
              <span className="min-w-0 flex-1 truncate">{wsUrl}</span>
              <button
                type="button"
                onClick={() => copyText('ws', wsUrl)}
                className="inline-flex items-center gap-1 rounded bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.1]"
              >
                <Copy className="h-3 w-3" />
                {copied === 'ws' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div>
            <div className="mb-0.5 flex items-center justify-between text-[10px] text-slate-400">
              <span>MCP Client Config Snippet (Claude / Cursor / Antigravity)</span>
              <button
                type="button"
                onClick={() => copyText('json', snippet)}
                className="text-cyan-300 hover:underline"
              >
                {copied === 'json' ? 'Copied JSON' : 'Copy JSON'}
              </button>
            </div>
            <pre data-testid="mcp-config-snippet" className="overflow-x-auto rounded border border-white/[0.08] bg-[#070a10] p-2 font-mono text-[10px] text-slate-300">
              {snippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
