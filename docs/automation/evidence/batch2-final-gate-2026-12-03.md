# Batch 2 Final Evidence — Browser QA & Quality Gate (2026-12-03, manual)

## Candidate SHA: `5801cfa` (automation/veldlux-mvp)

## Quality gate (exact SHA)
| Gate | Result |
|---|---|
| `bun run typecheck` | exit 0 |
| `bun run test` | **69 pass, 0 fail** (7 files, 555 expect calls) |
| `bun run build` | exit 0 (core, mcp-server, web) |
| Playwright E2E | **8 passed, 0 failed** (32.6s) |
| Independent senior review | see below |

## E2E coverage (2 pages, one shared BrowserContext → shared IndexedDB/localStorage/Web Locks)
- `f04-persistence.spec.ts` (4 tests): save + Tersimpan indicator → version history TERBARU → Save As copy switch → restore creates "Restore:" entry without rewriting history → corrupt snapshot fail-closed (banner, active project untouched) → trash hides from active list.
- `crosstab-media.spec.ts` (2 tests): trash → Sampah (1) → restore preserves ID/Blob + cross-tab BroadcastChannel refresh; upload in tab B auto-refreshes tab A list.
- `webm-playback.spec.ts` (2 tests): real VP9 WebM (24 KB, EBML-verified fixture) upload → Video kind + size → assign to group → Ctrl+S persist → reload → media still present in tab A AND tab B; non-media file upload does not crash.
- Browser: Chromium Headless Shell 131.0.6778.33 (Playwright build v1148).

## Bugs found by browser QA (beyond unit tests)
1. **P1 — in-lock deadlock**: `verifyAndDeleteMediaAsset` passed `locks: undefined` into `withCoordinationLock`; the `'locks' in opts` check treated undefined as "no locks support" → every in-app trash click silently fail-closed. Fixed (`opts.locks !== undefined` semantics) + `LockContext` threaded through `deleteAsset`/`restoreAsset`. Commit `61bf7c8`.
2. Unit tests could not catch this because they inject a fake mutex LockManager — proof that the browser layer is a required gate.

## Senior-review P1/P2 remediation (commit `5e36758`, tests in `apps/web/test`)
- deleteProject → non-destructive trashProject/restoreTrashedProject (retention policy pending).
- loadProject fail-closed on corrupt (`'corrupt'`), legacy missing-name still fixable.
- saveSnapshotAs create-only (`'conflict'` on ID collision).
- LockContext explicit ownership replaces global depth counter.
- Suspended/stale tabs stay protected (TTL ≠ proof of death).
- Original in-lock errors preserved (no re-wrap).
- IDB onblocked/versionchange handled in both DBs.

## Fixture remediation
- `packages/core/test/fixtures/column-room.obj`: deterministic 20×20 m room, exactly 4 `KOLOM_*` pillars, 2 walls, floor. Core tests run against it on every clean checkout; the `Sample Project Test/` multi-asset QA is an explicitly-labeled OPTIONAL test (skips with reason when sample absent — no silent weakening, assertions unchanged for the fixture path).

## Notes
- Playwright `1.49.1` + `@playwright/test@1.49.1` project-local devDependencies; `test:e2e` script added; `playwright.config.ts` (single worker, dev-server managed, reuseExistingServer).
- Work performed manually (no Troupe automation), per owner instruction; scheduled writers verified idle before work (stale lock recovered via script only).
- STATE.json distinguishes targeted-pass vs full-gate at `5801cfa`.
