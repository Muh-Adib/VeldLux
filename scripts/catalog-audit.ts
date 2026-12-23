import {
  ATMOSPHERE_CATALOG,
  AUDIO_CATALOG,
  AVOIP_CATALOG,
  CABLE_CATALOG,
  CONTROL_DEVICE_CATALOG,
  CONTROL_POWER_CATALOG,
  DISPLAY_CONTROLLER_CATALOG,
  LED_PROCESSOR_CATALOG,
  LED_WALL_CATALOG,
  LIGHTING_CATALOG,
  MEDIA_SERVER_CATALOG,
  POWER_CATALOG,
  PROJECTOR_CATALOG,
  SENSOR_CATALOG,
  SIGNAL_PROCESSOR_CATALOG,
  SUPPORTING_EQUIPMENT_CATALOG,
  SWITCH_CATALOG,
  summarizePriceQuotes,
  validateCatalogProvenance,
} from '../packages/core/src';

const strict = process.argv.includes('--strict');
const requireMultiSource = process.argv.includes('--require-multi-source');
const audit = validateCatalogProvenance({
  requireStrictManifests: strict,
  failOnStaleQuotes: strict,
  requireMultiSourcePrices: requireMultiSource,
});

const infraCount =
  Object.keys(MEDIA_SERVER_CATALOG).length +
  Object.keys(DISPLAY_CONTROLLER_CATALOG).length +
  Object.keys(AVOIP_CATALOG).length +
  Object.keys(SWITCH_CATALOG).length +
  Object.keys(CONTROL_DEVICE_CATALOG).length +
  Object.keys(CABLE_CATALOG).length +
  Object.keys(POWER_CATALOG).length +
  Object.keys(SUPPORTING_EQUIPMENT_CATALOG).length +
  Object.keys(SIGNAL_PROCESSOR_CATALOG).length;

const stats = {
  projectors: Object.keys(PROJECTOR_CATALOG).length,
  sensors: Object.keys(SENSOR_CATALOG).length,
  audio: Object.keys(AUDIO_CATALOG).length,
  infra: infraCount,
  lighting: Object.keys(LIGHTING_CATALOG).length,
  ledWalls: Object.keys(LED_WALL_CATALOG).length,
  ledProcessors: Object.keys(LED_PROCESSOR_CATALOG).length,
  atmosphere: Object.keys(ATMOSPHERE_CATALOG).length,
  controlPower: Object.keys(CONTROL_POWER_CATALOG).length,
};

let verifiedPriceCount = 0;
let unverifiedPriceCount = 0;
let stalePriceCount = 0;
let wideSpreadCount = 0;
let singleSourceCount = 0;

for (const spec of [
  ...Object.values(PROJECTOR_CATALOG),
  ...Object.values(SENSOR_CATALOG),
  ...Object.values(AUDIO_CATALOG),
  ...Object.values(CABLE_CATALOG),
  ...Object.values(SIGNAL_PROCESSOR_CATALOG),
]) {
  if (spec.id === 'custom-free-lens') continue;
  const summary = summarizePriceQuotes(spec.prices);
  if (summary.hasIdrQuotes) verifiedPriceCount += 1;
  else unverifiedPriceCount += 1;
  if (summary.hasStaleQuotes) stalePriceCount += 1;
  if (summary.hasWideSpread) wideSpreadCount += 1;
  if (summary.singleSource) singleSourceCount += 1;
}

if (!audit.valid) {
  console.error(`❌ catalog:audit failed (${audit.errors.length} issue(s)):`);
  for (const err of audit.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `✅ catalog:audit passed (strict=${strict}) — projectors=${stats.projectors} sensors=${stats.sensors} audio=${stats.audio} infra=${stats.infra} lighting=${stats.lighting} ledWalls=${stats.ledWalls} ledProcessors=${stats.ledProcessors} atmosphere=${stats.atmosphere} controlPower=${stats.controlPower} | verifiedIdr=${verifiedPriceCount} unverifiedIdr=${unverifiedPriceCount} singleSource=${singleSourceCount} staleQuotes=${stalePriceCount} wideSpread=${wideSpreadCount}`,
);
