# VeldLux 2.0 — Repository-Grounded Senior Engineering Review & Implementation Plan

> **Tanggal Audit Awal:** 2026-11-30 (`main`: `4477bd1659e9fdf32ee6d19d75efc8d391953421`)  
> **Pembaruan Rekonsiliasi:** 2026-12-01 (Branch: `fix/batch1-media-persistence`)  
> **Lingkup:** Audit implementasi aktual terhadap [FIELDLUX-PARITY-SPEC.md](../specs/FIELDLUX-PARITY-SPEC.md), [FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md](./FIELDLUX-VS-VELDLUX-100-DIFFERENCES.md), [FIELDLUX-FEATURE-INVENTORY.md](./FIELDLUX-FEATURE-INVENTORY.md), dan [to-questionnaire-instalasi-visual-dan-asset.md](../../to-questionnaire-instalasi-visual-dan-asset.md).

---

## 1. Baseline Verification Report

### 1.1 Git & Working Tree
- **`HEAD`:** `4477bd1659e9fdf32ee6d19d75efc8d391953421` (`docs(spec): integrate filled questionnaire requirements into WP-1..WP-7 parity spec and glossary`)
- **Commit sebelumnya:** `448a5e7` (solvers, parity spec, questionnaire), `39fcd56` (MeshBVH, 2D extrusion, shader, photometrics, MCP), `5225736` (migrasi awal).
- **`git status --short`:** `?? "Sample Project Test/"` (berisi `Floor.mp4`, `LOOPING KANAN.mp4`, `LOOPING KIRI.mp4`, `MagicSplash/`, `Sample 2/`). Tidak ada modifikasi kode yang belum ter-commit sebelum audit ini.

### 1.2 Baseline Quality Gate (`main`: `4477bd1`)
Seluruh gerbang mutu baseline pada commit `4477bd1` lulus (`exit code 0`):
- **Typecheck (`tsc --noEmit`):** 0 error pada `packages/core`, `packages/mcp-server`, dan `apps/web`.
- **Headless Core Tests (`bun test packages/core/test`):** **24 pass, 0 fail**, `4047 expect()` calls across 3 files (`core.test.ts`, `media-assets.test.ts`, `placement.test.ts`) dalam `4.99s`.
- **Production Build (`vite build`):** sukses (`dist/index.html`, `dist/assets/index-BEvmFUqT.css 38.33 kB`, `dist/assets/index-DGm6OvXB.js 1,568.72 kB`), dengan warning Vite mengenai `mediaLibrary.ts` yang di-import secara dinamis di `videoTexture.ts` sekaligus statis di `MediaManagerPanel.tsx` dan `OutputMappingPreview.tsx`.

