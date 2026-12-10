import * as THREE from 'three';
import { computeAtmosphereExtinction } from './atmosphere';
import { evaluatePolygonMasks, solveInverseHomography } from './blending';
import { computeMediaUvParams } from './mediaTransform';
import { computeProjectorMatrices } from './optics';
import type {
  HeatmapMode,
  HeatmapScale,
  ScreenGroup,
  Vec3,
  VeldLuxProject,
  ViewportVisualMode,
} from './types';

export const MAX_GPU_PROJECTORS = 64;
export const MAX_GPU_SCREEN_GROUPS = 12;
export const MAX_GPU_TEXTURE_SLOTS = 12;
export const STATIC_ATLAS_GRID = 6; // 6x6 tiles in uGroupTex11 = 36 static sources (slot 12..47)
export const MAX_GPU_STATIC_ATLAS_TILES = STATIC_ATLAS_GRID * STATIC_ATLAS_GRID;
export const MAX_DIRECT_SLOTS_WITH_ATLAS = MAX_GPU_TEXTURE_SLOTS - 1; // 11 direct dynamic/video slots (0..10)
export const UNMAPPED_MEDIA_SLOT = -1;
export const MAX_SHADOW_DIST_M = 90.0;
export const GPU_PARAM_TEXELS_PER_ROW = 14; // 14 RGBA32F texels per projector row
const TABLE_WIDTH = GPU_PARAM_TEXELS_PER_ROW;
const MASK_ATLAS_GRID = 8; // 8x8 tiles = 64 projectors
export const MASK_TILE_PX = 128; // 1024x1024 RGBA8 mask LUT texture (2.67x sharper mask edges)

export interface MediaSlotSource {
  slot: number;
  kind: 'group' | 'independent';
  ownerId: string;
  label: string;
  color: string;
  mediaMode: 'calibration-1to1' | 'custom-media' | 'test-pattern';
  mediaUrl?: string;
  mediaName?: string;
  mediaKind?: 'image' | 'video';
  fitMode?: 'fill' | 'fit' | 'stretch';
}

const SLOT_COLORS = [
  '#00ebff',
  '#8cff3c',
  '#ffbe28',
  '#e879f9',
  '#fb7185',
  '#38bdf8',
  '#34d399',
  '#f97316',
];

export interface ProjectorMediaSlotResolution {
  slots: MediaSlotSource[];
  atlasSlots: MediaSlotSource[];
  staticAtlasGrid: number;
  headSlotMap: Map<string, number>;
  unmappedProjectorIds: string[];
  unmappedGroupIds: string[];
  capacityExceeded: boolean;
  maxSlots: number;
  maxVideoSlots: number;
  maxStaticAtlasSlots: number;
  uniqueSourcesRequired: number;
}

/**
 * Resolves unified GPU texture slots strictly within the 16-sampler WebGL budget:
 * - Up to 12 unique sources fit 1-to-1 into direct hardware samplers `0..11`.
 * - Beyond 12 unique sources, `uGroupTex11` automatically switches to a `6×6` static atlas
 *   (`staticAtlasGrid = 6`, slots `12..47` = 36 static artwork/calibration tiles) while
 *   reserving direct slots `0..10` for up to 11 concurrent live video streams.
 * - Any video source beyond the hardware video budget (12 direct / 11 with atlas) or static source
 *   beyond 47 total sources is explicitly marked `UNMAPPED_MEDIA_SLOT` (`-1`) without aliasing.
 */
