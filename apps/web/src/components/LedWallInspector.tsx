import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import {
  LED_PROCESSOR_CATALOG,
  LED_WALL_CATALOG,
  ledWallPlanContext,
  planLedWallSystem,
  type LedWallGroup,
  type VeldLuxProject,
} from '@veldlux/core';

interface LedWallInspectorProps {
  project: VeldLuxProject;
  wall: LedWallGroup;
  isSimulate: boolean;
  onUpsert?: (walls: LedWallGroup[]) => void;
  onDelete?: (id: string) => void;
  onBack?: () => void;
  asideStyle?: React.CSSProperties;
}

const field =
  'mt-0.5 w-full rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-xs text-white disabled:opacity-50';
const num = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: digits });

/**
 * LED Wall inspector: one compact section (size, resolution, pitch, data ports, power, weight).
 * All numbers come from `planLedWallSystem` in @veldlux/core; this component only renders.
 */
export const LedWallInspector: React.FC<LedWallInspectorProps> = ({
  project,
  wall,
  isSimulate,
  onUpsert,
  onDelete,
  onBack,
  asideStyle,
}) => {
  const plan = planLedWallSystem(wall, ledWallPlanContext(project));
  const s = plan.summary;
  const pp = plan.powerPlan;
  const update = (patch: Partial<LedWallGroup>) => onUpsert?.([{ ...wall, ...patch }]);
  const processors = Object.values(LED_PROCESSOR_CATALOG).filter((p) => p.role !== 'distribution-unit');
  const issues = plan.issues.filter((i) => i.severity !== 'info');
  const infos = plan.issues.filter((i) => i.severity === 'info');

  return (
    <aside
      id="inspector-panel"
      tabIndex={-1}
      aria-label="LED wall inspector"
      data-testid="led-wall-inspector"
      style={asideStyle}
      className="flex h-full w-80 shrink-0 flex-col space-y-3 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#15171C]/92 p-3 text-xs text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      {isSimulate && (
        <p className="rounded-xl border border-[#C084FC]/45 bg-[#C084FC]/14 px-2.5 py-1.5 text-[11px] leading-snug text-[#E9D5FF]">
          <span className="font-semibold">Simulate mode</span> — design edits are locked.
        </p>
      )}
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {onBack && (
              <button
                type="button"
                data-testid="inspector-deselect-btn"
                onClick={onBack}
                aria-label="Back to Venue and Environment settings"
                className="inline-flex min-h-[26px] shrink-0 items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 text-[10px] font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/60 hover:text-[#FF7849]"
              >
                ← Venue
              </button>
            )}
            <div className="truncate text-sm font-semibold text-white">{wall.name}</div>
          </div>
          <div className="mt-0.5 text-[11px] text-cyan-300">LED Wall · {s.cabinetCount} cabinets</div>
        </div>
        <button
          type="button"
          disabled={isSimulate || !onDelete}
          onClick={() => onDelete?.(wall.id)}
          aria-label={`Delete ${wall.name}`}
          data-testid={`delete-led-wall-${wall.id}`}
          className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <section className="space-y-2 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
        <label className="block">
          <span className="text-[10px] text-slate-400">Name</span>
          <input
            type="text"
            data-testid={`led-wall-name-${wall.id}`}
            disabled={isSimulate}
            value={wall.name}
            onChange={(e) => update({ name: e.target.value })}
            className={field}
          />
        </label>
        <label className="block">
          <span className="text-[10px] text-slate-400">Cabinet (LED Panel)</span>
          <select
            data-testid={`led-wall-spec-${wall.id}`}
            disabled={isSimulate}
            value={wall.specId}
            onChange={(e) => update({ specId: e.target.value })}
            className={field}
          >
            {!LED_WALL_CATALOG[wall.specId] && <option value={wall.specId}>Unknown ({wall.specId})</option>}
            {Object.values(LED_WALL_CATALOG).map((c) => (
              <option key={c.id} value={c.id}>
                {c.brand} {c.model}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Cols</span>
            <input
              type="number"
              min={1}
              data-testid={`led-wall-cols-${wall.id}`}
              disabled={isSimulate}
              value={wall.cols}
              onChange={(e) => update({ cols: Math.max(1, Math.round(Number(e.target.value)) || 1) })}
              className={`${field} font-mono`}
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Rows</span>
            <input
              type="number"
              min={1}
              data-testid={`led-wall-rows-${wall.id}`}
              disabled={isSimulate}
              value={wall.rows}
              onChange={(e) => update({ rows: Math.max(1, Math.round(Number(e.target.value)) || 1) })}
              className={`${field} font-mono`}
            />
          </label>
        </div>
        <label className="block">
          <span className="text-[10px] text-slate-400">Processor</span>
          <select
            data-testid={`led-wall-processor-${wall.id}`}
            disabled={isSimulate}
            value={plan.processorSpecId}
            onChange={(e) => update({ processorSpecId: e.target.value })}
            className={field}
          >
            {processors.map((p) => (
              <option key={p.id} value={p.id}>
                {p.brand} {p.model}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Qty</span>
            <input
              type="number"
              min={1}
              data-testid={`led-wall-proc-count-${wall.id}`}
              disabled={isSimulate}
              value={wall.processorCount}
              onChange={(e) => update({ processorCount: Math.max(1, Math.round(Number(e.target.value)) || 1) })}
              className={`${field} font-mono`}
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Input</span>
            <select
              disabled={isSimulate}
              value={wall.inputConnector ?? 'HDMI'}
              onChange={(e) => update({ inputConnector: e.target.value as LedWallGroup['inputConnector'] })}
              className={field}
            >
              <option value="HDMI">HDMI</option>
              <option value="DisplayPort">DP</option>
              <option value="SDI">SDI</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Bit</span>
            <select
              disabled={isSimulate}
              value={wall.bitDepth ?? 8}
              onChange={(e) => update({ bitDepth: Number(e.target.value) as 8 | 10 | 12 })}
              className={field}
            >
              <option value={8}>8</option>
              <option value={10}>10</option>
              <option value={12}>12</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] text-slate-400">Source</span>
            <select
              disabled={isSimulate}
              value={wall.source?.kind ?? 'media-server'}
              onChange={(e) => update({ source: { ...wall.source, kind: e.target.value as 'media-server' | 'computer' } })}
              className={field}
            >
              <option value="media-server">Media server</option>
              <option value="computer">Computer</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">Mounting</span>
            <select
              disabled={isSimulate}
              value={wall.mounting ?? 'hung'}
              onChange={(e) => update({ mounting: e.target.value as 'hung' | 'ground-stacked' })}
              className={field}
            >
              <option value="hung">Hung (truss)</option>
              <option value="ground-stacked">Ground stack</option>
            </select>
          </label>
        </div>
        {s.processorsRequired > wall.processorCount && (
          <button
            type="button"
            data-testid={`led-wall-apply-required-${wall.id}`}
            disabled={isSimulate}
            onClick={() => update({ processorCount: s.processorsRequired })}
            className="w-full rounded border border-[#FF7849]/50 bg-[#FF7849]/15 py-1 text-[11px] font-medium text-[#FFD2BF] hover:bg-[#FF7849]/25 disabled:opacity-40"
          >
            Use {s.processorsRequired} processors (required)
          </button>
        )}
      </section>

      <section
        data-testid="led-wall-summary"
        aria-label="LED wall system summary"
        className="rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5"
      >
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[11px]">
          <dt className="text-slate-400">Size</dt>
          <dd className="text-white">
            {s.sizeM ? `${s.sizeM.w.toFixed(2)} × ${s.sizeM.h.toFixed(2)} m` : '—'} · {s.cabinetCount} cab
          </dd>
          <dt className="text-slate-400">Resolution</dt>
          <dd className="text-white">{s.totalRes ? `${s.totalRes.w}×${s.totalRes.h} px` : '—'}</dd>
          <dt className="text-slate-400">Pitch</dt>
          <dd className="text-white">
            {s.pixelPitchMm ?? '—'} mm · view ≥ {num(s.minViewingM, 1)} m
          </dd>
          <dt className="text-slate-400">Data</dt>
          <dd className="text-white">
            {s.portsUsed}/{s.portsAvailable} ports · {plan.dataPlan.cabinetsPerPort} cab/port · {s.processorsRequired} proc req.
            {s.distributionUnits > 0 ? ` · ${s.distributionUnits} XD` : ''}
          </dd>
          <dt className="text-slate-400">Power</dt>
          <dd className="text-white">
            {num(s.powerWMax)} W max / {num(s.powerWAvg)} W avg · {s.circuits} × {pp?.breakerA ?? '—'} A circuit
            {pp ? ` (${pp.cabinetsPerChain} cab/chain)` : ''}
          </dd>
          <dt className="text-slate-400">Weight</dt>
          <dd className="text-white">
            {num(s.totalWeightKg, 1)} kg · {num(plan.weight.perColumnKg, 1)} kg/col
          </dd>
          <dt className="text-slate-400">Input</dt>
          <dd className={plan.inputCable.status === 'ok' ? 'text-white' : 'text-amber-300'}>
            {plan.inputCable.connector} ≈ {plan.inputCable.lengthM} m · {plan.inputCable.status}
          </dd>
        </dl>
      </section>

      {issues.length > 0 && (
        <ul data-testid="led-wall-issues" className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px]">
          {issues.map((i, idx) => (
            <li key={`${i.code}-${idx}`} className={i.severity === 'error' ? 'text-rose-200' : 'text-amber-200'}>
              <AlertTriangle aria-hidden className="mr-1 inline h-3 w-3" />
              {i.message}
            </li>
          ))}
        </ul>
      )}
      {infos.length > 0 && (
        <ul className="space-y-1 text-[10px] leading-snug text-slate-400">
          {infos.map((i, idx) => (
            <li key={`${i.code}-${idx}`}>{i.message}</li>
          ))}
        </ul>
      )}
    </aside>
  );
};
