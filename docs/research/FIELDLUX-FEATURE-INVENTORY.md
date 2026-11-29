# FieldLux BETA V.2 — Complete Feature Inventory

> Reference product: `https://app.field-lux.com/?editor=1` — the product VeldLux must match and exceed.
>
> **Verification status (2026-11-28)**: A dedicated fresh browser session could **not** access the live editor — `app.field-lux.com` gates the editor behind password/Google login and no credentials were available to this scan session (login screen only: Email, Password, "Continue with Google", "Founding member? Claim access"). Everything below is therefore **verified from previously recorded live-editor sessions** (signed-in external-Chrome sessions documented in `.agents/skills/veldlux-ops/` references and `docs/FIELDLUX-TRACE-AND-BLUEPRINT.md`) rather than re-captured live this session. Items not covered by those records are marked **Not verified**.

---

## 1. Top Menu Bar — 11 Menus

Menu bar order: `File | Edit | View | Modeling | Projector | Lighting | Tools | Appearance | Share | Settings | Help`

### 1.1 File
| Item | Shortcut | Behavior |
|---|---|---|
| New Project | — | Starts an empty cloud project |
| Open… | Ctrl+O | Opens **cloud Projects modal** (not a local file picker): saved cloud projects list, `New Project`, `Open FieldLux Test Scene`, `Open Play Dock Demo`, `Trash`, `Refresh` |
| Import 3D Model… | Ctrl+I | Imports `.fbx .glb .obj` into scene (auto-downloads from `modelFileUrls` Supabase URLs for cloud-linked models) |
| Import Floor Plan… | — | Imports `.dwg .pdf .png .jpg` floor plans |
| Save | Ctrl+S | Saves to cloud draft persistence (`fieldlux_project_draft_v2:<id>`) |
| Save As… | Ctrl+Shift+S | Save copy to cloud; click title bar to rename (imported files open as `Imported Project • Unsaved`) |
| Revert to Saved | — | Discards changes back to last saved state |
| Version history… | — | Project version history dialog (**Not verified** — dialog contents not captured) |
| Export PDF Tech Rider | — | Generates PDF rigging/AV documentation for field teams |
| Report Builder… | — | Disabled in open beta |
| Export Project File .flx.json | — | Exports full project as `.flx.json` (schema v1.1, `app: "FieldLux"`) |
| Open Project File… | — | Opens local `.flx.json`/`.json` via `window.showOpenFilePicker` (plain `.json` works if valid v1.1 schema) |

### 1.2 Edit
- `Undo` (Ctrl+Z), `Redo` (Ctrl+Shift+Z), `Copy`, `Paste`.
- Note: Copy/Paste of projectors is unreliable — `Projector → Placement Tool` is the batch-creation path.

### 1.3 View
- `Show Left Panel` / `Show Right Panel`
- `Design Workspace` (Ctrl+1) — placement/clay editing mode
- `Simulate Workspace` (Ctrl+2) — live optical projection simulation mode
- `Camera · Top / Bottom / Front / Back / Left / Right / Free 3D`
- `Optical Realism` — physically-based projection rendering
- `Heatmap Overlay` — lux heatmap toggle
- `Ambient Light Preview` — room ambient lighting preview
- `Physical Preview Mode` — physical look preview
- `Focus Camera` — focus on selection (side effect: resets `Camera · Top` back to Free 3D)

### 1.4 Modeling
- Room / surface / photo / primitive creation tools — build simple target surfaces without an FBX/GLB model (detailed item list **Not verified**).

### 1.5 Projector
- `Projector Library` — manufacturer spec catalog (Epson, Panasonic, Christie, Barco etc.: lumens, resolution, throw-ratio bounds, lens shift limits)
- `Custom Projector` — free-lens custom unit
- `Placement Tool (Array · circular · mirror)` — batch-create N projectors in 1 click; auto-wraps them in a Blend Group folder; supports array, circular and mirror layouts

