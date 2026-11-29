# Prompt Tugas — Pengujian Pemetaan Video Multi-Aset VeldLux 2.0 (FBX, OBJ, dan DWG/DXF)

Dokumen ini berisi **perintah pengujian siap pakai** untuk menguji VeldLux 2.0 terhadap kumpulan aset 3D (`.fbx`, `.obj`) dan CAD 2D (`.dxf` / `.dwg`) di folder `Sample Project Test/`, dengan menerapkan disiplin rekayasa `/ask-matt` dan orkestrasi `/run-workflow`.

---

## 0. Inventaris Aset & Temuan Pra-Uji Saat Ini (`Sample Project Test/`)

| Sub-Folder | Berkas Tersedia | Temuan Teknis Hasil Pemeriksaan Awal |
|---|---|---|
| `Sample Project Test/MagicSplash` | `Magic_Splash_NoRoof.fbx` (18,1 MB)<br>`Magic_Splash_NoRoof.obj` (92,4 MB)<br>`denah.dxf` (18,6 MB · 44.041 segmen)<br>`Magic Splash Struktur.skp`<br>`Magic Splash.pdf` | - `Magic_Splash_NoRoof.fbx` gagal dimuat mode *headless* Bun (`ReferenceError: document is not defined` saat `FBXLoader.parseTextures`).<br>- `Magic_Splash_NoRoof.obj` terpecah menjadi **5.551 objek/lapisan `empty_*`** — berisiko membuat peramban melambat tanpa penggabungan *mesh* per peran.<br>- **Belum ada berkas `.dwg`** (saat ini berupa `denah.dxf`). |
| `Sample Project Test/Sample 2` | `wahana_3d_v3_m.obj` (518 KB · satuan meter)<br>`wahana_3d_v3_mm.obj` (640 KB · skala mm → otomatis `0.001×`)<br>`wahana_clean_v3.dxf` (467 KB · 1.345 dinding)<br>`denah.dxf`, `wahana_clean_v3.png`, `RAB_59_Proyektor_Denah_V3.csv`, laporan HTML | - Terdeteksi lapisan semantik kaya:<br>  • `TEMBOK_SAMPING` (dinding utama)<br>  • **`KOLOM`** (tiang struktural — otomatis jadi `occluder`)<br>  • **`PINTU`** (bukaan pintu)<br>  • **`KOMPONEN_ISI` & `ASEMU`** (objek tambahan interior)<br>  • `InteriorFloor (Auto-Clipped)` (144 zona lantai). |
| Kesiapan Mesin VeldLux Saat Ini | Fitur inti 3-grup (`Lantai`, `Dinding Kanan`, `Dinding Kiri`) + gambar statis | 1. Pemutaran **video nyata (`.mp4`/`.webm`)** di WebGL (`VideoTexture` + Play/Pause) belum aktif (saat ini hanya unggah gambar `image/*`).<br>2. Impor berkas **`.dwg` biner** belum terhubung ke `dwg2dxf` (`/opt/homebrew/bin/dwg2dxf` sudah terpasang di mesin).<br>3. Batas shader GPU saat ini maksimal **4 `ScreenGroup`** — perlu dukungan penataan grup objek tambahan (mis. tiang/kolom/rotunda) atau auto-masking proaktif. |

---

## 1. Perintah Pengujian Siap Pakai (Salin & Jalankan)

> Salin seluruh blok prompt di bawah ini saat menjalankan pengujian atau orkestrasi agen di repositori `VeldLux`:

