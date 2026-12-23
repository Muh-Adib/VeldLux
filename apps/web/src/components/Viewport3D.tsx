import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Grid, Line, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import {
  buildCalibrationSpec,
  buildHeadCalibrationSpec,
  computeProjectorBasis,
  computeProjectorFrustumGeometry,
  computeProjectorQuaternion,
  createVenueReceiverMaterial,
  ensureDefaultMagicSplashMesh,
  evaluateSurfacePhotometrics,
  extractPartitionSurfaceTriangles,
  getProjectorSpec,
  getVenueMeshBuffers,
  mapSplDbToRgb,
  MAX_GPU_TEXTURE_SLOTS,
  MAX_SHADOW_DIST_M,
  measureHead,
  packProjectorsForGpu,
  PROJECTOR_CATALOG,
  resolveProjectorMediaSlots,
  resolveRackPosition,
  resolveStageDatum,
  resolveVenueFloorZones,
  sampleAcousticSplGrid,
  updateVenueReceiverUniforms,
  type AcousticSimulationReport,
  type CameraMode,
  type LayerMeshBuffer,
  type LayerRole,
  type PackedProjectorGpuData,
  type ProjectionTargetPartition,
  type ProjectorEditSource,
  type ProjectorHead,
  type ScaleFigure,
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
import ProjectionGizmo, { type GizmoTransformMode } from './ProjectionGizmo';
import {
  getOrLoadMediaTexture,
  releaseUnusedMediaTextures,
  subscribeMediaTextureChanges,
} from '../lib/videoTexture';
import { DrawFloorCanvasLayer, DrawFloorPanel } from './DrawFloorTool';
import type { FloorPlanRoomPolygon } from '@veldlux/core';

export interface MeasurePoints {
  p1: Vec3 | null;
  p2: Vec3 | null;
}

export type ViewportInteractionTool =
  | 'select'
  | 'edit-3d'
  | 'pick-target'
  | 'place-1click'
  | 'place-2click'
  | 'measure'
  | 'draw-floor';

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
  upAxis?: 'Y' | 'Z';
  onAdjustScale?: (scaleFactor: number, sourceUnit: 'm' | 'cm' | 'mm') => void;
  onAdjustUpAxis?: (upAxis: 'Y' | 'Z') => void;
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
  onUpdateProjector: (
    head: Partial<ProjectorHead> & { id: string },
    opts?: { source?: ProjectorEditSource },
  ) => void;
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
  gizmoMode?: GizmoTransformMode;
  onGizmoModeChange?: (mode: GizmoTransformMode) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  focusSelectedTick?: number;
  onFocusSelected?: () => void;
  onUpdateScaleFigure?: (figure: ScaleFigure) => void;
  onSetRackPosition?: (position: Vec3 | undefined) => void;
  onAddScaleFigure?: (kind?: ScaleFigure['kind']) => void;
  onCycleProjector?: (dir: -1 | 1) => void;
  onFocusInspector?: () => void;
  /** Draw Floor tool: replace the venue's drawn floor rooms (undoable SET_DRAWN_FLOORS). */
  onSetDrawnFloors?: (rooms: FloorPlanRoomPolygon[]) => void;
}

const SHADOW_ATLAS_FALLBACK = 2048;
const EMPTY_LAYER_BUFFERS: LayerMeshBuffer[] = [];

/**
 * Derives floor vs. wall receiver shading & upward-normal handling per-fragment from
 * `abs(vWorldNormal.y) > 0.75` so combined floor+wall GLB/OBJ meshes render accurately
 * without relying solely on layer name or bounding-box height heuristics.
 */
function applyPerFragmentFloorShader(mat: THREE.ShaderMaterial): THREE.ShaderMaterial {
  if (mat.fragmentShader.includes('uIsFloor > 0.5')) {
    mat.fragmentShader = mat.fragmentShader.replaceAll(
      'uIsFloor > 0.5',
      '(uIsFloor > 0.5 || abs(vWorldNormal.y) > 0.75)',
    );
    mat.needsUpdate = true;
  }
  return mat;
}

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
    ctx.fillStyle = '#0C0D10';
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

  // Release cached media textures & object URLs when neither groups nor independent projectors reference them
  useEffect(() => {
    const activeUrls = new Set<string>();
    for (const g of project.groups) {
      if (g.mediaMode === 'custom-media' && g.mediaUrl) {
        activeUrls.add(g.mediaUrl);
      }
    }
    for (const p of project.projectors) {
      if (p.mediaMode === 'custom-media' && p.customMediaUrl) {
        activeUrls.add(p.customMediaUrl);
      }
    }
    releaseUnusedMediaTextures(activeUrls);
  }, [project.groups, project.projectors, project.id]);

  useEffect(() => {
    return () => {
      releaseUnusedMediaTextures(new Set());
    };
  }, []);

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
    const next = packProjectorsForGpu(project, packedRef.current);
    packedRef.current = next;
    return next;
  }, [project, headSlotMap, gpuEpoch]);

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
        uCeilingClipY: {
          value:
            project.venue.ceilingClipY ??
            Math.max(2.4, project.venue.bounds.max.y - 0.45),
        },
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
    // Add explicit soffit AABB shadow boxes ONLY for synthetic fallback venues (rawBuffers.length === 0)
    // AND only when Soffits are actually toggled visible; real .glb/.fbx/.obj venues (even 2-layer GLBs!)
    // already cast exact triangle shadows from layerGeometries above without phantom hall-wide AABB blocks!
    const extraGeos: THREE.BufferGeometry[] = [];
    if (rawBuffers.length === 0 && showSoffits) {
      for (const s of project.venue.soffits) {
        const b = s.bounds;
        const bg = new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
        bg.translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
        extraGeos.push(bg);
        const soffitMesh = new THREE.Mesh(bg, depthMat);
        soffitMesh.frustumCulled = false;
        shadowScene.add(soffitMesh);
      }
    }
    // Cast real human shadows from user-placed ScaleFigures when standing inside projection beams
    for (const fig of project.scaleFigures ?? []) {
      if (fig.castsShadow === false) continue;
      const h = Math.max(0.8, fig.heightM);
      const fg = new THREE.CylinderGeometry(0.18, 0.16, h, 10);
      fg.translate(fig.position.x, fig.position.y + h * 0.5, fig.position.z);
      extraGeos.push(fg);
      const figMesh = new THREE.Mesh(fg, depthMat);
      figMesh.frustumCulled = false;
      shadowScene.add(figMesh);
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
    project.venue.ceilingClipY,
    project.venue.bounds.max.y,
    project.scaleFigures,
    rawBuffers.length,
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
      // Polygon offset is enabled only for dedicated flat floor layers; per-fragment floor vs wall
      // shading/normal orientation is derived dynamically from abs(vWorldNormal.y) in the shader.
      const isDedicatedFlatFloor =
        layer.id === 'layer-interior-floor' ||
        (layer.bounds.max.y - layer.bounds.min.y < 0.12 &&
          (layer.bounds.max.x - layer.bounds.min.x) * (layer.bounds.max.z - layer.bounds.min.z) > 1.0);
      const buf = rawBufferMap.get(layer.id);
      map.set(
        layer.id,
        applyPerFragmentFloorShader(
          createVenueReceiverMaterial({
            packed,
            groupTextures,
            shadowAtlas: shadowAtlasRT.texture,
            project,
            isFloorLayer: isDedicatedFlatFloor,
            visualMode,
            viewportBrightness,
            sourceColorHex: buf?.sourceMaterial?.baseColorHex,
            sourceTexture: buf?.sourceTexture,
            staticAtlasGrid,
            reflectanceOverride: layer.materialOverride?.reflectance,
            screenGainOverride: layer.materialOverride?.screenGain,
          }),
        ),
      );
    }
    for (const buf of rawBuffers) {
      if (buf.layerId === 'layer-interior-floor' && !map.has(buf.layerId)) {
        map.set(
          buf.layerId,
          applyPerFragmentFloorShader(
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
          ),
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
    // Ignore orbit camera drags (e.delta > 4px) and lock 3D building clicks in default 'select' (Projectors) mode
    if (e.delta > 4 || viewportTool === 'select' || viewportTool === 'draw-floor') return;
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
    if (viewportTool === 'edit-3d') {
      onSelectLayer?.(layerId);
    }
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
    const plannerPreviewActive = Boolean(previewPartitions && previewPartitions.length > 0);
    const shouldRenderPartitionOverlays =
      viewportTool === 'pick-target' || plannerPreviewActive || hoveredPartitionId !== null;
    if (!shouldRenderPartitionOverlays) return [];

    const sourcePartitions = plannerPreviewActive
      ? previewPartitions!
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

  const venueRaycast = viewportTool === 'select' ? () => null : undefined;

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
              raycast={venueRaycast}
              onClick={(e) => handleLayerMeshClick(layer.id, e)}
            />
          );
        }

        if (layer.role === 'truss') {
          return (
            <mesh
              key={layer.id}
              geometry={geo}
              raycast={venueRaycast}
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
            raycast={venueRaycast}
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
              raycast={venueRaycast}
              onClick={(e) => handleLayerMeshClick(b.layerId, e)}
            />
          );
        })}

      {/* Parametric Overhead Trusses if no FBX Group3 truss mesh is present */}
      {showTrusses &&
        !project.venue.layers.some((l) => l.role === 'truss' && layerGeometries.has(l.id)) &&
        project.venue.trusses.map((tr) => (
          <group key={tr.id} position={[tr.position.x, tr.yBottom + 0.12, tr.position.z]}>
            <mesh raycast={() => null} rotation={[0, tr.axis === 'z' ? Math.PI / 2 : 0, 0]}>
              <boxGeometry args={[tr.spanLength, 0.22, 0.18]} />
              <meshStandardMaterial color="#475569" metalness={0.65} roughness={0.35} />
            </mesh>
          </group>
        ))}

      {/* Low Soffit / Bridge Obstacles (clean wireframe guide only when explicitly toggled ON) */}
      {showSoffits &&
        project.venue.soffits.map((s) => {
          const sx = s.bounds.max.x - s.bounds.min.x;
          const sy = s.bounds.max.y - s.bounds.min.y;
          const sz = s.bounds.max.z - s.bounds.min.z;
          return (
            <mesh
              key={s.id}
              raycast={() => null}
              position={[
                (s.bounds.min.x + s.bounds.max.x) / 2,
                (s.bounds.min.y + s.bounds.max.y) / 2,
                (s.bounds.min.z + s.bounds.max.z) / 2,
              ]}
            >
              <boxGeometry args={[sx, sy, sz]} />
              <meshBasicMaterial color="#f59e0b" wireframe transparent opacity={0.35} depthWrite={false} />
            </mesh>
          );
        })}
    </group>
  );
}

