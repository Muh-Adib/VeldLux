import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  auditCatalogConsistency,
  computeEquipmentInventory,
  computeKeystonePixelRetention,
  createProjectFromPreset,
  DEFAULT_PROJECTOR_SPEC_ID,
  getEquipmentSpecById,
  getProjectorSpec,
  hydrateProjectorHead,
  inventoryToCsv,
  matchCatalogSpecByModelAndThrow,
  measureHead,
  MEDIA_SERVER_CATALOG,
  POWER_CATALOG,
  PROJECTOR_CATALOG,
  resolveProjectorSpec,
  searchCatalog,
  SENSOR_CATALOG,
  summarizePriceQuotes,
  SUPPORTING_EQUIPMENT_CATALOG,
  validateCatalogProvenance,
  effectiveHeadVShiftPct,
} from '../src';

describe('Phase 1 — Catalog integrity, explicit unresolved specs & keystone pixel retention', () => {
  test('resolveProjectorSpec exposes unresolved status cleanly without silent masking', () => {
    const resolved = resolveProjectorSpec(DEFAULT_PROJECTOR_SPEC_ID);
    expect(resolved.resolved).toBe(true);
    expect(resolved.spec.id).toBe(DEFAULT_PROJECTOR_SPEC_ID);
    expect(resolved.warning).toBeUndefined();

    const unresolved = resolveProjectorSpec('non-existent-projector-xyz');
    expect(unresolved.resolved).toBe(false);
    expect(unresolved.requestedSpecId).toBe('non-existent-projector-xyz');
    expect(unresolved.spec.id).toBe(DEFAULT_PROJECTOR_SPEC_ID);
    expect(unresolved.warning).toContain('non-existent-projector-xyz');

    expect(getProjectorSpec('non-existent-projector-xyz').id).toBe(DEFAULT_PROJECTOR_SPEC_ID);
  });

  test('hydrateProjectorHead preserves unknown specId so inventory/BOM report unresolved explicitly', () => {
    const unknownHead = hydrateProjectorHead({
      id: 'pj-unk',
      name: 'Unknown Head',
      groupId: '',
      specId: 'vendor-unknown-999',
      position: { x: 0, y: 3, z: 0 },
    });
    expect(unknownHead.specId).toBe('vendor-unknown-999');
    const inv = computeEquipmentInventory([], [unknownHead]);
    expect(inv.lines[0]?.label).toContain('Unknown projector');
    expect(inv.lines[0]?.source).toBe('unresolved-spec');
  });

  test('matchCatalogSpecByModelAndThrow resolves models via SKU/aliases without brittle id checks', () => {
    const ls = matchCatalogSpecByModelAndThrow('ViewSonic LSD400HD-ST', 0.5, false);
    expect(ls.id).toBe('viewsonic-lsd400hd-st');

    const normalized = matchCatalogSpecByModelAndThrow('lsd400hdst', 0.5, false);
    expect(normalized.id).toBe('viewsonic-lsd400hd-st');

    const nadirFit = matchCatalogSpecByModelAndThrow('Generic Throw 0.52', 0.52, true);
    expect(nadirFit.id).not.toBe('custom-free-lens');
    expect(nadirFit.throwRatioMin).toBeLessThanOrEqual(0.52);
    expect(nadirFit.throwRatioMax).toBeGreaterThanOrEqual(0.52);
  });

  test('summarizePriceQuotes handles empty, IDR median/spread, staleness, and non-IDR quotes honestly', () => {
    expect(summarizePriceQuotes([]).label).toBe('Harga belum terverifikasi');
    expect(
      summarizePriceQuotes([
        {
          amount: 1800,
          currency: 'USD',
          priceType: 'msrp',
          sourceUrl: 'https://example.com/usd',
          sourceName: 'Example USD',
          checkedAt: '2026-12-11',
        },
      ]).label,
    ).toBe('Harga IDR belum ditemukan');

    const mixed = summarizePriceQuotes(
      [
        {
          amount: 20000000,
          currency: 'IDR',
          priceType: 'retail',
          sourceUrl: 'https://example.com/a',
          sourceName: 'Toko A',
          checkedAt: '2026-12-11',
        },
        {
          amount: 30000000,
          currency: 'IDR',
          priceType: 'retail',
          sourceUrl: 'https://example.com/b',
          sourceName: 'Toko B',
          checkedAt: '2026-12-01',
        },
      ],
      new Date('2026-12-11T00:00:00Z'),
    );
    expect(mixed.hasIdrQuotes).toBe(true);
    expect(mixed.idrMin).toBe(20000000);
    expect(mixed.idrMax).toBe(30000000);
    expect(mixed.idrMedian).toBe(25000000);
    expect(mixed.hasWideSpread).toBe(true);
    expect(mixed.hasStaleQuotes).toBe(false);
  });

  test('C9 sensitivity: digital keystone / shrink reduces effective pixel retention & raises effectiveMmPerPx', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const flatHead = hydrateProjectorHead({
      id: 'pj-flat',
      name: 'Flat',
      groupId: '',
      specId: 'viewsonic-lsc600wu-st',
      position: { x: 0, y: 2.5, z: 0 },
      yawDeg: 0,
      pitchDeg: 0,
      keystoneVDeg: 0,
      digitalZoom: 1.0,
    });
    const warpedHead = {
      ...flatHead,
      keystoneVDeg: 15,
      keystoneHDeg: 10,
      digitalZoom: 0.85,
    };

    const flatRet = computeKeystonePixelRetention(flatHead);
    const warpedRet = computeKeystonePixelRetention(warpedHead);
    expect(flatRet.retentionPct).toBe(100);
    expect(warpedRet.retentionPct).toBeLessThan(80);
    expect(warpedRet.effectiveResX).toBeLessThan(flatHead.resX);
    expect(warpedRet.warning).toBeDefined();

    const flatTel = measureHead(flatHead, project.venue);
    const warpedTel = measureHead(warpedHead, project.venue);
    expect(warpedTel.keystonePixelRetentionPct!).toBeLessThan(flatTel.keystonePixelRetentionPct!);
    expect(warpedTel.effectiveMmPerPx!).toBeGreaterThan(flatTel.effectiveMmPerPx!);
  });

  test('validateCatalogProvenance enforces strict provenance, https specSources & ports on all verified entries', () => {
    const res = validateCatalogProvenance({ requireStrictManifests: true });
    expect(res.errors).toEqual([]);
    expect(res.valid).toBe(true);
    expect(Object.keys(PROJECTOR_CATALOG).length).toBeGreaterThanOrEqual(19);
  });

  test('Phase 2: EB-L210SF, EB-L210SW, LS711HD, LH820ST, ZH450ST pass throw bounds & fixed-offset frustum optics', () => {
    const requiredIds = [
      'epson-eb-l210sf',
      'epson-eb-l210sw',
      'viewsonic-ls711hd',
      'benq-lh820st',
      'optoma-zh450st',
    ];
    for (const id of requiredIds) {
      const r = resolveProjectorSpec(id);
      expect(r.resolved).toBe(true);
      expect(r.spec.provenance).toBe('manufacturer-verified');
      expect(r.spec.specSources?.length).toBeGreaterThan(0);
      expect(r.spec.ports?.length).toBeGreaterThan(0);
      expect(r.spec.throwRatioMax).toBeGreaterThanOrEqual(r.spec.throwRatioMin);
    }

    const l210sfCeiling = hydrateProjectorHead({
      id: 'pj-l210sf',
      name: 'EB-L210SF Ceiling',
      groupId: '',
      specId: 'epson-eb-l210sf',
      mountOrientation: 'ceiling-inverted',
      position: { x: 0, y: 2.8, z: 0 },
    });
    expect(effectiveHeadVShiftPct(l210sfCeiling)).toBe(-42);

    const ls711Ceiling = hydrateProjectorHead({
      id: 'pj-ls711',
      name: 'LS711HD Ceiling',
      groupId: '',
      specId: 'viewsonic-ls711hd',
      mountOrientation: 'ceiling-inverted',
      position: { x: 0, y: 2.8, z: 0 },
    });
    expect(effectiveHeadVShiftPct(ls711Ceiling)).toBe(-66);
  });

  test('Phase 4: sensor, media server, AVoIP & cable catalogs register in searchCatalog and pass strict audit', () => {
    expect(Object.keys(SENSOR_CATALOG).length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(MEDIA_SERVER_CATALOG).length).toBeGreaterThanOrEqual(5);

    const sensors = searchCatalog('', { categories: ['sensor'], verifiedOnly: true });
    expect(sensors.totalCount).toBeGreaterThanOrEqual(7);
    const boltSpec = SENSOR_CATALOG['orbbec-femto-bolt']!;
    const boltExpectedMedian = summarizePriceQuotes(boltSpec.prices).idrMedian!;
    const bolt = sensors.items.find((i) => i.id === 'orbbec-femto-bolt');
    expect(bolt?.primaryPriceIdr).toBe(boltExpectedMedian);

    const cables = searchCatalog('XLR', { categories: ['cable'] });
    expect(cables.totalCount).toBeGreaterThanOrEqual(2);
  });

  test('Phase 4: computeEquipmentInventory aggregates verified IDR quotes and optional sensors without fabricating missing prices', () => {
    const head = hydrateProjectorHead({
      id: 'pj-eb-l210sf',
      name: 'PJ L210SF',
      groupId: 'g1',
      specId: 'epson-eb-l210sf',
      position: { x: 0, y: 2.5, z: 0 },
    });
    const inv = computeEquipmentInventory([], [head], {
      sensors: [
        {
          id: 's1',
          name: 'Depth 1',
          specId: 'orbbec-femto-bolt',
          position: { x: 0, y: 2.5, z: 0 },
          yawDeg: 0,
          pitchDeg: 0,
          mountMode: 'wall',
          power: true,
        },
      ],
    });
    const expectedL210 = summarizePriceQuotes(PROJECTOR_CATALOG['epson-eb-l210sf']?.prices).idrMedian!;
    const expectedBolt = summarizePriceQuotes(SENSOR_CATALOG['orbbec-femto-bolt']?.prices).idrMedian!;
    const expectedL210Url = PROJECTOR_CATALOG['epson-eb-l210sf']!.prices![0]!.sourceUrl;
    expect(inv.projectorCount).toBe(1);
    expect(inv.sensorCount).toBe(1);
    expect(inv.estimatedBudgetIdr).toBe(expectedL210 + expectedBolt);
    const l210 = inv.lines.find((l) => l.kind === 'epson-eb-l210sf');
    expect(l210?.unitPriceIdr).toBe(expectedL210);
    expect(l210?.priceSourceUrl).toBe(expectedL210Url);
  });

  test('A9: clips warped/shifted quad to [0,1]^2 unit raster so shift and out-of-raster give exact pixel retention', () => {
    // 50% digital horizontal shift leaves half the quad outside u > 1 -> ~50% retention + warning
    const shifted = computeKeystonePixelRetention({
      resX: 1920,
      resY: 1200,
      digitalZoom: 1.0,
      digitalShiftHPct: 50,
    });
    expect(shifted.retentionPct).toBeGreaterThanOrEqual(49);
    expect(shifted.retentionPct).toBeLessThanOrEqual(51);
    expect(shifted.warning).toBeTruthy();

    // Digital shrink zoom 0.7 -> 0.49 area (49%)
    const zoomedOut = computeKeystonePixelRetention({
      resX: 1920,
      resY: 1080,
      digitalZoom: 0.7,
    });
    expect(zoomedOut.retentionPct).toBeGreaterThanOrEqual(48.5);
    expect(zoomedOut.retentionPct).toBeLessThanOrEqual(49.5);

    // Quad completely outside [0,1]^2 -> 0% retention (not clamped to old 5% floor!) + effective res 0 + warning
    const outside = computeKeystonePixelRetention({
      resX: 1920,
      resY: 1080,
      cornerPin: {
        enabled: true,
        sw: { u: 1.2, v: 0.1 },
        se: { u: 1.8, v: 0.1 },
        ne: { u: 1.8, v: 0.9 },
        nw: { u: 1.2, v: 0.9 },
      },
    });
    expect(outside.retentionPct).toBe(0);
    expect(outside.effectiveResX).toBe(0);
    expect(outside.effectiveResY).toBe(0);
    expect(outside.warning).toBeTruthy();
  });

  test('B11: static guard ensures no raw PROJECTOR_CATALOG[...] lookups exist outside catalog module', () => {
    const repoRoot = resolve(import.meta.dir, '../../..');
    const roots = [
      join(repoRoot, 'packages/core/src'),
      join(repoRoot, 'packages/mcp-server/src'),
      join(repoRoot, 'apps/web/src'),
    ];
    const allowlist = new Set([
      join(repoRoot, 'packages/core/src/catalog.ts'),
      join(repoRoot, 'packages/core/src/catalogs/projectors.ts'),
    ]);

    const walk = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
      return files;
    };

    const violations: string[] = [];
    for (const r of roots) {
      for (const file of walk(r)) {
        if (allowlist.has(file)) continue;
        const text = readFileSync(file, 'utf8');
        if (text.includes('PROJECTOR_CATALOG[')) {
          violations.push(file.replace(repoRoot + '/', ''));
        }
      }
    }
    expect(violations).toEqual([]);
  });

  test('C1-C2: normalizes mixed PPN incl/excl IDR quotes onto common basis (PMK 131/2024 11%) and flags singleSource', () => {
    const mixed = summarizePriceQuotes([
      {
        amount: 10_000_000,
        currency: 'IDR',
        priceType: 'retail',
        vatIncluded: false,
        vatRatePct: 11,
        sourceUrl: 'https://example.com/a',
        sourceName: 'Distributor A',
        checkedAt: '2026-12-11',
      },
      {
        amount: 11_100_000,
        currency: 'IDR',
        priceType: 'retail',
        vatIncluded: true,
        vatRatePct: 11,
        sourceUrl: 'https://example.com/b',
        sourceName: 'Distributor B',
        checkedAt: '2026-12-11',
      },
    ]);
    expect(mixed.vatBasis).toBe('incl');
    expect(mixed.idrMin).toBe(11_100_000);
    expect(mixed.idrMax).toBe(11_100_000);
    expect(mixed.idrMedian).toBe(11_100_000);
    expect(mixed.spreadPct).toBe(0);
    expect(mixed.singleSource).toBe(false);
    expect(mixed.distinctSourceCount).toBe(2);

    const single = summarizePriceQuotes([
      {
        amount: 38_192_880,
        currency: 'IDR',
        priceType: 'marketplace',
        vatIncluded: true,
        vatRatePct: 11,
        sourceUrl: 'https://example.com/solo',
        sourceName: 'Solo Store',
        checkedAt: '2026-12-11',
      },
    ]);
    expect(single.singleSource).toBe(true);
    expect(single.distinctSourceCount).toBe(1);

    const inv = computeEquipmentInventory([], [
      hydrateProjectorHead({
        id: 'c1-p1',
        name: 'L630U',
        groupId: 'g1',
        specId: 'epson-eb-l630u',
        position: { x: 0, y: 3, z: 0 },
      }),
    ]);
    const csv = inventoryToCsv(inv, {
      projectName: 'VAT Test',
      snapshotDate: '2026-12-11',
      revision: 'r1',
    });
    expect(csv.toLowerCase()).toContain('vat_basis');
    expect(csv).toContain('PPN');
  });

  test('C3-C4: EB-L210SF uses peak 260W powerWatts for sizing, dated official offset sources, and documented ID price variance', () => {
    const l210sf = resolveProjectorSpec('epson-eb-l210sf').spec;
    expect(l210sf.powerWatts).toBe(260);
    expect(l210sf.powerWattsMax).toBe(260);
    expect(l210sf.specSources?.some((s) => s.kind === 'official' && s.url.startsWith('https://'))).toBe(true);
    expect(l210sf.notes?.toLowerCase()).toContain('11:1');
    expect(l210sf.prices?.[0]?.variantNote?.toLowerCase()).toContain('ppn');
    expect(l210sf.prices?.[0]?.variantNote?.toLowerCase()).toContain('garansi');
  });

  test('C6-C8: deprecates mixed Christie Captiva legacy spec and keeps verified infra citations dated', () => {
    const captiva = resolveProjectorSpec('christie-captiva-dhd107-gs').spec;
    expect(captiva.status).toBe('deprecated');
    expect(captiva.provenance).toBe('estimated');
    expect(searchCatalog('captiva', { verifiedOnly: true }).totalCount).toBe(0);
  });

  test('C9: auditCatalogConsistency detects aspect ratio mismatch, port/control parity, duplicate SKUs, stale quotes, http URLs & single-source prices', () => {
    const baseProj = resolveProjectorSpec('epson-eb-l210sf').spec;

    // 1. aspectRatioLabel vs resX/resY mismatch
    const badAspect = auditCatalogConsistency({
      projectors: { bad1: { ...baseProj, id: 'bad1', resX: 1920, resY: 1080, aspectRatioLabel: '4:3' } },
    });
    expect(badAspect.valid).toBe(false);
    expect(badAspect.errors.some((e) => e.includes('aspectRatioLabel'))).toBe(true);

    // 2. control vs ports parity
    const badCtrl = auditCatalogConsistency({
      projectors: {
        bad2: {
          ...baseProj,
          id: 'bad2',
          ports: [{ connector: 'HDMI', direction: 'in', count: 1, signal: 'video' }],
          control: { pjlink: 'class2', lan: true, rs232: true },
        },
      },
    });
    expect(badCtrl.valid).toBe(false);
    expect(badCtrl.errors.some((e) => e.includes('control.lan'))).toBe(true);
    expect(badCtrl.errors.some((e) => e.includes('control.rs232'))).toBe(true);

    // 3. duplicate SKU across two distinct IDs
    const dupSku = auditCatalogConsistency({
      projectors: {
        pA: { ...baseProj, id: 'pA', skus: ['DUP-SKU-1'] },
        pB: { ...baseProj, id: 'pB', skus: ['DUP-SKU-1'] },
      },
    });
    expect(dupSku.valid).toBe(false);
    expect(dupSku.errors.some((e) => e.toLowerCase().includes('duplicate sku'))).toBe(true);

    // 4. stale price quote
    const stale = auditCatalogConsistency(
      {
        projectors: {
          stale1: {
            ...baseProj,
            id: 'stale1',
            prices: [
              {
                amount: 10_000_000,
                currency: 'IDR',
                priceType: 'retail',
                sourceUrl: 'https://example.com/1',
                sourceName: 'Store 1',
                checkedAt: '2026-10-01',
              },
            ],
          },
        },
      },
      { nowDate: new Date('2026-12-11T00:00:00Z'), failOnStaleQuotes: true },
    );
    expect(stale.valid).toBe(false);
    expect(stale.errors.some((e) => e.toLowerCase().includes('stale'))).toBe(true);

    // 5. non-https URL rejected
    const insecureUrl = auditCatalogConsistency({
      projectors: {
        http1: {
          ...baseProj,
          id: 'http1',
          specSources: [{ url: 'http://insecure.example.com/spec', kind: 'official', checkedAt: '2026-12-11' }],
        },
      },
    });
    expect(insecureUrl.valid).toBe(false);
    expect(insecureUrl.errors.some((e) => e.includes('https://'))).toBe(true);

    // 6. requireMultiSourcePrices flags single-source priced entries
    const singleSrc = auditCatalogConsistency(
      {
        projectors: {
          s1: {
            ...baseProj,
            id: 's1',
            prices: [
              {
                amount: 38_192_880,
                currency: 'IDR',
                priceType: 'marketplace',
                sourceUrl: 'https://example.com/solo',
                sourceName: 'Solo Store',
                checkedAt: '2026-12-11',
              },
            ],
          },
        },
      },
      { requireMultiSourcePrices: true },
    );
    expect(singleSrc.valid).toBe(false);
    expect(singleSrc.errors.some((e) => e.toLowerCase().includes('single-source'))).toBe(true);
  });

  test('D10: includes verified supporting equipment catalogs (mounts, rigging, screen, UPS/sequencer, speakON cable)', () => {
    expect(Object.keys(SUPPORTING_EQUIPMENT_CATALOG).length).toBeGreaterThanOrEqual(4);
    for (const id of [
      'chief-rpau-mount',
      'doughty-t58860-trigger-clamp',
      'doughty-t58020-safety-bond',
      'da-lite-fast-fold-1610-305',
      'apc-srt3000xli',
      'furman-cn-3600se',
      'cable-klotz-ly225-speakon-15m',
    ]) {
      const item = getEquipmentSpecById(id);
      expect(item).not.toBeNull();
      expect(item!.specSources.length).toBeGreaterThan(0);
      expect(item!.specSources[0]!.url).toMatch(/^https:\/\//);
    }
    expect(POWER_CATALOG['apc-srt3000xli']?.voltageV).toBe(230);
    expect(searchCatalog('', { categories: ['rigging'] }).items.length).toBeGreaterThanOrEqual(3);
    expect(searchCatalog('', { categories: ['projection-screen'] }).items.length).toBeGreaterThanOrEqual(1);
    expect(validateCatalogProvenance({ requireStrictManifests: true, failOnStaleQuotes: true }).valid).toBe(true);
  });
});
