import { resolveStageDatum } from './datum';
import {
  computePowerAndNetworkSummary,
  evaluateLedWallGroup,
  summarizeAtmosphereDevices,
  validateDmxPatch,
} from './equipmentP0';
import { simulateStageLightingScenario } from './lighting';
import { collectProjectQualityWarnings } from './qualityWarnings';
import { auditSignalChain, resolveRackPosition, synthesizeAvRigForProject } from './signalChain';
import type { VeldLuxProject } from './types';
import type { EquipmentInventory } from './equipment';
import type { BomQcReport } from './bomQc';

/**
 * A04 equipment P0 — slice 7 (a): A4 rider document (F-11, pure core).
 *
 * Renders the rider (technical rider summary) as plain text suitable for the
 * A4 print handoff. Every value traces to the project snapshot, the inventory
 * contract or the BOM QC report — nothing is invented, unknown stays Unknown,
 * irrelevant stays N/A. Scale status is surfaced verbatim from the venue
 * calibration gate: an unverified venue is explicitly reported as
 * "NOT VERIFIED", never as verified. All numbers are planning estimates, not
 * measured field results.
 */

export interface RiderDocMeta {
  /** Human-readable project label (never contains secrets). */
  projectName: string;
  /** ISO date the snapshot was taken (YYYY-MM-DD). */
  snapshotDate: string;
  /** Short revision identifier for traceability across exported documents. */
  revision: string;
}

const NA = 'N/A';
const UNKNOWN = 'Unknown';

const fmtM = (v: number | undefined | null): string =>
  typeof v !== 'number' || !Number.isFinite(v) ? UNKNOWN : `${v.toFixed(2)} m`;

/**
 * Builds the A4 rider summary text. Deterministic for a given
 * (project, inventory, qc, meta) tuple so exports are revision-comparable.
 */
