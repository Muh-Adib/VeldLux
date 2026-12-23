import { CABLE_CATALOG } from './catalogs/infrastructure';
import { VERIFIED_CABLE_CATALOG } from './catalogs/signalPath';
import type {
  CableClass,
  CableReachRule,
  CableSpec,
  ProvenancedValue,
  Vec3,
  VideoFormatSpec,
} from './types';

/**
 * Cable reach & ampacity rules (pure core).
 *
 * A reach rule says "rated for format F up to L metres" (datasheet tier). A requested format
 * is covered by every tier whose payload (resX·resY·Hz·chroma factor) is >= its own payload.
 * The usable length is the longest covering tier. When the matching tier is not an exact
 * datasheet tier (e.g. WUXGA60 on a 1080p/4K table) the result is marked `derived`.
 */

const CHROMA_FACTOR: Record<NonNullable<VideoFormatSpec['chroma']>, number> = {
  '444': 1,
  '422': 2 / 3,
  '420': 0.5,
};

export interface ReachRuleSource {
  reachRules?: CableReachRule[];
  maxLengthM?: ProvenancedValue<number>;
  cableClass?: CableClass;
}

export interface CableReachResult {
  /** False when the format exceeds every rated tier (e.g. 8K60 on an 18 Gbps cable). */
  covered: boolean;
  maxLengthM: number | null;
  /** `datasheet` = exact published tier, `derived` = covered by a higher tier, `none` = no tiers (generic max length only). */
  provenance: 'datasheet' | 'derived' | 'none';
  ruleLabel?: string;
  sourceRef?: string;
  /** Chroma assumed when the format did not state it. */
  assumedChroma?: VideoFormatSpec['chroma'];
}

export function defaultChromaForClass(cableClass?: CableClass): NonNullable<VideoFormatSpec['chroma']> {
  return cableClass === 'sdi' ? '422' : '444';
}

export function videoFormatPayload(format: VideoFormatSpec, fallbackChroma: NonNullable<VideoFormatSpec['chroma']> = '444'): number {
  const chroma = format.chroma ?? fallbackChroma;
  return Math.max(0, format.resX) * Math.max(0, format.resY) * Math.max(0, format.refreshHz) * CHROMA_FACTOR[chroma];
}

export function formatLabel(format: VideoFormatSpec): string {
  return `${format.resX}×${format.resY}@${format.refreshHz}Hz${format.chroma ? ` ${format.chroma.split('').join(':')}` : ''}`;
}

function connectorMatches(ruleConnector: string | undefined, connector: string | undefined): boolean {
  if (!connector) return ruleConnector === undefined;
  if (!ruleConnector) return false;
  const a = ruleConnector.toLowerCase();
  const b = connector.toLowerCase();
  return a === b || b.includes(a) || a.includes(b);
}

/**
 * Resolves the datasheet-backed maximum run length for `format` over a cable or a device port.
 * Pass `connector` to evaluate device-side rules (only rules with a matching `connector`).
 */
export function resolveCableReach(
  source: ReachRuleSource,
  format: VideoFormatSpec,
  opts: { connector?: string } = {},
): CableReachResult {
  const rules = (source.reachRules ?? []).filter((r) => connectorMatches(r.connector, opts.connector));
  if (rules.length === 0) {
    return { covered: true, maxLengthM: opts.connector ? null : (source.maxLengthM?.value ?? null), provenance: 'none' };
  }
  const fallback = defaultChromaForClass(source.cableClass ?? (opts.connector?.toLowerCase().includes('sdi') ? 'sdi' : undefined));
  const assumedChroma = format.chroma ? undefined : fallback;
  const need = videoFormatPayload(format, fallback);
  const covering = rules.filter(
    (r) => r.maxLengthM.value !== null && videoFormatPayload(r.format, fallback) >= need * (1 - 1e-9),
  );
  if (covering.length === 0) {
    return { covered: false, maxLengthM: null, provenance: 'derived', assumedChroma };
  }
  const best = covering.reduce((a, b) => ((b.maxLengthM.value ?? 0) > (a.maxLengthM.value ?? 0) ? b : a));
  const fmtChroma = format.chroma ?? fallback;
  const exact =
    best.format.resX === format.resX &&
    best.format.resY === format.resY &&
    best.format.refreshHz === format.refreshHz &&
    (best.format.chroma ?? fallback) === fmtChroma;
  return {
    covered: true,
    maxLengthM: best.maxLengthM.value,
    provenance: exact ? 'datasheet' : 'derived',
    ruleLabel: best.label,
    sourceRef: best.maxLengthM.sourceRef,
    assumedChroma,
  };
}

