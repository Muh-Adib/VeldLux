import type { EquipmentInventory, EquipmentInventoryLine } from './equipment';

/**
 * A04 equipment P0 — slice 3: BOM CSV export (pure core, no UI).
 *
 * Renders the approved inventory contract (slice 1) as a revision-consistent
 * CSV suitable for the F-11 handoff package. Every cell stays within the
 * `EquipmentInventoryLine` contract: nothing is invented, unknown unit power
 * stays 0 with a provenance label, and the report-level disclaimer is embedded
 * as a trailing CSV comment row so the numbers can never be mistaken for
 * measured field results in the exported file itself.
 */

export interface BomCsvMeta {
  /** Human-readable project label (never contains secrets). */
  projectName: string;
  /** ISO date the snapshot was taken (YYYY-MM-DD). */
  snapshotDate: string;
  /** Short revision identifier for traceability across exported documents. */
  revision: string;
}

const HEADER = [
  'category',
  'kind',
  'label',
  'qty',
  'unit_power_watts',
  'total_power_watts',
  'total_lumens',
  'dmx_universes',
  'provenance',
  'source',
  'notes',
  'unit_price_idr',
  'total_price_idr',
  'price_source',
] as const;

const csvEscape = (v: string): string =>
  /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

const fmtLine = (l: EquipmentInventoryLine, universes: number[]): string[] => [
  l.category,
  l.kind,
  l.label,
  String(l.count),
  String(l.unitPowerWatts),
  String(l.totalPowerWatts),
  l.totalLumens === null ? 'N/A' : String(l.totalLumens),
  l.category === 'fixture' && universes.length > 0 ? universes.join(' ') : 'N/A',
  l.provenance,
  l.source,
  l.notes ?? 'N/A',
  typeof l.unitPriceIdr === 'number' ? String(l.unitPriceIdr) : 'N/A',
  typeof l.totalPriceIdr === 'number' ? String(l.totalPriceIdr) : 'N/A',
  l.priceSourceUrl ?? 'N/A',
];

/**
 * Serializes the inventory into RFC-4180-style CSV (CRLF, quoted when needed).
 * Deterministic for a given (inventory, meta) pair so exports are
 * revision-comparable.
 */
export function inventoryToCsv(
  inventory: EquipmentInventory,
  meta: BomCsvMeta,
): string {
  const rows: string[][] = [];

  rows.push(['#', 'veldlux-bom', meta.projectName, meta.snapshotDate, meta.revision]);
  rows.push([
    '#',
    'report',
    'equipment-bom',
    'estimated',
    inventory.provenance,
    `vat_basis=${inventory.vatBasisNote ?? 'IDR incl. PPN 11% (PMK 131/2024)'}`,
  ]);
  rows.push([...HEADER]);

  for (const line of inventory.lines) {
    rows.push(fmtLine(line, inventory.dmxUniverses));
  }

  rows.push(['#', 'totals', 'projectors', String(inventory.projectorCount)]);
  rows.push(['#', 'totals', 'fixtures', String(inventory.fixtureCount)]);
  rows.push(['#', 'totals', 'total_power_watts', String(inventory.totalPowerWatts)]);
  if (inventory.lines.length > 0 && typeof inventory.estimatedBudgetIdr === 'number') {
    rows.push(['#', 'totals', 'estimated_budget_idr', String(inventory.estimatedBudgetIdr)]);
  }
  rows.push(['#', 'disclaimer', inventory.disclaimer]);

  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}
