import { describe, expect, test } from 'bun:test';
import {
  auditSignalChain,
  buildProjectInventory,
  collectProjectQualityWarnings,
  computeLedWallLayout,
  createProjectFromPreset,
  ProjectStore,
  effectivePortCapacityPx,
  LED_PROCESSOR_CATALOG,
  LED_WALL_CATALOG,
  ledCabinetWorldCenters,
  planLedDataPorts,
  planLedPowerChains,
  planLedWallSystem,
  recommendLedViewingDistance,
  serpentineOrder,
  validateCatalogProvenance,
  type LedWallGroup,
} from '../src';

const PL25 = LED_WALL_CATALOG['absen-pl25-pro-v10']!;
const MCTRL4K = LED_PROCESSOR_CATALOG['novastar-mctrl4k']!;
const SX40 = LED_PROCESSOR_CATALOG['brompton-tessera-sx40']!;

const ctx = { rackPosition: { x: 0, y: 0, z: 0 }, voltageV: 230, breakerA: 16, continuousFactor: 0.8 };

function wall(over: Partial<LedWallGroup> = {}): LedWallGroup {
  return {
    id: 'led-1',
    name: 'Main LED',
    specId: 'absen-pl25-pro-v10',
    cols: 8,
    rows: 4,
    origin: { x: 0, y: 0, z: -5 },
    rotationDeg: 0,
    processorCount: 1,
    processorSpecId: 'novastar-mctrl4k',
    ...over,
  };
}

describe('LED wall catalog (datasheet provenance)', () => {
  test('Absen PL2.5 Pro V10 matches the Absen spec sheet', () => {
    expect(PL25.brand).toBe('Absen');
    expect(PL25.cabinetSizeMm).toEqual({ w: 500, h: 500, d: 88 });
    expect(PL25.nativeRes).toEqual({ w: 200, h: 200 });
    expect(PL25.pixelPitchMm).toMatchObject({ value: 2.5, provenance: 'datasheet' });
    expect(PL25.weightKgPerCabinet.value).toBe(8.8);
    // 680/230 W/m² × 0.25 m²
    expect(PL25.powerWPerCabinetMax).toMatchObject({ value: 170, provenance: 'derived' });
    expect(PL25.powerWPerCabinetAvg.value).toBe(57.5);
    expect(PL25.specSources[0]!.url).toMatch(/^https:\/\/www\.usabsen\.com\//);
    expect(PL25.prices).toEqual([]);
  });

  test('NovaStar MCTRL4K / Brompton SX40 port capacities match datasheets', () => {
    expect(MCTRL4K.dataPortCount).toBe(16);
    expect(MCTRL4K.pixelsPerPort.value).toBe(650_000);
    expect(MCTRL4K.pixelsPerPortHighBit.value).toBe(320_000);
    expect(MCTRL4K.totalPixelCapacity.value).toBe(8_800_000);
    expect(SX40.pixelsPerPort.value).toBe(525_000);
    expect(SX40.totalPixelCapacity.value).toBe(9_000_000);
    expect(SX40.trunkCopperMaxM?.value).toBe(60);
  });

  test('strict catalog provenance audit passes with the LED catalogs', () => {
    const audit = validateCatalogProvenance({ requireStrictManifests: true, failOnStaleQuotes: true });
    expect(audit.errors).toEqual([]);
  });
});

describe('computeLedWallLayout', () => {
  test('8×4 PL2.5 Pro = 4.0×2.0 m, 1600×800 px, 32 cabinets', () => {
    const l = computeLedWallLayout(PL25, 8, 4);
    expect(l.cabinetCount).toBe(32);
    expect(l.sizeM).toEqual({ w: 4, h: 2 });
    expect(l.totalRes).toEqual({ w: 1600, h: 800 });
    expect(l.totalPixels).toBe(1_280_000);
    expect(l.pixelPitchMm).toBe(2.5);
    expect(l.cabinets).toHaveLength(32);
    expect(l.cabinets[0]).toMatchObject({ col: 0, row: 0, centerLocalM: { x: -1.75, y: 0.25 } });
  });

  test('world centres follow origin (bottom-centre) and yaw', () => {
    const l = computeLedWallLayout(PL25, 2, 1);
    const c = ledCabinetWorldCenters(wall({ cols: 2, rows: 1, origin: { x: 1, y: 2, z: 3 }, rotationDeg: 90 }), l);
    // local x = -0.25 → yaw 90° maps +X to -Z
    expect(c[0]!.x).toBeCloseTo(1, 6);
    expect(c[0]!.y).toBeCloseTo(2.25, 6);
    expect(c[0]!.z).toBeCloseTo(3.25, 6);
  });
});

describe('recommendLedViewingDistance (Planar rules)', () => {
  test('2.5 mm: 10× rule 25 ft = 7.62 m, visual acuity 8.595 m', () => {
    const v = recommendLedViewingDistance(2.5);
    expect(v.minRecommendedM).toBeCloseTo(7.62, 2);
    expect(v.visualAcuityM).toBeCloseTo(8.595, 3);
    expect(v.sources[0]).toMatch(/planar\.com/);
  });
});

describe('effectivePortCapacityPx', () => {
  test('MCTRL4K: 8-bit 650k, 10-bit 320k, 120 Hz halves (derived)', () => {
    expect(effectivePortCapacityPx(MCTRL4K, 8, 60).pixels).toBe(650_000);
    expect(effectivePortCapacityPx(MCTRL4K, 10, 60).pixels).toBe(320_000);
    const hfr = effectivePortCapacityPx(MCTRL4K, 8, 120);
    expect(hfr.pixels).toBe(325_000);
    expect(hfr.provenance).toBe('derived');
  });
});

describe('serpentine data / power order', () => {
  test('columns: up col 0, down col 1', () => {
    expect(serpentineOrder(2, 3, 'columns')).toEqual([
      { col: 0, row: 0 },
      { col: 0, row: 1 },
      { col: 0, row: 2 },
      { col: 1, row: 2 },
      { col: 1, row: 1 },
      { col: 1, row: 0 },
    ]);
  });
  test('rows: left→right then right→left', () => {
    expect(serpentineOrder(2, 2, 'rows')).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 1, row: 1 },
      { col: 0, row: 1 },
    ]);
  });
});

