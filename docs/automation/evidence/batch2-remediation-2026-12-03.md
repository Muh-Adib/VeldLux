# Batch 2 Remediation Evidence — 2026-12-03 (manual session)

## Setup
- Playwright `1.49.1` + `@playwright/test@1.49.1` installed **project-local** (root `package.json` devDependencies, `bun.lock` updated). No global installs, no sudo.
- Chromium **131.0.6778.33** (Playwright build v1148) installed to `~/Library/Caches/ms-playwright/`.
- Dev server: `bun run dev` (Vite) on `http://127.0.0.1:5175`.
- WebM fixture: **no ffmpeg on host** → generated browser-natively via headless Chromium + MediaRecorder (canvas.captureStream → VP9 WebM, 24 KB EBML-verified, moving frame counter). File: `apps/web/e2e/fixtures/test-video.webm`.
- Synthetic OBJ fixture: `packages/core/test/fixtures/column-room.obj` (deterministic 20×20 m room, 4 KOLOM_* pillars, 2 walls, floor).

## Senior-review remediation (commit `5e36758`)
| # | Finding | Fix | Regression test |
|---|---|---|---|
| P1-1 | `deleteProject` permanently erased project + versions | Replaced with non-destructive `trashProject`/`restoreTrashedProject` (`trashedAt` marker); trashed data stays in `listSavedProjectSnapshots` protection; purge deferred to owner-approved retention card | `trashProject keeps versions and record…`, `trashProject keeps versions… (replaces destructive deleteProject)` |
| P1-2 | `loadProject` returned invalid snapshots | `validateProjectSnapshot` now classifies `fixable: 'missing-name'` (legacy, synthesized) vs `corrupt` (typed violations); `loadProject` throws `ProjectStorageError('corrupt')` fail-closed | `loadProject fails CLOSED on corrupt snapshot but still tolerates fixable legacy name` |
| P1-3 | `saveSnapshotAs` used upsert | CREATE-ONLY transaction (`store.add`), `tx.abort()` on collision, typed `'conflict'` error naming the existing project | `saveSnapshotAs is CREATE-ONLY: rejects destination ID collision without overwriting` |
| P1-4 | `activeLockDepth` global counter | Explicit `LockContext` (Symbol token) passed through; only the SAME live token counts as nested; independent async ops still queue on the real lock | `serializes concurrent two-tab assign/save and delete under shared lock…` |
| P1-5 | presence TTL treated as proof of death | `readActiveOtherTabs` now returns suspended/stale tabs as STILL PROTECTED (>3×TTL only triggers housekeeping removal, never reference exemption); only explicit unload clears protection | `protects assets open/unsaved in another active browser tab and ignores expired dead tabs` (asserts BOTH fresh and stale tabs protected) |
| P2-1 | in-lock errors re-wrapped as lock errors | `verifyAndDeleteMediaAsset` rethrows original error when failure occurred inside the locked body (`lockOwned` flag); `CoordinationLockError` only for genuine acquisition failures | existing quota/abort tests + guard flow (no wrap) |
| P2-2 | IDB blocked/upgrade/cleanup unhandled | `openDb` (projects + media): `onblocked` → typed `'blocked'` error, `onversionchange` closes promptly; blocked-then-success race aborts with retry hint | type-level coverage; browser E2E exercises real multi-tab open |

## Targeted unit gate at `5e36758`
- `bun run typecheck` → exit 0
- `bun run test` → **69 pass, 0 fail**, 555 expect() calls, 7 files (includes new fixture-based core tests)
- `bun run build` → exit 0

## Playwright E2E (in progress)
- `playwright.config.ts`: single worker, serial specs, dev-server managed, `reuseExistingServer`.
- Specs: `f04-persistence.spec.ts` (save/history/Save As/restore/corrupt/trash), `crosstab-media.spec.ts` (trash→restore ID+Blob, BroadcastChannel auto-refresh), `webm-playback.spec.ts` (real WebM upload/assign/reload/shared, non-media clean path).
- Results recorded in follow-up evidence entry.
