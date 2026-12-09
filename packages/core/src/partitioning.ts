import { getProjectorSpec, hydrateProjectorHead } from './catalog';
import { boundsSize, getVenueMeshBuffers, raycastVenue, resolveVenueFloorZones } from './geometry';
import type {
  Box3Bounds,
  PartitionOrientation,
  ProjectionTargetPartition,
  ProjectorHead,
  SurfaceMaterialPresetId,
  SurfaceShape,
  Vec3,
  Venue,
  VenueLayer,
} from './types';

export interface SurfaceMaterialPreset {
  id: Exclude<SurfaceMaterialPresetId, 'custom'>;
  label: string;
  reflectance: number;
  screenGain: number;
}

export const SURFACE_MATERIAL_PRESETS: Record<
  Exclude<SurfaceMaterialPresetId, 'custom'>,
  SurfaceMaterialPreset
> = {
  'matte-white-screen': {
    id: 'matte-white-screen',
    label: 'Matte White Screen (Gain 1.0)',
    reflectance: 0.85,
    screenGain: 1.0,
  },
  'white-gypsum-wall': {
    id: 'white-gypsum-wall',
    label: 'Cat Putih / Gypsum Matte',
    reflectance: 0.72,
    screenGain: 0.95,
  },
  'concrete-grey': {
    id: 'concrete-grey',
    label: 'Beton / Plester Abu-abu',
    reflectance: 0.38,
    screenGain: 0.85,
  },
  'dark-charcoal': {
    id: 'dark-charcoal',
    label: 'Dinding Gelap / Charcoal',
    reflectance: 0.14,
    screenGain: 0.8,
  },
  'wet-pool-surface': {
    id: 'wet-pool-surface',
    label: 'Permukaan Basah / Kolam Air',
    reflectance: 0.42,
    screenGain: 0.9,
  },
  'matte-wood': {
    id: 'matte-wood',
    label: 'Kayu / Panel Matte',
    reflectance: 0.32,
    screenGain: 0.85,
  },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function emptyBounds(): Box3Bounds {
  return {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
}

function expandBounds(b: Box3Bounds, x: number, y: number, z: number): void {
  if (x < b.min.x) b.min.x = x;
  if (y < b.min.y) b.min.y = y;
  if (z < b.min.z) b.min.z = z;
  if (x > b.max.x) b.max.x = x;
  if (y > b.max.y) b.max.y = y;
  if (z > b.max.z) b.max.z = z;
}

function defaultMaterialForLayer(
  layer: VenueLayer | undefined,
  venue: Venue,
  isFloor = false,
): {
  presetId: SurfaceMaterialPresetId;
  reflectance: number;
  screenGain: number;
} {
  if (layer?.materialOverride) {
    return {
      presetId: layer.materialOverride.presetId,
      reflectance: layer.materialOverride.reflectance,
      screenGain: layer.materialOverride.screenGain,
    };
  }
  const lowerName = (layer?.name ?? '').toLowerCase();
  if (/kolam|pool|water|air/.test(lowerName)) {
    const p = SURFACE_MATERIAL_PRESETS['wet-pool-surface'];
    return { presetId: p.id, reflectance: p.reflectance, screenGain: p.screenGain };
  }
  if (/kayu|wood|timber/.test(lowerName)) {
    const p = SURFACE_MATERIAL_PRESETS['matte-wood'];
    return { presetId: p.id, reflectance: p.reflectance, screenGain: p.screenGain };
  }
  const refl = venue.reflectance ?? (isFloor ? 0.55 : 0.65);
  const gain = venue.screenGain ?? 1.0;
  return {
    presetId: 'custom',
    reflectance: refl,
    screenGain: gain,
  };
}

function defaultMountY(venue: Venue, targetBounds: Box3Bounds): number {
  if (venue.trusses.length > 0) {
    const avgRig = venue.trusses.reduce((sum, t) => sum + t.yRig, 0) / venue.trusses.length;
    return round2(Math.max(2.2, avgRig));
  }
  const maxY = Number.isFinite(venue.bounds.max.y) ? venue.bounds.max.y : targetBounds.max.y;
  return round2(Math.max(2.4, maxY - 0.5));
}

function classifyWallFromBounds(
  layerBounds: Box3Bounds,
  venueBounds: Box3Bounds,
): { orientation: PartitionOrientation; normal: Vec3; widthM: number; heightM: number; throwM: number; label: string } {
  const lSize = boundsSize(layerBounds);
  const vSize = boundsSize(venueBounds);
  const cx = (layerBounds.min.x + layerBounds.max.x) / 2;
  const cz = (layerBounds.min.z + layerBounds.max.z) / 2;
  const vcx = (venueBounds.min.x + venueBounds.max.x) / 2;
  const vcz = (venueBounds.min.z + venueBounds.max.z) / 2;

  if (lSize.x <= lSize.z) {
    // Wall running along Z, facing along +/-X
    const onLeft = cx <= vcx;
    const normal = onLeft ? { x: 1, y: 0, z: 0 } : { x: -1, y: 0, z: 0 };
    const crossThrow = onLeft
      ? Math.max(1.8, venueBounds.max.x - layerBounds.max.x - 0.6)
      : Math.max(1.8, layerBounds.min.x - venueBounds.min.x - 0.6);
    return {
      orientation: onLeft ? 'wall-left' : 'wall-right',
      normal,
      widthM: round2(Math.max(0.5, lSize.z)),
      heightM: round2(Math.max(0.5, lSize.y)),
      throwM: round2(Math.min(Math.max(1.8, crossThrow), Math.max(2.5, vSize.x * 0.92))),
      label: onLeft ? 'Wall Left' : 'Wall Right',
    };
  }

  // Wall running along X, facing along +/-Z
  const onBack = cz <= vcz;
  const normal = onBack ? { x: 0, y: 0, z: 1 } : { x: 0, y: 0, z: -1 };
  const crossThrow = onBack
    ? Math.max(1.8, venueBounds.max.z - layerBounds.max.z - 0.6)
    : Math.max(1.8, layerBounds.min.z - venueBounds.min.z - 0.6);
  return {
    orientation: onBack ? 'wall-back' : 'wall-front',
    normal,
    widthM: round2(Math.max(0.5, lSize.x)),
    heightM: round2(Math.max(0.5, lSize.y)),
    throwM: round2(Math.min(Math.max(1.8, crossThrow), Math.max(2.5, vSize.z * 0.92))),
    label: onBack ? 'Wall Back' : 'Wall Front',
  };
}

function orientationLabel(ori: PartitionOrientation): string {
  switch (ori) {
    case 'wall-left':
      return 'Dinding Kiri';
    case 'wall-right':
      return 'Dinding Kanan';
    case 'wall-back':
      return 'Dinding Belakang';
    case 'wall-front':
      return 'Dinding Depan';
    case 'floor':
      return 'Lantai Interior';
    case 'ceiling':
      return 'Plafon / Atap';
    case 'pillar':
      return 'Pilar / Kolom';
    default:
      return 'Permukaan Custom';
  }
}

interface TriangleCluster {
  orientation: PartitionOrientation;
  shape: SurfaceShape;
  areaM2: number;
  bounds: Box3Bounds;
  normal: Vec3;
  origin: Vec3;
  tangentU: Vec3;
  tangentV: Vec3;
  widthM: number;
  heightM: number;
  radiusM?: number;
  arcAngleDeg?: number;
  /** Representative point & normal on a facet for clearance raycasting (essential for full 360° cylinders). */
  samplePoint: Vec3;
  sampleNormal: Vec3;
}

interface ParsedTri {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  centX: number; centY: number; centZ: number;
  nx: number; ny: number; nz: number;
  area: number;
  kind: 'floor' | 'ceiling' | 'wall';
  v0: number; v1: number; v2: number;
}

const COS_12_DEG = Math.cos((12 * Math.PI) / 180);
const COS_38_DEG = Math.cos((38 * Math.PI) / 180);

export function computeSurfaceBasis(normal: Vec3): { normal: Vec3; tangentU: Vec3; tangentV: Vec3 } {
  const nLen = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const nx = normal.x / nLen;
  const ny = normal.y / nLen;
  const nz = normal.z / nLen;

  if (Math.abs(ny) >= 0.72) {
    return {
      normal: { x: nx, y: ny, z: nz },
      tangentU: { x: 1, y: 0, z: 0 },
      tangentV: ny >= 0 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 0, z: -1 },
    };
  }

  const hLen = Math.hypot(nx, nz) || 1;
  const ux = nz / hLen;
  const uy = 0;
  const uz = -nx / hLen;

  // tangentV = normal x tangentU (always points upward: vy = nz*ux - nx*uz = hLen > 0)
  const vx = ny * uz - nz * uy;
  const vy = nz * ux - nx * uz;
  const vz = nx * uy - ny * ux;
  const vLen = Math.hypot(vx, vy, vz) || 1;

  return {
    normal: { x: nx, y: ny, z: nz },
    tangentU: { x: ux, y: uy, z: uz },
    tangentV: { x: vx / vLen, y: vy / vLen, z: vz / vLen },
  };
}

function parseMeshTriangles(
  positions: Float32Array,
  normals: Float32Array,
  indices?: Uint32Array,
): { tris: ParsedTri[]; edgeToTris: Map<string, number[]> } {
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
  const tris: ParsedTri[] = [];
  const vertKeyToId = new Map<string, number>();
  let nextVid = 0;
  const getVid = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let id = vertKeyToId.get(key);
    if (id === undefined) {
      id = nextVid++;
      vertKeyToId.set(key, id);
    }
    return id;
  };

  const edgeToTris = new Map<string, number[]>();
  const addEdge = (a: number, b: number, tIdx: number) => {
    if (a === b) return;
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    let list = edgeToTris.get(key);
    if (!list) {
      list = [tIdx];
      edgeToTris.set(key, list);
    } else {
      list.push(tIdx);
    }
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3]! : t * 3;
    const i1 = indices ? indices[t * 3 + 1]! : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2]! : t * 3 + 2;

    const ax = positions[i0 * 3]!;
    const ay = positions[i0 * 3 + 1]!;
    const az = positions[i0 * 3 + 2]!;
    const bx = positions[i1 * 3]!;
    const by = positions[i1 * 3 + 1]!;
    const bz = positions[i1 * 3 + 2]!;
    const cx = positions[i2 * 3]!;
    const cy = positions[i2 * 3 + 1]!;
    const cz = positions[i2 * 3 + 2]!;

    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    const crX = e1y * e2z - e1z * e2y;
    const crY = e1z * e2x - e1x * e2z;
    const crZ = e1x * e2y - e1y * e2x;
    const doubleArea = Math.hypot(crX, crY, crZ);
    if (doubleArea < 1e-6) continue;

    let nx =
      (normals[i0 * 3]! + normals[i1 * 3]! + normals[i2 * 3]!) / 3 || crX / doubleArea;
    let ny =
      (normals[i0 * 3 + 1]! + normals[i1 * 3 + 1]! + normals[i2 * 3 + 1]!) / 3 ||
      crY / doubleArea;
    let nz =
      (normals[i0 * 3 + 2]! + normals[i1 * 3 + 2]! + normals[i2 * 3 + 2]!) / 3 ||
      crZ / doubleArea;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen < 1e-5) {
      nx = crX / doubleArea;
      ny = crY / doubleArea;
      nz = crZ / doubleArea;
    } else {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    }

    const kind: ParsedTri['kind'] =
      Math.abs(ny) >= 0.72 ? (ny >= 0 ? 'floor' : 'ceiling') : 'wall';

    const v0 = getVid(ax, ay, az);
    const v1 = getVid(bx, by, bz);
    const v2 = getVid(cx, cy, cz);
    const tIdx = tris.length;
    tris.push({
      ax, ay, az,
      bx, by, bz,
      cx, cy, cz,
      centX: (ax + bx + cx) / 3,
      centY: (ay + by + cy) / 3,
      centZ: (az + bz + cz) / 3,
      nx, ny, nz,
      area: 0.5 * doubleArea,
      kind,
      v0, v1, v2,
    });
    addEdge(v0, v1, tIdx);
    addEdge(v1, v2, tIdx);
    addEdge(v2, v0, tIdx);
  }

  return { tris, edgeToTris };
}