export function riderToText(
  project: VeldLuxProject,
  inventory: EquipmentInventory,
  qc: BomQcReport | null,
  meta: RiderDocMeta,
): string {
  const venue = project.venue;
  const bounds = venue.bounds;
  const sizeX = fmtM(bounds.max.x - bounds.min.x);
  const sizeY = fmtM(bounds.max.y - bounds.min.y);
  const sizeZ = fmtM(bounds.max.z - bounds.min.z);

  const scaleVerified =
    venue.scaleVerified === true
      ? 'YES (operator confirmed 1:1 meter scale)'
      : venue.scaleVerified === false
        ? 'NOT VERIFIED'
        : UNKNOWN;

  const qLines: string[] = [];
  if (qc && qc.lines.length > 0) {
    for (const l of qc.lines) {
      const range =
        l.throwRange === null
          ? UNKNOWN
          : `${l.throwRange.min.toFixed(2)}..${l.throwRange.max.toFixed(2)}`;
      qLines.push(
        `- ${l.label}: spec ${l.spec}, lens ${l.lens}, throw ${l.throwRatio.toFixed(2)} (window ${range}), status ${l.status}`,
      );
    }
    qLines.push(`- QC totals: ${qc.okCount} ok, ${qc.issueCount} issues`);
    qLines.push(`- QC disclaimer: ${qc.disclaimer}`);
  } else {
    qLines.push(`- QC report: ${NA} (not generated for this snapshot)`);
  }

  const invLines: string[] = [];
  if (inventory.lines.length === 0) {
    invLines.push('- (no equipment placed in this snapshot)');
  } else {
    for (const l of inventory.lines) {
      const lumens = l.totalLumens === null ? NA : String(l.totalLumens);
      const priceSuffix =
        typeof l.totalPriceIdr === 'number' && l.priceLabel
          ? `, est. ${l.priceLabel} x${l.count}`
          : '';
      invLines.push(
        `- ${l.category} ${l.label} x${l.count} — power ${l.totalPowerWatts} W, lumens ${lumens}, provenance ${l.provenance}${priceSuffix}`,
      );
    }
    invLines.push(
      `- totals: projectors ${inventory.projectorCount}, fixtures ${inventory.fixtureCount}, total power ${inventory.totalPowerWatts} W (estimated)`,
    );
    if (typeof inventory.estimatedBudgetIdr === 'number') {
      invLines.push(
        `- estimated budget (quoted items only): Rp ${Math.round(inventory.estimatedBudgetIdr).toLocaleString('en-US')} (${inventory.pricedLineCount ?? 0} priced, ${inventory.unpricedLineCount ?? 0} unpriced)`,
      );
    }
  }

  const datum = resolveStageDatum(project);
  const p0Power = computePowerAndNetworkSummary(
    project.projectors,
    project.fixtures,
    project.ledWalls ?? [],
  );
  const dmx = validateDmxPatch(project.fixtures);
  const atmo = summarizeAtmosphereDevices(project.fixtures);
  const lightSim = simulateStageLightingScenario(project.fixtures, project.venue);
  const ledEvals = (project.ledWalls ?? []).map((w) => evaluateLedWallGroup(w));
  const activeRig =
    project.avRig ??
    (project.projectors.length > 0 ? synthesizeAvRigForProject(project, 'mediaserver-gpu') : undefined);
  const rackPos = resolveRackPosition(project);
  const signalAudit = auditSignalChain(project, activeRig);
  const qualityWarnings = collectProjectQualityWarnings(project, inventory, signalAudit);
  const qualityLines: string[] =
    qualityWarnings.length === 0
      ? ['- None reported.']
      : qualityWarnings.map((w) => `- [${w.category}] (${w.badge}) ${w.message}`);
  const routingLines: string[] = activeRig
    ? [
        `- topology method: ${activeRig.method} (power control: ${activeRig.powerControl}, locked: ${Boolean(activeRig.locked)})`,
        `- AV rack origin (1:1 m): (${rackPos.x.toFixed(1)}, ${rackPos.y.toFixed(1)}, ${rackPos.z.toFixed(1)}) m`,
        `- nodes: ${activeRig.nodes.length} | links: video=${signalAudit.summary.videoLinkCount} [solid], audio=${activeRig.links.filter((l) => l.signal === 'audio').length} [dashed], control=${signalAudit.summary.controlLinkCount} [dotted], sync=${signalAudit.summary.syncLinkCount} [dash-dot]`,
        `- cable assumptions: ${signalAudit.cableAssumptions ?? 'Manhattan + 1.2x slack + 1.5 m loop'}`,
        ...activeRig.links.slice(0, 12).map(
          (l) =>
            `  * [${l.signal}] ${l.fromNodeId} (${l.connectorFrom}) -> ${l.toNodeId} (${l.connectorTo}) · ${l.lengthM.toFixed(1)} m`,
        ),
        ...(activeRig.links.length > 12
          ? [`  * ... +${activeRig.links.length - 12} more link(s) (see interactive SVG export)`]
          : []),
      ]
    : [`- AV signal rig: ${NA} (no projectors or persisted AV rig in snapshot)`];

  const lines: string[] = [
    '# VeldLux A4 rider (technical rider summary)',
    '',
    `- project: ${project.name}`,
    `- project id: ${project.id}`,
    `- revision: ${meta.revision}`,
    `- snapshot date: ${meta.snapshotDate}`,
    '',
    '## Stage Datum & Units',
    '',
    `- datum label: ${datum.label}`,
    `- datum origin (world 1:1 Y-up m): (${datum.originM.x.toFixed(2)}, ${datum.originM.y.toFixed(2)}, ${datum.originM.z.toFixed(2)}) m`,
    `- display unit: ${datum.displayUnit}`,
    '',
    '## Venue (1:1 meters)',
    '',
    `- venue name: ${venue.name}`,
    `- source file: ${venue.fileName}`,
    `- source unit: ${venue.sourceUnit} (scale factor ${venue.scaleFactor} applied, 1 unit = 1 m)`,
    `- size (X x Y x Z): ${sizeX} x ${sizeY} x ${sizeZ}`,
    `- reflectance: ${venue.reflectance}`,
    `- screen gain: ${venue.screenGain ?? UNKNOWN}`,
    `- scale verified: ${scaleVerified}`,
    `- scale reference: ${venue.scaleReference ?? UNKNOWN}`,
    `- walkable floor zones: ${venue.floorZones && venue.floorZones.length > 0 ? String(venue.floorZones.length) : NA}`,
    '',
    '## Equipment (estimated)',
    '',
    ...invLines,
    `- DMX universes: ${inventory.dmxUniverses.length === 0 ? NA : inventory.dmxUniverses.join(', ')}`,
    `- inventory disclaimer: ${inventory.disclaimer}`,
    '',
    '## Equipment P0 Summary (planning estimates)',
    '',
    `- installed load: ${p0Power.installedLoadW} W`,
    `- operating load: ${p0Power.operatingLoadW} W`,
    `- unknown-power devices: ${p0Power.unknownLoadCount}`,
    `- recommended with +${p0Power.headroomPct}% headroom: ${p0Power.recommendedWithHeadroomW} W (${p0Power.disclaimer})`,
    `- DMX patch: ${dmx.entries.length} patched, ${dmx.errors.length} error(s), ${dmx.warnings.length} unpatched warning(s)`,
    `- IP network endpoints: ${p0Power.network.ipDeviceCount}`,
    `- LED walls: ${ledEvals.length === 0 ? NA : ledEvals.map((l) => `${l.name} (${l.cabinetCount} cabinets, ${l.totalRes ? `${l.totalRes.w}x${l.totalRes.h}` : UNKNOWN}, max ${l.powerWattsMax.value ?? UNKNOWN} W)`).join('; ')}`,
    `- fog/haze planning notes: ${atmo.count === 0 ? NA : `${atmo.count} unit(s) — ${atmo.planningNote}`}`,
    `- stage lighting analytical cones: ${lightSim.results.length} fixture(s) (${lightSim.provenance})`,
    '',
    '## Projector QC (planning estimates)',
    '',
    ...qLines,
    '',
    '## AV Signal Chain Routing',
    '',
    ...routingLines,
    '',
    '## Quality & Sourcing Warnings',
    '',
    ...qualityLines,
    '',
    '## Assumptions',
    '',
    '- Ambient light assumption is part of the project snapshot; photometric values depend on it.',
    '- All power/lumen values are estimated from the in-repo catalog or engineering defaults.',
    '- Scale, placement and photometrics must be validated on site before rigging or show decisions.',
    '- All values in this rider are estimated, not measured field results.',
    '',
  ];

  return lines.join('\n');
}
