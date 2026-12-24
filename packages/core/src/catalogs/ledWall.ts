import type { CableSpec, LedProcessorSpec, LedWallSpec, ProvenancedValue } from '../types';

/**
 * LED wall system catalog: cabinets ("LED Panel"), LED processors / sending boxes, data
 * distribution units, and the generic LAN / power link cables used between them.
 *
 * Every `datasheet` number was read from the cited manufacturer document on `VERIFIED_AT`
 * (see docs/research/led-wall-system.md). `derived` values are arithmetic on datasheet
 * values (e.g. W/m² × 0.25 m²). `estimated` values are planning assumptions with no opened
 * primary source ("belum diverifikasi"). No IDR prices: no Indonesian store page was opened
 * for these items ("Harga belum terverifikasi").
 */
const VERIFIED_AT = '2026-12-24';

const ABSEN_PL_SPEC_URL = 'https://www.usabsen.com/wp-content/uploads/2025/02/PL-Series-Spec-Sheet-PL-Series-Spec-Sheet.pdf';
const ABSEN_PL_PAGE_URL = 'https://www.usabsen.com/product/pl-series/';
const NOVASTAR_MCTRL4K_PDF =
  'https://oss.novastar.tech/uploads/2025/12/MCTRL4K-LED-Display-Controller-Specifications-V1.2.2.pdf';
const NOVASTAR_MCTRL4K_PAGE = 'https://www.novastar.tech/product/detail.html?catid=2&id=24';
const BROMPTON_SX40_PDF = 'https://www.bromptontech.com/wp-content/uploads/2025/07/Brompton-SX40-Data-Sheet-Feb2025-EN.pdf';
const BROMPTON_XD_PDF = 'https://www.bromptontech.com/wp-content/uploads/2026/03/Brompton-XD-Data-Sheet-Mar2026-EN.pdf';

const ds = (value: number, sourceRef: string): ProvenancedValue<number> => ({ value, provenance: 'datasheet', sourceRef });
const dv = (value: number, sourceRef: string): ProvenancedValue<number> => ({ value, provenance: 'derived', sourceRef });
const est = (value: number, sourceRef: string): ProvenancedValue<number> => ({ value, provenance: 'estimated', sourceRef });

/** Planning assumption for 1G copper data runs (IEEE 802.3 1000BASE-T channel; standard text not opened). */
const GBE_COPPER_100M = est(100, 'estimated: 1000BASE-T copper channel 100 m (IEEE 802.3 Clause 40; standard not opened — belum diverifikasi)');

interface AbsenRow {
  id: string;
  model: string;
  version: string;
  pitch: number;
  w: number;
  h: number;
  resW: number;
  resH: number;
  kg: number;
  nit: number;
  refreshHz: number;
  wm2Max: number;
  wm2Avg: number;
  ip: string;
  maxRig: number;
}

