# VeldLux 2.0 — FieldLux Feature Parity & Roadmap Specification

> Synthesized from [FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md](../research/FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md) (100 deduplicated gaps: **22 HIGH**, **47 MED**, **31 LOW**) while preserving VeldLux's 5 core advantages (`veldlux-mcp` live parity, automatic `1:1 m` scale verification, `1:1` metric calibration grids, gimbal-lock-free `Nadir` mount, and proactive truss/soffit clearance + QC gate).

---

## Problem Statement

VeldLux Studio 2.0 already surpasses FieldLux in headless `1:1` radiometry, automated array synthesis, obstacle clearance intelligence, and AI-agent parity via `veldlux-mcp`. However, production AV engineers, lighting designers, and projection-mapping operators migrating from FieldLux face **100 concrete feature gaps**—22 of which are **HIGH-priority blockers** for real-world show delivery:

1. **No cloud persistence or crash recovery**: work lives only in local browser storage; refreshing on a crashed tab or switching machines loses unsaved projects and breaks `3D Mesh` links (`#1, #8, #60, #78, #99`).
2. **Flat scene & global material model**: imported 3D architectural models (`WAHANA.fbx`, etc.) cannot be inspected as a nested hierarchy or assigned per-mesh reflectance/gain (`#23, #52`).
3. **Incomplete Play Dock mapping & show playback**: operators cannot upload/assign video loops in the UI, map multi-surface `Output quads` (`#63`), draw `mesh grid` warps (`#64`), draw freeform polygon masks (`#65`), or run a cued `Show` timeline (`#67`).
4. **Missing studio ergonomics**: no free-roam `Walk` mode (`#38`), no floating per-beam telemetry (`#40`), no `Focus Camera` (`#16`), no `Lens Profile` / `Custom Projector` builder (`#45, #80`), and limited lighting fixture types (`#84–#86, #91`).

---

## Solution

Deliver FieldLux feature parity across **6 modular Work Packages (WP-1 through WP-6)** that can be executed independently, prioritizing the **22 HIGH** blockers first while keeping all business logic headless-testable in the core domain package and synchronized across the Web Studio and `veldlux-mcp`.

### Work Package Map (Executable Backlog)

| Work Package | Scope (Difference IDs) | Priority Mix | Executable Goal |
|---|---|---|---|
| **WP-1: Cloud Persistence, Assets & Sharing** | `#1–#5, #8, #60, #73–#78, #99` | 5 HIGH, 4 MED, 5 LOW | Cloud project drafts, autosave, `Version history`, `Save As`, `Trash`, `modelFileUrls` auto-download, cloud `Media Library`, share links, `cameraSnapshot` restore |
| **WP-2: 3D Hierarchy, Per-Mesh Materials & CAD Modeling** | `#6–#7, #17, #23–#29, #50–#53, #55` | 3 HIGH, 5 MED, 7 LOW | Nested `Scene Layers` tree, inline rename, per-layer lock/delete/exclude persistence, per-mesh `objectMaterials`, manual `SOURCE ORIENTATION` & `Scale (Uniform)`, `Modeling` primitives, direct `.pdf`/`.dwg` floor-plan import |
| **WP-3: Play Dock Pro Mapping, Warping, Video & Show Timeline** | `#61–#72, #92–#95` | 6 HIGH, 5 MED, 5 LOW | Video upload & surface assignment UI, per-surface inputs, `Output quads · Advanced` (8 quads/output), `mesh grid` warp, freeform polygon masks, cued `Show` timeline, per-edge blend controls, `AutoBlendStatus` polygon intersection |
| **WP-4: Viewport, Camera Presets, Gizmos & Photometric HUD** | `#10–#16, #30–#42, #100` | 0 HIGH, 8 MED, 13 LOW | 7 camera presets, `Focus Camera`, `Design` vs `Simulate` workspace (`Ctrl+1/2`), free-roam `Walk` mode, left gizmo bar, floating beam readout, inline `Lens View` in Heatmap, `Layout Blackout`, full shortcuts |
| **WP-5: Equipment Catalog, Lens Profiles & Inspector Ergonomics** | `#18–#19, #43–#49, #54, #79–#83` | 0 HIGH, 8 MED, 7 LOW | Browsable `Projector Library` modal, `Custom Projector` builder, separate `Lens Profile` with `throwRatioByAspect`, independent `Resolution`/`Brightness` overrides, `dimensions {w,h,d}`, `isPortrait` W×H swap, per-axis `lockedAxes`, `Circular` & `Mirror` placement UI |
| **WP-6: Stage Lighting, Volumetric Fog & Shader Performance** | `#20, #84–#91, #96–#98` | 0 HIGH, 7 MED, 5 LOW | `Moving Head Spot/Wash/Beam`, `Flood/Cyc/Blinder`, `Strobe/Flash`, local volumetric fog plumes with wind & radiometric extinction, `ambientSkyColor`, `Lighting Panel`, `FixtureHeatBaker`, rung-based shader prewarming, `autoExposureEnabled` |

