# FieldLux vs VeldLux — 100 Differences (Gap Analysis)

> Generated 2026-11-29 from FieldLux BETA V.2 live-editor records (`fieldlux-ops` references, `FIELDLUX-FEATURE-INVENTORY.md`) vs VeldLux 2.0 source (`apps/web/src/components/*`, `packages/core/src/*`, `packages/mcp-server/src/server.ts`). Deduplicated by root cause.

## Summary Table

| Category | Count |
|---|---|
| MENU | 22 |
| LAYERS | 7 |
| VIEWPORT | 13 |
| INSPECTOR | 15 |
| PLAYDOCK | 15 |
| PROJECTS | 6 |
| EQUIPMENT | 5 |
| LIGHTING | 8 |
| WARP | 4 |
| SHADER | 3 |
| TOOLS/SHARE | 1 |
| RUNTIME | 1 |
| **Total** | **100** |

| Priority | Count |
|---|---|
| HIGH | 22 |
| MED | 47 |
| LOW | 31 |

---

## MENU

1. MENU — FieldLux `File → Save` persists to **Supabase cloud drafts**; VeldLux saves only local browser snapshots (no cloud persistence, no autosave, no cross-device sync). — HIGH
2. MENU — FieldLux has a `Version history…` dialog for project revisions; VeldLux has none (only a single latest snapshot per project). — MED
3. MENU — FieldLux Projects modal includes **Trash** (recover deleted projects); VeldLux project deletion is permanent. — LOW
4. MENU — FieldLux `Save As…` creates a cloud copy of the project; VeldLux has no duplicate/save-as action. — MED
5. MENU — FieldLux project rename via **click title bar in top bar**; VeldLux rename is buried inside the Projects modal. — LOW
6. MENU — FieldLux `Import Floor Plan…` accepts **.dwg / .pdf / .png / .jpg**; VeldLux 2D Plan studio ingests images + DXF but has no PDF/DWG-direct import path. — MED
7. MENU — FieldLux imports `.fbx .glb .obj`; VeldLux adds `.gltf` but FieldLux additionally pipelines **.dae/.stl/.ply/.bin** via Media Library upload for scene assets. — LOW
8. MENU — FieldLux project files carry `modelFileUrls` (Supabase Storage) so opening a project **auto-downloads the 3D mesh**; VeldLux re-links models only from the local `/public` path. — HIGH
9. MENU — FieldLux `Edit → Copy / Paste` of scene objects; VeldLux offers duplicate-one-projector only, no clipboard across objects. — LOW
10. MENU — FieldLux `View → Show/Hide Left/Right Panel` toggle; VeldLux side panels are always-on with no collapse. — LOW
11. MENU — FieldLux `Design Workspace (Ctrl+1)` / `Simulate Workspace (Ctrl+2)` mode switch; VeldLux has no explicit design-vs-simulate workspace split. — MED
12. MENU — FieldLux `Camera · Top/Bottom/Front/Back/Left/Right/Free 3D` (7 ortho/persp presets); VeldLux offers only Free 3D / Top / Section / Walk. — MED
13. MENU — FieldLux `Optical Realism` global render-mode toggle; VeldLux renders one fixed optical mode with no realism switch. — LOW
14. MENU — FieldLux `Ambient Light Preview` toggle; VeldLux ambient is always applied with no preview isolation. — LOW
15. MENU — FieldLux `Physical Preview Mode` + `autoExposureEnabled` camera-exposure simulation; VeldLux has neither. — LOW
16. MENU — FieldLux `Focus Camera` zooms viewport to selection; VeldLux has no focus-on-selection. — MED
17. MENU — FieldLux `Modeling` menu (room/surface/photo/primitive creation without a 3D file); VeldLux only extrudes calibrated 2D floor plans, no free primitive modeling. — MED
18. MENU — FieldLux `Projector → Projector Library` is a browsable manufacturer catalog modal; VeldLux catalog is a flat dropdown of 14 fixed specs. — MED
19. MENU — FieldLux `Placement Tool (Array · circular · mirror)`; VeldLux array solver supports floor-grid and wall-span layouts only — no circular or mirror placement. — MED
20. MENU — FieldLux `Lighting` menu with 8 verified fixture entries (Moving Head Spot/Wash/Beam, LED PAR, Flood/Cyc/Blinder, Strobe/Flash, Fog Machine, Lighting Panel); VeldLux quick-add covers PAR/Fog/Board/Audio/DMX only. — MED
21. MENU — FieldLux `Tools` menu aggregates units/grid/text-scale/wireframe settings; VeldLux exposes these scattered or not at all. — LOW
22. MENU — FieldLux `Settings → LAYOUT VIEW` ON/BLACKOUT with brightness slider; VeldLux has a clay-brightness slider but no blackout mode. — LOW

