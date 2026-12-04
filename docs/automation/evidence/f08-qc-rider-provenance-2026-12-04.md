# F-08 slice2 — provenance surfaced in QC report and Tech Rider exports

Date: 2026-12-04 · Branch: automation/veldlux-mvp · Card: cmx61s4fl007vp701rwhlhyit

## Change
- `packages/core/src/types.ts`: `QcAuditReport` gains `provenance: 'estimated:simulation'` and `assumptions: string[]`.
- `packages/core/src/store.ts`: `runQcAudit()` copies photometric provenance + assumptions from `evaluateSurfacePhotometrics`; `exportTechRiderMarkdown()` adds a Photometry Provenance line and annotates Avg Contrast Ratio as estimated; `exportTechRiderHtml()` adds a Provenance paragraph.
- `packages/core/test/photometrics-provenance.test.ts`: +2 tests (QC audit provenance/assumptions, rider MD+HTML contain `estimated:simulation` / `not measured on site`).

## Gate (narrow, touched package)
- `cd packages/core && bunx tsc -p tsconfig.json --noEmit` → exit 0
- `cd packages/core && bun run build` (bunx tsc --noEmit) → exit 0
- `bun test` (repo) → exit 0, 72 pass / 0 fail, 695 expect() across 8 files (core: 32 pass)
- Root `bun run typecheck` → exit 0

## Scope
No measured values invented; all photometric output explicitly labeled estimated:simulation with surface assumptions (reflectance, screenGain, ambientLux). Synthetic preset only, no client data.
