# VeldLux Studio 2.0 Refinement — Acceptance Evidence (2026-12-06)

- **Branch**: `feat/veldlux-p0-consolidation`
- **Verified Code SHA**: `84fb11e` (commits from baseline `3014fc4`: `7aed703` → `6e1a3a2` → `f493648` → `042f443` → `8431709` → `d8d0515` → `84fb11e`)
- **Draft PR**: https://github.com/Muh-Adib/VeldLux/pull/2 (kept Draft, not merged to `main`, not deployed)
- **ADR**: [ADR-002 Independent-First Projection Architecture](../../adr/ADR-002-independent-projectors-and-optional-grouping.md)

## Release Quality Gates Executed on Exact Code SHA `84fb11e`

| Gate | Command | Result |
|---|---|---|
| Frozen Lockfile | `bun install --frozen-lockfile` | Passed (0 changes, 244 installs checked across 319 packages) |
| TypeScript Strict | `bun run typecheck` | Passed (0 errors across `core`, `mcp-server`, `web`) |
| Headless Unit & Integration | `bun run test` | **234 pass, 0 fail** (1920 `expect()` assertions across 34 files, `[4.29s]`) |
| Production Bundle | `bun run build` | Passed (`✓ built in 9.08s`) |
| Playwright Chromium E2E (`:5176`) | `VLX_E2E_PORT=5176 VLX_E2E_BASE=http://127.0.0.1:5176 bunx playwright test` | **22 pass, 0 fail** (`2.9m`) |

## Measured Browser Performance Telemetry (`84fb11e`)

- **Scenarios A–F & H (`[PERF A-H]`)**: `initialLoadMs=85`, `importObjMs=535`, `webglFps=31.1` (0 WebGL/shader errors, 0 page errors)
- **Responsive `1280×800` (`[PERF 1280x800]`)**: `loadMs=6284`, `switchMs=1395`
- **Responsive `1440×900` (`[PERF 1440x900]`)**: `loadMs=6873`, `switchMs=2082`

## Defect-First Code Audit & Remediation Log

- Independent `research` subagent (`a2fbb5d1-ae5f-422f-ab75-940e0552bb58`) failed with `RESOURCE_EXHAUSTED (429)` due to transient individual quota exhaustion.
- Planning model executed the defect-first audit across `3014fc4..d8d0515`, finding **4 P1 + 1 P2**, all fixed in `84fb11e` and re-verified across the full release gate:
  1. **P1-1 (`Viewport3D.tsx`)**: Scoped per-venue `ShaderMaterial` allocation via `useMemo` with clean disposal on venue replacement/unmount instead of mutating `useRef` during render.
  2. **P1-2 (`App.tsx`)**: Replaced `setSettings` side-effects inside `setLayoutPrefs` updater with synchronous `layoutPrefsRef` + sibling state updates and `resizeCleanupRef` window listener cleanup on unmount.
  3. **P1-3 (`App.tsx`, `TopBar.tsx`)**: Added fail-closed `workspaceMode === 'simulate'` guard in `handleImport3DModel` and disabled `topbar-import-3d-btn` during `Simulate`.
  4. **P1-4 (`InspectorPanel.tsx`)**: Wrapped independent projector `saveMediaAsset` upload in `try/catch` with `meta.kind !== 'model'` validation and inline error alert.
  5. **P2-1 (`AddProjectorPopover.tsx`)**: Exposed editable numeric `Z (m)` coordinate field alongside `X (m)` and `Y (m)`.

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
