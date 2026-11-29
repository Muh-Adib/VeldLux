# Kuesioner Kebutuhan Instalasi Visual, Peralatan & Asset Management VeldLux 2.0

**Purpose:** Menyamakan standar spesifikasi instalasi lapangan, format dokumen teknis (Tech Rider), pencatatan peralatan departemen visual (proyektor, lensa, lampu LED, smoke/fog, LED screen), dan alur asset management/urutan video sebelum tim mulai mengerjakan Work Package WP-1 s/d WP-6.

**From:** Tim Pengembang VeldLux, **To:** Seluruh peran terkait (Operator AV Lapangan, Lighting & Visual Designer, Tech Lead/Backend Engineer, Klien/Product Owner/Show Caller), **How your answers will be used:** Jawaban Anda akan menjadi acuan langsung untuk format ekspor dokumen lapangan, katalog perangkat keras, struktur data asset & timeline video, serta prioritas pengerjaan fitur di board ERP UDP.

## Context

VeldLux Studio 2.0 sudah memiliki simulasi 3D skala 1:1 meter, kalkulasi fotometri (`lux`/`nit`/`mm-per-px`), dan 22 tools MCP, namun masih memiliki 100 celah fitur dibanding FieldLux serta kebutuhan khusus departemen visual pertunjukan. Agar fitur yang dibangun (mulai dari penyimpanan cloud, hierarki 3D, penempatan perangkat, hingga timeline video) benar-benar siap dipakai kru di lapangan dan sesuai standar pertunjukan Anda, kami perlu mengunci detail teknis yang saat ini hanya diketahui oleh tim operasional dan desain.

## How to answer

Estimasi waktu pengisian: 10–15 menit. Anda cukup menjawab bagian yang sesuai dengan peran Anda. Jika ada bagian yang belum pasti atau bukan bidang Anda, tulis **"Tidak tahu"** atau **"Perlu diskusi"** — jangan dikosongkan begitu saja agar kami tahu poin mana yang masih terbuka.

## 1. Kebutuhan Spesifikasi Instalasi & Format Dokumen Lapangan

### Format dokumen apa yang paling siap dipakai kru saat eksekusi instalasi di lapangan?

_Why this matters: menentukan apakah VeldLux cukup mengekspor PDF + Markdown Tech Rider, atau perlu tambahan spreadsheet (CSV/XLSX) dan gambar denah 2D berdimensi._

>

### Titik nol `(0, 0, 0)` dan datum pengukuran apa yang biasa dipakai kru rigging di venue?

_Why this matters: semua koordinat X/Y/Z di dokumen instalasi harus mengacu ke patokan fisik yang sama dengan meteran kru di lapangan (mis. pusat panggung, pojok kiri depan ruangan, atau garis as bangunan)._

>

### Data teknis apa saja yang wajib ada di setiap baris perangkat pada dokumen instalasi agar tidak perlu bolak-balik bertanya ke desainer?

_Why this matters: memastikan tidak ada kolom krusial yang terlewat (mis. tinggi rigging, sudut pitch/yaw/roll, jarak tembak, beban listrik/Watt/Ampere, nomor DMX universe/address, atau ID switch jaringan)._

>

## 2. Pencatatan Peralatan Departemen Visual (Proyektor, Lensa, Lampu, Smoke, LED Screen)

### Merek dan seri proyektor serta lensa apa saja yang paling sering dipakai di proyek nyata dan wajib tersedia di katalog bawaan?

_Why this matters: saat ini katalog baru berisi 14 unit Epson, Panasonic, Barco, dan Christie; seri dan lensa di luar daftar harus dibuatkan profil atau fitur Custom Projector._

>

### Detail spesifikasi lensa dan unit apa yang wajib tercatat untuk setiap proyektor?

_Why this matters: menentukan apakah fitur Lens Profile terpisah perlu mencatat rentang throw ratio per aspek rasio, batas V-Shift/H-Shift %, resolusi native, konsumsi daya (Watt), berat unit, dan orientasi Portrait 90°._

>

### Jenis lampu LED pertunjukan apa saja yang wajib bisa ditempatkan dan disimulasikan di VeldLux?

_Why this matters: VeldLux saat ini baru punya PAR, LED panel, fog, dan audio dasar; kami perlu mengunci kebutuhan tipe seperti Moving Head (Spot/Wash/Beam), Flood/Cyc/Blinder, dan Strobe/Flash beserta parameter DMX/beam-nya._

>

### Bagaimana kebutuhan pencatatan dan simulasi mesin Smoke / Fog / Haze di pertunjukan Anda?

_Why this matters: menentukan apakah penempatan mesin asap cukup sebagai titik posisi + arah hembusan angin, atau perlu menghitung penurunan visibilitas (`lux`) proyektor di area berkabut._

>

### Spesifikasi apa saja yang perlu dicatat untuk unit LED Screen / LED Wall di venue?

_Why this matters: memastikan modul LED Screen tercatat lengkap di dokumen instalasi dan simulasi (mis. pixel pitch mm, ukuran kabinet, dimensi total W×H, kecerahan nit, dan posisi terhadap proyeksi/panggung)._

>

## 3. Penempatan Perangkat, Kalibrasi & Kondisi Venue

### Berapa jarak aman minimum (`clearance`) yang wajib dijaga antara proyektor/lampu dengan truss, soffit, tiang (`KOLOM`), atau pintu (`PINTU`)?

_Why this matters: angka ini menjadi aturan otomatis pada pengecekan QC agar alat tidak menabrak struktur bangunan atau tertutup tiang._

>

### Di situasi lapangan seperti apa Anda membutuhkan `Output quads` (pecah banyak bidang per proyektor) atau `Mesh Grid Warp` dibanding `Shared Canvas` biasa?

_Why this matters: membantu memprioritaskan kompleksitas alat warping dan masking bebas (freeform polygon mask) di Play Dock._

>

### Berapa target minimal kecerahan (`lux` atau `nit`) dan batas ambient light ruangan yang dianggap layak untuk show Anda?

_Why this matters: menjadi batas lulus/gagal pada panel Heatmap dan QC Audit._

>

## 4. Asset Management, Urutan Video & Penyimpanan Cloud

### Bagaimana struktur penamaan, format file, dan resolusi standar aset visual (video, gambar, dan model 3D/CAD) yang dipakai tim?

_Why this matters: menentukan format yang wajib didukung di Media Library (mis. MP4/WebM H.264/VP9, PNG/JPG, FBX/GLB/OBJ, DXF/DWG/PDF)._

>

### Bagaimana tim mengatur urutan pemutaran video (playlist, cue per segmen show, atau sinkronisasi antar-surface/audio/timecode)?

_Why this matters: menentukan desain fitur Show Timeline & Cues di Play Dock agar sesuai alur show caller di lapangan._

>

### Apakah saat di venue tim membutuhkan mode kerja full offline (lokal) selain sinkronisasi Cloud, dan siapa saja yang perlu mengakses link Share?

_Why this matters: menentukan arsitektur penyimpanan WP-1 (draft cloud otomatis, Version history, serta hak akses link Share untuk klien vs teknisi)._

>

## Anything else?

### Adakah kendala lapangan, format file khusus, atau kebiasaan kerja tim visual lain yang belum tertanyakan di atas tetapi sering menghambat eksekusi?

>
