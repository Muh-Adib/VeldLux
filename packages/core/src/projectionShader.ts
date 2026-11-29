import * as THREE from 'three';
import { evaluatePolygonMasks, solveInverseHomography } from './blending';
import { computeProjectorMatrices } from './optics';
import type { HeatmapMode, HeatmapScale, VeldLuxProject } from './types';

export const MAX_GPU_PROJECTORS = 64;
export const MAX_GPU_SCREEN_GROUPS = 8;
const TABLE_WIDTH = 12; // 12 RGBA32F texels per projector row
const MASK_ATLAS_GRID = 8; // 8x8 tiles = 64 projectors
const MASK_TILE_PX = 48; // 384x384 RGBA8 mask LUT texture (fast CPU bake, crisp feathered SDF!)

/**
 * Packs up to 64 active ProjectorHeads into a single Float32 DataTexture (`12 x 64`)
 * + a feathered PolygonMask atlas (`384 x 384`) so 60+ projectors evaluate inside
 * ONE GLSL fragment pass on real Venue triangles with ZERO shader recompilation!
 */
export interface PackedProjectorGpuData {
  activeCount: number;
  paramTexture: THREE.DataTexture;
  maskAtlasTexture: THREE.DataTexture;
  shadowMatrices: THREE.Matrix4[];
}

export function packProjectorsForGpu(
  project: VeldLuxProject,
  existing?: PackedProjectorGpuData,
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

  const groupIndexMap = new Map<string, number>();
  project.groups.slice(0, MAX_GPU_SCREEN_GROUPS).forEach((g, idx) => groupIndexMap.set(g.id, idx));
  const groupMap = new Map(project.groups.map((g) => [g.id, g]));
  const anySolo = project.groups.some((g) => g.solo);

  const activeHeads = project.projectors
    .filter((h) => {
      if (!h.power) return false;
      const g = groupMap.get(h.groupId);
      if (g?.muted) return false;
      if (anySolo && !g?.solo) return false;
      return true;
    })
    .slice(0, MAX_GPU_PROJECTORS);

  const shadowMatrices: THREE.Matrix4[] = [];

  for (let i = 0; i < activeHeads.length; i++) {
    const head = activeHeads[i];
    const group = groupMap.get(head.groupId);
    const matrices = computeProjectorMatrices(head, 0.2, 85);
    const invH = solveInverseHomography(head.cornerPin);
    shadowMatrices.push(matrices.viewProjMatrix);

    const rowBase = i * TABLE_WIDTH * 4;
    const vp = matrices.viewProjMatrix.elements; // column-major 16 floats
    // Texels 0..3: columns 0..3 of viewProjMatrix
    for (let k = 0; k < 16; k++) {
      paramData[rowBase + k] = vp[k];
    }

    // Texels 4..6: rows of invHomography (row-major 3x3)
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

    // Texel 8: optical forward axis + mountKind (1 = floor/nadir, 0 = wall)
    const isFloor = head.mountMode === 'nadir' || group?.orientation === 'floor' ? 1.0 : 0.0;
    paramData[rowBase + 32] = matrices.basis.forward.x;
    paramData[rowBase + 33] = matrices.basis.forward.y;
    paramData[rowBase + 34] = matrices.basis.forward.z;
    paramData[rowBase + 35] = isFloor;

    // Texel 9: SharedCanvas UV slice [uMin, uMax, vMin, vMax]
    const sl = head.slice;
    paramData[rowBase + 36] = sl?.uMin ?? 0.0;
    paramData[rowBase + 37] = sl?.uMax ?? 1.0;
    paramData[rowBase + 38] = sl?.vMin ?? 0.0;
    paramData[rowBase + 39] = sl?.vMax ?? 1.0;

    // Texel 10: 4-edge Soft Edge fractions (left, right, bottom, top)
    const blendOn = group?.blendEnabled ?? true;
    paramData[rowBase + 40] = blendOn ? (sl?.edgeBlendLeft ?? 0) : 0;
    paramData[rowBase + 41] = blendOn ? (sl?.edgeBlendRight ?? 0) : 0;
    paramData[rowBase + 42] = blendOn ? (sl?.edgeBlendBottom ?? 0) : 0;
    paramData[rowBase + 43] = blendOn ? (sl?.edgeBlendTop ?? 0) : 0;

    // Texel 11: groupSlot (0..3), curveId (0=linear,1=gamma22,2=s-curve), patternOverlay, resX
    const curve = group?.blendCurve ?? 's-curve';
    const curveId = curve === 'linear' ? 0 : curve === 'gamma22' ? 1 : 2;
    const pat = head.patternOverlay ?? 'none';
    const patId =
      pat === 'border' ? 1 : pat === 'grid' ? 2 : pat === 'checkerboard' ? 3 : pat === 'crosshair' ? 4 : 0;
    paramData[rowBase + 44] = groupIndexMap.get(head.groupId) ?? 0;
    paramData[rowBase + 45] = curveId;
    paramData[rowBase + 46] = patId;
    paramData[rowBase + 47] = head.resX;

    // Bake PolygonMasks into tile `i` of maskAtlasTexture if head has masks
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
  };
}

const VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;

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

vec4 fetchParam(int col, int row) {
  vec2 uv = (vec2(float(col) + 0.5, float(row) + 0.5)) / vec2(12.0, 64.0);
  return texture2D(uProjTable, uv);
}

float evalCurve(float t, float curveId) {
  float x = clamp(t, 0.0, 1.0);
  if (curveId < 0.5) return x;
  if (curveId < 1.5) return pow(x, 1.0 / 2.2);
  return 0.5 - 0.5 * cos(3.14159265 * x);
}

vec3 sampleGroupTexture(int slot, vec2 uv) {
  vec2 cUv = clamp(uv, 0.0, 1.0);
  if (slot == 0) return texture2D(uGroupTex0, cUv).rgb;
  if (slot == 1) return texture2D(uGroupTex1, cUv).rgb;
  if (slot == 2) return texture2D(uGroupTex2, cUv).rgb;
  if (slot == 3) return texture2D(uGroupTex3, cUv).rgb;
  if (slot == 4) return texture2D(uGroupTex4, cUv).rgb;
  if (slot == 5) return texture2D(uGroupTex5, cUv).rgb;
  if (slot == 6) return texture2D(uGroupTex6, cUv).rgb;
  return texture2D(uGroupTex7, cUv).rgb;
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

  vec3 nW = normalize(vWorldNormal);
  // Orient double-sided SketchUp face normal toward camera in view if needed
  if (!gl_FrontFacing) {
    nW = -nW;
  }

  if (uFaceNormalOverlay == 1) {
    gl_FragColor = vec4(nW * 0.5 + 0.5, 1.0);
    return;
  }

  vec3 accumProjRgb = vec3(0.0);
  float totalLux = 0.0;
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

    // Orient double-sided wall normal toward projector ray if thin SketchUp wall
    vec3 surfN = nW;
    float rawDot = dot(surfN, -rVec / rDist);
    // Floor surfaces strictly point up (+Y); wall double-faces orient toward incoming beam
    if (abs(nW.y) < 0.5 && rawDot < 0.0) {
      surfN = -surfN;
      rawDot = -rawDot;
    }
    float cosInc = max(0.0, rawDot);
    if (cosInc <= 0.01) continue;

    // >81 deg Fold Mask: cos(82)=0.1392, cos(80)=0.1736
    float wFold = 1.0;
    if (fwdKind.w > 0.5) {
      wFold = smoothstep(0.1392, 0.1736, surfN.y);
    } else {
      float horizNorm = length(surfN.xz);
      wFold = smoothstep(0.1392, 0.1736, horizNorm);
    }
    if (wFold <= 0.002) continue;

    // Depth Shadow Atlas check (8x8 grid)
    float vis = 1.0;
    if (uUseShadows > 0.5) {
      float tileCol = mod(float(i), 8.0);
      float tileRow = floor(float(i) / 8.0);
      vec2 shadowUv = (vec2(tileCol, tileRow) + clamp(rawUv, 0.004, 0.996)) / 8.0;
      float storedDepth = texture2D(uShadowAtlas, shadowUv).r;
      float fragDepth = 0.5 * (ndc.z + 1.0);
      float bias = max(0.0025, 0.009 * (1.0 - cosInc));
      if (fragDepth - bias > storedDepth) {
        vis = 0.0;
      }
    }
    if (vis <= 0.0) continue;

    // Polygon Mask Atlas lookup (8x8 grid)
    float mCol = mod(float(i), 8.0);
    float mRow = floor(float(i) / 8.0);
    vec2 maskUv = (vec2(mCol, mRow) + clamp(rawUv, 0.01, 0.99)) / 8.0;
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

    float pitch = (1000.0 * rDist) / (tr * max(1.0, meta.w) * max(0.15, cosInc));
    bestMmPerPx = min(bestMmPerPx, pitch);

    // Map local warpedUv into group's panoramic SharedCanvas UV window
    vec2 canvasUv = vec2(
      mix(sliceRect.x, sliceRect.y, warpedUv.x),
      mix(sliceRect.z, sliceRect.w, warpedUv.y)
    );
    vec3 texRgb = sampleGroupTexture(int(meta.x + 0.5), canvasUv);

    // Optional per-projector test pattern overlay (border/grid/checker/crosshair)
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

    // Physical exposure scaling around nominal 220 lx indoor target
    float optGain = clamp((lux / 210.0) * uScreenGain, 0.0, 2.2);
    accumProjRgb += texRgb * weight * mix(0.88, optGain, 0.45);
  }

  // Base architectural clay shading + ambient stray light wash
  float hemi = 0.55 + 0.45 * clamp(nW.y * 0.5 + 0.5, 0.0, 1.0);
  float ambWash = clamp(uAmbientLux / 450.0, 0.0, 0.65);
  vec3 baseLit = uBaseWallColor * (uClayBrightness * hemi + ambWash);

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
      gl_FragColor = vec4(baseLit * 0.55, 1.0);
      return;
    }

    float normVal = clamp(metric / maxRef, 0.0, 1.0);
    if (uHeatmapScale == 2 && uHeatmapMode == 1) {
      // Deviation around target lux: 0.5 = exact target, 0 = -50%, 1 = +50%
      normVal = clamp(0.5 + (totalLux - uHeatmapTargetLux) / max(20.0, uHeatmapTargetLux), 0.0, 1.0);
    }
    vec3 heatRgb = turboColormap(normVal);
    gl_FragColor = vec4(mix(baseLit, heatRgb, 0.86), 1.0);
    return;
  }

  // Tone-mapped physical composite (ambient light washes out darks realistically!)
  vec3 combined = baseLit + accumProjRgb * (1.0 - ambWash * 0.45);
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

