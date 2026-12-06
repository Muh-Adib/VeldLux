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
  v === undefined || v === null ? UNKNOWN : `${v.toFixed(2)} m`;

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
      invLines.push(
        `- ${l.category} ${l.label} x${l.count} — power ${l.totalPowerWatts} W, lumens ${lumens}, provenance ${l.provenance}`,
      );
    }
    invLines.push(
      `- totals: projectors ${inventory.projectorCount}, fixtures ${inventory.fixtureCount}, total power ${inventory.totalPowerWatts} W (estimated)`,
    );
  }

  const lines: string[] = [
    '# VeldLux A4 rider (technical rider summary)',
    '',
    `- project: ${project.name}`,
    `- project id: ${project.id}`,
    `- revision: ${meta.revision}`,
    `- snapshot date: ${meta.snapshotDate}`,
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
    '## Projector QC (planning estimates)',
    '',
    ...qLines,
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
