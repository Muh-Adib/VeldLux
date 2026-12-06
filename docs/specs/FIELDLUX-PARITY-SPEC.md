# VeldLux 2.0 — Visual Production Planning, FieldLux Parity & Field Execution Specification (Reconciled)

> **Status Dokumen:** Direkonsiliasi terhadap `HEAD` (`4477bd1659e9fdf32ee6d19d75efc8d391953421`) pada 2026-11-30.  
> **Sumber Referensi:** [SENIOR-ENGINEERING-REVIEW-AND-PLAN.md](../research/SENIOR-ENGINEERING-REVIEW-AND-PLAN.md), [FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md](../research/FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md), [FIELDLUX-FEATURE-INVENTORY.md](../research/FIELDLUX-FEATURE-INVENTORY.md), dan [to-questionnaire-instalasi-visual-dan-asset.md](../../to-questionnaire-instalasi-visual-dan-asset.md).

> [!IMPORTANT]
> **Batasan Bukti & Sumber Kebenaran:**
> 1. Sebagian fitur pembanding dalam `FIELDLUX-FEATURE-INVENTORY.md` berasal dari observasi UI/aset publik dan **belum seluruhnya diverifikasi pada live editor FieldLux**.
> 2. Jawaban dalam `to-questionnaire-instalasi-visual-dan-asset.md` disusun berbasis riset spesifikasi produsen dan standar industri; **tidak menggantikan persetujuan resmi (sign-off) pemangku kepentingan maupun pengukuran langsung di venue**.
> 3. Server `veldlux-mcp` pada `HEAD` aktual mengekspos **22 tool** terregistrasi (`packages/mcp-server/src/server.ts`).

---

## Problem Statement

VeldLux Studio 2.0 sudah memiliki fondasi core-first `Y-up` `1:1 m` (`packages/core`), shader proyeksi receiver GPU, raycast `MeshBVH`, 4 placement solver (`solveFloorGrid`, `solveWallSpan`, `solveCircularArray`, `solveMirrorArray`), `CornerPinWarp`/`PolygonMask`/`SharedCanvasSlice`, `Media Library` (IndexedDB), `Project Library` (IndexedDB), dan `22` tool `veldlux-mcp`. Namun audit kode aktual menemukan ketidaksesuaian antara spesifikasi awal, implementasi UI/storage, dan kebutuhan eksekusi lapangan:

1. **Bug persistensi media & inkonsistensi upload (`F-01`–`F-03`)**: `getOrLoadMediaTexture` (`apps/web/src/lib/videoTexture.ts`) menyimpan cache dengan `blob:` URL sementara alih-alih key `media-library://<assetId>`, `PlayDock` Step 3 masih memakai `URL.createObjectURL` + `accept="image/*"`, dan `deleteMediaAsset` belum memeriksa referensi proyek sehingga aset aktif bisa terhapus.
2. **Persistensi proyek tanpa Version History & `Save As` (`F-04`)**: `veldlux-projects` v1 hanya menyimpan 1 snapshot per `id`, belum sinkron nama saat rename, belum memvalidasi skema saat load, dan belum menangani `QuotaExceededError`.
3. **Mode Workspace & konsistensi fotometri (`F-05`, `F-08`)**: `Ctrl+1/Ctrl+2` baru mengubah `cameraMode`, belum mengunci editing di mode `Simulate`; `measureHead()` (`optics.ts`) dan `evaluatePointPhotometrics()` (`photometrics.ts`) belum konsisten pada atenuasi kabut Beer–Lambert (`fogDensity`) dan kontras ANSI.
4. **Celah kapabilitas produksi lapangan (WP-2, WP-3, WP-5, WP-6, WP-7)**: belum ada `Stage Datum` transform layer, pemisahan many-to-many `DeviceProfile`/`LensProfile`/`PhysicalInventory`, `Show` cue/playlist timeline terpadu, `LED Wall` hierarchy, validator `DMX/IP/Power`, serta paket ekspor lapangan (`A4` Tech Rider, `A3` 2D scaled drawings, `XLSX`, `CSV`, `ZIP`).

