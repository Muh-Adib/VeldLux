# A04 Equipment P0 — slice 1: equipment inventory data contract (2026-12-05)

## Card
A04 approved (owner decisions 5 Dec 2026): equipment P0 lighting, LED wall, fog, projector, lens, inventory and output. Research/data provenance and tests first; no physical safety claims or hardware control expansion. Card `cmx61s7km0087p701tfl3so0s` (F-06/F-07 equipment QC) family; parent queue A04.

## Scope of this slice (vertical, small)
Pure-core equipment inventory aggregation, no UI yet:
- `packages/core/src/equipment.ts` — `computeEquipmentInventory(fixtures, projectorHeads)`:
  groups projector heads by `specId` (power/lumens from `PROJECTOR_CATALOG`, official published datasheets),
  groups stage fixtures by `kind` (power from `FIXTURE_DEFAULTS`, exported from lighting.ts),
  stackCount respected, powered-OFF units counted but excluded from power draw,
  sorted unique DMX universes, unresolved specIds degrade to "Unknown" (never invented data).
- Every line carries explicit provenance: `estimated:catalog` (datasheet-backed) or `estimated:defaults` (engineering defaults, NOT datasheet).
- Report-level disclaimer: all values are planning estimates, never measured field results.
- No UI, no export, no hardware claims. No real client data — synthetic fixtures only.

## Gate (exact commands + results)
- `bun test packages/core/test/equipment-inventory.test.ts` → 8 pass / 0 fail (33 expect) — exit 0
- `bun run typecheck` → exit 0 (after fixing TS2783 spread duplicates in test helper)
- `bun run test` (all packages) → 132 pass / 0 fail, 887 expect — exit 0
- Full build not run (not a batch boundary; slice 1 of A04).

## Provenance rules honored
- No invented manufacturer data: unknown specId → label "Unknown projector", 0 W, null lumens, source "unresolved-spec".
- estimated vs measured: everything labeled estimated:*; measured vocabulary absent.
- No physical safety claims of any kind.

## Commits
- b7a099a equipment inventory data contract + 8 tests
- 4d5e264 test-helper TS fix (typecheck clean)

## Next
A04 slice 2: UI surface (InspectorPanel / equipment panel read-only inventory list) wired from store, then BOM export candidates for F-11 reuse.
