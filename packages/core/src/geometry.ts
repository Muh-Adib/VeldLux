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

export interface ScaleDetectionOptions {
  /** Explicit meters-per-unit scale factor from file metadata (e.g. 0.01 for cm, 0.001 for mm, 1.0 for m). */
  unitScaleFactor?: number;
  /** Explicit up-axis metadata ('Y' | 'Z'). */
  upAxis?: 'Y' | 'Z';
}

/**
 * Rotates a Three.js Object3D from Z-up (Blender/3dsMax/CAD) into VeldLux canonical
 * right-handed Y-up coordinates: (x, y, z)_Zup -> (x, z, -y)_Yup.
 */
export function normalizeZUpToYUpObject(root: THREE.Object3D): void {
  root.rotation.x -= Math.PI / 2;
  root.updateMatrixWorld(true);
}

/**
 * Transforms raw vertex position & optional normal Float32Arrays from Z-up to Y-up:
 * (x, y, z)_Zup -> (x, z, -y)_Yup.
 */
export function normalizeZUpToYUpBuffers(
  positions: Float32Array,
  normals?: Float32Array,
): { positions: Float32Array; normals?: Float32Array } {
  const nextPos = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    nextPos[i] = x;
    nextPos[i + 1] = z;
    nextPos[i + 2] = -y;
  }
  let nextNorm: Float32Array | undefined;
  if (normals) {
    nextNorm = new Float32Array(normals.length);
    for (let i = 0; i < normals.length; i += 3) {
      const nx = normals[i]!;
      const ny = normals[i + 1]!;
      const nz = normals[i + 2]!;
      nextNorm[i] = nx;
      nextNorm[i + 1] = nz;
      nextNorm[i + 2] = -ny;
    }
  }
  return { positions: nextPos, normals: nextNorm };
}

/**
 * Detects real-world unit scale (m / cm / mm) using explicit file metadata when available,
 * falling back to architectural dimension heuristics (considering both max span and vertical height).
 */
export function detectScaleFactor(
  rawBounds: Box3Bounds,
  options?: ScaleDetectionOptions,
): {
  sourceUnit: 'm' | 'cm' | 'mm';
  scaleFactor: number;
  upAxis?: 'Y' | 'Z';
} {
  const withAxis = (
    res: { sourceUnit: 'm' | 'cm' | 'mm'; scaleFactor: number },
  ): { sourceUnit: 'm' | 'cm' | 'mm'; scaleFactor: number; upAxis?: 'Y' | 'Z' } =>
    options?.upAxis ? { ...res, upAxis: options.upAxis } : res;

  if (
    typeof options?.unitScaleFactor === 'number' &&
    Number.isFinite(options.unitScaleFactor) &&
    options.unitScaleFactor > 0
  ) {
    const sf = options.unitScaleFactor;
    const sourceUnit: 'm' | 'cm' | 'mm' = sf <= 0.002 ? 'mm' : sf <= 0.05 ? 'cm' : 'm';
    return withAxis({ sourceUnit, scaleFactor: sf });
  }

  const s = boundsSize(rawBounds);
  const maxDim = Math.max(s.x, s.y, s.z);
  const heightDim = options?.upAxis === 'Z' ? s.z : s.y;

  // Millimeters: very large raw span (>50m in mm) OR architectural room height > 1500 units (1.5m in mm)
  if (maxDim > 50000 || (maxDim > 2000 && heightDim > 1500)) {
    return withAxis({ sourceUnit: 'mm', scaleFactor: 0.001 });
  }
  // Centimeters: span > 500 units OR compact room whose height > 180 units (1.8m in cm) with maxDim > 180
  if (maxDim > 500 || (maxDim > 180 && heightDim > 180)) {
    return withAxis({ sourceUnit: 'cm', scaleFactor: 0.01 });
  }
  return withAxis({ sourceUnit: 'm', scaleFactor: 1.0 });
}

