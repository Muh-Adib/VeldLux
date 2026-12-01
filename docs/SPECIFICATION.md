# VeldLux Studio 2.0 — Complete 1:1 Engineering & Product Specification

## 1. Purpose & Scope

**VeldLux Studio 2.0** is an engineering-grade 3D Projection Mapping, Optical Radiometry, CAD Floor-Plan Modeling, and Stage Lighting Studio with real-time AI Agent parity via MCP (`veldlux-mcp`). Every geometric dimension, optical frustum, seam overlap, and photometric reading (`lux`, `nit`, `mm/px`, `Contrast Ratio`) is physically accountable at `1:1` real-world scale (`1 unit = 1.000 meter`, right-handed `Y-up`).

This specification resolves all 12 architectural flaws observed in legacy web projection tools and unifies imported 3D architectural meshes (`FBX`, `GLB`, `OBJ`) with calibrated 2D `Floor Plan` extrusion (`PNG`, `JPG`, `SVG`, `DXF`).

---

## 2. Complete Feature Matrix

### 2.1 File, Preset, 3D Mesh & 2D Floor-Plan Pipeline
1. **Built-in Production Presets**:
   - **Magic Splash — 3-Screen 60-PJ Production (`WAHANA_1.fbx`)**: Verified real mesh (`19,606` triangles, `177` sub-meshes) with `Dinding Kiri`, `Dinding Kanan`, `Lantai`, and `9 Stage Fixtures` passing 100% QC.
   - **Magic Splash — 27-PJ X-Crossing Truss Plan**: Cross-room steel-truss array (`A-L1` through `E-End`) with seamless panoramic slices.
   - **Demo Extruded 2D Venue**: Generated directly from a calibrated `Floor Plan` with mitered walls, column cutouts, and floor triangulation.
   - **Blank Venue**: Clean starting studio for custom 2D/3D projects.
2. **Real 3D Mesh Loader (`FBX`, `GLB`, `GLTF`, `OBJ`)**:
   - Parses real mesh geometry in both headless Bun (`packages/core` & `veldlux-mcp`) and browser WebGL (`apps/web`).
   - Automatic `100×` (`cm → m`) and `1000×` (`mm → m`) unit detection (`detectScaleFactor`) with manual uniform scale override.
   - Automatic layer classification (`classifyVenueLayers`): marks oversized site ground slabs (`Group1`, `>5000 m²` flat) as `excluded` (`visible = false`), structural steel (`Group3`, `truss`, `rangka`, `besi`) as `truss`, columns (`KOL*`, `pillar`, `tiang`) as `occluder` or `receiver`, and interior architecture (`Group158`, `T1..T6`) as `receiver`.
   - Automatic extraction of overhead `RiggingTruss` chords, `SoffitObstacle` headers, and walkable interior floor regions from real mesh triangles.
   - Builds SAH `MeshBVH` (`three-mesh-bvh`) over active layers for $O(\log N)$ ray-triangle intersection.
3. **2D `Floor Plan` Calibration & 3D Wall Extrusion (`Modeling`)**:
   - Supports raster underlays (`PNG`, `JPG`, `WebP`, `SVG`) and ASCII CAD `DXF` (`LINE`, `LWPOLYLINE` entity extraction).
   - **2-Point Scale Calibration Ruler**: Picks $(\mathbf{u}_1, \mathbf{u}_2)$ and real-world distance $L_{\text{real}}$ (meters) to compute exact $s = L_{\text{real}} / \|\mathbf{u}_2 - \mathbf{u}_1\|_2$ (`m/unit`), origin $\mathbf{u}_0$, and heading rotation $\alpha$.
   - **Mitered Polyline Wall Extrusion**: Extrudes traced polylines with configurable height $h$, base elevation $y_0$, and thickness $t$ using clamped vertex miters.
   - **Closed Floor & Pillar Cutout Triangulation**: Triangulates room polygons with optional pillar holes via Earcut (`THREE.ShapeUtils.triangulateShape`) into `Venue` `receiver` layers.
   - **Modeling Primitives**: Quick parametric builders for `Room Box`, `Planar Screen`, `Curved/Cylinder Screen`, and `Column Occluder`.
