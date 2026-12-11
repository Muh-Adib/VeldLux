import type { CornerPinWarp, PriceQuote, ProjectorHead, ProjectorSpec, Vec2 } from './types';

export const DEFAULT_PROJECTOR_SPEC_ID = 'epson-eb-l630su' as const;
export const DEFAULT_NADIR_PROJECTOR_SPEC_ID = 'epson-eb-pu1007b-elplu03s' as const;

export function normalizeModelToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Verified real-manufacturer projector & lens catalog.
 * Every optical & digital adjustment value comes from official published datasheets.
 */
export const PROJECTOR_CATALOG: Record<string, ProjectorSpec> = {
  'viewsonic-lsd400hd-st': {
    id: 'viewsonic-lsd400hd-st',
    brand: 'ViewSonic',
    model: 'LSD400HD-ST',
    lens: 'Fixed Short-Throw (0.50:1)',
    lumens: 4000,
    centerLumens: 4800,
    resX: 1920,
    resY: 1080,
    aspectRatioLabel: '16:9',
    technology: 'DLP (0.65" DMD, Sealed IP6X)',
    lightSource: 'Laser Phosphor',
    lightSourceLifeHours: 30000,
    throwRatioMin: 0.5,
    throwRatioMax: 0.5,
    lensType: 'fixed',
    opticalZoom: 1.0,
    focalLengthMmRange: null,
    fNumberRange: null,
    vShiftMinPct: 0,
    vShiftMaxPct: 0,
    hShiftMaxPct: 0,
    projectionOffsetPct: 132,
    nativeVOffsetPct: 66,
    keystoneVMaxDeg: 15,
    keystoneHMaxDeg: 15,
    has4CornerAdjustment: true,
    hasGridWarping: false,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [40, 300],
    throwDistance100InchM: [1.1, 1.1],
    powerWatts: 143,
    nativeContrast: 3000000,
    dimensionsMm: [286, 216, 129],
    weightKg: 3.1,
    priceIdr: 25300000,
    ipRating: 'IP6X (Optical Engine)',
    connectivity: ['2x HDMI 2.0', 'RJ45 LAN', 'RS232', 'USB-A Power'],
    provenance: 'user-provided',
    sourceRef: 'ViewSonic LSD400HD-ST Datasheet & Comparison PDF (2026-12-08)',
    notes:
      '4000 ANSI (4800 Center) lm, 1080p fixed 0.50:1 ST, 132% (±10%) fixed projection offset, H/V Keystone ±15°, 4-Corner adjustment, Digital Zoom 0.8x–2.0x + Digital Image Shift.',
  },
  'viewsonic-lsc600wu-st': {
    id: 'viewsonic-lsc600wu-st',
    brand: 'ViewSonic',
    model: 'LSC600WU-ST',
    lens: 'Fixed Short-Throw (0.44:1)',
    lumens: 6000,
    centerLumens: 6500,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD (3 × 0.64" MLA)',
    lightSource: 'Laser Phosphor',
    lightSourceLifeHours: 30000,
    throwRatioMin: 0.44,
    throwRatioMax: 0.44,
    lensType: 'fixed',
    opticalZoom: 1.0,
    focalLengthMmRange: null,
    fNumberRange: null,
    vShiftMinPct: 0,
    vShiftMaxPct: 0,
    hShiftMaxPct: 0,
    projectionOffsetPct: 98,
    nativeVOffsetPct: 49,
    keystoneVMaxDeg: 15,
    keystoneHMaxDeg: 15,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 4.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [55, 180],
    throwDistance100InchM: [0.95, 0.95],
    powerWatts: 335,
    nativeContrast: 3000000,
    dimensionsMm: [405, 358, 137],
    weightKg: 8.0,
    priceIdr: 75000000,
    connectivity: ['2x HDMI 1.4', 'VGA', 'RJ45 LAN', 'RS232', 'USB-A Power'],
    provenance: 'user-provided',
    sourceRef: 'ViewSonic LSC600WU-ST Datasheet & Comparison PDF (2026-12-08)',
    notes:
      '6000 ANSI (6500 Center) lm, WUXGA fixed 0.44:1 ST, 98% (±5%) fixed projection offset (no mechanical lens shift), H/V Keystone ±15°, 4-Corner & Warping, Digital Zoom 0.8x–4.0x, rated 55"–180".',
  },
  'viewsonic-lsc601wu': {
    id: 'viewsonic-lsc601wu',
    brand: 'ViewSonic',
    model: 'LSC601WU',
    lens: '1.6× Standard Zoom (1.08–1.76:1)',
    lumens: 6000,
    centerLumens: 6500,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD (3 × 0.64" MLA)',
    lightSource: 'Laser Phosphor',
    lightSourceLifeHours: 30000,
    throwRatioMin: 1.08,
    throwRatioMax: 1.76,
    lensType: 'fixed',
    opticalZoom: 1.6,
    focalLengthMmRange: null,
    fNumberRange: null,
    vShiftMinPct: 0,
    vShiftMaxPct: 45,
    hShiftMaxPct: 21,
    keystoneVMaxDeg: 30,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 4.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [30, 300],
    throwDistance100InchM: [2.33, 3.79],
    powerWatts: 330,
    nativeContrast: 3000000,
    dimensionsMm: [405, 358, 137],
    weightKg: 7.9,
    priceIdr: 66800000,
    connectivity: ['2x HDMI 1.4', 'HDBaseT', 'VGA', 'RJ45 LAN', 'RS232', 'USB-A Power'],
    provenance: 'user-provided',
    sourceRef: 'ViewSonic LSC601WU Datasheet & Comparison PDF (2026-12-08)',
    notes:
      '6000 ANSI (6500 Center) lm, WUXGA 1.08–1.76:1 1.6x optical zoom, manual optical shift V +0..+45% / H ±21%, H/V Keystone ±30°, 4-Corner adjustment, Digital Zoom 0.8x–4.0x.',
  },
  'epson-eb-l630su': {
    id: 'epson-eb-l630su',
    brand: 'Epson',
    model: 'EB-L630SU',
    lens: 'Built-in Short-Throw (0.80–1.07:1)',
    lumens: 6000,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 0.8,
    throwRatioMax: 1.07,
    lensType: 'fixed',
    opticalZoom: 1.35,
    vShiftMaxPct: 50,
    hShiftMaxPct: 20,
    keystoneVMaxDeg: 30,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 1.35],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 15,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [60, 200],
    powerWatts: 345,
    nativeContrast: 2500000,
    notes:
      'Optical shift V ±50% / H ±20%, H/V Keystone ±30°, Epson Quick Corner (4-Corner) & Point/Arc Correction, Digital Zoom 1.0–1.35x.',
  },
  'epson-eb-l630u': {
    id: 'epson-eb-l630u',
    brand: 'Epson',
    model: 'EB-L630U',
    lens: 'Standard Zoom (1.35–2.20:1)',
    lumens: 6200,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 1.35,
    throwRatioMax: 2.2,
    lensType: 'fixed',
    opticalZoom: 1.6,
    vShiftMaxPct: 50,
    hShiftMaxPct: 20,
    keystoneVMaxDeg: 30,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 1.6],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 15,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [50, 500],
    powerWatts: 345,
    nativeContrast: 2500000,
    notes:
      'Longer throw WUXGA laser (1.35–2.20:1, 1.6x optical zoom), optical shift V ±50% / H ±20%, H/V Keystone ±30°, Quick Corner (4-Corner) & Arc Correction.',
  },
  'epson-eb-pu1007b-elplu03s': {
    id: 'epson-eb-pu1007b-elplu03s',
    brand: 'Epson',
    model: 'EB-PU1007B',
    lens: 'ELPLU03S Short-Throw (0.48–0.57:1)',
    lumens: 7000,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 0.48,
    throwRatioMax: 0.57,
    lensType: 'interchangeable',
    opticalZoom: 1.2,
    vShiftMaxPct: 67,
    hShiftMaxPct: 30,
    keystoneVMaxDeg: 45,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [80, 500],
    powerWatts: 431,
    nativeContrast: 2500000,
    notes:
      'Powered ELPLU03S short-throw lens (V ±67% / H ±30%), Keystone V ±45° / H ±30°, Quick Corner (4-Corner) & Point/Curved Correction.',
  },
  'epson-eb-pu1008b-elplx01s': {
    id: 'epson-eb-pu1008b-elplx01s',
    brand: 'Epson',
    model: 'EB-PU1008B',
    lens: 'ELPLX01S Ultra-Short-Throw (0.35:1)',
    lumens: 8500,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 0.35,
    throwRatioMax: 0.35,
    lensType: 'interchangeable',
    opticalZoom: 1.0,
    vShiftMinPct: 0,
    vShiftMaxPct: 17,
    hShiftMaxPct: 10,
    projectionOffsetPct: 0,
    nativeVOffsetPct: 0,
    keystoneVMaxDeg: 45,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [100, 1000],
    powerWatts: 535,
    nativeContrast: 2500000,
    notes:
      'Zero-offset UST periscope lens (0.35:1, optical shift V +0..+17% / H ±10%), Keystone V ±45° / H ±30°, Quick Corner & Point Warping.',
  },
  'epson-eb-pu2010b-elplu04': {
    id: 'epson-eb-pu2010b-elplu04',
    brand: 'Epson',
    model: 'EB-PU2010B',
    lens: 'ELPLU04 Short-Throw (0.64–0.77:1)',
    lumens: 10000,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 0.64,
    throwRatioMax: 0.77,
    lensType: 'interchangeable',
    opticalZoom: 1.2,
    vShiftMaxPct: 60,
    hShiftMaxPct: 18,
    keystoneVMaxDeg: 45,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [60, 1000],
    powerWatts: 535,
    nativeContrast: 2500000,
    notes:
      'Compact 10K WUXGA + ELPLU04 (powered shift V ±60% / H ±18%), Keystone V ±45° / H ±30°, Quick Corner & Geometry Assist.',
  },
  'panasonic-pt-rz990-et-dle060': {
    id: 'panasonic-pt-rz990-et-dle060',
    brand: 'Panasonic',
    model: 'PT-RZ990',
    lens: 'ET-DLE060 Short-Throw Zoom (0.60–0.80:1)',
    lumens: 9400,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '1-Chip DLP Laser',
    throwRatioMin: 0.6,
    throwRatioMax: 0.8,
    lensType: 'interchangeable',
    opticalZoom: 1.33,
    vShiftMaxPct: 50,
    hShiftMaxPct: 16,
    keystoneVMaxDeg: 16,
    keystoneHMaxDeg: 10,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [50, 600],
    powerWatts: 690,
    nativeContrast: 10000,
    notes:
      'Powered shift V ±50% / H ±16% with ET-DLE060, Keystone V ±16° / H ±10° (up to ±45°/±40° with Free Grid), 4-Corner & 17×17 Geometric Adjustment.',
  },
  'panasonic-pt-rq25k-et-d3lew60': {
    id: 'panasonic-pt-rq25k-et-d3lew60',
    brand: 'Panasonic',
    model: 'PT-RQ25K',
    lens: 'ET-D3LEW60 Short-Throw (0.70–0.91:1)',
    lumens: 20000,
    resX: 3840,
    resY: 2400,
    aspectRatioLabel: '16:10',
    technology: '3-Chip DLP 4K+ Laser',
    throwRatioMin: 0.7,
    throwRatioMax: 0.91,
    lensType: 'interchangeable',
    opticalZoom: 1.3,
    vShiftMaxPct: 59,
    hShiftMaxPct: 29,
    keystoneVMaxDeg: 40,
    keystoneHMaxDeg: 40,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [70, 1000],
    powerWatts: 1350,
    nativeContrast: 25000,
    notes:
      '3-Chip DLP 4K+ flagship, powered shift V ±59% / H ±29%, Keystone ±40°, 4-Corner & Free Grid Warping.',
  },
  'barco-g62-w11-g-lens-065': {
    id: 'barco-g62-w11-g-lens-065',
    brand: 'Barco',
    model: 'G62-W11',
    lens: 'G-Lens 0.65–0.75:1',
    lumens: 11000,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '1-Chip DLP Laser',
    throwRatioMin: 0.65,
    throwRatioMax: 0.75,
    lensType: 'interchangeable',
    opticalZoom: 1.15,
    vShiftMaxPct: 50,
    hShiftMaxPct: 15,
    keystoneVMaxDeg: 30,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    powerWatts: 760,
    nativeContrast: 3000,
    notes:
      'Motorized optical shift V ±50% / H ±15%, H/V Keystone ±30°, Barco PToolset 4-Corner & Multi-Point Warp/Blend.',
  },
  'christie-dwu880-gs-ust': {
    id: 'christie-dwu880-gs-ust',
    brand: 'Christie',
    model: 'DWU880-GS',
    lens: '0.75–0.95:1 Zoom',
    lumens: 8500,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '1-Chip DLP Laser',
    throwRatioMin: 0.75,
    throwRatioMax: 0.95,
    lensType: 'interchangeable',
    opticalZoom: 1.26,
    vShiftMaxPct: 50,
    hShiftMaxPct: 15,
    keystoneVMaxDeg: 30,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    powerWatts: 560,
    nativeContrast: 4000000,
    notes:
      'Motorized optical shift V ±50% / H ±15%, H/V Keystone ±30°, dedicated 4-Corner Geometry & Christie Twist™ warping.',
  },
  'custom-free-lens': {
    id: 'custom-free-lens',
    brand: 'Custom',
    model: 'Free-Lens Optical Simulator',
    lens: 'Unconstrained Zoom (0.20–8.00:1)',
    lumens: 7000,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    throwRatioMin: 0.2,
    throwRatioMax: 8.0,
    opticalZoom: 40.0,
    vShiftMaxPct: 100,
    hShiftMaxPct: 100,
    keystoneVMaxDeg: 45,
    keystoneHMaxDeg: 45,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.5, 4.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 50,
    powerWatts: 450,
    nativeContrast: 10000,
    notes: 'Unconstrained optical + digital simulator for legacy .flx.json imports and exploratory optical sizing.',
  },
  // ── Extended verified catalog (official datasheets) ─────────────────────
  'epson-eb-l770u': {
    id: 'epson-eb-l770u',
    brand: 'Epson',
    model: 'EB-L770U',
    lens: 'Standard Zoom (1.57–2.49:1)',
    lumens: 7000,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 1.57,
    throwRatioMax: 2.49,
    lensType: 'fixed',
    opticalZoom: 1.6,
    vShiftMaxPct: 50,
    hShiftMaxPct: 22,
    keystoneVMaxDeg: 30,
    keystoneHMaxDeg: 30,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 1.6],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 15,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [50, 500],
    powerWatts: 379,
    nativeContrast: 2500000,
    notes: 'WUXGA 7000-lm laser; optical shift V ±50% / H ±22%, H/V Keystone ±30°, Quick Corner (4-Corner) & Arc Correction.',
  },
  'panasonic-pt-vmz51': {
    id: 'panasonic-pt-vmz51',
    brand: 'Panasonic',
    model: 'PT-VMZ51',
    lens: 'Built-in Short Throw (0.84–1.24:1)',
    lumens: 5200,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3LCD Laser',
    throwRatioMin: 0.84,
    throwRatioMax: 1.24,
    lensType: 'fixed',
    opticalZoom: 1.48,
    vShiftMinPct: 0,
    vShiftMaxPct: 44,
    hShiftMaxPct: 20,
    keystoneVMaxDeg: 25,
    keystoneHMaxDeg: 35,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    screenSizeDiagInchRange: [30, 300],
    powerWatts: 340,
    nativeContrast: 3000000,
    notes:
      'Compact WUXGA laser; manual optical shift V +0..+44% / H ±20%, Keystone V ±25° / H ±35°, 4-Corner & 6-Point Correction, Digital Zoom Extender.',
  },
  'christie-captiva-dhd107-gs': {
    id: 'christie-captiva-dhd107-gs',
    brand: 'Christie',
    model: 'Captiva DHD107-GS',
    lens: 'Built-in Ultra Short Throw (0.36:1 fixed)',
    lumens: 4300,
    resX: 1920,
    resY: 1080,
    aspectRatioLabel: '16:9',
    technology: '1-Chip DLP Laser',
    throwRatioMin: 0.36,
    throwRatioMax: 0.36,
    lensType: 'fixed',
    opticalZoom: 1.0,
    vShiftMinPct: 0,
    vShiftMaxPct: 0,
    hShiftMaxPct: 0,
    projectionOffsetPct: 110,
    nativeVOffsetPct: 55,
    keystoneVMaxDeg: 15,
    keystoneHMaxDeg: 15,
    has4CornerAdjustment: true,
    hasGridWarping: false,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 15,
    ecoLumensPct: 70,
    powerWatts: 425,
    nativeContrast: 500000,
    notes:
      'Fixed 0.36:1 UST (110% fixed vertical offset, no mechanical shift), H/V Keystone ±15°, 4-Corner adjustment & Digital Zoom 0.8x–2.0x.',
  },
  'barco-udx-w26-lens-045': {
    id: 'barco-udx-w26-lens-045',
    brand: 'Barco',
    model: 'UDX-W26 + UDX-0.45',
    lens: 'UDX-0.45 Ultra Short (0.45–0.56:1)',
    lumens: 25500,
    resX: 1920,
    resY: 1200,
    aspectRatioLabel: '16:10',
    technology: '3-Chip DLP Barco Pulse',
    throwRatioMin: 0.45,
    throwRatioMax: 0.56,
    lensType: 'interchangeable',
    opticalZoom: 1.24,
    vShiftMaxPct: 15,
    hShiftMaxPct: 15,
    keystoneVMaxDeg: 40,
    keystoneHMaxDeg: 40,
    has4CornerAdjustment: true,
    hasGridWarping: true,
    digitalZoomRange: [0.8, 2.0],
    hasDigitalImageShift: true,
    digitalShiftMaxPct: 20,
    ecoLumensPct: 70,
    powerWatts: 1400,
    nativeContrast: 2000000,
    notes: 'High-output 25.5K-lm laser with Barco Pulse real-time 4-Corner, H/V Keystone ±40°, and 3D Warping.',
  },
};

