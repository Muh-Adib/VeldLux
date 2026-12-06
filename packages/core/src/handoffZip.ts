import type { VeldLuxProject } from './types';
import type { EquipmentInventory } from './equipment';
import type { BomCsvMeta } from './bomExport';
import type { BomQcReport } from './bomQc';
import { inventoryToCsv } from './bomExport';
import { inventoryToXlsx } from './bomXlsx';
import { buildZip, type ZipEntry } from './zipStore';
import { exportFlxJson } from './store';
import { riderToText } from './riderDoc';
import { planToSvg } from './planDoc';

/**
 * A04 equipment P0 — slice 6: offline ZIP handoff package (F-11, pure core).
 *
 * Bundles the revision-consistent handoff documents (editable project JSON,
 * BOM CSV, BOM XLSX) with a generated MANIFEST.md into one deterministic ZIP.
 * Everything traces to the approved project snapshot and inventory contract:
 * nothing invented, unknown fields stay Unknown, irrelevant stay N/A, and the
 * manifest embeds the estimated-only disclaimer so the package can never be
 * mistaken for measured field results.
 */

export interface HandoffPackageMeta {
  /** Human-readable project label (never contains secrets). */
  projectName: string;
  /** ISO date the snapshot was taken (YYYY-MM-DD). */
  snapshotDate: string;
  /** Short revision identifier for traceability across exported documents. */
  revision: string;
  /** Numeric project revision the exports were rendered from (traceability). */
  projectRevision?: number;
  /** UTC ISO timestamp string embedded verbatim in the manifest (deterministic input). */
  generatedAtIso: string;
}

export interface HandoffPackageInputs {
  project: VeldLuxProject;
  inventory: EquipmentInventory;
  meta: HandoffPackageMeta;
  /** BOM QC report to embed in the rider; null keeps QC vocabulary N/A. */
  qc?: BomQcReport | null;
}

export const HANDOFF_MANIFEST_NAME = 'MANIFEST.md';
export const HANDOFF_PROJECT_NAME = 'project.json';
export const HANDOFF_BOM_CSV_NAME = 'BOM.csv';
export const HANDOFF_BOM_XLSX_NAME = 'BOM.xlsx';
export const HANDOFF_RIDER_NAME = 'RIDER.txt';
export const HANDOFF_PLAN_NAME = 'PLAN-A3.svg';

export function handoffManifest(
  project: VeldLuxProject,
  inventory: EquipmentInventory,
  meta: HandoffPackageMeta,
): string {
  const lines: string[] = [
    '# VeldLux offline handoff package',
    '',
    `- project: ${project.name}`,
    `- project id: ${project.id}`,
    `- revision: ${meta.projectRevision ?? 'Unknown'}`,
    `- snapshot date: ${meta.snapshotDate}`,
    `- generated at: ${meta.generatedAtIso}`,
    '',
    '## Contents',
    '',
    `- \`${HANDOFF_PROJECT_NAME}\` — editable project snapshot (.flx.json compatible structure)`,
    `- \`${HANDOFF_BOM_CSV_NAME}\` — equipment BOM (CSV, estimated)`,
    `- \`${HANDOFF_BOM_XLSX_NAME}\` — equipment BOM (XLSX, estimated)`,
    `- \`${HANDOFF_RIDER_NAME}\` — A4 technical rider summary (text)`,
    `- \`${HANDOFF_PLAN_NAME}\` — A3 scaled plan drawing (SVG)`,
    '',
    '## Totals (estimated)',
    '',
    `- projectors: ${inventory.projectorCount}`,
    `- fixtures: ${inventory.fixtureCount}`,
    `- total power (W, estimated): ${inventory.totalPowerWatts}`,
    `- DMX universes: ${inventory.dmxUniverses.length === 0 ? 'N/A' : inventory.dmxUniverses.join(', ')}`,
    `- provenance: ${inventory.provenance}`,
    '',
    '## Asset Manifest',
    '',
    `- venue geometry: ${project.venue.fileName} (source: ${project.venue.modelUrl ?? 'embedded/procedural'})`,
    ...project.groups
      .filter((g) => g.mediaUrl || g.mediaName)
      .map(
        (g) =>
          `- group ${g.name} (${g.mediaKind ?? 'image'}): ${g.mediaName ?? 'unnamed'} -> ${g.mediaUrl ?? 'N/A'}`,
      ),
    '',
    `## Disclaimer`,
    '',
    inventory.disclaimer,
    '',
    'All values in this package are estimated, not measured field results.',
    'Scale, placement and photometrics must be validated on site before rigging or show decisions.',
    '',
  ];
  return lines.join('\n');
}

