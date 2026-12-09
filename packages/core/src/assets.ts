import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { getProjectorSpec, hydrateProjectorHead } from './catalog';
import { auditFloorCoverage } from './blending';
import { raycastVenue, resolveVenueFloorZones } from './geometry';
import { computeProjectorMatrices, floorFootprintXZ, solveFloorGrid, solveWallSpan } from './optics';
import { computeSurfaceBasis, extractVenueTargetPartitions } from './partitioning';
import type {
  Box3Bounds,
  CoverageGap,
  PolygonMask,
  ProjectorHead,
  ScreenGroup,
  Vec3,
  Venue,
  VenueAdditionalObject,
  VenueAdditionalObjectKind,
  WalkableFloorZone,
} from './types';

/* ------------------------------------------------------------------------- *
 * 1. Additional interior object detection (KOLOM, PINTU, KOMPONEN_ISI, ASEMU…)
 * ------------------------------------------------------------------------- */

const OBJECT_KIND_RULES: Array<{ kind: VenueAdditionalObjectKind; test: RegExp }> = [
  { kind: 'column', test: /(^|[^a-z])(kol|kolom|tiang|pillar|pilar|column)/i },
  { kind: 'door', test: /(pintu|door|doorway|bukaan)/i },
  { kind: 'prop', test: /(komponen_isi|komponen|asemu|prop|dekor|ornamen|furnitur|kursi|meja)/i },
  { kind: 'soffit', test: /(soffit|jembatan|bridge|balok|drop.?ceiling)/i },
  { kind: 'rotunda', test: /(rotunda|rotondo|melingkar|circular|dome|kubah)/i },
  { kind: 'stair', test: /(tangga|stair|step)/i },
  { kind: 'niche', test: /(ceruk|niche|alcove)/i },
];

/** Recognises additional interior element names from any SketchUp/CAD layer naming. */
export function classifyAdditionalObjectName(name: string): VenueAdditionalObjectKind | null {
  const clean = name.replace(/[_\-./]+/g, ' ');
  for (const rule of OBJECT_KIND_RULES) {
    if (rule.test.test(clean) || rule.test.test(name)) return rule.kind;
  }
  return null;
}

const KIND_NOTE: Record<VenueAdditionalObjectKind, string> = {
  column: 'Tiang/kolom: dipetakan sebagai grup sasaran wrap 360° atau dilindungi proyeksi silang agar lantai di baliknya tetap terisi.',
  door: 'Bukaan pintu: dipotong dengan feathered polygon mask agar tepi proyeksi halus.',
  prop: 'Komponen interior (KOMPONEN_ISI/ASEMU): dapat dijadikan sasaran video mapping kreatif.',
  soffit: 'Jembatan/balok plafon rendah: proyektor diturunkan di bawahnya dan dipotong dengan masker.',
  rotunda: 'Rotunda: dipetakan dengan canvas silinder agar konten tidak terpotong.',
  stair: 'Tangga: dipetakan per anak tangga atau dilindungi masker.',
  niche: 'Ceruk: dipetakan dengan masker tepi halus.',
};

/**
 * Lists every interior element outside the three main planes, with its physical
 * size in meters and the recommended proactive response.
 */