function buildPlanarClusterFromTriIndices(
  triIndices: number[],
  tris: ParsedTri[],
): TriangleCluster {
  const bounds = emptyBounds();
  let areaM2 = 0;
  let sumNx = 0;
  let sumNy = 0;
  let sumNz = 0;
  let bestTri = tris[triIndices[0]!]!;

  for (const idx of triIndices) {
    const tr = tris[idx]!;
    areaM2 += tr.area;
    sumNx += tr.nx * tr.area;
    sumNy += tr.ny * tr.area;
    sumNz += tr.nz * tr.area;
    expandBounds(bounds, tr.ax, tr.ay, tr.az);
    expandBounds(bounds, tr.bx, tr.by, tr.bz);
    expandBounds(bounds, tr.cx, tr.cy, tr.cz);
    if (tr.area > bestTri.area) bestTri = tr;
  }

  const basis = computeSurfaceBasis({ x: sumNx, y: sumNy, z: sumNz });
  const { normal, tangentU, tangentV } = basis;

  let minU = Infinity, maxU = -Infinity;
  let minV = Infinity, maxV = -Infinity;
  let minN = Infinity, maxN = -Infinity;
  const projectVert = (x: number, y: number, z: number) => {
    const u = x * tangentU.x + y * tangentU.y + z * tangentU.z;
    const v = x * tangentV.x + y * tangentV.y + z * tangentV.z;
    const n = x * normal.x + y * normal.y + z * normal.z;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    if (n < minN) minN = n;
    if (n > maxN) maxN = n;
  };

  for (const idx of triIndices) {
    const tr = tris[idx]!;
    projectVert(tr.ax, tr.ay, tr.az);
    projectVert(tr.bx, tr.by, tr.bz);
    projectVert(tr.cx, tr.cy, tr.cz);
  }

  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const midN = (minN + maxN) / 2;
  const origin: Vec3 = {
    x: round2(tangentU.x * midU + tangentV.x * midV + normal.x * midN),
    y: round2(tangentU.y * midU + tangentV.y * midV + normal.y * midN),
    z: round2(tangentU.z * midU + tangentV.z * midV + normal.z * midN),
  };

  const ori = orientationFromNormal(normal);
  return {
    orientation: ori,
    shape: 'planar',
    areaM2,
    bounds,
    normal: { x: round2(normal.x), y: round2(normal.y), z: round2(normal.z) },
    origin,
    tangentU: { x: round2(tangentU.x), y: round2(tangentU.y), z: round2(tangentU.z) },
    tangentV: { x: round2(tangentV.x), y: round2(tangentV.y), z: round2(tangentV.z) },
    widthM: round2(Math.max(0.5, maxU - minU)),
    heightM: round2(Math.max(0.5, maxV - minV)),
    samplePoint: { x: bestTri.centX, y: bestTri.centY, z: bestTri.centZ },
    sampleNormal: { x: bestTri.nx, y: bestTri.ny, z: bestTri.nz },
  };
}

function hasLocalFreeSpaceInFront(
  samplePoint: Vec3,
  sampleNormal: Vec3,
  venue: Venue | undefined,
  hasFloorInVenue: boolean,
): boolean {
  if (!venue) return true;
  const nLen = Math.hypot(sampleNormal.x, sampleNormal.y, sampleNormal.z) || 1;
  const nx = sampleNormal.x / nLen;
  const ny = sampleNormal.y / nLen;
  const nz = sampleNormal.z / nLen;

  const vb = venue.bounds;
  const probeX = samplePoint.x + nx * 0.35;
  const probeZ = samplePoint.z + nz * 0.35;
  const outsideBoundsXZ =
    probeX < vb.min.x - 0.05 ||
    probeX > vb.max.x + 0.05 ||
    probeZ < vb.min.z - 0.05 ||
    probeZ > vb.max.z + 0.05;

  const fwdOrigin = {
    x: samplePoint.x + nx * 0.05,
    y: samplePoint.y + ny * 0.05,
    z: samplePoint.z + nz * 0.05,
  };
  const fwdHit = raycastVenue(fwdOrigin, { x: nx, y: ny, z: nz }, venue, ['receiver', 'occluder']);

  // Reject solid-wall internal cavity faces (immediately blocked within 0.25m)
  if (fwdHit.hit && fwdHit.distanceM < 0.25) {
    return false;
  }

  // Reject outer exterior shell faces pointing out past venue.bounds into void
  if (outsideBoundsXZ && !fwdHit.hit) {
    return false;
  }

  // Reject re-entrant L/U-hall exterior courtyard faces when no opposite wall AND no interior floor exist in front
  if (!fwdHit.hit && hasFloorInVenue) {
    const downOrigin = {
      x: samplePoint.x + nx * 0.6,
      y: samplePoint.y,
      z: samplePoint.z + nz * 0.6,
    };
    const downHit = raycastVenue(downOrigin, { x: 0, y: -1, z: 0 }, venue, ['receiver']);
    if (!downHit.hit) {
      return false;
    }
  }

  return true;
}

