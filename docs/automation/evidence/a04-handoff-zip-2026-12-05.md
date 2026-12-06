# A04 slice 6 evidence — offline ZIP handoff package (F-11)

- Card: cmx5xdluf002tp701ye76uo5t (F-04 equipment P0, slice 6)
- Branch: automation/veldlux-mvp
- Candidate SHA: 9a124cc
- Date: 2026-12-05
- Scope: pure core (packages/core), synthetic fixtures only, no real client data, no UI change.

## What was built
`packages/core/src/handoffZip.ts`:
- `HandoffPackageMeta` (projectName, snapshotDate, revision, projectRevision?, generatedAtIso).
- `handoffManifest()` — MANIFEST.md generator: project identity, revision, contents list (MANIFEST.md, project.json, BOM.csv, BOM.xlsx), estimated totals (projectors, fixtures, power, DMX universes N/A when empty), provenance, inventory disclaimer, "estimated, not measured" statement, no rigging/scale claims.
- `buildHandoffZip()` — deterministic ZIP (STORE method via existing `zipStore.buildZip`) containing, in fixed order:
  1. MANIFEST.md (generated first, always consistent with bundled docs)
  2. project.json — FieldLux v1.1-compatible export (`exportFlxJson`) with `savedAt` replaced by the deterministic `generatedAtIso` input (identical snapshots now produce byte-identical archives)
  3. BOM.csv — slice-3 `inventoryToCsv`
  4. BOM.xlsx — slice-5 `inventoryToXlsx`
- Exported from `packages/core/src/index.ts`.

## Gate commands + exit codes (narrow gate)
```
bun run typecheck   -> exit 0
bun test packages/core -> 74 pass / 0 fail / 819 expect() calls / 11 files (3 new tests)
```
Full build gate deferred to batch boundary per contract (slice, not batch end).

## Tests added (packages/core/test/handoff-zip.test.ts)
1. Manifest content: identity, revision traceability, contents list, totals, provenance, disclaimer, estimated-not-measured statement.
2. Determinism: two builds byte-equal; entry order fixed [MANIFEST.md, project.json, BOM.csv, BOM.xlsx].
3. ZIP round-trip: parse EOCD + central directory; per-entry CRC and size verified against independently recomputed content (re-extract payload from local header, recompute crc32); project.json is a FieldLux v1.1 structure; manifest references every bundled document.

## Unknown/N/A vocabulary
- Missing project revision -> "Unknown"; empty DMX universes -> "N/A"; both surfaced in manifest.

## Limits (not claimed)
- ZIP not yet opened in a real desktop app / browser (F-11 reopen-offline verification deferred to batch boundary browser QA).
- A4 rider / A3 plan documents not part of this slice.
- No physical output, no measured accuracy, no rigging approval implied anywhere.
