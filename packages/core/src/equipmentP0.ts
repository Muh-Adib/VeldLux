import {
  PROJECTOR_CATALOG,
  resolveEquipmentMainsDrawW,
  resolveProjectorSpec,
  summarizePriceQuotes,
} from './catalog';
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
import { SENSOR_CATALOG } from './catalogs/sensors';
import { SIGNAL_PROCESSOR_CATALOG } from './catalogs/signalPath';
import { CONTROL_POWER_CATALOG } from './catalogs/controlPower';
import { LED_PROCESSOR_CATALOG, LED_SYSTEM_CABLE_CATALOG, LED_WALL_CATALOG } from './catalogs/ledWall';
import { resolveLedProcessorId } from './ledWall';
import type {
  ControlPowerSpec,
  PowerLinkSpec,
  AtmosphereDeviceSpec,
  CableReachRule,
  CableSpec,
  DeviceDimensionsMm,
  EquipmentBase,
  FieldProvenance,
  LedWallGroup,
  LedWallSpec,
  LightingSpec,
  PriceQuote,
  ProjectorHead,
  ProjectorSpec,
  ProvenancedValue,
  SpecSource,
  SignalProcessorSpec,
  StageFixture,
} from './types';

const POWER_HEADROOM_PCT = 20;

/** ADR-0006 research §7 (accessed 2026-12-24). */
const CHAUVET_R2X_LINK_REF =
  'Chauvet Rogue R2X Wash product page: "4 units @ 120 V; 7 units @ 208 V; 8 units @ 230 V" (QRG Rev3 snippet says 9 @ 230 V, unverified)';
const SLIMPAR_Q12_LINK_REF = 'Chauvet DJ SlimPAR Q12 BT: "Power Linking: 11 units @ 120 V; 20 units @ 230 V"';

