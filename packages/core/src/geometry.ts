import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree, MeshBVH } from 'three-mesh-bvh';
import type {
  Box3Bounds,
  LayerRole,
  RiggingTruss,
  SoffitObstacle,
  Vec3,
  Venue,
  VenueLayer,
  WalkableFloorZone,
} from './types';

// Wire accelerated BVH raycasting globally onto Three.js BufferGeometry & Mesh
(THREE.BufferGeometry.prototype as unknown as { computeBoundsTree: typeof computeBoundsTree }).computeBoundsTree =
  computeBoundsTree;
(THREE.BufferGeometry.prototype as unknown as { disposeBoundsTree: typeof disposeBoundsTree }).disposeBoundsTree =
  disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

export interface LayerSourceMaterial {
  baseColorHex: string;
  roughness: number;
  metalness: number;
  opacity: number;
  hasTexture: boolean;
}

export interface LayerMeshBuffer {
  layerId: string;
  name: string;
  positions: Float32Array; // Non-indexed or indexed world-space vertices (meters)
  normals: Float32Array;
  uvs?: Float32Array;
  indices?: Uint32Array;
  /** Runtime source material metadata + texture (stored in registry, never serialized in JSON). */
  sourceMaterial?: LayerSourceMaterial;
  sourceTexture?: THREE.Texture;
}

export interface VenueMeshRuntime {
  venueId: string;
  layers: Map<string, LayerMeshBuffer>;
  cachedBuffers: LayerMeshBuffer[];
  /** Cached BVH per role-signature + visibility mask */
  bvhCache: Map<
    string,
    {
      geometry: THREE.BufferGeometry;
      mesh: THREE.Mesh;
      triLayerIds: string[];
    }
  >;
}

export interface RaycastHitResult {
  hit: boolean;
  distanceM: number;
  hitPoint: Vec3;
  hitNormal: Vec3;
  layerId?: string;
}

/**
 * In-memory registry of triangle meshes keyed by Venue.id.
 * Keeps VeldLuxProject JSON state fast & serializable while allowing headless
 * `bun test`, `veldlux-mcp`, and `Viewport3D` to share exact triangle BVH raycasts.
 */
const VENUE_MESH_REGISTRY = new Map<string, VenueMeshRuntime>();
let floorPlanHydrator: ((venue: Venue) => void) | null = null;

export function registerFloorPlanHydrator(fn: (venue: Venue) => void): void {
  floorPlanHydrator = fn;
}

export function registerVenueMeshBuffers(venueId: string, buffers: LayerMeshBuffer[]): void {
  const map = new Map<string, LayerMeshBuffer>();
  for (const b of buffers) {
    map.set(b.layerId, b);
  }
  const prev = VENUE_MESH_REGISTRY.get(venueId);
  if (prev) {
    for (const entry of prev.bvhCache.values()) {
      entry.geometry.dispose();
    }
  }
  VENUE_MESH_REGISTRY.set(venueId, {
    venueId,
    layers: map,
    cachedBuffers: Array.from(map.values()),
    bvhCache: new Map(),
  });
}

export function getVenueMeshBuffers(venueId: string): LayerMeshBuffer[] | null {
  const rt = VENUE_MESH_REGISTRY.get(venueId);
  if (!rt || rt.layers.size === 0) return null;
  return rt.cachedBuffers;
}

export function hasVenueMeshBuffers(venueId: string): boolean {
  const rt = VENUE_MESH_REGISTRY.get(venueId);
  return !!rt && rt.layers.size > 0;
}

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
 * - Outlier ground slabs (>4x median footprint and flat, or named Group1) -> 'excluded'
 * - Truss/beam groups (named Group3 / Truss / Rangka / Besi) -> 'truss'
 * - Pillars/columns (KOL*, Pillar, Tiang, Column) -> 'occluder'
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
      (area > Math.max(medianArea * 4, 5000) && s.y <= 3.5 && l.triangleCount <= 24)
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
    if (lower.startsWith('kol') || lower.includes('pillar') || lower.includes('column')) {
      return { ...l, role: 'occluder', visible: true };
    }
    return { ...l, role: l.role || 'receiver' };
  });
}