function clusterTrianglesByOrientation(
  positions: Float32Array,
  normals: Float32Array,
  indices?: Uint32Array,
  venue?: Venue,
  hasFloorInVenue = false,
): TriangleCluster[] {
  const { tris, edgeToTris } = parseMeshTriangles(positions, normals, indices);
  if (tris.length === 0) return [];

  // Build per-triangle neighbor list from shared quantized edges
  const triNeighbors: number[][] = Array.from({ length: tris.length }, () => []);
  for (const list of edgeToTris.values()) {
    if (list.length < 2) continue;
    // Cap fanout on pathological non-manifold edges
    const cap = Math.min(list.length, 8);
    for (let i = 0; i < cap; i++) {
      for (let j = i + 1; j < cap; j++) {
        triNeighbors[list[i]!]!.push(list[j]!);
        triNeighbors[list[j]!]!.push(list[i]!);
      }
    }
  }

  // Pass 1: Connected-components planar BFS (separates corridors, preserves niches/steps < 0.9m)
  const triToComp = new Int32Array(tris.length).fill(-1);
  const compTriLists: number[][] = [];
  const compClusters: TriangleCluster[] = [];

  for (let start = 0; start < tris.length; start++) {
    if (triToComp[start] !== -1) continue;
    const seed = tris[start]!;
    const compId = compTriLists.length;
    const queue = [start];
    const members: number[] = [];
    triToComp[start] = compId;

    while (queue.length > 0) {
      const curIdx = queue.pop()!;
      members.push(curIdx);
      for (const nbIdx of triNeighbors[curIdx]!) {
        if (triToComp[nbIdx] !== -1) continue;
        const nb = tris[nbIdx]!;
        if (nb.kind !== seed.kind) continue;
        const nDot = nb.nx * seed.nx + nb.ny * seed.ny + nb.nz * seed.nz;
        if (nDot < COS_12_DEG) continue;
        const planeDelta = Math.abs(
          (nb.centX - seed.centX) * seed.nx +
            (nb.centY - seed.centY) * seed.ny +
            (nb.centZ - seed.centZ) * seed.nz,
        );
        if (planeDelta > 0.14) continue;
        triToComp[nbIdx] = compId;
        queue.push(nbIdx);
      }
    }

    compTriLists.push(members);
    compClusters.push(buildPlanarClusterFromTriIndices(members, tris));
  }

  // Pass 2: Detect smooth azimuth-varying connected wall strips as curved/cylindrical surfaces
  const compAdj: Set<number>[] = Array.from({ length: compClusters.length }, () => new Set());
  for (const list of edgeToTris.values()) {
    if (list.length < 2) continue;
    const cap = Math.min(list.length, 8);
    for (let i = 0; i < cap; i++) {
      const cA = triToComp[list[i]!]!;
      for (let j = i + 1; j < cap; j++) {
        const cB = triToComp[list[j]!]!;
        if (cA !== cB && cA >= 0 && cB >= 0) {
          compAdj[cA]!.add(cB);
          compAdj[cB]!.add(cA);
        }
      }
    }
  }

  const visitedComp = new Uint8Array(compClusters.length);
  const mergedClusters: TriangleCluster[] = [];

  for (let cId = 0; cId < compClusters.length; cId++) {
    if (visitedComp[cId]) continue;
    const base = compClusters[cId]!;
    const isVerticalWall =
      base.orientation !== 'floor' &&
      base.orientation !== 'ceiling' &&
      Math.abs(base.normal.y) < 0.35;

    if (!isVerticalWall) {
      visitedComp[cId] = 1;
      mergedClusters.push(base);
      continue;
    }

    // BFS across smoothly curving adjacent vertical wall facets
    const chain: number[] = [];
    const q = [cId];
    visitedComp[cId] = 1;
    while (q.length > 0) {
      const cur = q.pop()!;
      chain.push(cur);
      const curC = compClusters[cur]!;
      const curH = Math.max(0.2, curC.bounds.max.y - curC.bounds.min.y);
      for (const nb of compAdj[cur]!) {
        if (visitedComp[nb]) continue;
        const nbC = compClusters[nb]!;
        if (nbC.orientation === 'floor' || nbC.orientation === 'ceiling') continue;
        if (Math.abs(nbC.normal.y) >= 0.35) continue;
        const nDot =
          curC.normal.x * nbC.normal.x +
          curC.normal.y * nbC.normal.y +
          curC.normal.z * nbC.normal.z;
        if (nDot < COS_38_DEG) continue;
        const nbH = Math.max(0.2, nbC.bounds.max.y - nbC.bounds.min.y);
        const yOverlap =
          Math.min(curC.bounds.max.y, nbC.bounds.max.y) -
          Math.max(curC.bounds.min.y, nbC.bounds.min.y);
        if (yOverlap < 0.5 * Math.min(curH, nbH)) continue;
        visitedComp[nb] = 1;
        q.push(nb);
      }
    }

    if (chain.length < 3) {
      for (const id of chain) mergedClusters.push(compClusters[id]!);
      continue;
    }

    // Measure azimuth sweep across the connected vertical facets
    const azimuths = chain
      .map((id) => Math.atan2(compClusters[id]!.normal.z, compClusters[id]!.normal.x))
      .sort((a, b) => a - b);
    let maxGap = 0;
    for (let i = 0; i < azimuths.length; i++) {
      const a = azimuths[i]!;
      const b = i + 1 < azimuths.length ? azimuths[i + 1]! : azimuths[0]! + Math.PI * 2;
      const gap = b - a;
      if (gap > maxGap) maxGap = gap;
    }
    const rawSpan = Math.max(0, Math.PI * 2 - maxGap);
    const avgStep = rawSpan / Math.max(1, azimuths.length - 1);
    const arcRad = Math.min(Math.PI * 2, rawSpan + avgStep);
    const arcAngleDeg = (arcRad * 180) / Math.PI;

    if (arcAngleDeg < 20) {
      // Nearly flat coplanar chain — keep individual facets or merge if same plane
      for (const id of chain) mergedClusters.push(compClusters[id]!);
      continue;
    }

    // Merge into one curved/cylindrical surface cluster!
    const mBounds = emptyBounds();
    let totalArea = 0;
    let arcLengthM = 0;
    let sumNx = 0;
    let sumNy = 0;
    let sumNz = 0;
    let sumOx = 0;
    let sumOy = 0;
    let sumOz = 0;
    let bestFacet = compClusters[chain[0]!]!;

    for (const id of chain) {
      const fc = compClusters[id]!;
      totalArea += fc.areaM2;
      arcLengthM += fc.widthM;
      sumNx += fc.normal.x * fc.areaM2;
      sumNy += fc.normal.y * fc.areaM2;
      sumNz += fc.normal.z * fc.areaM2;
      sumOx += fc.origin.x * fc.areaM2;
      sumOy += fc.origin.y * fc.areaM2;
      sumOz += fc.origin.z * fc.areaM2;
      expandBounds(mBounds, fc.bounds.min.x, fc.bounds.min.y, fc.bounds.min.z);
      expandBounds(mBounds, fc.bounds.max.x, fc.bounds.max.y, fc.bounds.max.z);
      if (fc.areaM2 > bestFacet.areaM2) bestFacet = fc;
    }

    const avgNLen = Math.hypot(sumNx, sumNy, sumNz);
    const repNormal =
      avgNLen > 0.1 * totalArea
        ? { x: sumNx / avgNLen, y: sumNy / avgNLen, z: sumNz / avgNLen }
        : bestFacet.normal;
    const basis = computeSurfaceBasis(repNormal);
    const radiusM = round2(arcLengthM / Math.max(0.15, arcRad));
    const heightM = round2(Math.max(0.5, mBounds.max.y - mBounds.min.y));

    mergedClusters.push({
      orientation: arcAngleDeg >= 90 ? 'custom' : orientationFromNormal(basis.normal),
      shape: 'cylinder',
      areaM2: totalArea,
      bounds: mBounds,
      normal: { x: round2(basis.normal.x), y: round2(basis.normal.y), z: round2(basis.normal.z) },
      origin: {
        x: round2(sumOx / Math.max(1e-5, totalArea)),
        y: round2(sumOy / Math.max(1e-5, totalArea)),
        z: round2(sumOz / Math.max(1e-5, totalArea)),
      },
      tangentU: {
        x: round2(basis.tangentU.x),
        y: round2(basis.tangentU.y),
        z: round2(basis.tangentU.z),
      },
      tangentV: {
        x: round2(basis.tangentV.x),
        y: round2(basis.tangentV.y),
        z: round2(basis.tangentV.z),
      },
      widthM: round2(Math.max(0.5, arcLengthM)),
      heightM,
      radiusM,
      arcAngleDeg: round2(arcAngleDeg),
      samplePoint: bestFacet.samplePoint,
      sampleNormal: bestFacet.sampleNormal,
    });
  }

  // Pass 3: Local free-space visibility / clearance check for wall clusters
  const validClusters = mergedClusters.filter((c) => {
    if (c.orientation === 'floor' || c.orientation === 'ceiling') return true;
    return hasLocalFreeSpaceInFront(c.samplePoint, c.sampleNormal, venue, hasFloorInVenue);
  });

  return validClusters.sort((a, b) => b.areaM2 - a.areaM2);
}

