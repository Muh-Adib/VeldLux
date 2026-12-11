import { describe, expect, test } from 'bun:test';
import * as core from '../src';
import { getEquipmentSpecById, projectorToSearchItem, PROJECTOR_CATALOG, searchCatalog, summarizePriceQuotes } from '../src';

describe('Phase 3 — Pure-core catalogSearch & Brand Mode facets', () => {
  test('normalizes tokens so EBL210SF and V11HA75080 both find EB-L210SF', () => {
    const byModel = searchCatalog('EBL210SF', { categories: ['projector'] });
    expect(byModel.items.some((i) => i.id === 'epson-eb-l210sf')).toBe(true);

    const bySku = searchCatalog('V11HA75080', { categories: ['projector'] });
    expect(bySku.items[0]?.id).toBe('epson-eb-l210sf');
  });

  test('computes multi-brand facets with accurate counts even when brand filter is active', () => {
    const res = searchCatalog('', { categories: ['projector'], brands: ['Epson'] }, 'lumens');
    expect(res.items.every((i) => i.brand === 'Epson')).toBe(true);
    expect(res.facets.brands.some((b) => b.name === 'ViewSonic' && b.count >= 4)).toBe(true);
    expect(res.facets.brands.some((b) => b.name === 'Epson' && b.count >= 7)).toBe(true);
    for (let i = 1; i < res.items.length; i++) {
      expect((res.items[i - 1]!.lumens ?? 0) >= (res.items[i]!.lumens ?? 0)).toBe(true);
    }
  });

  test('combines throw ratio, LAN/PJLink, verifiedOnly, and optical shift filters', () => {
    const stVerified = searchCatalog('', {
      categories: ['projector'],
      throwRatio: [0.4, 0.55],
      hasLan: true,
      pjlink: true,
      verifiedOnly: true,
    });
    expect(stVerified.items.length).toBeGreaterThanOrEqual(4);
    expect(stVerified.items.some((i) => i.id === 'viewsonic-ls711hd')).toBe(false);
    expect(stVerified.items.some((i) => i.id === 'epson-eb-l210sf')).toBe(true);
    expect(stVerified.items.some((i) => i.id === 'benq-lh820st')).toBe(true);
    expect(stVerified.items.some((i) => i.id === 'optoma-zh450st')).toBe(true);

    const withShift = searchCatalog('', { categories: ['projector'], hasOpticalShift: true });
    expect(withShift.items.every((i) => i.hasOpticalShift)).toBe(true);
    expect(withShift.items.some((i) => i.id === 'epson-eb-l210sf')).toBe(false);
  });

  test('getEquipmentSpecById resolves specs and projectorToSearchItem builds honest price label', () => {
    const spec = getEquipmentSpecById('epson-eb-l210sf');
    expect(spec).not.toBeNull();
    expect(spec!.brand).toBe('Epson');
    const expectedMedian = summarizePriceQuotes(PROJECTOR_CATALOG['epson-eb-l210sf']!.prices).idrMedian;
    expect(spec!.priceSummary.hasIdrQuotes).toBe(true);
    expect(spec!.priceSummary.idrMedian).toBe(expectedMedian);

    const ls711 = projectorToSearchItem(PROJECTOR_CATALOG['viewsonic-ls711hd']!);
    expect(ls711.priceSummary.label).toBe('Harga belum terverifikasi');
    expect(ls711.hasLan).toBe(false);
  });

  test('A11: indexes lighting, LED wall, atmosphere, and control-device catalogs without global mutable state', () => {
    const wash = getEquipmentSpecById('chauvet-rogue-r2x-wash');
    expect(wash).not.toBeNull();
    expect(wash!.category).toBe('lighting');
    expect(wash!.brand).toBe('Chauvet Professional');
    expect(wash!.verified).toBe(true);

    expect(searchCatalog('', { categories: ['lighting'] }).totalCount).toBeGreaterThanOrEqual(7);
    expect(searchCatalog('', { categories: ['led-wall'] }).totalCount).toBeGreaterThanOrEqual(3);
    expect(searchCatalog('', { categories: ['atmosphere'] }).totalCount).toBeGreaterThanOrEqual(4);
    expect(searchCatalog('', { categories: ['control-device'] }).totalCount).toBeGreaterThanOrEqual(2);

    expect('registerSearchableCatalog' in core).toBe(false);
  });
});