describe('planLedDataPorts', () => {
  test('PL2.5 (40k px/cab) on MCTRL4K 8-bit: 16 cab/port → 2 ports, 1 processor', () => {
    const l = computeLedWallLayout(PL25, 8, 4);
    const p = planLedDataPorts(l, MCTRL4K, { bitDepth: 8, refreshHz: 60, order: 'columns', processorsInstalled: 1 });
    expect(p.cabinetsPerPort).toBe(16);
    expect(p.ports).toHaveLength(2);
    expect(p.ports[0]!.cabinets[3]).toEqual({ col: 0, row: 3 });
    expect(p.ports[0]!.cabinets[4]).toEqual({ col: 1, row: 3 });
    expect(p.ports[0]!.pixels).toBe(640_000);
    expect(p.ports[0]!.overloaded).toBe(false);
    expect(p.processorsRequired).toBe(1);
  });

  test('10-bit halves capacity → 8 cab/port → 4 ports', () => {
    const l = computeLedWallLayout(PL25, 8, 4);
    const p = planLedDataPorts(l, MCTRL4K, { bitDepth: 10, refreshHz: 60, order: 'columns', processorsInstalled: 1 });
    expect(p.cabinetsPerPort).toBe(8);
    expect(p.ports).toHaveLength(4);
  });

  test('manual override above capacity flags port overload', () => {
    const l = computeLedWallLayout(PL25, 8, 4);
    const p = planLedDataPorts(l, MCTRL4K, { bitDepth: 8, refreshHz: 60, order: 'columns', processorsInstalled: 1, cabinetsPerPortOverride: 20 });
    expect(p.ports[0]!.overloaded).toBe(true);
    expect(p.ports[0]!.pixels).toBe(800_000);
  });

  test('SX40 uses Tessera XD units (10 × 1G each)', () => {
    const l = computeLedWallLayout(PL25, 20, 10); // 200 cab, 8M px; 13 cab/port (525k) → 16 ports
    const p = planLedDataPorts(l, SX40, { bitDepth: 8, refreshHz: 60, order: 'columns', processorsInstalled: 1 });
    expect(p.cabinetsPerPort).toBe(13);
    expect(p.ports).toHaveLength(16);
    expect(p.distributionUnits).toBe(2);
  });
});

