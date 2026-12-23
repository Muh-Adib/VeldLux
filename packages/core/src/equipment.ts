import { resolveEquipmentMainsDrawW, resolveProjectorSpec, summarizePriceQuotes } from './catalog';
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
import { SIGNAL_PROCESSOR_CATALOG, VERIFIED_CABLE_CATALOG } from './catalogs/signalPath';
import { CONTROL_POWER_CATALOG } from './catalogs/controlPower';
import { FIXTURE_DEFAULTS } from './lighting';
import type {
  AvRigState,
  ControlPowerDevice,
  ProductionCable,
  EquipmentBase,
  EquipmentCategory,
  FixtureKind,
  LedWallGroup,
  PriceQuote,
  ProjectorHead,
  SensorHead,
  StageFixture,
  VeldLuxProject,
} from './types';

/**
 * A04 equipment P0 (owner-approved) — equipment inventory data contract.
 *
 * Pure aggregation of the rig (projectors + stage fixtures + optional sensors/AV infra)
 * into an inventory/BOM-ready structure. EVERY numeric value here traces to an
 * authoritative in-repo source:
 *   - Projector power/lumens: PROJECTOR_CATALOG (official published datasheets).
 *   - Sensors & AV infrastructure: verified catalogs (or explicit missing-price marker).
 *   - Fixture power: FIXTURE_DEFAULTS (engineering defaults, not datasheet).
 * Nothing is invented here; no measured values are ever produced —
 * everything is labeled `estimated:catalog` or `estimated:defaults`.
 */

export type EquipmentProvenance =
  | 'estimated:catalog' // datasheet-backed (PROJECTOR_CATALOG / verified catalogs)
  | 'estimated:defaults'; // engineering defaults (FIXTURE_DEFAULTS), not datasheet

export interface EquipmentInventoryLine {
  key: string;
  label: string;
  category: 'projector' | 'fixture' | EquipmentCategory;
  kind: string;
  count: number;
  /** Unit power in watts from the authoritative source (0 when unknown). */
  unitPowerWatts: number;
  /** count * unitPowerWatts (0 when unknown). */
  totalPowerWatts: number;
  /** Total lumens, projector lines only (null otherwise). */
  totalLumens: number | null;
  provenance: EquipmentProvenance;
  /** Datasheet or default-set reference for traceability. */
  source: string;
  notes?: string;
  /** Median unit price in IDR from verified Indonesian store quotes (null when unquoted). */
  unitPriceIdr?: number | null;
  /** Median total line price in IDR (`unitPriceIdr * count`), or null when unquoted. */
  totalPriceIdr?: number | null;
  /** Human-readable IDR price label ("Rp 38.192.880" or "Check IDR"). */
  priceLabel?: string;
  /** Primary opened store/distributor URL backing the IDR quote. */
  priceSourceUrl?: string;
  /** True when marketplace spread > 25%. */
  priceSpreadHigh?: boolean;
  /** VAT basis after PMK 131/2024 normalization ('incl' | 'excl' | 'mixed' | 'unknown'). */
  vatBasis?: 'incl' | 'excl' | 'mixed' | 'unknown';
  /** True when only one distinct vendor backs the verified IDR quote. */
  singleSource?: boolean;
  /** True when one or more backing quotes are older than 30 days. */
  hasStaleQuotes?: boolean;
}

export interface EquipmentInventory {
  lines: EquipmentInventoryLine[];
  projectorCount: number;
  fixtureCount: number;
  sensorCount?: number;
  infrastructureCount?: number;
  totalPowerWatts: number;
  /** Sum of priced line totals in IDR (null when zero lines have IDR quotes). */
  estimatedBudgetIdr?: number | null;
  pricedLineCount?: number;
  unpricedLineCount?: number;
  /** Sorted unique DMX universes actually used by fixtures (empty when none). */
  dmxUniverses: number[];
  vatBasisNote?: string;
  provenance: EquipmentProvenance;
  /** Explicit limits statement, surfaced in UI/export so numbers are never mistaken for measured. */
  disclaimer: string;
}

const FIXTURE_LABELS: Record<FixtureKind, string> = {
  'led-par': 'LED PAR',
  wash: 'Wash',
  'moving-head': 'Moving Head',
  fog: 'Fog Machine',
  hazer: 'Hazer',
  speaker: 'Speaker',
};

const fixtureProvenance = (_kind: FixtureKind): EquipmentProvenance => 'estimated:defaults';