/**
 * Renders true `'YXZ'`-oriented ProjectorHead chassis + ceiling mount pole + exact 4-corner
 * optical frustum throw rays & 3D surface hit footprint (ZERO crooked `'XYZ'` Euler banking!).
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
  const frustum = useMemo(
    () => computeProjectorFrustumGeometry(head, venue, ambientLux),
    [head, venue, ambientLux],
  );
  const quatTuple = useMemo(() => computeProjectorQuaternion(head), [head]);
  const quat = useMemo(
    () => new THREE.Quaternion(quatTuple[0], quatTuple[1], quatTuple[2], quatTuple[3]),
    [quatTuple],
  );
  const color = group?.color ?? '#38bdf8';

  const statusColor = !head.power
    ? '#64748b'
    : frustum.clearance === 'blocked'
      ? '#ef4444'
      : frustum.clearance === 'out-of-spec'
        ? '#f59e0b'
        : selected
          ? '#22d3ee'
          : color;

  const [sw, se, ne, nw] = frustum.rawCorners3D;
  const activeCorners = frustum.activeQuad3D ?? frustum.rawCorners3D;
  const [asw, ase, ane, anw] = activeCorners;

  return (
    <group>
      {/* Orthonormal YXZ Projector Chassis + Front Optical Lens Assembly (no hanging pole; XYZ pivot directly on projector) */}
      <group
        position={[head.position.x, head.position.y, head.position.z]}
        quaternion={quat}
        onClick={(e) => {
          if (e.delta > 6) return;
          e.stopPropagation();
          onSelect();
        }}
      >
        {/* Invisible enlarged hit-proxy sphere (WCAG 2.5.8 >= 24x24 CSS px target at full-venue zoom while preserving 1:1 0.38m chassis visuals) */}
        <mesh>
          <sphereGeometry args={[0.68, 12, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.38, 0.13, 0.34]} />
          <meshStandardMaterial
            color={selected ? '#0e7490' : '#1e293b'}
            emissive={statusColor}
            emissiveIntensity={selected ? 0.45 : 0.14}
            metalness={0.55}
            roughness={0.35}
          />
        </mesh>
        {/* Front Lens Barrel (-Z optical axis) */}
        <mesh position={[0, 0, -0.19]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.052, 0.06, 0.06, 14]} />
          <meshStandardMaterial color="#0f172a" metalness={0.75} roughness={0.25} />
        </mesh>
        {/* Illuminated Optical Glass Element */}
        <mesh position={[0, 0, -0.222]}>
          <circleGeometry args={[0.044, 14]} />
          <meshBasicMaterial color={head.power ? statusColor : '#334155'} side={THREE.DoubleSide} />
        </mesh>
        {/* Exact XYZ Reference Pivot Marker on Projector Center */}
        {selected && (
          <mesh raycast={() => null} position={[0, 0, 0]}>
            <sphereGeometry args={[0.036, 12, 12]} />
            <meshBasicMaterial color="#facc15" depthTest={false} />
          </mesh>
        )}
        {/* Top Status Beacon */}
        <mesh position={[0.14, 0.072, 0.1]}>
          <sphereGeometry args={[0.018, 8, 8]} />
          <meshBasicMaterial color={statusColor} />
        </mesh>
      </group>

      {/* Real 4-Corner Optical Frustum Rays & 3D Surface Hit Footprint (originating at projector XYZ) */}
      {head.power && (selected || showBeam) && (
        <>
          {([asw, ase, ane, anw] as const).map((corner, idx) => (
            <Line
              key={idx}
              points={[
                [head.position.x, head.position.y, head.position.z],
                [corner.x, corner.y, corner.z],
              ]}
              color={statusColor}
              lineWidth={selected ? 1.8 : 0.9}
              transparent
              opacity={selected ? 0.72 : 0.24}
            />
          ))}

          {/* Active Projected Image Footprint Quad on Surface */}
          <Line
            points={[
              [asw.x, asw.y, asw.z],
              [ase.x, ase.y, ase.z],
              [ane.x, ane.y, ane.z],
              [anw.x, anw.y, anw.z],
              [asw.x, asw.y, asw.z],
            ]}
            color={statusColor}
            lineWidth={selected ? 2.4 : 1.1}
            transparent
            opacity={selected ? 0.92 : 0.34}
          />

          {/* Shifted Center Hit Ray & Full Unwarped Lens Limit when Selected */}
          {selected && (
            <>
              <Line
                points={[
                  [head.position.x, head.position.y, head.position.z],
                  [frustum.shiftedCenterEnd.x, frustum.shiftedCenterEnd.y, frustum.shiftedCenterEnd.z],
                ]}
                color="#facc15"
                lineWidth={2}
                dashed
                dashSize={0.22}
                gapSize={0.14}
              />
              <mesh
                raycast={() => null}
                position={[
                  frustum.shiftedCenterEnd.x,
                  frustum.shiftedCenterEnd.y,
                  frustum.shiftedCenterEnd.z,
                ]}
              >
                <sphereGeometry args={[0.09, 12, 12]} />
                <meshBasicMaterial color="#facc15" />
              </mesh>
              {frustum.activeQuad3D && (
                <Line
                  points={[
                    [sw.x, sw.y, sw.z],
                    [se.x, se.y, se.z],
                    [ne.x, ne.y, ne.z],
                    [nw.x, nw.y, nw.z],
                    [sw.x, sw.y, sw.z],
                  ]}
                  color="#64748b"
                  lineWidth={1.3}
                  dashed
                  dashSize={0.24}
                  gapSize={0.16}
                />
              )}
            </>
          )}
        </>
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
  if (fixture.kind === 'audio-speaker') {
    const dir = new THREE.Vector3(
      fixture.target.x - fixture.position.x,
      fixture.target.y - fixture.position.y,
      fixture.target.z - fixture.position.z,
    );
    const len = Math.max(0.8, Math.min(4.5, dir.length()));
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, -1, 0),
      dir.lengthSq() > 1e-5 ? dir.normalize() : new THREE.Vector3(0, 0, 1),
    );
    const halfRad = (Math.min(140, Math.max(20, fixture.coverageAngleDeg ?? fixture.beamAngleDeg ?? 90)) * 0.5 * Math.PI) / 180;
    const radius = Math.tan(halfRad) * len * 0.45;
    return (
      <group
        position={[fixture.position.x, fixture.position.y, fixture.position.z]}
        quaternion={quat}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <mesh>
          <boxGeometry args={[0.36, 0.52, 0.34]} />
          <meshStandardMaterial
            color="#15171C"
            emissive={selected ? '#FF7849' : '#2EE6A6'}
            emissiveIntensity={selected ? 0.85 : 0.35}
          />
        </mesh>
        <mesh position={[0, -len * 0.5, 0]}>
          <coneGeometry args={[radius, len, 18, 1, true]} />
          <meshBasicMaterial
            color={selected ? '#FF7849' : '#2EE6A6'}
            transparent
            opacity={0.14}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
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
 * Legacy 1.75 m Human Scale Reference (OFF by default; only shown if explicitly enabled with 0 ScaleFigures).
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
 * D4: 3D Acoustic SPL Heatmap Surface Overlay rendered via an InstancedMesh
 * when `heatmapMode === 'spl'` (since `HEATMAP_MODE_ID.spl === 0` renders outside the projection shader).
 */
function AcousticSplGridOverlay({ report }: { report: AcousticSimulationReport }) {
  const meshRef = useRef<THREE.InstancedMesh>(null!);
  const tileW = Math.max(0.35, Math.min(2.4, (report.cellSizeM?.x ?? 1.0) * 0.9));
  const tileD = Math.max(0.35, Math.min(2.4, (report.cellSizeM?.z ?? 1.0) * 0.9));

  const geometry = useMemo(() => new THREE.PlaneGeometry(tileW, tileD), [tileW, tileD]);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    report.points.forEach((pt, idx) => {
      const floorY = pt.y - report.earHeightM + 0.035;
      dummy.position.set(pt.x, floorY, pt.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      const [r, g, b] = mapSplDbToRgb(pt.splDb, report.targetSplDb);
      color.setRGB(r, g, b);
      inst.setColorAt(idx, color);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, [report]);

  if (report.points.length === 0) return null;
  return (
    <instancedMesh
      ref={meshRef}
      name="acoustic-spl-grid-instanced"
      args={[geometry, material, report.points.length]}
      raycast={() => null}
    />
  );
}

/**
 * Selectable, Gizmo-draggable Architectural Human Scale Figure (`Adult 1.72m`, `Child 1.20m`, `Operator 1.75m`).
 */
function ScaleFigureVisual({
  figure,
  selected,
  onSelect,
}: {
  figure: ScaleFigure;
  selected: boolean;
  onSelect: () => void;
}) {
  const h = Math.max(0.8, figure.heightM);
  const headR = h * 0.068;
  const legH = h * 0.46;
  const torsoH = h * 0.34;
  const accent = selected ? '#22d3ee' : figure.kind === 'child' ? '#f472b6' : '#38bdf8';

  return (
    <group
      position={[figure.position.x, figure.position.y, figure.position.z]}
      rotation={[0, (figure.yawDeg * Math.PI) / 180, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Ground Foot Base Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <ringGeometry args={[0.2, 0.25, 20]} />
        <meshBasicMaterial color={accent} side={THREE.DoubleSide} />
      </mesh>
      {/* Legs */}
      <mesh position={[-0.08, legH * 0.5, 0]}>
        <cylinderGeometry args={[0.055, 0.045, legH, 10]} />
        <meshStandardMaterial color="#1e293b" emissive={accent} emissiveIntensity={selected ? 0.35 : 0.1} />
      </mesh>
      <mesh position={[0.08, legH * 0.5, 0]}>
        <cylinderGeometry args={[0.055, 0.045, legH, 10]} />
        <meshStandardMaterial color="#1e293b" emissive={accent} emissiveIntensity={selected ? 0.35 : 0.1} />
      </mesh>
      {/* Torso & Shoulders */}
      <mesh position={[0, legH + torsoH * 0.5, 0]}>
        <cylinderGeometry args={[0.17, 0.13, torsoH, 12]} />
        <meshStandardMaterial color="#334155" emissive={accent} emissiveIntensity={selected ? 0.5 : 0.2} />
      </mesh>
      {/* Head */}
      <mesh position={[0, h - headR, 0]}>
        <sphereGeometry args={[headR, 14, 14]} />
        <meshStandardMaterial color="#e2e8f0" emissive={accent} emissiveIntensity={selected ? 0.45 : 0.18} />
      </mesh>
      {/* Eye-Level Gaze Sightline (-Z local forward) */}
      <Line
        points={[
          [0, h - headR * 1.1, -headR],
          [0, h - headR * 1.1, -0.75],
        ]}
        color={accent}
        lineWidth={selected ? 2.2 : 1.2}
      />
    </group>
  );
}

/**
 * Full Studio Camera Controller:
 * - Free 3D Orbit + live `WASD` / `Q/E` / `Shift` flying
 * - Dedicated 6-DOF Free-Fly `Drone` View (`WASD + Q/E + Shift` + mouse-drag pitch/yaw look)
 * - Fast Orthographic Presets (`Top`, `Front`, `Back`, `Left`, `Right`, `Section`)
 * - `1.65 m` Visitor Eye-Level Walkthrough (or placed `ScaleFigure` eye POV)
 * - Selected Projector `Lens POV` (`lens-pov`) & `Focus Selected` (`focusSelectedTick`)
 */
function CameraRig({
  mode,
  venueId,
  venueBounds,
  project,
  selectedId,
  selectedLayer,
  gizmoDragging,
  walkthroughProgress,
  fitCameraTick,
  focusSelectedTick,
  onContextRestored,
}: {
  mode: CameraMode;
  venueId: string;
  venueBounds: VeldLuxProject['venue']['bounds'];
  project: VeldLuxProject;
  selectedId: string | null;
  selectedLayer: VeldLuxProject['venue']['layers'][number] | null;
  gizmoDragging: boolean;
  walkthroughProgress: number;
  fitCameraTick: number;
  focusSelectedTick: number;
  onContextRestored: () => void;
}) {
  const { gl, camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const droneYawPitchRef = useRef<{ yaw: number; pitch: number; initialized: boolean }>({
    yaw: 0.65,
    pitch: -0.35,
    initialized: false,
  });
  const cx = (venueBounds.min.x + venueBounds.max.x) / 2;
  const cy = (venueBounds.min.y + venueBounds.max.y) / 2;
  const cz = (venueBounds.min.z + venueBounds.max.z) / 2;
  const spanX = Math.max(4, venueBounds.max.x - venueBounds.min.x);
  const spanY = Math.max(2, venueBounds.max.y - venueBounds.min.y);
  const spanZ = Math.max(4, venueBounds.max.z - venueBounds.min.z);
  const radius = Math.max(4, Math.hypot(spanX, spanY, spanZ) * 0.5);

  const activeLensHead = useMemo(
    () =>
      project.projectors.find((p) => p.id === selectedId) ??
      project.projectors[0] ??
      null,
    [project.projectors, selectedId],
  );

  // Auto-fit camera cleanly on venue switch or explicit Fit click
  useEffect(() => {
    if (mode !== 'free-3d' && mode !== 'drone') return;
    if (mode === 'drone') {
      if (!droneYawPitchRef.current.initialized || fitCameraTick > 0) {
        const dist = Math.max(8, radius * 0.95);
        camera.position.set(cx + dist * 0.65, venueBounds.min.y + Math.max(4.2, spanY * 0.72), cz + dist * 0.75);
        const lookDir = new THREE.Vector3(cx - camera.position.x, (venueBounds.min.y + 1.5) - camera.position.y, cz - camera.position.z).normalize();
        droneYawPitchRef.current = {
          yaw: Math.atan2(-lookDir.x, -lookDir.z),
          pitch: Math.asin(Math.max(-0.95, Math.min(0.95, lookDir.y))),
          initialized: true,
        };
        camera.quaternion.setFromEuler(
          new THREE.Euler(droneYawPitchRef.current.pitch, droneYawPitchRef.current.yaw, 0, 'YXZ'),
        );
      }
      return;
    }
    const dist = Math.max(10, radius * 1.45);
    camera.position.set(cx + dist * 0.72, venueBounds.min.y + Math.max(6, dist * 0.58), cz + dist * 0.78);
    controlsRef.current?.target.set(cx, Math.max(venueBounds.min.y + 1.2, cy * 0.6), cz);
    controlsRef.current?.update?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId, fitCameraTick, mode]);

  // Focus Selected Object (`F` shortcut or Focus button)
  useEffect(() => {
    if (focusSelectedTick <= 0) return;
    const selPj = project.projectors.find((p) => p.id === selectedId);
    const selFx = project.fixtures.find((f) => f.id === selectedId);
    const selFig = (project.scaleFigures ?? []).find((s) => s.id === selectedId);

    let focusCenter = new THREE.Vector3(cx, Math.max(venueBounds.min.y + 1.4, cy * 0.6), cz);
    let focusDist = Math.max(8, radius * 1.2);

    if (selPj) {
      const tel = measureHead(selPj, project.venue, project.ambientLux);
      focusCenter.set(selPj.position.x, selPj.position.y, selPj.position.z);
      focusDist = Math.max(3.8, tel.axialThrowM * 1.45);
    } else if (selFig) {
      focusCenter.set(selFig.position.x, selFig.position.y + selFig.heightM * 0.55, selFig.position.z);
      focusDist = 4.2;
    } else if (selFx) {
      focusCenter.set(selFx.position.x, selFx.position.y, selFx.position.z);
      focusDist = 5.5;
    } else if (selectedLayer) {
      const lb = selectedLayer.bounds;
      focusCenter.set(
        (lb.min.x + lb.max.x) * 0.5,
        (lb.min.y + lb.max.y) * 0.5,
        (lb.min.z + lb.max.z) * 0.5,
      );
      focusDist = Math.max(5, Math.hypot(lb.max.x - lb.min.x, lb.max.y - lb.min.y, lb.max.z - lb.min.z) * 1.15);
    }

    const offsetDir = new THREE.Vector3()
      .subVectors(camera.position, controlsRef.current?.target ?? focusCenter)
      .normalize();
    if (offsetDir.lengthSq() < 0.01) offsetDir.set(0.6, 0.5, 0.65).normalize();

    camera.position.copy(focusCenter).addScaledVector(offsetDir, focusDist);
    if (controlsRef.current) {
      controlsRef.current.target.copy(focusCenter);
      controlsRef.current.update?.();
    } else if (mode === 'drone') {
      const lookDir = new THREE.Vector3().subVectors(focusCenter, camera.position).normalize();
      droneYawPitchRef.current = {
        yaw: Math.atan2(-lookDir.x, -lookDir.z),
        pitch: Math.asin(Math.max(-0.95, Math.min(0.95, lookDir.y))),
        initialized: true,
      };
      camera.quaternion.setFromEuler(
        new THREE.Euler(droneYawPitchRef.current.pitch, droneYawPitchRef.current.yaw, 0, 'YXZ'),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSelectedTick]);

  // Drone free-look mouse drag + wheel dolly
  useEffect(() => {
    if (mode !== 'drone') return;
    const canvas = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      if (gizmoDragging) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging || gizmoDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      droneYawPitchRef.current.yaw -= dx * 0.0032;
      droneYawPitchRef.current.pitch = Math.max(
        -Math.PI * 0.48,
        Math.min(Math.PI * 0.48, droneYawPitchRef.current.pitch - dy * 0.0032),
      );
      camera.quaternion.setFromEuler(
        new THREE.Euler(droneYawPitchRef.current.pitch, droneYawPitchRef.current.yaw, 0, 'YXZ'),
      );
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(fwd, -e.deltaY * 0.012);
    };

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [mode, gl, camera, gizmoDragging]);

  // Sync Lens POV camera directly with selected ProjectorHead
  useEffect(() => {
    if (mode !== 'lens-pov' || !activeLensHead) return;
    const basis = computeProjectorBasis(activeLensHead);
    const tel = measureHead(activeLensHead, project.venue, project.ambientLux);
    const frustum = computeProjectorFrustumGeometry(activeLensHead, project.venue, project.ambientLux);
    camera.position.set(
      activeLensHead.position.x,
      activeLensHead.position.y,
      activeLensHead.position.z,
    );
    camera.up.set(basis.up.x, basis.up.y, basis.up.z);
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pCam = camera as THREE.PerspectiveCamera;
      pCam.fov = Math.max(22, Math.min(115, frustum.fovVertDeg * 1.15));
      pCam.updateProjectionMatrix();
    }
    camera.lookAt(tel.hitPoint.x, tel.hitPoint.y, tel.hitPoint.z);
  }, [mode, activeLensHead, project.venue, project.ambientLux, camera]);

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
      if (e.metaKey || e.ctrlKey) return;
      keysRef.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    const clearAll = () => keysRef.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearAll);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearAll);
    };
  }, []);

  useFrame((_, delta) => {
    if (keysRef.current.size === 0) return;
    if (mode !== 'free-3d' && mode !== 'drone' && mode !== 'walkthrough') return;

    const k = keysRef.current;
    const moveFwd = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    const moveRight = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    const moveUp = (k.has('e') || k.has(' ') ? 1 : 0) - (k.has('q') || k.has('c') ? 1 : 0);
    if (moveFwd === 0 && moveRight === 0 && moveUp === 0) return;

    const boost = k.has('shift') ? 2.8 : k.has('alt') ? 0.35 : 1.0;
    const baseSpeed = mode === 'walkthrough' ? 5.5 : Math.max(8, radius * 0.45);
    const step = baseSpeed * boost * Math.min(0.05, delta);

    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    if (mode === 'walkthrough') {
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
      fwd.normalize();
    } else {
      fwd.normalize();
    }
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

    const disp = new THREE.Vector3();
    disp.addScaledVector(fwd, moveFwd * step);
    disp.addScaledVector(right, moveRight * step);
    disp.y += moveUp * step * (mode === 'walkthrough' ? 0.55 : 0.85);

    camera.position.add(disp);
    if (mode === 'walkthrough') {
      camera.position.y = Math.max(venueBounds.min.y + 0.45, camera.position.y);
    }
    if (controlsRef.current?.target) {
      controlsRef.current.target.add(disp);
      controlsRef.current.update?.();
    }
  });

  const selectedScaleFigure = useMemo(
    () => (project.scaleFigures ?? []).find((s) => s.id === selectedId) ?? null,
    [project.scaleFigures, selectedId],
  );

  const floorZones = useMemo(() => resolveVenueFloorZones(project.venue), [project.venue]);

  const walkPos = useMemo((): [number, number, number] => {
    if (selectedScaleFigure) {
      return [
        selectedScaleFigure.position.x,
        selectedScaleFigure.position.y + Math.max(1.0, selectedScaleFigure.heightM - 0.11),
        selectedScaleFigure.position.z,
      ];
    }
    const t = Math.max(0, Math.min(1, walkthroughProgress));
    if (floorZones.length >= 2) {
      const scaled = t * (floorZones.length - 1);
      const idx = Math.min(floorZones.length - 2, Math.floor(scaled));
      const frac = scaled - idx;
      const z0 = floorZones[idx]!;
      const z1 = floorZones[idx + 1]!;
      const x0 = (z0.minX + z0.maxX) * 0.5;
      const x1 = (z1.minX + z1.maxX) * 0.5;
      const y0 = (z0.floorY ?? venueBounds.min.y) + 1.65;
      const y1 = (z1.floorY ?? venueBounds.min.y) + 1.65;
      const cz0 = (z0.minZ + z0.maxZ) * 0.5;
      const cz1 = (z1.minZ + z1.maxZ) * 0.5;
      return [
        x0 + (x1 - x0) * frac,
        y0 + (y1 - y0) * frac,
        cz0 + (cz1 - cz0) * frac,
      ];
    }
    const fz0 = floorZones[0];
    const minX = fz0 ? fz0.minX : venueBounds.min.x;
    const maxX = fz0 ? fz0.maxX : venueBounds.max.x;
    const minZ = fz0 ? fz0.minZ : venueBounds.min.z;
    const maxZ = fz0 ? fz0.maxZ : venueBounds.max.z;
    const floorY = (fz0?.floorY ?? venueBounds.min.y) + 1.65;
    const zoneSpanX = maxX - minX;
    const zoneSpanZ = maxZ - minZ;
    if (zoneSpanZ > zoneSpanX) {
      const padZ = Math.min(1.2, zoneSpanZ * 0.15);
      return [
        (minX + maxX) * 0.5,
        floorY,
        minZ + padZ + t * Math.max(1, zoneSpanZ - 2 * padZ),
      ];
    }
    const padX = Math.min(1.2, zoneSpanX * 0.15);
    return [
      minX + padX + t * Math.max(1, zoneSpanX - 2 * padX),
      floorY,
      (minZ + maxZ) * 0.5,
    ];
  }, [selectedScaleFigure, walkthroughProgress, floorZones, venueBounds]);

  const walkTarget = useMemo((): [number, number, number] => {
    if (selectedScaleFigure) {
      const rad = (selectedScaleFigure.yawDeg * Math.PI) / 180;
      const eyeY = selectedScaleFigure.position.y + Math.max(1.0, selectedScaleFigure.heightM - 0.11);
      return [
        selectedScaleFigure.position.x - Math.sin(rad) * 2.4,
        eyeY - 0.14,
        selectedScaleFigure.position.z - Math.cos(rad) * 2.4,
      ];
    }
    if (floorZones.length >= 2) {
      const scaled = Math.max(0, Math.min(1, walkthroughProgress)) * (floorZones.length - 1);
      const idx = Math.min(floorZones.length - 2, Math.floor(scaled));
      const z0 = floorZones[idx]!;
      const z1 = floorZones[idx + 1]!;
      let dx = (z1.minX + z1.maxX) * 0.5 - (z0.minX + z0.maxX) * 0.5;
      let dz = (z1.minZ + z1.maxZ) * 0.5 - (z0.minZ + z0.maxZ) * 0.5;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      return [walkPos[0] + dx * 2.4, walkPos[1] - 0.12, walkPos[2] + dz * 2.4];
    }
    const fz0 = floorZones[0];
    const zoneSpanX = fz0 ? fz0.maxX - fz0.minX : spanX;
    const zoneSpanZ = fz0 ? fz0.maxZ - fz0.minZ : spanZ;
    const dx = zoneSpanZ > zoneSpanX ? 0.0 : 1.0;
    const dz = zoneSpanZ > zoneSpanX ? 1.0 : 0.0;
    return [walkPos[0] + dx * 2.4, walkPos[1] - 0.12, walkPos[2] + dz * 2.4];
  }, [selectedScaleFigure, walkthroughProgress, floorZones, walkPos, spanX, spanZ]);

  const orthoZoom = Math.max(4, Math.min(36, 480 / Math.max(spanX, spanZ)));
  const elevZoom = Math.max(6, Math.min(42, 460 / Math.max(spanX, spanY * 2.2, spanZ)));
  const orthoDist = Math.max(45, radius * 2.2);

  if (mode === 'top-ortho') {
    return (
      <>
        <OrthographicCamera makeDefault position={[cx, orthoDist, cz]} zoom={orthoZoom} near={0.1} far={500} />
        <OrbitControls ref={controlsRef} makeDefault enabled={!gizmoDragging} enableRotate={false} target={[cx, venueBounds.min.y, cz]} />
      </>
    );
  }

  if (mode === 'front-ortho' || mode === 'back-ortho' || mode === 'left-ortho' || mode === 'right-ortho') {
    const pos: [number, number, number] =
      mode === 'front-ortho'
        ? [cx, cy, cz + orthoDist]
        : mode === 'back-ortho'
          ? [cx, cy, cz - orthoDist]
          : mode === 'right-ortho'
            ? [cx + orthoDist, cy, cz]
            : [cx - orthoDist, cy, cz];
    return (
      <>
        <OrthographicCamera makeDefault position={pos} zoom={elevZoom} near={0.1} far={500} />
        <OrbitControls ref={controlsRef} makeDefault enabled={!gizmoDragging} enableRotate={false} target={[cx, cy, cz]} />
      </>
    );
  }

  if (mode === 'section') {
    return (
      <>
        <OrthographicCamera makeDefault position={[cx + Math.max(35, radius * 1.8), cy, cz]} zoom={14} near={0.1} far={500} />
        <OrbitControls ref={controlsRef} makeDefault enabled={!gizmoDragging} target={[cx, cy, cz]} />
      </>
    );
  }

  if (mode === 'drone') {
    return (
      <PerspectiveCamera
        makeDefault
        position={[cx + radius * 0.7, venueBounds.min.y + Math.max(4.2, spanY * 0.72), cz + radius * 0.8]}
        fov={60}
        near={0.1}
        far={600}
      />
    );
  }

  if (mode === 'lens-pov') {
    return (
      <PerspectiveCamera
        makeDefault
        position={
          activeLensHead
            ? [activeLensHead.position.x, activeLensHead.position.y, activeLensHead.position.z]
            : [cx, cy + 2, cz + 4]
        }
        fov={58}
        near={0.08}
        far={300}
      />
    );
  }

  if (mode === 'walkthrough') {
    return (
      <>
        <PerspectiveCamera makeDefault position={walkPos} fov={65} near={0.1} far={250} />
        <OrbitControls ref={controlsRef} makeDefault enabled={!gizmoDragging} target={walkTarget} enablePan={false} />
      </>
    );
  }

  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={[cx + radius * 1.05, venueBounds.min.y + Math.max(6, radius * 0.85), cz + radius * 1.12]}
        fov={46}
        near={0.1}
        far={600}
      />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={!gizmoDragging}
        target={[cx, Math.max(venueBounds.min.y + 1.2, cy * 0.6), cz]}
      />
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
  gizmoMode = 'translate',
  onGizmoModeChange,
  onCameraModeChange,
  focusSelectedTick = 0,
  onFocusSelected,
  onUpdateScaleFigure,
  onSetRackPosition,
  onAddScaleFigure,
  onCycleProjector,
  onFocusInspector,
  onSetDrawnFloors,
}) => {
  const [contextEpoch, setContextEpoch] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [transientProjector, setTransientProjector] = useState<ProjectorHead | null>(null);
  const [gizmoDragging, setGizmoDragging] = useState(false);

  const effectiveProject = useMemo(() => {
    if (!transientProjector) return project;
    return {
      ...project,
      projectors: project.projectors.map((p) =>
        p.id === transientProjector.id ? transientProjector : p,
      ),
    };
  }, [project, transientProjector]);

  const activeTool: ViewportInteractionTool =
    explicitTool ?? (measureMode ? 'measure' : 'select');
  const selectedLayer = useMemo(
    () =>
      selectedLayerId
        ? project.venue.layers.find((l) => l.id === selectedLayerId && !l.deleted) ?? null
        : null,
    [project.venue.layers, selectedLayerId],
  );

  const selectedProjectorHud = useMemo(() => {
    const pj = effectiveProject.projectors.find((p) => p.id === selectedId);
    if (!pj) return null;
    const spec = getProjectorSpec(pj.specId);
    const frustum = computeProjectorFrustumGeometry(
      pj,
      effectiveProject.venue,
      effectiveProject.ambientLux,
    );
    return { pj, spec, frustum };
  }, [effectiveProject, selectedId]);

  const hasTransformableSelection = useMemo(() => {
    if (!selectedId || project.workspaceMode === 'simulate') return false;
    return (
      project.projectors.some((p) => p.id === selectedId) ||
      project.fixtures.some((f) => f.id === selectedId) ||
      (project.scaleFigures ?? []).some((s) => s.id === selectedId)
    );
  }, [project, selectedId]);

  const groupMap = useMemo(
    () => new Map(effectiveProject.groups.map((g) => [g.id, g])),
    [effectiveProject.groups],
  );
  const mediaSlotState = useMemo(() => resolveProjectorMediaSlots(effectiveProject), [effectiveProject]);
  const unmappedHeadNames = useMemo(() => {
    if (!mediaSlotState.capacityExceeded) return [];
    const byId = new Map(effectiveProject.projectors.map((p) => [p.id, p.name]));
    return mediaSlotState.unmappedProjectorIds.map((id) => byId.get(id) ?? id);
  }, [mediaSlotState, effectiveProject.projectors]);

  const probeReport = useMemo(() => {
    if (!effectiveProject.showHeatmapValues) return null;
    if (effectiveProject.heatmapMode === 'spl') return null;
    const m =
      effectiveProject.heatmapMode === 'off' || !effectiveProject.heatmapMode
        ? 'lux'
        : effectiveProject.heatmapMode;
    return evaluateSurfacePhotometrics(effectiveProject, m, 6.0);
  }, [effectiveProject]);

  const splReport = useMemo(() => {
    if (effectiveProject.heatmapMode !== 'spl') return null;
    return sampleAcousticSplGrid(effectiveProject);
  }, [effectiveProject]);

  const b = effectiveProject.venue.bounds;
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const defaultHumanRefPos = useMemo(() => {
    const zones = resolveVenueFloorZones(effectiveProject.venue);
    const fz = zones[0];
    return {
      cx: fz ? (fz.minX + fz.maxX) * 0.5 : cx,
      cz: fz ? (fz.minZ + fz.maxZ) * 0.5 : cz,
      floorY: fz?.floorY ?? b.min.y + 0.05,
    };
  }, [effectiveProject.venue, cx, cz, b.min.y]);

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
      ? Math.max(0.2, (0.35 + effectiveProject.layoutBrightness * 0.45) * viewportBrightness)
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
        className="h-full w-full [&_canvas]:!h-full [&_canvas]:!w-full"
        dpr={renderQuality === 'standard' ? [1, 1.25] : [1, 2]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: visualMode === 'simulation' ? 0.95 : 1.08,
        }}
        onPointerMissed={() => {
          // Sticky Projector Inspector: clicking empty 3D space or orbiting never closes active projector settings.
          // Only clear a selected 3D mesh layer when actively working in 'edit-3d' mode.
          if (activeTool === 'edit-3d' && !gizmoDragging) {
            onSelectLayer?.(null);
          }
        }}
      >
        <color attach="background" args={[visualMode === 'simulation' ? '#070b12' : '#111827']} />
        <hemisphereLight args={['#e2e8f0', '#334155', 0.85 * lightScale]} />
        <directionalLight position={[cx + 28, 46, cz + 36]} intensity={0.95 * lightScale} />
        <directionalLight position={[cx - 26, 22, cz - 28]} intensity={0.45 * lightScale} />

        <CameraRig
          mode={effectiveProject.cameraMode}
          venueId={effectiveProject.venue.id}
          venueBounds={b}
          project={effectiveProject}
          selectedId={selectedId}
          selectedLayer={selectedLayer}
          gizmoDragging={gizmoDragging}
          walkthroughProgress={walkthroughProgress}
          fitCameraTick={fitCameraTick}
          focusSelectedTick={focusSelectedTick}
          onContextRestored={() => setContextEpoch((n) => n + 1)}
        />

        <Grid
          position={[cx, b.min.y - 0.08, cz]}
          args={[140, 140]}
          cellSize={2}
          sectionSize={10}
          cellColor="#1e293b"
          sectionColor="#334155"
          fadeDistance={150}
        />

        <VenueMeshRenderer
          project={effectiveProject}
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

        {activeTool === 'draw-floor' && (
          <DrawFloorCanvasLayer
            datumY={resolveStageDatum(project).originM.y}
            originXZ={{ x: resolveStageDatum(project).originM.x, z: resolveStageDatum(project).originM.z }}
            gridM={gridSnapM}
            venue={project.venue}
          />
        )}

        {pendingMountPoint && activeTool === 'place-2click' && (
          <mesh position={[pendingMountPoint.x, pendingMountPoint.y, pendingMountPoint.z]}>
            <sphereGeometry args={[0.24, 16, 16]} />
            <meshBasicMaterial color="#f59e0b" />
          </mesh>
        )}

        {/* User-placed & draggable Human Scale Figures (hidden only when occupying that figure's own 1st-person eye POV) */}
        {(effectiveProject.scaleFigures ?? [])
          .filter((fig) => !(effectiveProject.cameraMode === 'walkthrough' && selectedId === fig.id))
          .map((fig) => (
            <ScaleFigureVisual
              key={fig.id}
              figure={fig}
              selected={selectedId === fig.id}
              onSelect={() => {
                onSelectLayer?.(null);
                onSelect(fig.id);
              }}
            />
          ))}

        {effectiveProject.humanReferenceVisible === true &&
          (effectiveProject.scaleFigures?.length ?? 0) === 0 && (
            <HumanScaleReference
              cx={defaultHumanRefPos.cx}
              cz={defaultHumanRefPos.cz}
              floorY={defaultHumanRefPos.floorY}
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

        {effectiveProject.projectors.filter((head) => !head.hidden).map((head) => (
          <ProjectorBodyVisual
            key={head.id}
            head={head}
            group={groupMap.get(head.groupId)}
            selected={selectedId === head.id}
            showBeam={showBeams}
            onSelect={() => onSelect(head.id)}
            venue={effectiveProject.venue}
            ambientLux={effectiveProject.ambientLux}
          />
        ))}

        {/* Live Ghost Projector Placement Simulation Previews (true YXZ quaternion + 4-corner frustum) */}
        {previewHeads.map((ghost) => {
          const gf = computeProjectorFrustumGeometry(ghost, effectiveProject.venue, effectiveProject.ambientLux);
          const gq = computeProjectorQuaternion(ghost);
          const [sw, se, ne, nw] = gf.rawCorners3D;
          return (
            <group key={`ghost-${ghost.id}`}>
              <mesh
                raycast={() => null}
                position={[ghost.position.x, ghost.position.y, ghost.position.z]}
                quaternion={new THREE.Quaternion(gq[0], gq[1], gq[2], gq[3])}
              >
                <boxGeometry args={[0.38, 0.13, 0.34]} />
                <meshBasicMaterial color="#22d3ee" transparent opacity={0.55} depthWrite={false} />
              </mesh>
              {([sw, se, ne, nw] as const).map((pt, i) => (
                <Line
                  key={i}
                  points={[
                    [ghost.position.x, ghost.position.y, ghost.position.z],
                    [pt.x, pt.y, pt.z],
                  ]}
                  color="#34d399"
                  lineWidth={1.3}
                  dashed
                  dashSize={0.25}
                  gapSize={0.14}
                />
              ))}
              <Line
                points={[
                  [sw.x, sw.y, sw.z],
                  [se.x, se.y, se.z],
                  [ne.x, ne.y, ne.z],
                  [nw.x, nw.y, nw.z],
                  [sw.x, sw.y, sw.z],
                ]}
                color="#22d3ee"
                lineWidth={1.8}
              />
              <mesh raycast={() => null} position={[gf.shiftedCenterEnd.x, gf.shiftedCenterEnd.y, gf.shiftedCenterEnd.z]}>
                <sphereGeometry args={[0.11, 10, 10]} />
                <meshBasicMaterial color="#10b981" transparent opacity={0.8} />
              </mesh>
            </group>
          );
        })}

        <ProjectionGizmo
          project={project}
          selectedId={
            project.cameraMode === 'walkthrough' ||
            project.cameraMode === 'lens-pov' ||
            project.workspaceMode === 'simulate'
              ? null
              : selectedId
          }
          gizmoMode={gizmoMode}
          gridSnapM={gridSnapM}
          onPreviewProjector={setTransientProjector}
          onUpdateProjector={onUpdateProjector}
          onUpdateFixture={onUpdateFixture}
          onUpdateScaleFigure={onUpdateScaleFigure}
          onUpdateRackPosition={onSetRackPosition}
          onDraggingChange={setGizmoDragging}
        />

        {/* D1: Selectable & Draggable 3D AV Rack Marker */}
        {(effectiveProject.avRig ||
          effectiveProject.rackPosition ||
          effectiveProject.projectors.length > 0) &&
          (() => {
            const rp = resolveRackPosition(effectiveProject);
            const isRackSel = selectedId === '__av_rack__';
            return (
              <group
                name="av-rack-marker"
                position={[rp.x, rp.y, rp.z]}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect('__av_rack__');
                }}
              >
                <mesh>
                  <boxGeometry args={[0.6, 1.35, 0.8]} />
                  <meshStandardMaterial
                    color="#15171C"
                    emissive={isRackSel ? '#FF7849' : '#67E8F9'}
                    emissiveIntensity={isRackSel ? 0.8 : 0.28}
                    roughness={0.5}
                    metalness={0.4}
                  />
                </mesh>
                <mesh position={[0, 0.45, 0.41]}>
                  <boxGeometry args={[0.48, 0.04, 0.01]} />
                  <meshBasicMaterial color={isRackSel ? '#FF7849' : '#2EE6A6'} />
                </mesh>
              </group>
            );
          })()}

        {/* F-09 3D Stage Datum Crosshair Gizmo (shown only during Step 1 Venue calibration when no object is selected) */}
        {!selectedId &&
          project.activeStep === 'venue' &&
          (() => {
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

        {project.fixtures.filter((fx) => !fx.hidden).map((fx) => (
          <StageFixtureVisual
            key={fx.id}
            fixture={fx}
            selected={selectedId === fx.id}
            onSelect={() => onSelect(fx.id)}
          />
        ))}

        {splReport && splReport.points.length > 0 && (
          <AcousticSplGridOverlay report={splReport} />
        )}
      </Canvas>

      {/* Pure React 19 DOM Overlays (Zero R3F portal race conditions!) */}
      {measureDistM !== null && (
        <div className="pointer-events-none absolute left-3 top-12 rounded-full border border-[#2EE6A6]/55 bg-[#15171C]/95 px-3 py-1 font-mono text-xs font-semibold text-[#2EE6A6] shadow-xl backdrop-blur-md">
          Measured Distance:{' '}
          {project.displayUnit === 'mm'
            ? `${Math.round(measureDistM * 1000)} mm`
            : project.displayUnit === 'cm'
              ? `${(measureDistM * 100).toFixed(1)} cm`
              : `${measureDistM.toFixed(3)} m`}
        </div>
      )}

      {probeReport && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-[#FF7849]/45 bg-[#15171C]/95 px-3 py-1 font-mono text-[11px] text-[#FF7849] shadow-xl backdrop-blur-md">
          Surface {probeReport.mode.toUpperCase()} · Min {probeReport.minVal} · Avg{' '}
          {probeReport.avgVal} · Max {probeReport.maxVal} · U={Math.round(probeReport.uniformity * 100)}% · CR{' '}
          {probeReport.avgContrastRatio}:1 · estimated:simulation
        </div>
      )}

      {splReport && (
        <div
          data-testid="acoustic-spl-hud"
          className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-[#2EE6A6]/45 bg-[#15171C]/95 px-3 py-1 font-mono text-[11px] text-[#2EE6A6] shadow-xl backdrop-blur-md"
        >
          {splReport.activeSpeakerCount > 0
            ? `Acoustic SPL · Min ${splReport.minSplDb} · Avg ${splReport.avgSplDb} · Max ${splReport.maxSplDb} dB · ≥${splReport.targetSplDb}dB ${splReport.targetCoveragePct}% · direct-field`
            : 'Acoustic SPL · Place powered audio speakers to simulate direct-field SPL'}
        </div>
      )}

      {mediaSlotState.capacityExceeded && (
        <div
          data-testid="gpu-capacity-warning"
          role="alert"
          className="pointer-events-auto absolute left-3 top-12 z-20 max-w-sm rounded-2xl border border-[#FACC15]/55 bg-[#15171C]/95 px-3 py-2 text-xs text-[#FEF08A] shadow-2xl backdrop-blur-md"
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

      {/* Non-Overlapping Bottom Viewport Stack: Projector HUD / 3D Layer Bar / Tool Hint / 3D Toolbar */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-1.5">
        {selectedProjectorHud && (
          <div
            data-testid="selected-projector-hud"
            className="pointer-events-auto max-w-full rounded-2xl border border-[#FF7849]/45 bg-[#15171C]/92 px-3 py-1.5 font-mono text-[10px] text-[#F5F6FA] shadow-2xl backdrop-blur-md"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {onCycleProjector && effectiveProject.projectors.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="hud-prev-projector-btn"
                    aria-label="Previous projector ([)"
                    title="Select previous projector ([)"
                    onClick={() => onCycleProjector(-1)}
                    className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full border border-white/[0.1] bg-[#1F222A] px-2 font-sans text-[10px] font-semibold text-[#F5F6FA] hover:border-[#FF7849]/60 hover:text-[#FF7849]"
                  >
                    ‹ [
                  </button>
                  <button
                    type="button"
                    data-testid="hud-next-projector-btn"
                    aria-label="Next projector (])"
                    title="Select next projector (])"
                    onClick={() => onCycleProjector(1)}
                    className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full border border-white/[0.1] bg-[#1F222A] px-2 font-sans text-[10px] font-semibold text-[#F5F6FA] hover:border-[#FF7849]/60 hover:text-[#FF7849]"
                  >
                    ] ›
                  </button>
                </div>
              )}
              <span className="font-sans text-[11px] font-semibold text-[#FF7849]">
                {selectedProjectorHud.pj.name}
              </span>
              <span className="text-[#A6ABB8]">
                {selectedProjectorHud.spec.brand} {selectedProjectorHud.spec.model}
              </span>
              {/* Numeric telemetry (throw, size, lux, mm/px, lumen) lives only in the Inspector. */}
              {(selectedProjectorHud.frustum.activeQuad3D ||
                (selectedProjectorHud.pj.digitalZoom ?? 1) !== 1) && (
                <span className="rounded-full bg-[#C084FC]/20 px-2 py-0.5 text-[9px] font-bold text-[#E9D5FF] ring-1 ring-[#C084FC]/45">
                  DIGITAL WARP
                </span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                  selectedProjectorHud.frustum.clearance === 'ok'
                    ? 'bg-[#2EE6A6]/18 text-[#2EE6A6]'
                    : 'bg-[#FB7185]/22 text-[#FB7185]'
                }`}
              >
                {selectedProjectorHud.frustum.clearance === 'ok'
                  ? 'SPEC OK'
                  : selectedProjectorHud.frustum.clearance.toUpperCase()}
              </span>
              {onFocusInspector && (
                <button
                  type="button"
                  data-testid="hud-focus-inspector-btn"
                  onClick={() => onFocusInspector()}
                  title="Jump keyboard focus directly to Projector Settings panel (I)"
                  className="inline-flex min-h-[24px] items-center rounded-full border border-[#2EE6A6]/45 bg-[#2EE6A6]/14 px-2.5 font-sans text-[10px] font-semibold text-[#2EE6A6] hover:bg-[#2EE6A6]/25"
                >
                  Settings (I)
                </button>
              )}
            </div>
          </div>
        )}

        {selectedLayer && (
          <div
            data-testid="selected-3d-object-bar"
            className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-full border border-[#FF7849]/45 bg-[#15171C]/94 px-3 py-1 text-[11px] shadow-2xl backdrop-blur-md"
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
                className="min-h-[24px] rounded-full border border-white/[0.1] bg-[#0C0D10] px-2 py-0.5 text-[10px] uppercase text-[#F5F6FA] disabled:opacity-40"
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
                className="inline-flex min-h-[24px] items-center rounded border border-cyan-500/50 bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/35"
              >
                Simulasikan Proyektor
              </button>
            )}
            {onToggleLayerTarget && (
              <button
                type="button"
                disabled={project.workspaceMode === 'simulate'}
                onClick={() => onToggleLayerTarget(selectedLayer.id)}
                className="inline-flex min-h-[24px] items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                Toggle Target
              </button>
            )}
            {onToggleLayerVisibility && (
              <button
                type="button"
                onClick={() => onToggleLayerVisibility(selectedLayer.id, !selectedLayer.visible)}
                className="inline-flex min-h-[24px] items-center rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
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
                className="inline-flex min-h-[24px] items-center rounded border border-rose-500/50 bg-rose-600/25 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-600/45 disabled:opacity-40"
              >
                Delete Object
              </button>
            )}
          </div>
        )}

        {activeTool !== 'select' && activeTool !== 'measure' && activeTool !== 'draw-floor' && (
          <div
            data-testid="viewport-tool-hint"
            className="pointer-events-none rounded-full border border-[#2EE6A6]/45 bg-[#15171C]/95 px-3 py-1 text-[11px] text-[#2EE6A6] shadow-lg backdrop-blur-md"
          >
            {activeTool === 'edit-3d'
              ? '3D Mesh Edit unlocked — click any building wall, floor, or truss to inspect or hide (press Esc to lock 3D again)'
              : activeTool === 'pick-target'
                ? 'Click any 3D wall or floor in the viewport to toggle it as a projection target'
                : activeTool === 'place-1click'
                  ? 'Click any wall or floor surface to place and aim projector inward'
                  : pendingMountPoint
                    ? 'Step 2/2: Click the target wall or floor to aim the mounted projector'
                    : 'Step 1/2: Click a ceiling/truss mount point in the 3D scene'}
          </div>
        )}

        <div
          role="toolbar"
          aria-label="3D viewport interaction tools"
          data-testid="viewport-tool-bar"
          className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-white/[0.09] bg-[#15171C]/92 px-2 py-1 text-[11px] shadow-2xl backdrop-blur-md"
        >
          {hasTransformableSelection && onGizmoModeChange && (
            <div
              data-testid="gizmo-mode-switcher"
              className="mr-1 flex items-center gap-0.5 border-r border-white/[0.08] pr-1.5"
            >
              {([
                ['translate', 'gizmo-mode-translate', 'Move (G)'],
                ['rotate', 'gizmo-mode-rotate', 'Rotate (R)'],
                ['aim', 'gizmo-mode-aim', 'Aim (T)'],
              ] as const).map(([gm, tid, lbl]) => (
                <button
                  key={gm}
                  type="button"
                  data-testid={tid}
                  aria-pressed={gizmoMode === gm}
                  onClick={() => onGizmoModeChange(gm)}
                  className={`inline-flex min-h-[26px] items-center rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                    gizmoMode === gm
                      ? 'bg-amber-500/25 text-[#FF7849] ring-1 ring-[#FF7849]/60'
                      : 'text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
          {([
            ['select', 'tool-select-btn', 'Projectors 🔒'],
            ['edit-3d', 'tool-edit-3d-btn', 'Edit 3D'],
            ['pick-target', 'tool-pick-target-btn', 'Pick Surface'],
            ['place-1click', 'tool-place-1click-btn', '1-Click PJ'],
            ['place-2click', 'tool-place-2click-btn', '2-Click Rig'],
          ] as const).map(([mode, tid, label]) => (
            <button
              key={mode}
              type="button"
              data-testid={tid}
              aria-pressed={activeTool === mode}
              onClick={() => onViewportToolChange?.(mode)}
              className={`inline-flex min-h-[26px] items-center whitespace-nowrap rounded-full px-2.5 py-0.5 font-medium transition ${
                activeTool === mode
                  ? 'bg-[#FF7849]/22 text-[#FF7849] ring-1 ring-[#FF7849]/55'
                  : 'text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]'
              }`}
            >
              {label}
            </button>
          ))}
          {onAddScaleFigure && project.workspaceMode !== 'simulate' && (
            <button
              type="button"
              data-testid="viewport-add-person-btn"
              onClick={() => onAddScaleFigure('adult')}
              title="Place a draggable 1.72m human scale figure onto the venue floor"
              className="inline-flex min-h-[26px] items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-1 text-[10px] font-medium text-[#2EE6A6] transition hover:border-[#2EE6A6]/50"
            >
              + Person
            </button>
          )}
          {(activeTool === 'place-1click' || activeTool === 'place-2click') && (
            <select
              aria-label="Projector model for 3D click placement"
              data-testid="viewport-place-spec-select"
              value={placeSpecId}
              onChange={(e) => onPlaceSpecIdChange?.(e.target.value)}
              className="ml-1 min-h-[26px] max-w-[165px] rounded-full border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-[10px] text-[#F5F6FA]"
            >
              {Object.values(PROJECTOR_CATALOG).map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.brand} {spec.model}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Compact Viewport Visual Mode + Brightness + Camera Fit Controls */}
      <div
        data-testid="viewport-visual-controls"
        className="pointer-events-auto absolute right-3 top-3 z-10 flex flex-wrap items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#15171C]/92 px-2.5 py-1 text-[11px] shadow-lg backdrop-blur-md"
      >
        <div className="flex overflow-hidden rounded-full border border-white/[0.08] bg-[#0C0D10]/80 p-0.5">
          {([
            ['studio', 'Studio'],
            ['original', 'Original'],
            ['simulation', 'Sim'],
          ] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              data-testid={`visual-mode-${m}`}
              aria-pressed={visualMode === m}
              onClick={() => onVisualModeChange?.(m)}
              className={`inline-flex min-h-[24px] items-center rounded-full px-2 py-0.5 font-medium transition ${
                visualMode === m
                  ? 'bg-[#FF7849]/22 text-[#FF7849]'
                  : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex min-h-[24px] items-center gap-1 pl-1 text-[#A6ABB8]" title="Viewport display brightness (does not affect physical lux calibration)">
          <span className="text-[10px] text-[#A6ABB8]">Light</span>
          <input
            type="range"
            aria-label="Viewport brightness"
            data-testid="viewport-brightness-slider"
            min={0.4}
            max={1.8}
            step={0.05}
            value={viewportBrightness}
            onChange={(e) => onViewportBrightnessChange?.(Number(e.target.value))}
            className="h-1 w-16 accent-[#2EE6A6]"
          />
        </label>
        <button
          type="button"
          data-testid="viewport-fit-btn"
          onClick={() => onFitCamera?.()}
          title="Fit venue to viewport"
          className="inline-flex min-h-[24px] items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 font-medium text-[#F5F6FA] transition hover:border-[#2EE6A6]/50 hover:text-[#2EE6A6]"
        >
          Fit
        </button>
        {onFocusSelected && (
          <button
            type="button"
            data-testid="viewport-focus-btn"
            onClick={() => onFocusSelected()}
            title="Focus selected projector, layer, or person (F)"
            className="inline-flex min-h-[24px] items-center rounded-full border border-white/[0.09] bg-[#1F222A] px-2.5 py-0.5 font-medium text-[#2EE6A6] transition hover:border-[#2EE6A6]/50"
          >
            Focus (F)
          </button>
        )}
      </div>

      {/* Fast Camera View Preset Strip (Drone, Top, Front, Side, Walk, Lens POV) */}
      {onCameraModeChange && (
        <div
          data-testid="viewport-camera-presets"
          className="pointer-events-auto absolute right-3 top-12 z-10 flex flex-wrap items-center gap-0.5 rounded-full border border-white/[0.09] bg-[#15171C]/92 p-1 text-[10px] shadow-lg backdrop-blur-md"
        >
          {([
            ['free-3d', 'Orbit [1]'],
            ['drone', 'Fly [V]'],
            ['top-ortho', 'Plan [2]'],
            ['front-ortho', 'Front [3]'],
            ['right-ortho', 'Right [4]'],
            ['left-ortho', 'Left [5]'],
            ['back-ortho', 'Back [6]'],
            ['walkthrough', 'Eye [8]'],
            ['lens-pov', 'Lens [P]'],
          ] as const).map(([camMode, lbl]) => (
            <button
              key={camMode}
              type="button"
              data-testid={`cam-preset-${camMode}`}
              aria-pressed={project.cameraMode === camMode}
              onClick={() => onCameraModeChange(camMode)}
              className={`inline-flex min-h-[24px] items-center rounded-full px-2 py-0.5 font-medium transition ${
                project.cameraMode === camMode
                  ? 'bg-cyan-500/20 text-[#2EE6A6] ring-1 ring-[#2EE6A6]/50'
                  : 'text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}

      {/* Drag & Drop 3D Overlay */}
      {dragOver && (
        <div
          data-testid="drop-3d-overlay"
          className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#FF7849] bg-[#15171C]/80 text-center backdrop-blur-sm"
        >
          <div className="text-sm font-semibold text-[#F5F6FA]">
            Drop 3D Model to Import Venue
          </div>
          <div className="mt-1 text-xs text-[#2EE6A6]">
            Supports .fbx · .glb · .gltf · .obj · .dxf (Y-up 1:1 m auto-scaled)
          </div>
        </div>
      )}

      {activeTool === 'draw-floor' && (
        <div className="pointer-events-none absolute left-3 top-12 z-20">
          <DrawFloorPanel
            venue={project.venue}
            datumY={resolveStageDatum(project).originM.y}
            disabled={project.workspaceMode === 'simulate'}
            onSetDrawnFloors={(rooms) => onSetDrawnFloors?.(rooms)}
            onExit={() => onViewportToolChange?.('select')}
          />
        </div>
      )}

      {/* 3D Import Status & Scale Confirmation Banner */}
      {importBanner && (
        <div
          data-testid="import-3d-banner"
          role="status"
          className={`pointer-events-auto absolute right-3 top-20 z-20 max-w-sm rounded-2xl border px-3 py-2 text-xs shadow-2xl backdrop-blur-md ${
            importBanner.status === 'error'
              ? 'border-[#FB7185]/50 bg-[#15171C]/95 text-[#FECDD3]'
              : importBanner.status === 'warning'
                ? 'border-[#FACC15]/50 bg-[#15171C]/95 text-[#FEF08A]'
                : 'border-[#2EE6A6]/45 bg-[#15171C]/95 text-[#F5F6FA]'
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
              aria-label="✕ Dismiss 3D import notice"
              onClick={importBanner.onDismiss}
              className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded px-1.5 py-0.5 text-[10px] opacity-80 hover:bg-white/10"
            >
              ✕
            </button>
          </div>
          {importBanner.status === 'success' && (importBanner.onAdjustScale || importBanner.onAdjustUpAxis) && (
            <div className="mt-2 space-y-1.5 border-t border-white/10 pt-1.5">
              {importBanner.onAdjustScale && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-slate-400">Unit:</span>
                  {([
                    [1, 'm'],
                    [0.01, 'cm'],
                    [0.001, 'mm'],
                  ] as const).map(([scaleVal, unitLabel]) => {
                    const active = Math.abs((importBanner.scaleFactor ?? 1) - scaleVal) < 0.0005;
                    return (
                      <button
                        key={unitLabel}
                        type="button"
                        aria-pressed={active}
                        onClick={() => importBanner.onAdjustScale?.(scaleVal, unitLabel)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          active
                            ? 'bg-cyan-500/30 text-cyan-200 ring-1 ring-cyan-400/50'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {unitLabel} ({scaleVal}×)
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {importBanner.onAdjustUpAxis && (
                  <>
                    <span className="text-[10px] text-slate-400">Up Axis:</span>
                    {(['Y', 'Z'] as const).map((axis) => {
                      const active = (importBanner.upAxis ?? 'Y') === axis;
                      return (
                        <button
                          key={axis}
                          type="button"
                          data-testid={`import-up-axis-${axis.toLowerCase()}`}
                          aria-pressed={active}
                          title={
                            axis === 'Z'
                              ? 'Rotate sideways Z-up CAD/Blender/3dsMax model to Y-up'
                              : 'Keep standard Y-up orientation'
                          }
                          onClick={() => importBanner.onAdjustUpAxis?.(axis)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            active
                              ? 'bg-emerald-500/30 text-emerald-200 ring-1 ring-emerald-400/50'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {axis}-up
                        </button>
                      );
                    })}
                  </>
                )}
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
            </div>
          )}
        </div>
      )}
    </div>
  );
};
