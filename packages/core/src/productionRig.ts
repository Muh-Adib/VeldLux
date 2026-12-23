/**
 * ADR-0006 production rig: real DMX and power cables between device ports.
 *
 * Pure functions only. Every limit cites docs/research/dmx-power-production.md
 * or is marked `estimated` there.
 */
import { resolveProjectorSpec } from './catalog';
import { CABLE_CATALOG } from './catalogs/infrastructure';
import { CONTROL_POWER_CATALOG } from './catalogs/controlPower';
import { AUDIO_CATALOG } from './catalogs/audio';
import { estimateCableRunM } from './cableReach';
import { ATMOSPHERE_CATALOG, LIGHTING_CATALOG } from './equipmentP0';
import type {
  ControlPowerDevice,
  ControlPowerSpec,
  DmxModeSpec,
  PowerLinkSpec,
  ProductionCable,
  ProjectorHead,
  ProvenancedValue,
  StageFixture,
  Vec3,
  VeldLuxProject,
} from './types';

/** Research §1/§2: 512 slots per universe (S2, S3, S5). */
export const DMX_SLOTS_PER_UNIVERSE = 512;
/** Research §2: 32 unit loads per line (S2, S3, S4). */
export const DMX_MAX_UNIT_LOADS_PER_SEGMENT = 32;
/** Research §2: 30 devices in practice — controller + terminator count as loads (S3). */
export const DMX_PRACTICAL_DEVICES_PER_SEGMENT = 30;
/** Research §2: vendor practice ~300 m / 1000 ft per run (S2, S3); not E1.11 text. */
export const DMX_SEGMENT_MAX_LENGTH_M = 300;
/** Research §2: 120 Ω terminator (S1–S4). */
export const DMX_TERMINATOR_OHM = 120;
/** Research §1: estimated continuous-load factor (project policy). */
export const DEFAULT_CIRCUIT_CONTINUOUS_FACTOR = 0.8;
/** Default mains voltage when `electricalConfig.voltageV` is unset (PLN 220 V). */
export const DEFAULT_MAINS_VOLTAGE_V = 220;

export type DevicePortSignal = 'dmx' | 'power';

export interface DevicePort {
  id: string;
  signal: DevicePortSignal;
  /** `in` receives; `out` sends (dmx-out, dmx-thru, power-out, circuit). */
  direction: 'in' | 'out';
}

export type ProductionItemType = 'fixture' | 'device' | 'projector';

export interface ProductionItem {
  id: string;
  name: string;
  type: ProductionItemType;
  position: Vec3;
  ports: DevicePort[];
  fixture?: StageFixture;
  device?: ControlPowerDevice;
  projector?: ProjectorHead;
}

const range = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i + 1);

export function getControlPowerSpec(device: Pick<ControlPowerDevice, 'specId'>): ControlPowerSpec | undefined {
  return device.specId ? CONTROL_POWER_CATALOG[device.specId] : undefined;
}

/** Ports of a Control & Power device, from its datasheet (or one generic port when unresolved). */
export function listDevicePorts(device: ControlPowerDevice): DevicePort[] {
  const spec = getControlPowerSpec(device);
  const ports: DevicePort[] = [];
  const dmxOut = (n: number) => range(n).forEach((i) => ports.push({ id: `dmx-out-${i}`, signal: 'dmx', direction: 'out' }));
  switch (device.kind) {
    case 'lighting-console':
    case 'dmx-node':
      dmxOut(spec?.dmxOutputPorts ?? 1);
      ports.push({ id: 'power-in', signal: 'power', direction: 'in' });
      break;
    case 'dmx-splitter':
      ports.push({ id: 'dmx-in', signal: 'dmx', direction: 'in' });
      if (spec?.dmxThru ?? false) ports.push({ id: 'dmx-thru', signal: 'dmx', direction: 'out' });
      dmxOut(spec?.dmxOutputPorts ?? 1);
      ports.push({ id: 'power-in', signal: 'power', direction: 'in' });
      break;
    case 'dimmer-pack':
      ports.push({ id: 'dmx-in', signal: 'dmx', direction: 'in' });
      if (spec?.dmxThru ?? false) ports.push({ id: 'dmx-thru', signal: 'dmx', direction: 'out' });
      ports.push({ id: 'power-in', signal: 'power', direction: 'in' });
      break;
    case 'power-distro':
      range(spec?.circuits?.length ?? 1).forEach((i) => ports.push({ id: `circuit-${i}`, signal: 'power', direction: 'out' }));
      break;
  }
  return ports;
}

export function fixturePowerLink(fx: StageFixture): PowerLinkSpec | undefined {
  if (!fx.specId) return undefined;
  return LIGHTING_CATALOG[fx.specId]?.powerLink ?? ATMOSPHERE_CATALOG[fx.specId]?.powerLink;
}

/** DMX footprint of a fixture's selected mode (null when no datasheet mode is known). */
export function fixtureDmxMode(fx: Pick<StageFixture, 'specId' | 'dmxModeName' | 'kind'>): DmxModeSpec | null {
  if (fx.kind === 'speaker') return null;
  const modes = fx.specId ? LIGHTING_CATALOG[fx.specId]?.dmxModes : null;
  if (!modes?.length) return null;
  return (fx.dmxModeName ? modes.find((m) => m.name === fx.dmxModeName) : modes[0]) ?? null;
}

function deviceDmxMode(d: ControlPowerDevice): DmxModeSpec | null {
  const modes = getControlPowerSpec(d)?.dmxModes;
  if (!modes?.length) return null;
  return (d.dmxModeName ? modes.find((m) => m.name === d.dmxModeName) : modes[modes.length - 1]) ?? null;
}

