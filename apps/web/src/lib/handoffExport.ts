/**
 * Thin UI adapter for A04/F-11 engineering handoff exports.
 *
 * Zero business logic here: all aggregation, QC cross-checks, XLSX/TXT/SVG
 * serialization, and deterministic ZIP packaging live in `@veldlux/core`.
 */
import {
  buildHandoffZip,
  computeBomQc,
  computeEquipmentInventory,
  inventoryToXlsx,
  planToPdf,
  planToSvg,
  riderToPdf,
  riderToText,
  type VeldLuxProject,
} from '@veldlux/core';

export interface ProjectHandoffArtifacts {
  revision: string;
  snapshotDate: string;
  xlsxBytes: Uint8Array;
  riderText: string;
  planSvg: string;
  zipBytes: Uint8Array;
}

function makeMeta(project: VeldLuxProject, nowIso: string) {
  const revision = `r${project.revision ?? 1}`;
  return {
    projectName: project.name,
    snapshotDate: nowIso.slice(0, 10),
    revision,
    projectRevision: project.revision,
    generatedAtIso: nowIso,
  };
}

export function exportBomXlsxBytes(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
): { revision: string; xlsxBytes: Uint8Array } {
  const meta = makeMeta(project, nowIso);
  const inventory = computeEquipmentInventory(project.fixtures, project.projectors);
  return { revision: meta.revision, xlsxBytes: inventoryToXlsx(inventory, meta) };
}

export function exportRiderText(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
): { revision: string; riderText: string } {
  const meta = makeMeta(project, nowIso);
  const inventory = computeEquipmentInventory(project.fixtures, project.projectors);
  const qc = computeBomQc(project.projectors, project.venue);
  return { revision: meta.revision, riderText: riderToText(project, inventory, qc, meta) };
}

export function exportPlanSvg(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
  options?: { printScale?: number },
): { revision: string; planSvg: string } {
  const meta = makeMeta(project, nowIso);
  return { revision: meta.revision, planSvg: planToSvg(project, meta, options) };
}

export function exportHandoffZipBytes(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
  options?: { printScale?: number },
): { revision: string; zipBytes: Uint8Array } {
  const meta = makeMeta(project, nowIso);
  const inventory = computeEquipmentInventory(project.fixtures, project.projectors);
  const qc = computeBomQc(project.projectors, project.venue);
  return {
    revision: meta.revision,
    zipBytes: buildHandoffZip({ project, inventory, meta, qc, printScale: options?.printScale }),
  };
}

export function buildProjectHandoffArtifacts(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
): ProjectHandoffArtifacts {
  const meta = makeMeta(project, nowIso);
  const inventory = computeEquipmentInventory(project.fixtures, project.projectors);
  const qc = computeBomQc(project.projectors, project.venue);

  return {
    revision: meta.revision,
    snapshotDate: meta.snapshotDate,
    xlsxBytes: inventoryToXlsx(inventory, meta),
    riderText: riderToText(project, inventory, qc, meta),
    planSvg: planToSvg(project, meta),
    zipBytes: buildHandoffZip({ project, inventory, meta, qc }),
  };
}

export function exportRiderPdfBytes(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
): { pdfBytes: Uint8Array; revision: string } {
  const meta = makeMeta(project, nowIso);
  const inventory = computeEquipmentInventory(project.fixtures, project.projectors);
  const qc = computeBomQc(project.projectors, project.venue);
  return {
    pdfBytes: riderToPdf(project, inventory, qc, {
      projectName: meta.projectName,
      snapshotDate: meta.snapshotDate,
      revision: meta.revision,
    }),
    revision: meta.revision,
  };
}

export function exportPlanPdfBytes(
  project: VeldLuxProject,
  nowIso: string = new Date().toISOString(),
  options: { printScale?: number } = {},
): { pdfBytes: Uint8Array; revision: string } {
  const meta = makeMeta(project, nowIso);
  return {
    pdfBytes: planToPdf(
      project,
      {
        projectName: meta.projectName,
        snapshotDate: meta.snapshotDate,
        revision: meta.revision,
      },
      options,
    ),
    revision: meta.revision,
  };
}

export function downloadBinary(
  filename: string,
  data: Uint8Array | string,
  mime: string,
): void {
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
