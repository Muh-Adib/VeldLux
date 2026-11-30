# VeldLux 2.0 — Visual Production Planning, FieldLux Parity & Field Execution Specification

> Synthesized from [FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md](../research/FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md) (100 deduplicated gaps: **22 HIGH**, **47 MED**, **31 LOW**) and the filled stakeholder questionnaire [to-questionnaire-instalasi-visual-dan-asset.md](../../to-questionnaire-instalasi-visual-dan-asset.md), while preserving VeldLux's 5 core advantages (`veldlux-mcp` live parity, automatic `1:1 m` scale verification, `1:1` metric calibration grids, gimbal-lock-free `Nadir` mount, and proactive truss/soffit clearance + QC gate).

---

## Problem Statement

VeldLux Studio 2.0 already surpasses FieldLux in headless `1:1` radiometry, automated array synthesis, obstacle clearance intelligence, and AI-agent parity via `veldlux-mcp`. However, production AV engineers, lighting designers, show callers, and projection-mapping operators face **100 FieldLux feature gaps** plus **real-world field execution requirements**:

1. **No offline-first + cloud persistence or crash recovery**: work lives only in local browser storage without cloud drafts, version history, or full offline playback guarantees (`#1, #8, #60, #78, #99`).
2. **Flat scene, single-datum & global material model**: imported 3D architectural models (`WAHANA.fbx`, etc.) cannot be inspected as a nested hierarchy, assigned per-mesh reflectance/gain (`#23, #52`), or mapped to custom stage rigging datums (`Origin 0,0,0` at front-center stage).
3. **Incomplete Play Dock mapping & show playback**: operators cannot upload/assign video loops in the UI, map multi-surface `Output quads` (`#63`), draw `mesh grid` warps (`#64`), draw freeform polygon masks (`#65`), or run a cued/timecoded `Show` timeline (`#67`) with `GO/Standby/Blackout/Fallback` controls.
4. **Coupled equipment model & missing field-delivery exports**: `ProjectorSpec` and `LensProfile` are not yet separated many-to-many (`#45, #80`), `LED Wall` lacks modular cabinet/processor hierarchy, `DMX/IP/Power` conflict validation is missing, and field crews need a unified single-source export bundle (`PDF A4` Tech Rider, `PDF A3` scaled 2D drawings, `XLSX`, `CSV`, and offline `ZIP Project Package`).

---

## Solution

Transform VeldLux 2.0 into a **Visual Production Planning & Field Execution Platform** across **7 modular Work Packages (WP-1 through WP-7)**, keeping all business logic headless-testable in `packages/core` and synchronized 1:1 across Web Studio and `veldlux-mcp`.

### Work Package Map (Executable Backlog)

