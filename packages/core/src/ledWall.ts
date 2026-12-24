import { estimateCableRunM, formatLabel, planVideoCableRun } from './cableReach';
import { CABLE_CATALOG } from './catalogs/infrastructure';
import {
  DEFAULT_LED_PROCESSOR_ID,
  LED_PROCESSOR_CATALOG,
  LED_WALL_CATALOG,
} from './catalogs/ledWall';
import { VERIFIED_CABLE_CATALOG } from './catalogs/signalPath';
import type {
  CableSpec,
  FieldProvenance,
  LedProcessorSpec,
  LedWallGroup,
  LedWallSpec,
  Vec3,
  VeldLuxProject,
  VideoFormatSpec,
} from './types';

/**
 * LED wall system planner (pure core).
 *
 * Cabinet layout (cols × rows), viewing distance, serpentine data paths per processor port,
 * processor count, power chains per MCB circuit, rigging weight and the source → processor
 * video cable. Validators report port overload, power chains over rating, cables over length
 * and wall resolution beyond the processor input. Numbers come from `catalogs/ledWall.ts`
 * (datasheet / derived / estimated) and `cableReach.ts`.
 */

export type LedChainOrder = 'columns' | 'rows';

export interface LedCabinetCell {
  index: number;
  col: number;
  row: number;
  /** Cabinet centre in the wall frame (m): x from wall centre (+ right), y up from wall bottom. */
  centerLocalM: { x: number; y: number };
}