export interface ResolvedProjectorSpec {
  spec: ProjectorSpec;
  resolved: boolean;
  requestedSpecId: string;
  warning?: string;
}

/**
 * Resolves a projector spec without silently masking unknown spec IDs.
 * Callers receive `resolved: false` and an explicit warning when falling back.
 */
export function resolveProjectorSpec(specId: string): ResolvedProjectorSpec {
  const trimmed = (specId || '').trim();
  const found = trimmed ? PROJECTOR_CATALOG[trimmed] : undefined;
  if (found) {
    return {
      spec: found,
      resolved: true,
      requestedSpecId: trimmed,
    };
  }
  return {
    spec: PROJECTOR_CATALOG[DEFAULT_PROJECTOR_SPEC_ID],
    resolved: false,
    requestedSpecId: specId,
    warning: `Unresolved projector spec "${specId}" — using fallback baseline "${DEFAULT_PROJECTOR_SPEC_ID}" (${PROJECTOR_CATALOG[DEFAULT_PROJECTOR_SPEC_ID].brand} ${PROJECTOR_CATALOG[DEFAULT_PROJECTOR_SPEC_ID].model}).`,
  };
}

export function getProjectorSpec(specId: string): ProjectorSpec {
  return resolveProjectorSpec(specId).spec;
}

