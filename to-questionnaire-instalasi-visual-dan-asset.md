# Kuesioner Kebutuhan Instalasi Visual, Peralatan & Asset Management VeldLux 2.0 (Terisi)

**Purpose:** Menyamakan standar spesifikasi instalasi lapangan, format dokumen teknis (Tech Rider), pencatatan peralatan departemen visual (proyektor, lensa, lampu LED, smoke/fog, LED screen), dan alur asset management/urutan video sebelum tim mulai mengerjakan Work Package WP-1 s/d WP-6.

**Perspektif Responden:** Technical Lead, Visual Designer, Operator AV, dan Product Owner.  
**Basis Pengisian:**
1. **Data faktual:** Spesifikasi perangkat nyata, standar industri audiovisual, dan studi kasus yang dapat diverifikasi.
2. **Rekomendasi engineering:** Parameter, struktur data, dan batas awal yang disarankan untuk implementasi VeldLux 2.0.
3. **Validasi lapangan:** Ketentuan yang wajib dikonfirmasi ulang berdasarkan kondisi venue, inventaris rental aktual, dan pengukuran langsung.

> [!NOTE]
> Data inventaris internal dan riwayat pertunjukan aktual tim belum tersedia pada dokumen ini; seluruh angka preset awal merupakan rekomendasi engineering yang masih memerlukan validasi lapangan sebelum dikunci menjadi standar produksi final.

---

## 1. Kebutuhan Spesifikasi Instalasi & Format Dokumen Lapangan

### 1.1 Format dokumen apa yang paling siap dipakai kru saat eksekusi instalasi di lapangan?

VeldLux perlu menghasilkan **satu paket dokumen instalasi** dari satu sumber data proyek yang sama (single source of truth) agar perubahan posisi, lensa, atau perangkat tidak menimbulkan perbedaan antara denah dan equipment list:

| Format | Kebutuhan | Prioritas |
|---|---|---|
| **PDF Tech Rider (A4)** | Dokumen resmi instalasi, spesifikasi, dan persetujuan | **P0** |
| **PDF Denah 2D Berskala (A3)** | Penempatan perangkat, ukuran, koordinat, elevasi, section view | **P0** |
| **XLSX** | Equipment list, DMX patch list, power distribution | **P0** |
| **CSV** | Integrasi ERP, inventory, dan software eksternal | **P0** |
| **ZIP Project Package** | Distribusi dokumen dan aset untuk kerja full offline | **P0** |
| **Markdown** | Dokumentasi teknis dan integrasi AI/MCP | **P1** |
| **DXF** | Pertukaran denah dengan software CAD | **P1** |
| **MVR** | Pertukaran scene dengan software lighting | **P1** |
| **SVG** | Denah vektor untuk dokumentasi | **P1** |

**Isi minimum paket dokumen lapangan:**
- Cover, nama proyek, venue, tanggal, nomor revisi, skala, satuan, legenda, PIC, dan status persetujuan.
- Equipment list dan Bill of Materials (BOM).
- Floor plan, front elevation, side elevation, dan section view.
- Koordinat perangkat dan titik rigging.
- Projection coverage dan throw distance.
- Wiring diagram, video signal flow, dan network topology.
- Power distribution dan DMX patch list.
- LED wall cabinet layout dan pixel map.
- Show cue sheet dan rundown.
- Checklist instalasi, kalibrasi, testing, dan sign-off.

### 1.2 Titik nol `(0, 0, 0)` dan datum pengukuran apa yang biasa dipakai kru rigging di venue?

VeldLux harus mendukung **custom datum** sesuai jenis proyek:
- **Konvensi default panggung (dokumen/rigging):**
  - `Origin (0,0,0)`: Tengah sisi depan panggung pada elevasi lantai panggung.
  - `X+` / `X-`: Kanan / Kiri dari perspektif audiens.
  - `Y+` / `Y-`: Menuju belakang panggung / Menuju audiens (FOH).
  - `Z+` / `Z-`: Vertikal ke atas / Di bawah elevasi datum.
- **Instalasi permanen / museum / arsitektural:** dapat menggunakan pojok bangunan, grid kolom, atau benchmark survei.
- **Kemampuan wajib:**
  - World coordinate vs local coordinate, serta custom pivot/origin.
  - Elevasi lantai venue dan lantai panggung terpisah.
  - Titik referensi fisik yang dapat dikenali kru, penguncian datum setelah desain disetujui, serta konversi koordinat otomatis saat impor CAD/3D (catatan: engine internal VeldLux menggunakan `Y-up` meter dengan presisi minimal milimeter, sedangkan dokumen/tampilan mendukung `m`, `cm`, `mm`, dan transformasi datum panggung).

