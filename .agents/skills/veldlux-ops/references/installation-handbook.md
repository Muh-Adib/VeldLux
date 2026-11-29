# 3D Projection Mapping & Physical Installation Handbook

Ilmu pengetahuan lengkap 3D projection mapping & instalasi lapangan untuk dipakai ulang oleh semua agen dan teknisi saat merancang proyek di FieldLux.

---

## 1. Prinsip Fisika & Optik Proyektor

| Parameter | Rumus | Target Standar Indoor Dark-Ride / Immersive |
|---|---|---|
| **Lebar Proyeksi ($W$)** | $W = D / TR$ | Sesuaikan panjang dinding / jumlah proyektor + overlap 12–15% |
| **Tinggi Proyeksi ($H$)** | $H = W / AR$ (`AR = 1.6` untuk WUXGA `16:10`) | Tutup penuh tinggi dinding bersih (mis. `3,5–4,5 m`) |
| **Luas Bidang ($A$)** | $A = W \times H$ | `15–30 m²` per proyektor 6000 lm |
| **Iluminansi ($E$)** | $E = \text{Lumens} / A$ | **Min `150 lx`**, **Ideal `200–350 lx`** (ruang blackout `0 lx` ambient) |
| **Luminansi ($L$)** | $L = (E \times \text{Reflectance} \times \text{Gain}) / \pi$ | `15–40 nit` di ruang gelap terlihat sangat terang & kontras |
| **Kerapatan Piksel** | $W_{\text{mm}} / \text{Res}_X$ | **`2,5–4,0 mm/px`** (tajam pada jarak pandang `2–6 m`) |
| **Sudut Datang (Tilt)** | Sudut antara sumbu optik & normal dinding | Ideal `< 35°`; hingga `44°` sangat efektif pada **Steep-Pitch Ceiling Throw** dengan `V-Shift +49.5%` |

### Batasan Wajib Hardware (Contoh: Epson EB-L630SU)
- **Lumens**: `6.000 lm` (Normal) / `4.200 lm` (Eco)
- **Resolusi Native**: `WUXGA 1920 × 1200` (`16:10`)
- **Throw Ratio Resmi**: **`0.80 – 1.07:1`** *(jangan pernah menyetel `TR < 0.80` atau `TR > 1.07` pada simulasi!)*
- **Lens Shift Resmi**: **Vertical `±50%`**, **Horizontal `±20%`**
- **Orientasi**: Mendukung instalasi `360°` (termasuk `Pitch = -90°` menghadap lantai untuk *Floor Projection* karena sumber cahaya laser, bukan lampu UHP merkuri!).

---

## 2. Arsitektur Rigging & Penempatan Fisik di Lapangan

1. **Titik Gantung Struktur (Steel Truss / Kuda-Kuda Baja)**:
   - Selalu pasang proyektor menggunakan **bracket baja kustom / rigging clamp + safety wire** menempel pada **tulangan besi/kuda-kuda baja struktural** yang ada pada gambar kerja (bukan menempel di plafon gypsum).
   - Beri jarak aman servis & ventilasi udara panas proyektor minimal `20–30 cm` di bawah balok baja dan jauh dari semprotan air langsung (*splash zone* / gunakan *IP-rated waterproof/mist-proof enclosure* untuk wahana air/kabut seperti Magic Splash!).
2. **Strategi Penempatan per Jenis Ruang**:
   - **Koridor Sempit (`lebar 5–7 m`, tinggi `3,5–4,5 m`)**: gunakan **Steep-Pitch Cross-Projection** (`Y` mepet rangka atap `~4,2 m`, posisi mepet dinding seberang, `TR = 0.80`, `Pitch = -44°`, `V-Shift = +49.5%`). Hasil: 1 proyektor menyapu dinding penuh hingga bawah + bebas bayangan pengunjung.
   - **Hall Lebar (`lebar 10–17 m`, tinggi `4,5–5,5 m`)**: gunakan **True X-Crossing** dari titik 1/3 dan 2/3 bentang kuda-kuda baja (`D = 5,0–6,5 m`, `TR = 0.85–1.02`) sehingga berkas kiri-kanan menyilang dan menyapu **tiang-tiang tengah** dari dua arah.
   - **Lantai Kolam / Interactive Floor**: gunakan **Overhead Floor Projection** (`Pitch = -90°`, `V-Shift = 0%`, `TR = 0.80–0.85`) menempel di puncak rangka baja. Untuk permukaan air dangkal (`15 cm`), proyeksi bekerja optimal jika dasar kolam berwarna terang/abu-abu matte (`reflectance 0.5–0.6`) dengan konten *water caustics* kontras tinggi.
3. **Pengendalian Kabut & Kelembapan (Zona Hutan Kabut & Cincin Kabut)**:
   - Kabut (*fog/haze*) memunculkan efek *volumetric light beam* yang dramatis, namun kabut terlalu pekat menurunkan kontras dinding (`attenuation`).
   - Jaga sirkulasi udara (`ventilationACH = 4–6`) dan arah aliran kabut rendah (`< 1,5 m` di atas lantai) agar lensa proyektor di atas (`Y = 4,2 m`) tetap bersih dan tidak berembun.

---

## 3. Pipeline Konten, Edge Blending, Slicing & Media Server Handoff

1. **Pengelompokan Blend Group (1 Dinding Kontinu = 1 Blend Group)**:
   - Setiap dinding datar/melengkung yang ditembak `N` proyektor wajib menjadi **1 Blend Group tersendiri** (mis. `BG-Z02-Pool-L` berisi 2 PJ, `BG-Z04-Z05-N` berisi 4 PJ).
   - Jangan pernah menggabungkan proyektor yang menembak dinding berlawanan atau tegak lurus ke dalam 1 Blend Group (akan memicu status **`DEGENERATE`** di FieldLux `Output Setup`).
2. **Konten Panorama Seamless**:
   - Siapkan *Master Canvas* selebar `N × 1920 - (N - 1) × 288` px (untuk overlap `15% = 288 px` pada WUXGA).
   - Di FieldLux **Play Dock**: masukkan konten ke **`3 Input` (Shared Canvas)** milik Blend Group, atau unggah *pre-sliced* PNG (`slice_1ofN..NofN`) ke proyektor standalone.
3. **Multi-Surface Slice Mapping & Masking (`Play Dock → 2 Surfaces → Output quads · Advanced` & `5 Masks`)**:
   - Untuk proyektor yang mengenai **dinding + tiang tengah** sekaligus: buat quad terpisah (hingga 8 quad per output di FieldLux) atau gunakan **`5 Masks`** untuk memotong area tiang/bukaan pintu.
4. **Kalibrasi Lapangan (*On-Site Commissioning*)**:
   - Tampilkan `06_calibration_grid_wuxga.png` (atau pola `Calibration` di Play Dock) pada semua proyektor.
   - Sesuaikan posisi fisik bracket → *Focus & Zoom (`TR`)* → *Optical Lens Shift* → baru terakhir lakukan *Corner-pin / Mesh Warp* digital & *Soft Edge Gamma 2.2* di media server (Resolume Arena / MadMapper / TouchDesigner).
   - Ekspor **`File → Export PDF Tech Rider`** dari FieldLux sebagai dokumen kerja lapangan untuk tim rigging dan kontraktor AV.