## LAYERS

23. LAYERS — FieldLux layers panel shows a **nested 3D hierarchy tree** (FBX groups → sub-groups → meshes, expandable); VeldLux lists venue layers flat with no mesh nesting. — HIGH
24. LAYERS — FieldLux supports **inline rename via double-click** on any layer/projector; VeldLux requires the Inspector group-name field. — MED
25. LAYERS — FieldLux per-layer `Lock layer` action; VeldLux layer lock exists in the type but has no layers-panel control. — LOW
26. LAYERS — FieldLux per-layer `Delete` action; VeldLux venue layers cannot be deleted from the panel. — LOW
27. LAYERS — FieldLux displays model `fileSize`/`vertexCount` in scene objects; VeldLux shows triangle counts per layer but no file metadata. — LOW
28. LAYERS — FieldLux shift-click selects **contiguous** layer ranges for bulk blend-group creation; VeldLux multi-select is ctrl/meta toggle-based only. — LOW
29. LAYERS — FieldLux hide/exclude state is saved into the project (`Exclude from analysis` persists); VeldLux layer roles persist but isolate is session-only. — LOW

## VIEWPORT

30. VIEWPORT — FieldLux floating top-mode icons (`All Settings/Controls/Equipment/Optics/Transform/Pattern/Edge Blending`) jump into Inspector sections; VeldLux has none. — LOW
31. VIEWPORT — FieldLux left gizmo bar (`Move/Rotate/Measure/Model center snap/Beam cone/Projector array`); VeldLux has only a Measure button — no gizmo-mode toolbar. — MED
32. VIEWPORT — FieldLux `Model center snap` gizmo action; VeldLux has no snap-to-model-center. — LOW
33. VIEWPORT — FieldLux `Beam cone: Image plane` mode toggle on beam visualization; VeldLux beam preview has no image-plane cone mode. — LOW
34. VIEWPORT — FieldLux floating HEATMAP panel (draggable, can overlay viewport); VeldLux heatmap is a docked panel only. — LOW
35. VIEWPORT — FieldLux heatmap `Lens View / Scene View` switch inside the heatmap panel; VeldLux lens view is a separate modal via Inspector button. — MED
36. VIEWPORT — FieldLux heatmap `Deviation` scale exposes `heatmapDeviationScalePct` numeric input; VeldLux has deviation scale but no percentage control. — LOW
37. VIEWPORT — FieldLux heatmap `Max lux` numeric input; VeldLux schema has `heatmapMaxLux` but the UI exposes only target lux. — LOW
38. VIEWPORT — FieldLux **free-roam Walk mode** (WASD anywhere + Q/E vertical + Esc/G exit); VeldLux walkthrough is rail-based (progress slider + preset waypoints) with WASD offset only. — MED
39. VIEWPORT — FieldLux `Viewport Sensitivity` orbit-speed control; VeldLux has none. — LOW
40. VIEWPORT — FieldLux shows a **live readout above each beam** (lx, nit, mm/px, W×H, shifted-center distance, axial throw); VeldLux telemetry lives in Inspector/tables, not floating in the viewport. — MED
41. VIEWPORT — FieldLux `Grid On/Off` viewport toggle; VeldLux has no user-facing grid visibility switch. — LOW
42. VIEWPORT — FieldLux `viewportTextScale` control for HUD text size; VeldLux has none. — LOW

