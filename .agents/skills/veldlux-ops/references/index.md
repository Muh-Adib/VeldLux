# VeldLux Ops — Master Knowledge & Function Index

Indeks terpusat untuk seluruh modul, alat MCP, perintah pengujian, dan referensi teknis **VeldLux Studio 2.0** (`@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`).

## 1. Dokumen Referensi di Skill `veldlux-ops`

| File | Isi & Kapan Membacanya |
|---|---|
| [SKILL.md](../SKILL.md) | Prosedur inti VeldLux Studio 2.0: perintah `bun`, pre-flight 1:1 meter, Play Dock 6 langkah, dan aturan QA multi-aset. |
| [GLOSSARY.md](../GLOSSARY.md) | Kamus istilah kanonik `VeldLux` (`Venue`, `Screen Group`, `Projector Head`, `MeshBVH`, `Shared Canvas`, `Fold Mask`, `Nadir Orientation`). |
| [feature-map.md](./feature-map.md) | Peta fitur Studio 2.0 (`TopBar`, `LayersPanel`, `Viewport3D`, `InspectorPanel`, `PlayDock`, `StudioModals`) dan 21 alat `veldlux-mcp`. |
| [installation-handbook.md](./installation-handbook.md) | Ilmu fisika optik, iluminansi (`lux`), luminansi (`nit`), `mm/px`, rigging rangka baja, dan kalibrasi lapangan. |
| [projection-mapping-guide.md](./projection-mapping-guide.md) | Rumus optik cepat, X-Crossing, *slice mapping*, *edge blending*, dan konvensi vektor arah. |
| [wahana-coordinate-map.md](./wahana-coordinate-map.md) | Peta koordinat nyata 1:1 meter setiap sub-group `WAHANA_1.fbx` (`Group1`, `Group3`, `T1..T6`, `KOL1..KOL5`). |
| [learnings.md](./learnings.md) | Log temuan hidup (*self-updating*) berbasis bukti sesi nyata. |

## 2. Daftar 21 Alat `veldlux-mcp` (`ws://127.0.0.1:4310/ws`)

- **Venue & Preset**: `venue_inspect`, `venue_load_3d_file`, `floorplan_extrude_2d`, `venue_layer_configure`, `preset_load`, `catalog_list`, `project_state`
- **Projector & Solver**: `projector_upsert_batch`, `projector_snap_to_truss`, `floor_array_solve`, `wall_span_solve`, `surface_detect_and_blend`, `projector_warp_and_mask`, `calibration_enable_1to1`
- **Fotometrik & Lighting**: `environment_and_heatmap_configure`, `photometrics_audit`, `lens_view_13pt`, `lighting_upsert_batch`
- **Interoperabilitas & QC**: `flx_import_export`, `qc_audit`, `export_tech_rider`
