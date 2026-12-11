import { describe, expect, test } from 'bun:test';
import {
  computeEquipmentInventory,
  computeKeystonePixelRetention,
  createProjectFromPreset,
  DEFAULT_PROJECTOR_SPEC_ID,
  getProjectorSpec,
  hydrateProjectorHead,
  matchCatalogSpecByModelAndThrow,
  measureHead,
  MEDIA_SERVER_CATALOG,
  PROJECTOR_CATALOG,
  resolveProjectorSpec,
  searchCatalog,
  SENSOR_CATALOG,
  summarizePriceQuotes,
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
});