/**
 * Builds the deterministic offline handoff ZIP bytes for a project snapshot.
 * The manifest is generated first so it is always consistent with the bundled
 * documents; the entry order is fixed for revision-comparable archives.
 */
export function buildHandoffZip(inputs: HandoffPackageInputs): Uint8Array {
  const { project, inventory, meta } = inputs;

  const exported = exportFlxJson(project);
  // Deterministic output: the .flx export stamps `savedAt` from wall-clock,
  // which would make identical snapshots produce different archives. Replace
  // it with the explicit deterministic input timestamp.
  const flxJson = {
    ...exported,
    savedAt: meta.generatedAtIso,
  } as Record<string, unknown>;

  const projectJsonBytes = new TextEncoder().encode(
    JSON.stringify(flxJson, null, 2),
  );
  const csvBytes = new TextEncoder().encode(inventoryToCsv(inventory, meta));
  const xlsxBytes = inventoryToXlsx(inventory, meta);
  const manifestBytes = new TextEncoder().encode(
    handoffManifest(project, inventory, meta),
  );

  const qc = inputs.qc ?? null;
  const riderBytes = new TextEncoder().encode(
    riderToText(project, inventory, qc, {
      projectName: meta.projectName,
      snapshotDate: meta.snapshotDate,
      revision: meta.revision,
    }),
  );
  const planBytes = new TextEncoder().encode(
    planToSvg(project, {
      projectName: meta.projectName,
      snapshotDate: meta.snapshotDate,
      revision: meta.revision,
    }),
  );

  const entries: ZipEntry[] = [
    { name: HANDOFF_MANIFEST_NAME, data: manifestBytes },
    { name: HANDOFF_PROJECT_NAME, data: projectJsonBytes },
    { name: HANDOFF_BOM_CSV_NAME, data: csvBytes },
    { name: HANDOFF_BOM_XLSX_NAME, data: xlsxBytes },
    { name: HANDOFF_RIDER_NAME, data: riderBytes },
    { name: HANDOFF_PLAN_NAME, data: planBytes },
  ];

  return buildZip(entries);
}

/**
 * Reads an uncompressed (STORE method = 0) VeldLux handoff ZIP built by `buildHandoffZip`
 * and parses the embedded `project.json` snapshot for offline reopen validation.
 */
export function extractHandoffProjectSnapshot(zipBytes: Uint8Array): Record<string, unknown> | null {
  const u16 = (o: number) => zipBytes[o] | (zipBytes[o + 1] << 8);
  const u32 = (o: number) =>
    (zipBytes[o] | (zipBytes[o + 1] << 8) | (zipBytes[o + 2] << 16) | zipBytes[o + 3] * 0x1000000) >>> 0;

  let offset = 0;
  while (offset + 30 <= zipBytes.length) {
    if (u32(offset) !== 0x04034b50) break;
    const method = u16(offset + 8);
    const compSize = u32(offset + 18);
    const nameLen = u16(offset + 26);
    const extraLen = u16(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (nameStart + nameLen > zipBytes.length || dataStart + compSize > zipBytes.length) {
      return null;
    }
    const name = new TextDecoder().decode(zipBytes.slice(nameStart, nameStart + nameLen));
    if (name === HANDOFF_PROJECT_NAME && method === 0) {
      try {
        const jsonText = new TextDecoder().decode(zipBytes.slice(dataStart, dataStart + compSize));
        return JSON.parse(jsonText) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    offset = dataStart + compSize;
  }
  return null;
}