function measureFloorAvailableThrow(
  centerX: number,
  floorY: number,
  centerZ: number,
  venue: Venue,
  fallbackMountY: number,
): { mountY: number; availableThrowM: number } {
  let effectiveCeilingY = Infinity;

  // Raycast upward (+Y) to actual overhead ceiling / soffit / truss geometry
  const upHit = raycastVenue(
    { x: centerX, y: floorY + 0.15, z: centerZ },
    { x: 0, y: 1, z: 0 },
    venue,
    ['receiver', 'occluder', 'truss'],
  );
  if (upHit.hit && upHit.distanceM > 0.4) {
    effectiveCeilingY = Math.min(effectiveCeilingY, floorY + 0.15 + upHit.distanceM);
  }

  // Also check explicit soffit obstacles directly above this floor point
  for (const s of venue.soffits) {
    if (
      centerX >= s.bounds.min.x &&
      centerX <= s.bounds.max.x &&
      centerZ >= s.bounds.min.z &&
      centerZ <= s.bounds.max.z &&
      s.undersideY > floorY + 0.5
    ) {
      effectiveCeilingY = Math.min(effectiveCeilingY, s.undersideY);
    }
  }

  if (Number.isFinite(effectiveCeilingY)) {
    const clearMountY = Math.max(floorY + 1.0, effectiveCeilingY - 0.35);
    const mountY =
      venue.trusses.length > 0 ? Math.min(fallbackMountY, clearMountY) : clearMountY;
    return {
      mountY: round2(mountY),
      availableThrowM: round2(Math.max(1.0, mountY - floorY)),
    };
  }

  return {
    mountY: round2(fallbackMountY),
    availableThrowM: round2(Math.max(1.2, fallbackMountY - floorY)),
  };
}

function measureAvailableThrow(
  surfaceCenter: Vec3,
  inwardNormal: Vec3,
  venue: Venue,
  fallbackThrowM: number,
): number {
  const origin = {
    x: surfaceCenter.x + inwardNormal.x * 0.2,
    y: surfaceCenter.y + inwardNormal.y * 0.2,
    z: surfaceCenter.z + inwardNormal.z * 0.2,
  };
  const hit = raycastVenue(origin, inwardNormal, venue, ['receiver', 'occluder']);
  if (hit.hit && hit.distanceM > 0.8) {
    return round2(Math.max(1.2, Math.min(25, hit.distanceM - 0.15)));
  }
  return round2(Math.max(1.2, fallbackThrowM));
}

/**
 * Automatically partitions an imported 3D Venue into concrete projection target
 * surfaces (walls, floor, pillars, optional ceiling) with real-world 1:1 m dimensions,
 * BVH-measured throw clearance, and per-layer surface material defaults.
 */
