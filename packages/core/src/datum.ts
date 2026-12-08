import type { StageDatum, Vec3, VeldLuxProject } from './types';

export const DEFAULT_STAGE_DATUM: StageDatum = {
  originM: { x: 0, y: 0, z: 0 },
  label: 'World Origin (0,0,0)',
  displayUnit: 'm',
};

export function resolveStageDatum(project: Pick<VeldLuxProject, 'stageDatum'>): StageDatum {
  return project.stageDatum ?? DEFAULT_STAGE_DATUM;
}

/** Converts an internal 1:1 Y-up world coordinate (meters) into relative datum meters. */
export function worldToDatum(point: Vec3, datum: StageDatum): Vec3 {
  return {
    x: point.x - datum.originM.x,
    y: point.y - datum.originM.y,
    z: point.z - datum.originM.z,
  };
}

/** Inverse transform from relative datum meters back to internal 1:1 Y-up world meters. */
export function datumToWorld(relative: Vec3, datum: StageDatum): Vec3 {
  return {
    x: relative.x + datum.originM.x,
    y: relative.y + datum.originM.y,
    z: relative.z + datum.originM.z,
  };
}

export function formatDatumCoord(point: Vec3, datum: StageDatum): string {
  const rel = worldToDatum(point, datum);
  const scale = datum.displayUnit === 'mm' ? 1000 : datum.displayUnit === 'cm' ? 100 : 1;
  const digits = datum.displayUnit === 'm' ? 2 : 1;
  const x = (rel.x * scale).toFixed(digits);
  const y = (rel.y * scale).toFixed(digits);
  const z = (rel.z * scale).toFixed(digits);
  return `(${x}, ${y}, ${z}) ${datum.displayUnit}`;
}
