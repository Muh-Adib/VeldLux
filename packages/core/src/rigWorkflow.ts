/**
 * Worksheet/Inspector helpers for the ADR-0006 production rig.
 *
 * Pure functions only (no UI logic in apps/web): which ports can be cabled,
 * how to build a valid cable, what an auto-chain would use, catalog → fixture
 * defaults, and a plain-language explanation for every rig finding code.
 */
import { AUDIO_CATALOG } from './catalogs/audio';
import { CABLE_CATALOG } from './catalogs/infrastructure';
import { CONTROL_POWER_CATALOG } from './catalogs/controlPower';
import { ATMOSPHERE_CATALOG, LIGHTING_CATALOG } from './equipmentP0';
import { estimateCableRunM } from './cableReach';
import {
  autoPatchDmx,
  listDevicePorts,
  listProductionItems,
  type DevicePort,
  type ProductionItem,
  type ProductionRigFinding,
  type ProductionRigFindingCode,
  type ProductionRigReport,
} from './productionRig';
import type {
  CableSpec,
  ControlPowerDevice,
  ControlPowerKind,
  FixtureKind,
  ProductionCable,
  ProductionCableKind,
  StageFixture,
  VeldLuxProject,
} from './types';

type RigProject = Pick<VeldLuxProject, 'fixtures' | 'controlDevices' | 'projectors' | 'cables'>;

// ---------- Cables of one item ----------

export interface ItemCables {
  incoming: ProductionCable[];
  outgoing: ProductionCable[];
}

export function cablesForItem(project: Pick<VeldLuxProject, 'cables'>, itemId: string): ItemCables {
  const cables = project.cables ?? [];
  return {
    incoming: cables.filter((c) => c.to.itemId === itemId),
    outgoing: cables.filter((c) => c.from.itemId === itemId),
  };
}

function portBusy(cables: ProductionCable[], itemId: string, port: DevicePort): boolean {
  return port.direction === 'in'
    ? cables.some((c) => c.to.itemId === itemId && c.to.port === port.id)
    : cables.some((c) => c.from.itemId === itemId && c.from.port === port.id);
}

export interface CableTargetPort {
  itemId: string;
  itemName: string;
  port: string;
}

export interface CablePortOption {
  port: string;
  signal: DevicePort['signal'];
  direction: DevicePort['direction'];
  /** Free, compatible ports on other items (same signal, opposite direction). */
  targets: CableTargetPort[];
}

/**
 * Free ports of `itemId` and, for each, the free compatible ports elsewhere.
 * A port already carrying a cable is not offered (no Y-split, no double feed).
 */
export function listCablePortOptions(project: RigProject, itemId: string): CablePortOption[] {
  const items = listProductionItems(project);
  const self = items.get(itemId);
  if (!self) return [];
  const cables = project.cables ?? [];
  const out: CablePortOption[] = [];
  for (const port of self.ports) {
    if (portBusy(cables, itemId, port)) continue;
    const targets: CableTargetPort[] = [];
    for (const other of items.values()) {
      if (other.id === itemId) continue;
      for (const p of other.ports) {
        if (p.signal !== port.signal || p.direction === port.direction) continue;
        if (portBusy(cables, other.id, p)) continue;
        targets.push({ itemId: other.id, itemName: other.name, port: p.id });
      }
    }
    out.push({ port: port.id, signal: port.signal, direction: port.direction, targets });
  }
  return out;
}

export type BuildCableResult = { ok: true; cable: ProductionCable } | { ok: false; error: string };

