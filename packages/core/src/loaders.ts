import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MeshBVH } from 'three-mesh-bvh';
import { withHeadlessImageShim, mergeBucketForNode } from './assets';
import {
  classifyVenueLayers,
  detectScaleFactor,
  extractFloorZonesFromBuffers,
  normalizeZUpToYUpObject,
  registerVenueMeshBuffers,
  type LayerMeshBuffer,
  type LayerSourceMaterial,
} from './geometry';
import type {
  Box3Bounds,
  RiggingTruss,
  SoffitObstacle,
  Venue,
  VenueLayer,
  WalkableFloorZone,
} from './types';

export interface LoadVenue3DOptions {
  venueId?: string;
  venueName?: string;
  forceScale?: number;
  modelUrl?: string;
  /** Optional explicit up-axis override ('Y' | 'Z'). When 'Z', rotates geometry -90° around X into Y-up. */
  upAxis?: 'Y' | 'Z';
}

export interface FbxHeaderMetadata {
  /** FBX UnitScaleFactor in centimeters per unit (e.g. 1 = cm, 100 = m, 0.1 = mm). */
  unitScaleFactorCm?: number;
  /** Derived meters-per-unit scale factor (`unitScaleFactorCm * 0.01`). */
  unitScaleFactorM?: number;
  /** FBX UpAxis ('Y' when 1, 'Z' when 2). */
  upAxis?: 'Y' | 'Z';
}

function emptyBox(): THREE.Box3 {
  return new THREE.Box3();
}

function toBounds(box: THREE.Box3): Box3Bounds {
  if (box.isEmpty()) {
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 4, z: 10 } };
  }
  return {
    min: {
      x: Math.round(box.min.x * 1000) / 1000,
      y: Math.round(box.min.y * 1000) / 1000,
      z: Math.round(box.min.z * 1000) / 1000,
    },
    max: {
      x: Math.round(box.max.x * 1000) / 1000,
      y: Math.round(box.max.y * 1000) / 1000,
      z: Math.round(box.max.z * 1000) / 1000,
    },
  };
}

function findAsciiSequence(haystack: Uint8Array, needle: string): number {
  const nLen = needle.length;
  if (nLen === 0 || haystack.length < nLen) return -1;
  const first = needle.charCodeAt(0);
  const limit = haystack.length - nLen;
  for (let i = 0; i <= limit; i++) {
    if (haystack[i] !== first) continue;
    let match = true;
    for (let j = 1; j < nLen; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

/**
 * Extracts `UnitScaleFactor` and `UpAxis` metadata from both ASCII and Binary FBX buffers.
 */
export function extractFbxMetadata(ab: ArrayBuffer): FbxHeaderMetadata {
  const bytes = new Uint8Array(ab);
  if (bytes.length < 24) return {};

  const isBinary = findAsciiSequence(bytes.subarray(0, 24), 'Kaydara FBX Binary') === 0;
  if (!isBinary) {
    // ASCII FBX: inspect the first 256 KB where GlobalSettings lives
    const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 262144)));
    const out: FbxHeaderMetadata = {};
    const unitMatch = text.match(
      /P:\s*"UnitScaleFactor"\s*,[^,\n]*,[^,\n]*,[^,\n]*,\s*([0-9.eE+-]+)/,
    );
    if (unitMatch) {
      const val = Number(unitMatch[1]);
      if (Number.isFinite(val) && val > 0) {
        out.unitScaleFactorCm = val;
        out.unitScaleFactorM = val * 0.01;
      }
    }
    const axisMatch = text.match(
      /P:\s*"UpAxis"\s*,[^,\n]*,[^,\n]*,[^,\n]*,\s*(\d+)/,
    );
    if (axisMatch) {
      const code = Number(axisMatch[1]);
      if (code === 1) out.upAxis = 'Y';
      else if (code === 2) out.upAxis = 'Z';
    }
    return out;
  }

  // Binary FBX: scan GlobalSettings region (typically within first 256 KB) for property tokens
  const scanSlice = bytes.subarray(0, Math.min(bytes.length, 262144));
  const view = new DataView(ab, 0, scanSlice.length);
  const out: FbxHeaderMetadata = {};

  const unitIdx = findAsciiSequence(scanSlice, 'UnitScaleFactor');
  if (unitIdx >= 0) {
    const end = Math.min(scanSlice.length - 9, unitIdx + 64);
    for (let k = unitIdx + 15; k < end; k++) {
      const tag = scanSlice[k];
      if (tag === 0x44 /* 'D' float64 */) {
        const val = view.getFloat64(k + 1, true);
        if (Number.isFinite(val) && val > 1e-4 && val < 1e5) {
          out.unitScaleFactorCm = val;
          out.unitScaleFactorM = val * 0.01;
          break;
        }
      } else if (tag === 0x46 /* 'F' float32 */) {
        const val = view.getFloat32(k + 1, true);
        if (Number.isFinite(val) && val > 1e-4 && val < 1e5) {
          out.unitScaleFactorCm = val;
          out.unitScaleFactorM = val * 0.01;
          break;
        }
      }
    }
  }

  const axisIdx = findAsciiSequence(scanSlice, 'UpAxis');
  if (axisIdx >= 0) {
    // Avoid matching "UpAxisSign"
    const isUpAxisSign =
      axisIdx + 10 <= scanSlice.length &&
      scanSlice[axisIdx + 6] === 0x53 /* 'S' */;
    if (!isUpAxisSign) {
      const end = Math.min(scanSlice.length - 5, axisIdx + 48);
      for (let k = axisIdx + 6; k < end; k++) {
        if (scanSlice[k] === 0x49 /* 'I' int32 */) {
          const code = view.getInt32(k + 1, true);
          if (code === 1) out.upAxis = 'Y';
          else if (code === 2) out.upAxis = 'Z';
          break;
        }
      }
    }
  }

  return out;
}

