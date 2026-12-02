# VeldLux MVP — Knowledge card 2: Standar penerimaan MVP dan paket output engineering

Sumber: UDP board VeldLux, Knowledge card `cmx61qfsr007bp7011djflvwj`
(disinkronkan pada 2026-12-02; card UDP adalah sumber kebenaran bila ada perbedaan).

## Latar belakang
Hasil simulasi perlu dapat dipakai lintas peran dan tetap konsisten ketika proyek
berubah. Dokumen dan data harus berasal dari satu snapshot/revisi, bukan input ulang
manual.

## Kontrak output P0 (berdasarkan kuesioner)
- **PDF A4 Tech Rider**: cover, venue, revisi, unit/datum, daftar alat, catatan QC,
  asumsi, persetujuan.
- **A3 denah skala**: floor plan, elevasi depan/samping, section, legenda, titik rigging,
  ukuran dan koordinat.
- **XLSX/CSV**: equipment/BOM, patch/power/network sesuai data yang tersedia.
- **ZIP offline**: proyek editable, dokumen, manifest aset dan media/model yang
  diizinkan untuk distribusi.
- Field perangkat yang tidak diketahui diberi Unknown, yang tidak relevan N/A, bukan nol.
- Diagram wiring/video/network, LED layout dan cue sheet sesuai tipe instalasi; bila
  data belum lengkap tandai belum tersedia, jangan mengarang. DXF/MVR/SVG P1.

## Kontrak fisika
Engine Y-up meter, datum panggung terpisah untuk tampilan/ekspor, unit m/cm/mm konsisten.
Tampilkan sumber spesifikasi, asumsi material/ambient, estimasi lux/nit/pixel
pitch/kontras, hasil 13 titik dan status QC. Pisahkan estimated dari measured. Toleransi
numerik dan clearance harus berdasarkan spesifikasi atau target uji yang disepakati,
bukan angka jaminan keselamatan.

## Definisi selesai
Perubahan sesuai kartu; unit test core/web, typecheck, build; uji browser alur normal
dan gagal; fixture kecil dan sample multi-aset; bukti dengan commit, browser/version,
langkah dan hasil; tidak ada kehilangan data/regresi Batch 1. QA terpisah dari Done:
implementasi selesai, review, acceptance, merge, lalu Done. Jika pengujian tidak
tersedia tulis belum terverifikasi. Ukur waktu muat, FPS dan resource untuk skenario
sample, target performa ditetapkan setelah baseline.

## Uji penerimaan ujung ke ujung
Proyek kosong → venue 1:1 → equipment/lensa → placement dan QC → Play Dock →
save/reload/restore → paket handoff → buka ulang offline pada lingkungan yang bersih
dengan aset dalam paket. PDF dibandingkan tabel dan koordinat proyek yang sama; periksa
skala cetak dan kesesuaian revisi. Uji data yang tidak diketahui dan kegagalan ekspor.

## Kriteria selesai
Kriteria ini ditelusuri ke kartu implementasi dan bukti QA. Output yang belum tersedia
dicatat partial/missing. MVP planning/handoff bukan izin rigging atau sertifikasi
keselamatan; pengukuran lapangan dan sign-off tetap diperlukan.

## Rujukan
- [FieldLux Product](https://field-lux.com/product) dan [panduan video
  FieldLux](https://field-lux.com/videos) — baseline alur dari venue sampai handoff;
  simulasi bukan output hardware.
- [Inventaris fitur
  FieldLux](https://github.com/Muh-Adib/VeldLux/blob/main/docs/research/FIELDLUX-FEATURE-INVENTORY.md)
  — hasil observasi sebelumnya, detail editor terbaru belum diverifikasi ulang melalui
  login.
- [Spesifikasi parity VeldLux, WP-1 sampai
  WP-7](https://github.com/Muh-Adib/VeldLux/blob/main/docs/specs/FIELDLUX-PARITY-SPEC.md)
  — pemetaan fitur dan gap.
- [Kuesioner instalasi visual, bagian
  1–5](https://github.com/Muh-Adib/VeldLux/blob/main/to-questionnaire-instalasi-visual-dan-asset.md)
  — kebutuhan output, datum, perangkat, mapping, offline dan QC; parameter preset belum
  menjadi standar lapangan final.
- [Tinjauan senior dan roadmap
  F-01–F-11](https://github.com/Muh-Adib/VeldLux/blob/main/docs/research/SENIOR-ENGINEERING-REVIEW-AND-PLAN.md)
  — status teknis dan tahapan implementasi.
