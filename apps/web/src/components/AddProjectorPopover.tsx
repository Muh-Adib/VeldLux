import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Plus, Search, ShieldAlert, X } from 'lucide-react';
import {
  DEFAULT_PROJECTOR_SPEC_ID,
  extractVenueTargetPartitions,
  resolveProjectorSpec,
  searchCatalog,
  summarizePriceQuotes,
  type CatalogSortMode,
  type ProjectionTargetPartition,
  type ProjectorHead,
  type Venue,
} from '@veldlux/core';
import { snapToGrid } from '../lib/localSettings';

export type TargetSurfacePreset =
  | 'north-wall'
  | 'south-wall'
  | 'east-wall'
  | 'west-wall'
  | 'floor'
  | 'custom';

interface AddProjectorPopoverProps {
  open: boolean;
  onClose: () => void;
  venue: Venue;
  targetPartitions?: ProjectionTargetPartition[];
  recentSpecs: string[];
  gridSnapM: number;
  disabled?: boolean;
  /** Pre-selects this catalog model (from "+ Perangkat" → Display). */
  initialSpecId?: string;
  onAddProjectors: (
    heads: Array<Partial<ProjectorHead> & { id?: string; name?: string }>,
    usedSpecId: string,
  ) => void;
}

interface ComputedPlacement {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  pitchDeg: number;
  tangentX: number;
  tangentZ: number;
  targetLabel: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function computePartitionPlacement(
  venue: Venue,
  part: ProjectionTargetPartition,
  mountMode: 'wall' | 'nadir',
  throwRatio: number,
  snapStep: number,
): ComputedPlacement {
  const b = venue.bounds;
  const maybeSnap = (v: number) =>
    snapStep > 0 ? Number(snapToGrid(v, snapStep).toFixed(3)) : Number(v.toFixed(2));
  const cx = (part.bounds.min.x + part.bounds.max.x) / 2;
  const cy = (part.bounds.min.y + part.bounds.max.y) / 2;
  const cz = (part.bounds.min.z + part.bounds.max.z) / 2;
  const isFloorPart = part.orientation === 'floor' || Math.abs(part.normal.y) > 0.7;

  if (mountMode === 'nadir' || isFloorPart) {
    const floorY = part.bounds.max.y;
    const ceilingAvail = Math.max(1.8, (part.availableThrowM || b.max.y - floorY) - 0.25);
    const idealThrow = Math.max(2.0, Math.min(ceilingAvail, Math.max(part.widthM, part.heightM) * throwRatio * 0.75));
    const rigY = clamp(floorY + idealThrow, floorY + 1.5, b.max.y - 0.25);
    return {
      x: maybeSnap(cx),
      y: maybeSnap(rigY),
      z: maybeSnap(cz),
      yawDeg: 0,
      pitchDeg: -90,
      tangentX: 1,
      tangentZ: 0,
      targetLabel: part.name,
    };
  }

  // Wall partition: place projector along the partition's true 3D interior normal
  const horizLen = Math.hypot(part.normal.x, part.normal.z);
  const nx = horizLen > 1e-4 ? part.normal.x / horizLen : 0;
  const nz = horizLen > 1e-4 ? part.normal.z / horizLen : 1;
  // In VeldLux YXZ basis, forward = (-sin(yaw), 0, -cos(yaw)) = (-nx, 0, -nz) => yaw = atan2(nx, nz)
  const yawDeg = Math.round(((Math.atan2(nx, nz) * 180) / Math.PI) * 10) / 10;
  const maxSafeThrow = Math.max(1.4, (part.availableThrowM || 4.0) - 0.25);
  const desiredThrow = clamp(part.widthM * throwRatio * 0.85, 1.5, Math.min(5.5, maxSafeThrow));
  const rawX = clamp(cx + nx * desiredThrow, b.min.x + 0.25, b.max.x - 0.25);
  const rawZ = clamp(cz + nz * desiredThrow, b.min.z + 0.25, b.max.z - 0.25);
  const height = Math.max(2.4, b.max.y - b.min.y);
  const defaultRigY =
    venue.trusses.length > 0
      ? venue.trusses.reduce((s, t) => s + t.yRig, 0) / venue.trusses.length
      : Math.min(b.max.y - 0.35, Math.max(cy + 0.6, b.min.y + Math.min(height * 0.78, 3.6)));
  const rigY = clamp(defaultRigY, b.min.y + 1.4, b.max.y - 0.25);

  return {
    x: maybeSnap(rawX),
    y: maybeSnap(rigY),
    z: maybeSnap(rawZ),
    yawDeg,
    pitchDeg: 0,
    // Projector right vector in XZ plane: perpendicular to normal
    tangentX: nz,
    tangentZ: -nx,
    targetLabel: part.name,
  };
}

function computeFallbackPlacement(
  venue: Venue,
  targetSurface: TargetSurfacePreset,
  mountMode: 'wall' | 'nadir',
  snapStep: number,
): ComputedPlacement {
  const b = venue.bounds;
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const height = Math.max(2.6, b.max.y - b.min.y);
  const rigY = Math.min(b.max.y - 0.35, b.min.y + Math.min(height * 0.72, 3.6));
  const maybeSnap = (v: number) =>
    snapStep > 0 ? Number(snapToGrid(v, snapStep).toFixed(3)) : Number(v.toFixed(2));

  if (mountMode === 'nadir' || targetSurface === 'floor') {
    return {
      x: maybeSnap(cx),
      y: maybeSnap(Math.min(b.max.y - 0.25, b.min.y + Math.min(height - 0.2, 4.2))),
      z: maybeSnap(cz),
      yawDeg: 0,
      pitchDeg: -90,
      tangentX: 1,
      tangentZ: 0,
      targetLabel: 'Interior Floor',
    };
  }

  const spanX = Math.max(3, b.max.x - b.min.x);
  const spanZ = Math.max(3, b.max.z - b.min.z);
  const standOffZ = Math.min(4.8, spanZ * 0.35);
  const standOffX = Math.min(4.8, spanX * 0.35);

  switch (targetSurface) {
    case 'north-wall':
      return {
        x: maybeSnap(cx),
        y: maybeSnap(rigY),
        z: maybeSnap(b.min.z + standOffZ),
        yawDeg: 0,
        pitchDeg: 0,
        tangentX: 1,
        tangentZ: 0,
        targetLabel: 'North Wall',
      };
    case 'south-wall':
      return {
        x: maybeSnap(cx),
        y: maybeSnap(rigY),
        z: maybeSnap(b.max.z - standOffZ),
        yawDeg: 180,
        pitchDeg: 0,
        tangentX: -1,
        tangentZ: 0,
        targetLabel: 'South Wall',
      };
    case 'west-wall':
      return {
        x: maybeSnap(b.min.x + standOffX),
        y: maybeSnap(rigY),
        z: maybeSnap(cz),
        yawDeg: 90,
        pitchDeg: 0,
        tangentX: 0,
        tangentZ: -1,
        targetLabel: 'West Wall',
      };
    case 'east-wall':
      return {
        x: maybeSnap(b.max.x - standOffX),
        y: maybeSnap(rigY),
        z: maybeSnap(cz),
        yawDeg: -90,
        pitchDeg: 0,
        tangentX: 0,
        tangentZ: 1,
        targetLabel: 'East Wall',
      };
    default:
      return {
        x: maybeSnap(cx),
        y: maybeSnap(rigY),
        z: maybeSnap(cz),
        yawDeg: 0,
        pitchDeg: 0,
        tangentX: 1,
        tangentZ: 0,
        targetLabel: 'Venue Center',
      };
  }
}

export const AddProjectorPopover: React.FC<AddProjectorPopoverProps> = ({
  open,
  onClose,
  venue,
  targetPartitions,
  recentSpecs,
  gridSnapM,
  disabled = false,
  initialSpecId,
  onAddProjectors,
}) => {
  const customBaselineResolved = resolveProjectorSpec('custom-free-lens');
  const customBaselineSpec = customBaselineResolved.spec;
  const [search, setSearch] = useState('');
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [lanOnly, setLanOnly] = useState(false);
  const [pjlinkOnly, setPjlinkOnly] = useState(false);
  const [opticalShiftOnly, setOpticalShiftOnly] = useState(false);
  const [selectedTech, setSelectedTech] = useState<string>('');
  const [minLumensFilter, setMinLumensFilter] = useState<number>(0);
  const [maxThrowFilter, setMaxThrowFilter] = useState<number>(0);
  const [selectedResolution, setSelectedResolution] = useState<string>('');
  const [maxPriceIdrM, setMaxPriceIdrM] = useState<number>(0);
  const [includeUnpriced, setIncludeUnpriced] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<CatalogSortMode>('brand');
  const [specId, setSpecId] = useState(
    recentSpecs[0] && resolveProjectorSpec(recentSpecs[0]).resolved
      ? recentSpecs[0]
      : DEFAULT_PROJECTOR_SPEC_ID,
  );
  const [useCustomSpec, setUseCustomSpec] = useState(false);
  useEffect(() => {
    if (open && initialSpecId && resolveProjectorSpec(initialSpecId).resolved) {
      setSearch('');
      setSelectedBrands([]);
      setUseCustomSpec(false);
      setSpecId(initialSpecId);
    }
  }, [open, initialSpecId]);
  const [customThrowInput, setCustomThrowInput] = useState('0.80');
  const [customLumensInput, setCustomLumensInput] = useState(String(customBaselineSpec?.lumens ?? 7000));
  const [customResXInput, setCustomResXInput] = useState(String(customBaselineSpec?.resX ?? 1920));
  const [customResYInput, setCustomResYInput] = useState(String(customBaselineSpec?.resY ?? 1200));
  const [mountMode, setMountMode] = useState<'wall' | 'nadir'>('wall');
  const [quantity, setQuantity] = useState(1);
  const [nameInput, setNameInput] = useState('');

  // Dynamic wall & floor partitions extracted from the active venue
  const detectedPartitions = useMemo(() => {
    const source =
      targetPartitions && targetPartitions.length > 0
        ? targetPartitions
        : extractVenueTargetPartitions(venue);
    return source.filter((p) => p.areaM2 >= 0.25);
  }, [targetPartitions, venue]);

  const defaultTargetKey = useMemo(() => {
    const firstWall = detectedPartitions.find(
      (p) => p.orientation !== 'floor' && Math.abs(p.normal.y) <= 0.7,
    );
    if (firstWall) return `part:${firstWall.id}`;
    if (detectedPartitions[0]) return `part:${detectedPartitions[0].id}`;
    return 'preset:north-wall';
  }, [detectedPartitions]);

  const [targetKey, setTargetKey] = useState<string>(defaultTargetKey);

  useEffect(() => {
    if (targetKey.startsWith('part:')) {
      const partId = targetKey.slice('part:'.length);
      if (!detectedPartitions.some((p) => p.id === partId)) {
        setTargetKey(defaultTargetKey);
      }
    } else if (detectedPartitions.length > 0 && targetKey === 'preset:north-wall') {
      setTargetKey(defaultTargetKey);
    }
  }, [detectedPartitions, defaultTargetKey, targetKey]);

  const selectedPartition = useMemo(() => {
    if (!targetKey.startsWith('part:')) return null;
    const partId = targetKey.slice('part:'.length);
    return detectedPartitions.find((p) => p.id === partId) ?? null;
  }, [targetKey, detectedPartitions]);

  const searchResult = useMemo(
    () =>
      searchCatalog(
        search,
        {
          categories: ['projector'],
          brands: selectedBrands.length > 0 ? selectedBrands : undefined,
          technologies: selectedTech ? [selectedTech] : undefined,
          lumens: minLumensFilter > 0 ? [minLumensFilter, undefined] : undefined,
          throwRatio: maxThrowFilter > 0 ? [undefined, maxThrowFilter] : undefined,
          resolutions: selectedResolution ? [selectedResolution] : undefined,
          priceIdr: maxPriceIdrM > 0 ? [undefined, maxPriceIdrM * 1_000_000] : undefined,
          includeUnpriced: maxPriceIdrM > 0 ? includeUnpriced : true,
          verifiedOnly: verifiedOnly || undefined,
          hasLan: lanOnly || undefined,
          pjlink: pjlinkOnly || undefined,
          hasOpticalShift: opticalShiftOnly || undefined,
        },
        sortBy,
        { recentIds: recentSpecs, excludeIds: ['custom-free-lens'] },
      ),
    [
      search,
      selectedBrands,
      selectedTech,
      minLumensFilter,
      maxThrowFilter,
      selectedResolution,
      maxPriceIdrM,
      includeUnpriced,
      verifiedOnly,
      lanOnly,
      pjlinkOnly,
      opticalShiftOnly,
      sortBy,
      recentSpecs,
    ],
  );

  const filteredSpecs = useMemo(
    () => searchResult.items.map((item) => item.projectorSpec!).filter(Boolean),
    [searchResult],
  );

  const safeSpecId = useMemo(() => {
    if (filteredSpecs.length === 0) return '';
    return filteredSpecs.some((s) => s.id === specId) ? specId : filteredSpecs[0]!.id;
  }, [filteredSpecs, specId]);

  // F7 Fix: keep specId state synchronized with filtered results
  useEffect(() => {
    if (safeSpecId && safeSpecId !== specId) {
      setSpecId(safeSpecId);
    }
  }, [safeSpecId, specId]);

  const safeTargetKey = useMemo(() => {
    if (detectedPartitions.length > 0) {
      if (targetKey.startsWith('part:')) {
        const pid = targetKey.slice('part:'.length);
        if (detectedPartitions.some((p) => p.id === pid)) return targetKey;
      } else if (targetKey === 'preset:floor' || targetKey === 'preset:custom') {
        return targetKey;
      }
      return defaultTargetKey;
    }
    return targetKey.startsWith('preset:') ? targetKey : 'preset:north-wall';
  }, [detectedPartitions, targetKey, defaultTargetKey]);

  const brandGroupedSpecs = useMemo(() => {
    const groups = new Map<string, typeof filteredSpecs>();
    for (const s of filteredSpecs) {
      const arr = groups.get(s.brand) ?? [];
      arr.push(s);
      groups.set(s.brand, arr);
    }
    return [...groups.entries()];
  }, [filteredSpecs]);

  const currentResolved = resolveProjectorSpec(specId);
  const selectedSpec =
    (currentResolved.resolved ? currentResolved.spec : undefined) ??
    filteredSpecs[0] ??
    resolveProjectorSpec(DEFAULT_PROJECTOR_SPEC_ID).spec;
  const selectedPriceSummary = summarizePriceQuotes(selectedSpec.prices);
  const resolvedThrow = useCustomSpec
    ? (() => {
        const n = Number(customThrowInput);
        return Number.isFinite(n) && n >= 0.15 ? n : selectedSpec.throwRatioMin;
      })()
    : selectedSpec.throwRatioMin;

  const defaultPos = useMemo(() => {
    if (selectedPartition) {
      return computePartitionPlacement(venue, selectedPartition, mountMode, resolvedThrow, gridSnapM);
    }
    const preset = (targetKey.startsWith('preset:')
      ? targetKey.slice('preset:'.length)
      : 'custom') as TargetSurfacePreset;
    return computeFallbackPlacement(venue, preset, mountMode, gridSnapM);
  }, [venue, selectedPartition, targetKey, mountMode, resolvedThrow, gridSnapM]);

  const [posX, setPosX] = useState(defaultPos.x);
  const [posY, setPosY] = useState(defaultPos.y);
  const [posZ, setPosZ] = useState(defaultPos.z);

  useEffect(() => {
    setPosX(defaultPos.x);
    setPosY(defaultPos.y);
    setPosZ(defaultPos.z);
  }, [defaultPos]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const resolvedLumens = useCustomSpec
    ? (() => {
        const n = Number(customLumensInput);
        return Number.isFinite(n) && n >= 100 ? n : customBaselineSpec.lumens;
      })()
    : selectedSpec.lumens;
  const resolvedResX = useCustomSpec
    ? (() => {
        const n = Number(customResXInput);
        return Number.isFinite(n) && n >= 640 ? Math.round(n) : customBaselineSpec.resX;
      })()
    : selectedSpec.resX;
  const resolvedResY = useCustomSpec
    ? (() => {
        const n = Number(customResYInput);
        return Number.isFinite(n) && n >= 480 ? Math.round(n) : customBaselineSpec.resY;
      })()
    : selectedSpec.resY;
  const unknownSpecFlag =
    useCustomSpec && (!customThrowInput.trim() || !customLumensInput.trim());
  const emptyCatalogSelection = !useCustomSpec && filteredSpecs.length === 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || emptyCatalogSelection) return;
    const count = Math.max(1, Math.min(8, Math.round(quantity)));
    const heads: Array<Partial<ProjectorHead> & { id?: string; name?: string }> = [];
    const baseTag = nameInput.trim() || selectedSpec.model.split(' ')[0] || 'PJ';
    const stamp = Date.now().toString(36).slice(-4);
    const snap = (v: number) =>
      gridSnapM > 0 ? Number(snapToGrid(v, gridSnapM).toFixed(3)) : v;

    for (let i = 0; i < count; i++) {
      const offset = count > 1 ? (i - (count - 1) / 2) * 1.8 : 0;
      const x = snap(posX + defaultPos.tangentX * offset);
      const z = snap(posZ + defaultPos.tangentZ * offset);
      const specMinV = selectedSpec.vShiftMinPct ?? -selectedSpec.vShiftMaxPct;
      const defaultVShift =
        mountMode === 'nadir' || selectedSpec.vShiftMaxPct === 0
          ? 0
          : specMinV < 0
            ? Math.max(specMinV, -Math.min(50, selectedSpec.vShiftMaxPct))
            : Math.min(35, selectedSpec.vShiftMaxPct);
      const defaultMountOrientation =
        mountMode === 'wall' && specMinV >= 0 && selectedSpec.vShiftMaxPct > 0
          ? ('ceiling-inverted' as const)
          : undefined;
      heads.push({
        id: `pj-${stamp}-${i + 1}`,
        name: count === 1 ? baseTag : `${baseTag} ${i + 1}`,
        specId: useCustomSpec ? 'custom-free-lens' : selectedSpec.id,
        groupId: '',
        mountMode,
        mountOrientation: defaultMountOrientation,
        pitchDeg: mountMode === 'nadir' ? -90 : defaultPos.pitchDeg,
        yawDeg: defaultPos.yawDeg,
        rollDeg: 0,
        position: { x, y: snap(posY), z },
        throwRatio: resolvedThrow,
        lumens: resolvedLumens,
        vShiftPct: defaultVShift,
        hShiftPct: 0,
        resX: resolvedResX,
        resY: resolvedResY,
        targetSurface: defaultPos.targetLabel,
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
        power: true,
        beamPreview: true,
      });
    }

    onAddProjectors(heads, selectedSpec.id);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Independent Projector"
      data-testid="add-projector-popover"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg space-y-3 rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-xs text-[#F5F6FA] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F6FA]">
              <Plus className="h-4 w-4 text-[#FF7849]" />
              Add Independent Projector
            </h2>
            <p className="mt-0.5 text-[11px] text-[#A6ABB8]">
              Adds standalone calibrated projector(s) — zero mandatory Screen Group required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Projector"
            className="rounded-lg p-1 text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Recent Quick Add */}
        {recentSpecs.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A6ABB8]">
              Recent Quick Add
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recentSpecs.map((id) => {
                const resolvedRecent = resolveProjectorSpec(id);
                if (!resolvedRecent.resolved) return null;
                const s = resolvedRecent.spec;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSpecId(id);
                      setUseCustomSpec(false);
                    }}
                    className={`rounded-md border px-2 py-1 text-[11px] transition ${
                      !useCustomSpec && specId === id
                        ? 'border-[#FF7849] bg-[#FF7849]/15 text-[#F5F6FA]'
                        : 'border-white/[0.1] bg-[#0C0D10] text-[#A6ABB8] hover:border-white/30'
                    }`}
                  >
                    {s.brand} {s.model}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Searchable Brand-Mode Catalog + Compatible Spec Readout */}
        <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0C0D10] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A6ABB8]">
              Brand Mode &amp; Equipment Catalog ({filteredSpecs.length})
            </span>
            <label className="flex cursor-pointer items-center gap-1 text-[11px] text-[#F5F6FA]">
              <input
                type="checkbox"
                data-testid="add-projector-custom-toggle"
                checked={useCustomSpec}
                onChange={(e) => setUseCustomSpec(e.target.checked)}
                className="accent-[#2EE6A6]"
              />
              Custom / Unknown Specs
            </label>
          </div>

          {!useCustomSpec ? (
            <>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A6ABB8]" />
                  <input
                    type="text"
                    role="combobox"
                    aria-expanded={filteredSpecs.length > 0}
                    aria-controls="add-projector-model-listbox"
                    aria-autocomplete="list"
                    data-testid="add-projector-search-input"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (filteredSpecs.length === 0) return;
                      const idx = filteredSpecs.findIndex((s) => s.id === safeSpecId);
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        const next = filteredSpecs[(idx + 1) % filteredSpecs.length];
                        if (next) setSpecId(next.id);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        const prev =
                          filteredSpecs[(idx - 1 + filteredSpecs.length) % filteredSpecs.length];
                        if (prev) setSpecId(prev.id);
                      }
                    }}
                    placeholder="Search model, SKU (EBL210SF, V11HA75080), brand..."
                    aria-label="Search projector catalog"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#15171C] py-1 pl-7 pr-2 text-xs text-[#F5F6FA] placeholder:text-[#A6ABB8]/60"
                  />
                </div>
                <select
                  aria-label="Sort catalog"
                  data-testid="add-projector-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as CatalogSortMode)}
                  className="rounded-lg border border-white/[0.1] bg-[#15171C] px-2 py-1 text-[11px] text-[#F5F6FA]"
                >
                  <option value="brand">Sort: Brand</option>
                  <option value="lumens">Sort: Lumens</option>
                  <option value="throw">Sort: Short Throw</option>
                  <option value="price">Sort: Price IDR</option>
                  <option value="recent">Sort: Recent</option>
                </select>
              </div>

              {/* Brand Mode Multi-Select Facet Pills */}
              <div className="flex flex-wrap items-center gap-1" data-testid="add-projector-brand-facets">
                <button
                  type="button"
                  data-testid="brand-pill-all"
                  onClick={() => setSelectedBrands([])}
                  className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                    selectedBrands.length === 0
                      ? 'border-[#FF7849] bg-[#FF7849]/18 text-[#F5F6FA]'
                      : 'border-white/[0.1] bg-[#15171C] text-[#A6ABB8] hover:border-white/25'
                  }`}
                >
                  All Brands
                </button>
                {searchResult.facets.brands.map((b) => {
                  const active = selectedBrands.includes(b.name);
                  return (
                    <button
                      key={b.name}
                      type="button"
                      data-testid={`brand-pill-${b.name.toLowerCase()}`}
                      onClick={() =>
                        setSelectedBrands((prev) =>
                          prev.includes(b.name)
                            ? prev.filter((x) => x !== b.name)
                            : [...prev, b.name],
                        )
                      }
                      className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                        active
                          ? 'border-[#2EE6A6] bg-[#2EE6A6]/15 text-[#2EE6A6]'
                          : 'border-white/[0.1] bg-[#15171C] text-[#A6ABB8] hover:border-white/25'
                      }`}
                    >
                      {b.name} ({b.count})
                    </button>
                  );
                })}
              </div>

              {/* Capability & Spec Filter Controls */}
              <div className="flex flex-wrap gap-1.5 text-[10px]">
                <button
                  type="button"
                  data-testid="filter-verified-btn"
                  onClick={() => setVerifiedOnly((v) => !v)}
                  className={`rounded-md border px-1.5 py-0.5 transition ${
                    verifiedOnly
                      ? 'border-[#2EE6A6] bg-[#2EE6A6]/15 text-[#2EE6A6]'
                      : 'border-white/[0.08] bg-[#15171C] text-[#A6ABB8]'
                  }`}
                >
                  Verified Specs
                </button>
                <button
                  type="button"
                  data-testid="filter-lan-btn"
                  onClick={() => setLanOnly((v) => !v)}
                  className={`rounded-md border px-1.5 py-0.5 transition ${
                    lanOnly
                      ? 'border-[#C084FC] bg-[#C084FC]/15 text-[#E9D5FF]'
                      : 'border-white/[0.08] bg-[#15171C] text-[#A6ABB8]'
                  }`}
                >
                  LAN
                </button>
                <button
                  type="button"
                  data-testid="filter-pjlink-btn"
                  onClick={() => setPjlinkOnly((v) => !v)}
                  className={`rounded-md border px-1.5 py-0.5 transition ${
                    pjlinkOnly
                      ? 'border-[#67E8F9] bg-[#67E8F9]/15 text-[#67E8F9]'
                      : 'border-white/[0.08] bg-[#15171C] text-[#A6ABB8]'
                  }`}
                >
                  PJLink
                </button>
                <button
                  type="button"
                  data-testid="filter-shift-btn"
                  onClick={() => setOpticalShiftOnly((v) => !v)}
                  className={`rounded-md border px-1.5 py-0.5 transition ${
                    opticalShiftOnly
                      ? 'border-[#FF7849] bg-[#FF7849]/15 text-[#FF7849]'
                      : 'border-white/[0.08] bg-[#15171C] text-[#A6ABB8]'
                  }`}
                >
                  Optical Shift
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1 text-[10px]">
                <select
                  aria-label="Filter by display technology"
                  data-testid="filter-tech-select"
                  value={selectedTech}
                  onChange={(e) => setSelectedTech(e.target.value)}
                  className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-1 text-[#F5F6FA]"
                >
                  <option value="">All Tech</option>
                  {searchResult.facets.technologies.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.count})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by minimum lumens"
                  data-testid="filter-lumens-select"
                  value={String(minLumensFilter)}
                  onChange={(e) => setMinLumensFilter(Number(e.target.value) || 0)}
                  className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-1 text-[#F5F6FA]"
                >
                  <option value="0">Any Lumens</option>
                  <option value="4000">≥ 4,000 lm</option>
                  <option value="6000">≥ 6,000 lm</option>
                  <option value="10000">≥ 10,000 lm</option>
                  <option value="20000">≥ 20,000 lm</option>
                </select>
                <select
                  aria-label="Filter by maximum throw ratio"
                  data-testid="filter-throw-select"
                  value={String(maxThrowFilter)}
                  onChange={(e) => setMaxThrowFilter(Number(e.target.value) || 0)}
                  className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-1 text-[#F5F6FA]"
                >
                  <option value="0">Any Throw</option>
                  <option value="0.45">UST ≤ 0.45:1</option>
                  <option value="0.85">Short ≤ 0.85:1</option>
                  <option value="2">Std ≤ 2.00:1</option>
                </select>
                <select
                  aria-label="Filter by resolution"
                  data-testid="filter-res-select"
                  value={selectedResolution}
                  onChange={(e) => setSelectedResolution(e.target.value)}
                  className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-1 text-[#F5F6FA]"
                >
                  <option value="">Any Res</option>
                  <option value="1920x1080">1920×1080</option>
                  <option value="1920x1200">1920×1200</option>
                  <option value="3840x2160">3840×2160</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px]">
                <select
                  aria-label="Filter by max IDR budget"
                  data-testid="filter-price-select"
                  value={String(maxPriceIdrM)}
                  onChange={(e) => setMaxPriceIdrM(Number(e.target.value) || 0)}
                  className="rounded border border-white/[0.1] bg-[#15171C] px-1.5 py-0.5 text-[#F5F6FA]"
                >
                  <option value="0">Any Price IDR</option>
                  <option value="50">≤ Rp 50 jt</option>
                  <option value="150">≤ Rp 150 jt</option>
                </select>
                <label className="flex cursor-pointer items-center gap-1 text-[#A6ABB8]">
                  <input
                    type="checkbox"
                    data-testid="filter-include-unpriced"
                    checked={includeUnpriced}
                    onChange={(e) => setIncludeUnpriced(e.target.checked)}
                    className="accent-[#2EE6A6]"
                  />
                  Include Unpriced
                </label>
              </div>

              {filteredSpecs.length > 0 ? (
                <>
                  <select
                    id="add-projector-model-listbox"
                    aria-label="Projector Model"
                    data-testid="add-projector-model-select"
                    value={safeSpecId}
                    onChange={(e) => setSpecId(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#15171C] px-2 py-1.5 text-[#F5F6FA]"
                  >
                    {brandGroupedSpecs.map(([brandName, specs]) => (
                      <optgroup key={brandName} label={brandName}>
                        {specs.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.brand} {s.model} · {s.lens} ({s.lumens.toLocaleString()} lm)
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    {!currentResolved.resolved && (
                      <span
                        data-testid="add-projector-unresolved-badge"
                        className="inline-flex items-center gap-1 rounded-full bg-[#FB7185]/20 px-1.5 py-0.5 font-semibold text-[#FDA4AF]"
                      >
                        Unresolved Spec ({specId})
                      </span>
                    )}
                    {selectedSpec.provenance === 'manufacturer-verified' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#2EE6A6]/15 px-1.5 py-0.5 font-medium text-[#2EE6A6]">
                        <CheckCircle2 className="h-3 w-3" /> Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FACC15]/15 px-1.5 py-0.5 font-medium text-[#FDE047]">
                        <ShieldAlert className="h-3 w-3" /> {selectedSpec.provenance ?? 'estimated'}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-1.5 py-0.5 ${
                        selectedPriceSummary.hasIdrQuotes
                          ? 'bg-[#C084FC]/15 text-[#E9D5FF]'
                          : 'bg-[#1F222A] text-[#A6ABB8]'
                      }`}
                    >
                      {selectedPriceSummary.label}
                    </span>
                    {selectedSpec.status === 'discontinued' && (
                      <span className="rounded-full bg-[#FB7185]/15 px-1.5 py-0.5 text-[#FB7185]">
                        Discontinued
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-x-2 gap-y-1 text-[10px] text-[#A6ABB8]">
                    <span className="text-[#F5F6FA]">
                      Throw{' '}
                      {selectedSpec.throwRatioMin === selectedSpec.throwRatioMax
                        ? `${selectedSpec.throwRatioMin.toFixed(2)}:1 (Fixed)`
                        : `${selectedSpec.throwRatioMin.toFixed(2)}–${selectedSpec.throwRatioMax.toFixed(2)}:1`}
                    </span>
                    <span>·</span>
                    <span>{selectedSpec.resX}×{selectedSpec.resY}</span>
                    <span>·</span>
                    <span>{selectedSpec.powerWatts} W</span>
                    <span>·</span>
                    <span>
                      {selectedSpec.vShiftMaxPct > 0
                        ? `Optical Shift V ${selectedSpec.vShiftMinPct ?? -selectedSpec.vShiftMaxPct}..+${selectedSpec.vShiftMaxPct}% / H ±${selectedSpec.hShiftMaxPct}%`
                        : `Fixed Offset ${selectedSpec.projectionOffsetPct ?? (selectedSpec.nativeVOffsetPct ? selectedSpec.nativeVOffsetPct * 2 : 0)}%`}
                    </span>
                    <span>·</span>
                    <span className="text-[#2EE6A6]">
                      {selectedSpec.control?.pjlink ? 'PJLink' : selectedSpec.control?.rs232 ? 'RS232 Only' : 'Manual'}
                    </span>
                  </div>
                </>
              ) : (
                <div
                  data-testid="add-projector-empty-state"
                  className="rounded-lg border border-dashed border-white/[0.15] bg-[#15171C] px-3 py-2 text-center text-[11px] text-[#A6ABB8]"
                >
                  Tidak ada proyektor yang cocok dengan filter pencarian.
                </div>
              )}
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-[#A6ABB8]">Throw Ratio (blank = Default)</span>
                <input
                  type="text"
                  value={customThrowInput}
                  onChange={(e) => setCustomThrowInput(e.target.value)}
                  placeholder="0.80"
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#15171C] px-2 py-1 font-mono text-[#F5F6FA]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#A6ABB8]">ANSI Lumens (blank = Default)</span>
                <input
                  type="text"
                  value={customLumensInput}
                  onChange={(e) => setCustomLumensInput(e.target.value)}
                  placeholder={String(customBaselineSpec?.lumens ?? 7000)}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#15171C] px-2 py-1 font-mono text-[#F5F6FA]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#A6ABB8]">Custom Res Width (px)</span>
                <input
                  type="number"
                  data-testid="custom-resx-input"
                  value={customResXInput}
                  onChange={(e) => setCustomResXInput(e.target.value)}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#15171C] px-2 py-1 font-mono text-[#F5F6FA]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#A6ABB8]">Custom Res Height (px)</span>
                <input
                  type="number"
                  data-testid="custom-resy-input"
                  value={customResYInput}
                  onChange={(e) => setCustomResYInput(e.target.value)}
                  className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#15171C] px-2 py-1 font-mono text-[#F5F6FA]"
                />
              </label>
              {unknownSpecFlag && (
                <p className="col-span-2 text-[10px] text-[#FDE047]">
                  Spec marked Custom — uses explicit resolution &amp; custom-free-lens baseline until measured values are entered.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Orientation, Dynamic Target Partition, Label & Quantity */}
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Mount Orientation</span>
            <select
              data-testid="add-projector-mount-select"
              value={mountMode}
              onChange={(e) => {
                const next = e.target.value as 'wall' | 'nadir';
                setMountMode(next);
                if (next === 'nadir') {
                  const floorPart = detectedPartitions.find(
                    (p) => p.orientation === 'floor' || Math.abs(p.normal.y) > 0.7,
                  );
                  setTargetKey(floorPart ? `part:${floorPart.id}` : 'preset:floor');
                } else {
                  const wallPart = detectedPartitions.find(
                    (p) => p.orientation !== 'floor' && Math.abs(p.normal.y) <= 0.7,
                  );
                  if (
                    targetKey === 'preset:floor' ||
                    (selectedPartition &&
                      (selectedPartition.orientation === 'floor' ||
                        Math.abs(selectedPartition.normal.y) > 0.7))
                  ) {
                    setTargetKey(wallPart ? `part:${wallPart.id}` : 'preset:north-wall');
                  }
                }
              }}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
            >
              <option value="wall">Wall Cross-Throw (0° Pitch)</option>
              <option value="nadir">Ceiling Nadir (-90° Floor)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">
              Target Surface ({detectedPartitions.length > 0 ? `${detectedPartitions.length} detected` : 'fallback'})
            </span>
            <select
              data-testid="add-projector-surface-select"
              value={safeTargetKey}
              onChange={(e) => {
                const next = e.target.value;
                setTargetKey(next);
                if (next.startsWith('part:')) {
                  const part = detectedPartitions.find((p) => p.id === next.slice('part:'.length));
                  if (part) {
                    const isFloor = part.orientation === 'floor' || Math.abs(part.normal.y) > 0.7;
                    setMountMode(isFloor ? 'nadir' : 'wall');
                  }
                } else if (next === 'preset:floor') {
                  setMountMode('nadir');
                } else if (mountMode === 'nadir') {
                  setMountMode('wall');
                }
              }}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
            >
              {detectedPartitions.length > 0 ? (
                <>
                  <optgroup label="Detected Venue Surfaces">
                    {detectedPartitions.map((part) => {
                      const isFloor = part.orientation === 'floor' || Math.abs(part.normal.y) > 0.7;
                      return (
                        <option key={part.id} value={`part:${part.id}`}>
                          {part.name} ({isFloor ? 'Floor' : 'Wall'} · {part.widthM.toFixed(1)}×
                          {part.heightM.toFixed(1)}m)
                        </option>
                      );
                    })}
                  </optgroup>
                  <optgroup label="Generic Fallbacks">
                    <option value="preset:floor">Interior Floor (-Y)</option>
                    <option value="preset:custom">Venue Center</option>
                  </optgroup>
                </>
              ) : (
                <>
                  <option value="preset:north-wall">North Wall (-Z)</option>
                  <option value="preset:south-wall">South Wall (+Z)</option>
                  <option value="preset:west-wall">West Wall (-X)</option>
                  <option value="preset:east-wall">East Wall (+X)</option>
                  <option value="preset:floor">Interior Floor (-Y)</option>
                  <option value="preset:custom">Venue Center</option>
                </>
              )}
            </select>
          </label>
        </div>

        {selectedPartition && (
          <div
            data-testid="add-projector-partition-info"
            className="flex flex-wrap items-center justify-between gap-1 rounded border border-white/[0.08] bg-[#0C0D10] px-2 py-1 font-mono text-[10px] text-slate-300"
          >
            <span>
              {selectedPartition.widthM.toFixed(2)}×{selectedPartition.heightM.toFixed(2)} m (
              {selectedPartition.areaM2.toFixed(1)} m²)
            </span>
            <span className="text-cyan-300">
              Normal ({selectedPartition.normal.x.toFixed(2)}, {selectedPartition.normal.y.toFixed(2)},{' '}
              {selectedPartition.normal.z.toFixed(2)}) · Yaw {defaultPos.yawDeg}°
            </span>
            <span className="text-emerald-300">
              Clear Throw {selectedPartition.availableThrowM.toFixed(1)} m
            </span>
          </div>
        )}

        <div className="grid grid-cols-6 gap-2">
          <label className="col-span-2 block">
            <span className="text-[10px] text-slate-400">Name (optional)</span>
            <input
              type="text"
              data-testid="add-projector-name-input"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Auto-named"
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Qty</span>
            <input
              type="number"
              min={1}
              max={8}
              data-testid="add-projector-qty-input"
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">X (m)</span>
            <input
              type="number"
              step={gridSnapM > 0 ? gridSnapM : 0.1}
              value={posX}
              onChange={(e) => setPosX(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Y (m)</span>
            <input
              type="number"
              step={gridSnapM > 0 ? gridSnapM : 0.1}
              value={posY}
              onChange={(e) => setPosY(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Z (m)</span>
            <input
              type="number"
              step={gridSnapM > 0 ? gridSnapM : 0.1}
              value={posZ}
              onChange={(e) => setPosZ(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 font-mono text-white"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={disabled || emptyCatalogSelection}
          data-testid="confirm-add-projector-btn"
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#FF7849] py-2 font-semibold text-[#0C0D10] hover:bg-[#ff8a61] disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
          Add {quantity} Independent Projector{quantity > 1 ? 's' : ''}
        </button>
      </form>
    </div>
  );
};