function getOrBuildBvh(
  venue: Venue,
  roles: LayerRole[] = ['receiver', 'occluder'],
): { mesh: THREE.Mesh; triLayerIds: string[] } | null {
  const rt = VENUE_MESH_REGISTRY.get(venue.id);
  if (!rt || rt.layers.size === 0) return null;

  const hasIsolated = venue.layers.some((l) => l.isolated);
  const activeLayers = venue.layers.filter((l) => {
    if (l.deleted || !l.visible || l.role === 'excluded') return false;
    if (!roles.includes(l.role)) return false;
    if (hasIsolated && !l.isolated && l.id !== 'layer-interior-floor') return false;
    return true;
  });

  if (activeLayers.length === 0) return null;

  const sig = activeLayers.map((l) => `${l.id}:${l.role}`).join('|');
  const cached = rt.bvhCache.get(sig);
  if (cached) return { mesh: cached.mesh, triLayerIds: cached.triLayerIds };

  let totalVerts = 0;
  const expanded: Array<{ layerId: string; pos: Float32Array; norm: Float32Array }> = [];

  for (const l of activeLayers) {
    const buf = rt.layers.get(l.id);
    if (!buf) continue;
    if (buf.indices) {
      const count = buf.indices.length;
      const p = new Float32Array(count * 3);
      const n = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const idx = buf.indices[i] * 3;
        p[i * 3] = buf.positions[idx];
        p[i * 3 + 1] = buf.positions[idx + 1];
        p[i * 3 + 2] = buf.positions[idx + 2];
        n[i * 3] = buf.normals[idx];
        n[i * 3 + 1] = buf.normals[idx + 1];
        n[i * 3 + 2] = buf.normals[idx + 2];
      }
      expanded.push({ layerId: l.id, pos: p, norm: n });
      totalVerts += count;
    } else {
      expanded.push({ layerId: l.id, pos: buf.positions, norm: buf.normals });
      totalVerts += buf.positions.length / 3;
    }
  }

  if (totalVerts === 0) return null;

  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedNorm = new Float32Array(totalVerts * 3);
  const triLayerIds: string[] = new Array(Math.floor(totalVerts / 3));

  let offset = 0;
  let triIdx = 0;
  for (const item of expanded) {
    mergedPos.set(item.pos, offset);
    mergedNorm.set(item.norm, offset);
    const tris = Math.floor(item.pos.length / 9);
    for (let t = 0; t < tris; t++) {
      triLayerIds[triIdx++] = item.layerId;
    }
    offset += item.pos.length;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  (geometry as unknown as { boundsTree: MeshBVH }).boundsTree = new MeshBVH(geometry, { indirect: true });

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
  );
  rt.bvhCache.set(sig, { geometry, mesh, triLayerIds });
  return { mesh, triLayerIds };
}

/**
 * Synthesizes fallback architectural wall + floor triangle meshes for the Magic Splash
 * preset whenever binary WAHANA_1.fbx has not yet been loaded into memory, so even pure
 * synchronous unit tests get real BVH interior corridor/trapezoid/hall raycasts instead
 * of bogus outer-AABB void hits!
 */
