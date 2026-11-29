# FieldLux Living Learnings Log

> This file is updated continuously via `/learn` whenever new behaviors, UI controls, schema fields, or gotchas are verified in FieldLux.

---

## 2026-11-26 — Initial Verified Findings (Session: Magic Splash / The Jungle)

1. **External Chrome Required (`--auto-connect`)**
   - **Evidence**: Built-in browser subagent failed on `https://app.field-lux.com/?editor=1` with `ISOLATED_WORLD_UNAVAILABLE`. `chrome-devtools-mcp` launched an unauthenticated blank profile. `agent-browser --session fieldlux --auto-connect tab` attached directly to user's open Chrome (`Default (Adwk)`, `adwk.project@gmail.com`) at tab `[t16]`.
   - **Rule**: Always connect to external Chrome with `agent-browser --session fieldlux --auto-connect`.

2. **Opening Local JSON Projects**
   - **Evidence**: `Ctrl+O` (`File → Open...`) opens the cloud **Projects** modal, not a local file picker. Local files are opened exclusively via `File → Open Project File... .flx.json`.
   - **Bonus finding**: Plain `.json` files (e.g. `The Jungle.json`) open directly via `Open Project File...` without needing to rename to `.flx.json`, as long as `app == "FieldLux"` and valid v1.1 schema.

3. **Cloud-Linked FBX Auto-Download**
   - **Evidence**: Importing `The Jungle.json` automatically loaded `WAHANA (1).fbx` (`58,818` vertices, full layer hierarchy `Group1`, `Group3`, `MAGIC_SPLASH11`, `T12`–`T62`) from `modelFileUrls` Supabase Storage URL with `0` console errors.
   - **Rule**: Preserve `modelFileUrls`, `assetCacheKey`, and `sourceHash` when generating derived `.flx.json` scenes.

4. **React Menu Inspection Timing**
   - **Evidence**: Synchronous JS `.click()` loop across top-bar menu buttons returned only Inspector buttons because React had not flushed dropdown renders.
   - **Rule**: Use `agent-browser click` per menu or `await` async render frames before reading dropdown items.

5. **Viewport Darkness & Walk Mode on Import**
   - **Evidence**: Imported `The Jungle.json` opened in `Walk mode` with `ambientPreset: "Full Blackout"` and `layoutViewBrightness: 0.1`, making the 3D scene appear dark until `Heatmap` or higher `layoutViewBrightness` is enabled.

6. **Heatmap Floating Panel Controls & Walk Mode Exit**
   - **Evidence**: Pressing `Escape` exited `Walk mode` and exposed the full 3D exterior of `WAHANA (1).fbx`. Clicking the `Heatmap` button opened the floating `HEATMAP` panel with modes (`Surface Lux`, `Pixel Density`, `Luminance`), scales (`Absolute`, `Norm`, `Deviation`), `Max lux` input, and `Lens View` / `Values` toggles (`0` console errors).
   - **Rule**: Use `Escape` → `Heatmap` when verifying lux coverage and optical density in FieldLux.

7. **WUXGA 16:10 Media Asset Normalization**
   - **Evidence**: `generate_image` outputs `16:9` JPGs into the artifact directory. `sips -s format png -z 1200 1920 <src.jpg> --out <dst.png>` cleanly converts and normalizes assets to exact WUXGA (`1920×1200`) PNG matching `Epson EB-L630SU` native resolution.

8. **Visual-First Workflow Over Offline JSON Editing (User Correction)**
   - **Correction**: User explicitly instructed to operate FieldLux **visually in the live editor UI** and place projectors directly in position rather than editing JSON offline.
   - **Verified Controls**:
     - Select layers with real `agent-browser click @ref` (synthetic JS `.click()` does not switch selected projector in React).
     - Inspector Position/Rotation inputs follow UI display units (`mm` in current session: `3.25 m` = `3250`). Commit with `agent-browser fill @ref <val> && agent-browser press Enter`.
     - Floating `Heatmap` overlay can block toolbar buttons (`Focus Camera`, `Transform`); toggle it closed before clicking behind it.
     - `View` menu exposes `Camera · Top / Bottom / Front / Back / Left / Right`, `Heatmap Overlay`, `Physical Preview Mode`, and `Focus Camera`.
     - `Play Dock → Library… → Images` exposes a multi-file `<input type="file" accept="image/jpeg,image/png,image/webp,image/gif">` that works directly with `agent-browser upload` for batch uploading WUXGA PNG assets into the user's cloud Media Library.

