# F-08 slice 3: 13-point lens view distribution provenance — 2026-12-04

Card: cmx61s4fl007vp701rwhlhyit (F-08 shared photometry + estimated/measured separation)
Head at start: 2688057 (slice3 by prior run — core optics/types/UX notices, verified present on remote).

## Verification of prior slice (2688057)
- `bun install --frozen-lockfile` → exit 0 (478 packages)
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 73 pass / 0 fail, 701 expect(), 8 files (incl. 13-point provenance test)
- UX provenance notices present in HeatmapOverlayPanel + LensViewModal (apps/web/src/components/StudioModals.tsx)

## This run's incremental change
- mcp-server `lens_view_13pt` tool description now states all values are
  `estimated:simulation`, not measured on site (packages/mcp-server/src/server.ts).
- Added mcp-server test packages/mcp-server/test/lens-view-provenance.test.ts asserting
  `dist.provenance === 'estimated:simulation'`, non-empty assumptions with a
  "not measured on site" entry, and 13 samples.

## Gate after change
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 73 pass / 0 fail (mcp test collected by root bun test)

No measured/physical values claimed anywhere. No new card slice required; this
closes the provenance gap on the last 13-point consumer (MCP tool text).

## Final gate (after test-suite inclusion)
- `bun run typecheck` → exit 0
- `bun run test` → exit 0: 74 pass / 0 fail, 706 expect(), 9 files (incl. mcp-server lens-view provenance test)
