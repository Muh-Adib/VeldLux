# A03 slice 5 — staged confirmation UI wiring in ProjectsModal Sampah view

- SHA: 0aebd1b (branch automation/veldlux-mvp)
- Slice: wire `runStagedPreviewFlow` (preview-only adapter from slice 4) into the Sampah (trash) tab of ProjectsModal.
- UI behavior: "Pratinjau Hapus" per trashed project → dry-run impact panel (project name, trashed flag, version count, media refs, missing gates, impact summary) → step 2 explicit confirm runs staged confirmation + fresh reference check inside the 60s window.
- Safety: no code path deletes anything; `deletionExecutable` is always `false`; HARD_DELETE_PRECONDITIONS (hardDeleteGate.ts) remain disabled. Auto-delete OFF.
- Narrow gate (touched package apps/web):
  - `bun run typecheck` → exit 0 (all three tsconfigs clean)
  - `bun run test apps/web/test` → 124 pass, 0 fail, 854 expect() calls, 15 files
- Next: batch-boundary full gate (`bun run typecheck && bun run test && bun run build`), then A04 equipment P0 data contract or F-09 Stage Datum.