/**
 * Computes an adaptive wall-height probe elevation (65th percentile of vertical wall vertex Y)
 * so both low-ceiling (2.4 m) and tall (8 m+) shells are scanned cleanly above doorways
 * without shooting over short walls.
 */
function computeAdaptiveWallProbeY(
  wallBuffers: LayerMeshBuffer[],
  interiorBounds: Box3Bounds,
): number {
  const wallYs: number[] = [];
  for (const wb of wallBuffers) {
    const p = wb.positions;
    const n = wb.normals;
    const triCount = Math.floor(p.length / 9);
    const stride = Math.max(1, Math.floor(triCount / 400));
    for (let t = 0; t < triCount; t += stride) {
      const base = t * 9;
      const ny = Math.abs((n[base + 1]! + n[base + 4]! + n[base + 7]!) / 3);
      if (ny < 0.35) {
        const maxTriY = Math.max(p[base + 1]!, p[base + 4]!, p[base + 7]!);
        wallYs.push(maxTriY);
      }
    }
  }

  const minY = interiorBounds.min.y;
  const maxY = interiorBounds.max.y;
  const venueH = Math.max(0.8, maxY - minY);

  if (wallYs.length >= 6) {
    wallYs.sort((a, b) => a - b);
    const p65 = wallYs[Math.floor(wallYs.length * 0.65)]!;
    const lowClamp = minY + Math.max(0.8, venueH * 0.35);
    const highClamp = maxY - Math.max(0.25, venueH * 0.08);
    return Math.min(highClamp, Math.max(lowClamp, p65 * 0.85 + minY * 0.15));
  }

  return Math.min(maxY - 0.25, minY + venueH * 0.65);
}

/**
 * Automatically ray-scans open-bottom perimeter wall shells using BVH 8-direction angular
 * enclosure at an adaptive wall-height percentile probe, generating a tight interior floor
 * receiver mesh + walkable floor zones with zero spill outside angled walls or U-courtyards.
 * When a real floor already exists, extracts walkable `floorZones` directly from its upward-facing triangles.
 */
