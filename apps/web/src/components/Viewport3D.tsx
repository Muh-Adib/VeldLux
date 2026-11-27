import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import {
  buildCalibrationSpec,
  floorFootprintXZ,
  headForwardVector,
  measureHead,
  type CameraMode,
  type ProjectorHead,
  type ScreenGroup,
  type StageFixture,
  type VeldLuxProject,
} from '@veldlux/core';
import { createCalibrationTexture } from '../lib/calibrationCanvas';

interface Viewport3DProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  showBeams: boolean;
  showTrusses: boolean;
  showSoffits: boolean;
  walkthroughProgress: number; // 0..1 along visitor path
}

/**
 * Procedural architectural shell matching exact WAHANA_1.fbx meter coordinates
 * (Entrance -> Pool -> Main Hall -> Trapezoid -> L-Bend -> 20m Corridor)
 */
function WahanaArchitecture({
  showTrusses,
  showSoffits,
  trusses,
  soffits,
  brightness,
}: {
  showTrusses: boolean;
  showSoffits: boolean;
  trusses: VeldLuxProject['venue']['trusses'];
  soffits: VeldLuxProject['venue']['soffits'];
  brightness: number;
}) {
  const wallColor = useMemo(() => {
    const v = Math.round(32 + brightness * 42);
    return `rgb(${v}, ${v + 5}, ${v + 12})`;
  }, [brightness]);

  // Exact interior floor segments (Y = 0.075m)
  const floorRects: Array<[number, number, number, number]> = [
    [53.35, -55.0, 7.3, 4.4], // Sektor 1 Entrance
    [53.25, -60.0, 8.8, 6.2], // Sektor 2 Pool
    [48.85, -70.5, 16.4, 15.2], // Sektor 3A Main Hall
    [48.2, -86.0, 12.6, 16.4], // Sektor 3B Trapezoid
    [44.5, -99.0, 9.2, 10.6], // L-Bend Siku
    [30.5, -101.45, 22.0, 6.5], // Sektor 4-5 Corridor 20m
  ];

  // Key interior perimeter wall segments [cx, cz, w, d, rotY]
  const walls: Array<[number, number, number, number, number]> = [
    // Entrance left/right
    [49.6, -55.0, 0.25, 4.6, 0],
    [57.1, -55.0, 0.25, 4.6, 0],
    // Pool left/right
    [48.8, -60.2, 0.25, 6.2, 0],
    [57.8, -60.2, 0.25, 6.2, 0],
    // Main Hall left/right
    [40.6, -70.5, 0.25, 15.2, 0],
    [57.1, -70.5, 0.25, 15.2, 0],
    // Hall-to-Pool step wall (502mm)
    [44.7, -63.0, 8.2, 0.25, 0],
    // Trapezoid left/right angled walls
    [42.2, -86.5, 0.25, 16.5, -0.17],
    [54.6, -86.5, 0.25, 16.5, 0.22],
    // Bend outer angled wall (497mm - 507mm)
    [47.5, -99.5, 0.25, 9.8, 0.42],
    // Corridor North (right) & South (left) walls
    [32.0, -104.7, 25.0, 0.25, 0],
    [30.8, -98.2, 22.0, 0.25, 0],
    // Corridor Exit end wall
    [19.8, -101.45, 0.25, 6.5, 0],
  ];

  return (
    <group name="venue-architecture">
      {/* Floor slabs */}
      {floorRects.map(([cx, cz, w, d], i) => (
        <mesh key={`fl-${i}`} position={[cx, 0.04, cz]} receiveShadow>
          <boxGeometry args={[w, 0.08, d]} />
          <meshStandardMaterial color="#18202c" roughness={0.85} metalness={0.05} />
        </mesh>
      ))}

      {/* Perimeter walls (height 4.2m, open roof for studio rigging view) */}
      {walls.map(([cx, cz, w, d, ry], i) => (
        <mesh key={`wl-${i}`} position={[cx, 2.1, cz]} rotation={[0, ry, 0]} receiveShadow>
          <boxGeometry args={[w, 4.2, d]} />
          <meshStandardMaterial color={wallColor} roughness={0.8} metalness={0.08} />
        </mesh>
      ))}

      {/* Overhead Steel Roof Trusses (Group3) */}
      {showTrusses &&
        trusses.map((tr) => (
          <group key={tr.id} position={[tr.position.x, tr.yBottom + 0.14, tr.position.z]}>
            <mesh rotation={[0, tr.axis === 'z' ? Math.PI / 2 : 0, 0]}>
              <boxGeometry args={[tr.spanLength, 0.24, 0.2]} />
              <meshStandardMaterial color="#475569" metalness={0.65} roughness={0.35} />
            </mesh>
          </group>
        ))}

      {/* Low Soffit / Bridge Obstacles */}
      {showSoffits &&
        soffits.map((s) => {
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
              <meshStandardMaterial
                color="#f59e0b"
                transparent
                opacity={0.22}
                roughness={0.6}
                wireframe={false}
              />
            </mesh>
          );
        })}
    </group>
  );
}