export function detectAdditionalObjects(venue: Venue): VenueAdditionalObject[] {
  const out: VenueAdditionalObject[] = [];
  for (const layer of venue.layers) {
    if (layer.role === 'excluded' || layer.role === 'truss') continue;
    let kind = classifyAdditionalObjectName(layer.name) ?? classifyAdditionalObjectName(layer.id);

    // Anonymous merged shells (Magic Splash Blender export) carry no semantic name;
    // detect real obstacles from their synthesized soffit/truss metadata instead.
    if (!kind && /architecture/i.test(layer.name)) {
      for (const s of venue.soffits) {
        out.push({
          id: `obj-soffit-${s.id}`,
          name: s.name,
          kind: 'soffit',
          layerId: s.id,
          role: 'occluder',
          bounds: s.bounds,
          widthM: Math.round((s.bounds.max.x - s.bounds.min.x) * 100) / 100,
          depthM: Math.round((s.bounds.max.z - s.bounds.min.z) * 100) / 100,
          heightM: Math.round((s.bounds.max.y - s.bounds.min.y) * 100) / 100,
          isObstacle: true,
          note: KIND_NOTE.soffit,
        });
      }
      for (const t of venue.trusses) {
        out.push({
          id: `obj-truss-${t.id}`,
          name: t.name,
          kind: 'soffit',
          layerId: t.id,
          role: 'truss',
          bounds: {
            min: {
              x: t.axis === 'x' ? t.position.x - t.spanLength / 2 : t.position.x - 0.3,
              y: t.yBottom,
              z: t.axis === 'z' ? t.position.z - t.spanLength / 2 : t.position.z - 0.3,
            },
            max: {
              x: t.axis === 'x' ? t.position.x + t.spanLength / 2 : t.position.x + 0.3,
              y: t.yBottom + 0.3,
              z: t.axis === 'z' ? t.position.z + t.spanLength / 2 : t.position.z + 0.3,
            },
          },
          widthM: t.axis === 'x' ? t.spanLength : 0.6,
          depthM: t.axis === 'z' ? t.spanLength : 0.6,
          heightM: 0.3,
          isObstacle: true,
          note: KIND_NOTE.soffit,
        });
      }
      continue;
    }

    if (!kind) continue;
    const b = layer.bounds;
    out.push({
      id: `obj-${layer.id}`,
      name: layer.name,
      kind,
      layerId: layer.id,
      role: layer.role,
      bounds: b,
      widthM: Math.round((b.max.x - b.min.x) * 100) / 100,
      depthM: Math.round((b.max.z - b.min.z) * 100) / 100,
      heightM: Math.round((b.max.y - b.min.y) * 100) / 100,
      isObstacle: kind === 'column' || kind === 'soffit' || kind === 'stair',
      note: KIND_NOTE[kind],
    });
  }
  return out;
}

export interface AdditionalObjectSummary {
  total: number;
  columns: VenueAdditionalObject[];
  doors: VenueAdditionalObject[];
  props: VenueAdditionalObject[];
  soffits: VenueAdditionalObject[];
  rotundas: VenueAdditionalObject[];
  others: VenueAdditionalObject[];
  summary: string;
}

export function summarizeAdditionalObjects(venue: Venue): AdditionalObjectSummary {
  const objects = detectAdditionalObjects(venue);
  const by = (k: VenueAdditionalObjectKind) => objects.filter((o) => o.kind === k);
  const columns = by('column');
  const doors = by('door');
  const props = by('prop');
  const soffits = by('soffit');
  const rotundas = by('rotunda');
  const others = objects.filter(
    (o) => !['column', 'door', 'prop', 'soffit', 'rotunda'].includes(o.kind),
  );
  return {
    total: objects.length,
    columns,
    doors,
    props,
    soffits,
    rotundas,
    others,
    summary:
      `${objects.length} objek tambahan terdeteksi: ${columns.length} tiang/kolom, ` +
      `${doors.length} pintu, ${props.length} komponen interior, ${soffits.length} soffit/jembatan, ` +
      `${rotundas.length} rotunda, ${others.length} lainnya.`,
  };
}

/* ------------------------------------------------------------------------- *
 * 2. Proactive pillar response: wrap group, cross projection, feathered mask
 * ------------------------------------------------------------------------- */

const MASK_FEATHER_PCT = 4;

/**
 * Projects a pillar's bounding box into a projector's raster and returns a
 * feathered polygon mask that removes the pillar from that head's beam.
 * Returns `null` when the pillar is not inside this head's frustum.
 */
export function buildPillarMask(
  head: ProjectorHead,
  pillar: VenueAdditionalObject,
  options?: { featherPct?: number; marginM?: number },
): PolygonMask | null {
  const margin = options?.marginM ?? 0.1;
  const b = pillar.bounds;
  const corners: Vec3[] = [];
  for (const y of [b.min.y, b.max.y]) {
    for (const x of [b.min.x - margin, b.max.x + margin]) {
      for (const z of [b.min.z - margin, b.max.z + margin]) {
        corners.push({ x, y, z });
      }
    }
  }

  const { viewProjMatrix } = computeProjectorMatrices(head, 0.2, 85);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let inFront = 0;

  for (const c of corners) {
    const v = new THREE.Vector4(c.x, c.y, c.z, 1).applyMatrix4(viewProjMatrix);
    if (v.w <= 0.05) continue;
    const u = 0.5 * (v.x / v.w + 1);
    const vv = 0.5 * (v.y / v.w + 1);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, vv);
    maxV = Math.max(maxV, vv);
    inFront++;
  }

  if (inFront === 0) return null;
  if (maxU <= 0 || minU >= 1 || maxV <= 0 || minV >= 1) return null;

  const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
  const u0 = clamp01(minU);
  const u1 = clamp01(maxU);
  const v0 = clamp01(minV);
  const v1 = clamp01(maxV);
  if (u1 - u0 < 0.003 || v1 - v0 < 0.003) return null;

  return {
    id: `mask-${pillar.id}-${head.id}`,
    name: `Pillar Cutout · ${pillar.name}`,
    points: [
      { u: u0, v: v0 },
      { u: u1, v: v0 },
      { u: u1, v: v1 },
      { u: u0, v: v1 },
    ],
    invert: false,
    featherPct: options?.featherPct ?? MASK_FEATHER_PCT,
  };
}