### 1.6 Lighting
Native stage fixtures verified in menu: `Moving Head Spot`, `Moving Head Wash`, `Moving Head Beam`, `LED PAR / Static Wash`, `Flood / Cyc / Blinder`, `Strobe / Flash`, `Fog Machine (Local plume)`, `Lighting Panel`.
Ambient presets: `Full Blackout`, ambient lux, sky color, fog/haze parameters (`fogWindSpeedMps`, `fogWindDirDeg`, `fogWindGust`, `ventilationACH`).

### 1.7 Tools / Appearance / Share / Settings / Help
- Unit display settings (`mm` / `cm` / `m` — Inspector follows display unit, e.g. `3.25 m` shown as `3250` in mm mode)
- Grid / viewport text scale / wireframe overlay options (`viewportGridVisible`, `viewportTextScale`, `wireframeOverlay`, `layoutViewMode`, `layoutViewBrightness`, `roomCeilingLidVisible`, `faceOrientationOverlay`, `autoExposureEnabled`, `physicalPreviewMode`)
- `Settings → LAYOUT VIEW` brightness slider (`ON` vs `BLACKOUT`; 10% makes unlit concrete pitch black; 35–50% recommended)
- Share / Help menus: **Not verified** (item lists not captured)

---

## 2. Left Panel — `SCENE LAYERS`

- **Search box** filters the object list.
- **Projectors & Blend Groups**: lists all projectors; `BLEND GROUP` folders with rename, collapse/expand. Convention: 1 continuous wall = 1 Blend Group.
- **3D Model Layer Tree** (e.g. `WAHANA (1).fbx` → `Group1`, `Group3`, `MAGIC_SPLASH11`, `T12–T62` sub-groups & meshes) with expandable hierarchy.
- **Per-layer actions**: `Isolate` (show only this), `Hide layer`, `Lock layer`, `Delete`, and **`Exclude from analysis (and hide)`** — removes an oversized/nuisance mesh from raycast, surface detection, and bbox focus (used for giant ground slabs). Hide state resets on page reload unless excluded & saved.
- Multi-select contiguous layers via shift-click, then `Create blend group from selected projectors`.
- Inline rename via double-click + type + Enter.

---

## 3. Center Viewport & Floating Toolbars

### 3.1 Top mode icons (projector selected)
`All Settings` | `Controls` | `Equipment` | `Optics` | `Transform` | `Pattern` | `Edge Blending` — jump to matching Inspector section.

### 3.2 Left gizmo bar
`Move` | `Rotate` | `Measure` | `Model center snap` | `Beam cone: Image plane` | `Projector array`.

### 3.3 Right viewport bar
- **`Heatmap`** → floating `HEATMAP` panel:
  - Modes: `Surface Lux` | `Pixel Density` | `Luminance`
  - Scales: `Absolute` | `Norm` | `Deviation` + `Max lux` numeric input (`heatmapMaxLux`, `heatmapMode`, `heatmapReferenceLux`, `heatmapDeviationScalePct`, `viewportMapMode`)
  - **`Lens View` / `Scene View`** — view from the projector lens with live **13-point `FIELDLUX DISTRIBUTION`** readout (`C`, `Avg`, `U`, `TC`, `TR`) verifying no overshoot (`0 lx`) past surfaces
  - **`Values`** — numeric lux values displayed at surface sample points
  - Panel can block toolbar buttons behind it; toggle closed before clicking behind
- **`Walk mode`** — first-person walkthrough (`WASD` move, `Q/E` vertical, `Esc` or `G` to exit)
- **`Viewport Sensitivity`** — orbit speed
- **`Measure`**, **`Grid On`**
- **Live center readout** above each beam: `lx`, `nit`, `mm/px`, `W × H`, `Shifted center distance`, plus `Axial throw` — instant diagnostics (`0 lx`, hundreds-of-meters distance, or 300+ mm/px = wrong model scale or off-face aim)

---

