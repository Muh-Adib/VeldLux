# VeldLux Architecture (`/codebase-design`)

VeldLux is structured around **six deep modules** separated by clean **seams**. Each module hides complex 3D, optical, photometric, or protocol logic behind a small, testable interface.

## Module Map & Seams

| Module | Package | Interface (Small Surface) | Depth (Hidden Complexity) |
|---|---|---|---|
| **SceneGeometryEngine** | `packages/core/src/geometry.ts` | `normalizeVenue()`, `classifyLayers()`, `extractTrusses()`, `raycastSurface()`, `checkClearance()` | Unit auto-correction (`cm → m`), outlier slab exclusion (`Group1`), BVH ray-triangle/box intersection, soffit/bridge collision detection |
| **OpticalSolverEngine** | `packages/core/src/optics.ts` | `measureHead()`, `computeFootprint()`, `solveFloorGrid()`, `solveWallSpan()` | Verified manufacturer catalog enforcement, gimbal-lock-free nadir/wall math, exact `lux` / `nit` / `mm/px` radiometry, `18–24%` green-seam layout synthesis |
| **BlendAndMaskEngine** | `packages/core/src/blending.ts` | `detectSurfaces()`, `solveSeams()`, `auditCoverage()`, `buildCalibrationSpec()` | Unified shared-canvas + quad-warp seam math, `S-Curve`/`Gamma 2.2` luminance-sum QC, `>81°` fold-masking, exact `1:1` physical-aspect calibration grid math |
| **StageLightingEngine** | `packages/core/src/lighting.ts` | `validateFixture()`, `aimFixtureAt()`, `auditShadowBudget()` | LED PAR, LED Panel, Fountain Wash, Moving Head & Fog Machine occlusion checks (eliminating `0 lx` heat-baker errors) |
| **ProjectStore** | `packages/core/src/store.ts` | `dispatch()`, `undo()`, `redo()`, `importFlxJson()`, `exportJson()`, `generateTechRiderMarkdown()` | Atomic command history, full FieldLux `.flx.json` import compatibility, single source of truth shared by Web UI and MCP Server |
| **McpAgentBridge** | `packages/mcp-server` | 10 MCP Tools over STDIO + WebSocket (`ws://127.0.0.1:4310`) | Live bi-directional state sync between AI agents and the 3D browser viewport, batch placement, gap-finder QC audit |

## Design Invariants
1. **Zero business logic in UI components**: `apps/web` renders state from `ProjectStore` and dispatches commands; all math lives in `packages/core` and is tested headlessly via `bun test`.
2. **Real-brand hardware only**: `ProjectorHead` creation validates Throw Ratio, V-Shift, H-Shift, and Lumens against `packages/core/src/catalog.ts` unless explicitly marked `Custom`.
3. **WebGL resilience**: `Viewport3D` registers `webglcontextlost` / `webglcontextrestored` handlers and uses lightweight uniform-driven projective textures so 60+ projectors never crash Chrome's GPU process.
4. **Live MCP Parity**: Every operation a human can do in the studio UI (import, classify layers, place projectors/lights, detect surfaces, solve seams, switch to `1:1` calibration, run QC audit) is exposed as a deterministic MCP tool.
