# A04 equipment P0 — slice 8: extended handoff ZIP (rider + scaled plan, pure core)

Card: cmx5xdluf002tp701ye76uo5t (F-04/a04). Branch: automation/veldlux-mvp.

## Command (exact)

```bash
cd /Users/macbook/code/VeldLux/.termul/worktrees/automation-8e4dddaa
bun install --frozen-lockfile   # (first run only; worktree was empty of node_modules)
bun run typecheck
bun run test
```

## Results

- `bun install --frozen-lockfile`: exit 0 (478 packages installed).
- `bun run typecheck`: exit 0 (after dependency install; the worktree's
  node_modules was absent, so an initial run failed on missing packages —
  environment issue, not code).
- `bun run test`: exit 0 — **163 pass, 0 fail, 1163 expect() calls across 22
  files**. (Before install the runner reported missing-package errors for
  `three` / `fake-indexeddb` / `@veldlux/core` — all resolved by the frozen
  install; no code changes were needed to make tests pass.)

## Slice 8 implementation

`packages/core/src/handoffZip.ts` extended to bundle the slice 7 documents:

- New fixed ZIP entries (deterministic order):
  - `RIDER.txt` — from `riderToText(project, inventory, qc, meta)`.
  - `PLAN-A3.svg` — from `planToSvg(project, meta)` (default target 1:100).
- `HandoffPackageInputs` now takes optional `qc: BomQcReport | null`
  (null keeps manifest/RIDER vocabulary consistent: QC N/A).
- `HandoffPackageMeta` unchanged; manifest updated to list the two new
  entries so the manifest always matches the archive contents.
- Determinism preserved: identical snapshots produce byte-identical ZIPs;
  entry order fixed: MANIFEST.md, project.json, BOM.csv, BOM.xlsx, RIDER.txt,
  PLAN-A3.svg.
- No new dependencies (A07 respected); all code in pure `packages/core`.

Tests added in `packages/core/test/handoff-zip-slice8.test.ts` (synthetic
fixtures only):

- entries present, named and in fixed order (unzip + list names);
- manifest lists all six entries;
- RIDER.txt content matches `riderToText` byte-for-byte;
- PLAN-A3.svg content matches `planToSvg` byte-for-byte;
- byte-identical ZIPs for identical inputs; different revision ⇒ different
  bytes;
- QC null path keeps rider manifest vocabulary (no crash, N/A handling).

## Exit codes

| command | exit |
|---|---|
| bun run typecheck | 0 |
| bun run test | 0 |

## Limits / not claimed

- Printed-scale dimensional verification of the SVG, PDF rendering, and
  offline re-open of the ZIP in the web app are NOT covered here (batch
  boundary work). No physical output, measured accuracy or rigging approval
  is claimed.
- No real client data used; synthetic fixtures only.