## INSPECTOR

43. INSPECTOR — FieldLux EQUIPMENT exposes a **Resolution selector** (1920×1080 / 1920×1200 / 3840×2160) independent of model; VeldLux resolution is locked to the chosen catalog spec. — MED
44. INSPECTOR — FieldLux `Brightness (lm)` is directly editable per projector; VeldLux lumens are set implicitly by catalog spec (only Dimmer % exposed). — MED
45. INSPECTOR — FieldLux `Lens Profile` chooser (official Panasonic/Epson/Christie lenses with per-lens TR/shift limits); VeldLux lens is bundled inside the projector spec with no separate lens selection. — MED
46. INSPECTOR — FieldLux shows `Power (W)` per projector; VeldLux catalog has wattage but the Inspector doesn't display it. — LOW
47. INSPECTOR — FieldLux `Reset Position` button; VeldLux has Reset Shift but no position reset. — LOW
48. INSPECTOR — FieldLux per-axis `lockedAxes` checkboxes (px/py/pz/rx/ry/rz); VeldLux type supports it but the UI only offers a global lock. — MED
49. INSPECTOR — FieldLux `Measurement target` selector at Inspector top; VeldLux has no measurement-target concept. — LOW
50. INSPECTOR — FieldLux 3D-model `SOURCE ORIENTATION` (Y-up/Z-up/X-up switch); VeldLux normalizes automatically with no manual orientation override. — MED
51. INSPECTOR — FieldLux `Center on bbox` model action; VeldLux has no one-click recentering. — LOW
52. INSPECTOR — FieldLux per-model MATERIAL (`color`, `reflectance`, `projectionGain`, preset like `Base Clay`) stored per object; VeldLux has one global venue reflectance + screen gain. — HIGH
53. INSPECTOR — FieldLux manual `Scale (Uniform)` control (the 0.01 fix); VeldLux auto-normalizes scale with no manual override. — MED
54. INSPECTOR — FieldLux `HANDOFF ORIENTATION` section; VeldLux has no equivalent. — LOW
55. INSPECTOR — FieldLux `Delete Model` action to remove/swap the 3D model in place; VeldLux venue replacement requires loading a new project. — MED
56. INSPECTOR — FieldLux `Beam Preview` per-projector toggle in PROJECTOR CONTROLS; VeldLux `beamPreview` exists in the type but has no Inspector control. — LOW
57. INSPECTOR — FieldLux multi-projector selection edits (batch Inspector changes); VeldLux Inspector edits one head at a time. — MED

## PLAYDOCK