/**
 * Creates the multi-projector GPU Projective Receiver ShaderMaterial for Venue receiver meshes.
 */
export function createVenueReceiverMaterial(params: {
  packed: PackedProjectorGpuData;
  groupTextures: THREE.Texture[];
  shadowAtlas?: THREE.Texture | null;
  project: VeldLuxProject;
  isFloorLayer?: boolean;
}): THREE.ShaderMaterial {
  const whiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  whiteTex.needsUpdate = true;

  const gTex = [0, 1, 2, 3, 4, 5, 6, 7].map((idx) => params.groupTextures[idx] ?? whiteTex);
  const baseCol = params.isFloorLayer ? new THREE.Color('#141c27') : new THREE.Color('#1f2937');

  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    uniforms: {
      uActiveCount: { value: params.packed.activeCount },
      uProjTable: { value: params.packed.paramTexture },
      uMaskAtlas: { value: params.packed.maskAtlasTexture },
      uShadowAtlas: { value: params.shadowAtlas ?? whiteTex },
      uUseShadows: { value: params.shadowAtlas ? 1.0 : 0.0 },
      uGroupTex0: { value: gTex[0] },
      uGroupTex1: { value: gTex[1] },
      uGroupTex2: { value: gTex[2] },
      uGroupTex3: { value: gTex[3] },
      uGroupTex4: { value: gTex[4] },
      uGroupTex5: { value: gTex[5] },
      uGroupTex6: { value: gTex[6] },
      uGroupTex7: { value: gTex[7] },
      uBaseWallColor: { value: baseCol },
      uClayBrightness: { value: params.project.layoutBrightness },
      uReflectance: { value: params.project.venue.reflectance ?? 0.6 },
      uScreenGain: { value: params.project.venue.screenGain ?? 1.0 },
      uAmbientLux: { value: params.project.ambientLux ?? 0 },
      uFogBeta: { value: (params.project.fogDensity ?? 0) * 0.045 },
      uHeatmapMode: { value: HEATMAP_MODE_ID[params.project.heatmapMode ?? 'off'] },
      uHeatmapScale: { value: HEATMAP_SCALE_ID[params.project.heatmapScale ?? 'absolute'] },
      uHeatmapMaxLux: { value: params.project.heatmapMaxLux ?? 350 },
      uHeatmapTargetLux: { value: params.project.heatmapTargetLux ?? 220 },
      uFaceNormalOverlay: { value: params.project.faceNormalOverlay ? 1 : 0 },
      uClipCeilingLid: { value: params.project.venue.ceilingLidHidden !== false ? 1 : 0 },
      uCeilingClipY: { value: Math.min(3.65, (params.project.venue.bounds.max.y ?? 5.5) - 0.6) },
    },
  });
}