export function resolveProjectorMediaSlots(project: VeldLuxProject): ProjectorMediaSlotResolution {
  type SlotTemplate = Omit<MediaSlotSource, 'slot'>;
  interface PendingReq {
    sourceKey: string;
    isVideo: boolean;
    template: SlotTemplate;
    assignedSlot: number;
  }

  const headSlotMap = new Map<string, number>();
  const unmappedProjectorIds: string[] = [];
  const unmappedGroupIdSet = new Set<string>();
  const groupMap = new Map<string, ScreenGroup>(project.groups.map((g) => [g.id, g]));
  const anySolo = project.groups.some((g) => g.solo);

  const isHeadActive = (head: VeldLuxProject['projectors'][number]): boolean => {
    if (!head.power) return false;
    const grp = head.groupId ? groupMap.get(head.groupId) : undefined;
    if (grp?.muted) return false;
    if (anySolo && (!grp || !grp.solo)) return false;
    return true;
  };

  const makeUrlKey = (
    mediaMode: MediaSlotSource['mediaMode'],
    mediaUrl: string | undefined,
    mediaKind: MediaSlotSource['mediaKind'],
  ): string | undefined => {
    if (mediaMode !== 'custom-media' || !mediaUrl) return undefined;
    return `${mediaKind ?? 'auto'}::${mediaUrl}`;
  };

  const reqByKey = new Map<string, PendingReq>();
  const orderedReqs: PendingReq[] = [];
  const activeHeadEntries: Array<{ head: VeldLuxProject['projectors'][number]; req: PendingReq; groupId?: string }> = [];

  const registerReq = (
    sourceKey: string,
    isVideo: boolean,
    template: SlotTemplate,
  ): PendingReq => {
    const existing = reqByKey.get(sourceKey);
    if (existing) return existing;
    const req: PendingReq = {
      sourceKey,
      isVideo,
      template,
      assignedSlot: UNMAPPED_MEDIA_SLOT,
    };
    reqByKey.set(sourceKey, req);
    orderedReqs.push(req);
    return req;
  };

  project.projectors.forEach((head, idx) => {
    if (!isHeadActive(head)) return;

    const grp = head.groupId ? groupMap.get(head.groupId) : undefined;
    if (grp) {
      const urlKey = makeUrlKey(grp.mediaMode, grp.mediaUrl, grp.mediaKind);
      const sourceKey = urlKey ?? `group:${grp.id}`;
      const isVideo = grp.mediaMode === 'custom-media' && grp.mediaKind === 'video';
      const req = registerReq(sourceKey, isVideo, {
        kind: 'group',
        ownerId: grp.id,
        label: grp.name,
        color: grp.color,
        mediaMode: grp.mediaMode,
        mediaUrl: grp.mediaUrl,
        mediaName: grp.mediaName,
        mediaKind: grp.mediaKind,
        fitMode: grp.fitMode,
      });
      activeHeadEntries.push({ head, req, groupId: grp.id });
      return;
    }

    const mediaMode =
      head.mediaMode ?? (head.customMediaUrl ? 'custom-media' : 'calibration-1to1');
    const url = mediaMode === 'custom-media' ? head.customMediaUrl : undefined;
    const urlKey = makeUrlKey(mediaMode, url, head.mediaKind);
    const sourceKey = urlKey ?? `head:${head.id}`;
    const isVideo = mediaMode === 'custom-media' && head.mediaKind === 'video';
    const req = registerReq(sourceKey, isVideo, {
      kind: 'independent',
      ownerId: head.id,
      label: head.name,
      color: SLOT_COLORS[idx % SLOT_COLORS.length]!,
      mediaMode,
      mediaUrl: url,
      mediaName: head.mediaName,
      mediaKind: head.mediaKind,
      fitMode: head.fitMode ?? 'stretch',
    });
    activeHeadEntries.push({ head, req });
  });

  const slots: MediaSlotSource[] = [];
  const atlasSlots: MediaSlotSource[] = [];
  const hasStaticSources = orderedReqs.some((r) => !r.isVideo);
  const useStaticAtlas = orderedReqs.length > MAX_GPU_TEXTURE_SLOTS && hasStaticSources;
  const staticAtlasGrid = useStaticAtlas ? STATIC_ATLAS_GRID : 0;

  if (!useStaticAtlas) {
    for (let i = 0; i < orderedReqs.length; i++) {
      const req = orderedReqs[i]!;
      if (i < MAX_GPU_TEXTURE_SLOTS) {
        req.assignedSlot = i;
        slots.push({ slot: i, ...req.template });
      }
    }
  } else {
    // 1) Allocate direct slots 0..10 to live video streams first
    let nextDirectSlot = 0;
    for (const req of orderedReqs) {
      if (!req.isVideo) continue;
      if (nextDirectSlot < MAX_DIRECT_SLOTS_WITH_ATLAS) {
        req.assignedSlot = nextDirectSlot;
        slots.push({ slot: nextDirectSlot, ...req.template });
        nextDirectSlot++;
      }
    }
    // 2) Fill remaining direct slots (0..10) with earliest static sources, then 6x6 atlas (12..47)
    let nextAtlasOffset = 0;
    for (const req of orderedReqs) {
      if (req.isVideo) continue;
      if (nextDirectSlot < MAX_DIRECT_SLOTS_WITH_ATLAS) {
        req.assignedSlot = nextDirectSlot;
        slots.push({ slot: nextDirectSlot, ...req.template });
        nextDirectSlot++;
      } else if (nextAtlasOffset < MAX_GPU_STATIC_ATLAS_TILES) {
        const atlasSlot = MAX_GPU_TEXTURE_SLOTS + nextAtlasOffset;
        req.assignedSlot = atlasSlot;
        atlasSlots.push({ slot: atlasSlot, ...req.template });
        nextAtlasOffset++;
      }
    }
  }

  for (const entry of activeHeadEntries) {
    headSlotMap.set(entry.head.id, entry.req.assignedSlot);
    if (entry.req.assignedSlot === UNMAPPED_MEDIA_SLOT) {
      unmappedProjectorIds.push(entry.head.id);
      if (entry.groupId) unmappedGroupIdSet.add(entry.groupId);
    }
  }

  // Pass 2: Map inactive/powered-off/muted heads cleanly to any already allocated shared source, else -1
  for (const head of project.projectors) {
    if (headSlotMap.has(head.id)) continue;
    const grp = head.groupId ? groupMap.get(head.groupId) : undefined;
    if (grp) {
      const urlKey = makeUrlKey(grp.mediaMode, grp.mediaUrl, grp.mediaKind);
      const req = reqByKey.get(urlKey ?? `group:${grp.id}`);
      headSlotMap.set(head.id, req?.assignedSlot ?? UNMAPPED_MEDIA_SLOT);
      continue;
    }
    const mediaMode =
      head.mediaMode ?? (head.customMediaUrl ? 'custom-media' : 'calibration-1to1');
    const urlKey = makeUrlKey(mediaMode, head.customMediaUrl, head.mediaKind);
    const req = urlKey ? reqByKey.get(urlKey) : undefined;
    headSlotMap.set(head.id, req?.assignedSlot ?? UNMAPPED_MEDIA_SLOT);
  }

  const maxVideoSlots = useStaticAtlas ? MAX_DIRECT_SLOTS_WITH_ATLAS : MAX_GPU_TEXTURE_SLOTS;
  const maxStaticAtlasSlots = useStaticAtlas ? MAX_GPU_STATIC_ATLAS_TILES : 0;
  const maxSlots = useStaticAtlas
    ? MAX_DIRECT_SLOTS_WITH_ATLAS + MAX_GPU_STATIC_ATLAS_TILES
    : MAX_GPU_TEXTURE_SLOTS;

  return {
    slots,
    atlasSlots,
    staticAtlasGrid,
    headSlotMap,
    unmappedProjectorIds,
    unmappedGroupIds: Array.from(unmappedGroupIdSet),
    capacityExceeded: unmappedProjectorIds.length > 0,
    maxSlots,
    maxVideoSlots,
    maxStaticAtlasSlots,
    uniqueSourcesRequired: orderedReqs.length,
  };
}

/**
 * Packs up to 64 active ProjectorHeads into a Float32 DataTexture (`12 x 64`)
 * + feathered PolygonMask atlas (`384 x 384`) for single-pass multi-projector evaluation.
 */
export interface PackedProjectorGpuData {
  activeCount: number;
  paramTexture: THREE.DataTexture;
  maskAtlasTexture: THREE.DataTexture;
  shadowMatrices: THREE.Matrix4[];
  shadowPositions: Vec3[];
}