export const LIGHTING_CATALOG: Record<string, LightingSpec> = {
  'generic-led-par-rgbw': {
    id: 'generic-led-par-rgbw',
    brand: 'Generic',
    model: 'LED PAR RGBW (kelas umum, estimasi — tanpa datasheet)',
    category: 'led-par',
    datasheetUrl: 'in-repo://catalog/lighting/generic-led-par-rgbw',
    lumens: { value: 4500, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    powerWattsMax: { value: 180, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    beamAngleDeg: { value: 25, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    fieldAngleDeg: { value: 40, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    colorSystem: 'rgbw',
    panRangeDeg: null,
    tiltRangeDeg: null,
    dmxModes: [
      { name: '4ch-RGBW', channelCount: 4, footprint: ['R', 'G', 'B', 'W'] },
      { name: '8ch-RGBW', channelCount: 8, footprint: ['Dim', 'R', 'G', 'B', 'W', 'Strobe', 'Macro', 'Speed'] },
    ],
    ipRequired: false,
  },
  'generic-spot-moving-head': {
    id: 'generic-spot-moving-head',
    brand: 'Generic',
    model: 'Spot moving head (kelas umum, estimasi — tanpa datasheet)',
    category: 'moving-head',
    datasheetUrl: 'in-repo://catalog/lighting/generic-spot-moving-head',
    lumens: { value: 12000, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    powerWattsMax: { value: 380, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    beamAngleDeg: { value: 14, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    fieldAngleDeg: { value: 22, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    colorSystem: 'cmy',
    panRangeDeg: [0, 540],
    tiltRangeDeg: [0, 270],
    dmxModes: [
      { name: '16ch-Standard', channelCount: 16 },
      { name: '24ch-Extended', channelCount: 24 },
    ],
    ipRequired: true,
  },
  'generic-fountain-wash': {
    id: 'generic-fountain-wash',
    brand: 'Generic',
    model: 'Flood wash IP65 (kelas umum, estimasi — tanpa datasheet)',
    category: 'wash',
    datasheetUrl: 'in-repo://catalog/lighting/generic-fountain-wash',
    lumens: { value: 6200, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    powerWattsMax: { value: 180, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    beamAngleDeg: { value: 30, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    fieldAngleDeg: { value: 48, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    colorSystem: 'rgbw',
    panRangeDeg: null,
    tiltRangeDeg: null,
    dmxModes: [{ name: '6ch-RGBW', channelCount: 6 }],
    ipRequired: false,
  },
  'unknown-lumens-fixture': {
    id: 'unknown-lumens-fixture',
    brand: 'Unverified',
    model: 'Custom Unmeasured Fixture (Unknown Lumens)',
    category: 'wash',
    datasheetUrl: 'in-repo://catalog/lighting/unknown-lumens-fixture',
    lumens: { value: null, provenance: 'user-provided', sourceRef: 'missing-datasheet' },
    powerWattsMax: { value: 220, provenance: 'user-provided', sourceRef: 'operator-input' },
    beamAngleDeg: { value: 30, provenance: 'user-provided', sourceRef: 'operator-input' },
    fieldAngleDeg: { value: 45, provenance: 'derived', sourceRef: '1.5x-beam-angle' },
    colorSystem: 'rgb',
    panRangeDeg: null,
    tiltRangeDeg: null,
    dmxModes: [{ name: '4ch-Basic', channelCount: 4 }],
    ipRequired: false,
  },
  'chauvet-rogue-r2x-wash': {
    id: 'chauvet-rogue-r2x-wash',
    brand: 'Chauvet Professional',
    model: 'Rogue R2X Wash (19x25W RGBW)',
    category: 'moving-head',
    datasheetUrl: 'https://chauvetprofessional.com/product/rogue-r2x-wash/',
    lumens: { value: null, provenance: 'datasheet', sourceRef: 'manufacturer publishes lux @ 5m; ANSI lumens unquoted' },
    powerWattsMax: { value: 346, provenance: 'datasheet', sourceRef: 'Chauvet Rogue R2X Wash 342-346 W max' },
    beamAngleDeg: { value: 7.3, provenance: 'datasheet', sourceRef: 'Chauvet 7.3-35.2 deg beam zoom' },
    fieldAngleDeg: { value: 64.3, provenance: 'datasheet', sourceRef: 'Chauvet 7.3-64.3 deg field zoom' },
    colorSystem: 'rgbw',
    panRangeDeg: [0, 540],
    tiltRangeDeg: [0, 270],
    dmxModes: [
      { name: '15ch-Basic', channelCount: 15 },
      { name: '17ch', channelCount: 17 },
      { name: '22ch-Standard', channelCount: 22 },
      { name: '33ch', channelCount: 33 },
      { name: '33ch-MS', channelCount: 33 },
      { name: '54ch', channelCount: 54 },
      { name: '54ch-MS', channelCount: 54 },
      { name: '56ch-5ZonePixel', channelCount: 56 },
    ],
    ipRequired: true,
    dimensionsMm: {
      w: 306,
      h: 398,
      d: 218,
      provenance: 'datasheet',
      datasheetUrl: 'https://chauvetprofessional.com/product/rogue-r2x-wash/',
      sourceRef: 'Chauvet "218 x 306 x 398 mm" (axes unlabeled on page; read as Chauvet L x W x H), accessed 2026-12-24',
    },
    powerLink: {
      inputConnector: 'powerCON',
      outputConnector: 'powerCON',
      linkMaxUnits: [
        { voltageV: 120, units: { value: 4, provenance: 'datasheet', sourceRef: CHAUVET_R2X_LINK_REF } },
        { voltageV: 208, units: { value: 7, provenance: 'datasheet', sourceRef: CHAUVET_R2X_LINK_REF } },
        { voltageV: 230, units: { value: 8, provenance: 'datasheet', sourceRef: CHAUVET_R2X_LINK_REF } },
      ],
      currentA: [
        { voltageV: 120, amps: { value: 2.85, provenance: 'datasheet', sourceRef: 'Chauvet R2X Wash 342 W, 2.85 A @ 120 V' } },
        { voltageV: 208, amps: { value: 1.631, provenance: 'datasheet', sourceRef: 'Chauvet R2X Wash 338 W, 1.631 A @ 208 V' } },
        { voltageV: 230, amps: { value: 1.488, provenance: 'datasheet', sourceRef: 'Chauvet R2X Wash 344 W, 1.488 A @ 230 V' } },
      ],
    },
    specSources: [{ url: 'https://chauvetprofessional.com/product/rogue-r2x-wash/', kind: 'official', checkedAt: '2026-12-24' }],
  },
  'chauvet-slimpar-q12-bt': {
    id: 'chauvet-slimpar-q12-bt',
    brand: 'Chauvet DJ',
    model: 'SlimPAR Q12 BT (12x RGBA LED PAR)',
    category: 'led-par',
    datasheetUrl: 'https://www.chauvetdj.com/products/slimpar-q12-bt/',
    lumens: { value: null, provenance: 'datasheet', sourceRef: 'not published on product page' },
    powerWattsMax: { value: 48, provenance: 'datasheet', sourceRef: 'Chauvet DJ SlimPAR Q12 BT 48 W, .3 A @ 230 V' },
    beamAngleDeg: { value: null, provenance: 'datasheet', sourceRef: 'not published on product page' },
    fieldAngleDeg: { value: null, provenance: 'datasheet', sourceRef: 'not published on product page' },
    colorSystem: 'rgb',
    panRangeDeg: null,
    tiltRangeDeg: null,
    dmxModes: [
      { name: '12ch', channelCount: 12 },
      { name: '4ch', channelCount: 4 },
    ],
    ipRequired: false,
    powerLink: {
      inputConnector: 'unverified',
      outputConnector: 'unverified',
      linkMaxUnits: [
        { voltageV: 120, units: { value: 11, provenance: 'datasheet', sourceRef: SLIMPAR_Q12_LINK_REF } },
        { voltageV: 230, units: { value: 20, provenance: 'datasheet', sourceRef: SLIMPAR_Q12_LINK_REF } },
      ],
      currentA: [
        { voltageV: 120, amps: { value: 0.7, provenance: 'datasheet', sourceRef: 'Chauvet DJ SlimPAR Q12 BT 49 W, .7 A @ 120 V' } },
        { voltageV: 230, amps: { value: 0.3, provenance: 'datasheet', sourceRef: 'Chauvet DJ SlimPAR Q12 BT 48 W, .3 A @ 230 V' } },
      ],
    },
    specSources: [{ url: 'https://www.chauvetdj.com/products/slimpar-q12-bt/', kind: 'official', checkedAt: '2026-12-24' }],
  },
  'robe-robin-ledbeam-150': {
    id: 'robe-robin-ledbeam-150',
    brand: 'Robe',
    model: 'Robin LEDBeam 150 (7x40W RGBW)',
    category: 'moving-head',
    datasheetUrl: 'https://www.robe.cz/ledbeam-150',
    lumens: { value: null, provenance: 'datasheet', sourceRef: 'manufacturer publishes lux @ distance; ANSI lumens unquoted' },
    powerWattsMax: { value: 220, provenance: 'datasheet', sourceRef: 'Robe LEDBeam 150 max 220 W' },
    beamAngleDeg: { value: 3.8, provenance: 'datasheet', sourceRef: 'Robe 3.8-60 deg optical zoom min' },
    fieldAngleDeg: { value: 60, provenance: 'datasheet', sourceRef: 'Robe 3.8-60 deg optical zoom max' },
    colorSystem: 'rgbw',
    panRangeDeg: [0, 540],
    tiltRangeDeg: [0, 270],
    dmxModes: [
      { name: '16ch-Reduced', channelCount: 16 },
      { name: '22ch-Standard16bit', channelCount: 22 },
    ],
    ipRequired: true,
  },
};

export { LED_WALL_CATALOG, LED_PROCESSOR_CATALOG, LED_SYSTEM_CABLE_CATALOG } from './catalogs/ledWall';

export const ATMOSPHERE_CATALOG: Record<string, AtmosphereDeviceSpec> = {
  'generic-touring-hazer': {
    id: 'generic-touring-hazer',
    brand: 'Generic',
    model: 'Hazer berbasis air 1500 W (kelas umum, estimasi — tanpa datasheet)',
    datasheetUrl: 'in-repo://catalog/atmosphere/generic-touring-hazer',
    fluidType: 'water-based',
    outputM3Min: { value: 28, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    warmupTimeMin: { value: 8, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    powerWattsMax: { value: 1500, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    coverageRadiusM: 12,
    fogDensityModelHint: 0.15,
  },
  'generic-oil-hazer': {
    id: 'generic-oil-hazer',
    brand: 'Generic',
    model: 'Hazer berbasis minyak (kelas umum, estimasi — tanpa datasheet)',
    datasheetUrl: 'in-repo://catalog/atmosphere/generic-oil-hazer',
    fluidType: 'oil',
    outputM3Min: { value: null, provenance: 'user-provided', sourceRef: 'unrated-cfm' },
    warmupTimeMin: { value: 2, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    powerWattsMax: { value: 650, provenance: 'estimated', sourceRef: 'class estimate (no manufacturer datasheet)' },
    coverageRadiusM: 18,
    fogDensityModelHint: 0.1,
  },
  'mdg-atme-hazer': {
    id: 'mdg-atme-hazer',
    brand: 'MDG',
    model: 'ATMe CO2/N2 Haze Generator',
    datasheetUrl: 'https://www.mdgfog.com/',
    fluidType: 'oil',
    outputM3Min: { value: null, provenance: 'datasheet', sourceRef: 'fluid consumption 55-110 ml/hr at 1.38-2.76 bar' },
    warmupTimeMin: { value: null, provenance: 'user-provided', sourceRef: 'manufacturer ATMe manual warmup not retrieved' },
    powerWattsMax: { value: 715, provenance: 'datasheet', sourceRef: 'MDG ATMe 715 W specification' },
    coverageRadiusM: 20,
    fogDensityModelHint: 0.12,
  },
  'look-solutions-unique-21': {
    id: 'look-solutions-unique-21',
    brand: 'Look Solutions',
    model: 'Unique 2.1 Water-Based Hazer',
    datasheetUrl: 'https://www.looksolutions.com/',
    fluidType: 'water-based',
    outputM3Min: { value: null, provenance: 'datasheet', sourceRef: 'up to 100 ml/hr max output (~50 hrs per 2L canister)' },
    warmupTimeMin: { value: null, provenance: 'user-provided', sourceRef: 'manufacturer rapid heat-up not verified' },
    powerWattsMax: { value: 1500, provenance: 'datasheet', sourceRef: 'Look Solutions Unique 2.1 1500 W' },
    coverageRadiusM: 15,
    fogDensityModelHint: 0.14,
    dimensionsMm: {
      w: 250,
      h: 250,
      d: 470,
      provenance: 'datasheet',
      datasheetUrl: 'https://www.looksolutions.com/produkte/unique_2_1/2.html',
      sourceRef: 'Look Solutions "Maße (L x B x H) 47 x 25 x 25 cm" (accessed 2026-12-24)',
    },
  },
};

const VALID_PROVENANCE = new Set<FieldProvenance>(['datasheet', 'user-provided', 'derived', 'estimated']);

/** Optional 3D-model body size: finite positive mm; datasheet values must cite an https datasheet. */
function checkDeviceDimensions(label: string, dims: DeviceDimensionsMm | undefined, errors: string[]): void {
  if (!dims) return;
  for (const axis of ['w', 'h', 'd'] as const) {
    if (!Number.isFinite(dims[axis]) || dims[axis] <= 0) errors.push(`${label}.${axis}: must be a finite positive mm value`);
  }
  if (dims.provenance !== 'datasheet' && dims.provenance !== 'estimated') {
    errors.push(`${label}: invalid provenance "${String(dims.provenance)}"`);
  }
  if (dims.provenance === 'datasheet' && !/^https:\/\/.+/i.test(dims.datasheetUrl ?? '')) {
    errors.push(`${label}: datasheet dimensions need an https datasheetUrl`);
  }
}

function checkProvenancedField(
  name: string,
  pv: ProvenancedValue<number>,
  errors: string[],
): void {
  if (!VALID_PROVENANCE.has(pv.provenance)) {
    errors.push(`${name}: invalid provenance "${pv.provenance}"`);
  }
  if (pv.value !== null && (!Number.isFinite(pv.value) || pv.value < 0)) {
    errors.push(`${name}: non-null value must be finite >= 0`);
  }
}

function auditQuotesAndSources(
  label: string,
  prices: PriceQuote[] | undefined,
  specSources: SpecSource[] | undefined,
  isHttpsUrl: (u?: string) => boolean,
  errors: string[],
  options: { nowDate?: Date; maxPriceAgeDays?: number; failOnStaleQuotes?: boolean; requireMultiSourcePrices?: boolean } = {},
): void {
  const nowDate = options.nowDate ?? new Date('2026-12-11T00:00:00Z');
  const maxAgeDays = options.maxPriceAgeDays ?? 30;
  const maxAgeMs = maxAgeDays * 24 * 60 * 60 * 1000;

  for (const q of prices ?? []) {
    if (!Number.isFinite(q.amount) || q.amount <= 0) {
      errors.push(`${label}: price quote amount must be > 0`);
    }
    if (!isHttpsUrl(q.sourceUrl)) {
      errors.push(`${label}: price quote sourceUrl must use https://`);
    }
    if (!q.sourceName?.trim() || !/^\d{4}-\d{2}-\d{2}/.test(q.checkedAt ?? '')) {
      errors.push(`${label}: price quote missing sourceName or ISO checkedAt`);
    } else if (options.failOnStaleQuotes) {
      const checkedMs = Date.parse(q.checkedAt);
      if (Number.isFinite(checkedMs) && nowDate.getTime() - checkedMs > maxAgeMs) {
        errors.push(`${label}: price quote from ${q.sourceName} is stale (${q.checkedAt} > ${maxAgeDays}d)`);
      }
    }
  }
  if (options.requireMultiSourcePrices) {
    const summary = summarizePriceQuotes(prices, nowDate);
    if (summary.hasIdrQuotes && summary.singleSource) {
      errors.push(`${label}: IDR pricing relies on single-source quote only (requireMultiSourcePrices enabled)`);
    }
  }
  for (const s of specSources ?? []) {
    if (!isHttpsUrl(s.url) || !/^\d{4}-\d{2}-\d{2}/.test(s.checkedAt ?? '')) {
      errors.push(`${label}: specSource requires https:// url and ISO checkedAt`);
    }
  }
}

function auditEquipmentCatalogMap(
  catalogName: string,
  catalog: Record<string, EquipmentBase>,
  requireStrict: boolean,
  isHttpsUrl: (u?: string) => boolean,
  errors: string[],
  options: { nowDate?: Date; maxPriceAgeDays?: number; failOnStaleQuotes?: boolean; requireMultiSourcePrices?: boolean } = {},
): void {
  const skuOwners = new Map<string, string>();
  for (const [id, spec] of Object.entries(catalog)) {
    const label = `${catalogName}.${id}`;
    for (const sku of spec.skus ?? []) {
      const normSku = sku.trim().toLowerCase();
      if (!normSku) continue;
      const existing = skuOwners.get(normSku);
      if (existing && existing !== id) {
        errors.push(`${label}: duplicate SKU "${sku}" already assigned to ${existing}`);
      } else {
        skuOwners.set(normSku, id);
      }
    }
    auditQuotesAndSources(label, spec.prices, spec.specSources, isHttpsUrl, errors, options);
    if (spec.powerW) checkProvenancedField(`${label}.powerW`, spec.powerW, errors);
    if (requireStrict) {
      if (!spec.provenance) errors.push(`${label}: missing provenance`);
      if (!spec.sourceRef?.trim()) errors.push(`${label}: missing sourceRef`);
      if (spec.provenance === 'manufacturer-verified' && (!spec.specSources || spec.specSources.length === 0)) {
        errors.push(`${label}: manufacturer-verified entry missing specSources URL(s)`);
      }
    }
  }
}

function auditReachRules(label: string, rules: CableReachRule[] | undefined, errors: string[]): void {
  for (const [i, r] of (rules ?? []).entries()) {
    checkProvenancedField(`${label}.reachRules[${i}].maxLengthM`, r.maxLengthM, errors);
    if (r.maxLengthM.value === null || r.maxLengthM.value <= 0) {
      errors.push(`${label}.reachRules[${i}]: maxLengthM must be a positive datasheet value`);
    }
    if (r.maxLengthM.provenance !== 'datasheet' || !r.maxLengthM.sourceRef?.trim()) {
      errors.push(`${label}.reachRules[${i}]: reach tier must cite a datasheet sourceRef`);
    }
    if (!(r.format.resX > 0 && r.format.resY > 0 && r.format.refreshHz > 0)) {
      errors.push(`${label}.reachRules[${i}]: invalid format`);
    }
  }
}

function auditPowerLink(label: string, link: PowerLinkSpec | undefined, errors: string[]): void {
  if (!link) return;
  if (!link.inputConnector?.trim()) errors.push(`${label}: inputConnector required`);
  for (const [i, e] of (link.linkMaxUnits ?? []).entries()) {
    checkProvenancedField(`${label}.linkMaxUnits[${i}]`, e.units, errors);
    if (!(e.voltageV > 0)) errors.push(`${label}.linkMaxUnits[${i}]: voltageV must be > 0`);
    if (e.units.value !== null && (!Number.isInteger(e.units.value) || e.units.value < 1)) {
      errors.push(`${label}.linkMaxUnits[${i}]: units must be an integer >= 1`);
    }
  }
  for (const [i, e] of (link.currentA ?? []).entries()) {
    checkProvenancedField(`${label}.currentA[${i}]`, e.amps, errors);
    if (!(e.voltageV > 0)) errors.push(`${label}.currentA[${i}]: voltageV must be > 0`);
  }
}

/** ADR-0006: Control & Power entries — port counts, kind/category parity, circuit sanity. */
export function auditControlPowerCatalog(catalog: Record<string, ControlPowerSpec>): string[] {
  const errors: string[] = [];
  for (const [id, s] of Object.entries(catalog)) {
    const label = `CONTROL_POWER_CATALOG.${id}`;
    if (s.id !== id) errors.push(`${label}: id mismatch`);
    for (const n of [s.dmxOutputPorts, s.dmxInputPorts]) {
      if (!Number.isInteger(n) || n < 0) errors.push(`${label}: DMX port counts must be integers >= 0`);
    }
    checkProvenancedField(`${label}.universesMax`, s.universesMax, errors);
    if (s.maxLoadA) checkProvenancedField(`${label}.maxLoadA`, s.maxLoadA, errors);
    if (s.supplyCurrentA) checkProvenancedField(`${label}.supplyCurrentA`, s.supplyCurrentA, errors);
    auditPowerLink(`${label}.powerLink`, s.powerLink, errors);
    if ((s.kind === 'lighting-console' || s.kind === 'dmx-node' || s.kind === 'dmx-splitter') && s.dmxOutputPorts < 1) {
      errors.push(`${label}: ${s.kind} needs at least one DMX output`);
    }
    if (s.kind === 'power-distro') {
      if (s.category !== 'power') errors.push(`${label}: power-distro must use category 'power'`);
      if (!s.circuits?.length) errors.push(`${label}: power-distro needs circuits[]`);
      for (const c of s.circuits ?? []) if (!(c.breakerA > 0)) errors.push(`${label}: circuit breakerA must be > 0`);
    } else if (s.category !== 'control-device') {
      errors.push(`${label}: ${s.kind} must use category 'control-device'`);
    }
    if (s.provenance === 'manufacturer-verified' && s.specSources.length === 0) {
      errors.push(`${label}: manufacturer-verified entry missing specSources`);
    }
  }
  return errors;
}

/**
 * Cable / signal-processor specific consistency: reach tiers cite datasheets, the cable's
 * `maxLengthM` equals its longest tier, connector ampacity is finite, and a processor's
 * declared input/output counts match its structured video ports.
 */
export function auditSignalPathCatalogs(
  cables: Record<string, CableSpec>,
  processors: Record<string, SignalProcessorSpec>,
): string[] {
  const errors: string[] = [];
  for (const [id, c] of Object.entries(cables)) {
    const label = `CABLE_CATALOG.${id}`;
    checkProvenancedField(`${label}.maxLengthM`, c.maxLengthM, errors);
    if (c.ratedCurrentA) checkProvenancedField(`${label}.ratedCurrentA`, c.ratedCurrentA, errors);
    if (c.ratedVoltageV) checkProvenancedField(`${label}.ratedVoltageV`, c.ratedVoltageV, errors);
    if (c.reachRules?.length) {
      auditReachRules(label, c.reachRules, errors);
      const longest = Math.max(...c.reachRules.map((r) => r.maxLengthM.value ?? 0));
      if (c.maxLengthM.value !== longest) {
        errors.push(`${label}: maxLengthM (${c.maxLengthM.value}) must equal longest reach tier (${longest})`);
      }
    }
    if (c.provenance === 'manufacturer-verified' && c.cableClass === 'power' && c.ratedCurrentA?.value == null) {
      errors.push(`${label}: verified power connector missing ratedCurrentA`);
    }
  }
  for (const [id, p] of Object.entries(processors)) {
    const label = `SIGNAL_PROCESSOR_CATALOG.${id}`;
    if (p.provenance !== 'manufacturer-verified' || p.specSources.length === 0) {
      errors.push(`${label}: signal processors must be manufacturer-verified with specSources`);
    }
    auditReachRules(label, p.reachRules, errors);
    const vin = p.ports.filter((x) => x.signal === 'video' && x.direction === 'in').reduce((s, x) => s + x.count, 0);
    const vout = p.ports.filter((x) => x.signal === 'video' && x.direction === 'out').reduce((s, x) => s + x.count, 0);
    if (vin !== p.inputCount || vout !== p.outputCount) {
      errors.push(`${label}: inputCount/outputCount (${p.inputCount}/${p.outputCount}) mismatch video ports (${vin}/${vout})`);
    }
  }
  return errors;
}

export interface CatalogConsistencyOptions {
  requireStrictManifests?: boolean;
  maxPriceAgeDays?: number;
  nowDate?: Date;
  failOnStaleQuotes?: boolean;
  requireMultiSourcePrices?: boolean;
}

/**
 * C9 expanded automated catalog consistency validator:
 * enforces throw/zoom math, aspect ratio vs pixel res, port/control parity,
 * unique SKUs, HTTPS source/price URLs, optional quote staleness, and multi-source checks.
 */
export function auditCatalogConsistency(
  catalogs: {
    projectors?: Record<string, ProjectorSpec>;
    equipmentMaps?: Array<[string, Record<string, EquipmentBase>]>;
  },
  options: CatalogConsistencyOptions = {},
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const requireStrict = options.requireStrictManifests ?? true;
  const isHttpsUrl = (u?: string) => typeof u === 'string' && /^https:\/\/.+/i.test(u.trim());

  const projectorSkus = new Map<string, string>();
  for (const [id, spec] of Object.entries(catalogs.projectors ?? {})) {
    if (spec.throwRatioMin <= 0 || spec.throwRatioMax < spec.throwRatioMin) {
      errors.push(`PROJECTOR.${id}: invalid throw ratio bounds`);
    }
    if (spec.powerWatts <= 0 || spec.lumens <= 0) {
      errors.push(`PROJECTOR.${id}: invalid power/lumens`);
    }
    if (spec.resX <= 0 || spec.resY <= 0) {
      errors.push(`PROJECTOR.${id}: invalid resolution`);
    }
    if (spec.aspectRatioLabel) {
      const m = spec.aspectRatioLabel.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
      if (m && spec.resY > 0) {
        const expectedRatio = Number(m[1]) / Number(m[2]);
        const actualRatio = spec.resX / spec.resY;
        if (Math.abs(expectedRatio - actualRatio) > 0.08) {
          errors.push(
            `PROJECTOR.${id}: aspectRatioLabel "${spec.aspectRatioLabel}" (${expectedRatio.toFixed(2)}) mismatches resolution ${spec.resX}x${spec.resY} (${actualRatio.toFixed(2)})`,
          );
        }
      }
    }
    if (spec.opticalZoom && spec.throwRatioMin > 0 && id !== 'custom-free-lens') {
      const ratio = spec.throwRatioMax / spec.throwRatioMin;
      if (Math.abs(ratio - spec.opticalZoom) > 0.25 && spec.lensType !== 'fixed') {
        errors.push(`PROJECTOR.${id}: throwRatioMax/Min (${ratio.toFixed(2)}) inconsistent with opticalZoom (${spec.opticalZoom})`);
      }
    }
    if (spec.ports?.length && spec.control) {
      if (
        spec.control.lan &&
        !spec.ports.some((p) => /rj45|hdbaset|ethernet|lan/i.test(`${p.connector} ${p.max ?? ''}`))
      ) {
        errors.push(`PROJECTOR.${id}: control.lan=true but no RJ45/HDBaseT/Ethernet port declared in ports[]`);
      }
      if (
        spec.control.rs232 &&
        !spec.ports.some((p) => /rs-?232|serial/i.test(`${p.connector} ${p.max ?? ''}`))
      ) {
        errors.push(`PROJECTOR.${id}: control.rs232=true but no RS-232 port declared in ports[]`);
      }
    }
    for (const sku of spec.skus ?? []) {
      const normSku = sku.trim().toLowerCase();
      if (!normSku) continue;
      const existing = projectorSkus.get(normSku);
      if (existing && existing !== id) {
        errors.push(`PROJECTOR.${id}: duplicate SKU "${sku}" already assigned to ${existing}`);
      } else {
        projectorSkus.set(normSku, id);
      }
    }
    auditQuotesAndSources(`PROJECTOR.${id}`, spec.prices, spec.specSources, isHttpsUrl, errors, options);
    if (requireStrict && id !== 'custom-free-lens') {
      if (!spec.provenance) errors.push(`PROJECTOR.${id}: missing provenance`);
      if (!spec.sourceRef?.trim()) errors.push(`PROJECTOR.${id}: missing sourceRef`);
      if (spec.provenance === 'manufacturer-verified') {
        if (!spec.specSources || spec.specSources.length === 0) {
          errors.push(`PROJECTOR.${id}: manufacturer-verified entry missing specSources URL(s)`);
        }
        if (!spec.ports || spec.ports.length === 0) {
          errors.push(`PROJECTOR.${id}: manufacturer-verified entry missing structured ports[]`);
        }
      }
    }
  }

  for (const [name, map] of catalogs.equipmentMaps ?? []) {
    auditEquipmentCatalogMap(name, map, requireStrict, isHttpsUrl, errors, options);
  }

  return { valid: errors.length === 0, errors };
}

export function validateCatalogProvenance(
  options: CatalogConsistencyOptions = {},
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const requireStrict = options.requireStrictManifests ?? true;
  const isHttpsUrl = (u?: string) => typeof u === 'string' && /^https:\/\/.+/i.test(u.trim());

  for (const [id, spec] of Object.entries(LIGHTING_CATALOG)) {
    if (!spec.datasheetUrl) errors.push(`LIGHTING_CATALOG.${id}: missing datasheetUrl`);
    if (requireStrict && !id.startsWith('generic-') && !id.startsWith('unknown-') && !isHttpsUrl(spec.datasheetUrl)) {
      errors.push(`LIGHTING_CATALOG.${id}: non-generic entry must have https datasheetUrl`);
    }
    checkProvenancedField(`LIGHTING.${id}.lumens`, spec.lumens, errors);
    checkProvenancedField(`LIGHTING.${id}.powerWattsMax`, spec.powerWattsMax, errors);
    checkProvenancedField(`LIGHTING.${id}.beamAngleDeg`, spec.beamAngleDeg, errors);
    checkProvenancedField(`LIGHTING.${id}.fieldAngleDeg`, spec.fieldAngleDeg, errors);
    checkDeviceDimensions(`LIGHTING.${id}.dimensionsMm`, spec.dimensionsMm, errors);
  }
  for (const [id, spec] of Object.entries(LIGHTING_CATALOG)) {
    auditPowerLink(`LIGHTING.${id}.powerLink`, spec.powerLink, errors);
    auditQuotesAndSources(`LIGHTING.${id}`, [], spec.specSources, isHttpsUrl, errors, options);
  }
  errors.push(...auditControlPowerCatalog(CONTROL_POWER_CATALOG));
  for (const [id, spec] of Object.entries(LED_WALL_CATALOG)) {
    if (!spec.datasheetUrl) errors.push(`LED_WALL_CATALOG.${id}: missing datasheetUrl`);
    if (requireStrict && !isHttpsUrl(spec.datasheetUrl)) {
      errors.push(`LED_WALL_CATALOG.${id}: LED cabinet must have https datasheetUrl`);
    }
    checkProvenancedField(`LED.${id}.pixelPitchMm`, spec.pixelPitchMm, errors);
    checkProvenancedField(`LED.${id}.weightKgPerCabinet`, spec.weightKgPerCabinet, errors);
    checkProvenancedField(`LED.${id}.powerWPerCabinetMax`, spec.powerWPerCabinetMax, errors);
    checkProvenancedField(`LED.${id}.powerWPerCabinetAvg`, spec.powerWPerCabinetAvg, errors);
    checkProvenancedField(`LED.${id}.brightnessNitMax`, spec.brightnessNitMax, errors);
    checkProvenancedField(`LED.${id}.maxHangCount`, spec.maxHangCount, errors);
    checkDeviceDimensions(`LED.${id}.dimensionsMm`, spec.dimensionsMm, errors);
    if (spec.dimensionsMm && (spec.dimensionsMm.w !== spec.cabinetSizeMm.w || spec.dimensionsMm.h !== spec.cabinetSizeMm.h)) {
      errors.push(`LED.${id}.dimensionsMm: w/h must match cabinetSizeMm`);
    }
    const pitch = spec.pixelPitchMm.value;
    if (pitch !== null && Math.abs(spec.cabinetSizeMm.w / spec.nativeRes.w - pitch) > 0.05) {
      errors.push(`LED.${id}: cabinet width / resolution (${(spec.cabinetSizeMm.w / spec.nativeRes.w).toFixed(3)}) disagrees with pixel pitch ${pitch}`);
    }
    for (const pid of spec.compatibleProcessorIds) {
      if (!LED_PROCESSOR_CATALOG[pid]) errors.push(`LED.${id}: unknown compatible processor ${pid}`);
    }
  }
  for (const [id, p] of Object.entries(LED_PROCESSOR_CATALOG)) {
    const label = `LED_PROCESSOR_CATALOG.${id}`;
    checkProvenancedField(`${label}.pixelsPerPort`, p.pixelsPerPort, errors);
    checkProvenancedField(`${label}.pixelsPerPortHighBit`, p.pixelsPerPortHighBit, errors);
    checkProvenancedField(`${label}.totalPixelCapacity`, p.totalPixelCapacity, errors);
    checkProvenancedField(`${label}.dataPortLinkMaxM`, p.dataPortLinkMaxM, errors);
    if (p.provenance !== 'manufacturer-verified' || p.specSources.length === 0) {
      errors.push(`${label}: LED processors must be manufacturer-verified with specSources`);
    }
    if (p.distributionUnitId && !LED_PROCESSOR_CATALOG[p.distributionUnitId]) {
      errors.push(`${label}: unknown distribution unit ${p.distributionUnitId}`);
    }
    const dataOut = p.ports.filter((x) => x.signal === 'data' && x.direction === 'out').reduce((s, x) => s + x.count, 0);
    if (!p.distributionUnitId && p.role !== 'distribution-unit' && dataOut < p.dataPortCount) {
      errors.push(`${label}: dataPortCount ${p.dataPortCount} exceeds declared data outputs ${dataOut}`);
    }
  }
  for (const [id, spec] of Object.entries(ATMOSPHERE_CATALOG)) {
    if (!spec.datasheetUrl) errors.push(`ATMOSPHERE_CATALOG.${id}: missing datasheetUrl`);
    if (requireStrict && !id.startsWith('generic-') && !isHttpsUrl(spec.datasheetUrl)) {
      errors.push(`ATMOSPHERE_CATALOG.${id}: non-generic entry must have https datasheetUrl`);
    }
    checkProvenancedField(`ATMOSPHERE.${id}.outputM3Min`, spec.outputM3Min, errors);
    checkProvenancedField(`ATMOSPHERE.${id}.warmupTimeMin`, spec.warmupTimeMin, errors);
    checkProvenancedField(`ATMOSPHERE.${id}.powerWattsMax`, spec.powerWattsMax, errors);
    checkDeviceDimensions(`ATMOSPHERE.${id}.dimensionsMm`, spec.dimensionsMm, errors);
  }

  for (const [id, s] of Object.entries(SENSOR_CATALOG)) {
    checkProvenancedField(`SENSOR.${id}.fovHDeg`, s.fovHDeg, errors);
    checkProvenancedField(`SENSOR.${id}.fovVDeg`, s.fovVDeg, errors);
    checkProvenancedField(`SENSOR.${id}.rangeMinM`, s.rangeMinM, errors);
    checkProvenancedField(`SENSOR.${id}.rangeMaxM`, s.rangeMaxM, errors);
    if (s.rangeMinM.value !== null && s.rangeMaxM.value !== null && s.rangeMaxM.value < s.rangeMinM.value) {
      errors.push(`SENSOR.${id}: rangeMaxM < rangeMinM`);
    }
  }

  const consistency = auditCatalogConsistency(
    {
      projectors: PROJECTOR_CATALOG,
      equipmentMaps: [
        ['SENSOR_CATALOG', SENSOR_CATALOG],
        ['MEDIA_SERVER_CATALOG', MEDIA_SERVER_CATALOG],
        ['DISPLAY_CONTROLLER_CATALOG', DISPLAY_CONTROLLER_CATALOG],
        ['AVOIP_CATALOG', AVOIP_CATALOG],
        ['SWITCH_CATALOG', SWITCH_CATALOG],
        ['CONTROL_DEVICE_CATALOG', CONTROL_DEVICE_CATALOG],
        ['CABLE_CATALOG', CABLE_CATALOG],
        ['POWER_CATALOG', POWER_CATALOG],
        ['SUPPORTING_EQUIPMENT_CATALOG', SUPPORTING_EQUIPMENT_CATALOG],
        ['AUDIO_CATALOG', AUDIO_CATALOG],
        ['SIGNAL_PROCESSOR_CATALOG', SIGNAL_PROCESSOR_CATALOG],
        ['CONTROL_POWER_CATALOG', CONTROL_POWER_CATALOG],
        ['LED_WALL_CATALOG', LED_WALL_CATALOG],
        ['LED_PROCESSOR_CATALOG', LED_PROCESSOR_CATALOG],
        ['LED_SYSTEM_CABLE_CATALOG', LED_SYSTEM_CABLE_CATALOG],
      ],
    },
    options,
  );
  errors.push(...consistency.errors);
  errors.push(...auditSignalPathCatalogs(CABLE_CATALOG, SIGNAL_PROCESSOR_CATALOG));

  return { valid: errors.length === 0, errors };
}

export function checkProjectorLensCompatibility(
  head: Pick<ProjectorHead, 'specId' | 'throwRatio' | 'vShiftPct' | 'hShiftPct'>,
): {
  compatible: boolean;
  issues: string[];
  provenance: 'datasheet' | 'unknown-spec';
  lensLabel: string;
} {
  const rSpec = resolveProjectorSpec(head.specId);
  const spec = rSpec.resolved ? rSpec.spec : undefined;
  if (!spec) {
    return {
      compatible: false,
      issues: [`Unknown projector/lens spec "${head.specId}"`],
      provenance: 'unknown-spec',
      lensLabel: 'Unknown',
    };
  }
  const issues: string[] = [];
  if (head.throwRatio < spec.throwRatioMin - 0.005 || head.throwRatio > spec.throwRatioMax + 0.005) {
    issues.push(
      `Configured throw ${head.throwRatio.toFixed(2)}:1 outside lens ${spec.lens} range (${spec.throwRatioMin}–${spec.throwRatioMax}:1)`,
    );
  }
  const minV = spec.vShiftMinPct ?? -spec.vShiftMaxPct;
  if (head.vShiftPct < minV - 0.5 || head.vShiftPct > spec.vShiftMaxPct + 0.5) {
    issues.push(`Vertical lens shift ${head.vShiftPct}% outside ${minV}%..+${spec.vShiftMaxPct}%`);
  }
  if (Math.abs(head.hShiftPct) > spec.hShiftMaxPct + 0.5) {
    issues.push(`Horizontal lens shift ${head.hShiftPct}% exceeds ±${spec.hShiftMaxPct}%`);
  }
  return {
    compatible: issues.length === 0,
    issues,
    provenance: 'datasheet',
    lensLabel: spec.lens,
  };
}

export interface DmxPatchIssue {
  code: 'dmx-overlap' | 'dmx-out-of-range' | 'dmx-unpatched';
  severity: 'error' | 'warning';
  universe?: number;
  fixtureId: string;
  fixtureName: string;
  message: string;
}

export interface DmxPatchEntry {
  universe: number;
  startAddress: number;
  endAddress: number;
  channelCount: number;
  fixtureId: string;
  fixtureName: string;
  modeName: string;
}

export interface DmxPatchReport {
  entries: DmxPatchEntry[];
  errors: DmxPatchIssue[];
  warnings: DmxPatchIssue[];
  valid: boolean;
  note: string;
}

export function validateDmxPatch(
  fixtures: StageFixture[],
  lightingCatalog: Record<string, LightingSpec> = LIGHTING_CATALOG,
): DmxPatchReport {
  const entries: DmxPatchEntry[] = [];
  const errors: DmxPatchIssue[] = [];
  const warnings: DmxPatchIssue[] = [];

  for (const fx of fixtures) {
    if (fx.kind === 'speaker') continue;
    const spec = fx.specId ? lightingCatalog[fx.specId] : undefined;
    let modeSpec = fx.dmxModeName
      ? spec?.dmxModes?.find((m) => m.name === fx.dmxModeName)
      : spec?.dmxModes?.[0];
    if (fx.dmxModeName && spec && !modeSpec) {
      warnings.push({
        code: 'dmx-unpatched',
        severity: 'warning',
        universe: fx.dmxUniverse,
        fixtureId: fx.id,
        fixtureName: fx.name,
        message: `"${fx.name}" references unknown DMX mode "${fx.dmxModeName}" for spec "${spec.id}"`,
      });
      continue;
    }
    const chCount = modeSpec?.channelCount ?? null;

    if (fx.dmxUniverse == null || fx.dmxAddress == null || chCount == null) {
      warnings.push({
        code: 'dmx-unpatched',
        severity: 'warning',
        universe: fx.dmxUniverse,
        fixtureId: fx.id,
        fixtureName: fx.name,
        message: `"${fx.name}" is unpatched (missing universe, start address, or DMX mode channel footprint)`,
      });
      continue;
    }

    if (
      !Number.isFinite(fx.dmxUniverse) ||
      !Number.isInteger(fx.dmxUniverse) ||
      !Number.isFinite(fx.dmxAddress) ||
      !Number.isInteger(fx.dmxAddress)
    ) {
      errors.push({
        code: 'dmx-out-of-range',
        severity: 'error',
        universe: Number.isFinite(fx.dmxUniverse) ? fx.dmxUniverse : undefined,
        fixtureId: fx.id,
        fixtureName: fx.name,
        message: `"${fx.name}" DMX universe/address must be finite integers`,
      });
      continue;
    }

    const endAddr = fx.dmxAddress + chCount - 1;
    if (fx.dmxUniverse < 1 || fx.dmxAddress < 1 || endAddr > 512) {
      errors.push({
        code: 'dmx-out-of-range',
        severity: 'error',
        universe: fx.dmxUniverse,
        fixtureId: fx.id,
        fixtureName: fx.name,
        message: `"${fx.name}" DMX ${fx.dmxUniverse}.${fx.dmxAddress}..${endAddr} exceeds valid 1..512 range`,
      });
      continue;
    }

    entries.push({
      universe: fx.dmxUniverse,
      startAddress: fx.dmxAddress,
      endAddress: endAddr,
      channelCount: chCount,
      fixtureId: fx.id,
      fixtureName: fx.name,
      modeName: modeSpec?.name ?? fx.dmxModeName ?? 'Unknown',
    });
  }

  // Per-universe overlap scan
  const byUniverse = new Map<number, DmxPatchEntry[]>();
  for (const entry of entries) {
    const arr = byUniverse.get(entry.universe) ?? [];
    arr.push(entry);
    byUniverse.set(entry.universe, arr);
  }
  for (const [univ, list] of byUniverse) {
    list.sort((a, b) => a.startAddress - b.startAddress);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const curr = list[i];
      if (curr.startAddress <= prev.endAddress) {
        errors.push({
          code: 'dmx-overlap',
          severity: 'error',
          universe: univ,
          fixtureId: curr.fixtureId,
          fixtureName: curr.fixtureName,
          message: `Universe ${univ} overlap: "${prev.fixtureName}" (${prev.startAddress}..${prev.endAddress}) vs "${curr.fixtureName}" (${curr.startAddress}..${curr.endAddress})`,
        });
      }
    }
  }

  return {
    entries,
    errors,
    warnings,
    valid: errors.length === 0,
    note: 'Analytical DMX512 patch table (1..512 channels per universe). Does not emit Art-Net/sACN.',
  };
}

export interface LedWallEvaluation {
  groupId: string;
  name: string;
  cabinetCount: number;
  totalRes: { w: number; h: number } | null;
  physicalSizeM: { w: number; h: number } | null;
  pixelPitchMm: number | null;
  powerWattsMax: ProvenancedValue<number>;
  powerWattsAvg: ProvenancedValue<number>;
  weightKg: number | null;
  processorSpecId: string;
  processorCount: number;
  mappingValid: boolean;
  valid: boolean;
  issues: string[];
}

export function evaluateLedWallGroup(
  group: LedWallGroup,
  catalog: Record<string, LedWallSpec> = LED_WALL_CATALOG,
): LedWallEvaluation {
  const issues: string[] = [];
  const validGridNums =
    Number.isFinite(group.cols) &&
    Number.isInteger(group.cols) &&
    Number.isFinite(group.rows) &&
    Number.isInteger(group.rows);
  const cols = validGridNums ? Math.max(0, group.cols) : 0;
  const rows = validGridNums ? Math.max(0, group.rows) : 0;
  const cabinetCount = cols * rows;
  if (!validGridNums || cabinetCount < 1) {
    issues.push('LED wall requires finite integer cols * rows >= 1');
  }
  if (!Number.isFinite(group.processorCount) || !Number.isInteger(group.processorCount) || group.processorCount < 1) {
    issues.push('LED wall requires at least 1 finite integer video processor');
  }
  let mappingValid = true;
  if (group.mapping) {
    const { u0, v0, u1, v1 } = group.mapping;
    if (
      !Number.isFinite(u0) ||
      !Number.isFinite(v0) ||
      !Number.isFinite(u1) ||
      !Number.isFinite(v1) ||
      u0 < 0 ||
      u1 > 1 ||
      v0 < 0 ||
      v1 > 1 ||
      u1 <= u0 ||
      v1 <= v0
    ) {
      mappingValid = false;
      issues.push('LED wall pixel-map UV region must satisfy finite 0 <= u0 < u1 <= 1 and 0 <= v0 < v1 <= 1');
    }
  }

  const spec = catalog[group.specId];
  if (!spec) {
    issues.push(`Unknown LED cabinet spec "${group.specId}"`);
    return {
      groupId: group.id,
      name: group.name,
      cabinetCount,
      totalRes: null,
      physicalSizeM: null,
      pixelPitchMm: null,
      powerWattsMax: { value: null, provenance: 'user-provided', sourceRef: 'unresolved-spec' },
      powerWattsAvg: { value: null, provenance: 'user-provided', sourceRef: 'unresolved-spec' },
      weightKg: null,
      processorSpecId: resolveLedProcessorId(group),
      processorCount: group.processorCount,
      mappingValid,
      valid: false,
      issues,
    };
  }

  const maxW = spec.powerWPerCabinetMax.value;
  const avgW = spec.powerWPerCabinetAvg.value;
  const kg = spec.weightKgPerCabinet.value;
  return {
    groupId: group.id,
    name: group.name,
    cabinetCount,
    totalRes: { w: cols * spec.nativeRes.w, h: rows * spec.nativeRes.h },
    physicalSizeM: {
      w: Math.round(((cols * spec.cabinetSizeMm.w) / 1000) * 1000) / 1000,
      h: Math.round(((rows * spec.cabinetSizeMm.h) / 1000) * 1000) / 1000,
    },
    pixelPitchMm: spec.pixelPitchMm.value,
    powerWattsMax: {
      value: maxW !== null ? Math.round(cabinetCount * maxW) : null,
      provenance: spec.powerWPerCabinetMax.provenance,
      sourceRef: `${spec.id} (${cabinetCount} cabinets × max draw)`,
    },
    powerWattsAvg: {
      value: avgW !== null ? Math.round(cabinetCount * avgW) : null,
      provenance: spec.powerWPerCabinetAvg.provenance,
      sourceRef: `${spec.id} (${cabinetCount} cabinets × average draw)`,
    },
    weightKg: kg !== null ? Math.round(cabinetCount * kg * 10) / 10 : null,
    processorSpecId: resolveLedProcessorId(group),
    processorCount: group.processorCount,
    mappingValid,
    valid: issues.length === 0,
    issues,
  };
}

export interface AtmosphereSummary {
  count: number;
  devices: Array<{
    fixtureId: string;
    name: string;
    fluidType: string;
    outputM3Min: number | null;
    warmupTimeMin: number | null;
    coverageRadiusM: number | null;
    provenance: string;
  }>;
  cfdSimulated: false;
  planningNote: string;
}

export function summarizeAtmosphereDevices(
  fixtures: StageFixture[],
  catalog: Record<string, AtmosphereDeviceSpec> = ATMOSPHERE_CATALOG,
): AtmosphereSummary {
  const foggers = fixtures.filter((f) => f.kind === 'fog' || f.kind === 'hazer');
  return {
    count: foggers.length,
    devices: foggers.map((f) => {
      const spec = f.specId ? catalog[f.specId] : undefined;
      return {
        fixtureId: f.id,
        name: f.name,
        fluidType: spec?.fluidType ?? 'Unknown',
        outputM3Min: spec?.outputM3Min.value ?? null,
        warmupTimeMin: spec?.warmupTimeMin.value ?? null,
        coverageRadiusM: spec?.coverageRadiusM ?? null,
        provenance: spec ? spec.datasheetUrl : 'unresolved-spec',
      };
    }),
    cfdSimulated: false,
    planningNote:
      'Fog/Haze entries are placement and warm-up planning notes only (NOT CFD dispersion simulation). Photometric extinction uses project.fogDensity (estimated:simulation).',
  };
}

export interface NetworkDeviceEntry {
  label: string;
  role: string;
  bandwidthHintMbps: number | null;
  provenance: string;
}

export interface PowerAndNetworkSummary {
  installedLoadW: number;
  operatingLoadW: number;
  unknownLoadCount: number;
  headroomPct: number;
  recommendedWithHeadroomW: number;
  network: {
    ipDeviceCount: number;
    devices: NetworkDeviceEntry[];
  };
  disclaimer: string;
}

export function computePowerAndNetworkSummary(
  projectors: ProjectorHead[],
  fixtures: StageFixture[],
  ledWalls: LedWallGroup[] = [],
): PowerAndNetworkSummary {
  let installedLoadW = 0;
  let operatingLoadW = 0;
  let unknownLoadCount = 0;
  const networkDevices: NetworkDeviceEntry[] = [];

  for (const head of projectors) {
    const stack = Math.max(1, head.stackCount ?? 1);
    const rSpec = resolveProjectorSpec(head.specId);
  const spec = rSpec.resolved ? rSpec.spec : undefined;
    if (!spec || !Number.isFinite(spec.powerWatts) || spec.powerWatts <= 0) {
      unknownLoadCount += stack;
    } else {
      const w = Math.round(spec.powerWatts * stack);
      installedLoadW += w;
      if (head.power) operatingLoadW += w;
    }
    networkDevices.push({
      label: head.name,
      role: 'Projector Control /PJLink',
      bandwidthHintMbps: null, // Unknown without bitrate stream spec
      provenance: 'controller-endpoint',
    });
  }

  for (const fx of fixtures) {
    const lightSpec = fx.specId ? LIGHTING_CATALOG[fx.specId] : undefined;
    const atmoSpec = fx.specId ? ATMOSPHERE_CATALOG[fx.specId] : undefined;
    const audioSpec = fx.specId ? AUDIO_CATALOG[fx.specId] : undefined;
    // Never mask an explicit catalog null (`Unknown`) with hydrated fallback defaults
    const resolvedWatts = lightSpec
      ? lightSpec.powerWattsMax.value
      : atmoSpec
        ? atmoSpec.powerWattsMax.value
        : audioSpec
          ? resolveEquipmentMainsDrawW(audioSpec)
          : fx.specId
            ? null
            : fx.powerWatts > 0
              ? fx.powerWatts
              : null;

    if (
      resolvedWatts === null ||
      !Number.isFinite(resolvedWatts) ||
      resolvedWatts < 0 ||
      (resolvedWatts === 0 && audioSpec?.activePowered !== false)
    ) {
      unknownLoadCount += 1;
    } else if (resolvedWatts > 0) {
      installedLoadW += Math.round(resolvedWatts);
      if (fx.power) operatingLoadW += Math.round(resolvedWatts);
    }

    if (fx.ipRequired || lightSpec?.ipRequired) {
      networkDevices.push({
        label: fx.name,
        role: `${fx.kind} (sACN/Art-Net node)`,
        bandwidthHintMbps: 10,
        provenance: lightSpec ? lightSpec.datasheetUrl : 'user-provided',
      });
    }
  }

  for (const wall of ledWalls) {
    const evalWall = evaluateLedWallGroup(wall);
    if (evalWall.powerWattsMax.value === null) {
      unknownLoadCount += 1;
    } else {
      installedLoadW += evalWall.powerWattsMax.value;
      if (wall.power !== false) operatingLoadW += evalWall.powerWattsMax.value;
    }
    const proc = LED_PROCESSOR_CATALOG[resolveLedProcessorId(wall)];
    for (let p = 0; p < Math.max(0, wall.processorCount); p++) {
      networkDevices.push({
        label: `${wall.name} Processor #${p + 1}`,
        role: proc ? `${proc.brand} ${proc.model}` : 'LED Processor (Unknown spec)',
        bandwidthHintMbps: null, // LED data ports carry a proprietary 1G pixel stream, not LAN traffic
        provenance: proc?.specSources[0]?.url ?? 'unresolved-spec',
      });
    }
  }

  const headroomMult = 1 + POWER_HEADROOM_PCT / 100;
  return {
    installedLoadW,
    operatingLoadW,
    unknownLoadCount,
    headroomPct: POWER_HEADROOM_PCT,
    recommendedWithHeadroomW: Math.round(installedLoadW * headroomMult),
    network: {
      ipDeviceCount: networkDevices.length,
      devices: networkDevices,
    },
    disclaimer:
      'Power demand is derived from datasheet/default ratings plus 20% planning headroom; unknown devices are counted separately rather than zero-padded. This is a planning estimate and not an electrical circuit audit.',
  };
}