| Work Package | Scope (Difference IDs & Questionnaire) | Priority Mix | Executable Goal |
|---|---|---|---|
| **WP-1: Offline-First Persistence, Cloud Assets, Versioning & RBAC Sharing** | `#1–#5, #8, #60, #73–#78, #99` + Q4.1, Q4.3 | **P0** (5 HIGH, 4 MED, 5 LOW) | Full offline playback/mapping (zero cloud dependency during show), cloud project drafts, autosave, `Version history`, `Save As`, `Trash`, `modelFileUrls` auto-download, UUID + `SHA-256` `Media Library` with immutable asset versions & relinking, private RBAC `Share` links, `cameraSnapshot` restore |
| **WP-2: 3D Hierarchy, Stage Datum, Per-Mesh Materials & CAD Modeling** | `#6–#7, #17, #23–#29, #50–#53, #55` + Q1.2, Q5 | **P0** (3 HIGH, 5 MED, 7 LOW) | Nested `Scene Layers` tree, inline rename, per-layer lock/delete/exclude persistence, per-mesh `objectMaterials`, manual `SOURCE ORIENTATION` & `Scale (Uniform)`, `Custom Stage Datum` (`X` right/left, `Y` depth, `Z` up display/export over internal `Y-up` `1:1 m` core), venue vs stage elevation, datum lock, `Survey/As-built` mode, `Modeling` primitives, `.pdf`/`.dwg` floor-plan import |
| **WP-3: Play Dock Pro Mapping, Warping, Video & Show Timeline** | `#61–#72, #92–#95` + Q3.2, Q4.1, Q4.2 | **P0/P1** (6 HIGH, 5 MED, 5 LOW) | Video upload & surface assignment UI (`MP4/WebM/MOV`, proxy metadata for `ProRes/DXV/HAP/NotchLC`, configurable FPS `23.976–60`), `Output quads · Advanced` (8 quads/output), `mesh grid` warp (`3×3`+ configurable), freeform polygon masks, calibration decoupled from media, 3-mode `Show` timeline (`Playlist`, `Cue-based`, `Timecode LTC/MTC/OSC/MIDI`), operator controls (`GO`, `Standby`, `Blackout`, `Fallback`, `Override`), per-edge blend & `AutoBlendStatus` |
| **WP-4: Viewport, Camera Presets, Gizmos & AVIXA Photometric HUD** | `#10–#16, #30–#42, #100` + Q3.3 | **P0/P1** (0 HIGH, 8 MED, 13 LOW) | 7 camera presets, `Focus Camera`, `Design` vs `Simulate` workspace (`Ctrl+1/2`), free-roam `Walk` mode, left gizmo bar, floating beam readout, inline `Lens View` in Heatmap, `Layout Blackout`, AVIXA `15:1 / 50:1` contrast & venue presets (`100–1000+ lux`, `100–5000+ nit`), estimated vs measured heatmap toggle |
| **WP-5: Equipment Catalog, Decoupled Profiles, LED Wall & Inspector Ergonomics** | `#18–#19, #43–#49, #54, #79–#83` + Q2.1, Q2.2, Q2.5, Q6 | **P0** (0 HIGH, 8 MED, 7 LOW) | Separate `Device Profile`, `Physical Inventory` (serial/asset ID/vendor), `Device Instance`, and `Show Configuration`; `Lens Profile` many-to-many with `throwRatioByAspect` & UST/folded optics formula; P0 Indonesia catalog (`Epson EB-PU2220B`, `Panasonic PT-RZ120`, `PT-RQ25K`) & P1 (`Barco UDM-4K22`, `Christie Griffyn 4K35-RGB`); `Custom Projector` & `Custom Lens` P0; modular `LED Wall` hierarchy (`ROE BP2V2`, `Absen`, `Unilumin`, `INFiLED`) + cabinet/pixel/power calculator; `Device Substitution` recalc; `isPortrait` & `lockedAxes` |
| **WP-6: Stage Lighting, Volumetric Fog, Collision Engine & Shader Performance** | `#20, #84–#91, #96–#98` + Q2.3, Q2.4, Q3.1 | **P0/P1** (0 HIGH, 7 MED, 5 LOW) | `Moving Head Spot/Wash/Beam`, `Flood/Cyc/Blinder`, `Strobe/Flash` (photosensitive warning), `GDTF/MVR` exchange, `Smoke/Fog/Haze` (`Fog/Haze/Low Fog`, `ANSI E1.5/E1.23-2023`, Beer-Lambert $T = e^{-\beta d}$), granular `Collision Engine` (`physical`, `ventilation 500mm`, `maintenance 600mm`, `cable 150mm`, `optical occlusion`, `door swing`, `swept volume`), `Lighting Panel`, `FixtureHeatBaker`, rung-based shader prewarming, `autoExposureEnabled` |
| **WP-7: Field Delivery, Tech Rider (A4/A3), BOM, Patch Validation & Offline Package** | Q1.1, Q1.3, Q5 | **P0** | Single-source export bundle: `PDF Tech Rider (A4)`, `PDF 2D Scaled Drawings (A3)` (floor plan, front/side elevation, section, projection coverage), `XLSX` (Equipment BOM, DMX patch, power distribution), `CSV` (ERP/inventory sync), `ZIP Project Package` (offline bundle), `DXF/MVR/SVG` (P1); automated `DMX 512ch` overlap, `IP/VLAN` conflict, and `Power Budget` validation; `Not Applicable` vs `Unknown` field semantics; 15-point `Show Readiness Checklist` & sign-off |

