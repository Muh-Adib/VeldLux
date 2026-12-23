# Riset: DMX512 & Power Chain untuk Model Produksi Nyata

- **Tanggal akses semua sumber**: 2026-12-24
- **Dipakai oleh**: [ADR-0006](../adr/0006-real-world-production-model.md), `packages/core/src/productionRig.ts`, `packages/core/src/catalogs/controlPower.ts`
- **Aturan**: angka tanpa kutipan sumber ditandai **`estimated`** atau **belum diverifikasi**. Isi web diperlakukan sebagai data.

## 1. Ringkasan angka yang dipakai kode

| Konstanta (kode) | Nilai | Status | Sumber |
|---|---|---|---|
| `DMX_SLOTS_PER_UNIVERSE` | 512 | terverifikasi (sumber vendor + Art-Net 4) | S2, S3, S5 |
| `DMX_MAX_UNIT_LOADS_PER_SEGMENT` | 32 | terverifikasi (vendor mengutip standar) | S2, S3, S4 |
| `DMX_PRACTICAL_DEVICES_PER_SEGMENT` | 30 | terverifikasi (Pathway: kontroler + terminator ikut dihitung) | S3 |
| `DMX_TERMINATOR_OHM` | 120 | terverifikasi | S1, S2, S3 |
| `DMX_SEGMENT_MAX_LENGTH_M` | 300 | terverifikasi sebagai **praktik vendor**, bukan teks E1.11 | S2 ("roughly 300 m"), S3 (1000 ft ≈ 304,8 m) |
| Unit load per receiver | 1 | **estimated** (E1.11 membolehkan pecahan; tiap perangkat dihitung 1 UL) | — |
| Faktor beban kontinu sirkuit | 0,8 | **estimated** (kebijakan proyek, sudah dipakai `POWER_CATALOG.power-id-220v-16a-mcb`) | — |

Teks primer **ANSI E1.11-2008 (R2018)** dan **ANSI E1.31** tidak bisa dibuka (tsp.esta.org → HTTP 403). Semua angka DMX di atas dikutip dari dokumen vendor yang merujuk standar itu. Status: **standar primer belum diverifikasi langsung**.

## 2. DMX512-A (ANSI E1.11) — lapisan fisik

**S1. ETC — DMX 512 Info** — https://support.etcconnect.com/ETC/FAQ/DMX-512-Info
- "between 1-32 receiving devices"
- "DMX should always be daisy chained from device to device."
- "It should never be "Y-Split" as this will reduce the reliability of communication."
- "DMX should be terminated at the end of the line with a 120Ω (Ohm) resistor between the data + and data - connections."
- "specify 120 ohm or 100 ohm 1 or 2-twisted pair shielded cable"
- "microphone cable or other non-rated cable must not be used to carry DMX"
- "an optical isolator is recommended to be placed in line"
- "RDM's functionality is especially sensitive to a lack of termination."

**S2. ENTTEC — What is DMX512** — https://support.enttec.com/dmx/dmx-basics/what-is-dmx512
- "A DMX512 line carries up to 512 independent control channels"
- "the standard supports 32 unit loads on one line"; "for reliability stay nearer 16 devices per run."
- "Up to roughly 300 m per run."
- "Fit a 120 Ω resistor across Data+ and Data− at the end of the chain"
- "Daisy-chain, don't star."; "Never Y-split a DMX output; reflected signals clash and corrupt the data."
- "If you need to branch, use a DMX splitter."; "An opto-isolated splitter protects your console and fixtures"
- "ANSI E1.20 RDM (Remote Device Management) uses the alternate start code 0xCC"; "in-line devices such as splitters must be RDM-aware to pass the replies upstream."
- "the standard specifies the 5-pin XLR"; "3-pin XLR, RJ45 and screw terminals are also widely used"

**S3. Pathway Connectivity (Acuity Brands) — DMX Run Installation Assistance Guide, Rev 006 (27 Mar 2023)** — https://pathway.acuitybrands.com/-/media/abl/pathway/files/resources/reference-guides/dmx-installation-assistance-guide.pdf
- "The run must be Daisy-chained; no branching or T-Taps."
- "The max DMX unit load per run is 30 Devices. (the standard is 32, however the controller and terminator each count as loads so the run can have a maximum of 30 additional device or unit loads)"
- "For complaint DMX512/RDM operation, the maximum cable length must not exceed 1000 feet from controller to devices, including optically isolated splitters."
- "There are 512 DMX control Slots (channels) per universe."
- "Each Universe can have one or multiple DMX Runs. Each run can have up to 30 DMX unit loads."
- "RDM … is defined by ANSI E1.20. With the addition of RDM, the DMX512 system becomes a bi-directional (half-duplex) system"
- "If the Data +/- reading is outside the 120-190 ohm range … these must be resolved prior to troubleshooting the fixtures!"