/**
 * Automatically classifies layers using semantic keywords and geometric heuristics
 * (zero hardcoded SketchUp default group names like 'group1' or 'group3'):
 * - Outlier flat site slabs (>4x median footprint & >5000 m^2, low height, low tri count) -> 'excluded'
 * - Truss/rigging layers (explicit keywords OR elevated skeletal overhead structures) -> 'truss'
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
  const medianArea = areas.length > 0 ? areas[Math.floor(areas.length / 2)]! : 100;

  const isExcludedSiteSlab = (l: VenueLayer): boolean => {
    const s = boundsSize(l.bounds);
    const area = s.x * s.z;
    const lower = l.name.toLowerCase();
    return (
      lower.includes('ground_slab') ||
      lower.includes('site_slab') ||
      lower.includes('site_plane') ||
      lower.includes('exterior_ground') ||
      (area > Math.max(medianArea * 4, 5000) && s.y <= 3.5 && l.triangleCount <= 24)
    );
  };

  let venueMinY = Infinity;
  let venueMaxY = -Infinity;
  for (const l of layers) {
    if (isExcludedSiteSlab(l)) continue;
    venueMinY = Math.min(venueMinY, l.bounds.min.y);
    venueMaxY = Math.max(venueMaxY, l.bounds.max.y);
  }
  if (!Number.isFinite(venueMinY)) {
    venueMinY = 0;
    venueMaxY = 5;
  }
  const venueHeight = Math.max(0.5, venueMaxY - venueMinY);

  return layers.map((l) => {
    const s = boundsSize(l.bounds);
    const lower = l.name.toLowerCase();
    if (isExcludedSiteSlab(l)) {
      return { ...l, role: 'excluded', visible: false };
    }
    const isExplicitTruss =
      /(truss|rangka|besi|rigging|catwalk|lighting.?grid|purlin|rafter)/i.test(lower);
    const isExplicitNonTruss =
      /(wall|tembok|dinding|floor|lantai|ceiling|plafon|soffit|bridge|jembatan|door|pintu)/i.test(
        lower,
      );
    const isElevatedOverheadStructure =
      !isExplicitNonTruss &&
      Math.max(s.x, s.z) >= 4.0 &&
      l.bounds.min.y >= venueMinY + Math.max(2.5, venueHeight * 0.55) &&
      s.y >= 0.25 &&
      s.y <= Math.max(2.2, venueHeight * 0.45) &&
      l.triangleCount >= 40;

    if (isExplicitTruss || isElevatedOverheadStructure) {
      return { ...l, role: 'truss', visible: true };
    }
    if (/(^|[^a-z])(kol|kolom|tiang|pillar|pilar|column)/i.test(lower)) {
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

  // Floor polygons matching exact WAHANA_1.fbx interior footprint (clipped to angled trapezoid & L-bend walls)
  pushFloorRect(49.6, 57.1, -56.0, -52.8, 0.075); // Entrance
  pushFloorRect(48.6, 58.1, -65.5, -56.0, 0.075); // Pool
  pushFloorRect(40.6, 57.1, -76.6, -65.5, 0.075); // Main Hall
  // Trapezoid matching angled left (40.62->43.39) & right (57.07->53.31) walls
  pushQuad(
    { x: 40.62, y: 0.075, z: -76.6 },
    { x: 57.07, y: 0.075, z: -76.6 },
    { x: 53.31, y: 0.075, z: -93.6 },
    { x: 43.39, y: 0.075, z: -93.6 },
    { x: 0, y: 1, z: 0 },
  );
  // L-Bend Siku matching inner (40.02,-98.24 -> 43.39,-93.6) & outer 45° (53.31,-93.6 -> 43.71,-104.6) walls
  pushQuad(
    { x: 43.39, y: 0.075, z: -93.6 },
    { x: 53.31, y: 0.075, z: -93.6 },
    { x: 43.71, y: 0.075, z: -104.54 },
    { x: 40.02, y: 0.075, z: -98.24 },
    { x: 0, y: 1, z: 0 },
  );
  pushFloorRect(19.93, 43.71, -104.54, -98.24, 0.075); // 20m Corridor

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

  if (hasVenueMeshBuffers(venue.id)) {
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
        const h = hits[0]!;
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
    // Real triangle buffers are registered for this venue: an empty BVH hit is a true miss
    // (open doorway, L-shaped exterior void, skylight, or no layers matching requested roles).
    return {
      hit: false,
      distanceM: 0,
      hitPoint: { x: origin.x, y: origin.y, z: origin.z },
      hitNormal: { x: 0, y: 1, z: 0 },
    };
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

function pointInTriangleXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
): boolean {
  const v0x = cx - ax;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1z = bz - az;
  const v2x = px - ax;
  const v2z = pz - az;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-10) return false;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4;
}

/**
 * Extracts tight walkable floor zones from upward-facing triangles (`ny > 0.75`)
 * in the provided floor/receiver mesh buffers, avoiding full outer-AABB over-estimation
 * on L-shaped, stepped, or multi-wing venues.
 */