/**
 * Places a dedicated cross-projection head beside a pillar so the floor behind it
 * is still lit from a second direction (zero dark hole behind the column).
 */
export function createPillarCrossProjectionHead(
  pillar: VenueAdditionalObject,
  params: {
    groupId: string;
    yRig: number;
    floorY?: number;
    offsetM?: number;
    specId?: string;
    namePrefix?: string;
  },
): ProjectorHead {
  const spec = getProjectorSpec(params.specId ?? 'epson-eb-pu1007b-elplu03s');
  const b = pillar.bounds;
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const half = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  const offset = Math.max(1.2, (params.offsetM ?? 1.2) + half);

  return hydrateProjectorHead({
    id: `${(params.namePrefix ?? 'pillar-cross').toLowerCase()}-${pillar.id}`,
    name: `${params.namePrefix ?? 'Pillar-Cross'} · ${pillar.name}`,
    specId: spec.id,
    groupId: params.groupId,
    sectorId: `pillar-${pillar.id}`,
    position: {
      x: Math.round((cx + offset) * 100) / 100,
      y: Math.round(params.yRig * 100) / 100,
      z: Math.round(cz * 100) / 100,
    },
    mountMode: 'nadir',
    pitchDeg: -90,
    yawDeg: 0,
    throwRatio: spec.throwRatioMin,
    vShiftPct: 0,
    hShiftPct: 0,
    masks: [],
  });
}

export interface PillarResponsePlan {
  /** Pillars that get their own wrap-mapping ScreenGroup. */
  wrapGroups: ScreenGroup[];
  /** Cross-projection heads added for shadowed pillars. */
  crossHeads: ProjectorHead[];
  /** Feathered masks per existing head. */
  masksByHeadId: Record<string, PolygonMask[]>;
  summary: string;
}

/**
 * Full proactive response for every detected pillar:
 *  1. a dedicated cylinder wrap group (creative video mapping on the pillar), and
 *  2. cross-projection heads plus feathered masks so the floor behind it never
 *     goes dark.
 */
export function planPillarResponse(
  venue: Venue,
  heads: ProjectorHead[],
  params: {
    floorGroupId: string;
    yRig: number;
    floorY?: number;
    wrapMapping?: boolean;
  },
): PillarResponsePlan {
  const columns = detectAdditionalObjects(venue).filter((o) => o.kind === 'column');
  const wrapGroups: ScreenGroup[] = [];
  const crossHeads: ProjectorHead[] = [];
  const masksByHeadId: Record<string, PolygonMask[]> = {};

  for (const pillar of columns) {
    if (params.wrapMapping !== false) {
      wrapGroups.push({
        id: `grp-${pillar.id}`,
        name: `Tiang · ${pillar.name}`,
        orientation: 'custom',
        canvasShape: 'cylinder',
        color: '#f472b6',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'fill',
        surface: {
          groupId: `grp-${pillar.id}`,
          orientation: 'custom',
          shape: 'cylinder',
          normal: { x: 0, y: 1, z: 0 },
          widthM: Math.round(Math.PI * Math.max(pillar.widthM, pillar.depthM) * 100) / 100,
          heightM: pillar.heightM,
          bounds: pillar.bounds,
          foldMaskAngleDeg: 81,
        },
      });
    }

    crossHeads.push(
      createPillarCrossProjectionHead(pillar, {
        groupId: params.floorGroupId,
        yRig: params.yRig,
        floorY: params.floorY,
      }),
    );

    for (const head of heads) {
      const mask = buildPillarMask(head, pillar);
      if (!mask) continue;
      masksByHeadId[head.id] = [...(masksByHeadId[head.id] ?? []), mask];
    }
  }

  return {
    wrapGroups,
    crossHeads,
    masksByHeadId,
    summary:
      `${columns.length} tiang: ${wrapGroups.length} grup wrap mapping, ` +
      `${crossHeads.length} proyektor silang, ${Object.values(masksByHeadId).flat().length} masker bertepi halus.`,
  };
}