### 1.3 Data teknis apa saja yang wajib ada di setiap baris perangkat?

**Atribut umum seluruh perangkat:**
- **Identitas:** Device ID, nama, kategori, merek, model.
- **Inventaris:** Serial number, asset ID, vendor, jumlah.
- **Penempatan & Orientasi:** `X, Y, Z`, zone, mounting point, `pitch, yaw, roll`, titik target.
- **Dimensi & Rigging:** Width, height, depth, berat, bracket, mounting method, rigging point.
- **Kelistrikan:** Volt, watt maksimum, ampere, phase, circuit ID.
- **Kontrol & Network:** DMX universe (512 alamat/universe dengan validasi overlap berbasis channel count), address, channel mode; IP, subnet, VLAN, switch ID, port.
- **Video, Instalasi & Operasional:** Input, output, signal type, resolusi, refresh rate; kabel, panjang kabel, akses maintenance; PIC, status, catatan, hasil QC.

**Atribut khusus per jenis perangkat:**
- **Proyektor:** Lens ID, lumen, throw ratio, throw distance, lens shift, surface target.
- **Lighting:** Beam angle, field angle, fixture mode, pan/tilt, focus target.
- **LED Screen:** Pixel pitch, cabinet layout, processor, receiving card, pixel map.
- **Fog/Haze:** Fluid, output level, arah nozzle, warm-up time.
- **Media Server:** Output GPU, codec, storage, sinkronisasi.
- **Truss:** Tipe, panjang, berat, konfigurasi, referensi load table.

> Field yang tidak relevan wajib bernilai `Not Applicable`, sedangkan spesifikasi yang belum diketahui bernilai `Unknown` (bukan angka `0`).

---

## 2. Pencatatan Peralatan Departemen Visual

### 2.1 Merek dan seri proyektor serta lensa apa saja yang wajib tersedia di katalog bawaan?

- **Prioritas P0 (pasar Indonesia & rental umum):**
  - **Epson EB-PU2220B** (20.000 lm, 3LCD laser, WUXGA + 4K Enhancement) & keluarga `EB-PU1000/2000/2100/2200`, `L-series`.
  - **Panasonic PT-RZ120** (12.000 lm, WUXGA, 1-chip DLP) & **PT-RQ25K** (20.000 lm ISO/ANSI, 4K `3840×2400`), serta keluarga `PT-RZ970/990/21K`, `RQ32K/35K`.
- **Prioritas P1 (touring, large-scale mapping, rental premium):**
  - **Barco UDM-4K22** (21.000 lm, 4K UHD) & keluarga `G-series`, `UDM`, `UDX`, `F-series`.
  - **Christie Griffyn 4K35-RGB** (36.500 ISO / 32.500 ANSI lm, native `4096×2160`) & keluarga `Boxer`, `M 4K RGB`.
  - Kandidat perluasan: BenQ `LU-series`, Optoma `ZU-series`, NEC/Sharp `PA/PX-series`, Digital Projection `TITAN/M-Vision`.
- **Lensa nyata yang perlu didukung:** Epson `ELPLX02S` (UST) & Middle Throw Zoom (`1.57–2.56:1`), Panasonic `ET-D3LEU100` (`0.397:1`) & `ET-D3LES`, Barco `TLD+` (`1.49–2.03:1`), Christie `ILS4` (`0.72:1` / `0.9:1`).
- **Wajib sejak P0:** Fitur **Custom Projector** dan **Custom Lens**.

### 2.2 Detail spesifikasi lensa dan unit apa yang wajib tercatat untuk setiap proyektor?