## 4. Right Panel — `Inspector`

- **`Measurement target`** selector (e.g. `Auto — WAHANA (1).fbx`).

### Projector Inspector sections
| Section | Controls |
|---|---|
| PROJECTOR CONTROLS | `Power`, `Beam Preview`, `Lock position` |
| EQUIPMENT | `Resolution` (`1920×1080`, `1920×1200`, `3840×2160`), `Brightness (lm)`, `Lens Profile` (`Custom - Free Lens` or official Panasonic/Epson/Christie lenses), `Brightness Factor %`, `Stack Count`, `Power (W)` |
| OPTICS | `Throw Ratio`, `V Shift` (−100%..100%), `H Shift` (−100%..100%), `Reset Shift to Home` |
| TRANSFORM | `Position X/Y/Z`, `Rotation X/Y/Z` with per-axis locks (`lockedAxes`), `Reset Position`; values follow UI display unit (mm/cm/m) |
| PROJECTOR IMAGE | Overlay patterns: `Border`, `Grid`, `Checkerboard` |
| EDGE BLENDING | `Blend Group` membership select, `Blend Curve` (`Linear`/`Cosine`/`Gamma 2.2`/`S-Curve`), `Overlap %`, per-edge overlaps, `Recalculate` (clears `STALE`; `Auto-Blend` aborts if a group mixes `Output quads` with `Shared canvas`), seam status (`STALE` / `DEGENERATE` / green `15–25%`) |

### 3D Model Inspector sections
| Section | Controls |
|---|---|
| SOURCE ORIENTATION | `Y-up` / `Z-up` / `X-up`, `Center on bbox` |
| MATERIAL | reflectance, gain, presets (`Base Clay`); stored per-model in `objectMaterials` (`color`, `reflectance`, `projectionGain`, `preset`) |
| TRANSFORM | `Position`, `Rotation`, `Scale` (Uniform) — the critical `0.01` fix when FBX `cm` reads as `m` |
| HANDOFF ORIENTATION | (present in ui-controls reference; details **Not verified**) |
| Delete Model | Removes model from scene |

---

## 5. Bottom Panel — `PLAY DOCK` (6-Step Mapping Workflow)