/* ------------------------------------------------------------------------- *
 * 3. Occlusion-aware floor coverage (no holes behind pillars)
 * ------------------------------------------------------------------------- */

/** True when a floor point is hidden from a head by a pillar/occluder. */
export function isPointOccluded(venue: Venue, point: Vec3, head: ProjectorHead): boolean {
  const dx = head.position.x - point.x;
  const dy = head.position.y - point.y;
  const dz = head.position.z - point.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.2) return false;
  const hit = raycastVenue(
    { x: point.x, y: point.y + 0.05, z: point.z },
    { x: dx / dist, y: dy / dist, z: dz / dist },
    venue,
    ['occluder'],
  );
  return hit.hit && hit.distanceM < dist - 0.15;
}

/**
 * Floor coverage that counts a sample as covered only when at least one powered
 * floor head sees it *unoccluded*. Reports both plain gaps and pillar-shadow gaps.
 */
export function auditOcclusionAwareFloorCoverage(
  heads: ProjectorHead[],
  venue: Venue,
  stepM = 1.0,
  zones?: WalkableFloorZone[],
): { coveragePct: number; gaps: CoverageGap[]; shadowGaps: CoverageGap[]; sampleCount: number } {
  const boxes = zones ?? resolveVenueFloorZones(venue);
  const powered = heads.filter((h) => h.power);
  const venueDefaultFloorY = Number.isFinite(venue.bounds.min.y) ? venue.bounds.min.y : 0;

  let total = 0;
  let covered = 0;
  const gaps: CoverageGap[] = [];
  const shadowGaps: CoverageGap[] = [];

  for (const box of boxes) {
    const boxFloorY =
      typeof box.floorY === 'number' && Number.isFinite(box.floorY)
        ? box.floorY
        : venueDefaultFloorY;
    const fp = powered.map((h) => ({ head: h, fp: floorFootprintXZ(h, boxFloorY) }));
    for (let x = box.minX + stepM / 2; x < box.maxX; x += stepM) {
      for (let z = box.minZ + stepM / 2; z < box.maxZ; z += stepM) {
        total++;
        const point = { x, y: boxFloorY, z };
        const inFootprint = fp.filter(
          ({ fp: f }) => x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ,
        );
        if (inFootprint.length === 0) {
          gaps.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, sectorHint: box.sector });
          continue;
        }
        const visible = inFootprint.some(({ head }) => !isPointOccluded(venue, point, head));
        if (visible) {
          covered++;
        } else {
          shadowGaps.push({
            x: Math.round(x * 10) / 10,
            z: Math.round(z * 10) / 10,
            y: point.y,
            sectorHint: box.sector,
          });
          gaps.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, sectorHint: box.sector });
        }
      }
    }
  }

  return {
    coveragePct: total === 0 ? 100 : Math.round((covered / total) * 1000) / 10,
    gaps,
    shadowGaps,
    sampleCount: total,
  };
}

/* ------------------------------------------------------------------------- *
 * 4. Headless FBX / OBJ parsing
 * ------------------------------------------------------------------------- */

interface MinimalImage {
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
  src: string;
  crossOrigin: string;
  width: number;
  height: number;
}

function createMinimalImage(): MinimalImage {
  return {
    addEventListener: () => {},
    removeEventListener: () => {},
    src: '',
    crossOrigin: '',
    width: 0,
    height: 0,
  };
}

/**
 * `FBXLoader` creates its `TextureLoader` eagerly, and `ImageLoader` calls
 * `document.createElementNS('img')`. Bun/Node has no document, so a textured FBX
 * throws `ReferenceError: document is not defined` before any geometry is parsed.
 *
 * This shim provides an inert image element for the duration of the parse: texture
 * bitmaps stay empty (there is no GPU in headless mode) but every mesh, layer name,
 * truss, column and bounding box parses exactly as in the browser.
 */
let headlessShimDepth = 0;

export function withHeadlessImageShim<T>(fn: () => T): T {
  const g = globalThis as unknown as { document?: unknown };
  if (g.document) return fn();

  if (headlessShimDepth === 0) {
    const doc = {
      createElementNS: (_ns: string, _tag: string) => createMinimalImage(),
      createElement: (_tag: string) => createMinimalImage(),
    };
    g.document = doc;
  }
  headlessShimDepth++;
  try {
    return fn();
  } finally {
    headlessShimDepth--;
    if (headlessShimDepth === 0) {
      delete g.document;
    }
  }
}