function synthesizeInteriorFloorIfOpenBottom(
  wallBuffers: LayerMeshBuffer[],
  interiorBounds: Box3Bounds,
): { buffer: LayerMeshBuffer | null; zones: WalkableFloorZone[] } {
  if (wallBuffers.length === 0) return { buffer: null, zones: [] };

  // If a dedicated horizontal floor layer already exists (with actual upward/horizontal triangles),
  // never synthesize a duplicate coplanar floor mesh — extract walkable floor zones directly!
  const hasExplicitFloorLayer = wallBuffers.some((wb) => {
    if (wb.positions.length < 18 || !/(floor|lantai|slab)/i.test(`${wb.layerId} ${wb.name}`)) {
      return false;
    }
    const n = wb.normals;
    for (let i = 1; i < n.length; i += 3) {
      if (Math.abs(n[i]!) > 0.75) return true;
    }
    return false;
  });
  if (hasExplicitFloorLayer) {
    return {
      buffer: null,
      zones: extractFloorZonesFromBuffers(wallBuffers, interiorBounds),
    };
  }

  // Check if wallBuffers already contain a broad upward-facing floor near min.y
  let floorAreaEstimate = 0;
  const floorYTarget = Math.max(0, interiorBounds.min.y);
  for (const wb of wallBuffers) {
    const p = wb.positions;
    const n = wb.normals;
    for (let i = 0; i < p.length; i += 9) {
      const avgY = (p[i + 1]! + p[i + 4]! + p[i + 7]!) / 3;
      if (Math.abs(n[i + 1]!) > 0.85 && avgY >= interiorBounds.min.y - 0.25 && avgY <= floorYTarget + 0.85) {
        const ax = p[i + 3]! - p[i]!;
        const az = p[i + 5]! - p[i + 2]!;
        const bx = p[i + 6]! - p[i]!;
        const bz = p[i + 8]! - p[i + 2]!;
        floorAreaEstimate += 0.5 * Math.abs(ax * bz - az * bx);
      }
    }
  }

  const bboxArea =
    (interiorBounds.max.x - interiorBounds.min.x) *
    (interiorBounds.max.z - interiorBounds.min.z);
  if (floorAreaEstimate > Math.min(bboxArea * 0.22, 36)) {
    return {
      buffer: null,
      zones: extractFloorZonesFromBuffers(wallBuffers, interiorBounds),
    };
  }

  // Merge wall buffers into a temporary BVH to scan exact interior footprint
  const totalFloats = wallBuffers.reduce((s, b) => s + b.positions.length, 0);
  const allPos = new Float32Array(totalFloats);
  let off = 0;
  for (const wb of wallBuffers) {
    allPos.set(wb.positions, off);
    off += wb.positions.length;
  }
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(allPos, 3));
  (wallGeo as unknown as { boundsTree: MeshBVH }).boundsTree = new MeshBVH(wallGeo);
  const wallMesh = new THREE.Mesh(
    wallGeo,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
  );

  const rc = new THREE.Raycaster();
  (rc as unknown as { firstHitOnly: boolean }).firstHitOnly = true;

  // 8-direction compass rays (0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°)
  const invSqrt2 = Math.SQRT1_2;
  const dirs = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(invSqrt2, 0, invSqrt2),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(-invSqrt2, 0, invSqrt2),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(-invSqrt2, 0, -invSqrt2),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(invSqrt2, 0, -invSqrt2),
  ];

  const probeY = computeAdaptiveWallProbeY(wallBuffers, interiorBounds);
  const spanX = Math.max(1, interiorBounds.max.x - interiorBounds.min.x);
  const spanZ = Math.max(1, interiorBounds.max.z - interiorBounds.min.z);
  const step = Math.max(0.5, Math.min(1.0, Math.max(spanX, spanZ) / 120));
  const floorY = floorYTarget + 0.04;
  const posOut: number[] = [];
  const normOut: number[] = [];
  const zones: WalkableFloorZone[] = [];
  const origin = new THREE.Vector3();

  // First check whether any cells are fully enclosed (4-cardinal hit). If the venue is
  // a 3-wall open stage (no fully enclosed cells), allow 3-wall angular enclosure (>= 5/8 rays
  // with an opposing cardinal pair hit and single open-front wedge <= 3 contiguous misses).
  const maxDim = Math.max(spanX, spanZ);
  const hitFlags = new Uint8Array(8);
  const hitDists = new Float32Array(8);

  const probeCell = (x: number, z: number): { cardinalHits: number; totalHits: number; openStageInside: boolean } => {
    origin.set(x, probeY, z);
    let totalHits = 0;
    for (let k = 0; k < 8; k++) {
      rc.set(origin, dirs[k]!);
      const hits = rc.intersectObject(wallMesh, false);
      if (hits.length > 0 && hits[0]!.distance <= maxDim * 1.15) {
        hitFlags[k] = 1;
        hitDists[k] = hits[0]!.distance;
        totalHits++;
      } else {
        hitFlags[k] = 0;
        hitDists[k] = Infinity;
      }
    }
    const cardinalHits = hitFlags[0]! + hitFlags[2]! + hitFlags[4]! + hitFlags[6]!;
    if (cardinalHits === 4) {
      return { cardinalHits, totalHits, openStageInside: true };
    }

    // Check 3-wall stage enclosure:
    // - Must hit 3 of 4 cardinal walls (opposing side walls + back wall)
    // - At least 5 of 8 compass rays must hit (angular enclosure >= 225°)
    // - Opposing pair span must be narrower than or comparable to depth (rejects wide open U-courtyards)
    let openStageInside = false;
    if (cardinalHits === 3 && totalHits >= 5) {
      const oppX = hitFlags[0]! === 1 && hitFlags[4]! === 1;
      const oppZ = hitFlags[2]! === 1 && hitFlags[6]! === 1;
      if (oppX) {
        const wallGap = hitDists[0]! + hitDists[4]!;
        const backDist = hitFlags[2]! === 1 ? hitDists[2]! : hitDists[6]!;
        // In a 3-wall interior stage, the open mouth isn't hugely deeper than the wing walls
        if (wallGap <= spanX * 1.05 && backDist <= spanZ * 0.92) {
          openStageInside = true;
        }
      } else if (oppZ) {
        const wallGap = hitDists[2]! + hitDists[6]!;
        const backDist = hitFlags[0]! === 1 ? hitDists[0]! : hitDists[4]!;
        if (wallGap <= spanZ * 1.05 && backDist <= spanX * 0.92) {
          openStageInside = true;
        }
      }
    }
    return { cardinalHits, totalHits, openStageInside };
  };

  // Sample coarse grid to detect whether this shell has a closed interior or is a 3-wall open stage
  let enclosedSampleCount = 0;
  let openStageSampleCount = 0;
  const coarseStep = Math.max(step * 2, Math.min(spanX, spanZ) / 10);
  for (let z = interiorBounds.min.z + coarseStep / 2; z < interiorBounds.max.z; z += coarseStep) {
    for (let x = interiorBounds.min.x + coarseStep / 2; x < interiorBounds.max.x; x += coarseStep) {
      const r = probeCell(x, z);
      if (r.cardinalHits === 4) enclosedSampleCount++;
      else if (r.openStageInside) openStageSampleCount++;
    }
  }
  const allowThreeWallStage = enclosedSampleCount === 0 && openStageSampleCount > 0;

  const cardinalDirs = [dirs[0]!, dirs[2]!, dirs[4]!, dirs[6]!];

  const probeCardinalOnly = (x: number, z: number): boolean => {
    origin.set(x, probeY, z);
    for (let k = 0; k < 4; k++) {
      rc.set(origin, cardinalDirs[k]!);
      const hits = rc.intersectObject(wallMesh, false);
      if (hits.length === 0 || hits[0]!.distance > maxDim * 1.15) {
        return false;
      }
    }
    return true;
  };

  for (let z = interiorBounds.min.z + step / 2; z < interiorBounds.max.z; z += step) {
    let runStart: number | null = null;
    for (let x = interiorBounds.min.x + step / 2; x <= interiorBounds.max.x + step / 2; x += step) {
      let inside = false;
      if (x < interiorBounds.max.x) {
        inside = allowThreeWallStage ? probeCell(x, z).openStageInside : probeCardinalOnly(x, z);
      }
      if (inside && runStart === null) {
        runStart = x - step / 2;
      } else if (!inside && runStart !== null) {
        const x0 = runStart;
        const x1 = x - step / 2;
        const z0 = z - step / 2;
        const z1 = z + step / 2;
        posOut.push(
          x0, floorY, z1, x1, floorY, z1, x1, floorY, z0,
          x0, floorY, z1, x1, floorY, z0, x0, floorY, z0,
        );
        for (let k = 0; k < 6; k++) normOut.push(0, 1, 0);
        const rMinX = Math.round(x0 * 100) / 100;
        const rMaxX = Math.round(x1 * 100) / 100;
        const rMinZ = Math.round(z0 * 100) / 100;
        const rMaxZ = Math.round(z1 * 100) / 100;
        const rFloorY = Math.round(floorY * 100) / 100;
        const prev = zones.find(
          (zz) =>
            Math.abs(zz.minX - rMinX) < 0.05 &&
            Math.abs(zz.maxX - rMaxX) < 0.05 &&
            Math.abs(zz.maxZ - rMinZ) < 0.05,
        );
        if (prev) {
          prev.maxZ = rMaxZ;
        } else {
          zones.push({
            minX: rMinX,
            maxX: rMaxX,
            minZ: rMinZ,
            maxZ: rMaxZ,
            floorY: rFloorY,
            sector: `Z=${Math.round(z)}m`,
          });
        }
        runStart = null;
      }
    }
  }

  wallGeo.dispose();

  if (posOut.length === 0) return { buffer: null, zones: [] };
  return {
    buffer: {
      layerId: 'layer-interior-floor',
      name: 'InteriorFloor (Auto-Clipped)',
      positions: new Float32Array(posOut),
      normals: new Float32Array(normOut),
    },
    zones,
  };
}

