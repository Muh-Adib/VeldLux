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
  auditProductionRig,
  auditAudioChain,
  auditSensorCoverage,
  auditSignalChain,
  AVOIP_CATALOG,
  buildHandoffZip,
  buildProjectInventory,
  CABLE_CATALOG,
  collectProjectQualityWarnings,
  computeBomQc,
  computePowerAndNetworkSummary,
  CONTROL_DEVICE_CATALOG,
  diffAvRig,
  DISPLAY_CONTROLLER_CATALOG,
  INFRASTRUCTURE_METHOD_LABELS,
  inventoryToCsv,
  MEDIA_SERVER_CATALOG,
  POWER_CONTROL_LABELS,
  renderSignalChainDiagramSvg,
  resolveRackPosition,
  sampleAcousticSplGrid,
  simulateStageLightingScenario,
  summarizeAudienceZoneAcoustics,
  SWITCH_CATALOG,
  synthesizeAvRigForProject,
  validateDmxPatch,
  type AvRigLink,
  type AvRigNode,
  type EquipmentInventoryLine,
  type InfrastructureMethod,
  type PowerControlMethod,
  type Vec3,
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
  onSetInfrastructureMethod?: (method: InfrastructureMethod, powerControl?: PowerControlMethod) => void;
  onSetRackPosition?: (position: Vec3 | undefined) => void;
  onSetAvRigLocked?: (locked: boolean) => void;
  onUpdateAvRigNode?: (nodeId: string, patch: Partial<Pick<AvRigNode, 'label' | 'specId' | 'ipAddress' | 'pjlinkEnabled'>>) => void;
  onUpdateAvRigLink?: (linkId: string, patch: Partial<Pick<AvRigLink, 'cableSpecId' | 'lengthM'>>) => void;
  onSelectObject?: (id: string | null) => void;
}> = ({
  fixtures,
  projectors,
  project,
  revision,
  onSetInfrastructureMethod,
  onSetRackPosition,
  onSetAvRigLocked,
  onUpdateAvRigNode,
  onUpdateAvRigLink,
  onSelectObject,
}) => {
  const effectiveRevision = revision ?? `r${project.revision ?? 1}`;
  const inv = buildProjectInventory({
    ...project,
    fixtures: fixtures as never,
    projectors: projectors as never,
  });
  const dmx = validateDmxPatch(project.fixtures);
  const powerNet = computePowerAndNetworkSummary(
    project.projectors,
    project.fixtures,
    project.ledWalls ?? [],
  );
  const lightSim = simulateStageLightingScenario(project.fixtures, project.venue);
  const signalAudit = auditSignalChain(project);
  const hasAudioSpeakers = project.fixtures.some((f) => f.kind === 'speaker');
  const acousticReport =
    hasAudioSpeakers || project.heatmapMode === 'spl' ? sampleAcousticSplGrid(project) : null;
  const audioAudit =
    hasAudioSpeakers || project.heatmapMode === 'spl' ? auditAudioChain(project) : null;
  const sensorAudit =
    (project.sensors?.length ?? 0) > 0 ? auditSensorCoverage(project) : null;
  const zoneAcoustics =
    acousticReport && ((project.audienceZones?.length ?? 0) > 0 || (project.audienceTestPoints?.length ?? 0) > 0)
      ? summarizeAudienceZoneAcoustics(project)
      : null;
  const activeMethod: InfrastructureMethod = project.avRig?.method ?? signalAudit.method;
  const activePowerControl: PowerControlMethod = project.avRig?.powerControl ?? signalAudit.powerControl;
  const rackPos = resolveRackPosition(project);
  const rigLocked = Boolean(project.avRig?.locked);
  const [rigEditorOpen, setRigEditorOpen] = React.useState(false);
  const [diagramOpen, setDiagramOpen] = React.useState(false);
  const [diagramZoom, setDiagramZoom] = React.useState(1);
  const [diagramPan, setDiagramPan] = React.useState({ x: 0, y: 0 });
  const [selectedRigNodeId, setSelectedRigNodeId] = React.useState<string | null>(null);
  const [warningFilter, setWarningFilter] = React.useState<'all' | 'optics' | 'sourcing' | 'signal'>('all');
  const qualityWarnings = React.useMemo(
    () => collectProjectQualityWarnings(project, inv, signalAudit),
    [project, inv, signalAudit],
  );
  const filteredWarnings = React.useMemo(
    () =>
      warningFilter === 'all'
        ? qualityWarnings
        : qualityWarnings.filter((w) => w.group === warningFilter),
    [qualityWarnings, warningFilter],
  );
  const effectiveRig = React.useMemo(
    () =>
      project.avRig ??
      synthesizeAvRigForProject(project, activeMethod, { powerControl: activePowerControl }),
    [project, activeMethod, activePowerControl],
  );
  const rigDiff = React.useMemo(() => {
    if (!project.avRig) return null;
    const baseline = synthesizeAvRigForProject(project, activeMethod, {
      powerControl: activePowerControl,
    });
    return diffAvRig(project.avRig, baseline);
  }, [project, activeMethod, activePowerControl]);
  const editableNodes = React.useMemo(
    () =>
      effectiveRig.nodes.filter(
        (n) => n.category !== 'projector-endpoint' && n.category !== 'sensor-endpoint' && n.category !== 'audio-endpoint',
      ),
    [effectiveRig.nodes],
  );
  const diagramSvg = React.useMemo(
    () => (diagramOpen ? renderSignalChainDiagramSvg(effectiveRig, project) : ''),
    [diagramOpen, effectiveRig, project],
  );
  const handleDownloadDiagramSvg = () => {
    const svg = renderSignalChainDiagramSvg(effectiveRig, project);
    download(svg, `signal-chain-${effectiveRevision}.svg`, 'image/svg+xml;charset=utf-8');
  };
  const handleDownloadDiagramPng = () => {
    const svg = renderSignalChainDiagramSvg(effectiveRig, project);
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 1840;
      canvas.height = img.height || 640;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) {
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = `signal-chain-${effectiveRevision}.png`;
            a.click();
            URL.revokeObjectURL(pngUrl);
          }
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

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
                  {l.singleSource && (
                    <span
                      data-testid={`equip-single-source-${l.key}`}
                      className="rounded bg-[#C084FC]/14 px-1 py-px text-[9px] text-[#E9D5FF]"
                    >
                      1 sumber
                    </span>
                  )}
                  {l.hasStaleQuotes && (
                    <span
                      data-testid={`equip-stale-quote-${l.key}`}
                      className="rounded bg-[#FB7185]/14 px-1 py-px text-[9px] text-[#FDA4AF]"
                    >
                      Perlu dicek ulang &gt;30h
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

      {qualityWarnings.length > 0 && (
        <div
          data-testid="quality-warnings-section"
          className="space-y-1.5 rounded-xl border border-[#FACC15]/25 bg-[#15171C]/90 px-2.5 py-2 text-[10px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="font-semibold uppercase tracking-wider text-[#FEF08A]">
              Quality &amp; Sourcing ({qualityWarnings.length})
            </span>
            <div className="flex items-center gap-1 text-[9px]">
              {(['all', 'optics', 'sourcing', 'signal'] as const).map((grp) => (
                <button
                  key={grp}
                  type="button"
                  data-testid={`quality-filter-${grp}`}
                  onClick={() => setWarningFilter(grp)}
                  className={`rounded px-1.5 py-0.5 capitalize ${
                    warningFilter === grp
                      ? 'bg-[#FACC15]/25 text-[#FEF08A]'
                      : 'bg-[#0C0D10] text-[#A6ABB8] hover:text-[#F5F6FA]'
                  }`}
                >
                  {grp}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-32 space-y-1 overflow-y-auto">
            {filteredWarnings.map((w) => (
              <div
                key={w.id}
                data-testid={`quality-warning-${w.category}`}
                className="flex items-start gap-1.5 rounded bg-[#0C0D10] px-1.5 py-1 text-[9px] text-[#A6ABB8]"
              >
                <span
                  className={`shrink-0 rounded px-1 py-px font-mono font-medium ${
                    w.severity === 'error'
                      ? 'bg-[#FB7185]/20 text-[#FDA4AF]'
                      : w.severity === 'warning'
                        ? 'bg-[#FACC15]/15 text-[#FEF08A]'
                        : 'bg-[#C084FC]/18 text-[#E9D5FF]'
                  }`}
                >
                  {w.badge}
                </span>
                <span className="leading-snug">{w.message}</span>
              </div>
            ))}
          </div>
        </div>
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

      <div
        data-testid="av-signal-chain-section"
        className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#15171C]/90 px-2.5 py-2 text-[10px] text-[#F5F6FA]"
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold uppercase tracking-wider text-[#A6ABB8]">
            AV Signal Chain
          </span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
              signalAudit.errorCount > 0
                ? 'bg-[#FB7185]/15 text-[#FB7185]'
                : signalAudit.warningCount > 0
                  ? 'bg-[#FACC15]/15 text-[#FACC15]'
                  : 'bg-[#2EE6A6]/15 text-[#2EE6A6]'
            }`}
          >
            {signalAudit.summary.circuits220v16a}× 16A MCB · {signalAudit.errorCount}E/{signalAudit.warningCount}W
          </span>
        </div>
        <select
          data-testid="av-signal-chain-method"
          aria-label="AV infrastructure topology"
          value={activeMethod}
          onChange={(e) => onSetInfrastructureMethod?.(e.target.value as InfrastructureMethod, activePowerControl)}
          disabled={!onSetInfrastructureMethod || rigLocked}
          className="w-full rounded-lg border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-[10px] text-[#F5F6FA] outline-none focus:border-[#FF7849]/60 disabled:opacity-55"
        >
          {(Object.keys(INFRASTRUCTURE_METHOD_LABELS) as InfrastructureMethod[]).map((m) => (
            <option key={m} value={m}>
              {INFRASTRUCTURE_METHOD_LABELS[m]}
            </option>
          ))}
        </select>
        <select
          data-testid="av-power-control-method"
          aria-label="Projector power control method"
          value={activePowerControl}
          onChange={(e) => onSetInfrastructureMethod?.(activeMethod, e.target.value as PowerControlMethod)}
          disabled={!onSetInfrastructureMethod}
          className="w-full rounded-lg border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-[10px] text-[#A6ABB8] outline-none focus:border-[#FF7849]/60"
        >
          {(Object.keys(POWER_CONTROL_LABELS) as PowerControlMethod[]).map((pm) => (
            <option key={pm} value={pm}>
              {POWER_CONTROL_LABELS[pm]}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1.5 font-mono text-[9px] text-[#A6ABB8]">
          <span className="rounded bg-[#0C0D10] px-1.5 py-0.5 text-[#67E8F9]">
            Video {signalAudit.summary.videoLinkCount}
          </span>
          <span className="rounded bg-[#0C0D10] px-1.5 py-0.5 text-[#C084FC]">
            Ctrl {signalAudit.summary.controlLinkCount}
          </span>
          <span className="rounded bg-[#0C0D10] px-1.5 py-0.5 text-[#2EE6A6]">
            Sync {signalAudit.summary.syncLinkCount}
          </span>
          <span className="rounded bg-[#0C0D10] px-1.5 py-0.5 text-[#FACC15]">
            {signalAudit.summary.estimatedBandwidthGbps} Gbps
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            {onSetAvRigLocked && (
              <button
                type="button"
                data-testid="av-rig-lock-toggle"
                onClick={() => onSetAvRigLocked(!rigLocked)}
                className={`rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                  rigLocked
                    ? 'border-[#FF7849]/50 bg-[#FF7849]/15 text-[#FF7849]'
                    : 'border-white/[0.12] bg-[#0C0D10] text-[#A6ABB8] hover:text-[#F5F6FA]'
                }`}
              >
                {rigLocked ? 'Locked Rig' : 'Lock Rig'}
              </button>
            )}
            <button
              type="button"
              data-testid="av-rig-editor-toggle"
              onClick={() => setRigEditorOpen((v) => !v)}
              className="rounded border border-white/[0.12] bg-[#0C0D10] px-1.5 py-0.5 text-[9px] text-[#67E8F9] hover:border-[#67E8F9]/45"
            >
              {rigEditorOpen ? 'Hide Rig Editor' : `Edit Rig (${editableNodes.length})`}
            </button>
            <button
              type="button"
              data-testid="av-rig-diagram-toggle"
              onClick={() => setDiagramOpen((v) => !v)}
              className="rounded border border-white/[0.12] bg-[#0C0D10] px-1.5 py-0.5 text-[9px] text-[#2EE6A6] hover:border-[#2EE6A6]/45"
            >
              {diagramOpen ? 'Hide Diagram' : 'Routing Diagram'}
            </button>
          </div>
          {rigDiff?.hasChanges && (
            <span
              data-testid="av-rig-diff-badge"
              className="rounded bg-[#C084FC]/18 px-1.5 py-0.5 font-mono text-[9px] text-[#E9D5FF]"
            >
              Diff: {rigDiff.changedNodes.length}N/{rigDiff.changedLinks.length}L
            </span>
          )}
        </div>
        {rigEditorOpen && (
          <div
            data-testid="av-rig-inline-editor"
            className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#0C0D10]/90 p-1.5"
          >
            {editableNodes.slice(0, 6).map((node) => {
              const catalog =
                node.category === 'media-server'
                  ? MEDIA_SERVER_CATALOG
                  : node.category === 'display-controller'
                    ? DISPLAY_CONTROLLER_CATALOG
                    : node.category === 'switch'
                      ? SWITCH_CATALOG
                      : node.category === 'control-device'
                        ? CONTROL_DEVICE_CATALOG
                        : AVOIP_CATALOG;
              const options = Object.values(catalog);
              return (
                <div key={node.id} className="flex items-center justify-between gap-1 text-[9px]">
                  <span className="truncate text-[#A6ABB8]" title={node.label}>
                    {node.label}
                  </span>
                  <select
                    aria-label={`Spec for ${node.label}`}
                    disabled={!onUpdateAvRigNode}
                    value={options.some((o) => o.id === node.specId) ? (node.specId ?? '') : ''}
                    onChange={(e) => onUpdateAvRigNode?.(node.id, { specId: e.target.value || undefined })}
                    className="max-w-[130px] rounded border border-white/[0.1] bg-[#15171C] px-1 py-0.5 text-[9px] text-[#F5F6FA]"
                  >
                    {!options.some((o) => o.id === node.specId) && node.specId && (
                      <option value="">{node.specId}</option>
                    )}
                    {options.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.brand} {opt.model}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
            {effectiveRig.links.slice(0, 4).map((lk) => {
              const cableOpts = Object.values(CABLE_CATALOG);
              return (
                <div key={lk.id} className="flex items-center justify-between gap-1 text-[9px] text-[#707584]">
                  <span className="truncate">
                    {lk.signal}: {lk.id} ({lk.lengthM}m)
                  </span>
                  <select
                    aria-label={`Cable for ${lk.id}`}
                    disabled={!onUpdateAvRigLink}
                    value={cableOpts.some((c) => c.id === lk.cableSpecId) ? (lk.cableSpecId ?? '') : ''}
                    onChange={(e) => onUpdateAvRigLink?.(lk.id, { cableSpecId: e.target.value || undefined })}
                    className="max-w-[130px] rounded border border-white/[0.1] bg-[#15171C] px-1 py-0.5 text-[9px] text-[#F5F6FA]"
                  >
                    {cableOpts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.model}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}
        {diagramOpen && (
          <div
            data-testid="av-routing-diagram-panel"
            className="space-y-1.5 rounded-lg border border-white/[0.1] bg-[#0C0D10] p-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-1 text-[9px]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Zoom out diagram"
                  onClick={() => setDiagramZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(1))))}
                  className="rounded border border-white/[0.12] px-1.5 py-0.5 text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  −
                </button>
                <span className="font-mono text-[#A6ABB8]">{Math.round(diagramZoom * 100)}%</span>
                <button
                  type="button"
                  aria-label="Zoom in diagram"
                  onClick={() => setDiagramZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))}
                  className="rounded border border-white/[0.12] px-1.5 py-0.5 text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  +
                </button>
                <button
                  type="button"
                  aria-label="Pan left"
                  onClick={() => setDiagramPan((p) => ({ ...p, x: p.x - 40 }))}
                  className="rounded border border-white/[0.12] px-1 py-0.5 text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Pan right"
                  onClick={() => setDiagramPan((p) => ({ ...p, x: p.x + 40 }))}
                  className="rounded border border-white/[0.12] px-1 py-0.5 text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  →
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiagramZoom(1);
                    setDiagramPan({ x: 0, y: 0 });
                  }}
                  className="rounded border border-white/[0.12] px-1 py-0.5 text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  Fit
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="download-diagram-svg"
                  onClick={handleDownloadDiagramSvg}
                  className="rounded border border-[#2EE6A6]/35 bg-[#2EE6A6]/10 px-1.5 py-0.5 text-[#2EE6A6]"
                >
                  SVG
                </button>
                <button
                  type="button"
                  data-testid="download-diagram-png"
                  onClick={handleDownloadDiagramPng}
                  className="rounded border border-[#67E8F9]/35 bg-[#67E8F9]/10 px-1.5 py-0.5 text-[#67E8F9]"
                >
                  PNG
                </button>
              </div>
            </div>
            <div
              className="max-h-56 overflow-auto rounded border border-white/[0.06] bg-[#0C0D10]"
              onClick={(e) => {
                const targetEl = (e.target as HTMLElement | null)?.closest?.('[data-node-id]') as HTMLElement | null;
                if (!targetEl) return;
                const nodeId = targetEl.getAttribute('data-node-id');
                const refId = targetEl.getAttribute('data-ref-entity-id');
                if (nodeId) setSelectedRigNodeId(nodeId);
                if (refId && onSelectObject) onSelectObject(refId);
              }}
            >
              <div
                style={{
                  transform: `translate(${diagramPan.x}px, ${diagramPan.y}px) scale(${diagramZoom})`,
                  transformOrigin: 'top left',
                }}
                dangerouslySetInnerHTML={{ __html: diagramSvg }}
              />
            </div>
            {selectedRigNodeId && (
              <div className="font-mono text-[9px] text-[#67E8F9]">
                Node: {effectiveRig.nodes.find((n) => n.id === selectedRigNodeId)?.label ?? selectedRigNodeId}
              </div>
            )}
          </div>
        )}
        {signalAudit.findings.slice(0, 3).map((f) => (
          <div
            key={f.id}
            className={`rounded-md px-1.5 py-1 text-[9px] leading-snug ${
              f.severity === 'error'
                ? 'bg-[#FB7185]/12 text-[#FDA4AF]'
                : f.severity === 'warning'
                  ? 'bg-[#FACC15]/10 text-[#FEF08A]'
                  : 'bg-[#0C0D10] text-[#A6ABB8]'
            }`}
          >
            {f.message}
          </div>
        ))}
        <div
          data-testid="av-rack-position-controls"
          className="space-y-1 rounded-lg border border-white/[0.06] bg-[#0C0D10]/80 p-1.5"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-[#A6ABB8]">
              AV Rack Origin (m) {project.rackPosition ? '· Custom' : '· Corner Default'}
            </span>
            <div className="flex items-center gap-1">
              {onSelectObject && (
                <button
                  type="button"
                  data-testid="select-av-rack-3d"
                  onClick={() => onSelectObject('__av_rack__')}
                  className="rounded border border-[#67E8F9]/35 bg-[#67E8F9]/10 px-1.5 py-0.5 text-[9px] text-[#67E8F9] hover:bg-[#67E8F9]/20"
                >
                  Select 3D
                </button>
              )}
              {project.rackPosition && onSetRackPosition && (
                <button
                  type="button"
                  data-testid="reset-av-rack-pos"
                  onClick={() => onSetRackPosition(undefined)}
                  className="rounded border border-white/[0.12] px-1.5 py-0.5 text-[9px] text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis} className="block">
                <span className="text-[8px] uppercase text-[#707584]">{axis}</span>
                <input
                  type="number"
                  step={0.5}
                  aria-label={`AV Rack ${axis.toUpperCase()} (m)`}
                  data-testid={`av-rack-${axis}`}
                  disabled={!onSetRackPosition}
                  value={Number(rackPos[axis].toFixed(2))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v) || !onSetRackPosition) return;
                    onSetRackPosition({ ...rackPos, [axis]: v });
                  }}
                  className="w-full rounded border border-white/[0.1] bg-[#15171C] px-1 py-0.5 font-mono text-[10px] text-[#F5F6FA] disabled:opacity-50"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      {acousticReport && audioAudit && (
        <div
          data-testid="acoustic-spl-section"
          className="space-y-1 rounded-xl border border-white/[0.08] bg-[#15171C]/90 px-2.5 py-2 text-[10px] text-[#F5F6FA]"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-[#A6ABB8]">
              Acoustics & SPL
            </span>
            <span className="font-mono text-[9px] text-[#2EE6A6]">
              {acousticReport.activeSpeakerCount} spk · {audioAudit.totalAudioPowerWatts} W
            </span>
          </div>
          {acousticReport.avgSplDb !== null ? (
            <div className="flex justify-between font-mono text-[10px] text-[#F5F6FA]">
              <span>
                {acousticReport.minSplDb}–{acousticReport.maxSplDb} dB (avg {acousticReport.avgSplDb})
              </span>
              <span className="text-[#67E8F9]">{acousticReport.targetCoveragePct}% ≥85dB</span>
            </div>
          ) : (
            <div className="text-[9px] text-[#707584]">
              Add powered audio speakers to simulate direct-field SPL.
            </div>
          )}
          <div className="text-[9px] text-[#707584]">
            {acousticReport.limitations[0]}
          </div>
          {zoneAcoustics && (
            <div className="space-y-0.5 border-t border-white/[0.06] pt-1 font-mono text-[9px] text-[#A6ABB8]">
              {zoneAcoustics.zones.map((z) => (
                <div key={z.zoneId} className="flex justify-between">
                  <span className="truncate">{z.name}</span>
                  <span className="text-[#2EE6A6]">
                    {z.avgSplDb !== null
                      ? `${z.minSplDb}–${z.maxSplDb} dB · HR ${z.minHeadroomDb ?? '?'} dB`
                      : 'No spk'}
                  </span>
                </div>
              ))}
              {zoneAcoustics.testPoints.map((tp) => (
                <div key={tp.id} className="flex justify-between text-[#67E8F9]">
                  <span className="truncate">📍 {tp.name}</span>
                  <span>{tp.splDb !== null ? `${tp.splDb} dB` : '—'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sensorAudit && (
        <div
          data-testid="sensor-coverage-section"
          className="space-y-1 rounded-xl border border-white/[0.08] bg-[#15171C]/90 px-2.5 py-2 text-[10px] text-[#F5F6FA]"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold uppercase tracking-wider text-[#A6ABB8]">
              3D Sensors & Occlusion
            </span>
            <span className="font-mono text-[9px] text-[#67E8F9]">
              {sensorAudit.activeSensorCount}/{sensorAudit.sensorCount} on · {sensorAudit.combinedCoveragePct}%
            </span>
          </div>
          <div className="text-[9px] text-[#707584]">
            {sensorAudit.blindSpotCount} blind · {sensorAudit.overlapPct}% overlap ·{' '}
            {sensorAudit.calibrationTasks.length} calib task(s) · {sensorAudit.findings.length} finding(s)
          </div>
        </div>
      )}

      
      {/* Panel Rig Produksi Ringkas */}
      {(() => {
        const rigReport = auditProductionRig(project);
        return (
          <div
            data-testid="production-rig-summary-section"
            className="space-y-2 rounded-xl border border-white/[0.08] bg-[#15171C]/90 px-2.5 py-2 text-[10px] text-[#F5F6FA]"
          >
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1">
              <span className="font-semibold uppercase tracking-wider text-cyan-400">
                Rig Produksi (DMX & Electrical Power)
              </span>
              <span className="font-mono text-[9px] text-slate-400">
                {rigReport.segments.length} Univ · {rigReport.circuits.length} Sirkuit
              </span>
            </div>

            <div className="space-y-1">
              <div className="font-semibold text-slate-300 text-[9.5px]">Ringkasan DMX Universe:</div>
              {rigReport.segments.length === 0 ? (
                <div className="text-[9px] text-slate-500 italic">Belum ada universe terkonfigurasi.</div>
              ) : (
                rigReport.segments.map((seg, i) => (
                  <div key={i} className="flex items-center justify-between font-mono text-[9px] bg-[#101216] px-2 py-1 rounded">
                    <span className="text-cyan-300">Univ {seg.universe}</span>
                    <span>Alamat: {seg.unitLoads}/512</span>
                    <span>Beban: {seg.receiverIds.length}/32 unit</span>
                    <span className={seg.terminated ? "text-emerald-400" : "text-amber-400"}>
                      {seg.terminated ? "120Ω Terminated" : "No Terminator"}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1 pt-1 border-t border-white/[0.06]">
              <div className="font-semibold text-slate-300 text-[9.5px]">Ringkasan Sirkuit Daya:</div>
              {rigReport.circuits.length === 0 ? (
                <div className="text-[9px] text-slate-500 italic">Belum ada sirkuit terkonfigurasi.</div>
              ) : (
                rigReport.circuits.map((circ, i) => (
                  <div key={i} className="flex items-center justify-between font-mono text-[9px] bg-[#101216] px-2 py-1 rounded">
                    <span className="text-amber-300">Sirkuit {circ.distroId} ({circ.phase})</span>
                    <span>Beban: {circ.loadA.toFixed(1)}A / {circ.breakerA}A</span>
                    <span className={circ.loadA > circ.breakerA ? "text-rose-400 font-bold" : "text-emerald-400"}>
                      {circ.loadA > circ.breakerA ? "OVERLOAD" : "OK"}
                    </span>
                  </div>
                ))
              )}
            </div>

            {rigReport.findings.length > 0 && (
              <div className="pt-1 border-t border-white/[0.06] space-y-1">
                <div className="font-semibold text-amber-400 text-[9.5px]">
                  Temuan Validation Rig ({rigReport.findings.length}):
                </div>
                {rigReport.findings.slice(0, 3).map((f) => (
                  <div
                    key={f.id}
                    className={`p-1.5 rounded text-[9px] ${
                      f.severity === "error" ? "bg-rose-500/10 text-rose-300" : "bg-amber-500/10 text-amber-300"
                    }`}
                  >
                    {f.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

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