---

## Solution & Reconciled Work Package Map (WP-1 – WP-7)

Seluruh pengembangan lanjutan tetap menjaga 6 deep module dan arsitektur core-first (`ADR-0001`–`ADR-0003`), dieksekusi bertahap sesuai [SENIOR-ENGINEERING-REVIEW-AND-PLAN.md](../research/SENIOR-ENGINEERING-REVIEW-AND-PLAN.md) (Batch 1–5) tanpa membangun ulang fitur yang sudah ada.

### Status Tag Legend

- **Existing and verified**: Sudah ada di repo dan terverifikasi via `typecheck`, `bun test`, atau inspeksi langsung.
- **Existing but needs verification**: Sudah ada di repo dan teruji sebagian (atau di core), namun butuh verifikasi browser E2E/edge-case.
- **Partial implementation**: Fondasi sudah ada di repo, namun belum lengkap sesuai kebutuhan spek/lapangan.
- **Confirmed regression**: Ada di repo tetapi terbukti bermasalah saat audit kode/alur (`F-01`, `F-02`, `F-03`, `F-05`, `F-08`).
- **Missing capability**: Belum diimplementasikan di repo.
- **Research required**: Memerlukan riset teknis/validasi skema atau uji kompatibilitas sebelum dibangun.
- **Deferred**: Sengaja ditunda dari scope tahap awal (non-P0 atau kompleksitas tinggi).

---

### WP-1: Offline-First Persistence, Assets, Versioning & Sharing

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| IndexedDB `Media Library` (`veldlux-media` v1) & `MediaManagerPanel` | **Existing but needs verification** | `apps/web/src/lib/mediaLibrary.ts`, `MediaManagerPanel.tsx`. Perlu uji E2E browser. |
| IndexedDB `Project Library` (`veldlux-projects` v1) & `ProjectsModal` | **Partial implementation** | `apps/web/src/lib/projectLibrary.ts`, `ProjectsModal.tsx`. Perlu v2 store untuk `Version history`, `Save As`, validasi skema, dan handling `QuotaExceededError` (`F-04`). |
| `media-library://` texture resolution & caching (`F-01`) | **Confirmed regression** | `apps/web/src/lib/videoTexture.ts` (L82–106) cache miss karena rekursi `blob:` URL & kebocoran object URL. Target **Batch 1**. |
| `PlayDock` media upload konsisten ke `Media Library` (`F-02`) | **Confirmed regression** | `apps/web/src/components/PlayDock.tsx` (L372–384) memakai `accept="image/*"` & `URL.createObjectURL`. Target **Batch 1**. |
| Reference check sebelum `deleteMediaAsset()` & `missing-asset` recovery (`F-03`) | **Confirmed regression** | `MediaManagerPanel.tsx` (L144–154) menghapus tanpa cek referensi. Target **Batch 1**. |
| `UUID` + `SHA-256` deduplikasi aset & immutable versions | **Missing capability** | Perlu ditambahkan setelah Batch 1–2 stabil. |
| Cloud project drafts, `Trash`, `modelFileUrls` auto-download & RBAC `Share` links | **Deferred** | Ditunda hingga local offline-first persistence & versioning stabil. |