export function derivePrimaryIdrPrice(prices?: PriceQuote[]): number | undefined {
  if (!prices || prices.length === 0) return undefined;
  const idrAmounts = prices
    .filter((p) => p.currency === 'IDR' && Number.isFinite(p.amount) && p.amount > 0)
    .map((p) => p.amount)
    .sort((a, b) => a - b);
  if (idrAmounts.length === 0) return undefined;
  const mid = Math.floor(idrAmounts.length / 2);
  return idrAmounts.length % 2 === 1
    ? idrAmounts[mid]
    : Math.round((idrAmounts[mid - 1]! + idrAmounts[mid]!) / 2);
}

export interface PriceSummaryResult {
  hasIdrQuotes: boolean;
  quoteCount: number;
  idrMin: number | null;
  idrMedian: number | null;
  idrMax: number | null;
  foreignQuotesCount: number;
  spreadPct: number | null;
  hasWideSpread: boolean;
  hasStaleQuotes: boolean;
  label: string;
}

export function summarizePriceQuotes(
  prices?: PriceQuote[],
  nowDate: Date = new Date('2026-12-11T00:00:00Z'),
): PriceSummaryResult {
  const list = prices ?? [];
  if (list.length === 0) {
    return {
      hasIdrQuotes: false,
      quoteCount: 0,
      idrMin: null,
      idrMedian: null,
      idrMax: null,
      foreignQuotesCount: 0,
      spreadPct: null,
      hasWideSpread: false,
      hasStaleQuotes: false,
      label: 'Harga belum terverifikasi',
    };
  }

  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const hasStaleQuotes = list.some((q) => {
    const t = Date.parse(q.checkedAt);
    return Number.isFinite(t) && nowDate.getTime() - t > thirtyDaysMs;
  });

  const idrQuotes = list
    .filter((q) => q.currency === 'IDR' && Number.isFinite(q.amount) && q.amount > 0)
    .map((q) => q.amount)
    .sort((a, b) => a - b);
  const foreignQuotesCount = list.length - idrQuotes.length;

  if (idrQuotes.length === 0) {
    return {
      hasIdrQuotes: false,
      quoteCount: list.length,
      idrMin: null,
      idrMedian: null,
      idrMax: null,
      foreignQuotesCount,
      spreadPct: null,
      hasWideSpread: false,
      hasStaleQuotes,
      label: 'Harga IDR belum ditemukan',
    };
  }

  const idrMin = idrQuotes[0]!;
  const idrMax = idrQuotes[idrQuotes.length - 1]!;
  const mid = Math.floor(idrQuotes.length / 2);
  const idrMedian =
    idrQuotes.length % 2 === 1
      ? idrQuotes[mid]!
      : Math.round((idrQuotes[mid - 1]! + idrQuotes[mid]!) / 2);
  const spreadPct = idrMin > 0 ? Math.round(((idrMax - idrMin) / idrMin) * 1000) / 10 : 0;

  return {
    hasIdrQuotes: true,
    quoteCount: list.length,
    idrMin,
    idrMedian,
    idrMax,
    foreignQuotesCount,
    spreadPct,
    hasWideSpread: spreadPct > 25,
    hasStaleQuotes,
    label:
      idrMin === idrMax
        ? `Rp${idrMedian.toLocaleString('id-ID')}`
        : `Rp${idrMin.toLocaleString('id-ID')}–Rp${idrMax.toLocaleString('id-ID')} (median Rp${idrMedian.toLocaleString('id-ID')})`,
  };
}

