import { getProjectorSpec, hydrateProjectorHead } from './catalog';
import { boundsSize, getVenueMeshBuffers, raycastVenue, resolveVenueFloorZones } from './geometry';
import type {
  Box3Bounds,
  PartitionOrientation,
  ProjectionTargetPartition,
  ProjectorHead,
  SurfaceMaterialPresetId,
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
  areaM2: number;
  bounds: Box3Bounds;
  normalSum: Vec3;
}

function clusterTrianglesByOrientation(
  positions: Float32Array,
  normals: Float32Array,
  indices?: Uint32Array,
  venueBounds?: Box3Bounds,
): TriangleCluster[] {
  const buckets = new Map<string, TriangleCluster>();
  const ensure = (key: string, ori: PartitionOrientation): TriangleCluster => {
    let b = buckets.get(key);
    if (!b) {
      b = {
        orientation: ori,
        areaM2: 0,
        bounds: emptyBounds(),
        normalSum: { x: 0, y: 0, z: 0 },
      };
      buckets.set(key, b);
    }
    return b;
  };
  const vcx = venueBounds ? (venueBounds.min.x + venueBounds.max.x) / 2 : 0;
  const vcz = venueBounds ? (venueBounds.min.z + venueBounds.max.z) / 2 : 0;

  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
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

    const triCx = (ax + bx + cx) / 3;
    const triCy = (ay + by + cy) / 3;
    const triCz = (az + bz + cz) / 3;

    const axAbs = Math.abs(nx);
    const ayAbs = Math.abs(ny);
    const azAbs = Math.abs(nz);
    let ori: PartitionOrientation;
    if (ayAbs >= axAbs && ayAbs >= azAbs) {
      ori = ny >= 0 ? 'floor' : 'ceiling';
    } else {
      // Filter out outward-facing exterior shell faces on extruded / closed rooms
      if (venueBounds) {
        const toCenterX = vcx - triCx;
        const toCenterZ = vcz - triCz;
        const radialLen = Math.hypot(toCenterX, toCenterZ);
        if (radialLen > 0.2 && nx * toCenterX + nz * toCenterZ < -0.1 * radialLen) {
          continue;
        }
      }
      if (axAbs >= azAbs) {
        ori = nx >= 0 ? 'wall-left' : 'wall-right';
      } else {
        ori = nz >= 0 ? 'wall-back' : 'wall-front';
      }
    }

    // Separate coplanar disconnected parallel & non-parallel angled segments cleanly
    const planeDist = triCx * nx + triCy * ny + triCz * nz;
    const planeBucket = Math.round(planeDist / 0.9);
    const angleBucket =
      ori === 'floor' || ori === 'ceiling'
        ? 0
        : Math.round((Math.atan2(nz, nx) * 180) / Math.PI / 22.5);
    const key = `${ori}::${angleBucket}::${planeBucket}`;

    const bucket = ensure(key, ori);
    bucket.areaM2 += 0.5 * doubleArea;
    bucket.normalSum.x += nx * doubleArea;
    bucket.normalSum.y += ny * doubleArea;
    bucket.normalSum.z += nz * doubleArea;
    expandBounds(bucket.bounds, ax, ay, az);
    expandBounds(bucket.bounds, bx, by, bz);
    expandBounds(bucket.bounds, cx, cy, cz);
  }

  return Array.from(buckets.values()).sort((a, b) => b.areaM2 - a.areaM2);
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
      const mountY = defaultMountY(venue, layer.bounds);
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
      partitions.push({
        id: `part-${layer.id}-floor`,
        name: `${layer.name} (Lantai)`,
        layerId: layer.id,
        orientation: 'floor',
        normal: { x: 0, y: 1, z: 0 },
        bounds: layer.bounds,
        widthM,
        heightM,
        areaM2: realArea,
        availableThrowM: round2(Math.max(1.8, mountY - floorY)),
        mountY,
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
        venue.bounds,
      );
      const oriCounts = new Map<PartitionOrientation, number>();
      let emitted = 0;
      for (const data of clusters) {
        if (data.areaM2 < 1.0) continue;
        const ori = data.orientation;
        const idxForOri = oriCounts.get(ori) ?? 0;
        oriCounts.set(ori, idxForOri + 1);

        const cSize = boundsSize(data.bounds);
        const nLen = Math.hypot(data.normalSum.x, data.normalSum.y, data.normalSum.z) || 1;
        const norm: Vec3 = {
          x: round2(data.normalSum.x / nLen),
          y: round2(data.normalSum.y / nLen),
          z: round2(data.normalSum.z / nLen),
        };
        const isFloor = ori === 'floor' || ori === 'ceiling';
        const mat = defaultMaterialForLayer(layer, venue, isFloor);
        const mountY = defaultMountY(venue, data.bounds);
        const hSpanTangent = Math.abs(-norm.z) * cSize.x + Math.abs(norm.x) * cSize.z;
        const widthM = round2(
          isFloor
            ? Math.max(0.8, cSize.x)
            : Math.max(0.8, hSpanTangent > 0.2 ? hSpanTangent : Math.max(cSize.x, cSize.z)),
        );
        const heightM = round2(isFloor ? Math.max(0.8, cSize.z) : Math.max(0.8, cSize.y));
        const cCenter: Vec3 = {
          x: (data.bounds.min.x + data.bounds.max.x) / 2,
          y: (data.bounds.min.y + data.bounds.max.y) / 2,
          z: (data.bounds.min.z + data.bounds.max.z) / 2,
        };
        const fallbackThrow =
          ori === 'floor'
            ? Math.max(1.8, mountY - data.bounds.max.y)
            : ori === 'ceiling'
              ? Math.max(1.8, data.bounds.min.y - (venue.bounds.min.y + 1.2))
              : ori === 'wall-left' || ori === 'wall-right'
                ? Math.max(2.0, venueSize.x - 0.8)
                : Math.max(2.0, venueSize.z - 0.8);
        const throwM =
          ori === 'floor'
            ? round2(fallbackThrow)
            : measureAvailableThrow(cCenter, norm, venue, fallbackThrow);

        const idSuffix = idxForOri === 0 ? ori : `${ori}-${idxForOri + 1}`;
        const labelSuffix = idxForOri === 0 ? orientationLabel(ori) : `${orientationLabel(ori)} #${idxForOri + 1}`;
        partitions.push({
          id: `part-${layer.id}-${idSuffix}`,
          name: `${layer.name} · ${labelSuffix}`,
          layerId: layer.id,
          orientation: ori,
          normal: norm,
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
    const mat = defaultMaterialForLayer(layer, venue, false);
    const mountY = defaultMountY(venue, layer.bounds);
    partitions.push({
      id: `part-${layer.id}-${wall.orientation}`,
      name: `${layer.name} (${orientationLabel(wall.orientation)})`,
      layerId: layer.id,
      orientation: wall.orientation,
      normal: wall.normal,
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
    const mountY = defaultMountY(venue, venue.bounds);
    const mat = defaultMaterialForLayer(undefined, venue, true);
    partitions.push({
      id: 'part-synthetic-floor',
      name: 'Lantai Interior (Auto)',
      layerId: 'layer-interior-floor',
      orientation: 'floor',
      normal: { x: 0, y: 1, z: 0 },
      bounds: {
        min: { x: venue.bounds.min.x, y: fy, z: venue.bounds.min.z },
        max: { x: venue.bounds.max.x, y: fy + 0.05, z: venue.bounds.max.z },
      },
      widthM: totalW,
      heightM: totalD,
      areaM2: round2(totalW * totalD),
      availableThrowM: round2(Math.max(1.8, mountY - fy)),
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

  return partitions;
}

/**
 * Splits a single ProjectionTargetPartition into a `cols × rows` sub-grid while preserving
 * world-space bounds, total surface area, throw distance, and material properties.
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
  const isXSpanWall = partition.orientation === 'wall-front' || partition.orientation === 'wall-back' || partition.orientation === 'floor' || partition.orientation === 'ceiling';

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;
      const v0 = r / rows;
      const v1 = (r + 1) / rows;
      let subBounds: Box3Bounds;
      if (partition.orientation === 'floor' || partition.orientation === 'ceiling') {
        subBounds = {
          min: {
            x: b.min.x + (b.max.x - b.min.x) * u0,
            y: b.min.y,
            z: b.min.z + (b.max.z - b.min.z) * v0,
          },
          max: {
            x: b.min.x + (b.max.x - b.min.x) * u1,
            y: b.max.y,
            z: b.min.z + (b.max.z - b.min.z) * v1,
          },
        };
      } else if (isXSpanWall) {
        subBounds = {
          min: {
            x: b.min.x + (b.max.x - b.min.x) * u0,
            y: b.min.y + (b.max.y - b.min.y) * v0,
            z: b.min.z,
          },
          max: {
            x: b.min.x + (b.max.x - b.min.x) * u1,
            y: b.min.y + (b.max.y - b.min.y) * v1,
            z: b.max.z,
          },
        };
      } else {
        subBounds = {
          min: {
            x: b.min.x,
            y: b.min.y + (b.max.y - b.min.y) * v0,
            z: b.min.z + (b.max.z - b.min.z) * u0,
          },
          max: {
            x: b.max.x,
            y: b.min.y + (b.max.y - b.min.y) * v1,
            z: b.min.z + (b.max.z - b.min.z) * u1,
          },
        };
      }

      out.push({
        ...partition,
        id: `${partition.id}-r${r + 1}c${c + 1}`,
        name: `${partition.name} [${r + 1},${c + 1}]`,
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

  // 1) Exact layerId + matching orientation + contains or nearest point
  const candidates = current.filter(
    (p) => p.layerId === pick.layerId && (p.orientation === ori || p.orientation === 'pillar'),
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
        p.orientation === ori &&
        pick.point.x >= p.bounds.min.x - 0.8 &&
        pick.point.x <= p.bounds.max.x + 0.8 &&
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

  // Synthesize concrete clicked surface partition
  const layer = venue.layers.find((l) => l.id === pick.layerId);
  const vSize = boundsSize(venue.bounds);
  const isHorizontal = ori === 'floor' || ori === 'ceiling';
  const mountY = defaultMountY(venue, venue.bounds);
  const halfW = isHorizontal ? Math.min(4.0, vSize.x * 0.4) : Math.min(3.0, Math.max(1.5, vSize.x * 0.25));
  const halfH = isHorizontal ? Math.min(4.0, vSize.z * 0.4) : Math.max(1.2, (venue.bounds.max.y - venue.bounds.min.y) * 0.42);
  const synthId = `part-pick-${pick.layerId}-${ori}-${current.length + 1}`;
  const mat = defaultMaterialForLayer(layer, venue, ori === 'floor');
  const synth: ProjectionTargetPartition = {
    id: synthId,
    name: `${layer?.name ?? 'Surface'} · ${orientationLabel(ori)} (Picked)`,
    layerId: pick.layerId,
    orientation: ori,
    normal: faceNormal,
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
      ? round2(Math.max(2.0, mountY - pick.point.y))
      : round2(Math.max(2.0, Math.min(8.0, (Math.abs(faceNormal.x) >= Math.abs(faceNormal.z) ? vSize.x : vSize.z) * 0.65))),
    mountY,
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
