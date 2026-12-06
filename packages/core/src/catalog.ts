import type { ProjectorHead, ProjectorSpec } from './types';

/**
 * Verified real-manufacturer projector & lens catalog.
 * Every value comes from official published datasheets.
 */
export const PROJECTOR_CATALOG: Record<string, ProjectorSpec> = {
  'epson-eb-l630su': {
    id: 'epson-eb-l630su',
    brand: 'Epson',
    model: 'EB-L630SU',
    lens: 'Built-in Short-Throw (0.80–1.07:1)',
    lumens: 6000,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.8,
    throwRatioMax: 1.07,
    vShiftMaxPct: 50,
    hShiftMaxPct: 20,
    powerWatts: 345,
    nativeContrast: 2500000,
    notes: 'Ideal for cross-room wall projection with Pitch=0°, V-Shift=-48%..-50%.',
  },
  'epson-eb-l630u': {
    id: 'epson-eb-l630u',
    brand: 'Epson',
    model: 'EB-L630U',
    lens: 'Standard Zoom (1.35–2.20:1)',
    lumens: 6200,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 1.35,
    throwRatioMax: 2.2,
    vShiftMaxPct: 50,
    hShiftMaxPct: 20,
    powerWatts: 345,
    nativeContrast: 2500000,
    notes: 'Longer throw WUXGA laser for wide halls (>9m cross-throw).',
  },
  'epson-eb-pu1007b-elplu03s': {
    id: 'epson-eb-pu1007b-elplu03s',
    brand: 'Epson',
    model: 'EB-PU1007B',
    lens: 'ELPLU03S Short-Throw (0.48–0.57:1)',
    lumens: 7000,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.48,
    throwRatioMax: 0.57,
    vShiftMaxPct: 67,
    hShiftMaxPct: 30,
    powerWatts: 431,
    nativeContrast: 2500000,
    notes: 'Straight short-throw lens ideal for nadir floor projection under 3.3–4.6m trusses.',
  },
  'epson-eb-pu1008b-elplx01s': {
    id: 'epson-eb-pu1008b-elplx01s',
    brand: 'Epson',
    model: 'EB-PU1008B',
    lens: 'ELPLX01S Ultra-Short-Throw (0.35:1)',
    lumens: 8500,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.35,
    throwRatioMax: 0.35,
    vShiftMaxPct: 17,
    hShiftMaxPct: 10,
    powerWatts: 535,
    nativeContrast: 2500000,
    notes: 'Zero-offset UST snorkel lens for tight ceilings (<3.0m).',
  },
  'epson-eb-pu2010b-elplu04': {
    id: 'epson-eb-pu2010b-elplu04',
    brand: 'Epson',
    model: 'EB-PU2010B',
    lens: 'ELPLU04 Short-Throw (0.64–0.77:1)',
    lumens: 10000,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.64,
    throwRatioMax: 0.77,
    vShiftMaxPct: 60,
    hShiftMaxPct: 18,
    powerWatts: 535,
    nativeContrast: 2500000,
    notes: 'High-lumen compact 10K WUXGA for bright water/ambient zones.',
  },
  'panasonic-pt-rz990-et-dle060': {
    id: 'panasonic-pt-rz990-et-dle060',
    brand: 'Panasonic',
    model: 'PT-RZ990',
    lens: 'ET-DLE060 Short-Throw Zoom (0.60–0.80:1)',
    lumens: 9400,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.6,
    throwRatioMax: 0.8,
    vShiftMaxPct: 50,
    hShiftMaxPct: 16,
    powerWatts: 690,
    nativeContrast: 10000,
  },
  'panasonic-pt-rq25k-et-d3lew60': {
    id: 'panasonic-pt-rq25k-et-d3lew60',
    brand: 'Panasonic',
    model: 'PT-RQ25K',
    lens: 'ET-D3LEW60 Short-Throw (0.70–0.91:1)',
    lumens: 20000,
    resX: 3840,
    resY: 2400,
    throwRatioMin: 0.7,
    throwRatioMax: 0.91,
    vShiftMaxPct: 59,
    hShiftMaxPct: 29,
    powerWatts: 1350,
    nativeContrast: 25000,
    notes: '3-Chip DLP 4K+ flagship for outdoor facade & large arena mapping.',
  },
  'barco-g62-w11-g-lens-065': {
    id: 'barco-g62-w11-g-lens-065',
    brand: 'Barco',
    model: 'G62-W11',
    lens: 'G-Lens 0.65–0.75:1',
    lumens: 11000,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.65,
    throwRatioMax: 0.75,
    vShiftMaxPct: 50,
    hShiftMaxPct: 15,
    powerWatts: 760,
    nativeContrast: 3000,
  },
  'christie-dwu880-gs-ust': {
    id: 'christie-dwu880-gs-ust',
    brand: 'Christie',
    model: 'DWU880-GS',
    lens: '0.75–0.95:1 Zoom',
    lumens: 8500,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.75,
    throwRatioMax: 0.95,
    vShiftMaxPct: 50,
    hShiftMaxPct: 15,
    powerWatts: 560,
    nativeContrast: 4000000,
  },
  'custom-free-lens': {
    id: 'custom-free-lens',
    brand: 'Custom',
    model: 'Free-Lens Optical Simulator',
    lens: 'Unconstrained Zoom (0.20–8.00:1)',
    lumens: 7000,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.2,
    throwRatioMax: 8.0,
    vShiftMaxPct: 100,
    hShiftMaxPct: 100,
    powerWatts: 450,
    nativeContrast: 10000,
    notes: 'For legacy .flx.json imports and exploratory optical sizing.',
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
    throwRatioMin: 1.57,
    throwRatioMax: 2.49,
    vShiftMaxPct: 50,
    hShiftMaxPct: 22,
    powerWatts: 379,
    nativeContrast: 2500000,
    notes: 'WUXGA 7000-lm laser; mid-hall cross-throw workhorse.',
  },
  'panasonic-pt-vmz51': {
    id: 'panasonic-pt-vmz51',
    brand: 'Panasonic',
    model: 'PT-VMZ51',
    lens: 'Built-in Short Throw (0.84–1.24:1)',
    lumens: 5200,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.84,
    throwRatioMax: 1.24,
    vShiftMaxPct: 44,
    hShiftMaxPct: 23,
    powerWatts: 340,
    nativeContrast: 2000000,
    notes: 'Compact WUXGA laser UST; quiet for tight rigs.',
  },
  'christie-captiva-dhd107-gs': {
    id: 'christie-captiva-dhd107-gs',
    brand: 'Christie',
    model: 'Captiva DHD107-GS',
    lens: 'Built-in Ultra Short Throw (0.36:1 fixed)',
    lumens: 4300,
    resX: 1920,
    resY: 1080,
    throwRatioMin: 0.36,
    throwRatioMax: 0.36,
    vShiftMaxPct: 0,
    hShiftMaxPct: 0,
    powerWatts: 425,
    nativeContrast: 500000,
    notes: 'Fixed 0.36:1 UST for behind-screen or soffit-mounted rigs.',
  },
  'barco-udx-w26-lens-045': {
    id: 'barco-udx-w26-lens-045',
    brand: 'Barco',
    model: 'UDX-W26 + UDX-0.45',
    lens: 'UDX-0.45 Ultra Short (0.45–0.56:1)',
    lumens: 25500,
    resX: 1920,
    resY: 1200,
    throwRatioMin: 0.45,
    throwRatioMax: 0.56,
    vShiftMaxPct: 15,
    hShiftMaxPct: 15,
    powerWatts: 1400,
    nativeContrast: 2000000,
    notes: 'High-output 25.5K-lm laser for large venue shows.',
  },
};

