import type { CornerPinWarp, EquipmentBase, PriceQuote, ProjectorHead, ProjectorSpec, Vec2 } from './types';
import { PROJECTOR_CATALOG } from './catalogs/projectors';

export { PROJECTOR_CATALOG };

/**
 * Resolves true AC mains electrical power draw (watts) for any equipment catalog spec.
 * Passive loudspeakers draw 0 W AC mains directly (powered by external amplifiers).
 */
export function resolveEquipmentMainsDrawW(
  spec?: EquipmentBase & { activePowered?: boolean },
): number | null {
  if (!spec) return null;
  if (spec.mainsDrawW && Number.isFinite(spec.mainsDrawW.max)) {
    return Math.max(0, spec.mainsDrawW.max);
  }
  if (spec.activePowered === false) return 0;
  return spec.powerW?.value ?? null;
}

export const DEFAULT_PROJECTOR_SPEC_ID = 'epson-eb-l630su' as const;
export const DEFAULT_NADIR_PROJECTOR_SPEC_ID = 'epson-eb-pu1007b-elplu03s' as const;

export function normalizeModelToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Projector catalog entries live in ./catalogs/projectors.ts (re-exported above for barrel compatibility).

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

/** Effective Indonesian VAT rate verified against PMK 131/2024 (effective 2025-01-01): 12% × DPP Nilai Lain (11/12) = 11% for non-luxury BKP. */
export const ID_EFFECTIVE_VAT_RATE_PCT = 11;
export const ID_VAT_REGULATION_REF =
  'PMK 131/2024 (effective 2025-01-01: 12% PPN on 11/12 DPP Nilai Lain = 11% effective for commercial AV hardware; verified 2026-12-11)';

function normalizeIdrQuoteAmount(
  q: PriceQuote,
  targetBasis: 'incl' | 'excl',
  defaultVatRatePct: number,
): number {
  const rate = (typeof q.vatRatePct === 'number' && Number.isFinite(q.vatRatePct) && q.vatRatePct >= 0
    ? q.vatRatePct
    : defaultVatRatePct) / 100;
  if (targetBasis === 'incl' && q.vatIncluded === false) {
    return Math.round(q.amount * (1 + rate));
  }
  if (targetBasis === 'excl' && q.vatIncluded === true) {
    return Math.round(q.amount / (1 + rate));
  }
  return Math.round(q.amount);
}

export function derivePrimaryIdrPrice(
  prices?: PriceQuote[],
  options: { targetVatBasis?: 'incl' | 'excl'; defaultVatRatePct?: number } = {},
): number | undefined {
  if (!prices || prices.length === 0) return undefined;
  const targetBasis = options.targetVatBasis ?? 'incl';
  const defaultRate = options.defaultVatRatePct ?? ID_EFFECTIVE_VAT_RATE_PCT;
  const idrAmounts = prices
    .filter((p) => p.currency === 'IDR' && Number.isFinite(p.amount) && p.amount > 0)
    .map((p) => normalizeIdrQuoteAmount(p, targetBasis, defaultRate))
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
  vatBasis: 'incl' | 'excl' | 'mixed' | 'unknown';
  vatRatePct: number;
  distinctSourceCount: number;
  singleSource: boolean;
  label: string;
}

