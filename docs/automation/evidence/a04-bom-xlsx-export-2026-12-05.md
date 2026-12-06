# A04 slice 5 — BOM XLSX export (F-11 handoff groundwork)

- Card: cmx5xdluf002tp701ye76uo5t (F-04 batch queue; A04 equipment P0 outputs per OWNER-DECISIONS-2026-12-05 A04 APPROVED)
- Candidate SHA: 4bc7d12 (branch automation/veldlux-mvp)
- Scope: pure-core, zero-dependency (A07) XLSX export of the approved equipment inventory contract.

## What was implemented
- `packages/core/src/zipStore.ts`: minimal ZIP writer, STORE method only, local CRC-32 table, deterministic bytes, fixed DOS date (2026-12-05) — no wall clock.
- `packages/core/src/xlsxWriter.ts`: minimal SpreadsheetML (.xlsx) writer, inline strings + numeric cells, single BOM sheet, no sharedStrings/styles required.
- `packages/core/src/bomXlsx.ts`: `inventoryToXlsx(inventory, meta)` — same logical rows/order as slice 3 `inventoryToCsv`; disclaimer + totals embedded as trailing rows; unknown power = 0 with provenance label; unresolved spec stays Unknown; unpowered fixtures counted but excluded from power draw with explicit note.
- Exports added to `packages/core/src/index.ts`.

## Tests (synthetic fixtures only)
- `packages/core/test/zip-store.test.ts`: CRC-32 vectors ("" -> 0, "123456789" -> 0xcbf43926), header/central-dir/EOCD structure, insertion order, determinism, payload byte-integrity (STORE round-trip).
- `packages/core/test/bom-xlsx.test.ts`: required OOXML parts present, canonical BOM columns, estimated:* provenance labels, Unknown projector degradation (never invented data), powered-OFF exclusion note, disclaimer/totals embedded, deterministic bytes + EOCD entry count, DMX universes sorted/N-A convention.

## Gate (narrow)
- `bun run typecheck` -> exit 0
- `bun run test` -> exit 0; 154 pass, 0 fail, 1087 expect() calls, 20 files (was 142 tests before slice; +12 new)

## Limits
- XLSX validated structurally (OOXML parts, ZIP layout, determinism); not yet opened in a real spreadsheet app — that verification belongs to the F-11 ZIP/handoff acceptance at batch boundary.
- No UI wiring yet (presentation-only later, aggregation stays in packages/core).