function ProjectorVisual({
  head,
  group,
  selected,
  showBeam,
  texture,
  onSelect,
  venue,
}: {
  head: ProjectorHead;
  group?: ScreenGroup;
  selected: boolean;
  showBeam: boolean;
  texture: THREE.CanvasTexture | null;
  onSelect: () => void;
  venue: VeldLuxProject['venue'];
}) {
  const tel = useMemo(() => measureHead(head, venue), [head, venue]);
  const isNadir = head.mountMode === 'nadir';
  const color = group?.color ?? '#38bdf8';

  const fp = useMemo(() => (isNadir ? floorFootprintXZ(head) : null), [head, isNadir]);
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
      {/* Projector body */}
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
        <boxGeometry args={[0.42, 0.18, 0.48]} />
        <meshStandardMaterial
          color={selected ? '#22d3ee' : '#1e293b'}
          emissive={statusColor}
          emissiveIntensity={selected ? 0.55 : 0.18}
          metalness={0.5}
          roughness={0.4}
        />
      </mesh>

      {/* Floor projected tile (with 1:1 Calibration Grid or smooth tint + S-Curve opacity) */}
      {head.power && isNadir && fp && (
        <mesh
          position={[head.position.x, 0.095, head.position.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
        >
          <planeGeometry args={[fp.widthM, fp.heightM]} />
          <meshBasicMaterial
            map={group?.mediaMode === 'calibration-1to1' ? texture : null}
            color={group?.mediaMode === 'calibration-1to1' ? '#ffffff' : '#0284c7'}
            transparent
            opacity={group?.blendEnabled ? 0.78 : 0.92}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Wall projected tile */}
      {head.power && !isNadir && (
        <mesh
          position={[
            head.position.x + fwd.x * Math.min(tel.axialThrowM, 7.5),
            Math.max(1.8, head.position.y - 1.3),
            head.position.z + fwd.z * Math.min(tel.axialThrowM, 7.5),
          ]}
          rotation={[0, (head.yawDeg * Math.PI) / 180, 0]}
        >
          <planeGeometry args={[Math.min(tel.beamWidthM, 7.2), Math.min(tel.beamHeightM, 3.6)]} />
          <meshBasicMaterial
            map={group?.mediaMode === 'calibration-1to1' ? texture : null}
            color={group?.mediaMode === 'calibration-1to1' ? '#ffffff' : color}
            transparent
            opacity={0.72}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Optional subtle throw ray when selected or beam preview enabled */}
      {head.power && (selected || showBeam) && (
        <mesh
          position={[
            head.position.x + fwd.x * (tel.axialThrowM / 2),
            head.position.y + fwd.y * (tel.axialThrowM / 2),
            head.position.z + fwd.z * (tel.axialThrowM / 2),
          ]}
          rotation={
            isNadir
              ? [0, 0, 0]
              : [Math.PI / 2, 0, -(head.yawDeg * Math.PI) / 180]
          }
        >
          <cylinderGeometry args={[0.04, 0.22, Math.min(tel.axialThrowM, 8), 8, 1, true]} />
          <meshBasicMaterial
            color={statusColor}
            transparent
            opacity={selected ? 0.25 : 0.05}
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
          <meshStandardMaterial color="#334155" emissive={fixture.colorHex} emissiveIntensity={selected ? 0.7 : 0.25} />
        </mesh>
        <mesh position={[0, 1.0, -1.2]}>
          <sphereGeometry args={[1.9, 16, 12]} />
          <meshBasicMaterial color={fixture.colorHex} transparent opacity={0.14} depthWrite={false} />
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
        <coneGeometry args={[1.1, 2.8, 16, 1, true]} />
        <meshBasicMaterial
          color={fixture.colorHex}
          transparent
          opacity={0.16}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * Camera controller supporting independent Free 3D, Top Orthographic (never hijacked!),
 * Section, and 1.65m Eye-Level Walkthrough from Entrance -> Exit.
 */
function CameraRig({
  mode,
  walkthroughProgress,
}: {
  mode: CameraMode;
  walkthroughProgress: number;
}) {
  const { gl } = useThree();

  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onLost, false);
    return () => canvas.removeEventListener('webglcontextlost', onLost);
  }, [gl]);

  // Walkthrough spline: Entrance (53.3,-53) -> Hall (48.5,-72) -> Bend (44.5,-101) -> Exit (21,-101.4)
  const walkPos = useMemo((): [number, number, number] => {
    const t = Math.max(0, Math.min(1, walkthroughProgress));
    if (t < 0.65) {
      const k = t / 0.65;
      return [53.3 - k * 8.8, 1.65, -53.5 - k * 47.9];
    }
    const k = (t - 0.65) / 0.35;
    return [44.5 - k * 23.5, 1.65, -101.45];
  }, [walkthroughProgress]);

  const walkTarget = useMemo((): [number, number, number] => {
    const t = Math.min(1, walkthroughProgress + 0.08);
    if (t < 0.65) {
      const k = t / 0.65;
      return [53.3 - k * 8.8, 1.65, -53.5 - k * 47.9];
    }
    const k = (t - 0.65) / 0.35;
    return [44.5 - k * 23.5, 1.65, -101.45];
  }, [walkthroughProgress]);

  if (mode === 'top-ortho') {
    return (
      <>
        <OrthographicCamera makeDefault position={[40, 65, -79]} zoom={11} near={0.1} far={300} />
        <OrbitControls makeDefault enableRotate={false} target={[40, 0, -79]} />
      </>
    );
  }

  if (mode === 'section') {
    return (
      <>
        <OrthographicCamera makeDefault position={[95, 4, -79]} zoom={14} near={0.1} far={300} />
        <OrbitControls makeDefault target={[45, 2.5, -79]} />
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
      <PerspectiveCamera makeDefault position={[68, 34, -36]} fov={46} near={0.1} far={500} />
      <OrbitControls makeDefault target={[44, 1.5, -79]} />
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
  walkthroughProgress,
}) => {
  const groupTextures = useMemo(() => {
    const map = new Map<string, THREE.CanvasTexture>();
    for (const g of project.groups) {
      map.set(g.id, createCalibrationTexture(buildCalibrationSpec(g)));
    }
    return map;
  }, [project.groups]);

  useEffect(() => {
    return () => {
      for (const tex of groupTextures.values()) tex.dispose();
    };
  }, [groupTextures]);

  const groupMap = useMemo(
    () => new Map(project.groups.map((g) => [g.id, g])),
    [project.groups],
  );

  return (
    <div className="relative h-full w-full bg-[#090d14]">
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onPointerMissed={() => onSelect(null)}
      >
        <color attach="background" args={['#090d14']} />
        <ambientLight intensity={0.45 + project.layoutBrightness * 0.7} />
        <directionalLight position={[65, 45, -40]} intensity={0.75} />

        <CameraRig mode={project.cameraMode} walkthroughProgress={walkthroughProgress} />

        <Grid
          position={[40, 0.01, -79]}
          args={[120, 120]}
          cellSize={2}
          sectionSize={10}
          cellColor="#1e293b"
          sectionColor="#334155"
          fadeDistance={140}
        />

        <WahanaArchitecture
          showTrusses={showTrusses}
          showSoffits={showSoffits}
          trusses={project.venue.trusses}
          soffits={project.venue.soffits}
          brightness={project.layoutBrightness}
        />

        {project.projectors.map((head) => (
          <ProjectorVisual
            key={head.id}
            head={head}
            group={groupMap.get(head.groupId)}
            selected={selectedId === head.id}
            showBeam={showBeams}
            texture={groupTextures.get(head.groupId) ?? null}
            onSelect={() => onSelect(head.id)}
            venue={project.venue}
          />
        ))}

        {project.fixtures.map((fx) => (
          <StageFixtureVisual
            key={fx.id}
            fixture={fx}
            selected={selectedId === fx.id}
            onSelect={() => onSelect(fx.id)}
          />
        ))}
      </Canvas>
    </div>
  );
};