*(Note: `#9, #21, #22` are folded into WP-4/WP-5 UI ergonomics; `#56–#59` are covered under WP-1/WP-3 `Play Dock` header & `Media Library` flows.)*

---

## User Stories

### WP-1: Offline-First Persistence, Cloud Assets, Versioning & RBAC Sharing
1. As an AV engineer, I want my project to auto-save locally and to cloud drafts, while guaranteeing **100% offline playback and mapping**, so that neither a browser crash nor venue internet loss stops the show (`#1, #78`, Q4.3).
2. As a producer, I want to open `Version history…`, revert to an earlier revision, or pin an immutable `Asset Version ID` (`SHA-256`) to a locked cue, so that show content never gets overwritten (`#2`, Q4.1).
3. As a user, I want `Save As…` and a `Trash` recovery bin in the Projects modal, so that I can branch proposals and restore accidentally deleted projects (`#3, #4`).
4. As an operator opening a `.flx.json` or `ZIP Project Package` on another machine, I want referenced 3D meshes (`modelFileUrls`), local asset relinking, and `cameraSnapshot` to load automatically (`#8, #74`, Q4.3).
5. As a media designer, I want a UUID-backed `Media Library` supporting images, videos, audio, 3D models (`.fbx`, `.glb`, `.obj`, `.dae`, `.stl`, `.ply`), CAD/BIM (`.dxf`, `.ifc`), and fixture profiles (`.gdtf`, `.ies`, `.ldt`) (`#7, #60`, Q4.1).
6. As a lead designer, I want private-by-default RBAC `Share` links (expiration, revoke, optional password, audit log) tailored to `Owner`, `Technical Lead`, `Visual Designer`, `Operator AV`, `Show Caller`, `Client`, and `Vendor` (`#99`, Q4.3).