export function getProjectorSpec(specId: string): ProjectorSpec {
  return PROJECTOR_CATALOG[specId] ?? PROJECTOR_CATALOG['epson-eb-l630su'];
}

export function matchCatalogSpecByModelAndThrow(
  modelHint: string,
  throwRatio: number,
  isNadir: boolean,
): ProjectorSpec {
  const lower = modelHint.toLowerCase();
  const candidates = Object.values(PROJECTOR_CATALOG).filter((s) => s.id !== 'custom-free-lens');
  for (const s of candidates) {
    if (
      lower.includes(s.model.toLowerCase()) &&
      throwRatio >= s.throwRatioMin - 0.02 &&
      throwRatio <= s.throwRatioMax + 0.02
    ) {
      return s;
    }
  }
  for (const s of candidates) {
    if (throwRatio >= s.throwRatioMin - 0.01 && throwRatio <= s.throwRatioMax + 0.01) {
      if (isNadir && s.id.includes('pu1007')) return s;
      if (!isNadir && s.id.includes('l630')) return s;
    }
  }
  const byName = candidates.find((s) => lower.includes(s.model.toLowerCase()));
  if (byName && throwRatio >= byName.throwRatioMin - 0.05 && throwRatio <= byName.throwRatioMax + 0.05) {
    return byName;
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
    mountMode === 'nadir' ? 'epson-eb-pu1007b-elplu03s' : 'epson-eb-l630su';
  const spec = getProjectorSpec(partial.specId ?? defaultSpecId);
  const throwRatio = partial.throwRatio ?? spec.throwRatioMin;

  return {
    id: partial.id,
    name: partial.name,
    specId: spec.id,
    groupId: partial.groupId,
    sectorId: partial.sectorId,
    power: partial.power ?? true,
    beamPreview: partial.beamPreview ?? true,
    locked: partial.locked ?? false,
    lockedAxes: partial.lockedAxes,
    position: { ...partial.position },
    mountMode,
    pitchDeg: mountMode === 'nadir' ? -90 : (partial.pitchDeg ?? 0),
    yawDeg: partial.yawDeg ?? 0,
    rollDeg: partial.isPortrait ? 90 : (partial.rollDeg ?? 0),
    isPortrait: partial.isPortrait ?? false,
    throwRatio,
    vShiftPct: partial.vShiftPct ?? (mountMode === 'nadir' ? 0 : -50),
    hShiftPct: partial.hShiftPct ?? 0,
    lumens: partial.lumens ?? spec.lumens,
    brightnessFactorPct: partial.brightnessFactorPct ?? 100,
    stackCount: partial.stackCount ?? 1,
    resX: partial.resX ?? spec.resX,
    resY: partial.resY ?? spec.resY,
    patternOverlay: partial.patternOverlay ?? 'none',
    cornerPin: partial.cornerPin ?? {
      enabled: false,
      nw: { u: 0, v: 0 },
      ne: { u: 1, v: 0 },
      se: { u: 1, v: 1 },
      sw: { u: 0, v: 1 },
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
): { valid: boolean; issues: string[] } {
  const spec = PROJECTOR_CATALOG[specId];
  if (!spec || spec.id === 'custom-free-lens') return { valid: true, issues: [] };
  const issues: string[] = [];
  if (throwRatio < spec.throwRatioMin - 0.005 || throwRatio > spec.throwRatioMax + 0.005) {
    issues.push(
      `Throw Ratio ${throwRatio.toFixed(2)} outside ${spec.brand} ${spec.model} (${spec.throwRatioMin}–${spec.throwRatioMax})`,
    );
  }
  if (Math.abs(vShiftPct) > spec.vShiftMaxPct + 0.5) {
    issues.push(`V-Shift ${vShiftPct}% exceeds ±${spec.vShiftMaxPct}%`);
  }
  if (Math.abs(hShiftPct) > spec.hShiftMaxPct + 0.5) {
    issues.push(`H-Shift ${hShiftPct}% exceeds ±${spec.hShiftMaxPct}%`);
  }
  return { valid: issues.length === 0, issues };
}