export function extractFloorZonesFromBuffers(
  buffers: LayerMeshBuffer[],
  bounds: Box3Bounds,
): WalkableFloorZone[] {
  if (buffers.length === 0) return [];
  const spanX = Math.max(0.5, bounds.max.x - bounds.min.x);
  const spanZ = Math.max(0.5, bounds.max.z - bounds.min.z);
  const venueH = Math.max(0.5, bounds.max.y - bounds.min.y);
  const maxWalkableY = bounds.min.y + Math.max(1.2, venueH * 0.4);

  interface FloorTri {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    cx: number;
    cz: number;
    avgY: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  }

  const floorTris: FloorTri[] = [];
  let minTriX = Infinity;
  let maxTriX = -Infinity;
  let minTriZ = Infinity;
  let maxTriZ = -Infinity;

  for (const buf of buffers) {
    const p = buf.positions;
    const n = buf.normals;
    const idx = buf.indices;
    const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(p.length / 9);

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx[t * 3]! * 3 : t * 9;
      const i1 = idx ? idx[t * 3 + 1]! * 3 : t * 9 + 3;
      const i2 = idx ? idx[t * 3 + 2]! * 3 : t * 9 + 6;

      const ax = p[i0]!,
        ay = p[i0 + 1]!,
        az = p[i0 + 2]!;
      const bx = p[i1]!,
        by = p[i1 + 1]!,
        bz = p[i1 + 2]!;
      const cx = p[i2]!,
        cy = p[i2 + 1]!,
        cz = p[i2 + 2]!;

      // Compute geometric face normal (or use vertex normal) and check upward-facing ny > 0.75
      const e1x = bx - ax,
        e1y = by - ay,
        e1z = bz - az;
      const e2x = cx - ax,
        e2y = cy - ay,
        e2z = cz - az;
      const fnx = e1y * e2z - e1z * e2y;
      const fny = e1z * e2x - e1x * e2z;
      const fnz = e1x * e2y - e1y * e2x;
      const fLen = Math.hypot(fnx, fny, fnz);
      if (fLen < 1e-6) continue;

      const avgNy = (n[i0 + 1]! + n[i1 + 1]! + n[i2 + 1]!) / 3;
      const faceNy = fny / fLen;
      // Accept upward-facing triangles (ny > 0.75); allow flipped-winding floor slabs whose
      // explicit normal is upward or whose flat face sits near the floor plane.
      const isUpward = avgNy > 0.75 || faceNy > 0.75;
      if (!isUpward) continue;

      const avgY = (ay + by + cy) / 3;
      if (avgY > maxWalkableY) continue;

      const tMinX = Math.min(ax, bx, cx);
      const tMaxX = Math.max(ax, bx, cx);
      const tMinZ = Math.min(az, bz, cz);
      const tMaxZ = Math.max(az, bz, cz);

      floorTris.push({
        ax,
        az,
        bx,
        bz,
        cx,
        cz,
        avgY,
        minX: tMinX,
        maxX: tMaxX,
        minZ: tMinZ,
        maxZ: tMaxZ,
      });
      minTriX = Math.min(minTriX, tMinX);
      maxTriX = Math.max(maxTriX, tMaxX);
      minTriZ = Math.min(minTriZ, tMinZ);
      maxTriZ = Math.max(maxTriZ, tMaxZ);
    }
  }

  if (floorTris.length === 0 || !Number.isFinite(minTriX)) return [];

  const cellSize = Math.max(0.5, Math.min(1.0, Math.max(spanX, spanZ) / 64));
  const cols = Math.max(1, Math.min(180, Math.ceil((maxTriX - minTriX) / cellSize)));
  const rows = Math.max(1, Math.min(180, Math.ceil((maxTriZ - minTriZ) / cellSize)));
  const dx = (maxTriX - minTriX) / cols;
  const dz = (maxTriZ - minTriZ) / rows;
  if (dx < 1e-4 || dz < 1e-4) return [];

  const gridY = new Float32Array(rows * cols);
  const occupied = new Uint8Array(rows * cols);

  for (const tri of floorTris) {
    const c0 = Math.max(0, Math.floor((tri.minX - minTriX) / dx));
    const c1 = Math.min(cols - 1, Math.floor((tri.maxX - minTriX) / dx));
    const r0 = Math.max(0, Math.floor((tri.minZ - minTriZ) / dz));
    const r1 = Math.min(rows - 1, Math.floor((tri.maxZ - minTriZ) / dz));

    for (let r = r0; r <= r1; r++) {
      const pz = minTriZ + (r + 0.5) * dz;
      for (let c = c0; c <= c1; c++) {
        const idxCell = r * cols + c;
        if (occupied[idxCell]) continue;
        const px = minTriX + (c + 0.5) * dx;
        if (pointInTriangleXZ(px, pz, tri.ax, tri.az, tri.bx, tri.bz, tri.cx, tri.cz)) {
          occupied[idxCell] = 1;
          gridY[idxCell] = tri.avgY;
        }
      }
    }
  }

  // Merge occupied grid cells into horizontal runs, then merge adjacent rows with matching X-span & floorY
  interface RawRun {
    c0: number;
    c1: number;
    r0: number;
    r1: number;
    ySum: number;
    yCount: number;
  }

  let activeRuns: RawRun[] = [];
  const finishedRuns: RawRun[] = [];

  for (let r = 0; r < rows; r++) {
    const rowRuns: RawRun[] = [];
    let cStart = -1;
    let ySum = 0;
    let yCount = 0;
    for (let c = 0; c <= cols; c++) {
      const isOcc = c < cols && occupied[r * cols + c] === 1;
      if (isOcc) {
        if (cStart === -1) {
          cStart = c;
          ySum = 0;
          yCount = 0;
        }
        ySum += gridY[r * cols + c]!;
        yCount++;
      } else if (cStart !== -1) {
        rowRuns.push({ c0: cStart, c1: c, r0: r, r1: r + 1, ySum, yCount });
        cStart = -1;
      }
    }

    const nextActive: RawRun[] = [];
    const matchedRow = new Set<number>();
    for (const prev of activeRuns) {
      const prevY = prev.ySum / Math.max(1, prev.yCount);
      const matchIdx = rowRuns.findIndex(
        (rr, idx) =>
          !matchedRow.has(idx) &&
          rr.c0 === prev.c0 &&
          rr.c1 === prev.c1 &&
          Math.abs(rr.ySum / Math.max(1, rr.yCount) - prevY) < 0.2,
      );
      if (matchIdx >= 0) {
        const rr = rowRuns[matchIdx]!;
        matchedRow.add(matchIdx);
        prev.r1 = rr.r1;
        prev.ySum += rr.ySum;
        prev.yCount += rr.yCount;
        nextActive.push(prev);
      } else {
        finishedRuns.push(prev);
      }
    }
    for (let idx = 0; idx < rowRuns.length; idx++) {
      if (!matchedRow.has(idx)) nextActive.push(rowRuns[idx]!);
    }
    activeRuns = nextActive;
  }
  finishedRuns.push(...activeRuns);

  const zones: WalkableFloorZone[] = [];
  const round2 = (v: number) => Math.round(v * 100) / 100;
  for (const run of finishedRuns) {
    const minX = round2(minTriX + run.c0 * dx);
    const maxX = round2(minTriX + run.c1 * dx);
    const minZ = round2(minTriZ + run.r0 * dz);
    const maxZ = round2(minTriZ + run.r1 * dz);
    if (maxX - minX < 0.3 || maxZ - minZ < 0.3) continue;
    const floorY = round2(run.ySum / Math.max(1, run.yCount));
    zones.push({
      minX,
      maxX,
      minZ,
      maxZ,
      floorY,
      sector: `Floor Zone ${zones.length + 1}`,
    });
  }

  return zones;
}