- **`Projector Profile` dan `Lens Profile` wajib dipisahkan** dengan relasi kompatibilitas **many-to-many**, karena throw ratio dan batas shift berubah mengikuti imaging chip / aspect ratio.
- **Projector Profile:** Manufacturer, model, light source, imaging technology (`3LCD`/`DLP`/`LCOS`), native imager resolution, effective output resolution, native aspect ratio, rated brightness + measurement standard (`ISO`/`ANSI`/`Center`), max power (`W`/`VA`), input voltage, physical dimensions (`mm`), weight (`kg`), mounting orientation limits, lens mount local coordinate, ventilation clearance (`mm`/sisi), laser risk group, operating temp/humidity, interfaces, source document URL & revision.
- **Lens Profile:** Lens model & part number, compatible projector models, min/max throw ratio, throw-distance formula (khususnya untuk UST/folded optics yang memerlukan titik acuan optik & offset fisik), min/max image size (`m`), V-Shift / H-Shift `%` & lens shift envelope (kombinasi X/Y), optical zoom, focal length (`mm`), aperture (`F-number`), type (`Fixed`/`Zoom`/`UST`), optical offset (`mm`/`%`), lens mesh/bounding box, lens weight (`kg`), orientation restrictions, light transmission factor.

### 2.3 Jenis lampu LED pertunjukan apa saja yang wajib bisa ditempatkan dan disimulasikan?

- **Kategori wajib:** `Moving Head Spot / Profile` (gobo, iris, zoom, focus, framing shutter, pan/tilt, dimmer), `Moving Head Wash` (RGBW, zoom, pixel mapping), `Moving Head Beam / Hybrid` (narrow beam, prism, gobo, volumetric beam), `LED PAR / Fresnel`, `LED Bar / Batten / Cyc / Flood`, dan `Strobe / Blinder` (dengan peringatan efek fotosensitif).
- **Prioritas parameter:**
  - **P0:** Beam angle, field angle, pan/tilt + limit, intensity/dimmer, RGB/RGBW/CMY + CCT, DMX channel mode, photometric intensity (`candela`).
  - **P1:** IES/LDT photometric profile, gobo & prism, framing shutter, pixel mapping per emitter, volumetric beam.
- **Interoperabilitas:** Mendukung impor/ekspor **GDTF** dan **MVR**.

### 2.4 Bagaimana kebutuhan pencatatan dan simulasi Smoke / Fog / Haze?

- Membedakan tiga perilaku atmosfer: **Fog** (tebal terkonsentrasi), **Haze** (partikel merata untuk memperlihatkan beam), dan **Low Fog** (kabut rendah di dekat lantai). Contoh katalog: CHAUVET `Amhaze Stadium`, Rosco `V-Hazer`, Antari `Z/HZ/F-series`, Look Solutions `Unique 2.1`, MDG `ATMe/theONE`.
- **Field data:** machine type, fluid type, SDS, kapasitas tangki, konsumsi cairan, warm-up time, output rate, fan speed, posisi & arah nozzle, daya maksimum, DMX patch, cue, batas pengoperasian, serta catatan keselamatan venue (izin pengelola, ventilasi, detektor kebakaran, jalur evakuasi, rujukan ANSI E1.5 & ANSI E1.23-2023).
- **Tahap simulasi:** **P0** (posisi, dimensi, arah nozzle, area penyebaran, cue) → **P1** (visualisasi volumetrik, density, airflow, dissipation) → **P2** (atenuasi cahaya Beer–Lambert $T = e^{-\beta d}$ berbasis data kalibrasi nyata).

### 2.5 Spesifikasi apa saja yang perlu dicatat untuk LED Screen / LED Wall?

- **Struktur hierarki modular:** `LED Wall → Cabinet Array → Cabinet → LED Module + Receiving Card + Power Supply + Processor/Sender + Signal/Power Distribution + Rigging Structure`.
- **Field wajib:** Manufacturer, model, cabinet ID; cabinet `W×H×D`, berat, jumlah cabinet; pixel pitch, cabinet resolution, total resolution; brightness (`nit`), viewing angle, grayscale; refresh rate, scan ratio, bit depth; max/avg power, tegangan; processor model, output port, kapasitas piksel; receiving card, cabinet addressing, data chain; IP rating, suhu operasional; hanging/stacking, curve angle, load limits; front/rear service access; canvas/surface/output mapping.
- **Katalog awal:** ROE Visual (mis. `Black Pearl BP2V2` 2.84 mm, 500×500×90 mm, 176×176 px, 1.500 nit, 7.680 Hz, 9.35 kg, 190 W max / 95 W avg), Absen, Unilumin, INFiLED, dan Custom Cabinet (indoor, outdoor, curved, transparent, LED floor).
- Dilengkapi **kalkulator konfigurasi LED Wall** (resolusi native, luas `m²`, total berat cabinet, daya max/avg).

---

## 3. Penempatan Perangkat, Kalibrasi & Kondisi Venue

### 3.1 Berapa jarak aman minimum (`clearance`) yang wajib dijaga?

