import React, { useMemo } from 'react';
import { computeFaceTargetYawPitch } from '@veldlux/core';
import {
  FINISH,
  basicMat,
  boxGeo,
  cylGeo,
  housingMat,
  mergedBoxes,
  noRaycast,
  selectHandler,
  sphereGeo,
  stdMat,
  torusGeo,
  type FixtureModelProps,
  type PartBox,
} from './shared';

/**
 * Fog / haze machine: neutral grey box on rubber feet, carry handle on top, front nozzle
 * (−Z, yawed toward the target), side vents, rear control panel and fluid canister.
 * W × H × D from the datasheet when known (Look Unique 2.1: 250 × 250 × 470 mm).
 */
export function FogMachineModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  const yaw = useMemo(
    () => computeFaceTargetYawPitch(fixture.position, fixture.target).yawRad,
    [fixture.position.x, fixture.position.y, fixture.position.z, fixture.target.x, fixture.target.y, fixture.target.z],
  );
  const vents = useMemo(() => {
    const parts: PartBox[] = [];
    for (let i = 0; i < 7; i++) {
      for (const s of [-1, 1]) parts.push([0.003, h * 0.04, d * 0.4, s * (w / 2 + 0.001), -h * 0.2 + i * h * 0.07, -d * 0.05]);
    }
    return mergedBoxes(`fog-vents:${w}:${h}:${d}`, parts);
  }, [w, h, d]);
  const on = fixture.power;
  const nozzleR = Math.min(w, h) * 0.09;
  return (
    <group
      position={[fixture.position.x, fixture.position.y, fixture.position.z]}
      rotation={[0, yaw, 0]}
      onClick={selectHandler(onSelect)}
    >
      <mesh geometry={boxGeo(w, h, d)} material={housingMat(selected, FINISH.neutralMachine)} />
      <mesh raycast={noRaycast} geometry={vents} material={stdMat({ color: FINISH.rubber, roughness: 0.9 })} />
      {/* Carry handle */}
      <mesh raycast={noRaycast} position={[0, h / 2, 0]} geometry={torusGeo(Math.min(d * 0.3, 0.14), 0.01, Math.PI)} rotation={[0, Math.PI / 2, 0]} material={stdMat({ color: FINISH.rubber, roughness: 0.7 })} />
      {/* Front nozzle + outlet bezel */}
      <mesh raycast={noRaycast} position={[0, h * 0.12, -d / 2 - 0.02]} rotation={[Math.PI / 2, 0, 0]} geometry={cylGeo(nozzleR, nozzleR * 1.3, 0.04, 16)} material={stdMat({ color: FINISH.alloy, metalness: 0.85, roughness: 0.3 })} />
      <mesh raycast={noRaycast} position={[0, h * 0.12, -d / 2 - 0.041]} rotation={[0, Math.PI, 0]} geometry={cylGeo(nozzleR * 0.6, nozzleR * 0.6, 0.001, 16)} material={basicMat('#0B0C0E')} />
      {/* Rear control panel with status LED + display */}
      <mesh raycast={noRaycast} position={[0, h * 0.1, d / 2 + 0.001]} geometry={boxGeo(w * 0.6, h * 0.3, 0.003)} material={stdMat({ color: FINISH.grill, roughness: 0.8 })} />
      <mesh raycast={noRaycast} position={[-w * 0.12, h * 0.14, d / 2 + 0.004]} geometry={boxGeo(w * 0.22, h * 0.08, 0.002)} material={basicMat(on ? '#2EE6A6' : '#1F222A')} />
      <mesh raycast={noRaycast} position={[w * 0.18, h * 0.14, d / 2 + 0.004]} geometry={sphereGeo(0.006, 8)} material={basicMat(on ? '#FACC15' : '#334155')} />
      {/* Fluid canister on the side */}
      <mesh raycast={noRaycast} position={[w / 2 + w * 0.14, -h * 0.18, d * 0.18]} geometry={boxGeo(w * 0.26, h * 0.6, d * 0.32)} material={stdMat({ color: '#D9DCE2', roughness: 0.6, transparent: true, opacity: 0.75 })} />
      {/* Rubber feet */}
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} raycast={noRaycast} position={[sx * (w / 2 - 0.03), -h / 2 - 0.008, sz * (d / 2 - 0.04)]} geometry={cylGeo(0.018, 0.02, 0.016, 10)} material={stdMat({ color: FINISH.rubber, roughness: 0.95 })} />
        )),
      )}
      {/* Haze plume in front of the nozzle (visual only) */}
      {on && (
        <mesh raycast={noRaycast} position={[0, h * 0.3, -d / 2 - 0.75]} scale={[1, 0.6, 1.8]} geometry={sphereGeo(0.4, 16)} material={basicMat(fixture.colorHex, 0.07)} />
      )}
    </group>
  );
}