export function listFixturePorts(fx: StageFixture): DevicePort[] {
  const ports: DevicePort[] = [];
  if (fx.kind !== 'speaker') {
    ports.push({ id: 'dmx-in', signal: 'dmx', direction: 'in' }, { id: 'dmx-thru', signal: 'dmx', direction: 'out' });
  }
  ports.push({ id: 'power-in', signal: 'power', direction: 'in' });
  if (fixturePowerLink(fx)?.outputConnector != null) ports.push({ id: 'power-out', signal: 'power', direction: 'out' });
  return ports;
}

/** Every cable-able item in the project (fixtures, control devices, projectors as power loads). */
export function listProductionItems(project: Pick<VeldLuxProject, 'fixtures' | 'controlDevices' | 'projectors'>): Map<string, ProductionItem> {
  const items = new Map<string, ProductionItem>();
  for (const fx of project.fixtures) {
    items.set(fx.id, { id: fx.id, name: fx.name, type: 'fixture', position: fx.position, ports: listFixturePorts(fx), fixture: fx });
  }
  for (const d of project.controlDevices ?? []) {
    items.set(d.id, { id: d.id, name: d.name, type: 'device', position: d.position, ports: listDevicePorts(d), device: d });
  }
  for (const p of project.projectors ?? []) {
    items.set(p.id, {
      id: p.id,
      name: p.name,
      type: 'projector',
      position: p.position,
      ports: [{ id: 'power-in', signal: 'power', direction: 'in' }],
      projector: p,
    });
  }
  return items;
}

function closest<T extends { voltageV: number }>(entries: T[] | undefined, voltageV: number): T | undefined {
  if (!entries?.length) return undefined;
  return [...entries].sort((a, b) => Math.abs(a.voltageV - voltageV) - Math.abs(b.voltageV - voltageV))[0];
}

export interface ItemCurrent {
  amps: number;
  provenance: 'datasheet' | 'derived' | 'unknown';
  sourceRef: string;
}

/** Mains current of one item at `voltageV` (datasheet current first, else W / V). */
export function itemCurrentA(item: ProductionItem, voltageV: number): ItemCurrent {
  const v = Math.max(1, voltageV);
  const fromLink = (link: PowerLinkSpec | undefined): ItemCurrent | undefined => {
    const e = closest(link?.currentA, voltageV);
    return e?.amps.value != null ? { amps: e.amps.value, provenance: 'datasheet', sourceRef: e.amps.sourceRef ?? `${e.voltageV} V` } : undefined;
  };
  if (item.fixture) {
    const fx = item.fixture;
    const ds = fromLink(fixturePowerLink(fx));
    if (ds) return ds;
    const audioW = fx.kind === 'speaker' && fx.specId ? AUDIO_CATALOG[fx.specId]?.mainsDrawW?.max : undefined;
    const w = audioW ?? fx.powerWatts;
    return { amps: round2(w / v), provenance: w > 0 ? 'derived' : 'unknown', sourceRef: `${w} W / ${voltageV} V` };
  }
  if (item.device) {
    const spec = getControlPowerSpec(item.device);
    const ds = fromLink(spec?.powerLink);
    if (ds) return ds;
    if (spec?.maxLoadA?.value != null) return { amps: spec.maxLoadA.value, provenance: 'datasheet', sourceRef: spec.maxLoadA.sourceRef ?? 'maxLoadA' };
    const w = spec?.mainsDrawW?.max ?? spec?.powerW?.value ?? null;
    if (w == null) return { amps: 0, provenance: 'unknown', sourceRef: 'power draw not stated' };
    return { amps: round2(w / v), provenance: 'derived', sourceRef: `${w} W / ${voltageV} V` };
  }
  if (item.projector) {
    const r = resolveProjectorSpec(item.projector.specId);
    const w = r.resolved ? r.spec.powerWatts * Math.max(1, item.projector.stackCount ?? 1) : 0;
    return { amps: round2(w / v), provenance: w > 0 ? 'derived' : 'unknown', sourceRef: `${w} W / ${voltageV} V` };
  }
  return { amps: 0, provenance: 'unknown', sourceRef: 'unknown item' };
}

function itemPowerLink(item: ProductionItem): PowerLinkSpec | undefined {
  if (item.fixture) return fixturePowerLink(item.fixture);
  if (item.device) return getControlPowerSpec(item.device)?.powerLink;
  return undefined;
}

function linkLimit(item: ProductionItem, voltageV: number): ProvenancedValue<number> & { voltageV: number } | undefined {
  const e = closest(itemPowerLink(item)?.linkMaxUnits, voltageV);
  return e && e.units.value != null ? { ...e.units, voltageV: e.voltageV } : undefined;
}

const CONNECTOR_TO_CABLE: Record<string, string> = {
  'powercon true1': 'conn-neutrik-nac3f-true1-s',
  powercon: 'conn-neutrik-nac3fxxa-w-s',
  'iec c13': 'conn-schurter-4782-c13',
};