describe('planLedPowerChains', () => {
  test('170 W cabinets, 230 V, 16 A MCB × 0.8, TRUE1 16 A → 17 cab/chain', () => {
    const l = computeLedWallLayout(PL25, 8, 4);
    const pw = planLedPowerChains(l, PL25, { voltageV: 230, breakerA: 16, continuousFactor: 0.8, order: 'columns', connectorSpecId: 'conn-neutrik-nac3f-true1-s' });
    expect(pw.limitA).toBeCloseTo(12.8, 6);
    expect(pw.cabinetsPerChain).toBe(17);
    expect(pw.chains).toHaveLength(2);
    expect(pw.chains[0]!.cabinets).toHaveLength(17);
    expect(pw.chains[0]!.currentAMax).toBeCloseTo(12.57, 2);
    expect(pw.chains[0]!.overRating).toBe(false);
    expect(pw.circuitsRequired).toBe(2);
    expect(pw.totalWMax).toBe(5440);
    expect(pw.totalWAvg).toBe(1840);
  });

  test('override 20 cab/chain exceeds rating', () => {
    const l = computeLedWallLayout(PL25, 8, 4);
    const pw = planLedPowerChains(l, PL25, { voltageV: 230, breakerA: 16, continuousFactor: 0.8, order: 'columns', connectorSpecId: 'conn-neutrik-nac3f-true1-s', cabinetsPerChainOverride: 20 });
    expect(pw.chains[0]!.overRating).toBe(true);
    expect(pw.chains[0]!.currentAMax).toBeCloseTo(14.78, 2);
  });
});

