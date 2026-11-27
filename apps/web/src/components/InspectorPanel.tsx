import React from 'react';
import { AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react';
import {
  measureHead,
  PROJECTOR_CATALOG,
  type ProjectorHead,
  type StageFixture,
  type VeldLuxProject,
} from '@veldlux/core';

interface InspectorPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onUpdateProjector: (head: ProjectorHead) => void;
  onDeleteProjector: (id: string) => void;
  onUpdateFixture: (fx: StageFixture) => void;
  onDeleteFixture: (id: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  selectedId,
  onUpdateProjector,
  onDeleteProjector,
  onUpdateFixture,
  onDeleteFixture,
}) => {
  const unitMult = project.displayUnit === 'mm' ? 1000 : 1;
  const fmt = (m: number) =>
    project.displayUnit === 'mm' ? String(Math.round(m * 1000)) : m.toFixed(2);
  const parse = (raw: string) => {
    const n = Number(raw);
    return Number.isFinite(n) ? n / unitMult : 0;
  };

  const pj = project.projectors.find((p) => p.id === selectedId);
  const fx = project.fixtures.find((f) => f.id === selectedId);

  if (!pj && !fx) {
    return (
      <aside
        aria-label="Inspector"
        className="flex h-full w-80 shrink-0 flex-col border-l border-slate-800 bg-[#0d121b] p-4 text-xs text-slate-400"
      >
        <div className="font-semibold uppercase tracking-wider text-slate-300">Inspector</div>
        <p className="mt-3 leading-relaxed">
          Select any Projector Head or Stage Fixture in the 3D viewport or Layers panel to inspect
          real-time optical telemetry, truss clearance, and coordinates.
        </p>
        <div className="mt-4 rounded-md border border-slate-800 bg-[#090d14] p-3 space-y-1.5">
          <div className="font-semibold text-slate-200">Venue Summary</div>
          <div className="flex justify-between">
            <span>Footprint</span>
            <span className="font-mono text-slate-200">
              {(project.venue.bounds.max.x - project.venue.bounds.min.x).toFixed(1)} ×{' '}
              {(project.venue.bounds.max.z - project.venue.bounds.min.z).toFixed(1)} m
            </span>
          </div>
          <div className="flex justify-between">
            <span>Overhead Trusses</span>
            <span className="font-mono text-cyan-300">{project.venue.trusses.length} beams</span>
          </div>
          <div className="flex justify-between">
            <span>Soffit Obstacles</span>
            <span className="font-mono text-amber-300">{project.venue.soffits.length} detected</span>
          </div>
        </div>
      </aside>
    );
  }

  if (pj) {
    const tel = measureHead(pj, project.venue);
    return (
      <aside
        aria-label="Projector inspector"
        className="flex h-full w-80 shrink-0 flex-col overflow-y-auto border-l border-slate-800 bg-[#0d121b] p-3 text-xs space-y-3"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div>
            <div className="text-sm font-semibold text-white">{pj.name}</div>
            <div className="text-[11px] text-slate-400">
              {pj.mountMode === 'nadir' ? 'Nadir Floor Rig (Tilt-Locked 0°)' : 'Cross-Room Wall Rig'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDeleteProjector(pj.id)}
            aria-label="Delete projector"
            className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        {/* Clearance & Spec Banner */}
        <div
          className={`flex items-start gap-2 rounded-md p-2.5 ${
            tel.clearance === 'ok'
              ? 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/30'
              : 'bg-rose-500/15 text-rose-200 ring-1 ring-rose-500/40'
          }`}
        >
          {tel.clearance === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <div>
            <div className="font-semibold">
              {tel.clearance === 'ok' ? 'Clearance & Spec OK' : `Alert: ${tel.clearance}`}
            </div>
            {tel.clearanceNote && <div className="mt-0.5 text-[11px] opacity-90">{tel.clearanceNote}</div>}
          </div>
        </div>

        {/* Real-Time Optical Telemetry */}
        <div className="grid grid-cols-2 gap-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div>
            <div className="text-[10px] uppercase text-slate-500">Axial Throw</div>
            <div className="font-mono text-sm font-semibold text-white">
              {project.displayUnit === 'mm'
                ? `${Math.round(tel.axialThrowM * 1000)} mm`
                : `${tel.axialThrowM.toFixed(2)} m`}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Illuminance</div>
            <div className="font-mono text-sm font-semibold text-amber-300">
              {tel.centerLux} lx <span className="text-[10px] text-slate-400">({tel.centerNit} nit)</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Pixel Density</div>
            <div className="font-mono text-sm font-semibold text-cyan-300">
              {tel.pixelDensityMmPerPx} mm/px
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Surface Tilt</div>
            <div className="font-mono text-sm font-semibold text-emerald-300">
              {tel.surfaceTiltDeg}°
            </div>
          </div>
        </div>

        {/* Manufacturer Catalog & Screen Group */}
        <div className="space-y-2">
          <label className="block">
            <span className="text-[11px] text-slate-400">Hardware Spec (Real Brand)</span>
            <select
              value={pj.specId}
              onChange={(e) => {
                const spec = PROJECTOR_CATALOG[e.target.value];
                if (spec) {
                  onUpdateProjector({
                    ...pj,
                    specId: spec.id,
                    lumens: spec.lumens,
                    resX: spec.resX,
                    resY: spec.resY,
                    throwRatio: Math.max(spec.throwRatioMin, Math.min(spec.throwRatioMax, pj.throwRatio)),
                  });
                }
              }}
              className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2.5 py-1.5 text-slate-100"
            >
              {Object.values(PROJECTOR_CATALOG).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.brand} {s.model} · {s.lens}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Screen Group</span>
            <select
              value={pj.groupId}
              onChange={(e) => onUpdateProjector({ ...pj, groupId: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2.5 py-1.5 text-slate-100"
            >
              {project.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.orientation})
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Full-Width Coordinates (Never Truncated!) */}
        <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div className="font-semibold uppercase tracking-wider text-slate-400">
            Position ({project.displayUnit})
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis} className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">{axis}</span>
                <input
                  type="number"
                  step={project.displayUnit === 'mm' ? 50 : 0.05}
                  value={fmt(pj.position[axis])}
                  onChange={(e) =>
                    onUpdateProjector({
                      ...pj,
                      position: { ...pj.position, [axis]: parse(e.target.value) },
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white"
                />
              </label>
            ))}
          </div>

          <div className="pt-1 font-semibold uppercase tracking-wider text-slate-400">
            {pj.mountMode === 'nadir' ? 'Nadir Heading (°)' : 'Orientation (°)'}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Pitch</span>
              <input
                type="number"
                disabled={pj.mountMode === 'nadir'}
                value={pj.mountMode === 'nadir' ? -90 : pj.pitchDeg}
                onChange={(e) => onUpdateProjector({ ...pj, pitchDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                {pj.mountMode === 'nadir' ? 'Heading' : 'Yaw'}
              </span>
              <input
                type="number"
                value={pj.yawDeg}
                onChange={(e) => onUpdateProjector({ ...pj, yawDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Throw Ratio</span>
              <input
                type="number"
                step="0.01"
                value={pj.throwRatio}
                onChange={(e) => onUpdateProjector({ ...pj, throwRatio: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white"
              />
            </label>
          </div>
        </div>
      </aside>
    );
  }

  // Stage Fixture Inspector
  return (
    <aside
      aria-label="Stage fixture inspector"
      className="flex h-full w-80 shrink-0 flex-col overflow-y-auto border-l border-slate-800 bg-[#0d121b] p-3 text-xs space-y-3"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div>
          <div className="text-sm font-semibold text-white">{fx!.name}</div>
          <div className="text-[11px] uppercase text-amber-300">{fx!.kind}</div>
        </div>
        <button
          type="button"
          onClick={() => onDeleteFixture(fx!.id)}
          aria-label="Delete fixture"
          className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
        <div className="font-semibold uppercase tracking-wider text-slate-400">
          Position ({project.displayUnit})
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <label key={axis} className="block">
              <span className="text-[10px] font-bold uppercase text-slate-400">{axis}</span>
              <input
                type="number"
                value={fmt(fx!.position[axis])}
                onChange={(e) =>
                  onUpdateFixture({
                    ...fx!,
                    position: { ...fx!.position, [axis]: parse(e.target.value) },
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Color</span>
            <input
              type="color"
              value={fx!.colorHex}
              onChange={(e) => onUpdateFixture({ ...fx!, colorHex: e.target.value })}
              className="mt-0.5 h-8 w-full cursor-pointer rounded border border-slate-700 bg-[#0f141e]"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Intensity ({fx!.intensity}%)</span>
            <input
              type="range"
              min={0}
              max={100}
              value={fx!.intensity}
              onChange={(e) => onUpdateFixture({ ...fx!, intensity: Number(e.target.value) })}
              className="mt-2 w-full accent-cyan-400"
            />
          </label>
        </div>
      </div>
    </aside>
  );
};
