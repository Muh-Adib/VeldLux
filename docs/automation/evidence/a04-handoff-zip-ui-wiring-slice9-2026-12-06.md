# A04 equipment P0 — slice 9: handoff ZIP + rider/plan exports wired into outputs UI

Card: cmx5xdluf002tp701ye76uo5t (F-04/a04). Branch: automation/veldlux-mvp.

## Command (exact)
```
bun install --frozen-lockfile   # worktree node_modules absent, exit 0, 478 packages
bun run typecheck && bun run test
```

## Results
- `bun run typecheck`: exit 0.
- `bun run test`: exit 0 — 169 pass, 0 fail, 1207 expect() calls across 23 files (was 167 pass; +2 new tests in apps/web/test/equipmentHandoffZip.test.ts).

## Implementation
- `apps/web/src/components/EquipmentInventoryPanel.tsx`: added "Export Handoff ZIP" button
  (testid `equipment-inventory-export-handoff-zip`); presentation-only — calls pure-core
  `computeBomQc(projectors, project.venue)` and `buildHandoffZip({project, inventory, meta, qc})`,
  downloads `handoff-<revision>.zip`. Shared snapshotDate + download helper; no business logic added.
- `apps/web/src/components/InspectorPanel.tsx`: passes the approved `project` snapshot through.
- New test `apps/web/test/equipmentHandoffZip.test.ts` (synthetic data only): panel testid +
  pure-core-only invariant; determinism of the same buildHandoffZip path with rider+plan bundled.

## Limits
- Browser click-through of the download action not exercised (headless bun test covers module
  invariants); planned for the batch-boundary targeted real-browser pass.
