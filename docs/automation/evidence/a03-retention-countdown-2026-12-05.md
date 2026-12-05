# A03 hard-delete safety gates — slice 2 (retention countdown) — 2026-12-05

Card: A03 (owner decision docs/automation/OWNER-DECISIONS-2026-12-05.md);
supporting F-04 trash card cmx5xdtzd0035p701g2d21zb8. Lock token held
(writer.lock). Base: b40d226 (slice 1).

## Change
- apps/web/src/lib/trashRetention.ts (new, pure): single source of truth for
  TRASH_RETENTION_DAYS=30, MS_PER_DAY, TRASH_AUTO_DELETE_ENABLED (literal
  false = A03 auto-delete OFF invariant), trashRetentionState() (days
  remaining, clamped elapsed ratio 0..1, windowElapsed, ISO eligible date;
  injectable now for tests) and retentionDeletionAuthorization() which NEVER
  authorizes deletion — even an elapsed window refuses with an A03 reason.
  No I/O, no deletion path.
- apps/web/test/trashRetention.test.ts (new, synthetic timestamps): 8 tests —
  constant, fresh/half/exact/long-elapsed clamping, future trashedAt clamps,
  auto-delete-OFF invariant, elapsed window never authorizes deletion.
- apps/web/src/components/ProjectsModal.tsx: Sampah view rows now show an
  informational countdown badge ("X hari tersisa (penghapusan otomatis
  dimatikan)" / elapsed → "penghapusan permanen tetap nonaktif (gerbang
  A03)"). Pure display; no delete button added.

## Narrow gate (touched package: apps/web), from repo root
- `bun install --frozen-lockfile` (env restore) → ok; bun.lock reverted, no dep change
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 96 pass / 0 fail (783 expect; was 88)
Bun 1.3.12. Commits: df7c4dd (policy+tests), 4b75deb (UI badge). Head pushed 4b75deb.

## Not claimed
No deletion executed, no real data touched, no auto-delete scheduling, no
dry-run report or confirmation UI (later A03 slices), no physical/field
output, no retention enforcement claim — countdown is informational while
auto-delete is OFF per owner decision.
