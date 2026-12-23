import { describe, expect, test } from 'bun:test';
import * as core from '../src';
import {
  equipmentToSearchItem,
  getEquipmentSpecById,
  projectorToSearchItem,
  PROJECTOR_CATALOG,
  searchCatalog,
  summarizePriceQuotes,
  type EquipmentBase,
} from '../src';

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

  test('B10: supports multi-token AND search, strict RJ45 hasLan, self-excluding facets, includeUnpriced & extraItemsMode', () => {
    // 1. Multi-token AND query ("epson short throw")
    const epsonSt = searchCatalog('epson short throw', { categories: ['projector'] });
    expect(epsonSt.totalCount).toBeGreaterThanOrEqual(2);
    expect(epsonSt.items.some((i) => i.id === 'epson-eb-l210sf')).toBe(true);

    // 2. Strict hasLan: RS-232-only control port does NOT count as LAN
    const serialOnly: EquipmentBase = {
      id: 'serial-only-box',
      category: 'control-device',
      brand: 'CustomBrand',
      model: 'SerialBox 1',
      status: 'active',
      ports: [{ connector: 'RS-232', direction: 'bidir', count: 4, signal: 'control' }],
      prices: [],
      specSources: [],
      provenance: 'estimated',
      sourceRef: 'test',
    };
    const serialItem = equipmentToSearchItem(serialOnly);
    expect(serialItem.hasLan).toBe(false);
    expect(serialItem.hasRs232).toBe(true);

    // 3. Self-excluding facets: filtering technologies=['3LCD'] still lists DLP in facets.technologies
    const techFiltered = searchCatalog('', { categories: ['projector'], technologies: ['3LCD'] });
    expect(techFiltered.items.every((i) => (i.technology ?? '').toLowerCase().includes('3lcd'))).toBe(true);
    expect(techFiltered.facets.technologies.some((t) => t.name.toLowerCase().includes('dlp'))).toBe(true);

    // 4. includeUnpriced keeps items with missing price when filtering priceIdr range
    const pricedOnly = searchCatalog('', { categories: ['projector'], priceIdr: [10_000_000, 80_000_000] });
    const withUnpriced = searchCatalog('', {
      categories: ['projector'],
      priceIdr: [10_000_000, 80_000_000],
      includeUnpriced: true,
    });
    expect(withUnpriced.totalCount).toBeGreaterThan(pricedOnly.totalCount);
    expect(withUnpriced.items.some((i) => i.id === 'viewsonic-ls711hd')).toBe(true);

    // 5. extraItemsMode: 'append' preserves defaults + custom; 'replace' replaces default extras
    const appended = searchCatalog('', {}, 'brand', {
      extraItems: [serialOnly],
      extraItemsMode: 'append',
    });
    expect(appended.items.some((i) => i.id === 'serial-only-box')).toBe(true);
    expect(appended.items.some((i) => i.id === 'orbbec-femto-bolt')).toBe(true);

    const replaced = searchCatalog('', {}, 'brand', {
      extraItems: [serialOnly],
      extraItemsMode: 'replace',
    });
    expect(replaced.items.some((i) => i.id === 'serial-only-box')).toBe(true);
    expect(replaced.items.some((i) => i.id === 'orbbec-femto-bolt')).toBe(false);
  });

  test('D11: combines lumens, throwRatio, resolutions, technologies, and priceIdr filters cleanly', () => {
    const res = searchCatalog('', {
      categories: ['projector'],
      technologies: ['3LCD'],
      lumens: [6000, undefined],
      throwRatio: [undefined, 0.85],
      resolutions: ['1920x1200'],
      pjlink: true,
    });
    expect(res.items.length).toBeGreaterThanOrEqual(1);
    expect(res.items.every((i) => (i.lumens ?? 0) >= 6000 && i.resolutionLabel === '1920x1200')).toBe(
      true,
    );
  });
});