export function packProjectorsForGpu(
  project: VeldLuxProject,
  existing?: PackedProjectorGpuData,
  mediaAspects?: ReadonlyMap<string, number>,
): PackedProjectorGpuData {
  const paramData =
    existing &&
    existing.paramTexture.image.data &&
    existing.paramTexture.image.data.byteLength === TABLE_WIDTH * MAX_GPU_PROJECTORS * 4 * 4
      ? (existing.paramTexture.image.data as unknown as Float32Array)
      : new Float32Array(TABLE_WIDTH * MAX_GPU_PROJECTORS * 4);
  paramData.fill(0);

  const atlasSize = MASK_ATLAS_GRID * MASK_TILE_PX;
  const maskBytes =
    existing &&
    existing.maskAtlasTexture.image.data &&
    existing.maskAtlasTexture.image.data.byteLength === atlasSize * atlasSize * 4
      ? (existing.maskAtlasTexture.image.data as unknown as Uint8Array)
      : new Uint8Array(atlasSize * atlasSize * 4);
  maskBytes.fill(255);

  const groupMap = new Map(project.groups.map((g) => [g.id, g]));
  const { headSlotMap } = resolveProjectorMediaSlots(project);
  const anySolo = project.groups.some((g) => g.solo);

  const activeHeads = project.projectors
    .filter((h) => {
      if (!h.power) return false;
      const g = h.groupId ? groupMap.get(h.groupId) : undefined;
      if (g?.muted) return false;
      if (anySolo && (!g || !g.solo)) return false;
      return true;
    })
    .slice(0, MAX_GPU_PROJECTORS);

  const shadowMatrices: THREE.Matrix4[] = [];
  const shadowPositions: Vec3[] = [];

  for (let i = 0; i < activeHeads.length; i++) {
    const head = activeHeads[i];
    const group = head.groupId ? groupMap.get(head.groupId) : undefined;
    const isGrouped = Boolean(group);
    const matrices = computeProjectorMatrices(head, 0.2, MAX_SHADOW_DIST_M);
    const invH = solveInverseHomography(head.cornerPin);
    shadowMatrices.push(matrices.viewProjMatrix);
    shadowPositions.push({ x: head.position.x, y: head.position.y, z: head.position.z });

    const rowBase = i * TABLE_WIDTH * 4;
    const vp = matrices.viewProjMatrix.elements;
    for (let k = 0; k < 16; k++) {
      paramData[rowBase + k] = vp[k];
    }

    // Texels 4..6: inverse homography + enable + throwRatio + aspect
    paramData[rowBase + 16] = invH[0];
    paramData[rowBase + 17] = invH[1];
    paramData[rowBase + 18] = invH[2];
    paramData[rowBase + 19] = head.cornerPin?.enabled ? 1 : 0;

    paramData[rowBase + 20] = invH[3];
    paramData[rowBase + 21] = invH[4];
    paramData[rowBase + 22] = invH[5];
    paramData[rowBase + 23] = Math.max(0.15, head.throwRatio);

    paramData[rowBase + 24] = invH[6];
    paramData[rowBase + 25] = invH[7];
    paramData[rowBase + 26] = invH[8];
    paramData[rowBase + 27] = Math.max(0.25, head.resX / Math.max(1, head.resY));

    // Texel 7: world position + effective lumens
    const effLumens =
      head.lumens *
      ((head.brightnessFactorPct ?? 100) / 100) *
      Math.max(1, head.stackCount ?? 1);
    paramData[rowBase + 28] = head.position.x;
    paramData[rowBase + 29] = head.position.y;
    paramData[rowBase + 30] = head.position.z;
    paramData[rowBase + 31] = effLumens;

    // Texel 8: optical forward axis + mountKind (0=free/independent, 1=floor/nadir, 2=grouped vertical wall)
    const isFloor =
      head.mountMode === 'nadir' || group?.orientation === 'floor'
        ? 1.0
        : isGrouped
          ? 2.0
          : 0.0;
    paramData[rowBase + 32] = matrices.basis.forward.x;
    paramData[rowBase + 33] = matrices.basis.forward.y;
    paramData[rowBase + 34] = matrices.basis.forward.z;
    paramData[rowBase + 35] = isFloor;

    // Texel 9: SharedCanvas UV slice for grouped heads, or full [0..1] for independent heads!
    const sl = isGrouped ? head.slice : undefined;
    paramData[rowBase + 36] = sl?.uMin ?? 0.0;
    paramData[rowBase + 37] = sl?.uMax ?? 1.0;
    paramData[rowBase + 38] = sl?.vMin ?? 0.0;
    paramData[rowBase + 39] = sl?.vMax ?? 1.0;

    // Texel 10: 4-edge Soft Edge ONLY when explicitly grouped & blendEnabled === true
    const blendOn = isGrouped && group?.blendEnabled === true;
    paramData[rowBase + 40] = blendOn ? (sl?.edgeBlendLeft ?? 0) : 0;
    paramData[rowBase + 41] = blendOn ? (sl?.edgeBlendRight ?? 0) : 0;
    paramData[rowBase + 42] = blendOn ? (sl?.edgeBlendBottom ?? 0) : 0;
    paramData[rowBase + 43] = blendOn ? (sl?.edgeBlendTop ?? 0) : 0;

    // Texel 11: texture slot (0..11), curveId, patternOverlay, resX
    const curve = group?.blendCurve ?? 's-curve';
    const curveId = curve === 'linear' ? 0 : curve === 'gamma22' ? 1 : 2;
    const pat = head.patternOverlay ?? 'none';
    const patId =
      pat === 'border' ? 1 : pat === 'grid' ? 2 : pat === 'checkerboard' ? 3 : pat === 'crosshair' ? 4 : 0;
    paramData[rowBase + 44] = headSlotMap.get(head.id) ?? UNMAPPED_MEDIA_SLOT;
    paramData[rowBase + 45] = curveId;
    paramData[rowBase + 46] = patId;
    paramData[rowBase + 47] = head.resX;

    // Texels 12..13: Canvas Media UV transform (effScaleU, effScaleV, offsetU, offsetV) & (cosR, sinR, customFlag, 0)
    const activeFitMode = group ? group.fitMode : (head.fitMode ?? 'stretch');
    const activeTransform = group ? group.mediaTransform : head.mediaTransform;
    const activeUrl = group
      ? group.mediaMode === 'custom-media'
        ? group.mediaUrl
        : undefined
      : (head.mediaMode ?? (head.customMediaUrl ? 'custom-media' : 'calibration-1to1')) === 'custom-media'
        ? head.customMediaUrl
        : undefined;
    const liveAspect = activeUrl ? mediaAspects?.get(activeUrl) : undefined;
    const targetAspect =
      group?.surface && group.surface.heightM > 0.05
        ? group.surface.widthM / group.surface.heightM
        : Math.max(0.25, head.resX / Math.max(1, head.resY));
    const uvParams = computeMediaUvParams(activeFitMode, targetAspect, activeTransform, liveAspect);
    paramData[rowBase + 48] = uvParams.effScaleU;
    paramData[rowBase + 49] = uvParams.effScaleV;
    paramData[rowBase + 50] = uvParams.offsetU;
    paramData[rowBase + 51] = uvParams.offsetV;
    paramData[rowBase + 52] = uvParams.cosR;
    paramData[rowBase + 53] = uvParams.sinR;
    paramData[rowBase + 54] = activeUrl ? 1.0 : 0.0;
    paramData[rowBase + 55] = 0.0;

    if (head.masks && head.masks.length > 0) {
      const tileCol = i % MASK_ATLAS_GRID;
      const tileRow = Math.floor(i / MASK_ATLAS_GRID);
      for (let py = 0; py < MASK_TILE_PX; py++) {
        const v = (py + 0.5) / MASK_TILE_PX;
        for (let px = 0; px < MASK_TILE_PX; px++) {
          const u = (px + 0.5) / MASK_TILE_PX;
          const w = evaluatePolygonMasks(u, v, head.masks);
          const byteVal = Math.max(0, Math.min(255, Math.round(w * 255)));
          const gx = tileCol * MASK_TILE_PX + px;
          const gy = tileRow * MASK_TILE_PX + py;
          const idx = (gy * atlasSize + gx) * 4;
          maskBytes[idx] = byteVal;
          maskBytes[idx + 1] = byteVal;
          maskBytes[idx + 2] = byteVal;
          maskBytes[idx + 3] = 255;
        }
      }
    }
  }

  const paramTexture =
    existing?.paramTexture ??
    new THREE.DataTexture(paramData, TABLE_WIDTH, MAX_GPU_PROJECTORS, THREE.RGBAFormat, THREE.FloatType);
  paramTexture.magFilter = THREE.NearestFilter;
  paramTexture.minFilter = THREE.NearestFilter;
  paramTexture.generateMipmaps = false;
  paramTexture.needsUpdate = true;

  const maskAtlasTexture =
    existing?.maskAtlasTexture ??
    new THREE.DataTexture(maskBytes, atlasSize, atlasSize, THREE.RGBAFormat, THREE.UnsignedByteType);
  maskAtlasTexture.magFilter = THREE.LinearFilter;
  maskAtlasTexture.minFilter = THREE.LinearFilter;
  maskAtlasTexture.generateMipmaps = false;
  maskAtlasTexture.needsUpdate = true;

  return {
    activeCount: activeHeads.length,
    paramTexture,
    maskAtlasTexture,
    shadowMatrices,
    shadowPositions,
  };
}

const VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;

uniform int uActiveCount;
uniform sampler2D uProjTable;
uniform sampler2D uMaskAtlas;
uniform sampler2D uShadowAtlas;
uniform float uUseShadows;

uniform sampler2D uGroupTex0;
uniform sampler2D uGroupTex1;
uniform sampler2D uGroupTex2;
uniform sampler2D uGroupTex3;
uniform sampler2D uGroupTex4;
uniform sampler2D uGroupTex5;
uniform sampler2D uGroupTex6;
uniform sampler2D uGroupTex7;
uniform sampler2D uGroupTex8;
uniform sampler2D uGroupTex9;
uniform sampler2D uGroupTex10;
uniform sampler2D uGroupTex11;
uniform float uStaticAtlasGrid;

uniform vec3 uBaseWallColor;
uniform float uClayBrightness;
uniform float uReflectance;
uniform float uScreenGain;
uniform float uAmbientLux;
uniform float uFogBeta;
uniform int uHeatmapMode;      // 0=off, 1=lux, 2=nit, 3=mm/px, 4=CR
uniform int uHeatmapScale;     // 0=abs, 1=norm, 2=deviation
uniform float uHeatmapMaxLux;
uniform float uHeatmapTargetLux;
uniform int uFaceNormalOverlay;
uniform int uClipCeilingLid;
uniform float uCeilingClipY;

// Wave 1: 3-mode visual lighting cleanly separated from physical simulation uniforms
uniform int uVisualMode;       // 0=studio, 1=original, 2=simulation
uniform float uViewportBrightness;
uniform float uIsFloor;
uniform vec3 uSourceAlbedoColor;
uniform float uHasSourceTex;
uniform sampler2D uSourceTex;

vec4 fetchParam(int col, int row) {
  vec2 uv = (vec2(float(col) + 0.5, float(row) + 0.5)) / vec2(14.0, 64.0);
  return texture2D(uProjTable, uv);
}

float evalCurve(float t, float curveId) {
  float x = clamp(t, 0.0, 1.0);
  if (curveId < 0.5) return x;
  if (curveId < 1.5) return pow(x, 1.0 / 2.2);
  return 0.5 - 0.5 * cos(3.14159265 * x);
}

