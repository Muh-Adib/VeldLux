# F-07 slice 1 (Batch 4): configurable min throw clearance — 2026-12-04

Card: cmx61s7km0087p701tfl3so0s (F-06/F-07 equipment/lens/placement QC)
Parent review plan finding: `measureHead()` (packages/core/src/optics.ts L160) hardcoded `checkClearance(..., 1.5)`.
Head at start: 0a8aa24 (remote STATE.json reconciled). Writer lock held.

## Change (committed ddd14d2)
- `ProjectorHead` (packages/core/src/types.ts): new optional `minThrowClearanceM?: number`
  with doc comment "default 1.5 m (F-07 slice 1)". Old `.flx.json` presets unaffected.
- `measureHead()` (packages/core/src/optics.ts): hardcoded `1.5` replaced with a per-head
  `minThrowClearanceM` resolved value (finite, >= 0), falling back to 1.5 m when absent/invalid.
- No UI surface yet (slice 1 is core-only; per-axis lockedAxes UI and LensProfile
  decoupling remain later slices of cmx61s7km0087p701tfl3so0s).

## Tests (synthetic fixture Magic Splash preset only — no real client data)
New packages/core/test/throw-clearance.test.ts (4 tests, 11 expect()):
1. default 1.5 m preserved when field absent (baseline wall head clearance ok)
2. explicit minThrowClearanceM=25 blocks a nadir floor head (downward-ray path of
   checkClearance) with note "below minimum 25 ... obstructed"
3. minThrowClearanceM=0.5 still passes; sibling head without the field keeps default
4. non-finite / negative / Infinity fall back to the 1.5 m default

## Narrow gate (touched package: @veldlux/core)
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 78 pass / 0 fail (was 74; +4 new tests)
Exact commands: `bun run typecheck && bun run test` from repo root, Bun 1.3.12.
Independent re-run of the new test file after commit: 4 pass / 0 fail (11 expect()).

## Not claimed
No physical/field output, no measured accuracy, no rigging approval. Estimated:simulation
data only. Batch boundary full gate (incl. `bun run build`) deferred per contract.

## Next
Board sync enqueued (cmx61s7km0087p701tfl3so0s, ddd14d2, In Progress); next slice: lockedAxes
per-axis UI or LensProfile decoupling, or another dependency-ready slice on next run.