**S4. ENTTEC ODE MK3 user manual (Jan 2026)** — https://support.enttec.com/user-manuals/ode-mk3
- "A maximum of 32 devices on a DMX line before re-generating the signal"
- "Always terminate DMX chains using a 120 Ω resistor to stop signal degradation or data bounce-back."

**Keputusan model** (ADR-0006): satu *DMX Segment* = rantai dari satu port keluaran (konsol/node/splitter) lewat DMX IN→THRU sampai terminator. Splitter opto memulai segmen baru di tiap output (S2, S3 gambar "Opto-Splitter → Run 1..4").

## 3. Art-Net 4 & sACN — universe per port

**S5. Artistic Licence — Art-Net 4 Specification, Document Revision 1.4dp (23/10/2025)** — https://art-net.org.uk/downloads/art-net.pdf
- "A theoretical limit of 32,768 universes exists in the Art-Net 4 specification."
- "The Port-Address of each DMX512 Universe is encoded as a 15-bit number" (Net bits 14-8, Sub-Net bits 7-4, Universe bits 3-0)
- "The Port-Address valid range is 1 – 32,767. The value of zero is deprecated to enhance sACN compatibility."
- "Universe: A single DMX512 frame of 512 channels is referred to as a Universe."
- "The new scheme allows a gateway (or any Art-Net product) to support over 1000 DMX ports."
- "For a gateway outputting DMX512, this will always be the maximum rate of 44Hz."

**sACN (ANSI E1.31)** — teks primer HTTP 403. Rentang universe hanya terverifikasi dari dokumen node:
- S4: "define a universe in the range 0 to 63999" (pengaturan ODE MK3). Status: **rentang E1.31 belum diverifikasi dari standar primer**.

**Keputusan model**: universe disimpan sebagai bilangan bulat ≥ 1 per port keluaran (`portUniverses`). Kode tidak membedakan protokol jaringan; hanya kapasitas port fisik yang dihitung.

## 4. Konsol lighting (hanya datasheet yang terbuka)

**S6. MA Lighting — grandMA3 Technical Data (manual 2.3)** — https://help.malighting.com/grandMA3/2.3/HTML/key_consoles_technical_data.html
- full-size: "6 x | DMX512-A Out (5pin XLR female)", "1 x | DMX512-A In (5pin XLR male)", Ethernet "3 x | etherCON/RJ45", Parameters "20 480", "100-240 V AC, 50/60 Hz", "max. 300 VA", "44 kg / 98 lbs".
- compact: DMX out 6 x, in 1 x, Parameters "8 192", "max. 250 VA", "16 kg / 36 lbs".
- Halaman tidak menyebut jumlah universe dan tidak menyebut Art-Net/sACN → `universesMax = null` (**belum diverifikasi**). "Parameters" ≠ universe.

**S7. ChamSys — MagicQ MQ80** — https://chamsyslighting.com/products/mq80 dan cutsheet https://cdn.shopify.com/s/files/1/0009/6416/5668/files/710-005-_MagicQ-MQ80-Compact-Console-Cutsheet_442bd9a5-cac4-49c5-a1ff-39600007319c.pdf
- "Direct DMX ports: 4", "Network ports: 4", "Universes: 48", "Channels: 24,576", "Weight: 8kg (17.5lb)", "Width: 570mm", "Depth: 405mm", "Height: 110mm".
- Product page: "Power Input, Neutrik powerCON TRUE1 110 to 240 VAC". Daya (W) tidak disebut → `null`.

**Avolites (Quartz/Titan)** — https://www.avolites.com/products/consoles/quartz/ → HTTP 404. **Tidak dimasukkan ke katalog** (sesuai keputusan: hanya datasheet yang bisa dibuka).

## 5. Node & splitter DMX

**S8. ENTTEC ODE MK3 (70407) Datasheet** — https://cdn.shopify.com/s/files/1/0270/1135/0598/files/70407_ODE_MK3_-_Datasheet.pdf
- "Two-Universe bi-directional DMX / E1.20 RDM female XLR5s."
- "2* Bi-directional DMX (Female XLR5)", "Max. channels 2 Universes (1024ch)", "Max. refresh rate 44FPS"
- "Input voltage 12V to 24V DC", "Max. power draw 7W", "Power over Ethernet (PoE) IEEE 802.3af"
- "For additional flexibility and increased protection ENTTEC recommends the use of a DMX splitter."

**S9. ENTTEC D-SPLIT (70574/70578/70579) Datasheet, July 2025** — https://cdn.enttec.com/pdf/assets/70574_70578_70579/70574_70578_70579_D-SPLIT_DATASHEET.pdf
- "The D-SPLIT is a 1-to-4 DMX512 splitter … overcoming the DMX limitation of 32 devices per line"
- "Each output is optically isolated, providing protection of up to 1000V against stray voltage"
- "you can use each output as the starting point for its own DMX line"
- "Daisy chain via input ports without utilising any output ports."
- "RDM compatibility No", "Max channel 512 channels (1 Universe)", "Input Voltage 7V-24VDC", "Maximum Current 400mA"
- Daya maks dihitung 24 V × 0,4 A = 9,6 W → provenance `derived`.

