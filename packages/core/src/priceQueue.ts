import { summarizePriceQuotes } from './catalog';
import { AUDIO_CATALOG } from './catalogs/audio';
import {
  AVOIP_CATALOG,
  CABLE_CATALOG,
  CONTROL_DEVICE_CATALOG,
  DISPLAY_CONTROLLER_CATALOG,
  MEDIA_SERVER_CATALOG,
  POWER_CATALOG,
  SUPPORTING_EQUIPMENT_CATALOG,
  SWITCH_CATALOG,
} from './catalogs/infrastructure';
import { PROJECTOR_CATALOG } from './catalogs/projectors';
import { SENSOR_CATALOG } from './catalogs/sensors';
import {
  ATMOSPHERE_CATALOG,
  LED_WALL_CATALOG,
  LIGHTING_CATALOG,
} from './equipmentP0';
import type { PriceQuote } from './types';

export interface PriceRefreshQueueEntry {
  id: string;
  category: string;
  brand: string;
  model: string;
  reason: 'stale-quote' | 'single-source' | 'unpriced';
  priority: 'high' | 'medium' | 'low';
  oldestCheckedAt: string | null;
  quoteCount: number;
  urls: string[];
}

export interface PriceRefreshQueueReport {
  generatedAt: string;
  totalCatalogScanned: number;
  staleCount: number;
  singleSourceCount: number;
  unpricedCount: number;
  items: PriceRefreshQueueEntry[];
}

export interface CatalogPriceCandidate {
  id: string;
  brand: string;
  model: string;
  category?: string;
  status?: string;
  prices?: PriceQuote[];
}

function collectDefaultEntries(): CatalogPriceCandidate[] {
  return [
    ...Object.values(PROJECTOR_CATALOG).map((p) => ({ ...p, category: 'projector' })),
    ...Object.values(SENSOR_CATALOG),
    ...Object.values(AUDIO_CATALOG),
    ...Object.values(MEDIA_SERVER_CATALOG),
    ...Object.values(DISPLAY_CONTROLLER_CATALOG),
    ...Object.values(AVOIP_CATALOG),
    ...Object.values(SWITCH_CATALOG),
    ...Object.values(CONTROL_DEVICE_CATALOG),
    ...Object.values(CABLE_CATALOG),
    ...Object.values(POWER_CATALOG),
    ...Object.values(SUPPORTING_EQUIPMENT_CATALOG),
    ...Object.values(LIGHTING_CATALOG),
    ...Object.values(LED_WALL_CATALOG),
    ...Object.values(ATMOSPHERE_CATALOG),
  ];
}

/**
 * D7: Builds a prioritized queue of catalog entries whose Indonesian store quotes
 * are stale (>30 days), backed by only a single vendor (`singleSource`), or still unpriced.
 */
export function buildPriceRefreshQueue(
  nowDate: Date = new Date(),
  entries: CatalogPriceCandidate[] = collectDefaultEntries(),
): PriceRefreshQueueReport {
  const items: PriceRefreshQueueEntry[] = [];
  let staleCount = 0;
  let singleSourceCount = 0;
  let unpricedCount = 0;

  for (const e of entries) {
    if (e.id === 'custom-free-lens' || e.status === 'deprecated' || e.status === 'discontinued') {
      continue;
    }
    const prices = e.prices ?? [];
    const summary = summarizePriceQuotes(prices, nowDate);
    const urls = [...new Set(prices.map((q) => q.sourceUrl).filter(Boolean))];
    const checkedDates = prices
      .map((q) => q.checkedAt)
      .filter((d): d is string => Boolean(d))
      .sort();
    const oldestCheckedAt = checkedDates[0] ?? null;

    if (summary.hasStaleQuotes) {
      staleCount += 1;
      items.push({
        id: e.id,
        category: e.category ?? 'equipment',
        brand: e.brand,
        model: e.model,
        reason: 'stale-quote',
        priority: 'high',
        oldestCheckedAt,
        quoteCount: prices.length,
        urls,
      });
    } else if (summary.singleSource) {
      singleSourceCount += 1;
      items.push({
        id: e.id,
        category: e.category ?? 'equipment',
        brand: e.brand,
        model: e.model,
        reason: 'single-source',
        priority: 'medium',
        oldestCheckedAt,
        quoteCount: prices.length,
        urls,
      });
    } else if (!summary.hasIdrQuotes) {
      unpricedCount += 1;
      items.push({
        id: e.id,
        category: e.category ?? 'equipment',
        brand: e.brand,
        model: e.model,
        reason: 'unpriced',
        priority: 'low',
        oldestCheckedAt,
        quoteCount: 0,
        urls: [],
      });
    }
  }

  const prioRank: Record<PriceRefreshQueueEntry['priority'], number> = {
    high: 0,
    medium: 1,
    low: 2,
  };
  items.sort((a, b) => prioRank[a.priority] - prioRank[b.priority] || a.id.localeCompare(b.id));

  return {
    generatedAt: nowDate.toISOString(),
    totalCatalogScanned: entries.length,
    staleCount,
    singleSourceCount,
    unpricedCount,
    items,
  };
}
