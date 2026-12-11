import { buildPriceRefreshQueue } from '../packages/core/src';

export { buildPriceRefreshQueue };

if (import.meta.main) {
  const report = buildPriceRefreshQueue();
  console.log(
    `catalog:price-queue (${report.generatedAt.slice(0, 10)}) — scanned=${report.totalCatalogScanned} | stale(>30d)=${report.staleCount} | singleSource=${report.singleSourceCount} | unpriced=${report.unpricedCount}`,
  );
  for (const item of report.items) {
    const urlStr =
      item.urls.length > 0
        ? item.urls.join(', ')
        : '(no store URL yet — check docs/data/SOURCING_BACKLOG.md)';
    console.log(
      `  [${item.priority.toUpperCase()}] ${item.reason} | ${item.category}/${item.id} (${item.brand} ${item.model}) | checkedAt=${item.oldestCheckedAt ?? 'n/a'} | ${urlStr}`,
    );
  }
}