export function extractVenueTargetPartitions(
  venue: Venue,
  options: {
    includePillars?: boolean;
    includeCeiling?: boolean;
    targetOverlapPct?: number;
    layerIds?: string[];
  } = {},
): ProjectionTargetPartition[] {
  const overlapPct = Math.max(0, Math.min(45, options.targetOverlapPct ?? 18));
  const buffers = getVenueMeshBuffers(venue.id) ?? [];
  const bufferByLayer = new Map(buffers.map((b) => [b.layerId, b]));
  const venueSize = boundsSize(venue.bounds);
  const partitions: ProjectionTargetPartition[] = [];

  // Detect whether the venue has any floor geometry (used for L/U-hall exterior courtyard filtering)
  const hasFloorInVenue =
    venue.layers.some(
      (l) =>
        !l.deleted &&
        l.visible &&
        l.role === 'receiver' &&
        (l.id.includes('floor') ||
          /lantai|floor/i.test(l.name) ||
          (l.bounds.max.y - l.bounds.min.y < 0.3 && l.bounds.min.y <= venue.bounds.min.y + 0.6)),
    ) || (venue.floorZones !== undefined && venue.floorZones.length > 0);

  for (const layer of venue.layers) {
    if (layer.deleted || !layer.visible || layer.role === 'excluded' || layer.role === 'truss') continue;
    if (options.layerIds && options.layerIds.length > 0 && !options.layerIds.includes(layer.id)) {
      continue;
    }

    const lSize = boundsSize(layer.bounds);
    const lowerName = layer.name.toLowerCase();
    const isPillar =
      layer.role === 'occluder' || /kol\d*|kolom|pillar|tiang|column/i.test(lowerName);

    if (isPillar) {
      const mat = defaultMaterialForLayer(layer, venue, false);
      const heightM = round2(Math.max(0.8, lSize.y));
      const widthM = round2(Math.max(0.4, Math.max(lSize.x, lSize.z)));
      const mountY = defaultMountY(venue, layer.bounds);
      const pCx = (layer.bounds.min.x + layer.bounds.max.x) / 2;
      const pCy = (layer.bounds.min.y + layer.bounds.max.y) / 2;
      const pCz = (layer.bounds.min.z + layer.bounds.max.z) / 2;
      const vCx = (venue.bounds.min.x + venue.bounds.max.x) / 2;
      const vCz = (venue.bounds.min.z + venue.bounds.max.z) / 2;
      const rLen = Math.hypot(vCx - pCx, vCz - pCz) || 1;
      const pillarNorm: Vec3 = {
        x: round2((vCx - pCx) / rLen),
        y: 0,
        z: round2((vCz - pCz) / rLen),
      };
      const throwM = measureAvailableThrow(
        { x: pCx, y: pCy, z: pCz },
        pillarNorm,
        venue,
        Math.max(2.0, Math.min(8.0, Math.min(venueSize.x, venueSize.z) * 0.4)),
      );
      partitions.push({
        id: `part-${layer.id}-pillar`,
        name: `${layer.name} (Pilar)`,
        layerId: layer.id,
        orientation: 'pillar',
        normal: pillarNorm,
        bounds: layer.bounds,
        widthM,
        heightM,
        areaM2: round2(widthM * heightM),
        availableThrowM: throwM,
        mountY,
        enabled: options.layerIds?.includes(layer.id) ? true : Boolean(options.includePillars),
        materialPresetId: mat.presetId,
        reflectance: mat.reflectance,
        screenGain: mat.screenGain,
        targetOverlapPct: overlapPct,
        subZonesX: 1,
        subZonesY: 1,
        note: 'Objek kolom / tiang: aktifkan hanya jika ingin dipetakan (wrap/masking).',
      });
      continue;
    }

    const isHorizontalFloor =
      layer.id.includes('floor') ||
      lowerName.includes('lantai') ||
      lowerName.includes('floor') ||
      (lSize.y < 0.3 && layer.bounds.min.y <= venue.bounds.min.y + 0.6);

    if (isHorizontalFloor) {
      const mat = defaultMaterialForLayer(layer, venue, true);
      const fallbackMountY = defaultMountY(venue, layer.bounds);
      const floorY = round2((layer.bounds.min.y + layer.bounds.max.y) / 2);
      const widthM = round2(Math.max(1.0, lSize.x));
      const heightM = round2(Math.max(1.0, lSize.z));
      const floorBuf = bufferByLayer.get(layer.id);
      let realArea = round2(widthM * heightM);
      if (floorBuf) {
        const floorClusters = clusterTrianglesByOrientation(
          floorBuf.positions,
          floorBuf.normals,
          floorBuf.indices,
        );
        const topSum = floorClusters
          .filter((c) => c.orientation === 'floor')
          .reduce((acc, c) => acc + c.areaM2, 0);
        if (topSum > 0.25) realArea = round2(topSum);
      }
      const fCx = (layer.bounds.min.x + layer.bounds.max.x) / 2;
      const fCz = (layer.bounds.min.z + layer.bounds.max.z) / 2;
      const overhead = measureFloorAvailableThrow(fCx, floorY, fCz, venue, fallbackMountY);
      partitions.push({
        id: `part-${layer.id}-floor`,
        name: `${layer.name} (Lantai)`,
        layerId: layer.id,
        orientation: 'floor',
        normal: { x: 0, y: 1, z: 0 },
        origin: { x: round2(fCx), y: floorY, z: round2(fCz) },
        tangentU: { x: 1, y: 0, z: 0 },
        tangentV: { x: 0, y: 0, z: 1 },
        shape: 'planar',
        bounds: layer.bounds,
        widthM,
        heightM,
        areaM2: realArea,
        availableThrowM: overhead.availableThrowM,
        mountY: overhead.mountY,
        enabled: true,
        materialPresetId: mat.presetId,
        reflectance: mat.reflectance,
        screenGain: mat.screenGain,
        targetOverlapPct: overlapPct,
        subZonesX: 1,
        subZonesY: 1,
      });
      continue;
    }

    const meshBuf = bufferByLayer.get(layer.id);
    if (meshBuf) {
      const clusters = clusterTrianglesByOrientation(
        meshBuf.positions,
        meshBuf.normals,
        meshBuf.indices,
        venue,
        hasFloorInVenue,
      );
      const oriCounts = new Map<PartitionOrientation, number>();
      let emitted = 0;
      for (const data of clusters) {
        if (data.areaM2 < 1.0) continue;
        const ori = data.orientation;
        const idxForOri = oriCounts.get(ori) ?? 0;
        oriCounts.set(ori, idxForOri + 1);

        const norm = data.normal;
        const isFloor = ori === 'floor' || ori === 'ceiling';
        const mat = defaultMaterialForLayer(layer, venue, isFloor);
        const fallbackMountY = defaultMountY(venue, data.bounds);
        const widthM = data.widthM;
        const heightM = data.heightM;
        const cCenter: Vec3 = data.origin;
        const fallbackThrow =
          ori === 'floor'
            ? Math.max(1.8, fallbackMountY - data.bounds.max.y)
            : ori === 'ceiling'
              ? Math.max(1.8, data.bounds.min.y - (venue.bounds.min.y + 1.2))
              : ori === 'wall-left' || ori === 'wall-right'
                ? Math.max(2.0, venueSize.x - 0.8)
                : Math.max(2.0, venueSize.z - 0.8);

        let mountY = fallbackMountY;
        let throwM: number;
        if (ori === 'floor') {
          const overhead = measureFloorAvailableThrow(
            cCenter.x,
            data.bounds.max.y,
            cCenter.z,
            venue,
            fallbackMountY,
          );
          mountY = overhead.mountY;
          throwM = overhead.availableThrowM;
        } else {
          if (ori !== 'ceiling' && data.bounds.max.y - data.bounds.min.y >= 1.2) {
            mountY = round2(
              Math.max(
                data.bounds.min.y + 1.2,
                Math.min(fallbackMountY, data.bounds.max.y - 0.25),
              ),
            );
          }
          throwM = measureAvailableThrow(
            data.shape === 'cylinder' ? data.samplePoint : cCenter,
            data.shape === 'cylinder' ? data.sampleNormal : norm,
            venue,
            fallbackThrow,
          );
        }

        const idSuffix = idxForOri === 0 ? ori : `${ori}-${idxForOri + 1}`;
        const shapeTag = data.shape === 'cylinder' ? ' (Curved)' : '';
        const labelSuffix =
          idxForOri === 0
            ? `${orientationLabel(ori)}${shapeTag}`
            : `${orientationLabel(ori)}${shapeTag} #${idxForOri + 1}`;
        partitions.push({
          id: `part-${layer.id}-${idSuffix}`,
          name: `${layer.name} · ${labelSuffix}`,
          layerId: layer.id,
          orientation: ori,
          normal: norm,
          origin: data.origin,
          tangentU: data.tangentU,
          tangentV: data.tangentV,
          shape: data.shape,
          radiusM: data.radiusM,
          arcAngleDeg: data.arcAngleDeg,
          bounds: data.bounds,
          widthM,
          heightM,
          areaM2: round2(data.areaM2),
          availableThrowM: throwM,
          mountY,
          enabled: ori !== 'ceiling' || Boolean(options.includeCeiling),
          materialPresetId: mat.presetId,
          reflectance: mat.reflectance,
          screenGain: mat.screenGain,
          targetOverlapPct: overlapPct,
          subZonesX: 1,
          subZonesY: 1,
        });
        emitted++;
      }
      if (emitted > 0) continue;
    }

    // Single directional wall or architectural panel without registered mesh buffer
    const wall = classifyWallFromBounds(layer.bounds, venue.bounds);
    const wallBasis = computeSurfaceBasis(wall.normal);
    const mat = defaultMaterialForLayer(layer, venue, false);
    const mountY = defaultMountY(venue, layer.bounds);
    partitions.push({
      id: `part-${layer.id}-${wall.orientation}`,
      name: `${layer.name} (${orientationLabel(wall.orientation)})`,
      layerId: layer.id,
      orientation: wall.orientation,
      normal: wall.normal,
      origin: {
        x: round2((layer.bounds.min.x + layer.bounds.max.x) / 2),
        y: round2((layer.bounds.min.y + layer.bounds.max.y) / 2),
        z: round2((layer.bounds.min.z + layer.bounds.max.z) / 2),
      },
      tangentU: {
        x: round2(wallBasis.tangentU.x),
        y: round2(wallBasis.tangentU.y),
        z: round2(wallBasis.tangentU.z),
      },
      tangentV: {
        x: round2(wallBasis.tangentV.x),
        y: round2(wallBasis.tangentV.y),
        z: round2(wallBasis.tangentV.z),
      },
      shape: 'planar',
      bounds: layer.bounds,
      widthM: wall.widthM,
      heightM: wall.heightM,
      areaM2: round2(wall.widthM * wall.heightM),
      availableThrowM: wall.throwM,
      mountY,
      enabled: true,
      materialPresetId: mat.presetId,
      reflectance: mat.reflectance,
      screenGain: mat.screenGain,
      targetOverlapPct: overlapPct,
      subZonesX: 1,
      subZonesY: 1,
    });
  }

  // Fallback for venues without explicit floor partition (only when entire venue or floor layer is active)
  const allowSyntheticFloor =
    !options.layerIds ||
    options.layerIds.length === 0 ||
    options.layerIds.includes('layer-interior-floor');
  if (!partitions.some((p) => p.orientation === 'floor') && allowSyntheticFloor) {
    const zones = resolveVenueFloorZones(venue);
    const totalW = Math.max(2, round2(venueSize.x));
    const totalD = Math.max(2, round2(venueSize.z));
    const fy = zones[0]?.floorY ?? venue.bounds.min.y;
    const fCx = (venue.bounds.min.x + venue.bounds.max.x) / 2;
    const fCz = (venue.bounds.min.z + venue.bounds.max.z) / 2;
    const fallbackMountY = defaultMountY(venue, venue.bounds);
    const overhead = measureFloorAvailableThrow(fCx, fy, fCz, venue, fallbackMountY);
    const mat = defaultMaterialForLayer(undefined, venue, true);
    partitions.push({
      id: 'part-synthetic-floor',
      name: 'Lantai Interior (Auto)',
      layerId: 'layer-interior-floor',
      orientation: 'floor',
      normal: { x: 0, y: 1, z: 0 },
      origin: { x: round2(fCx), y: round2(fy), z: round2(fCz) },
      tangentU: { x: 1, y: 0, z: 0 },
      tangentV: { x: 0, y: 0, z: 1 },
      shape: 'planar',
      bounds: {
        min: { x: venue.bounds.min.x, y: fy, z: venue.bounds.min.z },
        max: { x: venue.bounds.max.x, y: fy + 0.05, z: venue.bounds.max.z },
      },
      widthM: totalW,
      heightM: totalD,
      areaM2: round2(totalW * totalD),
      availableThrowM: overhead.availableThrowM,
      mountY: overhead.mountY,
      enabled: true,
      materialPresetId: mat.presetId,
      reflectance: mat.reflectance,
      screenGain: mat.screenGain,
      targetOverlapPct: overlapPct,
      subZonesX: 1,
      subZonesY: 1,
    });
  }

  return partitions;
}