export function updateVenueReceiverUniforms(
  mat: THREE.ShaderMaterial,
  packed: PackedProjectorGpuData,
  project: VeldLuxProject,
  groupTextures: THREE.Texture[],
  shadowAtlas?: THREE.Texture | null,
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
  if (groupTextures[0]) u.uGroupTex0.value = groupTextures[0];
  if (groupTextures[1]) u.uGroupTex1.value = groupTextures[1];
  if (groupTextures[2]) u.uGroupTex2.value = groupTextures[2];
  if (groupTextures[3]) u.uGroupTex3.value = groupTextures[3];
  if (groupTextures[4]) u.uGroupTex4.value = groupTextures[4];
  if (groupTextures[5]) u.uGroupTex5.value = groupTextures[5];
  if (groupTextures[6]) u.uGroupTex6.value = groupTextures[6];
  if (groupTextures[7]) u.uGroupTex7.value = groupTextures[7];
  u.uClayBrightness.value = project.layoutBrightness;
  u.uReflectance.value = project.venue.reflectance ?? 0.6;
  u.uScreenGain.value = project.venue.screenGain ?? 1.0;
  u.uAmbientLux.value = project.ambientLux ?? 0;
  u.uFogBeta.value = (project.fogDensity ?? 0) * 0.045;
  u.uHeatmapMode.value = HEATMAP_MODE_ID[project.heatmapMode ?? 'off'];
  u.uHeatmapScale.value = HEATMAP_SCALE_ID[project.heatmapScale ?? 'absolute'];
  u.uHeatmapMaxLux.value = project.heatmapMaxLux ?? 350;
  u.uHeatmapTargetLux.value = project.heatmapTargetLux ?? 220;
  u.uFaceNormalOverlay.value = project.faceNormalOverlay ? 1 : 0;
  u.uClipCeilingLid.value = project.venue.ceilingLidHidden !== false ? 1 : 0;
  u.uCeilingClipY.value = Math.min(3.65, (project.venue.bounds.max.y ?? 5.5) - 0.6);
}
