import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import {
  PROJECTOR_CATALOG,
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
  recentSpecs: string[];
  gridSnapM: number;
  disabled?: boolean;
  onAddProjectors: (
    heads: Array<Partial<ProjectorHead> & { id?: string; name?: string }>,
    usedSpecId: string,
  ) => void;
}

function computeTargetPlacement(
  venue: Venue,
  targetSurface: TargetSurfacePreset,
  mountMode: 'wall' | 'nadir',
  snapStep: number,
): { x: number; y: number; z: number; yawDeg: number; pitchDeg: number } {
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
      };
    case 'south-wall':
      return {
        x: maybeSnap(cx),
        y: maybeSnap(rigY),
        z: maybeSnap(b.max.z - standOffZ),
        yawDeg: 180,
        pitchDeg: 0,
      };
    case 'west-wall':
      return {
        x: maybeSnap(b.min.x + standOffX),
        y: maybeSnap(rigY),
        z: maybeSnap(cz),
        yawDeg: 90,
        pitchDeg: 0,
      };
    case 'east-wall':
      return {
        x: maybeSnap(b.max.x - standOffX),
        y: maybeSnap(rigY),
        z: maybeSnap(cz),
        yawDeg: -90,
        pitchDeg: 0,
      };
    default:
      return {
        x: maybeSnap(cx),
        y: maybeSnap(rigY),
        z: maybeSnap(cz),
        yawDeg: 0,
        pitchDeg: 0,
      };
  }
}

