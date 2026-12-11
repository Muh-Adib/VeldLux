import {
  ATMOSPHERE_CATALOG,
  LED_WALL_CATALOG,
  LIGHTING_CATALOG,
  PROJECTOR_CATALOG,
  summarizePriceQuotes,
  validateCatalogProvenance,
} from '../packages/core/src';

const strict = process.argv.includes('--strict');
const audit = validateCatalogProvenance({ requireStrictManifests: strict });

const stats = {
  projectors: Object.keys(PROJECTOR_CATALOG).length,
  lighting: Object.keys(LIGHTING_CATALOG).length,
  ledWalls: Object.keys(LED_WALL_CATALOG).length,
  atmosphere: Object.keys(ATMOSPHERE_CATALOG).length,
};

let unverifiedPriceCount = 0;
let stalePriceCount = 0;
let wideSpreadCount = 0;

for (const spec of Object.values(PROJECTOR_CATALOG)) {
  if (spec.id === 'custom-free-lens') continue;
  const summary = summarizePriceQuotes(spec.prices);
  if (!summary.hasIdrQuotes) unverifiedPriceCount += 1;
  if (summary.hasStaleQuotes) stalePriceCount += 1;
  if (summary.hasWideSpread) wideSpreadCount += 1;
}

if (!audit.valid) {
  console.error(`❌ catalog:audit failed (${audit.errors.length} issue(s)):`);
  for (const err of audit.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `✅ catalog:audit passed (strict=${strict}) — projectors=${stats.projectors} lighting=${stats.lighting} ledWalls=${stats.ledWalls} atmosphere=${stats.atmosphere} | unverifiedIdrPrices=${unverifiedPriceCount} staleQuotes=${stalePriceCount} wideSpread=${wideSpreadCount}`,
);
