# `WAHANA (1).fbx` — Verified Real-World Geometry & Group Coordinate Map

Karena UI FieldLux menampilkan origin `(0, 0, 0)` yang sama untuk semua sub-group FBX, gunakan peta koordinat dunia nyata hasil pembedahan geometri `WAHANA (1).fbx` ini sebagai acuan presisi.

> [!CAUTION]
> **Cek Skala `1×` vs `100×` Wajib Sebelum Menempatkan Proyektor!**
> `WAHANA (1).fbx` memiliki raw coordinate dalam **cm** (`UnitScaleFactor = 1`).
> - **Skala Benar (1:1 Meter)**: Lebar koridor Sektor E = **`6,5 m`** (`6500 mm`), panjang gedung = **`52,0 m`** (`52000 mm`), tinggi lantai interior = `1,0 m` (`1000 mm`), tinggi rangka atap = `3,9–4,8 m` (`3900–4800 mm`).
> - **Bug Skala `100×` (cm terbaca m)**: Jika di viewport FieldLux jarak tembak koridor terbaca **`~570.000 mm` (`570 m`)** dan posisi proyektor di ujung koridor terbaca **`X = 2.424.296 mm, Y = 381.654 mm, Z = -9.875.610 mm`**, maka model `WAHANA (1).fbx` sedang berskala **`100×` terlalu besar** (menyebabkan `0 lx` pada semua proyektor!). Perbaiki dulu **`Scale (Uniform) = 0.01`** di Inspector `WAHANA (1).fbx` sebelum menempatkan proyektor!

---

## Peta Sub-Group & Koordinat Real (Satuan Meter, `Y-up`, Skala 1:1)

| Group FBX | Isi Sebenarnya | Rentang `X` (m) | Rentang `Y` (m) | Rentang `Z` (m) | Aksi Wajib di `SCENE LAYERS` |
|---|---|---|---|---|---|
| **`Group1 / Mesh1`** | Lantai / tanah kawasan luar raksasa (`158,6 × 178,9 m`) | `0,00 .. 158,62` | `-3,00 .. 0,00` | `-178,92 .. 0,00` | **WAJIB `Hide` + `Exclude from analysis`** (mengacaukan bbox & deteksi surface!) |
| **`MAGIC_SPLASH1` + `Group208`** | Signage & fascia Entrance depan | `49,27 .. 57,49` | `3,04 .. 4,12` | `-52,79 .. -52,71` | Pertahankan (penanda sisi depan `+Z`) |
| **`Group158/Group159`** | **Sektor 0 — Entrance Lobby** | `49,57 .. 57,12` | `0,00 .. 4,17` | `-56,03 .. -52,74` | Area masuk depan |
| **`Group158/Group177` + `T1..T6`** | **Sektor A — 3D Hologram Pool Start** (lebar `9,5 m`) | `48,44 .. 58,25` | `0,00 .. 5,20` | `-66,04 .. -55,79` | Target proyeksi dinding kiri (`X=48,6`) & kanan (`X=58,1`) |
| **`Group158/Group183/Group192` + `Group209`** | **Sektor B — 3D Hologram Main Hall Lebar** (`16,5 m`) | `40,47 .. 57,12` | `1,00 .. 5,10` | `-76,56 .. -65,41` | Target proyeksi dinding kiri (`X=40,5`), kanan (`X=57,1`), selatan (`Z=-65,97`), & kolom tengah `KOL2_3` |
| **`Group158/Group183/Group184` & `Group187` + `Group211`** | **Sektor C — Hall Trapesium** (dinding kiri miring `80°`, kanan `-76,5°`) | `40,57 .. 57,12` | `1,00 .. 5,46` | `-94,18 .. -76,56` | Target proyeksi kiri & kanan bersilangan |
| **`Group158/Group203`** | **Sektor D — Tikungan Diagonal 45°** | `40,02 .. 51,18` | `1,00 .. 4,56` | `-104,74 .. -93,10` | Target proyeksi dinding diagonal dalam & luar |
| **`Group158/Group193`** | **Sektor E — Koridor 20 m Hutan Kabut & Cincin Kabut** (`20,0 × 6,5 m`) | `19,77 .. 40,02` | `0,00 .. 4,77` | `-104,74 .. -98,19` | Target proyeksi dinding Utara (`Z=-104,7`), Selatan (`Z=-98,2`), dan Ujung Barat (`X=20,0`) |
| **`Group3`** (124 meshes) | **Struktur Rangka Baja Atap (Truss) & 37 Kolom (`KOL1..KOL5`)** | `19,82 .. 58,02` | `1,00 .. 6,41` | `-104,64 .. -52,79` | Acuan fisik titik gantung bracket besi proyektor + objek tiang untuk *Masking/Slicing* |

---

## Garis Tulangan Baja Atap (Titik Gantung Bracket Proyektor)

- **Sektor A**: `Z = -56,97`, `-61,47`, `-65,97` (bawah balok baja `Y = 4,00 m`)
- **Sektor B**: `Z = -65,97`, `-70,47`, `-74,97` (bawah balok baja `Y = 4,77 m`)
- **Sektor C**: `Z = -79,47`, `-80,97`, `-86,98`, `-93,42` (bawah balok baja `Y = 4,27–4,40 m`)
- **Sektor E**: `X = 38,00`, `32,00`, `26,00`, `20,00` (bawah balok baja `Y = 3,91 m`)
