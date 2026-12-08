# Review report — branch automation/veldlux-mvp, candidate 4bc7d12

## Scope
- Candidate SHA: `4bc7d12665a7eafeeb1f729fbd5d5e97d2086ac5` (short `4bc7d12`), verified via `git rev-parse`.
- STATE.json (on branch head 67e10ea) names candidate_sha 4bc7d12, current_card "a04-equipment-p0 slice 5 (BOM XLSX export)", attempt_count 1, writer_lock null. Review worktree: /private/tmp/vlx-review-4bc7d12 (detached at 4bc7d12).
- Commit: feat(F-11 a04 slice5) — adds packages/core/src/zipStore.ts (116 L), packages/core/src/xlsxWriter.ts (95 L), packages/core/src/bomXlsx.ts (69 L), index.ts export additions, and tests packages/core/test/zip-store.test.ts, packages/core/test/bom-xlsx.test.ts. 486 insertions, 0 deletions, pure additive; no UI, no Sample Project Test/ paths, no secrets, no destructive code, no new dependencies.

## Commands executed on the exact SHA (real output)
- `git rev-parse 4bc7d12` → 4bc7d12665a7eafeeb1f729fbd5d5e97d2086ac5 (exit 0)
- `bun install --frozen-lockfile` → exit 0 (478 packages) — required before gates; bun 1.3.12
- `bun run typecheck` → exit 0
- `bun run test` → exit 0; 154 pass / 0 fail, 1087 expect() calls, 20 files (matches developer claim: 142 → 154, +12 new tests)
- `bun run build` (full batch-boundary gate run proactively) → exit 0 (core, mcp-server, web all exit 0)

## Acceptance criteria comparison (contract Batch 5, F-11 cmx61sbhw008jp701vjouejcz; MVP-ACCEPTANCE.md)
- "XLSX/CSV: equipment/BOM, patch/power/network sesuai data yang tersedia" — BOM XLSX implemented from the approved slice-1 `computeEquipmentInventory` contract; mirrors slice-3 CSV row order (revision-comparable). Patch/power/network full coverage is explicitly deferred; not claimed by this slice. OK as groundwork.
- Unknown fields = Unknown, irrelevant = N/A, never zero-faked: verified in code (null lumens → 'N/A', unresolved spec → 'Unknown projector (…)' + 'unresolved-spec' provenance, notes default 'N/A'); tests cover it.
- No invented manufacturer data, no measured vocabulary: disclaimer embedded as trailing rows; provenance labels pass through. No physical/measured claims made.
- Determinism: fixed DOS date/time, STORE method, insertion order; tests assert byte-identical output and CRC vectors ("" → 0, "123456789" → 0xcbf43926 — independently known-correct).
- Nol logika bisnis di UI: none added; all logic in packages/core. OK.
- Regression risk to Batch 1: additive-only diff to packages/core exports; full gate incl. build passes. No data-safety issues.

## Issues (non-blocking observations)
1. Evidence gap: STATE.json evidence_paths (at candidate SHA and at 67e10ea) list `docs/automation/evidence/a04-bom-xlsx-export-2026-12-05.md`, but that file does not exist in the 4bc7d12 tree — it was only added in the follow-up state commit 67e10ea. Reviewer can read it from 67e10ea, but the file referenced by the candidate checkpoint should exist at the candidate commit (or STATE at candidate should not reference it). Minor housekeeping for next run.
2. Evidence claims "exit 0" for narrow gate without stating bun version / install step; independently reproduced here (bun 1.3.12, frozen-lockfile install required first — typecheck fails with TS2688 without node_modules).
3. Structural XLSX validation only (developer-declared limit, correctly disclosed): archive/OOXML parts verified but not opened in a real spreadsheet app; per contract this belongs to F-11 acceptance at batch boundary. Not a defect for this slice, but must not be counted as XLSX acceptance yet.
4. `inventoryToXlsx` hard-codes sheet name "BOM" inside xlsxWriter's WORKBOOK constant while taking sheet.name as parameter — harmless for the single-sheet use, but a latent API trap (buildXlsx({name: 'X'}) still writes sheet name BOM). Cosmetic/next-run polish, not acceptance-relevant.

## Verdict
PASS — all gates re-executed on exact candidate SHA with real exit codes: typecheck 0, test 0 (154/154), build 0. Additive pure-core slice, contract-consistent, no Batch 1 regression or data-safety risk. Issues 1–4 are recorded for the next run, not repair-blocking.