function buildPriceFields(prices: PriceQuote[] | undefined, count: number): Pick<
  EquipmentInventoryLine,
  | 'unitPriceIdr'
  | 'totalPriceIdr'
  | 'priceLabel'
  | 'priceSourceUrl'
  | 'priceSpreadHigh'
  | 'vatBasis'
  | 'singleSource'
  | 'hasStaleQuotes'
> {
  const summary = summarizePriceQuotes(prices);
  const unitPriceIdr = summary.idrMedian;
  const totalPriceIdr = unitPriceIdr !== null ? Math.round(unitPriceIdr * count) : null;
  const primaryQuote = (prices ?? []).find((q) => q.currency === 'IDR');
  return {
    unitPriceIdr,
    totalPriceIdr,
    priceLabel: summary.label,
    priceSourceUrl: primaryQuote?.sourceUrl,
    priceSpreadHigh: summary.hasWideSpread || undefined,
    vatBasis: summary.vatBasis,
    singleSource: summary.singleSource || undefined,
    hasStaleQuotes: summary.hasStaleQuotes,
  };
}

function findEquipmentSpec(specId: string): EquipmentBase | undefined {
  return (
    SENSOR_CATALOG[specId] ??
    AUDIO_CATALOG[specId] ??
    MEDIA_SERVER_CATALOG[specId] ??
    DISPLAY_CONTROLLER_CATALOG[specId] ??
    AVOIP_CATALOG[specId] ??
    SWITCH_CATALOG[specId] ??
    CONTROL_DEVICE_CATALOG[specId] ??
    CABLE_CATALOG[specId] ??
    POWER_CATALOG[specId] ??
    SIGNAL_PROCESSOR_CATALOG[specId] ??
    SUPPORTING_EQUIPMENT_CATALOG[specId]
  );
}

function catalogSourcePath(specId: string): string {
  return SIGNAL_PROCESSOR_CATALOG[specId] || VERIFIED_CABLE_CATALOG[specId]
    ? `packages/core/src/catalogs/signalPath.ts#${specId}`
    : `packages/core/src/catalogs/infrastructure.ts#${specId}`;
}

function groupFixtures(fixtures: StageFixture[]): Map<FixtureKind, StageFixture[]> {
  const groups = new Map<FixtureKind, StageFixture[]>();
  for (const fx of fixtures) {
    const arr = groups.get(fx.kind) ?? [];
    arr.push(fx);
    groups.set(fx.kind, arr);
  }
  return groups;
}

function groupProjectors(heads: ProjectorHead[]): Map<string, ProjectorHead[]> {
  const groups = new Map<string, ProjectorHead[]>();
  for (const head of heads) {
    const arr = groups.get(head.specId) ?? [];
    arr.push(head);
    groups.set(head.specId, arr);
  }
  return groups;
}

/**
 * @deprecated Prefer {@link buildProjectInventory} so sensors, AV signal-chain hardware, and LED walls are never omitted silently.
 * Aggregates projector heads + stage fixtures + optional sensors / AV signal-chain
 * hardware into a deterministic inventory/BOM structure.
 */