function getMeshPathLower(obj: THREE.Object3D, root: THREE.Object3D): string {
  const chain: string[] = [];
  let cur: THREE.Object3D | null = obj;
  while (cur && cur !== root) {
    chain.unshift(cur.name || '');
    cur = cur.parent;
  }
  return chain.join('/').toLowerCase();
}

/**
 * Unwraps single-child non-mesh wrapper roots (e.g. `Scene`, `RootNode`, `SketchUp`)
 * so architectural sub-groups keep their distinct hierarchy instead of collapsing into one layer.
 */
function unwrapEffectiveRoot(root: THREE.Object3D): THREE.Object3D {
  let effectiveRoot: THREE.Object3D = root;
  while (
    effectiveRoot.children.length === 1 &&
    !(effectiveRoot.children[0] as THREE.Mesh).isMesh &&
    effectiveRoot.children[0]!.children.length > 0
  ) {
    effectiveRoot = effectiveRoot.children[0]!;
  }
  return effectiveRoot;
}

/**
 * Detects structural columns/pillars anywhere in the hierarchy (no 'group3/' requirement).
 * - Distinctly named top-level column nodes (e.g. `KOLOM_1`, `Pillar_A`, `Column_02`) are
 *   preserved as individual `occluder` layers so per-pillar wrap-mapping & masking work.
 * - Anonymous/sub-mesh column shafts (e.g. nested inside a structural parent group) are
 *   merged into a single `layer-columns-kol` layer named dynamically `Columns (N Pillars)`.
 * Returns the set of extracted `THREE.Mesh` references so they are NEVER duplicated in `groupBuckets`.
 */
function extractColumnMeshes(
  root: THREE.Object3D,
  effectiveRoot: THREE.Object3D,
  venueHeightHint: number,
): { pillarBuffers: LayerMeshBuffer[]; extractedMeshes: Set<THREE.Mesh>; pillarCount: number } {
  const extractedMeshes = new Set<THREE.Mesh>();
  const namedColumnBuckets = new Map<string, { name: string; pos: number[]; norm: number[] }>();
  const mergedPillarPos: number[] = [];
  const mergedPillarNorm: number[] = [];
  let mergedPillarCount = 0;
  let totalPillarCount = 0;

  const minShaftHeight = Math.max(1.8, venueHeightHint * 0.42);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    const pathLower = getMeshPathLower(obj, root);
    const meshNameLower = (mesh.name || '').toLowerCase();
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return;

    const sx = box.max.x - box.min.x;
    const sy = box.max.y - box.min.y;
    const sz = box.max.z - box.min.z;

    const isExplicitColumn = /(^|[^a-z])(kol|kolom|tiang|pillar|pilar|column)/i.test(pathLower);
    const isExplicitNonColumn =
      /(truss|rangka|besi|wall|tembok|dinding|door|pintu|floor|lantai|ceiling|plafon|soffit|bridge)/i.test(
        meshNameLower,
      );
    const maxHoriz = Math.max(sx, sz);
    const isSlenderVerticalShaft =
      !isExplicitNonColumn &&
      sy >= minShaftHeight &&
      sx >= 0.08 &&
      sx <= 1.2 &&
      sz >= 0.08 &&
      sz <= 1.2 &&
      maxHoriz > 0.05 &&
      sy / maxHoriz >= 2.2;

    if (!isExplicitColumn && !isSlenderVerticalShaft) return;

    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const nonIdx = g.index ? g.toNonIndexed() : g;
    nonIdx.computeVertexNormals();
    const posAttr = nonIdx.attributes.position;
    const normAttr = nonIdx.attributes.normal;
    if (!posAttr || posAttr.count < 3) {
      g.dispose();
      return;
    }

    // Check if this column is a distinctly named top-level column node under effectiveRoot
    let top: THREE.Object3D = obj;
    while (top.parent && top.parent !== effectiveRoot && top.parent !== root) {
      top = top.parent;
    }
    const topName = (top.name || '').trim();
    const isTopLevelNamedColumn =
      topName !== '' &&
      /(^|[^a-z])(kol|kolom|tiang|pillar|pilar|column)/i.test(topName.toLowerCase());

    const p = posAttr.array;
    const n = normAttr.array;

    if (isTopLevelNamedColumn) {
      let bucket = namedColumnBuckets.get(topName);
      if (!bucket) {
        bucket = { name: topName, pos: [], norm: [] };
        namedColumnBuckets.set(topName, bucket);
      }
      for (let i = 0; i < p.length; i++) {
        bucket.pos.push(p[i]!);
        bucket.norm.push(Number.isFinite(n[i]!) ? n[i]! : i % 3 === 1 ? 1 : 0);
      }
    } else {
      for (let i = 0; i < p.length; i++) {
        mergedPillarPos.push(p[i]!);
        mergedPillarNorm.push(Number.isFinite(n[i]!) ? n[i]! : i % 3 === 1 ? 1 : 0);
      }
      mergedPillarCount++;
    }

    g.dispose();
    extractedMeshes.add(mesh);
    totalPillarCount++;
  });

  const pillarBuffers: LayerMeshBuffer[] = [];
  const usedIds = new Set<string>();

  for (const [, bucket] of namedColumnBuckets) {
    let id = `layer-${bucket.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    if (usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id}-${suffix}`)) suffix++;
      id = `${id}-${suffix}`;
    }
    usedIds.add(id);
    pillarBuffers.push({
      layerId: id,
      name: bucket.name,
      positions: new Float32Array(bucket.pos),
      normals: new Float32Array(bucket.norm),
    });
  }

  if (mergedPillarPos.length > 0) {
    pillarBuffers.push({
      layerId: 'layer-columns-kol',
      name: `Columns (${mergedPillarCount} ${mergedPillarCount === 1 ? 'Pillar' : 'Pillars'})`,
      positions: new Float32Array(mergedPillarPos),
      normals: new Float32Array(mergedPillarNorm),
    });
  }

  return { pillarBuffers, extractedMeshes, pillarCount: totalPillarCount };
}

