import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CloudFog,
  Cpu,
  Layers,
  ShieldAlert,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  ATMOSPHERE_PRESETS,
  computeAtmosphereExtinction,
  extractVenueTargetPartitions,
  LIGHTING_SCENARIO_PRESETS,
  materializePartitionPlanToHeads,
  planVenueProjectorsAndFeasibility,
  PROJECTOR_CATALOG,
  resolveDefaultAtmosphereSettings,
  splitTargetPartition,
  SURFACE_MATERIAL_PRESETS,
  type AtmospherePreset,
  type AtmosphereSettings,
  type EnvironmentPatch,
  type FeasibilityGrade,
  type LightingScenarioPreset,
  type ProjectionTargetPartition,
  type ProjectorHead,
  type ScreenGroup,
  type SurfaceMaterialOverride,
  type SurfaceMaterialPresetId,
  type VeldLuxProject,
  type ViewportVisualMode,
} from '@veldlux/core';

interface FeasibilityPlannerModalProps {
  open: boolean;
  project: VeldLuxProject;
  onClose: () => void;
  onSavePartitions: (partitions: ProjectionTargetPartition[]) => void;
  onSetLayerMaterial: (layerId: string, material: SurfaceMaterialOverride | undefined) => void;
  onApplyEnvironment: (patch: EnvironmentPatch, switchToSim?: boolean) => void;
  onApplyProjectors: (
    heads: ProjectorHead[],
    groups: ScreenGroup[],
    summaryText: string,
  ) => void;
  onSetVisualMode?: (mode: ViewportVisualMode) => void;
  selectedLayerId?: string | null;
  onPreviewHeadsChange?: (heads: ProjectorHead[]) => void;
  onPreviewPartitionsChange?: (partitions: ProjectionTargetPartition[]) => void;
  onHoverPartition?: (partitionId: string | null) => void;
}