describe('planLedWallSystem validators', () => {
  test('nominal 8×4 wall is valid with summary', () => {
    const plan = planLedWallSystem(wall(), ctx);
    expect(plan.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(plan.summary).toMatchObject({
      cabinetCount: 32,
      totalRes: { w: 1600, h: 800 },
      portsUsed: 2,
      processorsRequired: 1,
      circuits: 2,
      totalWeightKg: 281.6,
    });
    expect(plan.weight.perColumnKg).toBeCloseTo(35.2, 6);
    expect(plan.inputCable.status).toBe('ok');
    // Datasheet does not state receiving card → info, not error
    expect(plan.issues.some((i) => i.code === 'processor-compatibility-unverified')).toBe(true);
  });

  test('32 Mpx wall on one MCTRL4K: port overload + input resolution exceeded', () => {
    const plan = planLedWallSystem(wall({ cols: 40, rows: 20, mounting: 'ground-stacked' }), ctx);
    expect(plan.dataPlan.processorsRequired).toBe(4);
    const codes = plan.issues.map((i) => i.code);
    expect(codes).toContain('data-port-overload');
    expect(codes).toContain('input-resolution-exceeded');
  });

  test('more rows than max rigging qty fails when hung, passes when stacked', () => {
    expect(planLedWallSystem(wall({ cols: 2, rows: 21 }), ctx).issues.map((i) => i.code)).toContain('rigging-over-hang-limit');
    expect(planLedWallSystem(wall({ cols: 2, rows: 21, mounting: 'ground-stacked' }), ctx).issues.map((i) => i.code)).not.toContain('rigging-over-hang-limit');
  });

  test('power chain override over rating is reported', () => {
    const plan = planLedWallSystem(wall({ cabinetsPerPowerChain: 20 }), ctx);
    expect(plan.issues.map((i) => i.code)).toContain('power-chain-over-rating');
  });

  test('long source → processor HDMI run needs an extender', () => {
    const plan = planLedWallSystem(wall({ source: { kind: 'media-server', position: { x: 100, y: 0, z: 0 } } }), ctx);
    expect(plan.inputCable.lengthM).toBe(121.5);
    expect(plan.inputCable.status).toBe('extender-required');
    expect(plan.issues.map((i) => i.code)).toContain('input-cable-over-length');
  });

  test('wall 100 m from processor: 1G data home-run over 100 m (estimated limit)', () => {
    const plan = planLedWallSystem(wall({ origin: { x: 100, y: 0, z: 0 } }), ctx);
    const issue = plan.issues.find((i) => i.code === 'data-cable-over-length');
    expect(issue?.severity).toBe('error');
    expect(issue?.message).toMatch(/estimated/i);
  });

  test('SX40 trunk over 60 m Cat6A recommends single-mode fibre', () => {
    const plan = planLedWallSystem(wall({ processorSpecId: 'brompton-tessera-sx40', origin: { x: 60, y: 0, z: 0 } }), ctx);
    const issue = plan.issues.find((i) => i.code === 'trunk-cable-over-length');
    expect(issue?.message).toMatch(/fibre/i);
  });

  test('unknown cabinet spec is an error, never a silent fallback', () => {
    const plan = planLedWallSystem(wall({ specId: 'nope' }), ctx);
    expect(plan.issues[0]!.code).toBe('unknown-cabinet');
    expect(plan.layout).toBeNull();
  });
});

describe('LED wall integration (BOM, quality warnings, signal chain, store)', () => {
  const project = () => {
    const p = createProjectFromPreset('blank-studio');
    return { ...p, rackPosition: { x: 0, y: 0, z: 0 }, ledWalls: [wall()] };
  };

  test('BOM lists cabinets, processor, data/power cables, powerCON connectors and MCB circuits', () => {
    const inv = buildProjectInventory(project());
    const byKey = new Map(inv.lines.map((l) => [l.key, l]));
    expect(byKey.get('led-wall:absen-pl25-pro-v10')?.count).toBe(32);
    expect(byKey.get('led-wall:absen-pl25-pro-v10')?.totalPowerWatts).toBe(5440);
    expect(byKey.get('led-processor:novastar-mctrl4k')?.count).toBe(1);
    expect(byKey.get('cable:cable-led-cat6-ethercon-homerun')?.count).toBe(2);
    expect(byKey.get('cable:cable-led-cat6-ethercon-jumper')?.count).toBe(30);
    expect(byKey.get('cable:cable-led-powercon-true1-feeder')?.count).toBe(2);
    expect(byKey.get('cable:cable-led-powercon-true1-link')?.count).toBe(30);
    expect(byKey.get('cable:conn-neutrik-nac3f-true1-s')?.count).toBe(32);
    expect(byKey.get('power:led-mcb-16a')?.count).toBe(2);
    expect(byKey.get('led-wall:absen-pl25-pro-v10')?.priceLabel).toBe('Harga belum terverifikasi');
  });

  test('quality warnings surface LED errors (category led-wall)', () => {
    const p = { ...project(), ledWalls: [wall({ cols: 40, rows: 20, mounting: 'ground-stacked' as const })] };
    const qw = collectProjectQualityWarnings(p);
    const led = qw.filter((w) => w.category === 'led-wall');
    expect(led.some((w) => w.badge === 'Port LED overload')).toBe(true);
    expect(led.some((w) => w.badge === 'Resolusi > input processor')).toBe(true);
  });

  test('signal-chain circuit packing uses LED power chains, not one giant wall load', () => {
    const audit = auditSignalChain(project());
    expect(audit.findings.some((f) => f.id.startsWith('circuit-single-device-overload-led-1'))).toBe(false);
    const labels = (audit.circuits ?? []).flatMap((c) => c.deviceLabels);
    expect(labels).toContain('Main LED power chain 1');
  });

  test('UPSERT_LED_WALLS keeps LED system fields and is undoable', () => {
    const store = new ProjectStore(project());
    store.dispatch({ type: 'UPSERT_LED_WALLS', ledWalls: [wall({ processorSpecId: 'brompton-tessera-sx40', cabinetsPerPowerChain: 0, bitDepth: 10 })] });
    const w = store.getState().ledWalls![0]!;
    expect(w.processorSpecId).toBe('brompton-tessera-sx40');
    expect(w.cabinetsPerPowerChain).toBeUndefined();
    expect(w.bitDepth).toBe(10);
    store.undo();
    expect(store.getState().ledWalls![0]!.processorSpecId).toBe('novastar-mctrl4k');
  });
});
