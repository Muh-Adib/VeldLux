# Magic Splash — The Jungle: Engineering Plan Cross-Projection Mapping (27 Proyektor Real)

Dokumen teknis terkalibrasi langsung terhadap geometri 3D aktual `WAHANA (1).fbx` (`Group3` tulangan baja atap + `Group158` dinding interior + kolom struktural `KOL1..KOL5`) dan PDF *Magic Splash — The Jungle*.

---

## 1. Konsep & Istilah Teknis Utama

1. **Penempatan Bersilangan (*Cross-Projection / True X-Crossing*) pada Tulangan Besi Atap**:
   - Semua proyektor digantung dengan bracket besi menempel pada garis **tulangan baja kuda-kuda atap (`Group3`)** di `Y = 3,75–4,45 m` (lantai interior di `Y = 1,00 m`, dinding bersih `3,0–4,0 m`).
   - Proyektor di sisi kanan rangka atap menembak menyilang ke **dinding kiri**, dan proyektor di sisi kiri menembak menyilang ke **dinding kanan**.
   - **Manfaat**: memaksimalkan *throw distance* (`4,6–9,9 m`), menjaga kerapatan piksel & luminansi optimal, menekan bayangan pengunjung (*shadow elimination*), serta menyapu **tiang-tiang di tengah ruangan** dari kedua sisi sekaligus.

2. **Pemotongan Bidang dalam Satu Layar Proyektor (*Input/Output Slice Mapping & Masking*)**:
   - Istilah standar industri (Resolume Arena, MadMapper, TouchDesigner, Disguise) untuk *"gambar hasil proyektor yang dipotong-potong untuk di-mapping ke benda-benda berbeda dalam satu layar tembakan proyektor"* adalah **Input/Output Slice Mapping** (atau **Multi-Surface UV Slicing & Occlusion Masking**).
   - Satu output proyektor WUXGA (`1920×1200`) dipecah menjadi beberapa **Slice / Polygon / Mesh** (mis. *Slice Dinding Belakang* + *Slice Tiang Tengah* + *Slice Relief/Ornamen*), masing-masing diberi **Warping/Corner-Pin** dan **Black Masking** agar tidak ada tumpahan cahaya (*spill*) atau bayangan yang memotong konten utama.

3. **Kontinuitas Gambar Antar Proyektor (*Seamless Multi-Projector Panorama*)**:
   - Setiap dinding panjang dirender sebagai satu **Master Panoramic Canvas** (`3552×1200` untuk 2 proyektor, `5184×1200` untuk 3 proyektor, `6816×1200` untuk 4 proyektor) lalu di-slice menjadi frame WUXGA `1920×1200` dengan **15% overlap (`288 px`)** identik di sisi tepi yang bertemu.
   - Saat dipasang bersebelahan dengan **Edge Blending 15%**, gambar dari satu proyektor ke proyektor berikutnya **nyambung mulus** tanpa pengulangan atau garis sambungan kasar.

---

## 2. Tabel Penempatan 27 Proyektor `Epson EB-L630SU` (6000 lm, WUXGA `1920×1200`)