### WP-2: 3D Hierarchy, Stage Datum, Per-Mesh Materials & CAD Modeling

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| Exclude Layer via `LayersPanel` & `SET_LAYER_ROLE` | **Existing and verified** | `LayersPanel.tsx` (L333–343), `packages/core/src/store.ts` (L111, L586). |
| 2D CAD floor-plan extrusion (`.dxf`/`.dwg`) | **Existing but needs verification** | `floorplan_extrude_2d` di `packages/mcp-server/src/server.ts` & `packages/core`. Perlu verifikasi multi-aset `Sample Project Test/`. |
| Nested 3D `Scene Layers` tree, inline rename, per-layer lock/delete | **Missing capability** | Saat ini layer masih flat list dengan role toggle. |
| Per-mesh `objectMaterials` (reflectance/gain) & manual `SOURCE ORIENTATION` / `Scale (Uniform)` | **Partial implementation** | Beberapa properti surface material global sudah ada di core; per-mesh override & orientasi UI masih kurang. |
| `Custom Stage Datum` (`X` right/left, `Y` depth, `Z` elevation) & datum lock (`F-09`) | **Missing capability** | Core wajib tetap `Y-up` `1:1 m`; perlu `DatumTransform` di `packages/core` (**Batch 4**). |
| `Survey/As-built` mode, `Modeling` primitives, `.pdf` floor-plan import | **Research required** | Perlu desain UX dan konversi koordinat CAD sebelum implementasi. |

### WP-3: Play Dock Pro Mapping, Warping, Video & Show Timeline

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| `CornerPinWarp`, `PolygonMask`, `SharedCanvasSlice` | **Existing and verified** | Terverifikasi di `packages/core` & shader receiver (`core.test.ts`). |
| Video transport & time/playback core (`packages/core/src/media.ts`) | **Existing and verified** | Unit test di `media-assets.test.ts` lulus. |
| Built-in calibration patterns & sample show media | **Existing and verified** | Dipertahankan sesuai aturan rekonsiliasi. |
| Per-edge blend & `AutoBlendStatus` | **Partial implementation** | `surface_detect_and_blend` ada di core/MCP; UI auto-blend status & fine tuning di Play Dock masih parsial. |
| Video upload & assignment di `PlayDock` Step 3 (`MP4/WebM/MOV`) | **Confirmed regression** | Tertahan oleh `F-01` & `F-02`. Diperbaiki di **Batch 1**. |
| `Playlist` & `Cue-based` Show timeline + `GO/Standby/Blackout/Fallback` (`F-10`) | **Missing capability** | `PlayDock` Step 6 saat ini adalah visitor walkthrough. Perlu cue/playlist deterministik di `media.ts` (**Batch 5**). |
| `Output quads · Advanced` (8 quads/output) & `mesh grid` warp (`3×3`+) | **Missing capability** | Membutuhkan perluasan tipe warp di `packages/core` & shader. |
| `ProRes/DXV/HAP/NotchLC` proxy metadata & Timecode (`LTC/MTC/OSC/MIDI`) | **Deferred** | Ditunda ke fase pasca-P0 (`Playlist`/`Cue-based` didahulukan). |

### WP-4: Viewport, Camera Presets, Gizmos & AVIXA Photometric HUD

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| `ProjectorHead.isPortrait` & `lockedAxes` (core model) | **Existing and verified** | Ada di `packages/core/src/types.ts` & `store.ts`. |
| Beer–Lambert fog attenuation (`photometrics.ts`) | **Existing but needs verification** | `evaluatePointPhotometrics()` sudah menerapkan `fogDensity * 0.045`. |
| `measureHead()` vs `evaluatePointPhotometrics()` consistency (`F-08`) | **Confirmed regression** | `optics.ts` (L220–224) mengabaikan `fogDensity` dan memakai formula kontras berbeda. Target **Batch 3**. |
| `Design` vs `Simulate` workspace mode (`Ctrl+1/2`, `F-05`) | **Confirmed regression** | `App.tsx` (L168–175) baru mengubah `cameraMode`; gizmo/inspector tidak terkunci. Target **Batch 3**. |
| 7 camera presets, `Focus Camera`, `Walk` mode | **Partial implementation** | `walkthrough` camera mode sudah ada; preset lengkap & left gizmo bar belum lengkap. |
| Estimated vs Measured photometric separation & AVIXA `15:1 / 50:1` HUD | **Missing capability** | Perlu label eksplisit agar estimasi tidak dianggap hasil ukur lapangan (**Batch 3**). |

