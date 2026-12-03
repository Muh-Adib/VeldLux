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
 * Structural validation of a deserialized project snapshot.
 * veldlux-projects v1 stored raw JSON with no schema gate; every legacy
 * record must pass through this check on upgrade.
 */
export function validateProjectSnapshot(snapshot: unknown): SnapshotValidationResult {
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { ok: false, reason: 'snapshot must be a JSON object' };
  }
  const s = snapshot as Record<string, unknown>;
  // The name is user-facing in the Projects modal; it must exist as a string
  // and stay within a sane length. Legacy projects without a name are
  // tolerated only if they can be given a fallback at load time.
  if (typeof s.name !== 'string') {
    return { ok: false, reason: 'snapshot.name must be a string' };
  }
  if (s.name.length > MAX_NAME_LENGTH) {
    return { ok: false, reason: `snapshot.name exceeds ${MAX_NAME_LENGTH} chars` };
  }
  if (s.name.trim().length === 0) {
    return { ok: false, reason: 'snapshot.name must not be blank' };
  }
  if (s.groups !== undefined && !Array.isArray(s.groups)) {
    return { ok: false, reason: 'snapshot.groups must be an array' };
  }
  if (s.projectors !== undefined && !Array.isArray(s.projectors)) {
    return { ok: false, reason: 'snapshot.projectors must be an array' };
  }
  if (s.venue !== undefined && (s.venue === null || typeof s.venue !== 'object' || Array.isArray(s.venue))) {
    return { ok: false, reason: 'snapshot.venue must be an object' };
  }
  return { ok: true };
}

/** Normalized name fallback for legacy records: derive from id or default. */
export function fallbackProjectName(snapshot: unknown, id: string): string {
  const s = snapshot as Record<string, unknown> | null;
  const name = s && typeof s.name === 'string' ? s.name.trim() : '';
  return name || `Project ${id.slice(0, 8)}`;
}