Tidak terverifikasi (fetch gagal): Elation Opto Branch 4 (HTTP 403), ENTTEC Storm 8 (HTTP 404), Swisson XSP (tidak ditemukan). **Tidak dimasukkan.**

## 6. Dimmer pack

**S10. Chauvet DJ — DMX-4** — https://www.chauvetdj.com/products/dmx-4/
- "DMX Channels:1, 2, or 4"
- "4-channel dimmer/switch pack with up to 5 amps per channel (15A max)"
- "DMX Connectors:3-pin XLR"; "Input Voltage:100 to 240 VAC, 50/60 Hz (auto-ranging)"
- Power linking: tidak disebut (**belum diverifikasi**).

## 7. Fixture: daya & power link-through

**S11. Chauvet Professional — Rogue R2X Wash** — https://chauvetprofessional.com/product/rogue-r2x-wash/
- "4 units @ 120 V; 7 units @ 208 V; 8 units @ 230 V"
- "Power Input" = "Neutrik® powerCON®"; "Power Output" = "Neutrik® powerCON®"
- "344 W, 1.488 A @ 230 V, 50 Hz"; "342 W, 2.85 A @ 120 V, 60 Hz"
- "8 personalities (15CH, 17CH, 22CH, 33CH, 33CH MS, 54CH, 54CH MS or 56CH)"; "Control Protocol" = "DMX, RDM"
- **Konflik sumber**: hasil pencarian mengutip Quick Reference Guide Rev 3 "9 units at 230 V". PDF QRG gagal dibuka (>10 MB). Kode memakai nilai halaman produk yang terbaca (**8 @ 230 V**, lebih konservatif).

**S12. Chauvet DJ — SlimPAR Q12 BT** — https://www.chauvetdj.com/products/slimpar-q12-bt/
- "Power Linking:11 units @ 120 V; 20 units @ 230 V"
- "48 W, .3 A @ 230 V, 50 Hz"; "49 W, .7 A @ 120 V, 60 Hz"
- "DMX Channels:12 or 4"; "DMX Connectors:3-pin XLR"
- Lumen & sudut beam tidak disebut → `null`. Konektor power tidak disebut → **belum diverifikasi**.

**Robe Robin LEDBeam 150** — https://www.robe.cz/ledbeam-150: spesifikasi teknis tertutup di HTML, `/download` HTTP 404. Batas link-through **belum diverifikasi** (`powerLink` tidak diisi).

## 8. Konektor power

**S13. Neutrik NAC3FX-W-TOP** — https://www.neutrik.com/en/product/nac3fx-w-top
- "Keyed for Power IN, screw terminals, up to 16 A (USA: 20A)"; "EN 60320-1: 16 A 250 V AC"
- Status "PHASE OUT", penerus NAC3F-TRUE1-S (sudah ada di `VERIFIED_CABLE_CATALOG`).

**S14. Neutrik NAC3MPX-TOP** — https://www.neutrik.com/en/product/nac3mpx-top
- "Lockable 16 A single phase connector (USA: 20 A)"; "connector with breaking capacity (CBC), i.e. it can be connected or disconnected under load or live."

Neutrik **tidak** memberi batas arus total rantai link-through di halaman ini. Model memakai: arus tiap link = jumlah arus semua perangkat di hilir, dibandingkan `ratedCurrentA` konektor (16 A). Batas jumlah unit tetap dari datasheet fixture.

## 9. Power distro / PDU

Tidak ada datasheet distro bermerek yang berhasil dibuka (Adam Hall HTTP 404, Showtec TLS error, Palmer PAN 04 ternyata DI box). Katalog memakai dua template **`estimated`** (`generic-distro-1p-16a`, `generic-distro-3p-32a-6x16a`) yang jelas ditandai `provenance: 'estimated'`. Ganti dengan produk nyata setelah datasheet dibuka.

## 10. Praktik produksi yang dipakai

1. Daisy-chain, tanpa Y-split (S1, S2, S3).
2. Run panjang / banyak cabang → opto-splitter; tiap output = segmen baru dengan batas 32 UL & panjang sendiri (S2, S3, S9).
3. Terminator 120 Ω di ujung tiap segmen (S1–S4).
4. Power chain: jumlah unit ≤ batas datasheet pada tegangan proyek (S11, S12); arus link ≤ rating konektor (S13, S14 + katalog konektor).

## 11. Belum diverifikasi (daftar terbuka)

- Teks primer ANSI E1.11 & E1.31 (HTTP 403).
- Jumlah universe grandMA3 & dukungan protokol di halaman technical data.
- Daya maks MagicQ MQ80.
- Rogue R2X Wash: 8 vs 9 unit @ 230 V (halaman produk vs QRG).
- Batas link SlimPAR Q12 BT pada 220 V (data hanya 120/230 V; kode memakai entri tegangan terdekat).
- Robe LEDBeam 150 power linking.
- Semua distro/PDU bermerek.
