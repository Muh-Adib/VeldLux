# F-05 Design/Simulate redesign (A02) — evidence 2026-12-05

## Keputusan yang dipatuhi
A02 (owner, 2026-12-05): F-05 boleh dilanjutkan dengan arsitektur yang didesain ulang;
implementasi workspaceMode yang ditolak TIDAK dipulihkan mentah-mentah.

## Desain ulang (bukan restore)
- Mode tersimpan di project state (`workspaceMode`) — state ini memang sudah ada di
  branch dari slice sebelumnya dan dipertahankan; yang BARU di slice ini:
  1. Gate core fail-closed (SIMULATE_BLOCKED_COMMANDS): 20 command mutasi scene
     jadi no-op di Simulate; kamera, playback, ambient/brightness, dan penggantian
     mode tetap jalan (terverifikasi test).
  2. Toggle TopBar Design|Simulate (aria-pressed, data-testid) yang INDEPENDEN
     dari tombol kamera — memisahkan workspace dari camera sesuai kriteria card.
  3. Shortcut: Ctrl+1/2 kini HANYA kamera (perilaku lama dipertahankan);
     Shift+1 / Shift+2 = workspace mode; Escape keluar Simulate.
  4. Gizmo hidden di Simulate (seleksi tetap untuk inspeksi); input posisi/rotasi
     Inspector disabled; banner "Simulate mode — design edits are locked" tampil
     di KEDUA cabang Inspector (venue & projector).
- Tidak menghapus fitur apa pun; semua kamera, lens view, heatmap, QC, trash,
  axis locks, MCP tetap utuh.

## Bukti gate (exact SHA b397917)
- `bun run typecheck` → 0 error
- `bun run test` → 85 pass / 0 fail (740 expect) — termasuk test baru:
  blocked no-ops membekukan revision; kamera/ambient/mode tetap berfungsi di Simulate;
  mutasi Design tidak terpengaruh
- `bun run build` → exit 0
- `bunx playwright test` → 11 passed (45.5s) — termasuk 3 E2E F-05 baru
  (toggle berulang, kamera di Simulate, Escape, Shift+1/2, reload default Design)

## Batas
Belum ada klaim implementasi penuh kriteria "perilaku MCP saat mode terkunci" —
MCP sengaja TIDAK digate (aksi eksplisit); ini didokumentasikan, review independen
menilai apakah sesuai kriteria. F-05 baru layak DONE setelah review independen lulus.
