# Projection Mapping Engineering Guide (FieldLux & Real Installations)

Panduan teknis mendalam untuk merancang, mengkalkulasi, dan mengoperasikan simulasi projection mapping real di FieldLux (`app.field-lux.com`).

---

## 1. Rumus Optik Dasar Proyektor

Untuk proyektor dengan **Throw Ratio ($TR$)**, **Aspect Ratio ($AR$, mis. WUXGA 16:10 = 1.6)**, dan **Jarak Tembak ($D$, meter)**:

- **Lebar gambar ($W$)**: $W = \frac{D}{TR}$
- **Tinggi gambar ($H$)**: $H = \frac{W}{AR}$
- **Luas bidang ($A$)**: $A = W \times H$
- **Iluminansi rata-rata ($\text{Lux}$)**: $E = \frac{\text{Lumens}}{A}$
  - Ruang gelap / dark-ride / indoor hologram: target minimum `150–250 lux` (ideal `250–400 lux`).
  - Ruang dengan cahaya ambient: target `400–600+ lux`.
- **Kerapatan piksel ($\text{mm/px}$)**: $\frac{W \times 1000}{\text{Res}_X}$ (mis. WUXGA `1920 px`: pada $W = 6.0\text{ m}$ → `3.125 mm/px`, tajam untuk jarak pandang `2–5 m`).

---

## 2. Logika Penempatan Bersilangan (*Cross-Projection*) pada Tulangan Besi Atap

Dalam koridor, hall, atau wahana indoor dengan dinding kiri-kanan berhadapan dan plafon rendah (`3.5–5.0 m`):
1. **Jangan menembak dari tengah lurus pendek ke dinding terdekat** bila lebar ruang memungkinkan **Cross-Projection (tembakan bersilangan)**:
   - Pasang bracket besi proyektor menempel langsung pada **tulangan baja / kuda-kuda atap (*steel truss / rafter*)** di sisi seberang dinding target (atau titik 1/3–2/3 bentang kuda-kuda untuk hall lebar `> 12 m`).
   - Proyektor sisi kanan menembak menyilang ke dinding kiri; proyektor sisi kiri menembak menyilang ke dinding kanan (membentuk pola **X-Crossing**).
2. **Keunggulan Cross-Projection**:
   - **Memaksimalkan *throw distance*** sehingga butuh lebih sedikit proyektor untuk menutup tinggi penuh dinding (`3.5–4.5 m`).
   - **Mengeliminasi bayangan pengunjung (*shadow reduction*)** karena sudut datang berkas lebih tinggi (`Y = 3.75–4.45 m`, `pitch = -8° s.d. -10°`, `V-Shift = -18% s.d. -22%`).
   - **Menyapu tiang/kolom di tengah ruangan dari dua sisi** sehingga tidak terjadi sisi gelap (*blind spot*) pada tiang struktural.

---

## 3. Istilah & Teknik Pemotongan Bidang dalam Satu Proyektor (*Slice Mapping*)

Ketika 1 proyektor menembak area yang berisi beberapa objek sekaligus (misalnya **dinding belakang + tiang/kolom di tengah + relief/patung**):
- **Input / Output Slice Mapping (Multi-Surface Slicing & Masking)**:
  - Satu kanvas output proyektor (`1920×1200`) dipecah secara digital di media server (Resolume Arena, MadMapper, TouchDesigner, Disguise) menjadi beberapa **Slice** (poligon/quad/mesh terpisah).
  - **Input Selection**: memilih potongan area konten yang berbeda untuk setiap permukaan (mis. konten tekstur pilar untuk *Slice Tiang*, konten bawah laut untuk *Slice Dinding*).
  - **Output Transformation (Warping / Corner Pin / Bezier Mesh)**: mencocokkan bentuk tiap *Slice* persis ke geometri nyata di lapangan.
  - **Occlusion / Black Masking**: menutup (*mask out*) area celah atau bagian yang tidak ingin terkena cahaya tumpah (*light spill*), serta mencegah bayangan tiang memotong wajah objek utama di dinding belakang.

---

## 4. Kontinuitas Gambar Antar Proyektor (*Seamless Multi-Projector Panorama & Edge Blending*)

Agar gambar antar proyektor bersebelahan pada satu dinding panjang **nyambung mulus** (tidak berulang atau terpotong):
1. Tentukan **persentase overlap** (*Edge Blend Overlap*): standar industri **12%–15%** (pada WUXGA `1920 px`, `15% = 288 px`).
2. Buat **Master Panoramic Canvas** dengan lebar piksel:
   $$W_{\text{master}} = N \times W_{\text{proj}} - (N - 1) \times W_{\text{overlap}}$$
   Contoh 4 proyektor WUXGA dengan 15% overlap (`step = 1632 px`):
   - `master_w = 1632 × 3 + 1920 = 6816 × 1200 px`
   - Slice 1: `x = 0..1920`
   - Slice 2: `x = 1632..3552` (288 px kiri identik dengan 288 px kanan Slice 1)
   - Slice 3: `x = 3264..5184`
   - Slice 4: `x = 4896..6816`
3. Aktifkan **Edge Blending** pada proyektor yang bersebelahan di FieldLux (`Inspector → EDGE BLENDING`, `Overlap = 15%`, aktifkan sisi `Left`/`Right` yang bersinggungan).

---

## 5. Konvensi Koordinat & Arah Tembakan di FieldLux

Terverifikasi langsung dari Three.js / FieldLux v1.1 (`Y-up`, Euler `YXZ`):
- Vektor arah tembak (*forward*) untuk `yaw` ($r_y$) dan `pitch` ($r_x$):
  $$\vec{f} = (-\sin(\text{yaw}),\; \sin(\text{pitch}),\; -\cos(\text{yaw}))$$
- Arah kardinal cepat:
  - `yaw = 0°` → menembak ke `-Z` (Utara pada denah FBX)
  - `yaw = 180°` → menembak ke `+Z` (Selatan)
  - `yaw = +90°` → menembak ke `-X` (Barat / Dinding Kiri)
  - `yaw = -90°` → menembak ke `+X` (Timur / Dinding Kanan)
- Untuk menembak dari `(px, pz)` ke titik dinding `(tx, tz)`:
  $$\text{yaw} = \operatorname{atan2}(-(t_x - p_x),\; -(t_z - p_z))$$
