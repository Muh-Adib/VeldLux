# VeldLux MVP — Knowledge card 1: Perjalanan pengguna dari venue hingga handoff

Sumber: UDP board VeldLux, Knowledge card `cmx61qdt90075p701bsfadc4q`
(disinkronkan pada 2026-12-02; card UDP adalah sumber kebenaran bila ada perbedaan).

## Latar belakang
Acuan produk minimum adalah FieldLux, tetapi VeldLux ditujukan untuk desainer visual,
technical lead, operator AV dan kru instalasi yang membutuhkan rencana yang dapat dipakai
kembali, bukan sekadar gambar simulasi.

## Kontrak pengalaman (panduan setiap kartu implementasi)
1. **Project:** New/Open, nama proyek, venue, status simpan, Save As, History dan Restore.
   Output: proyek lokal yang dapat dipulihkan.
2. **Design venue:** impor model/denah atau gambar ruang; periksa unit, orientasi, skala
   dengan dua titik ukur; atur datum, hierarki layer, hide/exclude/lock, material dan
   surface bebas. Output: venue 1:1 meter dengan referensi fisik yang jelas.
3. **Equipment & placement:** pilih proyektor/lensa yang kompatibel atau custom,
   posisi/rotasi lewat gizmo dan angka, snap truss, array preview dan apply/cancel/Undo,
   warning collision/clearance dan throw range. Output: daftar perangkat, koordinat dan
   cakupan.
4. **Simulate:** mode tidak mengubah desain tanpa tindakan eksplisit; kamera ortografis,
   orbit, walkthrough, lens view; heatmap lux/nit/mm-per-pixel, 13 titik, kontras,
   overlap dan occlusion. Output: diagnostik per head/group dan estimasi yang berlabel,
   bukan klaim pengukuran.
5. **Play Dock:** Outputs > Surfaces > Input > Soft Edge > Masks > Show. Per langkah
   tampilkan status, prasyarat, hasil, dan cara memperbaiki masalah. Surface detection
   dapat dikoreksi; shared canvas dan output quads terpisah; kalibrasi tersimpan terpisah
   dari media; preview bukan output fisik. Output: pemetaan per proyektor, pola grid 1:1,
   warp, mask, blend, preview dan status kesiapan konten.
6. **QC & handoff:** daftar masalah dapat mengarah ke objek terkait; technical lead
   meninjau, bukan sistem menyatakan aman otomatis. Output P0: PDF A4, denah A3 berskala,
   XLSX/CSV dan ZIP offline plus proyek editable; data yang belum diketahui ditandai
   Unknown, tidak relevan N/A, estimasi diberi label.
7. **Recovery:** setiap aksi berisiko memiliki konfirmasi, Undo bila masuk akal,
   loading/error/empty state, feedback keberhasilan hanya setelah commit data. Uji
   reload, kehilangan aset, storage penuh, offline, dan pemulihan.

## Interaksi umum
Layout panel kiri scene, viewport tengah, Inspector kanan, Play Dock bawah; shortcut
mengikuti pola familiar tetapi tidak menyalin tampilan merek. Seleksi objek sinkron antar
panel, unit konsisten, kontrol keyboard dapat diakses, tidak ada toast yang menutupi
tindakan penting. MVP browser desktop terlebih dahulu; batas perangkat/browser dan
skenario besar harus diukur.

## Batas ruang lingkup
P0 tetap mengikuti kuesioner dan spec, bukan semua fitur cloud FieldLux. Cloud
share/kolaborasi, hardware output, timecode dan integrasi eksternal tidak dianggap
tersedia atau otomatis disetujui. Playlist/cue preview dan output engineering tetap
direncanakan; implementasi fisik/hardware perlu scope terpisah. Kebijakan retensi,
toleransi fisika, target performa dan standar penandatanganan perlu keputusan pemilik
produk sebelum dikunci.

## Kriteria selesai
Dokumen ini menjadi acuan setiap tiket: siapa pengguna, kondisi awal, tindakan, respons,
output, kegagalan/recovery dan bukti acceptance. Tiap tahap memiliki kartu pelaksanaan;
jangan menyebut produk siap lapangan sebelum QC dan validasi nyata. Status implementasi
mengikuti repo, bukan visi.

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