function connectorRatingA(cable: ProductionCable, upstream: ProductionItem | undefined): { amps: number; specId: string } | null {
  const specId = cable.specId ?? (() => {
    const name = upstream ? itemPowerLink(upstream)?.outputConnector : undefined;
    return name ? CONNECTOR_TO_CABLE[name.toLowerCase()] : undefined;
  })();
  if (!specId) return null;
  const rated = CABLE_CATALOG[specId]?.ratedCurrentA?.value;
  return rated != null ? { amps: rated, specId } : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

export function cableLengthM(cable: ProductionCable, items: Map<string, ProductionItem>): number {
  if (typeof cable.lengthM === 'number' && Number.isFinite(cable.lengthM)) return cable.lengthM;
  const a = items.get(cable.from.itemId);
  const b = items.get(cable.to.itemId);
  return a && b ? estimateCableRunM(a.position, b.position) : 0;
}

export type ProductionRigFindingCode =
  | 'dmx-universe-overflow'
  | 'dmx-address-overlap'
  | 'dmx-segment-overload'
  | 'dmx-segment-near-limit'
  | 'dmx-missing-terminator'
  | 'dmx-terminator-mid-chain'
  | 'dmx-segment-too-long'
  | 'dmx-y-split'
  | 'dmx-universe-mismatch'
  | 'dmx-source-universe-unset'
  | 'dmx-port-invalid'
  | 'dmx-loop'
  | 'dmx-unconnected'
  | 'power-port-invalid'
  | 'power-multiple-feeds'
  | 'power-loop'
  | 'power-circuit-overload'
  | 'power-circuit-near-limit'
  | 'power-phase-overload'
  | 'power-connector-overload'
  | 'power-link-limit-exceeded'
  | 'power-link-limit-unverified'
  | 'power-unfed';

export interface ProductionRigFinding {
  id: string;
  code: ProductionRigFindingCode;
  domain: 'dmx' | 'power';
  severity: 'error' | 'warning' | 'info';
  message: string;
  affectedIds: string[];
}

export interface DmxSegmentReport {
  id: string;
  sourceId: string;
  sourcePort: string;
  universe: number | null;
  /** Receivers in daisy-chain order. */
  receiverIds: string[];
  unitLoads: number;
  lengthM: number;
  terminated: boolean;
}

export interface CircuitReport {
  distroId: string;
  port: string;
  phase: 'L1' | 'L2' | 'L3';
  breakerA: number;
  loadA: number;
  chains: Array<{ itemIds: string[]; loadA: number }>;
}

export interface ProductionRigReport {
  voltageV: number;
  segments: DmxSegmentReport[];
  circuits: CircuitReport[];
  findings: ProductionRigFinding[];
  /** Receiver id → universe of the chain it physically sits on. */
  chainUniverseById: Record<string, number>;
  valid: boolean;
  limitations: string[];
}

interface Edge {
  cable: ProductionCable;
  to: string;
}

/** Validates DMX chains and power chains of a project (ADR-0006). */
export function auditProductionRig(
  project: Pick<VeldLuxProject, 'fixtures' | 'controlDevices' | 'projectors' | 'cables' | 'electricalConfig'>,
): ProductionRigReport {
  const items = listProductionItems(project);
  const cables = project.cables ?? [];
  const voltageV = Math.max(100, project.electricalConfig?.voltageV ?? DEFAULT_MAINS_VOLTAGE_V);
  const findings: ProductionRigFinding[] = [];
  const push = (f: Omit<ProductionRigFinding, 'id'>) => findings.push({ ...f, id: `${f.code}-${findings.length + 1}` });
  const portOf = (itemId: string, port: string) => items.get(itemId)?.ports.find((p) => p.id === port);

  // ---------- DMX graph ----------
  const dmxOut = new Map<string, Edge[]>(); // `${item}|${port}` → edges
  const dmxFedBy = new Map<string, ProductionCable[]>();
  for (const c of cables.filter((x) => x.kind === 'dmx')) {
    const from = portOf(c.from.itemId, c.from.port);
    const to = portOf(c.to.itemId, c.to.port);
    if (!from || from.signal !== 'dmx' || from.direction !== 'out' || !to || to.signal !== 'dmx' || to.direction !== 'in') {
      push({
        code: 'dmx-port-invalid',
        domain: 'dmx',
        severity: 'error',
        message: `DMX cable "${c.id}" connects ${c.from.itemId}:${c.from.port} → ${c.to.itemId}:${c.to.port}; DMX must run from an output/THRU port into a DMX IN port.`,
        affectedIds: [c.from.itemId, c.to.itemId],
      });
      continue;
    }
    const key = `${c.from.itemId}|${c.from.port}`;
    dmxOut.set(key, [...(dmxOut.get(key) ?? []), { cable: c, to: c.to.itemId }]);
    dmxFedBy.set(c.to.itemId, [...(dmxFedBy.get(c.to.itemId) ?? []), c]);
  }
  for (const [key, edges] of dmxOut) {
    if (edges.length > 1) {
      const [itemId, port] = key.split('|');
      push({
        code: 'dmx-y-split',
        domain: 'dmx',
        severity: 'error',
        message: `${items.get(itemId)?.name ?? itemId} ${port} feeds ${edges.length} cables (Y-split). DMX must be daisy-chained; use an opto-splitter to branch.`,
        affectedIds: [itemId, ...edges.map((e) => e.to)],
      });
    }
  }
  for (const [itemId, feeds] of dmxFedBy) {
    if (feeds.length > 1) {
      push({
        code: 'dmx-port-invalid',
        domain: 'dmx',
        severity: 'error',
        message: `${items.get(itemId)?.name ?? itemId} DMX IN has ${feeds.length} incoming cables; one DMX IN takes one cable.`,
        affectedIds: [itemId],
      });
    }
  }
  // Global loop detection over item → item DMX edges.
  const dmxNext = new Map<string, string[]>();
  for (const [key, edges] of dmxOut) {
    const from = key.split('|')[0];
    dmxNext.set(from, [...(dmxNext.get(from) ?? []), ...edges.map((e) => e.to)]);
  }
  const loopIds = findCycles(dmxNext);
  if (loopIds.length) {
    push({ code: 'dmx-loop', domain: 'dmx', severity: 'error', message: `DMX cables form a loop through ${loopIds.join(' → ')}.`, affectedIds: loopIds });
  }

  // Segment traversal from console/node ports and splitter outputs.
  const segments: DmxSegmentReport[] = [];
  const chainUniverseById: Record<string, number> = {};
  const reached = new Set<string>();
  const queue: Array<{ sourceId: string; port: string; universe: number | null }> = [];
  for (const it of items.values()) {
    const d = it.device;
    if (!d || (d.kind !== 'lighting-console' && d.kind !== 'dmx-node')) continue;
    for (const p of it.ports.filter((x) => x.signal === 'dmx' && x.direction === 'out')) {
      if (!dmxOut.has(`${it.id}|${p.id}`)) continue;
      const u = d.portUniverses?.[p.id];
      if (u == null) {
        push({
          code: 'dmx-source-universe-unset',
          domain: 'dmx',
          severity: 'warning',
          message: `${it.name} ${p.id} is cabled but has no universe assigned.`,
          affectedIds: [it.id],
        });
      }
      queue.push({ sourceId: it.id, port: p.id, universe: u ?? null });
    }
  }
  const visitedSplitters = new Set<string>();
  while (queue.length) {
    const start = queue.shift()!;
    const seg: DmxSegmentReport = {
      id: `seg-${start.sourceId}-${start.port}`,
      sourceId: start.sourceId,
      sourcePort: start.port,
      universe: start.universe,
      receiverIds: [],
      unitLoads: 0,
      lengthM: 0,
      terminated: false,
    };
    const seen = new Set<string>();
    let frontier = dmxOut.get(`${start.sourceId}|${start.port}`) ?? [];
    while (frontier.length) {
      const next: Edge[] = [];
      for (const e of frontier) {
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        const rx = items.get(e.to)!;
        seg.receiverIds.push(rx.id);
        seg.unitLoads += 1;
        seg.lengthM += cableLengthM(e.cable, items);
        reached.add(rx.id);
        if (seg.universe != null) chainUniverseById[rx.id] = seg.universe;
        const terminated = Boolean(rx.fixture?.dmxTerminated ?? rx.device?.dmxTerminated);
        const onward = dmxOut.get(`${rx.id}|dmx-thru`) ?? [];
        if (onward.length === 0) {
          if (terminated) seg.terminated = true;
          else
            push({
              code: 'dmx-missing-terminator',
              domain: 'dmx',
              severity: 'warning',
              message: `DMX segment from ${items.get(start.sourceId)?.name ?? start.sourceId} ${start.port} ends at ${rx.name} without a ${DMX_TERMINATOR_OHM} Ω terminator.`,
              affectedIds: [rx.id],
            });
        } else if (terminated) {
          push({
            code: 'dmx-terminator-mid-chain',
            domain: 'dmx',
            severity: 'warning',
            message: `${rx.name} has a terminator but its DMX THRU continues the chain; move the terminator to the last device.`,
            affectedIds: [rx.id],
          });
        }
        next.push(...onward);
        if (rx.device?.kind === 'dmx-splitter' && !visitedSplitters.has(rx.id)) {
          visitedSplitters.add(rx.id);
          for (const p of rx.ports.filter((x) => x.id.startsWith('dmx-out-'))) {
            if (dmxOut.has(`${rx.id}|${p.id}`)) queue.push({ sourceId: rx.id, port: p.id, universe: seg.universe });
          }
        }
      }
      frontier = next;
    }
    seg.lengthM = round1(seg.lengthM);
    const label = `${items.get(start.sourceId)?.name ?? start.sourceId} ${start.port}`;
    if (seg.unitLoads > DMX_MAX_UNIT_LOADS_PER_SEGMENT) {
      push({
        code: 'dmx-segment-overload',
        domain: 'dmx',
        severity: 'error',
        message: `${label}: ${seg.unitLoads} receivers > ${DMX_MAX_UNIT_LOADS_PER_SEGMENT} unit loads per DMX segment. Add an opto-splitter or another port.`,
        affectedIds: [start.sourceId, ...seg.receiverIds],
      });
    } else if (seg.unitLoads > DMX_PRACTICAL_DEVICES_PER_SEGMENT) {
      push({
        code: 'dmx-segment-near-limit',
        domain: 'dmx',
        severity: 'warning',
        message: `${label}: ${seg.unitLoads} receivers > ${DMX_PRACTICAL_DEVICES_PER_SEGMENT} practical limit (controller and terminator also load the line).`,
        affectedIds: [start.sourceId],
      });
    }
    if (seg.lengthM > DMX_SEGMENT_MAX_LENGTH_M) {
      push({
        code: 'dmx-segment-too-long',
        domain: 'dmx',
        severity: 'error',
        message: `${label}: ${seg.lengthM} m of DMX cable > ${DMX_SEGMENT_MAX_LENGTH_M} m per segment. Split with an opto-splitter or move a node closer.`,
        affectedIds: [start.sourceId, ...seg.receiverIds],
      });
    }
    segments.push(seg);
  }

  // Patch checks (fixtures + dimmer packs).
  type PatchEntry = { id: string; name: string; universe: number; start: number; end: number };
  const patches: PatchEntry[] = [];
  const receivers: Array<{ id: string; name: string; universe?: number; address?: number; mode: DmxModeSpec | null }> = [
    ...project.fixtures.filter((f) => f.kind !== 'speaker').map((f) => ({ id: f.id, name: f.name, universe: f.dmxUniverse, address: f.dmxAddress, mode: fixtureDmxMode(f) })),
    ...(project.controlDevices ?? [])
      .filter((d) => d.kind === 'dimmer-pack')
      .map((d) => ({ id: d.id, name: d.name, universe: d.dmxUniverse, address: d.dmxAddress, mode: deviceDmxMode(d) })),
  ];
  const hasDmxSource = (project.controlDevices ?? []).some((d) => d.kind === 'lighting-console' || d.kind === 'dmx-node');
  for (const r of receivers) {
    const chainU = chainUniverseById[r.id];
    if (r.universe != null && chainU != null && r.universe !== chainU) {
      push({
        code: 'dmx-universe-mismatch',
        domain: 'dmx',
        severity: 'error',
        message: `${r.name} is patched to universe ${r.universe} but is cabled on universe ${chainU}.`,
        affectedIds: [r.id],
      });
    }
    if (hasDmxSource && r.universe != null && r.address != null && !reached.has(r.id)) {
      push({ code: 'dmx-unconnected', domain: 'dmx', severity: 'warning', message: `${r.name} is patched but has no DMX cable from a console/node.`, affectedIds: [r.id] });
    }
    if (r.universe == null || r.address == null || !r.mode) continue;
    const end = r.address + r.mode.channelCount - 1;
    if (r.address < 1 || end > DMX_SLOTS_PER_UNIVERSE || r.universe < 1) {
      push({
        code: 'dmx-universe-overflow',
        domain: 'dmx',
        severity: 'error',
        message: `${r.name} patch ${r.universe}.${r.address}–${end} (${r.mode.channelCount} ch) exceeds ${DMX_SLOTS_PER_UNIVERSE} slots.`,
        affectedIds: [r.id],
      });
      continue;
    }
    patches.push({ id: r.id, name: r.name, universe: r.universe, start: r.address, end });
  }
  const byU = new Map<number, PatchEntry[]>();
  for (const p of patches) byU.set(p.universe, [...(byU.get(p.universe) ?? []), p]);
  for (const [u, list] of byU) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const prev = list.slice(0, i).reduce((m, x) => (x.end > m.end ? x : m), list[0]);
      if (list[i].start <= prev.end) {
        push({
          code: 'dmx-address-overlap',
          domain: 'dmx',
          severity: 'error',
          message: `Universe ${u}: ${list[i].name} (${list[i].start}–${list[i].end}) overlaps ${prev.name} (${prev.start}–${prev.end}).`,
          affectedIds: [prev.id, list[i].id],
        });
      }
    }
  }

  // ---------- Power graph ----------
  const powerNext = new Map<string, Edge[]>(); // `${item}|${port}`
  const powerFed = new Map<string, ProductionCable[]>();
  for (const c of cables.filter((x) => x.kind === 'power')) {
    const from = portOf(c.from.itemId, c.from.port);
    const to = portOf(c.to.itemId, c.to.port);
    if (!from || from.signal !== 'power' || from.direction !== 'out' || !to || to.signal !== 'power' || to.direction !== 'in') {
      push({
        code: 'power-port-invalid',
        domain: 'power',
        severity: 'error',
        message: `Power cable "${c.id}" connects ${c.from.itemId}:${c.from.port} → ${c.to.itemId}:${c.to.port}; power must run from a distro circuit or a datasheet power OUT into a power IN.`,
        affectedIds: [c.from.itemId, c.to.itemId],
      });
      continue;
    }
    const key = `${c.from.itemId}|${c.from.port}`;
    if (c.from.port === 'power-out' && (powerNext.get(key)?.length ?? 0) >= 1) {
      push({ code: 'power-port-invalid', domain: 'power', severity: 'error', message: `${items.get(c.from.itemId)?.name ?? c.from.itemId} power OUT already has a cable.`, affectedIds: [c.from.itemId] });
      continue;
    }
    powerNext.set(key, [...(powerNext.get(key) ?? []), { cable: c, to: c.to.itemId }]);
    powerFed.set(c.to.itemId, [...(powerFed.get(c.to.itemId) ?? []), c]);
  }
  for (const [itemId, feeds] of powerFed) {
    if (feeds.length > 1) {
      push({ code: 'power-multiple-feeds', domain: 'power', severity: 'error', message: `${items.get(itemId)?.name ?? itemId} power IN has ${feeds.length} feeds.`, affectedIds: [itemId] });
    }
  }
  const pNext = new Map<string, string[]>();
  for (const [key, edges] of powerNext) {
    const from = key.split('|')[0];
    pNext.set(from, [...(pNext.get(from) ?? []), ...edges.map((e) => e.to)]);
  }
  const pLoop = findCycles(pNext);
  if (pLoop.length) {
    push({ code: 'power-loop', domain: 'power', severity: 'error', message: `Power cables form a loop through ${pLoop.join(' → ')}.`, affectedIds: pLoop });
  }

  const circuits: CircuitReport[] = [];
  const fed = new Set<string>();
  const factor = project.electricalConfig?.continuousFactor ?? DEFAULT_CIRCUIT_CONTINUOUS_FACTOR;
  const loopSet = new Set(pLoop);
  for (const it of items.values()) {
    if (it.device?.kind !== 'power-distro') continue;
    const spec = getControlPowerSpec(it.device);
    const phaseLoad: Record<string, number> = {};
    it.ports.forEach((port, idx) => {
      const circuitSpec = spec?.circuits?.[idx] ?? { breakerA: project.electricalConfig?.breakerAmps ?? 16, phase: 'L1' as const };
      const report: CircuitReport = { distroId: it.id, port: port.id, phase: circuitSpec.phase, breakerA: circuitSpec.breakerA, loadA: 0, chains: [] };
      for (const first of powerNext.get(`${it.id}|${port.id}`) ?? []) {
        // Walk the linear chain.
        const chain: Array<{ item: ProductionItem; inCable: ProductionCable }> = [];
        let edge: Edge | undefined = first;
        const guard = new Set<string>();
        while (edge && !guard.has(edge.to) && !loopSet.has(edge.to)) {
          guard.add(edge.to);
          const item: ProductionItem = items.get(edge.to)!;
          chain.push({ item, inCable: edge.cable });
          fed.add(item.id);
          edge = powerNext.get(`${item.id}|power-out`)?.[0];
        }
        const currents = chain.map((c) => itemCurrentA(c.item, voltageV));
        const chainLoad = round2(currents.reduce((s, c) => s + c.amps, 0));
        // Per-link current = downstream sum.
        let downstream = 0;
        for (let i = chain.length - 1; i >= 0; i--) {
          downstream += currents[i].amps;
          const upstream = i === 0 ? it : chain[i - 1].item;
          const rating = connectorRatingA(chain[i].inCable, upstream);
          if (rating && downstream > rating.amps + 1e-9) {
            push({
              code: 'power-connector-overload',
              domain: 'power',
              severity: 'error',
              message: `Cable "${chain[i].inCable.id}" carries ${round2(downstream)} A > ${rating.amps} A rating of ${rating.specId}.`,
              affectedIds: [upstream.id, chain[i].item.id],
            });
          }
        }
        if (chain.length > 1) {
          const limits = chain.map((c) => ({ c, l: linkLimit(c.item, voltageV) }));
          const known = limits.filter((x) => x.l);
          const strictest = known.sort((a, b) => a.l!.value! - b.l!.value!)[0];
          if (strictest && chain.length > strictest.l!.value!) {
            push({
              code: 'power-link-limit-exceeded',
              domain: 'power',
              severity: 'error',
              message: `${it.name} ${port.id}: ${chain.length} units in one power chain > datasheet limit ${strictest.l!.value} @ ${strictest.l!.voltageV} V (${strictest.c.item.name}).`,
              affectedIds: chain.map((c) => c.item.id),
            });
          }
          const unknown = limits.filter((x) => !x.l).map((x) => x.c.item);
          if (unknown.length) {
            push({
              code: 'power-link-limit-unverified',
              domain: 'power',
              severity: 'warning',
              message: `${it.name} ${port.id}: power link-through limit not verified for ${unknown.map((u) => u.name).join(', ')}.`,
              affectedIds: unknown.map((u) => u.id),
            });
          }
        }
        report.chains.push({ itemIds: chain.map((c) => c.item.id), loadA: chainLoad });
        report.loadA = round2(report.loadA + chainLoad);
      }
      if (report.loadA > report.breakerA + 1e-9) {
        push({
          code: 'power-circuit-overload',
          domain: 'power',
          severity: 'error',
          message: `${it.name} ${port.id}: ${report.loadA} A > ${report.breakerA} A MCB (${voltageV} V).`,
          affectedIds: [it.id, ...report.chains.flatMap((c) => c.itemIds)],
        });
      } else if (report.loadA > report.breakerA * factor + 1e-9) {
        push({
          code: 'power-circuit-near-limit',
          domain: 'power',
          severity: 'warning',
          message: `${it.name} ${port.id}: ${report.loadA} A > ${Math.round(factor * 100)}% of ${report.breakerA} A MCB (continuous-load policy, estimated).`,
          affectedIds: [it.id],
        });
      }
      phaseLoad[report.phase] = round2((phaseLoad[report.phase] ?? 0) + report.loadA);
      circuits.push(report);
    });
    const supply = spec?.supplyCurrentA?.value;
    if (supply != null) {
      for (const [phase, load] of Object.entries(phaseLoad)) {
        if (load > supply + 1e-9) {
          push({ code: 'power-phase-overload', domain: 'power', severity: 'error', message: `${it.name} phase ${phase}: ${load} A > ${supply} A supply.`, affectedIds: [it.id] });
        }
      }
    }
  }
  if ((project.controlDevices ?? []).some((d) => d.kind === 'power-distro')) {
    for (const it of items.values()) {
      if (it.type === 'projector' || it.device?.kind === 'power-distro' || fed.has(it.id)) continue;
      push({ code: 'power-unfed', domain: 'power', severity: 'info', message: `${it.name} has no power cable from a distro.`, affectedIds: [it.id] });
    }
  }

  return {
    voltageV,
    segments,
    circuits,
    findings,
    chainUniverseById,
    valid: !findings.some((f) => f.severity === 'error'),
    limitations: [
      'Each DMX receiver counts as 1 unit load (estimated).',
      `DMX segment length limit ${DMX_SEGMENT_MAX_LENGTH_M} m is vendor practice, not ANSI E1.11 text.`,
      'Power current uses datasheet current when present, else W / V at power factor 1.',
      `Circuit near-limit uses a ${Math.round(factor * 100)}% continuous factor (estimated project policy).`,
    ],
  };
}