/**
 * Extracts overhead RiggingTrusses (axis-aligned, diagonal, and grid trusses) and
 * proportional SoffitObstacles from parsed 3D sub-meshes without SketchUp name hardcodes.
 */
function extractTrussesAndSoffits(
  root: THREE.Object3D,
  interiorBounds: Box3Bounds,
  meshToLayerRole: Map<THREE.Mesh, VenueLayer['role']>,
  meshToLayerId: Map<THREE.Mesh, string>,
  extractedColumnMeshes: Set<THREE.Mesh>,
): { trusses: RiggingTruss[]; soffits: SoffitObstacle[]; trussLayerIds: Set<string> } {
  const beamCandidates: Array<{ axis: 'x' | 'z'; cx: number; cz: number; span: number; yBot: number }> = [];
  const soffits: SoffitObstacle[] = [];
  const layerBeamCount = new Map<string, number>();
  const layerSlenderCount = new Map<string, number>();
  const layerTotalCount = new Map<string, number>();

  const venueMinY = interiorBounds.min.y;
  const venueMaxY = interiorBounds.max.y;
  const venueHeight = Math.max(1.0, venueMaxY - venueMinY);
  const interiorSpanX = Math.max(1.0, interiorBounds.max.x - interiorBounds.min.x);
  const interiorSpanZ = Math.max(1.0, interiorBounds.max.z - interiorBounds.min.z);

  const minTrussY = venueMinY + Math.max(2.2, venueHeight * 0.48);
  const minSoffitY = venueMinY + Math.max(1.8, venueHeight * 0.42);
  const maxSoffitY = venueMaxY - Math.max(0.35, venueHeight * 0.12);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || extractedColumnMeshes.has(mesh)) return;

    const role = meshToLayerRole.get(mesh);
    if (role === 'excluded') return;

    const layerId = meshToLayerId.get(mesh);
    if (layerId) {
      layerTotalCount.set(layerId, (layerTotalCount.get(layerId) ?? 0) + 1);
    }

    const pathLower = getMeshPathLower(obj, root);
    const meshNameLower = (mesh.name || '').toLowerCase();
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return;

    const sx = box.max.x - box.min.x;
    const sy = box.max.y - box.min.y;
    const sz = box.max.z - box.min.z;

    const isSlenderStructuralPiece =
      Math.min(sx, sz) <= 0.85 &&
      (sy <= 1.2 || Math.max(sx, sz) / Math.max(0.02, Math.min(sx, sz)) >= 2.5);
    if (layerId && isSlenderStructuralPiece) {
      layerSlenderCount.set(layerId, (layerSlenderCount.get(layerId) ?? 0) + 1);
    }

    const isTrussMember =
      role === 'truss' ||
      /(truss|rangka|besi|rigging|catwalk|lighting.?grid|purlin|rafter|steel.?beam)/i.test(
        pathLower,
      );
    const isGeometricOverheadBeam =
      role !== 'occluder' &&
      !meshNameLower.startsWith('empty_') &&
      !/(wall|tembok|dinding|floor|lantai|ceiling|plafon|soffit|bridge|door|pintu)/i.test(
        pathLower,
      ) &&
      box.min.y >= minTrussY &&
      sy >= 0.05 &&
      sy <= 0.85 &&
      ((sx > 2.8 && sz < 0.9) || (sz > 2.8 && sx < 0.9));

    // Overhead steel trusses (axis-aligned X/Z, diagonal spans, horizontal grids, or slender overhead beams)
    if ((isTrussMember || isGeometricOverheadBeam) && box.min.y >= minTrussY) {
      if (layerId) {
        layerBeamCount.set(layerId, (layerBeamCount.get(layerId) ?? 0) + 1);
      }
      if (sx > 2.5 && sz < 1.5) {
        beamCandidates.push({
          axis: 'x',
          cx: (box.min.x + box.max.x) / 2,
          cz: (box.min.z + box.max.z) / 2,
          span: sx,
          yBot: box.min.y,
        });
      } else if (sz > 2.5 && sx < 1.5) {
        beamCandidates.push({
          axis: 'z',
          cx: (box.min.x + box.max.x) / 2,
          cz: (box.min.z + box.max.z) / 2,
          span: sz,
          yBot: box.min.y,
        });
      } else if (sx >= 2.5 && sz >= 2.5 && sy <= Math.max(1.5, venueHeight * 0.35)) {
        // Diagonal truss or overhead lighting grid: emit primary span chord (and cross-chord for large grids)
        const primaryAxis: 'x' | 'z' = sx >= sz ? 'x' : 'z';
        beamCandidates.push({
          axis: primaryAxis,
          cx: (box.min.x + box.max.x) / 2,
          cz: (box.min.z + box.max.z) / 2,
          span: Math.max(sx, sz),
          yBot: box.min.y,
        });
        if (Math.min(sx, sz) >= 4.0) {
          beamCandidates.push({
            axis: primaryAxis === 'x' ? 'z' : 'x',
            cx: (box.min.x + box.max.x) / 2,
            cz: (box.min.z + box.max.z) / 2,
            span: Math.min(sx, sz),
            yBot: box.min.y,
          });
        }
      }
      return;
    }

    // Low concrete bridge / soffit drops inside receiver architecture (proportional to venue height)
    // Exclude zero-thickness planes, hall-wide cornice rings, and Blender empty_* helpers.
    if (
      role !== 'truss' &&
      role !== 'occluder' &&
      !meshNameLower.startsWith('empty_') &&
      box.min.y >= minSoffitY &&
      box.min.y <= maxSoffitY &&
      sy >= 0.05 &&
      sy <= Math.max(1.2, venueHeight * 0.3) &&
      sx >= 1.5 &&
      sx <= Math.min(14.0, interiorSpanX * 0.85) &&
      sz >= 1.0 &&
      sz <= Math.min(14.0, interiorSpanZ * 0.85)
    ) {
      soffits.push({
        id: `soffit-${soffits.length + 1}`,
        name: mesh.name || `Soffit-${soffits.length + 1}`,
        bounds: toBounds(box),
        undersideY: Math.round(box.min.y * 100) / 100,
      });
    }
  });

  // Deduplicate co-linear truss chords within 0.65m
  const trusses: RiggingTruss[] = [];
  for (const c of beamCandidates) {
    const existing = trusses.find(
      (t) =>
        t.axis === c.axis &&
        Math.abs((t.axis === 'x' ? t.position.z : t.position.x) - (c.axis === 'x' ? c.cz : c.cx)) < 0.65,
    );
    if (existing) {
      existing.spanLength = Math.max(existing.spanLength, Math.round(c.span * 100) / 100);
      existing.yBottom = Math.min(existing.yBottom, Math.round(c.yBot * 100) / 100);
      existing.yRig = Math.round((existing.yBottom - 0.18) * 100) / 100;
    } else {
      const yBottom = Math.round(c.yBot * 100) / 100;
      trusses.push({
        id: `truss-${trusses.length + 1}`,
        name: `Truss-${c.axis.toUpperCase()}-${trusses.length + 1}`,
        axis: c.axis,
        position: {
          x: Math.round(c.cx * 100) / 100,
          y: yBottom,
          z: Math.round(c.cz * 100) / 100,
        },
        spanLength: Math.round(c.span * 100) / 100,
        yBottom,
        yRig: Math.round((yBottom - 0.18) * 100) / 100,
      });
    }
  }

  // Promote layers composed predominantly of slender structural beams/trusses to 'truss'
  const trussLayerIds = new Set<string>();
  for (const [layerId, beamCount] of layerBeamCount) {
    const total = layerTotalCount.get(layerId) ?? 1;
    const slender = layerSlenderCount.get(layerId) ?? 0;
    if (beamCount >= 3 && slender / total >= 0.4) {
      trussLayerIds.add(layerId);
    }
  }

  return { trusses, soffits, trussLayerIds };
}

