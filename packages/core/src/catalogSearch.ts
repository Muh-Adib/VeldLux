import {
  derivePrimaryIdrPrice,
  normalizeModelToken,
  PROJECTOR_CATALOG,
  summarizePriceQuotes,
  type PriceSummaryResult,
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
import {
  ATMOSPHERE_CATALOG,
  LED_WALL_CATALOG,
  LIGHTING_CATALOG,
} from './equipmentP0';
import { SENSOR_CATALOG } from './catalogs/sensors';
import { SIGNAL_PROCESSOR_CATALOG } from './catalogs/signalPath';
import type {
  AtmosphereDeviceSpec,
  EquipmentBase,
  EquipmentCategory,
  LedWallSpec,
  LightingSpec,
  PortSpec,
  ProjectorSpec,
} from './types';

export type CatalogSortMode = 'brand' | 'lumens' | 'throw' | 'price' | 'recent';

export interface CatalogSearchFilters {
  categories?: EquipmentCategory[];
  brands?: string[];
  technologies?: string[];
  lightSources?: string[];
  lumens?: [number | undefined, number | undefined];
  throwRatio?: [number | undefined, number | undefined];
  resolutions?: string[];
  priceIdr?: [number | undefined, number | undefined];
  includeUnpriced?: boolean;
  hasLan?: boolean;
  hasRs232?: boolean;
  pjlink?: boolean;
  hasOpticalShift?: boolean;
  status?: 'active' | 'discontinued' | 'deprecated';
  verifiedOnly?: boolean;
}

export interface CatalogFacetCount {
  name: string;
  count: number;
}

export interface CatalogSearchItem {
  id: string;
  category: EquipmentCategory;
  brand: string;
  model: string;
  subtitle: string;
  skus: string[];
  aliases: string[];
  status: 'active' | 'discontinued' | 'deprecated';
  provenance: 'manufacturer-verified' | 'user-provided' | 'estimated';
  verified: boolean;
  technology?: string;
  lightSource?: string;
  lumens?: number;
  throwRatioMin?: number;
  throwRatioMax?: number;
  resolutionLabel?: string;
  vShiftMaxPct?: number;
  hShiftMaxPct?: number;
  hasOpticalShift: boolean;
  hasLan: boolean;
  hasRs232: boolean;
  hasPjlink: boolean;
  ports: PortSpec[];
  powerWatts?: number | null;
  priceSummary: PriceSummaryResult;
  primaryPriceIdr?: number;
  specSources: Array<{ url: string; kind: string; checkedAt: string }>;
  searchTokens: string[];
  projectorSpec?: ProjectorSpec;
  equipmentSpec?: EquipmentBase;
}

export interface CatalogSearchResult {
  items: CatalogSearchItem[];
  totalCount: number;
  facets: {
    brands: CatalogFacetCount[];
    technologies: CatalogFacetCount[];
    categories: CatalogFacetCount[];
  };
}

export function projectorToSearchItem(spec: ProjectorSpec): CatalogSearchItem {
  const ports = spec.ports ?? [];
  const hasLan =
    spec.control?.lan ??
    ports.some((p) => p.connector.toLowerCase().includes('rj45') || p.connector.toLowerCase().includes('hdbaset'));
  const hasRs232 =
    spec.control?.rs232 ??
    ports.some((p) => p.connector.toLowerCase().includes('rs-232') || p.connector.toLowerCase().includes('rs232'));
  const hasPjlink = Boolean(spec.control?.pjlink);
  const priceSummary = summarizePriceQuotes(spec.prices);
  const primaryPriceIdr = priceSummary.idrMedian ?? derivePrimaryIdrPrice(spec.prices);
  const resLabel = `${spec.resX}x${spec.resY}`;

  return {
    id: spec.id,
    category: 'projector',
    brand: spec.brand,
    model: spec.model,
    subtitle: spec.lens,
    skus: spec.skus ?? [],
    aliases: spec.aliases ?? [],
    status: spec.status ?? 'active',
    provenance: spec.provenance ?? 'estimated',
    verified: spec.provenance === 'manufacturer-verified',
    technology: spec.technology,
    lightSource: spec.lightSource,
    lumens: spec.lumens,
    throwRatioMin: spec.throwRatioMin,
    throwRatioMax: spec.throwRatioMax,
    resolutionLabel: resLabel,
    vShiftMaxPct: spec.vShiftMaxPct,
    hShiftMaxPct: spec.hShiftMaxPct,
    hasOpticalShift: spec.vShiftMaxPct > 0 || spec.hShiftMaxPct > 0,
    hasLan: Boolean(hasLan),
    hasRs232: Boolean(hasRs232),
    hasPjlink,
    ports,
    powerWatts: spec.powerWatts,
    priceSummary,
    primaryPriceIdr,
    specSources: spec.specSources ?? [],
    searchTokens: [
      spec.id,
      spec.brand,
      spec.model,
      `${spec.brand}${spec.model}`,
      spec.lens,
      resLabel,
      spec.technology ?? '',
      ...(spec.skus ?? []),
      ...(spec.aliases ?? []),
    ].map(normalizeModelToken),
    projectorSpec: spec,
  };
}

export function equipmentToSearchItem(spec: EquipmentBase): CatalogSearchItem {
  const ports = spec.ports ?? [];
  const hasLan = ports.some((p) => {
    const c = p.connector.toLowerCase();
    const m = (p.max ?? '').toLowerCase();
    return c.includes('rj45') || c.includes('ethernet') || c.includes('hdbaset') || m.includes('ethernet');
  });
  const hasRs232 = ports.some((p) => p.connector.toLowerCase().includes('rs-232') || p.connector.toLowerCase().includes('rs232'));
  const priceSummary = summarizePriceQuotes(spec.prices);

  return {
    id: spec.id,
    category: spec.category,
    brand: spec.brand,
    model: spec.model,
    subtitle: spec.notes ?? spec.category,
    skus: spec.skus ?? [],
    aliases: spec.aliases ?? [],
    status: spec.status,
    provenance: spec.provenance,
    verified: spec.provenance === 'manufacturer-verified',
    hasOpticalShift: false,
    hasLan,
    hasRs232,
    hasPjlink: false,
    ports,
    powerWatts: spec.powerW?.value ?? null,
    priceSummary,
    primaryPriceIdr: priceSummary.idrMedian ?? undefined,
    specSources: spec.specSources,
    searchTokens: [
      spec.id,
      spec.brand,
      spec.model,
      `${spec.brand}${spec.model}`,
      spec.category,
      ...(spec.skus ?? []),
      ...(spec.aliases ?? []),
    ].map(normalizeModelToken),
    equipmentSpec: spec,
  };
}

function lightingToSearchItem(spec: LightingSpec): CatalogSearchItem {
  const isOfficial = /^https?:\/\//i.test(spec.datasheetUrl);
  const ports: PortSpec[] = spec.dmxModes?.length
    ? [{ connector: spec.ipRequired ? 'DMX512 + RJ45 (sACN/Art-Net)' : 'DMX512 XLR', direction: 'in', count: 1, signal: 'control' }]
    : [];
  const priceSummary = summarizePriceQuotes([]);
  return {
    id: spec.id,
    category: 'lighting',
    brand: spec.brand,
    model: spec.model,
    subtitle: `${spec.category} (${spec.colorSystem.toUpperCase()})`,
    skus: [],
    aliases: [],
    status: 'active',
    provenance: isOfficial ? 'manufacturer-verified' : 'estimated',
    verified: isOfficial,
    lumens: spec.lumens.value ?? undefined,
    hasOpticalShift: false,
    hasLan: Boolean(spec.ipRequired),
    hasRs232: false,
    hasPjlink: false,
    ports,
    powerWatts: spec.powerWattsMax.value ?? null,
    priceSummary,
    specSources: spec.datasheetUrl ? [{ url: spec.datasheetUrl, kind: isOfficial ? 'official' : 'in-repo', checkedAt: '2026-12-11' }] : [],
    searchTokens: [spec.id, spec.brand, spec.model, `${spec.brand}${spec.model}`, 'lighting', spec.category].map(normalizeModelToken),
  };
}

function ledWallToSearchItem(spec: LedWallSpec): CatalogSearchItem {
  const isOfficial = /^https?:\/\//i.test(spec.datasheetUrl);
  const priceSummary = summarizePriceQuotes([]);
  const resLabel = `${spec.nativeRes.w}x${spec.nativeRes.h}`;
  return {
    id: spec.id,
    category: 'led-wall',
    brand: spec.brand,
    model: spec.model,
    subtitle: `${spec.cabinetSizeMm.w}x${spec.cabinetSizeMm.h}mm pitch ${spec.pixelPitchMm.value ?? '?'}mm`,
    skus: [],
    aliases: [],
    status: 'active',
    provenance: isOfficial ? 'manufacturer-verified' : 'estimated',
    verified: isOfficial,
    resolutionLabel: resLabel,
    hasOpticalShift: false,
    hasLan: true,
    hasRs232: false,
    hasPjlink: false,
    ports: [{ connector: 'RJ45', direction: 'in', count: 1, signal: 'data', max: spec.processorModel }],
    powerWatts: spec.powerWPerCabinetMax.value ?? null,
    priceSummary,
    specSources: spec.datasheetUrl ? [{ url: spec.datasheetUrl, kind: isOfficial ? 'official' : 'in-repo', checkedAt: '2026-12-11' }] : [],
    searchTokens: [spec.id, spec.brand, spec.model, `${spec.brand}${spec.model}`, 'ledwall', spec.processorModel, resLabel].map(normalizeModelToken),
  };
}

function atmosphereToSearchItem(spec: AtmosphereDeviceSpec): CatalogSearchItem {
  const isOfficial = /^https?:\/\//i.test(spec.datasheetUrl);
  const priceSummary = summarizePriceQuotes([]);
  return {
    id: spec.id,
    category: 'atmosphere',
    brand: spec.brand,
    model: spec.model,
    subtitle: `${spec.fluidType ?? 'haze'} (radius ${spec.coverageRadiusM} m)`,
    skus: [],
    aliases: [],
    status: 'active',
    provenance: isOfficial ? 'manufacturer-verified' : 'estimated',
    verified: isOfficial,
    hasOpticalShift: false,
    hasLan: false,
    hasRs232: false,
    hasPjlink: false,
    ports: [{ connector: 'DMX512 XLR', direction: 'in', count: 1, signal: 'control' }],
    powerWatts: spec.powerWattsMax.value ?? null,
    priceSummary,
    specSources: spec.datasheetUrl ? [{ url: spec.datasheetUrl, kind: isOfficial ? 'official' : 'in-repo', checkedAt: '2026-12-11' }] : [],
    searchTokens: [spec.id, spec.brand, spec.model, `${spec.brand}${spec.model}`, 'atmosphere', 'hazer', 'fog'].map(normalizeModelToken),
  };
}

function getDefaultExtraSearchItems(): CatalogSearchItem[] {
  const equip: EquipmentBase[] = [
    ...Object.values(SENSOR_CATALOG),
    ...Object.values(AUDIO_CATALOG),
    ...Object.values(MEDIA_SERVER_CATALOG),
    ...Object.values(DISPLAY_CONTROLLER_CATALOG),
    ...Object.values(AVOIP_CATALOG),
    ...Object.values(SWITCH_CATALOG),
    ...Object.values(CONTROL_DEVICE_CATALOG),
    ...Object.values(CABLE_CATALOG),
    ...Object.values(POWER_CATALOG),
    ...Object.values(SIGNAL_PROCESSOR_CATALOG),
    ...Object.values(SUPPORTING_EQUIPMENT_CATALOG),
  ];
  return [
    ...equip.map(equipmentToSearchItem),
    ...Object.values(LIGHTING_CATALOG).map(lightingToSearchItem),
    ...Object.values(LED_WALL_CATALOG).map(ledWallToSearchItem),
    ...Object.values(ATMOSPHERE_CATALOG).map(atmosphereToSearchItem),
  ];
}

export function listAllCatalogItems(
  extraItems?: EquipmentBase[],
  extraItemsMode: 'append' | 'replace' = 'append',
): CatalogSearchItem[] {
  const merged = new Map<string, CatalogSearchItem>();
  for (const p of Object.values(PROJECTOR_CATALOG)) {
    const item = projectorToSearchItem(p);
    merged.set(item.id, item);
  }
  if (!(extraItemsMode === 'replace' && extraItems !== undefined)) {
    for (const item of getDefaultExtraSearchItems()) {
      merged.set(item.id, item);
    }
  }
  if (extraItems) {
    for (const e of extraItems) {
      const item = equipmentToSearchItem(e);
      merged.set(item.id, item);
    }
  }
  return [...merged.values()];
}

function getQueryMatchScore(
  item: CatalogSearchItem,
  rawQuery: string,
  normQuery: string,
): number {
  if (!rawQuery.trim()) return 1;
  const rawHaystack = `${item.brand} ${item.model} ${item.subtitle} ${item.id} ${item.category} ${item.technology ?? ''} ${item.skus.join(' ')} ${item.aliases.join(' ')}`.toLowerCase();
  const haystackWords = rawHaystack.split(/[\s\-_/.,;:()]+/).filter(Boolean);

  let score = 0;
  if (normQuery) {
    if (item.searchTokens.some((t) => t === normQuery)) score += 100;
    else if (item.searchTokens.some((t) => t.startsWith(normQuery))) score += 60;
    else if (item.searchTokens.some((t) => t.includes(normQuery))) score += 40;
  }

  const rawTokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/[\s\-_/.,;:()]+/)
    .filter(Boolean);
  if (rawTokens.length === 0) return score;

  let allTokensMatch = true;
  let tokenScore = 0;
  for (const tok of rawTokens) {
    const normTok = normalizeModelToken(tok);
    const wordExact = haystackWords.some((w) => w === tok || (normTok && normalizeModelToken(w) === normTok));
    const wordPrefix = haystackWords.some((w) => w.startsWith(tok) || (normTok && normalizeModelToken(w).startsWith(normTok)));
    const haySub = rawHaystack.includes(tok) || (normTok ? item.searchTokens.some((t) => t.includes(normTok)) : false);
    if (!wordExact && !wordPrefix && !haySub) {
      allTokensMatch = false;
      break;
    }
    tokenScore += wordExact ? 25 : wordPrefix ? 15 : 8;
  }

  if (allTokensMatch) {
    score = Math.max(score, tokenScore);
  }
  return score;
}