function absenCabinet(r: AbsenRow): LedWallSpec {
  const areaM2 = (r.w / 1000) * (r.h / 1000);
  const tag = `Absen ${r.model} Specifications ${r.version}`;
  return {
    id: r.id,
    category: 'led-wall',
    brand: 'Absen',
    model: `${r.model} (${r.w}×${r.h} mm, P${r.pitch})`,
    skus: [r.model],
    aliases: [`Absen ${r.model}`, `${r.model.replace(/\s+/g, '')}`],
    status: 'active',
    ports: [
      { connector: 'AC mains in/thru', direction: 'bidir', count: 1, signal: 'power', max: '100–240 V AC' },
      { connector: 'Data in/out (connector not stated)', direction: 'bidir', count: 1, signal: 'data' },
    ],
    prices: [],
    specSources: [
      { url: ABSEN_PL_SPEC_URL, kind: 'datasheet', checkedAt: VERIFIED_AT },
      { url: ABSEN_PL_PAGE_URL, kind: 'official', checkedAt: VERIFIED_AT },
    ],
    provenance: 'manufacturer-verified',
    sourceRef: `${tag} (Shenzhen Absen Optoelectronic, PL Series spec sheet hosted on usabsen.com)`,
    notes:
      'Power tolerance ±15% per Absen remark. Datasheet does not state power/data connector type or receiving card — confirm with Absen before ordering.',
    datasheetUrl: ABSEN_PL_SPEC_URL,
    cabinetSizeMm: { w: r.w, h: r.h, d: 88 },
    nativeRes: { w: r.resW, h: r.resH },
    pixelPitchMm: ds(r.pitch, `${tag}: Pixel Pitch (mm) ${r.pitch}`),
    weightKgPerCabinet: ds(r.kg, `${tag}: Panel Weight (kg) ${r.kg}`),
    powerWPerCabinetMax: dv(
      Math.round(r.wm2Max * areaM2 * 10) / 10,
      `${tag}: ${r.wm2Max} W/m² max × ${areaM2} m² cabinet area`,
    ),
    powerWPerCabinetAvg: dv(
      Math.round(r.wm2Avg * areaM2 * 10) / 10,
      `${tag}: ${r.wm2Avg} W/m² avg × ${areaM2} m² cabinet area`,
    ),
    brightnessNitMax: ds(r.nit, `${tag}: Brightness (nit) ${r.nit}`),
    refreshHz: ds(r.refreshHz, `${tag}: Refresh Rate (Hz) ${r.refreshHz}`),
    ipRating: r.ip,
    acInputV: { min: 100, max: 240 },
    maxHangCount: ds(r.maxRig, `${tag}: Max Rigging QTY. ${r.maxRig}`),
    powerConnectorSpecId: null,
    dataConnector: null,
    compatibleProcessorIds: [],
  };
}

export const LED_WALL_CATALOG: Record<string, LedWallSpec> = Object.fromEntries(
  [
    absenCabinet({ id: 'absen-pl19-pro-v10', model: 'PL1.9 Pro V10', version: 'V20221201', pitch: 1.953, w: 500, h: 500, resW: 256, resH: 256, kg: 9, nit: 1200, refreshHz: 3840, wm2Max: 720, wm2Avg: 240, ip: 'IP40/IP21', maxRig: 20 }),
    absenCabinet({ id: 'absen-pl25-pro-v10', model: 'PL2.5 Pro V10', version: 'V20221215', pitch: 2.5, w: 500, h: 500, resW: 200, resH: 200, kg: 8.8, nit: 1500, refreshHz: 7680, wm2Max: 680, wm2Avg: 230, ip: 'IP40/IP21', maxRig: 20 }),
    absenCabinet({ id: 'absen-pl29-v10', model: 'PL2.9 V10', version: 'V20221201', pitch: 2.97, w: 500, h: 500, resW: 168, resH: 168, kg: 8, nit: 1000, refreshHz: 3840, wm2Max: 540, wm2Avg: 180, ip: 'IP40/IP21', maxRig: 20 }),
    absenCabinet({ id: 'absen-pl39-pro-v10', model: 'PL3.9 Pro V10', version: 'V20221201', pitch: 3.9, w: 500, h: 500, resW: 128, resH: 128, kg: 8.4, nit: 4500, refreshHz: 3840, wm2Max: 680, wm2Avg: 230, ip: 'IP65/IP54', maxRig: 20 }),
    absenCabinet({ id: 'absen-pl39-pro-xl-v10', model: 'PL3.9 Pro XL V10', version: 'V20221201', pitch: 3.9, w: 500, h: 1000, resW: 128, resH: 256, kg: 13.7, nit: 4500, refreshHz: 3840, wm2Max: 680, wm2Avg: 230, ip: 'IP65/IP54', maxRig: 10 }),
  ].map((c) => [c.id, c]),
);

export const DEFAULT_LED_CABINET_ID = 'absen-pl25-pro-v10';

