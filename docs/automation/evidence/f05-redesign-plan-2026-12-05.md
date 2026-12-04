# F-05 redesign plan (A02) — 2026-12-05

## Prinsip (dari keputusan owner)
- TIDAK memulihkan implementasi workspaceMode yang ditolak owner (b6d2fe8 history).
- Workspace behavior DIPISAHKAN dari camera behavior — bukan Ctrl+1/2 yang mengubah dua-duanya.
- Design = editing penuh; Simulate = melindungi desain dari mutasi tak sengaja.
- Tetap tersedia di Simulate: navigasi/orbit, preset kamera, walkthrough, lens view,
  heatmap, preview transport, Inspector (read-only untuk field desain), seleksi konteks.
- Browser acceptance wajib (interaksi nyata, bukan screenshot).

## Arsitektur baru (bukan workspaceMode di project state)
1. **UI session state, bukan persisted project state**: mode Design/Simulate disimpan di
   React app state (`useState` di App), BUKAN di `VeldLuxProject` dan BUKAN lewat
   `ProjectCommand` — sehingga undo/redo, revision, sync, dan persistensi .flx tidak
   tersentuh. Kamera tetap `cameraMode` di project state ( perilaku lama dipertahankan).
2. **SimulateGuard (UI-layer gate)**: satu komponen wrapper provider yang menyediakan
   `canMutate: boolean` via context. Semua entry-point mutasi desain membaca context:
   - dispatch handler di App: command desain diblok di Simulate (notice inline, bukan alert);
   - InspectorPanel: field desain di-disable (aria-disabled + visual), telemetry tetap hidup;
   - ProjectionGizmo: hidden di Simulate; seleksi tetap boleh (klik = inspect);
   - PlayDock/StudioModals (heatmap, lens view): tetap berfungsi normal;
   - shortcut angka 1-4 (kamera) tetap jalan; Ctrl+Z/Y di-Simulate dinonaktifkan utk mutasi.
3. **Toggle UI**: tombol segmented Design|Simulate di TopBar (aria-pressed, aria-label
   eksplisit), shortcut Shift+1 / Shift+2 (tidak bentrok Ctrl+1/2 kamera), Escape kembali
   ke Design. State mode tampil jelas (badge warna).
4. **Jangan hanya sembunyikan tombol** (kriteria card F-05): disabled + tooltip alasan
   ("Simulate mode — kembali ke Design untuk mengedit").
5. **Perilaku MCP**: tool yang mengubah desain tetap berjalan (MCP = aksi eksplisit,
   bukan input tak sengaja); dicatat di deskripsi tool "applies regardless of UI simulate
   mode" bila relevan — didokumentasikan, bukan digate.

## Yang dipertahankan (Feature Preservation)
- Semua kamera mode & shortcut lama; lens view; heatmap; 13-pt; QC; undo/redo (Design);
  relink; media; trash/restore; axis locks; clearance; MCP 22 tool.

## Acceptance
- Browser: toggle berulang, edit di Design, coba edit di Simulate (ditolak + notice),
  kamera berpindah bebas di Simulate, heatmap/lens hidup, Escape keluar, reload tetap
  Design default, undo tidak mencatat penolakan.
- E2E Playwright: simulasi interaksi nyata.
