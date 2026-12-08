# Non–Magic Splash Asset Registry & License Audit

Records every synthetic and external open-licensed asset used to expand VeldLux simulation validation beyond Magic Splash (`WAHANA_1.fbx`).

## 1. External Open-Licensed Assets
| Nama Aset | URL Sumber | Lisensi | Format | Ukuran | Tujuan Pengujian | Aman untuk Dibundel (Repo / Staging / Handoff)? |
|---|---|---|---|---|---|---|
| `Fox.glb` (Khronos glTF Sample Assets) | `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Fox/glTF-Binary/Fox.glb` (`README.md` license block) | Mesh: `CC0-1.0` (PixelMannen); Rig & Animation: `CC-BY-4.0` (tomkranis) | `.glb` (glTF 2.0 Binary) | 162,852 bytes (159 KB) | Pengujian muat `.glb` headless (`GLTFLoader`), orientasi `Y-up`, batas bounding box non-Magic-Splash, dan obyek *receiver* multi-node beranimasi/non-kotak | **Ya** (untuk repo & test suite & staging QA dengan catatan atribusi `tomkranis` CC-BY-4.0; aman dibundel) |

## 2. Internal Synthetic Venue Test Matrix (`packages/core/test/fixtures/`)
Seluruh fixture di bawah dibuat langsung di repo (lisensi mengikuti proyek VeldLux) agar reproduksibel 100% dalam `bun test` tanpa ketergantungan jaringan saat CI:

| Nama Aset | Lokasi Repo | Kategori Venue | Format | Skala & Orientasi | Tujuan Pengujian | Aman untuk Dibundel? |
|---|---|---|---|---|---|---|
| `box-interior.obj` | `packages/core/test/fixtures/box-interior.obj` | Interior ruang kotak sederhana (`12×10×4.5 m`) | `.obj` | `1:1 m`, `Y-up` | Baseline proyektor lantai + dinding, *throw*, *lens shift*, cakupan 100%, 1:1 grid | **Ya** |
| `column-room.obj` | `packages/core/test/fixtures/column-room.obj` | Ruang dengan kolom/pilar (`20×20×6 m`, `KOLOM_1..4`) | `.obj` | `1:1 m` (periksa auto-normalisasi `Z-up` / batas) | Deteksi kolom `KOLOM_*`, oklusi BVH di balik tiang, *feathered polygon mask* | **Ya** |
| `blackbox-stage.obj` | `packages/core/test/fixtures/blackbox-stage.obj` | Panggung / auditorium / blackbox (`16×14×7 m`, stage `0.9 m`, `Truss_FOH`) | `.obj` | `1:1 m`, `Y-up` | Placement truss/stage, elevasi stage deck vs floor, *projector throw* & simulasi lampu panggung | **Ya** |
| `l-wrap-gallery.obj` | `packages/core/test/fixtures/l-wrap-gallery.obj` | Galeri dinding + lantai (`14×10×4.2 m`) | `.obj` | `1:1 m`, `Y-up` | *Overlap* antar proyektor, *S-curve soft-edge blending*, jahitan seam dinding-lantai | **Ya** |
| `complex-stepped-rotunda.obj` | `packages/core/test/fixtures/complex-stepped-rotunda.obj` | Rotunda bertingkat + apse lengkung faset + 2 pilar (`14×12×5.5 m`) | `.obj` | `1:1 m`, `Y-up` | Geometri bertingkat (`SteppedDais`), multi-segmen `ApseWall`, oklusi pilar `KOLOM_North/South`, *13-pt lens view* & fotometri | **Ya** |

## 3. Staging Public Asset Caveat (`WAHANA_1.fbx`)
- `data/magic-splash/WAHANA_1.fbx` dan `data/magic-splash/assets/*` yang saat ini ikut ter-copy ke `veldlux-staging` adalah aset proyek internal **tanpa file lisensi terbuka**.
- Status: **Staging/Internal Testing Only** — tidak boleh diklaim sebagai aset berlisensi terbuka atau dibundel ke paket distribusi publik eksternal tanpa izin terpisah dari pemilik aset.