*(Note: `#9, #21, #22` are folded into WP-4/WP-5 UI ergonomics; `#56–#59` are covered under WP-1/WP-3 `Play Dock` header & `Media Library` flows.)*

---

## User Stories

### WP-1: Cloud Persistence, Assets & Sharing
1. As an AV engineer, I want my project to auto-save to cloud drafts, so that a browser tab crash never loses hours of rigging work (`#1, #78`).
2. As a producer, I want to open `Version history…` and revert to an earlier revision, so that I can recover from bad layout experiments (`#2`).
3. As a user, I want `Save As…` and a `Trash` recovery bin in the Projects modal, so that I can branch proposals and restore accidentally deleted projects (`#3, #4`).
4. As an operator opening a `.flx.json` or cloud project on another machine, I want referenced 3D meshes (`modelFileUrls`) and `cameraSnapshot` to load automatically, so that the scene opens ready to present (`#8, #74`).
5. As a media designer, I want a cloud `Media Library` supporting both images and 3D models (`.fbx`, `.glb`, `.obj`, `.dae`, `.stl`, `.ply`), so that assets are reusable across projects (`#7, #60`).
6. As a lead designer, I want to generate a project `Share` link, so that clients or remote technicians can review the scene (`#99`).

### WP-2: 3D Hierarchy, Per-Mesh Materials & CAD Modeling
7. As a technical director, I want `Scene Layers` to display the full nested 3D hierarchy (groups → sub-groups → meshes) with inline double-click rename, per-layer `Lock`, `Delete`, and persistent `Exclude from analysis`, so that I can isolate giant ground slabs or specific walls cleanly (`#23–#29`).
8. As a projection designer, I want per-model/per-mesh material controls (`color`, `reflectance`, `projectionGain`, `Base Clay` preset) saved in `.flx.json`, so that dark floors and bright screens reflect accurate `nit` luminance (`#52, #75`).
9. As a CAD operator, I want manual `SOURCE ORIENTATION` (`Y-up / Z-up / X-up`), `Scale (Uniform)`, `Center on bbox`, and `Delete Model` in the Inspector, so that non-standard imports can be corrected or swapped without re-importing (`#50, #51, #53, #55`).
10. As an architect, I want to import `.pdf` or `.dwg` floor plans directly and create quick `Room / Surface / Primitive` geometry from a `Modeling` menu, so that I can mock up venues without external 3D tools (`#6, #17`).