### WP-5: Equipment Catalog, Decoupled Profiles, LED Wall & Inspector Ergonomics

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| `PlacementToolModal` & 4 solvers (`FloorGrid`, `WallSpan`, `Circular`, `Mirror`) | **Existing but needs verification** | `StudioModals.tsx` (L644+), `optics.ts`, `placement.test.ts` (24/24 test pass; butuh uji browser & edge-case `F-06`). |
| `custom-free-lens` catalog entry | **Existing and verified** | Ada di `packages/core/src/catalog.ts`. |
| Per-axis `lockedAxes` UI di Inspector & configurable clearance (`F-07`) | **Partial implementation** | `lockedAxes` ada di core, belum ada UI per-axis; `optics.ts` (L160) masih hardcode `1.5` m clearance. Target **Batch 4**. |
| Decoupled `DeviceProfile`, `LensProfile` (M:N), `PhysicalInventory`, `DeviceInstance` (`F-07`) | **Missing capability** | `ProjectorSpec` saat ini menggabungkan proyektor + lensa (`specId` wajib backward-compatible). Target **Batch 4**. |
| P0 Indonesia catalog (`EB-PU2220B`, `PT-RZ120/RQ25K`) & `LED Wall` cabinet hierarchy | **Research required** | Membutuhkan verifikasi spec sheet resmi sebelum dimasukkan ke `catalog.ts`. |
| `Device Substitution` recalc | **Missing capability** | Bergantung pada decoupling `DeviceProfile` & `LensProfile`. |

### WP-6: Stage Lighting, Volumetric Fog, Collision Engine & Shader Performance

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| `lighting_upsert_batch` & `environment_and_heatmap_configure` | **Existing but needs verification** | Terdaftar di `packages/mcp-server/src/server.ts`. |
| `Smoke/Fog/Haze` (`ANSI E1.5/E1.23-2023` metadata) & volumetric visual | **Partial implementation** | `fogDensity` ada di core, tetapi tipe `Fog/Haze/Low Fog` & safety metadata belum ada. |
| Granular `Collision Engine` (`ventilation 500mm`, `maintenance 600mm`, `cable 150mm`, `door swing`) | **Missing capability** | Saat ini hanya ada clearance/truss basic check. |
| `Moving Head Spot/Wash/Beam`, `Strobe` warning, `GDTF/MVR` import/export | **Research required** | Membutuhkan riset parser `GDTF/MVR` agar sesuai standar DIN SPEC 15800. |
| `FixtureHeatBaker` & rung-based shader prewarming | **Deferred** | Optimasi lanjutan setelah fitur P0 stabil. |

### WP-7: Field Delivery, Tech Rider (A4/A3), BOM, Patch Validation & Offline Package

| Capability / Item | Status Tag | Actual Repo Grounding & Next Action |
|---|---|---|
| `exportTechRiderHtml` / `exportTechRiderMarkdown` & `window.print()` PDF | **Partial implementation** | `packages/core/src/store.ts` (L245–359), `App.tsx` (L331–356). Sudah jalan, perlu normalisasi sumber data (`F-11`). |
| `XLSX` (BOM, DMX patch, power), `CSV` (ERP sync), `ZIP Project Package` | **Missing capability** | Target **Batch 5**. |
| `PDF Scaled 2D Drawings (A3)` (floor plan, elevations, section, wiring) | **Missing capability** | Target **Batch 5** (setelah `DatumTransform` WP-2 siap). |
| `DMX 512ch` overlap, `IP/VLAN`, `Power Budget` validator & `Not Applicable` vs `Unknown` | **Missing capability** | Target **Batch 5**. |
| 15-point `Show Readiness Checklist` & Technical Lead/Show Caller sign-off | **Missing capability** | Target **Batch 5**. |
| `DXF/MVR/SVG` 2D/3D exchange exports | **Deferred** | P1 setelah paket P0 (`PDF A4/A3`, `XLSX`, `CSV`, `ZIP`) lengkap. |