4. **Persistence & Interoperability**:
   - Local browser draft auto-save (`localStorage`) + named snapshots (`Save`, `Revert`) in `veldlux-projects` IndexedDB.
   - Persistent **Media Library** (`veldlux-media` IndexedDB) storing uploaded video/image `Blob`s referenced via stable `media-library://<assetId>` URIs, with best-effort `navigator.storage.persist()`, quota reporting, missing-asset recovery, and cross-project/draft/undo-history delete protection (bounded by browser origin quota; future Version History `F-04` must also be included in reference checks).
   - Native `.veldlux.json` v2.0 export/import.
   - Lossless FieldLux v1.1 `.flx.json` import and export (preserving `modelFileUrls`, `assetCacheKey`, `sourceHash`, `objectMaterials`, `cameraSnapshot`, `settings`, `edgeBlending`, and `warping`).
   - Exportable **Engineering Tech Rider** in both Markdown (`.md`) and print-ready HTML/PDF report (including BOM, power draw, rigging coordinates, seam QC table, and photometric summary).

### 2.2 Optical Frustum, Hardware Catalog & Placement Solvers
1. **Verified Manufacturer Catalog**:
   - Official specs for `Epson` (`EB-L630SU`, `EB-L630U`, `EB-PU1007B + ELPLU03S`, `EB-PU1008B + ELPLX01S`, `EB-PU2010B + ELPLU04`), `Panasonic` (`PT-RZ990 + ET-DLE060`, `PT-RQ25K + ET-D3LEW60`), `Barco` (`G62-W11`), `Christie` (`DWU880-GS`), and `Custom — Free Lens`.
2. **Off-Axis Asymmetric Frustum Matrix (`V-Shift` / `H-Shift`)**:
   - Computes exact off-axis perspective matrix $\mathbf{P}_{\text{off-axis}}$ with $P_{02} = +2 s_h$ and $P_{12} = +2 s_v$ ($s_h = \text{hShiftPct}/100$, $s_v = \text{vShiftPct}/100$) without tilting the optical axis (`Pitch = 0°, V-Shift = -50%` yields `Surface Tilt = 0°` and straight vertical wall edges).
   - Supports `Nadir Orientation` (`Pitch = -90°` locked with `Heading 0°–360°`, zero Euler gimbal lock), `Portrait` roll (`90°`), `Brightness Factor %`, and `Stack Count (1–4×)`.
3. **Automated Placement & Rigging Solvers**:
   - `solveFloorGrid`: Synthesizes gap-free nadir floor projector arrays with `18–24%` green seams snapped under overhead trusses.
   - `solveWallSpan`: Synthesizes cross-room zero-keystone (`Pitch = 0°, V-Shift = -50%`) or steep-pitch wall projector arrays along any arbitrary 2D wall segment $(\mathbf{a} \to \mathbf{b})$ with `15–22%` horizontal seams.
   - `snapHeadToNearestTruss`: Snaps projector $(X, Z)$ and $Y = Y_{\text{bot}} - \text{drop}$ to the closest `RiggingTruss` while checking `SoffitObstacle` clearance.

### 2.3 GPU Projective Receiver Shader, Depth Shadow Atlas & Blending
1. **Per-Fragment Multi-Projector Receiver Shader (`packages/core/src/projectionShader.ts`)**:
   - Packed `DataTexture` uniform table supporting up to **64 simultaneous projectors** in a single pass on all `Venue` `receiver` meshes (zero floating `<planeGeometry>` spill outside walls or ceilings).
   - Evaluates off-axis clip bounds ($w_c > 0, |q_x| \le 1, |q_y| \le 1, |q_z| \le 1$), back-face incidence $\cos\theta > 0$, and `>81°` `Fold Mask` ($\operatorname{smoothstep}(\cos 82^\circ, \cos 80^\circ, \hat{\mathbf{n}}_w \cdot \hat{\mathbf{n}}_{\text{surf}})$).
   - Renders an $8 \times 8$ tile **Depth Shadow Atlas** (`2048×2048` / `4096×4096`) from each active projector's $\mathbf{P}_i \mathbf{V}_i$ across `receiver` + `occluder` + `truss` meshes so columns (`KOL1..KOL5`) and low bridges cast physically accurate projection shadows.
   - Applies inverse $3\times 3$ `Corner Pin` homography $\mathbf{H}_i^{-1}$, `Shared Canvas` UV windowing $[u_{\min}..u_{\max}, v_{\min}..v_{\max}]$, 4-edge `Soft Edge` transfer curves (`Linear`, `Gamma 2.2`, `S-Curve`), and feathered `Polygon Mask` cutouts.