export function computeEquipmentInventory(
  fixtures: StageFixture[],
  projectorHeads: ProjectorHead[],
  options?: {
    sensors?: SensorHead[];
    avRig?: AvRigState;
    ledWalls?: LedWallGroup[];
    controlDevices?: ControlPowerDevice[];
    cables?: ProductionCable[];
  },
): EquipmentInventory {
  const lines: EquipmentInventoryLine[] = [];

  for (const [specId, heads] of groupProjectors(projectorHeads)) {
    const resolved = resolveProjectorSpec(specId);
    const spec = resolved.resolved ? resolved.spec : undefined;
    const stackTotal = heads.reduce((sum, h) => sum + Math.max(1, h.stackCount ?? 1), 0);
    const unitWatts = spec?.powerWatts ?? 0;
    lines.push({
      key: `projector:${specId}`,
      label: spec ? `${spec.brand} ${spec.model}` : `Unknown projector (${specId})`,
      category: 'projector',
      kind: specId,
      count: stackTotal,
      unitPowerWatts: unitWatts,
      totalPowerWatts: Math.round(stackTotal * unitWatts),
      totalLumens: spec ? Math.round(stackTotal * spec.lumens) : null,
      provenance: 'estimated:catalog',
      source: spec ? `packages/core/src/catalog.ts#${specId}` : 'unresolved-spec',
      notes: spec ? spec.lens : undefined,
      ...buildPriceFields(spec?.prices, stackTotal),
    });

    if (spec?.bodyOnly && spec.compatibleLenses?.length) {
      const lensCounts = new Map<string, number>();
      for (const h of heads) {
        const lid = h.lensId !== undefined ? h.lensId : spec.defaultLensId;
        if (!lid) continue;
        lensCounts.set(lid, (lensCounts.get(lid) ?? 0) + Math.max(1, h.stackCount ?? 1));
      }
      for (const [lid, lCount] of lensCounts) {
        const lens = spec.compatibleLenses.find((l) => l.id === lid);
        if (!lens) continue;
        lines.push({
          key: `lens:${lens.id}`,
          label: lens.model,
          category: 'projector',
          kind: lens.sku,
          count: lCount,
          unitPowerWatts: 0,
          totalPowerWatts: 0,
          totalLumens: null,
          provenance: 'estimated:catalog',
          source: `packages/core/src/catalogs/projectors.ts#${specId}:${lens.sku}`,
          notes: `Interchangeable lens (${lens.throwRatioMin.toFixed(2)}–${lens.throwRatioMax.toFixed(2)}:1)`,
          ...buildPriceFields(lens.prices, lCount),
        });
      }
    }
  }

  for (const [kind, fxs] of groupFixtures(fixtures)) {
    const audioCataloged =
      kind === 'speaker'
        ? fxs.filter((f) => Boolean(f.specId && AUDIO_CATALOG[f.specId]))
        : [];
    const genericFxs =
      kind === 'speaker'
        ? fxs.filter((f) => !(f.specId && AUDIO_CATALOG[f.specId]))
        : fxs;

    if (audioCataloged.length > 0) {
      const byAudioSpec = new Map<string, StageFixture[]>();
      for (const fx of audioCataloged) {
        const arr = byAudioSpec.get(fx.specId!) ?? [];
        arr.push(fx);
        byAudioSpec.set(fx.specId!, arr);
      }
      for (const [specId, group] of byAudioSpec) {
        const spec = AUDIO_CATALOG[specId]!;
        const powered = group.filter((f) => f.power).length;
        const unitWatts = resolveEquipmentMainsDrawW(spec) ?? group[0]?.powerWatts ?? 0;
        lines.push({
          key: `audio:${specId}`,
          label: `${spec.brand} ${spec.model}`,
          category: 'audio',
          kind: specId,
          count: group.length,
          unitPowerWatts: unitWatts,
          totalPowerWatts: Math.round(powered * unitWatts),
          totalLumens: null,
          provenance: 'estimated:catalog',
          source: `packages/core/src/catalogs/audio.ts#${specId}`,
          notes:
            powered < group.length
              ? `${group.length - powered} unit(s) powered OFF`
              : spec.driverConfig,
          ...buildPriceFields(spec.prices, group.length),
        });
      }
    }

    if (genericFxs.length === 0) continue;

    const defaults = FIXTURE_DEFAULTS[kind];
    const powered = genericFxs.filter((f) => f.power).length;
    const unitWatts = defaults?.powerWatts ?? 0;
    lines.push({
      key: `fixture:${kind}`,
      label: FIXTURE_LABELS[kind],
      category: 'fixture',
      kind,
      count: genericFxs.length,
      unitPowerWatts: unitWatts,
      totalPowerWatts: Math.round(powered * unitWatts),
      totalLumens: null,
      provenance: fixtureProvenance(kind),
      source: 'packages/core/src/lighting.ts#FIXTURE_DEFAULTS',
      notes:
        powered < genericFxs.length
          ? `${genericFxs.length - powered} unit(s) powered OFF (excluded from power draw)`
          : undefined,
      unitPriceIdr: null,
      totalPriceIdr: null,
      priceLabel: 'Check IDR',
    });
  }

  const sensors = options?.sensors ?? [];
  const sensorGroups = new Map<string, SensorHead[]>();
  for (const s of sensors) {
    const arr = sensorGroups.get(s.specId) ?? [];
    arr.push(s);
    sensorGroups.set(s.specId, arr);
  }
  for (const [specId, group] of sensorGroups) {
    const spec = SENSOR_CATALOG[specId];
    const powered = group.filter((s) => s.power).length;
    const unitWatts = spec?.powerW?.value ?? 0;
    lines.push({
      key: `sensor:${specId}`,
      label: spec ? `${spec.brand} ${spec.model}` : `Unknown sensor (${specId})`,
      category: 'sensor',
      kind: specId,
      count: group.length,
      unitPowerWatts: unitWatts,
      totalPowerWatts: Math.round(powered * unitWatts),
      totalLumens: null,
      provenance: spec?.provenance === 'manufacturer-verified' ? 'estimated:catalog' : 'estimated:defaults',
      source: spec ? `packages/core/src/catalogs/sensors.ts#${specId}` : 'unresolved-spec',
      notes: spec?.interfaceType,
      ...buildPriceFields(spec?.prices, group.length),
    });
  }

  let infraCount = 0;
  const avRig = options?.avRig;
  if (avRig) {
    const nodeGroups = new Map<string, number>();
    for (const node of avRig.nodes) {
      if (node.category === 'projector-endpoint' || node.category === 'sensor-endpoint' || node.category === 'projector' || !node.specId) continue;
      nodeGroups.set(node.specId, (nodeGroups.get(node.specId) ?? 0) + 1);
    }
    for (const [specId, qty] of nodeGroups) {
      const spec = findEquipmentSpec(specId);
      const unitWatts = spec?.powerW?.value ?? 0;
      infraCount += qty;
      lines.push({
        key: `${spec?.category ?? 'display-controller'}:${specId}`,
        label: spec ? `${spec.brand} ${spec.model}` : `AV node (${specId})`,
        category: spec?.category ?? 'display-controller',
        kind: specId,
        count: qty,
        unitPowerWatts: unitWatts,
        totalPowerWatts: Math.round(qty * unitWatts),
        totalLumens: null,
        provenance: spec?.provenance === 'manufacturer-verified' ? 'estimated:catalog' : 'estimated:defaults',
        source: spec ? catalogSourcePath(specId) : 'unresolved-spec',
        ...buildPriceFields(spec?.prices, qty),
      });
    }

    const cableGroups = new Map<string, number>();
    for (const link of avRig.links) {
      if (!link.cableSpecId) continue;
      cableGroups.set(link.cableSpecId, (cableGroups.get(link.cableSpecId) ?? 0) + 1);
    }
    for (const [specId, qty] of cableGroups) {
      const spec = CABLE_CATALOG[specId];
      infraCount += qty;
      lines.push({
        key: `cable:${specId}`,
        label: spec ? `${spec.brand} ${spec.model}` : `Cable (${specId})`,
        category: 'cable',
        kind: specId,
        count: qty,
        unitPowerWatts: 0,
        totalPowerWatts: 0,
        totalLumens: null,
        provenance: spec?.provenance === 'manufacturer-verified' ? 'estimated:catalog' : 'estimated:defaults',
        source: spec ? catalogSourcePath(specId) : 'unresolved-spec',
        ...buildPriceFields(spec?.prices, qty),
      });
    }
  }

  // ADR-0006: Control & Power devices and real DMX / power cables.
  const deviceGroups = new Map<string, ControlPowerDevice[]>();
  for (const d of options?.controlDevices ?? []) {
    const key = d.specId ?? `unresolved:${d.kind}`;
    deviceGroups.set(key, [...(deviceGroups.get(key) ?? []), d]);
  }
  for (const [key, group] of deviceGroups) {
    const spec = CONTROL_POWER_CATALOG[key];
    const unitWatts = spec?.mainsDrawW?.max ?? spec?.powerW?.value ?? 0;
    const powered = group.filter((d) => d.power !== false).length;
    infraCount += group.length;
    lines.push({
      key: `control-power:${key}`,
      label: spec ? `${spec.brand} ${spec.model}` : `${group[0].kind} (spec belum dipilih)`,
      category: spec?.category ?? 'control-device',
      kind: spec?.kind ?? group[0].kind,
      count: group.length,
      unitPowerWatts: unitWatts,
      totalPowerWatts: Math.round(powered * unitWatts),
      totalLumens: null,
      provenance: spec?.provenance === 'manufacturer-verified' ? 'estimated:catalog' : 'estimated:defaults',
      source: spec ? `packages/core/src/catalogs/controlPower.ts#${key}` : 'unresolved-spec',
      notes: spec?.notes,
      ...buildPriceFields(spec?.prices, group.length),
    });
  }
  const prodCableGroups = new Map<string, ProductionCable[]>();
  for (const c of options?.cables ?? []) {
    const key = c.specId && CABLE_CATALOG[c.specId] ? `cable:${c.specId}` : `production-cable:${c.kind}`;
    prodCableGroups.set(key, [...(prodCableGroups.get(key) ?? []), c]);
  }
  for (const [key, group] of prodCableGroups) {
    const specId = key.startsWith('cable:') ? key.slice('cable:'.length) : undefined;
    const spec = specId ? CABLE_CATALOG[specId] : undefined;
    const existing = lines.find((l) => l.key === key);
    infraCount += group.length;
    if (existing) {
      existing.count += group.length;
      continue;
    }
    const kind = group[0].kind;
    lines.push({
      key,
      label: spec ? `${spec.brand} ${spec.model}` : kind === 'dmx' ? 'DMX cable (120 Ω, XLR)' : 'Power link cable',
      category: 'cable',
      kind: specId ?? kind,
      count: group.length,
      unitPowerWatts: 0,
      totalPowerWatts: 0,
      totalLumens: null,
      provenance: spec?.provenance === 'manufacturer-verified' ? 'estimated:catalog' : 'estimated:defaults',
      source: spec ? catalogSourcePath(specId!) : 'packages/core/src/productionRig.ts',
      notes: `${Math.round(group.reduce((s, c) => s + (c.lengthM ?? 0), 0))} m planned (explicit lengths only)`,
      ...buildPriceFields(spec?.prices, group.length),
    });
  }

  const universes = [
    ...new Set(
      fixtures
        .map((f) => f.dmxUniverse)
        .filter((u): u is number => typeof u === 'number' && Number.isFinite(u)),
    ),
  ].sort((a, b) => a - b);

  const totalPowerWatts = lines.reduce((sum, l) => sum + l.totalPowerWatts, 0);
  const pricedLines = lines.filter((l) => typeof l.totalPriceIdr === 'number' && l.totalPriceIdr > 0);
  const estimatedBudgetIdr =
    pricedLines.length > 0
      ? pricedLines.reduce((sum, l) => sum + (l.totalPriceIdr ?? 0), 0)
      : null;

  return {
    lines,
    projectorCount: projectorHeads.reduce((s, h) => s + Math.max(1, h.stackCount ?? 1), 0),
    fixtureCount: fixtures.length,
    sensorCount: sensors.length,
    infrastructureCount: infraCount,
    totalPowerWatts,
    estimatedBudgetIdr,
    pricedLineCount: pricedLines.length,
    unpricedLineCount: lines.length - pricedLines.length,
    dmxUniverses: universes,
    vatBasisNote: 'IDR incl. PPN 11% (PMK 131/2024: 12% × 11/12 DPP Nilai Lain)',
    provenance: 'estimated:defaults',
    disclaimer:
      'All counts, power, and IDR price quotes are planning estimates derived from the in-repo catalog and opened retail listings. No value here is a measured field result.',
  };
}