export function summarizePriceQuotes(
  prices?: PriceQuote[],
  nowDate: Date = new Date('2026-12-11T00:00:00Z'),
  options: { targetVatBasis?: 'incl' | 'excl'; defaultVatRatePct?: number } = {},
): PriceSummaryResult {
  const targetBasis = options.targetVatBasis ?? 'incl';
  const defaultRate = options.defaultVatRatePct ?? ID_EFFECTIVE_VAT_RATE_PCT;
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
      vatBasis: 'unknown',
      vatRatePct: defaultRate,
      distinctSourceCount: 0,
      singleSource: false,
      label: 'Harga belum terverifikasi',
    };
  }

  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const hasStaleQuotes = list.some((q) => {
    const t = Date.parse(q.checkedAt);
    return Number.isFinite(t) && nowDate.getTime() - t > thirtyDaysMs;
  });

  const idrObjs = list.filter((q) => q.currency === 'IDR' && Number.isFinite(q.amount) && q.amount > 0);
  const idrQuotes = idrObjs
    .map((q) => normalizeIdrQuoteAmount(q, targetBasis, defaultRate))
    .sort((a, b) => a - b);
  const foreignQuotesCount = list.length - idrQuotes.length;
  const distinctSourceCount = new Set(
    idrObjs.map((q) => q.sourceName.trim().toLowerCase() || q.sourceUrl.trim().toLowerCase()),
  ).size;
  const singleSource = idrObjs.length > 0 && distinctSourceCount < 2;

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
      vatBasis: 'unknown',
      vatRatePct: defaultRate,
      distinctSourceCount: 0,
      singleSource: false,
      label: 'Harga IDR belum ditemukan',
    };
  }

  const knownVatFlags = idrObjs.map((q) => q.vatIncluded);
  const allKnownBool = knownVatFlags.every((v) => v === true || v === false);
  const anyKnownBool = knownVatFlags.some((v) => v === true || v === false);
  const vatBasis: PriceSummaryResult['vatBasis'] = allKnownBool
    ? targetBasis
    : anyKnownBool
      ? 'mixed'
      : 'unknown';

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
    vatBasis,
    vatRatePct: defaultRate,
    distinctSourceCount,
    singleSource,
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
    ...(partial.lensId !== undefined
      ? { lensId: partial.lensId }
      : spec.defaultLensId
        ? { lensId: spec.defaultLensId }
        : {}),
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
    ...(partial.hidden ? { hidden: true } : {}),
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

function clipPolygonToUnitSquare(poly: Vec2[]): Vec2[] {
  const clipEdge = (
    input: Vec2[],
    inside: (p: Vec2) => boolean,
    intersect: (a: Vec2, b: Vec2) => Vec2,
  ): Vec2[] => {
    if (input.length === 0) return [];
    const output: Vec2[] = [];
    for (let i = 0; i < input.length; i++) {
      const curr = input[i]!;
      const prev = input[(i + input.length - 1) % input.length]!;
      const currIn = inside(curr);
      const prevIn = inside(prev);
      if (currIn) {
        if (!prevIn) output.push(intersect(prev, curr));
        output.push(curr);
      } else if (prevIn) {
        output.push(intersect(prev, curr));
      }
    }
    return output;
  };

  const interpLineU = (uBound: number) => (a: Vec2, b: Vec2): Vec2 => {
    const du = b.u - a.u;
    if (Math.abs(du) < 1e-12) return { u: uBound, v: a.v };
    const t = (uBound - a.u) / du;
    return { u: uBound, v: a.v + t * (b.v - a.v) };
  };
  const interpLineV = (vBound: number) => (a: Vec2, b: Vec2): Vec2 => {
    const dv = b.v - a.v;
    if (Math.abs(dv) < 1e-12) return { u: a.u, v: vBound };
    const t = (vBound - a.v) / dv;
    return { u: a.u + t * (b.u - a.u), v: vBound };
  };

  let pts = clipEdge(poly, (p) => p.u >= 0, interpLineU(0));
  pts = clipEdge(pts, (p) => p.u <= 1, interpLineU(1));
  pts = clipEdge(pts, (p) => p.v >= 0, interpLineV(0));
  pts = clipEdge(pts, (p) => p.v <= 1, interpLineV(1));
  return pts;
}

/**
 * C9: Quantifies effective raster pixel retention after digital keystone, shrink, or 4-corner warp
 * using the shoelace area ratio of the Sutherland–Hodgman clipped quad in `[0..1]^2`.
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

  const clipped = clipPolygonToUnitSquare([quad.sw, quad.se, quad.ne, quad.nw]);
  let cross = 0;
  for (let i = 0; i < clipped.length; i++) {
    const a = clipped[i]!;
    const b = clipped[(i + 1) % clipped.length]!;
    cross += a.u * b.v - b.u * a.v;
  }
  const area = clipped.length >= 3 ? Math.max(0, Math.min(1, Math.abs(cross) * 0.5)) : 0;
  const linearScale = Math.sqrt(area);
  const retentionPct = Math.round(area * 1000) / 10;
  const effectiveResX = area > 0 ? Math.max(1, Math.round(baseW * linearScale)) : 0;
  const effectiveResY = area > 0 ? Math.max(1, Math.round(baseH * linearScale)) : 0;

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