---

## Implementation Decisions

- **Placement Tool & Independent-First Workflow (ADR-002)**: Proyek kosong baru dimulai tanpa grup wajib (`groups: []`); pengguna dapat menambah proyektor independen secara langsung melalui `+ Projector` (`ADD_PROJECTOR`), mengatur media/fit per-proyektor (`SET_PROJECTOR_MEDIA`), melihat model 3D terang dalam 3 mode visual (`Studio`, `Original Material`, `Simulation` terpisah dari `ambientLux` fisik), serta mengelompokkan proyektor menjadi `ScreenGroup` opsional dengan *soft-edge blending* mati secara default.
- **Core-First & Atomic Store (ADR-0001, ADR-0002, ADR-0003)**: Seluruh geometri, optik, seam intersection, radiometri kabut, validasi DMX/IP/Power, kalkulasi LED wall, dan mutasi state tetap berada di `packages/core` sebagai command atomic undoable pada `ProjectStore` (`revision` + `originClientId` untuk `LiveSync` & 22 tool `veldlux-mcp`). Nol logika bisnis di komponen React UI.
- **Coordinate System Contract (`Y-up` Core + `Stage Datum` Transform)**: `packages/core` mempertahankan `Y-up` `1:1` meter secara internal; `DatumTransform` mengonversi koordinat ke `Stage Datum` (`X` kanan/kiri, `Y` kedalaman, `Z` elevasi) hanya pada lapisan tampilan, ekspor, dan impor CAD.
- **Backward-Compatible Equipment Decoupling**: Penambahan `LensProfile` dan `PhysicalInventoryItem` wajib menjaga kompatibilitas penuh dengan `specId` proyek `.flx.json` lama.
- **Execution Sequence (Batch 1–5)**:
  1. **Batch 1 (Direkomendasikan Pertama)**: Media Persistence & Playback Reliability (`F-01`, `F-02`, `F-03`).
  2. **Batch 2**: Project Persistence & Version History (`F-04`).
  3. **Batch 3**: Workspace Mode Separation (`F-05`) & Photometric Consistency (`F-08`).
  4. **Batch 4**: Stage Datum (`F-09`), Catalog/Lens Decoupling (`F-07`) & Placement QA (`F-06`).
  5. **Batch 5**: Show Cue Timeline (`F-10`) & Field Export Bundle (`F-11`).

## Testing Decisions

1. **Headless Core (`bun test packages/core/test`)**: Menguji seluruh command baru, migrasi `.flx.json`, helper referensi media (`F-01`/`F-03`), konsistensi `measureHead` vs `evaluatePointPhotometrics` (`F-08`), `DatumTransform`, validator DMX/IP/Power, dan cue state transitions tanpa browser.
2. **MCP Contract (`packages/mcp-server`)**: Memastikan 22+ tool tetap sinkron 1:1 dengan `ProjectStore`.
3. **Browser E2E & Multi-Asset (`Sample Project Test/`)**: Verifikasi reload proyek setelah upload video (`F-01`/`F-02`), proteksi hapus aset (`F-03`), mode `Simulate` (`F-05`), serta regresi `MagicSplash` dan `Sample 2` (`0%` floor gap, `0` console error).

## Out of Scope

- Meniru bug/keterbatasan FieldLux (bug skala `cm-as-m` 100×, gimbal lock pada `Pitch = -90°`, test grid rasio tetap yang melar, ketiadaan deteksi clearance truss/soffit).
- Menganggap hasil simulasi (atenuasi kabut, total beban rigging, estimasi lux/nit) sebagai sertifikasi keselamatan resmi atau pengganti inspeksi/sign-off insinyur struktur & listrik berlisensi.