export interface LedWallLayout {
  specId: string;
  cols: number;
  rows: number;
  cabinetCount: number;
  cabinetSizeM: { w: number; h: number; d: number };
  sizeM: { w: number; h: number };
  areaM2: number;
  totalRes: { w: number; h: number };
  totalPixels: number;
  pixelsPerCabinet: number;
  pixelPitchMm: number | null;
  cabinets: LedCabinetCell[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r1 = (v: number) => Math.round(v * 10) / 10;

export function computeLedWallLayout(spec: LedWallSpec, cols: number, rows: number): LedWallLayout {
  const c = Number.isInteger(cols) && cols > 0 ? cols : 0;
  const r = Number.isInteger(rows) && rows > 0 ? rows : 0;
  const cw = spec.cabinetSizeMm.w / 1000;
  const ch = spec.cabinetSizeMm.h / 1000;
  const w = r3(c * cw);
  const h = r3(r * ch);
  const cabinets: LedCabinetCell[] = [];
  for (let row = 0; row < r; row++) {
    for (let col = 0; col < c; col++) {
      cabinets.push({
        index: row * c + col,
        col,
        row,
        centerLocalM: { x: r3(-w / 2 + cw * (col + 0.5)), y: r3(ch * (row + 0.5)) },
      });
    }
  }
  const pixelsPerCabinet = spec.nativeRes.w * spec.nativeRes.h;
  return {
    specId: spec.id,
    cols: c,
    rows: r,
    cabinetCount: c * r,
    cabinetSizeM: { w: cw, h: ch, d: spec.cabinetSizeMm.d / 1000 },
    sizeM: { w, h },
    areaM2: r3(w * h),
    totalRes: { w: c * spec.nativeRes.w, h: r * spec.nativeRes.h },
    totalPixels: c * r * pixelsPerCabinet,
    pixelsPerCabinet,
    pixelPitchMm: spec.pixelPitchMm.value,
    cabinets,
  };
}

/** World-space cabinet centres (origin = bottom-centre of the wall face, yaw about +Y). */
export function ledCabinetWorldCenters(wall: Pick<LedWallGroup, 'origin' | 'rotationDeg'>, layout: LedWallLayout): Vec3[] {
  const yaw = ((Number.isFinite(wall.rotationDeg) ? wall.rotationDeg : 0) * Math.PI) / 180;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return layout.cabinets.map((cell) => ({
    x: wall.origin.x + cell.centerLocalM.x * cos,
    y: wall.origin.y + cell.centerLocalM.y,
    z: wall.origin.z - cell.centerLocalM.x * sin,
  }));
}

export const LED_VIEWING_DISTANCE_SOURCE = 'https://www.planar.com/blog/2025/1/14/what-is-pixel-pitch-and-why-does-it-matter';

export interface LedViewingDistance {
  pixelPitchMm: number;
  /** Planar "10x Rule": Pixel Pitch × 10 = approximate viewing distance in feet (converted to m). */
  minRecommendedM: number;
  /** Planar "Visual Acuity Distance": Pixel Pitch × 3438 = distance in mm (20/20 vision, "retina"). */
  visualAcuityM: number;
  provenance: FieldProvenance;
  sources: string[];
  note: string;
}

export function recommendLedViewingDistance(pixelPitchMm: number): LedViewingDistance {
  const p = Math.max(0, pixelPitchMm);
  return {
    pixelPitchMm: p,
    minRecommendedM: r2(p * 10 * 0.3048),
    visualAcuityM: r3((p * 3438) / 1000),
    provenance: 'derived',
    sources: [LED_VIEWING_DISTANCE_SOURCE],
    note: 'Planar rules of thumb (10x rule, visual acuity distance). Planar notes there is no single correct viewing distance; comfort is subjective.',
  };
}

export interface PortCapacity {
  pixels: number;
  provenance: FieldProvenance;
  note: string;
}

/**
 * Pixels one data port can drive for a bit depth and refresh. Datasheet values are per port
 * at 60 Hz; above 60 Hz capacity is scaled by 60 / refresh (`derived` — NovaStar states that a
 * 144 Hz input halves loading capacity, Brompton that capacity scales with frame rate).
 */
export function effectivePortCapacityPx(proc: LedProcessorSpec, bitDepth: 8 | 10 | 12 = 8, refreshHz = 60): PortCapacity {
  const field = bitDepth > 8 ? proc.pixelsPerPortHighBit : proc.pixelsPerPort;
  const base = field.value ?? 0;
  const hz = Number.isFinite(refreshHz) && refreshHz > 0 ? refreshHz : 60;
  if (hz <= 60) {
    return { pixels: base, provenance: field.provenance, note: field.sourceRef ?? '' };
  }
  return {
    pixels: Math.floor((base * 60) / hz),
    provenance: 'derived',
    note: `${field.sourceRef ?? ''} × 60/${hz} Hz (scaled)`,
  };
}

export function serpentineOrder(cols: number, rows: number, order: LedChainOrder = 'columns'): Array<{ col: number; row: number }> {
  const out: Array<{ col: number; row: number }> = [];
  if (order === 'columns') {
    for (let col = 0; col < cols; col++) {
      for (let i = 0; i < rows; i++) out.push({ col, row: col % 2 === 0 ? i : rows - 1 - i });
    }
  } else {
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < cols; i++) out.push({ col: row % 2 === 0 ? i : cols - 1 - i, row });
    }
  }
  return out;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export interface LedDataPort {
  /** 0-based global port index. */
  index: number;
  /** 0-based processor index this port belongs to. */
  processorIndex: number;
  /** 1-based port number on that processor (or on its distribution units). */
  portNumber: number;
  /** 0-based distribution unit index (SX40 → XD) when the processor uses one. */
  distributionUnitIndex?: number;
  cabinets: Array<{ col: number; row: number }>;
  pixels: number;
  capacityPx: number;
  loadPct: number;
  overloaded: boolean;
  /** True when the port index exceeds the installed processors' ports. */
  unassigned: boolean;
}

export interface LedDataPlan {
  processorSpecId: string;
  capacity: PortCapacity;
  cabinetsPerPort: number;
  ports: LedDataPort[];
  portsAvailable: number;
  processorsRequired: number;
  processorsInstalled: number;
  /** Requirement per constraint (ports, total capacity, canvas size, input raster). */
  requiredBy: { ports: number; totalCapacity: number; canvas: number; input: number };
  distributionUnits: number;
}

export function planLedDataPorts(
  layout: LedWallLayout,
  proc: LedProcessorSpec,
  opts: {
    bitDepth?: 8 | 10 | 12;
    refreshHz?: number;
    order?: LedChainOrder;
    processorsInstalled: number;
    cabinetsPerPortOverride?: number;
    inputConnector?: 'HDMI' | 'DisplayPort' | 'SDI';
  },
): LedDataPlan {
  const capacity = effectivePortCapacityPx(proc, opts.bitDepth ?? 8, opts.refreshHz ?? 60);
  const maxPerPort = layout.pixelsPerCabinet > 0 ? Math.floor(capacity.pixels / layout.pixelsPerCabinet) : 0;
  const override =
    opts.cabinetsPerPortOverride !== undefined && Number.isFinite(opts.cabinetsPerPortOverride) && opts.cabinetsPerPortOverride >= 1
      ? Math.floor(opts.cabinetsPerPortOverride)
      : undefined;
  const cabinetsPerPort = override ?? Math.max(1, maxPerPort);
  const installed = Math.max(0, Math.floor(opts.processorsInstalled));
  const order = serpentineOrder(layout.cols, layout.rows, opts.order ?? 'columns');
  const groups = chunk(order, cabinetsPerPort);
  const perProc = Math.max(1, proc.dataPortCount);
  const ports: LedDataPort[] = groups.map((cabs, index) => {
    const pixels = cabs.length * layout.pixelsPerCabinet;
    const processorIndex = Math.floor(index / perProc);
    const local = index % perProc;
    const du = proc.distributionPortsPerUnit;
    return {
      index,
      processorIndex,
      portNumber: (du ? local % du : local) + 1,
      ...(du ? { distributionUnitIndex: Math.floor(local / du) } : {}),
      cabinets: cabs,
      pixels,
      capacityPx: capacity.pixels,
      loadPct: capacity.pixels > 0 ? Math.round((pixels / capacity.pixels) * 1000) / 10 : Infinity,
      overloaded: pixels > capacity.pixels,
      unassigned: processorIndex >= installed,
    };
  });
  const total = proc.totalPixelCapacity.value ?? Infinity;
  const input = proc.videoInputs.find((v) => v.connector === (opts.inputConnector ?? 'HDMI')) ?? proc.videoInputs[0];
  const inputPx = input ? input.maxFormat.resX * input.maxFormat.resY : Infinity;
  const requiredBy = {
    ports: Math.ceil(ports.length / perProc),
    totalCapacity: Number.isFinite(total) ? Math.ceil(layout.totalPixels / total) : 1,
    canvas: Math.ceil(layout.totalRes.w / proc.maxCanvasPx.w) * Math.ceil(layout.totalRes.h / proc.maxCanvasPx.h),
    input: Number.isFinite(inputPx) ? Math.ceil(layout.totalPixels / inputPx) : 1,
  };
  const processorsRequired = Math.max(1, requiredBy.ports, requiredBy.totalCapacity, requiredBy.canvas, requiredBy.input);
  let distributionUnits = 0;
  if (proc.distributionPortsPerUnit) {
    for (let p = 0; p < Math.max(processorsRequired, installed); p++) {
      const onProc = ports.filter((x) => x.processorIndex === p).length;
      distributionUnits += Math.ceil(onProc / proc.distributionPortsPerUnit);
    }
  }
  return {
    processorSpecId: proc.id,
    capacity,
    cabinetsPerPort,
    ports,
    portsAvailable: installed * perProc,
    processorsRequired,
    processorsInstalled: installed,
    requiredBy,
    distributionUnits,
  };
}

export interface LedPowerChain {
  index: number;
  circuitId: string;
  cabinets: Array<{ col: number; row: number }>;
  loadWMax: number;
  loadWAvg: number;
  currentAMax: number;
  limitA: number;
  overRating: boolean;
}

export interface LedPowerPlan {
  voltageV: number;
  breakerA: number;
  continuousFactor: number;
  connectorSpecId: string;
  connectorRatedA: number | null;
  /** min(connector rated A, MCB A × continuous factor). */
  limitA: number;
  cabinetWMax: number | null;
  cabinetWAvg: number | null;
  cabinetsPerChain: number;
  chains: LedPowerChain[];
  circuitsRequired: number;
  totalWMax: number;
  totalWAvg: number;
  powerFactorNote: string;
}

export const DEFAULT_LED_POWER_CONNECTOR_ID = 'conn-neutrik-nac3f-true1-s';

function findCable(id: string): CableSpec | undefined {
  return VERIFIED_CABLE_CATALOG[id] ?? CABLE_CATALOG[id];
}

export function planLedPowerChains(
  layout: LedWallLayout,
  spec: LedWallSpec,
  opts: {
    voltageV: number;
    breakerA: number;
    continuousFactor: number;
    order?: LedChainOrder;
    connectorSpecId?: string;
    cabinetsPerChainOverride?: number;
  },
): LedPowerPlan {
  const voltageV = Math.max(100, opts.voltageV);
  const breakerA = Math.max(1, opts.breakerA);
  const cf = Math.max(0.5, Math.min(1, opts.continuousFactor));
  const connectorSpecId = opts.connectorSpecId ?? DEFAULT_LED_POWER_CONNECTOR_ID;
  const connectorRatedA = findCable(connectorSpecId)?.ratedCurrentA?.value ?? null;
  const circuitA = breakerA * cf;
  const limitA = connectorRatedA !== null ? Math.min(connectorRatedA, circuitA) : circuitA;
  const wMax = spec.powerWPerCabinetMax.value;
  const wAvg = spec.powerWPerCabinetAvg.value;
  const maxPerChain = wMax && wMax > 0 ? Math.floor((limitA * voltageV) / wMax) : layout.cabinetCount;
  const override =
    opts.cabinetsPerChainOverride !== undefined && Number.isFinite(opts.cabinetsPerChainOverride) && opts.cabinetsPerChainOverride >= 1
      ? Math.floor(opts.cabinetsPerChainOverride)
      : undefined;
  const cabinetsPerChain = override ?? Math.max(1, maxPerChain);
  const groups = chunk(serpentineOrder(layout.cols, layout.rows, opts.order ?? 'columns'), cabinetsPerChain);
  const chains: LedPowerChain[] = groups.map((cabs, index) => {
    const loadWMax = r1(cabs.length * (wMax ?? 0));
    const currentAMax = r2(loadWMax / voltageV);
    return {
      index,
      circuitId: `${layout.specId}-c${index + 1}`,
      cabinets: cabs,
      loadWMax,
      loadWAvg: r1(cabs.length * (wAvg ?? 0)),
      currentAMax,
      limitA,
      overRating: currentAMax > limitA + 1e-9,
    };
  });
  return {
    voltageV,
    breakerA,
    continuousFactor: cf,
    connectorSpecId,
    connectorRatedA,
    limitA,
    cabinetWMax: wMax,
    cabinetWAvg: wAvg,
    cabinetsPerChain,
    chains,
    circuitsRequired: chains.length,
    totalWMax: r1(layout.cabinetCount * (wMax ?? 0)),
    totalWAvg: r1(layout.cabinetCount * (wAvg ?? 0)),
    powerFactorNote: 'Current = W / V with power factor 1 (datasheet gives no PF — estimated). One chain per MCB circuit.',
  };
}

export type LedWallIssueCode =
  | 'unknown-cabinet'
  | 'unknown-processor'
  | 'invalid-grid'
  | 'data-port-overload'
  | 'input-resolution-exceeded'
  | 'input-connector-unsupported'
  | 'input-cable-over-length'
  | 'data-cable-over-length'
  | 'trunk-cable-over-length'
  | 'power-chain-over-rating'
  | 'power-connector-unverified'
  | 'rigging-over-hang-limit'
  | 'processor-compatibility-unverified';

export interface LedWallIssue {
  code: LedWallIssueCode;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface LedCableRun {
  kind: 'input-video' | 'trunk' | 'data-home-run' | 'data-jumper' | 'power-feeder' | 'power-link';
  cableSpecId?: string;
  count: number;
  lengthM: number;
  maxLengthM: number | null;
  provenance: FieldProvenance | 'none';
  overLength: boolean;
}

export interface LedInputCablePlan {
  connector: 'HDMI' | 'DisplayPort' | 'SDI';
  format: VideoFormatSpec;
  lengthM: number;
  status: 'ok' | 'extender-required' | 'unsupported';
  cableSpecId?: string;
  maxLengthM?: number;
  message: string;
}

export interface LedWallSystemPlan {
  wallId: string;
  wallName: string;
  cabinetSpecId: string;
  processorSpecId: string;
  layout: LedWallLayout | null;
  viewing: LedViewingDistance | null;
  dataPlan: LedDataPlan;
  powerPlan: LedPowerPlan | null;
  weight: { cabinetKg: number | null; totalKg: number | null; perColumnKg: number | null; maxHangCount: number | null; note: string };
  inputCable: LedInputCablePlan;
  cables: LedCableRun[];
  sourcePosition: Vec3;
  processorPosition: Vec3;
  summary: {
    sizeM: { w: number; h: number } | null;
    totalRes: { w: number; h: number } | null;
    pixelPitchMm: number | null;
    cabinetCount: number;
    portsUsed: number;
    portsAvailable: number;
    processorsRequired: number;
    processorsInstalled: number;
    distributionUnits: number;
    circuits: number;
    totalWeightKg: number | null;
    powerWMax: number | null;
    powerWAvg: number | null;
    minViewingM: number | null;
  };
  issues: LedWallIssue[];
}

export interface LedWallPlanContext {
  rackPosition: Vec3;
  voltageV: number;
  breakerA: number;
  continuousFactor: number;
}

const EMPTY_DATA_PLAN = (processorSpecId: string, installed: number): LedDataPlan => ({
  processorSpecId,
  capacity: { pixels: 0, provenance: 'derived', note: 'unresolved' },
  cabinetsPerPort: 0,
  ports: [],
  portsAvailable: 0,
  processorsRequired: 0,
  processorsInstalled: installed,
  requiredBy: { ports: 0, totalCapacity: 0, canvas: 0, input: 0 },
  distributionUnits: 0,
});

export function resolveLedProcessorId(wall: Pick<LedWallGroup, 'processorSpecId' | 'specId'>): string {
  if (wall.processorSpecId) return wall.processorSpecId;
  const spec = LED_WALL_CATALOG[wall.specId];
  return spec?.compatibleProcessorIds[0] ?? DEFAULT_LED_PROCESSOR_ID;
}

export function planLedWallSystem(
  wall: LedWallGroup,
  ctx: LedWallPlanContext,
  catalogs: { cabinets?: Record<string, LedWallSpec>; processors?: Record<string, LedProcessorSpec> } = {},
): LedWallSystemPlan {
  const cabinets = catalogs.cabinets ?? LED_WALL_CATALOG;
  const processors = catalogs.processors ?? LED_PROCESSOR_CATALOG;
  const issues: LedWallIssue[] = [];
  const spec = cabinets[wall.specId];
  const processorSpecId = resolveLedProcessorId(wall);
  const proc = processors[processorSpecId];
  const installed = Number.isFinite(wall.processorCount) ? Math.max(0, Math.floor(wall.processorCount)) : 0;
  const sourcePosition = wall.source?.position ?? ctx.rackPosition;
  const processorPosition = wall.processorPosition ?? ctx.rackPosition;
  const connector = wall.inputConnector ?? 'HDMI';
  const refreshHz = wall.refreshHz && wall.refreshHz > 0 ? wall.refreshHz : 60;
  const inputLengthM = estimateCableRunM(sourcePosition, processorPosition);

  const empty = (): LedWallSystemPlan => ({
    wallId: wall.id,
    wallName: wall.name,
    cabinetSpecId: wall.specId,
    processorSpecId,
    layout: null,
    viewing: null,
    dataPlan: EMPTY_DATA_PLAN(processorSpecId, installed),
    powerPlan: null,
    weight: { cabinetKg: null, totalKg: null, perColumnKg: null, maxHangCount: null, note: 'unresolved cabinet spec' },
    inputCable: { connector, format: { resX: 0, resY: 0, refreshHz }, lengthM: inputLengthM, status: 'unsupported', message: 'unresolved' },
    cables: [],
    sourcePosition,
    processorPosition,
    summary: {
      sizeM: null,
      totalRes: null,
      pixelPitchMm: null,
      cabinetCount: 0,
      portsUsed: 0,
      portsAvailable: 0,
      processorsRequired: 0,
      processorsInstalled: installed,
      distributionUnits: 0,
      circuits: 0,
      totalWeightKg: null,
      powerWMax: null,
      powerWAvg: null,
      minViewingM: null,
    },
    issues,
  });

  if (!spec) {
    issues.push({ code: 'unknown-cabinet', severity: 'error', message: `Unknown LED cabinet spec "${wall.specId}" (no fallback).` });
    return empty();
  }
  if (!proc || proc.role === 'distribution-unit') {
    issues.push({ code: 'unknown-processor', severity: 'error', message: `Unknown LED processor "${processorSpecId}".` });
    return empty();
  }
  if (!(Number.isInteger(wall.cols) && wall.cols >= 1 && Number.isInteger(wall.rows) && wall.rows >= 1)) {
    issues.push({ code: 'invalid-grid', severity: 'error', message: 'LED wall needs integer cols ≥ 1 and rows ≥ 1.' });
    return empty();
  }

  const layout = computeLedWallLayout(spec, wall.cols, wall.rows);
  const order = wall.chainOrder ?? 'columns';
  const viewing = layout.pixelPitchMm !== null ? recommendLedViewingDistance(layout.pixelPitchMm) : null;

  // ---- data ports & processors
  const dataPlan = planLedDataPorts(layout, proc, {
    bitDepth: wall.bitDepth ?? 8,
    refreshHz,
    order,
    processorsInstalled: installed,
    cabinetsPerPortOverride: wall.cabinetsPerDataPort,
    inputConnector: connector,
  });
  const procLabel = `${proc.brand} ${proc.model}`;
  if (layout.pixelsPerCabinet > dataPlan.capacity.pixels) {
    issues.push({
      code: 'data-port-overload',
      severity: 'error',
      message: `One cabinet (${layout.pixelsPerCabinet} px) exceeds a ${procLabel} port (${dataPlan.capacity.pixels} px at ${wall.bitDepth ?? 8}-bit ${refreshHz} Hz).`,
    });
  }
  const overloaded = dataPlan.ports.filter((p) => p.overloaded);
  if (overloaded.length > 0) {
    issues.push({
      code: 'data-port-overload',
      severity: 'error',
      message: `${overloaded.length} data port(s) over capacity: ${dataPlan.cabinetsPerPort} cabinets × ${layout.pixelsPerCabinet} px = ${overloaded[0]!.pixels} px > ${dataPlan.capacity.pixels} px per port.`,
    });
  }
  if (installed < Math.max(dataPlan.requiredBy.ports, dataPlan.requiredBy.totalCapacity)) {
    issues.push({
      code: 'data-port-overload',
      severity: 'error',
      message: `${dataPlan.ports.length} data ports / ${layout.totalPixels.toLocaleString('en-US')} px need ${Math.max(dataPlan.requiredBy.ports, dataPlan.requiredBy.totalCapacity)} × ${procLabel}; ${installed} installed (${dataPlan.portsAvailable} ports).`,
    });
  }
  const input = proc.videoInputs.find((v) => v.connector === connector);
  if (!input) {
    issues.push({ code: 'input-connector-unsupported', severity: 'error', message: `${procLabel} has no ${connector} input.` });
  } else if (refreshHz > input.maxFormat.refreshHz) {
    issues.push({
      code: 'input-resolution-exceeded',
      severity: 'error',
      message: `${refreshHz} Hz exceeds ${procLabel} ${connector} input (${formatLabel(input.maxFormat)}).`,
    });
  }
  if (installed < Math.max(dataPlan.requiredBy.canvas, dataPlan.requiredBy.input)) {
    issues.push({
      code: 'input-resolution-exceeded',
      severity: 'error',
      message: `Wall raster ${layout.totalRes.w}×${layout.totalRes.h} exceeds ${installed} × ${procLabel} input/canvas (max ${input ? `${input.maxFormat.resX}×${input.maxFormat.resY}` : '?'} per input, canvas ≤ ${proc.maxCanvasPx.w} px); need ${Math.max(dataPlan.requiredBy.canvas, dataPlan.requiredBy.input)} processors.`,
    });
  }
  if (spec.compatibleProcessorIds.length === 0) {
    issues.push({
      code: 'processor-compatibility-unverified',
      severity: 'info',
      message: `${spec.brand} ${spec.model}: datasheet does not state the receiving card — confirm ${proc.brand} compatibility with the vendor (belum diverifikasi).`,
    });
  } else if (!spec.compatibleProcessorIds.includes(proc.id)) {
    issues.push({
      code: 'processor-compatibility-unverified',
      severity: 'warning',
      message: `${procLabel} is not listed as compatible with ${spec.model}.`,
    });
  }

  // ---- cables (data)
  const centers = ledCabinetWorldCenters(wall, layout);
  const centerAt = (col: number, row: number) => centers[row * layout.cols + col]!;
  const cables: LedCableRun[] = [];
  const homeLimit = proc.dataPortLinkMaxM.value;
  const usesDistribution = Boolean(proc.distributionUnitId);
  const distributionPos = wall.origin;
  if (usesDistribution) {
    const trunkLen = estimateCableRunM(processorPosition, distributionPos);
    const trunkMax = proc.trunkCopperMaxM?.value ?? null;
    const over = trunkMax !== null && trunkLen > trunkMax;
    cables.push({
      kind: 'trunk',
      cableSpecId: 'cable-led-cat6a-ethercon-trunk',
      count: dataPlan.distributionUnits,
      lengthM: trunkLen,
      maxLengthM: trunkMax,
      provenance: proc.trunkCopperMaxM?.provenance ?? 'none',
      overLength: over,
    });
    if (over) {
      const fiber = proc.trunkFiberMaxM?.value;
      issues.push({
        code: 'trunk-cable-over-length',
        severity: 'error',
        message: `10G trunk ${procLabel} → ${proc.distributionUnitId} ≈ ${trunkLen} m exceeds Cat6A ${trunkMax} m (datasheet). Use 1310 nm single-mode fibre${fiber ? ` (≤ ${fiber} m)` : ''}.`,
      });
    }
  }
  let maxHome = 0;
  for (const port of dataPlan.ports) {
    const first = port.cabinets[0]!;
    maxHome = Math.max(maxHome, estimateCableRunM(usesDistribution ? distributionPos : processorPosition, centerAt(first.col, first.row)));
  }
  const homeOver = homeLimit !== null && maxHome > homeLimit;
  cables.push({
    kind: 'data-home-run',
    cableSpecId: 'cable-led-cat6-ethercon-homerun',
    count: dataPlan.ports.length,
    lengthM: r1(maxHome),
    maxLengthM: homeLimit,
    provenance: proc.dataPortLinkMaxM.provenance,
    overLength: homeOver,
  });
  if (homeOver) {
    issues.push({
      code: 'data-cable-over-length',
      severity: 'error',
      message: `Longest 1G data home-run ≈ ${r1(maxHome)} m exceeds ${homeLimit} m (${proc.dataPortLinkMaxM.provenance}: ${proc.dataPortLinkMaxM.sourceRef}). Move the processor closer or use a fibre converter${proc.trunkFiberMaxM?.value ? ` / optical output (≤ ${proc.trunkFiberMaxM.value} m)` : ''}.`,
    });
  }
  const jumperLen = r1(Math.max(layout.cabinetSizeM.w, layout.cabinetSizeM.h) + 0.3);
  cables.push({
    kind: 'data-jumper',
    cableSpecId: 'cable-led-cat6-ethercon-jumper',
    count: Math.max(0, layout.cabinetCount - dataPlan.ports.length),
    lengthM: jumperLen,
    maxLengthM: homeLimit,
    provenance: 'estimated',
    overLength: false,
  });

  // ---- power
  const connectorSpecId = wall.powerConnectorSpecId ?? spec.powerConnectorSpecId ?? DEFAULT_LED_POWER_CONNECTOR_ID;
  const powerPlan = planLedPowerChains(layout, spec, {
    voltageV: ctx.voltageV,
    breakerA: ctx.breakerA,
    continuousFactor: ctx.continuousFactor,
    order,
    connectorSpecId,
    cabinetsPerChainOverride: wall.cabinetsPerPowerChain,
  });
  if (powerPlan.connectorRatedA === null) {
    issues.push({
      code: 'power-connector-unverified',
      severity: 'warning',
      message: `Power connector "${connectorSpecId}" has no verified rated current; chains limited by the ${powerPlan.breakerA} A MCB only.`,
    });
  }
  if (!spec.powerConnectorSpecId && !wall.powerConnectorSpecId) {
    issues.push({
      code: 'power-connector-unverified',
      severity: 'info',
      message: `${spec.model}: datasheet does not state the power connector — plan assumes powerCON TRUE1 (16 A, Neutrik datasheet).`,
    });
  }
  const overChains = powerPlan.chains.filter((c) => c.overRating);
  if (overChains.length > 0 || (powerPlan.cabinetWMax ?? 0) / powerPlan.voltageV > powerPlan.limitA) {
    const worst = overChains[0] ?? powerPlan.chains[0]!;
    issues.push({
      code: 'power-chain-over-rating',
      severity: 'error',
      message: `Power chain ${worst.index + 1}: ${worst.cabinets.length} × ${powerPlan.cabinetWMax} W = ${worst.currentAMax} A at ${powerPlan.voltageV} V exceeds ${r2(powerPlan.limitA)} A (connector ${powerPlan.connectorRatedA ?? '?'} A, MCB ${powerPlan.breakerA} A × ${powerPlan.continuousFactor}). Max ${Math.floor((powerPlan.limitA * powerPlan.voltageV) / (powerPlan.cabinetWMax || 1))} cabinets per chain.`,
    });
  }
  cables.push({
    kind: 'power-feeder',
    cableSpecId: 'cable-led-powercon-true1-feeder',
    count: powerPlan.chains.length,
    lengthM: 25,
    maxLengthM: null,
    provenance: 'estimated',
    overLength: false,
  });
  cables.push({
    kind: 'power-link',
    cableSpecId: 'cable-led-powercon-true1-link',
    count: Math.max(0, layout.cabinetCount - powerPlan.chains.length),
    lengthM: jumperLen,
    maxLengthM: null,
    provenance: 'estimated',
    overLength: false,
  });

  // ---- rigging weight
  const kg = spec.weightKgPerCabinet.value;
  const maxHang = spec.maxHangCount.value;
  const weight = {
    cabinetKg: kg,
    totalKg: kg !== null ? r1(kg * layout.cabinetCount) : null,
    perColumnKg: kg !== null ? r1(kg * layout.rows) : null,
    maxHangCount: maxHang,
    note: 'Cabinets only — flybars, shackles, chain hoists and cables not included.',
  };
  if ((wall.mounting ?? 'hung') === 'hung' && maxHang !== null && layout.rows > maxHang) {
    issues.push({
      code: 'rigging-over-hang-limit',
      severity: 'error',
      message: `${layout.rows} cabinets hung per column exceeds ${spec.model} max rigging qty ${maxHang} (datasheet; applied per vertical column — interpretation). Ground-stack or split the wall.`,
    });
  }

  // ---- source → processor video cable
  let inputCable: LedInputCablePlan;
  if (!input) {
    inputCable = { connector, format: { resX: 0, resY: 0, refreshHz }, lengthM: inputLengthM, status: 'unsupported', message: `${procLabel} has no ${connector} input.` };
  } else {
    const format: VideoFormatSpec = {
      resX: Math.min(layout.totalRes.w, input.maxFormat.resX),
      resY: Math.min(layout.totalRes.h, input.maxFormat.resY),
      refreshHz,
      ...(input.maxFormat.chroma ? { chroma: input.maxFormat.chroma } : {}),
    };
    const cls = input.cableClass === 'hdmi' || input.cableClass === 'displayport' || input.cableClass === 'sdi' ? input.cableClass : undefined;
    if (!cls) {
      inputCable = { connector, format, lengthM: inputLengthM, status: 'unsupported', message: `No verified ${connector} cable reach data.` };
    } else {
      const run = planVideoCableRun({ lengthM: inputLengthM, format, cableClass: cls });
      inputCable = { connector, format, lengthM: inputLengthM, status: run.status, cableSpecId: run.cableSpecId, maxLengthM: run.maxLengthM, message: run.message };
      cables.unshift({
        kind: 'input-video',
        cableSpecId: run.cableSpecId,
        count: Math.max(1, installed),
        lengthM: inputLengthM,
        maxLengthM: run.maxLengthM ?? null,
        provenance: run.provenance === 'datasheet' || run.provenance === 'derived' ? run.provenance : 'none',
        overLength: run.status !== 'ok',
      });
      if (run.status !== 'ok') {
        issues.push({ code: 'input-cable-over-length', severity: 'error', message: `Source → ${procLabel}: ${run.message}` });
      }
    }
  }

  return {
    wallId: wall.id,
    wallName: wall.name,
    cabinetSpecId: spec.id,
    processorSpecId: proc.id,
    layout,
    viewing,
    dataPlan,
    powerPlan,
    weight,
    inputCable,
    cables,
    sourcePosition,
    processorPosition,
    summary: {
      sizeM: layout.sizeM,
      totalRes: layout.totalRes,
      pixelPitchMm: layout.pixelPitchMm,
      cabinetCount: layout.cabinetCount,
      portsUsed: dataPlan.ports.length,
      portsAvailable: dataPlan.portsAvailable,
      processorsRequired: dataPlan.processorsRequired,
      processorsInstalled: installed,
      distributionUnits: dataPlan.distributionUnits,
      circuits: powerPlan.circuitsRequired,
      totalWeightKg: weight.totalKg,
      powerWMax: powerPlan.cabinetWMax !== null ? powerPlan.totalWMax : null,
      powerWAvg: powerPlan.cabinetWAvg !== null ? powerPlan.totalWAvg : null,
      minViewingM: viewing?.minRecommendedM ?? null,
    },
    issues,
  };
}

/** Project context for LED planning (AV rack position + project electrical config). */
export function ledWallPlanContext(project: Pick<VeldLuxProject, 'venue' | 'rackPosition' | 'electricalConfig'>): LedWallPlanContext {
  const min = project.venue.bounds.min;
  return {
    rackPosition: project.rackPosition ?? { x: min.x + 1, y: min.y + 1, z: min.z + 1 },
    voltageV: project.electricalConfig?.voltageV ?? 220,
    breakerA: project.electricalConfig?.breakerAmps ?? 16,
    continuousFactor: project.electricalConfig?.continuousFactor ?? 0.8,
  };
}

export function planProjectLedWalls(project: Pick<VeldLuxProject, 'venue' | 'rackPosition' | 'electricalConfig' | 'ledWalls'>): LedWallSystemPlan[] {
  const ctx = ledWallPlanContext(project);
  return (project.ledWalls ?? []).map((w) => planLedWallSystem(w, ctx));
}
