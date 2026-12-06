# A03 hard-delete safety gates — slice 1 (core policy, fail-closed) — 2026-12-05

Card: A03 (owner decision, docs/automation/OWNER-DECISIONS-2026-12-05.md);
supporting F-04 trash card cmx5xdtzd0035p701g2d21zb8 and hard-delete card
cmx5xe0vw003hp7016ij1le6w. Lock token held for this run (writer.lock). Head at start: e6c4591.

## Rationale
Session handoff explicitly defers hard-delete implementation until its safety
gates are built and tested on synthetic data. This slice builds the GATE itself:
a fail-closed policy module that makes it impossible for any code path to
physically delete a project before the whole gate chain is reviewed and enabled.
APPROVED ≠ IMPLEMENTED is enforced in code, not just docs.

## Change
- apps/web/src/lib/hardDeleteGate.ts (new): HARD_DELETE_PRECONDITIONS
  (4 disabled gates: version-history, trash-retention 30d/auto-off,
  cross-tab concurrency, dry-run + staged confirmation + fresh reference
  checks) and requestPermanentDeletion() which ALWAYS refuses while any
  precondition is disabled, reports missing gates, performs no I/O, and can
  never return success. Enabling a gate is an owner/reviewer-controlled source
  change, never a runtime flag.
- apps/web/test/hardDeleteGate.test.ts (new, synthetic only):
  1. no purge/hardDelete/deleteProject API exists on projectLibrary surface;
  2. precondition chain enumerated, all disabled with reasons;
  3. requestPermanentDeletion refuses every input shape, reason contains A03,
     missingGates complete.

## Narrow gate (touched package: apps/web)
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 88 pass / 0 fail (763 expect, was 85)
Bun 1.3.12, exact commands from repo root.

## Not claimed
No deletion executed, no real data touched, no physical/field output. Retention
scheduler, dry-run report, and confirmation UI are later slices gated on the
remaining A03 preconditions. No rigging/safety claims.