export const LED_PROCESSOR_CATALOG: Record<string, LedProcessorSpec> = {
  'novastar-mctrl4k': {
    id: 'novastar-mctrl4k',
    category: 'led-processor',
    role: 'sending-box',
    brand: 'NovaStar',
    model: 'MCTRL4K LED Display Controller',
    skus: ['MCTRL4K'],
    aliases: ['MCTRL 4K', 'NovaStar 4K sending box'],
    status: 'active',
    ports: [
      { connector: 'HDMI 2.0', direction: 'in', count: 1, signal: 'video', max: '4096×2160@60Hz' },
      { connector: 'DisplayPort 1.2', direction: 'in', count: 1, signal: 'video', max: '4096×2160@60Hz' },
      { connector: 'Dual-link DVI', direction: 'in', count: 2, signal: 'video', max: '3840×1080@60Hz' },
      { connector: 'etherCON (NE8FBH) Gigabit Ethernet', direction: 'out', count: 16, signal: 'data', max: '650,000 px (8-bit)' },
      { connector: '10G optical (OPT1–OPT4)', direction: 'out', count: 4, signal: 'data' },
      { connector: 'Genlock BNC', direction: 'in', count: 1, signal: 'sync' },
    ],
    powerW: ds(30, 'MCTRL4K Specifications V1.2.2: Rated power consumption 30 W'),
    prices: [],
    specSources: [
      { url: NOVASTAR_MCTRL4K_PDF, kind: 'datasheet', checkedAt: VERIFIED_AT },
      { url: NOVASTAR_MCTRL4K_PAGE, kind: 'official', checkedAt: VERIFIED_AT },
    ],
    provenance: 'manufacturer-verified',
    sourceRef: 'NovaStar MCTRL4K LED Display Controller Specifications V1.2.2 (2025-10-31)',
    notes:
      'Weight 4.6 kg; 482.6 × 372.0 × 88.1 mm. HDR or 3D halves per-port capacity; 144 Hz input halves loading capacity. Up to 10 units cascaded. OPT1 carries ports 1–8, OPT2 ports 9–16 (OPT3/4 backups); optical and copper outputs cannot drive devices simultaneously.',
    dataPortCount: 16,
    pixelsPerPort: ds(650_000, 'MCTRL4K V1.2.2 Output 1~16: For 8-bit input sources: 650,000 pixels'),
    pixelsPerPortHighBit: ds(320_000, 'MCTRL4K V1.2.2 Output 1~16: For 10-bit/12-bit input sources: 320,000 pixels'),
    totalPixelCapacity: ds(8_800_000, 'MCTRL4K V1.2.2: For DP/HDMI input, the maximum loading capacity is 8,800,000 pixels'),
    maxCanvasPx: { w: 7680, h: 7680 },
    videoInputs: [
      { connector: 'HDMI', cableClass: 'hdmi', count: 1, maxFormat: { resX: 4096, resY: 2160, refreshHz: 60 }, note: 'HDMI 2.0, 8-bit; 10/12-bit RGB 4:4:4 max 3840×1080@60Hz' },
      { connector: 'DisplayPort', cableClass: 'displayport', count: 1, maxFormat: { resX: 4096, resY: 2160, refreshHz: 60 }, note: 'DP 1.2, 8-bit; 10/12-bit RGB 4:4:4 max 3840×1080@60Hz' },
      { connector: 'DVI', cableClass: 'other', count: 2, maxFormat: { resX: 3840, resY: 1080, refreshHz: 60 }, note: 'Dual-link DVI, 8-bit' },
    ],
    dataPortLinkMaxM: GBE_COPPER_100M,
    trunkFiberMaxM: ds(300, 'NovaStar MCTRL4K product page: OPT dual-mode (850 nm) transmission distance 300 m (single-mode 1310 nm: 10 km)'),
  },
  'brompton-tessera-sx40': {
    id: 'brompton-tessera-sx40',
    category: 'led-processor',
    role: 'processor',
    brand: 'Brompton Technology',
    model: 'Tessera SX40 4K LED Processor (with Tessera XD distribution)',
    skus: ['SX40'],
    aliases: ['Tessera SX40', 'Brompton SX40'],
    status: 'active',
    ports: [
      { connector: 'HDMI 2.0b', direction: 'in', count: 1, signal: 'video', max: '4096×2160 (23.98–250 Hz)' },
      { connector: '12G-SDI (BNC) + re-clocked thru', direction: 'in', count: 1, signal: 'video', max: '4096×2160@60Hz 10-bit 4:2:2' },
      { connector: 'Tessera 10G etherCON Cat6A / opticalCON DUO', direction: 'out', count: 4, signal: 'data', max: '9,000,000 px @ 36 bpp 60 Hz (total)' },
      { connector: 'Bi/Tri-level sync BNC', direction: 'in', count: 1, signal: 'sync' },
      { connector: 'DMX 5-pin XLR in/thru', direction: 'in', count: 1, signal: 'control' },
    ],
    powerW: { value: null, provenance: 'datasheet', sourceRef: 'SX40 Data Sheet Feb2025: 100–240 V AC, 1.2–0.6 A (no wattage stated)' },
    prices: [],
    specSources: [
      { url: BROMPTON_SX40_PDF, kind: 'datasheet', checkedAt: VERIFIED_AT },
      { url: BROMPTON_XD_PDF, kind: 'datasheet', checkedAt: VERIFIED_AT },
    ],
    provenance: 'manufacturer-verified',
    sourceRef: 'Brompton Tessera SX40 LED Processor Data Sheet (© 2025) + Tessera XD Data Sheet (© 2026)',
    notes:
      'Weight 7.50 kg unboxed; 2U. Data ports modelled as 4 trunks × 1 Tessera XD × 10 × 1G outputs (no XD daisy-chain). Panels must carry Brompton receiver cards (R2/R2+ for HDR/Extended Bit Depth).',
    dataPortCount: 40,
    pixelsPerPort: ds(525_000, 'Tessera XD Data Sheet: Each 1G output is capable of 525K pixels at 8bpc, 60Hz'),
    pixelsPerPortHighBit: dv(420_000, 'XD: capacity scales with bit depth — 525K × 8/10 bpc (Brompton calculator not opened)'),
    totalPixelCapacity: ds(9_000_000, 'SX40 Data Sheet: Supports nominally 9 million pixels at 36 bits per pixel @ 60Hz'),
    maxCanvasPx: { w: 4096, h: 2160 },
    videoInputs: [
      { connector: 'HDMI', cableClass: 'hdmi', count: 1, maxFormat: { resX: 4096, resY: 2160, refreshHz: 60 }, note: 'HDMI 2.0b 18 Gbps; up to 250 Hz at reduced resolution' },
      { connector: 'SDI', cableClass: 'sdi', count: 1, maxFormat: { resX: 4096, resY: 2160, refreshHz: 60, chroma: '422' }, note: '12G-SDI ST-2082 2SI, 10-bit 4:2:2' },
    ],
    dataPortLinkMaxM: GBE_COPPER_100M,
    distributionUnitId: 'brompton-tessera-xd',
    distributionPortsPerUnit: 10,
    trunkCopperMaxM: ds(60, 'SX40/XD Data Sheet: Requires Cat6A cable (up to 60m) or Cat5e cable (upto 30m)'),
    trunkFiberMaxM: ds(2000, 'SX40/XD Data Sheet: 1310nm 9/125um single-mode fibre (up to 2KM)'),
  },
  'brompton-tessera-xd': {
    id: 'brompton-tessera-xd',
    category: 'led-processor',
    role: 'distribution-unit',
    brand: 'Brompton Technology',
    model: 'Tessera XD 10G Data Distribution Unit',
    skus: ['XD'],
    aliases: ['Tessera XD', 'Brompton XD'],
    status: 'active',
    ports: [
      { connector: 'Tessera 10G etherCON Cat6A / opticalCON DUO in', direction: 'in', count: 2, signal: 'data' },
      { connector: 'Tessera 10G thru', direction: 'out', count: 1, signal: 'data' },
      { connector: 'Tessera 1G etherCON', direction: 'out', count: 10, signal: 'data', max: '525K px @ 8bpc 60 Hz' },
      { connector: 'powerCON TRUE1 in/thru', direction: 'bidir', count: 1, signal: 'power', max: '16 A thru' },
    ],
    powerW: { value: null, provenance: 'datasheet', sourceRef: 'XD Data Sheet: 100–240 V AC, 0.4–0.2 A (no wattage stated)' },
    prices: [],
    specSources: [{ url: BROMPTON_XD_PDF, kind: 'datasheet', checkedAt: VERIFIED_AT }],
    provenance: 'manufacturer-verified',
    sourceRef: 'Brompton Tessera XD Distribution Unit Data Sheet (© 2026)',
    notes: 'Weight 3.7 kg unboxed; 2U / truss mount (M12 half-coupler holes). Up to five additional XDs daisy-chained on shared bandwidth.',
    dataPortCount: 10,
    pixelsPerPort: ds(525_000, 'XD Data Sheet: Each 1G output is capable of 525K pixels at 8bpc, 60Hz'),
    pixelsPerPortHighBit: dv(420_000, 'XD: capacity scales with bit depth — 525K × 8/10 bpc'),
    totalPixelCapacity: dv(5_250_000, '10 outputs × 525K (system capacity is bounded by the SX40)'),
    maxCanvasPx: { w: 4096, h: 2160 },
    videoInputs: [],
    dataPortLinkMaxM: GBE_COPPER_100M,
    trunkCopperMaxM: ds(60, 'XD Data Sheet: Requires Cat6A cable (up to 60m) or Cat5e cable (upto 30m)'),
    trunkFiberMaxM: ds(2000, 'XD Data Sheet: single-mode fibre (up to 2KM)'),
  },
};

