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
import {
  buildHandoffZip,
  computeBomQc,
  computeEquipmentInventory,
  computePowerAndNetworkSummary,
  inventoryToCsv,
  simulateStageLightingScenario,
  validateDmxPatch,
  type EquipmentInventoryLine,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  downloadBinary,
  exportBomXlsxBytes,
} from '../lib/handoffExport';

export const EQUIP_TESTIDS = {
  root: 'equipment-inventory',
  line: (key: string) => `equip-line-${key}`,
  disclaimer: 'equipment-inventory-disclaimer',
  exportCsv: 'equipment-inventory-export-csv',
  exportXlsx: 'equipment-inventory-export-xlsx',
  exportHandoffZip: 'equipment-inventory-export-handoff-zip',
  p0Summary: 'equipment-p0-summary',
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
  /** Approved project snapshot for the offline handoff ZIP. */
  project: VeldLuxProject;
  /** Revision label stamped into the CSV/ZIP meta rows for traceability. */
  revision?: string;
}> = ({ fixtures, projectors, project, revision }) => {
  const effectiveRevision = revision ?? `r${project.revision ?? 1}`;
  const inv = computeEquipmentInventory(
    fixtures as never,
    projectors as never,
    { sensors: project.sensors, avRig: project.avRig, ledWalls: project.ledWalls },
  );
  const dmx = validateDmxPatch(project.fixtures);
  const powerNet = computePowerAndNetworkSummary(
    project.projectors,
    project.fixtures,
    project.ledWalls ?? [],
  );
  const lightSim = simulateStageLightingScenario(project.fixtures, project.venue);

  const snapshotDate = new Date().toISOString().slice(0, 10);
  const download = (data: Uint8Array | string, filename: string, mime: string) => {
    const blob = new Blob([data as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    // Presentation-only: serializes the already-aggregated pure-core contract.
    const csv = inventoryToCsv(inv, {
      projectName: project.name,
      snapshotDate,
      revision: effectiveRevision,
    });
    download(csv, `equipment-bom-${effectiveRevision}.csv`, 'text/csv;charset=utf-8');
  };

  const handleExportHandoffZip = () => {
    // Presentation-only: bundles the pure-core offline handoff package.
    const qc = computeBomQc(projectors as never, project.venue);
    const zip = buildHandoffZip({
      project: project,
      inventory: inv,
      meta: {
        projectName: project.name,
        snapshotDate,
        revision: effectiveRevision,
        projectRevision: project.revision,
        generatedAtIso: new Date().toISOString(),
      },
      qc,
    });
    download(zip, `handoff-${effectiveRevision}.zip`, 'application/zip');
  };

  const handleExportXlsx = () => {
    // Presentation-only: delegates Workbook generation to pure-core via thin adapter.
    const { xlsxBytes, revision: rev } = exportBomXlsxBytes(project);
    downloadBinary(
      `equipment-bom-${rev}.xlsx`,
      xlsxBytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  };

  return (
    <div
      data-testid={EQUIP_TESTIDS.root}
      className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#0C0D10]/85 p-2.5 text-[11px]"
    >
      <div className="flex items-center justify-between">
        <div className="font-semibold uppercase tracking-wider text-[#F5F6FA]">
          Equipment Inventory
        </div>
        <div
          className="text-[#A6ABB8]"
          title={`BOM est. ${fmtPower(inv.totalPowerWatts)} · P0 Installed ${fmtPower(powerNet.installedLoadW)} / Operating ${fmtPower(powerNet.operatingLoadW)}`}
        >
          {inv.projectorCount} proj · {inv.fixtureCount} fx ·{' '}
          <span className="font-mono text-[#FACC15]">{fmtPower(powerNet.installedLoadW)}</span>
        </div>
      </div>

      {typeof inv.estimatedBudgetIdr === 'number' && (
        <div
          data-testid="equipment-bom-budget-idr"
          className="flex items-center justify-between rounded-lg border border-[#2EE6A6]/25 bg-[#2EE6A6]/8 px-2 py-1 text-[10px]"
        >
          <span className="text-[#A6ABB8]">Quoted IDR Budget ({inv.pricedLineCount ?? 0}/{(inv.pricedLineCount ?? 0) + (inv.unpricedLineCount ?? 0)})</span>
          <span className="font-mono font-semibold text-[#2EE6A6]">
            Rp {Math.round(inv.estimatedBudgetIdr).toLocaleString('en-US')}
          </span>
        </div>
      )}

      {inv.dmxUniverses.length > 0 && (
        <div className="text-[#A6ABB8]">
          DMX universes:{' '}
          <span className="font-mono text-[#67E8F9]">{inv.dmxUniverses.join(', ')}</span>
        </div>
      )}

      <table className="w-full border-collapse">
        <thead>
          <tr className="text-left text-[10px] uppercase text-[#707584]">
            <th className="pb-1 pr-2 font-medium">Item</th>
            <th className="pb-1 pr-2 font-medium">Qty</th>
            <th className="pb-1 pr-2 font-medium">Power</th>
            <th className="pb-1 text-right font-medium">Est. IDR</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l: EquipmentInventoryLine) => (
            <tr key={l.key} data-testid={EQUIP_TESTIDS.line(l.key)} className="border-t border-white/[0.07]">
              <td className="py-1 pr-2">
                <div className="text-[#F5F6FA]">{l.label}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1">
                  <span
                    className={`inline-block rounded px-1 py-px text-[9px] ring-1 ${
                      PROVENANCE_STYLES[l.provenance] ?? 'bg-[#1F222A] text-[#A6ABB8] ring-white/[0.12]'
                    }`}
                  >
                    {l.provenance}
                  </span>
                  {l.priceSourceUrl && (
                    <a
                      href={l.priceSourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded border border-white/[0.08] bg-[#15171C] px-1 py-px text-[9px] text-[#67E8F9] hover:text-[#F5F6FA]"
                    >
                      Store
                    </a>
                  )}
                  {l.priceSpreadHigh && (
                    <span className="rounded bg-[#FACC15]/12 px-1 py-px text-[9px] text-[#FACC15]">
                      ±Spread
                    </span>
                  )}
                </div>
              </td>
              <td className="py-1 pr-2 font-mono text-[#F5F6FA]">{l.count}</td>
              <td className="py-1 pr-2 font-mono text-[#FACC15]">{fmtPower(l.totalPowerWatts)}</td>
              <td className="py-1 text-right font-mono text-[10px]">
                {typeof l.totalPriceIdr === 'number' ? (
                  <span className="text-[#2EE6A6]">
                    Rp {Math.round(l.totalPriceIdr).toLocaleString('en-US')}
                  </span>
                ) : (
                  <span className="text-[#707584]">{l.priceLabel ?? 'Check IDR'}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {inv.lines.length === 0 && (
        <p className="text-[#707584]">No equipment placed yet.</p>
      )}

      <div
        data-testid={EQUIP_TESTIDS.p0Summary}
        className="space-y-0.5 rounded-xl border border-white/[0.08] bg-[#15171C]/80 px-2.5 py-1.5 text-[10px] text-[#F5F6FA]"
      >
        <div className="flex justify-between">
          <span>Installed / Operating:</span>
          <span className="font-mono text-[#FACC15]">
            {fmtPower(powerNet.installedLoadW)} / {fmtPower(powerNet.operatingLoadW)}
          </span>
        </div>
        <div className="flex justify-between text-[#A6ABB8]">
          <span>+{powerNet.headroomPct}% headroom / Unknown:</span>
          <span className="font-mono">
            {fmtPower(powerNet.recommendedWithHeadroomW)} · {powerNet.unknownLoadCount} unk
          </span>
        </div>
        <div className="flex justify-between text-[#A6ABB8]">
          <span>DMX / IP / Cones:</span>
          <span className="font-mono">
            {dmx.errors.length > 0 ? (
              <span className="text-[#FB7185]">{dmx.errors.length} DMX err</span>
            ) : (
              `${dmx.entries.length} patched`
            )}{' '}
            · {powerNet.network.ipDeviceCount} IP · {lightSim.results.length} sim
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid={EQUIP_TESTIDS.exportCsv}
          onClick={handleExportCsv}
          className="w-full rounded-xl border border-[#2EE6A6]/35 bg-[#2EE6A6]/12 px-2 py-1 text-[10px] font-medium text-[#2EE6A6] transition hover:bg-[#2EE6A6]/22"
        >
          Export BOM CSV
        </button>

        <button
          type="button"
          data-testid={EQUIP_TESTIDS.exportXlsx}
          onClick={handleExportXlsx}
          className="w-full rounded-xl border border-[#C084FC]/35 bg-[#C084FC]/12 px-2 py-1 text-[10px] font-medium text-[#E9D5FF] transition hover:bg-[#C084FC]/22"
        >
          Export BOM XLSX
        </button>
      </div>

      <button
        type="button"
        data-testid={EQUIP_TESTIDS.exportHandoffZip}
        onClick={handleExportHandoffZip}
        className="w-full rounded-xl border border-[#FF7849]/40 bg-[#FF7849]/14 px-2 py-1 text-[10px] font-semibold text-[#FF7849] transition hover:bg-[#FF7849]/24"
      >
        Export Handoff ZIP
      </button>

      <p
        data-testid={EQUIP_TESTIDS.disclaimer}
        className="rounded-xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-2 py-1 text-[10px] leading-snug text-[#FEF08A]"
      >
        {inv.disclaimer}
      </p>
    </div>
  );
};
