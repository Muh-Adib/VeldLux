# FieldLux Architecture Trace & Next-Gen 3D Projection/Stage Studio Blueprint

> Prepared using `/chrome-devtools` runtime trace, `/codebase-design` (deep modules & clean seams), `/domain-modeling` (canonical glossary), and `/better-interface` (evidence-driven UX).

---

## 1. Complete Trace of FieldLux (`app.field-lux.com` BETA V.2)

### 1.1 Verified Runtime Stack & Core Modules
Inspected directly from live `tab t16` (`app.field-lux.com/?editor=1`):
- **Rendering & 3D Core**: React + Vite + **Three.js (`three-core`)** + **React Three Fiber (`r3f`)** + **`three-mesh-bvh` (`three-bvh`)** for fast BVH-accelerated CPU raycasting.
- **Core Subsystems**:
  1. `Engine3D` + `ProjectorSimulator`: Multi-projector projective texture shader with rung-based shader prewarming (`rung: 64 / 96`, `mappingLanes`), depth occlusion shadow maps, and automatic `>81°` fold-angle blackout masking.
  2. `manufacturerGeometryStore`: Real-brand projector & lens geometry catalog (Epson, Barco, Panasonic, Christie, etc. — throw ratio bounds, V/H lens shift limits, lumens, resolution).
  3. `outputSurfacePlanStore` + `outputPatchSourceMeta`: 6-stage mapping pipeline (`1 Outputs → 2 Surfaces → 3 Input → 4 Soft Edge → 5 Masks → 6 Show`) supporting `Shared canvas` and `Output quads · Advanced`.
  4. `AutoBlendStatus`: Overlap polygon intersection, seam percentage computation (`15–25%` ideal), feather curves (`Linear`, `Gamma 2.2`, `S-Curve`), and luminance-sum QC (`0.9–1.1×` target).
  5. `liveFieldLuxDistribution`: Real-time optical radiometry — axial throw (`mm`), beam width/height (`W = D / TR`, `H = W / AR`), center surface illuminance (`lux = Lumens / Area × cos(θ)`), luminance (`nit = lux × reflectance / π`), pixel density (`mm/px = W / ResX`), and contrast ratio (`CR`) under ambient light.
  6. `fogVolumeMath` + `FixtureHeatBaker`: Volumetric fog plumes, LED PAR / Moving Head / Flood / Lighting Panel fixtures, and vertex light-baking.
  7. `artifactIO` + `pdfUserText`: `.flx.json` import/export, Supabase cloud draft persistence (`fieldlux_project_draft_v2:<id>`), and PDF Tech Rider export.

### 1.2 Core Mathematical Formulas Verified Empirically
- **Forward vector** (Y-up, right-handed): `f = (-sin(yaw)·cos(pitch), sin(pitch), -cos(yaw)·cos(pitch))` (`0° = -Z`, `+90° = -X`, `-90° = +X`, `180° = +Z`).
- **Throw footprint**: `W = D / TR`, `H = W × (ResY / ResX)`.
- **Lens shift offset**: `ΔY = H × (V_shift / 100)`, `ΔX = W × (H_shift / 100)`.
- **Zero-keystone wall rule**: `Pitch = 0°`, `Roll = 0°`, `V-Shift = -48%..-50%` from truss height (`Y_rig`) yields `Surface Tilt = 0°` and straight vertical seams down to the baseboard.
- **Flat floor rule**: `Pitch = -90°`, `Roll = 0°`, `V-Shift = 0%`, `H-Shift = 0%`, `Yaw ∈ {0°, 90°}` yields `Surface Tilt = 0°` and zero gimbal lock.

---

## 2. Catalog of All 12 Verified FieldLux Flaws (What Our App Fixes By Design)

