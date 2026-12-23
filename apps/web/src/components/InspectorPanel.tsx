import React, { useState } from 'react';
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
  ATMOSPHERE_CATALOG,
  AUDIO_CATALOG,
  auditAudioChain,
  computeProjectorFrustumGeometry,
  resolveProjectedImageSize,
  effectiveHeadLumens,
  effectiveHeadVShiftPct,
  evaluateLedWallGroup,
  formatDatumCoord,
  LED_WALL_CATALOG,
  LIGHTING_CATALOG,
  measureHead,
  PROJECTOR_CATALOG,
  resolveEffectiveCornerPin,
  resolveProjectorSpec,
  resolveStageDatum,
  simulateStageLightingScenario,
  solveWallRectCornerPin,
  toMediaLibraryRef,
  validateDmxPatch,
  type AmbientPreset,
  type AvRigLink,
  type AvRigNode,
  type CameraMode,
  type CornerPinWarp,
  type EnvironmentPatch,
  type InfrastructureMethod,
  type LedWallGroup,
  type PowerControlMethod,
  type ProjectorHead,
  type ProjectorPatternOverlay,
  type ScaleFigure,
  type ScreenGroup,
  type StageDatum,
  type StageFixture,
  type Vec3,
  type VeldLuxProject,
} from '@veldlux/core';
import { snapToGrid } from '../lib/localSettings';
import { saveMediaAsset } from '../lib/mediaLibrary';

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
  onSetStageDatum?: (datum: StageDatum) => void;
  onSetInfrastructureMethod?: (method: InfrastructureMethod, powerControl?: PowerControlMethod) => void;
  onSetRackPosition?: (position: Vec3 | undefined) => void;
  onSetAvRigLocked?: (locked: boolean) => void;
  onUpdateAvRigNode?: (nodeId: string, patch: Partial<Pick<AvRigNode, 'label' | 'specId' | 'ipAddress' | 'pjlinkEnabled'>>) => void;
  onUpdateAvRigLink?: (linkId: string, patch: Partial<Pick<AvRigLink, 'cableSpecId' | 'lengthM'>>) => void;
  onUpsertLedWalls?: (walls: LedWallGroup[]) => void;
  onDeleteLedWall?: (id: string) => void;
  onSetProjectorMedia?: (
    projectorId: string,
    mediaMode: NonNullable<ProjectorHead['mediaMode']>,
    mediaUrl?: string,
    mediaName?: string,
    fitMode?: ProjectorHead['fitMode'],
    mediaKind?: ProjectorHead['mediaKind'],
  ) => void;
  onUngroupProjectors?: (projectorIds: string[]) => void;
  onOpenMediaManager?: () => void;
  onUpdateScaleFigure?: (figure: ScaleFigure) => void;
  onDeleteScaleFigure?: (id: string) => void;
  onAddScaleFigure?: (kind?: ScaleFigure['kind']) => void;
  onSelectObject?: (id: string | null) => void;
  onCameraMode?: (mode: CameraMode) => void;
  gridSnapM?: number;
  widthPx?: number;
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
  onSetStageDatum,
  onSetInfrastructureMethod,
  onSetRackPosition,
  onSetAvRigLocked,
  onUpdateAvRigNode,
  onUpdateAvRigLink,
  onUpsertLedWalls,
  onDeleteLedWall,
  onSetProjectorMedia,
  onUngroupProjectors,
  onOpenMediaManager,
  onUpdateScaleFigure,
  onDeleteScaleFigure,
  onAddScaleFigure,
  onSelectObject,
  onCameraMode,
  gridSnapM = 0,
  widthPx,
}) => {
  const [mediaUploadError, setMediaUploadError] = useState<string | null>(null);
  const isSimulate = project.workspaceMode === 'simulate';
  const maybeSnap = (m: number) => (gridSnapM > 0 ? snapToGrid(m, gridSnapM as 0 | 0.1 | 0.25 | 0.5 | 1.0) : m);
  const asideStyle = widthPx ? { width: `${widthPx}px` } : undefined;
  const unitMult =
    project.displayUnit === 'mm' ? 1000 : project.displayUnit === 'cm' ? 100 : 1;
  const fmt = (m: number) =>
    project.displayUnit === 'mm'
      ? String(Math.round(m * 1000))
      : project.displayUnit === 'cm'
        ? (m * 100).toFixed(1)
        : m.toFixed(2);
  const parse = (raw: string) => {
    const n = Number(raw);
    return Number.isFinite(n) ? n / unitMult : 0;
  };

  const pj = project.projectors.find((p) => p.id === selectedId);
  const fx = project.fixtures.find((f) => f.id === selectedId);
  const sf = (project.scaleFigures ?? []).find((s) => s.id === selectedId);

  /* ==========================================================================
   * Placeable Human Scale Figure Inspector
   * ======================================================================== */
  if (sf) {
    return (
      <aside
        id="inspector-panel"
        tabIndex={-1}
        aria-label="Human scale figure inspector"
        style={asideStyle}
        className="flex h-full w-80 shrink-0 flex-col space-y-3 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-3 text-xs text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
      >
        {isSimulate && (
          <p
            data-testid="inspector-simulate-notice"
            className="rounded-xl border border-[#C084FC]/45 bg-[#C084FC]/14 px-2.5 py-1.5 text-[11px] leading-snug text-[#E9D5FF]"
          >
            <span className="font-semibold">Simulate mode</span> — design edits are locked.
          </p>
        )}
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {onSelectObject && (
                <button
                  type="button"
                  data-testid="inspector-deselect-btn"
                  onClick={() => onSelectObject(null)}
                  aria-label="Back to Venue and Environment settings"
                  title="Return to Venue Studio (Esc)"
                  className="inline-flex min-h-[26px] shrink-0 items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 text-[10px] font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/60 hover:text-[#FF7849]"
                >
                  ← Venue
                </button>
              )}
              <div className="truncate text-sm font-semibold text-white">{sf.name}</div>
            </div>
            <div className="mt-0.5 text-[11px] text-cyan-300">
              Human Scale Figure · {sf.heightM.toFixed(2)} m
            </div>
          </div>
          {onDeleteScaleFigure && (
            <button
              type="button"
              disabled={isSimulate}
              onClick={() => onDeleteScaleFigure(sf.id)}
              aria-label="Delete scale figure"
              className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {onCameraMode && (
          <button
            type="button"
            onClick={() => onCameraMode('walkthrough')}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 py-1.5 font-medium text-cyan-200 hover:bg-cyan-500/25"
          >
            <Eye className="h-3.5 w-3.5" />
            Jump Camera to Person Eye-Level POV
          </button>
        )}

        <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
          <label className="block">
            <span className="text-[10px] text-slate-400">Label</span>
            <input
              type="text"
              disabled={isSimulate}
              value={sf.name}
              onChange={(e) => onUpdateScaleFigure?.({ ...sf, name: e.target.value })}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Profile</span>
              <select
                disabled={isSimulate}
                value={sf.kind}
                onChange={(e) => {
                  const kind = e.target.value as ScaleFigure['kind'];
                  const defaultH = kind === 'child' ? 1.2 : kind === 'operator' ? 1.75 : 1.72;
                  onUpdateScaleFigure?.({ ...sf, kind, heightM: defaultH });
                }}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50"
              >
                <option value="adult">Adult (1.72 m)</option>
                <option value="child">Child (1.20 m)</option>
                <option value="operator">Operator (1.75 m)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Height (m)</span>
              <input
                type="number"
                min={0.7}
                max={2.2}
                step={0.02}
                disabled={isSimulate}
                value={sf.heightM}
                onChange={(e) =>
                  onUpdateScaleFigure?.({
                    ...sf,
                    heightM: Math.max(0.7, Math.min(2.2, Number(e.target.value) || 1.72)),
                  })
                }
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis} className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  {axis} ({project.displayUnit})
                </span>
                <input
                  type="number"
                  disabled={isSimulate}
                  step={project.displayUnit === 'mm' ? 50 : 0.1}
                  value={fmt(sf.position[axis])}
                  onChange={(e) =>
                    onUpdateScaleFigure?.({
                      ...sf,
                      position: { ...sf.position, [axis]: parse(e.target.value) },
                    })
                  }
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                />
              </label>
            ))}
          </div>
          <label className="block pt-1">
            <span className="text-[10px] text-slate-400">Facing Heading (°)</span>
            <input
              type="number"
              step={5}
              disabled={isSimulate}
              value={sf.yawDeg}
              onChange={(e) =>
                onUpdateScaleFigure?.({ ...sf, yawDeg: Number(e.target.value) || 0 })
              }
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between pt-1">
            <span>Cast Human Shadow in Beams</span>
            <input
              type="checkbox"
              disabled={isSimulate}
              checked={sf.castsShadow !== false}
              onChange={(e) =>
                onUpdateScaleFigure?.({ ...sf, castsShadow: e.target.checked })
              }
              className="accent-[#2EE6A6]"
            />
          </label>
        </div>
      </aside>
    );
  }

  /* ==========================================================================
   * Venue, Material & Lighting Environment Inspector (When Nothing Selected)
   * ======================================================================== */
  if (!pj && !fx) {
    return (
      <aside
        id="inspector-panel"
        tabIndex={-1}
        aria-label="Venue and Environment Inspector"
        style={asideStyle}
        className="flex h-full w-80 shrink-0 flex-col space-y-3 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-3 text-xs text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
      >
        {project.workspaceMode === 'simulate' && (
          <p
            data-testid="inspector-simulate-notice"
            className="rounded-xl border border-[#C084FC]/45 bg-[#C084FC]/14 px-2.5 py-1.5 text-[11px] leading-snug text-[#E9D5FF]"
          >
            <span className="font-semibold">Simulate mode</span> — design edits are locked.
            Switch back to Design to edit (Shift+1 or the TopBar toggle).
          </p>
        )}
        <div className="border-b border-white/[0.08] pb-2">
          <div className="font-semibold uppercase tracking-wider text-[#F5F6FA]">
            Venue & Lighting Studio
          </div>
          <p className="mt-0.5 text-[11px] text-[#A6ABB8]">
            Configure architectural reflectance, ambient stray light, atmospheric fog, and 3D aids.
          </p>
        </div>

        <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#0C0D10]/85 p-2.5">
          <div className="font-semibold text-[#F5F6FA]">{project.venue.name}</div>
          <div className="flex justify-between">
            <span className="text-[#A6ABB8]">1:1 Footprint</span>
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
          onSetInfrastructureMethod={onSetInfrastructureMethod}
          onSetRackPosition={onSetRackPosition}
          onSetAvRigLocked={onSetAvRigLocked}
          onUpdateAvRigNode={onUpdateAvRigNode}
          onUpdateAvRigLink={onUpdateAvRigLink}
          onSelectObject={onSelectObject}
        />

        {/* F-09 Interactive Stage Datum Editor */}
        {(() => {
          const datum = resolveStageDatum(project);
          const venueCenter = {
            x: (project.venue.bounds.min.x + project.venue.bounds.max.x) / 2,
            y: project.venue.bounds.min.y,
            z: (project.venue.bounds.min.z + project.venue.bounds.max.z) / 2,
          };
          const updateDatum = (patch: Partial<StageDatum>) =>
            onSetStageDatum?.({
              ...datum,
              ...patch,
            });
          return (
            <section
              data-testid="stage-datum-editor"
              className="rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold uppercase tracking-wider text-slate-300">
                  Stage Datum (F-09)
                </span>
                <select
                  aria-label="Datum display unit"
                  data-testid="datum-unit-select"
                  disabled={isSimulate}
                  value={datum.displayUnit}
                  onChange={(e) =>
                    updateDatum({ displayUnit: e.target.value as StageDatum['displayUnit'] })
                  }
                  className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 text-[10px] font-mono text-cyan-200 disabled:opacity-50"
                >
                  <option value="m">m</option>
                  <option value="cm">cm</option>
                  <option value="mm">mm</option>
                </select>
              </div>
              <label className="block">
                <span className="text-[10px] text-slate-400">Reference Label</span>
                <input
                  type="text"
                  data-testid="datum-label-input"
                  disabled={isSimulate}
                  value={datum.label}
                  onChange={(e) => updateDatum({ label: e.target.value })}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50"
                />
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <label key={axis} className="block">
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      {axis} (m)
                    </span>
                    <input
                      type="number"
                      step={gridSnapM > 0 ? gridSnapM : 0.1}
                      data-testid={`datum-origin-${axis}`}
                      disabled={isSimulate}
                      value={datum.originM[axis]}
                      onChange={(e) =>
                        updateDatum({
                          originM: {
                            ...datum.originM,
                            [axis]: Number.isFinite(Number(e.target.value))
                              ? Number(e.target.value)
                              : 0,
                          },
                        })
                      }
                      onBlur={(e) => {
                        const snapped = maybeSnap(Number(e.target.value) || 0);
                        if (snapped !== datum.originM[axis]) {
                          updateDatum({
                            originM: {
                              ...datum.originM,
                              [axis]: snapped,
                            },
                          });
                        }
                      }}
                      className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 font-mono text-xs text-white disabled:opacity-50"
                    />
                  </label>
                ))}
              </div>
              <div
                data-testid="datum-readout"
                className="rounded border border-white/[0.07] bg-[#15171C] px-2 py-1 font-mono text-[10px] text-cyan-200"
              >
                Venue Center → {formatDatumCoord(venueCenter, datum)}
              </div>
            </section>
          );
        })()}

        {/* A04 Interactive LED Wall Editor */}
        <section
          data-testid="led-wall-editor"
          className="rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-slate-300">
              LED Walls ({(project.ledWalls ?? []).length})
            </span>
            <button
              type="button"
              data-testid="add-led-wall-btn"
              disabled={isSimulate || !onUpsertLedWalls}
              onClick={() => {
                const idx = (project.ledWalls ?? []).length + 1;
                const defaultSpec = Object.keys(LED_WALL_CATALOG)[0] ?? 'indoor-p26-500x500';
                onUpsertLedWalls?.([
                  {
                    id: `led-${Date.now().toString(36)}-${idx}`,
                    name: `LED Wall ${idx}`,
                    specId: defaultSpec,
                    cols: 4,
                    rows: 3,
                    origin: { x: 0, y: 0, z: 0 },
                    rotationDeg: 0,
                    processorCount: 1,
                    power: true,
                    mapping: {
                      sourceGroupId: project.groups[0]?.id ?? 'grp-main',
                      u0: 0,
                      v0: 0,
                      u1: 1,
                      v1: 1,
                    },
                  },
                ]);
              }}
              className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              + Add LED Wall
            </button>
          </div>
          {(project.ledWalls ?? []).length === 0 ? (
            <p className="text-[11px] text-slate-500">
              No LED walls configured yet.
            </p>
          ) : (
            <div className="space-y-2">
              {(project.ledWalls ?? []).map((wall) => {
                const evalWall = evaluateLedWallGroup(wall);
                return (
                  <div
                    key={wall.id}
                    data-testid={`led-wall-item-${wall.id}`}
                    className="rounded border border-white/[0.08] bg-[#15171C] p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <input
                        type="text"
                        aria-label={`LED wall ${wall.name} name`}
                        data-testid={`led-wall-name-${wall.id}`}
                        disabled={isSimulate}
                        value={wall.name}
                        onChange={(e) => onUpsertLedWalls?.([{ ...wall, name: e.target.value }])}
                        className="min-w-0 flex-1 rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-xs text-white disabled:opacity-50"
                      />
                      <button
                        type="button"
                        aria-label={`Delete ${wall.name}`}
                        data-testid={`delete-led-wall-${wall.id}`}
                        disabled={isSimulate}
                        onClick={() => onDeleteLedWall?.(wall.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <select
                      aria-label={`LED wall ${wall.name} cabinet spec`}
                      disabled={isSimulate}
                      value={wall.specId}
                      onChange={(e) => onUpsertLedWalls?.([{ ...wall, specId: e.target.value }])}
                      className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-[11px] text-slate-200 disabled:opacity-50"
                    >
                      {Object.values(LED_WALL_CATALOG).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.brand} {s.model}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-3 gap-1">
                      <label className="block">
                        <span className="text-[9px] text-slate-400">Cols</span>
                        <input
                          type="number"
                          min={1}
                          data-testid={`led-wall-cols-${wall.id}`}
                          disabled={isSimulate}
                          value={wall.cols}
                          onChange={(e) =>
                            onUpsertLedWalls?.([
                              { ...wall, cols: Math.max(1, Number(e.target.value) || 1) },
                            ])
                          }
                          className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 font-mono text-[11px] text-white disabled:opacity-50"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[9px] text-slate-400">Rows</span>
                        <input
                          type="number"
                          min={1}
                          data-testid={`led-wall-rows-${wall.id}`}
                          disabled={isSimulate}
                          value={wall.rows}
                          onChange={(e) =>
                            onUpsertLedWalls?.([
                              { ...wall, rows: Math.max(1, Number(e.target.value) || 1) },
                            ])
                          }
                          className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 font-mono text-[11px] text-white disabled:opacity-50"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[9px] text-slate-400">Proc</span>
                        <input
                          type="number"
                          min={1}
                          disabled={isSimulate}
                          value={wall.processorCount}
                          onChange={(e) =>
                            onUpsertLedWalls?.([
                              { ...wall, processorCount: Math.max(1, Number(e.target.value) || 1) },
                            ])
                          }
                          className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 font-mono text-[11px] text-white disabled:opacity-50"
                        />
                      </label>
                    </div>
                    <div className="text-[10px] font-mono text-slate-300">
                      {evalWall.cabinetCount} cab ·{' '}
                      {evalWall.totalRes ? `${evalWall.totalRes.w}×${evalWall.totalRes.h}` : 'Unknown'} ·{' '}
                      {evalWall.powerWattsMax.value ?? 'Unknown'} W max
                    </div>
                    {!evalWall.valid && (
                      <div className="text-[10px] text-amber-300">
                        {evalWall.issues.join('; ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Ambient Light & Contrast Settings */}
        <div className="rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5 space-y-2">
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
              className="mt-1 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1.5 text-white"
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
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white"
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
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white"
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
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white"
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
              className="mt-1 w-full accent-[#2EE6A6]"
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

        {/* Placeable Human Visitors / Scale Figures */}
        {onAddScaleFigure && (
          <div className="rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-slate-300">
                Human Scale Figures ({(project.scaleFigures ?? []).length})
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={isSimulate}
                  onClick={() => onAddScaleFigure('adult')}
                  className="inline-flex min-h-[24px] items-center rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                >
                  + Adult 1.72m
                </button>
                <button
                  type="button"
                  disabled={isSimulate}
                  onClick={() => onAddScaleFigure('child')}
                  className="inline-flex min-h-[24px] items-center rounded border border-white/[0.1] bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/[0.1] disabled:opacity-40"
                >
                  + Child 1.20m
                </button>
              </div>
            </div>
            {(project.scaleFigures ?? []).length === 0 ? (
              <p className="text-[10px] text-slate-500">
                No default center mannequin. Add a person manually and drag with the 3D Gizmo to test visitor scale & shadows.
              </p>
            ) : (
              <div className="space-y-1">
                {(project.scaleFigures ?? []).map((fig) => (
                  <div
                    key={fig.id}
                    className="flex items-center justify-between rounded bg-[#15171C] px-2 py-1 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectObject?.(fig.id)}
                      className="inline-flex min-h-[24px] items-center truncate text-left text-cyan-200 hover:underline"
                    >
                      {fig.name} ({fig.heightM.toFixed(2)}m)
                    </button>
                    {onDeleteScaleFigure && (
                      <button
                        type="button"
                        disabled={isSimulate}
                        aria-label={`Delete ${fig.name}`}
                        onClick={() => onDeleteScaleFigure(fig.id)}
                        className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Viewport Diagnostic Toggles */}
        <div className="rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5 space-y-2">
          <div className="font-semibold uppercase tracking-wider text-slate-300">
            3D Diagnostic Overlays
          </div>
          {(
            [
              ['ceilingLidHidden', 'Clip Roof Lid (Open Rigging View)', project.venue.ceilingLidHidden !== false],
              ['wireframeOverlay', 'Mesh Triangle Wireframe', Boolean(project.wireframeOverlay)],
              ['faceNormalOverlay', 'Surface Normal RGB Map', Boolean(project.faceNormalOverlay)],
              ['humanReferenceVisible', 'Legacy Center Marker (Off)', Boolean(project.humanReferenceVisible)],
            ] as Array<[keyof EnvironmentPatch, string, boolean]>
          ).map(([key, label, checked]) => (
            <label key={key} className="flex cursor-pointer items-center justify-between">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onPatchEnvironment({ [key]: e.target.checked })}
                className="accent-[#2EE6A6]"
              />
            </label>
          ))}
          {project.venue.ceilingLidHidden !== false && (
            <label className="block pt-1">
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Roof Cutaway Height (Y)</span>
                <span className="font-mono text-cyan-300">
                  {(
                    project.venue.ceilingClipY ??
                    Math.max(2.4, project.venue.bounds.max.y - 0.45)
                  ).toFixed(2)}{' '}
                  m
                </span>
              </div>
              <input
                type="range"
                min={Math.max(1.5, project.venue.bounds.min.y + 1.5)}
                max={Math.max(3.5, project.venue.bounds.max.y + 0.2)}
                step={0.05}
                value={
                  project.venue.ceilingClipY ??
                  Math.max(2.4, project.venue.bounds.max.y - 0.45)
                }
                onChange={(e) => onPatchEnvironment({ ceilingClipY: Number(e.target.value) })}
                className="mt-1 w-full accent-[#2EE6A6]"
              />
            </label>
          )}
        </div>
      </aside>
    );
  }

  /* ==========================================================================
   * Projector Head Inspector
   * ======================================================================== */
  if (pj) {
    const tel = measureHead(pj, project.venue, project.ambientLux);
    const frustum = computeProjectorFrustumGeometry(pj, project.venue, project.ambientLux);
    const imgSize = resolveProjectedImageSize(frustum);
    const rSpec = resolveProjectorSpec(pj.specId);
    const spec = rSpec.resolved ? rSpec.spec : undefined;
    const activeGroup = pj.groupId ? project.groups.find((g) => g.id === pj.groupId) : undefined;
    const isIndependent = !activeGroup;
    const isFixedThrow = Boolean(spec && Math.abs(spec.throwRatioMax - spec.throwRatioMin) < 1e-4);
    const specVShiftMin = spec ? (spec.vShiftMinPct ?? -spec.vShiftMaxPct) : 0;
    const hasVShift = Boolean(spec && (specVShiftMin !== 0 || spec.vShiftMaxPct !== 0));
    const hasHShift = Boolean(spec && spec.hShiftMaxPct > 0);
    const effLumens = effectiveHeadLumens(pj);
    const effVShift = effectiveHeadVShiftPct(pj);

    return (
      <aside
        id="inspector-panel"
        tabIndex={-1}
        aria-label="Projector inspector"
        style={asideStyle}
        className="flex h-full w-80 shrink-0 flex-col space-y-3 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-3 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
      >
        {project.workspaceMode === 'simulate' && (
          <p
            data-testid="inspector-simulate-notice"
            className="rounded-xl border border-[#C084FC]/45 bg-[#C084FC]/14 px-2.5 py-1.5 text-[11px] leading-snug text-[#E9D5FF]"
          >
            <span className="font-semibold">Simulate mode</span> — design edits are locked.
            Switch back to Design to edit (Shift+1 or the TopBar toggle).
          </p>
        )}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {onSelectObject && (
                <button
                  type="button"
                  data-testid="inspector-deselect-btn"
                  onClick={() => onSelectObject(null)}
                  aria-label="Back to Venue and Environment settings"
                  title="Close projector settings and return to Venue Studio (Esc)"
                  className="inline-flex min-h-[26px] shrink-0 items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 text-[10px] font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/60 hover:text-[#FF7849]"
                >
                  ← Venue
                </button>
              )}
              <div className="truncate text-sm font-semibold text-white">{pj.name}</div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
              <span>{pj.mountMode === 'nadir' ? 'Nadir Floor Rig' : 'Cross-Room Wall Rig'}</span>
              <span
                data-testid="inspector-projector-mode-badge"
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  isIndependent
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'bg-purple-500/20 text-purple-200'
                }`}
              >
                {isIndependent ? 'Independent' : `Group: ${activeGroup.name}`}
              </span>
              {!isIndependent && onUngroupProjectors && (
                <button
                  type="button"
                  disabled={isSimulate}
                  data-testid="inspector-ungroup-btn"
                  onClick={() => onUngroupProjectors([pj.id])}
                  className="min-h-[24px] rounded border border-white/[0.1] bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:border-[#2EE6A6]/50 hover:text-cyan-200 disabled:opacity-40"
                >
                  Ungroup
                </button>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={isSimulate}
              onClick={() => onUpdateProjector({ ...pj, power: !pj.power })}
              aria-label="Toggle projector power"
              aria-pressed={pj.power}
              title="Power On/Off"
              className={`inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 disabled:opacity-40 ${
                pj.power ? 'bg-emerald-500/20 text-emerald-300' : 'bg-[#1F222A] text-slate-500'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isSimulate}
              onClick={() => onUpdateProjector({ ...pj, locked: !pj.locked })}
              aria-label="Lock projector position"
              aria-pressed={Boolean(pj.locked)}
              title="Lock/Unlock position"
              className={`inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 disabled:opacity-40 ${
                pj.locked ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:bg-[#1F222A]'
              }`}
            >
              {pj.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              disabled={isSimulate}
              onClick={() => onDuplicateProjector(pj)}
              aria-label="Duplicate projector"
              title="Duplicate Projector Head"
              className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 text-slate-300 hover:bg-[#1F222A] disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isSimulate}
              onClick={() => onDeleteProjector(pj.id)}
              aria-label="Delete projector"
              title="Delete Projector Head"
              className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Quick Actions: Lens View 13-Pt, Lens POV & Snap to Truss */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onOpenLensView(pj)}
            className="flex items-center justify-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
          >
            <Eye className="h-3.5 w-3.5 shrink-0" />
            Lens 13-Pt
          </button>
          <button
            type="button"
            data-testid="inspector-lens-pov-btn"
            onClick={() => onCameraMode?.('lens-pov')}
            className={`flex items-center justify-center gap-1 rounded-md border px-1.5 py-1.5 text-[11px] font-medium ${
              project.cameraMode === 'lens-pov'
                ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                : 'border-white/[0.1] bg-[#1F222A] text-slate-200 hover:border-[#2EE6A6]/40'
            }`}
          >
            Lens POV
          </button>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => onSnapProjectorToTruss(pj.id)}
            className="flex items-center justify-center gap-1 rounded-md border border-white/[0.1] bg-[#1F222A] px-1.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
          >
            <Anchor className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            Snap Truss
          </button>
        </div>

        {/* Per-axis locks (F-07 slice 2): hold MANUAL transforms only (store UPSERT_PROJECTORS
            source 'manual'). Aim/targeting (source 'aim') may still overwrite pitch/yaw/roll;
            locked position axes stay fixed. MCP/agent edits and undo/redo are not blocked. */}
        <div
          role="group"
          aria-labelledby="axis-locks-title"
          aria-describedby="axis-locks-hint"
          data-testid="axis-locks-group"
          className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5"
        >
          <div className="flex items-center justify-between">
            <span id="axis-locks-title" className="font-semibold uppercase tracking-wider text-slate-300">Axis Locks</span>
            <span id="axis-locks-hint" className="text-[10px] text-slate-500">
              Kunci hanya untuk gerakan manual; aim tetap bisa
            </span>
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
              <label
                key={axis}
                title={`Kunci ${label} hanya untuk gerakan manual (gizmo, input angka, nudge); aim tetap bisa${
                  axis.startsWith('p') ? ' — posisi tidak berpindah saat aim' : ' dan menimpa sudut ini'
                }`}
                className="flex min-h-[24px] cursor-pointer items-center gap-1.5 text-[10px] text-slate-300"
              >
                <input
                  type="checkbox"
                  disabled={isSimulate}
                  checked={Boolean(pj.lockedAxes?.[axis])}
                  aria-describedby="axis-locks-hint"
                  data-testid={`axis-lock-${axis}`}
                  onChange={(e) =>
                    onUpdateProjector({
                      ...pj,
                      lockedAxes: { ...(pj.lockedAxes ?? {}), [axis]: e.target.checked },
                    })
                  }
                  className="accent-[#2EE6A6]"
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        {/* Clearance & Spec Banner */}
        <div
          className={`flex items-start gap-2 rounded-md p-2 ${
            tel.clearance === 'ok' && frustum.specValid
              ? 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/30'
              : 'bg-rose-500/15 text-rose-200 ring-1 ring-rose-500/40'
          }`}
        >
          {tel.clearance === 'ok' && frustum.specValid ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <div>
            <div className="font-semibold">
              {tel.clearance === 'ok' && frustum.specValid
                ? 'Clearance & Datasheet Spec OK'
                : tel.clearance !== 'ok'
                  ? `Alert: ${tel.clearance}`
                  : 'Datasheet Limit Warning'}
            </div>
            {tel.clearanceNote && (
              <div className="mt-0.5 text-[11px] opacity-90">{tel.clearanceNote}</div>
            )}
            {frustum.specIssues.map((iss, idx) => (
              <div key={idx} className="mt-0.5 text-[10px] text-amber-200">
                • {iss}
              </div>
            ))}
          </div>
        </div>

        {/* Real-Time Optical & Physical Frustum Telemetry */}
        {pj.cornerPin?.enabled && (
          <div
            data-testid="inspector-warp-crop-notice"
            className="flex items-center justify-between gap-2 rounded border border-cyan-500/40 bg-cyan-950/35 px-2.5 py-1.5 text-[10px] text-cyan-100"
          >
            <span>
              <strong>Corner-Pin Warp ON</strong> — image is cropped to warped quad inside frustum.
            </span>
            <button
              type="button"
              disabled={isSimulate}
              onClick={() =>
                onUpdateProjector({
                  ...pj,
                  cornerPin: { ...pj.cornerPin!, enabled: false },
                })
              }
              className="shrink-0 rounded bg-cyan-500/25 px-2 py-0.5 font-semibold text-cyan-200 ring-1 ring-cyan-400/50 hover:bg-cyan-500/40 disabled:opacity-40"
            >
              Full Frame
            </button>
          </div>
        )}
        <p className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 text-[10px] leading-snug text-amber-200">
          Telemetry <span className="font-semibold">estimated:simulation</span> — inverse-square 1/d² + Beer-Lambert fog.
        </p>
        <div
          data-testid="inspector-frustum-telemetry"
          className="grid grid-cols-2 gap-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5"
        >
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
          <div data-testid="inspector-image-size">
            <div className="text-[10px] uppercase text-slate-400">
              {imgSize.onSurface.basis === 'warp' ? 'On-Surface Size (Warp)' : 'On-Surface Size'}
            </div>
            <div className="font-mono text-xs font-semibold text-emerald-300">
              {imgSize.onSurface.widthM.toFixed(2)}×{imgSize.onSurface.heightM.toFixed(2)} m · {imgSize.onSurface.diagInches}&quot;
            </div>
            <div
              data-testid="inspector-nominal-size"
              title="Nominal frustum at axial throw (throw ÷ throw ratio), datasheet basis"
              className="font-mono text-[10px] text-slate-400"
            >
              Nominal {imgSize.nominal.widthM.toFixed(2)}×{imgSize.nominal.heightM.toFixed(2)} m · {imgSize.nominal.diagInches}&quot;
              {imgSize.keystoned &&
                ` · top ${imgSize.onSurface.topWidthM.toFixed(2)} / bottom ${imgSize.onSurface.bottomWidthM.toFixed(2)} m`}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">FOV / Pitch</div>
            <div className="font-mono text-xs font-semibold text-cyan-300">
              {frustum.fovHorizDeg}°×{frustum.fovVertDeg}° · {frustum.pitchDeg}°
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Pixel Pitch / CR</div>
            <div className="font-mono text-xs font-semibold text-cyan-200">
              {tel.pixelDensityMmPerPx} mm/px · {tel.contrastRatio}:1
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400">Output / Eff V-Shift</div>
            <div className="font-mono text-xs font-semibold text-slate-200">
              {effLumens} lm · {effVShift >= 0 ? `+${effVShift}` : effVShift}%
            </div>
          </div>
        </div>

        {/* Manufacturer Catalog & Screen Group */}
        <div className="space-y-2">
          <label className="block">
            <span className="text-[11px] text-slate-400">Hardware Spec (Datasheet Locked)</span>
            <select
              disabled={isSimulate}
              value={pj.specId}
              onChange={(e) => {
                const nextResolved = resolveProjectorSpec(e.target.value);
                if (nextResolved.resolved) {
                  const nextSpec = nextResolved.spec;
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
                    vShiftPct: Math.max(
                      nextSpec.vShiftMinPct ?? -nextSpec.vShiftMaxPct,
                      Math.min(nextSpec.vShiftMaxPct, pj.vShiftPct),
                    ),
                    hShiftPct: Math.max(
                      -nextSpec.hShiftMaxPct,
                      Math.min(nextSpec.hShiftMaxPct, pj.hShiftPct),
                    ),
                  });
                }
              }}
              className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100"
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
              <span className="text-[11px] text-slate-400">Grouping (Optional)</span>
              <select
                disabled={isSimulate}
                value={activeGroup ? activeGroup.id : ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val && onUngroupProjectors) {
                    onUngroupProjectors([pj.id]);
                  } else {
                    onUpdateProjector({ ...pj, groupId: val });
                  }
                }}
                className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100 disabled:opacity-50"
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
              <span className="text-[11px] text-slate-400">Mount Mode</span>
              <select
                disabled={isSimulate}
                value={pj.mountMode}
                onChange={(e) =>
                  onUpdateProjector({
                    ...pj,
                    mountMode: e.target.value as 'wall' | 'nadir',
                    pitchDeg: e.target.value === 'nadir' ? -90 : 0,
                  })
                }
                className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100"
              >
                <option value="wall">Wall Cross-Throw</option>
                <option value="nadir">Nadir Floor (-90°)</option>
              </select>
            </label>
          </div>

          {pj.mountMode === 'wall' && (
            <label className="block">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Chassis Mount &amp; Optical Offset</span>
                <span className="font-mono text-[10px] text-cyan-300">
                  {spec?.projectionOffsetPct !== undefined
                    ? `Datasheet Offset ${spec.projectionOffsetPct}%`
                    : `Native ${spec?.nativeVOffsetPct ?? 0}%`}{' '}
                  → Eff {effVShift >= 0 ? `+${effVShift}` : effVShift}% (
                  {((frustum.nominalHeightM * effVShift) / 100 >= 0 ? '+' : '') +
                    ((frustum.nominalHeightM * effVShift) / 100).toFixed(2)}
                  m)
                </span>
              </div>
              <select
                aria-label="Chassis mount orientation"
                data-testid="inspector-chassis-mount-select"
                disabled={isSimulate}
                value={pj.mountOrientation ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateProjector({
                    ...pj,
                    mountOrientation:
                      val === 'ceiling-inverted' || val === 'tabletop' ? val : undefined,
                  });
                }}
                className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100"
              >
                <option value="">On-Axis / Tilted Mount (0% Base Offset)</option>
                <option value="ceiling-inverted">
                  Ceiling Inverted (
                  {spec?.nativeVOffsetPct
                    ? `Projects Down -${spec.nativeVOffsetPct}% [${spec.projectionOffsetPct ?? spec.nativeVOffsetPct * 2}% Offset]`
                    : hasVShift && specVShiftMin >= 0
                      ? `Flips +0..+${spec?.vShiftMaxPct}% Optical Knob Downward`
                      : 'Inverted Ceiling Rig'}
                  )
                </option>
                <option value="tabletop">
                  Tabletop Upright (
                  {spec?.nativeVOffsetPct
                    ? `Projects Up +${spec.nativeVOffsetPct}% [${spec.projectionOffsetPct ?? spec.nativeVOffsetPct * 2}% Offset]`
                    : 'Standard Upright Rig'}
                  )
                </option>
              </select>
            </label>
          )}
        </div>

        {/* Independent Projector Media & Fit Controls */}
        {isIndependent && onSetProjectorMedia && (
          <div
            data-testid="inspector-independent-media"
            className="space-y-2 rounded-md border border-cyan-500/30 bg-[#0C0D10] p-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-cyan-300">
                Individual Media & Fit
              </span>
              {onOpenMediaManager && (
                <button
                  type="button"
                  onClick={onOpenMediaManager}
                  className="text-[10px] text-cyan-300 hover:underline"
                >
                  Open Library
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['calibration-1to1', 'Grid 1:1'],
                ['test-pattern', 'Pattern'],
                ['custom-media', 'Media'],
              ] as const).map(([modeId, label]) => (
                <button
                  key={modeId}
                  type="button"
                  disabled={isSimulate}
                  data-testid={`inspector-media-mode-${modeId}`}
                  onClick={() =>
                    onSetProjectorMedia(
                      pj.id,
                      modeId,
                      modeId === 'custom-media' ? pj.customMediaUrl : undefined,
                      modeId === 'custom-media' ? pj.mediaName : undefined,
                      pj.fitMode ?? 'stretch',
                      modeId === 'custom-media' ? pj.mediaKind : undefined,
                    )
                  }
                  className={`rounded py-1 text-[10px] font-semibold disabled:opacity-40 ${
                    (pj.mediaMode ?? 'calibration-1to1') === modeId
                      ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/50'
                      : 'bg-[#1F222A] text-slate-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#1F222A] px-2 py-1 text-[10px] font-medium text-cyan-200 hover:bg-white/[0.1]">
                Upload Image / Video
                <input
                  type="file"
                  accept="image/*,video/*"
                  disabled={isSimulate}
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setMediaUploadError(null);
                    try {
                      const meta = await saveMediaAsset(file);
                      if (meta.kind === 'model') {
                        setMediaUploadError(
                          `"${file.name}" is a 3D model — only images or videos can be assigned to a projector.`,
                        );
                        return;
                      }
                      onSetProjectorMedia(
                        pj.id,
                        'custom-media',
                        toMediaLibraryRef(meta.id),
                        meta.name,
                        pj.fitMode ?? 'stretch',
                        meta.kind,
                      );
                    } catch (err) {
                      setMediaUploadError(
                        `Upload failed for "${file.name}": ${err instanceof Error ? err.message : String(err)}`,
                      );
                    }
                  }}
                />
              </label>
              <select
                aria-label="Media aspect fit mode"
                disabled={isSimulate}
                value={pj.fitMode ?? 'stretch'}
                onChange={(e) =>
                  onSetProjectorMedia(
                    pj.id,
                    pj.mediaMode ?? 'calibration-1to1',
                    pj.customMediaUrl,
                    pj.mediaName,
                    e.target.value as 'fill' | 'fit' | 'stretch',
                    pj.mediaKind,
                  )
                }
                className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-1 text-[10px] text-slate-200"
              >
                <option value="stretch">Stretch</option>
                <option value="fit">Fit (Letterbox)</option>
                <option value="fill">Fill (Crop)</option>
              </select>
            </div>
            {pj.mediaName && pj.mediaMode === 'custom-media' && (
              <div className="truncate text-[10px] text-slate-400">
                Active: <span className="text-slate-200">{pj.mediaName}</span>
              </div>
            )}
            {mediaUploadError && (
              <p role="alert" className="text-[10px] text-rose-400">
                {mediaUploadError}
              </p>
            )}
          </div>
        )}

        {/* Screen Group Surface Editing (free surface definition) */}
        {(() => {
          const grp = project.groups.find((g) => g.id === pj.groupId);
          if (!grp) return null;
          return (
            <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
              <div className="font-semibold uppercase tracking-wider text-slate-300">
                Surface Definition
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Orientation</span>
                  <select
                    disabled={isSimulate}
                    value={grp.orientation}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...grp,
                        orientation: e.target.value as ScreenGroup['orientation'],
                      })
                    }
                    className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100 disabled:opacity-50"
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
                    disabled={isSimulate}
                    value={grp.canvasShape ?? 'planar'}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...grp,
                        canvasShape: e.target.value as ScreenGroup['canvasShape'],
                      })
                    }
                    className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100 disabled:opacity-50"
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
                  disabled={isSimulate}
                  value={grp.name}
                  onChange={(e) => onUpdateGroup({ ...grp, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-slate-100 disabled:opacity-50"
                />
              </label>
            </div>
          );
        })()}

        {/* Off-Axis Optics & Datasheet Enforcement: Throw Ratio, Optical V-Shift/H-Shift, Power Mode, Stack */}
        <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-slate-300">
              Optics &amp; Light Output
            </span>
            <button
              type="button"
              disabled={isSimulate || (!hasVShift && !hasHShift)}
              onClick={() => onUpdateProjector({ ...pj, vShiftPct: 0, hShiftPct: 0 })}
              className="inline-flex min-h-[24px] items-center text-[10px] text-cyan-300 hover:underline disabled:opacity-40"
            >
              Reset Optical Shift
            </button>
          </div>

          <div
            data-testid="inspector-datasheet-bounds"
            className="space-y-1 rounded bg-[#0d131f] px-2 py-1.5 text-[10px] text-slate-300"
          >
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span>
                Lens:{' '}
                <strong className="font-mono text-cyan-200">
                  {isFixedThrow
                    ? `Fixed ${spec?.throwRatioMin.toFixed(2)}:1`
                    : `Zoom ${spec?.throwRatioMin.toFixed(2)}–${spec?.throwRatioMax.toFixed(2)}:1`}
                </strong>
              </span>
              {(() => {
                const minDiag = spec?.screenSizeDiagInchRange?.[0] ?? 30;
                const maxDiag = spec?.screenSizeDiagInchRange?.[1] ?? 300;
                const diagOk = frustum.diagInches >= minDiag && frustum.diagInches <= maxDiag;
                return (
                  <span className={diagOk ? 'text-emerald-300' : 'text-amber-300'}>
                    Diag:{' '}
                    <strong className="font-mono">
                      {frustum.diagInches}&quot; / {minDiag}–{maxDiag}&quot; {diagOk ? '✓' : '⚠'}
                    </strong>
                  </span>
                );
              })()}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-[9px] text-slate-400">
              <span>
                Shift Bounds:{' '}
                <strong className="font-mono text-slate-200">
                  {hasVShift || hasHShift
                    ? `V ${specVShiftMin}..+${spec?.vShiftMaxPct ?? 0}% · H ±${spec?.hShiftMaxPct ?? 0}%`
                    : `Fixed ${spec?.projectionOffsetPct ?? 0}%`}
                </strong>
              </span>
              {spec?.throwDistance100InchM && (
                <span className="text-slate-300">
                  100&quot; @ {spec.throwDistance100InchM[0]}–{spec.throwDistance100InchM[1]}m
                </span>
              )}
            </div>
            {/* Quick-Fit Ergonomic Actions */}
            <div className="flex flex-wrap gap-1 pt-1 border-t border-white/[0.07]">
              {pj.mountMode === 'wall' && (Math.abs(pj.pitchDeg) > 0.1 || Math.abs(pj.rollDeg) > 0.1) && (
                <button
                  type="button"
                  data-testid="inspector-quick-level-btn"
                  disabled={
                    isSimulate ||
                    pj.locked ||
                    Boolean(pj.lockedAxes?.rx) ||
                    Boolean(pj.lockedAxes?.rz)
                  }
                  onClick={() => onUpdateProjector({ ...pj, pitchDeg: 0, rollDeg: 0 })}
                  title="Level projector to 0° Pitch & 0° Roll for zero-keystone vertical edges"
                  className="inline-flex min-h-[24px] items-center rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 text-[9px] font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40"
                >
                  Level 0°
                </button>
              )}
              {pj.mountMode === 'wall' && hasVShift && spec && (
                <button
                  type="button"
                  data-testid="inspector-quick-downshift-btn"
                  disabled={isSimulate}
                  onClick={() => {
                    if (specVShiftMin < 0) {
                      onUpdateProjector({
                        ...pj,
                        vShiftPct: Math.max(specVShiftMin, -Math.min(50, spec.vShiftMaxPct)),
                        hShiftPct: 0,
                      });
                    } else {
                      onUpdateProjector({
                        ...pj,
                        mountOrientation: 'ceiling-inverted',
                        vShiftPct: Math.min(35, spec.vShiftMaxPct),
                        hShiftPct: 0,
                      });
                    }
                  }}
                  title="Apply datasheet-safe downward vertical shift for ceiling-hung wall projection"
                  className="inline-flex min-h-[24px] items-center rounded border border-white/[0.1] bg-[#1F222A] px-1.5 text-[9px] font-medium text-slate-200 hover:border-[#2EE6A6]/40 hover:text-cyan-200 disabled:opacity-40"
                >
                  Quick Down-Shift
                </button>
              )}
              {!isFixedThrow && spec && (
                <>
                  <button
                    type="button"
                    data-testid="inspector-quick-wide-btn"
                    disabled={isSimulate}
                    onClick={() => onUpdateProjector({ ...pj, throwRatio: spec.throwRatioMin })}
                    title={`Set widest optical zoom (${spec.throwRatioMin.toFixed(2)}:1)`}
                    className="inline-flex min-h-[24px] items-center rounded border border-white/[0.1] bg-[#1F222A] px-1.5 text-[9px] font-medium text-slate-200 hover:border-[#2EE6A6]/40 hover:text-cyan-200 disabled:opacity-40"
                  >
                    Wide ({spec.throwRatioMin.toFixed(2)})
                  </button>
                  <button
                    type="button"
                    data-testid="inspector-quick-tele-btn"
                    disabled={isSimulate}
                    onClick={() => onUpdateProjector({ ...pj, throwRatio: spec.throwRatioMax })}
                    title={`Set tightest optical zoom (${spec.throwRatioMax.toFixed(2)}:1)`}
                    className="inline-flex min-h-[24px] items-center rounded border border-white/[0.1] bg-[#1F222A] px-1.5 text-[9px] font-medium text-slate-200 hover:border-[#2EE6A6]/40 hover:text-cyan-200 disabled:opacity-40"
                  >
                    Tele ({spec.throwRatioMax.toFixed(2)})
                  </button>
                </>
              )}
            </div>
          </div>

          {!hasVShift && !hasHShift ? (
            <div
              data-testid="inspector-fixed-offset-explainer"
              className="rounded border border-amber-500/30 bg-amber-950/25 px-2 py-1.5 text-[10px] leading-snug text-amber-200"
            >
              <strong>No Mechanical Optical Lens Shift</strong> on {spec?.brand} {spec?.model} (
              {spec?.projectionOffsetPct !== undefined
                ? `Fixed Projection Offset ${spec.projectionOffsetPct}% → Eff ${effVShift >= 0 ? `+${effVShift}` : effVShift}% = ${((frustum.nominalHeightM * effVShift) / 100 >= 0 ? '+' : '') + ((frustum.nominalHeightM * effVShift) / 100).toFixed(2)} m`
                : '0% mechanical shift'}
              ). Use <strong>Chassis Mount</strong> above for ceiling/tabletop optical offset, or{' '}
              <strong>Digital Adjustments</strong> below for Digital Image Shift, H/V Keystone &amp; 4-Corner.
            </div>
          ) : (
            <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0d131f] p-2">
              {hasVShift && spec && (
                <label className="block">
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>
                      Optical V-Shift ({specVShiftMin}..+{spec.vShiftMaxPct}%)
                    </span>
                    <span data-testid="inspector-vshift-readout" className="font-mono text-cyan-300">
                      Knob {pj.vShiftPct >= 0 ? `+${pj.vShiftPct}` : pj.vShiftPct}% → Eff{' '}
                      {effVShift >= 0 ? `+${effVShift}` : effVShift}% (
                      {((frustum.nominalHeightM * effVShift) / 100 >= 0 ? '+' : '') +
                        ((frustum.nominalHeightM * effVShift) / 100).toFixed(2)}
                      m)
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Optical vertical lens shift"
                    data-testid="inspector-vshift-slider"
                    min={specVShiftMin}
                    max={spec.vShiftMaxPct}
                    step={1}
                    disabled={isSimulate}
                    value={pj.vShiftPct}
                    onChange={(e) =>
                      onUpdateProjector({
                        ...pj,
                        vShiftPct: Math.max(
                          specVShiftMin,
                          Math.min(spec.vShiftMaxPct, Number(e.target.value)),
                        ),
                      })
                    }
                    className="mt-0.5 w-full accent-[#2EE6A6]"
                  />
                </label>
              )}
              {hasHShift && spec && (
                <label className="block">
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>Optical H-Shift (±{spec.hShiftMaxPct}%)</span>
                    <span data-testid="inspector-hshift-readout" className="font-mono text-cyan-300">
                      {pj.hShiftPct >= 0 ? `+${pj.hShiftPct}` : pj.hShiftPct}% (
                      {((frustum.nominalWidthM * pj.hShiftPct) / 100 >= 0 ? '+' : '') +
                        ((frustum.nominalWidthM * pj.hShiftPct) / 100).toFixed(2)}
                      m)
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Optical horizontal lens shift"
                    data-testid="inspector-hshift-slider"
                    min={-spec.hShiftMaxPct}
                    max={spec.hShiftMaxPct}
                    step={1}
                    disabled={isSimulate}
                    value={pj.hShiftPct}
                    onChange={(e) =>
                      onUpdateProjector({
                        ...pj,
                        hShiftPct: Math.max(
                          -spec.hShiftMaxPct,
                          Math.min(spec.hShiftMaxPct, Number(e.target.value)),
                        ),
                      })
                    }
                    className="mt-0.5 w-full accent-[#2EE6A6]"
                  />
                </label>
              )}
            </div>
          )}

          {!isFixedThrow && spec && (
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Optical Zoom ({spec.throwRatioMin}–{spec.throwRatioMax}:1)</span>
                <span className="font-mono text-cyan-300">{pj.throwRatio.toFixed(2)}:1</span>
              </div>
              <input
                type="range"
                min={spec.throwRatioMin}
                max={spec.throwRatioMax}
                step={0.01}
                disabled={isSimulate}
                value={pj.throwRatio}
                onChange={(e) =>
                  onUpdateProjector({
                    ...pj,
                    throwRatio: Math.max(
                      spec.throwRatioMin,
                      Math.min(spec.throwRatioMax, Number(e.target.value)),
                    ),
                  })
                }
                className="mt-0.5 w-full accent-[#2EE6A6]"
              />
            </label>
          )}

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">
                Throw Ratio {isFixedThrow ? '(Fixed)' : ''}
              </span>
              <input
                type="number"
                data-testid="inspector-throw-ratio-input"
                step="0.01"
                min={spec?.throwRatioMin}
                max={spec?.throwRatioMax}
                disabled={isSimulate || isFixedThrow}
                value={pj.throwRatio}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  if (!Number.isFinite(raw)) return;
                  const clamped = spec
                    ? Math.max(spec.throwRatioMin, Math.min(spec.throwRatioMax, raw))
                    : raw;
                  onUpdateProjector({ ...pj, throwRatio: clamped });
                }}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                V-Shift % {hasVShift ? `(${specVShiftMin}..+${spec?.vShiftMaxPct})` : '(0% Lock)'}
              </span>
              <input
                type="number"
                data-testid="inspector-vshift-input"
                step="1"
                min={spec ? specVShiftMin : -100}
                max={spec?.vShiftMaxPct ?? 100}
                disabled={isSimulate || !hasVShift}
                value={hasVShift ? pj.vShiftPct : 0}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  if (!Number.isFinite(raw)) return;
                  const clamped = spec
                    ? Math.max(specVShiftMin, Math.min(spec.vShiftMaxPct, raw))
                    : raw;
                  onUpdateProjector({ ...pj, vShiftPct: clamped });
                }}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                H-Shift % {hasHShift ? `(±${spec?.hShiftMaxPct})` : '(0% Lock)'}
              </span>
              <input
                type="number"
                data-testid="inspector-hshift-input"
                step="1"
                min={spec ? -spec.hShiftMaxPct : -100}
                max={spec ? spec.hShiftMaxPct : 100}
                disabled={isSimulate || !hasHShift}
                value={hasHShift ? pj.hShiftPct : 0}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  if (!Number.isFinite(raw)) return;
                  const clamped = spec
                    ? Math.max(-spec.hShiftMaxPct, Math.min(spec.hShiftMaxPct, raw))
                    : raw;
                  onUpdateProjector({ ...pj, hShiftPct: clamped });
                }}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white disabled:opacity-50"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Laser / Lamp Power Mode</span>
              <select
                aria-label="Projector power mode"
                data-testid="inspector-power-mode-select"
                disabled={isSimulate}
                value={pj.powerMode ?? ((pj.brightnessFactorPct ?? 100) === 100 ? 'normal' : 'custom')}
                onChange={(e) => {
                  const nextMode = e.target.value as 'normal' | 'eco' | 'custom';
                  onUpdateProjector({
                    ...pj,
                    powerMode: nextMode,
                    brightnessFactorPct:
                      nextMode === 'normal' || nextMode === 'eco'
                        ? 100
                        : pj.brightnessFactorPct ?? 85,
                  });
                }}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[11px] text-white disabled:opacity-50"
              >
                <option value="normal">Normal 100% ({pj.lumens} lm)</option>
                <option value="eco">
                  Eco {spec?.ecoLumensPct ?? 70}% ({Math.round(pj.lumens * ((spec?.ecoLumensPct ?? 70) / 100))} lm)
                </option>
                <option value="custom">Custom Dimmer %</option>
              </select>
            </label>
            <div className="flex flex-col justify-end rounded border border-white/[0.08] bg-[#0d131f] px-2 py-1">
              <span className="text-[9px] uppercase text-slate-400">Effective Output</span>
              <span data-testid="inspector-effective-lumens" className="font-mono text-xs font-semibold text-amber-300">
                {effLumens} ANSI lm
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">Dimmer %</span>
              <input
                type="number"
                min={10}
                max={100}
                step={5}
                disabled={isSimulate}
                value={pj.brightnessFactorPct ?? 100}
                onChange={(e) =>
                  onUpdateProjector({
                    ...pj,
                    powerMode: 'custom',
                    brightnessFactorPct: Math.max(10, Math.min(100, Number(e.target.value) || 100)),
                  })
                }
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Stack (1–4×)</span>
              <input
                type="number"
                min={1}
                max={4}
                disabled={isSimulate}
                value={pj.stackCount ?? 1}
                onChange={(e) => onUpdateProjector({ ...pj, stackCount: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Overlay</span>
              <select
                disabled={isSimulate}
                value={pj.patternOverlay ?? 'none'}
                onChange={(e) =>
                  onUpdateProjector({
                    ...pj,
                    patternOverlay: e.target.value as ProjectorPatternOverlay,
                  })
                }
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-white disabled:opacity-50"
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

        {/* Datasheet Digital Adjustments: H/V Keystone, Digital Zoom, Digital Image Shift & 4-Corner Adjustment */}
        {(() => {
          const kvMax = spec?.keystoneVMaxDeg ?? 15;
          const khMax = spec?.keystoneHMaxDeg ?? 15;
          const [dzMin, dzMax] = spec?.digitalZoomRange ?? [0.8, 2.0];
          const dShiftMax = spec?.digitalShiftMaxPct ?? 20;
          const has4Corner = spec?.has4CornerAdjustment !== false;
          const kv = pj.keystoneVDeg ?? 0;
          const kh = pj.keystoneHDeg ?? 0;
          const dz = pj.digitalZoom ?? 1.0;
          const dsh = pj.digitalShiftHPct ?? 0;
          const dsv = pj.digitalShiftVPct ?? 0;
          const baseCp: CornerPinWarp = pj.cornerPin ?? {
            enabled: false,
            nw: { u: 0, v: 1 },
            ne: { u: 1, v: 1 },
            se: { u: 1, v: 0 },
            sw: { u: 0, v: 0 },
          };
          const effCp = resolveEffectiveCornerPin(pj);
          const anyDigitalActive =
            effCp.enabled || Math.abs(dz - 1.0) > 0.001 || Math.abs(dsh) > 0.01 || Math.abs(dsv) > 0.01;

          return (
            <div
              data-testid="inspector-digital-adjustments"
              className="space-y-2 rounded-md border border-cyan-500/30 bg-[#0C0D10] p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold uppercase tracking-wider text-cyan-300">
                  Digital Adjustments (OSD)
                </span>
                <button
                  type="button"
                  data-testid="inspector-reset-digital-btn"
                  disabled={isSimulate || !anyDigitalActive}
                  onClick={() =>
                    onUpdateProjector({
                      ...pj,
                      keystoneVDeg: 0,
                      keystoneHDeg: 0,
                      digitalZoom: 1,
                      digitalShiftHPct: 0,
                      digitalShiftVPct: 0,
                      cornerPin: {
                        enabled: false,
                        nw: { u: 0, v: 1 },
                        ne: { u: 1, v: 1 },
                        se: { u: 1, v: 0 },
                        sw: { u: 0, v: 0 },
                      },
                    })
                  }
                  className="inline-flex min-h-[24px] items-center text-[10px] text-cyan-300 hover:underline disabled:opacity-40"
                >
                  Reset Digital
                </button>
              </div>

              {/* Per-Model Verified Digital Capability Badges */}
              <div
                data-testid="inspector-digital-spec-badges"
                className="flex flex-wrap gap-1 text-[9px] font-medium"
              >
                <span className="rounded bg-[#1F222A] px-1.5 py-0.5 text-cyan-200">
                  H/V Keystone ±{khMax}° / ±{kvMax}°
                </span>
                <span className="rounded bg-[#1F222A] px-1.5 py-0.5 text-emerald-200">
                  {has4Corner ? '4-Corner Adjustment ✓' : 'No 4-Corner'}
                </span>
                <span className="rounded bg-[#1F222A] px-1.5 py-0.5 text-purple-200">
                  Digital Zoom {dzMin.toFixed(1)}×–{dzMax.toFixed(2).replace(/\.?0+$/, '')}×
                </span>
                {spec?.hasDigitalImageShift !== false && (
                  <span className="rounded bg-[#1F222A] px-1.5 py-0.5 text-amber-200">
                    Digital Shift ±{dShiftMax}%
                  </span>
                )}
              </div>

              {/* 1. Digital H/V Keystone Correction */}
              <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0d131f] p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-200">
                    H / V Keystone Correction
                  </span>
                  {pj.mountMode === 'wall' && Math.abs(pj.pitchDeg) > 0.2 && (
                    <button
                      type="button"
                      data-testid="inspector-auto-keystone-btn"
                      disabled={isSimulate}
                      onClick={() =>
                        onUpdateProjector({
                          ...pj,
                          keystoneVDeg: Math.max(
                            -kvMax,
                            Math.min(kvMax, Math.round(-pj.pitchDeg * 10) / 10),
                          ),
                        })
                      }
                      className="inline-flex min-h-[24px] items-center rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 text-[9px] font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40"
                    >
                      Auto-Cancel Pitch ({Math.round(-pj.pitchDeg * 10) / 10}°)
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>V-Keystone (±{kvMax}°)</span>
                      <span className="font-mono text-cyan-300">{kv > 0 ? `+${kv}` : kv}°</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Digital vertical keystone degrees"
                      data-testid="inspector-keystone-v-slider"
                      min={-kvMax}
                      max={kvMax}
                      step={0.5}
                      disabled={isSimulate}
                      value={kv}
                      onChange={(e) =>
                        onUpdateProjector({
                          ...pj,
                          keystoneVDeg: Math.max(-kvMax, Math.min(kvMax, Number(e.target.value))),
                        })
                      }
                      className="mt-0.5 w-full accent-[#2EE6A6]"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>H-Keystone (±{khMax}°)</span>
                      <span className="font-mono text-cyan-300">{kh > 0 ? `+${kh}` : kh}°</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Digital horizontal keystone degrees"
                      data-testid="inspector-keystone-h-slider"
                      min={-khMax}
                      max={khMax}
                      step={0.5}
                      disabled={isSimulate}
                      value={kh}
                      onChange={(e) =>
                        onUpdateProjector({
                          ...pj,
                          keystoneHDeg: Math.max(-khMax, Math.min(khMax, Number(e.target.value))),
                        })
                      }
                      className="mt-0.5 w-full accent-[#2EE6A6]"
                    />
                  </label>
                </div>
              </div>

              {/* 2. Digital Zoom & Digital Image Shift (Visible & Active on Fixed-Lens Projectors too!) */}
              <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0d131f] p-2">
                <label className="block">
                  <div className="flex justify-between text-[10px] text-slate-300">
                    <span>
                      Digital Zoom ({dzMin.toFixed(1)}×–{dzMax.toFixed(2).replace(/\.?0+$/, '')}×)
                    </span>
                    <span data-testid="inspector-digital-zoom-readout" className="font-mono text-purple-300">
                      {dz.toFixed(2)}× {dz < 0.999 ? '(Raster Shrink)' : dz > 1.001 ? '(Content Magnify)' : '(1:1 Native)'}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Digital zoom factor"
                    data-testid="inspector-digital-zoom-slider"
                    min={dzMin}
                    max={dzMax}
                    step={0.05}
                    disabled={isSimulate}
                    value={dz}
                    onChange={(e) =>
                      onUpdateProjector({
                        ...pj,
                        digitalZoom: Math.max(dzMin, Math.min(dzMax, Number(e.target.value))),
                      })
                    }
                    className="mt-0.5 w-full accent-purple-400"
                  />
                </label>

                {spec?.hasDigitalImageShift !== false && (
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span>Digital H-Shift</span>
                        <span data-testid="inspector-digital-hshift-readout" className="font-mono text-amber-300">
                          {dsh > 0 ? `+${dsh}` : dsh}% (
                          {((frustum.nominalWidthM * dsh) / 100 >= 0 ? '+' : '') +
                            ((frustum.nominalWidthM * dsh) / 100).toFixed(2)}
                          m)
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Digital horizontal image shift percent"
                        data-testid="inspector-digital-hshift-slider"
                        min={-dShiftMax}
                        max={dShiftMax}
                        step={1}
                        disabled={isSimulate}
                        value={dsh}
                        onChange={(e) =>
                          onUpdateProjector({
                            ...pj,
                            digitalShiftHPct: Math.max(-dShiftMax, Math.min(dShiftMax, Number(e.target.value))),
                          })
                        }
                        className="mt-0.5 w-full accent-amber-400"
                      />
                    </label>
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span>Digital V-Shift</span>
                        <span data-testid="inspector-digital-vshift-readout" className="font-mono text-amber-300">
                          {dsv > 0 ? `+${dsv}` : dsv}% (
                          {((frustum.nominalHeightM * dsv) / 100 >= 0 ? '+' : '') +
                            ((frustum.nominalHeightM * dsv) / 100).toFixed(2)}
                          m)
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Digital vertical image shift percent"
                        data-testid="inspector-digital-vshift-slider"
                        min={-dShiftMax}
                        max={dShiftMax}
                        step={1}
                        disabled={isSimulate}
                        value={dsv}
                        onChange={(e) =>
                          onUpdateProjector({
                            ...pj,
                            digitalShiftVPct: Math.max(-dShiftMax, Math.min(dShiftMax, Number(e.target.value))),
                          })
                        }
                        className="mt-0.5 w-full accent-amber-400"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* 3. Direct 4-Corner Geometric Adjustment (NW, NE, SW, SE) */}
              {has4Corner && (
                <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0d131f] p-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label className="flex min-h-[24px] cursor-pointer items-center gap-1.5 text-[10px] font-semibold text-slate-200">
                      <input
                        type="checkbox"
                        data-testid="inspector-4corner-toggle"
                        disabled={isSimulate}
                        checked={Boolean(baseCp.enabled)}
                        onChange={(e) =>
                          onUpdateProjector({
                            ...pj,
                            cornerPin: { ...baseCp, enabled: e.target.checked },
                          })
                        }
                        className="accent-emerald-400"
                      />
                      4-Corner Adjustment
                    </label>
                    {pj.mountMode === 'wall' && (
                      <button
                        type="button"
                        data-testid="inspector-auto-4corner-btn"
                        disabled={isSimulate}
                        onClick={() => {
                          const [sw3, se3, ne3, nw3] = frustum.rawCorners3D;
                          const minY = Math.max(sw3.y, se3.y);
                          const maxY = Math.min(nw3.y, ne3.y);
                          if (maxY > minY + 0.15) {
                            const rect = {
                              sw: { x: sw3.x, y: minY, z: sw3.z },
                              se: { x: se3.x, y: minY, z: se3.z },
                              ne: { x: se3.x, y: maxY, z: se3.z },
                              nw: { x: sw3.x, y: maxY, z: sw3.z },
                            };
                            const solved = solveWallRectCornerPin(pj, rect);
                            const clamp01 = (v: number) => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
                            onUpdateProjector({
                              ...pj,
                              cornerPin: {
                                enabled: true,
                                nw: { u: clamp01(solved.cornerPin.nw.u), v: clamp01(solved.cornerPin.nw.v) },
                                ne: { u: clamp01(solved.cornerPin.ne.u), v: clamp01(solved.cornerPin.ne.v) },
                                se: { u: clamp01(solved.cornerPin.se.u), v: clamp01(solved.cornerPin.se.v) },
                                sw: { u: clamp01(solved.cornerPin.sw.u), v: clamp01(solved.cornerPin.sw.v) },
                              },
                            });
                          }
                        }}
                        className="inline-flex min-h-[24px] items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 text-[9px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                      >
                        Auto-Rectify 4-Corner
                      </button>
                    )}
                  </div>
                  {baseCp.enabled && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5 text-[10px]">
                      {([
                        ['nw', 'Top-Left (NW)'],
                        ['ne', 'Top-Right (NE)'],
                        ['sw', 'Bot-Left (SW)'],
                        ['se', 'Bot-Right (SE)'],
                      ] as const).map(([ck, cLabel]) => (
                        <div key={ck} className="rounded border border-white/[0.08] bg-[#0C0D10] p-1.5">
                          <div className="mb-1 font-semibold text-emerald-300">{cLabel}</div>
                          <div className="grid grid-cols-2 gap-1">
                            <label className="block">
                              <span className="text-[9px] text-slate-400">X %</span>
                              <input
                                type="number"
                                data-testid={`inspector-4corner-${ck}-u`}
                                min={0}
                                max={100}
                                step={1}
                                disabled={isSimulate}
                                value={Math.round(baseCp[ck].u * 100)}
                                onChange={(e) => {
                                  const u = Math.max(0, Math.min(1, Number(e.target.value) / 100));
                                  onUpdateProjector({
                                    ...pj,
                                    cornerPin: {
                                      ...baseCp,
                                      enabled: true,
                                      [ck]: { ...baseCp[ck], u },
                                    },
                                  });
                                }}
                                className="w-full rounded border border-white/[0.1] bg-[#1F222A] px-1 py-0.5 font-mono text-white"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[9px] text-slate-400">Y %</span>
                              <input
                                type="number"
                                data-testid={`inspector-4corner-${ck}-v`}
                                min={0}
                                max={100}
                                step={1}
                                disabled={isSimulate}
                                value={Math.round(baseCp[ck].v * 100)}
                                onChange={(e) => {
                                  const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
                                  onUpdateProjector({
                                    ...pj,
                                    cornerPin: {
                                      ...baseCp,
                                      enabled: true,
                                      [ck]: { ...baseCp[ck], v },
                                    },
                                  });
                                }}
                                className="w-full rounded border border-white/[0.1] bg-[#1F222A] px-1 py-0.5 font-mono text-white"
                              />
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Full-Width Coordinates & Orientation */}
        <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-slate-300">
              Position & Attitude ({project.displayUnit})
            </span>
            <label className="flex items-center gap-1 text-[10px] text-slate-400">
              <input
                type="checkbox"
                disabled={isSimulate}
                checked={Boolean(pj.isPortrait)}
                onChange={(e) => onUpdateProjector({ ...pj, isPortrait: e.target.checked })}
                className="accent-[#2EE6A6]"
              />
              Portrait 90°
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['x', 'y', 'z'] as const).map((axis) => {
              const lockKey = axis === 'x' ? 'px' : axis === 'y' ? 'py' : 'pz';
              const axisLocked = Boolean(pj.lockedAxes?.[lockKey]);
              return (
                <label key={axis} className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    {axis} {axisLocked ? '🔒' : ''}
                  </span>
                  <input
                    type="number"
                    disabled={pj.locked || axisLocked || project.workspaceMode === 'simulate'}
                    step={project.displayUnit === 'mm' ? 50 : 0.05}
                    value={fmt(pj.position[axis])}
                    onChange={(e) =>
                      onUpdateProjector({
                        ...pj,
                        position: { ...pj.position, [axis]: parse(e.target.value) },
                      })
                    }
                    onBlur={(e) => {
                      if (gridSnapM <= 0) return;
                      const snapped = maybeSnap(parse(e.target.value));
                      if (Math.abs(snapped - pj.position[axis]) > 1e-4) {
                        onUpdateProjector({
                          ...pj,
                          position: { ...pj.position, [axis]: snapped },
                        });
                      }
                    }}
                    className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                  />
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <label className="block">
              <span className="text-[10px] text-slate-400">
                Pitch (°) {pj.lockedAxes?.rx ? '🔒' : ''}
              </span>
              <input
                type="number"
                disabled={
                  pj.mountMode === 'nadir' ||
                  pj.locked ||
                  Boolean(pj.lockedAxes?.rx) ||
                  project.workspaceMode === 'simulate'
                }
                value={pj.mountMode === 'nadir' ? -90 : pj.pitchDeg}
                onChange={(e) => onUpdateProjector({ ...pj, pitchDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                {pj.mountMode === 'nadir' ? 'Heading (°)' : 'Yaw (°)'}{' '}
                {pj.lockedAxes?.ry ? '🔒' : ''}
              </span>
              <input
                type="number"
                disabled={
                  pj.locked || Boolean(pj.lockedAxes?.ry) || project.workspaceMode === 'simulate'
                }
                value={pj.yawDeg}
                onChange={(e) => onUpdateProjector({ ...pj, yawDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">
                Roll (°) {pj.lockedAxes?.rz ? '🔒' : ''}
              </span>
              <input
                type="number"
                disabled={
                  pj.mountMode === 'nadir' ||
                  pj.locked ||
                  Boolean(pj.lockedAxes?.rz) ||
                  project.workspaceMode === 'simulate'
                }
                value={pj.rollDeg}
                onChange={(e) => onUpdateProjector({ ...pj, rollDeg: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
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
      id="inspector-panel"
      tabIndex={-1}
      aria-label="Stage fixture inspector"
      style={asideStyle}
      className="flex h-full w-80 shrink-0 flex-col space-y-3 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-3 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      {isSimulate && (
        <p
          data-testid="inspector-simulate-notice"
          className="rounded-xl border border-[#C084FC]/45 bg-[#C084FC]/14 px-2.5 py-1.5 text-[11px] leading-snug text-[#E9D5FF]"
        >
          <span className="font-semibold">Simulate mode</span> — design edits are locked. Switch
          back to Design to edit (Shift+1 or the TopBar toggle).
        </p>
      )}
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {onSelectObject && (
              <button
                type="button"
                data-testid="inspector-deselect-btn"
                onClick={() => onSelectObject(null)}
                aria-label="Back to Venue and Environment settings"
                title="Return to Venue Studio (Esc)"
                className="inline-flex min-h-[26px] shrink-0 items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 text-[10px] font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/60 hover:text-[#FF7849]"
              >
                ← Venue
              </button>
            )}
            <div className="truncate text-sm font-semibold text-white">{fx!.name}</div>
          </div>
          <div className="mt-0.5 text-[11px] uppercase text-amber-300">{fx!.kind}</div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => onUpdateFixture({ ...fx!, power: !fx!.power })}
            aria-label="Toggle fixture power"
            aria-pressed={fx!.power}
            className={`inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 disabled:opacity-40 ${
              fx!.power ? 'bg-emerald-500/20 text-emerald-300' : 'bg-[#1F222A] text-slate-500'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isSimulate}
            onClick={() => onDeleteFixture(fx!.id)}
            aria-label="Delete fixture"
            className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
        <div className="font-semibold uppercase tracking-wider text-slate-300">
          Mount Position ({project.displayUnit})
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <label key={axis} className="block">
              <span className="text-[10px] font-bold uppercase text-slate-400">{axis}</span>
              <input
                type="number"
                disabled={isSimulate}
                value={fmt(fx!.position[axis])}
                onChange={(e) =>
                  onUpdateFixture({
                    ...fx!,
                    position: { ...fx!.position, [axis]: parse(e.target.value) },
                  })
                }
                onBlur={(e) => {
                  if (gridSnapM <= 0) return;
                  const snapped = maybeSnap(parse(e.target.value));
                  if (Math.abs(snapped - fx!.position[axis]) > 1e-4) {
                    onUpdateFixture({
                      ...fx!,
                      position: { ...fx!.position, [axis]: snapped },
                    });
                  }
                }}
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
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
                disabled={isSimulate}
                value={fmt(fx!.target[axis])}
                onChange={(e) =>
                  onUpdateFixture({
                    ...fx!,
                    target: { ...fx!.target, [axis]: parse(e.target.value) },
                  })
                }
                className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Color</span>
            <input
              type="color"
              disabled={isSimulate}
              value={fx!.colorHex}
              onChange={(e) => onUpdateFixture({ ...fx!, colorHex: e.target.value })}
              className="mt-0.5 h-8 w-full cursor-pointer rounded border border-white/[0.1] bg-[#1F222A] disabled:opacity-50"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Intensity ({fx!.intensity}%)</span>
            <input
              type="range"
              min={0}
              max={100}
              disabled={isSimulate}
              value={fx!.intensity}
              onChange={(e) => onUpdateFixture({ ...fx!, intensity: Number(e.target.value) })}
              className="mt-2 w-full accent-[#2EE6A6] disabled:opacity-50"
            />
          </label>
        </div>

        {/* A04 / D4 Equipment Spec, Audio Chain & DMX Patch Telemetry */}
        {(() => {
          const isFog = fx!.kind === 'fog' || fx!.kind === 'hazer';
          const isAudio = fx!.kind === 'speaker';
          const catalogEntries = isFog
            ? Object.values(ATMOSPHERE_CATALOG)
            : isAudio
              ? Object.values(AUDIO_CATALOG).filter(
                  (a) => a.subkind === 'speaker' || a.subkind === 'subwoofer',
                )
              : Object.values(LIGHTING_CATALOG);
          const selectedLightSpec = !isFog && !isAudio && fx!.specId ? LIGHTING_CATALOG[fx!.specId] : undefined;
          const selectedAudioSpec = isAudio && fx!.specId ? AUDIO_CATALOG[fx!.specId] : undefined;
          const audioAudit = isAudio ? auditAudioChain(project) : null;
          const fxAudioDelay = audioAudit?.delays.find((d) => d.fixtureId === fx!.id);
          const dmxReport = validateDmxPatch(project.fixtures);
          const fxDmxIssues = [
            ...dmxReport.errors.filter((i) => i.fixtureId === fx!.id),
            ...dmxReport.warnings.filter((i) => i.fixtureId === fx!.id),
          ];
          const simResult =
            !isAudio ? simulateStageLightingScenario([fx!], project.venue).results[0] : undefined;

          return (
            <div className="space-y-2 border-t border-white/[0.08] pt-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">
                  {isAudio ? 'Audio Speaker Spec (Datasheet)' : 'Catalog Spec (Datasheet)'}
                </span>
                <select
                  data-testid="fixture-spec-select"
                  disabled={isSimulate}
                  value={catalogEntries.some((s) => s.id === fx!.specId) ? (fx!.specId ?? '') : ''}
                  onChange={(e) => {
                    const nextSpecId = e.target.value || undefined;
                    if (isAudio) {
                      const nextAudio = nextSpecId ? AUDIO_CATALOG[nextSpecId] : undefined;
                      onUpdateFixture({
                        ...fx!,
                        specId: nextSpecId,
                        coverageAngleDeg: nextAudio?.coverageHDeg?.value ?? fx!.coverageAngleDeg,
                        splDbAt1m:
                          nextAudio?.maxSplContinuousDb?.value ??
                          (nextAudio?.maxSplPeakDb?.value ? nextAudio.maxSplPeakDb.value - 6 : fx!.splDbAt1m),
                        powerWatts: nextAudio?.mainsDrawW?.max ?? nextAudio?.powerW?.value ?? fx!.powerWatts,
                        tapW:
                          nextAudio?.transformerTapsW?.length
                            ? (fx!.tapW ?? nextAudio.transformerTapsW[0])
                            : undefined,
                      });
                      return;
                    }
                    const nextLight = nextSpecId && !isFog ? LIGHTING_CATALOG[nextSpecId] : undefined;
                    onUpdateFixture({
                      ...fx!,
                      specId: nextSpecId,
                      dmxUniverse: fx!.dmxUniverse ?? (nextLight ? 1 : undefined),
                      dmxAddress: fx!.dmxAddress ?? (nextLight ? 1 : undefined),
                      dmxModeName: nextLight?.dmxModes?.[0]?.name ?? fx!.dmxModeName,
                      beamAngleDeg: nextLight?.beamAngleDeg.value ?? fx!.beamAngleDeg,
                      fieldAngleDeg: nextLight?.fieldAngleDeg.value ?? fx!.fieldAngleDeg,
                      powerWatts: nextLight?.powerWattsMax.value ?? fx!.powerWatts,
                    });
                  }}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50"
                >
                  <option value="">
                    {fx!.specId && !catalogEntries.some((s) => s.id === fx!.specId)
                      ? `Unknown (${fx!.specId})`
                      : 'Custom / Unlinked Spec'}
                  </option>
                  {catalogEntries.map((spec) => (
                    <option key={spec.id} value={spec.id}>
                      {spec.brand} — {spec.model}
                    </option>
                  ))}
                </select>
              </label>

              {isAudio && (
                <div className="space-y-1.5 rounded border border-[#2EE6A6]/25 bg-[#0C0D10] p-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="block">
                      <span className="text-[10px] text-slate-400">Amp Channel ID</span>
                      <input
                        type="text"
                        placeholder="ch-1"
                        data-testid="speaker-amp-channel-input"
                        disabled={isSimulate}
                        value={fx!.ampChannelId ?? ''}
                        onChange={(e) =>
                          onUpdateFixture({
                            ...fx!,
                            ampChannelId: e.target.value.trim() || undefined,
                          })
                        }
                        className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 font-mono text-xs text-white disabled:opacity-50"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-400">70V/100V Tap (W)</span>
                      <input
                        type="number"
                        min={1}
                        step={5}
                        placeholder={
                          selectedAudioSpec?.transformerTapsW?.length
                            ? String(selectedAudioSpec.transformerTapsW[0])
                            : 'N/A (Low-Z)'
                        }
                        data-testid="speaker-tap-w-input"
                        disabled={isSimulate || (selectedAudioSpec ? !selectedAudioSpec.transformerTapsW?.length : false)}
                        value={fx!.tapW ?? ''}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          onUpdateFixture({
                            ...fx!,
                            tapW: e.target.value === '' || !Number.isFinite(v) || v <= 0 ? undefined : v,
                          });
                        }}
                        className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 font-mono text-xs text-white disabled:opacity-50"
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Serves Audience Zone</span>
                    <select
                      data-testid="speaker-zone-select"
                      disabled={isSimulate}
                      value={fx!.servesZoneId ?? ''}
                      onChange={(e) =>
                        onUpdateFixture({
                          ...fx!,
                          servesZoneId: e.target.value || undefined,
                        })
                      }
                      className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50"
                    >
                      <option value="">All / Venue Default</option>
                      {(project.audienceZones ?? []).map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name} ({z.posture ?? 'standing'})
                        </option>
                      ))}
                    </select>
                  </label>
                  {audioAudit && (
                    <div
                      data-testid="speaker-audio-audit-readout"
                      className="font-mono text-[10px] text-[#2EE6A6]"
                    >
                      Delay {fxAudioDelay ? `${fxAudioDelay.acousticDelayMs} ms` : '0 ms'} ·{' '}
                      {audioAudit.parallelLoadOhms ? `${audioAudit.parallelLoadOhms} Ω` : 'Active/70V'} ·{' '}
                      {audioAudit.findings.length} finding(s)
                    </div>
                  )}
                </div>
              )}

              {fx!.kind !== 'speaker' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10px] text-slate-400">DMX Universe</span>
                    <input
                      type="number"
                      min={1}
                      placeholder="1"
                      data-testid="fixture-dmx-universe"
                      disabled={isSimulate}
                      value={fx!.dmxUniverse ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        onUpdateFixture({
                          ...fx!,
                          dmxUniverse: raw === '' ? undefined : Math.max(1, Math.round(Number(raw) || 1)),
                        });
                      }}
                      className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">DMX Address</span>
                    <input
                      type="number"
                      min={1}
                      max={512}
                      placeholder="1"
                      data-testid="fixture-dmx-address"
                      disabled={isSimulate}
                      value={fx!.dmxAddress ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        onUpdateFixture({
                          ...fx!,
                          dmxAddress:
                            raw === ''
                              ? undefined
                              : Math.max(1, Math.min(512, Math.round(Number(raw) || 1))),
                        });
                      }}
                      className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                    />
                  </label>
                </div>
              )}

              {selectedLightSpec?.dmxModes && selectedLightSpec.dmxModes.length > 0 && (
                <label className="block">
                  <span className="text-[10px] text-slate-400">DMX Mode Footprint</span>
                  <select
                    data-testid="fixture-dmx-mode"
                    disabled={isSimulate}
                    value={fx!.dmxModeName ?? selectedLightSpec.dmxModes[0]?.name ?? ''}
                    onChange={(e) =>
                      onUpdateFixture({ ...fx!, dmxModeName: e.target.value })
                    }
                    className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50"
                  >
                    {selectedLightSpec.dmxModes.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} ({m.channelCount} ch)
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {!isFog && fx!.kind !== 'speaker' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Beam (°)</span>
                    <input
                      type="number"
                      min={1}
                      max={165}
                      disabled={isSimulate}
                      value={fx!.beamAngleDeg ?? 25}
                      onChange={(e) =>
                        onUpdateFixture({ ...fx!, beamAngleDeg: Number(e.target.value) })
                      }
                      className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Field (°)</span>
                    <input
                      type="number"
                      min={1}
                      max={170}
                      disabled={isSimulate}
                      value={fx!.fieldAngleDeg ?? Math.round((fx!.beamAngleDeg ?? 25) * 1.45)}
                      onChange={(e) =>
                        onUpdateFixture({ ...fx!, fieldAngleDeg: Number(e.target.value) })
                      }
                      className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 font-mono text-xs text-white disabled:opacity-50"
                    />
                  </label>
                </div>
              )}

              {!isAudio && (
                <div
                  data-testid="fixture-dmx-status"
                  className={`rounded border px-2 py-1 text-[10px] ${
                    fxDmxIssues.some((i) => i.severity === 'error')
                      ? 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                      : fxDmxIssues.length > 0
                        ? 'border-amber-500/50 bg-amber-950/30 text-amber-200'
                        : 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
                  }`}
                >
                  {fxDmxIssues.length === 0
                    ? `DMX U${fx!.dmxUniverse ?? '?'}.${fx!.dmxAddress ?? '?'} OK`
                    : fxDmxIssues.map((i) => i.message).join(' · ')}
                </div>
              )}

              {simResult && (
                <div
                  data-testid="fixture-sim-readout"
                  className="rounded border border-white/[0.08] bg-[#0C0D10] px-2 py-1 font-mono text-[10px] text-slate-300"
                >
                  Throw {simResult.distanceM} m · Beam Ø{' '}
                  {simResult.beamDiameterM !== null ? `${simResult.beamDiameterM} m` : 'Unknown'} ·
                  Center{' '}
                  {simResult.centerIlluminanceLux !== null
                    ? `${simResult.centerIlluminanceLux} lx`
                    : 'Unknown'}{' '}
                  ({simResult.modelKind})
                </div>
              )}
            </div>
          );
        })()}

        {fx!.kind !== 'fog' && fx!.kind !== 'hazer' && (
          <label className="flex cursor-pointer items-center justify-between pt-1 text-slate-200">
            <span>Cast GPU Spotlight Shadow</span>
            <input
              type="checkbox"
              disabled={isSimulate}
              checked={fx!.castsShadow}
              onChange={(e) => onUpdateFixture({ ...fx!, castsShadow: e.target.checked })}
              className="accent-[#2EE6A6]"
            />
          </label>
        )}
      </div>
    </aside>
  );
};
