# A04 Equipment P0 — slice 2: read-only equipment inventory UI (2026-12-05)

## Card
A04 approved (owner decisions 5 Dec 2026): equipment P0 lighting, LED wall, fog, projector, lens, inventory and output. Card family `cmx61s7km0087p701tfl3so0s` (F-06/F-07); parent queue A04. Slice 1 (pure-core contract) landed at b7a099a/4d5e264.

## Scope of this slice (vertical, small)
- `apps/web/src/components/EquipmentInventoryPanel.tsx` — new read-only panel rendering the slice-1 `computeEquipmentInventory` contract: per-line label/qty/power, `estimated:catalog` vs `estimated:defaults` provenance chips, DMX universe summary, totals, and the report-level disclaimer always rendered.
- `apps/web/src/components/InspectorPanel.tsx` — wire the panel into the venue/environment inspector branch (shown when nothing is selected), no edit paths added; no business logic in UI (aggregation stays in packages/core).
- No export, no hardware claims, no real client data — synthetic data only; no tests touched in core.

## Gate (exact commands + results)
- `bun install --frozen-lockfile` → exit 0
- `bun run typecheck` (tsc core + mcp-server + web) → exit 0
- `bun run test` → 132 pass / 0 fail, 887 expect, 16 files — exit 0
- `bun run build` → exit 0 (web built; chunk-size warning pre-existing, non-blocking)
- Full gate run here because UI wiring closes the slice-2 vertical; not a batch boundary.

## Provenance rules honored
- UI is presentation-only; all numbers come from the pure-core contract with explicit provenance labels.
- Disclaimer "planning estimates … never measured" always visible in the panel.

## Commits
- c0716ed equipment inventory panel + InspectorPanel wiring

## Next
A04 slice 3: BOM export candidates (CSV/XLSX) reusing the inventory contract for F-11 handoff; then remaining A04 output items (lens list, output summary) per approved P0 scope.
