# A04 Equipment P0 — slice 4: BOM QC lens clearance cross-check (2026-12-05)

## Card
A04 approved (owner decisions 5 Dec 2026, equipment P0). Card family `cmx61s7km0087p701tfl3so0s`; feeds F-11 BOM acceptance (`cmx61sbhw008jp701vjouejcz`). MVP acceptance: "XLSX/CSV: equipment/BOM, patch/power/network sesuai data yang tersedia."

## Scope of this slice (vertical, small)
- `packages/core/src/bomQc.ts` — pure `computeBomQc(heads, venue, ambientLux)`: per-head cross-check of the approved rig against the verified catalog.
  - Throw-range validation: configured `throwRatio` inside published `throwRatioMin..throwRatioMax` → `ok`/`Clearance-Ok`; outside → `out-of-range` with the published range in notes (uses the same ±0.005 tolerance vocabulary as `validateHeadAgainstSpec`).
  - Clearance telemetry: `measureHead` clearance state (`ok`/`blocked`/`out-of-spec`) passes through verbatim as `Clearance-Ok` / `Clearance-Blocked` / out-of-range; notes carry F-07 clearance notes unchanged.
  - Unknown vocabulary: unresolved spec → `Unknown (unresolved-spec)`, lens `Unknown`, range null — never zero-faked, never invented manufacturer data.
  - Report embeds the slice-1 `computeEquipmentInventory` inventory plus an explicit disclaimer (planning estimates, no measured field results).
- 6 tests in `packages/core/test/bom-qc.test.ts` (synthetic Magic Splash preset + synthetic heads only).

## Gate (exact commands + results)
- `bun test packages/core/test/bom-qc.test.ts` → 6 pass / 0 fail, 134 expect — exit 0
- `bun run typecheck` → exit 0
- `bun run test` (all packages) → 142 pass / 0 fail, 1041 expect — exit 0
- Build not run (not a batch boundary).
- Browser QA: not required this slice (pure core; no UI surface changed).

## Provenance rules honored
- No invented manufacturer data; all ranges from `PROJECTOR_CATALOG` (official datasheets).
- No measured vocabulary; clearance is simulation telemetry, labeled estimated:simulation by F-08 convention.
- Synthetic fixtures only (Magic Splash preset + synthetic heads); no real client data.

## Commits
- 10f33d8 BOM QC pure-core + 6 tests

## Next
A04 slice 5: XLSX export candidate (dependency review per A07) or remaining A04 output items (lens list / output summary); F-11 CSV criteria recheck at batch boundary.
