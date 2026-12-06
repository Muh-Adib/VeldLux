import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Grid, Line, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import {
  buildCalibrationSpec,
  createVenueReceiverMaterial,
  ensureDefaultMagicSplashMesh,
  evaluateSurfacePhotometrics,
  getVenueMeshBuffers,
  headForwardVector,
  measureHead,
  packProjectorsForGpu,
  resolveStageDatum,
  updateVenueReceiverUniforms,
  type CameraMode,
  type PackedProjectorGpuData,
  type ProjectorHead,
  type ScreenGroup,
  type StageFixture,
  type Vec3,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  createCalibrationTexture,
  createTechnicalPatternTexture,
} from '../lib/calibrationCanvas';
import ProjectionGizmo from './ProjectionGizmo';
import {
  getOrLoadMediaTexture,
  releaseUnusedMediaTextures,
  subscribeMediaTextureChanges,
} from '../lib/videoTexture';

export interface MeasurePoints {
  p1: Vec3 | null;
  p2: Vec3 | null;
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
}

const SHADOW_ATLAS_SIZE = 2048;
const SHADOW_TILE = 256; // 8x8 tiles = 64 projectors

const DEPTH_PACK_VERT = /* glsl */ `
varying float vClipZ;
varying float vClipW;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * normal);
  vec4 cp = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vClipZ = cp.z;
  vClipW = cp.w;
  gl_Position = cp;
}
`;