function extractMaterialMetadata(
  material: THREE.Material | THREE.Material[] | undefined,
): { meta: LayerSourceMaterial; texture?: THREE.Texture; key: string } {
  const mat = Array.isArray(material) ? material[0] : material;
  if (!mat) {
    const meta: LayerSourceMaterial = {
      baseColorHex: '#cbd5e1',
      roughness: 0.72,
      metalness: 0.08,
      opacity: 1,
      hasTexture: false,
    };
    return { meta, key: 'default' };
  }
  const std = mat as THREE.MeshStandardMaterial & {
    color?: THREE.Color;
    map?: THREE.Texture | null;
    roughness?: number;
    metalness?: number;
    opacity?: number;
  };
  let texture = std.map ?? undefined;
  if (texture) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
  }
  let baseColorHex = '#cbd5e1';
  if (std.color && std.color instanceof THREE.Color) {
    const luma = 0.2126 * std.color.r + 0.7152 * std.color.g + 0.0722 * std.color.b;
    // Near-black textureless CAD/FBX materials become unreadable silhouettes; lift to safe slate-clay fallback
    if (luma < 0.04 && !texture) {
      baseColorHex = '#cbd5e1';
    } else {
      baseColorHex = `#${std.color.getHexString()}`;
    }
  }
  const roughness =
    typeof std.roughness === 'number' && Number.isFinite(std.roughness) ? std.roughness : 0.72;
  const metalness =
    typeof std.metalness === 'number' && Number.isFinite(std.metalness) ? std.metalness : 0.08;
  const opacity =
    typeof std.opacity === 'number' && Number.isFinite(std.opacity) ? std.opacity : 1;

  const meta: LayerSourceMaterial = {
    baseColorHex,
    roughness,
    metalness,
    opacity,
    hasTexture: Boolean(texture),
  };
  const key = texture
    ? `tex:${texture.uuid}`
    : `col:${baseColorHex}:r${Math.round(roughness * 10)}:m${Math.round(metalness * 10)}:o${Math.round(opacity * 10)}`;
  return { meta, texture, key };
}