vec3 sampleSlotTexture(int slot, vec2 uv) {
  if (slot < 0) return vec3(0.96, 0.58, 0.06);
  vec2 cUv = clamp(uv, 0.0, 1.0);
  if (slot == 0) return texture2D(uGroupTex0, cUv).rgb;
  if (slot == 1) return texture2D(uGroupTex1, cUv).rgb;
  if (slot == 2) return texture2D(uGroupTex2, cUv).rgb;
  if (slot == 3) return texture2D(uGroupTex3, cUv).rgb;
  if (slot == 4) return texture2D(uGroupTex4, cUv).rgb;
  if (slot == 5) return texture2D(uGroupTex5, cUv).rgb;
  if (slot == 6) return texture2D(uGroupTex6, cUv).rgb;
  if (slot == 7) return texture2D(uGroupTex7, cUv).rgb;
  if (slot == 8) return texture2D(uGroupTex8, cUv).rgb;
  if (slot == 9) return texture2D(uGroupTex9, cUv).rgb;
  if (slot == 10) return texture2D(uGroupTex10, cUv).rgb;
  if (slot == 11 && uStaticAtlasGrid < 0.5) return texture2D(uGroupTex11, cUv).rgb;
  if (uStaticAtlasGrid >= 0.5 && slot >= 12) {
    int aIdx = slot - 12;
    int maxTiles = int(uStaticAtlasGrid * uStaticAtlasGrid + 0.5);
    if (aIdx >= maxTiles) return vec3(0.96, 0.58, 0.06);
    float rowTop = floor((float(aIdx) + 0.01) / uStaticAtlasGrid);
    float col = floor(float(aIdx) - rowTop * uStaticAtlasGrid + 0.01);
    vec2 innerUv = mix(vec2(0.02), vec2(0.98), cUv);
    vec2 tileUv = vec2(
      (col + innerUv.x) / uStaticAtlasGrid,
      1.0 - (rowTop + 1.0 - innerUv.y) / uStaticAtlasGrid
    );
    return texture2D(uGroupTex11, tileUv).rgb;
  }
  return vec3(0.96, 0.58, 0.06);
}

float unpackDepth24(vec3 rgb) {
  vec3 bytes = floor(rgb * 255.0 + 0.5);
  return bytes.r / 256.0 + bytes.g / 65536.0 + bytes.b / 16777216.0;
}

vec3 turboColormap(float x) {
  float t = clamp(x, 0.0, 1.0);
  vec3 c0 = vec3(0.114, 0.062, 0.480);
  vec3 c1 = vec3(0.031, 0.725, 0.910);
  vec3 c2 = vec3(0.247, 0.922, 0.392);
  vec3 c3 = vec3(0.988, 0.820, 0.145);
  vec3 c4 = vec3(0.937, 0.165, 0.145);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) * 4.0);
  return mix(c3, c4, (t - 0.75) * 4.0);
}

