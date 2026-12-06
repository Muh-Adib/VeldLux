# VeldLux Studio 2.0 Refinement — Acceptance Evidence (2026-12-06)

- **Branch**: `feat/veldlux-p0-consolidation`
- **Verified Code SHA**: `8431709` (commits from baseline `3014fc4`: `7aed703` → `6e1a3a2` → `f493648` → `042f443` → `8431709`)
- **Draft PR**: https://github.com/Muh-Adib/VeldLux/pull/2 (kept Draft, not merged to `main`, not deployed)
- **ADR**: [ADR-002 Independent-First Projection Architecture](../../adr/ADR-002-independent-projectors-and-optional-grouping.md)

## Release Quality Gates Executed on Exact Code SHA `8431709`

| Gate | Command | Result |
|---|---|---|
| Frozen Lockfile | `bun install --frozen-lockfile` | Passed (0 changes, 244 installs checked across 319 packages) |
| TypeScript Strict | `bun run typecheck` | Passed (0 errors across `core`, `mcp-server`, `web`) |
| Headless Unit & Integration | `bun run test` | **234 pass, 0 fail** (1920 `expect()` assertions across 34 files) |
| Production Bundle | `bun run build` | Passed (`✓ built in 10.94s`) |
| Playwright Chromium E2E (`:5176`) | `VLX_E2E_PORT=5176 VLX_E2E_BASE=http://127.0.0.1:5176 bunx playwright test` | **22 pass, 0 fail** (`3.5m`) |

## Measured Browser Performance Telemetry (`8431709`)

- **Scenarios A–F & H (`[PERF A-H]`)**: `initialLoadMs=177`, `importObjMs=935`, `webglFps=46.7` (0 WebGL/shader errors, 0 page errors)
- **Responsive `1280×800` (`[PERF 1280x800]`)**: `loadMs=8498`, `switchMs=984`
- **Responsive `1440×900` (`[PERF 1440x900]`)**: `loadMs=6622`, `switchMs=1027`

## Acceptance Scenarios Matrix (A–H)

| Scenario | Scope Verified | Result | Screenshot Evidence |
|---|---|---|---|
| **A** | Blank Studio starts with 0 mandatory groups, 0 projectors; bright `Studio` / `Original` / `Sim` modes, Brightness slider, `Fit` button, 0 console/WebGL errors | **PASS** | [scenario-a-studio-blank.png](./screenshots-2026-12-06/scenario-a-studio-blank.png) |
| **B** | 3D OBJ Hall import preserves UVs/normals/albedo with unit confirmation banner (`m`/`cm`/`mm`) + Fit View; `.dwg` shows actionable conversion warning | **PASS** | [scenario-b-import-3d.png](./screenshots-2026-12-06/scenario-b-import-3d.png) |
| **C** | Effortless `+ Projector` adds standalone projector (`groupId: ''`), full `[0,1]` frame, `Independent` Inspector badge & individual Media/Fit controls | **PASS** | [scenario-c-independent-projector.png](./screenshots-2026-12-06/scenario-c-independent-projector.png) |
| **D** | Multi-projector independent operation (Wall + Nadir Floor `-90°`) keeps distinct media modes without coupling or forced blending | **PASS** | — |
| **E** | Optional User-Controlled Grouping (`Group Selected` with blend OFF by default -> toggle Blend ON -> `Delete Group` restores independent backup -> atomic Undo/Redo) | **PASS** | [scenario-e-optional-group.png](./screenshots-2026-12-06/scenario-e-optional-group.png) |
| **F** | 6-step PlayDock (`1 Venue` .. `6 Show & Walk`), grouped TopBar `Export ▾` menu (`Escape` dismiss), panel collapse persisted across browser reload | **PASS** | [scenario-f-playdock-export.png](./screenshots-2026-12-06/scenario-f-playdock-export.png) |
| **G** | Desktop responsiveness across `1280×800`, `1440×900`, `1920×1080` (`scrollWidth <= clientWidth`, `Export ▾` and Settings visible, canvas sized cleanly) | **PASS** | [1280×800](./screenshots-2026-12-06/scenario-g-responsive-1280x800.png) · [1920×1080](./screenshots-2026-12-06/scenario-g-responsive-1920x1080.png) |
| **H** | Real load/import/RAF WebGL FPS telemetry + WebM upload/assign persistence (`webm-playback.spec.ts`) | **PASS** | — |

## Unchanged Binding Constraints

- `A01`: Troupe scheduled automation remains SUSPENDED; E2E ran strictly on isolated port `5176` (`5175` untouched).
- `A03`: Auto/permanent hard-delete remains OFF (`TRASH_AUTO_DELETE_ENABLED === false`).
- Repository state: `main` (`c4e7727`), existing stashes, worktrees, and unbundled `Sample Project Test/` assets were untouched.