Tidak menggunakan satu angka tunggal; clearance mengacu pada **spesifikasi tiap perangkat & jenis hambatan** (data produsen + aturan venue selalu mengesampingkan placeholder default):
- **Error (Blokir QC):** Perangkat menabrak struktur, swept volume moving head bertabrakan, projection beam terhalang kolom atau truss, perangkat mengganggu bukaan pintu.
- **Warning (Placeholder perencanaan awal):** Ventilasi proyektor `500 mm` (mis. Epson EB-PU2220B mensyaratkan 20 cm dekat dinding, model lain 50 cm di area ventilasi), akses maintenance `600 mm`, ruang kabel/konektor `150 mm`.
- **Mandatory review:** Jalur evakuasi, jarak lampu ke material mudah terbakar, jarak paparan optik proyektor laser.
- **Collision Engine** harus membedakan: `physical collision`, `ventilation collision`, `maintenance collision`, `optical occlusion`, `door swing`, dan `moving fixture collision`.

### 3.2 Kapan membutuhkan `Output quads` atau `Mesh Grid Warp` dibanding `Shared Canvas`?

Ketiganya wajib didukung dengan hasil kalibrasi **tersimpan terpisah dari file video** agar konten dapat diganti tanpa mengulang warping:
- **P0:** `Shared Canvas`, multi-output mapping, independent `Output quads` (slices), four-corner warp, polygon masking, edge blending + gamma, preset kalibrasi, undo/redo, test pattern, black-level compensation, export/import mapping.
- **P1:** `Mesh Grid Warp` (3×3 hingga configurable), curved surface mapping.
- **P2:** Camera-based auto calibration.

### 3.3 Berapa target minimal kecerahan (`lux` / `nit`) dan batas ambient light?

Menggunakan pendekatan **system contrast ratio** (referensi AVIXA: 15:1 Basic Decision Making, 50:1 Analytical Decision Making) dan persamaan fotometri $E = \frac{\Phi \times \eta}{A}$ serta $L = \frac{E \times \rho}{\pi}$:
- **Preset proyeksi (estimasi desain):** Blackbox/immersive gelap (`100–250 lux`, ambient `≤ 5 lux`), Museum/indoor terkontrol (`200–400 lux`, ambient `≤ 10 lux`), Mapping outdoor malam (`150–400 lux`, ambient `≤ 10 lux`), Ballroom/corporate (`300–800 lux`, ambient `≤ 30 lux`), Exhibition terang (`500–1.000+ lux`, sesuai target kontras).
- **Preset LED screen:** Immersive indoor gelap (`100–300 nit`), Ballroom/indoor event (`300–800 nit`), Exhibition indoor terang (`600–1.500 nit`), Outdoor malam (`300–1.000 nit`), Outdoor siang (`3.000–5.000+ nit`).
- **Heatmap** membedakan kontribusi proyektor, lampu panggung, ambient light, shadow/occlusion, overlap, dan reflektansi material, serta memisahkan **hasil estimasi** vs **hasil pengukuran aktual**.

---

## 4. Asset Management, Urutan Video & Penyimpanan Cloud

### 4.1 Struktur penamaan, format file, dan resolusi standar aset visual

- Relasi database wajib menggunakan **UUID / ID permanen** (nama file untuk operator), dengan struktur folder terstandar (`01_VENUE` s/d `10_ARCHIVE`) dan konvensi `PROJECT_SURFACE_CUE_ASSET_RES_FPS_VERSION_STATUS.ext`.
- **Format wajib:** Video preview (`MP4 H.264`, `WebM`, `H.265`), master (`MOV ProRes`, image sequence), playback (`MP4`, `MOV`, serta `HAP`/`DXV`/`NotchLC` via adapter/proxy), transparan (`WebM alpha`, `ProRes 4444`, `PNG sequence`), gambar (`PNG`, `JPG`, `WebP`, `TIFF`, `EXR`), vektor (`SVG`, `PDF`), audio (`WAV`, `MP3`, `FLAC`, `AAC`), 3D (`GLB/glTF`, `OBJ`, `FBX`), CAD (`DXF`, `DWG` via konversi), BIM (`IFC`), fixture (`GDTF`, `IES`, `LDT`), scene (`MVR`, JSON), dokumen (`PDF`, `MD`, `XLSX`, `CSV`).
- **Resolusi & FPS:** `1920×1080`, `1920×1200` (WUXGA), `3840×2160`, `4096×2160`, `3840×2400`, `7680×2160`, serta custom resolution (LED wall). Frame rate configurable: `23.976`, `24`, `25`, `29.97`, `30` (default), `50`, `59.94`, `60` fps.
- **Versioning:** Asset asli tidak boleh ditimpa; versi lama tetap dapat di-pin oleh cue tertentu setelah show dikunci, lengkap dengan checksum `SHA-256` dan status ketersediaan (`local cached`, `cloud synced`, `missing`, `corrupted`).

