import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Grid, Line, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import {
  buildCalibrationSpec,
  buildHeadCalibrationSpec,
  createVenueReceiverMaterial,
  ensureDefaultMagicSplashMesh,
  evaluateSurfacePhotometrics,
  extractPartitionSurfaceTriangles,
  getVenueMeshBuffers,
  headForwardVector,
  MAX_GPU_TEXTURE_SLOTS,
  MAX_SHADOW_DIST_M,
  measureHead,
  packProjectorsForGpu,
  PROJECTOR_CATALOG,
  resolveProjectorMediaSlots,
  resolveStageDatum,
  updateVenueReceiverUniforms,
  type CameraMode,
  type LayerMeshBuffer,
  type LayerRole,
  type PackedProjectorGpuData,
  type ProjectionTargetPartition,
  type ProjectorHead,
  type ScreenGroup,
  type StageFixture,
  type Vec3,
  type VeldLuxProject,
  type ViewportVisualMode,
} from '@veldlux/core';
import {
  createCalibrationTexture,
  createTechnicalPatternTexture,
} from '../lib/calibrationCanvas';
import ProjectionGizmo from './ProjectionGizmo';
import {
  getMediaNaturalAspect,
  getOrLoadMediaTexture,
  releaseUnusedMediaTextures,
  subscribeMediaTextureChanges,
} from '../lib/videoTexture';

export interface MeasurePoints {
  p1: Vec3 | null;
  p2: Vec3 | null;
}

export type ViewportInteractionTool =
  | 'select'
  | 'pick-target'
  | 'place-1click'
  | 'place-2click'
  | 'measure';

export interface SurfacePickEvent {
  point: Vec3;
  normal: Vec3;
  layerId: string;
  cameraPos: Vec3;
}

export interface Import3DBannerState {
  status: 'loading' | 'success' | 'warning' | 'error';
  message: string;
  fileName?: string;
  scaleFactor?: number;
  sourceUnit?: string;
  onAdjustScale?: (scaleFactor: number, sourceUnit: 'm' | 'cm' | 'mm') => void;
  onDismiss: () => void;
}

interface Viewport3DProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  showBeams: boolean;
  showTrusses: boolean;
  showSoffits: boolean;
  measureMode: boolean;
  measurePts: MeasurePoints;
  onUpdateProjector: (head: Partial<ProjectorHead> & { id: string }) => void;
  onUpdateFixture: (fixture: Partial<StageFixture> & { id: string }) => void;
  onMeasurePoint: (pt: Vec3) => void;
  walkthroughProgress: number;
  renderQuality?: 'standard' | 'high';
  visualMode?: ViewportVisualMode;
  viewportBrightness?: number;
  onVisualModeChange?: (mode: ViewportVisualMode) => void;
  onViewportBrightnessChange?: (brightness: number) => void;
  fitCameraTick?: number;
  onFitCamera?: () => void;
  gridSnapM?: number;
  onDrop3DFile?: (file: File) => void;
  importBanner?: Import3DBannerState | null;
  viewportTool?: ViewportInteractionTool;
  onViewportToolChange?: (tool: ViewportInteractionTool) => void;
  selectedLayerId?: string | null;
  onSelectLayer?: (layerId: string | null) => void;
  onDeleteLayer?: (layerId: string) => void;
  onSetLayerRole?: (layerId: string, role: LayerRole) => void;
  onToggleLayerVisibility?: (layerId: string, visible: boolean) => void;
  onToggleLayerTarget?: (layerId: string) => void;
  onPickSurfaceAction?: (pick: SurfacePickEvent) => void;
  pendingMountPoint?: Vec3 | null;
  placeSpecId?: string;
  onPlaceSpecIdChange?: (specId: string) => void;
  previewHeads?: ProjectorHead[];
  previewPartitions?: ProjectionTargetPartition[];
  hoveredPartitionId?: string | null;
  onSimulateSelectedLayer?: (layerId: string) => void;
}

const SHADOW_ATLAS_FALLBACK = 2048;
const EMPTY_LAYER_BUFFERS: LayerMeshBuffer[] = [];

const DEPTH_PACK_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DEPTH_PACK_FRAG = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
uniform int uClipCeilingLid;
uniform float uCeilingClipY;
uniform vec3 uProjPos;
uniform float uMaxShadowDist;

vec3 packDepth24(float v) {
  float x = clamp(v, 0.0, 1.0 - 1.0 / 16777216.0);
  float s = x * 256.0;
  float r = floor(s);
  s = fract(s) * 256.0;
  float g = floor(s);
  float b = floor(fract(s) * 256.0);
  return vec3(r, g, b) / 255.0;
}