function buildVenueFromObject3D(
  root: THREE.Object3D,
  fileName: string,
  sourceKind: 'fbx' | 'glb' | 'obj',
  options?: LoadVenue3DOptions,
  fbxMeta?: FbxHeaderMetadata,
): Venue {
  root.updateMatrixWorld(true);

  // Normalize Z-up -> Y-up when requested via options or detected in FBX metadata
  // (only rotate if root isn't already rotated by the underlying loader).
  const effectiveUpAxis = options?.upAxis ?? fbxMeta?.upAxis;
  if (effectiveUpAxis === 'Z' && Math.abs(root.rotation.x) < 1e-4) {
    normalizeZUpToYUpObject(root);
  }

  const rawBox = new THREE.Box3().setFromObject(root);
  const rawBounds = toBounds(rawBox);
  const rawMaxDim = Math.max(
    rawBounds.max.x - rawBounds.min.x,
    rawBounds.max.y - rawBounds.min.y,
    rawBounds.max.z - rawBounds.min.z,
  );

  // Use FBX UnitScaleFactor metadata when it yields a plausible architectural scale (0.5m..500m)
  let metaUnitScale: number | undefined;
  if (fbxMeta?.unitScaleFactorM && rawMaxDim > 1e-4) {
    const scaledDim = rawMaxDim * fbxMeta.unitScaleFactorM;
    if (scaledDim >= 0.5 && scaledDim <= 500) {
      metaUnitScale = fbxMeta.unitScaleFactorM;
    }
  }

  const autoScale = detectScaleFactor(rawBounds, {
    unitScaleFactor: metaUnitScale,
    upAxis: effectiveUpAxis === 'Z' ? 'Y' : effectiveUpAxis, // already rotated to Y-up above
  });
  const scaleFactor = options?.forceScale ?? autoScale.scaleFactor;

  if (Math.abs(scaleFactor - 1.0) > 1e-6) {
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
  }

  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledHeightHint = scaledBox.isEmpty() ? 4.0 : Math.max(1.0, scaledBox.max.y - scaledBox.min.y);

  // 1. Unwrap single-child wrapper roots (Scene / RootNode) to preserve architectural hierarchy
  const effectiveRoot = unwrapEffectiveRoot(root);

  // 2. Extract structural columns first so their triangles are NEVER duplicated in groupBuckets
  const { pillarBuffers, extractedMeshes: extractedColumnMeshes } = extractColumnMeshes(
    root,
    effectiveRoot,
    scaledHeightHint,
  );

  // 3. Group remaining sub-meshes by top-level architectural node under effectiveRoot;
  //    merge anonymous leaves per (semanticRole, materialKey) so distinct materials/textures survive!
  interface BucketData {
    baseName: string;
    matKey: string;
    isAnonymousMerge: boolean;
    box: THREE.Box3;
    pos: number[];
    norm: number[];
    uvs: number[];
    tris: number;
    meshes: THREE.Mesh[];
    sourceMaterial?: LayerSourceMaterial;
    sourceTexture?: THREE.Texture;
  }

  const groupBuckets = new Map<string, BucketData>();
  const matCountPerBase = new Map<string, Set<string>>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (extractedColumnMeshes.has(mesh)) return;

    let top: THREE.Object3D = obj;
    while (top.parent && top.parent !== effectiveRoot && top.parent !== root) {
      top = top.parent;
    }

    const topTrimmed = (top.name || '').trim();
    const isContainerGroup = top !== obj && topTrimmed !== '';
    const baseGroupName = isContainerGroup
      ? topTrimmed
      : mergeBucketForNode(topTrimmed, mesh.name || '');
    const isAnonymousMerge = !isContainerGroup && (topTrimmed === '' || baseGroupName !== topTrimmed);

    const matInfo = extractMaterialMetadata(mesh.material);
    const bucketKey = isAnonymousMerge ? `${baseGroupName}::${matInfo.key}` : baseGroupName;

    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const nonIdx = g.index ? g.toNonIndexed() : g;
    nonIdx.computeVertexNormals();

    const posAttr = nonIdx.attributes.position;
    const normAttr = nonIdx.attributes.normal;
    if (!posAttr || posAttr.count < 3) {
      g.dispose();
      return;
    }

    let bucket = groupBuckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        baseName: baseGroupName,
        matKey: matInfo.key,
        isAnonymousMerge,
        box: emptyBox(),
        pos: [],
        norm: [],
        uvs: [],
        tris: 0,
        meshes: [],
      };
      groupBuckets.set(bucketKey, bucket);
      const set = matCountPerBase.get(baseGroupName) ?? new Set<string>();
      set.add(matInfo.key);
      matCountPerBase.set(baseGroupName, set);
    }

    if (!bucket.sourceMaterial) {
      bucket.sourceMaterial = matInfo.meta;
      bucket.sourceTexture = matInfo.texture;
    }

    const mBox = new THREE.Box3().setFromObject(mesh);
    bucket.box.union(mBox);
    bucket.meshes.push(mesh);

    const pArr = posAttr.array;
    const nArr = normAttr.array;
    const uvAttr = nonIdx.attributes.uv;
    for (let i = 0; i < pArr.length; i++) {
      bucket.pos.push(pArr[i]!);
      // Guard zero normals so lighting and receiver shader never divide by zero
      bucket.norm.push(Number.isFinite(nArr[i]!) ? nArr[i]! : i % 3 === 1 ? 1 : 0);
    }
    const vertCount = posAttr.count;
    if (uvAttr && uvAttr.count >= vertCount) {
      for (let v = 0; v < vertCount; v++) {
        bucket.uvs.push(uvAttr.getX(v), uvAttr.getY(v));
      }
    } else {
      for (let v = 0; v < vertCount; v++) {
        bucket.uvs.push(0, 0);
      }
    }
    bucket.tris += Math.floor(vertCount / 3);
    g.dispose();
  });

  const rawLayers: VenueLayer[] = [];
  const meshBuffers: LayerMeshBuffer[] = [];
  const layerMeshesById = new Map<string, THREE.Mesh[]>();
  const usedIds = new Set<string>();
  const matIndexPerBase = new Map<string, number>();

  for (const [, b] of groupBuckets) {
    const distinctMats = matCountPerBase.get(b.baseName)?.size ?? 1;
    let displayName = b.baseName;
    if (b.isAnonymousMerge && distinctMats > 1) {
      const nextIdx = (matIndexPerBase.get(b.baseName) ?? 0) + 1;
      matIndexPerBase.set(b.baseName, nextIdx);
      displayName = `${b.baseName} (${nextIdx})`;
    }

    let id = `layer-${displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    if (usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id}-${suffix}`)) suffix++;
      id = `${id}-${suffix}`;
    }
    usedIds.add(id);

    rawLayers.push({
      id,
      name: displayName,
      role: 'receiver',
      visible: true,
      bounds: toBounds(b.box),
      triangleCount: b.tris,
    });
    meshBuffers.push({
      layerId: id,
      name: displayName,
      positions: new Float32Array(b.pos),
      normals: new Float32Array(b.norm),
      uvs: b.uvs.length > 0 ? new Float32Array(b.uvs) : undefined,
      sourceMaterial: b.sourceMaterial,
      sourceTexture: b.sourceTexture,
    });
    layerMeshesById.set(id, b.meshes);
  }

  const classified = classifyVenueLayers(rawLayers);

  // Build mesh -> classified role & layerId maps for truss/soffit extraction
  const meshToLayerRole = new Map<THREE.Mesh, VenueLayer['role']>();
  const meshToLayerId = new Map<THREE.Mesh, string>();
  for (const l of classified) {
    const meshes = layerMeshesById.get(l.id);
    if (!meshes) continue;
    for (const m of meshes) {
      meshToLayerRole.set(m, l.role);
      meshToLayerId.set(m, l.id);
    }
  }

  // Add deduplicated column layers
  for (const pb of pillarBuffers) {
    const pBox = emptyBox();
    for (let i = 0; i < pb.positions.length; i += 3) {
      pBox.expandByPoint(
        new THREE.Vector3(pb.positions[i]!, pb.positions[i + 1]!, pb.positions[i + 2]!),
      );
    }
    classified.push({
      id: pb.layerId,
      name: pb.name,
      role: 'occluder',
      visible: true,
      bounds: toBounds(pBox),
      triangleCount: Math.floor(pb.positions.length / 9),
    });
    meshBuffers.push(pb);
  }

  // Compute true interior bounds excluding 'excluded' layers (e.g. giant flat site slabs)
  const interiorBox = emptyBox();
  for (const l of classified) {
    if (l.role === 'excluded') continue;
    interiorBox.expandByPoint(new THREE.Vector3(l.bounds.min.x, l.bounds.min.y, l.bounds.min.z));
    interiorBox.expandByPoint(new THREE.Vector3(l.bounds.max.x, l.bounds.max.y, l.bounds.max.z));
  }
  const bounds = toBounds(interiorBox);

  const { trusses, soffits, trussLayerIds } = extractTrussesAndSoffits(
    root,
    bounds,
    meshToLayerRole,
    meshToLayerId,
    extractedColumnMeshes,
  );

  // Promote layers geometrically identified as overhead steel truss/frame skeletons to 'truss'
  for (const l of classified) {
    if (
      l.role === 'receiver' &&
      trussLayerIds.has(l.id) &&
      !/(wall|tembok|dinding|floor|lantai|ceiling|plafon)/i.test(l.name)
    ) {
      l.role = 'truss';
    }
  }

  // Synthesize clipped interior floor if open-bottom, or extract floorZones from real floor triangles
  const receiverIds = new Set(
    classified.filter((l) => l.role === 'receiver').map((l) => l.id),
  );
  const receiverBuffers = meshBuffers.filter((b) => receiverIds.has(b.layerId));
  const { buffer: floorBuf, zones } = synthesizeInteriorFloorIfOpenBottom(receiverBuffers, bounds);

  if (floorBuf) {
    classified.push({
      id: floorBuf.layerId,
      name: floorBuf.name,
      role: 'receiver',
      visible: true,
      bounds: {
        min: { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z },
        max: { x: bounds.max.x, y: bounds.min.y + 0.08, z: bounds.max.z },
      },
      triangleCount: Math.floor(floorBuf.positions.length / 9),
    });
    meshBuffers.push(floorBuf);
  }

  const venueId =
    options?.venueId ?? `venue-${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  registerVenueMeshBuffers(venueId, meshBuffers);

  return {
    id: venueId,
    name: options?.venueName ?? fileName.replace(/\.[^.]+$/, ''),
    fileName,
    sourceKind,
    modelUrl: options?.modelUrl,
    sourceUnit: autoScale.sourceUnit,
    scaleFactor,
    calibration: {
      sourceUnit: autoScale.sourceUnit,
      scaleFactor,
      upAxis: effectiveUpAxis ?? 'Y',
      method: 'auto',
      original: {
        sourceUnit: autoScale.sourceUnit,
        scaleFactor: autoScale.scaleFactor,
        upAxis: fbxMeta?.upAxis ?? 'Y',
      },
    },
    reflectance: 0.6,
    screenGain: 1.0,
    ceilingLidHidden: true,
    bounds,
    layers: classified,
    trusses,
    soffits,
    floorZones: zones.length > 0 ? zones : undefined,
  };
}

/**
 * Synchronous parser for FBX and OBJ buffers; works identically in Bun tests,
 * veldlux-mcp, and browser FileReader/fetch!
 */
export function parseVenueFrom3DBufferSync(
  bytes: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: LoadVenue3DOptions,
): Venue {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? 'fbx';
  const ab: ArrayBuffer =
    bytes instanceof Uint8Array
      ? (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
      : bytes;

  if (ext === 'obj') {
    const text = new TextDecoder().decode(ab);
    const root = new OBJLoader().parse(text);
    return buildVenueFromObject3D(root, fileName, 'obj', options);
  }

  const fbxMeta = extractFbxMetadata(ab);
  const root = withHeadlessImageShim(() => new FBXLoader().parse(ab, ''));
  return buildVenueFromObject3D(root, fileName, 'fbx', options, fbxMeta);
}

/**
 * Async loader supporting FBX, OBJ, and GLB/GLTF binary assets.
 */
export async function loadVenueFrom3DAsset(
  bytes: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: LoadVenue3DOptions,
): Promise<Venue> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? 'fbx';
  const ab: ArrayBuffer =
    bytes instanceof Uint8Array
      ? (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
      : bytes;

  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(ab, '', (res) => resolve(res), (err) => reject(err));
    });
    return buildVenueFromObject3D(gltf.scene, fileName, 'glb', options);
  }

  return parseVenueFrom3DBufferSync(ab, fileName, options);
}
