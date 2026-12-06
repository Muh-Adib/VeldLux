# A04 Equipment P0 — slice 3: BOM CSV export (2026-12-05)

## Card
A04 approved (owner decisions 5 Dec 2026, equipment P0 incl. inventory & output). Card family `cmx61s7km0087p701tfl3so0s` (F-06/F-07 QC); feeds F-11 BOM acceptance (`cmx61sbhw008jp701vjouejcz`). MVP acceptance: "XLSX/CSV: equipment/BOM, patch/power/network sesuai data yang tersedia."

## Scope of this slice (vertical, small)
- `packages/core/src/bomExport.ts` — pure `inventoryToCsv(inventory, meta)`: deterministic RFC-4180-style CSV over the slice-1 `computeEquipmentInventory` contract.
  - Meta rows: `#,veldlux-bom,<project>,<date>,<revision>` and report row with inventory-level provenance.
  - Header: category, kind, label, qty, unit/total power, lumens, dmx_universes, provenance, source, notes.
  - Unknown fields = Unknown / irrelevant = N/A (never zero-faked): null lumens → `N/A`, unresolved spec → `Unknown projector (...)` + `unresolved-spec`.
  - Totals rows + report-level disclaimer embedded as CSV comment rows so exported numbers can never be mistaken for measured field results.
  - Deterministic output for identical (inventory, meta) — revision-comparable exports.
- `apps/web/src/components/EquipmentInventoryPanel.tsx` — "Export BOM CSV" button (`data-testid=equipment-inventory-export-csv`), presentation-only: serializes the aggregated contract, Blob download `equipment-bom-<revision>.csv`. No business logic in UI (aggregation stays in packages/core).

## Gate (exact commands + results)
- `bun test packages/core/test/bom-export.test.ts` → 4 pass / 0 fail (20 expect) — exit 0
- `bun run typecheck` → exit 0
- `bun run test` (all packages) → 136 pass / 0 fail, 907 expect — exit 0
- Full build not run (not a batch boundary).
- Browser QA: not executed this run (button is a thin Blob download over a reviewed pure contract); recorded as not verified here, to be covered by reviewer/next run browser pass.

## Provenance rules honored
- No invented manufacturer data; everything labeled estimated:catalog / estimated:defaults.
- No measured vocabulary; no safety claims. Synthetic fixtures only.

## Commits
- a681a19 BOM CSV export pure-core + 4 tests
- 69ad553 export button wired into EquipmentInventoryPanel

## Next
A04 slice 4: XLSX candidate (or CSV-only pending dependency review per A07), then remaining A04 output items; F-11 CSV criteria recheck at batch boundary.