void main() {
  if (uClipCeilingLid == 1 && vWorldPos.y > uCeilingClipY && abs(vWorldNorm.y) > 0.75) {
    discard;
  }
  float normDist = clamp(length(vWorldPos - uProjPos) / max(1.0, uMaxShadowDist), 0.0, 1.0);
  gl_FragColor = vec4(packDepth24(normDist), 1.0);
}
`;

/**
 * Renders every visible layer of `Venue` directly from its triangle buffers:
 * - `receiver` layers use the 64-projector GPU Projective Receiver ShaderMaterial
 *   with an 8x8 Depth Shadow Atlas so columns & soffits cast real optical shadows
 *   and zero light ever spills outside walls!
 * - `truss` and `occluder` layers render structural steel & concrete pillars.
 */
function VenueMeshRenderer({
  project,
  showTrusses,
  showSoffits,
  viewportTool,
  selectedLayerId,
  previewPartitions,
  hoveredPartitionId,
  onSelectLayer,
  onPickSurfacePoint,
  onPickSurfaceAction,
  contextEpoch,
  visualMode,
  viewportBrightness,
}: {
  project: VeldLuxProject;
  showTrusses: boolean;
  showSoffits: boolean;
  viewportTool: ViewportInteractionTool;
  selectedLayerId: string | null;
  previewPartitions?: ProjectionTargetPartition[];
  hoveredPartitionId?: string | null;
  onSelectLayer?: (layerId: string | null) => void;
  onPickSurfacePoint: (pt: Vec3) => void;
  onPickSurfaceAction?: (pick: SurfacePickEvent) => void;
  contextEpoch: number;
  visualMode: ViewportVisualMode;
  viewportBrightness: number;
}) {
  const { gl, camera } = useThree();
  const [texTick, setTexTick] = useState(0);
  const [strictRev, setStrictRev] = useState(0);
  const strictDisposedRef = useRef(false);

  // React StrictMode unmounts/remounts once in dev while keeping useMemo values unless deps change;
  // bumping strictRev after cleanup ensures GPU geometries, textures, FBOs, and materials are never used after dispose().
  useEffect(() => {
    if (strictDisposedRef.current) {
      strictDisposedRef.current = false;
      setStrictRev((r) => r + 1);
    }
    return () => {
      strictDisposedRef.current = true;
    };
  }, []);

  const gpuEpoch = contextEpoch * 1024 + strictRev;

  useEffect(() => {
    return subscribeMediaTextureChanges(() => {
      setTexTick((t) => t + 1);
    });
  }, []);

  ensureDefaultMagicSplashMesh(project.venue);
  const rawBuffers = getVenueMeshBuffers(project.venue.id) ?? EMPTY_LAYER_BUFFERS;

  // Build BufferGeometries for all registered Venue layers (preserving UVs for Original Material mode)
  const layerGeometries = useMemo(() => {
    const map = new Map<string, THREE.BufferGeometry>();
    for (const buf of rawBuffers) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
      const vertCount = Math.floor(buf.positions.length / 3);
      const uvs =
        buf.uvs && buf.uvs.length >= vertCount * 2
          ? buf.uvs
          : new Float32Array(vertCount * 2);
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      if (buf.indices) {
        geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
      }
      geo.computeBoundingSphere();
      map.set(buf.layerId, geo);
    }
    return map;
  }, [rawBuffers, project.venue.id, gpuEpoch]);

  useEffect(() => {
    return () => {
      for (const g of layerGeometries.values()) g.dispose();
    };
  }, [layerGeometries]);

  const { slots, atlasSlots, staticAtlasGrid, headSlotMap } = useMemo(
    () => resolveProjectorMediaSlots(project),
    [project],
  );
  const headMap = useMemo(
    () => new Map(project.projectors.map((p) => [p.id, p])),
    [project.projectors],
  );
  const groupLookup = useMemo(
    () => new Map(project.groups.map((g) => [g.id, g])),
    [project.groups],
  );

  const boundedSlots = useMemo(() => slots.slice(0, MAX_GPU_TEXTURE_SLOTS), [slots]);

  const buildSlotTexture = (
    slot: (typeof slots)[number],
    idx: number,
  ): THREE.CanvasTexture | null => {
    if (slot.mediaMode === 'custom-media' && slot.mediaUrl) {
      return null;
    }
    if (slot.mediaMode === 'test-pattern') {
      return createTechnicalPatternTexture(slot.label, slot.color);
    }
    if (slot.kind === 'group') {
      const g = groupLookup.get(slot.ownerId);
      if (g) return createCalibrationTexture(buildCalibrationSpec(g));
    }
    const head = headMap.get(slot.ownerId);
    if (head) {
      return createCalibrationTexture(buildHeadCalibrationSpec(head, idx));
    }
    return createTechnicalPatternTexture(slot.label, slot.color);
  };

  // Serialize procedural slot descriptors so gizmo drags / slider tweaks NEVER regenerate or leak CanvasTextures
  const serializeSlots = (list: typeof slots) =>
    list
      .map((slot, idx) => {
        if (slot.mediaMode === 'custom-media' && slot.mediaUrl) {
          return `custom:${slot.slot}:${slot.mediaUrl}`;
        }
        if (slot.mediaMode === 'test-pattern') {
          return `tp:${slot.slot}:${slot.label}:${slot.color}`;
        }
        if (slot.kind === 'group') {
          const g = groupLookup.get(slot.ownerId);
          if (g) return `cal-grp:${slot.slot}:${JSON.stringify(buildCalibrationSpec(g))}`;
        }
        const head = headMap.get(slot.ownerId);
        if (head) {
          return `cal-head:${slot.slot}:${idx}:${head.id}:${head.name}:${head.resX}x${head.resY}`;
        }
        return `tp:${slot.slot}:${slot.label}:${slot.color}`;
      })
      .join('\n');

  const proceduralSlotSignature = useMemo(() => serializeSlots(boundedSlots), [boundedSlots, groupLookup, headMap]);
  const atlasSlotSignature = useMemo(() => serializeSlots(atlasSlots), [atlasSlots, groupLookup, headMap]);

  const slotTexInputsRef = useRef({ boundedSlots, atlasSlots, staticAtlasGrid, groupLookup, headMap, buildSlotTexture });
  slotTexInputsRef.current = { boundedSlots, atlasSlots, staticAtlasGrid, groupLookup, headMap, buildSlotTexture };

  const proceduralTextures = useMemo(() => {
    void proceduralSlotSignature;
    void gpuEpoch;
    const {
      boundedSlots: curSlots,
      buildSlotTexture: makeTex,
    } = slotTexInputsRef.current;

    return curSlots.map((slot, idx): THREE.CanvasTexture | null => makeTex(slot, idx));
  }, [proceduralSlotSignature, gpuEpoch]);

  useEffect(() => {
    return () => {
      for (const tex of proceduralTextures) {
        tex?.dispose();
      }
    };
  }, [proceduralTextures]);

  // 6x6 Static Artwork/Calibration Atlas packed into slot 11 (uGroupTex11) when >12 unique sources are active
  const staticAtlasObj = useMemo(() => {
    if (staticAtlasGrid <= 0 || typeof document === 'undefined') return null;
    const tilePx = 128;
    const sizePx = staticAtlasGrid * tilePx;
    const canvas = document.createElement('canvas');
    canvas.width = sizePx;
    canvas.height = sizePx;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return { canvas, tex, tilePx, sizePx };
  }, [staticAtlasGrid, gpuEpoch]);

  useEffect(() => {
    return () => {
      staticAtlasObj?.tex.dispose();
    };
  }, [staticAtlasObj]);

  // Unified 12-slot texture table preserving exact slot index positions across custom media & procedural textures
  const directGroupTextures = useMemo(() => {
    void texTick;
    return boundedSlots.map((slot, idx): THREE.Texture | undefined => {
      if (slot.mediaMode === 'custom-media' && slot.mediaUrl) {
        return getOrLoadMediaTexture(
          slot.mediaUrl,
          () => setTexTick((t) => t + 1),
          undefined,
          slot.mediaKind,
        );
      }
      return proceduralTextures[idx] ?? undefined;
    });
  }, [boundedSlots, proceduralTextures, texTick]);

  // Paint static atlas tiles inside useEffect (after commit, attaching load fallback if an image is still decoding)
  useEffect(() => {
    if (!staticAtlasObj || staticAtlasGrid <= 0) return;
    const ctx = staticAtlasObj.canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, staticAtlasObj.sizePx, staticAtlasObj.sizePx);

    const { atlasSlots: curAtlas, buildSlotTexture: makeTex } = slotTexInputsRef.current;
    const cleanups: Array<() => void> = [];

    curAtlas.forEach((slot, idx) => {
      const aIdx = slot.slot - MAX_GPU_TEXTURE_SLOTS;
      if (aIdx < 0 || aIdx >= staticAtlasGrid * staticAtlasGrid) return;
      const col = aIdx % staticAtlasGrid;
      const row = Math.floor(aIdx / staticAtlasGrid);
      const dx = col * staticAtlasObj.tilePx;
      const dy = row * staticAtlasObj.tilePx;

      if (slot.mediaMode === 'custom-media' && slot.mediaUrl) {
        const loaded = getOrLoadMediaTexture(
          slot.mediaUrl,
          () => setTexTick((t) => t + 1),
          undefined,
          slot.mediaKind,
        );
        const img = loaded?.image as
          | (HTMLImageElement & { videoWidth?: number })
          | undefined;
        const readyW = img?.naturalWidth ?? img?.videoWidth ?? img?.width ?? 0;
        if (loaded?.image && img?.complete !== false && readyW > 0) {
          ctx.drawImage(
            loaded.image as CanvasImageSource,
            dx,
            dy,
            staticAtlasObj.tilePx,
            staticAtlasObj.tilePx,
          );
        } else if (img && typeof img.addEventListener === 'function') {
          const onReady = () => setTexTick((t) => t + 1);
          img.addEventListener('load', onReady, { once: true });
          cleanups.push(() => img.removeEventListener('load', onReady));
        }
        return;
      }

      const tempTex = makeTex(slot, MAX_GPU_TEXTURE_SLOTS + idx);
      if (tempTex?.image) {
        ctx.drawImage(
          tempTex.image as CanvasImageSource,
          dx,
          dy,
          staticAtlasObj.tilePx,
          staticAtlasObj.tilePx,
        );
        tempTex.dispose();
      }
    });
    staticAtlasObj.tex.needsUpdate = true;

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [staticAtlasObj, staticAtlasGrid, atlasSlotSignature, texTick]);

  const groupTextures = useMemo(() => {
    if (!staticAtlasObj || staticAtlasGrid <= 0) return directGroupTextures;
    const out: Array<THREE.Texture | undefined> = Array.from(
      { length: MAX_GPU_TEXTURE_SLOTS },
      (_, i) => (i < MAX_GPU_TEXTURE_SLOTS - 1 ? directGroupTextures[i] : staticAtlasObj.tex),
    );
    return out;
  }, [directGroupTextures, staticAtlasObj, staticAtlasGrid]);

  // Release cached media textures & object URLs when neither groups, projectors, sequences, nor cues reference them
  useEffect(() => {
    const activeUrls = new Set<string>();
    for (const g of project.groups) {
      if (g.mediaMode === 'custom-media' && g.mediaUrl) {
        activeUrls.add(g.mediaUrl);
      }
      if (Array.isArray(g.mediaSequence?.items)) {
        for (const item of g.mediaSequence.items) {
          if (item.mediaMode === 'custom-media' && item.mediaUrl) {
            activeUrls.add(item.mediaUrl);
          }
        }
      }
    }
    for (const p of project.projectors) {
      if (p.mediaMode === 'custom-media' && p.customMediaUrl) {
        activeUrls.add(p.customMediaUrl);
      }
      if (Array.isArray(p.mediaSequence?.items)) {
        for (const item of p.mediaSequence.items) {
          if (item.mediaMode === 'custom-media' && item.mediaUrl) {
            activeUrls.add(item.mediaUrl);
          }
        }
      }
    }
    if (Array.isArray(project.cues)) {
      for (const cue of project.cues) {
        if (cue.groupMediaStates) {
          for (const ms of Object.values(cue.groupMediaStates)) {
            if (ms?.mediaMode === 'custom-media' && ms.mediaUrl) activeUrls.add(ms.mediaUrl);
          }
        }
        if (cue.projectorMediaStates) {
          for (const pms of Object.values(cue.projectorMediaStates)) {
            if (pms?.mediaMode === 'custom-media' && pms.customMediaUrl) {
              activeUrls.add(pms.customMediaUrl);
            }
          }
        }
      }
    }
    releaseUnusedMediaTextures(activeUrls);
  }, [project.groups, project.projectors, project.cues, project.id]);

  useEffect(() => {
    return () => {
      releaseUnusedMediaTextures(new Set());
    };
  }, []);

  const mediaAspects = useMemo(() => {
    void texTick;
    const map = new Map<string, number>();
    for (const g of project.groups) {
      if (g.mediaMode === 'custom-media' && g.mediaUrl) {
        const a = getMediaNaturalAspect(g.mediaUrl);
        if (a) map.set(g.mediaUrl, a);
      }
    }
    for (const p of project.projectors) {
      if (p.mediaMode === 'custom-media' && p.customMediaUrl) {
        const a = getMediaNaturalAspect(p.customMediaUrl);
        if (a) map.set(p.customMediaUrl, a);
      }
    }
    return map;
  }, [project.groups, project.projectors, texTick]);

  // Pack active projectors into GPU DataTextures (reallocate cleanly on WebGL context restore & dispose on unmount)
  const packedRef = useRef<PackedProjectorGpuData | undefined>(undefined);
  const packedEpochRef = useRef<number>(gpuEpoch);
  const packed = useMemo(() => {
    void headSlotMap;
    if (packedEpochRef.current !== gpuEpoch && packedRef.current) {
      packedRef.current.paramTexture.dispose();
      packedRef.current.maskAtlasTexture.dispose();
      packedRef.current = undefined;
    }
    packedEpochRef.current = gpuEpoch;
    const next = packProjectorsForGpu(project, packedRef.current, mediaAspects);
    packedRef.current = next;
    return next;
  }, [project, headSlotMap, mediaAspects, gpuEpoch]);

  useEffect(() => {
    return () => {
      packedRef.current?.paramTexture.dispose();
      packedRef.current?.maskAtlasTexture.dispose();
      packedRef.current = undefined;
    };
  }, []);

  // 8x8 24-bit Linear Depth Shadow Atlas (4096 -> 512px/tile on desktop GPU, 2048 -> 256px/tile on SwiftShader)
  const shadowAtlasSize = useMemo(() => {
    try {
      const ctx = gl.getContext();
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : '';
      if (/swiftshader/i.test(rendererStr)) return SHADOW_ATLAS_FALLBACK;
      return gl.capabilities.maxTextureSize >= 4096 ? 4096 : SHADOW_ATLAS_FALLBACK;
    } catch {
      return SHADOW_ATLAS_FALLBACK;
    }
  }, [gl]);

  const shadowAtlasRT = useMemo(() => {
    return new THREE.WebGLRenderTarget(shadowAtlasSize, shadowAtlasSize, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
    });
  }, [shadowAtlasSize, gpuEpoch]);

  useEffect(() => {
    return () => shadowAtlasRT.dispose();
  }, [shadowAtlasRT]);

  useEffect(() => {
    if (packed.activeCount === 0) return;

    const shadowScene = new THREE.Scene();
    const depthMat = new THREE.ShaderMaterial({
      vertexShader: DEPTH_PACK_VERT,
      fragmentShader: DEPTH_PACK_FRAG,
      side: THREE.DoubleSide,
      uniforms: {
        uClipCeilingLid: { value: project.venue.ceilingLidHidden === false ? 0 : 1 },
        uCeilingClipY: { value: Math.min(3.65, project.venue.bounds.max.y - 0.6) },
        uProjPos: { value: new THREE.Vector3() },
        uMaxShadowDist: { value: MAX_SHADOW_DIST_M },
      },
    });

    const hasIsolated = project.venue.layers.some((l) => l.isolated);
    for (const layer of project.venue.layers) {
      // Overhead steel trusses are rigging mounts; ALL visible receiver & occluder
      // geometry (walls, floors, columns, props, partitions) cast real first-hit shadows!
      if (layer.deleted || layer.role === 'excluded' || layer.role === 'truss' || !layer.visible) continue;
      if (hasIsolated && !layer.isolated) continue;
      const geo = layerGeometries.get(layer.id);
      if (geo) {
        const caster = new THREE.Mesh(geo, depthMat);
        caster.frustumCulled = false;
        shadowScene.add(caster);
      }
    }
    // Also add explicit soffit boxes into shadow caster scene
    const extraGeos: THREE.BufferGeometry[] = [];
    for (const s of project.venue.soffits) {
      const b = s.bounds;
      const bg = new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
      bg.translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      extraGeos.push(bg);
      const soffitMesh = new THREE.Mesh(bg, depthMat);
      soffitMesh.frustumCulled = false;
      shadowScene.add(soffitMesh);
    }

    const cam = new THREE.Camera();
    cam.matrixAutoUpdate = false;

    const prevTarget = gl.getRenderTarget();
    const prevScissorTest = gl.getScissorTest();
    const prevViewport = gl.getViewport(new THREE.Vector4());
    const prevScissor = gl.getScissor(new THREE.Vector4());
    const prevClearColor = gl.getClearColor(new THREE.Color());
    const prevClearAlpha = gl.getClearAlpha();

    // Drive tile viewport & scissor strictly through shadowAtlasRT (bypasses _pixelRatio scaling on Retina/HiDPI)
    const tileSize = Math.floor(shadowAtlasSize / 8);
    shadowAtlasRT.viewport.set(0, 0, shadowAtlasSize, shadowAtlasSize);
    shadowAtlasRT.scissorTest = false;
    gl.setRenderTarget(shadowAtlasRT);
    gl.setClearColor(new THREE.Color(1, 1, 1), 1);
    gl.clear(true, true, false);
    shadowAtlasRT.scissorTest = true;

    for (let i = 0; i < packed.shadowMatrices.length; i++) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      const vx = col * tileSize;
      const vy = row * tileSize;
      shadowAtlasRT.viewport.set(vx, vy, tileSize, tileSize);
      shadowAtlasRT.scissor.set(vx, vy, tileSize, tileSize);
      gl.setRenderTarget(shadowAtlasRT);
      gl.clear(true, true, false);

      const pos = packed.shadowPositions[i];
      if (pos) depthMat.uniforms.uProjPos.value.set(pos.x, pos.y, pos.z);
      cam.projectionMatrix.copy(packed.shadowMatrices[i]);
      cam.projectionMatrixInverse.copy(packed.shadowMatrices[i]).invert();
      gl.render(shadowScene, cam);
    }

    shadowAtlasRT.viewport.set(0, 0, shadowAtlasSize, shadowAtlasSize);
    shadowAtlasRT.scissorTest = false;
    gl.setRenderTarget(prevTarget);
    gl.setScissorTest(prevScissorTest);
    gl.setViewport(prevViewport);
    gl.setScissor(prevScissor);
    gl.setClearColor(prevClearColor, prevClearAlpha);

    depthMat.dispose();
    for (const eg of extraGeos) eg.dispose();
  }, [
    gl,
    shadowAtlasRT,
    shadowAtlasSize,
    packed,
    layerGeometries,
    project.venue.layers,
    project.venue.soffits,
    project.venue.ceilingLidHidden,
    project.venue.bounds.max.y,
    showTrusses,
  ]);

  const rawBufferMap = useMemo(
    () => new Map(rawBuffers.map((b) => [b.layerId, b])),
    [rawBuffers],
  );

  const layerMatKey = useMemo(
    () =>
      project.venue.layers
        .map((l) => `${l.id}:${l.role}:${l.bounds.max.y - l.bounds.min.y < 0.25 ? 1 : 0}`)
        .join('|'),
    [project.venue.layers],
  );

  // Per-layer ShaderMaterials so each imported mesh preserves its own source albedo + texture
  // Built cleanly per-venue / layer-role change and disposed when replaced/unmounted (zero shader churn on slider drags!)
  const layerMaterials = useMemo(() => {
    const map = new Map<string, THREE.ShaderMaterial>();
    for (const layer of project.venue.layers) {
      if (layer.role === 'truss' || layer.role === 'excluded') continue;
      const isFloor =
        layer.id.includes('floor') ||
        layer.bounds.max.y - layer.bounds.min.y < 0.25;
      const buf = rawBufferMap.get(layer.id);
      map.set(
        layer.id,
        createVenueReceiverMaterial({
          packed,
          groupTextures,
          shadowAtlas: shadowAtlasRT.texture,
          project,
          isFloorLayer: isFloor,
          visualMode,
          viewportBrightness,
          sourceColorHex: buf?.sourceMaterial?.baseColorHex,
          sourceTexture: buf?.sourceTexture,
          staticAtlasGrid,
          reflectanceOverride: layer.materialOverride?.reflectance,
          screenGainOverride: layer.materialOverride?.screenGain,
        }),
      );
    }
    for (const buf of rawBuffers) {
      if (buf.layerId === 'layer-interior-floor' && !map.has(buf.layerId)) {
        map.set(
          buf.layerId,
          createVenueReceiverMaterial({
            packed,
            groupTextures,
            shadowAtlas: shadowAtlasRT.texture,
            project,
            isFloorLayer: true,
            visualMode,
            viewportBrightness,
            sourceColorHex: buf.sourceMaterial?.baseColorHex,
            sourceTexture: buf.sourceTexture,
            staticAtlasGrid,
          }),
        );
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawBuffers, project.venue.id, layerMatKey, gpuEpoch]);

  useEffect(() => {
    return () => {
      for (const mat of layerMaterials.values()) mat.dispose();
    };
  }, [layerMaterials]);

  useEffect(() => {
    const layerById = new Map(project.venue.layers.map((l) => [l.id, l]));
    for (const [layerId, mat] of layerMaterials.entries()) {
      const buf = rawBufferMap.get(layerId);
      const layer = layerById.get(layerId);
      updateVenueReceiverUniforms(mat, packed, project, groupTextures, shadowAtlasRT.texture, {
        visualMode,
        viewportBrightness,
        sourceColorHex: buf?.sourceMaterial?.baseColorHex,
        sourceTexture: buf?.sourceTexture,
        staticAtlasGrid,
        reflectanceOverride: layer?.materialOverride?.reflectance,
        screenGainOverride: layer?.materialOverride?.screenGain,
      });
      mat.wireframe = Boolean(project.wireframeOverlay);
    }
  }, [
    layerMaterials,
    packed,
    project,
    groupTextures,
    staticAtlasGrid,
    shadowAtlasRT,
    rawBufferMap,
    visualMode,
    viewportBrightness,
    texTick,
  ]);

  const handleLayerMeshClick = (layerId: string, e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const worldNormal = new THREE.Vector3(0, 1, 0);
    if (e.face?.normal) {
      const normalMat = new THREE.Matrix3().getNormalMatrix(e.object.matrixWorld);
      worldNormal.copy(e.face.normal).applyMatrix3(normalMat).normalize();
    }
    const pick: SurfacePickEvent = {
      point: { x: e.point.x, y: e.point.y, z: e.point.z },
      normal: { x: worldNormal.x, y: worldNormal.y, z: worldNormal.z },
      layerId,
      cameraPos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    };

    if (viewportTool === 'measure') {
      onPickSurfacePoint(pick.point);
      return;
    }
    if (
      viewportTool === 'pick-target' ||
      viewportTool === 'place-1click' ||
      viewportTool === 'place-2click'
    ) {
      onPickSurfaceAction?.(pick);
      return;
    }
    onSelectLayer?.(layerId);
  };

  const hasIsolated = project.venue.layers.some((l) => l.isolated);
  const activeLayerIds = new Set(
    project.venue.layers.filter((l) => !l.deleted).map((l) => l.id),
  );
  const renderedLayerIds = new Set<string>();
  const selectedGeo =
    selectedLayerId && activeLayerIds.has(selectedLayerId)
      ? layerGeometries.get(selectedLayerId)
      : undefined;

  const visibleTargetPartitions = useMemo(() => {
    const sourcePartitions =
      previewPartitions && previewPartitions.length > 0
        ? previewPartitions
        : (project.targetPartitions ?? []);
    return sourcePartitions.filter((part) => {
      if (!activeLayerIds.has(part.layerId)) return false;
      return part.enabled || viewportTool === 'pick-target' || hoveredPartitionId === part.id;
    });
  }, [previewPartitions, project.targetPartitions, project.venue.layers, viewportTool, hoveredPartitionId]);

  const partitionHighlightGeos = useMemo(() => {
    const map = new Map<string, THREE.BufferGeometry>();
    for (const part of visibleTargetPartitions) {
      const verts = extractPartitionSurfaceTriangles(project.venue, part);
      if (verts && verts.length >= 9) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
        g.computeVertexNormals();
        map.set(part.id, g);
      }
    }
    return map;
  }, [visibleTargetPartitions, project.venue, gpuEpoch]);

  useEffect(() => {
    return () => {
      for (const g of partitionHighlightGeos.values()) g.dispose();
    };
  }, [partitionHighlightGeos]);

  return (
    <group name="venue-real-meshes">
      {project.venue.layers.map((layer) => {
        if (layer.deleted || layer.role === 'excluded' || !layer.visible) return null;
        if (layer.role === 'truss' && !showTrusses) return null;
        if (hasIsolated && !layer.isolated && layer.id !== 'layer-interior-floor') return null;

        const geo = layerGeometries.get(layer.id);
        if (!geo) return null;
        renderedLayerIds.add(layer.id);

        if (layer.role === 'receiver') {
          const mat = layerMaterials.get(layer.id);
          if (!mat) return null;
          return (
            <mesh
              key={layer.id}
              geometry={geo}
              material={mat}
              onClick={(e) => handleLayerMeshClick(layer.id, e)}
            />
          );
        }

        if (layer.role === 'truss') {
          return (
            <mesh
              key={layer.id}
              geometry={geo}
              onClick={(e) => handleLayerMeshClick(layer.id, e)}
            >
              <meshStandardMaterial
                color={visualMode === 'simulation' ? '#334155' : '#64748b'}
                metalness={0.55}
                roughness={0.35}
                wireframe={Boolean(project.wireframeOverlay)}
              />
            </mesh>
          );
        }

        // Occluder columns (KOL1..KOL5 / Extruded Pillars) also receive projective shader!
        const occMat = layerMaterials.get(layer.id);
        if (!occMat) return null;
        return (
          <mesh
            key={layer.id}
            geometry={geo}
            material={occMat}
            onClick={(e) => handleLayerMeshClick(layer.id, e)}
          />
        );
      })}

      {/* Cyan selection wireframe overlay for clicked 3D Venue object */}
      {selectedGeo && (
        <mesh geometry={selectedGeo} raycast={() => null}>
          <meshBasicMaterial
            color="#22d3ee"
            wireframe
            transparent
            opacity={0.45}
            depthTest={false}
          />
        </mesh>
      )}

      {/* Glowing 3D mesh-hugging target overlays for active/hovered wall & floor partitions */}
      {visibleTargetPartitions.map((part) => {
        const realGeo = partitionHighlightGeos.get(part.id);
        const isHovered = hoveredPartitionId === part.id;
        const color = isHovered ? '#f59e0b' : part.enabled ? '#10b981' : '#64748b';
        const opacity = isHovered
          ? 0.36
          : part.enabled
            ? viewportTool === 'pick-target'
              ? 0.24
              : 0.14
            : 0.09;

        if (realGeo) {
          return (
            <mesh key={part.id} geometry={realGeo} raycast={() => null} renderOrder={2}>
              <meshBasicMaterial
                color={color}
                transparent
                opacity={opacity}
                side={THREE.DoubleSide}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
                polygonOffsetUnits={-2}
              />
            </mesh>
          );
        }

        // Fallback tight oriented plane only when no BufferGeometry is registered
        const nVec = new THREE.Vector3(part.normal.x, part.normal.y, part.normal.z).normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), nVec);
        const cxPart = (part.bounds.min.x + part.bounds.max.x) / 2;
        const cyPart = (part.bounds.min.y + part.bounds.max.y) / 2;
        const czPart = (part.bounds.min.z + part.bounds.max.z) / 2;
        const pos: [number, number, number] = [
          cxPart + nVec.x * 0.03,
          cyPart + nVec.y * 0.03,
          czPart + nVec.z * 0.03,
        ];
        const w = Math.max(0.6, part.widthM);
        const h = Math.max(0.6, part.heightM);
        return (
          <group key={part.id} position={pos} quaternion={quat}>
            <mesh raycast={() => null}>
              <planeGeometry args={[w, h]} />
              <meshBasicMaterial
                color={color}
                transparent
                opacity={opacity}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Render any synthesized auto-clipped floor buffer not yet listed in venue.layers */}
      {rawBuffers
        .filter((b) => !renderedLayerIds.has(b.layerId) && b.layerId === 'layer-interior-floor')
        .map((b) => {
          const geo = layerGeometries.get(b.layerId);
          const floorMat = layerMaterials.get(b.layerId);
          if (!geo || !floorMat) return null;
          return (
            <mesh
              key={b.layerId}
              geometry={geo}
              material={floorMat}
              onClick={(e) => handleLayerMeshClick(b.layerId, e)}
            />
          );
        })}

      {/* Parametric Overhead Trusses if no FBX Group3 truss mesh is present */}
      {showTrusses &&
        !project.venue.layers.some((l) => l.role === 'truss' && layerGeometries.has(l.id)) &&
        project.venue.trusses.map((tr) => (
          <group key={tr.id} position={[tr.position.x, tr.yBottom + 0.12, tr.position.z]}>
            <mesh rotation={[0, tr.axis === 'z' ? Math.PI / 2 : 0, 0]}>
              <boxGeometry args={[tr.spanLength, 0.22, 0.18]} />
              <meshStandardMaterial color="#475569" metalness={0.65} roughness={0.35} />
            </mesh>
          </group>
        ))}

      {/* Low Soffit / Bridge Obstacles */}
      {showSoffits &&
        project.venue.soffits.map((s) => {
          const sx = s.bounds.max.x - s.bounds.min.x;
          const sy = s.bounds.max.y - s.bounds.min.y;
          const sz = s.bounds.max.z - s.bounds.min.z;
          return (
            <mesh
              key={s.id}
              position={[
                (s.bounds.min.x + s.bounds.max.x) / 2,
                (s.bounds.min.y + s.bounds.max.y) / 2,
                (s.bounds.min.z + s.bounds.max.z) / 2,
              ]}
            >
              <boxGeometry args={[sx, sy, sz]} />
              <meshStandardMaterial color="#f59e0b" transparent opacity={0.22} roughness={0.6} />
            </mesh>
          );
        })}
    </group>
  );
}

/**
 * Renders only physical ProjectorHead bodies + optional frustum wire/beam cones
 * (ZERO floating projection quads — all projection light is evaluated per-fragment
 * directly on the Venue receiver triangles!).
 */
function ProjectorBodyVisual({
  head,
  group,
  selected,
  showBeam,
  onSelect,
  venue,
  ambientLux,
}: {
  head: ProjectorHead;
  group?: ScreenGroup;
  selected: boolean;
  showBeam: boolean;
  onSelect: () => void;
  venue: VeldLuxProject['venue'];
  ambientLux: number;
}) {
  const tel = useMemo(() => measureHead(head, venue, ambientLux), [head, venue, ambientLux]);
  const isNadir = head.mountMode === 'nadir';
  const color = group?.color ?? '#38bdf8';
  const fwd = useMemo(() => headForwardVector(head), [head]);

  const statusColor =
    tel.clearance === 'blocked'
      ? '#ef4444'
      : tel.clearance === 'out-of-spec'
        ? '#f59e0b'
        : selected
          ? '#ffffff'
          : color;

  return (
    <group>
      <mesh
        position={[head.position.x, head.position.y, head.position.z]}
        rotation={
          isNadir
            ? [-Math.PI / 2, 0, (head.yawDeg * Math.PI) / 180]
            : [(head.pitchDeg * Math.PI) / 180, (head.yawDeg * Math.PI) / 180, 0]
        }
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <boxGeometry args={[0.42, 0.16, 0.46]} />
        <meshStandardMaterial
          color={selected ? '#22d3ee' : '#1e293b'}
          emissive={statusColor}
          emissiveIntensity={selected ? 0.65 : 0.22}
          metalness={0.5}
          roughness={0.4}
        />
      </mesh>

      {/* Optical axis + shifted hit indicator line when selected or Beams enabled */}
      {head.power && (selected || showBeam) && (
        <Line
          points={[
            [head.position.x, head.position.y, head.position.z],
            [tel.hitPoint.x, tel.hitPoint.y, tel.hitPoint.z],
          ]}
          color={statusColor}
          lineWidth={selected ? 2.2 : 1}
          transparent
          opacity={selected ? 0.85 : 0.25}
        />
      )}

      {/* Subtle volumetric throw cone when Beams enabled */}
      {head.power && showBeam && (
        <mesh
          position={[
            head.position.x + fwd.x * (tel.axialThrowM / 2),
            head.position.y + fwd.y * (tel.axialThrowM / 2),
            head.position.z + fwd.z * (tel.axialThrowM / 2),
          ]}
          rotation={
            isNadir ? [0, 0, 0] : [Math.PI / 2, 0, -(head.yawDeg * Math.PI) / 180]
          }
        >
          <cylinderGeometry args={[0.05, 0.32, Math.min(tel.axialThrowM, 10), 10, 1, true]} />
          <meshBasicMaterial
            color={statusColor}
            transparent
            opacity={0.07}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
}

function StageFixtureVisual({
  fixture,
  selected,
  onSelect,
}: {
  fixture: StageFixture;
  selected: boolean;
  onSelect: () => void;
}) {
  if (!fixture.power) return null;
  if (fixture.kind === 'fog-machine') {
    return (
      <group
        position={[fixture.position.x, fixture.position.y, fixture.position.z]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <mesh>
          <boxGeometry args={[0.45, 0.3, 0.55]} />
          <meshStandardMaterial
            color="#334155"
            emissive={fixture.colorHex}
            emissiveIntensity={selected ? 0.7 : 0.25}
          />
        </mesh>
        <mesh position={[0, 1.0, -1.2]}>
          <sphereGeometry args={[1.9, 16, 12]} />
          <meshBasicMaterial color={fixture.colorHex} transparent opacity={0.12} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (fixture.kind === 'led-panel') {
    const w = fixture.panelSize?.widthM ?? 5.6;
    const h = fixture.panelSize?.heightM ?? 1.6;
    return (
      <mesh
        position={[fixture.position.x, fixture.position.y, fixture.position.z]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <boxGeometry args={[w, h, 0.14]} />
        <meshStandardMaterial
          color={fixture.colorHex}
          emissive={fixture.colorHex}
          emissiveIntensity={0.85}
        />
      </mesh>
    );
  }
  return (
    <group
      position={[fixture.position.x, fixture.position.y, fixture.position.z]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      <mesh>
        <cylinderGeometry args={[0.16, 0.2, 0.26, 12]} />
        <meshStandardMaterial
          color="#1e293b"
          emissive={fixture.colorHex}
          emissiveIntensity={selected ? 0.9 : 0.45}
        />
      </mesh>
      <mesh position={[0, -1.4, 0]}>
        <coneGeometry args={[1.05, 2.8, 16, 1, true]} />
        <meshBasicMaterial
          color={fixture.colorHex}
          transparent
          opacity={0.14}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * 1.75 m Human Scale Reference Figure to immediately validate 1:1 meter scale!
 */
function HumanScaleReference({ cx, cz, floorY }: { cx: number; cz: number; floorY: number }) {
  return (
    <group position={[cx, floorY, cz]}>
      <mesh position={[0, 0.8, 0]}>
        <cylinderGeometry args={[0.18, 0.16, 1.45, 12]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[0, 1.63, 0]}>
        <sphereGeometry args={[0.12, 12, 12]} />
        <meshStandardMaterial color="#e0f2fe" emissive="#38bdf8" emissiveIntensity={0.3} />
      </mesh>
    </group>
  );
}

/**
 * Camera controller supporting Free 3D, Top Orthographic (never hijacked!),
 * Section, and 1.65m Eye-Level Walkthrough with live WASD + Q/E keyboard movement!
 */
function CameraRig({
  mode,
  venueId,
  venueBounds,
  walkthroughProgress,
  fitCameraTick,
  onContextRestored,
}: {
  mode: CameraMode;
  venueId: string;
  venueBounds: VeldLuxProject['venue']['bounds'];
  walkthroughProgress: number;
  fitCameraTick: number;
  onContextRestored: () => void;
}) {
  const { gl, camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const cx = (venueBounds.min.x + venueBounds.max.x) / 2;
  const cy = (venueBounds.min.y + venueBounds.max.y) / 2;
  const cz = (venueBounds.min.z + venueBounds.max.z) / 2;
  const spanX = Math.max(4, venueBounds.max.x - venueBounds.min.x);
  const spanY = Math.max(2, venueBounds.max.y - venueBounds.min.y);
  const spanZ = Math.max(4, venueBounds.max.z - venueBounds.min.z);
  const radius = Math.max(4, Math.hypot(spanX, spanY, spanZ) * 0.5);
  const isWahana = venueBounds.min.z < -40;

  // Auto-fit camera cleanly on venue switch or explicit Fit click without fighting user drag
  useEffect(() => {
    if (mode !== 'free-3d') return;
    if (isWahana && fitCameraTick === 0) {
      camera.position.set(68, 34, -36);
      controlsRef.current?.target.set(cx, 1.5, cz);
    } else {
      const dist = Math.max(10, radius * 1.45);
      camera.position.set(cx + dist * 0.72, venueBounds.min.y + Math.max(6, dist * 0.58), cz + dist * 0.78);
      controlsRef.current?.target.set(cx, Math.max(venueBounds.min.y + 1.2, cy * 0.6), cz);
    }
    controlsRef.current?.update?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId, fitCameraTick, mode]);

  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => onContextRestored();
    canvas.addEventListener('webglcontextlost', onLost, false);
    canvas.addEventListener('webglcontextrestored', onRestored, false);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [gl, onContextRestored]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      keysRef.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useFrame((_, delta) => {
    if (mode !== 'walkthrough' || keysRef.current.size === 0) return;
    const speed = 6.5 * delta;
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

    if (keysRef.current.has('w')) camera.position.addScaledVector(fwd, speed);
    if (keysRef.current.has('s')) camera.position.addScaledVector(fwd, -speed);
    if (keysRef.current.has('d')) camera.position.addScaledVector(right, speed);
    if (keysRef.current.has('a')) camera.position.addScaledVector(right, -speed);
    if (keysRef.current.has('e')) camera.position.y += speed * 0.6;
    if (keysRef.current.has('q')) camera.position.y = Math.max(0.5, camera.position.y - speed * 0.6);
  });

  const walkPos = useMemo((): [number, number, number] => {
    const t = Math.max(0, Math.min(1, walkthroughProgress));
    if (!isWahana) {
      return [
        venueBounds.min.x + 1.5 + t * Math.max(2, venueBounds.max.x - venueBounds.min.x - 3),
        venueBounds.min.y + 1.65,
        cz,
      ];
    }
    if (t < 0.65) {
      const k = t / 0.65;
      return [53.3 - k * 8.8, 1.65, -53.5 - k * 47.9];
    }
    const k = (t - 0.65) / 0.35;
    return [44.5 - k * 23.5, 1.65, -101.45];
  }, [walkthroughProgress, isWahana, venueBounds, cz]);

  const walkTarget = useMemo((): [number, number, number] => {
    const t = Math.min(1, walkthroughProgress + 0.08);
    if (!isWahana) {
      return [venueBounds.max.x, venueBounds.min.y + 1.65, cz];
    }
    if (t < 0.65) {
      const k = t / 0.65;
      return [53.3 - k * 8.8, 1.65, -53.5 - k * 47.9];
    }
    const k = (t - 0.65) / 0.35;
    return [44.5 - k * 23.5, 1.65, -101.45];
  }, [walkthroughProgress, isWahana, venueBounds, cz]);

  if (mode === 'top-ortho') {
    const topoZoom = Math.max(4, Math.min(36, 480 / Math.max(spanX, spanZ)));
    return (
      <>
        <OrthographicCamera makeDefault position={[cx, Math.max(45, radius * 2), cz]} zoom={isWahana ? 11 : topoZoom} near={0.1} far={400} />
        <OrbitControls ref={controlsRef} makeDefault enableRotate={false} target={[cx, venueBounds.min.y, cz]} />
      </>
    );
  }

  if (mode === 'section') {
    return (
      <>
        <OrthographicCamera makeDefault position={[cx + Math.max(35, radius * 1.8), cy, cz]} zoom={14} near={0.1} far={400} />
        <OrbitControls ref={controlsRef} makeDefault target={[cx, cy, cz]} />
      </>
    );
  }

  if (mode === 'walkthrough') {
    return (
      <>
        <PerspectiveCamera makeDefault position={walkPos} fov={62} near={0.1} far={250} />
        <OrbitControls ref={controlsRef} makeDefault target={walkTarget} enablePan={false} />
      </>
    );
  }

  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={isWahana ? [68, 34, -36] : [cx + radius * 1.05, venueBounds.min.y + Math.max(6, radius * 0.85), cz + radius * 1.12]}
        fov={46}
        near={0.1}
        far={600}
      />
      <OrbitControls ref={controlsRef} makeDefault target={[cx, Math.max(venueBounds.min.y + 1.2, cy * 0.6), cz]} />
    </>
  );
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  project,
  selectedId,
  onSelect,
  showBeams,
  showTrusses,
  showSoffits,
  measureMode,
  measurePts,
  onMeasurePoint,
  walkthroughProgress,
  onUpdateProjector,
  onUpdateFixture,
  renderQuality = 'high',
  visualMode = 'studio',
  viewportBrightness = 1.0,
  onVisualModeChange,
  onViewportBrightnessChange,
  fitCameraTick = 0,
  onFitCamera,
  gridSnapM = 0.25,
  onDrop3DFile,
  importBanner,
  viewportTool: explicitTool,
  onViewportToolChange,
  selectedLayerId = null,
  onSelectLayer,
  onDeleteLayer,
  onSetLayerRole,
  onToggleLayerVisibility,
  onToggleLayerTarget,
  onPickSurfaceAction,
  pendingMountPoint = null,
  placeSpecId = 'viewsonic-lsd400hd-st',
  onPlaceSpecIdChange,
  previewHeads = [],
  previewPartitions,
  hoveredPartitionId = null,
  onSimulateSelectedLayer,
}) => {
  const [contextEpoch, setContextEpoch] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const activeTool: ViewportInteractionTool =
    explicitTool ?? (measureMode ? 'measure' : 'select');
  const selectedLayer = useMemo(
    () =>
      selectedLayerId
        ? project.venue.layers.find((l) => l.id === selectedLayerId && !l.deleted) ?? null
        : null,
    [project.venue.layers, selectedLayerId],
  );

  const groupMap = useMemo(
    () => new Map(project.groups.map((g) => [g.id, g])),
    [project.groups],
  );
  const mediaSlotState = useMemo(() => resolveProjectorMediaSlots(project), [project]);
  const unmappedHeadNames = useMemo(() => {
    if (!mediaSlotState.capacityExceeded) return [];
    const byId = new Map(project.projectors.map((p) => [p.id, p.name]));
    return mediaSlotState.unmappedProjectorIds.map((id) => byId.get(id) ?? id);
  }, [mediaSlotState, project.projectors]);

  const probeReport = useMemo(() => {
    if (!project.showHeatmapValues) return null;
    const m = project.heatmapMode === 'off' || !project.heatmapMode ? 'lux' : project.heatmapMode;
    return evaluateSurfacePhotometrics(project, m, 6.0);
  }, [project]);

  const b = project.venue.bounds;
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;

  const measureDistM = useMemo(() => {
    if (!measurePts.p1 || !measurePts.p2) return null;
    return Math.hypot(
      measurePts.p2.x - measurePts.p1.x,
      measurePts.p2.y - measurePts.p1.y,
      measurePts.p2.z - measurePts.p1.z,
    );
  }, [measurePts]);

  const lightScale =
    visualMode === 'simulation'
      ? Math.max(0.2, (0.35 + project.layoutBrightness * 0.45) * viewportBrightness)
      : Math.max(0.5, viewportBrightness * 1.15);

  return (
    <div
      className={`relative h-full w-full bg-[#0c1220] ${
        activeTool !== 'select' ? 'cursor-crosshair' : ''
      }`}
      onDragOver={(e) => {
        if (!onDrop3DFile) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false);
        if (!onDrop3DFile) return;
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        e.preventDefault();
        onDrop3DFile(file);
      }}
    >
      <Canvas
        dpr={renderQuality === 'standard' ? [1, 1.25] : [1, 2]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: visualMode === 'simulation' ? 0.95 : 1.08,
        }}
        onPointerMissed={() => {
          if (activeTool === 'select') {
            onSelect(null);
            onSelectLayer?.(null);
          }
        }}
      >
        <color attach="background" args={[visualMode === 'simulation' ? '#070b12' : '#111827']} />
        <hemisphereLight args={['#e2e8f0', '#334155', 0.85 * lightScale]} />
        <directionalLight position={[cx + 28, 46, cz + 36]} intensity={0.95 * lightScale} />
        <directionalLight position={[cx - 26, 22, cz - 28]} intensity={0.45 * lightScale} />

        <CameraRig
          mode={project.cameraMode}
          venueId={project.venue.id}
          venueBounds={b}
          walkthroughProgress={walkthroughProgress}
          fitCameraTick={fitCameraTick}
          onContextRestored={() => setContextEpoch((n) => n + 1)}
        />

        <Grid
          position={[cx, b.min.y - 0.01, cz]}
          args={[140, 140]}
          cellSize={2}
          sectionSize={10}
          cellColor="#1e293b"
          sectionColor="#334155"
          fadeDistance={150}
        />

        <VenueMeshRenderer
          project={project}
          showTrusses={showTrusses}
          showSoffits={showSoffits}
          viewportTool={activeTool}
          selectedLayerId={selectedLayerId}
          previewPartitions={previewPartitions}
          hoveredPartitionId={hoveredPartitionId}
          onSelectLayer={(id) => {
            onSelect(null);
            onSelectLayer?.(id);
          }}
          onPickSurfacePoint={onMeasurePoint}
          onPickSurfaceAction={onPickSurfaceAction}
          contextEpoch={contextEpoch}
          visualMode={visualMode}
          viewportBrightness={viewportBrightness}
        />

        {pendingMountPoint && activeTool === 'place-2click' && (
          <mesh position={[pendingMountPoint.x, pendingMountPoint.y, pendingMountPoint.z]}>
            <sphereGeometry args={[0.24, 16, 16]} />
            <meshBasicMaterial color="#f59e0b" />
          </mesh>
        )}

        {project.humanReferenceVisible !== false && (
          <HumanScaleReference
            cx={b.min.z < -40 ? 48.8 : cx}
            cz={b.min.z < -40 ? -70.0 : cz}
            floorY={b.min.y + 0.05}
          />
        )}

        {/* 3D Interactive Measure Ruler */}
        {measurePts.p1 && (
          <mesh position={[measurePts.p1.x, measurePts.p1.y, measurePts.p1.z]}>
            <sphereGeometry args={[0.18, 12, 12]} />
            <meshBasicMaterial color="#f43f5e" />
          </mesh>
        )}
        {measurePts.p1 && measurePts.p2 && (
          <>
            <mesh position={[measurePts.p2.x, measurePts.p2.y, measurePts.p2.z]}>
              <sphereGeometry args={[0.18, 12, 12]} />
              <meshBasicMaterial color="#f43f5e" />
            </mesh>
            <Line
              points={[
                [measurePts.p1.x, measurePts.p1.y + 0.05, measurePts.p1.z],
                [measurePts.p2.x, measurePts.p2.y + 0.05, measurePts.p2.z],
              ]}
              color="#fb7185"
              lineWidth={3}
            />
          </>
        )}

        {project.projectors.map((head) => (
          <ProjectorBodyVisual
            key={head.id}
            head={head}
            group={groupMap.get(head.groupId)}
            selected={selectedId === head.id}
            showBeam={showBeams}
            onSelect={() => onSelect(head.id)}
            venue={project.venue}
            ambientLux={project.ambientLux}
          />
        ))}

        {/* Live Ghost Projector Placement Simulation Previews (before clicking Apply) */}
        {previewHeads.map((ghost) => {
          const tel = measureHead(ghost, project.venue, project.ambientLux);
          const fwd = headForwardVector(ghost);
          const isNadir = ghost.mountMode === 'nadir';
          return (
            <group key={`ghost-${ghost.id}`}>
              <mesh
                raycast={() => null}
                position={[ghost.position.x, ghost.position.y, ghost.position.z]}
                rotation={
                  isNadir
                    ? [-Math.PI / 2, 0, (ghost.yawDeg * Math.PI) / 180]
                    : [(ghost.pitchDeg * Math.PI) / 180, (ghost.yawDeg * Math.PI) / 180, 0]
                }
              >
                <boxGeometry args={[0.42, 0.16, 0.46]} />
                <meshBasicMaterial color="#22d3ee" transparent opacity={0.55} depthWrite={false} />
              </mesh>
              <Line
                points={[
                  [ghost.position.x, ghost.position.y, ghost.position.z],
                  [tel.hitPoint.x, tel.hitPoint.y, tel.hitPoint.z],
                ]}
                color="#34d399"
                lineWidth={1.8}
                dashed
                dashSize={0.25}
                gapSize={0.14}
              />
              <mesh
                raycast={() => null}
                position={[
                  ghost.position.x + fwd.x * (tel.axialThrowM / 2),
                  ghost.position.y + fwd.y * (tel.axialThrowM / 2),
                  ghost.position.z + fwd.z * (tel.axialThrowM / 2),
                ]}
                rotation={
                  isNadir ? [0, 0, 0] : [Math.PI / 2, 0, -(ghost.yawDeg * Math.PI) / 180]
                }
              >
                <cylinderGeometry args={[0.06, 0.36, Math.min(tel.axialThrowM, 10), 10, 1, true]} />
                <meshBasicMaterial
                  color="#22d3ee"
                  transparent
                  opacity={0.12}
                  depthWrite={false}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh raycast={() => null} position={[tel.hitPoint.x, tel.hitPoint.y, tel.hitPoint.z]}>
                <sphereGeometry args={[0.14, 10, 10]} />
                <meshBasicMaterial color="#10b981" transparent opacity={0.7} />
              </mesh>
            </group>
          );
        })}

        <ProjectionGizmo
          project={project}
          selectedId={
            project.cameraMode === 'walkthrough' || project.workspaceMode === 'simulate'
              ? null
              : selectedId
          }
          gridSnapM={gridSnapM}
          onUpdateProjector={onUpdateProjector}
          onUpdateFixture={onUpdateFixture}
        />

        {/* F-09 3D Stage Datum Crosshair Gizmo */}
        {(() => {
          const datum = resolveStageDatum(project);
          const { x, y, z } = datum.originM;
          const axisY = Math.max(y, b.min.y + 0.04);
          return (
            <group name="stage-datum-crosshair">
              <mesh position={[x, axisY, z]}>
                <octahedronGeometry args={[0.2, 0]} />
                <meshBasicMaterial color="#facc15" />
              </mesh>
              <Line
                points={[
                  [x - 1.2, axisY, z],
                  [x + 1.2, axisY, z],
                ]}
                color="#ef4444"
                lineWidth={2}
              />
              <Line
                points={[
                  [x, axisY, z],
                  [x, axisY + 1.2, z],
                ]}
                color="#22c55e"
                lineWidth={2}
              />
              <Line
                points={[
                  [x, axisY, z - 1.2],
                  [x, axisY, z + 1.2],
                ]}
                color="#3b82f6"
                lineWidth={2}
              />
            </group>
          );
        })()}

        {project.fixtures.map((fx) => (
          <StageFixtureVisual
            key={fx.id}
            fixture={fx}
            selected={selectedId === fx.id}
            onSelect={() => onSelect(fx.id)}
          />
        ))}
      </Canvas>

      {/* Pure React 19 DOM Overlays (Zero R3F portal race conditions!) */}
      {measureDistM !== null && (
        <div className="pointer-events-none absolute left-3 top-12 rounded-md border border-rose-400/60 bg-[#090d14]/95 px-2.5 py-1 font-mono text-xs font-semibold text-rose-200 shadow-xl">
          Measured Distance:{' '}
          {project.displayUnit === 'mm'
            ? `${Math.round(measureDistM * 1000)} mm`
            : project.displayUnit === 'cm'
              ? `${(measureDistM * 100).toFixed(1)} cm`
              : `${measureDistM.toFixed(3)} m`}
        </div>
      )}

      {probeReport && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-amber-500/40 bg-[#090d14]/95 px-2.5 py-1.5 font-mono text-[11px] text-amber-200 shadow-xl">
          Surface {probeReport.mode.toUpperCase()} · Min {probeReport.minVal} · Avg{' '}
          {probeReport.avgVal} · Max {probeReport.maxVal} · U={Math.round(probeReport.uniformity * 100)}% · CR{' '}
          {probeReport.avgContrastRatio}:1 · estimated:simulation
        </div>
      )}

      {mediaSlotState.capacityExceeded && (
        <div
          data-testid="gpu-capacity-warning"
          role="alert"
          className="pointer-events-auto absolute left-3 top-12 z-20 max-w-sm rounded-lg border border-amber-500/60 bg-amber-950/95 px-3 py-2 text-xs text-amber-100 shadow-xl backdrop-blur"
        >
          <div className="font-semibold text-amber-200">
            GPU Media Capacity Exceeded ({mediaSlotState.uniqueSourcesRequired}/{mediaSlotState.maxSlots} unique slots
            {mediaSlotState.staticAtlasGrid > 0
              ? ` · max ${mediaSlotState.maxVideoSlots} live video + ${mediaSlotState.maxStaticAtlasSlots} static atlas`
              : ''}
            )
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-amber-100/90">
            Unmapped ({unmappedHeadNames.length}): {unmappedHeadNames.slice(0, 4).join(', ')}
            {unmappedHeadNames.length > 4 ? ` +${unmappedHeadNames.length - 4} more` : ''}.
            Unmapped heads render amber hazard stripes instead of wrong media. Share media URLs, group projectors, or power off unused heads.
          </p>
        </div>
      )}

      {/* Bottom-Center Interactive 3D Editor & Placement Toolbar (zero overlap with top visual controls) */}
      <div
        data-testid="viewport-tool-bar"
        className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-lg border border-slate-700/90 bg-[#0d121b]/95 px-1.5 py-1 text-[11px] shadow-xl backdrop-blur"
      >
        {([
          ['select', 'tool-select-btn', 'Select / Edit 3D'],
          ['pick-target', 'tool-pick-target-btn', 'Pick Wall / Floor'],
          ['place-1click', 'tool-place-1click-btn', 'Place PJ (1-Click)'],
          ['place-2click', 'tool-place-2click-btn', 'Mount → Aim (2-Click)'],
        ] as const).map(([mode, tid, label]) => (
          <button
            key={mode}
            type="button"
            data-testid={tid}
            onClick={() => onViewportToolChange?.(mode)}
            className={`rounded px-2 py-1 font-medium transition ${
              activeTool === mode
                ? 'bg-cyan-600/35 text-cyan-200 ring-1 ring-cyan-400/60'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
        {(activeTool === 'place-1click' || activeTool === 'place-2click') && (
          <select
            aria-label="Projector model for 3D click placement"
            data-testid="viewport-place-spec-select"
            value={placeSpecId}
            onChange={(e) => onPlaceSpecIdChange?.(e.target.value)}
            className="ml-1 max-w-[165px] rounded border border-slate-700 bg-[#090d14] px-1.5 py-1 text-[10px] text-cyan-200"
          >
            {Object.values(PROJECTOR_CATALOG).map((spec) => (
              <option key={spec.id} value={spec.id}>
                {spec.brand} {spec.model}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Contextual 2-Click / Surface Target Hint Pill */}
      {activeTool !== 'select' && activeTool !== 'measure' && (
        <div
          data-testid="viewport-tool-hint"
          className="pointer-events-none absolute bottom-14 left-1/2 z-20 -translate-x-1/2 rounded-full border border-cyan-500/40 bg-[#090d14]/90 px-3 py-1 text-[11px] text-cyan-200 shadow-lg"
        >
          {activeTool === 'pick-target'
            ? 'Click any 3D wall or floor in the viewport to toggle it as a projection target'
            : activeTool === 'place-1click'
              ? 'Click any wall or floor surface to place and aim projector inward'
              : pendingMountPoint
                ? 'Step 2/2: Click the target wall or floor to aim the mounted projector'
                : 'Step 1/2: Click a ceiling/truss mount point in the 3D scene'}
        </div>
      )}

      {/* Floating 3D Object Action Bar when a Venue mesh layer is clicked */}
      {selectedLayer && (
        <div
          data-testid="selected-3d-object-bar"
          className="pointer-events-auto absolute bottom-12 left-3 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/45 bg-[#0d121b]/95 px-3 py-1.5 text-[11px] shadow-2xl backdrop-blur"
        >
          <span className="max-w-[150px] truncate font-semibold text-cyan-200">
            {selectedLayer.name}
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            {(selectedLayer.bounds.max.x - selectedLayer.bounds.min.x).toFixed(1)}×
            {(selectedLayer.bounds.max.y - selectedLayer.bounds.min.y).toFixed(1)}×
            {(selectedLayer.bounds.max.z - selectedLayer.bounds.min.z).toFixed(1)}m
          </span>
          {onSetLayerRole && (
            <select
              aria-label="Selected 3D object role"
              value={selectedLayer.role}
              disabled={project.workspaceMode === 'simulate'}
              onChange={(e) => onSetLayerRole(selectedLayer.id, e.target.value as LayerRole)}
              className="rounded border border-slate-700 bg-[#090d14] px-1.5 py-0.5 text-[10px] uppercase text-slate-200 disabled:opacity-40"
            >
              <option value="receiver">receiver</option>
              <option value="truss">truss</option>
              <option value="occluder">occluder</option>
              <option value="excluded">exclude</option>
            </select>
          )}
          {onSimulateSelectedLayer && (
            <button
              type="button"
              data-testid="simulate-selected-3d-btn"
              onClick={() => onSimulateSelectedLayer(selectedLayer.id)}
              className="rounded border border-cyan-500/50 bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/35"
            >
              Simulasikan Proyektor
            </button>
          )}
          {onToggleLayerTarget && (
            <button
              type="button"
              disabled={project.workspaceMode === 'simulate'}
              onClick={() => onToggleLayerTarget(selectedLayer.id)}
              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
            >
              Toggle Target
            </button>
          )}
          {onToggleLayerVisibility && (
            <button
              type="button"
              onClick={() => onToggleLayerVisibility(selectedLayer.id, !selectedLayer.visible)}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
            >
              {selectedLayer.visible ? 'Hide' : 'Show'}
            </button>
          )}
          {onDeleteLayer && (
            <button
              type="button"
              disabled={project.workspaceMode === 'simulate'}
              data-testid="delete-selected-3d-btn"
              onClick={() => onDeleteLayer(selectedLayer.id)}
              className="rounded border border-rose-500/50 bg-rose-600/25 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-600/45 disabled:opacity-40"
            >
              Delete Object
            </button>
          )}
        </div>
      )}

      {/* Compact Viewport Visual Mode + Brightness + Camera Fit Controls */}
      <div
        data-testid="viewport-visual-controls"
        className="pointer-events-auto absolute right-3 top-3 z-10 flex flex-wrap items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0d121b]/92 px-2 py-1 text-[11px] shadow-lg backdrop-blur"
      >
        <div className="flex overflow-hidden rounded border border-slate-700">
          {([
            ['studio', 'Studio'],
            ['original', 'Original'],
            ['simulation', 'Sim'],
          ] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              data-testid={`visual-mode-${m}`}
              onClick={() => onVisualModeChange?.(m)}
              className={`px-2 py-0.5 font-medium transition ${
                visualMode === m
                  ? 'bg-cyan-500/25 text-cyan-200'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 pl-1 text-slate-300" title="Viewport display brightness (does not affect physical lux calibration)">
          <span className="text-[10px] text-slate-400">Light</span>
          <input
            type="range"
            aria-label="Viewport brightness"
            data-testid="viewport-brightness-slider"
            min={0.4}
            max={1.8}
            step={0.05}
            value={viewportBrightness}
            onChange={(e) => onViewportBrightnessChange?.(Number(e.target.value))}
            className="h-1 w-16 accent-cyan-400"
          />
        </label>
        <button
          type="button"
          data-testid="viewport-fit-btn"
          onClick={() => onFitCamera?.()}
          title="Fit venue to viewport"
          className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200"
        >
          Fit
        </button>
      </div>

      {/* Drag & Drop 3D Overlay */}
      {dragOver && (
        <div
          data-testid="drop-3d-overlay"
          className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-cyan-400 bg-cyan-950/60 text-center backdrop-blur-sm"
        >
          <div className="text-sm font-semibold text-cyan-100">
            Drop 3D Model to Import Venue
          </div>
          <div className="mt-1 text-xs text-cyan-300">
            Supports .fbx · .glb · .gltf · .obj · .dxf (Y-up 1:1 m auto-scaled)
          </div>
        </div>
      )}

      {/* 3D Import Status & Scale Confirmation Banner */}
      {importBanner && (
        <div
          data-testid="import-3d-banner"
          role="status"
          className={`pointer-events-auto absolute right-3 top-12 z-20 max-w-sm rounded-lg border px-3 py-2 text-xs shadow-xl backdrop-blur ${
            importBanner.status === 'error'
              ? 'border-rose-500/50 bg-rose-950/90 text-rose-100'
              : importBanner.status === 'warning'
                ? 'border-amber-500/50 bg-amber-950/90 text-amber-100'
                : 'border-cyan-500/50 bg-[#0d121b]/95 text-slate-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">
                {importBanner.fileName ? `3D Import · ${importBanner.fileName}` : '3D Import'}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug opacity-90">{importBanner.message}</p>
            </div>
            <button
              type="button"
              onClick={importBanner.onDismiss}
              className="rounded px-1.5 py-0.5 text-[10px] opacity-80 hover:bg-white/10"
            >
              ✕
            </button>
          </div>
          {importBanner.status === 'success' && importBanner.onAdjustScale && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-1.5">
              <span className="text-[10px] text-slate-400">Unit confirm:</span>
              {([
                [1, 'm'],
                [0.01, 'cm'],
                [0.001, 'mm'],
              ] as const).map(([scaleVal, unitLabel]) => (
                <button
                  key={unitLabel}
                  type="button"
                  onClick={() => importBanner.onAdjustScale?.(scaleVal, unitLabel)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    Math.abs((importBanner.scaleFactor ?? 1) - scaleVal) < 0.0005
                      ? 'bg-cyan-500/30 text-cyan-200 ring-1 ring-cyan-400/50'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {unitLabel} ({scaleVal}×)
                </button>
              ))}
              {onFitCamera && (
                <button
                  type="button"
                  onClick={onFitCamera}
                  className="ml-auto rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:bg-slate-700"
                >
                  Fit View
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
