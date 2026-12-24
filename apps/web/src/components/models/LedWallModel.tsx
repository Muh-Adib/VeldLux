import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  computeFaceTargetYawPitch,
  computeLedWallModelLayout,
  type LedWallGroup,
  type LedWallModelLayout,
} from '@veldlux/core';
import { FINISH, SELECT_EMISSIVE, boxGeo, cachedGeometry, noRaycast, selectHandler, stdMat, type FixtureModelProps } from './shared';

/** Module seams (2×2 modules per cabinet), drawn once and shared by all faces. */
let faceTexture: THREE.CanvasTexture | null = null;
function ledFaceTexture(): THREE.Texture | undefined {
  if (faceTexture) return faceTexture;
  if (typeof document === 'undefined') return undefined;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(63, 0, 2, 128);
  ctx.fillRect(0, 63, 128, 2);
  faceTexture = new THREE.CanvasTexture(c);
  faceTexture.colorSpace = THREE.SRGBColorSpace;
  faceTexture.anisotropy = 4;
  return faceTexture;
}

const SINGLE_PART: Array<[number, number]> = [[0, 0]];

/** One InstancedMesh per cabinet part: frame, LED face, receiving card, connector pair. */
function CabinetInstances({
  layout,
  geometry,
  material,
  offset,
  perCabinet = SINGLE_PART,
  pickable,
}: {
  layout: LedWallModelLayout;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  offset: [number, number, number];
  perCabinet?: Array<[number, number]>;
  pickable?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = layout.centers.length * perCabinet.length;
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    let i = 0;
    for (const c of layout.centers) {
      for (const [px, py] of perCabinet) {
        m.makeTranslation(c.x + offset[0] + px, c.y + offset[1] + py, offset[2]);
        mesh.setMatrixAt(i++, m);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    // Re-run when R3F rebuilds the mesh (new geometry/count) so instances never collapse to the origin.
  }, [layout, offset[0], offset[1], offset[2], perCabinet, geometry, count]);
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, undefined, count]}
      material={material}
      key={`${count}:${geometry.uuid}`}
      raycast={pickable ? undefined : noRaycast}
      frustumCulled={false}
    />
  );
}

/**
 * Cabinet grid in wall-local space (origin bottom-center, +Y up, LED face toward +Z).
 * Cabinet W×H from `cabinetSizeMm`; depth from `dimensionsMm.d` or a 90 mm estimate.
 */
function CabinetGrid({ layout, on, selected, colorHex }: { layout: LedWallModelLayout; on: boolean; selected: boolean; colorHex: string }) {
  const { cabinetWM: cw, cabinetHM: ch, cabinetDM: cd } = layout;
  const gap = Math.min(0.004, cw * 0.01);
  const frameGeo = boxGeo(cw - gap, ch - gap, cd);
  const faceGeo = cachedGeometry(`ledface:${cw}:${ch}`, () => new THREE.PlaneGeometry(cw - gap * 2.5, ch - gap * 2.5));
  const cardGeo = boxGeo(cw * 0.42, ch * 0.28, 0.03);
  const connGeo = cachedGeometry('ledconn', () => new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10).rotateX(Math.PI / 2));
  const map = ledFaceTexture();
  const faceMat = on
    ? stdMat({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.55, roughness: 0.4, metalness: 0, map })
    : stdMat({ color: '#121418', roughness: 0.35, metalness: 0.1, map });
  const frameMat = stdMat({
    color: FINISH.body,
    metalness: 0.6,
    roughness: 0.45,
    emissive: selected ? SELECT_EMISSIVE : '#000000',
    emissiveIntensity: selected ? 0.3 : 0,
  });
  const connectors = useMemo<Array<[number, number]>>(() => [[-cw * 0.3, -ch * 0.32], [cw * 0.3, -ch * 0.32]], [cw, ch]);
  return (
    <group>
      <CabinetInstances layout={layout} geometry={frameGeo} material={frameMat} offset={[0, 0, 0]} pickable />
      <CabinetInstances layout={layout} geometry={faceGeo} material={faceMat} offset={[0, 0, cd / 2 + 0.004]} />
      <CabinetInstances layout={layout} geometry={cardGeo} material={stdMat({ color: FINISH.bodyLight, metalness: 0.5, roughness: 0.5 })} offset={[0, ch * 0.05, -cd / 2 - 0.015]} />
      <CabinetInstances layout={layout} geometry={connGeo} material={stdMat({ color: '#2A6FDB', metalness: 0.3, roughness: 0.5 })} offset={[0, 0, -cd / 2 - 0.015]} perCabinet={connectors} />
    </group>
  );
}

/** LED wall group (`project.ledWalls`): origin = bottom-center at floor, yaw = `rotationDeg`. */
export function LedWallModel({
  wall,
  selected,
  onSelect,
}: {
  wall: LedWallGroup;
  selected: boolean;
  onSelect: () => void;
}) {
  const layout = useMemo(
    () => computeLedWallModelLayout(wall),
    [wall.cols, wall.rows, wall.specId],
  );
  return (
    <group
      name={`led-wall-${wall.id}`}
      position={[wall.origin.x, wall.origin.y, wall.origin.z]}
      rotation={[0, (wall.rotationDeg * Math.PI) / 180, 0]}
      onClick={selectHandler(onSelect)}
    >
      <CabinetGrid layout={layout} on={wall.power !== false} selected={selected} colorHex="#3B82F6" />
      {/* Ground-stack feet / bumper at the bottom row */}
      <mesh raycast={noRaycast} position={[0, -0.02, 0]} geometry={boxGeo(layout.widthM + 0.04, 0.04, layout.cabinetDM + 0.3)} material={stdMat({ color: FINISH.metal, metalness: 0.7, roughness: 0.4 })} />
    </group>
  );
}

/** Legacy `led-panel` / `led-board` fixtures: panelSize tiled with ~500 mm cabinets, centered on position. */
export function LedPanelModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const layout = useMemo<LedWallModelLayout>(() => {
    const cols = Math.max(1, Math.round(dims.wM / 0.5));
    const rows = Math.max(1, Math.round(dims.hM / 0.5));
    const base = computeLedWallModelLayout({ cols, rows, specId: '' });
    const cw = dims.wM / cols;
    const ch = dims.hM / rows;
    return {
      ...base,
      cabinetWM: cw,
      cabinetHM: ch,
      cabinetDM: dims.dM,
      widthM: dims.wM,
      heightM: dims.hM,
      centers: base.centers.map((_, i) => ({ x: -dims.wM / 2 + ((i % cols) + 0.5) * cw, y: (Math.floor(i / cols) + 0.5) * ch })),
    };
  }, [dims.wM, dims.hM, dims.dM]);
  const yaw = useMemo(
    () => computeFaceTargetYawPitch(fixture.position, fixture.target).yawRad + Math.PI,
    [fixture.position.x, fixture.position.z, fixture.target.x, fixture.target.z, fixture.position.y, fixture.target.y],
  );
  return (
    <group
      position={[fixture.position.x, fixture.position.y, fixture.position.z]}
      rotation={[0, yaw, 0]}
      onClick={selectHandler(onSelect)}
    >
      <group position={[0, -dims.hM / 2, 0]}>
        <CabinetGrid layout={layout} on={fixture.power} selected={selected} colorHex={fixture.colorHex} />
      </group>
    </group>
  );
}