export const AddProjectorPopover: React.FC<AddProjectorPopoverProps> = ({
  open,
  onClose,
  venue,
  recentSpecs,
  gridSnapM,
  disabled = false,
  onAddProjectors,
}) => {
  const catalogList = useMemo(() => Object.values(PROJECTOR_CATALOG), []);
  const [search, setSearch] = useState('');
  const [specId, setSpecId] = useState(recentSpecs[0] || 'epson-eb-l630su');
  const [useCustomSpec, setUseCustomSpec] = useState(false);
  const [customThrowInput, setCustomThrowInput] = useState('0.80');
  const [customLumensInput, setCustomLumensInput] = useState('6000');
  const [mountMode, setMountMode] = useState<'wall' | 'nadir'>('wall');
  const [targetSurface, setTargetSurface] = useState<TargetSurfacePreset>('north-wall');
  const [quantity, setQuantity] = useState(1);
  const [nameInput, setNameInput] = useState('');

  const defaultPos = useMemo(
    () => computeTargetPlacement(venue, targetSurface, mountMode, gridSnapM),
    [venue, targetSurface, mountMode, gridSnapM],
  );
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

  const filteredSpecs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalogList;
    return catalogList.filter(
      (s) =>
        s.brand.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        s.lens.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q),
    );
  }, [catalogList, search]);

  if (!open) return null;

  const selectedSpec = PROJECTOR_CATALOG[specId] ?? catalogList[0]!;
  const resolvedThrow = useCustomSpec
    ? (() => {
        const n = Number(customThrowInput);
        return Number.isFinite(n) && n >= 0.15 ? n : selectedSpec.throwRatioMin;
      })()
    : selectedSpec.throwRatioMin;
  const resolvedLumens = useCustomSpec
    ? (() => {
        const n = Number(customLumensInput);
        return Number.isFinite(n) && n >= 100 ? n : selectedSpec.lumens;
      })()
    : selectedSpec.lumens;
  const unknownSpecFlag =
    useCustomSpec && (!customThrowInput.trim() || !customLumensInput.trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    const count = Math.max(1, Math.min(8, Math.round(quantity)));
    const heads: Array<Partial<ProjectorHead> & { id?: string; name?: string }> = [];
    const baseTag = nameInput.trim() || selectedSpec.model.split(' ')[0] || 'PJ';
    const stamp = Date.now().toString(36).slice(-4);
    const snap = (v: number) =>
      gridSnapM > 0 ? Number(snapToGrid(v, gridSnapM).toFixed(3)) : v;

    for (let i = 0; i < count; i++) {
      const offset = count > 1 ? (i - (count - 1) / 2) * 1.8 : 0;
      const x = snap(posX + (targetSurface === 'east-wall' || targetSurface === 'west-wall' ? 0 : offset));
      const z = snap(posZ + (targetSurface === 'east-wall' || targetSurface === 'west-wall' ? offset : 0));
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
        resX: selectedSpec.resX,
        resY: selectedSpec.resY,
        targetSurface,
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
        className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0d121b] p-4 text-xs text-slate-200 shadow-2xl space-y-3"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Plus className="h-4 w-4 text-cyan-400" />
              Add Independent Projector
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Adds standalone calibrated projector(s) — zero mandatory Screen Group required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Projector"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Recent Quick Add */}
        {recentSpecs.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Recent Quick Add
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recentSpecs.map((id) => {
                const s = PROJECTOR_CATALOG[id];
                if (!s) return null;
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
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 bg-[#090d14] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {s.brand} {s.model}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Searchable Catalog + Compatible Spec Readout */}
        <div className="space-y-2 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Catalog Model & Lens
            </span>
            <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={useCustomSpec}
                onChange={(e) => setUseCustomSpec(e.target.checked)}
                className="accent-cyan-400"
              />
              Custom / Unknown Specs
            </label>
          </div>

          {!useCustomSpec ? (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Epson, Barco, Christie, UST lens…"
                  aria-label="Search projector catalog"
                  className="w-full rounded border border-slate-700 bg-[#0d121b] py-1 pl-7 pr-2 text-xs text-white placeholder:text-slate-500"
                />
              </div>
              <select
                aria-label="Projector Model"
                data-testid="add-projector-model-select"
                value={specId}
                onChange={(e) => setSpecId(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#0d121b] px-2 py-1.5 text-slate-100"
              >
                {filteredSpecs.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.brand} {s.model} · {s.lens} ({s.lumens.toLocaleString()} lm)
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-x-2 gap-y-1 text-[10px] text-cyan-300">
                <span>
                  Throw{' '}
                  {selectedSpec.throwRatioMin === selectedSpec.throwRatioMax
                    ? `${selectedSpec.throwRatioMin.toFixed(2)}:1 (Fixed)`
                    : `${selectedSpec.throwRatioMin.toFixed(2)}–${selectedSpec.throwRatioMax.toFixed(2)}:1`}
                </span>
                <span>·</span>
                <span>{selectedSpec.resX}×{selectedSpec.resY}</span>
                <span>·</span>
                <span>
                  {selectedSpec.vShiftMaxPct > 0
                    ? `Optical Shift V ${selectedSpec.vShiftMinPct ?? -selectedSpec.vShiftMaxPct}..+${selectedSpec.vShiftMaxPct}% / H ±${selectedSpec.hShiftMaxPct}%`
                    : `Fixed Offset ${selectedSpec.projectionOffsetPct ?? (selectedSpec.nativeVOffsetPct ? selectedSpec.nativeVOffsetPct * 2 : 0)}% (No Optical Shift)`}
                </span>
                <span>·</span>
                <span className="text-emerald-300">
                  Keystone ±{selectedSpec.keystoneVMaxDeg ?? 15}°V/±{selectedSpec.keystoneHMaxDeg ?? 15}°H
                  {selectedSpec.has4CornerAdjustment ? ' · 4-Corner' : ''}
                  {selectedSpec.digitalZoomRange
                    ? ` · D-Zoom ${selectedSpec.digitalZoomRange[0]}–${selectedSpec.digitalZoomRange[1]}×`
                    : ''}
                </span>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Throw Ratio (blank = Unknown)</span>
                <input
                  type="text"
                  value={customThrowInput}
                  onChange={(e) => setCustomThrowInput(e.target.value)}
                  placeholder="Unknown (defaults 0.80:1)"
                  className="mt-0.5 w-full rounded border border-slate-700 bg-[#0d121b] px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">ANSI Lumens (blank = Unknown)</span>
                <input
                  type="text"
                  value={customLumensInput}
                  onChange={(e) => setCustomLumensInput(e.target.value)}
                  placeholder="Unknown (defaults 6000 lm)"
                  className="mt-0.5 w-full rounded border border-slate-700 bg-[#0d121b] px-2 py-1 font-mono text-white"
                />
              </label>
              {unknownSpecFlag && (
                <p className="col-span-2 text-[10px] text-amber-300">
                  Spec marked Unknown — using neutral optical estimates until measured specs are entered.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Orientation, Target Surface, Label & Quantity */}
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Mount Orientation</span>
            <select
              data-testid="add-projector-mount-select"
              value={mountMode}
              onChange={(e) => {
                const next = e.target.value as 'wall' | 'nadir';
                setMountMode(next);
                if (next === 'nadir') setTargetSurface('floor');
                else if (targetSurface === 'floor') setTargetSurface('north-wall');
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1.5 text-white"
            >
              <option value="wall">Wall Cross-Throw (0° Pitch)</option>
              <option value="nadir">Ceiling Nadir (-90° Floor)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Target Surface</span>
            <select
              data-testid="add-projector-surface-select"
              value={targetSurface}
              onChange={(e) => {
                const next = e.target.value as TargetSurfacePreset;
                setTargetSurface(next);
                if (next === 'floor') setMountMode('nadir');
                else if (mountMode === 'nadir') setMountMode('wall');
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1.5 text-white"
            >
              <option value="north-wall">North Wall (-Z)</option>
              <option value="south-wall">South Wall (+Z)</option>
              <option value="west-wall">West Wall (-X)</option>
              <option value="east-wall">East Wall (+X)</option>
              <option value="floor">Interior Floor (-Y)</option>
              <option value="custom">Venue Center</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-6 gap-2">
          <label className="col-span-2 block">
            <span className="text-[10px] text-slate-400">Name (optional)</span>
            <input
              type="text"
              data-testid="add-projector-name-input"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Auto-named"
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1 text-white"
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
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">X (m)</span>
            <input
              type="number"
              step={gridSnapM > 0 ? gridSnapM : 0.1}
              value={posX}
              onChange={(e) => setPosX(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Y (m)</span>
            <input
              type="number"
              step={gridSnapM > 0 ? gridSnapM : 0.1}
              value={posY}
              onChange={(e) => setPosY(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Z (m)</span>
            <input
              type="number"
              step={gridSnapM > 0 ? gridSnapM : 0.1}
              value={posZ}
              onChange={(e) => setPosZ(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-700 bg-[#090d14] px-2 py-1 font-mono text-white"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={disabled}
          data-testid="confirm-add-projector-btn"
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-cyan-600 py-2 font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
          Add {quantity} Independent Projector{quantity > 1 ? 's' : ''}
        </button>
      </form>
    </div>
  );
};
