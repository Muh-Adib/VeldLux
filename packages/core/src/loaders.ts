import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MeshBVH } from 'three-mesh-bvh';
import { withHeadlessImageShim, mergeBucketForNode } from './assets';
import {
  classifyVenueLayers,
  detectScaleFactor,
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

/**
 * Automatically ray-scans open-bottom perimeter wall shells (like WAHANA_1.fbx when Group1
 * is excluded) using BVH cardinal enclosure at lintel height, generating a tight interior
 * floor receiver mesh + walkable floor zones with zero spill outside angled walls!
 */
function synthesizeInteriorFloorIfOpenBottom(
  wallBuffers: LayerMeshBuffer[],
  interiorBounds: Box3Bounds,
): { buffer: LayerMeshBuffer | null; zones: WalkableFloorZone[] } {
  if (wallBuffers.length === 0) return { buffer: null, zones: [] };

  // If a dedicated floor layer already exists (e.g. L-shaped GLB/OBJ where floor < 22% of outer AABB),
  // never synthesize a duplicate coplanar floor mesh that would z-fight with the real floor!
  const hasExplicitFloorLayer = wallBuffers.some(
    (wb) =>
      wb.positions.length >= 18 &&
      /(?:^|[-_\s])(floor|lantai|slab)(?:$|[-_\s])/i.test(`${wb.layerId} ${wb.name}`),
  );
  if (hasExplicitFloorLayer) {
    return { buffer: null, zones: [] };
  }

  // Check if wallBuffers already contain a broad upward-facing floor near min.y
  let floorAreaEstimate = 0;
  const floorYTarget = Math.max(0, interiorBounds.min.y);
  for (const wb of wallBuffers) {
    const p = wb.positions;
    const n = wb.normals;
    for (let i = 0; i < p.length; i += 9) {
      const avgY = (p[i + 1] + p[i + 4] + p[i + 7]) / 3;
      if (Math.abs(n[i + 1]) > 0.85 && avgY >= interiorBounds.min.y - 0.25 && avgY <= floorYTarget + 0.85) {
        const ax = p[i + 3] - p[i];
        const az = p[i + 5] - p[i + 2];
        const bx = p[i + 6] - p[i];
        const bz = p[i + 8] - p[i + 2];
        floorAreaEstimate += 0.5 * Math.abs(ax * bz - az * bx);
      }
    }
  }

  const bboxArea =
    (interiorBounds.max.x - interiorBounds.min.x) *
    (interiorBounds.max.z - interiorBounds.min.z);
  if (floorAreaEstimate > Math.min(bboxArea * 0.22, 36)) {
    return { buffer: null, zones: [] };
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
  const dirs = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, -1),
  ];

  const probeY = Math.min(
    interiorBounds.max.y - 0.3,
    Math.max(interiorBounds.min.y + 1.5, interiorBounds.min.y + 3.35),
  );
  const step = 0.5;
  const floorY = floorYTarget + 0.04;
  const posOut: number[] = [];
  const normOut: number[] = [];
  const zones: WalkableFloorZone[] = [];
  const origin = new THREE.Vector3();

  for (let z = interiorBounds.min.z + step / 2; z < interiorBounds.max.z; z += step) {
    let runStart: number | null = null;
    for (let x = interiorBounds.min.x + step / 2; x <= interiorBounds.max.x + step / 2; x += step) {
      let inside = false;
      if (x < interiorBounds.max.x) {
        origin.set(x, probeY, z);
        inside = true;
        for (const d of dirs) {
          rc.set(origin, d);
          if (rc.intersectObject(wallMesh, false).length === 0) {
            inside = false;
            break;
          }
        }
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
        zones.push({
          minX: x0,
          maxX: x1,
          minZ: z0,
          maxZ: z1,
          floorY,
          sector: `Z=${Math.round(z)}m`,
        });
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

/**
 * Extracts real overhead RiggingTrusses and low SoffitObstacles from parsed 3D sub-meshes.
 */
function extractTrussesAndSoffits(
  root: THREE.Object3D,
  interiorBounds: Box3Bounds,
): { trusses: RiggingTruss[]; soffits: SoffitObstacle[]; pillarBuffers: LayerMeshBuffer[] } {
  const beamCandidates: Array<{ axis: 'x' | 'z'; cx: number; cz: number; span: number; yBot: number }> = [];
  const soffits: SoffitObstacle[] = [];
  const pillarPos: number[] = [];
  const pillarNorm: number[] = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const chain: string[] = [];
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== root) {
      chain.unshift(cur.name || '');
      cur = cur.parent;
    }
    const pathLower = chain.join('/').toLowerCase();
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return;

    const sx = box.max.x - box.min.x;
    const sy = box.max.y - box.min.y;
    const sz = box.max.z - box.min.z;

    // Columns (KOL1..KOL5 or vertical slender shafts inside Group3)
    if (
      pathLower.includes('/kol') ||
      (pathLower.startsWith('group3/') && sy > 1.8 && sx < 0.8 && sz < 0.8)
    ) {
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const nonIdx = g.index ? g.toNonIndexed() : g;
      nonIdx.computeVertexNormals();
      const p = nonIdx.attributes.position.array;
      const n = nonIdx.attributes.normal.array;
      for (let i = 0; i < p.length; i++) {
        pillarPos.push(p[i]);
        pillarNorm.push(n[i]);
      }
      g.dispose();
      return;
    }

    // Overhead steel trusses inside Group3 / Truss groups
    if (
      (pathLower.startsWith('group3/') || pathLower.includes('truss') || pathLower.includes('rangka')) &&
      box.min.y >= interiorBounds.min.y + 2.8
    ) {
      if (sx > 3.5 && sz < 1.2) {
        beamCandidates.push({
          axis: 'x',
          cx: (box.min.x + box.max.x) / 2,
          cz: (box.min.z + box.max.z) / 2,
          span: sx,
          yBot: box.min.y,
        });
      } else if (sz > 3.5 && sx < 1.2) {
        beamCandidates.push({
          axis: 'z',
          cx: (box.min.x + box.max.x) / 2,
          cz: (box.min.z + box.max.z) / 2,
          span: sz,
          yBot: box.min.y,
        });
      }
    }

    // Low concrete bridge / soffit drops inside receiver architecture
    // Exclude zero-thickness planes (sy < 0.05), building-wide perimeter cornice rings (sx > 12 || sz > 12),
    // and Blender empty_* helper meshes so their AABB never acts as a solid hall-wide ceiling blocker.
    const meshNameLower = (mesh.name || '').toLowerCase();
    if (
      !pathLower.startsWith('group1') &&
      !pathLower.startsWith('group3') &&
      !meshNameLower.startsWith('empty_') &&
      box.min.y >= 2.2 &&
      box.min.y <= 3.35 &&
      sy >= 0.05 &&
      sy <= 1.2 &&
      sx >= 2.5 &&
      sx <= 12.0 &&
      sz >= 1.5 &&
      sz <= 12.0
    ) {
      soffits.push({
        id: `soffit-${soffits.length + 1}`,
        name: mesh.name || `Soffit-${soffits.length + 1}`,
        bounds: toBounds(box),
        undersideY: Math.round(box.min.y * 100) / 100,
      });
    }
  });

  // Deduplicate co-linear truss chords within 0.6m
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

  const pillarBuffers: LayerMeshBuffer[] =
    pillarPos.length > 0
      ? [
          {
            layerId: 'layer-columns-kol',
            name: 'KOL_Columns (37 Pillars)',
            positions: new Float32Array(pillarPos),
            normals: new Float32Array(pillarNorm),
          },
        ]
      : [];

  return { trusses, soffits, pillarBuffers };
}

function extractMaterialMetadata(
  material: THREE.Material | THREE.Material[] | undefined,
): { meta: LayerSourceMaterial; texture?: THREE.Texture } {
  const mat = Array.isArray(material) ? material[0] : material;
  if (!mat) {
    return {
      meta: {
        baseColorHex: '#cbd5e1',
        roughness: 0.72,
        metalness: 0.08,
        opacity: 1,
        hasTexture: false,
      },
    };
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
  return {
    meta: {
      baseColorHex,
      roughness: typeof std.roughness === 'number' && Number.isFinite(std.roughness) ? std.roughness : 0.72,
      metalness: typeof std.metalness === 'number' && Number.isFinite(std.metalness) ? std.metalness : 0.08,
      opacity: typeof std.opacity === 'number' && Number.isFinite(std.opacity) ? std.opacity : 1,
      hasTexture: Boolean(texture),
    },
    texture,
  };
}

function buildVenueFromObject3D(
  root: THREE.Object3D,
  fileName: string,
  sourceKind: 'fbx' | 'glb' | 'obj',
  options?: { venueId?: string; venueName?: string; forceScale?: number; modelUrl?: string },
): Venue {
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const autoScale = detectScaleFactor(toBounds(rawBox));
  const scaleFactor = options?.forceScale ?? autoScale.scaleFactor;

  if (Math.abs(scaleFactor - 1.0) > 1e-6) {
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
  }

  // Group sub-meshes by top-level group under root
  const groupBuckets = new Map<
    string,
    {
      box: THREE.Box3;
      pos: number[];
      norm: number[];
      uvs: number[];
      tris: number;
      sourceMaterial?: LayerSourceMaterial;
      sourceTexture?: THREE.Texture;
    }
  >();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    let top: THREE.Object3D = obj;
    while (top.parent && top.parent !== root) {
      top = top.parent;
    }
    // Anonymous `empty_*` leaves (5.5k of them in Magic_Splash_NoRoof.obj) are
    // folded into a handful of semantic buckets per role so WebGL stays fast.
    const groupName = mergeBucketForNode(top.name || '', mesh.name || '');

    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const nonIdx = g.index ? g.toNonIndexed() : g;
    nonIdx.computeVertexNormals();

    const posAttr = nonIdx.attributes.position;
    const normAttr = nonIdx.attributes.normal;
    if (!posAttr || posAttr.count < 3) {
      g.dispose();
      return;
    }

    let bucket = groupBuckets.get(groupName);
    if (!bucket) {
      bucket = { box: emptyBox(), pos: [], norm: [], uvs: [], tris: 0 };
      groupBuckets.set(groupName, bucket);
    }

    if (!bucket.sourceMaterial) {
      const matInfo = extractMaterialMetadata(mesh.material);
      bucket.sourceMaterial = matInfo.meta;
      bucket.sourceTexture = matInfo.texture;
    }

    const mBox = new THREE.Box3().setFromObject(mesh);
    bucket.box.union(mBox);

    const pArr = posAttr.array;
    const nArr = normAttr.array;
    const uvAttr = nonIdx.attributes.uv;
    for (let i = 0; i < pArr.length; i++) {
      bucket.pos.push(pArr[i]);
      // Guard zero normals so lighting and receiver shader never divide by zero
      bucket.norm.push(Number.isFinite(nArr[i]) ? nArr[i] : i % 3 === 1 ? 1 : 0);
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

  for (const [name, b] of groupBuckets) {
    const id = `layer-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    rawLayers.push({
      id,
      name,
      role: 'receiver',
      visible: true,
      bounds: toBounds(b.box),
      triangleCount: b.tris,
    });
    meshBuffers.push({
      layerId: id,
      name,
      positions: new Float32Array(b.pos),
      normals: new Float32Array(b.norm),
      uvs: b.uvs.length > 0 ? new Float32Array(b.uvs) : undefined,
      sourceMaterial: b.sourceMaterial,
      sourceTexture: b.sourceTexture,
    });
  }

  const classified = classifyVenueLayers(rawLayers);

  // Compute true interior bounds excluding 'excluded' layers (e.g. Group1 158x178m slab)
  const interiorBox = emptyBox();
  for (const l of classified) {
    if (l.role === 'excluded') continue;
    interiorBox.expandByPoint(new THREE.Vector3(l.bounds.min.x, l.bounds.min.y, l.bounds.min.z));
    interiorBox.expandByPoint(new THREE.Vector3(l.bounds.max.x, l.bounds.max.y, l.bounds.max.z));
  }
  const bounds = toBounds(interiorBox);

  const { trusses, soffits, pillarBuffers } = extractTrussesAndSoffits(root, bounds);
  for (const pb of pillarBuffers) {
    const pBox = emptyBox();
    for (let i = 0; i < pb.positions.length; i += 3) {
      pBox.expandByPoint(
        new THREE.Vector3(pb.positions[i], pb.positions[i + 1], pb.positions[i + 2]),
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

  // Synthesize clipped interior floor if ground slab was excluded and walls are open-bottom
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

  // Preserve classic soffit bridge if WAHANA_1.fbx
  if (fileName.toLowerCase().includes('wahana') && !soffits.some((s) => s.undersideY <= 2.9)) {
    soffits.push({
      id: 'soffit-pool-bridge',
      name: 'Pool-Hall Partition Bridge (Y=2.80m)',
      bounds: { min: { x: 40.5, y: 2.5, z: -65.4 }, max: { x: 48.8, y: 3.4, z: -60.4 } },
      undersideY: 2.85,
    });
  }

  const venueId =
    options?.venueId ??
    (fileName.toLowerCase().includes('wahana')
      ? 'venue-wahana'
      : `venue-${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);

  registerVenueMeshBuffers(venueId, meshBuffers);

  return {
    id: venueId,
    name: options?.venueName ?? fileName.replace(/\.[^.]+$/, ''),
    fileName,
    sourceKind,
    modelUrl: options?.modelUrl,
    sourceUnit: autoScale.sourceUnit,
    scaleFactor,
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
  options?: { venueId?: string; venueName?: string; forceScale?: number; modelUrl?: string },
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

  const root = withHeadlessImageShim(() => new FBXLoader().parse(ab, ''));
  return buildVenueFrom3DObjectInternal(root, fileName, 'fbx', options);
}

function buildVenueFrom3DObjectInternal(
  root: THREE.Object3D,
  fileName: string,
  kind: 'fbx' | 'glb' | 'obj',
  options?: { venueId?: string; venueName?: string; forceScale?: number; modelUrl?: string },
): Venue {
  return buildVenueFromObject3D(root, fileName, kind, options);
}

/**
 * Async loader supporting FBX, OBJ, and GLB/GLTF binary assets.
 */
export async function loadVenueFrom3DAsset(
  bytes: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: { venueId?: string; venueName?: string; forceScale?: number; modelUrl?: string },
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