export function matchCatalogSpecByModelAndThrow(
  modelHint: string,
  throwRatio: number,
  isNadir: boolean,
): ProjectorSpec {
  const normHint = normalizeModelToken(modelHint);
  const candidates = Object.values(PROJECTOR_CATALOG).filter((s) => s.id !== 'custom-free-lens');

  const matchesHint = (s: ProjectorSpec): boolean => {
    if (!normHint) return false;
    const tokens = [
      s.id,
      s.model,
      `${s.brand}${s.model}`,
      ...(s.skus ?? []),
      ...(s.aliases ?? []),
    ].map(normalizeModelToken);
    return tokens.some((t) => t.length > 0 && (normHint.includes(t) || t.includes(normHint)));
  };

  for (const s of candidates) {
    if (matchesHint(s) && throwRatio >= s.throwRatioMin - 0.02 && throwRatio <= s.throwRatioMax + 0.02) {
      return s;
    }
  }

  const byHintRelaxed = candidates.find(matchesHint);
  if (
    byHintRelaxed &&
    throwRatio >= byHintRelaxed.throwRatioMin - 0.05 &&
    throwRatio <= byHintRelaxed.throwRatioMax + 0.05
  ) {
    return byHintRelaxed;
  }

  // Optical throw fit without hardcoded slug substrings: prefer interchangeable lenses for overhead/nadir rigs
  const withinThrow = candidates.filter(
    (s) => throwRatio >= s.throwRatioMin - 0.01 && throwRatio <= s.throwRatioMax + 0.01,
  );
  if (withinThrow.length > 0) {
    const preferred = withinThrow.find((s) =>
      isNadir ? s.lensType === 'interchangeable' && s.vShiftMaxPct >= 50 : s.vShiftMaxPct >= 20,
    );
    return preferred ?? withinThrow[0]!;
  }

  return PROJECTOR_CATALOG['custom-free-lens'];
}

