# Batch 2 Evidence — F-04, Quota/Storage Failure, Trash/Restore (2026-12-03)

- **Branch**: `automation/veldlux-mvp`
- **Candidate SHA**: `5352f6c` (builds on `cca28c4` and `44aba66`)
- **Cards**:
  - `cmx5xdluf002tp701ye76uo5t` — Bangun penyimpanan, riwayat versi dan pemulihan proyek (F-04)
  - `cmx5xdq5w002zp701vlnnsp7o` — Tangani kuota dan kegagalan penyimpanan media serta proyek
  - `cmx5xdtzd0035p701g2d21zb8` — Sediakan Sampah, pemulihan dan relink aset media

## Gates Run on Exact SHA `5352f6c` (pre-evidence commit)
- `bun run typecheck`: exit 0 (`@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`)
- `bun test apps/web/test`: exit 0 — **31 pass, 0 fail, 142 expect() calls across 4 files** (`projectLibrary.test.ts`, `mediaLibrary.test.ts`, `mediaDeleteGuard.test.ts`, `videoTexture.test.ts`)
- `bun run build`: exit 0 (`@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web` built in 17.75s)
- Note on `packages/core/test/media-assets.test.ts`: 2 tests fail in isolated worktrees without untracked `Sample Project Test/Sample 2/wahana_3d_v3_m.obj` (preset fallback has no columns).

## Independent Review (`wf_5d09170d-c60` on `cca28c4`)
3 perspective-diverse lenses (`data-integrity`, `f04-acceptance`, `ui-regression`) + adversarial verification caught 6 real issues, all fixed in `5352f6c`:
1. `App.tsx`: `savedRevisionRef` read post-dispatch `store.getState().revision` after `REPLACE_PROJECT` (+1 bump).
2. `App.tsx`: `handleSaveProject` async race fixed (`setSaveStatus` checks `store.getState().revision === cur.revision`).
3. `App.tsx` + `projectRehydration.ts`: `floorplan` (`SET_VENUE`) and `projector` (`UPSERT_PROJECTORS`) relink handlers fixed.
4. `ProjectsModal.tsx`: `Restore` guarded by `runWithUnsavedGuard` when active project has unsaved changes.
5. `projectLibrary.ts`: `r.onerror` added to `store.get(id)` calls so `saving` never hangs.
6. `projectLibrary.ts`: `makeVersionId` adds random suffix and uses `versions.add()` to prevent cross-tab version ID collisions.

## Remaining Unverified / Next
- Real multi-tab browser QA (cross-tab lock & LiveSync — card `cmx5xe0vw003hp7016ij1le6w`) and real WebM browser playback QA (`cmx5xe3lz003np7011hbhfhqb`) are next in Batch 2.
- Permanent hard delete / GC (`cmx5xdy4o003bp70142rlckpw`) remains disabled until all Batch 2 safety gates pass.