### WP-3: Play Dock Pro Mapping, Warping, Video & Show Timeline
11. As a show operator, I want to upload and assign looping video files (`MP4`, `WebM`) to `Screen Group`s or individual surfaces in `Play Dock`, so that live show content plays in the 3D viewport (`#61, #62`).
12. As a mapping specialist, I want `Output quads · Advanced` (up to 8 independent output quads per projector) in addition to `Shared Canvas`, so that one projector can slice across a wall and adjacent pillar (`#63`).
13. As a calibration engineer, I want a multi-point `mesh grid` warp (`cols × rows`) and freeform polygon mask drawing in `Masks`, so that I can warp onto curved/irregular architecture and mask arbitrary obstacles (`#64, #65`).
14. As a show caller, I want a `Show` media timeline with cues and per-output `Calibration / Clear / Clip / Solo` controls, so that I can run timed client demos (`#66, #67`).
15. As a blending engineer, I want per-edge blend controls (`left/right/top/bottom`), custom gamma input, true overlap-polygon intersection (`AutoBlendStatus`), and live `off-face` warnings on the mapping preview canvas, so that seams are optically verified (`#71, #92–#94`).

### WP-4: Viewport, Camera Presets, Gizmos & Photometric HUD
16. As a designer, I want `Design Workspace (Ctrl+1)` and `Simulate Workspace (Ctrl+2)`, 7 camera views (`Top/Bottom/Front/Back/Left/Right/Free 3D`), `Focus Camera`, and full keyboard shortcuts (`Ctrl+O/I/S/Shift+S`), so that navigation matches industry-standard CAD/AV tools (`#11, #12, #16, #100`).
17. As a client presenter, I want a free-roam `Walk mode` (`WASD` + `Q/E` + `Esc/G`) alongside the rail walkthrough, plus `Layout Blackout` and `Grid On/Off`, so that I can inspect any corner of the venue (`#22, #38, #41`).
18. As a rigging engineer, I want a left gizmo toolbar (`Move / Rotate / Measure / Model center snap / Beam cone / Projector array`), a floating draggable `Heatmap` panel with inline `Lens View / Scene View` + `Max lux` + `Deviation %`, and floating per-beam readouts (`lx, nit, mm/px, W×H, throw`), so that telemetry is visible without leaving the viewport (`#31–#37, #40`).

### WP-5: Equipment Catalog, Lens Profiles & Inspector Ergonomics
19. As a system designer, I want a browsable `Projector Library` modal, a `Custom Projector` builder, and a separate `Lens Profile` selector with `throwRatioByAspect` and physical `dimensions {w,h,d}`, so that I can model any brand/lens combination accurately (`#18, #45, #79–#82`).
20. As an operator, I want independent `Resolution` and `Brightness (lm)` overrides, `Power (W)` display, `isPortrait` W×H telemetry swap, per-axis `lockedAxes` checkboxes, and `Circular` / `Mirror` array modes in the Placement modal, so that rigging constraints are respected (`#19, #43, #44, #46, #48, #83`).

### WP-6: Stage Lighting, Volumetric Fog & Shader Performance
21. As a lighting designer, I want distinct `Moving Head Spot / Wash / Beam`, `Flood / Cyc / Blinder`, and `Strobe / Flash` fixtures controlled from a central `Lighting Panel`, plus `ambientSkyColor` and `FixtureHeatBaker` vertex baking, so that stage lighting looks realistic (`#20, #84, #85, #87–#90`).
22. As a radiometry engineer, I want local volumetric fog plumes with wind (`speed/dir/gust`) that attenuate projector `lux` readouts, plus rung-based shader prewarming and `autoExposureEnabled` tone mapping, so that large 60-projector rigs render smoothly without compile hitches (`#86, #91, #96–#98`).

---

## Implementation Decisions