const GRADE_STYLE: Record<FeasibilityGrade, { label: string; cls: string }> = {
  'immersive-excellent': {
    label: 'Sangat Layak (>=50:1)',
    cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  'analytical-good': {
    label: 'Layak / Jelas (15–49:1)',
    cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40',
  },
  'basic-marginal': {
    label: 'Marginal (7–14:1)',
    cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  'unreadable-fail': {
    label: 'Tidak Terbaca (<7:1)',
    cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  },
};

export const FeasibilityPlannerModal: React.FC<FeasibilityPlannerModalProps> = ({
  open,
  project,
  onClose,
  onSavePartitions,
  onSetLayerMaterial,
  onApplyEnvironment,
  onApplyProjectors,
  onSetVisualMode,
  selectedLayerId,
  onPreviewHeadsChange,
  onPreviewPartitionsChange,
  onHoverPartition,
}) => {
  const isSimulate = project.workspaceMode === 'simulate';
  const [scopeSelectedOnly, setScopeSelectedOnly] = useState(Boolean(selectedLayerId));
  const [includePillars, setIncludePillars] = useState(Boolean(selectedLayerId));
  const [includeCeiling, setIncludeCeiling] = useState(false);
  const [targetOverlapPct, setTargetOverlapPct] = useState(18);
  const [specId, setSpecId] = useState('viewsonic-lsd400hd-st');
  const [stackCount, setStackCount] = useState(1);
  const [brightnessPct, setBrightnessPct] = useState(100);

  const selectedLayerName = useMemo(
    () => (selectedLayerId ? project.venue.layers.find((l) => l.id === selectedLayerId)?.name : undefined),
    [project.venue.layers, selectedLayerId],
  );

  const [partitions, setPartitions] = useState<ProjectionTargetPartition[]>(() =>
    project.targetPartitions && project.targetPartitions.length > 0
      ? project.targetPartitions
      : extractVenueTargetPartitions(project.venue, { targetOverlapPct: 18 }),
  );

  const [ambientLux, setAmbientLux] = useState<number>(project.ambientLux ?? 2);
  const [atmosphere, setAtmosphere] = useState<AtmosphereSettings>(() =>
    resolveDefaultAtmosphereSettings(project.ambientLux, project.fogDensity ?? 0, project.atmosphere),
  );

  // Sync when venue / selected object changes or drawer opens (non-destructive preview only)
  useEffect(() => {
    if (!open) {
      onPreviewHeadsChange?.([]);
      onPreviewPartitionsChange?.([]);
      onHoverPartition?.(null);
      return;
    }
    const useScoped = Boolean(selectedLayerId);
    setScopeSelectedOnly(useScoped);
    if (useScoped && selectedLayerId) {
      setIncludePillars(true);
      const scoped = extractVenueTargetPartitions(project.venue, {
        includePillars: true,
        includeCeiling,
        targetOverlapPct,
        layerIds: [selectedLayerId],
      });
      setPartitions(scoped);
    } else {
      setPartitions(
        project.targetPartitions && project.targetPartitions.length > 0
          ? project.targetPartitions
          : extractVenueTargetPartitions(project.venue, {
              includePillars,
              includeCeiling,
              targetOverlapPct,
            }),
      );
    }
    setAmbientLux(project.ambientLux ?? 2);
    setAtmosphere(
      resolveDefaultAtmosphereSettings(project.ambientLux, project.fogDensity ?? 0, project.atmosphere),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project.venue.id, selectedLayerId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const ext = useMemo(
    () => computeAtmosphereExtinction(atmosphere.fogDensity, atmosphere.relativeHumidityPct),
    [atmosphere.fogDensity, atmosphere.relativeHumidityPct],
  );

  const plan = useMemo(
    () =>
      planVenueProjectorsAndFeasibility(project, {
        specId,
        partitions,
        atmosphere,
        ambientLux,
        stackCount,
        brightnessFactorPct: brightnessPct,
        targetOverlapPct,
      }),
    [project, specId, partitions, atmosphere, ambientLux, stackCount, brightnessPct, targetOverlapPct],
  );

  // Emit live 3D ghost projector placements & active preview partitions directly into Viewport3D
  useEffect(() => {
    if (!open) {
      onPreviewHeadsChange?.([]);
      onPreviewPartitionsChange?.([]);
      return;
    }
    onPreviewPartitionsChange?.(partitions);
    const mat = materializePartitionPlanToHeads(project.venue, plan, {
      createGroupsPerPartition: false,
    });
    onPreviewHeadsChange?.(mat.heads);
  }, [open, plan, partitions, project.venue, onPreviewHeadsChange, onPreviewPartitionsChange]);

  useEffect(() => {
    return () => {
      onPreviewHeadsChange?.([]);
      onPreviewPartitionsChange?.([]);
      onHoverPartition?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!open) return null;

  const handleRedetect = (
    nextPillars = includePillars,
    nextCeiling = includeCeiling,
    scopedOnly = scopeSelectedOnly,
  ) => {
    const fresh = extractVenueTargetPartitions(project.venue, {
      includePillars: scopedOnly ? true : nextPillars,
      includeCeiling: nextCeiling,
      targetOverlapPct,
      ...(scopedOnly && selectedLayerId ? { layerIds: [selectedLayerId] } : {}),
    });
    setPartitions(fresh);
    if (!isSimulate) onSavePartitions(fresh);
  };

  const updatePartition = (id: string, patch: Partial<ProjectionTargetPartition>) => {
    setPartitions((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, ...patch } : p));
      if (!isSimulate) onSavePartitions(next);
      return next;
    });
  };

  const handleSplitPartition = (id: string, value: string) => {
    const [cStr, rStr] = value.split('x');
    const cols = Number(cStr) || 1;
    const rows = Number(rStr) || 1;
    if (cols === 1 && rows === 1) return;
    setPartitions((prev) => {
      const next = prev.flatMap((p) => (p.id === id ? splitTargetPartition(p, cols, rows) : [p]));
      if (!isSimulate) onSavePartitions(next);
      return next;
    });
  };

  const handlePartitionMaterial = (part: ProjectionTargetPartition, presetId: SurfaceMaterialPresetId) => {
    const preset = presetId !== 'custom' ? SURFACE_MATERIAL_PRESETS[presetId] : undefined;
    const reflectance = preset?.reflectance ?? part.reflectance;
    const screenGain = preset?.screenGain ?? part.screenGain;
    updatePartition(part.id, { materialPresetId: presetId, reflectance, screenGain });
    if (!isSimulate) {
      onSetLayerMaterial(part.layerId, {
        presetId,
        label: preset?.label ?? 'Custom Material',
        reflectance,
        screenGain,
        provenance: 'estimated:preset',
      });
    }
  };

  const handleAtmospherePreset = (presetId: AtmospherePreset) => {
    if (presetId === 'custom') {
      setAtmosphere((prev) => ({ ...prev, preset: 'custom' }));
      return;
    }
    const meta = ATMOSPHERE_PRESETS[presetId];
    setAtmosphere((prev) => ({
      ...prev,
      preset: presetId,
      relativeHumidityPct: meta.relativeHumidityPct,
      fogDensity: meta.fogDensity,
      temperatureC: meta.temperatureC,
    }));
  };

  const handleLightingScenario = (scenario: LightingScenarioPreset) => {
    if (scenario === 'custom') {
      setAtmosphere((prev) => ({ ...prev, ambientScenario: 'custom' }));
      return;
    }
    const meta = LIGHTING_SCENARIO_PRESETS[scenario];
    setAmbientLux(meta.ambientLux);
    setAtmosphere((prev) => ({
      ...prev,
      ambientScenario: scenario,
      ambientLuxProvenance: 'estimated:preset',
    }));
  };

  const handleApplyEnvironment = (switchToSim = false) => {
    onApplyEnvironment(
      {
        ambientLux,
        fogDensity: atmosphere.fogDensity,
        atmosphere,
      },
      switchToSim,
    );
    if (switchToSim) onSetVisualMode?.('simulation');
  };

  const handleApplyTo3D = (createGroupsPerPartition: boolean) => {
    if (isSimulate) return;
    onSavePartitions(partitions);
    onApplyEnvironment({
      ambientLux,
      fogDensity: atmosphere.fogDensity,
      atmosphere,
    });
    const mat = materializePartitionPlanToHeads(project.venue, plan, {
      createGroupsPerPartition,
    });
    onApplyProjectors(mat.heads, mat.groups, plan.overallSummary);
    onClose();
  };

  const gBadge = GRADE_STYLE[plan.overallGrade];

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Partisi Target 3D & Kalkulator Kelayakan Proyektor"
      data-testid="feasibility-planner-modal"
      className="fixed bottom-1.5 right-1.5 top-12 z-40 flex w-[540px] max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15171C]/96 text-[#F5F6FA] shadow-2xl backdrop-blur-md"
    >
      <div className="flex h-full w-full flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0f1624] px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 shrink-0 text-cyan-400" />
              <span className="truncate">Simulasi Penempatan & Atmosfer 3D</span>
            </h2>
            <p className="truncate text-[11px] text-slate-400">
              {selectedLayerName ? (
                <>
                  Fokus Objek: <strong className="text-cyan-300">{selectedLayerName}</strong> · Ghost preview aktif di 3D
                </>
              ) : (
                <>
                  Venue: <strong className="text-slate-200">{project.venue.name}</strong> ·{' '}
                  <span className="font-mono text-cyan-300">estimated:simulation</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1F222A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* 1. Partisi Target Tembak 3D */}
          <section className="rounded-lg border border-white/[0.08] bg-[#0e1420] p-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Layers className="h-4 w-4 text-cyan-400" />
                <span>1. Partisi Permukaan Target 3D ({partitions.filter((p) => p.enabled).length} aktif)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {selectedLayerId && (
                  <div className="flex overflow-hidden rounded border border-white/[0.1]">
                    <button
                      type="button"
                      data-testid="planner-scope-selected"
                      onClick={() => {
                        setScopeSelectedOnly(true);
                        handleRedetect(true, includeCeiling, true);
                      }}
                      className={`px-2 py-0.5 font-medium ${
                        scopeSelectedOnly ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Objek Dipilih
                    </button>
                    <button
                      type="button"
                      data-testid="planner-scope-all"
                      onClick={() => {
                        setScopeSelectedOnly(false);
                        handleRedetect(includePillars, includeCeiling, false);
                      }}
                      className={`px-2 py-0.5 font-medium ${
                        !scopeSelectedOnly ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Seluruh Venue
                    </button>
                  </div>
                )}
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={includePillars}
                    onChange={(e) => {
                      setIncludePillars(e.target.checked);
                      handleRedetect(e.target.checked, includeCeiling);
                    }}
                    className="accent-[#2EE6A6]"
                  />
                  Sertakan Pilar/Kolom
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeCeiling}
                    onChange={(e) => {
                      setIncludeCeiling(e.target.checked);
                      handleRedetect(includePillars, e.target.checked);
                    }}
                    className="accent-[#2EE6A6]"
                  />
                  Sertakan Plafon
                </label>
                <label className="flex items-center gap-1 text-slate-300">
                  Overlap:
                  <input
                    type="number"
                    min={0}
                    max={45}
                    value={targetOverlapPct}
                    onChange={(e) => setTargetOverlapPct(Math.max(0, Math.min(45, Number(e.target.value) || 0)))}
                    className="w-12 rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-right font-mono text-white"
                  />
                  %
                </label>
                <button
                  type="button"
                  data-testid="redetect-partitions-btn"
                  onClick={() => handleRedetect(includePillars, includeCeiling)}
                  className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-medium text-cyan-200 hover:bg-cyan-500/25"
                >
                  Deteksi Partisi 3D
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded border border-white/[0.08]/90 bg-[#0C0D10]">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-[#121927] text-slate-400">
                  <tr>
                    <th className="px-2.5 py-1.5">Aktif</th>
                    <th className="px-2.5 py-1.5">Partisi / Zona Target</th>
                    <th className="px-2.5 py-1.5">Dimensi (m)</th>
                    <th className="px-2.5 py-1.5">Luas</th>
                    <th className="px-2.5 py-1.5">Throw Maks</th>
                    <th className="px-2.5 py-1.5">Pecah Zona</th>
                    <th className="px-2.5 py-1.5">Material Permukaan (Refl / Gain)</th>
                  </tr>
                </thead>
                <tbody>
                  {partitions.map((part) => (
                    <tr
                      key={part.id}
                      onMouseEnter={() => onHoverPartition?.(part.id)}
                      onMouseLeave={() => onHoverPartition?.(null)}
                      className="border-t border-white/[0.07] hover:bg-cyan-500/10"
                    >
                      <td className="px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          checked={part.enabled}
                          onChange={(e) => updatePartition(part.id, { enabled: e.target.checked })}
                          className="accent-[#2EE6A6]"
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-medium text-white">{part.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">{part.orientation}</div>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-200">
                        {part.widthM.toFixed(2)} × {part.heightM.toFixed(2)}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-cyan-300">{part.areaM2.toFixed(1)} m²</td>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="number"
                          step="0.2"
                          min={1.0}
                          max={60}
                          value={part.availableThrowM}
                          onChange={(e) =>
                            updatePartition(part.id, {
                              availableThrowM: Math.max(1, Number(e.target.value) || 2),
                            })
                          }
                          className="w-16 rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 font-mono text-white"
                        />{' '}
                        m
                      </td>
                      <td className="px-2.5 py-1.5">
                        <select
                          value="1x1"
                          onChange={(e) => handleSplitPartition(part.id, e.target.value)}
                          aria-label={`Pecah partisi ${part.name}`}
                          className="rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-[11px] text-slate-200"
                        >
                          <option value="1x1">Utuh (1×1)</option>
                          <option value="2x1">Bagi 2×1</option>
                          <option value="3x1">Bagi 3×1</option>
                          <option value="2x2">Bagi 2×2</option>
                        </select>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={part.materialPresetId}
                            onChange={(e) =>
                              handlePartitionMaterial(part, e.target.value as SurfaceMaterialPresetId)
                            }
                            aria-label={`Material ${part.name}`}
                            className="rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-[11px] text-slate-200"
                          >
                            {Object.values(SURFACE_MATERIAL_PRESETS).map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                            <option value="custom">Custom</option>
                          </select>
                          <span className="font-mono text-[10px] text-slate-400">
                            R {Math.round(part.reflectance * 100)}% · G {part.screenGain.toFixed(2)}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 2. Lingkungan Cahaya, Kelembaban & Kabut */}
          <section className="rounded-lg border border-white/[0.08] bg-[#0e1420] p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Sun className="h-4 w-4 text-amber-400" />
                <span>2. Lingkungan Cahaya, Kelembaban (% RH) & Kabut Realistis</span>
              </div>
              <button
                type="button"
                data-testid="apply-sim-env-btn"
                onClick={() => handleApplyEnvironment(true)}
                className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
              >
                <CloudFog className="h-3.5 w-3.5" />
                Terapkan Lingkungan + Mode Sim
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <label className="block text-[11px] text-slate-400">Skenario Cahaya Sekitar</label>
                <select
                  data-testid="lighting-scenario-select"
                  value={atmosphere.ambientScenario}
                  onChange={(e) => handleLightingScenario(e.target.value as LightingScenarioPreset)}
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-white"
                >
                  {Object.values(LIGHTING_SCENARIO_PRESETS).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                  <option value="custom">Custom Lux</option>
                </select>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="text-[11px] text-slate-400">Ambient Lux:</label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={ambientLux}
                    onChange={(e) => {
                      setAmbientLux(Math.max(0, Number(e.target.value) || 0));
                      setAtmosphere((prev) => ({
                        ...prev,
                        ambientScenario: 'custom',
                        ambientLuxProvenance: 'measured:user',
                      }));
                    }}
                    className="w-24 rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-0.5 text-right font-mono text-white"
                  />
                </div>
                <div className="text-[10px] text-slate-500">
                  Sumber: <span className="font-mono text-cyan-300">{atmosphere.ambientLuxProvenance}</span>
                </div>
              </div>

              <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <label className="block text-[11px] text-slate-400">Preset Atmosfer / Kelembaban</label>
                <select
                  data-testid="atmosphere-preset-select"
                  value={atmosphere.preset}
                  onChange={(e) => handleAtmospherePreset(e.target.value as AtmospherePreset)}
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-white"
                >
                  {Object.values(ATMOSPHERE_PRESETS).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                  <option value="custom">Custom RH / Fog</option>
                </select>
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Kelembaban (RH):</span>
                  <span className="font-mono text-cyan-300">{atmosphere.relativeHumidityPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={atmosphere.relativeHumidityPct}
                  onChange={(e) =>
                    setAtmosphere((prev) => ({
                      ...prev,
                      preset: 'custom',
                      relativeHumidityPct: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[#2EE6A6]"
                />
              </div>

              <div className="space-y-1.5 rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Kabut / Haze:</span>
                  <span className="font-mono text-amber-300">{Math.round(atmosphere.fogDensity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(atmosphere.fogDensity * 100)}
                  onChange={(e) =>
                    setAtmosphere((prev) => ({
                      ...prev,
                      preset: 'custom',
                      fogDensity: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full accent-amber-400"
                />
                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-300">
                  <span>Jarak Pandang Audiens:</span>
                  <input
                    type="number"
                    min={1}
                    max={80}
                    step={0.5}
                    value={atmosphere.viewingDistanceM ?? 4.5}
                    onChange={(e) =>
                      setAtmosphere((prev) => ({
                        ...prev,
                        viewingDistanceM: Math.max(1, Number(e.target.value) || 4.5),
                      }))
                    }
                    className="w-16 rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-right font-mono text-white"
                  />
                </div>
                <div className="text-[10px] text-slate-400">
                  Transmisi 5m:{' '}
                  <strong className="font-mono text-emerald-300">
                    {(ext.transmissionAtDistance(5) * 100).toFixed(1)}%
                  </strong>{' '}
                  (β={ext.extinctionBeta.toFixed(4)} m⁻¹)
                </div>
              </div>
            </div>
          </section>

          {/* 3. Hitung Proyektor, Kelayakan & Komparasi Model */}
          <section className="rounded-lg border border-white/[0.08] bg-[#0e1420] p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Cpu className="h-4 w-4 text-emerald-400" />
                <span>3. Kebutuhan Proyektor, Kelayakan Kontras & Komparasi Model</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <select
                  data-testid="planner-model-select"
                  value={specId}
                  onChange={(e) => setSpecId(e.target.value)}
                  className="rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-white"
                >
                  {Object.values(PROJECTOR_CATALOG).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.brand} {s.model} · {s.lumens} lm ({s.throwRatioMin}–{s.throwRatioMax}:1)
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 text-slate-300">
                  Stack:
                  <select
                    value={stackCount}
                    onChange={(e) => setStackCount(Number(e.target.value) || 1)}
                    className="rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-1 font-mono text-white"
                  >
                    <option value={1}>1× (Single)</option>
                    <option value={2}>2× (Dual Stack)</option>
                    <option value={3}>3× (Triple)</option>
                    <option value={4}>4× (Quad)</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 text-slate-300">
                  Output:
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={brightnessPct}
                    onChange={(e) => setBrightnessPct(Math.max(10, Math.min(100, Number(e.target.value) || 100)))}
                    className="w-14 rounded border border-white/[0.1] bg-[#0C0D10] px-1.5 py-0.5 text-right font-mono text-white"
                  />
                  %
                </label>
              </div>
            </div>

            {/* KPI Strip */}
            <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <div className="text-[10px] text-slate-400">Total Proyektor Dibutuhkan</div>
                <div data-testid="planner-total-projectors" className="mt-0.5 font-mono text-lg font-bold text-cyan-300">
                  {plan.totalProjectors} unit
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <div className="text-[10px] text-slate-400">Luas Target Total</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-white">{plan.totalAreaM2} m²</div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <div className="text-[10px] text-slate-400">Total Beban Listrik</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-amber-300">
                  {(plan.totalPowerWatts / 1000).toFixed(2)} kW
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <div className="text-[10px] text-slate-400">AVIXA Contrast Terendah</div>
                <div data-testid="planner-worst-cr" className="mt-0.5 font-mono text-lg font-bold text-white">
                  {plan.worstContrastRatio}:1
                </div>
              </div>
              <div className={`rounded border p-2.5 ${gBadge.cls}`}>
                <div className="text-[10px] opacity-80">Verdict Realistis</div>
                <div data-testid="planner-overall-verdict" className="mt-1 flex items-center gap-1 text-xs font-bold">
                  {plan.overallGrade === 'immersive-excellent' || plan.overallGrade === 'analytical-good' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{gBadge.label}</span>
                </div>
              </div>
            </div>

            {/* Per-partition breakdown */}
            <div className="mb-3 overflow-x-auto rounded border border-white/[0.08] bg-[#0C0D10]">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-[#121927] text-slate-400">
                  <tr>
                    <th className="px-2.5 py-1.5">Partisi Target</th>
                    <th className="px-2.5 py-1.5">Jumlah Unit</th>
                    <th className="px-2.5 py-1.5">TR / Footprint</th>
                    <th className="px-2.5 py-1.5">Lux (Transmisi)</th>
                    <th className="px-2.5 py-1.5">Luminance</th>
                    <th className="px-2.5 py-1.5">CR (AVIXA)</th>
                    <th className="px-2.5 py-1.5">mm/px</th>
                    <th className="px-2.5 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.partitions.map((row) => {
                    const badge = GRADE_STYLE[row.grade];
                    return (
                      <tr key={row.partition.id} className="border-t border-white/[0.07] align-top">
                        <td className="px-2.5 py-1.5">
                          <div className="font-medium text-white">{row.partition.name}</div>
                          {row.recommendations.length > 0 && (
                            <div className="mt-0.5 text-[10px] text-amber-300/90">
                              {row.recommendations[0]}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-cyan-300">
                          <strong>{row.projectorCount}</strong> ({row.cols}×{row.rows}
                          {row.stackCount > 1 ? `×${row.stackCount}` : ''})
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-300">
                          {row.chosenThrowRatio}:1 · {row.effectiveThrowM}m ({row.footprintW}×{row.footprintH}m)
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-200">
                          {row.projectedLux} lx ({row.transmissionPct}%)
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-200">{row.projectedNit} nit</td>
                        <td className="px-2.5 py-1.5 font-mono text-white">{row.contrastRatio}:1</td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-300">{row.pixelPitchMm}</td>
                        <td className="px-2.5 py-1.5">
                          <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Model comparison */}
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-slate-300">
                Komparasi Alternatif Model & Lensa Proyektor
              </div>
              <div className="overflow-x-auto rounded border border-white/[0.08] bg-[#0C0D10]">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="bg-[#121927] text-slate-400">
                    <tr>
                      <th className="px-2.5 py-1">Model</th>
                      <th className="px-2.5 py-1">Lensa / Throw</th>
                      <th className="px-2.5 py-1">Lumen</th>
                      <th className="px-2.5 py-1">Total Unit</th>
                      <th className="px-2.5 py-1">Daya</th>
                      <th className="px-2.5 py-1">Worst CR</th>
                      <th className="px-2.5 py-1">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.modelComparisons.map((cmp) => (
                      <tr
                        key={cmp.specId}
                        className={`border-t border-white/[0.07] ${
                          cmp.specId === specId ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <td className="px-2.5 py-1 font-medium text-white">
                          {cmp.brand} {cmp.model}
                        </td>
                        <td className="px-2.5 py-1 text-slate-300">
                          {cmp.lens} ({cmp.throwRange})
                        </td>
                        <td className="px-2.5 py-1 font-mono text-slate-200">{cmp.lumens} lm</td>
                        <td className="px-2.5 py-1 font-mono text-cyan-300">{cmp.totalProjectors}</td>
                        <td className="px-2.5 py-1 font-mono text-amber-300">
                          {(cmp.totalPowerWatts / 1000).toFixed(2)} kW
                        </td>
                        <td className="px-2.5 py-1 font-mono text-white">{cmp.worstContrastRatio}:1</td>
                        <td className="px-2.5 py-1">
                          <button
                            type="button"
                            onClick={() => setSpecId(cmp.specId)}
                            className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:border-[#2EE6A6]/50"
                          >
                            {cmp.specId === specId ? 'Dipilih' : 'Pilih'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0f1624] px-5 py-3 text-xs">
          <div className="text-[11px] text-slate-400">
            {isSimulate
              ? 'Mode Simulate aktif: edit penempatan proyektor terkunci (kembali ke Design untuk menerapkan).'
              : 'Menempatkan proyektor langsung ke scene 3D 1:1 m dengan sinkronisasi LiveSync MCP.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-white/[0.1] bg-[#1F222A] px-3 py-1.5 text-slate-300 hover:bg-white/[0.1]"
            >
              Tutup
            </button>
            <button
              type="button"
              data-testid="planner-apply-independent-btn"
              disabled={isSimulate || plan.totalProjectors === 0}
              onClick={() => handleApplyTo3D(false)}
              className="rounded-md bg-[#FF7849] px-3 py-1.5 font-semibold text-[#0C0D10] hover:bg-[#ff8a61] disabled:opacity-40"
            >
              Terapkan {plan.totalProjectors} Proyektor ke 3D (Independen)
            </button>
            <button
              type="button"
              data-testid="planner-apply-grouped-btn"
              disabled={isSimulate || plan.totalProjectors === 0}
              onClick={() => handleApplyTo3D(true)}
              className="rounded-md border border-emerald-500/50 bg-emerald-600/20 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-600/35 disabled:opacity-40"
            >
              Terapkan + Grup Blend per Partisi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