/**
 * Splits a single ProjectionTargetPartition into a `cols × rows` sub-grid along its
 * true local `(tangentU, tangentV)` OBB basis (working accurately on diagonal and arbitrary-angle walls)
 * while preserving world-space bounds, total surface area, throw distance, and material properties.
 */
export function splitTargetPartition(
  partition: ProjectionTargetPartition,
  colsInput: number,
  rowsInput: number,
): ProjectionTargetPartition[] {
  const cols = Math.max(1, Math.min(6, Math.round(colsInput)));
  const rows = Math.max(1, Math.min(4, Math.round(rowsInput)));
  if (cols === 1 && rows === 1) {
    return [{ ...partition, subZonesX: 1, subZonesY: 1 }];
  }

  const out: ProjectionTargetPartition[] = [];
  const b = partition.bounds;
  const subW = round2(partition.widthM / cols);
  const subH = round2(partition.heightM / rows);
  const basis = computeSurfaceBasis(partition.normal);
  const tU = partition.tangentU ?? basis.tangentU;
  const tV = partition.tangentV ?? basis.tangentV;
  const n = basis.normal;
  const origin: Vec3 = partition.origin ?? {
    x: (b.min.x + b.max.x) / 2,
    y: (b.min.y + b.max.y) / 2,
    z: (b.min.z + b.max.z) / 2,
  };

  // Preserve slight normal-axis thickness if the parent bounds had any (e.g. floor slab or thick wall)
  const bSize = boundsSize(b);
  const halfThickN = Math.min(
    0.1,
    Math.abs(n.x * bSize.x) + Math.abs(n.y * bSize.y) + Math.abs(n.z * bSize.z) > 0.01
      ? (Math.abs(n.x) * bSize.x + Math.abs(n.y) * bSize.y + Math.abs(n.z) * bSize.z) * 0.5
      : 0,
  );

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const du0 = (c / cols - 0.5) * partition.widthM;
      const du1 = ((c + 1) / cols - 0.5) * partition.widthM;
      const dv0 = (r / rows - 0.5) * partition.heightM;
      const dv1 = ((r + 1) / rows - 0.5) * partition.heightM;
      const duMid = (du0 + du1) / 2;
      const dvMid = (dv0 + dv1) / 2;

      const subBounds = emptyBounds();
      for (const du of [du0, du1]) {
        for (const dv of [dv0, dv1]) {
          for (const dn of halfThickN > 1e-4 ? [-halfThickN, halfThickN] : [0]) {
            expandBounds(
              subBounds,
              origin.x + tU.x * du + tV.x * dv + n.x * dn,
              origin.y + tU.y * du + tV.y * dv + n.y * dn,
              origin.z + tU.z * du + tV.z * dv + n.z * dn,
            );
          }
        }
      }

      const subOrigin: Vec3 = {
        x: round2(origin.x + tU.x * duMid + tV.x * dvMid),
        y: round2(origin.y + tU.y * duMid + tV.y * dvMid),
        z: round2(origin.z + tU.z * duMid + tV.z * dvMid),
      };

      out.push({
        ...partition,
        id: `${partition.id}-r${r + 1}c${c + 1}`,
        name: `${partition.name} [${r + 1},${c + 1}]`,
        origin: subOrigin,
        tangentU: { x: round2(tU.x), y: round2(tU.y), z: round2(tU.z) },
        tangentV: { x: round2(tV.x), y: round2(tV.y), z: round2(tV.z) },
        bounds: subBounds,
        widthM: subW,
        heightM: subH,
        areaM2: round2(subW * subH),
        subZonesX: 1,
        subZonesY: 1,
      });
    }
  }
  return out;
}

function resolveViewerFacingNormal(
  rawNormal: Vec3,
  point: Vec3,
  venue: Venue,
  cameraPos?: Vec3,
): Vec3 {
  const nLen = Math.hypot(rawNormal.x, rawNormal.y, rawNormal.z) || 1;
  let nx = rawNormal.x / nLen;
  let ny = rawNormal.y / nLen;
  let nz = rawNormal.z / nLen;

  const ref = cameraPos ?? {
    x: (venue.bounds.min.x + venue.bounds.max.x) / 2,
    y: (venue.bounds.min.y + venue.bounds.max.y) / 2,
    z: (venue.bounds.min.z + venue.bounds.max.z) / 2,
  };
  const toViewerX = ref.x - point.x;
  const toViewerY = ref.y - point.y;
  const toViewerZ = ref.z - point.z;
  if (nx * toViewerX + ny * toViewerY + nz * toViewerZ < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  return { x: round2(nx), y: round2(ny), z: round2(nz) };
}

function orientationFromNormal(n: Vec3): PartitionOrientation {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) {
    return n.y >= 0 ? 'floor' : 'ceiling';
  }
  if (ax >= az) {
    return n.x >= 0 ? 'wall-left' : 'wall-right';
  }
  return n.z >= 0 ? 'wall-back' : 'wall-front';
}

/**
 * Toggles or creates a projection target partition directly from a 3D surface click
 * (wall, floor, pillar, or ceiling) so users can point-and-pick surfaces in the viewport
 * instead of guessing IDs in a list.
 */