### 2.4 Photometric Heatmap, `Contrast Ratio` & 13-Point `Lens View`
1. **Point-by-Point Radiometry (`packages/core/src/photometrics.ts`)**:
   - Exact inverse-square + incidence-cosine illuminance $E(\mathbf{x}, \hat{\mathbf{n}})$ (`lux`), Lambertian + screen-gain luminance $L(\mathbf{x}) = E \rho g / \pi$ (`nit`), local pixel pitch $p(\mathbf{x})$ (`mm/px`), fog Beer-Lambert attenuation $e^{-\beta_{\text{fog}} r}$, and ANSI ambient `Contrast Ratio` $CR(\mathbf{x})$.
   - Live false-color `Heatmap` shader mode (`lux`, `nit`, `mm-per-px`, `contrast-ratio`) with `Absolute`, `Normalized`, and `Deviation` scales.
2. **13-Point `Lens View` Distribution**:
   - Samples the 9 ANSI grid points plus 4 extreme raster corners $(0.02, 0.98)^2$ from any `ProjectorHead`, reporting `Center`, `Average`, `Uniformity (min/avg)`, per-zone `lux`, and exact `off-face` corner flags.

### 2.5 6-Stage `Play Dock` Workflow & Studio UI (`/better-interface`)
- **`1 Outputs`**: Output table with live `on-face` / `off-face` status, `Throw Telemetry`, and test pattern toggles.
- **`2 Surfaces`**: Planar & cylindrical `Detect Surfaces` + automatic `Shared Canvas` UV slice computation for both walls and floors.
- **`3 Input`**: Built-in Magic Splash WUXGA asset library (`01`–`05`), `1:1` physical-aspect `Calibration Grid`, technical WUXGA grid, unified local video/image upload (`video/*,image/*`) persisted to `veldlux-media` IndexedDB (`media-library://<assetId>`), and `Fill / Fit / Stretch` modes.
- **`4 Soft Edge`**: Unified **Wall + Floor Seam Solver** with green (`15–25%`) / amber / red badges, `Linear` / `Gamma 2.2` / `S-Curve` selection, luminance sum verification (`0.9–1.1×`), and 1-click spacing optimization.
- **`5 Masks`**: Interactive 2D raster canvas for dragging 4-corner `Corner Pin` warps and drawing/editing feathered `Polygon Mask` cutouts (`Invert`, `Feather %`, pillar/arch presets).
- **`6 Show & Walk`**: Show playback timeline + `1.65 m` eye-level `Walkthrough` camera with both path scrubber and `WASD` + `Q/E` + `Esc` keyboard controls, `1.75 m` human scale reference toggle, and `3D Measure` ruler.

### 2.6 Atomic `ProjectStore`, Echo-Free `LiveSync` & Full `veldlux-mcp` Parity
- Every mutation executes as a single undoable command stamped with `revision` and `originClientId`.
- Bi-directional `Undo`/`Redo` and command sync over WebSocket (`ws://127.0.0.1:4310/ws`) and in-memory test duplex adapters with zero echo loops.
- 22 deterministic MCP tools covering 3D model loading, 2D floor-plan extrusion, layer classification, wall/floor array synthesis, truss snapping, seam solving, homography/mask editing, photometric heatmap evaluation, 13-point lens view, QC gap auditing, and Tech Rider export.