export interface VideoCableRunPlan {
  status: 'ok' | 'extender-required';
  cableSpecId?: string;
  maxLengthM?: number;
  provenance?: CableReachResult['provenance'];
  message: string;
}

/**
 * Picks the shortest-adequate verified cable (passive preferred over active) for a video run,
 * or reports that an HDBaseT / optical-fiber extender is required.
 */
export function planVideoCableRun(input: {
  lengthM: number;
  format: VideoFormatSpec;
  cableClass?: CableClass;
  catalog?: Record<string, CableSpec>;
}): VideoCableRunPlan {
  const cls = input.cableClass ?? 'hdmi';
  const catalog = input.catalog ?? VERIFIED_CABLE_CATALOG;
  const candidates = Object.values(catalog)
    .filter((c) => c.cableClass === cls && c.signal === 'video' && (c.reachRules?.length ?? 0) > 0)
    .map((c) => ({ c, reach: resolveCableReach(c, input.format) }))
    .filter((x) => x.reach.covered && x.reach.maxLengthM !== null && x.reach.maxLengthM >= input.lengthM)
    .sort(
      (a, b) =>
        Number(a.c.activeOrOptical) - Number(b.c.activeOrOptical) ||
        (a.reach.maxLengthM ?? 0) - (b.reach.maxLengthM ?? 0) ||
        a.c.id.localeCompare(b.c.id),
    );
  const pick = candidates[0];
  if (pick) {
    return {
      status: 'ok',
      cableSpecId: pick.c.id,
      maxLengthM: pick.reach.maxLengthM ?? undefined,
      provenance: pick.reach.provenance,
      message: `${pick.c.brand} ${pick.c.model} rated ${formatLabel(input.format)} up to ${pick.reach.maxLengthM} m (${pick.reach.provenance}).`,
    };
  }
  const hint =
    input.lengthM <= 100
      ? 'use an HDBaseT extender pair over CAT6/6a/7 (Atlona AT-HDR-EX-100CEA: 4K60 4:4:4 ≤100 m) or an optical fiber TX/RX'
      : 'use an optical fiber TX/RX extender pair (e.g. Lightware HDMI20-OPTC) or SDVoE over fiber';
  return {
    status: 'extender-required',
    message: `No verified ${cls.toUpperCase()} cable is rated for ${formatLabel(input.format)} over ${input.lengthM.toFixed(1)} m — ${hint}.`,
  };
}

/** Orthogonal (Manhattan) truss/wall routing estimate shared by the rig synthesizer and placement checks. */
export function estimateCableRunM(a: Vec3, b: Vec3, slackFactor = 1.2, serviceLoopM = 1.5): number {
  const raw = (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z)) * slackFactor + serviceLoopM;
  return Math.round(raw * 10) / 10;
}

export interface PowerConnectorCheck {
  ok: boolean;
  specId: string;
  ratedCurrentA: number | null;
  loadCurrentA: number;
  message: string;
}

/** Compares a load (W at V, power factor) against a connector's datasheet rated current. */
export function checkPowerConnectorCapacity(
  specId: string,
  loadW: number,
  voltageV: number,
  opts: { powerFactor?: number; catalog?: Record<string, CableSpec> } = {},
): PowerConnectorCheck {
  const spec = (opts.catalog ?? CABLE_CATALOG)[specId];
  const pf = Math.max(0.1, Math.min(1, opts.powerFactor ?? 1));
  const loadCurrentA = Math.round((Math.max(0, loadW) / (Math.max(1, voltageV) * pf)) * 100) / 100;
  const rated = spec?.ratedCurrentA?.value ?? null;
  if (!spec || rated === null) {
    return {
      ok: false,
      specId,
      ratedCurrentA: null,
      loadCurrentA,
      message: `Connector "${specId}" has no verified rated current — cannot validate ${loadW} W load.`,
    };
  }
  const ok = loadCurrentA <= rated;
  return {
    ok,
    specId,
    ratedCurrentA: rated,
    loadCurrentA,
    message: ok
      ? `${spec.brand} ${spec.model}: ${loadCurrentA} A ≤ ${rated} A rated.`
      : `${spec.brand} ${spec.model}: ${loadCurrentA} A exceeds ${rated} A rated current (${loadW} W @ ${voltageV} V).`,
  };
}