/**
 * Hydrates a partial or updated ProjectorHead with authoritative catalog defaults
 * so UI, Optical solvers, and MCP never duplicate spec lookup logic.
 */
export function hydrateProjectorHead(
  partial: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'name' | 'groupId' | 'position'>,
): ProjectorHead {
  const mountMode = partial.mountMode ?? ((partial.pitchDeg ?? 0) <= -80 ? 'nadir' : 'wall');
  const defaultSpecId =
    mountMode === 'nadir' ? DEFAULT_NADIR_PROJECTOR_SPEC_ID : DEFAULT_PROJECTOR_SPEC_ID;
  const requestedSpecId = partial.specId ?? defaultSpecId;
  const resolvedResult = resolveProjectorSpec(requestedSpecId);
  const spec = resolvedResult.spec;
  const throwRatio = partial.throwRatio ?? spec.throwRatioMin;

  return {
    id: partial.id,
    name: partial.name,
    specId: resolvedResult.resolved ? spec.id : requestedSpecId,
    groupId: partial.groupId,
    sectorId: partial.sectorId,
    power: partial.power ?? true,
    beamPreview: partial.beamPreview ?? true,
    locked: partial.locked ?? false,
    lockedAxes: partial.lockedAxes,
    position: { ...partial.position },
    mountMode,
    mountOrientation: partial.mountOrientation,
    powerMode: partial.powerMode,
    pitchDeg: mountMode === 'nadir' ? -90 : (partial.pitchDeg ?? 0),
    yawDeg: partial.yawDeg ?? 0,
    rollDeg: partial.isPortrait ? 90 : (partial.rollDeg ?? 0),
    isPortrait: partial.isPortrait ?? false,
    throwRatio,
    vShiftPct:
      partial.vShiftPct ??
      (mountMode === 'nadir'
        ? 0
        : Math.max(spec.vShiftMinPct ?? -spec.vShiftMaxPct, Math.min(spec.vShiftMaxPct ?? 50, -50))),
    hShiftPct: partial.hShiftPct ?? 0,
    keystoneVDeg: partial.keystoneVDeg ?? 0,
    keystoneHDeg: partial.keystoneHDeg ?? 0,
    digitalZoom: partial.digitalZoom ?? 1,
    digitalShiftHPct: partial.digitalShiftHPct ?? 0,
    digitalShiftVPct: partial.digitalShiftVPct ?? 0,
    lumens: partial.lumens ?? spec.lumens,
    brightnessFactorPct: partial.brightnessFactorPct ?? 100,
    stackCount: partial.stackCount ?? 1,
    resX: partial.resX ?? spec.resX,
    resY: partial.resY ?? spec.resY,
    patternOverlay: partial.patternOverlay ?? 'none',
    cornerPin: partial.cornerPin ?? {
      enabled: false,
      nw: { u: 0, v: 1 },
      ne: { u: 1, v: 1 },
      se: { u: 1, v: 0 },
      sw: { u: 0, v: 0 },
    },
    slice: partial.slice,
    customMediaUrl: partial.customMediaUrl,
    mediaMode: partial.mediaMode,
    mediaName: partial.mediaName,
    mediaKind: partial.mediaKind,
    fitMode: partial.fitMode,
    targetSurface: partial.targetSurface,
    independentBackup: partial.independentBackup,
    masks: partial.masks ?? [],
    // F-07 slice 1 (review P1): hydrate must carry the per-head minimum throw
    // clearance through persist/import/UPSERT paths — dropping it silently
    // reverted configured clearance values back to the 1.5 m default.
    minThrowClearanceM: partial.minThrowClearanceM,
  };
}