export function toggleSurfaceTargetFromPick(
  venue: Venue,
  existingPartitions: ProjectionTargetPartition[] | undefined,
  pick: { point: Vec3; normal: Vec3; layerId: string; cameraPos?: Vec3 },
): { partitions: ProjectionTargetPartition[]; toggledId: string; enabled: boolean } {
  const current =
    existingPartitions && existingPartitions.length > 0
      ? existingPartitions.map((p) => ({ ...p }))
      : extractVenueTargetPartitions(venue);

  const faceNormal = resolveViewerFacingNormal(pick.normal, pick.point, venue, pick.cameraPos);
  const ori = orientationFromNormal(faceNormal);

  const normalAligned = (a: Vec3, b: Vec3) => {
    const la = Math.hypot(a.x, a.y, a.z) || 1;
    const lb = Math.hypot(b.x, b.y, b.z) || 1;
    return (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb) >= 0.82;
  };

  // 1) Exact layerId + matching normal/orientation + contains point
  const candidates = current.filter(
    (p) =>
      p.layerId === pick.layerId &&
      (normalAligned(p.normal, faceNormal) || p.orientation === ori || p.orientation === 'pillar'),
  );
  let matched = candidates.find(
    (p) =>
      pick.point.x >= p.bounds.min.x - 0.6 &&
      pick.point.x <= p.bounds.max.x + 0.6 &&
      pick.point.y >= p.bounds.min.y - 0.6 &&
      pick.point.y <= p.bounds.max.y + 0.6 &&
      pick.point.z >= p.bounds.min.z - 0.6 &&
      pick.point.z <= p.bounds.max.z + 0.6,
  );
  if (!matched && candidates.length > 0) {
    matched = candidates[0];
  }
  if (!matched) {
    matched = current.find(
      (p) =>
        (normalAligned(p.normal, faceNormal) || p.orientation === ori) &&
        pick.point.x >= p.bounds.min.x - 0.8 &&
        pick.point.x <= p.bounds.max.x + 0.8 &&
        pick.point.y >= p.bounds.min.y - 0.8 &&
        pick.point.y <= p.bounds.max.y + 0.8 &&
        pick.point.z >= p.bounds.min.z - 0.8 &&
        pick.point.z <= p.bounds.max.z + 0.8,
    );
  }

  if (matched) {
    const nextEnabled = !matched.enabled;
    const nextList = current.map((p) =>
      p.id === matched!.id ? { ...p, enabled: nextEnabled } : p,
    );
    return { partitions: nextList, toggledId: matched.id, enabled: nextEnabled };
  }

  const layer = venue.layers.find((l) => l.id === pick.layerId);
  const vSize = boundsSize(venue.bounds);
  const isHorizontal = ori === 'floor' || ori === 'ceiling';
  const fallbackMountY = defaultMountY(venue, venue.bounds);
  const synthId = `part-pick-${pick.layerId}-${ori}-${current.length + 1}`;
  const mat = defaultMaterialForLayer(layer, venue, ori === 'floor');

  // 2) Region-grow coplanar connected triangles around the clicked point when mesh buffer is available
  const layerBuf = getVenueMeshBuffers(venue.id)?.find((b) => b.layerId === pick.layerId);
  if (layerBuf && layerBuf.positions.length >= 9) {
    const { tris, edgeToTris } = parseMeshTriangles(
      layerBuf.positions,
      layerBuf.normals,
      layerBuf.indices,
    );
    let seedIdx = -1;
    let bestDistSq = Infinity;
    for (let i = 0; i < tris.length; i++) {
      const tr = tris[i]!;
      const dot = tr.nx * faceNormal.x + tr.ny * faceNormal.y + tr.nz * faceNormal.z;
      if (Math.abs(dot) < 0.78) continue;
      const dSq =
        (tr.centX - pick.point.x) ** 2 +
        (tr.centY - pick.point.y) ** 2 +
        (tr.centZ - pick.point.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        seedIdx = i;
      }
    }

    if (seedIdx >= 0) {
      const triNeighbors: number[][] = Array.from({ length: tris.length }, () => []);
      for (const list of edgeToTris.values()) {
        if (list.length < 2) continue;
        const cap = Math.min(list.length, 8);
        for (let i = 0; i < cap; i++) {
          for (let j = i + 1; j < cap; j++) {
            triNeighbors[list[i]!]!.push(list[j]!);
            triNeighbors[list[j]!]!.push(list[i]!);
          }
        }
      }
      const seed = tris[seedIdx]!;
      const visited = new Uint8Array(tris.length);
      const queue = [seedIdx];
      const grown: number[] = [];
      visited[seedIdx] = 1;
      while (queue.length > 0) {
        const cur = queue.pop()!;
        grown.push(cur);
        for (const nbIdx of triNeighbors[cur]!) {
          if (visited[nbIdx]) continue;
          const nb = tris[nbIdx]!;
          const dot = nb.nx * seed.nx + nb.ny * seed.ny + nb.nz * seed.nz;
          if (dot < COS_12_DEG) continue;
          const planeDelta = Math.abs(
            (nb.centX - seed.centX) * seed.nx +
              (nb.centY - seed.centY) * seed.ny +
              (nb.centZ - seed.centZ) * seed.nz,
          );
          if (planeDelta > 0.15) continue;
          visited[nbIdx] = 1;
          queue.push(nbIdx);
        }
      }

      if (grown.length > 0) {
        const cluster = buildPlanarClusterFromTriIndices(grown, tris);
        const alignedNormal =
          cluster.normal.x * faceNormal.x +
            cluster.normal.y * faceNormal.y +
            cluster.normal.z * faceNormal.z <
          0
            ? { x: -cluster.normal.x, y: -cluster.normal.y, z: -cluster.normal.z }
            : cluster.normal;
        const basis = computeSurfaceBasis(alignedNormal);
        const overhead =
          ori === 'floor'
            ? measureFloorAvailableThrow(
                cluster.origin.x,
                cluster.bounds.max.y,
                cluster.origin.z,
                venue,
                fallbackMountY,
              )
            : null;
        const throwM =
          overhead?.availableThrowM ??
          measureAvailableThrow(
            cluster.origin,
            alignedNormal,
            venue,
            Math.max(2.0, Math.min(8.0, Math.max(vSize.x, vSize.z) * 0.65)),
          );
        const synth: ProjectionTargetPartition = {
          id: synthId,
          name: `${layer?.name ?? 'Surface'} · ${orientationLabel(ori)} (Picked)`,
          layerId: pick.layerId,
          orientation: ori,
          normal: alignedNormal,
          origin: cluster.origin,
          tangentU: {
            x: round2(basis.tangentU.x),
            y: round2(basis.tangentU.y),
            z: round2(basis.tangentU.z),
          },
          tangentV: {
            x: round2(basis.tangentV.x),
            y: round2(basis.tangentV.y),
            z: round2(basis.tangentV.z),
          },
          shape: 'planar',
          bounds: cluster.bounds,
          widthM: cluster.widthM,
          heightM: cluster.heightM,
          areaM2: round2(cluster.areaM2),
          availableThrowM: throwM,
          mountY: overhead?.mountY ?? fallbackMountY,
          enabled: true,
          materialPresetId: mat.presetId,
          reflectance: mat.reflectance,
          screenGain: mat.screenGain,
          targetOverlapPct: 18,
          subZonesX: 1,
          subZonesY: 1,
        };
        return { partitions: [...current, synth], toggledId: synthId, enabled: true };
      }
    }
  }

  // 3) Fallback: synthesize concrete clicked surface partition when no mesh buffer exists
  const basis = computeSurfaceBasis(faceNormal);
  const halfW = isHorizontal ? Math.min(4.0, vSize.x * 0.4) : Math.min(3.0, Math.max(1.5, vSize.x * 0.25));
  const halfH = isHorizontal ? Math.min(4.0, vSize.z * 0.4) : Math.max(1.2, (venue.bounds.max.y - venue.bounds.min.y) * 0.42);
  const synth: ProjectionTargetPartition = {
    id: synthId,
    name: `${layer?.name ?? 'Surface'} · ${orientationLabel(ori)} (Picked)`,
    layerId: pick.layerId,
    orientation: ori,
    normal: faceNormal,
    origin: { x: round2(pick.point.x), y: round2(pick.point.y), z: round2(pick.point.z) },
    tangentU: {
      x: round2(basis.tangentU.x),
      y: round2(basis.tangentU.y),
      z: round2(basis.tangentU.z),
    },
    tangentV: {
      x: round2(basis.tangentV.x),
      y: round2(basis.tangentV.y),
      z: round2(basis.tangentV.z),
    },
    shape: 'planar',
    bounds: isHorizontal
      ? {
          min: { x: round2(pick.point.x - halfW), y: round2(pick.point.y - 0.05), z: round2(pick.point.z - halfH) },
          max: { x: round2(pick.point.x + halfW), y: round2(pick.point.y + 0.05), z: round2(pick.point.z + halfH) },
        }
      : Math.abs(faceNormal.x) >= Math.abs(faceNormal.z)
        ? {
            min: { x: round2(pick.point.x - 0.1), y: round2(venue.bounds.min.y + 0.1), z: round2(pick.point.z - halfW) },
            max: { x: round2(pick.point.x + 0.1), y: round2(venue.bounds.max.y - 0.1), z: round2(pick.point.z + halfW) },
          }
        : {
            min: { x: round2(pick.point.x - halfW), y: round2(venue.bounds.min.y + 0.1), z: round2(pick.point.z - 0.1) },
            max: { x: round2(pick.point.x + halfW), y: round2(venue.bounds.max.y - 0.1), z: round2(pick.point.z + 0.1) },
          },
    widthM: round2(halfW * 2),
    heightM: round2(halfH * 2),
    areaM2: round2(halfW * halfH * 4),
    availableThrowM: isHorizontal
      ? round2(Math.max(2.0, fallbackMountY - pick.point.y))
      : round2(Math.max(2.0, Math.min(8.0, (Math.abs(faceNormal.x) >= Math.abs(faceNormal.z) ? vSize.x : vSize.z) * 0.65))),
    mountY: fallbackMountY,
    enabled: true,
    materialPresetId: mat.presetId,
    reflectance: mat.reflectance,
    screenGain: mat.screenGain,
    targetOverlapPct: 18,
    subZonesX: 1,
    subZonesY: 1,
  };
  return { partitions: [...current, synth], toggledId: synthId, enabled: true };
}

/**
 * Places and aims a single ProjectorHead directly from user 3D viewport click(s):
 * - 1-click mode: places on the viewer/interior side of `pick.point` along `faceNormal` (or overhead nadir for floor)
 *   aimed squarely at `pick.point`. Never orbits behind walls or outside room shells.
 * - 2-click mode (`mountPoint` -> `pick.point`): mounts at `mountPoint` and aims strictly at `pick.point`.
 */