function matchesBaseFilters(
  item: CatalogSearchItem,
  rawQuery: string,
  normQuery: string,
  filters: CatalogSearchFilters,
): boolean {
  if (rawQuery.trim() && getQueryMatchScore(item, rawQuery, normQuery) <= 0) {
    return false;
  }
  if (filters.lightSources?.length) {
    const ls = (item.lightSource ?? '').toLowerCase();
    if (!filters.lightSources.some((f) => ls.includes(f.toLowerCase()))) return false;
  }
  if (filters.lumens) {
    const [minL, maxL] = filters.lumens;
    if (minL !== undefined && (item.lumens === undefined || item.lumens < minL)) return false;
    if (maxL !== undefined && (item.lumens === undefined || item.lumens > maxL)) return false;
  }
  if (filters.throwRatio) {
    const [minT, maxT] = filters.throwRatio;
    if (item.throwRatioMin === undefined || item.throwRatioMax === undefined) return false;
    if (minT !== undefined && item.throwRatioMax < minT) return false;
    if (maxT !== undefined && item.throwRatioMin > maxT) return false;
  }
  if (filters.resolutions?.length) {
    const r = (item.resolutionLabel ?? '').toLowerCase();
    if (!filters.resolutions.some((x) => r === normalizeModelToken(x).replace('×', 'x') || r === x.toLowerCase())) {
      return false;
    }
  }
  if (filters.priceIdr) {
    const [minP, maxP] = filters.priceIdr;
    if (item.primaryPriceIdr === undefined) {
      if (!filters.includeUnpriced) return false;
    } else {
      if (minP !== undefined && item.primaryPriceIdr < minP) return false;
      if (maxP !== undefined && item.primaryPriceIdr > maxP) return false;
    }
  }
  if (filters.hasLan && !item.hasLan) return false;
  if (filters.hasRs232 && !item.hasRs232) return false;
  if (filters.pjlink && !item.hasPjlink) return false;
  if (filters.hasOpticalShift && !item.hasOpticalShift) return false;
  if (filters.status && item.status !== filters.status) return false;
  if (filters.verifiedOnly && !item.verified) return false;
  return true;
}