/**
 * Unified pure-core inventory & BOM builder for a full VeldLuxProject (projectors,
 * stage/audio fixtures, sensors, AV signal chain hardware/cables, and LED walls).
 * Every UI panel and handoff exporter (CSV, XLSX, ZIP, Rider, PDF) uses this contract.
 */
export function buildProjectInventory(
  project: Pick<VeldLuxProject, 'fixtures' | 'projectors' | 'sensors' | 'avRig' | 'ledWalls' | 'controlDevices' | 'cables'>,
): EquipmentInventory {
  return computeEquipmentInventory(project.fixtures, project.projectors, {
    sensors: project.sensors,
    avRig: project.avRig,
    ledWalls: project.ledWalls,
    controlDevices: project.controlDevices,
    cables: project.cables,
  });
}

/**
 * Validates that every body-only interchangeable-lens projector head has a valid compatible lens selected.
 */
export function validateProjectorLensAssignment(
  project: Pick<VeldLuxProject, 'projectors'>,
): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  for (const h of project.projectors) {
    const resolved = resolveProjectorSpec(h.specId);
    if (!resolved.resolved || !resolved.spec.bodyOnly) continue;
    const lid = h.lensId !== undefined ? h.lensId : resolved.spec.defaultLensId;
    if (!lid || !lid.trim()) {
      issues.push(
        `Projector "${h.name}" (${resolved.spec.brand} ${resolved.spec.model}) is body-only and has no lens selected.`,
      );
      continue;
    }
    if (resolved.spec.compatibleLenses?.length && !resolved.spec.compatibleLenses.some((l) => l.id === lid)) {
      issues.push(
        `Projector "${h.name}" specifies incompatible lens "${lid}" for ${resolved.spec.brand} ${resolved.spec.model}.`,
      );
    }
  }
  return { valid: issues.length === 0, issues };
}
