import type { ProjectorSpec } from './types';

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
    notes: 'Ideal for cross-room wall projection with Pitch=0°, V-Shift=-48%..-50%.',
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
    notes: 'Zero-offset UST snorkel lens for tight ceilings (<3.0m).',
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
  },
};

export function getProjectorSpec(specId: string): ProjectorSpec {
  return PROJECTOR_CATALOG[specId] ?? PROJECTOR_CATALOG['epson-eb-l630su'];
}

export function validateHeadAgainstSpec(
  specId: string,
  throwRatio: number,
  vShiftPct: number,
  hShiftPct: number,
): { valid: boolean; issues: string[] } {
  const spec = PROJECTOR_CATALOG[specId];
  if (!spec) return { valid: true, issues: [] };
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