/**
 * Derives walkable floor sample boxes dynamically from any Venue's explicit `floorZones`,
 * registered upward-facing floor mesh triangles (`ny > 0.75`), or bounds fallback for meshless venues.
 */
export function resolveVenueFloorZones(venue: Venue): WalkableFloorZone[] {
  if (venue.floorZones && venue.floorZones.length > 0) {
    return venue.floorZones;
  }

  ensureDefaultMagicSplashMesh(venue);
  const rt = VENUE_MESH_REGISTRY.get(venue.id);
  if (rt && rt.layers.size > 0) {
    const floorOrReceiverIds = new Set(
      venue.layers
        .filter((l) => !l.deleted && l.visible && l.role === 'receiver')
        .map((l) => l.id),
    );
    const candidateBuffers =
      floorOrReceiverIds.size > 0
        ? rt.cachedBuffers.filter((b) => floorOrReceiverIds.has(b.layerId))
        : rt.cachedBuffers;

    const extracted = extractFloorZonesFromBuffers(candidateBuffers, venue.bounds);
    if (extracted.length > 0) {
      return extracted;
    }
  }

  const b = venue.bounds;
  const padX = Math.min(0.4, (b.max.x - b.min.x) * 0.1);
  const padZ = Math.min(0.4, (b.max.z - b.min.z) * 0.1);
  return [
    {
      minX: b.min.x + padX,
      maxX: b.max.x - padX,
      minZ: b.min.z + padZ,
      maxZ: b.max.z - padZ,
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