Open full-screen with `` Shift+` `` (Fullscreen mapping editor). Header: `PLAY DOCK` → `Media ▾`, `Output Setup…`. Built-in test patterns: `Full HD`, `WUXGA`, `4K UHD`; `Library…` opens the cloud Media Library (images `jpeg/png/webp/gif`, models `.fbx/.obj/.glb/.gltf/.dae/.stl/.ply`; async Supabase grid load).

| Step | Tab | Behavior |
|---|---|---|
| 1 | `1 Outputs` | Lists every projector (`OUTPUTS`), binding status (`Shared canvas` vs `No surface mapping · detect a surface…`), preview `MAPPING · CANVAS & SIGNALS` with **`off-face`** warnings; modes `Canvas` / `Warp & Blend` / `Pattern`; side panel `ROOM` / `SURFACE` / `SOFT EDGE` / `APPEARANCE` (`Cylinder canvas · Optional`) |
| 2 | `2 Surfaces` | `Detect surfaces…` — detects real wall/pillar planes from the 3D model and binds projectors/Blend Groups to them |
| 3 | `3 Input` | `Add content` / `Assign media` from Media Library onto per-surface inputs or the Blend Group **Shared Canvas** (one panorama auto-distributes across all projectors in the group, optically aligned) |
| 4 | `4 Soft Edge` | Soft-edge blend transitions across overlapping projectors sharing a canvas (curve/gamma control) |
| 5 | `5 Masks` | Slice masks & occlusion masks — cut out pillars, doorways, roof edges; automatic `>81°` fold blackout masking at wall/floor seams; up to 8 output quads per output (advanced) |
| 6 | `6 Show` | Live show playback: `Play`, `Pause`, timeline, `Calibration`, `Clear`, `Clip`, `Solo` — pair with `Simulate Workspace` + `Walk mode` for client demos |

---

## 6. Project Management UI

- **Cloud projects modal** (`File → Open…`): project list, `New Project`, sample scenes (`Open FieldLux Test Scene`, `Open Play Dock Demo`), `Trash`, `Refresh`.
- **Persistence**: Supabase cloud drafts (`fieldlux_project_draft_v2:<id>`); `Save`/`Save As` to cloud; local round-trip via `.flx.json` export/import preserving `modelFileUrls`, `assetCacheKey`, `sourceHash`, `objectMaterials`.
- **Version history…**: menu item exists; dialog contents **Not verified**.
- **Sharing**: `Share` menu exists; contents **Not verified**.
- Renaming: click project title in the top bar (imported files open as `Imported Project • Unsaved`).

---

## 7. Under-the-Hood Subsystems (runtime-verified)

- **Stack**: React + Vite + Three.js (three-core) + React Three Fiber + `three-mesh-bvh` (CPU raycasting).
- **`Engine3D` / `ProjectorSimulator`**: multi-projector projective-texture shader, rung-based shader prewarming, depth occlusion shadow maps, `>81°` fold blackout masking.
- **`manufacturerGeometryStore`**: real-brand projector & lens catalog.
- **`outputSurfacePlanStore`**: the 6-stage mapping pipeline state (`Shared canvas` vs `Output quads · Advanced`).
- **`AutoBlendStatus`**: overlap polygon intersection, seam % (ideal 15–25%), feather curves, luminance-sum QC (`0.9–1.1×`).
- **`liveFieldLuxDistribution`**: real-time radiometry — axial throw, `W = D/TR`, `H = W/AR`, lux = lumens/area × cos θ, nit = lux × reflectance / π, mm/px, ambient contrast ratio.
- **`fogVolumeMath` + `FixtureHeatBaker`**: volumetric fog plumes, stage fixtures, vertex light baking.
- **`.flx.json` schema v1.1**: `objects`, `blendGroups`, `bindings`, `modelFileUrls`, `objectMaterials`, `cameraSnapshot`, `settings` (ambient/heatmap/viewport/fog keys) — see `.agents/skills/veldlux-ops/references/project-schema.md`.

## 8. Known FieldLux Flaws (VeldLux must fix by design)

1. 100× FBX scale bug (cm imported as m, no sanity check) — needs auto unit detection.
2. Giant ground-slab mesh pollutes bbox/surface detection; hide state resets on reload.
3. WebGL `Context Lost` blanks all meshes until full page reload.
4. `Output quads` vs `Shared canvas` mixed in one group aborts Auto-Blend.
5. No truss/soffit clearance detection (projectors can sit inside beams with no warning).
6. Euler gimbal lock at `Pitch = −90°` with diagonal yaw.
7. Fixture heat-baker reads `0 lx` for occluded fixtures.
8. Fixed-ratio test grids stretch on non-16:10 surfaces (needs 1:1 metric grid generator).
9. `STALE` seams require manual `Recalculate`; overlap diagnostics buried in toasts.
10. `Focus` resets orthographic Top camera to Free 3D.
11. No programmatic/MCP agent API.
12. UX friction: truncated numeric inputs, stacked blocking toasts, ambiguous multi-select modals.

---

## 9. Not verified this session

- Live capture of all 11 menus item-by-item (Edit/View beyond listed, Modeling item list, Tools/Appearance/Share/Settings/Help details) — login wall prevented fresh capture.
- `Version history…` dialog contents.
- `Share` menu contents / share links.
- `HANDOFF ORIENTATION` details.
- Screenshots (`/tmp/fieldlux-scan-*.png`) — **not captured**; login screen blocked the editor. To complete the visual sweep, sign in to `app.field-lux.com` in external Chrome (account `adwk.project@gmail.com` per prior sessions) and re-run `agent-browser --session fieldlux --auto-connect`.