const matchesCategory = (item: CatalogSearchItem, filters: CatalogSearchFilters) =>
  !filters.categories?.length || filters.categories.includes(item.category);

const matchesTech = (item: CatalogSearchItem, filters: CatalogSearchFilters) => {
  if (!filters.technologies?.length) return true;
  const tech = (item.technology ?? '').toLowerCase();
  return filters.technologies.some((f) => tech.includes(f.toLowerCase()));
};

const matchesBrand = (item: CatalogSearchItem, brandFilterSet: Set<string> | null) =>
  !brandFilterSet || brandFilterSet.has(item.brand.toLowerCase());

function toSortedFacets(m: Map<string, number>): CatalogFacetCount[] {
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function buildSelfExcludingFacets(
  baseMatches: CatalogSearchItem[],
  filters: CatalogSearchFilters,
  brandFilterSet: Set<string> | null,
): CatalogSearchResult['facets'] {
  const brandMap = new Map<string, number>();
  const techMap = new Map<string, number>();
  const catMap = new Map<string, number>();

  for (const it of baseMatches) {
    const catOk = matchesCategory(it, filters);
    const techOk = matchesTech(it, filters);
    const brandOk = matchesBrand(it, brandFilterSet);

    if (catOk && techOk) {
      brandMap.set(it.brand, (brandMap.get(it.brand) ?? 0) + 1);
    }
    if (catOk && brandOk && it.technology) {
      techMap.set(it.technology, (techMap.get(it.technology) ?? 0) + 1);
    }
    if (techOk && brandOk) {
      catMap.set(it.category, (catMap.get(it.category) ?? 0) + 1);
    }
  }

  return {
    brands: toSortedFacets(brandMap),
    technologies: toSortedFacets(techMap),
    categories: toSortedFacets(catMap),
  };
}

/**
 * Pure-core search, Brand Mode faceting, multi-attribute filtering & sorting
 * shared cleanly by the web UI and MCP catalog tools.
 */
export function searchCatalog(
  query: string = '',
  filters: CatalogSearchFilters = {},
  sort: CatalogSortMode = 'brand',
  options: {
    recentIds?: string[];
    extraItems?: EquipmentBase[];
    extraItemsMode?: 'append' | 'replace';
    excludeIds?: string[];
  } = {},
): CatalogSearchResult {
  const normQuery = normalizeModelToken(query);
  const exclude = new Set(options.excludeIds ?? []);
  const all = listAllCatalogItems(options.extraItems, options.extraItemsMode ?? 'append').filter(
    (it) => !exclude.has(it.id),
  );

  const brandFilterSet = filters.brands?.length
    ? new Set(filters.brands.map((b) => b.toLowerCase()))
    : null;

  const baseMatches = all.filter((it) => matchesBaseFilters(it, query, normQuery, filters));
  const facets = buildSelfExcludingFacets(baseMatches, filters, brandFilterSet);

  const items = baseMatches.filter(
    (it) => matchesCategory(it, filters) && matchesTech(it, filters) && matchesBrand(it, brandFilterSet),
  );

  const recentOrder = new Map((options.recentIds ?? []).map((id, i) => [id, i]));
  const hasQuery = Boolean(query.trim());
  const scoreMap = hasQuery
    ? new Map(items.map((it) => [it.id, getQueryMatchScore(it, query, normQuery)]))
    : null;

  items.sort((a, b) => {
    switch (sort) {
      case 'lumens':
        return (b.lumens ?? -1) - (a.lumens ?? -1) || a.brand.localeCompare(b.brand);
      case 'throw':
        return (a.throwRatioMin ?? 999) - (b.throwRatioMin ?? 999) || a.brand.localeCompare(b.brand);
      case 'price': {
        const pa = a.primaryPriceIdr ?? Number.POSITIVE_INFINITY;
        const pb = b.primaryPriceIdr ?? Number.POSITIVE_INFINITY;
        return pa - pb || a.brand.localeCompare(b.brand);
      }
      case 'recent': {
        const ra = recentOrder.get(a.id) ?? Number.POSITIVE_INFINITY;
        const rb = recentOrder.get(b.id) ?? Number.POSITIVE_INFINITY;
        return ra - rb || a.brand.localeCompare(b.brand);
      }
      case 'brand':
      default: {
        if (scoreMap) {
          const sa = scoreMap.get(a.id) ?? 0;
          const sb = scoreMap.get(b.id) ?? 0;
          if (sb !== sa) return sb - sa;
        }
        return a.brand.localeCompare(b.brand) || a.model.localeCompare(b.model);
      }
    }
  });

  return {
    items,
    totalCount: items.length,
    facets,
  };
}

export function getEquipmentSpecById(
  id: string,
  extraItems?: EquipmentBase[],
  extraItemsMode: 'append' | 'replace' = 'append',
): CatalogSearchItem | null {
  return listAllCatalogItems(extraItems, extraItemsMode).find((item) => item.id === id) ?? null;
}
