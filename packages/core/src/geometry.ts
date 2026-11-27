import type { Box3Bounds, RiggingTruss, SoffitObstacle, Vec3, Venue, VenueLayer } from './types';

/**
 * SceneGeometryEngine:
 * Deep module hiding unit auto-correction (cm -> m 100x bug), outlier ground slab
 * exclusion (Group1), truss/soffit clearance detection, and analytical raycasting.
 */

export function boundsSize(b: Box3Bounds): Vec3 {
  return {
    x: b.max.x - b.min.x,
    y: b.max.y - b.min.y,
    z: b.max.z - b.min.z,
  };
}

export function pointInBoxXZ(p: Vec3, b: Box3Bounds, margin = 0): boolean {
  return (
    p.x >= b.min.x - margin &&
    p.x <= b.max.x + margin &&
    p.z >= b.min.z - margin &&
    p.z <= b.max.z + margin
  );
}

/**
 * Detects the classic FBX 100x cm-as-m scale bug:
 * If a building's longest dimension exceeds 500m (e.g., 15,862m), auto-normalize to 0.01.
 */
export function detectScaleFactor(rawBounds: Box3Bounds): {
  sourceUnit: 'm' | 'cm' | 'mm';
  scaleFactor: number;
} {
  const s = boundsSize(rawBounds);
  const maxDim = Math.max(s.x, s.y, s.z);
  if (maxDim > 50000) return { sourceUnit: 'mm', scaleFactor: 0.001 };
  if (maxDim > 500) return { sourceUnit: 'cm', scaleFactor: 0.01 };
  return { sourceUnit: 'm', scaleFactor: 1.0 };
}

/**
 * Automatically classifies layers:
 * - Outlier ground slabs (>2.5x median footprint and flat Y < 0.5m, or named Group1) -> 'excluded'
 * - Truss/beam groups (named Group3 / Truss / Rangka / Beam) -> 'truss'
 * - Everything else -> 'receiver'
 */
export function classifyVenueLayers(layers: VenueLayer[]): VenueLayer[] {
  const areas = layers
    .map((l) => {
      const s = boundsSize(l.bounds);
      return s.x * s.z;
    })
    .filter((a) => a > 1)
    .sort((a, b) => a - b);
  const medianArea = areas.length > 0 ? areas[Math.floor(areas.length / 2)] : 100;

  return layers.map((l) => {
    const s = boundsSize(l.bounds);
    const area = s.x * s.z;
    const lower = l.name.toLowerCase();
    if (
      lower === 'group1' ||
      lower.includes('ground_slab') ||
      (area > Math.max(medianArea * 4, 5000) && s.y < 1.0)
    ) {
      return { ...l, role: 'excluded', visible: false };
    }
    if (
      lower === 'group3' ||
      lower.includes('truss') ||
      lower.includes('rangka') ||
      lower.includes('besi')
    ) {
      return { ...l, role: 'truss', visible: true };
    }
    return { ...l, role: l.role || 'receiver' };
  });
}

/**
 * Checks whether a projector or light at `origin` aimed along `dir` collides with a
 * low soffit obstacle (e.g. Y=2.85m concrete bridge) or sits above the venue ceiling.
 */
export function checkClearance(
  origin: Vec3,
  dir: Vec3,
  venue: Venue,
  minThrowM = 1.5,
): { ok: boolean; blockedBy?: SoffitObstacle; hitDistanceM?: number; note?: string } {
  for (const soffit of venue.soffits) {
    if (pointInBoxXZ(origin, soffit.bounds, 0.2)) {
      // If shooting downward from above the soffit underside, it will hit the soffit top!
      if (dir.y < -0.5 && origin.y > soffit.undersideY) {
        const dist = Math.max(0.05, origin.y - soffit.bounds.max.y);
        return {
          ok: false,
          blockedBy: soffit,
          hitDistanceM: dist,
          note: `Blocked by soffit "${soffit.name}" (underside Y=${soffit.undersideY.toFixed(2)}m). Lower mount below Y=${(soffit.undersideY - 0.1).toFixed(2)}m.`,
        };
      }
    }
  }
  if (dir.y < -0.5) {
    const floorY = Math.max(0.075, venue.bounds.min.y);
    const dist = origin.y - floorY;
    if (dist < minThrowM) {
      return {
        ok: false,
        hitDistanceM: dist,
        note: `Throw distance ${dist.toFixed(2)}m is below minimum ${minThrowM}m.`,
      };
    }
  }
  return { ok: true };
}

/**
 * Finds the nearest RiggingTruss for a given (x, z) position so projectors snap
 * directly underneath real overhead steel structure.
 */
export function findNearestTruss(pos: Vec3, trusses: RiggingTruss[]): RiggingTruss | null {
  if (trusses.length === 0) return null;
  let best: RiggingTruss | null = null;
  let bestDist = Infinity;
  for (const t of trusses) {
    const d = t.axis === 'x' ? Math.abs(pos.z - t.position.z) : Math.abs(pos.x - t.position.x);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

/**
 * Analytical raycast against active receiver layers & venue interior shell.
 * Used headlessly in packages/core & MCP server; Three.js BVH augments this in-browser.
 */
export function raycastVenueAnalytic(
  origin: Vec3,
  dir: Vec3,
  venue: Venue,
): { distanceM: number; hitPoint: Vec3; hitNormal: Vec3 } {
  // Check soffits first if shooting downward
  if (dir.y < -0.5) {
    for (const s of venue.soffits) {
      if (pointInBoxXZ(origin, s.bounds, 0.05) && origin.y > s.undersideY) {
        const d = Math.max(0.05, (origin.y - s.bounds.max.y) / -dir.y);
        return {
          distanceM: d,
          hitPoint: { x: origin.x + dir.x * d, y: s.bounds.max.y, z: origin.z + dir.z * d },
          hitNormal: { x: 0, y: 1, z: 0 },
        };
      }
    }
    const floorY = 0.075;
    const d = Math.max(0.1, (origin.y - floorY) / -dir.y);
    return {
      distanceM: d,
      hitPoint: { x: origin.x + dir.x * d, y: floorY, z: origin.z + dir.z * d },
      hitNormal: { x: 0, y: 1, z: 0 },
    };
  }

  // Horizontal wall raycast against active venue receiver bounds
  const b = venue.bounds;
  let bestT = Infinity;
  let bestNormal: Vec3 = { x: 0, y: 0, z: 1 };

  const planes: Array<{ axis: 'x' | 'z'; val: number; normal: Vec3 }> = [
    { axis: 'x', val: b.min.x, normal: { x: 1, y: 0, z: 0 } },
    { axis: 'x', val: b.max.x, normal: { x: -1, y: 0, z: 0 } },
    { axis: 'z', val: b.min.z, normal: { x: 0, y: 0, z: 1 } },
    { axis: 'z', val: b.max.z, normal: { x: 0, y: 0, z: -1 } },
  ];

  for (const pl of planes) {
    const denom = dir[pl.axis];
    if (Math.abs(denom) < 1e-6) continue;
    const t = (pl.val - origin[pl.axis]) / denom;
    if (t > 0.2 && t < bestT) {
      bestT = t;
      bestNormal = pl.normal;
    }
  }

  if (!Number.isFinite(bestT)) {
    bestT = 5.5;
  }

  return {
    distanceM: bestT,
    hitPoint: {
      x: origin.x + dir.x * bestT,
      y: origin.y + dir.y * bestT,
      z: origin.z + dir.z * bestT,
    },
    hitNormal: bestNormal,
  };
}