export function createProjectorAtSurfacePick(
  venue: Venue,
  pick: { point: Vec3; normal: Vec3; layerId: string; cameraPos?: Vec3 },
  options: {
    specId?: string;
    mountPoint?: Vec3;
    throwDistanceM?: number;
    existingCount?: number;
  } = {},
): ProjectorHead {
  const faceNormal = resolveViewerFacingNormal(pick.normal, pick.point, venue, pick.cameraPos);
  const spec = getProjectorSpec(
    options.specId ?? (faceNormal.y >= 0.7 && !options.mountPoint ? 'epson-eb-pu1007b-elplu03s' : 'epson-eb-l630su'),
  );
  const rigY = defaultMountY(venue, venue.bounds);
  const seq = (options.existingCount ?? 0) + 1;
  const vb = venue.bounds;
  const clampX = (x: number) =>
    Math.max(vb.min.x + 0.35, Math.min(vb.max.x - 0.35, x));
  const clampZ = (z: number) =>
    Math.max(vb.min.z + 0.35, Math.min(vb.max.z - 0.35, z));
  const clampY = (y: number) =>
    Math.max(vb.min.y + 0.5, Math.min(Math.max(vb.min.y + 2.5, vb.max.y - 0.2), y));

  let pos: Vec3;
  if (options.mountPoint) {
    pos = {
      x: round2(options.mountPoint.x),
      y: round2(options.mountPoint.y),
      z: round2(options.mountPoint.z),
    };
  } else if (faceNormal.y >= 0.7) {
    // Clicked floor -> place overhead nadir right above clicked floor point
    const targetThrow = Math.max(2.0, options.throwDistanceM ?? rigY - pick.point.y);
    return hydrateProjectorHead({
      id: `pj-pick-${Date.now().toString(36)}-${seq}`,
      name: `PJ-Floor-${seq}`,
      specId: spec.id,
      groupId: '',
      position: {
        x: round2(clampX(pick.point.x)),
        y: round2(clampY(pick.point.y + targetThrow)),
        z: round2(clampZ(pick.point.z)),
      },
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      throwRatio: spec.throwRatioMin,
      vShiftPct: 0,
      hShiftPct: 0,
      lumens: spec.lumens,
      targetSurface: `${pick.layerId} (Floor Pick)`,
    });
  } else {
    // Clicked wall/pillar -> step along viewer/interior normal by throwDistanceM
    const maxInteriorSpan = Math.max(
      2.0,
      Math.abs(faceNormal.x) >= Math.abs(faceNormal.z)
        ? (vb.max.x - vb.min.x) * 0.7
        : (vb.max.z - vb.min.z) * 0.7,
    );
    const d = Math.max(1.8, Math.min(options.throwDistanceM ?? 4.2, maxInteriorSpan));
    pos = {
      x: round2(clampX(pick.point.x + faceNormal.x * d)),
      y: round2(clampY(Math.max(rigY - 0.3, pick.point.y + 0.4))),
      z: round2(clampZ(pick.point.z + faceNormal.z * d)),
    };
  }

  const dx = pick.point.x - pos.x;
  const dy = pick.point.y - pos.y;
  const dz = pick.point.z - pos.z;
  const dist = Math.max(0.25, Math.hypot(dx, dy, dz));
  const lookY = dy / dist;

  if (lookY <= -0.9) {
    return hydrateProjectorHead({
      id: `pj-pick-${Date.now().toString(36)}-${seq}`,
      name: `PJ-Pick-${seq}`,
      specId: spec.id,
      groupId: '',
      position: pos,
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      throwRatio: spec.throwRatioMin,
      vShiftPct: 0,
      hShiftPct: 0,
      lumens: spec.lumens,
      targetSurface: `${pick.layerId} (Picked)`,
    });
  }

  const yawDeg = round2((Math.atan2(-dx, -dz) * 180) / Math.PI);
  const pitchDeg = round2((Math.asin(Math.max(-0.92, Math.min(0.92, lookY))) * 180) / Math.PI);
  return hydrateProjectorHead({
    id: `pj-pick-${Date.now().toString(36)}-${seq}`,
    name: `PJ-Pick-${seq}`,
    specId: spec.id,
    groupId: '',
    position: pos,
    mountMode: 'wall',
    yawDeg,
    pitchDeg,
    rollDeg: 0,
    throwRatio: spec.throwRatioMin,
    vShiftPct: 0,
    hShiftPct: 0,
    lumens: spec.lumens,
    targetSurface: `${pick.layerId} (Picked)`,
  });
}

/**
 * Extracts real non-indexed triangle vertices belonging to a `ProjectionTargetPartition`
 * from its layer mesh buffer, offset slightly (+0.018 m) along the face normal so the 3D
 * editor highlights the actual wall/floor/curved geometry without floating quads or Z-fighting.
 */
export function extractPartitionSurfaceTriangles(
  venue: Venue,
  partition: ProjectionTargetPartition,
): Float32Array | null {
  const buffers = getVenueMeshBuffers(venue.id);
  if (!buffers) return null;
  const buf = buffers.find((b) => b.layerId === partition.layerId);
  if (!buf || buf.positions.length < 9) return null;

  const { positions, normals, indices } = buf;
  const pLen = Math.hypot(partition.normal.x, partition.normal.y, partition.normal.z) || 1;
  const pnx = partition.normal.x / pLen;
  const pny = partition.normal.y / pLen;
  const pnz = partition.normal.z / pLen;

  const minX = partition.bounds.min.x - 0.22;
  const minY = partition.bounds.min.y - 0.22;
  const minZ = partition.bounds.min.z - 0.22;
  const maxX = partition.bounds.max.x + 0.22;
  const maxY = partition.bounds.max.y + 0.22;
  const maxZ = partition.bounds.max.z + 0.22;

  const totalTris = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
  const stride = Math.max(1, Math.floor(totalTris / 25_000));
  const isPillar = partition.orientation === 'pillar';

  const collect = (requirePositiveSide: boolean): number[] => {
    const out: number[] = [];
    for (let t = 0; t < totalTris; t += stride) {
      const i0 = indices ? indices[t * 3]! : t * 3;
      const i1 = indices ? indices[t * 3 + 1]! : t * 3 + 1;
      const i2 = indices ? indices[t * 3 + 2]! : t * 3 + 2;

      const ax = positions[i0 * 3]!;
      const ay = positions[i0 * 3 + 1]!;
      const az = positions[i0 * 3 + 2]!;
      const bx = positions[i1 * 3]!;
      const by = positions[i1 * 3 + 1]!;
      const bz = positions[i1 * 3 + 2]!;
      const cx = positions[i2 * 3]!;
      const cy = positions[i2 * 3 + 1]!;
      const cz = positions[i2 * 3 + 2]!;

      const centX = (ax + bx + cx) / 3;
      const centY = (ay + by + cy) / 3;
      const centZ = (az + bz + cz) / 3;
      if (
        centX < minX ||
        centX > maxX ||
        centY < minY ||
        centY > maxY ||
        centZ < minZ ||
        centZ > maxZ
      ) {
        continue;
      }

      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2y = cy - ay;
      const e2z = cz - az;
      const crX = e1y * e2z - e1z * e2y;
      const crY = e1z * e2x - e1x * e2z;
      const crZ = e1x * e2y - e1y * e2x;
      const crLen = Math.hypot(crX, crY, crZ);
      if (crLen < 1e-6) continue;

      let nx = (normals[i0 * 3]! + normals[i1 * 3]! + normals[i2 * 3]!) / 3 || crX / crLen;
      let ny = (normals[i0 * 3 + 1]! + normals[i1 * 3 + 1]! + normals[i2 * 3 + 1]!) / 3 || crY / crLen;
      let nz = (normals[i0 * 3 + 2]! + normals[i1 * 3 + 2]! + normals[i2 * 3 + 2]!) / 3 || crZ / crLen;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-5) {
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
      } else {
        nx = crX / crLen;
        ny = crY / crLen;
        nz = crZ / crLen;
      }

      if (!isPillar) {
        const d = nx * pnx + ny * pny + nz * pnz;
        if (requirePositiveSide ? d < 0.35 : Math.abs(d) < 0.35) {
          continue;
        }
      }

      const offX = (isPillar ? nx : pnx) * 0.018;
      const offY = (isPillar ? ny : pny) * 0.018;
      const offZ = (isPillar ? nz : pnz) * 0.018;

      out.push(
        ax + offX, ay + offY, az + offZ,
        bx + offX, by + offY, bz + offZ,
        cx + offX, cy + offY, cz + offZ,
      );
    }
    return out;
  };

  let verts = collect(true);
  if (verts.length === 0 && !isPillar) {
    verts = collect(false);
  }
  return verts.length > 0 ? new Float32Array(verts) : null;
}
