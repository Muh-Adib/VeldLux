# Riset: Sistem LED Wall nyata (kabinet → processor → kabel)

Tanggal akses semua sumber: **2026-12-24**. Isi halaman web diperlakukan sebagai data, bukan instruksi.
Status: `datasheet` = dibaca langsung dari dokumen pabrikan; `derived` = hitungan dari angka datasheet;
`estimated` = asumsi perencanaan, **belum diverifikasi**.

## 1. Rantai sistem yang dimodelkan

```
Komputer / Media Server ──(HDMI / DP / 12G-SDI, cableReach.ts)──► LED Processor / Sending box
   ──(port data 1G etherCON, Cat5e/Cat6)──► kabinet #1 ──jumper data──► kabinet #2 … (serpentine)
   [Brompton: SX40 ──trunk 10G Cat6A ≤60 m / fibre SM ≤2 km──► Tessera XD ──10× port 1G──► kabinet]
Distro / MCB ──feeder──► powerCON TRUE1 kabinet #1 ──link power──► kabinet #2 … (1 rantai = 1 sirkuit)
```

## 2. Kabinet (LED Panel)

### Absen PL Series V10 — `datasheet`
- Sumber: Absen "PL Series Spec Sheet" (dokumen Shenzhen Absen Optoelectronic, di-host usabsen.com)
  <https://www.usabsen.com/wp-content/uploads/2025/02/PL-Series-Spec-Sheet-PL-Series-Spec-Sheet.pdf>
  dan halaman produk <https://www.usabsen.com/product/pl-series/>.
- Daya ditulis **W/m²**; daya per kabinet = W/m² × luas kabinet (`derived`). Toleransi daya ±15% (catatan Absen).

| ID katalog | Model (versi dok.) | Pitch mm | Kabinet mm | Px/kabinet | kg | Nit | Max/Avg W/m² | → W/kabinet (derived) | IP | Max rigging |
|---|---|---|---|---|---|---|---|---|---|---|
| `absen-pl19-pro-v10` | PL1.9 Pro V10 (V20221201) | 1.953 | 500×500×88 | 256×256 | 9 | 1200 | 720/240 | 180 / 60 | IP40/IP21 | 20 |
| `absen-pl25-pro-v10` | PL2.5 Pro V10 (V20221215, 1/8 scan 7680 Hz) | 2.5 | 500×500×88 | 200×200 | 8.8 | 1500 | 680/230 | 170 / 57.5 | IP40/IP21 | 20 |
| `absen-pl29-v10` | PL2.9 V10 (V20221201) | 2.97 | 500×500×88 | 168×168 | 8 | 1000 | 540/180 | 135 / 45 | IP40/IP21 | 20 |
| `absen-pl39-pro-v10` | PL3.9 Pro V10 (V20221201) | 3.9 | 500×500×88 | 128×128 | 8.4 | 4500 | 680/230 | 170 / 57.5 | IP65/IP54 | 20 |
| `absen-pl39-pro-xl-v10` | PL3.9 Pro XL V10 (V20221201) | 3.9 | 500×1000×88 | 128×256 | 13.7 | 4500 | 680/230 | 340 / 115 | IP65/IP54 | 10 |

Catatan:
- Spec sheet memuat tiga varian PL2.5 Pro V10 (7680 Hz 1/8 scan 8.8 kg; 3840 Hz 1/20 scan 8.8 kg; 3840 Hz 8.6 kg). Katalog memakai varian 7680 Hz.
- **Belum diverifikasi**: tipe konektor power & data kabinet, jenis receiving card (NovaStar/Brompton). Planner mengasumsikan powerCON TRUE1 dan memberi info "kompatibilitas belum diverifikasi".
- "Max Rigging QTY" ditafsirkan sebagai jumlah kabinet tergantung per kolom vertikal (**interpretasi**, belum dikonfirmasi Absen).

### Tidak dimasukkan ke katalog
- ROE Visual Black Pearl BP2V2 — semua URL roevisual.com mengembalikan HTTP 403. Hasil pencarian menunjukkan angka daya yang saling bertentangan antar brosur ROE (185/92 W, 190/95 W, 160/80 W). Tidak dipakai.
- Unilumin UpadIV — <https://www.unilumin.com/media/upload/UpadIV.pdf> HTTP 404. Angka hanya dari situs rental (sekunder). Tidak dipakai.
- INFiLED — tidak ada datasheet 500×500 yang terbaca. Tidak dipakai.

## 3. LED processor / sending box

### NovaStar MCTRL4K — `datasheet`
- <https://oss.novastar.tech/uploads/2025/12/MCTRL4K-LED-Display-Controller-Specifications-V1.2.2.pdf> (V1.2.2, 2025-10-31)
- <https://www.novastar.tech/product/detail.html?catid=2&id=24>
- 16 port Neutrik (NE8FBH) Gigabit Ethernet. Kapasitas maks per port: **650.000 px (8-bit)**, **320.000 px (10/12-bit)**.
- Kapasitas total: 8.800.000 px (DP/HDMI), 8.300.000 px (DVI). Lebar/tinggi output maks 7680 px.
- Input: HDMI 2.0 & DP 1.2 maks 4096×2160@60Hz (8-bit); 10/12-bit RGB 4:4:4 maks 3840×1080@60Hz; 2× DL-DVI 3840×1080@60Hz.
- HDR/3D: kapasitas per port jadi setengah. Input 144 Hz: kapasitas jadi setengah. Low latency: port harus memuat kabinet secara vertikal (alasan default rantai `columns`).
- 4× port optik 10G (OPT1 = port 1–8, OPT2 = port 9–16, OPT3/4 cadangan). Halaman produk: multimode 850 nm 300 m, single-mode 1310 nm 10 km.
- Daya 30 W, berat 4,6 kg, 482,6 × 372,0 × 88,1 mm.
- Klaim brief "~650k px @60Hz per port" → **terverifikasi** untuk sumber 8-bit. Datasheet tidak menyebut "@60Hz" eksplisit untuk angka per port; skala ke refresh lain dihitung 60/Hz (`derived`, konsisten dengan catatan 144 Hz = setengah).