### WP-2: 3D Hierarchy, Stage Datum, Per-Mesh Materials & CAD Modeling
7. As a technical director, I want `Scene Layers` to display the full nested 3D hierarchy (groups → sub-groups → meshes) with inline double-click rename, per-layer `Lock`, `Delete`, and persistent `Exclude from analysis`, so that I can isolate giant ground slabs or specific walls cleanly (`#23–#29`).
8. As a rigging crew lead, I want a configurable **Custom Stage Datum** (`Origin 0,0,0` at front-center stage, `X` left/right, `Y` depth, `Z` elevation for field exports over VeldLux's `Y-up` `1:1 m` core), separate venue/stage floor elevations, datum locking, and `Survey / As-built` mode (Q1.2, Q5).
9. As a projection designer, I want per-model/per-mesh material controls (`color`, `reflectance`, `projectionGain`, `Base Clay` preset) saved in `.flx.json`, so that dark floors and bright screens reflect accurate `nit` luminance (`#52, #75`).
10. As a CAD operator, I want manual `SOURCE ORIENTATION` (`Y-up / Z-up / X-up`), `Scale (Uniform)`, `Center on bbox`, `Delete Model`, direct `.pdf`/`.dwg` floor-plan import, and `Modeling` primitives (`#6, #17, #50, #51, #53, #55`).

### WP-3: Play Dock Pro Mapping, Warping, Video & Show Timeline
11. As a show operator, I want to upload and assign looping video files (`MP4`, `WebM`, `MOV`, plus proxy metadata for `ProRes`, `DXV`, `HAP`, `NotchLC`) at configurable frame rates (`23.976–60 fps`) to `Screen Group`s or individual surfaces (`#61, #62`, Q4.1).
12. As a mapping specialist, I want `Output quads · Advanced` (up to 8 independent output quads per projector) in addition to `Shared Canvas`, so that one projector can slice across a wall and adjacent pillar (`#63`, Q3.2).
13. As a calibration engineer, I want a multi-point `mesh grid` warp (`3×3`+ configurable), freeform polygon mask drawing in `Masks`, and calibration presets stored **independently from media files** (`#64, #65`, Q3.2).
14. As a show caller, I want a 3-mode `Show` timeline (`Playlist`, `Cue-based`, `Timecode LTC/MTC/OSC/MIDI`) with `GO`, `Standby`, `Pause/Resume`, `Next/Prev`, `Seek`, `Blackout`, `Emergency Fallback`, `Manual Override`, and per-output `Calibration / Clear / Clip / Solo` (`#66, #67`, Q4.2).
15. As a blending engineer, I want per-edge blend controls (`left/right/top/bottom`), black-level compensation, custom gamma input, true overlap-polygon intersection (`AutoBlendStatus`), and live `off-face` warnings (`#71, #92–#94`).

### WP-4: Viewport, Camera Presets, Gizmos & AVIXA Photometric HUD
16. As a designer, I want `Design Workspace (Ctrl+1)` and `Simulate Workspace (Ctrl+2)`, 7 camera views (`Top/Bottom/Front/Back/Left/Right/Free 3D`), `Focus Camera`, and full keyboard shortcuts (`Ctrl+O/I/S/Shift+S`) (`#11, #12, #16, #100`).
17. As a client presenter, I want a free-roam `Walk mode` (`WASD` + `Q/E` + `Esc/G`), `Layout Blackout`, and `Grid On/Off` (`#22, #38, #41`).
18. As a rigging engineer, I want a left gizmo toolbar, floating draggable `Heatmap` panel with inline `Lens View / Scene View`, floating per-beam readouts (`lx, nit, mm/px, W×H, throw`), AVIXA `15:1 / 50:1` contrast targets, venue presets, and clear separation between **estimated** vs **measured** lux/nit (`#31–#37, #40`, Q3.3).

### WP-5: Equipment Catalog, Decoupled Profiles, LED Wall & Inspector Ergonomics
19. As a system designer, I want `Device Profile` separated from `Physical Inventory` and `Device Instance`, plus a many-to-many `Lens Profile` selector (`throwRatioByAspect`, UST/folded optics formula, shift envelope, `dimensions {w,h,d}`), P0 Indonesia catalog (`Epson EB-PU2220B`, `Panasonic PT-RZ120/RQ25K`) & P1 (`Barco UDM-4K22`, `Christie Griffyn 4K35-RGB`), and `Custom Projector` / `Custom Lens` from P0 (`#18, #45, #79–#82`, Q2.1, Q2.2, Q6).
20. As an LED & AV engineer, I want modular `LED Wall` configuration (`Cabinet Array → Cabinet → Module/Receiving Card/Processor`, starting with `ROE BP2V2`, `Absen`, `Unilumin`, `INFiLED`, plus Custom Cabinet) with automatic native resolution, area `m²`, weight, power, and pixel load calculation, plus `Device Substitution` recalc, `isPortrait`, `lockedAxes`, and `Circular/Mirror` placement (`#19, #43–#48, #83`, Q2.5, Q5).

### WP-6: Stage Lighting, Volumetric Fog, Collision Engine & Shader Performance
21. As a lighting designer, I want `Moving Head Spot/Wash/Beam`, `Flood/Cyc/Blinder`, `Strobe/Flash` (with photosensitive warning), `GDTF/MVR` interoperability, `Lighting Panel`, `ambientSkyColor`, and `FixtureHeatBaker` (`#20, #84, #85, #87–#90`, Q2.3).
22. As a safety & radiometry engineer, I want `Smoke/Fog/Haze` types (`Fog`, `Haze`, `Low Fog` with `ANSI E1.5/E1.23-2023` safety metadata and Beer-Lambert $T = e^{-\beta d}$ attenuation), a multi-layer `Collision Engine` (`physical`, `ventilation 500mm`, `maintenance 600mm`, `cable 150mm`, `optical occlusion`, `door swing`, `moving swept volume`), rung-based shader prewarming, and `autoExposureEnabled` (`#86, #91, #96–#98`, Q2.4, Q3.1).

### WP-7: Field Delivery, Tech Rider (A4/A3), BOM, Patch Validation & Offline Package
23. As a field AV lead, I want to export a unified single-source field package containing `PDF Tech Rider (A4)`, `PDF Scaled 2D Drawings (A3)` (floor plan, front/side elevations, section, projection coverage, wiring/network topology), `XLSX` (BOM, DMX patch, power schedule), `CSV` (ERP sync), and `ZIP Project Package` (offline assets + docs), plus P1 `DXF/MVR/SVG` (Q1.1).
24. As a show engineer, I want automatic validation of **DMX 512-channel overlaps** (based on fixture channel count), **IP/VLAN conflicts**, and **Power Budget / Circuit Schedules**, explicit `Not Applicable` vs `Unknown` field semantics (never `0` for unknown), and an interactive **15-point Show Readiness Checklist** with Technical Lead & Show Caller sign-off (Q1.3, Q5).

---

## Implementation Decisions

- **Respect Core-First Architecture (ADR-0001, ADR-0002, ADR-0003)**: All geometry, optics, seam intersection, radiometric fog extinction, DMX/IP/Power validation, LED wall math, and state mutations remain in `packages/core` and execute as atomic, undoable commands on `ProjectStore` with `revision` and `originClientId` stamps for echo-free `LiveSync` and `veldlux-mcp` parity. Zero business logic may live in React UI components.
- **Coordinate System Contract (`Y-up` Core + `Stage Datum` Transform)**: `packages/core` retains right-handed `Y-up` `1:1` meters (`mm` precision) internally so existing BVH, `Nadir`, and shader math remain invariant. A dedicated `DatumTransform` module converts between core coordinates and project `Stage Datum` (`X` right/left, `Y` depth, `Z` elevation) for Inspector display, CAD import/export, and Tech Rider tables.
- **Decoupled Equipment Domain Model**: Separate `DeviceProfile` (manufacturer catalog specs), `LensProfile` (many-to-many compatibility + `throwRatioByAspect` + UST optical offset), `PhysicalInventoryItem` (serial/asset ID/vendor), `DeviceInstance` (pose, datum coords, DMX/IP/circuit patch, target), and `ShowConfiguration` (surface/cue assignments).
- **Offline-First & Media Integrity (WP-1)**: Use a storage adapter supporting local IndexedDB/OPFS/filesystem fallback as the P0 runtime source of truth for playback and mapping, with optional cloud sync queue, `SHA-256` checksums, immutable asset versions, and RBAC `Share` links.
- **Single-Source Field Export Pipeline (WP-7)**: Generate `PDF A4/A3`, `XLSX`, `CSV`, `Markdown`, `DXF`, `MVR`, `SVG`, and `ZIP` directly from the validated `ProjectStore` state so drawings and BOMs can never drift.

---

## Testing Decisions

### Proposed Testing Seams (Highest Possible Seam)
1. **Primary Seam — `ProjectStore` + Headless Core (`bun test`)**: Test all new commands, `.flx.json` v1.1+ round-trip migrations, `DatumTransform` (`Y-up` ↔ `Stage Datum`), `LensProfile` many-to-many & UST throw math, `LEDWall` cabinet/power/pixel calculators, `DMX/IP/Power` conflict validators, `meshWarpGrid` UV mapping, `outputQuads` slicing, `objectMaterials` `nit` calculations, fog Beer-Lambert extinction, granular collision categories, and `ShowTimeline` cue state transitions without a browser.
2. **Secondary Seam — `veldlux-mcp` Contract**: Verify new batch/modeling/timeline/material/export tools via the existing in-memory sync pair so AI agents and UI stay 1:1.
3. **E2E UI Seam — `agent-browser` Verification**: Verify nested `Scene Layers`, freeform mask drawing, `Walk` mode, floating `Heatmap`/`Lens View`, offline playback (`0` console errors), and export triggers against the live dev server.

*Prior art*: Existing unit/integration suites in `packages/core` (`core.test.ts`, `media-assets.test.ts`, `placement.test.ts`) and the multi-asset `Sample Project Test/` verification harness.

---

## Out of Scope

- Replicating FieldLux's known architectural flaws (100× `cm-as-m` import bug, Euler gimbal lock at `Pitch = -90°`, stretched fixed-ratio test grids, missing truss/soffit clearance detection).
- Treating simulation outputs (fog attenuation, rigging weight totals, estimated lux/nit) as legal safety certifications or replacing licensed structural/electrical sign-off.
- Native C++ desktop plugins in the initial browser/Bun workspace (though offline `ZIP` packages and local filesystem/runtime adapters are in scope for reliable venue playback).
