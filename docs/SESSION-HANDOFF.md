# VeldLux Project Session Handoff & Verified Status (`v2.0`)

- **Origin Conversation**: [Magic Splash → VeldLux Session](conversation://e9984db8-4133-4864-91e0-b6ce88b2172b)
- **Implementation & Verification Session**: [VeldLux 2.0 Full Build](conversation://bc7ac4df-f3cd-4daf-b9d3-d0aee7f12641)
- **Project Root**: `/Users/macbook/code/VeldLux`
- **ERP UDP Board**: `VeldLux` (`cmwyt2gg500ifki01m7eu86rr`)

## Completed 1:1 Physical Fidelity Deep Modules (`v2.0`)

1. **Real 3D Mesh Loader (`FBX`/`GLB`/`OBJ`) + `three-mesh-bvh` Raycasting (`loaders.ts`, `geometry.ts`)**:
   - Auto-normalizes `100×` cm-as-m FBX scale (`scaleFactor = 0.01`), auto-excludes outlier exterior ground slabs (`Group1`), classifies `Group3` steel trusses and `KOL1..KOL5` columns, synthesizes a tightly clipped `InteriorFloor (Auto-Clipped)` receiver mesh for open-bottomed architectural walls, and runs sub-millisecond triangle `MeshBVH` raycasts headlessly and in WebGL.
2. **2D CAD Floor-Plan Calibration & Mitered 3D Extrusion (`modeling2d.ts`, `FloorPlanStudioModal`)**:
   - Supports raster underlays (`PNG`/`JPG`/`WebP`) and ASCII `DXF` (`LINE`/`LWPOLYLINE`), 2-point real-world scale ruler calibration, interactive wall/room/pillar tracing, Earcut floor triangulation, and automatic JSON `STATE_SYNC` mesh re-hydration.
3. **True Off-Axis Asymmetric Lens Shift, Homography & GPU Projective Receiver Shader (`optics.ts`, `blending.ts`, `projectionShader.ts`, `Viewport3D.tsx`)**:
   - Asymmetric frustum shifts (`Pitch = 0°, V-Shift = -50%` shifts image down with `0°` keystone), 4-corner inverse homography warp, feathered polygon masks (pillars/doors), S-curve wall+floor seam solver, and a 64-projector GLSL receiver shader with an `8×8` (`2048×2048`) depth shadow atlas, back-projection rejection, and `3.65 m` horizontal roof-lid clipping.
4. **Flux-Conserving Radiometric Heatmap, Contrast Ratio & 13-Point Lens View (`photometrics.ts`)**:
   - Evaluates exact surface illuminance (`lx`), luminance (`nit`), pixel pitch (`mm/px`), ambient Contrast Ratio (`CR`), and 13-point optical lens views (`4×3` + center) in both headless MCP audits and live GPU false-color overlays.
5. **Atomic `ProjectStore`, Echo-Free Duplex LiveSync & 22 MCP Tools (`store.ts`, `sync.ts`, `packages/mcp-server`)**:
   - Single-step `Undo`/`Redo` across compound actions (`ENABLE_CALIBRATION_1TO1`, `EXTRUDE_FLOOR_PLAN`), echo-free WebSocket LiveSync (`clientId` + monotonic `revision`), lossless FieldLux `v1.1` `.flx.json` import/export, printable HTML/Markdown Tech Rider generation, and 22 registered MCP tools (`server.ts`).
6. **Browser Persistence (`veldlux-media` & `veldlux-projects` IndexedDB)**:
   - Uploaded video/image blobs persist in IndexedDB (`veldlux-media`) via stable `media-library://<assetId>` references (with `navigator.storage.persist()` best-effort, origin quota limits, and cross-project/draft/undo-history delete protection).

## Batch 1 & Parity Status Separation (`main`)

| Scope | Implementation | Unit Tests | Browser Verification | Merge Status |
|---|---|---|---|---|
| **Batch 1 (`F-01`, `F-02`, `F-03` + Final Acceptance Closure)** | Implemented (`mediaLibrary.ts` recoverable soft delete `deletedAt` + `restoreMediaAsset`, `mediaDeleteGuard.ts` fail-safe + post-delete revision rollback, `videoTexture.ts` `subscribeMediaTextureChanges` + `Viewport3D` `texTick` sync on Retry, `MediaManagerPanel.tsx` `hasLoadedAssets` guard for missing-asset warning, `OutputMappingPreview.tsx` `VideoSliceCanvas`) | Passed (`39 pass, 0 fail` across `packages/core/test` + `apps/web/test`) | Verified on `http://127.0.0.1:5175` (`OutputMappingPreview` image & MP4, `MediaManagerPanel` states/delete guard, direct Step 3 group upload, Media Manager 2-step Assign) | **Merged to `main`** (fast-forward `56bad90` from `fix/batch1-media-persistence`) |
| **Placement Tool (`solveFloorGrid`, `solveWallSpan`, `solveCircularArray`, `solveMirrorArray`)** | Implemented | Passed (`placement.test.ts`) | Needs edge-case/empty-project check | On `main` |
| **Exclude Layer (`LayersPanel` + `SET_LAYER_ROLE`)** | Implemented | Covered in `core.test.ts` | Verified in Studio UI | On `main` |
| **PDF Tech Rider (`exportTechRiderHtml`/`Md` + `window.print()`)** | Partial (no A3 2D/XLSX/CSV/MVR yet) | Covered in `core.test.ts` | Partial | On `main` |
| **Dual Workspace (`Ctrl+1`/`Ctrl+2`)** | Partial (switches `cameraMode` only; editing lock queued in Batch 3 `F-05`) | Not yet | Partial | On `main` |
| **Batch 2 Backlog (`F-04` & Media Follow-ups)** | Not started | — | — | Queued: Version History (`veldlux-projects` v2), `QuotaExceededError` handling, Trash/Restore UI, permanent deletion & GC, cross-tab reference safety, and real `.webm` E2E |

---

## Update manual delivery — 5 Des 2026 (owner decisions A01–A08)

- **A01**: Troupe automation SUSPENDED. Execution mode = MANUAL. Writer lock re-acquired for manual session (`writer.lock` in `~/.veldlux-automation/`); stale dead-pid lock recovered via script rules only.
- **Keputusan**: tercatat di `docs/automation/OWNER-DECISIONS-2026-12-05.md` (dibuat oleh sesi rekonsiliasi sebelumnya) + komentar board pada kartu terkait.
- **F-05 (A02)**: redesign selesai & di-merge ([b397917](https://github.com/Muh-Adib/VeldLux/commit/b397917)) — gate core fail-closed + toggle UI independen dari kamera + E2E 3 test. Status board: Review & QA (menunggu review independen sebelum Done).
- **A03**: hard delete TETAP nonaktif — approval ≠ implementasi; dry-run/konfirmasi bertahap/retensi 30 hari masih harus dibangun + diuji (data sintetis).
- **A04**: equipment P0 disetujui; kontrak data (fixture/LED/fog/DMX/power) harus diriset & disepakati sebelum implementasi.
- Gate terakhir: typecheck 0, 85 unit tests, build 0, 11 Playwright E2E di SHA b397917.
- Berikutnya: kontrak data equipment P0 (A04) → F-09 Stage Datum → F-10/F-11 → A05 account/settings → A03 safety gates (setelah dependensi).

## Update integrasi staging & A04 slice 9 — 6 Des 2026

- **Staging Coolify tanpa sandi**: `https://staging-veldlux.udp.co.id` (`Dockerfile` multi-stage `oven/bun:1` -> `nginx:alpine`, `nginx.conf` dengan `/healthz` dan SPA fallback, `is_http_basic_auth_enabled: false`). Tunnel `cloudflared` VeldLux dimatikan; tunnel Troupe (`localhost:60540`) dan branch `automation/veldlux-mvp` dibiarkan tetap aktif tanpa konflik.
- **Branch integrasi (`feat/staging-and-mvp-integration`)**:
  - Menggabungkan `origin/automation/veldlux-mvp`, `main` (`9a5bc65`), dan cherry-pick `docs/specs/EQUIPMENT-P0-DATA-CONTRACT.md` (`432b757`).
  - Menyelesaikan A04 slice 9 UI handoff wiring (`apps/web/src/lib/handoffExport.ts`, `EquipmentInventoryPanel.tsx`, `TopBar.tsx`, `App.tsx`, `docs/specs/HANDOFF-UI-AND-MERGE-SPEC.md`): tombol ekspor **BOM CSV**, **BOM XLSX**, **A4 TXT**, **A3 SVG**, dan **Handoff ZIP** yang mendelegasikan kontrak data 100% ke `@veldlux/core`.
- **Gate sebelum merge ke `main`**: `bun run typecheck && bun run test && bun run build` lulus (exit 0, 170 pass / 0 fail, 1235 assertions di 24 file test).
- **Item tetap nonaktif / tertunda**: `TRASH_AUTO_DELETE_ENABLED` tetap `false` (A03 belum ada eksekutor hard-delete); `F-09`, `F-10`, `A05` belum diimplementasikan.

## Update Senior Dev Execution (`feat/senior-dev-execution-2026-12-06`) — 6 Des 2026

- **Branch kerja**: `feat/senior-dev-execution-2026-12-06` (SHA kode terverifikasi `af91afe`, belum di-merge ke `main` `c4e7727` & belum di-deploy ulang ke Coolify menunggu persetujuan owner).
- **Tahap 0–2**: Verifikasi staging hidup (`https://staging-veldlux.udp.co.id/` pada `c4e7727`, bukti di `docs/automation/evidence/staging-verification-2026-12-06.md`), penambahan `/version.json` + UI `build-revision-badge`, pembatasan auto-connect LiveSync ke `localhost`/`?mcp=1`, dan verifikasi 11 E2E Batch 2 + F-05 di port terisolasi `5176`.
- **Tahap 3**: Matriks simulasi 5 kategori venue non-Magic-Splash (`box-interior.obj`, `column-room.obj`, `blackbox-stage.obj`, `l-wrap-gallery.obj`, `complex-stepped-rotunda.obj`) + aset terbuka `Fox.glb` (`CC0-1.0`/`CC-BY-4.0`) terdokumentasi di `docs/research/NON-MAGIC-SPLASH-ASSET-REGISTRY.md`.
- **Tahap 4–6**: Kontrak Equipment P0 (`packages/core/src/equipmentP0.ts`: provenance, DMX patch validator, LED wall hierarchy, fog/haze planning notes, power installed/operating/unknown + headroom, network summary), simulasi analitik lighting panggung (`simulateStageLightingScenario`), `StageDatum` (`F-09`), A3 Elevation/Section/Datum/Legend + A4 Rider P0 + 1-click `.zip`/`.flx.json` offline reopen (`F-10`/`F-11`).
- **Gate & Review (`af91afe`)**: `bun run typecheck && bun run test && bun run build` exit 0 (**191 pass, 0 fail**, 1666 assertions di 28 file), **13 Playwright E2E pass (0 fail)** di `5176`, dan *independent review* mengonfirmasi **0 P0 / 0 P1 tersisa**.
- **Batas tetap berlaku**: `A01` Troupe automation tetap **SUSPENDED**; `A03` hard-delete tetap **NONAKTIF**.

---

## Update Konsolidasi Lokal & Penyelesaian P0 (`feat/veldlux-p0-consolidation`) — 6 Des 2026

- **Branch & Draft PR**: `feat/veldlux-p0-consolidation` (SHA kode terverifikasi `23bcb8d`), Draft PR #2 (`https://github.com/Muh-Adib/VeldLux/pull/2`), tanpa mengubah `main` (`c4e7727`) dan tanpa deploy ulang.
- **Work Recovery & Consolidation (`c49b205`, `1e19314`)**: Seluruh 5 worktree lokal dan 10 ref diinventarisasi di `docs/automation/LOCAL-WORK-RECOVERY-LEDGER-2026-12-06.md`; 3 laporan review disalin ke `docs/automation/evidence/review/`; commit `ace2c6c` dan perbaikan penyimpanan F1–F6 dari `stash@{0}` diintegrasikan utuh tanpa menghapus stash maupun worktree.
- **Security & Internal Asset Isolation (`bd87cf1`)**: Audit keamanan di `docs/security/STAGING-ASSET-ACCESS-AUDIT-2026-12-06.md` mencatat temuan publikasi `WAHANA_1.fbx` HTTP 200 di staging; ditambahkan `classifyAssetDistribution()` di `handoffZip.ts` dan `ARG INCLUDE_INTERNAL_SAMPLES=false` di `Dockerfile`.
- **Workstream D — A05 Offline-First Account, Profiles & Settings (`a914361`)**: `localSettings.ts`, `AccountSettingsModal.tsx` (5 tab: Account, Workspace, Viewport & Defaults, Shortcuts, Storage & Export), profil lokal berganti-ganti, tema `dark`/`high-contrast`, bahasa `id`/`en`, `gridSnapM`, `renderQuality`, `autosaveIntervalSec`, serta `printScale` default A3.
- **Workstream B — Equipment P0, Stage Datum (`F-09`) & LED Wall Interaktif (`eec77a8`)**: `SET_STAGE_DATUM`, `UPSERT_LED_WALLS`, `DELETE_LED_WALL` dengan fail-closed `simulate` lock, gizmo 3D crosshair Stage Datum di `Viewport3D.tsx`, editor LED wall & DMX/lighting di `InspectorPanel.tsx`, serta E2E `equipment-workflows.spec.ts`.
- **Workstream E (`F-10` Multi-Cue) & F (`F-11` Vector A4/A3 PDF + Offline Clean-Profile Reopen) (`0462eca`)**: `ShowCue` stack (`UPSERT_CUE`, `DELETE_CUE`, `TRIGGER_CUE` tetap aktif di mode `simulate`), generator PDF 1.4 tanpa dependensi eksternal (`packages/core/src/pdfWriter.ts`: `riderToPdf` A4 portrait & `planToPdf` A3 landscape vektor Floor/Elevation/Section), terbundel dalam ZIP handoff 8 berkas (`RIDER-A4.pdf`, `PLAN-A3.pdf`), tombol ekspor `A4 PDF`/`A3 PDF` di `TopBar`, serta E2E reopen ZIP pada profil browser bersih offline.
- **Workstream C — UI/UX & Viewport Responsiveness (`55f7634`)**: `Escape` dismiss di `ProjectsModal`, layout export TopBar anti-wrap (`whitespace-nowrap`), dan E2E `ui-ux-responsive.spec.ts` pada `1280×800` & `1440×900` dengan baseline performa (`loadMs=5391/4926`, `switchMs=1167/905`).
- **Remediasi Review Independen (`23bcb8d`)**: Menutup **5/5 temuan P1** (0 P0) dari subagent `6f26c80c` — perbaikan wrapper vertikal Step 6 Cue Stack di `PlayDock`, `validateProjectSnapshot` + `rehydrateProjectAssets` + re-ekstrusi `floorPlan` pada reopen `.flx.json`/ZIP, penguncian tombol/input Inspector penuh di mode `Simulate`, escaping HTML anti-XSS di `exportTechRiderHtml`, sanitasi `NaN`/`Infinity` & `xref` byte offset di PDF/Rider, plus `.gitignore` `Sample Project Test/` dan containment path dev middleware.
- **Release Gates pada `23bcb8d`**: `bun install --frozen-lockfile` (exit 0), `bun run typecheck` (0 error), `bun run test` (**223 pass, 0 fail**, 1827 assertions di 32 file), `bun run build` (exit 0, `dist/assets/index-zpMZZrzK.js`), dan Playwright E2E di port `5176` (**18 pass, 0 fail**).

## Update Product Experience, Bright 3D Import & Independent Projection Refinement (`feat/veldlux-p0-consolidation`) — 6 Des 2026

- **ADR-002 (`docs/adr/ADR-002-independent-projectors-and-optional-grouping.md`)**: Arsitektur *independent-first* — proyek baru di UI dimulai dengan `0` grup wajib; setiap `ProjectorHead` memiliki state independen penuh (`mediaMode`, `customMediaUrl`, `mediaName`, `mediaKind`, `fitMode`, `targetSurface`, `independentBackup`), dievaluasi bersama grup opsional dalam tabel slot GPU terpadu (`MAX_GPU_TEXTURE_SLOTS = 12`, `resolveProjectorMediaSlots()`).
- **Bright 3D Viewport & Import UX (`loaders.ts`, `projectionShader.ts`, `Viewport3D.tsx`)**:
  - Ekstraksi metadata material, koordinat UV, tekstur (`SRGBColorSpace`), serta fallback aman `#cbd5e1` untuk material gelap/tanpa tekstur.
  - Tiga mode pencahayaan viewport (`Studio`, `Original`, `Sim`) dengan slider brightness tampilan (`0.4..1.8`) terpisah bersih dari `ambientLux`/photometrics/export laporan, ditambah ACES Filmic tone mapping, *drag-and-drop* 3D overlay (`.fbx/.glb/.gltf/.obj/.dxf`), peringatan konversi `.dwg` eksplisit, konfirmasi skala `m/cm/mm`, dan auto-fit kamera + tombol `Fit`.
- **Independent Projector & Optional Grouping (`AddProjectorPopover.tsx`, `LayersPanel.tsx`, `InspectorPanel.tsx`, `PlayDock.tsx`, `TopBar.tsx`, `App.tsx`)**:
  - Modal `+ Projector` dengan katalog + pencarian + Quick Add terbaru + spesifikasi `Custom / Unknown` + orientasi dinding/nadir + kuantitas tanpa wajib grup.
  - Grup opsional oleh pengguna (`Group Selected`, `blendEnabled: false` default, reorder/add/remove anggota, `Ungroup`, `Delete Group` mengembalikan `independentBackup`, serta Undo/Redo atomik).
  - Reorganisasi PlayDock 6 langkah (`1 Venue`, `2 Projectors`, `3 Mapping`, `4 Refine`, `5 Groups (Opt)`, `6 Show & Walk`), pengelompokan ekspor TopBar dalam menu `Export ▾`, panel kiri/kanan/bawah yang dapat diubah ukurannya dan diciutkan (*collapsible* + persisten di `localSettings.ts`), serta perbaikan P2 (`workspaceDefault`, `gridSnapM` penuh di gizmo & input numerik, penghapusan dispatch no-op `humanReferenceVisible`).
- **Bukti Pengujian & Audit (`84fb11e`)**: `docs/automation/evidence/studio-refinement-acceptance-2026-12-06.md` & `docs/automation/evidence/screenshots-2026-12-06/` (**234 unit tests pass / 0 fail**, **22 Playwright E2E pass / 0 fail** di port `5176`, 0 P0 / 0 P1 tersisa setelah perbaikan `84fb11e`).

## Update Issue #4 GPU Media Capacity & Remediasi Review Independen (`feat/veldlux-p0-consolidation`) — 8 Des 2026

- **Verified Code SHA**: `38d83ec` (`38d83ec8f4b03c1ba54d72a2d0906c7052e6d021`) pada `feat/veldlux-p0-consolidation` (Draft PR `#2` tetap Draft; Issue `#4` tetap OPEN menunggu merge ke `main`).
- **Perbaikan Issue #4 (`projectionShader.ts`, `Viewport3D.tsx`, `media-capacity-slots.test.ts`, `media-capacity-pixels.spec.ts`)**:
  - `resolveProjectorMediaSlots()` mengekspor `UNMAPPED_MEDIA_SLOT = -1` dan `MAX_GPU_TEXTURE_SLOTS = 12`; grup kosong/muted/non-solo & kepala `power: false` tidak mencuri slot GPU; alias diam-diam `idx % 12` / `gSlot ?? 0` dihapus total; head campuran grup+independen serta URL bersama (`fitMode`/`patternOverlay` per-head) vs `calibration-1to1` dipetakan deterministik.
  - Fragment shader tetap di batas 16 `sampler2D`, menampilkan pola garis bahaya kuning-hitam (`slotIdx < 0 || >= 12`), mengamankan zero-normal guard sebelum `normalize(vWorldNormal)`, serta memperbaiki flip `gl_FrontFacing` pada lantai horizontal (`uIsFloor`).
  - `Viewport3D.tsx` mempertahankan indeks slot persis (tanpa `.filter()`) dan menampilkan banner `gpu-capacity-warning` (`13/12`, daftar kepala unmapped).
- **Remediasi Temuan Review `b6569188` (3 P1, 4 P2, 4 Notes)**:
  - **P1**: stabilitas referensial buffer (`VenueMeshRuntime.cachedBuffers` di `geometry.ts`, `EMPTY_LAYER_BUFFERS`, penghapusan `project.revision` dari memo geometri, kunci `layerMatKey` di `Viewport3D.tsx`), memo `proceduralSlotSignature` + `.dispose()` + penjaga siklus hidup StrictMode `gpuEpoch`, serta preservasi `groupId` di `ADD_PROJECTOR` (`store.ts`) & toast campuran `PlacementToolModal` (`App.tsx`).
  - **P2 & Notes**: penolakan upload `meta.kind === 'model'` sebelum `onNotify` + pemindahan `uploadError` di `PlayDock.tsx`, kunci import 3D/DXF & `onAdjustScale` saat `Simulate` (`App.tsx`/`PlayDock.tsx`), filter `isIndependentProjector` di `MediaManagerPanel.tsx`, normalisasi `blendGroupId: null -> ''` di `importFlxJson`, plus tes `measureHead` nadir, Undo/Redo penghapusan grup, dan winding normal lantai `blank-studio`.
- **Gate & Review Independen (`38d83ec`)**: `bun install --frozen-lockfile && bun run typecheck && bun run test && bun run build` + `VLX_E2E_PORT=5176 bunx playwright test` lulus **100%** (**243 pass / 0 fail** unit test di 35 file, **23 passed** E2E termasuk readback PNG kanvas WebGL dan `webglFps=52.5`), serta subagen `5ce24b27` memberikan verdict **`APPROVE`** (**0 P0 / 0 P1 / 0 P2**). Bukti lengkap di `docs/automation/evidence/issue4-media-capacity-2026-12-08.md`.