/** Parses a textured FBX buffer without a DOM. */
export function parseFbxHeadless(bytes: ArrayBuffer): THREE.Group {
  return withHeadlessImageShim(() => new FBXLoader().parse(bytes, ''));
}

/** Parses an OBJ text buffer without a DOM. */
export function parseObjHeadless(text: string): THREE.Group {
  return new OBJLoader().parse(text);
}

/* ------------------------------------------------------------------------- *
 * 5. Large OBJ merging by role (5.551 `empty_*` parts → a few meshes)
 * ------------------------------------------------------------------------- */

const ANONYMOUS_NODE = /^(empty|object|mesh|node|poly|polygon|default|untitled|part\d*)[\s_.\d]*$|^group$/i;

/**
 * Chooses the merge bucket for a sub-mesh. Named architectural groups are preserved;
 * anonymous `empty_*` / `group*` leaves are folded into semantic buckets (per role)
 * so WebGL keeps only a handful of draw calls.
 */
export function mergeBucketForNode(topName: string, meshName: string): string {
  const named = topName.trim();
  const isAnonymous = named === '' || ANONYMOUS_NODE.test(named);
  if (!isAnonymous) return named;

  const kind = classifyAdditionalObjectName(meshName || named);
  if (kind === 'column') return 'KOL_Columns';
  if (kind === 'door') return 'PINTU_Doors';
  if (kind === 'prop') return 'KOMPONEN_ISI_Props';
  if (kind === 'soffit') return 'Soffit_Bridges';
  if (kind === 'rotunda') return 'Rotunda';
  if (/(truss|rangka|besi|baja|steel)/i.test(meshName)) return 'Trusses';
  if (/(tembok|dinding|wall|samping|partisi)/i.test(meshName)) return 'Walls';
  if (/(lantai|floor|slab|deck)/i.test(meshName)) return 'Floor';
  return 'Architecture';
}

export interface ObjMergeStats {
  sourceMeshes: number;
  buckets: number;
  triangles: number;
  bucketNames: string[];
}

/** Reports how a parsed OBJ root will be bucketed (used by tests and the QA loop). */
export function summarizeObjMerge(root: THREE.Object3D): ObjMergeStats {
  const buckets = new Map<string, number>();
  let sourceMeshes = 0;
  let triangles = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    sourceMeshes++;
    let top: THREE.Object3D = obj;
    while (top.parent && top.parent !== root) top = top.parent;
    const key = mergeBucketForNode(top.name || '', mesh.name || '');
    const pos = mesh.geometry?.attributes?.position;
    const tris = pos ? Math.floor(pos.count / 3) : 0;
    triangles += tris;
    buckets.set(key, (buckets.get(key) ?? 0) + tris);
  });
  return {
    sourceMeshes,
    buckets: buckets.size,
    triangles,
    bucketNames: [...buckets.keys()].sort(),
  };
}

/* ------------------------------------------------------------------------- *
 * 6. DWG ↔ DXF conversion
 * ------------------------------------------------------------------------- */

export const DWG2DXF_CANDIDATES = [
  '/opt/homebrew/bin/dwg2dxf',
  '/usr/local/bin/dwg2dxf',
  '/usr/bin/dwg2dxf',
];

/** Resolves the LibreDWG `dwg2dxf` executable, or null when it is not installed. */
export function resolveDwg2DxfBinary(
  fileExists: (p: string) => boolean = (p) => {
    try {
      // Bun.file(x).size throws when the file does not exist; keep it lazy so
      // this module also compiles under plain Node/web toolchains.
      const stat = (globalThis as { Bun?: { file: (p: string) => { size: number } } }).Bun?.file(p);
      return typeof stat?.size === 'number' && stat.size > 0;
    } catch {
      return false;
    }
  },
  which: (cmd: string) => string | null = (cmd) => {
    try {
      const proc = (globalThis as {
        Bun?: { which: (c: string) => string | null };
      }).Bun?.which(cmd);
      return proc ?? null;
    } catch {
      return null;
    }
  },
): string | null {
  const onPath = which('dwg2dxf');
  if (onPath) return onPath;
  for (const candidate of DWG2DXF_CANDIDATES) {
    if (fileExists(candidate)) return candidate;
  }
  return null;
}

export function isDwgFileName(name: string): boolean {
  return /\.dwg$/i.test(name.trim());
}

export function isDxfFileName(name: string): boolean {
  return /\.dxf$/i.test(name.trim());
}

