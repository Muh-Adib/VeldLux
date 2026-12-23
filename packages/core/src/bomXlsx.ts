import type { EquipmentInventory, EquipmentInventoryLine } from './equipment';
import type { BomCsvMeta } from './bomExport';
import { buildXlsx } from './xlsxWriter';

/**
 * A04 equipment P0 — slice 5: BOM XLSX export (pure core, SpreadsheetML).
 *
 * Renders the same approved inventory contract (slice 1) that slice 3's CSV
 * uses into a deterministic .xlsx workbook. Every cell traces to the
 * `EquipmentInventoryLine` contract: nothing invented, unknown power stays 0
 * with its provenance label, and the disclaimer is embedded as trailing rows
 * so numbers can never be mistaken for measured field results in the
 * exported workbook itself. Unknown fields stay Unknown, irrelevant stay N/A.
 */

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

const fmtLine = (l: EquipmentInventoryLine, universes: number[]): (string | number)[] => [
  l.category,
  l.kind,
  l.label,
  l.count,
  l.unitPowerWatts,
  l.totalPowerWatts,
  l.totalLumens === null ? 'N/A' : l.totalLumens,
  l.category === 'fixture' && universes.length > 0 ? universes.join(' ') : 'N/A',
  l.provenance,
  l.source,
  l.notes ?? 'N/A',
  typeof l.unitPriceIdr === 'number' ? l.unitPriceIdr : 'N/A',
  typeof l.totalPriceIdr === 'number' ? l.totalPriceIdr : 'N/A',
  l.priceSourceUrl ?? 'N/A',
];

/**
 * Builds the deterministic .xlsx bytes for the equipment BOM.
 * Same logical content/order as inventoryToCsv so exports are
 * revision-comparable across formats.
 */
export function inventoryToXlsx(
  inventory: EquipmentInventory,
  meta: BomCsvMeta,
): Uint8Array {
  const rows: (string | number)[][] = [
    ['#', 'veldlux-bom', meta.projectName, meta.snapshotDate, meta.revision],
    ['#', 'report', 'equipment-bom', 'estimated', inventory.provenance],
    [...HEADER],
  ];

  for (const line of inventory.lines) {
    rows.push(fmtLine(line, inventory.dmxUniverses));
  }

  rows.push(['#', 'totals', 'projectors', inventory.projectorCount]);
  rows.push(['#', 'totals', 'fixtures', inventory.fixtureCount]);
  rows.push(['#', 'totals', 'total_power_watts', inventory.totalPowerWatts]);
  if (inventory.lines.length > 0 && typeof inventory.estimatedBudgetIdr === 'number') {
    rows.push(['#', 'totals', 'estimated_budget_idr', inventory.estimatedBudgetIdr]);
  }
  rows.push(['#', 'disclaimer', inventory.disclaimer]);

  return buildXlsx({ name: 'BOM', rows });
}
