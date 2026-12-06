# A03 hard-delete safety gates — slice 3 (dry-run report + staged confirmation) — 2026-12-05

Card: A03 owner decision (docs/automation/OWNER-DECISIONS-2026-12-05.md);
supporting F-04 hard-delete card cmx5xdy4o003bp70142rlckpw and trash card
cmx5xdtzd0035p701g2d21zb8. Writer lock token held for this run. Base: a78b96d.

## Change
- apps/web/src/lib/hardDeleteDryRun.ts (new, pure): A03 slice 3 —
  buildHardDeleteDryRun() composes a purge impact preview (versions, media
  refs, retention state) from caller-read records; never opens storage, never
  mutates, fail-closed on unknown/untrashed project. Staged confirmation
  state machine: idle → dry-run-ready → confirmed-awaiting-fresh-check, with
  checkFreshReferences() re-verifying CURRENT records (project exists, still
  trashed, version labels unchanged, media refs unchanged) inside a 60 s
  freshness window; any mismatch refuses with an A03 reason. Even a passing
  fresh check does NOT execute deletion — purge remains blocked by
  HARD_DELETE_PRECONDITIONS (hardDeleteGate.ts), APPROVED ≠ IMPLEMENTED.
- apps/web/test/hardDeleteDryRun.test.ts (new): 18 tests — dry-run scoping to
  project id, other-project records ignored, unknown/untrashed fail-closed,
  gates-closed invariant, full happy path (coherent but no deletion), refusal
  paths: untrashed dry-run, confirm without dry-run, restored project, changed
  versions, changed media refs, vanished project, stale confirmation, wrong
  phase, cancel-to-idle.

## Narrow gate (repo root, touched package apps/web)
- `bun install --frozen-lockfile` → ok (playwright restored); bun.lock untouched
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 112 pass / 0 fail (824 expect; was 96)
Bun 1.3.12. Commit: dd4384d. Head pushed dd4384d.

## Not claimed
No deletion executed or executable, no real data touched, no purge executor
built, no UI wiring yet (next A03 slice: ProjectsModal Sampah staged
confirmation dialog), no gates enabled, no physical/field output, no
auto-delete scheduling. Dry-run is a preview computed from synthetic test
fixtures only.