### 1.3 Status Terbaru Batch 1 (Merged ke `main` via `56bad90`) & Backlog Batch 2
- **Implementasi Batch 1 (`F-01`, `F-02`, `F-03` + Final Acceptance Closure):**
  - `media-library://<assetId>` sebagai identitas logis stabil di `ProjectStore` (`packages/core/src/media.ts`), terpisah dari `blob:` object URL di `apps/web/src/lib/videoTexture.ts`.
  - **Shared Transport untuk Shared Asset:** Aset video yang dibagikan oleh beberapa `ScreenGroup` berbagi satu `HTMLVideoElement` & `VideoTexture` di `videoTexture.ts` (tidak ada decoder duplikat maupun playback independen per group untuk aset yang sama).
  - Deduplikasi in-flight resolution berbasis `{ gen, promise }` agar pergantian cepat (`A → B → A`) tidak menghapus entri in-flight generasi terbaru, ref-counted lifecycle cleanup (`releaseUnusedMediaTextures`), klasifikasi error (`missing` / `transient` / `unsupported`) + retry terkontrol (`retryMediaLoad`), sinkronisasi `Viewport3D` `texTick` via `subscribeMediaTextureChanges` saat Retry berhasil tanpa perlu mengganti media/step/edit proyek, serta preview slice video (`VideoSliceCanvas`) di `OutputMappingPreview.tsx`.
  - Upload terpadu ke IndexedDB `veldlux-media` (`saveMediaAsset`, penyimpanan lokal persisten dengan batas kuota/eviksi browser, bukan jaminan permanen mutlak). Penghapusan aset menggunakan **soft delete yang dapat dipulihkan** (`deletedAt` + `restoreMediaAsset` di `mediaLibrary.ts`), disertai proteksi hapus fail-safe + revision guard pre/post-delete (`verifyAndDeleteMediaAsset` di `mediaDeleteGuard.ts` lintas proyek aktif, `veldlux-projects` tersimpan, `localDraft`, dan `undoSnapshots`). Peringatan missing-asset & tombol `Reset 1:1 Grid` di `MediaManagerPanel.tsx` hanya tampil setelah daftar aset berhasil dimuat (`hasLoadedAssets && !loadingAssets && !libraryLoadError`).
  - **Backlog Batch 2 (`F-04` & Pekerjaan Lanjutan Eksplisit):**
    1. **Version History (`F-04`):** `veldlux-projects` v2 (`versions` store) dan perluasan `collectAllMediaReferences` ke snapshot versi.
    2. **Trash / Restore UI & Permanent Deletion / GC:** UI pemulihan aset soft-deleted (`deletedAt`) serta penghapusan fisik permanen + garbage collection.
    3. **Cross-Tab Reference Safety:** Koordinasi/lock lintas-tab untuk operasi hapus/tulis antar `veldlux-media` dan `veldlux-projects`.
    4. **Quota Handling (`QuotaExceededError`):** Penanganan UI penuh saat kuota IndexedDB terlampaui + uji simulasi Chrome DevTools (`Application` → `Storage` → *Simulate custom storage quota*).
    5. **Fixture `.webm` Nyata:** Uji E2E video `.webm` di browser saat fixture `.webm` tersedia.
- **Cakupan Automated Test Terbaru (`bun run test`):** Menjalankan `packages/core/test` (`core.test.ts`, `media-assets.test.ts`, `placement.test.ts`) dan `apps/web/test` (`videoTexture.test.ts`, `mediaDeleteGuard.test.ts`) secara terpisah dari baseline `24` test `main`. WebGL shader rendering dan IndexedDB native browser diverifikasi terpisah via browser E2E.
- **Langkah Uji Manual `QuotaExceededError` (Chrome DevTools):**
  1. Buka VeldLux di Chrome (`http://127.0.0.1:5175`), buka DevTools (`Application` → `Storage`).
  2. Aktifkan *Simulate custom storage quota* (mis. `5 MB`), lalu upload file video > 5 MB di Media Manager atau Play Dock Step 3.
  3. Verifikasi toast/error UI menampilkan pesan kuota penuh tanpa crash dan tanpa meninggalkan referensi `media-library://` yatim.
- **Status Audit 4 Fitur FieldLux Parity (Tidak Diimplementasi Ulang):**
  1. **Placement Tool (`PlacementToolModal`, `solveFloorGrid`, `solveWallSpan`, `solveCircularArray`, `solveMirrorArray`):** `implemented` dan teruji di `placement.test.ts`.
  2. **Exclude Layer (`LayersPanel` + `SET_LAYER_ROLE`):** `implemented` — menyembunyikan layer dari render, shadow atlas, dan bounds (`excluded`).
  3. **PDF Tech Rider (`exportTechRiderHtml`/`Md` + `window.print()`):** `partial` — cetak HTML/Markdown/PDF via browser print dialog sudah ada; denah berskala A3 dan ekspor `XLSX`/`CSV`/`DXF`/`MVR` belum ada.
  4. **Dual Workspace (`Ctrl+1`/`Ctrl+2`):** `partial` — baru mengganti `cameraMode` (`free-3d`/`walkthrough`) dan menampilkan notice; penguncian edit & penyembunyian gizmo dijadwalkan di Batch 3 (`F-05`).