function findCycles(next: Map<string, string[]>): string[] {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  let cycle: string[] = [];
  const visit = (n: string): boolean => {
    state.set(n, 1);
    stack.push(n);
    for (const m of next.get(n) ?? []) {
      if (state.get(m) === 1) {
        cycle = [...stack.slice(stack.indexOf(m)), m];
        return true;
      }
      if (!state.has(m) && visit(m)) return true;
    }
    stack.pop();
    state.set(n, 2);
    return false;
  };
  for (const n of next.keys()) if (!state.has(n) && visit(n)) return cycle;
  return [];
}

// ---------- Auto-patch ----------

export interface DmxPatchAssignment {
  fixtureId: string;
  universe: number;
  address: number;
  channelCount: number;
}

export interface AutoPatchResult {
  assignments: DmxPatchAssignment[];
  warnings: string[];
}

/**
 * Sequential DMX patch without overlap. Manual patches (`dmxPatchManual`) are kept and
 * reserved. Fixtures on a DMX chain take that chain's universe (overflow → warning, not
 * moved); unchained fixtures roll into the next universe when one is full.
 */
export function autoPatchDmx(
  fixtures: StageFixture[],
  opts: {
    startUniverse?: number;
    fixtureIds?: string[];
    project?: Pick<VeldLuxProject, 'fixtures' | 'controlDevices' | 'projectors' | 'cables' | 'electricalConfig'>;
  } = {},
): AutoPatchResult {
  const startU = Math.max(1, Math.floor(opts.startUniverse ?? 1));
  const wanted = opts.fixtureIds ? new Set(opts.fixtureIds) : null;
  const rig = opts.project ? auditProductionRig(opts.project) : null;
  const chainU = rig?.chainUniverseById ?? {};
  const used = new Map<number, Array<[number, number]>>();
  const reserve = (u: number, a: number, b: number) => used.set(u, [...(used.get(u) ?? []), [a, b]]);
  const fits = (u: number, a: number, n: number) => a + n - 1 <= DMX_SLOTS_PER_UNIVERSE && !(used.get(u) ?? []).some(([s, e]) => a <= e && a + n - 1 >= s);
  const firstFree = (u: number, n: number): number | null => {
    for (let a = 1; a + n - 1 <= DMX_SLOTS_PER_UNIVERSE; a++) {
      if (fits(u, a, n)) return a;
    }
    return null;
  };
  const isTarget = (f: StageFixture) => f.kind !== 'speaker' && (!wanted || wanted.has(f.id));
  for (const f of fixtures) {
    const mode = fixtureDmxMode(f);
    const keep = f.dmxPatchManual || !isTarget(f);
    if (keep && f.dmxUniverse != null && f.dmxAddress != null && mode) reserve(f.dmxUniverse, f.dmxAddress, f.dmxAddress + mode.channelCount - 1);
  }
  const order = new Map<string, number>();
  rig?.segments.forEach((s, si) => s.receiverIds.forEach((id, i) => order.set(id, si * 10000 + i)));
  const targets = fixtures
    .filter((f) => isTarget(f) && !f.dmxPatchManual)
    .map((f, i) => ({ f, key: order.has(f.id) ? order.get(f.id)! : 1e9 + i }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.f);
  const assignments: DmxPatchAssignment[] = [];
  const warnings: string[] = [];
  let cursorU = startU;
  for (const f of targets) {
    const mode = fixtureDmxMode(f);
    if (!mode) {
      warnings.push(`${f.name}: no datasheet DMX mode — cannot auto-patch.`);
      continue;
    }
    const n = mode.channelCount;
    const cu = chainU[f.id];
    if (cu != null) {
      const a = firstFree(cu, n);
      if (a == null) {
        warnings.push(`${f.name}: universe ${cu} is full (${n} ch needed); add a port or splitter universe.`);
        continue;
      }
      reserve(cu, a, a + n - 1);
      assignments.push({ fixtureId: f.id, universe: cu, address: a, channelCount: n });
      continue;
    }
    let a = firstFree(cursorU, n);
    while (a == null && cursorU < startU + 1000) {
      cursorU += 1;
      a = firstFree(cursorU, n);
    }
    if (a == null) {
      warnings.push(`${f.name}: no free universe found.`);
      continue;
    }
    reserve(cursorU, a, a + n - 1);
    assignments.push({ fixtureId: f.id, universe: cursorU, address: a, channelCount: n });
  }
  return { assignments, warnings };
}

// ---------- Auto-chain ----------

function nearestOrder(start: Vec3, ids: string[], items: Map<string, ProductionItem>): string[] {
  const left = ids.filter((id) => items.has(id));
  const out: string[] = [];
  let cur = start;
  while (left.length) {
    let best = 0;
    let bestD = Infinity;
    left.forEach((id, i) => {
      const p = items.get(id)!.position;
      const d = Math.hypot(p.x - cur.x, p.y - cur.y, p.z - cur.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const [id] = left.splice(best, 1);
    out.push(id);
    cur = items.get(id)!.position;
  }
  return out;
}

function uniqueId(prefix: string, taken: Set<string>): string {
  let i = 1;
  while (taken.has(`${prefix}-${i}`)) i++;
  const id = `${prefix}-${i}`;
  taken.add(id);
  return id;
}

export interface AutoChainDmxResult {
  order: string[];
  cables: ProductionCable[];
  terminatedId: string | null;
  warnings: string[];
}

/** Nearest-neighbour DMX daisy chain from a source port; the last receiver gets the terminator. */
export function autoChainDmx(
  project: Pick<VeldLuxProject, 'fixtures' | 'controlDevices' | 'projectors' | 'cables'>,
  opts: { sourceId: string; port: string; fixtureIds: string[] },
): AutoChainDmxResult {
  const items = listProductionItems(project);
  const src = items.get(opts.sourceId);
  const warnings: string[] = [];
  if (!src || !src.ports.some((p) => p.id === opts.port && p.signal === 'dmx' && p.direction === 'out')) {
    return { order: [], cables: [], terminatedId: null, warnings: [`${opts.sourceId}:${opts.port} is not a DMX output.`] };
  }
  const candidates = opts.fixtureIds.filter((id) => items.get(id)?.ports.some((p) => p.id === 'dmx-in'));
  const order = nearestOrder(src.position, candidates, items);
  const taken = new Set((project.cables ?? []).map((c) => c.id));
  const cables: ProductionCable[] = [];
  let prev: { id: string; port: string } = { id: opts.sourceId, port: opts.port };
  let length = 0;
  for (const id of order) {
    const cable: ProductionCable = {
      id: uniqueId(`dmx-${opts.sourceId}-${opts.port}`, taken),
      kind: 'dmx',
      from: { itemId: prev.id, port: prev.port },
      to: { itemId: id, port: 'dmx-in' },
      lengthM: estimateCableRunM(items.get(prev.id)!.position, items.get(id)!.position),
    };
    length += cable.lengthM!;
    cables.push(cable);
    prev = { id, port: 'dmx-thru' };
  }
  if (order.length > DMX_MAX_UNIT_LOADS_PER_SEGMENT) warnings.push(`${order.length} receivers > ${DMX_MAX_UNIT_LOADS_PER_SEGMENT} unit loads; split with an opto-splitter.`);
  else if (order.length > DMX_PRACTICAL_DEVICES_PER_SEGMENT) warnings.push(`${order.length} receivers > ${DMX_PRACTICAL_DEVICES_PER_SEGMENT} practical limit.`);
  if (length > DMX_SEGMENT_MAX_LENGTH_M) warnings.push(`Chain length ${round1(length)} m > ${DMX_SEGMENT_MAX_LENGTH_M} m.`);
  return { order, cables, terminatedId: order.at(-1) ?? null, warnings };
}

export interface AutoChainPowerResult {
  chains: Array<{ circuitPort: string; itemIds: string[]; loadA: number }>;
  cables: ProductionCable[];
  unassigned: string[];
  warnings: string[];
}

/**
 * Nearest-neighbour power chains from a distro. A chain grows while the datasheet
 * link limit, the previous unit's power OUT, and the circuit continuous rating allow;
 * otherwise the next circuit starts a new chain. Units without verified link data
 * get their own circuit feed (conservative).
 */
export function autoChainPower(
  project: Pick<VeldLuxProject, 'fixtures' | 'controlDevices' | 'projectors' | 'cables' | 'electricalConfig'>,
  opts: { distroId: string; itemIds: string[] },
): AutoChainPowerResult {
  const items = listProductionItems(project);
  const distro = items.get(opts.distroId);
  if (!distro?.device || distro.device.kind !== 'power-distro') {
    return { chains: [], cables: [], unassigned: opts.itemIds, warnings: [`${opts.distroId} is not a power distro.`] };
  }
  const voltageV = Math.max(100, project.electricalConfig?.voltageV ?? DEFAULT_MAINS_VOLTAGE_V);
  const factor = project.electricalConfig?.continuousFactor ?? DEFAULT_CIRCUIT_CONTINUOUS_FACTOR;
  const spec = getControlPowerSpec(distro.device);
  const circuitPorts = distro.ports.map((p) => p.id);
  const breaker = (i: number) => spec?.circuits?.[i]?.breakerA ?? project.electricalConfig?.breakerAmps ?? 16;
  const order = nearestOrder(
    distro.position,
    opts.itemIds.filter((id) => items.get(id)?.ports.some((p) => p.id === 'power-in')),
    items,
  );
  const taken = new Set((project.cables ?? []).map((c) => c.id));
  const chains: AutoChainPowerResult['chains'] = [];
  const cables: ProductionCable[] = [];
  const unassigned: string[] = [];
  const warnings: string[] = [];
  let cur: { ids: string[]; load: number; limit: number; circuit: number } | null = null;
  let nextCircuit = 0;
  const close = () => {
    if (cur) chains.push({ circuitPort: circuitPorts[cur.circuit], itemIds: cur.ids, loadA: round2(cur.load) });
    cur = null;
  };
  for (const id of order) {
    const item: ProductionItem = items.get(id)!;
    const amps = itemCurrentA(item, voltageV).amps;
    const lim = linkLimit(item, voltageV)?.value ?? 1;
    const c = cur as { ids: string[]; load: number; limit: number; circuit: number } | null;
    const lastItem = c ? items.get(c.ids[c.ids.length - 1])! : null;
    const canExtend =
      c &&
      lastItem!.ports.some((p) => p.id === 'power-out') &&
      c.ids.length + 1 <= Math.min(c.limit, lim) &&
      c.load + amps <= breaker(c.circuit) * factor + 1e-9;
    if (c && canExtend) {
      cables.push({ id: uniqueId(`pwr-${opts.distroId}`, taken), kind: 'power', from: { itemId: lastItem!.id, port: 'power-out' }, to: { itemId: id, port: 'power-in' }, lengthM: estimateCableRunM(lastItem!.position, item.position) });
      c.ids.push(id);
      c.load += amps;
      c.limit = Math.min(c.limit, lim);
      continue;
    }
    close();
    if (nextCircuit >= circuitPorts.length) {
      unassigned.push(id);
      continue;
    }
    cur = { ids: [id], load: amps, limit: lim, circuit: nextCircuit };
    cables.push({ id: uniqueId(`pwr-${opts.distroId}`, taken), kind: 'power', from: { itemId: opts.distroId, port: circuitPorts[nextCircuit] }, to: { itemId: id, port: 'power-in' }, lengthM: estimateCableRunM(distro.position, item.position) });
    nextCircuit += 1;
  }
  close();
  if (unassigned.length) warnings.push(`${unassigned.length} item(s) left without a circuit; add a distro.`);
  return { chains, cables, unassigned, warnings };
}