export const DEFAULT_LED_PROCESSOR_ID = 'novastar-mctrl4k';

const genericCable = (
  id: string,
  model: string,
  cableClass: CableSpec['cableClass'],
  signal: CableSpec['signal'],
  connector: string,
  maxLengthM: ProvenancedValue<number>,
  note: string,
): CableSpec => ({
  id,
  category: 'cable',
  cableClass,
  brand: 'Generic',
  model,
  status: 'active',
  signal,
  connectorA: connector,
  connectorB: connector,
  maxLengthM,
  bandwidthNote: note,
  activeOrOptical: false,
  ports: [],
  prices: [],
  specSources: [],
  provenance: 'estimated',
  sourceRef: 'Planning placeholder — brand/model to be chosen by the LED vendor (belum diverifikasi)',
});

/** Generic LED-system cables used by the BOM (estimated; no single verified product). */
export const LED_SYSTEM_CABLE_CATALOG: Record<string, CableSpec> = {
  'cable-led-cat6-ethercon-homerun': genericCable(
    'cable-led-cat6-ethercon-homerun',
    'Cat6 U/FTP etherCON data home-run (processor/XD port → first cabinet)',
    'lan',
    'data',
    'etherCON RJ45',
    GBE_COPPER_100M,
    '1 Gb/s LED data; length per run from the LED plan',
  ),
  'cable-led-cat6-ethercon-jumper': genericCable(
    'cable-led-cat6-ethercon-jumper',
    'Cat6 etherCON cabinet-to-cabinet data jumper',
    'lan',
    'data',
    'etherCON RJ45',
    GBE_COPPER_100M,
    'Short link between adjacent cabinets on the same data port',
  ),
  'cable-led-cat6a-ethercon-trunk': genericCable(
    'cable-led-cat6a-ethercon-trunk',
    'Cat6A etherCON 10G trunk (Tessera SX40 → XD)',
    'lan',
    'data',
    'etherCON Cat6A',
    ds(60, 'SX40/XD Data Sheet: Requires Cat6A cable (up to 60m)'),
    '10GBASE-T Tessera trunk',
  ),
  'cable-led-powercon-true1-feeder': genericCable(
    'cable-led-powercon-true1-feeder',
    'H07RN-F 3G2.5 mains feeder → powerCON TRUE1 (distro → first cabinet)',
    'power',
    'power',
    'powerCON TRUE1',
    est(25, 'estimated: typical feeder length; voltage-drop not computed'),
    'One feeder per power chain / MCB circuit',
  ),
  'cable-led-powercon-true1-link': genericCable(
    'cable-led-powercon-true1-link',
    'powerCON TRUE1 cabinet-to-cabinet power link',
    'power',
    'power',
    'powerCON TRUE1',
    est(1.5, 'estimated: cabinet link length'),
    'Daisy-chain link; chain current limited by connector rating and MCB',
  ),
};
