/**
 * A04 equipment P0 (owner-approved) — slice 2: read-only equipment inventory UI.
 *
 * Read-only surface over the pure-core `computeEquipmentInventory` contract
 * (slice 1). No business logic here: the component only renders aggregated
 * lines, provenance labels and the report-level disclaimer. Every value shown
 * is a planning estimate — the disclaimer is always rendered so numbers can
 * never be mistaken for measured field results.
 */
import React from 'react';
import { computeEquipmentInventory, inventoryToCsv, type EquipmentInventoryLine } from '@veldlux/core';

export const EQUIP_TESTIDS = {
  root: 'equipment-inventory',
  line: (key: string) => `equip-line-${key}`,
  disclaimer: 'equipment-inventory-disclaimer',
  exportCsv: 'equipment-inventory-export-csv',
} as const;

const PROVENANCE_STYLES: Record<string, string> = {
  'estimated:catalog': 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30',
  'estimated:defaults': 'bg-amber-500/10 text-amber-300 ring-amber-500/30',
};

function fmtPower(w: number): string {
  return w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${w} W`;
}

export const EquipmentInventoryPanel: React.FC<{
  fixtures: unknown[];
  projectors: unknown[];
  /** Revision label stamped into the CSV meta rows for traceability. */
  revision?: string;
}> = ({ fixtures, projectors, revision = 'r1' }) => {
  const inv = computeEquipmentInventory(
    fixtures as never,
    projectors as never,
  );

  const handleExportCsv = () => {
    // Presentation-only: serializes the already-aggregated pure-core contract.
    const csv = inventoryToCsv(inv, {
      projectName: 'VeldLux Project',
      snapshotDate: new Date().toISOString().slice(0, 10),
      revision,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `equipment-bom-${revision}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-testid={EQUIP_TESTIDS.root}
      className="space-y-1.5 rounded-md border border-slate-800 bg-[#090d14] p-2.5 text-[11px]"
    >
      <div className="flex items-center justify-between">
        <div className="font-semibold uppercase tracking-wider text-slate-300">
          Equipment Inventory
        </div>
        <div className="text-slate-400">
          {inv.projectorCount} proj · {inv.fixtureCount} fx ·{' '}
          <span className="font-mono text-amber-300">{fmtPower(inv.totalPowerWatts)}</span>
        </div>
      </div>

      {inv.dmxUniverses.length > 0 && (
        <div className="text-slate-400">
          DMX universes:{' '}
          <span className="font-mono text-cyan-300">{inv.dmxUniverses.join(', ')}</span>
        </div>
      )}

      <table className="w-full border-collapse">
        <thead>
          <tr className="text-left text-[10px] uppercase text-slate-500">
            <th className="pb-1 pr-2 font-medium">Item</th>
            <th className="pb-1 pr-2 font-medium">Qty</th>
            <th className="pb-1 font-medium">Power</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l: EquipmentInventoryLine) => (
            <tr key={l.key} data-testid={EQUIP_TESTIDS.line(l.key)} className="border-t border-slate-800/60">
              <td className="py-1 pr-2">
                <div className="text-slate-200">{l.label}</div>
                <span
                  className={`inline-block rounded px-1 py-px text-[9px] ring-1 ${
                    PROVENANCE_STYLES[l.provenance] ?? 'bg-slate-800 text-slate-400 ring-slate-700'
                  }`}
                >
                  {l.provenance}
                </span>
              </td>
              <td className="py-1 pr-2 font-mono text-slate-100">{l.count}</td>
              <td className="py-1 font-mono text-amber-300">{fmtPower(l.totalPowerWatts)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {inv.lines.length === 0 && (
        <p className="text-slate-500">No equipment placed yet.</p>
      )}

      <button
        type="button"
        data-testid={EQUIP_TESTIDS.exportCsv}
        onClick={handleExportCsv}
        className="w-full rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/20"
      >
        Export BOM CSV
      </button>

      <p
        data-testid={EQUIP_TESTIDS.disclaimer}
        className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 text-[10px] leading-snug text-amber-200"
      >
        {inv.disclaimer}
      </p>
    </div>
  );
};