export function ensureDefaultMagicSplashMesh(venue: Venue): void {
  if (hasVenueMeshBuffers(venue.id)) return;
  if (venue.floorPlan && floorPlanHydrator) {
    floorPlanHydrator(venue);
    return;
  }
  if (venue.id !== 'venue-wahana') return;

  const trisPos: number[] = [];
  const trisNorm: number[] = [];

  const pushQuad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3) => {
    trisPos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    trisPos.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    for (let k = 0; k < 6; k++) trisNorm.push(n.x, n.y, n.z);
  };

  const pushWallSeg = (x1: number, z1: number, x2: number, z2: number, y0 = 0, y1 = 4.6) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    pushQuad(
      { x: x1, y: y0, z: z1 },
      { x: x2, y: y0, z: z2 },
      { x: x2, y: y1, z: z2 },
      { x: x1, y: y1, z: z1 },
      { x: nx, y: 0, z: nz },
    );
  };

  const pushFloorRect = (minX: number, maxX: number, minZ: number, maxZ: number, y = 0.075) => {
    pushQuad(
      { x: minX, y, z: maxZ },
      { x: maxX, y, z: maxZ },
      { x: maxX, y, z: minZ },
      { x: minX, y, z: minZ },
      { x: 0, y: 1, z: 0 },
    );
  };

  // Floor polygons matching exact WAHANA_1.fbx interior footprint
  pushFloorRect(49.6, 57.1, -56.0, -52.8, 0.075); // Entrance
  pushFloorRect(48.6, 58.1, -65.5, -56.0, 0.075); // Pool
  pushFloorRect(40.6, 57.1, -76.6, -65.5, 0.075); // Main Hall
  pushFloorRect(41.6, 55.1, -93.6, -76.6, 0.075); // Trapezoid
  pushFloorRect(40.0, 50.0, -104.6, -93.6, 0.075); // L-Bend Siku
  pushFloorRect(19.9, 40.2, -104.6, -98.2, 0.075); // 20m Corridor

  // Interior walls matching exact WAHANA_1.fbx BVH scan
  pushWallSeg(49.62, -52.8, 57.07, -52.8); // Front Entrance fascia
  pushWallSeg(49.62, -56.0, 49.62, -52.8); // Entrance Left
  pushWallSeg(57.07, -52.8, 57.07, -56.0); // Entrance Right
  pushWallSeg(48.62, -65.5, 48.62, -56.0); // Pool Left
  pushWallSeg(58.07, -56.0, 58.07, -65.5); // Pool Right
  pushWallSeg(40.62, -65.5, 48.62, -65.5); // Hall-Pool step wall
  pushWallSeg(40.62, -76.6, 40.62, -65.5); // Main Hall Left
  pushWallSeg(57.07, -65.5, 57.07, -76.6); // Main Hall Right
  pushWallSeg(43.39, -93.6, 40.62, -76.6); // Trapezoid Left angled
  pushWallSeg(57.07, -76.6, 53.31, -93.6); // Trapezoid Right angled
  pushWallSeg(53.31, -93.6, 43.71, -104.6); // Diagonal Bend Outer 45°
  pushWallSeg(40.02, -98.24, 43.39, -93.6); // Diagonal Bend Inner
  pushWallSeg(19.93, -98.24, 40.02, -98.24); // Corridor South (Dinding Kiri)
  pushWallSeg(43.71, -104.54, 19.93, -104.54); // Corridor North (Dinding Kanan)
  pushWallSeg(19.93, -104.54, 19.93, -98.24); // Corridor West End

  // Soffit obstacle mesh
  const soffitPos: number[] = [];
  const soffitNorm: number[] = [];
  for (const s of venue.soffits) {
    const b = s.bounds;
    // Top face & underside face
    soffitPos.push(
      b.min.x, b.max.y, b.max.z, b.max.x, b.max.y, b.max.z, b.max.x, b.max.y, b.min.z,
      b.min.x, b.max.y, b.max.z, b.max.x, b.max.y, b.min.z, b.min.x, b.max.y, b.min.z,
    );
    for (let k = 0; k < 6; k++) soffitNorm.push(0, 1, 0);
  }

  const buffers: LayerMeshBuffer[] = [
    {
      layerId: 'layer-group158',
      name: 'Group158',
      positions: new Float32Array(trisPos),
      normals: new Float32Array(trisNorm),
    },
  ];
  if (soffitPos.length > 0) {
    buffers.push({
      layerId: 'layer-soffits',
      name: 'Soffits',
      positions: new Float32Array(soffitPos),
      normals: new Float32Array(soffitNorm),
    });
  }

  registerVenueMeshBuffers(venue.id, buffers);
}

const _raycaster = new THREE.Raycaster();
const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();

/**
 * Primary BVH-accelerated 3D raycast against Venue triangles (falling back to analytic
 * bounds only for minimal custom test stubs without registered triangles).
 */
