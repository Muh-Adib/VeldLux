# PrismLux Studio 2.0 (VeldLux Repo) — Aturan Kerja Agen & Standar Rekayasa (`AGENTS.md`)

Berlaku untuk seluruh agen AI (lokal maupun *remote MacBook* via `macbook-agent`) yang bekerja di repositori **VeldLux / PrismLux Studio 2.0**.

## 1. Skill & Referensi Desain Utama
- Gunakan **`DESIGN.md`** (di [DESIGN.md](./DESIGN.md)) sebagai sumber kebenaran wajib untuk sistem desain UI/UX **Prism Carbon** pada produk **PrismLux Studio 2.0** (palet warna, panel mengambang *floating glass islands*, kapsul `TopBar`, `LeftToolRail`, dan aturan WCAG 2.2 AA). Jangan mengembalikan class slate lama (`#090d14`, `#0d121b`, `#0f141e`, `#0b0e14`, `border-slate-800`, `bg-cyan-600`).
- Gunakan **`ROADMAP.md`**, **`CHANGELOG.md`**, dan **`docs/adr/0004-release-versioning-and-adaptive-roadmap.md`** (serta **`docs/adr/0005-equipment-catalog-signal-chain-and-acoustics.md`**) untuk kontrol versi SemVer, batas WIP `Now <= 3` + *Swap Rule*, serta catatan rilis.
- Gunakan **`veldlux-ops`** (di `~/.gemini/config/skills/veldlux-ops/SKILL.md`) sebagai panduan utama arsitektur, fisika 1:1, Play Dock, dan 40 alat `veldlux-mcp`.
- Gunakan **`/ask-matt`** + **`/tdd`** untuk perbaikan/fitur baru, **`/code-review`** sebelum menganggap perubahan selesai, dan **`/run-workflow`** untuk pengujian multi-aset paralel di `Sample Project Test/`.

## 2. Aturan Main Teknis (Invariants — Wajib Ditegakkan)
1. **Skala Fisik 1:1 Meter (`Y-up`)**: Semua koordinat, frustum optik, jarak tembak, dan radiometri wajib akurat 1:1 meter (`cm → 0.01×`, `mm → 0.001×`). Jangan pernah menebak koordinat tanpa membaca geometri `Venue` / `MeshBVH`.
2. **Nol Logika Bisnis di UI**: Seluruh perhitungan geometri, BVH, optik, blending, dan fotometrik wajib berada di `packages/core` agar dapat diuji otomatis tanpa peramban (`bun test`).
3. **Nol Spill & Nol Gimbal Lock**: Proyeksi dievaluasi di fragment shader `Venue` `receiver` (`>81°` fold mask + shadow atlas); proyektor lantai memakai `mountMode: 'nadir'` (`Pitch = -90°`).
4. **Standar Pengujian Multi-Aset (`Sample Project Test/`)**:
   - Wajib memeriksa tidak ada celah bolong (`0% gap`) di lantai dan dinding interior.
   - Wajib memverifikasi pemutaran media video/gambar tanpa error konsol.
   - Wajib mengidentifikasi objek tambahan (`KOLOM`/tiang, `PINTU`, `KOMPONEN_ISI`, `ASEMU`, jembatan *soffit*, rotunda) dan meresponsnya secara proaktif (pemetaan tiang atau *masking* + penempatan rangka terbaik).
   - Wajib menyamakan ukuran 1:1 dengan berkas CAD (`.dwg`/`.dxf`).

## 3. Gerbang Mutu Wajib Sebelum Selesai
Setiap perubahan kode wajib lulus satu perintah gabungan berikut dengan output nyata:
```bash
bun run catalog:audit --strict && bun run release:check && bun run typecheck && bun run test && bun run build
```

## 4. Keamanan & Alur Kerja Remote MacBook
- Jangan menyimpan rahasia/token di repo dan jangan menjalankan perintah destruktif (`rm -rf`, `git push --force`, `reset --hard`) tanpa izin eksplisit pengguna.
- Untuk pekerjaan paralel di MacBook sebelah (`adwk-mac` / `100.94.45.125`), gunakan proyek di `~/code/VeldLux` dengan `export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:$PATH"`.