- **Respect Core-First Architecture (ADR-0001, ADR-0002, ADR-0003)**: All geometry, optics, seam intersection, radiometric fog extinction, and state mutations remain in the headless core domain package and execute as atomic, undoable commands on `ProjectStore` with `revision` and `originClientId` stamps for echo-free `LiveSync` and `veldlux-mcp` parity. Zero business logic may live in React UI components.
- **Persistence & Asset Storage Abstraction (WP-1)**: Introduce a storage adapter interface in the application layer supporting both local IndexedDB/filesystem fallback (offline-first) and cloud draft/asset persistence (Supabase or configurable S3/REST backend). Extend the project schema with `version`, `cameraSnapshot`, `modelFileUrls`, `objectMaterials`, and `trash` soft-delete metadata while keeping `.flx.json` v1.1 round-trip compatibility.
- **Hierarchical Scene Graph & Per-Mesh Materials (WP-2)**: Extend the `Venue` layer model to support parent-child node trees, persistent `excluded` / `locked` flags, and a `materialByLayerId` map (`color`, `reflectance`, `projectionGain`, `preset`). Wire per-mesh material uniforms into the GPU `receiver` shader so floor/wall/column materials evaluate independently.
- **Advanced Output Mapping & Show Timeline (WP-3)**: Extend `ScreenGroup` and `ProjectorHead` state models with `outputQuads` (up to 8 quads per head), `meshWarpGrid` (`cols`, `rows`, `points` evaluated in the receiver shader), freeform `PolygonMask` editing commands, video `MediaAsset` assignment (`VideoTexture` transport already exists in core), and a `ShowTimeline` cue model (`cues`, `playhead`, per-output `solo/clip/clear`).
- **Viewport, Catalog & Lighting Extensions (WP-4, WP-5, WP-6)**:
  - Add camera preset & free-roam `Walk` state to viewport camera controls without breaking `Nadir` gimbal-lock-free orientation.
  - Decouple `LensProfile` (`throwRatioByAspect`, `vShiftMax`, `hShiftMax`) and `dimensions {w,h,d}` from `ProjectorSpec` so lenses can be swapped independently and custom units built.
  - Extend `StageFixture` kinds (`moving-head-spot`, `moving-head-wash`, `moving-head-beam`, `flood-cyc-blinder`, `strobe-flash`) and add `fogVolume` wind parameters + Beer-Lambert extinction into photometric evaluation.
  - Add rung-based shader prewarming on project/rig load to eliminate WebGL compile hitches on 32–64 projector rigs.

---

## Testing Decisions

### Proposed Testing Seams (Highest Possible Seam)
1. **Primary Seam — `ProjectStore` + Headless Core (`bun test`)**: Test all new commands, schema migrations (`.flx.json` round-trip), `meshWarpGrid` UV mapping, `outputQuads` slicing, `objectMaterials` photometric `nit` calculations, fog radiometric extinction, `LensProfile` clamping, and `ShowTimeline` cue state transitions through `ProjectStore.dispatch()` and pure core exports without a browser.
2. **Secondary Seam — `veldlux-mcp` Contract**: Verify any new batch/modeling/timeline/material tools via the existing in-memory sync pair so AI agents and UI stay 1:1.
3. **E2E UI Seam — `agent-browser` Verification**: For UI-only interactions (nested `Scene Layers` tree, freeform mask drawing, `Walk` mode `WASD`, floating `Heatmap`/`Lens View`, video playback console cleanliness), run automated `agent-browser` checks against the live dev server (`0` console errors, visual screenshot proof).

*Prior art*: Existing unit/integration suites in `packages/core` (`optics`, `blending`, `photometrics`, `store`, `assets`) and the multi-asset `Sample Project Test/` verification harness.

---

## Out of Scope

- Replicating FieldLux's known architectural flaws (100× `cm-as-m` import bug, Euler gimbal lock at `Pitch = -90°`, stretched fixed-ratio test grids, missing truss/soffit clearance detection).
- Disabled/placeholder FieldLux features such as `Report Builder…` (VeldLux already exports Markdown + HTML/PDF Tech Riders).
- Native desktop/C++ plugins; VeldLux remains browser + headless Bun/WebSocket MCP.

---

## Further Notes

- **Recommended Execution Order**: Start with **WP-1** (cloud/crash safety) and **WP-3** (video UI + mesh warp + freeform masks + output quads), as these account for 11 of the 22 `HIGH` blockers, followed by **WP-2** (nested hierarchy + per-mesh materials), then **WP-4/WP-5/WP-6**.
- **Issue Tracker Note**: No external issue tracker (`GitHub`/`Linear`) was configured for `/to-spec` (run `/setup-matt-pocock-skills` if you want these Work Packages auto-published as individual tracker issues with `ready-for-agent` labels).
