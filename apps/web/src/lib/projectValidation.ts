/**
 * Snapshot validation for F-04 project persistence.
 *
 * Pure functions — no browser APIs — so they run in `bun test` without a DOM.
 * A saved snapshot is only handed to `onOpenProject` after it passes
 * `validateProjectSnapshot`, preventing malformed `veldlux-projects` v1
 * records from crashing the studio on load.
 */

export interface SnapshotValidationResult {
  ok: boolean;
  reason?: string;
}

const MAX_NAME_LENGTH = 500;

/**
 * F-04: single shared name gate for EVERY code path that writes a project
 * name (records, snapshot.name, rename, Save As). Keeps persisted snapshots
 * loadable — an overlong name would otherwise make loadProject fail-closed
 * 'corrupt' and lock the user out of their own project.
 */
export function validateProjectName(name: unknown): string | null {
  if (typeof name !== 'string') return 'name must be a string';
  if (name.trim().length === 0) return 'name must not be blank';
  if (name.length > MAX_NAME_LENGTH) return `name exceeds ${MAX_NAME_LENGTH} chars`;
  return null;
}

/**
 * Structural validation of a deserialized project snapshot.
 * veldlux-projects v1 stored raw JSON with no schema gate; every legacy
 * record must pass through this check on upgrade.
 *
 * Distinguishes two failure classes (senior-review P1 #2):
 * - `legacyMissingField`: a VALID-legacy record missing an optional field the
 *   v2 loader can safely synthesize (e.g. blank/missing name). Fixable.
 * - `corrupt`: structural type violations (wrong types, non-object shapes)
 *   that cannot be repaired safely. Fail-closed — never handed to the studio.
 */
export function validateProjectSnapshot(snapshot: unknown): SnapshotValidationResult & {
  fixable?: 'missing-name';
} {
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { ok: false, reason: 'snapshot must be a JSON object', fixable: undefined };
  }
  const s = snapshot as Record<string, unknown>;
  if (s.groups !== undefined && !Array.isArray(s.groups)) {
    return { ok: false, reason: 'snapshot.groups must be an array', fixable: undefined };
  }
  if (s.projectors !== undefined && !Array.isArray(s.projectors)) {
    return { ok: false, reason: 'snapshot.projectors must be an array', fixable: undefined };
  }
  // P1 (storage-integrity review): the studio render (runQcAudit) and asset
  // rehydration dereference groups/projectors/venue unconditionally, so a
  // snapshot missing them — or containing null/undefined/non-object elements —
  // passed the old optional checks and then blank-screened the app AFTER the
  // active project had already been replaced. These shapes are corruption,
  // not legacy-tolerable: fail closed BEFORE the studio ever sees them.
  if (s.groups === undefined || s.projectors === undefined) {
    return {
      ok: false,
      reason: 'snapshot.groups and snapshot.projectors are required (pre-v1 record)',
      fixable: undefined,
    };
  }
  for (const [field, arr] of [['groups', s.groups], ['projectors', s.projectors]] as const) {
    for (let i = 0; i < (arr as unknown[]).length; i++) {
      const el = (arr as unknown[])[i];
      if (el === null || typeof el !== 'object' || Array.isArray(el)) {
        return {
          ok: false,
          reason: `snapshot.${field}[${i}] must be an object`,
          fixable: undefined,
        };
      }
    }
  }
  if (
    s.venue !== undefined &&
    (s.venue === null || typeof s.venue !== 'object' || Array.isArray(s.venue))
  ) {
    return { ok: false, reason: 'snapshot.venue must be an object', fixable: undefined };
  }
  // Name checks LAST so type corruption is never masked as a fixable name issue
  if (typeof s.name !== 'string') {
    // A record with no name field at all is legacy-tolerated (synthesizable);
    // a name of the WRONG TYPE is corruption.
    if (s.name === undefined) {
      return { ok: false, reason: 'snapshot.name missing (legacy)', fixable: 'missing-name' };
    }
    return { ok: false, reason: 'snapshot.name must be a string', fixable: undefined };
  }
  if (s.name.length > MAX_NAME_LENGTH) {
    return { ok: false, reason: `snapshot.name exceeds ${MAX_NAME_LENGTH} chars`, fixable: undefined };
  }
  if (s.name.trim().length === 0) {
    return { ok: false, reason: 'snapshot.name blank (legacy)', fixable: 'missing-name' };
  }
  return { ok: true };
}

/** Normalized name fallback for legacy records: derive from id or default. */
export function fallbackProjectName(snapshot: unknown, id: string): string {
  const s = snapshot as Record<string, unknown> | null;
  const name = s && typeof s.name === 'string' ? s.name.trim() : '';
  return name || `Project ${id.slice(0, 8)}`;
}