const DEPTH_PACK_FRAG = /* glsl */ `
precision highp float;
varying float vClipZ;
varying float vClipW;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
uniform int uClipCeilingLid;
uniform float uCeilingClipY;
void main() {
  if (uClipCeilingLid == 1 && vWorldPos.y > uCeilingClipY && abs(vWorldNorm.y) > 0.75) {
    discard;
  }
  float ndcZ = vClipZ / max(0.0001, vClipW);
  float d = clamp(0.5 * (ndcZ + 1.0), 0.0, 1.0);
  gl_FragColor = vec4(d, d, d, 1.0);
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
  measureMode,
  onPickSurfacePoint,
  contextEpoch,
}: {
  project: VeldLuxProject;
  showTrusses: boolean;
  showSoffits: boolean;
  measureMode: boolean;
  onPickSurfacePoint: (pt: Vec3) => void;
  contextEpoch: number;
}) {
  const { gl } = useThree();
  const [texTick, setTexTick] = useState(0);

  useEffect(() => {
    return subscribeMediaTextureChanges(() => {
      setTexTick((t) => t + 1);
    });
  }, []);

  ensureDefaultMagicSplashMesh(project.venue);
  const rawBuffers = getVenueMeshBuffers(project.venue.id) ?? [];

  // Build BufferGeometries for all registered Venue layers
  const layerGeometries = useMemo(() => {
    const map = new Map<string, THREE.BufferGeometry>();
    for (const buf of rawBuffers) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
      if (buf.indices) {
        geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
      }
      geo.computeBoundingSphere();
      map.set(buf.layerId, geo);
    }
    return map;
  }, [rawBuffers, project.venue.id, project.revision, contextEpoch]);

  useEffect(() => {
    return () => {
      for (const g of layerGeometries.values()) g.dispose();
    };
  }, [layerGeometries]);

  // Build per-ScreenGroup textures (1:1 Calibration Grid, Show Art, Tech Pattern,
  // or real looping MP4/WebM VideoTexture). `texTick` refreshes when async media-library:// resolves.
  const groupTextures = useMemo(() => {
    void texTick;
    return project.groups.slice(0, 8).map((g) => {
      if (g.mediaMode === 'custom-media' && g.mediaUrl) {
        return getOrLoadMediaTexture(
          g.mediaUrl,
          () => setTexTick((t) => t + 1),
          undefined,
          g.mediaKind,
        );
      }
      if (g.mediaMode === 'test-pattern') {
        return createTechnicalPatternTexture(g.name, g.color);
      }
      return createCalibrationTexture(buildCalibrationSpec(g));
    });
  }, [project.groups, contextEpoch, texTick]);

  // Release cached media textures & object URLs when no ScreenGroup references them anymore
  useEffect(() => {
    const activeUrls = new Set<string>();
    for (const g of project.groups) {
      if (g.mediaMode === 'custom-media' && g.mediaUrl) {
        activeUrls.add(g.mediaUrl);
      }
    }
    releaseUnusedMediaTextures(activeUrls);
  }, [project.groups, project.id]);

  useEffect(() => {
    return () => {
      releaseUnusedMediaTextures(new Set());
    };
  }, []);

  // Pack active projectors into GPU DataTextures
  const packedRef = useRef<PackedProjectorGpuData | undefined>(undefined);
  const packed = useMemo(() => {
    const next = packProjectorsForGpu(project, packedRef.current);
    packedRef.current = next;
    return next;
  }, [project, contextEpoch]);

  // 8x8 Depth Shadow Atlas RenderTarget (rendered cleanly on state change, not every idle frame!)
  const shadowAtlasRT = useMemo(() => {
    return new THREE.WebGLRenderTarget(SHADOW_ATLAS_SIZE, SHADOW_ATLAS_SIZE, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
  }, [contextEpoch]);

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
      },
    });

    const hasIsolated = project.venue.layers.some((l) => l.isolated);
    for (const layer of project.venue.layers) {
      // Overhead steel trusses are rigging mounts (projectors hang on drop brackets beneath them);
      // receiver walls, interior floors, KOL columns ('occluder'), and soffits cast physical shadows.
      if (layer.role === 'excluded' || layer.role === 'truss' || !layer.visible) continue;
      if (layer.id.includes('floor') || layer.id === 'layer-magic-splash1') continue;
      if (hasIsolated && !layer.isolated) continue;
      const geo = layerGeometries.get(layer.id);
      if (geo) {
        shadowScene.add(new THREE.Mesh(geo, depthMat));
      }
    }
    // Also add explicit soffit boxes into shadow caster scene
    const extraGeos: THREE.BufferGeometry[] = [];
    for (const s of project.venue.soffits) {
      const b = s.bounds;
      const bg = new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
      bg.translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      extraGeos.push(bg);
      shadowScene.add(new THREE.Mesh(bg, depthMat));
    }

    const cam = new THREE.Camera();
    cam.matrixAutoUpdate = false;

    const prevTarget = gl.getRenderTarget();
    const prevScissorTest = gl.getScissorTest();
    const prevClearColor = gl.getClearColor(new THREE.Color());
    const prevClearAlpha = gl.getClearAlpha();

    gl.setRenderTarget(shadowAtlasRT);
    gl.setScissorTest(false);
    gl.setClearColor(new THREE.Color(1, 1, 1), 1);
    gl.clear(true, true, false);
    gl.setScissorTest(true);

    for (let i = 0; i < packed.shadowMatrices.length; i++) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      const vx = col * SHADOW_TILE;
      const vy = row * SHADOW_TILE;
      gl.setViewport(vx, vy, SHADOW_TILE, SHADOW_TILE);
      gl.setScissor(vx, vy, SHADOW_TILE, SHADOW_TILE);
      gl.clear(true, true, false);

      cam.projectionMatrix.copy(packed.shadowMatrices[i]);
      cam.projectionMatrixInverse.copy(packed.shadowMatrices[i]).invert();
      gl.render(shadowScene, cam);
    }

    gl.setScissorTest(prevScissorTest);
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevClearColor, prevClearAlpha);
    const size = gl.getSize(new THREE.Vector2());
    gl.setViewport(0, 0, size.x, size.y);

    depthMat.dispose();
    for (const eg of extraGeos) eg.dispose();
  }, [
    gl,
    shadowAtlasRT,
    packed,
    layerGeometries,
    project.venue.layers,
    project.venue.soffits,
    showTrusses,
  ]);

  const wallReceiverMat = useMemo(
    () =>
      createVenueReceiverMaterial({
        packed,
        groupTextures,
        shadowAtlas: shadowAtlasRT.texture,
        project,
        isFloorLayer: false,
      }),
    [contextEpoch],
  );

  const floorReceiverMat = useMemo(
    () =>
      createVenueReceiverMaterial({
        packed,
        groupTextures,
        shadowAtlas: shadowAtlasRT.texture,
        project,
        isFloorLayer: true,
      }),
    [contextEpoch],
  );

  useEffect(() => {
    updateVenueReceiverUniforms(
      wallReceiverMat,
      packed,
      project,
      groupTextures,
      shadowAtlasRT.texture,
    );
    updateVenueReceiverUniforms(
      floorReceiverMat,
      packed,
      project,
      groupTextures,
      shadowAtlasRT.texture,
    );
    wallReceiverMat.wireframe = Boolean(project.wireframeOverlay);
    floorReceiverMat.wireframe = Boolean(project.wireframeOverlay);
  }, [
    wallReceiverMat,
    floorReceiverMat,
    packed,
    project,
    groupTextures,
    shadowAtlasRT,
    texTick,
  ]);

  const handleMeshClick = (e: ThreeEvent<MouseEvent>) => {
    if (!measureMode) return;
    e.stopPropagation();
    onPickSurfacePoint({ x: e.point.x, y: e.point.y, z: e.point.z });
  };

  const hasIsolated = project.venue.layers.some((l) => l.isolated);
  const renderedLayerIds = new Set<string>();

  return (
    <group name="venue-real-meshes">
      {project.venue.layers.map((layer) => {
        if (layer.role === 'excluded' || !layer.visible) return null;
        if (layer.role === 'truss' && !showTrusses) return null;
        if (hasIsolated && !layer.isolated && layer.id !== 'layer-interior-floor') return null;

        const geo = layerGeometries.get(layer.id);
        if (!geo) return null;
        renderedLayerIds.add(layer.id);

        if (layer.role === 'receiver') {
          const isFloor =
            layer.id.includes('floor') ||
            layer.bounds.max.y - layer.bounds.min.y < 0.25;
          return (
            <mesh
              key={layer.id}
              geometry={geo}
              material={isFloor ? floorReceiverMat : wallReceiverMat}
              onClick={handleMeshClick}
            />
          );
        }

        if (layer.role === 'truss') {
          return (
            <mesh key={layer.id} geometry={geo}>
              <meshStandardMaterial
                color="#475569"
                metalness={0.65}
                roughness={0.35}
                wireframe={Boolean(project.wireframeOverlay)}
              />
            </mesh>
          );
        }

        // Occluder columns (KOL1..KOL5 / Extruded Pillars) also receive projective shader!
        return (
          <mesh
            key={layer.id}
            geometry={geo}
            material={wallReceiverMat}
            onClick={handleMeshClick}
          />
        );
      })}

      {/* Render any synthesized auto-clipped floor buffer not yet listed in venue.layers */}
      {rawBuffers
        .filter((b) => !renderedLayerIds.has(b.layerId) && b.layerId === 'layer-interior-floor')
        .map((b) => {
          const geo = layerGeometries.get(b.layerId);
          if (!geo) return null;
          return (
            <mesh
              key={b.layerId}
              geometry={geo}
              material={floorReceiverMat}
              onClick={handleMeshClick}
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
  venueBounds,
  walkthroughProgress,
  onContextRestored,
}: {
  mode: CameraMode;
  venueBounds: VeldLuxProject['venue']['bounds'];
  walkthroughProgress: number;
  onContextRestored: () => void;
}) {
  const { gl, camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const cx = (venueBounds.min.x + venueBounds.max.x) / 2;
  const cz = (venueBounds.min.z + venueBounds.max.z) / 2;
  const isWahana = venueBounds.min.z < -40;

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
    return (
      <>
        <OrthographicCamera makeDefault position={[cx, 68, cz]} zoom={isWahana ? 11 : 24} near={0.1} far={300} />
        <OrbitControls makeDefault enableRotate={false} target={[cx, 0, cz]} />
      </>
    );
  }

  if (mode === 'section') {
    return (
      <>
        <OrthographicCamera makeDefault position={[cx + 55, 4, cz]} zoom={14} near={0.1} far={300} />
        <OrbitControls makeDefault target={[cx, 2.2, cz]} />
      </>
    );
  }

  if (mode === 'walkthrough') {
    return (
      <>
        <PerspectiveCamera makeDefault position={walkPos} fov={62} near={0.1} far={250} />
        <OrbitControls makeDefault target={walkTarget} enablePan={false} />
      </>
    );
  }

  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={isWahana ? [68, 34, -36] : [cx + 16, 14, cz + 18]}
        fov={46}
        near={0.1}
        far={500}
      />
      <OrbitControls makeDefault target={[cx, 1.5, cz]} />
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
}) => {
  const [contextEpoch, setContextEpoch] = useState(0);

  const groupMap = useMemo(
    () => new Map(project.groups.map((g) => [g.id, g])),
    [project.groups],
  );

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

  return (
    <div className={`relative h-full w-full bg-[#090d14] ${measureMode ? 'cursor-crosshair' : ''}`}>
      <Canvas
        dpr={renderQuality === 'standard' ? [1, 1.25] : [1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onPointerMissed={() => {
          if (!measureMode) onSelect(null);
        }}
      >
        <color attach="background" args={['#090d14']} />
        <ambientLight intensity={0.42 + project.layoutBrightness * 0.65} />
        <directionalLight position={[cx + 25, 45, cz + 35]} intensity={0.72} />

        <CameraRig
          mode={project.cameraMode}
          venueBounds={b}
          walkthroughProgress={walkthroughProgress}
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
          measureMode={measureMode}
          onPickSurfacePoint={onMeasurePoint}
          contextEpoch={contextEpoch}
        />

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

        <ProjectionGizmo
          project={project}
          selectedId={
            project.cameraMode === 'walkthrough' || project.workspaceMode === 'simulate'
              ? null
              : selectedId
          }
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
    </div>
  );
};