```text
Jalankan alur rekayasa /ask-matt dan orkestrasi /run-workflow untuk menguji pemetaan proyeksi video 1:1 pada seluruh aset di folder `Sample Project Test/` (serta aset `.fbx`, `.obj`, `.dwg`/`.dxf` tambahan di dalamnya).

Terapkan disiplin /ask-matt secara berurutan:
1. /triage & /diagnosing-bugs: Periksa lebih dulu setiap aset secara langsung (tanpa menebak koordinat/skala) sebelum memetakan proyektor. Jika ditemukan celah teknis agar 3 syarat utama lulus (mis. error loader headless FBX, OBJ ribuan lapisan, konversi .dwg -> .dxf via `dwg2dxf`, atau pemutaran video `.mp4`/`.webm` via `VideoTexture`), ubah temuan menjadi tiket kecil vertical-slice (/to-tickets) lalu perbaiki dengan /tdd (tes gagal -> implementasi minimal -> refactor bersih).
2. /run-workflow — Jalankan pengujian multi-aset dalam 4 fase berstruktur (`phase`, `parallel`, `pipeline`):

   FASE 1 — Discover & Inspeksi Aset (`phase("Discover")` + `parallel`):
   Untuk setiap sub-folder di `Sample Project Test/` (contoh: `MagicSplash`, `Sample 2`, dan folder baru lainnya):
   - Muat model 3D (`.fbx` dan `.obj`) serta denah CAD (`.dwg` — konversi dahulu ke `.dxf` dengan `dwg2dxf` bila perlu — atau `.dxf`) dengan skala fisik 1:1 dalam satuan meter (normalkan `mm`/`cm` -> `m` dan kecualikan pelat luar berlebih seperti `Group1`).
   - Cocokkan batas ukuran (`bounding box` X/Y/Z) antara model 3D (`.fbx`/`.obj`) dan denah CAD (`.dwg`/`.dxf`); laporkan deviasi bila ada.
   - Wajib identifikasi seluruh elemen bangunan:
     a. 3 bidang utama interior: **Dinding Kanan**, **Dinding Kiri**, dan **Lantai Interior** (beserta tinggi tembok/plafon & rangka baja `truss`/`soffit`).
     b. **Semua objek tambahan di luar prompt dasar**: tiang/kolom (`KOLOM`, `KOL*`, `Pillar`), bukaan pintu (`PINTU`), objek/prop interior (`KOMPONEN_ISI`, `ASEMU`, jembatan rendah/rotunda, tangga, ceruk).

   FASE 2 — Susun & Pasang Pemetaan 3 Permukaan + Respons Objek Tambahan (`phase("Map & Respond")` + `parallel`):
   Pada setiap aset ruangan, lakukan langkah pemetaan rapi berikut:
   - Langkah 1 (Posisi Proyektor & Kesesuaian Fisik): Pilih spesifikasi proyektor & lensa pabrikan nyata (mis. Epson EB-L630SU `0.80–1.07:1` untuk lemparan pendek / dinding lintas-lorong, atau Epson EB-L630U / Panasonic yang sesuai jarak lempar) dan gantung tepat di bawah struktur rangka/plafon (`truss`/`soffit` clearance `0.18–0.30 m`) dengan sudut bebas trapesium (`Pitch 0° + V-Shift -50%` untuk dinding, `Nadir -90°` bebas *gimbal lock* untuk lantai). Pastikan penempatan mempertimbangkan penghalang tiang dan jembatan plafon agar tidak terhalang.
   - Langkah 2 (Merata & Tersambung Tanpa Bolong): Atur jumlah proyektor + irisan UV (`Detect & Slice` + `S-Curve Soft Edge` 15–25% hijau) sehingga seluruh **Dinding Kanan**, **Dinding Kiri**, dan **Lantai Interior** tertutup merata tanpa celah gelap (**0% area bolong** pada jaring lantai maupun sudut sambungan dinding-lantai) dan rasio kontras ANSI terjaga.
   - Langkah 3 (Media Video & Gambar Nyata): Pasangkan media gambar uji (`.png`/`.jpg` grid kalibrasi 1:1 persegi) DAN **berkas video (`.mp4`/`.webm`)** ke 3 bagian utama + pastikan pemutaran video nyata (*Play / Pause / Loop*) aktif merender ke permukaan 3D dalam WebGL.
   - Langkah 4 (Nilai Tambah Proaktif di Luar Prompt Dasar):
     • Bila ditemukan **tiang/kolom**, putuskan dan eksekusi strategi optimal: jadikan tiang tersebut objek **video mapping** tersendiri (proyektor khusus / *wrap* kolom dengan penempatan pemasangan yang aman terhadap jalur pengunjung) ATAU lindungi sisi bayangannya dengan proyeksi silang + *feathered polygon mask* agar tetap tidak ada lantai bolong di balik tiang.
     • Bila ditemukan **pintu, rotunda, jembatan, atau `KOMPONEN_ISI` / `ASEMU`**, petakan konten atau terapkan masker potongan presisi sehingga hasil visual di peramban tampak utuh, estetis, dan siap pasang di lapangan.

   FASE 3 — Verifikasi Langsung di Browser (`phase("Verify Visual & E2E")` + `pipeline`):
   Untuk setiap aset:
   - Jalankan aplikasi web Studio 2.0 + server MCP LiveSync di browser Chrome nyata (`agent-browser`), aktifkan kontrol pemutaran video, dan verifikasi **0 error & 0 warning di Console**.
   - Ambil bukti visual *screenshot* pada sudut: (1) Perspektif 3D dengan video menyala, (2) *Top 1:1* membuktikan lantai 100% tertutup tanpa bolong & sejajar denah `.dwg`/`.dxf`, (3) *Heatmap Lux* membuktikan iluminansi merata, (4) *Walkthrough 1.65 m* (sudut pandang pengunjung melihat dinding kiri, kanan, lantai, dan objek tambahan), serta (5) *13-Point Lens View* & hasil `qc_audit`.

   FASE 4 — Review & Penutupan (`phase("Closeout")`):
   - Jalankan `bun run typecheck && bun run test && bun run build`, lakukan `/code-review` terhadap perubahan kode yang dibuat, perbarui status & lampirkan bukti tangkapan layar ke card board ERP UDP `VeldLux`, lalu jalankan `/retro` untuk mencatat perbaikan skrip/skill jika ditemukan kendala baru.

Kriteria Wajib Lulus (Jangan nyatakan selesai sebelum semua poin terbuktikan nyata):
1. [ ] **Tidak ada bagian yang bolong (0% gap)** di lantai interior, sudut sambungan dinding kanan-kiri-lantai, maupun balik tiang/kolom.
2. [ ] **Bisa play video** (`.mp4`/`.webm` berputar aktif & sinkron di WebGL bersama gambar) pada Dinding Kanan, Dinding Kiri, Lantai, dan objek tambahan.
3. [ ] **Merespon proaktif di luar prompt** (identifikasi tiang/kolom/komponen interior/pintu + strategi *video mapping* objek tambahan & penempatan instalasi proyektor paling tepat).
4. [ ] **Konsisten 1:1 dengan file CAD (`.dwg` / `.dxf`)** dalam ukuran meter di seluruh aset `Sample Project Test/`.
```

