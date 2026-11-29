# VeldLux 2.0 — Production Readiness Review

Tanggal: 2026-11-28 · Scope: repo `/Users/macbook/code/VeldLux` (main @ `39fcd56`). Semua klaim merujuk file/line repo.

## 1. Kelengkapan Fitur vs Spesifikasi

`docs/SPECIFICATION.md` (73 baris) menjanjikan: preset produksi (§2.1.1), loader 3D FBX/GLB/OBJ + MeshBVH (§2.1.2), kalibrasi 2D + ekstrusi dinding (§2.1.3), persistensi `.veldlux.json` / `.flx.json` / Tech Rider (§2.1.4), katalog proyektor + frustum off-axis (§2.2), blending/mask/homography (§2.3–2.4), photometrics + heatmap + 13-point lens view (§2.4), Play Dock 6 tahap (§2.5), atomic store + LiveSync + MCP (§2.6).

Bukti implementasi ada di `packages/core/src` (~7.300 baris TS headless):

| Fitur spek | Implementasi | Bukti |
|---|---|---|
| Loader 3D + scale detect + layer classify | `loaders.ts` (537 ln) | test `core.test.ts:34,44,56` |
| Ekstrusi 2D/DXF + Earcut | `modeling2d.ts` (561 ln) | test `core.test.ts:81` |
| Frustum off-axis, nadir, homography, mask | `optics.ts` (563 ln), `blending.ts` (660 ln) | test `core.test.ts:115,159` |
| GPU shader receiver + shadow atlas | `projectionShader.ts` (572 ln) | test uniform packer `core.test.ts:229` |
| Photometrics, heatmap, CR, 13-point | `photometrics.ts` (256 ln) | test `core.test.ts:229,254` |
| Seam solver wall+floor | `blending.ts` | test `core.test.ts:198` |
| Atomic store, undo/redo, `.flx.json` round-trip | `store.ts` (1364 ln), `sync.ts` (120 ln) | test `core.test.ts:264` |
| Media/video transport, pillar response | `media.ts` (265 ln), `assets.ts` (854 ln) | test `media-assets.test.ts` |
| MCP tools | `packages/mcp-server/src/server.ts` + `bridge.ts` | tidak ada test langsung |
| UI Play Dock 6 tahap, viewport, topbar | `apps/web/src/components/*.tsx` (PlayDock 707, Viewport3D 902, StudioModals 960, TopBar 376 ln) | tidak ada test UI |

Verdict parsial: fitur inti spek ada dan banyak yang terverifikasi headless; **UI dan MCP server tidak punya test otomatis**.

## 2. Readiness Gaps

- Git history hanya 2 commit (`39fcd56`, `5225736`) — satu commit monolitik "implement 1:1 MeshBVH … 21 MCP tools"; tidak ada rilis/CHANGELOG/tag versi (semua `package.json` masih `version: 1.0.0`).
- Grep `TODO|FIXME|stub|not implemented|belum` di `packages/` & `apps/`: hanya komentar netral (`geometry.ts:359`, placeholder attr input `LayersPanel.tsx:80`) — **tidak ada stub yang diketahui**.
- `docs/SESSION-HANDOFF.md` menyatakan modul selesai, tetapi dua ADR (`docs/adr/0001..0003`) masih berstatus "Accepted" tanpa catatan verifikasi produksi.
- LiveSync hard-coded `ws://127.0.0.1:4310/ws` (`apps/web/src/lib/liveSync.ts:19`) — tidak ada konfigurasi host/remote.

## 3. Realitas Cakupan Test

`bun test packages/core/test` (dijalankan 2026-11-28): **22 pass, 0 fail, 4.033 expect()** dalam 13,33s. Terverifikasi.

Yang tercakup: skala cm→m, klasifikasi layer, parse FBX/OBJ asli, ekstrusi DXF, frustum off-axis, QC audit preset Magic Splash, soffit clearance, blending/homography/mask, seam solver, photometrics, kalibrasi grid, undo/redo + LiveSync duplex + `.flx.json` round-trip, video transport/sync, pillar response (`media-assets.test.ts:39–220`).

**Tidak tercakup**: seluruh `apps/web` (React UI, Viewport3D shader hook, TopBar save/revert), `packages/mcp-server` (21 tools, `bridge.ts` WebSocket), deployment/rendering WebGL nyata. Tidak ada integration/E2E test.

## 4. Deployment / Ops

- **CI**: tidak ada `.github/workflows` — kualitas hanya dijaga oleh gerbang manual `bun run typecheck && bun run test && bun run build` (root `package.json`).
- **Docker**: tidak ada Dockerfile di repo.
- **Rilis**: tidak ada proses tagging/versioning; semua paket `1.0.0`, repo `private: true`.
- **Auth**: tidak ada autentikasi di UI atau MCP server (grep `password|token|auth` di `mcp-server/src/server.ts` = 0 hasil).
- **Persistensi**: hanya `localStorage` draft auto-save + snapshot Save/Revert (`apps/web/src/App.tsx:157,293–297`, `TopBar.tsx:164–174`); ekspor `.veldlux.json`/`.flx.json` ada, tetapi **tidak ada backend/database/server** — project tidak bisa diakses lintas mesin kecuali via file manual + LiveSync lokal.
- **Multi-user**: hanya sinkronisasi multi-klien lokal via WebSocket satu mesin (`sync.ts`, ADR-0003); tidak ada server terpusah, tidak ada user/kontrol akses.

## Verdict

**READY-WITH-GAPS** — inti engine (core + fisika 1:1) solid, teruji (22/22 pass), dan selaras spek. Tetapi belum siap produksi tim/klien.

Gap utama (urutan prioritas):
1. Tidak ada CI/CD, Docker, proses rilis/tag versi.
2. Nol test untuk UI web (4.200+ baris TSX) dan mcp-server (21 tools).
3. Persistensi hanya localStorage; tidak ada backend/server project store.
4. Tidak ada auth & multi-user sungguhan; LiveSync hard-coded localhost.
5. History git 2 commit, tanpa CHANGELOG/tag — auditabilitas rilis lemah.