/** True when the buffer starts with the AutoCAD binary DWG signature. */
export function isBinaryDwg(bytes: Uint8Array): boolean {
  return (
    bytes.length > 6 &&
    bytes[0] === 0x41 &&
    bytes[1] === 0x43 &&
    bytes[2] === 0x31 &&
    (bytes[3] === 0x30 || bytes[3] === 0x31 || bytes[3] === 0x32 || bytes[3] === 0x38)
  );
}

export class DwgConverterMissingError extends Error {
  constructor() {
    super(
      'Berkas DWG biner terdeteksi tetapi `dwg2dxf` (LibreDWG) tidak ditemukan. ' +
        'Pasang dengan `brew install libredwg`, atau ekspor denah sebagai DXF dari CAD. ' +
        `Jalur yang dicoba: ${DWG2DXF_CANDIDATES.join(', ')}.`,
    );
    this.name = 'DwgConverterMissingError';
  }
}

/**
 * Converts a binary DWG file to DXF text via `dwg2dxf`, then returns the DXF text.
 * Throws `DwgConverterMissingError` with install instructions when unavailable.
 */
export async function convertDwgFileToDxfText(
  dwgPath: string,
  options?: { outPath?: string; binary?: string | null },
): Promise<string> {
  const Bun2 = (globalThis as {
    Bun?: {
      spawnSync: (
        cmd: string[],
        opts?: Record<string, unknown>,
      ) => { exitCode: number; stderr: { toString(): string } };
      file: (p: string) => { text: () => Promise<string> };
    };
  }).Bun;
  if (!Bun2) throw new Error('Konversi DWG memerlukan runtime Bun (veldlux-mcp / CLI).');

  const binary = options?.binary ?? resolveDwg2DxfBinary();
  if (!binary) throw new DwgConverterMissingError();
  const outPath = options?.outPath ?? dwgPath.replace(/\.dwg$/i, '.dxf');
  const proc = Bun2.spawnSync([binary, '-y', '-o', outPath, dwgPath], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (proc.exitCode !== 0) {
    throw new Error(
      `dwg2dxf gagal (exit ${proc.exitCode}): ${proc.stderr.toString().slice(0, 400)}`,
    );
  }
  return Bun2.file(outPath).text();
}

/** Reads a CAD plan from disk, converting binary DWG to DXF first when needed. */
export async function readCadPlanText(path: string): Promise<string> {
  const Bun2 = (globalThis as {
    Bun?: { file: (p: string) => { arrayBuffer: () => Promise<ArrayBuffer> } };
  }).Bun;
  if (!Bun2) throw new Error('Pembacaan berkas CAD memerlukan runtime Bun (veldlux-mcp / CLI).');
  const bytes = new Uint8Array(await Bun2.file(path).arrayBuffer());
  if (isBinaryDwg(bytes) || isDwgFileName(path)) {
    return convertDwgFileToDxfText(path);
  }
  return new TextDecoder().decode(bytes);
}

/* ------------------------------------------------------------------------- *
 * 7. CAD 1:1 dimension cross-check
 * ------------------------------------------------------------------------- */

export function cadDimensionMatch(
  venueBounds: Box3Bounds,
  cadBounds: Box3Bounds,
  tolerancePct = 2,
): { match: boolean; widthDeltaPct: number; depthDeltaPct: number; note: string } {
  const vw = venueBounds.max.x - venueBounds.min.x;
  const vd = venueBounds.max.z - venueBounds.min.z;
  const cw = cadBounds.max.x - cadBounds.min.x;
  const cd = cadBounds.max.z - cadBounds.min.z;
  const widthDeltaPct = cw > 0 ? (Math.abs(vw - cw) / cw) * 100 : 0;
  const depthDeltaPct = cd > 0 ? (Math.abs(vd - cd) / cd) * 100 : 0;
  const match = widthDeltaPct <= tolerancePct && depthDeltaPct <= tolerancePct;
  return {
    match,
    widthDeltaPct: Math.round(widthDeltaPct * 10) / 10,
    depthDeltaPct: Math.round(depthDeltaPct * 10) / 10,
    note: match
      ? `1:1 cocok (Δlebar ${widthDeltaPct.toFixed(1)}%, Δdalam ${depthDeltaPct.toFixed(1)}%)`
      : `deviasi CAD melebihi ${tolerancePct}% (Δlebar ${widthDeltaPct.toFixed(1)}%, Δdalam ${depthDeltaPct.toFixed(1)}%)`,
  };
}

/* ------------------------------------------------------------------------- *
 * 8. Three-surface + extras mapping plan (headless, reused by the QA loop)
 * ------------------------------------------------------------------------- */

export interface ThreeSurfacePlan {
  groups: ScreenGroup[];
  heads: ProjectorHead[];
  floorGroupId: string;
  wallLeftGroupId: string;
  wallRightGroupId: string;
  yRig: number;
}

function makeGroup(
  id: string,
  name: string,
  orientation: ScreenGroup['orientation'],
  color: string,
  widthM: number,
  heightM: number,
  bounds: Box3Bounds,
  normal?: Vec3,
): ScreenGroup {
  return {
    id,
    name,
    orientation,
    color,
    blendEnabled: true,
    blendCurve: 's-curve',
    mediaMode: 'calibration-1to1',
    fitMode: 'fill',
    surface: {
      groupId: id,
      orientation,
      shape: 'planar',
      normal: normal ?? (orientation === 'floor' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 }),
      widthM: Math.round(widthM * 100) / 100,
      heightM: Math.round(heightM * 100) / 100,
      bounds,
      foldMaskAngleDeg: 81,
    },
  };
}

