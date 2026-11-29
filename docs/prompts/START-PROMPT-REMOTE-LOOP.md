# Start Prompt — Otomasi & Loop Pengujian Penuh VeldLux 2.0 (Lokal / MacBook Sebelah)

Gunakan prompt di bawah ini sebagai **Start Prompt** saat menjalankan `/goal` di **VeldLux** (baik di MacBook lokal maupun di MacBook sebelah `~/code/VeldLux`) agar agen membangun skrip otomasi dan melakukan **loop perbaikan-verifikasi sampai seluruh kriteria benar-benar beres**.

---

## Start Prompt Siap Pakai (Salin & Jalankan)

```text
/goal Baca AGENTS.md, CLAUDE.md, skill `veldlux-ops` (.agents/skills/veldlux-ops/SKILL.md), serta `docs/prompts/PROMPT-UJI-MULTI-ASET.md` terlebih dahulu.

Misi utama: selesaikan seluruh tugas di folder `Sample Project Test/` dan kartu `To Do` board ERP UDP `VeldLux` secara tuntas dengan membangun **skrip otomasi yang bisa dijalankan berulang** dan melakukan **loop perbaikan + pengujian otomatis sampai 100% beres** tanpa ada syarat yang terlewat.

### Aset Wajib yang Tersedia di `Sample Project Test/`
1. Video Show Nyata (looping):
   - `Sample Project Test/LOOPING KANAN.mp4` -> untuk `Dinding Kanan`
   - `Sample Project Test/LOOPING KIRI.mp4` -> untuk `Dinding Kiri`
   - `Sample Project Test/Floor.mp4` -> untuk `Lantai Interior`
2. Model 3D & Denah CAD:
   - `Sample Project Test/MagicSplash/`: `Magic_Splash_NoRoof.fbx`, `Magic_Splash_NoRoof.obj`, `denah.dxf`, `Magic Splash Struktur.skp`, `Magic Splash.pdf`
   - `Sample Project Test/Sample 2/`: `wahana_3d_v3_m.obj`, `wahana_3d_v3_mm.obj`, `wahana_clean_v3.dxf`, `denah.dxf`, `wahana_clean_v3.png`
   - (Serta berkas `.fbx`, `.obj`, `.dwg`, `.dxf` tambahan jika ada).

### Langkah Kerja & Loop Otomasi Wajib
1. **Ikuti Alur `/ask-matt` + `/tdd` untuk Celah Teknis**:
   - Lakukan `/triage` & `/diagnosing-bugs` terhadap celah yang menghalangi 4 syarat utama:
     a. **Pemutar Video Nyata (`THREE.VideoTexture`)**: dukung unggah/muat `.mp4`/`.webm` loop pada `Play Dock -> 3 Input Media` & `6 Show`, serta kontrol Play/Pause/Sync untuk `LOOPING KANAN.mp4`, `LOOPING KIRI.mp4`, `Floor.mp4`, maupun objek tambahan.
     b. **Loader Aset Besar & CAD**: perbaiki pemuatan headless `.fbx` bertekstur (`Magic_Splash_NoRoof.fbx`), gabungkan ribuan sub-mesh `.obj` (`Magic_Splash_NoRoof.obj` 5.551 objek) per peran agar WebGL stabil, dan hubungkan konversi/baca `.dwg` <-> `.dxf` (`dwg2dxf` jika tersedia, atau `.dxf` skala meter 1:1).
     c. **Deteksi & Respon Proaktif Objek Tambahan**: identifikasi otomatis `KOLOM`/tiang, `PINTU`, `KOMPONEN_ISI`, `ASEMU`, rotunda, & jembatan *soffit*; sediakan opsi *video mapping* langsung ke tiang/objek tambahan + *feathered polygon mask* + penempatan proyektor optimal di bawah rangka/plafon.
     d. **Batas Grup Shader**: pastikan shader GPU mendukung `ScreenGroup` tambahan di luar 3 bidang utama (atau alokasi dinamis >4 grup bila tiang/objek tambahan dipetakan terpisah).
   - Terapkan `/tdd` untuk setiap perbaikan di `@veldlux/core`, `@veldlux/mcp-server`, dan `@veldlux/web`.

2. **Bangun Skrip Otomasi & Jalankan Loop Sampai Lulus 100%**:
   - Buat skrip otomasi terpadu di repo (mis. `scripts/qa-multi-asset-loop.ts` dan/atau orkestrasi `/run-workflow` multi-fase paralel) yang melakukan siklus otomatis berikut untuk SETIAP aset di `Sample Project Test/`:
     1. Memuat model `.fbx` / `.obj` + membandingkan dimensi 1:1 meter dengan `.dxf` / `.dwg`.
     2. Mendeteksi 3 bidang utama (**Dinding Kanan**, **Dinding Kiri**, **Lantai**) + seluruh **objek tambahan**.
     3. Menata proyektor & irisan UV (`Detect & Slice` + `S-Curve Soft Edge` 15–25% hijau) serta merespons tiang/objek tambahan.
     4. Memasang `LOOPING KANAN.mp4`, `LOOPING KIRI.mp4`, `Floor.mp4` (+ grid kalibrasi 1:1) lalu membuka studio di browser nyata (`http://127.0.0.1:5175` + `veldlux-mcp`) untuk memverifikasi:
        - `floorCoveragePct === 100` dan `0%` area bolong di lantai, dinding, maupun balik tiang.
        - Elemen `<video>` aktif berputar (`paused === false`, `readyState >= 2`) pada permukaan 3D WebGL tanpa error konsol (`0` errors).
        - Semua objek tambahan teridentifikasi dan tertangani.
        - Menyimpan bukti screenshot (`3D`, `Top 1:1`, `Heatmap Lux`, `Walkthrough 1.65m`, `Lens View`).
   - **Aturan Loop**: Jika ada 1 saja aset atau syarat yang masih gagal (bolong > 0%, video tidak jalan, console error > 0, objek tambahan belum direspons, atau test gagal), **perbaiki akar masalahnya, jalankan ulang skrip otomasi, dan ulangi loop sampai SEMUA aset lulus 100%**.

3. **Gerbang Mutu Akhir & Pelaporan**:
   - Jalankan `bun run typecheck && bun run test && bun run build` sampai exit code `0` dengan semua tes lulus.
   - Lakukan `/code-review` singkat terhadap perubahan yang dibuat.
   - Perbarui status & lampirkan bukti screenshot + ringkasan ke kartu board ERP UDP `VeldLux` (`cmwz08nbt00sdki01ar1hc1um`, `cmwz08qhv00sjki01mbledxyl`, `cmwz08sqr00spki0122mfoqry`), pindahkan ke `Done` hanya setelah semua bukti terverifikasi, lalu akhiri dengan `<!-- GOAL_COMPLETE -->`.
```