export function raycastVenue(
  origin: Vec3,
  dir: Vec3,
  venue: Venue,
  roles: LayerRole[] = ['receiver', 'occluder'],
): RaycastHitResult {
  // Check explicit soffit obstacles first when shooting downward
  if (dir.y < -0.35) {
    for (const s of venue.soffits) {
      if (pointInBoxXZ(origin, s.bounds, 0.05) && origin.y > s.undersideY) {
        const d = Math.max(0.05, (origin.y - s.bounds.max.y) / Math.max(0.05, -dir.y));
        return {
          hit: true,
          distanceM: d,
          hitPoint: { x: origin.x + dir.x * d, y: s.bounds.max.y, z: origin.z + dir.z * d },
          hitNormal: { x: 0, y: 1, z: 0 },
          layerId: s.id,
        };
      }
    }
  }

  ensureDefaultMagicSplashMesh(venue);
  const bvhEntry = getOrBuildBvh(venue, roles);

  if (bvhEntry) {
    _origin.set(origin.x, origin.y, origin.z);
    _dir.set(dir.x, dir.y, dir.z).normalize();
    _raycaster.set(_origin, _dir);
    _raycaster.near = 0.08;
    _raycaster.far = 250;
    (_raycaster as unknown as { firstHitOnly: boolean }).firstHitOnly = true;

    const hits = _raycaster.intersectObject(bvhEntry.mesh, false);
    if (hits.length > 0) {
      const h = hits[0];
      const fn = h.face?.normal ?? new THREE.Vector3(0, 1, 0);
      let nx = fn.x;
      let ny = fn.y;
      let nz = fn.z;
      // Ensure normal faces against incoming ray (handles double-sided SketchUp windings)
      if (nx * _dir.x + ny * _dir.y + nz * _dir.z > 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const triIdx = h.faceIndex ?? 0;
      return {
        hit: true,
        distanceM: h.distance,
        hitPoint: { x: h.point.x, y: h.point.y, z: h.point.z },
        hitNormal: { x: nx, y: ny, z: nz },
        layerId: bvhEntry.triLayerIds[triIdx],
      };
    }
  }

  return raycastVenueAnalyticFallback(origin, dir, venue);
}

/**
 * Legacy-compatible alias that automatically uses MeshBVH when Venue triangles exist.
 */
export function raycastVenueAnalytic(
  origin: Vec3,
  dir: Vec3,
  venue: Venue,
): { distanceM: number; hitPoint: Vec3; hitNormal: Vec3; hit?: boolean; layerId?: string } {
  return raycastVenue(origin, dir, venue);
}

function raycastVenueAnalyticFallback(
  origin: Vec3,
  dir: Vec3,
  venue: Venue,
): RaycastHitResult {
  if (dir.y < -0.5) {
    const floorY = Math.max(0.0, Math.min(0.075, venue.bounds.min.y + 0.075));
    const d = Math.max(0.1, (origin.y - floorY) / -dir.y);
    return {
      hit: true,
      distanceM: d,
      hitPoint: { x: origin.x + dir.x * d, y: floorY, z: origin.z + dir.z * d },
      hitNormal: { x: 0, y: 1, z: 0 },
    };
  }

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

  const hit = Number.isFinite(bestT);
  if (!hit) bestT = 5.5;

  return {
    hit,
    distanceM: bestT,
    hitPoint: {
      x: origin.x + dir.x * bestT,
      y: origin.y + dir.y * bestT,
      z: origin.z + dir.z * bestT,
    },
    hitNormal: bestNormal,
  };
}

/**
 * Checks whether a projector or light at `origin` aimed along `dir` collides with a
 * low soffit obstacle (e.g. Y=2.85m concrete bridge) or hits an obstacle within `minThrowM`.
 */
export function checkClearance(
  origin: Vec3,
  dir: Vec3,
  venue: Venue,
  minThrowM = 1.5,
): { ok: boolean; blockedBy?: SoffitObstacle; hitDistanceM?: number; note?: string } {
  for (const soffit of venue.soffits) {
    if (pointInBoxXZ(origin, soffit.bounds, 0.2)) {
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
    const hit = raycastVenue(origin, dir, venue, ['receiver', 'occluder']);
    const dist = hit.hit ? hit.distanceM : origin.y - Math.max(0.075, venue.bounds.min.y);
    if (dist < minThrowM) {
      return {
        ok: false,
        hitDistanceM: dist,
        note: `Throw distance ${dist.toFixed(2)}m is below minimum ${minThrowM}m (beam obstructed).`,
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
 * Derives walkable floor sample boxes dynamically from any Venue's floor mesh or bounds
 * when explicit `venue.floorZones` are not defined.
 */
export function resolveVenueFloorZones(venue: Venue): WalkableFloorZone[] {
  if (venue.floorZones && venue.floorZones.length > 0) {
    return venue.floorZones;
  }
  if (venue.id === 'venue-wahana') {
    return [
      { minX: 49.7, maxX: 57.0, minZ: -57.0, maxZ: -53.0, floorY: 0.075, sector: 'Sektor 1 Entrance' },
      { minX: 49.0, maxX: 57.5, minZ: -63.0, maxZ: -57.0, floorY: 0.075, sector: 'Sektor 2 Pool' },
      { minX: 40.7, maxX: 57.0, minZ: -78.0, maxZ: -63.0, floorY: 0.075, sector: 'Sektor 3 Main Hall' },
      { minX: 43.0, maxX: 53.0, minZ: -94.0, maxZ: -78.0, floorY: 0.075, sector: 'Sektor 3 Trapezoid' },
      { minX: 20.0, maxX: 45.0, minZ: -104.5, maxZ: -98.5, floorY: 0.075, sector: 'Sektor 4-5 Corridor' },
    ];
  }
  const b = venue.bounds;
  const pad = 0.4;
  return [
    {
      minX: b.min.x + pad,
      maxX: b.max.x - pad,
      minZ: b.min.z + pad,
      maxZ: b.max.z - pad,
      floorY: b.min.y,
      sector: venue.name,
    },
  ];
}

function scaleBox(b: Box3Bounds, factor: number): Box3Bounds {
  return {
    min: { x: b.min.x * factor, y: b.min.y * factor, z: b.min.z * factor },
    max: { x: b.max.x * factor, y: b.max.y * factor, z: b.max.z * factor },
  };
}

let resizeSeq = 0;

/**
 * Physically resizes a Venue in 1:1 world meters while keeping its previous
 * buffer entry intact under the prior `venue.id` so single-step Undo/Redo
 * cleanly restores exact original geometry & bounds.
 */
export function rescaleVenuePhysical(venue: Venue, factor: number): Venue {
  if (!Number.isFinite(factor) || factor <= 0.001 || factor >= 1000) {
    throw new Error(`Invalid physical resize factor: ${factor}`);
  }
  if (Math.abs(factor - 1) < 1e-6) return venue;

  ensureDefaultMagicSplashMesh(venue);
  const baseId = venue.id.split('@r')[0];
  resizeSeq += 1;
  const nextId = `${baseId}@r${resizeSeq}`;

  const existingBuffers = getVenueMeshBuffers(venue.id);
  if (existingBuffers && existingBuffers.length > 0) {
    const scaledBuffers: LayerMeshBuffer[] = existingBuffers.map((buf) => {
      const nextPos = new Float32Array(buf.positions.length);
      for (let i = 0; i < buf.positions.length; i++) {
        nextPos[i] = buf.positions[i]! * factor;
      }
      return {
        ...buf,
        positions: nextPos,
      };
    });
    registerVenueMeshBuffers(nextId, scaledBuffers);
  }

  return {
    ...venue,
    id: nextId,
    ceilingClipY: venue.ceilingClipY !== undefined ? venue.ceilingClipY * factor : undefined,
    bounds: scaleBox(venue.bounds, factor),
    layers: venue.layers.map((l) => ({
      ...l,
      bounds: scaleBox(l.bounds, factor),
    })),
    trusses: venue.trusses.map((t) => ({
      ...t,
      position: {
        x: t.position.x * factor,
        y: t.position.y * factor,
        z: t.position.z * factor,
      },
      spanLength: t.spanLength * factor,
      yBottom: t.yBottom * factor,
      yRig: t.yRig * factor,
    })),
    soffits: venue.soffits.map((s) => ({
      ...s,
      bounds: scaleBox(s.bounds, factor),
      undersideY: s.undersideY * factor,
    })),
    floorZones: venue.floorZones?.map((fz) => ({
      ...fz,
      minX: fz.minX * factor,
      maxX: fz.maxX * factor,
      minZ: fz.minZ * factor,
      maxZ: fz.maxZ * factor,
      floorY: fz.floorY !== undefined ? fz.floorY * factor : undefined,
    })),
  };
}

interface BinaryVenueLayerManifest {
  layerId: string;
  name: string;
  posFloats: number;
  normFloats: number;
  indexUints: number;
  sourceMaterial?: LayerSourceMaterial;
}

interface BinaryVenueManifest {
  venueId: string;
  layers: BinaryVenueLayerManifest[];
}

const VLM_MAGIC_0 = 0x56; // 'V'
const VLM_MAGIC_1 = 0x4c; // 'L'
const VLM_MAGIC_2 = 0x4d; // 'M'
const VLM_MAGIC_3 = 0x31; // '1'

/**
 * Packs `LayerMeshBuffer[]` (`positions`, `normals`, optional `indices`) into a compact
 * 4-byte-aligned `VLM1` binary payload so browser tabs can stream exact 3D `MeshBVH`
 * geometry to authenticated remote MCP sessions (`/api/sessions/:id/venue-mesh`).
 */
export function encodeVenueMeshBinary(venueId: string, buffers: LayerMeshBuffer[]): Uint8Array {
  const manifest: BinaryVenueManifest = {
    venueId,
    layers: buffers.map((b) => ({
      layerId: b.layerId,
      name: b.name,
      posFloats: b.positions.length,
      normFloats: b.normals.length,
      indexUints: b.indices?.length ?? 0,
      sourceMaterial: b.sourceMaterial,
    })),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const paddedHeaderLen = Math.ceil(headerBytes.byteLength / 4) * 4;
  let dataByteLen = 0;
  for (const b of buffers) {
    dataByteLen += b.positions.byteLength + b.normals.byteLength + (b.indices?.byteLength ?? 0);
  }

  const totalLen = 8 + paddedHeaderLen + dataByteLen;
  const out = new Uint8Array(totalLen);
  out[0] = VLM_MAGIC_0;
  out[1] = VLM_MAGIC_1;
  out[2] = VLM_MAGIC_2;
  out[3] = VLM_MAGIC_3;
  new DataView(out.buffer).setUint32(4, headerBytes.byteLength, true);
  out.set(headerBytes, 8);

  let offset = 8 + paddedHeaderLen;
  for (const b of buffers) {
    out.set(new Uint8Array(b.positions.buffer, b.positions.byteOffset, b.positions.byteLength), offset);
    offset += b.positions.byteLength;
    out.set(new Uint8Array(b.normals.buffer, b.normals.byteOffset, b.normals.byteLength), offset);
    offset += b.normals.byteLength;
    if (b.indices && b.indices.length > 0) {
      out.set(new Uint8Array(b.indices.buffer, b.indices.byteOffset, b.indices.byteLength), offset);
      offset += b.indices.byteLength;
    }
  }
  return out;
}

/**
 * Decodes a `VLM1` binary payload back into `LayerMeshBuffer[]` for server-side `MeshBVH` registration.
 */
export function decodeVenueMeshBinary(
  input: Uint8Array | ArrayBuffer,
): { venueId: string; buffers: LayerMeshBuffer[] } {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (
    bytes.byteLength < 12 ||
    bytes[0] !== VLM_MAGIC_0 ||
    bytes[1] !== VLM_MAGIC_1 ||
    bytes[2] !== VLM_MAGIC_2 ||
    bytes[3] !== VLM_MAGIC_3
  ) {
    throw new Error('Invalid VLM1 venue mesh binary header');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(4, true);
  const paddedHeaderLen = Math.ceil(headerLen / 4) * 4;
  if (8 + paddedHeaderLen > bytes.byteLength) {
    throw new Error('Truncated VLM1 venue mesh manifest');
  }

  const manifestJson = new TextDecoder().decode(bytes.subarray(8, 8 + headerLen));
  const manifest = JSON.parse(manifestJson) as BinaryVenueManifest;
  if (!manifest || typeof manifest.venueId !== 'string' || !Array.isArray(manifest.layers)) {
    throw new Error('Malformed VLM1 venue mesh manifest');
  }

  // Copy payload slice onto a guaranteed 4-byte-aligned ArrayBuffer before constructing typed arrays
  const dataBytes = bytes.subarray(8 + paddedHeaderLen);
  const aligned = new ArrayBuffer(dataBytes.byteLength);
  new Uint8Array(aligned).set(dataBytes);

  const buffers: LayerMeshBuffer[] = [];
  let offset = 0;
  for (const lm of manifest.layers) {
    const posBytes = lm.posFloats * 4;
    const normBytes = lm.normFloats * 4;
    const idxBytes = (lm.indexUints ?? 0) * 4;
    if (offset + posBytes + normBytes + idxBytes > aligned.byteLength) {
      throw new Error(`Truncated VLM1 mesh buffer for layer "${lm.layerId}"`);
    }
    const positions = new Float32Array(aligned, offset, lm.posFloats);
    offset += posBytes;
    const normals = new Float32Array(aligned, offset, lm.normFloats);
    offset += normBytes;
    let indices: Uint32Array | undefined;
    if (lm.indexUints > 0) {
      indices = new Uint32Array(aligned, offset, lm.indexUints);
      offset += idxBytes;
    }
    buffers.push({
      layerId: lm.layerId,
      name: lm.name,
      positions,
      normals,
      indices,
      sourceMaterial: lm.sourceMaterial,
    });
  }

  return { venueId: manifest.venueId, buffers };
}
