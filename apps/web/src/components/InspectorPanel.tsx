import React from 'react';
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Copy,
  Eye,
  Lock,
  Power,
  Trash2,
  Unlock,
} from 'lucide-react';
import { EquipmentInventoryPanel } from './EquipmentInventoryPanel';
import {
  measureHead,
  PROJECTOR_CATALOG,
  type AmbientPreset,
  type EnvironmentPatch,
  type ProjectorHead,
  type ProjectorPatternOverlay,
  type ScreenGroup,
  type StageFixture,
  type VeldLuxProject,
} from '@veldlux/core';

interface InspectorPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onUpdateProjector: (head: ProjectorHead) => void;
  onSnapProjectorToTruss: (id: string) => void;
  onDuplicateProjector: (head: ProjectorHead) => void;
  onOpenLensView: (head: ProjectorHead) => void;
  onDeleteProjector: (id: string) => void;
  onUpdateFixture: (fx: StageFixture) => void;
  onDeleteFixture: (id: string) => void;
  onPatchEnvironment: (patch: EnvironmentPatch) => void;
  onUpdateGroup: (grp: ScreenGroup) => void;
}

const AMBIENT_PRESETS: Array<{ id: AmbientPreset; label: string; lux: number }> = [
  { id: 'full-blackout', label: 'Full Blackout (0 lx)', lux: 0 },
  { id: 'dark-ride', label: 'Dark Ride (15 lx)', lux: 15 },
  { id: 'dim-indoor', label: 'Dim Indoor (50 lx)', lux: 50 },
  { id: 'work-lights', label: 'Work Lights (250 lx)', lux: 250 },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  selectedId,
  onUpdateProjector,
  onSnapProjectorToTruss,
  onDuplicateProjector,
  onOpenLensView,
  onDeleteProjector,
  onUpdateFixture,
  onDeleteFixture,
  onPatchEnvironment,
  onUpdateGroup,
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

  /* ==========================================================================
   * Venue, Material & Lighting Environment Inspector (When Nothing Selected)
   * ======================================================================== */
  if (!pj && !fx) {
    return (
      <aside
        aria-label="Venue and Environment Inspector"
        className="flex h-full w-80 shrink-0 flex-col overflow-y-auto border-l border-slate-800 bg-[#0d121b] p-3 text-xs text-slate-300 space-y-3"
      >
        {project.workspaceMode === 'simulate' && (
          <p
            data-testid="inspector-simulate-notice"
            className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1.5 text-[11px] leading-snug text-amber-200"
          >
            <span className="font-semibold">Simulate mode</span> — design edits are locked.
            Switch back to Design to edit (Shift+1 or the TopBar toggle).
          </p>
        )}
        <div className="border-b border-slate-800 pb-2">
          <div className="font-semibold uppercase tracking-wider text-white">
            Venue & Lighting Studio
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Configure architectural reflectance, ambient stray light, atmospheric fog, and 3D aids.
          </p>
        </div>

        <div className="rounded-md border border-slate-800 bg-[#090d14] p-2.5 space-y-1.5">
          <div className="font-semibold text-slate-200">{project.venue.name}</div>
          <div className="flex justify-between">
            <span className="text-slate-400">1:1 Footprint</span>
            <span className="font-mono text-slate-100">
              {(project.venue.bounds.max.x - project.venue.bounds.min.x).toFixed(1)} ×{' '}
              {(project.venue.bounds.max.z - project.venue.bounds.min.z).toFixed(1)} m
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Source Scale</span>
            <span className="font-mono text-emerald-300">
              {project.venue.scaleFactor}× ({project.venue.sourceUnit} → m)
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Rigging Trusses / Soffits</span>
            <span className="font-mono text-cyan-300">
              {project.venue.trusses.length} / {project.venue.soffits.length}
            </span>
          </div>
        </div>

        {/* A04 Equipment Inventory (read-only aggregation, estimated:* provenance) */}
        <EquipmentInventoryPanel
          fixtures={project.fixtures}
          projectors={project.projectors}
          project={project}
        />

        {/* Ambient Light & Contrast Settings */}
        <div className="rounded-md border border-slate-800 bg-[#090d14] p-2.5 space-y-2">
          <div className="font-semibold uppercase tracking-wider text-slate-300">
            Ambient Light & Surface Optics
          </div>

          <label className="block">
            <span className="text-[11px] text-slate-400">Ambient Preset</span>
            <select
              value={project.ambientPreset ?? 'dark-ride'}
              onChange={(e) => {
                const found = AMBIENT_PRESETS.find((p) => p.id === e.target.value);
                if (found) {
                  onPatchEnvironment({ ambientPreset: found.id, ambientLux: found.lux });
                }
              }}
              className="mt-1 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1.5 text-white"
            >
              {AMBIENT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom Lux</option>
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Ambient (lx)</span>
              <input
                type="number"
                min={0}
                max={2000}
                step={5}
                value={project.ambientLux}
                onChange={(e) =>
                  onPatchEnvironment({
                    ambientLux: Number(e.target.value),
                    ambientPreset: 'custom',
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Reflectance</span>
              <input
                type="number"
                min={0.05}
                max={0.95}
                step={0.05}
                value={project.venue.reflectance}
                onChange={(e) => onPatchEnvironment({ reflectance: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Screen Gain</span>
              <input
                type="number"
                min={0.5}
                max={2.5}
                step={0.1}
                value={project.venue.screenGain ?? 1.0}
                onChange={(e) => onPatchEnvironment({ screenGain: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
          </div>

          <label className="block pt-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>Layout Clay Brightness</span>
              <span className="font-mono text-slate-200">
                {Math.round(project.layoutBrightness * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.4}
              step={0.05}
              value={project.layoutBrightness}
              onChange={(e) => onPatchEnvironment({ layoutBrightness: Number(e.target.value) })}
              className="mt-1 w-full accent-cyan-400"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>Atmospheric Fog / Haze Attenuation</span>
              <span className="font-mono text-emerald-300">
                {Math.round((project.fogDensity ?? 0) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.8}
              step={0.04}
              value={project.fogDensity ?? 0}
              onChange={(e) => onPatchEnvironment({ fogDensity: Number(e.target.value) })}
              className="mt-1 w-full accent-emerald-400"
            />
          </label>
        </div>

        {/* Viewport Diagnostic Toggles */}
        <div className="rounded-md border border-slate-800 bg-[#090d14] p-2.5 space-y-2">
          <div className="font-semibold uppercase tracking-wider text-slate-300">
            3D Diagnostic Overlays
          </div>
          {(
            [
              ['ceilingLidHidden', 'Clip Roof Lid (Open Rigging View)', project.venue.ceilingLidHidden !== false],
              ['humanReferenceVisible', '1.75 m Human Scale Reference', project.humanReferenceVisible !== false],
              ['wireframeOverlay', 'Mesh Triangle Wireframe', Boolean(project.wireframeOverlay)],
              ['faceNormalOverlay', 'Surface Normal RGB Map', Boolean(project.faceNormalOverlay)],
            ] as Array<[keyof EnvironmentPatch, string, boolean]>
          ).map(([key, label, checked]) => (
            <label key={key} className="flex cursor-pointer items-center justify-between">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onPatchEnvironment({ [key]: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>
          ))}
        </div>
      </aside>
    );
  }

  /* ==========================================================================
   * Projector Head Inspector
   * ======================================================================== */
  if (pj) {
    const tel = measureHead(pj, project.venue, project.ambientLux);
    const spec = PROJECTOR_CATALOG[pj.specId];

    return (
      <aside
        aria-label="Projector inspector"
        className="flex h-full w-80 shrink-0 flex-col overflow-y-auto border-l border-slate-800 bg-[#0d121b] p-3 text-xs space-y-3"
      >
        {project.workspaceMode === 'simulate' && (
          <p
            data-testid="inspector-simulate-notice"
            className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1.5 text-[11px] leading-snug text-amber-200"
          >
            <span className="font-semibold">Simulate mode</span> — design edits are locked.
            Switch back to Design to edit (Shift+1 or the TopBar toggle).
          </p>
        )}
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{pj.name}</div>
            <div className="text-[11px] text-slate-400">
              {pj.mountMode === 'nadir' ? 'Nadir Floor Rig (Tilt-Locked 0°)' : 'Cross-Room Wall Rig'}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onUpdateProjector({ ...pj, power: !pj.power })}
              aria-label="Toggle projector power"
              aria-pressed={pj.power}
              title="Power On/Off"
              className={`rounded p-1.5 ${
                pj.power ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-500'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateProjector({ ...pj, locked: !pj.locked })}
              aria-label="Lock projector position"
              aria-pressed={pj.locked}
              title="Lock/Unlock position"
              className={`rounded p-1.5 ${
                pj.locked ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              {pj.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onDuplicateProjector(pj)}
              aria-label="Duplicate projector"
              title="Duplicate Projector Head"
              className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteProjector(pj.id)}
              aria-label="Delete projector"
              title="Delete Projector Head"
              className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Quick Actions: Lens View 13-Pt & Snap to Truss */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onOpenLensView(pj)}
            className="flex items-center justify-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 py-1.5 font-medium text-cyan-200 hover:bg-cyan-500/25"
          >
            <Eye className="h-3.5 w-3.5" />
            Lens View (13-Pt)
          </button>
          <button
            type="button"
            onClick={() => onSnapProjectorToTruss(pj.id)}
            className="flex items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 py-1.5 font-medium text-slate-200 hover:border-cyan-500/40"
          >
            <Anchor className="h-3.5 w-3.5 text-cyan-400" />
            Snap to Truss
          </button>
        </div>

        {/* Per-axis locks (F-07 slice 2): mirrors store UPSERT_PROJECTORS enforcement */}
        <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-slate-300">Axis Locks</span>
            <span className="text-[10px] text-slate-500">locked axes ignore position/rotation edits</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {(
              [
                ['px', 'Pos X'],
                ['py', 'Pos Y'],
                ['pz', 'Pos Z'],
                ['rx', 'Pitch'],
                ['ry', 'Yaw'],
                ['rz', 'Roll'],
              ] as const
            ).map(([axis, label]) => (
              <label key={axis} className="flex items-center gap-1.5 text-[10px] text-slate-300">
                <input
                  type="checkbox"
                  checked={Boolean(pj.lockedAxes?.[axis])}
                  onChange={(e) =>
                    onUpdateProjector({
                      ...pj,
                      lockedAxes: { ...(pj.lockedAxes ?? {}), [axis]: e.target.checked },
                    })
                  }
                  className="accent-cyan-400"
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        {/* Clearance & Spec Banner */}
        <div
          className={`flex items-start gap-2 rounded-md p-2 ${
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
            {tel.clearanceNote && (
              <div className="mt-0.5 text-[11px] opacity-90">{tel.clearanceNote}</div>
            )}
          </div>
        </div>

        {/* Real-Time Optical Telemetry */}
        <p className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 text-[10px] leading-snug text-amber-200">
          Telemetry <span className="font-semibold">estimated:simulation</span> — not measured on site.
        </p>
        <div className="grid grid-cols-2 gap-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div>
            <div className="text-[10px] uppercase text-slate-400">Axial Throw</div>
            <div className="font-mono text-sm font-semibold text-white">
              {project.displayUnit === 'mm'
                ? `${Math.round(tel.axialThrowM * 1000)} mm`
                : `${tel.axialThrowM.toFixed(2)} m`}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Illuminance</div>
            <div className="font-mono text-sm font-semibold text-amber-300">
              {tel.centerLux} lx <span className="text-[10px] text-slate-400">({tel.centerNit} nit)</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Pixel Pitch / CR</div>
            <div className="font-mono text-sm font-semibold text-cyan-300">
              {tel.pixelDensityMmPerPx} mm/px · {tel.contrastRatio}:1
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Tilt / Footprint</div>
            <div className="font-mono text-sm font-semibold text-emerald-300">
              {tel.surfaceTiltDeg}° · {tel.beamWidthM.toFixed(1)}×{tel.beamHeightM.toFixed(1)}m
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
                const nextSpec = PROJECTOR_CATALOG[e.target.value];
                if (nextSpec) {
                  onUpdateProjector({
                    ...pj,
                    specId: nextSpec.id,
                    lumens: nextSpec.lumens,
                    resX: nextSpec.resX,
                    resY: nextSpec.resY,
                    throwRatio: Math.max(
                      nextSpec.throwRatioMin,
                      Math.min(nextSpec.throwRatioMax, pj.throwRatio),
                    ),
                  });
                }
              }}
              className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2 py-1.5 text-slate-100"
            >
              {Object.values(PROJECTOR_CATALOG).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.brand} {s.model} · {s.lens}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] text-slate-400">Screen Group</span>
              <select
                value={pj.groupId}
                onChange={(e) => onUpdateProjector({ ...pj, groupId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2 py-1.5 text-slate-100"
              >
                {project.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] text-slate-400">Mount Mode</span>
              <select
                value={pj.mountMode}
                onChange={(e) =>
                  onUpdateProjector({
                    ...pj,
                    mountMode: e.target.value as 'wall' | 'nadir',
                    pitchDeg: e.target.value === 'nadir' ? -90 : 0,
                  })
                }
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2 py-1.5 text-slate-100"
              >
                <option value="wall">Wall Cross-Throw</option>
                <option value="nadir">Nadir Floor (-90°)</option>
              </select>
            </label>
          </div>
        </div>

        {/* Screen Group Surface Editing (free surface definition) */}
        {(() => {
          const grp = project.groups.find((g) => g.id === pj.groupId);
          if (!grp) return null;
          return (
            <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
              <div className="font-semibold uppercase tracking-wider text-slate-300">
                Surface Definition
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Orientation</span>
                  <select
                    value={grp.orientation}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...grp,
                        orientation: e.target.value as ScreenGroup['orientation'],
                      })
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2 py-1.5 text-slate-100"
                  >
                    <option value="floor">Floor</option>
                    <option value="wall-left">Wall Left</option>
                    <option value="wall-right">Wall Right</option>
                    <option value="custom">Custom (from beam hits)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Shape</span>
                  <select
                    value={grp.canvasShape ?? 'planar'}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...grp,
                        canvasShape: e.target.value as ScreenGroup['canvasShape'],
                      })
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2 py-1.5 text-slate-100"
                  >
                    <option value="planar">Planar</option>
                    <option value="cylinder">Cylinder</option>
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="text-[10px] text-slate-400">Group Name</span>
                <input
                  type="text"
                  value={grp.name}
                  onChange={(e) => onUpdateGroup({ ...grp, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-700 bg-[#090d14] px-2 py-1.5 text-slate-100"
                />
              </label>
            </div>
          );
        })()}

        {/* Off-Axis Optics: Throw Ratio, V-Shift, H-Shift, Stack, Brightness */}
        <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-slate-300">
              Off-Axis Lens & Output
            </span>
            <button
              type="button"
              onClick={() => onUpdateProjector({ ...pj, vShiftPct: 0, hShiftPct: 0 })}
              className="text-[10px] text-cyan-300 hover:underline"
            >
              Reset Shift
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Throw Ratio</span>
              <input
                type="number"
                step="0.01"
                value={pj.throwRatio}
                onChange={(e) => onUpdateProjector({ ...pj, throwRatio: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                V-Shift % {spec ? `(±${spec.vShiftMaxPct})` : ''}
              </span>
              <input
                type="number"
                step="1"
                value={pj.vShiftPct}
                onChange={(e) => onUpdateProjector({ ...pj, vShiftPct: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                H-Shift % {spec ? `(±${spec.hShiftMaxPct})` : ''}
              </span>
              <input
                type="number"
                step="1"
                value={pj.hShiftPct}
                onChange={(e) => onUpdateProjector({ ...pj, hShiftPct: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Dimmer %</span>
              <input
                type="number"
                min={10}
                max={100}
                step={5}
                value={pj.brightnessFactorPct ?? 100}
                onChange={(e) =>
                  onUpdateProjector({ ...pj, brightnessFactorPct: Number(e.target.value) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Stack (1–4×)</span>
              <input
                type="number"
                min={1}
                max={4}
                value={pj.stackCount ?? 1}
                onChange={(e) => onUpdateProjector({ ...pj, stackCount: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Overlay</span>
              <select
                value={pj.patternOverlay ?? 'none'}
                onChange={(e) =>
                  onUpdateProjector({
                    ...pj,
                    patternOverlay: e.target.value as ProjectorPatternOverlay,
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-1.5 py-1 text-white"
              >
                <option value="none">None</option>
                <option value="border">Border</option>
                <option value="grid">Grid</option>
                <option value="checkerboard">Checker</option>
                <option value="crosshair">Crosshair</option>
              </select>
            </label>
          </div>
        </div>

        {/* Full-Width Coordinates & Orientation */}
        <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-slate-300">
              Position ({project.displayUnit})
            </span>
            <label className="flex items-center gap-1 text-[10px] text-slate-400">
              <input
                type="checkbox"
                checked={Boolean(pj.isPortrait)}
                onChange={(e) => onUpdateProjector({ ...pj, isPortrait: e.target.checked })}
                className="accent-cyan-400"
              />
              Portrait 90°
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis} className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">{axis}</span>
                <input
                  type="number"
                  disabled={pj.locked || project.workspaceMode === 'simulate'}
                  step={project.displayUnit === 'mm' ? 50 : 0.05}
                  value={fmt(pj.position[axis])}
                  onChange={(e) =>
                    onUpdateProjector({
                      ...pj,
                      position: { ...pj.position, [axis]: parse(e.target.value) },
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <label className="block">
              <span className="text-[10px] text-slate-400">Pitch (°)</span>
              <input
                type="number"
                disabled={pj.mountMode === 'nadir' || pj.locked || project.workspaceMode === 'simulate'}
                value={pj.mountMode === 'nadir' ? -90 : pj.pitchDeg}
                onChange={(e) => onUpdateProjector({ ...pj, pitchDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                {pj.mountMode === 'nadir' ? 'Heading (°)' : 'Yaw (°)'}
              </span>
              <input
                type="number"
                disabled={pj.locked || project.workspaceMode === 'simulate'}
                value={pj.yawDeg}
                onChange={(e) => onUpdateProjector({ ...pj, yawDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Roll (°)</span>
              <input
                type="number"
                disabled={pj.mountMode === 'nadir' || pj.locked || project.workspaceMode === 'simulate'}
                value={pj.rollDeg}
                onChange={(e) => onUpdateProjector({ ...pj, rollDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-[#0f141e] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
          </div>
        </div>
      </aside>
    );
  }

  /* ==========================================================================
   * Stage Fixture Inspector
   * ======================================================================== */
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
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onUpdateFixture({ ...fx!, power: !fx!.power })}
            aria-label="Toggle fixture power"
            className={`rounded p-1.5 ${
              fx!.power ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-500'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteFixture(fx!.id)}
            aria-label="Delete fixture"
            className="rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
        <div className="font-semibold uppercase tracking-wider text-slate-300">
          Mount Position ({project.displayUnit})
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

        <div className="pt-1 font-semibold uppercase tracking-wider text-slate-300">
          Aim Target ({project.displayUnit})
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <label key={axis} className="block">
              <span className="text-[10px] font-bold uppercase text-slate-400">T-{axis}</span>
              <input
                type="number"
                value={fmt(fx!.target[axis])}
                onChange={(e) =>
                  onUpdateFixture({
                    ...fx!,
                    target: { ...fx!.target, [axis]: parse(e.target.value) },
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

        {fx!.kind !== 'fog-machine' && (
          <label className="flex cursor-pointer items-center justify-between pt-1 text-slate-200">
            <span>Cast GPU Spotlight Shadow</span>
            <input
              type="checkbox"
              checked={fx!.castsShadow}
              onChange={(e) => onUpdateFixture({ ...fx!, castsShadow: e.target.checked })}
              className="accent-cyan-400"
            />
          </label>
        )}
      </div>
    </aside>
  );
};