export function validateHeadAgainstSpec(
  specId: string,
  throwRatio: number,
  vShiftPct: number,
  hShiftPct: number,
  beamDimsM?: { beamWidthM: number; beamHeightM: number },
  digitalOpts?: {
    keystoneVDeg?: number;
    keystoneHDeg?: number;
    digitalZoom?: number;
    digitalShiftHPct?: number;
    digitalShiftVPct?: number;
  },
): { valid: boolean; issues: string[] } {
  const spec = PROJECTOR_CATALOG[specId];
  if (!spec || spec.id === 'custom-free-lens') return { valid: true, issues: [] };
  const issues: string[] = [];
  if (throwRatio < spec.throwRatioMin - 0.005 || throwRatio > spec.throwRatioMax + 0.005) {
    issues.push(
      `Throw Ratio ${throwRatio.toFixed(2)} outside ${spec.brand} ${spec.model} (${spec.throwRatioMin}–${spec.throwRatioMax})`,
    );
  }
  const minV = spec.vShiftMinPct ?? -spec.vShiftMaxPct;
  if (vShiftPct < minV - 0.5 || vShiftPct > spec.vShiftMaxPct + 0.5) {
    issues.push(`V-Shift ${vShiftPct}% outside ${spec.brand} ${spec.model} (${minV}%..+${spec.vShiftMaxPct}%)`);
  }
  if (Math.abs(hShiftPct) > spec.hShiftMaxPct + 0.5) {
    issues.push(`H-Shift ${hShiftPct}% exceeds ±${spec.hShiftMaxPct}%`);
  }
  if (beamDimsM && spec.screenSizeDiagInchRange) {
    const diagM = Math.hypot(beamDimsM.beamWidthM, beamDimsM.beamHeightM);
    const diagInch = diagM * 39.3700787;
    const [minIn, maxIn] = spec.screenSizeDiagInchRange;
    if (diagInch < minIn - 1 || diagInch > maxIn + 1) {
      issues.push(
        `Image diagonal ${Math.round(diagInch)}" outside ${spec.brand} ${spec.model} rated range (${minIn}–${maxIn}")`,
      );
    }
  }
  if (digitalOpts) {
    const kv = digitalOpts.keystoneVDeg ?? 0;
    const kh = digitalOpts.keystoneHDeg ?? 0;
    const dz = digitalOpts.digitalZoom ?? 1;
    if (spec.keystoneVMaxDeg !== undefined && Math.abs(kv) > spec.keystoneVMaxDeg + 0.25) {
      issues.push(`Digital V-Keystone ${kv}° exceeds ${spec.brand} ${spec.model} (±${spec.keystoneVMaxDeg}°)`);
    }
    if (spec.keystoneHMaxDeg !== undefined && Math.abs(kh) > spec.keystoneHMaxDeg + 0.25) {
      issues.push(`Digital H-Keystone ${kh}° exceeds ${spec.brand} ${spec.model} (±${spec.keystoneHMaxDeg}°)`);
    }
    if (spec.digitalZoomRange) {
      const [minDz, maxDz] = spec.digitalZoomRange;
      if (dz < minDz - 0.01 || dz > maxDz + 0.01) {
        issues.push(`Digital Zoom ${dz.toFixed(2)}× outside ${spec.brand} ${spec.model} (${minDz}×–${maxDz}×)`);
      }
    }
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Returns total effective optical vertical shift (%) including fixed manufacturer base offset
 * (`nativeVOffsetPct`) and asymmetric shift inversion when `mountOrientation` is `'ceiling-inverted'` or `'tabletop'`.
 */
export function effectiveHeadVShiftPct(
  head: Pick<ProjectorHead, 'specId' | 'vShiftPct' | 'mountOrientation'>,
): number {
  const spec = PROJECTOR_CATALOG[head.specId];
  const nativeOff = spec?.nativeVOffsetPct ?? 0;
  const rawShift = head.vShiftPct ?? 0;
  // On asymmetric upright-only optical shift lenses (vShiftMinPct >= 0, e.g. ViewSonic LSC601WU +0..+45%,
  // Panasonic PT-VMZ51 +0..+44%, Epson ELPLX01S +0..+17%), mounting the chassis upside-down on a ceiling
  // physically flips the positive shift knob downward (-0..-45%) in room coordinates!
  const isAsymmetricPositive = Boolean(
    spec && (spec.vShiftMinPct ?? -spec.vShiftMaxPct) >= 0 && spec.vShiftMaxPct > 0,
  );
  const orientedShift =
    head.mountOrientation === 'ceiling-inverted' && isAsymmetricPositive ? -rawShift : rawShift;
  const mountDelta =
    head.mountOrientation === 'ceiling-inverted'
      ? -nativeOff
      : head.mountOrientation === 'tabletop'
        ? nativeOff
        : 0;
  return orientedShift + mountDelta;
}

/**
 * Composes a projector's Digital Adjustments (`keystoneVDeg`, `keystoneHDeg`, `digitalZoom < 1.0` shrink,
 * `digitalShiftHPct`/`digitalShiftVPct` raster shift, and manual `4-Corner` `cornerPin`) into a single
 * active `[0..1]^2` panel `CornerPinWarp` quad consumed identically by the WebGL shader, 3D frustum rays,
 * and CPU photometric solver!
 */
export function resolveEffectiveCornerPin(
  head: Pick<
    ProjectorHead,
    'cornerPin' | 'keystoneVDeg' | 'keystoneHDeg' | 'digitalZoom' | 'digitalShiftHPct' | 'digitalShiftVPct'
  >,
): CornerPinWarp {
  const cp = head.cornerPin;
  const baseSw: Vec2 = cp?.enabled ? cp.sw : { u: 0, v: 0 };
  const baseSe: Vec2 = cp?.enabled ? cp.se : { u: 1, v: 0 };
  const baseNe: Vec2 = cp?.enabled ? cp.ne : { u: 1, v: 1 };
  const baseNw: Vec2 = cp?.enabled ? cp.nw : { u: 0, v: 1 };

  const kv = head.keystoneVDeg ?? 0;
  const kh = head.keystoneHDeg ?? 0;
  const dz = head.digitalZoom ?? 1;
  const dsh = (head.digitalShiftHPct ?? 0) / 100;
  const dsv = (head.digitalShiftVPct ?? 0) / 100;

  const hasRasterShrink = dz < 0.9999;
  const hasRasterShift = dz <= 1.0001 && (Math.abs(dsh) > 1e-4 || Math.abs(dsv) > 1e-4);
  const hasKeystone = Math.abs(kv) > 1e-4 || Math.abs(kh) > 1e-4;
  const enabled = Boolean(cp?.enabled) || hasKeystone || hasRasterShrink || hasRasterShift;

  if (!enabled) {
    return {
      enabled: false,
      sw: { u: 0, v: 0 },
      se: { u: 1, v: 0 },
      ne: { u: 1, v: 1 },
      nw: { u: 0, v: 1 },
    };
  }

  // Canonical digital corners in [0..1]^2 before composing with base 4-corner quad
  const cSw = { s: 0, t: 0 };
  const cSe = { s: 1, t: 0 };
  const cNe = { s: 1, t: 1 };
  const cNw = { s: 0, t: 1 };

  // Digital Vertical Keystone: pinches top edge (kv > 0) or bottom edge (kv < 0)
  if (Math.abs(kv) > 1e-4) {
    const pinchV = Math.min(0.42, Math.abs(Math.tan((kv * Math.PI) / 180)) * 0.45);
    if (kv > 0) {
      cNw.s += pinchV;
      cNe.s -= pinchV;
    } else {
      cSw.s += pinchV;
      cSe.s -= pinchV;
    }
  }

  // Digital Horizontal Keystone: pinches right edge (kh > 0) or left edge (kh < 0)
  if (Math.abs(kh) > 1e-4) {
    const pinchH = Math.min(0.42, Math.abs(Math.tan((kh * Math.PI) / 180)) * 0.45);
    if (kh > 0) {
      cSe.t += pinchH;
      cNe.t -= pinchH;
    } else {
      cSw.t += pinchH;
      cNw.t -= pinchH;
    }
  }

  // Digital Shrink (dz < 1.0) + Digital Raster Shift (when dz <= 1.0)
  const scale = hasRasterShrink ? Math.max(0.5, dz) : 1.0;
  const shiftS = hasRasterShift ? dsh : 0;
  const shiftT = hasRasterShift ? dsv : 0;

  const mapPt = (pt: { s: number; t: number }): Vec2 => {
    const s = 0.5 + (pt.s - 0.5) * scale + shiftS;
    const t = 0.5 + (pt.t - 0.5) * scale + shiftT;
    const uBot = (1 - s) * baseSw.u + s * baseSe.u;
    const vBot = (1 - s) * baseSw.v + s * baseSe.v;
    const uTop = (1 - s) * baseNw.u + s * baseNe.u;
    const vTop = (1 - s) * baseNw.v + s * baseNe.v;
    return {
      u: Math.round(((1 - t) * uBot + t * uTop) * 10000) / 10000,
      v: Math.round(((1 - t) * vBot + t * vTop) * 10000) / 10000,
    };
  };

  return {
    enabled: true,
    sw: mapPt(cSw),
    se: mapPt(cSe),
    ne: mapPt(cNe),
    nw: mapPt(cNw),
  };
}

/**
 * Resolves sampled texture UV window (`uMin, uMax, vMin, vMax`), combining SharedCanvas group slicing
 * with Digital Content Magnification (`digitalZoom > 1.0`) and Digital Pan (`digitalShiftHPct`/`digitalShiftVPct`).
 */
export function resolveEffectiveUvWindow(
  head: Pick<ProjectorHead, 'slice' | 'digitalZoom' | 'digitalShiftHPct' | 'digitalShiftVPct'>,
  isGrouped: boolean,
): { uMin: number; uMax: number; vMin: number; vMax: number } {
  const sl = isGrouped ? head.slice : undefined;
  const u0 = sl?.uMin ?? 0.0;
  const u1 = sl?.uMax ?? 1.0;
  const v0 = sl?.vMin ?? 0.0;
  const v1 = sl?.vMax ?? 1.0;

  const dz = head.digitalZoom ?? 1.0;
  if (dz <= 1.0001) {
    return { uMin: u0, uMax: u1, vMin: v0, vMax: v1 };
  }

  const baseSpanU = Math.max(1e-4, u1 - u0);
  const baseSpanV = Math.max(1e-4, v1 - v0);
  const spanU = baseSpanU / dz;
  const spanV = baseSpanV / dz;
  const panU = ((head.digitalShiftHPct ?? 0) / 100) * baseSpanU * 0.5;
  const panV = ((head.digitalShiftVPct ?? 0) / 100) * baseSpanV * 0.5;
  const cu = Math.max(u0 + spanU * 0.5, Math.min(u1 - spanU * 0.5, (u0 + u1) * 0.5 + panU));
  const cv = Math.max(v0 + spanV * 0.5, Math.min(v1 - spanV * 0.5, (v0 + v1) * 0.5 + panV));

  return {
    uMin: cu - spanU * 0.5,
    uMax: cu + spanU * 0.5,
    vMin: cv - spanV * 0.5,
    vMax: cv + spanV * 0.5,
  };
}

/**
 * Returns effective luminous flux (lm) for a single ProjectorHead accounting for
 * per-head `powerMode` (`normal=100%`, `eco=70%`, `custom=brightnessFactorPct`), dimmer %, and stackCount.
 */
export function effectiveHeadLumens(
  head: Pick<ProjectorHead, 'specId' | 'lumens' | 'powerMode' | 'brightnessFactorPct' | 'stackCount'>,
): number {
  const spec = PROJECTOR_CATALOG[head.specId];
  const stack = Math.max(1, head.stackCount ?? 1);
  const dimmer = Math.max(0, Math.min(100, head.brightnessFactorPct ?? 100)) / 100;
  if (head.powerMode === 'eco') {
    const ecoFrac = (spec?.ecoLumensPct ?? 70) / 100;
    return Math.round(Math.max(0, head.lumens * ecoFrac * dimmer * stack));
  }
  return Math.round(Math.max(0, head.lumens * dimmer * stack));
}

export interface KeystonePixelRetentionResult {
  retentionPct: number;
  effectiveResX: number;
  effectiveResY: number;
  warning?: string;
}

/**
 * C9: Quantifies effective raster pixel retention after digital keystone, shrink, or 4-corner warp
 * using the shoelace area ratio of the warped quad in `[0..1]^2`.
 */
export function computeKeystonePixelRetention(
  head: Pick<
    ProjectorHead,
    'resX' | 'resY' | 'cornerPin' | 'keystoneVDeg' | 'keystoneHDeg' | 'digitalZoom' | 'digitalShiftHPct' | 'digitalShiftVPct'
  >,
): KeystonePixelRetentionResult {
  const baseW = Math.max(1, head.resX);
  const baseH = Math.max(1, head.resY);
  const quad = resolveEffectiveCornerPin(head);
  if (!quad.enabled) {
    return {
      retentionPct: 100,
      effectiveResX: baseW,
      effectiveResY: baseH,
    };
  }

  const pts = [quad.sw, quad.se, quad.ne, quad.nw];
  let cross = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    cross += a.u * b.v - b.u * a.v;
  }
  const area = Math.max(0.05, Math.min(1, Math.abs(cross) * 0.5));
  const linearScale = Math.sqrt(area);
  const retentionPct = Math.round(area * 1000) / 10;
  const effectiveResX = Math.max(64, Math.round(baseW * linearScale));
  const effectiveResY = Math.max(64, Math.round(baseH * linearScale));

  return {
    retentionPct,
    effectiveResX,
    effectiveResY,
    warning:
      retentionPct < 85
        ? `Digital warp/keystone retains only ${retentionPct}% of raster pixels (${effectiveResX}×${effectiveResY} effective from ${baseW}×${baseH}). Prefer physical optical shift/mount alignment.`
        : undefined,
  };
}