- **Catatan Version History (`F-04`, Batch 2):** Pekerjaan `veldlux-projects` v2 (`versions` store) belum dimulai; saat diimplementasikan wajib memperluas `collectAllMediaReferences` ke snapshot `versions` agar media reference safety tetap terjaga.
- **MCP Server Tool Count:** `packages/mcp-server/src/server.ts` memiliki **22** registrasi `server.tool(...)` (bukan 18 atau 21 seperti yang tertulis di dokumen lama): `venue_inspect`, `venue_load_3d_file`, `floorplan_extrude_2d`, `venue_layer_configure`, `preset_load`, `catalog_list`, `project_state`, `projector_upsert_batch`, `projector_snap_to_truss`, `floor_array_solve`, `wall_span_solve`, `surface_detect_and_blend`, `projector_warp_and_mask`, `calibration_enable_1to1`, `environment_and_heatmap_configure`, `photometrics_audit`, `lens_view_13pt`, `lighting_upsert_batch`, `flx_import_export`, `show_media_assign`, `qc_audit`, `export_tech_rider`.

---

## 2. Feature Traceability Matrix (Reconciled Existing Implementation & F-01..F-11)

| Fitur / Temuan | Lokasi Kode Aktual | Klasifikasi | Catatan Audit |
|---|---|---|---|
| `PlacementToolModal` & 4 Solvers (`solveFloorGrid`, `solveWallSpan`, `solveCircularArray`, `solveMirrorArray`) | `apps/web/src/components/StudioModals.tsx` (L644+), `packages/core/src/optics.ts`, `packages/core/test/placement.test.ts` | **implemented** (needs browser verification) | Sudah ada dan 2 test placement (`solveCircularArray`, `solveMirrorArray`) lulus di `bun test`. Perlu uji edge-case empty project / invalid inputs / collision. |
| Exclude Layer (`LayersPanel` + `SET_LAYER_ROLE`) | `apps/web/src/components/LayersPanel.tsx` (L333–343), `packages/core/src/store.ts` (L111, L586) | **implemented** | Role `excluded` tersedia di dropdown layer dan tersimpan di `ProjectStore`. Nested 3D mesh tree & lock/delete per layer belum ada. |
| PDF Print Export (`exportTechRiderHtml` / `Markdown`) | `packages/core/src/store.ts` (L245–359), `apps/web/src/App.tsx` (L331–356), `TopBar.tsx` | **partial** | Tersedia ekspor `.md`, `.html`, dan `window.print()` PDF. Belum ada scaled A3 2D drawings, XLSX/CSV, ZIP offline package, atau validasi DMX/IP/Power. |
| `MediaManagerPanel` & `mediaLibrary.ts` | `apps/web/src/components/MediaManagerPanel.tsx`, `apps/web/src/lib/mediaLibrary.ts` | **partial** / **regression** | IndexedDB `veldlux-media` v1 menyimpan Blob + metadata, tetapi **F-01** memutus cache/playback `media-library://`, **F-02** Play Dock bypass Media Library, dan **F-03** `deleteMediaAsset` tanpa reference check. |
| `ProjectsModal` & `projectLibrary.ts` | `apps/web/src/components/ProjectsModal.tsx`, `apps/web/src/lib/projectLibrary.ts` | **partial** | IndexedDB `veldlux-projects` v1 menyimpan 1 snapshot per `id`. Belum ada Version History, Save As, Trash, error handling quota/IDB, atau snapshot validation (**F-04**). |
| `ProjectorHead.isPortrait` & `lockedAxes` | `packages/core/src/types.ts` (L227, L236), `catalog.ts` (L287, L292–293), `store.ts` (L435) | **partial** | Sudah ada di schema, `hydrateProjectorHead`, dan `ProjectionGizmo` (L44). Namun di Inspector baru global `locked`, belum ada per-axis checkbox. |
| `custom-free-lens` Catalog Entry | `packages/core/src/catalog.ts` (L262, L323) | **implemented** | Sudah tersedia dan dilewati oleh `validateHeadAgainstSpec`. |
| `CornerPinWarp`, `PolygonMask`, `SharedCanvasSlice` | `packages/core/src/types.ts` (L181–205), `blending.ts`, `PlayDock.tsx` | **implemented** | Sudah terhubung ke shader & Play Dock Step 5. Belum ada `Output Quads` (8 slice/PJ) atau `Mesh Grid Warp`. |
| Video Transport (`media.ts`) | `packages/core/src/media.ts` (L1–265) | **implemented** (needs extension) | Transport per-video (`play`, `pause`, `seek`, `tick`, `sync`, `auditVideoPlayback`) lulus di `media-assets.test.ts`. Belum ada Production Cue / Playlist Timeline (**F-10**). |
| Beer–Lambert Attenuation | `packages/core/src/photometrics.ts` (L83, L155) | **partial** (inconsistent) | Diterapkan di `evaluatePointPhotometrics` (`fogDensity * 0.045`), **tidak diterapkan** di `measureHead()` di `optics.ts` (**F-08**). |
| Atomic Commands, Undo/Redo, `revision`, `LiveSync` | `packages/core/src/store.ts`, `packages/core/src/sync.ts` | **implemented** | Teruji di `core.test.ts` (echo-free duplex sync & single-step undo/redo). |
| Design vs Simulate Workspace (`Ctrl+1` / `Ctrl+2`) | `apps/web/src/App.tsx` (L168–175) | **regression** | `Ctrl+2` hanya mengubah `cameraMode` ke `'walkthrough'` dengan teks `"editing disabled"`, padahal editing tidak pernah dinonaktifkan (**F-05**). |
| `Stage Datum` Coordinate Transform | — | **missing** | Engine internal `Y-up` `1:1 m`. Belum ada modul transformasi ke `Stage Datum` (**F-09**). |

