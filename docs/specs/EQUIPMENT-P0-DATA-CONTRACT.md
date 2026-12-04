# Equipment P0 Data Contract (A04) — 2026-12-05

Status: DRAFT untuk disetujui sebelum implementasi besar (kriteria card
cmx61sdza008pp70161xw9gkx). Mengikuti A06: Y-up meter internal, datasheet
traceable, Unknown/N/A eksplisit, estimated ≠ measured.

## 1. Prinsip kontrak data
1. **Satu sumber kebenaran per perangkat**: `DeviceSpec` di katalog core
   (`packages/core/src/catalog.ts`) — id, model, brand, datasheetUrl, dan field
   spesifikasi opsional (`specValue | null` = Unknown/N/A, tidak pernah 0 palsu).
2. **Provenance per field**: setiap angka non-Null wajib punya asal:
   `'datasheet' | 'user-provided' | 'derived'`. Derived wajib punya rumus tercatat
   di kode + test analitik. Estimated:simulation tetap untuk semua output fotometri.
3. **Instance vs Spec**: `DeviceSpec` = tipe perangkat (bersama); instance =
   entri inventori terpasang di scene (posisi, patch, power channel) yang
   MERUJUK specId. Banyak instance per spec (many-to-many dilarang —
   sejajar WP-3 LensProfile decoupling).
4. **Tanpa klaim fisik**: tidak ada field "safety certified", tidak ada
   simulasi rigging/elistrik terverifikasi. Power/network = perencanaan
   berbasis datasheet, bukan audit kelistrikan.

## 2. Model per kategori P0

### 2a. Lighting fixture (extend StageFixture, kind 'light')
Baru di `LightingSpec` (per tipe):
- lumensOrWatts: {type:'lumens', value} | {type:'watts', value} | null
- beamAngleDeg, fieldAngleDeg: number | null
- colorSystem: 'fixed' | 'cto' | 'rgb' | 'rgbw' | 'cmy' (datasheet)
- panRangeDeg/tiltRangeDeg: [min,max] | null (moving head)
- dmxModes: Array<{name, channelCount, footprint: string[]}> | null
Per instance (extend StageFixture):
- specId, dmxModeName, dmxAddress, dmxUniverse (sudah ada address/universe)
- gelOrColor: derived dari colorSystem + user input; intensity 0..100% (ada)
Unknown → null; UI menampilkan "N/A (datasheet)" bukan 0.

### 2b. LED wall (hierarchy baru: LedWallGroup → cabinets)
- `LedWallSpec`: cabinetModel, cabinetSizeMm {w,h}, nativeRes {w,h} per cabinet,
  pixelPitchMm, weightKgPerCabinet, powerWPerCabinetMax (datasheet) | null,
  processorModel, brightnessNitMax | null.
- `LedWallGroup` (scene object): layout {cols, rows}, origin (Y-up m), rotationDeg,
  cabinetsTurunan dihitung (bukan disimpan per-cabinet), mapping: sourceGroupId
  (ScreenGroup) → region {u0,v0,u1,v1} untuk pixel mapping.
- Derived (analitik + test): total res = cols×native.w etc.; px pitch fisik;
  power total = cabinets × powerWPerCabinetMax (label estimated:datasheet-max).
- LED wall TIDAK menggantikan ScreenGroup — LED group jadi mediaMode baru
  'led-wall' pada ScreenGroup yang merujuk ledWallGroupId.

### 2c. Fog/haze
- `AtmosphereDeviceSpec`: fluidType ('water-based'|'oil'|'haze-fluid'|null),
  outputCfmOrM3Min | null, warmupTimeMin | null, fogDensityModelHint | null.
- Instance = StageFixture kind 'fog'|'hazer' + direction (Vec3), coverageRadiusM.
- Output P0: daftar posisi/arah + catatan venue (BUKAN simulasi CFD). Fog
  pada fotometri tetap pakai fogDensity yang ada (estimated:simulation).

### 2d. DMX patch planning
- Patch = derived view dari instances: per universe, daftar {address, channels,
  fixtureName, mode}; validator analitik: overlap address dalam universe =
  error; address di luar 1..512 = error; channelCount dari dmxMode datasheet;
  mode/address null = "unpatched" (warning, bukan error).
- P0 = validasi matematika + tabel; TIDAK ada sACN/ArtNet output.

### 2e. Power & network planning
- Power: per instance powerWatts (datasheet|user) → total per grup + total show
  + headroom 20% (konstanta terdokumentasi, derived). Tidak ada klaim kapasitas
  sirkuit venue — output = "permintaan beban" bukan "sirkuit aman".
- Network: per device yang punya ipRequired (LED processor, node): hitung jumlah
  device, bandwidth hint (datasheet | null → Unknown). P0 = daftar + count,
  tanpa desain topologi.

## 3. Validator P0 (semua analitik, bun test)
1. DMX: overlap/out-of-range/mode-missing (error/warning).
2. LED: pitch>0, cols×rows≥1, mapping region dalam [0,1], processor = 1+ per wall.
3. Power: powerWatts null → warning Unknown; total = Σ + headroom.
4. Provenance: field tanpa provenance = error kontrak (test struktur katalog).

## 4. Output terhubung handoff (F-11, bukan bagian slice ini)
Fixture list, LED layout + pixel map table, patch list, power/network summary,
fog notes — format mengikuti Tech Rider MD/HTML yang ada; XLSX/CSV di F-11.

## 5. Yang TIDAK termasuk P0
Kontrol hardware, GDTF/MVR import/export, volumetrik beam render fisik,
integrasi eksternal, klaim keselamatan. Dicatat backlog.

## 6. Urutan implementasi (dependency-aware)
1. DeviceSpec provenance fields + validator kontrak (core + test).
2. LightingSpec + DMX patch validator (core + test + Inspector minimal).
3. LedWallSpec + LedWallGroup + pixel map + validator (core + test + UI panel).
4. AtmosphereDevice + power/network summary (core + test + output rider).
5. Browser acceptance + E2E per slice.
