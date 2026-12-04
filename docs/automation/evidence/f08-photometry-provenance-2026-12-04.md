# F-08 Slice 1: Photometry provenance / estimated-vs-measured separation

Card: cmx61s4fl007vp701rwhlhyit (Batch 3, F-08)
Date: 2026-12-04
Baseline reconciled: 4975d94 (owner-revert of F-05 honored; F-05 deferred/re-scope pending owner)

## Slice
Added explicit provenance to photometric outputs so estimated-vs-measured is
unambiguous at the data model level (contract line: "measured vs estimated
explicitly separated; no invented tolerance or safety sign-off").

- `PhotometricCell` + `PhotometricGridReport` (packages/core/src/types.ts):
  new `provenance: 'estimated:simulation'` and `assumptions: string[]`
  (reflectance, screenGain, ambientLux, explicit "estimated by simulation, not measured" note).
- `evaluatePointPhotometrics` / `evaluateSurfacePhotometrics`
  (packages/core/src/photometrics.ts) populate the fields.
- New test: packages/core/test/photometrics-provenance.test.ts
  (verifies provenance + assumptions on report and every cell, synthetic preset only).

No measured/physical output is claimed anywhere; values remain simulation estimates.

## Gate (narrow)
- `bun run typecheck` → exit 0
- `bun run test` → exit 0, 70 pass / 0 fail (incl. new provenance test), 688 expect()

## Scope guard
Only packages/core touched (types, photometrics, new test). No UI, no Sample Project Test/.