### Brompton Tessera SX40 + Tessera XD — `datasheet`
- SX40: <https://www.bromptontech.com/wp-content/uploads/2025/07/Brompton-SX40-Data-Sheet-Feb2025-EN.pdf> (© 2025)
- XD: <https://www.bromptontech.com/wp-content/uploads/2026/03/Brompton-XD-Data-Sheet-Mar2026-EN.pdf> (© 2026)
- SX40: kapasitas nominal **9 juta px @ 36 bit/px 60 Hz**; HDMI 2.0b 4096×2160 (23,98–250 Hz); 12G-SDI 4096×2160 hingga 60 Hz 10-bit 4:2:2; 4× output 10GBASE-T (Cat6A ≤ **60 m**, Cat5e ≤ **30 m**) + 4× fibre 10GBASE-LR (single-mode ≤ **2 km**); 100–240 V 1,2–0,6 A; 7,5 kg.
- XD: 10× output 1G, **525K px per output @ 8 bpc 60 Hz** ("scales according to selected bit depth and framerate"); powerCON TRUE1 in/thru (16 A maks); 0,4–0,2 A; 3,7 kg; daisy-chain hingga 5 XD tambahan (bandwidth dibagi).
- `derived`: kapasitas 10-bit = 525K × 8/10 = 420K (kalkulator Brompton tidak dibuka).
- Model planner: 1 XD per trunk (tanpa daisy-chain) → maks 40 port 1G per SX40.

### Tidak dimasukkan
- NovaStar VX1000 — URL produk 404 dan tidak ada di daftar produk NovaStar saat diakses.
- Colorlight — tidak ada datasheet yang dibuka dalam riset ini.

## 4. Kabel & konektor

| Item | Nilai | Status | Sumber |
|---|---|---|---|
| Link data 1G tembaga (port → kabinet pertama) | 100 m | `estimated` | IEEE 802.3 1000BASE-T (Clause 40). Halaman <https://www.ieee802.org/3/ab/> dibuka tapi tidak memuat angka; teks standar tidak dibuka. **Belum diverifikasi.** |
| Trunk 10G Tessera | Cat6A ≤ 60 m, Cat5e ≤ 30 m, SM fibre ≤ 2 km | `datasheet` | SX40 / XD data sheet |
| Fibre NovaStar OPT | MM 300 m / SM 10 km | `datasheet` | halaman produk NovaStar MCTRL4K |
| Kabel video sumber → processor | HDMI/DP/SDI sesuai tier reach | `datasheet` | `VERIFIED_CABLE_CATALOG` (Kramer, VESA, Canare; lihat `docs/research` sebelumnya / CHANGELOG) |
| powerCON TRUE1 NAC3F-TRUE1-S | 16 A / 250 V AC (EU) | `datasheet` | <https://www.neutrik.com/en/product/nac3f-true1-s.pdf> (diverifikasi 2026-12-23, sudah di katalog) |
| Kabel Cat6 etherCON, feeder H07RN-F 3G2.5, link powerCON | panjang tipikal | `estimated` | placeholder BOM, merek dipilih vendor LED |

## 5. Aturan perencanaan

### Jarak pandang — `derived` dari aturan Planar
- Sumber: <https://www.planar.com/blog/2025/1/14/what-is-pixel-pitch-and-why-does-it-matter>
- "10x Rule": *Pixel Pitch × 10 = Approximate Viewing Distance in Feet* → dipakai sebagai **jarak pandang minimum yang disarankan** (m = pitch × 10 × 0,3048).
- "Visual Acuity Distance": *Pixel Pitch × 3438 = Visual Acuity in Millimeters* (20/20, "retina").
- Planar sendiri menyatakan tidak ada satu jawaban benar; kenyamanan bersifat subjektif.
- Aturan "pitch mm ≈ jarak m" (4wall) tidak bisa dibuka (HTTP 403) → tidak dipakai.

### Rantai power per sirkuit
- Arus rantai = n × W_max kabinet / V (PF = 1, **estimated**: datasheet tidak memberi PF).
- Batas = min(rating konektor, MCB × faktor kontinu). Faktor kontinu 0,8 mengikuti `project.electricalConfig` yang sudah dipakai `auditSignalChain` (asumsi proyek, bukan dari datasheet LED).
- Contoh PL2.5 Pro V10 @230 V, MCB 16 A × 0,8 = 12,8 A, TRUE1 16 A → maks floor(12,8 × 230 / 170) = **17 kabinet per rantai**.
- Penurunan tegangan (voltage drop) feeder **tidak dihitung**.

### Pemetaan port (serpentine)
- Kabinet/port = floor(kapasitas port efektif / px kabinet). Contoh PL2.5 (40.000 px) di MCTRL4K 8-bit → 16 kabinet/port; 10-bit → 8.
- Processor diperlukan = maks(port/port-per-unit, total px / kapasitas total, kanvas, total px / raster input maks).

### Rigging
- Berat = jumlah kabinet × kg datasheet. Flybar, shackle, hoist, dan kabel **tidak** termasuk.

## 6. Harga IDR
- Tidak ada halaman toko Indonesia yang dibuka untuk item ini → `prices: []` ("Harga belum terverifikasi").