---

## 3. Confirmed Bugs & High-Priority Findings (`F-01` s/d `F-11`)

### F-01 — Media Texture Resolution & Object URL Leak (`Implemented in Batch 1 — Static, Unit & Browser Verified`)
- **File & Symbol:** [videoTexture.ts](file:///Users/macbook/code/VeldLux/apps/web/src/lib/videoTexture.ts) → `getOrLoadMediaTexture()`, `getVideoTransport()`, `playVideoUrl()`, `pauseVideoUrl()`, `seekVideoUrl()`, `releaseUnusedMediaTextures()`, `invalidateMediaTexture()`
- **Status Batch 1 (`fix/batch1-media-persistence`):** Diperbaiki dengan memisahkan logical key `media-library://<assetId>` dari resolved `blob:` URL, deduplikasi in-flight resolution, propagasi `mimeType` & `mediaKind` dari IndexedDB, invalidasi stale async resolution, disposal object URL saat tidak lagi digunakan oleh `ScreenGroup` mana pun, serta penanganan error missing asset/decoding/autoplay rejection. Terverifikasi di `apps/web/test/videoTexture.test.ts` dan browser E2E (`http://127.0.0.1:5175`).

### F-02 — Inconsistent Media Upload in Play Dock (`Implemented in Batch 1 — Static, Unit & Browser Verified`)
- **File & Symbol:** [PlayDock.tsx](file:///Users/macbook/code/VeldLux/apps/web/src/components/PlayDock.tsx) → Step 3 `Input Media`, [mediaLibrary.ts](file:///Users/macbook/code/VeldLux/apps/web/src/lib/mediaLibrary.ts) → `saveMediaAsset()`
- **Status Batch 1 (`fix/batch1-media-persistence`):** Input file Play Dock kini menerima `video/*,image/*`, menyimpan aset secara persisten via `saveMediaAsset()` ke IndexedDB Media Library, menetapkan referensi `media-library://<assetId>` beserta `mediaKind` eksplisit, mempertahankan `mediaKind` saat `fitMode` diubah, dan menjaga calibration patterns serta Magic Splash show art. Terverifikasi di browser E2E.

### F-03 — Unprotected Referenced Asset Deletion (`Implemented in Batch 1 — Static, Unit & Browser Verified`)
- **File & Symbol:** [media.ts](file:///Users/macbook/code/VeldLux/packages/core/src/media.ts) → `findMediaAssetReferences()`, [MediaManagerPanel.tsx](file:///Users/macbook/code/VeldLux/apps/web/src/components/MediaManagerPanel.tsx), [mediaLibrary.ts](file:///Users/macbook/code/VeldLux/apps/web/src/lib/mediaLibrary.ts)
- **Status Batch 1 (`fix/batch1-media-persistence`):** Penambahan pure helper `findMediaAssetReferences()` di `@veldlux/core` untuk mendeteksi pemakaian pada proyek aktif (`groups[].mediaUrl`, `projectors[].customMediaUrl`), riwayat Undo/Redo, `localStorage` draft, dan `veldlux-projects`. Penghapusan aset yang masih direferensikan (atau saat inspeksi referensi gagal) diblokir dengan alasan yang jelas, disertai UI status `missing-asset` dan opsi relink/reset. Terverifikasi di `packages/core/test/media-assets.test.ts` dan browser E2E.

### F-04 — Project Persistence Gaps (`Confirmed Partial/Missing — High`)
- **File & Symbol:** [projectLibrary.ts](file:///Users/macbook/code/VeldLux/apps/web/src/lib/projectLibrary.ts#L13-L128) & [ProjectsModal.tsx](file:///Users/macbook/code/VeldLux/apps/web/src/components/ProjectsModal.tsx#L56-L64)
- **Temuan:**
  1. `veldlux-projects` v1 hanya menyimpan 1 snapshot per `id` (belum ada Version History store atau `Save As…`).
  2. `renameProject()` (L106–119) hanya mengubah `rec.name`, tidak menyinkronkan `snapshot.name` di dalam payload JSON proyek.
  3. `loadProject()` tidak memvalidasi skema snapshot sebelum mengirimnya ke `onOpenProject`.
  4. Tidak ada error handling UI untuk `QuotaExceededError` atau `IDBTransaction` abort pada `saveProject()`.
  5. Imported 3D mesh buffers (`VenueMeshData`) untuk custom `.fbx`/`.glb` yang di-upload lokal tidak tersimpan di `veldlux-projects`, sehingga perlu strategi rehidrasi yang jelas.

### F-05 — Simulate Workspace (`Ctrl+2`) Does Not Disable Editing (`Confirmed Bug — Medium`)
- **File & Symbol:** [App.tsx](file:///Users/macbook/code/VeldLux/apps/web/src/App.tsx#L168-L175), [ProjectionGizmo.tsx](file:///Users/macbook/code/VeldLux/apps/web/src/components/ProjectionGizmo.tsx#L24-L100)
- **Akar Masalah:** `Ctrl+1` / `Ctrl+2` hanya men-dispatch `SET_CAMERA_MODE` (`'free-3d'` vs `'walkthrough'`). Meskipun toast bertuliskan `"Simulate Workspace (Ctrl+2) — editing disabled"`, `ProjectionGizmo`, `InspectorPanel`, dan `LayersPanel` tetap mengizinkan mutasi. Diperlukan state `workspaceMode: 'design' | 'simulate'` yang terpisah dari `cameraMode`.

### F-07 — Coupled `ProjectorSpec` & Hardcoded Constraints (`Confirmed Audit — Medium`)
- **File & Symbol:** [catalog.ts](file:///Users/macbook/code/VeldLux/packages/core/src/catalog.ts#L7-L337), [optics.ts](file:///Users/macbook/code/VeldLux/packages/core/src/optics.ts#L160)
- **Temuan:**
  1. `ProjectorSpec` menggabungkan bodi proyektor + lensa dalam satu `specId` (mis. `panasonic-pt-rq25k-et-d3lew60`). Mempertahankan `specId` lama wajib untuk backward compatibility `.flx.json` dan preset.
  2. `measureHead()` (L160) masih melakukan hardcode `checkClearance(head.position, basis.forward, venue, 1.5)` (`1.5 m`).
  3. `hydrateProjectorHead()` (L295) memberi default `vShiftPct: -50` untuk semua `wall` mount.
  4. `custom-free-lens`, `isPortrait`, `lockedAxes`, `hydrateProjectorHead()`, dan `validateHeadAgainstSpec()` sudah berfungsi di core, tetapi `lockedAxes` belum punya kontrol UI per-axis di `InspectorPanel`.

### F-08 — Photometric Inconsistency Between `measureHead()` and `photometrics.ts` (`Confirmed Bug — High`)
- **File & Symbol:** [optics.ts](file:///Users/macbook/code/VeldLux/packages/core/src/optics.ts#L220-L224) vs [photometrics.ts](file:///Users/macbook/code/VeldLux/packages/core/src/photometrics.ts#L83-L177)
- **Akar Masalah:**
  1. `evaluatePointPhotometrics()` di `photometrics.ts` menghitung:
     - Beer–Lambert fog attenuation: `atten = Math.exp(-fogBeta * r)` dengan `fogBeta = (project.fogDensity ?? 0) * 0.045`.
     - Flux-conserving Jacobian: `effLumens * tr * tr * aspect * ((r * cosInc) / zAxial^3)`.
     - ANSI Contrast Ratio: `blackNit = Math.max(0.02, ambNit + nit / Math.max(500, weightedNativeCr)); cr = (nit + ambNit) / blackNit`.
  2. Sebaliknya, `measureHead()` di `optics.ts` (dipakai untuk Inspector & Tech Rider):
     - **Mengabaikan** `fogDensity` (tidak ada atenuasi Beer–Lambert).
     - Memakai rumus berbeda untuk `contrastRatio`: `1 + (centerLux * gain) / Math.max(0.5, ambientLux)` (mengabaikan `reflectance`, `nativeContrast`, dan floor `0.02` nit).
  3. Belum ada pemisahan field antara hasil estimasi vs pengukuran lapangan aktual (`measuredLux` / `measuredNit`).

### F-09, F-10, F-11 — Architectural Extension Points
- **F-09 (`Stage Datum`):** `DatumTransform` harus ditempatkan di `packages/core` sebagai lapisan konversi murni di atas koordinat kanonik `Y-up` `1:1 m` tanpa mengubah basis BVH/shader atau preset lama.
- **F-10 (`Show Timeline`):** `PlayDock.tsx` Step 6 saat ini adalah `Visitor Walkthrough` (`walkthroughProgress` 0..1). Perlu memperluas `packages/core/src/media.ts` dengan model Playlist & Cue-based playback deterministik (`GO`, `Pause`, `Resume`, `Standby`, `Blackout`, `Fallback`, per-surface assignment) sambil menunda `LTC/MTC`, `OSC/MIDI`, dan native runtime.
- **F-11 (`Field Export`):** Memperluas `ProjectStore.exportTechRiderMarkdown()` & `exportTechRiderHtml()` dengan normalized export model (BOM, DMX/IP/Power validation, `Not Applicable` vs `Unknown`, dan 15-point Show Readiness Checklist) tanpa menduplikasi perhitungan di UI.

---

## 4. Dependency-Based Implementation Plan (Incremental Batches)

| Batch | Scope & Target Findings | File Utama | Kriteria Selesai |
|---|---|---|---|
| **Batch 1 (Rekomendasi Pertama)** | **Media Persistence & Playback Reliability (`F-01`, `F-02`, `F-03`)** | `apps/web/src/lib/videoTexture.ts`, `mediaLibrary.ts`, `PlayDock.tsx`, `MediaManagerPanel.tsx`, `OutputMappingPreview.tsx`, `packages/core/src/media.ts` | 1. `getOrLoadMediaTexture('media-library://...')` memakai `assetId` sebagai stable cache key, deduplikasi in-flight promise, propagasi `mimeType` dari metadata IDB, error state yang jelas, dan `disposeMediaTexture()` yang me-revoke `blob:` URL.<br>2. `PlayDock.tsx` Step 3 menerima `video/*,image/*` dan menyimpan via `saveMediaAsset()`.<br>3. `MediaManagerPanel.tsx` mengecek referensi aktif & saved projects sebelum menghapus aset, plus status `missing-asset` jika aset hilang.<br>4. Regression unit tests di `packages/core/test` + verifikasi browser reload. |
| **Batch 2** | **Project Persistence & Version History (`F-04`)** | `apps/web/src/lib/projectLibrary.ts`, `ProjectsModal.tsx`, `App.tsx` | Migrasi `veldlux-projects` v2 dengan `versions` store, `Save As…`, sinkronisasi `renameProject` ke `snapshot.name`, validasi snapshot saat load, dan handling error `QuotaExceededError`/IDB. |
| **Batch 3** | **Workspace Mode Separation (`F-05`) & Photometric Consistency (`F-08`)** | `packages/core/src/types.ts`, `store.ts`, `optics.ts`, `photometrics.ts`, `App.tsx`, `ProjectionGizmo.tsx`, `InspectorPanel.tsx` | Pemisahan `workspaceMode: 'design' \| 'simulate'` dari `cameraMode`; penyelarasan `measureHead()` dengan `evaluatePointPhotometrics()` (Beer–Lambert + ANSI CR) + pemisahan data estimasi vs terukur. |
| **Batch 4** | **Stage Datum (`F-09`), Catalog/Lens Decoupling (`F-07`) & Placement QA (`F-06`)** | `packages/core/src/catalog.ts`, `optics.ts`, `geometry.ts`, `InspectorPanel.tsx` | `DatumTransform` `Y-up` ↔ `Stage Datum`, decoupling opsional `LensProfile` dengan mempertahankan `specId` lama, per-axis `lockedAxes` UI, dan configurable min throw clearance. |
| **Batch 5** | **Show Cue Timeline (`F-10`) & Field Export Bundle (`F-11`)** | `packages/core/src/media.ts`, `store.ts`, `PlayDock.tsx`, `TopBar.tsx` | Cue-based & Playlist playback deterministik (`GO`/`Standby`/`Blackout`/`Fallback`) di `media.ts` + Step 6 Play Dock; normalized Tech Rider + `XLSX`/`CSV` + DMX/IP/Power validator + 15-point checklist. |

---

## 5. Proposed ERP UDP Card Reconciliation

1. **Status Bridge Saat Ini:** Pemanggilan `erp-udp__list_boards` via `magpie` MCP masih gagal dengan error `-32603` (`Invalid input: expected record, received string` pada `params.arguments`). Error terjadi pada lapisan bridge `magpie`, bukan berarti server ERP UDP mati. Oleh karena itu, sinkronisasi board dilakukan sebagai usulan perubahan berikut sampai jalur bridge/direct connector dipakai.
2. **Usulan Pembaruan Card Existing (`SPEC FieldLux Parity`):**
   - **Jangan membuat card duplikat** untuk `Placement Tool (circular/mirror)`, `Exclude Layer`, `PDF Tech Rider`, `Media Manager`, atau `Projects Modal` karena kelimanya sudah ada di codebase (`implemented` / `partial`).
   - Perbarui deskripsi card `SPEC FieldLux Parity` untuk mencerminkan status aktual per batch di atas, dan pecah hanya item yang benar-benar belum selesai ke list **Todo** sesuai Batch 1–5 (dimulai dari `Batch 1: Media Persistence & Playback Reliability F-01/F-02/F-03`).

---

## 6. Regression Test Plan

1. **Headless Core (`bun test packages/core/test`):**
   - Tambah test untuk `F-01`/`F-03` helper murni (mis. `extractMediaLibraryAssetReferences(project)` dan deteksi `missing-asset` di `@veldlux/core`).
   - Tambah test `F-08` untuk memastikan `measureHead()` dan `evaluatePointPhotometrics()` menghasilkan `lux` (termasuk atenuasi `fogDensity`) dan `contrastRatio` yang konsisten.
   - Tambah test `F-05` untuk `SET_WORKSPACE_MODE` dan verifikasi mutasi tetap atomic/undoable.
   - Pertahankan 24 existing tests (`core.test.ts`, `media-assets.test.ts`, `placement.test.ts`).
2. **Browser E2E Verification (`http://127.0.0.1:5175/`):**
   - **F-01/F-02:** Upload `Sample Project Test/LOOPING KANAN.mp4` dari Media Manager dan Play Dock → assign ke `Screen Group` → verifikasi `VideoTexture` aktif (`readyState >= 2`, `0` console error) → Save Project → Reload halaman → Buka proyek kembali → verifikasi video langsung ter-render dan tidak ada kebocoran `blob:` URL berulang.
   - **F-03:** Coba hapus aset yang masih ter-assign pada proyek aktif/tersimpan → verifikasi peringatan/blokir proteksi referensi berjalan.
   - **F-05:** Tekan `Ctrl+2` (Simulate Workspace) → verifikasi `ProjectionGizmo` tersembunyi dan input edit di Inspector terkunci, sementara kamera `Walk`/`Orbit` tetap berfungsi.
3. **Multi-Asset Fixture (`Sample Project Test/`):**
   - Verifikasi ulang `MagicSplash` dan `Sample 2` tidak mengalami regresi `qc_audit` (`0%` floor gap, `0` console errors).