/** Builds one cable between two ports, oriented out → in, or explains why it is not valid. */
export function buildCable(
  project: RigProject,
  a: { itemId: string; port: string },
  b: { itemId: string; port: string },
  opts: { lengthM?: number; specId?: string; id?: string } = {},
): BuildCableResult {
  const items = listProductionItems(project);
  const ia = items.get(a.itemId);
  const ib = items.get(b.itemId);
  if (!ia || !ib) return { ok: false, error: 'Perangkat tidak ditemukan.' };
  if (ia.id === ib.id) return { ok: false, error: 'Kabel tidak bisa menyambung perangkat ke dirinya sendiri.' };
  const pa = ia.ports.find((p) => p.id === a.port);
  const pb = ib.ports.find((p) => p.id === b.port);
  if (!pa || !pb) return { ok: false, error: 'Port tidak ada pada perangkat ini.' };
  if (pa.signal !== pb.signal) return { ok: false, error: `Port ${pa.id} (${pa.signal}) tidak cocok dengan ${pb.id} (${pb.signal}).` };
  if (pa.direction === pb.direction) {
    return { ok: false, error: `Dua port ${pa.direction === 'in' ? 'masukan' : 'keluaran'} tidak bisa disambung; sambungkan OUT ke IN.` };
  }
  const cables = project.cables ?? [];
  if (portBusy(cables, ia.id, pa) || portBusy(cables, ib.id, pb)) {
    return { ok: false, error: 'Salah satu port sudah terpakai kabel lain.' };
  }
  const [from, to] = pa.direction === 'out' ? [a, b] : [b, a];
  const fromItem = items.get(from.itemId)!;
  const toItem = items.get(to.itemId)!;
  const kind: ProductionCableKind = pa.signal;
  const taken = new Set(cables.map((c) => c.id));
  let id = opts.id ?? `${kind}-${from.itemId}-${from.port}`;
  for (let i = 2; taken.has(id); i++) id = `${kind}-${from.itemId}-${from.port}-${i}`;
  const lengthM =
    typeof opts.lengthM === 'number' && Number.isFinite(opts.lengthM) && opts.lengthM > 0
      ? opts.lengthM
      : estimateCableRunM(fromItem.position, toItem.position);
  return {
    ok: true,
    cable: { id, kind, from: { ...from }, to: { ...to }, lengthM, ...(opts.specId ? { specId: opts.specId } : {}) },
  };
}

/** Catalog cable/connector entries usable for a cable kind (DMX has none in the catalog yet). */
export function cableSpecOptions(kind: ProductionCableKind): CableSpec[] {
  const signal = kind === 'power' ? 'power' : 'dmx';
  return Object.values(CABLE_CATALOG).filter((c) => (c.signal as string) === signal);
}

// ---------- Auto-chain plan ----------

const DMX_SOURCE_KINDS: ReadonlySet<ControlPowerKind> = new Set(['lighting-console', 'dmx-node', 'dmx-splitter']);

export type AutoChainPlan =
  | { ok: true; sourceId: string; port: string; fixtureIds: string[] }
  | { ok: false; error: string };

function receiversWithoutDmx(items: Map<string, ProductionItem>, cables: ProductionCable[], filter?: (i: ProductionItem) => boolean): string[] {
  const fed = new Set(cables.filter((c) => c.kind === 'dmx').map((c) => c.to.itemId));
  const ids: string[] = [];
  for (const it of items.values()) {
    if (it.device && DMX_SOURCE_KINDS.has(it.device.kind) && it.device.kind !== 'dmx-splitter') continue;
    if (!it.ports.some((p) => p.id === 'dmx-in')) continue;
    if (fed.has(it.id)) continue;
    if (filter && !filter(it)) continue;
    ids.push(it.id);
  }
  return ids;
}

/**
 * What "Auto-chain DMX" does for the selected item:
 * - DMX source (console/node/splitter): first free DMX out → every receiver without DMX.
 * - Receiver (fixture/dimmer pack): first free DMX out of any source → unfed receivers
 *   in the same group (or all unfed receivers when the item has no group).
 */
export function planAutoChainDmx(project: RigProject, itemId: string, portHint?: string): AutoChainPlan {
  const items = listProductionItems(project);
  const cables = project.cables ?? [];
  const self = items.get(itemId);
  if (!self) return { ok: false, error: 'Perangkat tidak ditemukan.' };
  const freeOut = (it: ProductionItem) =>
    it.ports.filter((p) => p.signal === 'dmx' && p.direction === 'out' && p.id.startsWith('dmx-out') && !portBusy(cables, it.id, p));
  if (self.device && DMX_SOURCE_KINDS.has(self.device.kind)) {
    const ports = freeOut(self);
    const port = portHint && ports.some((p) => p.id === portHint) ? portHint : ports[0]?.id;
    if (!port) return { ok: false, error: 'Semua port DMX OUT perangkat ini sudah terpakai.' };
    const fixtureIds = receiversWithoutDmx(items, cables, (it) => it.id !== itemId);
    if (!fixtureIds.length) return { ok: false, error: 'Tidak ada lampu/penerima DMX yang belum tersambung.' };
    return { ok: true, sourceId: self.id, port, fixtureIds };
  }
  if (!self.ports.some((p) => p.id === 'dmx-in')) return { ok: false, error: 'Perangkat ini tidak punya masukan DMX.' };
  const source = [...items.values()].find((it) => it.device && DMX_SOURCE_KINDS.has(it.device.kind) && freeOut(it).length > 0);
  if (!source) return { ok: false, error: 'Tambahkan konsol, DMX node, atau splitter dengan port DMX OUT kosong dulu.' };
  const groupId = self.fixture?.groupId || self.device?.groupId || '';
  const sameGroup = (it: ProductionItem) => (it.fixture?.groupId || it.device?.groupId || '') === groupId;
  const fixtureIds = receiversWithoutDmx(items, cables, groupId ? sameGroup : undefined);
  if (!fixtureIds.length) return { ok: false, error: 'Lampu ini dan grupnya sudah tersambung DMX.' };
  return { ok: true, sourceId: source.id, port: freeOut(source)[0]!.id, fixtureIds };
}

