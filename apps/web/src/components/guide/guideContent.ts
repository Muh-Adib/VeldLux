/**
 * In-app user guide content (Bahasa Indonesia).
 *
 * Every number here comes from the repo's verified sources — do not add new figures without a source:
 * - DMX & power: packages/core/src/productionRig.ts + docs/research/dmx-power-production.md
 * - LED Wall: packages/core/src/ledWall.ts, packages/core/src/catalogs/ledWall.ts + docs/research/led-wall-system.md
 * - Warning categories: packages/core/src/qualityWarnings.ts
 * - Shortcuts: apps/web/src/App.tsx keyboard handler
 * docs/USER-GUIDE.md mirrors this content; keep both in sync.
 */
export interface GuideTopic {
  id: string;
  title: string;
  category: 'Konsep' | 'Alur Kerja' | 'Aturan Produksi' | 'Peringatan' | 'Pintasan';
  summary: string;
  content: string;
  tags: string[];
}

export const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: 'intro-overview',
    title: 'Apa itu PrismLux Studio',
    category: 'Konsep',
    summary: 'Simulator produksi 1:1 untuk proyeksi, LED Wall, lampu DMX, audio, dan power.',
    tags: ['intro', 'konsep', 'simulator'],
    content: `
PrismLux Studio merencanakan produksi show sebelum alat datang ke lokasi.

- Venue diukur dalam meter nyata (skala 1:1).
- Setiap perangkat memakai spesifikasi dari datasheet pabrik. Nilai tanpa sumber ditandai **estimasi**.
- Kabel sinyal dan kabel power adalah objek nyata. Aplikasi memeriksa aturan produksi dan memberi peringatan bila ada yang melanggar.
- Hasil akhirnya paket handoff untuk tim lapangan: rider, denah, BOM, dan daftar kabel.
    `.trim(),
  },
  {
    id: 'device-categories',
    title: 'Lima kategori perangkat',
    category: 'Konsep',
    summary: 'Display, Lighting, Atmosphere, Audio, Control & Power.',
    tags: ['kategori', 'display', 'lighting', 'atmosphere', 'audio', 'control', 'power', 'led', 'dmx'],
    content: `
Setiap item di daftar objek masuk ke satu kategori.

1. **Display**: Projector dan LED Wall.
   - **LED Wall** tersusun dari **LED Panel** (kabinet LED), misalnya Absen PL Series V10, dan digerakkan oleh **LED processor**, misalnya NovaStar MCTRL4K atau Brompton Tessera SX40 + XD.
   - LED Panel adalah modul layar, bukan lampu.
2. **Lighting**: LED PAR, wash, moving head. Contoh di katalog: Chauvet SlimPAR Q12 BT, Chauvet Rogue R2X Wash, Robe Robin LEDBeam 150.
3. **Atmosphere**: fog dan hazer. Contoh: Look Solutions Unique 2.1, MDG ATMe.
4. **Audio**: speaker. Contoh: QSC K12.2.
5. **Control & Power**: konsol lighting (MA Lighting grandMA3, ChamSys MagicQ MQ80), node DMX (ENTTEC ODE MK3), splitter DMX (ENTTEC D-SPLIT), dimmer pack (Chauvet DMX-4), dan power distro.
    `.trim(),
  },
  {
    id: 'workflow-playdock',
    title: 'Alur kerja dari venue sampai handoff',
    category: 'Alur Kerja',
    summary: 'Urutan kerja yang disarankan, mengikuti Play Dock.',
    tags: ['alur', 'workflow', 'play dock', 'venue', 'kalibrasi', 'handoff'],
    content: `
1. **Venue**: impor model 3D (FBX, GLB, OBJ) atau denah (PNG, JPG, PDF, DXF). Tanpa model, pakai **Draw Floor** untuk menggambar lantai.
2. **Kalibrasi skala**: pakai **Calibrate**. Klik dua titik dan isi jarak nyatanya, atau isi satu dimensi nyata. Periksa ukuran W×D×H yang tampil.
3. **Projector**: tambah projector dari katalog, tempatkan, lalu arahkan dengan **Aim (T)**.
4. **LED Wall**: pilih kabinet, jumlah kolom × baris, processor, dan sumber video (komputer atau media server).
5. **Lighting dan Atmosphere**: tambah lampu dari katalog, lalu pilih mode DMX.
6. **Kontrol DMX**: tambah konsol atau node. Jalankan **Auto-patch** untuk alamat dan **Auto-chain** untuk kabel. Pasang terminator di ujung setiap rantai.
7. **Power**: tambah power distro, hubungkan setiap perangkat ke sirkuit, dan cek beban arusnya.
8. **Periksa peringatan**: perbaiki semua error sebelum handoff.
9. **Handoff**: ekspor rider, denah, BOM, dan paket ZIP.
    `.trim(),
  },
  {
    id: 'rules-dmx',
    title: 'Aturan DMX',
    category: 'Aturan Produksi',
    summary: '512 slot per universe, 32 unit load per segmen, terminator, tanpa Y-split.',
    tags: ['dmx', 'universe', 'terminator', 'splitter', 'patch', 'kabel'],
    content: `
DMX dikirim lewat kabel. Rantainya berjalan dari port konsol atau node ke DMX IN lampu pertama, lalu dari DMX THRU ke lampu berikutnya.

- **Universe**: 512 slot. Alamat lampu = alamat awal + jumlah channel mode DMX-nya. Alamat tidak boleh tumpang tindih.
- **Segmen**: maksimal 32 unit load. Dalam praktik sekitar 30 perangkat, karena pengirim dan terminator ikut dihitung. Aplikasi memberi peringatan saat mendekati batas.
- **Panjang**: sekitar 300 m per segmen. Angka ini praktik vendor, bukan teks standar ANSI E1.11 (teks standarnya tidak bisa dibuka saat riset).
- **Terminator**: resistor 120 Ω di DMX THRU perangkat terakhir.
- **Tanpa Y-split**: satu port hanya ke satu kabel. Untuk bercabang, pakai **splitter opto-isolated**. Setiap output splitter memulai segmen baru.
- **Auto-patch** tidak menimpa alamat yang Anda isi manual.

Sumber: docs/research/dmx-power-production.md.
    `.trim(),
  },
  {
    id: 'rules-power',
    title: 'Aturan power',
    category: 'Aturan Produksi',
    summary: 'Beban sirkuit, link-through dari datasheet, rating konektor.',
    tags: ['power', 'distro', 'mcb', 'sirkuit', 'powercon', 'ampere', 'fasa'],
    content: `
Power mengalir dari sirkuit distro ke power IN perangkat, lalu dari power OUT (powerCON TRUE1, IEC, dan lainnya) ke perangkat berikutnya.

- **Tegangan default**: 220 V (PLN). Bisa diubah di pengaturan listrik proyek.
- **Beban sirkuit**: jumlah arus semua perangkat di rantai, dibandingkan dengan 80% rating MCB. Faktor 80% adalah kebijakan proyek (estimasi), bukan angka standar.
- **Link-through**: jumlah perangkat per rantai mengikuti datasheet pada tegangan proyek. Contoh: Chauvet Rogue R2X Wash maksimal 8 unit pada 230 V. Bila datasheet tidak menyebutkan, aplikasi memberi tanda belum terverifikasi.
- **Konektor**: arus rantai tidak boleh melebihi rating konektor atau kabel dari katalog.
- **Fasa**: distro 3 fasa menghitung beban per fasa (L1, L2, L3).
    `.trim(),
  },
  {
    id: 'rules-led-wall',
    title: 'Aturan LED Wall',
    category: 'Aturan Produksi',
    summary: 'Kapasitas piksel per port, rantai data serpentine, power per sirkuit, berat rigging.',
    tags: ['led wall', 'led panel', 'kabinet', 'processor', 'port', 'serpentine', 'rigging', 'novastar', 'brompton'],
    content: `
Rantai sinyal: komputer/media server → kabel video (HDMI, DP, atau SDI) → LED processor → port data Ethernet → rantai kabinet (serpentine) → kabinet terakhir.

- **Kapasitas port**: NovaStar MCTRL4K memuat 650.000 piksel per port untuk sumber 8-bit dan 320.000 untuk 10/12-bit, dengan 16 port. Kabinet dibagi ke port agar tidak melebihi batas ini.
- **Kabel data**: tembaga 1G dari port ke kabinet pertama dihitung 100 m. Angka ini **estimasi**, belum diverifikasi dari teks IEEE. Trunk Brompton SX40 → XD: Cat6A ≤ 60 m, Cat5e ≤ 30 m, fiber ≤ 2 km (datasheet Brompton).
- **Input processor**: resolusi total wall tidak boleh melebihi kemampuan input processor.
- **Power**: kabinet dirantai per sirkuit. Arus dihitung dari daya kabinet.
- **Rigging**: jumlah kabinet per kolom tidak boleh melebihi "max rigging qty" dari datasheet. Berat total ikut dihitung.

Sumber: docs/research/led-wall-system.md.
    `.trim(),
  },
  {
    id: 'warnings-guide',
    title: 'Arti peringatan dan cara memperbaikinya',
    category: 'Peringatan',
    summary: 'Kategori peringatan DMX, power, LED Wall, kabel, optik, dan sumber data.',
    tags: ['peringatan', 'warning', 'error', 'qc', 'perbaikan'],
    content: `
- **dmx**: alamat tumpang tindih, universe lewat 512, segmen terlalu penuh atau terlalu panjang, terminator hilang atau di tengah rantai, Y-split, loop, atau lampu belum terhubung. Perbaiki dengan Auto-patch, Auto-chain, atau splitter.
- **power**: sirkuit atau fasa lewat batas, konektor lewat rating, rantai melebihi link-through, perangkat belum mendapat power, atau satu perangkat diberi dua sumber. Pindahkan sebagian perangkat ke sirkuit lain atau mulai rantai baru dari distro.
- **led-wall**: port data kelebihan piksel, kabel data/trunk/input terlalu panjang, resolusi input terlalu besar, rantai power lewat rating, atau kolom kabinet lewat batas rigging. Tambah port atau processor, perpendek kabel, atau bagi wall.
- **cable-over-spec**: kabel video lebih panjang dari batasnya untuk resolusi itu. Pakai kabel aktif, fiber, atau extender HDBaseT.
- **pixel-retention**: keystone memotong terlalu banyak piksel. Kurangi sudut miring atau ganti lensa.
- **blend-tech-mix**: projector dengan teknologi berbeda di satu grup blend. Samakan modelnya.
- **unresolved-spec**: perangkat belum punya spesifikasi katalog. Pilih model nyata.
- **single-source** / **stale-quote**: harga hanya dari satu toko atau sudah lama. Cek ulang harga sebelum dipakai.
    `.trim(),
  },
  {
    id: 'shortcuts',
    title: 'Pintasan keyboard',
    category: 'Pintasan',
    summary: 'Kamera, gizmo, simpan, undo, dan bantuan.',
    tags: ['shortcut', 'keyboard', 'kamera', 'gizmo', 'f1'],
    content: `
- **F1**: buka atau tutup Bantuan.
- **Ctrl/Cmd+Z**: undo. **Ctrl/Cmd+Shift+Z**: redo.
- **Ctrl/Cmd+S**: simpan. **Ctrl/Cmd+Shift+S**: simpan sebagai.
- **Shift+1**: workspace Design (bisa edit). **Shift+2**: workspace Simulate (edit dikunci).
- **1–0**: kamera. 1 Free 3D, 2 atas, 3 depan, 4 kanan, 5 kiri, 6 belakang, 7 drone, 8 walkthrough 1,65 m, 9 lensa projector, 0 potongan.
- **V**: drone on/off. **P**: lensa projector. **F**: fokus ke objek terpilih.
- **G**: geser. **R**: putar. **T**: aim ke permukaan.
- **[** / **]**: projector sebelum/berikutnya. **I**: buka Inspector.
- **Delete** / **Backspace**: hapus item terpilih (bisa di-undo).
- **Shift+\`**: buka/tutup Play Dock.
- **Esc**: tutup dialog.
    `.trim(),
  },
];
