import { PROJECTOR_CATALOG } from './catalog';
import { FIXTURE_DEFAULTS } from './lighting';
import type { FixtureKind, ProjectorHead, StageFixture } from './types';

/**
 * A04 equipment P0 (owner-approved) — equipment inventory data contract.
 *
 * Pure aggregation of the rig (projectors + stage fixtures) into an
 * inventory/BOM-ready structure. EVERY numeric value here traces to an
 * authoritative in-repo source:
 *   - Projector power/lumens: PROJECTOR_CATALOG (official published datasheets).
 *   - Fixture power: FIXTURE_DEFAULTS (engineering defaults, not datasheet).
 * Nothing is invented here; no measured values are ever produced —
 * everything is labeled `estimated:catalog` or `estimated:defaults`.
 */

export type EquipmentProvenance =
  | 'estimated:catalog' // datasheet-backed (PROJECTOR_CATALOG)
  | 'estimated:defaults'; // engineering defaults (FIXTURE_DEFAULTS), not datasheet

export interface EquipmentInventoryLine {
  key: string;
  label: string;
  category: 'projector' | 'fixture';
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
}

export interface EquipmentInventory {
  lines: EquipmentInventoryLine[];
  projectorCount: number;
  fixtureCount: number;
  totalPowerWatts: number;
  /** Sorted unique DMX universes actually used by fixtures (empty when none). */
  dmxUniverses: number[];
  provenance: EquipmentProvenance;
  /** Explicit limits statement, surfaced in UI/export so numbers are never mistaken for measured. */
  disclaimer: string;
}

const FIXTURE_LABELS: Record<FixtureKind, string> = {
  'led-par': 'LED PAR',
  'led-panel': 'LED Panel / Wall',
  'fountain-wash': 'Fountain Wash',
  'moving-head': 'Moving Head',
  'fog-machine': 'Fog Machine',
  'led-board': 'LED Board',
  'audio-speaker': 'Audio Speaker',
  'dmx-dimmer': 'DMX Dimmer',
};

const fixtureProvenance = (kind: FixtureKind): EquipmentProvenance =>
  kind === 'led-panel' ? 'estimated:defaults' : 'estimated:defaults';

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
 * Aggregates projector heads + stage fixtures into an inventory.
 * Counting respects fixture/head `power` OFF state for consumed power but
 * still lists every unit (inventory = what is rigged, power = what is drawn).
 */
export function computeEquipmentInventory(
  fixtures: StageFixture[],
  projectorHeads: ProjectorHead[],
): EquipmentInventory {
  const lines: EquipmentInventoryLine[] = [];

  for (const [specId, heads] of groupProjectors(projectorHeads)) {
    const spec = PROJECTOR_CATALOG[specId];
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
    });
  }

  for (const [kind, fxs] of groupFixtures(fixtures)) {
    const defaults = FIXTURE_DEFAULTS[kind];
    // Units consume power only when powered on; unpowered units still counted.
    const powered = fxs.filter((f) => f.power).length;
    const unitWatts = defaults?.powerWatts ?? 0;
    lines.push({
      key: `fixture:${kind}`,
      label: FIXTURE_LABELS[kind],
      category: 'fixture',
      kind,
      count: fxs.length,
      unitPowerWatts: unitWatts,
      totalPowerWatts: Math.round(powered * unitWatts),
      totalLumens: null,
      provenance: fixtureProvenance(kind),
      source: 'packages/core/src/lighting.ts#FIXTURE_DEFAULTS',
      notes: powered < fxs.length ? `${fxs.length - powered} unit(s) powered OFF (excluded from power draw)` : undefined,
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

  return {
    lines,
    projectorCount: projectorHeads.reduce((s, h) => s + Math.max(1, h.stackCount ?? 1), 0),
    fixtureCount: fixtures.length,
    totalPowerWatts,
    dmxUniverses: universes,
    provenance: 'estimated:defaults',
    disclaimer:
      'All counts and power values are planning estimates derived from the in-repo equipment catalog and engineering defaults. No value here is a measured field result.',
  };
}