// ---------- Catalog → new items ----------

export interface CatalogFixtureOption {
  specId: string | null;
  kind: FixtureKind;
  label: string;
  detail: string;
  /** True for in-repo class estimates without a manufacturer datasheet. */
  estimated: boolean;
}

const isEstimatedUrl = (url: string | undefined) => !url || url.startsWith('in-repo://');

/** Lighting, atmosphere and audio models the worksheet can add, straight from the catalogs. */
export function listCatalogFixtureOptions(category: 'lighting' | 'atmosphere' | 'audio'): CatalogFixtureOption[] {
  if (category === 'lighting') {
    return Object.values(LIGHTING_CATALOG)
      .filter((s) => s.id !== 'unknown-lumens-fixture')
      .map((s) => ({
        specId: s.id,
        kind: s.category,
        label: `${s.brand} ${s.model}`,
        detail: [
          s.category,
          s.dmxModes?.[0] ? `DMX ${s.dmxModes.map((m) => m.channelCount).join('/')} ch` : 'DMX ?',
          s.powerWattsMax.value != null ? `${s.powerWattsMax.value} W` : 'daya ?',
        ].join(' · '),
        estimated: isEstimatedUrl(s.datasheetUrl),
      }));
  }
  if (category === 'atmosphere') {
    const fromCatalog = Object.values(ATMOSPHERE_CATALOG).map<CatalogFixtureOption>((s) => ({
      specId: s.id,
      kind: 'hazer',
      label: `${s.brand} ${s.model}`,
      detail: ['hazer', s.powerWattsMax.value != null ? `${s.powerWattsMax.value} W` : 'daya ?'].join(' · '),
      estimated: isEstimatedUrl(s.datasheetUrl),
    }));
    return [
      ...fromCatalog,
      { specId: null, kind: 'fog', label: 'Fog machine (generik)', detail: 'fog · belum ada model di katalog', estimated: true },
    ];
  }
  return Object.values(AUDIO_CATALOG)
    .filter((a) => a.subkind === 'speaker' || a.subkind === 'subwoofer')
    .map((a) => ({
      specId: a.id,
      kind: 'speaker' as const,
      label: `${a.brand} ${a.model}`,
      detail: [
        a.subkind,
        a.maxSplContinuousDb?.value != null ? `${a.maxSplContinuousDb.value} dB` : null,
        a.mainsDrawW?.max != null ? `${a.mainsDrawW.max} W` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      estimated: a.provenance === 'estimated',
    }));
}

/** Fixture fields taken from the chosen catalog model (first DMX mode = default mode). */
export function fixtureFieldsFromCatalog(specId: string | null, kind: FixtureKind): Partial<StageFixture> & { kind: FixtureKind } {
  if (!specId) return { kind };
  const light = LIGHTING_CATALOG[specId];
  if (light) {
    return {
      kind: light.category,
      specId,
      name: light.model.split(' (')[0],
      dmxModeName: light.dmxModes?.[0]?.name,
      beamAngleDeg: light.beamAngleDeg.value ?? undefined,
      fieldAngleDeg: light.fieldAngleDeg.value ?? undefined,
      powerWatts: light.powerWattsMax.value ?? undefined,
      lumens: light.lumens.value,
      ipRequired: light.ipRequired,
    } as Partial<StageFixture> & { kind: FixtureKind };
  }
  const atmo = ATMOSPHERE_CATALOG[specId];
  if (atmo) {
    return { kind, specId, name: atmo.model.split(' (')[0], powerWatts: atmo.powerWattsMax.value ?? undefined } as Partial<StageFixture> & {
      kind: FixtureKind;
    };
  }
  const audio = AUDIO_CATALOG[specId];
  if (audio) {
    return {
      kind: 'speaker',
      specId,
      name: audio.model.split(' (')[0],
      coverageAngleDeg: audio.coverageHDeg?.value ?? undefined,
      splDbAt1m:
        audio.maxSplContinuousDb?.value ?? (audio.maxSplPeakDb?.value != null ? audio.maxSplPeakDb.value - 6 : undefined),
      powerWatts: audio.mainsDrawW?.max ?? audio.powerW?.value ?? undefined,
    } as Partial<StageFixture> & { kind: FixtureKind };
  }
  return { kind, specId };
}

/** Sequential, non-overlapping patch for one new fixture (existing patches are kept). */
export function withAutoPatch(project: RigProject & Pick<VeldLuxProject, 'electricalConfig'>, fixture: StageFixture): StageFixture {
  if (fixture.kind === 'speaker') return fixture;
  const all = [...project.fixtures.filter((f) => f.id !== fixture.id), fixture];
  const res = autoPatchDmx(all, { fixtureIds: [fixture.id], project: { ...project, fixtures: all } });
  const a = res.assignments.find((x) => x.fixtureId === fixture.id);
  return a ? { ...fixture, dmxUniverse: a.universe, dmxAddress: a.address } : fixture;
}

/** Default universe per DMX output port: `dmx-out-N` → universe N. */
export function defaultPortUniverses(device: Pick<ControlPowerDevice, 'kind' | 'specId'>): Record<string, number> | undefined {
  if (!DMX_SOURCE_KINDS.has(device.kind)) return undefined;
  const ports = listDevicePorts({ id: 'x', name: 'x', position: { x: 0, y: 0, z: 0 }, ...device });
  const map: Record<string, number> = {};
  ports.filter((p) => p.id.startsWith('dmx-out-')).forEach((p, i) => (map[p.id] = i + 1));
  return Object.keys(map).length ? map : undefined;
}

export function controlPowerSpecLabel(specId: string | undefined): string | null {
  const s = specId ? CONTROL_POWER_CATALOG[specId] : undefined;
  return s ? `${s.brand} ${s.model}` : null;
}

// ---------- Findings in plain language ----------

export interface RigFindingAdvice {
  /** What is wrong. */
  title: string;
  /** Why it matters on a real rig. */
  why: string;
  /** How to fix it in the worksheet. */
  fix: string;
}

const ADVICE: Record<ProductionRigFindingCode, RigFindingAdvice> = {
  'dmx-universe-overflow': {
    title: 'Alamat DMX melewati kanal 512',
    why: 'Satu universe hanya punya 512 kanal; kanal sisanya tidak pernah diterima lampu.',
    fix: 'Tekan Auto-patch, atau pindahkan lampu ke universe lain / port konsol lain.',
  },
  'dmx-address-overlap': {
    title: 'Alamat DMX bertabrakan',
    why: 'Dua lampu membaca kanal yang sama, jadi keduanya bergerak bersamaan dan tidak bisa dikendalikan terpisah.',
    fix: 'Tekan Auto-patch, atau ubah alamat awal agar rentang kanal tidak tumpang tindih.',
  },
  'dmx-segment-overload': {
    title: 'Terlalu banyak perangkat di satu jalur DMX',
    why: 'Satu jalur RS-485 hanya kuat 32 unit load; lebih dari itu sinyal melemah dan lampu berkedip.',
    fix: 'Pecah jalur dengan DMX splitter, atau pindahkan sebagian lampu ke port DMX OUT lain.',
  },
  'dmx-segment-near-limit': {
    title: 'Jalur DMX mendekati batas',
    why: 'Di lapangan, lebih dari 30 perangkat per jalur sudah berisiko (konsol dan terminator ikut dihitung).',
    fix: 'Sisakan ruang: pindahkan beberapa lampu ke port lain atau pasang splitter.',
  },
  'dmx-missing-terminator': {
    title: 'Ujung jalur DMX tanpa terminator',
    why: 'Tanpa terminator 120 Ω sinyal memantul di ujung kabel dan bisa membuat lampu berkedip.',
    fix: 'Centang "Terminator" pada lampu terakhir di jalur, atau jalankan Auto-chain DMX.',
  },
  'dmx-terminator-mid-chain': {
    title: 'Terminator di tengah jalur',
    why: 'Terminator memotong sinyal untuk lampu sesudahnya.',
    fix: 'Lepas terminator dari lampu ini; pasang hanya di lampu terakhir.',
  },
  'dmx-segment-too-long': {
    title: 'Kabel DMX terlalu panjang',
    why: 'Lebih dari ±300 m per jalur, sinyal DMX mulai rusak.',
    fix: 'Perpendek rute, atau pasang splitter/node agar jalur dipecah.',
  },
  'dmx-y-split': {
    title: 'Satu port DMX dipakai beberapa kabel (Y-split)',
    why: 'DMX harus berantai satu jalur; percabangan pasif membuat pantulan sinyal.',
    fix: 'Putus kabel tambahan dan gunakan DMX splitter untuk percabangan.',
  },
  'dmx-universe-mismatch': {
    title: 'Universe patch berbeda dari jalur kabel',
    why: 'Lampu dipatch ke universe lain dari universe port yang menyuplainya, jadi tidak akan merespons.',
    fix: 'Tekan Auto-patch (mengikuti universe jalur), atau ubah universe port pada konsol.',
  },
  'dmx-source-universe-unset': {
    title: 'Port sumber DMX belum punya universe',
    why: 'Tanpa universe pada port konsol/node, patch lampu tidak bisa dicek.',
    fix: 'Pilih konsol/node lalu isi universe untuk port tersebut.',
  },
  'dmx-port-invalid': {
    title: 'Kabel DMX ke port yang salah',
    why: 'Kabel DMX harus dari DMX OUT/THRU ke DMX IN.',
    fix: 'Putus kabel ini lalu sambung ulang lewat "Hubungkan ke…" (hanya port valid yang ditawarkan).',
  },
  'dmx-loop': {
    title: 'Jalur DMX membentuk putaran',
    why: 'Sinyal kembali ke sumbernya sendiri; jalur tidak punya ujung yang jelas.',
    fix: 'Putus salah satu kabel di putaran itu.',
  },
  'dmx-unconnected': {
    title: 'Lampu belum tersambung DMX',
    why: 'Tanpa kabel DMX dari konsol, lampu tidak bisa dikendalikan.',
    fix: 'Gunakan "Hubungkan ke…" atau Auto-chain DMX dari konsol/node.',
  },
  'power-port-invalid': {
    title: 'Kabel listrik ke port yang salah',
    why: 'Kabel daya harus dari sirkuit distro atau POWER OUT ke POWER IN.',
    fix: 'Putus kabel ini lalu sambung ulang lewat "Hubungkan ke…".',
  },
  'power-multiple-feeds': {
    title: 'Perangkat menerima lebih dari satu suplai',
    why: 'Dua sumber listrik ke satu perangkat berbahaya dan tidak mungkin secara fisik.',
    fix: 'Putus salah satu kabel daya masuk.',
  },
  'power-loop': {
    title: 'Rantai listrik membentuk putaran',
    why: 'Rantai daya harus berujung; putaran tidak punya sumber yang jelas.',
    fix: 'Putus salah satu kabel di putaran itu.',
  },
  'power-circuit-overload': {
    title: 'Sirkuit melebihi rating MCB',
    why: 'Arus total di atas rating MCB akan membuat MCB trip saat show.',
    fix: 'Pindahkan sebagian beban ke sirkuit lain, atau pakai distro dengan MCB lebih besar.',
  },
  'power-circuit-near-limit': {
    title: 'Sirkuit di atas batas beban kontinu',
    why: 'Beban terus-menerus di atas ±80% rating MCB membuat kabel dan MCB panas.',
    fix: 'Kurangi beban di sirkuit ini atau pindahkan ke sirkuit lain.',
  },
  'power-phase-overload': {
    title: 'Fasa listrik kelebihan beban',
    why: 'Total arus satu fasa melebihi suplai distro.',
    fix: 'Seimbangkan beban ke fasa lain (L1/L2/L3).',
  },
  'power-connector-overload': {
    title: 'Konektor link-through kelebihan arus',
    why: 'Arus yang lewat konektor di atas ratingnya; konektor bisa meleleh.',
    fix: 'Perpendek rantai: sambungkan sebagian unit langsung ke sirkuit distro.',
  },
  'power-link-limit-exceeded': {
    title: 'Rantai daya melebihi batas datasheet',
    why: 'Pabrikan membatasi jumlah unit per rantai power-link.',
    fix: 'Pecah rantai dan suplai sisa unit dari sirkuit lain.',
  },
  'power-link-limit-unverified': {
    title: 'Batas rantai daya belum terverifikasi',
    why: 'Datasheet belum memastikan berapa unit boleh dirantai.',
    fix: 'Cek manual pabrikan, atau suplai unit ini langsung dari distro.',
  },
  'power-unfed': {
    title: 'Perangkat belum mendapat listrik',
    why: 'Tanpa kabel daya, perangkat tidak menyala dan bebannya tidak terhitung.',
    fix: 'Hubungkan POWER IN ke sirkuit distro atau POWER OUT perangkat lain.',
  },
};

export function describeRigFinding(code: ProductionRigFindingCode): RigFindingAdvice {
  return ADVICE[code];
}

/** Findings of the rig audit that concern one item. */
export function findingsForItem(report: Pick<ProductionRigReport, 'findings'>, itemId: string): ProductionRigFinding[] {
  return report.findings.filter((f) => f.affectedIds.includes(itemId));
}