### 4.2 Pengaturan urutan pemutaran video (Show Timeline & Cues)

- **Tiga mode operasional:** Playlist (berurutan/loop/standby), Cue-based playback (manual mengikuti show caller), dan Timeline/Timecode (sinkronisasi video, audio, lighting, haze).
- **Atribut cue:** Cue ID, nama, sequence number, asset version ID, surface/output ID, start/end time, in/out point, durasi, transition (`cut`/`fade`/`dissolve`), trigger (`manual`/`auto`/`timecode`/`OSC`/`MIDI`), loop mode (`once`/`loop`/`hold last frame`), preload, fallback asset, status (`draft`/`tested`/`approved`/`locked`).
- **Kontrol operator:** `GO`, `Standby`, `Pause`, `Resume`, `Next/Previous Cue`, `Jump to Cue`, `Seek`, `Blackout`, `Emergency Fallback`, `Manual Override`.
- **Sinkronisasi:** Memisahkan fungsi SMPTE LTC/MTC (posisi waktu), Genlock/Frame lock (timing frame antaroutput), OSC/MIDI (trigger), Art-Net/sACN (lighting), dan NTP/PTP (clock jaringan).

### 4.3 Mode Full Offline & Hak Akses Link Share

- **Full Offline adalah kebutuhan P0:** Playback dan mapping harus berjalan penuh secara lokal tanpa ketergantungan internet/token/layanan cloud. Cloud berfungsi untuk kolaborasi, object storage, version history, dan distribusi.
- **Storage:** Autosave lokal, resumable upload, checksum verification, offline sync queue, conflict resolution, local asset relinking, project package export/import, dan show-ready snapshot. Untuk show kritis/video besar direkomendasikan runtime lokal/filesystem di luar batas cache browser.
- **Link Share:** Privat secara default (expiration, revoke, password opsional, komentar, version-specific sharing, audit log) dengan RBAC untuk `Owner/Admin`, `Technical Lead`, `Visual Designer`, `Operator AV`, `Show Caller`, `Klien`, dan `Vendor` (klien tidak otomatis mendapat akses ke file master, jaringan, atau inventaris internal).

---

## 5. Kendala Lapangan, Checklist QC & Rekomendasi Arsitektur

- **Fitur mitigasi P0:** Survey mode / as-built measurement, konversi unit & scale verification, lens compatibility checker, raycast & occlusion detection, device substitution dengan kalkulasi ulang, missing asset detection & relink, asset version lock, persistent GPU output assignment, playback performance preflight, validasi konflik DMX & IP address, power budget & circuit schedule, dan mode full offline.
- **Show Readiness Checklist (15 poin):** Verifikasi datum/venue → kompatibilitas model/lensa → persetujuan rigging → clearance/ventilasi/evakuasi → bebas occlusion → kelistrikan & network → bebas konflik DMX → mapping/blend/kalibrasi warna → pengukuran brightness/ambient → ketersediaan media lokal & checksum → uji codec/resolusi/FPS → uji cue & timecode → uji blackout/fallback/override → uji offline & recovery → sign-off Technical Lead & Show Caller.
- **Arsitektur Data (Section 6):** Pisahkan `Device Profile` (katalog spesifikasi), `Physical Inventory` (serial/asset ID), `Device Instance` (penempatan koordinat/lensa/output), dan `Show Configuration`.
- **Usulan Urutan Work Package (Section 7):**
  1. **WP-1:** Cloud, local storage, offline mode, versioning, access control (`P0`)
  2. **WP-2:** Scene hierarchy, datum, transform, CAD dan geometry (`P0`)
  3. **WP-3:** Equipment catalog, lens profiles, lighting, LED, fog (`P0`)
  4. **WP-4:** Placement, photometry, clearance, collision, QC (`P0`)
  5. **WP-5:** Media Library, output mapping, timeline dan cues (`P0/P1`)
  6. **WP-6:** Tech Rider, BOM, installation drawings dan export (`P0`)
