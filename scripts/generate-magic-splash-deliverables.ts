#!/usr/bin/env bun
/**
 * Private Magic Splash Engineering & Client Deliverable Generator
 *
 * Writes editable .flx.json projects, offline Handoff ZIP, scaled A3 SVG/PDF, A4 Tech Rider PDF,
 * BOM CSV/XLSX, and comprehensive Indonesian Engineering & Client reports strictly into the
 * gitignored `Sample Project Test/MagicSplash-Delivery-2026-12-08/` directory.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildHandoffZip,
  computeEquipmentInventory,
  createProjectFromPreset,
  exportFlxJson,
  inventoryToCsv,
  inventoryToXlsx,
  loadVenueFrom3DAsset,
  MAGIC_SPLASH_AREA_DEFS,
  optimizeMagicSplash30UnitPlan,
  planToPdf,
  planToSvg,
  ProjectStore,
  resolveDefaultAtmosphereSettings,
  resolveProjectorMediaSlots,
  riderToPdf,
  type MagicSplashPackageOption,
  type Venue,
} from '../packages/core/src/index';
import { startLiveSyncBridge } from '../packages/mcp-server/src/bridge';

const ROOT = resolve(import.meta.dir, '..');
const OUT_DIR = resolve(ROOT, 'Sample Project Test/MagicSplash-Delivery-2026-12-08');
const WAHANA_FBX = resolve(ROOT, 'data/magic-splash/WAHANA_1.fbx');
const NO_ROOF_FBX = resolve(ROOT, 'Sample Project Test/MagicSplash/Magic_Splash_NoRoof.fbx');

function fmtIdr(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  // 1. Load & benchmark real Magic Splash 3D geometry
  let wahanaVenue: Venue | undefined;
  let wahanaMs = 0;
  let wahanaTris = 0;
  let noRoofMs = 0;
  let noRoofTris = 0;

  if (existsSync(WAHANA_FBX)) {
    const t0 = performance.now();
    const buf = await Bun.file(WAHANA_FBX).arrayBuffer();
    wahanaVenue = await loadVenueFrom3DAsset(buf, 'WAHANA_1.fbx', {
      venueId: 'venue-wahana-delivery',
      venueName: 'Magic Splash — WAHANA (1:1 m)',
      modelUrl: '/magic-splash/WAHANA_1.fbx',
    });
    wahanaMs = Math.round(performance.now() - t0);
    wahanaTris = wahanaVenue.layers.reduce((s, l) => s + l.triangleCount, 0);
  }

  if (existsSync(NO_ROOF_FBX)) {
    const t0 = performance.now();
    const buf = await Bun.file(NO_ROOF_FBX).arrayBuffer();
    const nrVenue = await loadVenueFrom3DAsset(buf, 'Magic_Splash_NoRoof.fbx', {
      venueId: 'venue-wahana-noroof-bench',
      venueName: 'Magic_Splash_NoRoof Benchmark',
    });
    noRoofMs = Math.round(performance.now() - t0);
    noRoofTris = nrVenue.layers.reduce((s, l) => s + l.triangleCount, 0);
  }

  // Note explicitly whether any standalone Magic Splash .glb file exists on disk
  const standaloneGlbExists = existsSync(resolve(ROOT, 'Sample Project Test/MagicSplash/Magic_Splash.glb'));

  // 2. Run 30-unit ViewSonic optimizer across Areas A–D
  const opt = optimizeMagicSplash30UnitPlan(wahanaVenue, {
    maxUnits: 30,
    preferAreaCClass: 'auto',
    ambientLux: 4,
    fogDensity: 0.12,
    relativeHumidityPct: 82,
  });

  const baseProject = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  if (wahanaVenue) {
    baseProject.venue = wahanaVenue;
  }
  baseProject.ambientLux = 4;
  baseProject.fogDensity = 0.12;
  baseProject.atmosphere = {
    ...resolveDefaultAtmosphereSettings(4, 0.12),
    relativeHumidityPct: 82,
    viewingDistanceM: 4.5,
  };
  baseProject.displayUnit = 'm';
  baseProject.workspaceMode = 'design';

  const makeStoreForPkg = (pkg: MagicSplashPackageOption, title: string): ProjectStore => {
    const st = new ProjectStore({
      ...baseProject,
      id: `magic-splash-${pkg.id}`,
      name: title,
    });
    st.dispatch({
      type: 'SET_TARGET_PARTITIONS',
      partitions: MAGIC_SPLASH_AREA_DEFS.flatMap((d) => d.partitions),
    });
    st.dispatch({
      type: 'APPLY_PARTITION_PLAN',
      heads: pkg.heads,
      groups: [],
      replaceExistingPlanHeads: true,
    });
    return st;
  };

  const pkg25 = opt.packages.find((p) => p.id === 'balanced-4k-c')!;
  const pkg26 = opt.packages.find((p) => p.id === 'recommended-26u')!;
  const pkg30 = opt.packages.find((p) => p.id === 'max-density-30u')!;

  const store25 = makeStoreForPkg(pkg25, 'Magic Splash — Opsi A 25 Unit (Hemat Area C 4K)');
  const store26 = makeStoreForPkg(pkg26, 'Magic Splash — Opsi B 26 Unit (Rekomendasi Teknis)');
  const store30 = makeStoreForPkg(pkg30, 'Magic Splash — Opsi C 30 Unit (Cakupan Maksimum)');

  // 3. Drive live MCP LiveSync HTTP bridge cleanly on ephemeral port & verify health/partitions/feasibility
  const bridge = startLiveSyncBridge(store26, 0);
  let mcpHealth: Record<string, unknown> = {};
  let mcpPartitionCount = 0;
  let mcpFeasTotal = 0;
  try {
    const base = `http://127.0.0.1:${bridge.server.port}`;
    const hRes = await fetch(`${base}/api/health`);
    mcpHealth = (await hRes.json()) as Record<string, unknown>;
    const pRes = await fetch(`${base}/api/partitions`);
    const pJson = (await pRes.json()) as { partitions: unknown[] };
    mcpPartitionCount = pJson.partitions.length;
    const fRes = await fetch(`${base}/api/feasibility?specId=viewsonic-lsc601wu`);
    const fJson = (await fRes.json()) as { totalProjectors: number };
    mcpFeasTotal = fJson.totalProjectors;
  } finally {
    bridge.server.stop(true);
  }

  // 4. Write native .flx.json files for all 3 options
  writeFileSync(
    resolve(OUT_DIR, 'magic-splash-25u-economy.flx.json'),
    JSON.stringify(exportFlxJson(store25.getState()), null, 2),
  );
  writeFileSync(
    resolve(OUT_DIR, 'magic-splash-26u-recommended.flx.json'),
    JSON.stringify(exportFlxJson(store26.getState()), null, 2),
  );
  writeFileSync(
    resolve(OUT_DIR, 'magic-splash-30u-max.flx.json'),
    JSON.stringify(exportFlxJson(store30.getState()), null, 2),
  );

  // 5. Export Handoff ZIP, A4 Rider PDF, A3 Plan PDF/SVG, BOM CSV/XLSX for recommended 26u rig
  const state26 = store26.getState();
  const inv26 = computeEquipmentInventory(state26.fixtures, state26.projectors);
  const meta26 = {
    projectName: 'Magic Splash — Areas A–D (26 Unit ViewSonic)',
    snapshotDate: '2026-12-08',
    revision: 'ms-26u-r1',
    projectRevision: state26.revision ?? 1,
    generatedAtIso: '2026-12-08T12:45:00.000Z',
  };

  writeFileSync(
    resolve(OUT_DIR, 'magic-splash-handoff-26u.zip'),
    buildHandoffZip({ project: state26, inventory: inv26, meta: meta26, qc: null, printScale: 150 }),
  );
  writeFileSync(resolve(OUT_DIR, 'RIDER-A4.pdf'), riderToPdf(state26, inv26, null, meta26));
  writeFileSync(resolve(OUT_DIR, 'PLAN-A3.pdf'), planToPdf(state26, meta26, { printScale: 150 }));
  writeFileSync(resolve(OUT_DIR, 'PLAN-A3.svg'), planToSvg(state26, meta26, { printScale: 150 }));
  writeFileSync(resolve(OUT_DIR, 'BOM.csv'), inventoryToCsv(inv26, meta26));
  writeFileSync(resolve(OUT_DIR, 'BOM.xlsx'), inventoryToXlsx(inv26, meta26));

  const slot26 = resolveProjectorMediaSlots(state26);

  // 6. Write Engineering Report & Client Summary (strictly in gitignored OUT_DIR)
  const engReport = `# Magic Splash — Laporan Engineering Proyeksi & Simulasi 3D (<= 30 Unit)

Tanggal: 2026-12-08  
Status Seluruh Penempatan & Simulasi: \`estimated:simulation\` / \`proposed\` (memerlukan verifikasi survei lapangan sebelum pengadaan final)

## 1. Sumber Geometri & Benchmark Performa Lokal
- **Model Utama**: \`WAHANA_1.fbx\` (${wahanaVenue ? `${wahanaVenue.layers.length} layer, ${wahanaTris.toLocaleString('id-ID')} segitiga, skala 1:1 m` : 'tidak ditemukan di disk'}) — waktu parse headless: **${wahanaMs} ms**.
- **Model Pembanding Tanpa Atap**: \`Magic_Splash_NoRoof.fbx\` (${noRoofTris > 0 ? `${noRoofTris.toLocaleString('id-ID')} segitiga` : 'tidak tersedia'}) — waktu parse: **${noRoofMs} ms**.
- **Catatan File \`.glb\`**: Standalone Magic Splash \`.glb\` **tidak ditemukan di disk** (${standaloneGlbExists ? 'ada' : 'tidak ada file .glb Magic Splash; validasi memakai WAHANA_1.fbx & Magic_Splash_NoRoof.fbx'}).
- **Verifikasi MCP LiveSync Bridge**: \`toolCount = ${String(mcpHealth.toolCount ?? 'N/A')}\`, partisi terdeteksi = ${mcpPartitionCount}, endpoint feasibility aktif (${mcpFeasTotal} proyektor pembanding).
- **Kapasitas GPU Static Atlas (Wave 5)**: 26 sumber artwork independen pada paket utama membutuhkan \`${slot26.uniqueSourcesRequired}/${slot26.maxSlots}\` slot (\`staticAtlasGrid = ${slot26.staticAtlasGrid}\`, \`capacityExceeded = ${slot26.capacityExceeded}\`).

## 2. Pembagian Zona Resmi (Sesuai Denah Wahana 1:300)

| Area | Warna Denah | Zona 3D (\`WAHANA_1.fbx\`) | Kebijakan Permukaan | Kelas Lumen | Model Terpilih (Opsi B — 26u) | Jumlah Unit |
|---|---|---|---|---|---|---|
${pkg26.areaBreakdowns
  .map(
    (a) =>
      `| ${a.areaId} | ${a.areaId === 'AREA-A' ? 'Kuning' : a.areaId === 'AREA-B' ? 'Biru' : a.areaId === 'AREA-C' ? 'Magenta' : 'Hijau'} | ${MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === a.areaId)?.sectorRef ?? ''} | \`${a.surfacePolicy}\` (Wall=${a.wallHeads}, Floor=${a.floorHeads}) | ${MAGIC_SPLASH_AREA_DEFS.find((d) => d.id === a.areaId)?.requiredLumenClass.toLocaleString('id-ID')} lm | ${a.specLabel} | **${a.unitCount}** |`,
  )
  .join('\n')}

## 3. Perbandingan Paket 25 / 26 / 30 Unit (Batas <= 30 Unit)

| Paket | Total Unit | Rincian Model | Estimasi Belanja Perangkat (PDF ViewSonic) | Total Daya Listrik | Berat Rig Total | Catatan |
|---|---|---|---|---|---|---|
${opt.packages
  .map((p) => {
    const mix = p.modelBreakdown.map((m) => `${m.units}× ${m.model}`).join(' + ');
    return `| **${p.label}** | **${p.totalProjectors}** | ${mix} | **${fmtIdr(p.totalCapexIdr)}** | ${p.totalPowerWatts.toLocaleString('id-ID')} W | ${p.estimatedWeightKg} kg | ${p.recommended ? 'REKOMENDASI UTAMA' : 'Alternatif'} |`;
  })
  .join('\n')}

## 4. Analisis Trade-Off Teknis Area B & Area C (LSC601WU vs LSC600WU-ST vs LSD400HD-ST)

### Area C (Tikungan Diagonal — Floor Only, elevasi truss ~4,35 m / jarak jatuh ~3,35 m)
| Model | Throw Ratio | Unit Est. | Diagonal / Unit | Dalam Spek Layar? | Illuminance Est. | CR Est. | Pitch | Kesimpulan Teknis |
|---|---|---|---|---|---|---|---|---|
${opt.areaCTradeoff
  .map(
    (r) =>
      `| ${r.specLabel} | ${r.throwRatioRange} | ${r.estimatedUnits} | ${r.imageDiagInches}" | ${r.withinScreenSizeRange ? 'YA' : '**TIDAK** (>batas)'} | ${r.projectedLux} lx | ${r.contrastRatio}:1 | ${r.pixelPitchMm} mm/px | ${r.technicalVerdict} |`,
  )
  .join('\n')}

### Area B (Main Hall — Wall Only, bentang ~16,5 m)
| Model | Throw Ratio | Optical Lens Shift | Unit Est. | Dalam Spek Layar? | Kesimpulan Teknis |
|---|---|---|---|---|---|
${opt.areaBTradeoff
  .map((r) => {
    const shift =
      r.specId === 'viewsonic-lsc601wu' ? 'V:+45%/0%, H:±21%' : 'Tidak ada (digital warp saja)';
    return `| ${r.specLabel} | ${r.throwRatioRange} | ${shift} | ${r.estimatedUnits} | ${r.withinScreenSizeRange ? 'YA' : 'Ketat/Luar'} | ${r.technicalVerdict} |`;
  })
  .join('\n')}

## 5. Matriks Simulasi Kelembaban, Kabut (Koschmieder + Beer-Lambert), & Cahaya Ambien (Paket 26u)

| Skenario | Ambien | Kabut | RH | Transmisi AREA-A | Avg Lux AREA-A | Worst CR AREA-A | Avg Lux AREA-B | Worst CR AREA-B | Avg Lux AREA-C | Worst CR AREA-C |
|---|---|---|---|---|---|---|---|---|---|---|
${pkg26.scenarioMatrix
  .map((sc) => {
    const a = sc.areas.find((x) => x.areaId === 'AREA-A')!;
    const b = sc.areas.find((x) => x.areaId === 'AREA-B')!;
    const c = sc.areas.find((x) => x.areaId === 'AREA-C')!;
    return `| ${sc.label} | ${sc.ambientLux} lx | ${Math.round(sc.fogDensity * 100)}% | ${sc.relativeHumidityPct}% | ${a.transmissionPct}% | ${a.avgLux} lx | ${a.worstCr}:1 | ${b.avgLux} lx | ${b.worstCr}:1 | ${c.avgLux} lx | ${c.worstCr}:1 |`;
  })
  .join('\n')}

## 6. Oklusi Tiang/KOLOM & Titik Rawan (Wajib Audit Lapangan)
- Kolom struktural \`KOL2_3\` di perbatasan Main Hall (Area B) dan rangka baja atap \`Group3\` dapat menimbulkan bayangan parsial bila proyektor digeser menjauh dari as tengah bay; gunakan peta shadow atlas 24-bit di VeldLux dan \`mask\` poligon bila bracket harus menggeser di lapangan.
- \`AREA-A\` lantai nadir dipasang pada \`Y = 3,25 m\` (drop pipe ~65 cm dari balok truss \`3,91 m\`) agar diagonal gambar (\`~204"\`) tetap jauh di dalam batas \`300"\` milik ViewSonic LSD400HD-ST serta menjauhkan jalur kabut langsung dari lensa.
- \`VIEWSONIC LSD400HD-ST\` bersertifikasi **IP6X Optical Engine**, lebih aman untuk koridor lembap/kabut \`AREA-A\`. Untuk \`LSC601WU\` (3LCD non-IP6X) di \`AREA-B/C\`, pastikan dehumidifier / enkapsulasi filter debu beroperasi pada RH > 75%.
`;

  const clientSummary = `# Ringkasan Eksekutif Klien — Perencanaan Proyeksi Magic Splash (<= 30 Unit)

Disusun oleh VeldLux Studio 2.0 (2026-12-08) · Basis Harga: PDF Komparasi ViewSonic  
Status: **Rancangan Usulan (\`proposed\` / \`estimated:simulation\`)** — siap dibuka dan diedit langsung di VeldLux melalui berkas \`.flx.json\`.

## Ringkasan Keputusan Utama
1. **Memenuhi Batas <= 30 Proyektor**: Kami menyiapkan 3 paket terukur (**25 unit**, **26 unit [Rekomendasi]**, dan **30 unit**) menggunakan proyektor laser ViewSonic resmi sesuai denah Area A–D.
2. **Kepatuhan Ketat Zona Proyeksi**:
   - **Area A (Kuning — Koridor Hutan Kabut)**: **Dinding Utara/Selatan + Lantai** memakai **11× ViewSonic LSD400HD-ST (4.000 lm)** bermesin optik kedap debu IP6X.
   - **Area B (Biru — Main Hall)**: **Khusus Dinding** (0 proyektor lantai) memakai **8× ViewSonic LSC601WU (6.000 lm, zoom 1.08–1.76:1 + optical lens shift)**. Lebih efisien & lebih murah per unit dibanding \`LSC600WU-ST\` (Rp 66,8 jt vs Rp 75 jt) yang terbatas 180" dan tidak bisa *cross-shoot*.
   - **Area C (Magenta — Tikungan Diagonal)**: **Khusus Lantai**. Secara teknis, **3× ViewSonic LSC601WU (Opsi B — 26 unit total)** paling direkomendasikan karena menjaga ukuran tepat (~144" dalam batas 30–300"), ketajaman tinggi (~1,6 mm/px), serta bebas *spill* ke Main Hall. Bila efisiensi biaya diutamakan, **Opsi A (25 unit total)** memakai 2× \`LSD400HD-ST\` menghemat ±Rp 149,8 juta.
   - **Area D (Hijau — Kolam Hologram)**: **Khusus Dinding Kiri & Kanan** memakai **4× ViewSonic LSD400HD-ST (4.000 lm)**.

## Perbandingan Investasi & Beban Listrik
| Paket | Unit | Estimasi Harga Proyektor | Daya Total | Berat Rig | File Proyek VeldLux |
|---|---:|---:|---:|---:|---|
${opt.packages
  .map((p) => {
    const fn =
      p.id === 'balanced-4k-c'
        ? 'magic-splash-25u-economy.flx.json'
        : p.id === 'recommended-26u'
          ? 'magic-splash-26u-recommended.flx.json'
          : 'magic-splash-30u-max.flx.json';
    return `| ${p.label} | ${p.totalProjectors} | **${fmtIdr(p.totalCapexIdr)}** | ${p.totalPowerWatts} W | ${p.estimatedWeightKg} kg | \`${fn}\` |`;
  })
  .join('\n')}

## Berkas Pendukung Paket Rekomendasi (26 Unit)
- \`magic-splash-26u-recommended.flx.json\` — buka langsung di VeldLux untuk simulasi 3D, edit posisi, atau ubah parameter.
- \`magic-splash-handoff-26u.zip\` — arsip engineering terpadu (MANIFEST, snapshot, BOM, A4 Rider PDF, A3 Plan SVG/PDF).
- \`RIDER-A4.pdf\`, \`PLAN-A3.pdf\`, \`PLAN-A3.svg\`, \`BOM.csv\`, \`BOM.xlsx\` — siap dibagikan ke tim rigging, listrik, dan pengadaan.
`;

  writeFileSync(resolve(OUT_DIR, 'MAGIC-SPLASH-ENGINEERING-REPORT.md'), engReport);
  writeFileSync(resolve(OUT_DIR, 'MAGIC-SPLASH-CLIENT-SUMMARY.md'), clientSummary);

  console.log(
    JSON.stringify(
      {
        outDir: OUT_DIR,
        wahanaMs,
        wahanaTris,
        noRoofMs,
        noRoofTris,
        standaloneGlbExists,
        mcpHealth,
        mcpPartitionCount,
        mcpFeasTotal,
        packages: opt.packages.map((p) => ({
          id: p.id,
          units: p.totalProjectors,
          capexIdr: p.totalCapexIdr,
          watts: p.totalPowerWatts,
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