| # | Kode | Sektor & Dinding | Garis Tulangan Baja | Posisi `(X, Y, Z)` m | Yaw / Pitch | TR | Throw `D` | Slice Media Nyambung |
|---|---|---|---|---|---|---|---|---|
| 1 | `A-L1` | A — Pool Start Kiri | `Z=-56.97` | `(54.2, 3.85, -58.5)` | `90° / -8°` | `0.90` | `5.6 m` | `slice_A_L_1of2.png` |
| 2 | `A-L2` | A — Pool Start Kiri | `Z=-61.47` | `(54.2, 3.85, -63.4)` | `90° / -8°` | `0.90` | `5.6 m` | `slice_A_L_2of2.png` |
| 3 | `A-R1` | A — Pool Start Kanan | `Z=-56.97` | `(52.5, 3.85, -58.5)` | `-90° / -8°` | `0.90` | `5.6 m` | `slice_A_R_1of2.png` |
| 4 | `A-R2` | A — Pool Start Kanan | `Z=-61.47` | `(52.5, 3.85, -63.4)` | `-90° / -8°` | `0.90` | `5.6 m` | `slice_A_R_2of2.png` |
| 5 | `B-L1` | B — Main Hall Kiri + Tiang | `Z=-65.97/-70.47` | `(50.5, 4.45, -68.6)` | `90° / -9°` | `1.35` | `9.9 m` | `slice_B_L_1of2.png` |
| 6 | `B-L2` | B — Main Hall Kiri + Tiang | `Z=-70.47/-74.97` | `(50.5, 4.45, -73.8)` | `90° / -9°` | `1.35` | `9.9 m` | `slice_B_L_2of2.png` |
| 7 | `B-R1` | B — Main Hall Kanan + Tiang | `Z=-65.97/-70.47` | `(47.2, 4.45, -68.6)` | `-90° / -9°` | `1.35` | `9.9 m` | `slice_B_R_1of2.png` |
| 8 | `B-R2` | B — Main Hall Kanan + Tiang | `Z=-70.47/-74.97` | `(47.2, 4.45, -73.8)` | `-90° / -9°` | `1.35` | `9.9 m` | `slice_B_R_2of2.png` |
| 9 | `B-South` | B — Dinding Selatan + `KOL2_3` | `Z=-70.47` | `(45.0, 4.45, -70.47)` | `180° / -10°` | `0.80` | `4.6 m` | `02_hologram_pool_ocean.png` |
| 10 | `C-L1` | C — Trapesium Kiri | `Z=-79.47` | `(50.2, 4.10, -79.47)` | `80° / -9°` | `1.15` | `8.4 m` | `slice_C_L_1of3.png` |
| 11 | `C-L2` | C — Trapesium Kiri | `Z=-86.98` | `(50.0, 4.10, -86.98)` | `80° / -9°` | `1.05` | `7.4 m` | `slice_C_L_2of3.png` |
| 12 | `C-L3` | C — Trapesium Kiri | `Z=-93.42` | `(49.4, 4.10, -92.00)` | `80° / -9°` | `0.90` | `6.0 m` | `slice_C_L_3of3.png` |
| 13 | `C-R1` | C — Trapesium Kanan | `Z=-79.47` | `(46.6, 4.10, -79.47)` | `-76.5° / -9°` | `1.15` | `8.4 m` | `slice_C_R_1of3.png` |
| 14 | `C-R2` | C — Trapesium Kanan | `Z=-86.98` | `(46.4, 4.10, -86.98)` | `-76.5° / -9°` | `1.05` | `7.4 m` | `slice_C_R_2of3.png` |
| 15 | `C-R3` | C — Trapesium Kanan | `Z=-93.42` | `(46.8, 4.10, -92.00)` | `-76.5° / -9°` | `0.90` | `6.0 m` | `slice_C_R_3of3.png` |
| 16 | `D-Inner` | D — Tikungan Diagonal Dalam | Rail Transisi | `(46.2, 3.85, -97.0)` | `127° / -9°` | `0.80` | `4.6 m` | `04_hutan_kabut_forest.png` |
| 17 | `D-Outer1` | D — Tikungan Diagonal Luar 1 | `Z=-93.42` | `(44.2, 3.85, -95.2)` | `-54° / -9°` | `0.80` | `4.6 m` | `slice_D_out_1of2.png` |
| 18 | `D-Outer2` | D — Tikungan Diagonal Luar 2 | `X=38.0` | `(41.2, 3.85, -99.4)` | `-54° / -9°` | `0.80` | `4.6 m` | `slice_D_out_2of2.png` |
| 19 | `E-N1` | E — Koridor Kabut Utara 1 | `X=38.0` | `(38.0, 3.75, -99.2)` | `0° / -9°` | `0.80` | `5.5 m` | `slice_E_N_1of4.png` |
| 20 | `E-N2` | E — Koridor Kabut Utara 2 | `X=32.0` | `(32.0, 3.75, -99.2)` | `0° / -9°` | `0.80` | `5.5 m` | `slice_E_N_2of4.png` |
| 21 | `E-N3` | E — Koridor Kabut Utara 3 | `X=26.0` | `(26.0, 3.75, -99.2)` | `0° / -9°` | `0.80` | `5.5 m` | `slice_E_N_3of4.png` |
| 22 | `E-N4` | E — Koridor Kabut Utara 4 | `X=20.0` | `(21.8, 3.75, -99.2)` | `0° / -9°` | `0.80` | `5.5 m` | `slice_E_N_4of4.png` |
| 23 | `E-S1` | E — Koridor Kabut Selatan 1 | `X=38.0` | `(38.0, 3.75, -103.7)` | `180° / -9°` | `0.80` | `5.5 m` | `slice_E_S_1of4.png` |
| 24 | `E-S2` | E — Koridor Kabut Selatan 2 | `X=32.0` | `(32.0, 3.75, -103.7)` | `180° / -9°` | `0.80` | `5.5 m` | `slice_E_S_2of4.png` |
| 25 | `E-S3` | E — Koridor Kabut Selatan 3 | `X=26.0` | `(26.0, 3.75, -103.7)` | `180° / -9°` | `0.80` | `5.5 m` | `slice_E_S_3of4.png` |
| 26 | `E-S4` | E — Koridor Kabut Selatan 4 | `X=20.0` | `(21.8, 3.75, -103.7)` | `180° / -9°` | `0.80` | `5.5 m` | `slice_E_S_4of4.png` |
| 27 | `E-End` | E — Dinding Ujung Cincin Kabut | `X=26.0` | `(26.0, 3.75, -101.4)` | `90° / -9°` | `0.90` | `6.0 m` | `05_cincin_kabut_dolphin.png` |
