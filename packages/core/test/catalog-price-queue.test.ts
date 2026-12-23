import { describe, expect, test } from 'bun:test';
import {
  buildPriceRefreshQueue,
  buildProjectInventory,
  createProjectFromPreset,
  hydrateProjectorHead,
  type EquipmentBase,
} from '../src';

describe('D7: Managed Price Refresh Queue & History Audit Badges', () => {
  test('buildPriceRefreshQueue prioritizes stale (>30d), single-source & unpriced active catalog entries', () => {
    const fakeEntries: Array<Pick<EquipmentBase, 'id' | 'brand' | 'model' | 'category' | 'status' | 'prices'>> = [
      {
        id: 'stale-entry',
        brand: 'Epson',
        model: 'Old Quote',
        category: 'projector',
        status: 'active',
        prices: [
          {
            amount: 10_000_000,
            currency: 'IDR',
            priceType: 'retail',
            sourceUrl: 'https://example.com/a',
            sourceName: 'Store A',
            checkedAt: '2026-10-01', // >30 days stale
          },
          {
            amount: 10_500_000,
            currency: 'IDR',
            priceType: 'retail',
            sourceUrl: 'https://example.com/b',
            sourceName: 'Store B',
            checkedAt: '2026-10-01',
          },
        ],
      },
      {
        id: 'single-source-entry',
        brand: 'JBL',
        model: 'One Store',
        category: 'audio',
        status: 'active',
        prices: [
          {
            amount: 5_000_000,
            currency: 'IDR',
            priceType: 'retail',
            sourceUrl: 'https://example.com/c',
            sourceName: 'Store C',
            checkedAt: '2026-12-10',
          },
        ],
      },
      {
        id: 'unpriced-entry',
        brand: 'Barco',
        model: 'B2B RFQ',
        category: 'projector',
        status: 'active',
        prices: [],
      },
    ];

    const queue = buildPriceRefreshQueue(new Date('2026-12-11T00:00:00Z'), fakeEntries);
    expect(queue.items.length).toBe(3);
    const stale = queue.items.find((i) => i.id === 'stale-entry')!;
    expect(stale.reason).toBe('stale-quote');
    expect(stale.priority).toBe('high');
    expect(stale.urls.length).toBe(2);

    const single = queue.items.find((i) => i.id === 'single-source-entry')!;
    expect(single.reason).toBe('single-source');
    expect(single.priority).toBe('medium');

    const unpriced = queue.items.find((i) => i.id === 'unpriced-entry')!;
    expect(unpriced.reason).toBe('unpriced');

    // Also verifies live catalog queue executes cleanly with zero crashes
    const liveQueue = buildPriceRefreshQueue(new Date('2026-12-11T00:00:00Z'));
    expect(liveQueue.totalCatalogScanned).toBeGreaterThan(30);
  });

  test('buildProjectInventory surfaces singleSource and hasStaleQuotes audit flags for UI badges', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.projectors = [
      hydrateProjectorHead({
        id: 'd7-pj',
        name: 'D7 PJ',
        groupId: '',
        specId: 'epson-eb-l630su', // single-source IDR quote in catalog
        position: { x: 2, y: 3, z: 2 },
      }),
    ];
    const inv = buildProjectInventory(project);
    const pjLine = inv.lines.find((l) => l.kind === 'epson-eb-l630su')!;
    expect(pjLine.singleSource).toBe(true);
    expect(pjLine.hasStaleQuotes).toBe(false);
  });
});
