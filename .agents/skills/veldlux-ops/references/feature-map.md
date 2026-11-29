# VeldLux Studio 2.0 — Feature Map & MCP Parity

Peta fitur resmi **VeldLux Studio 2.0** (`http://127.0.0.1:5175` + `ws://127.0.0.1:4310/ws`).

## 1. Top Bar (`TopBar.tsx`)
- **Preset Switcher**: `Magic Splash · 56-PJ 3-Screen`, `Magic Splash · 27-PJ X-Cross`, `2D Extruded Gallery (18×12m)`, `Blank Studio (18×12m)`, dan `Custom`.
- **Undo / Redo & Snapshot**: `Ctrl+Z` / `Ctrl+Shift+Z`, `Save` (`localStorage`), `Revert`.
- **Camera Modes**: `3D`, `Top 1:1`, `Section`, `Walk 1.65m`.
- **Impor & Alat**: `3D Mesh` (`.fbx`, `.glb`, `.gltf`, `.obj`), `2D Plan` (`PNG`, `JPG`, `WebP`, `SVG`, `.dxf`), `Array Tool`, `Heatmap`, `1:1 Grid`, `QC Audit`, `Export Tech Rider (.md / .html)`, `Export .flx.json`, dan indikator status koneksi `MCP`.

## 2. Left Panel — `LayersPanel.tsx`
- **Screen Groups & Projectors**: `Lantai`, `Dinding Kiri`, `Dinding Kanan`, multi-select `Shift/Cmd+Click` → `Group N Selected Projectors`, `Mute` / `Solo`.
- **Stage Fixtures**: `LED PAR`, `LED Panel`, `Fountain Wash`, `Moving Head`, `Fog Machine`.
- **Venue 3D Layers**: toggle `Visible`, `Isolate`, dan `Role` (`receiver`, `truss`, `occluder`, `excluded`).

## 3. Center Viewport — `Viewport3D.tsx`
- **64-Projector GPU Receiver Shader**: `DataTexture` `12×64`, `8×8` (`2048×2048`) Depth Shadow Atlas, `>81°` `Fold Mask`, anti-spill back-face rejection, dan pemotong atap `3.65 m` pada tampilan atas.
- **Live False-Color Heatmap**: `Optical Sim`, `Surface Lux (lx)`, `Luminance (nit)`, `Pitch (mm/px)`, `Contrast (CR)` dengan skala `Absolute`, `Normalized`, `Deviation`.
- **Walkthrough 1.65m**: `WASD`, `Q/E`, `Esc`, dan scrubber lintasan pengunjung.

## 4. Bottom Panel — `PlayDock.tsx` (6 Langkah)
1. **`1 Outputs`**: Status `ON-FACE` / `CORNER CLIP`, throw, center lux, `mm/px`, UV slice.
2. **`2 Surfaces`**: `Planar` / `Curved Cylinder` + `Detect & Slice` / `Re-Slice UVs`.
3. **`3 Input Media`**: `1:1 Metric Calibration Grid`, `WUXGA Technical Alignment Pattern`, pustaka Magic Splash (`01–05`), unggah berkas lokal, mode `fill / fit / stretch`.
4. **`4 Soft Edge`**: `S-Curve`, `Gamma 2.2`, `Linear` + matriks badge sambungan dinding & lantai.
5. **`5 Warp & Masks`**: Editor SVG interaktif `Corner-Pin` 4 sudut + `Polygon Mask` bertepi halus (*feather* + *invert*).
6. **`6 Show & Walk`**: Pemutaran *show* & kontrol jalur berjalan kaki pengunjung.