9. **True X-Crossing Truss-Anchored Placement, Placement Tool & Media Library Async Wait**
   - **Evidence**:
     - Parsed `WAHANA_1.fbx` directly to map exact steel truss lines (`Group3`: `Z=-56.97/-61.47/-65.97/-70.47/-74.97/-79.47/-86.98/-93.42` and `X=38/32/26/20`), interior wall floor elevation (`Y=1.00 m`), and structural columns (`KOL1..KOL5`).
     - `Projector → Placement Tool (Array)` reliably creates N projectors in 1 click (note: `Count=20` creates 19 new + 1 source and wraps them inside a `Blend Group` folder in `SCENE LAYERS`; filter out `Blend Group` when indexing projectors).
     - `Edit → Copy / Paste` does not duplicate projectors reliably; use **Placement Tool** for batch creation.
     - Always re-pin the `app.field-lux.com` tab (`agent-browser tab <id>`) in long scripts because user tab switches in external Chrome redirect `--auto-connect`.
     - Cloud **Media Library** fetches the image grid asynchronously from Supabase on each open; poll `snapshot -i` until the target filename appears before clicking `Select`.

10. **Design Workspace (`Ctrl+1`) vs Simulate Workspace (`Ctrl+2`) & `Lens View`**
    - **Evidence**: Menu `View` provides `Design Workspace (Ctrl+1)` (placement/clay editing) and `Simulate Workspace (Ctrl+2)` (live optical projection simulation), plus `Camera · Free 3D`, `Optical Realism`, `Ambient Light Preview`, `Physical Preview Mode`, and `Heatmap → Lens View` (shows live 13-point `FIELDLUX DISTRIBUTION` readout `C`, `Avg`, `U`, `TC`/`TR` directly from the projector's lens perspective).

11. **Live User Observation — 100× Scale Bug, `Group1` Exclusion, & 6-Step Play Dock Pipeline**
    - **Observed Evidence** (`observe_user_workflow_1.png`, `observe_user_workflow_2.png`):
      - `LOCAL WAHANA (1).fbx` in live scene was at `100×` scale (`cm` read as `m`): `Copy 6` sitting next to Corridor E read `X=2,424,296 mm`, `Y=381,654 mm`, `Z=-9,875,610 mm`, `Shifted center distance=571,973 mm` (`572 m`), `W=714,966 mm`, resulting in `0 lx`, `372 mm/px`, and `off-face` warnings in Play Dock.
      - User excluded & hid `Group1 / Mesh1` (oversized `158×178 m` ground slab) via `Exclude from analysis (and hide)` in `SCENE LAYERS`.
      - User opened the full **PLAY DOCK 6-Step Mapping Workflow**: `1 Outputs` (`MAPPING · CANVAS & SIGNALS`, `off-face` detector, `Canvas / Warp & Blend / Pattern`, `ROOM / SURFACE / SOFT EDGE / APPEARANCE`, `Cylinder canvas`) → `2 Surfaces` (`Detect surfaces…`) → `3 Input` (`Add content` / Shared Canvas) → `4 Soft Edge` → `5 Masks` → `6 Show`.
    - **Root Cause & Fix**:
      1. Always verify real-world scale (`Scale = 0.01` if 6 m room reads 600 m) before placing projectors.
      2. Always hide & exclude oversized floor/ground groups (`Group1`) before running `2 Surfaces → Detect surfaces…`.
      3. Organize 1 Blend Group per continuous wall (not 19 unrelated projectors in `Blend Group 1`) and drive media via `Play Dock → 2 Surfaces → 3 Input → 4 Soft Edge → 5 Masks → 6 Show` instead of blind `Select` clicks without waiting for load or verifying surface hit.

12. **Golden Steep-Pitch Ceiling Calibration (`Z04-Kabut-S2`) & 8 Overhead Floor Projectors (Total 35 PJ)**
    - **Verified Setup**:
      - Fixing `WAHANA (1).fbx` `Scale (Uniform) = 0.01` corrected the `100×` cm-as-m import bug (`15,862,500 mm → 158,625 mm`), immediately turning `0 lx / 367 mm/px` into real optical values (`200–377 lx / 2.6–3.6 mm/px`).
      - Corridor golden standard from user's `Z04-Kabut-S2`: `Y = 4211 mm`, `Pitch = -44°`, `V-Shift = +49.5%`, `TR = 0.80` (strictly within official Epson EB-L630SU `TR 0.80–1.07:1`, `V-Shift ±50%`), sweeping full opposite wall + floor edge at `200–235 lx` (`3.33–3.61 mm/px`).
      - Added 8 overhead floor projectors (`Pitch = -90°`, `V-Shift = 0%`, `TR = 0.80`, `03_floor_water_caustics.png`) covering Pool Start, Main Hall, Trapezoid Hall, and Mist Corridor at `286–377 lx`, `2.63–3.02 mm/px`.
      - Renamed all 35 projectors cleanly via inline `dblclick` + `fill` + `Enter` matching PDF sectors (`Z02-Pool-*`, `Z03-Hall-*`, `Z03-Trap-*`, `Z04-Kabut-*`, `Z05-Cincin-*`).
      - Created reusable `GLOSSARY.md` (domain-modeling format), `references/installation-handbook.md`, and `references/index.md`.

13. **Lean 28-Projector Optimization + Native Lighting & Fog Fixtures (`Lighting` Menu)**
    - **Verified Native Fixtures in `Lighting` Menu**: `Moving Head Spot`, `Moving Head Wash`, `Moving Head Beam`, `LED PAR / Static Wash`, `Flood / Cyc / Blinder`, `Strobe / Flash`, `Fog Machine (Local plume)`, and `Lighting Panel`.
    - **Efficiency Finding**: With `Steep-Pitch Ceiling Throw` (`Y=4211 mm`, `Pitch=-44°`, `V-Shift=+49.5%`, `TR=0.80`), each `Epson EB-L630SU` covers `7.49 m` width — so a 20 m corridor needs only **3 projectors per wall** (not 4), cutting total projector count from `35` down to **`28`** (`22` wall + `6` floor) while maintaining full seamless coverage + `2× Fog Machine` + `6× LED PAR` + `1× LED Sign Flood`.

14. **WebGL Context Lost Invisible-Building Recovery (`THREE.WebGLRenderer: Context Lost`)**
    - **Symptom**: `WAHANA (1).fbx` and all 3D projector bodies stop rendering in the viewport (canvas shows only flat background, infinite grid, Transform gizmo, and 2D lux/size HUD overlays), even though `Visible = ON` and CPU raycasting still reports valid hits (`225 lx`, `3.40 mm/px`).
    - **Root Cause**: When Chrome triggers `THREE.WebGLRenderer: Context Lost` (`Engine3D.Canvas`) during heavy multi-projector shader recompilation or lens switching, in-place WebGL context restoration can leave receiver mesh buffers blank. Also check `Settings → LAYOUT VIEW` (`ON` vs `BLACKOUT`) and `Brightness` slider (`10%` makes unlit concrete look pitch black).
    - **Verified Fix**: Click `File → Save (Ctrl+S)` first so all edits are persisted to cloud, then reload the page (`agent-browser reload`) so `rehydrateSceneModels` cleanly rebuilds all WebGL mesh buffers and projection shaders. After reload, re-hide oversized ground slabs (`Group1`) if needed and set `Settings → LAYOUT VIEW Brightness` to `35–50%` so both the building geometry and projected content are clearly visible.

15. **User's Production 3-Screen Mapping Pattern (`Dinding Kiri`, `Dinding Kanan`, `Lantai`) & Truss-Mounted Floor Array**
    - **Wall Standard (Learned from User's 32-PJ `Imported Project`)**:
      - `Pitch = 0°`, `Roll = 0°`, `TR = 0.80`, `V-Shift = -50%` (or `-26.5%..-37%` in lower-ceiling entrance), `H-Shift = 0%`, mounted cross-room at `Y = 3.21–3.47 m` (`2.40–2.54 m` at entrance) — yields zero-keystone crisp edge-to-edge seams down to floor line.
      - Directional 2-wall split along walking path (Entrance `-Z` then Corridor `-X`): `Dinding Kiri` (`15 PJ`, shooting `-X` in Hall/Pool/Trap and `+Z` in Corridor) and `Dinding Kanan` (`17 PJ`, shooting `+X` in Hall/Pool/Trap and `-Z` in Corridor).
    - **Floor Standard (`Lantai` — 26 PJ, `Epson EB-PU1007B + ELPLU03S`)**:
      - Official Epson straight short-throw `TR = 0.48:1`, `7000 lm`, `WUXGA 1920×1200`, `Pitch = -90°`, `V-Shift = 0%`, `H-Shift = 0%`, `Yaw = 0°` (Entrance/Pool/Hall/Trapezoid) and `Yaw = 90°` (Corridor so the `16`-side spans the `6.5 m` width).
      - Mounted directly beneath real `Group3` steel roof trusses (`Y = 3350 / 3820 / 4590 / 4100 / 3730 mm`, exact `Z = -55.97, -65.97, -70.47, -74.97, -79.47, -86.98` and corridor purlins) — verified `Surface Tilt: 0°`, `Axial throw: 3275–4515 mm`, `127+ lx`, `15–23%` overlap, zero floor gaps, stable at `58` total projectors.
    - **Fast Native UI Grouping & Batching**:
      - Multi-select contiguous layers via `MouseEvent('click', { shiftKey: true, bubbles: true })` on the layer `<span>`, then click `Create blend group from selected projectors`.
      - Use `Projector → Placement Tool` (`Count = N`) to batch-create `N` projectors inside a Blend Group in 1 click (note: it clones the first projector if unselected, so check group membership via Inspector `Edge Blending` `<select>`).

16. **True `1:1` Aspect-Matched Calibration Grids, Soffit/Beam Clearance & Play Dock `STALE Recalculate` QC Gate**
    - **1:1 Metric Calibration Grids**: Stretching a `16:10` test image (`1920×1200`) onto a `30×60 m` floor or `69×6.3 m` wall distorts cells into skinny rectangles. Always synthesize procedural high-contrast `1:1` square calibration PNGs matched to each surface's physical aspect ratio (`1200×2400` for `30×60 m` floor, `3840×410` / `3840×350` for walls) with zero dark tiles and distinct colors per screen (Cyan Floor, Lime Left Wall, Amber Right Wall) + perfect circles so any uncovered gap, stretch distortion, or cross-bleed is immediately visible.
    - **Soffit / Partition / Truss Clearance Check**: Always verify every floor projector's `Axial throw` and `mm/px`. Any unit reading `< 1.5 m` throw or `< 1.5 mm/px` (`Δoff-face`) is hitting a steel beam, partition wall, or low concrete soffit/bridge (e.g., `Y = 2.85 m` arch bridge at `Z = -62..-64.5 m` or `502mm` partition wall in `WAHANA (1).fbx`) and must be repositioned clear of the obstacle.
    - **Floor Nadir Gimbal Lock & `18–24%` Seam Discipline**: At `Pitch = -90°`, arbitrary diagonal `Yaw` (e.g., `45°`) can gimbal-lock in FieldLux's Euler inspector (`-63°, 129°, 0°`, `Surface Tilt = 27°`), pulling `Detect surfaces…` onto a vertical wall and blacking out all other floor heads via the `>81°` fold mask. Keep floor projectors at `Pitch = -90°, Roll = 0°, Yaw ∈ {0°, 90°}` with `Surface Tilt = 0°` and target `18–24%` overlap (`spacing ≈ 0.80 × footprint`) instead of stacking extra rows (`43–50%` seams).
    - **Play Dock `STALE Recalculate`, `Output quads` Conflict & Top-Down Camera**:
      - After moving projectors, edge blending switches to `STALE`; click `Recalculate` in the `Edge Blending` inspector tab (not `Auto-Blend`).
      - `Auto-Blend` aborts if a Blend Group mixes `Output quads` heads with `Shared canvas` heads.
      - Clicking `Focus` while in `Camera · Top` resets the viewport to Free 3D perspective; always re-select `View → Camera · Top` after focusing for true orthographic QC.
