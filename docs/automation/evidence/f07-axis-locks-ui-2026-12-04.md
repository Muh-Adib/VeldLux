# F-07 slice 2 (Batch 4): per-axis lockedAxes UI in InspectorPanel — 2026-12-04

Card: cmx61s7km0087p701tfl3so0s (F-06/F-07 equipment/lens/placement QC)
Head at start: 38e89cd (remote STATE.json reconciled). Writer lock held (run-8b120997).

## Change
- `apps/web/src/components/InspectorPanel.tsx`: new "Axis Locks" section in the projector
  inspector (before the Clearance & Spec banner) with 6 checkboxes (Pos X/Y/Z, Pitch, Yaw,
  Roll) bound to `pj.lockedAxes[px|py|pz|rx|ry|rz]`, dispatched via the existing
  `onUpdateProjector({ ...pj, lockedAxes: { ...(pj.lockedAxes ?? {}), [axis]: checked } })`
  partial-merge payload. Enforced by store `UPSERT_PROJECTORS` (packages/core/src/store.ts
  L446-L456) — no new store logic needed. This closes review-plan finding F-07 item 4
  ("lockedAxes belum punya kontrol UI per-axis di InspectorPanel").

## Tests (synthetic fixture Magic Splash preset only — no real client data)
New `apps/web/test/inspectorAxisLocks.test.ts` (3 tests, 11 expect()):
1. locked position axis ignores upsert position change (store enforcement)
2. locked rx/ry ignore pitch/yaw changes while rz stays editable
3. checkbox payload shape (partial lockedAxes merge) preserves prior axes; uncheck stores
   explicit `false` (not undefined)

## Narrow gate (touched package: @veldlux/web tests + shared core)
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 81 pass / 0 fail, 728 expect() (was 78; +3 new)
Exact commands from repo root, Bun 1.3.12. No build (not a batch boundary).

## Not claimed
No physical/field output, no measured accuracy, no rigging approval. Estimated:simulation
data only. No Sample Project Test/ touched, no main touched, non-force push only.

## Next
Board sync enqueued (cmx61s7km0087p701tfl3so0s, this SHA, In Progress); next slices: LensProfile
decoupling (F-07 item 1, backward-compat specId) or another dependency-ready slice.