| # | Flaw Observed in FieldLux | Root Cause | Permanent Fix in Our New App |
|---|---|---|---|
| 1 | **100× FBX Scale Bug** (`15,862,500 mm`) | FBX `cm` imported as `m` without auto-sanity check | Auto-detect unit scale on import + live human-scale reference (`1.75 m` figure) & 1-click unit confirmation |
| 2 | **Giant Ground Slab (`Group1`) Pollution & Reload Reset** | Oversized site mesh included in bbox & `Detect surfaces…`, and hide state resets on reload | Automatic outlier-mesh detector (>3× building footprint) with persistent `excludeFromAnalysis` persisted in project state |
| 3 | **WebGL `Context Lost` Blank Meshes** | In-place context restore fails to rebuild FBX VBOs/projection shaders | Explicit `webglcontextrestored` resource rebuild pipeline + instanced projector shader (zero 64-lane shader recompilation stalls) |
| 4 | **`Output quads` vs `Shared canvas` Auto-Blend Deadlock** | Mixed mapping modes inside one Blend Group abort Auto-Blend completely | Unified surface-patch model where corner-pin/quad warp and shared-canvas blend compose cleanly without mutual exclusion |
| 5 | **No Truss/Ceiling Soffit Clearance Detection** | Projectors can be placed *above* a `2.85 m` concrete bridge or steel beam (`Axial throw = 345 mm`) with no warning | **BVH Clearance & Truss Auto-Snap Engine**: parses structural trusses, highlights collision/overhang blockers in real time (`throw < 1.5 m` red alert) |
| 6 | **Gimbal Lock at `Pitch = -90°` + `Yaw = 45°`** | Naive XYZ Euler decomposition corrupts to `(-63°, 129°, 0°)` (`Surface Tilt = 27°`) | Quaternion-native orientation + dedicated `Nadir (Floor) Rotation` angle around World-Y (`0°–360°`) keeping `Tilt = 0°` invariant |
| 7 | **`FixtureHeatBaker: every committed vertex read 0 lx`** | Fog/PAR fixtures placed inside/above occluding geometry or with `spotPreview` active on foggers | Strict fixture placement validation + real-time volumetric/spot raycast preview + separate fog-plume vs spotlight shadow budgets |
| 8 | **Stretched Calibration Grids (`16:10` on `30×60 m` / `69×6.3 m`)** | Fixed `1920×1200` test pattern stretched across arbitrary surface aspect ratios | **Built-in Dynamic `1:1` Metric Grid Generator**: automatically synthesizes true `1m × 1m` square tiles & perfect circles matched to each surface's exact physical `W × H` meters |
| 9 | **`STALE` Seams & Opaque Overlap Diagnostics** | Moving a projector leaves blends stale until manual `Recalculate`; overlap warnings buried in transient toasts | Real-time reactive seam solver (debounced 150 ms) + persistent on-canvas green (`15–25%`) / amber / red seam badges + 1-click **Optimize Spacing** solver |
| 10 | **Camera `Focus` Overrides Orthographic Top View** | Clicking `Focus` in `Camera · Top` resets camera to Free 3D perspective | Independent orthographic `Top / Plan`, `Section`, `Free 3D`, and `Walkthrough (1.65 m eye-level)` camera modes with preserved projection |
| 11 | **Zero Programmatic / MCP Agent API** | Agents must scrape DOM & simulate fragile clicks/inputs | **First-Class Built-in MCP Server + Local HTTP/WS Bridge** exposing exact geometry, truss, raycast, batch placement, seam audit, and screenshot tools |
| 12 | **`/better-interface` Friction** | Truncated numeric inputs (`-630` hiding `-63000`), stacked dismiss-blocking toasts, hidden `Pin` state in Play Dock, multi-select modal ambiguity | Full-width formatted numeric inputs (`m`/`mm` toggle), non-blocking status drawer, explicit active-group header, single-click media assignment, full keyboard & ARIA compliance |

---

## 3. Canonical Domain Model (`/domain-modeling`)