58. PLAYDOCK — FieldLux Play Dock opens **true fullscreen mapping editor** (`Shift+\``); VeldLux only toggles between two docked heights. — LOW
59. PLAYDOCK — FieldLux built-in test patterns `Full HD / WUXGA / 4K UHD`; VeldLux ships WUXGA alignment + 1:1 grid only (no FullHD/4K variants). — LOW
60. PLAYDOCK — FieldLux `Library…` opens a **cloud Media Library** (async Supabase grid, batch upload, images+models); VeldLux media is a small built-in list + single-file local upload. — HIGH
61. PLAYDOCK — FieldLux assigns **video media** to surfaces (VideoTexture playback pipeline); VeldLux Play Dock upload accepts `image/*` only — no video assignment UI (video types exist in core but aren't reachable). — HIGH
62. PLAYDOCK — FieldLux supports **per-surface Input slots** plus Blend-Group Shared Canvas; VeldLux assigns media only at group level. — MED
63. PLAYDOCK — FieldLux `Output quads · Advanced` mapping mode (up to 8 output quads per output, independent of Shared canvas); VeldLux has shared-canvas UV slicing only. — HIGH
64. PLAYDOCK — FieldLux warping includes a **mesh grid** (`grid: {cols, rows, points}`) beyond the 4-corner pin; VeldLux warp is corner-pin only. — HIGH
65. PLAYDOCK — FieldLux Masks step supports **freeform polygon drawing** for slice/occlusion masks; VeldLux offers only preset Pillar/Doorway templates with draggable corners. — HIGH
66. PLAYDOCK — FieldLux Show step has `Calibration`, `Clear`, `Clip`, `Solo` per-output controls; VeldLux Show step is play/pause + walkthrough progress only (solo exists per group in Layers, not here). — MED
67. PLAYDOCK — FieldLux Show step runs a **media timeline with cues**; VeldLux has no timeline/cue system for media playback. — HIGH
68. PLAYDOCK — FieldLux `Media ▾` / `Output Setup…` header menus; VeldLux Play Dock header has step tabs + detect only. — LOW
69. PLAYDOCK — FieldLux Outputs step side panels `ROOM / SURFACE / SOFT EDGE / APPEARANCE`; VeldLux outputs step is a flat table. — LOW
70. PLAYDOCK — FieldLux `Pattern` mode in Outputs (Canvas/Warp & Blend/Pattern); VeldLux pattern overlays are per-projector Inspector only. — LOW
71. PLAYDOCK — FieldLux signals preview warns `off-face` live inside the mapping canvas; VeldLux shows status badges in a table, not in a visual preview canvas. — MED
72. PLAYDOCK — FieldLux seam status states `STALE / DEGENERATE` with manual `Recalculate`; VeldLux re-solves seams automatically on every change — different interaction, no explicit QC gate. — LOW

## PROJECTS

73. PROJECTS — FieldLux `Open FieldLux Test Scene` / `Open Play Dock Demo` curated sample scenes in the Projects modal; VeldLux presets are internal MCP-only entries, not surfaced in a project browser. — LOW
74. PROJECTS — FieldLux project export preserves `cameraSnapshot` (viewport restored on reopen); VeldLux schema has camera mode but no full camera snapshot restore. — LOW
75. PROJECTS — FieldLux `.flx.json` schema stores `objectMaterials`, `analysisGeometrySnapshot`, `projectionZone` per model; VeldLux export round-trips groups/projectors/fixtures but drops per-model material state. — MED
76. PROJECTS — FieldLux projects open as `Imported Project • Unsaved` with explicit save-flow; VeldLux imported JSON mutates the current project in place. — LOW
77. PROJECTS — FieldLux `Refresh` action in cloud Projects list; VeldLux project list is local with no refresh semantics. — LOW
78. PROJECTS — FieldLux cloud drafts mean **zero data loss on browser crash**; VeldLux work is lost if the browser tab dies before manual save. — HIGH

## EQUIPMENT

79. EQUIPMENT — FieldLux catalog breadth: full manufacturer catalog (`manufacturerGeometryStore`) with per-brand lens systems and physical dimensions; VeldLux ships 14 fixed specs. — MED
80. EQUIPMENT — FieldLux `Custom Projector` free-lens unit creation flow; VeldLux has one static `custom-free-lens` spec, no custom-spec builder. — MED
81. EQUIPMENT — FieldLux per-lens `throwRatioByAspect` behavior when switching aspect; VeldLux clamps TR to spec bounds without aspect-aware lens math. — LOW
82. EQUIPMENT — FieldLux stores projector physical `dimensions {w,h,d}` used for rigging checks; VeldLux catalog has no body dimensions. — LOW
83. EQUIPMENT — FieldLux `isPortrait` interacts with resolution swap (W×H flip); VeldLux portrait flag doesn't swap resX/resY in telemetry. — LOW

## LIGHTING

84. LIGHTING — FieldLux distinct Moving Head **Spot/Wash/Beam** fixture types with different optics; VeldLux has a single generic `moving-head` kind. — MED
85. LIGHTING — FieldLux `Flood / Cyc / Blinder` and `Strobe / Flash` fixture categories; VeldLux has neither. — MED
86. LIGHTING — FieldLux fog is **local volumetric plumes** (`fogVolumeMath`, wind speed/direction/gust, ventilation ACH); VeldLux fog is a single global density slider (ACH exists, no wind params). — MED
87. LIGHTING — FieldLux `ambientSkyColor` tints ambient light; VeldLux ambient is lux-magnitude only. — LOW
88. LIGHTING — FieldLux `Lighting Panel` central control surface; VeldLux fixture control is per-Inspector only. — LOW
89. LIGHTING — FieldLux `FixtureHeatBaker` vertex-bakes fixture light into surfaces; VeldLux fixtures are real-time lights with no baked pass. — MED
90. LIGHTING — FieldLux strobe/flash temporal effects; VeldLux fixtures are static intensity only. — LOW
91. LIGHTING — FieldLux fog affects optical lux readouts (atmospheric extinction in radiometry); VeldLux fog is visual-only, not coupled into photometrics. — MED

## WARP

92. WARP — FieldLux per-edge blend controls (`edges {left,right,top,bottom}` + `edgeOverlaps` with per-edge meters & neighbor); VeldLux blends are auto-sliced with global curve only. — MED
93. WARP — FieldLux blend curve `Gamma 2.2` distinct from `gamma` custom; VeldLux curve set is linear/gamma22/s-curve — no custom gamma value input. — LOW
94. WARP — FieldLux overlap polygon **intersection geometry** (`AutoBlendStatus`) computes true seam polygons; VeldLux seams are derived from projected footprint overlap heuristics. — MED
95. WARP — FieldLux stores mask/blend **LUT data** per projector in the project file; VeldLux recalculates masks at runtime with no baked LUT export. — LOW

## SHADER

96. SHADER — FieldLux rung-based **shader prewarming** avoids compile hitches with many projectors; VeldLux compiles shaders on demand (visible hitching on big rigs). — LOW
97. SHADER — FieldLux depth-occlusion shadow atlas per projector for correct mutual occlusion; VeldLux packs shadow matrices but without the same per-rung atlas resolution management. — MED
98. SHADER — FieldLux `autoExposureEnabled` tone-mapping pipeline; VeldLux has fixed tone mapping. — LOW

## TOOLS / SHARE / MODELING / RUNTIME

99. TOOLS/SHARE — FieldLux `Share` menu enables **project sharing / collaboration links**; VeldLux has no sharing or collaboration at all. — HIGH
100. RUNTIME — FieldLux keyboard shortcut coverage (`Ctrl+O/I/S/Shift+S`, `Ctrl+1/2`) across the app; VeldLux implements only Undo/Redo/Save shortcuts. — MED

---

## 5 Things VeldLux Has That FieldLux LACKS (Our Advantages)

1. **Programmatic MCP agent API** — 21+ live-synced MCP tools (`projector_upsert_batch`, `floor_array_solve`, `wall_span_solve`, `surface_detect_and_blend`, QC audits) driving the app in real time; FieldLux has none (its own flaw #11).
2. **Automatic 1:1 meter scale verification** — `scaleFactor` auto-normalization + `scaleVerified` calibration gate kills FieldLux's 100× cm-as-m bug by design; FieldLux relies on manual Scale=0.01 fixes.
3. **1:1 square metric calibration grids** — aspect-matched per-surface grids (cellPx ↔ cellMeters) generated natively; FieldLux stretches fixed-ratio test images (its flaw #8).
4. **Gimbal-lock-free nadir mount mode** — `mountMode:'nadir'` locks Pitch=-90° with clean heading control; FieldLux Euler-gimbal-locks at Pitch=-90° (its flaw #6).
5. **Proactive obstacle intelligence & QC gate** — automatic truss/soffit clearance checks, column/door/rotunda detection with masking guidance, continuous QC audit badge (floor coverage %, blocked heads, seam health); FieldLux has no clearance detection (its flaw #5) and buries diagnostics in toasts (flaw #10).

Bonus differentiators: DMX address/universe fields, audio-speaker fixtures with SPL coverage, video transport core with playback audit, multi-asset parallel test harness (`Sample Project Test/`), and headless `bun test`-able core (zero UI business logic).
