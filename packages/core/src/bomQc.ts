import { getProjectorSpec } from './catalog';
import { measureHead } from './optics';
import { computeEquipmentInventory } from './equipment';
import type { ProjectorHead, ProjectorSpec, ThrowTelemetry, VeldLuxProject } from './types';
import type { EquipmentInventory } from './equipment';

/**
 * A04 slice 4 — BOM QC lens clearance & setup feasibility cross-check (pure core).
 *
 * Cross-checks the approved rig against the verified catalog: for every
 * projector head, the head's configured `throwRatio` must land inside the
 * spec's published `throwRatioMin..throwRatioMax` window (Out-of-Range),
 * and its measureHead clearance state (Clearance-Blocked) is surfaced
 * verbatim from F-07 telemetry. Every value stays within the existing
 * contracts — nothing invented, nothing measured; all outputs are
 * planning estimates (estimated:catalog / estimated:simulation) and any
 * catalog-free head is reported as Unknown rather than zero-faked.
 */

export interface BomQcLine {
  headId: string;
  label: string;
  /** Catalog spec reference, 'Unknown (unresolved-spec)' when not in catalog. */
  spec: string;
  lens: string;
  /** Configured throw ratio (1:1 meters), from the head itself. */
  throwRatio: number;
  /** Published window, null when spec unresolved. */
  throwRange: { min: number; max: number } | null;
  /** ok | out-of-range | Clearance-Blocked | Clearance-Ok */
  status: 'ok' | 'out-of-range' | 'Clearance-Blocked' | 'Clearance-Ok';
  notes: string;
}

export interface BomQcReport {
  lines: BomQcLine[];
  okCount: number;
  issueCount: number;
  /** Explicit limits statement so numbers are never mistaken for measured. */
  disclaimer: string;
  inventory: EquipmentInventory;
}

const DISCLAIMER =
  'All lens and clearance figures are planning estimates derived from the in-repo catalog and simulation telemetry. No value here is a measured field result.';

export function computeBomQc(
  heads: ProjectorHead[],
  venue: VeldLuxProject['venue'],
  ambientLux = 0,
): BomQcReport {
  const lines: BomQcLine[] = [];

  for (const head of heads) {
    const spec: ProjectorSpec | undefined = PROJECTOR_CATALOG_SAFE(head.specId);
    const tel: ThrowTelemetry = measureHead(head, venue, ambientLux);

    let status: BomQcLine['status'] = 'ok';
    const notes: string[] = [];

    if (spec) {
      const inRange =
        head.throwRatio >= spec.throwRatioMin - 0.005 &&
        head.throwRatio <= spec.throwRatioMax + 0.005;
      if (!inRange) {
        status = 'out-of-range';
        notes.push(
          `Configured throw ${head.throwRatio.toFixed(2)} outside ${spec.throwRatioMin}–${spec.throwRatioMax}`,
        );
      }
    } else {
      status = 'out-of-range';
      notes.push('unresolved-spec');
    }

    // F-07 telemetry: verbatim clearance state (ok / blocked / out-of-spec).
    if (tel.clearance === 'blocked') {
      status = 'Clearance-Blocked';
      notes.push('Clearance-Blocked');
    } else if (tel.clearance === 'ok' && status === 'ok') {
      status = 'Clearance-Ok';
    } else if (tel.clearance === 'out-of-spec') {
      status = 'out-of-range';
    }
    if (tel.clearanceNote) notes.push(tel.clearanceNote);

    lines.push({
      headId: head.id,
      label: head.name,
      spec: spec ? `${spec.brand} ${spec.model}` : 'Unknown (unresolved-spec)',
      lens: spec?.lens ?? 'Unknown',
      throwRatio: head.throwRatio,
      throwRange: spec ? { min: spec.throwRatioMin, max: spec.throwRatioMax } : null,
      status,
      notes: notes.length > 0 ? notes.join('; ') : 'N/A',
    });
  }

  const okCount = lines.filter((l) => l.status === 'ok' || l.status === 'Clearance-Ok').length;
  const issueCount = lines.length - okCount;

  return {
    lines,
    okCount,
    issueCount,
    disclaimer: DISCLAIMER,
    inventory: computeEquipmentInventory([], heads),
  };
}

// local helper so unresolved spec never throws and never invents data
function PROJECTOR_CATALOG_SAFE(specId: string): ProjectorSpec | undefined {
  try {
    const s = getProjectorSpec(specId);
    // getProjectorSpec falls back to a default spec for unknown ids; detect that.
    return s && s.id === specId ? s : undefined;
  } catch {
    return undefined;
  }
}