- **Venue**: The imported 3D architectural model (`FBX` / `GLTF` / `OBJ` / `SKP`-converted) normalized to right-handed `Y-up`, `1:1` real-world meters, with mesh groups classified as `Receiver`, `Truss`, `Occluder`, or `Excluded`.
- **RiggingTruss**: A structural beam/purlin extracted from the Venue with known world-space centerline and bottom-chord elevation (`Y_bot`), defining valid mounting anchors (`Y_rig = Y_bot - bracketDrop`).
- **Sector**: A logical show zone along the visitor walkthrough path (e.g., `Sektor 1..5`), with a defined walking vector that unambiguously determines `Dinding Kiri`, `Dinding Kanan`, and `Lantai`.
- **ScreenGroup (BlendGroup)**: A set of `ProjectorHead` units sharing one continuous `ProjectionSurface` canvas, one `SoftEdgeCurve`, and one media/calibration slot.
- **ProjectorHead**: A physical projector + lens instance backed by verified manufacturer specs (`Brand`, `Model`, `Lens`, `Lumens`, `Resolution`, `ThrowRatioMin/Max`, `VShiftMax`, `HShiftMax`), mounted in `Venue` coordinates with quaternion orientation.
- **Seam**: The overlap region between two adjacent `ProjectorHead` footprints on the same `ScreenGroup`, measured as `%` of beam width/height (`15–25%` green target) and luminance sum (`0.9–1.1×`).
- **StageFixture**: A non-projection show fixture (`LED PAR`, `Moving Head`, `LED Panel`, `Fountain Wash`, `Fog Machine`) with photometric beam angle, DMX/power metadata, and occlusion-checked aim target.
- **CalibrationGrid**: A procedurally generated `1:1` physical-aspect test texture (`m × m` squares, circles, cell IDs, color-coded per `ScreenGroup`) for instant gap/distortion/bleed QC.

---

## 4. Deep-Module Architecture (`/codebase-design`)

Six **deep modules** with small, testable **interfaces** and clean **seams** (zero business logic inside React UI components):

```mermaid
flowchart TB
    UI["Studio UI (React + R3F + /better-interface)"] --> Store["ProjectStore (Command/Undo + Persistence Seam)"]
    MCP["MCP Server (AI Agent Tools via STDIO/WS)"] --> Store
    Store --> Geo["SceneGeometryEngine (BVH, Unit Normalization, Truss/Soffit Extractor)"]
    Store --> Opt["OpticalSolverEngine (Throw, Lux/Nit, mm/px, Auto-Layout)"]
    Store --> Blend["BlendAndMaskEngine (Surface Detect, S-Curve Seam Solver, 1:1 Grid, Masks)"]
    Store --> Light["StageLightingEngine (PAR, LED Panel, Fog Plumes, Shadow Budget)"]
    Geo --> Render["WebGL2 / R3F Renderer (Instanced Projectors + Context-Loss Recovery)"]
    Opt --> Render
    Blend --> Render
    Light --> Render
```

1. **`SceneGeometryEngine`** (`packages/core/geometry`):
   - *Interface*: `loadVenue(file)`, `classifyLayers()`, `extractTrusses()`, `raycastFloorAndWalls(origin, dir)`, `checkClearance(pos, minThrowM)`.
   - *Depth*: Hides FBX/GLTF parsing, `cm→m` unit normalization, `three-mesh-bvh` acceleration, outlier slab detection, and soffit/overhang collision detection.
2. **`OpticalSolverEngine`** (`packages/core/optics`):
   - *Interface*: `measureHead(head, venue)`, `solveWallArray(wallSpan, truss, spec)`, `solveFloorArray(floorPoly, trusses, spec)`.
   - *Depth*: Hides real-brand hardware catalog validation, quaternion nadir/wall orientation (zero gimbal lock), exact lux/nit/mm-per-px radiometry, and `18–22%` green-seam spacing math.