---

## 2. Alur `/ask-matt` & Status Ketersediaan Skill (Hasil Cek Lokal & Magpie)

- **Seluruh skill alur kerja inti sudah terpasang** di `.gemini/config/skills/` & Magpie Library (`~/.config/magpie/library/skills/`):
  `ask-matt`, `run-workflow`, `setup-matt-pocock-skills`, `grill-with-docs`, `grilling`, `to-spec`, `to-tickets`, `implement`, `implement-spec`, `tdd`, `code-review`, `retro`, `diagnosing-bugs`, `domain-modeling`, `codebase-design`, `triage`.
- **Dua catatan tindak lanjut sebelum eksekusi penuh**:
  1. Skill **`/grill-me`** (mode wawancara tanpa folder kerja) ada di perpustakaan Magpie (`~/.config/magpie/library/skills/grill-me`), namun belum disinkronkan ke `.gemini/config/skills/`. (Di dalam repositori `VeldLux`, `/grill-with-docs` sudah aktif dan menjadi pilihan utama sesuai `/ask-matt`).
  2. Konfigurasi **`/setup-matt-pocock-skills`** (`AGENTS.md` / `CLAUDE.md` dan `docs/agents/`) belum diinisialisasi di repositori `VeldLux` (`GLOSSARY.md` dan `docs/adr/` sudah tersedia).