/**
 * Builds Lantai + two primary wall groups (from actual detected wall partitions when
 * available, falling back to venue bounds only on synthetic meshless venues) plus
 * nadir floor heads and datasheet-compliant wall heads respecting the real truss rig height.
 */
export function planThreeSurfaceMapping(
  venue: Venue,
  options?: { yRig?: number; wallThrowM?: number; specId?: string },
): ThreeSurfacePlan {
  const b = venue.bounds;
  const trussY =
    venue.trusses.length > 0 ? Math.min(...venue.trusses.map((t) => t.yRig)) : b.max.y - 0.5;
  const yRig = options?.yRig ?? Math.max(b.min.y + 2.6, Math.min(trussY, b.max.y - 0.4));

  const detectedPartitions = extractVenueTargetPartitions(venue);
  const floorPart = detectedPartitions.find((p) => p.enabled && p.orientation === 'floor');
  const wallParts = detectedPartitions
    .filter(
      (p) =>
        p.enabled &&
        p.orientation !== 'floor' &&
        p.orientation !== 'ceiling' &&
        p.orientation !== 'pillar',
    )
    .sort((a, bPart) => bPart.areaM2 - a.areaM2);

  const floorBounds = floorPart?.bounds ?? {
    min: { x: b.min.x, y: b.min.y, z: b.min.z },
    max: { x: b.max.x, y: b.min.y + 0.05, z: b.max.z },
  };
  const floorY = floorPart
    ? (floorPart.bounds.min.y + floorPart.bounds.max.y) / 2
    : (resolveVenueFloorZones(venue)[0]?.floorY ?? b.min.y);

  const floorGroupId = 'grp-lantai';
  const wallLeftGroupId = 'grp-kiri';
  const wallRightGroupId = 'grp-kanan';

  const floorGroup = makeGroup(
    floorGroupId,
    floorPart?.name ?? 'Lantai Interior',
    'floor',
    '#22d3ee',
    floorBounds.max.x - floorBounds.min.x,
    floorBounds.max.z - floorBounds.min.z,
    floorBounds,
    { x: 0, y: 1, z: 0 },
  );

  const floorHeads = solveFloorGrid({
    xMin: floorBounds.min.x + 0.4,
    xMax: Math.max(floorBounds.min.x + 1.0, floorBounds.max.x - 0.4),
    zMin: floorBounds.min.z + 0.4,
    zMax: Math.max(floorBounds.min.z + 1.0, floorBounds.max.z - 0.4),
    yRig,
    floorY,
    groupId: floorGroupId,
    namePrefix: 'Lantai',
    specId: options?.specId,
  });

  // Select two primary wall partitions (preferring opposing wall-right / wall-left, or largest detected walls)
  const rightPart =
    wallParts.find((p) => p.orientation === 'wall-right') ?? wallParts[0];
  const leftPart =
    wallParts.find((p) => p.id !== rightPart?.id && p.orientation === 'wall-left') ??
    wallParts.find((p) => p.id !== rightPart?.id);

  const buildWallFromPartition = (
    part: typeof wallParts[number] | undefined,
    groupId: string,
    fallbackName: string,
    fallbackOri: ScreenGroup['orientation'],
    color: string,
    prefix: string,
    fallbackStart: { x: number; z: number },
    fallbackEnd: { x: number; z: number },
    fallbackNormalSide: 1 | -1,
    fallbackBounds: Box3Bounds,
  ): { group: ScreenGroup; heads: ProjectorHead[] } => {
    if (part) {
      const basis = computeSurfaceBasis(part.normal);
      const tU = part.tangentU ?? basis.tangentU;
      const origin = part.origin ?? {
        x: (part.bounds.min.x + part.bounds.max.x) / 2,
        y: (part.bounds.min.y + part.bounds.max.y) / 2,
        z: (part.bounds.min.z + part.bounds.max.z) / 2,
      };
      const halfSpan = Math.max(0.4, part.widthM * 0.5 - 0.3);
      const wallStart = {
        x: origin.x - tU.x * halfSpan,
        z: origin.z - tU.z * halfSpan,
      };
      const wallEnd = {
        x: origin.x + tU.x * halfSpan,
        z: origin.z + tU.z * halfSpan,
      };
      // Check which normalSide (+1 or -1) aligns with part.normal
      const sdx = wallEnd.x - wallStart.x;
      const sdz = wallEnd.z - wallStart.z;
      const sLen = Math.hypot(sdx, sdz) || 1;
      const leftNx = -sdz / sLen;
      const leftNz = sdx / sLen;
      const normalSide: 1 | -1 =
        leftNx * part.normal.x + leftNz * part.normal.z >= 0 ? 1 : -1;
      const throwD =
        options?.wallThrowM ?? Math.min(8, Math.max(2.0, part.availableThrowM * 0.75));
      const group = makeGroup(
        groupId,
        part.name,
        part.orientation,
        color,
        part.widthM,
        part.heightM,
        part.bounds,
        part.normal,
      );
      const heads = solveWallSpan({
        wallStart,
        wallEnd,
        throwDistanceM: throwD,
        yRig,
        wallBottomY: part.bounds.min.y,
        wallTopY: part.bounds.max.y,
        normalSide,
        groupId,
        namePrefix: prefix,
        specId: options?.specId,
      });
      return { group, heads };
    }

    const wallThrow = options?.wallThrowM ?? Math.min(8, Math.max(2.5, (b.max.x - b.min.x) / 2));
    const group = makeGroup(
      groupId,
      fallbackName,
      fallbackOri,
      color,
      Math.hypot(fallbackEnd.x - fallbackStart.x, fallbackEnd.z - fallbackStart.z),
      b.max.y - b.min.y,
      fallbackBounds,
    );
    const heads = solveWallSpan({
      wallStart: fallbackStart,
      wallEnd: fallbackEnd,
      throwDistanceM: wallThrow,
      yRig,
      wallBottomY: b.min.y,
      wallTopY: b.max.y,
      normalSide: fallbackNormalSide,
      groupId,
      namePrefix: prefix,
      specId: options?.specId,
    });
    return { group, heads };
  };

  const rightBuilt = buildWallFromPartition(
    rightPart,
    wallRightGroupId,
    'Dinding Kanan',
    'wall-right',
    '#38bdf8',
    'Kanan',
    { x: b.max.x, z: b.min.z + 0.4 },
    { x: b.max.x, z: b.max.z - 0.4 },
    -1,
    { min: { x: b.max.x, y: b.min.y, z: b.min.z }, max: { x: b.max.x, y: b.max.y, z: b.max.z } },
  );

  const leftBuilt = buildWallFromPartition(
    leftPart,
    wallLeftGroupId,
    'Dinding Kiri',
    'wall-left',
    '#a78bfa',
    'Kiri',
    { x: b.min.x, z: b.min.z + 0.4 },
    { x: b.min.x, z: b.max.z - 0.4 },
    1,
    { min: { x: b.min.x, y: b.min.y, z: b.min.z }, max: { x: b.min.x, y: b.max.y, z: b.max.z } },
  );

  return {
    groups: [floorGroup, rightBuilt.group, leftBuilt.group],
    heads: [...floorHeads, ...rightBuilt.heads, ...leftBuilt.heads],
    floorGroupId,
    wallLeftGroupId,
    wallRightGroupId,
    yRig,
  };
}

/** Convenience wrapper used by the QA loop to check plain coverage. */
export function floorCoverageOf(heads: ProjectorHead[], venue: Venue, stepM = 1.0) {
  return auditFloorCoverage(
    heads.filter((h) => h.mountMode === 'nadir' || h.pitchDeg <= -80),
    resolveVenueFloorZones(venue),
    stepM,
    venue,
  );
}