3. **`BlendAndMaskEngine`** (`packages/core/blending`):
   - *Interface*: `detectSurfaces(groups, venue)`, `solveSeams(group, curve)`, `generateCalibration1to1(surface)`, `applyMasks(head, polygons)`.
   - *Depth*: Hides unified Shared-Canvas + Quad-Warp blending, `>81°` fold-angle clipping, luminance sum QC (`0.9–1.1×`), and procedural `1:1` metric grid synthesis.
4. **`StageLightingEngine`** (`packages/core/lighting`):
   - *Interface*: `placeFixture(fixture, venue)`, `aimAtTarget(id, point)`, `validateShadowBudget()`, `bakePreview()`.
   - *Depth*: Hides LED PAR, LED Panel, Moving Head, and Fog Machine math + automatic occlusion validation (eliminates `0 lx` heat-baker failures).
5. **`ProjectStore`** (`packages/core/store`):
   - *Interface*: `dispatch(command)`, `undo()`, `redo()`, `exportJson()`, `importFlxJson(flx)` (full compatibility with FieldLux `.flx.json`!), `exportTechRiderPdf()`.
   - *Depth*: Single source of truth shared by both the browser UI and the MCP Server (with WebSocket live sync!).
6. **`McpAgentBridge`** (`packages/mcp-server`):
   - *Interface (MCP Tools)*:
     - `venue_inspect` — returns exact 3D bounds, floor/wall polygons by Z/X slices, trusses (`Group3`), and soffit clearances.
     - `project_state` — returns all groups, projectors, fixtures, and live optical/seam QC metrics.
     - `projector_upsert_batch` — places/updates N projectors in 1 atomic undoable call with real-brand spec & clearance validation.
     - `group_configure` — creates/renames ScreenGroups, sets media or `1:1` calibration grid, runs `detectSurfaces` + `solveSeams`.
     - `lighting_upsert_batch` — places/aims LED PAR, LED Panel, and Fog Machines with occlusion checks.
     - `qc_audit` — runs full coverage-gap detection (grid-sampled floor/wall hit test), seam-range check (`15–25%`), and returns exact coordinates of any uncovered hole!
     - `viewport_capture` — captures crisp Top-Down Orthographic, Isometric, or Walkthrough (`1.65 m` eye-level) screenshots directly from the live canvas.

---

## 5. Recommended Tech Stack & Phased Build Plan

- **Monorepo**: `pnpm` / `bun` workspace at `/Users/macprom12020/.gemini/antigravity/scratch/lumastage-studio` (or user-chosen name):
  - `packages/core` — pure TypeScript headless 3D/optical/blending/lighting math + `three` + `three-mesh-bvh` (100% unit-testable with Vitest, zero DOM!).
  - `apps/web` — Vite + React 19 + TypeScript + `@react-three/fiber` + `@react-three/drei` + Tailwind CSS v4 (clean dark studio UI following `/better-interface`).
  - `packages/mcp-server` — TypeScript MCP Server (`@modelcontextprotocol/sdk`) synced in real time with `apps/web` over local WebSocket (`ws://127.0.0.1:4310`) so every MCP tool call updates the live 3D viewport instantaneously!
- **Phases**:
  - **Phase 1 (Core + 3D Viewer + `.flx.json`/FBX Import)**: Load `WAHANA_1.fbx` & `.flx.json` with auto-scale, truss/soffit detector, and real-time projected-texture shader with WebGL context-loss recovery.
  - **Phase 2 (Optical Solver + 3-Screen Auto-Blend + `1:1` Calibration + Masking)**: Interactive + batch projector placement, quaternion nadir rotation, reactive S-Curve edge blending, `1:1` metric calibration grids, and polygon/fold masking.
  - **Phase 3 (Stage Lighting + Fog + Walkthrough + Tech Rider Export)**: LED PAR, custom LED Panel, Fountain Wash, Fog Plumes, 1.65 m Walkthrough Mode, and PDF Tech Rider export.
  - **Phase 4 (Live MCP Server + `/better-interface` Polish & E2E QC)**: Full MCP tool suite synced live to the 3D viewport + full `/better-interface` audit across accessibility, layout, typography, and color contrast.