void main() {
  if (uClipCeilingLid == 1 && vWorldPos.y > uCeilingClipY && abs(vWorldNormal.y) > 0.75) {
    discard;
  }

  vec3 nW = length(vWorldNormal) < 0.001 ? vec3(0.0, 1.0, 0.0) : normalize(vWorldNormal);
  if (!gl_FrontFacing) {
    nW = -nW;
  }
  if (uIsFloor > 0.5 && nW.y < 0.0 && cameraPosition.y > vWorldPos.y) {
    nW = -nW;
  }

  if (uFaceNormalOverlay == 1) {
    gl_FragColor = vec4(nW * 0.5 + 0.5, 1.0);
    return;
  }

  vec3 accumProjRgb = vec3(0.0);
  float totalLux = 0.0;
  float projCoverage = 0.0;
  float bestMmPerPx = 9999.0;

  for (int i = 0; i < 64; i++) {
    if (i >= uActiveCount) break;

    vec4 c0 = fetchParam(0, i);
    vec4 c1 = fetchParam(1, i);
    vec4 c2 = fetchParam(2, i);
    vec4 c3 = fetchParam(3, i);
    mat4 vp = mat4(c0, c1, c2, c3);

    vec4 clipP = vp * vec4(vWorldPos, 1.0);
    if (clipP.w <= 0.05) continue;

    vec3 ndc = clipP.xyz / clipP.w;
    if (abs(ndc.x) > 1.0 || abs(ndc.y) > 1.0 || abs(ndc.z) > 1.0) continue;

    vec2 rawUv = 0.5 * (ndc.xy + 1.0);

    vec4 h0 = fetchParam(4, i);
    vec4 h1 = fetchParam(5, i);
    vec4 h2 = fetchParam(6, i);
    vec2 warpedUv = rawUv;
    if (h0.w > 0.5) {
      float denom = h2.x * rawUv.x + h2.y * rawUv.y + h2.z;
      if (abs(denom) < 1e-5) continue;
      warpedUv = vec2(
        (h0.x * rawUv.x + h0.y * rawUv.y + h0.z) / denom,
        (h1.x * rawUv.x + h1.y * rawUv.y + h1.z) / denom
      );
      if (warpedUv.x < 0.0 || warpedUv.x > 1.0 || warpedUv.y < 0.0 || warpedUv.y > 1.0) continue;
    }

    vec4 posLum = fetchParam(7, i);
    vec4 fwdKind = fetchParam(8, i);
    vec3 rVec = vWorldPos - posLum.xyz;
    float rDist = length(rVec);
    if (rDist < 0.15) continue;

    vec3 surfN = nW;
    float rawDot = dot(surfN, -rVec / rDist);
    // Allow double-sided / reversed-normal receivers to receive light when unoccluded;
    // linear 24-bit shadow atlas blocks opaque back-walls below.
    if (rawDot < 0.0) {
      surfN = -surfN;
      rawDot = -rawDot;
    }
    float cosInc = max(0.0, rawDot);
    if (cosInc <= 0.02) continue;

    float wFold = 1.0;
    if (fwdKind.w > 0.5 && fwdKind.w < 1.5) {
      wFold = smoothstep(0.1392, 0.1736, surfN.y);
    } else if (fwdKind.w >= 1.5) {
      float horizNorm = length(surfN.xz);
      wFold = smoothstep(0.1392, 0.1736, horizNorm);
    }
    if (wFold <= 0.002) continue;

    float vis = 1.0;
    if (uUseShadows > 0.5) {
      float tileCol = mod(float(i), 8.0);
      float tileRow = floor(float(i) / 8.0);
      vec2 shadowUv = (vec2(tileCol, tileRow) + clamp(rawUv, 0.004, 0.996)) / 8.0;
      float storedNorm = unpackDepth24(texture2D(uShadowAtlas, shadowUv).rgb);
      float storedDistM = storedNorm * 90.0;
      float biasM = max(0.03, 0.10 * (1.0 - cosInc)) + 0.004 * rDist;
      if (storedNorm < 0.999 && (rDist - biasM > storedDistM)) {
        vis = 0.0;
      }
    }
    if (vis <= 0.0) continue;

    float mCol = mod(float(i), 8.0);
    float mRow = floor(float(i) / 8.0);
    vec2 maskUv = (vec2(mCol, mRow) + clamp(warpedUv, 0.004, 0.996)) / 8.0;
    float wMask = texture2D(uMaskAtlas, maskUv).r;
    if (wMask <= 0.002) continue;

    vec4 sliceRect = fetchParam(9, i);
    vec4 edgeBlend = fetchParam(10, i);
    vec4 meta = fetchParam(11, i);

    float wBlend = 1.0;
    if (edgeBlend.x > 0.005 && warpedUv.x < edgeBlend.x) {
      wBlend *= evalCurve(warpedUv.x / edgeBlend.x, meta.y);
    }
    if (edgeBlend.y > 0.005 && (1.0 - warpedUv.x) < edgeBlend.y) {
      wBlend *= evalCurve((1.0 - warpedUv.x) / edgeBlend.y, meta.y);
    }
    if (edgeBlend.z > 0.005 && warpedUv.y < edgeBlend.z) {
      wBlend *= evalCurve(warpedUv.y / edgeBlend.z, meta.y);
    }
    if (edgeBlend.w > 0.005 && (1.0 - warpedUv.y) < edgeBlend.w) {
      wBlend *= evalCurve((1.0 - warpedUv.y) / edgeBlend.w, meta.y);
    }

    float weight = wFold * wMask * wBlend * vis;
    if (weight <= 0.001) continue;

    float tr = h1.w;
    float aspect = h2.w;
    float zAxial = max(0.15, dot(rVec, fwdKind.xyz));
    float atten = uFogBeta > 0.0 ? exp(-uFogBeta * rDist) : 1.0;
    float lux = posLum.w * tr * tr * aspect * ((rDist * cosInc) / (zAxial * zAxial * zAxial)) * weight * atten;
    totalLux += lux;
    projCoverage = max(projCoverage, weight);

    float pitch = (1000.0 * rDist) / (tr * max(1.0, meta.w) * max(0.15, cosInc));
    bestMmPerPx = min(bestMmPerPx, pitch);

    vec2 canvasUv = vec2(
      mix(sliceRect.x, sliceRect.y, warpedUv.x),
      mix(sliceRect.z, sliceRect.w, warpedUv.y)
    );
    vec4 mediaXform = fetchParam(12, i);
    vec4 mediaRot = fetchParam(13, i);
    vec2 mCentered = canvasUv - vec2(0.5) - mediaXform.zw;
    vec2 mRot = vec2(
      mCentered.x * mediaRot.x + mCentered.y * mediaRot.y,
      -mCentered.x * mediaRot.y + mCentered.y * mediaRot.x
    );
    vec2 sampleUv = mRot / max(vec2(0.05), mediaXform.xy) + vec2(0.5);

    int slotIdx = int(floor(meta.x + 0.5));
    vec3 texRgb;
    if (
      slotIdx < 0 ||
      (uStaticAtlasGrid < 0.5 && slotIdx >= 12) ||
      (uStaticAtlasGrid >= 0.5 && (slotIdx == 11 || slotIdx >= 48))
    ) {
      float stripe = step(0.5, fract((warpedUv.x + warpedUv.y) * 8.0));
      texRgb = mix(vec3(0.015, 0.012, 0.010), vec3(0.96, 0.58, 0.06), stripe);
    } else if (
      sampleUv.x < 0.0 ||
      sampleUv.x > 1.0 ||
      sampleUv.y < 0.0 ||
      sampleUv.y > 1.0
    ) {
      texRgb = vec3(0.0);
    } else {
      texRgb = sampleSlotTexture(slotIdx, sampleUv);
    }

    int patId = int(meta.z + 0.5);
    if (patId == 1) {
      if (warpedUv.x < 0.015 || warpedUv.x > 0.985 || warpedUv.y < 0.02 || warpedUv.y > 0.98) {
        texRgb = vec3(1.0, 0.2, 0.6);
      }
    } else if (patId == 2) {
      vec2 g = fract(warpedUv * vec2(16.0, 10.0));
      if (g.x < 0.05 || g.y < 0.05) texRgb = vec3(0.0, 1.0, 0.9);
    } else if (patId == 3) {
      vec2 ch = floor(warpedUv * vec2(8.0, 5.0));
      texRgb = mod(ch.x + ch.y, 2.0) < 0.5 ? vec3(0.95) : vec3(0.15, 0.8, 0.95);
    } else if (patId == 4) {
      if (abs(warpedUv.x - 0.5) < 0.008 || abs(warpedUv.y - 0.5) < 0.012) {
        texRgb = vec3(1.0, 0.85, 0.0);
      }
    }

    float optGain = clamp((lux / 210.0) * uScreenGain * (0.45 + 0.55 * uReflectance), 0.0, 2.2);
    accumProjRgb += texRgb * weight * mix(0.88, optGain, 0.45);
  }

  // Physical base shading factor (used for Heatmap & Simulation mode — unaffected by studio brightness)
  float hemi = 0.55 + 0.45 * clamp(nW.y * 0.5 + 0.5, 0.0, 1.0);
  float ambWash = clamp((uAmbientLux * max(0.15, uReflectance)) / 420.0, 0.0, 0.85);
  float simDayWash = clamp(log2(1.0 + uAmbientLux * 0.02) / 9.5, 0.0, 0.92);
  vec3 physBaseLit = uBaseWallColor * (uClayBrightness * hemi + ambWash);

  if (uHeatmapMode > 0) {
    float nit = (totalLux * uReflectance * uScreenGain) / 3.14159265;
    float ambNit = (uAmbientLux * uReflectance) / 3.14159265;
    float cr = (nit + ambNit) / max(0.02, ambNit + nit / 10000.0);

    float metric = totalLux;
    float maxRef = max(10.0, uHeatmapMaxLux);
    if (uHeatmapMode == 2) {
      metric = nit;
      maxRef = max(5.0, (uHeatmapMaxLux * uReflectance) / 3.14159265);
    } else if (uHeatmapMode == 3) {
      metric = bestMmPerPx < 9000.0 ? bestMmPerPx : 0.0;
      maxRef = 8.0;
    } else if (uHeatmapMode == 4) {
      metric = cr;
      maxRef = 25.0;
    }

    if (totalLux <= 0.5) {
      gl_FragColor = vec4(physBaseLit * 0.55, 1.0);
      return;
    }

    float normVal = clamp(metric / maxRef, 0.0, 1.0);
    if (uHeatmapScale == 2 && uHeatmapMode == 1) {
      normVal = clamp(0.5 + (totalLux - uHeatmapTargetLux) / max(20.0, uHeatmapTargetLux), 0.0, 1.0);
    }
    vec3 heatRgb = turboColormap(normVal);
    gl_FragColor = vec4(mix(physBaseLit, heatRgb, 0.86), 1.0);
    return;
  }

  // Visual modes: Studio (0), Original Material (1), Physical Simulation (2)
  if (uVisualMode < 2) {
    vec3 keyDir = normalize(vec3(0.55, 0.85, 0.45));
    vec3 fillDir = normalize(vec3(-0.6, 0.35, -0.5));
    float keyLight = max(0.0, abs(dot(nW, keyDir))) * 0.42;
    float fillLight = max(0.0, abs(dot(nW, fillDir))) * 0.24;
    float studioShade = (0.48 * hemi + keyLight + fillLight) * clamp(uViewportBrightness, 0.25, 2.0);

    vec3 studioAlbedo = uIsFloor > 0.5 ? vec3(0.56, 0.61, 0.68) : vec3(0.73, 0.77, 0.83);
    vec3 origAlbedo = uSourceAlbedoColor;
    if (uHasSourceTex > 0.5) {
      origAlbedo *= texture2D(uSourceTex, vUv).rgb;
    }

    vec3 surfaceAlbedo = uVisualMode == 1 ? origAlbedo : studioAlbedo;
    vec3 studioLit = surfaceAlbedo * studioShade;
    vec3 combinedStudio = studioLit * (1.0 - min(0.72, projCoverage * 0.72)) + accumProjRgb;
    vec3 mappedStudio = combinedStudio / (1.0 + combinedStudio * 0.14);
    gl_FragColor = vec4(mappedStudio, 1.0);
    return;
  }

  // Simulation mode (2): strictly physical ambient + projector lumens + surface reflectance + atmospheric fog/humidity washout
  float fogVeil = clamp(uFogBeta * 8.0, 0.0, 0.35);
  float projContrastAtten = (1.0 - simDayWash * 0.88) * (1.0 - fogVeil * 0.5);
  vec3 simSurface = mix(uBaseWallColor * 0.65, uSourceAlbedoColor, 0.45);
  vec3 simAmbient = simSurface * (uReflectance * (uClayBrightness * hemi + ambWash * 1.45) + simDayWash * 0.95);
  vec3 simFogHaze = vec3(0.55, 0.62, 0.72) * (fogVeil * 0.35 * projCoverage);
  vec3 combined = simAmbient + accumProjRgb * max(0.06, projContrastAtten) + simFogHaze;
  vec3 mapped = combined / (1.0 + combined * 0.18);
  gl_FragColor = vec4(mapped, 1.0);
}
`;

const HEATMAP_MODE_ID: Record<HeatmapMode, number> = {
  off: 0,
  lux: 1,
  nit: 2,
  'mm-per-px': 3,
  'contrast-ratio': 4,
};

const HEATMAP_SCALE_ID: Record<HeatmapScale, number> = {
  absolute: 0,
  normalized: 1,
  deviation: 2,
};

const VISUAL_MODE_ID: Record<ViewportVisualMode, number> = {
  studio: 0,
  original: 1,
  simulation: 2,
};

const FALLBACK_WHITE_TEX = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
FALLBACK_WHITE_TEX.needsUpdate = true;

export function createVenueReceiverMaterial(params: {
  packed: PackedProjectorGpuData;
  groupTextures: ReadonlyArray<THREE.Texture | null | undefined>;
  shadowAtlas?: THREE.Texture | null;
  project: VeldLuxProject;
  isFloorLayer?: boolean;
  visualMode?: ViewportVisualMode;
  viewportBrightness?: number;
  sourceColorHex?: string;
  sourceTexture?: THREE.Texture;
  staticAtlasGrid?: number;
  reflectanceOverride?: number;
  screenGainOverride?: number;
}): THREE.ShaderMaterial {
  const gTex = Array.from({ length: MAX_GPU_TEXTURE_SLOTS }, (_, idx) => params.groupTextures[idx] ?? FALLBACK_WHITE_TEX);
  const baseCol = params.isFloorLayer ? new THREE.Color('#141c27') : new THREE.Color('#1f2937');
  const sourceCol = new THREE.Color(params.sourceColorHex ?? (params.isFloorLayer ? '#94a3b8' : '#cbd5e1'));
  const vMode = params.visualMode ?? 'studio';
  const ext = computeAtmosphereExtinction(
    params.project.fogDensity ?? 0,
    params.project.atmosphere?.relativeHumidityPct ?? 50,
  );

  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    uniforms: {
      uActiveCount: { value: params.packed.activeCount },
      uProjTable: { value: params.packed.paramTexture },
      uMaskAtlas: { value: params.packed.maskAtlasTexture },
      uShadowAtlas: { value: params.shadowAtlas ?? FALLBACK_WHITE_TEX },
      uUseShadows: { value: params.shadowAtlas ? 1.0 : 0.0 },
      uGroupTex0: { value: gTex[0] },
      uGroupTex1: { value: gTex[1] },
      uGroupTex2: { value: gTex[2] },
      uGroupTex3: { value: gTex[3] },
      uGroupTex4: { value: gTex[4] },
      uGroupTex5: { value: gTex[5] },
      uGroupTex6: { value: gTex[6] },
      uGroupTex7: { value: gTex[7] },
      uGroupTex8: { value: gTex[8] },
      uGroupTex9: { value: gTex[9] },
      uGroupTex10: { value: gTex[10] },
      uGroupTex11: { value: gTex[11] },
      uStaticAtlasGrid: { value: params.staticAtlasGrid ?? 0 },
      uBaseWallColor: { value: baseCol },
      uClayBrightness: { value: params.project.layoutBrightness },
      uReflectance: { value: params.reflectanceOverride ?? params.project.venue.reflectance ?? 0.6 },
      uScreenGain: { value: params.screenGainOverride ?? params.project.venue.screenGain ?? 1.0 },
      uAmbientLux: { value: params.project.ambientLux ?? 0 },
      uFogBeta: { value: ext.extinctionBeta },
      uHeatmapMode: { value: HEATMAP_MODE_ID[params.project.heatmapMode ?? 'off'] },
      uHeatmapScale: { value: HEATMAP_SCALE_ID[params.project.heatmapScale ?? 'absolute'] },
      uHeatmapMaxLux: { value: params.project.heatmapMaxLux ?? 350 },
      uHeatmapTargetLux: { value: params.project.heatmapTargetLux ?? 220 },
      uFaceNormalOverlay: { value: params.project.faceNormalOverlay ? 1 : 0 },
      uClipCeilingLid: { value: params.project.venue.ceilingLidHidden !== false ? 1 : 0 },
      uCeilingClipY: { value: Math.min(3.65, (params.project.venue.bounds.max.y ?? 5.5) - 0.6) },
      uVisualMode: { value: VISUAL_MODE_ID[vMode] },
      uViewportBrightness: { value: params.viewportBrightness ?? 1.0 },
      uIsFloor: { value: params.isFloorLayer ? 1.0 : 0.0 },
      uSourceAlbedoColor: { value: sourceCol },
      uHasSourceTex: { value: params.sourceTexture ? 1.0 : 0.0 },
      uSourceTex: { value: params.sourceTexture ?? FALLBACK_WHITE_TEX },
    },
  });
}

export function updateVenueReceiverUniforms(
  mat: THREE.ShaderMaterial,
  packed: PackedProjectorGpuData,
  project: VeldLuxProject,
  groupTextures: ReadonlyArray<THREE.Texture | null | undefined>,
  shadowAtlas?: THREE.Texture | null,
  visualOptions?: {
    visualMode?: ViewportVisualMode;
    viewportBrightness?: number;
    sourceColorHex?: string;
    sourceTexture?: THREE.Texture;
    staticAtlasGrid?: number;
    reflectanceOverride?: number;
    screenGainOverride?: number;
  },
): void {
  const u = mat.uniforms;
  u.uActiveCount.value = packed.activeCount;
  u.uProjTable.value = packed.paramTexture;
  u.uMaskAtlas.value = packed.maskAtlasTexture;
  if (shadowAtlas) {
    u.uShadowAtlas.value = shadowAtlas;
    u.uUseShadows.value = 1.0;
  } else {
    u.uUseShadows.value = 0.0;
  }
  if (u.uStaticAtlasGrid) {
    u.uStaticAtlasGrid.value = visualOptions?.staticAtlasGrid ?? 0;
  }
  for (let i = 0; i < MAX_GPU_TEXTURE_SLOTS; i++) {
    const key = `uGroupTex${i}`;
    if (u[key]) {
      u[key].value = groupTextures[i] ?? FALLBACK_WHITE_TEX;
    }
  }
  const ext = computeAtmosphereExtinction(
    project.fogDensity ?? 0,
    project.atmosphere?.relativeHumidityPct ?? 50,
  );
  u.uClayBrightness.value = project.layoutBrightness;
  u.uReflectance.value = visualOptions?.reflectanceOverride ?? project.venue.reflectance ?? 0.6;
  u.uScreenGain.value = visualOptions?.screenGainOverride ?? project.venue.screenGain ?? 1.0;
  u.uAmbientLux.value = project.ambientLux ?? 0;
  u.uFogBeta.value = ext.extinctionBeta;
  u.uHeatmapMode.value = HEATMAP_MODE_ID[project.heatmapMode ?? 'off'];
  u.uHeatmapScale.value = HEATMAP_SCALE_ID[project.heatmapScale ?? 'absolute'];
  u.uHeatmapMaxLux.value = project.heatmapMaxLux ?? 350;
  u.uHeatmapTargetLux.value = project.heatmapTargetLux ?? 220;
  u.uFaceNormalOverlay.value = project.faceNormalOverlay ? 1 : 0;
  u.uClipCeilingLid.value = project.venue.ceilingLidHidden !== false ? 1 : 0;
  u.uCeilingClipY.value = Math.min(3.65, (project.venue.bounds.max.y ?? 5.5) - 0.6);

  if (visualOptions) {
    if (visualOptions.visualMode && u.uVisualMode) {
      u.uVisualMode.value = VISUAL_MODE_ID[visualOptions.visualMode];
    }
    if (typeof visualOptions.viewportBrightness === 'number' && u.uViewportBrightness) {
      u.uViewportBrightness.value = visualOptions.viewportBrightness;
    }
    if (visualOptions.sourceColorHex && u.uSourceAlbedoColor) {
      (u.uSourceAlbedoColor.value as THREE.Color).set(visualOptions.sourceColorHex);
    }
    if (u.uHasSourceTex && u.uSourceTex) {
      u.uHasSourceTex.value = visualOptions.sourceTexture ? 1.0 : 0.0;
      u.uSourceTex.value = visualOptions.sourceTexture ?? FALLBACK_WHITE_TEX;
    }
  }
}
