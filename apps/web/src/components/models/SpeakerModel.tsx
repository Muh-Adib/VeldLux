import React, { useMemo } from 'react';
import * as THREE from 'three';
import { computeFaceTargetYawPitch } from '@veldlux/core';
import {
  BeamCone,
  FINISH,
  boxGeo,
  cachedGeometry,
  cylGeo,
  housingMat,
  noRaycast,
  selectHandler,
  stdMat,
  torusGeo,
  type FixtureModelProps,
} from './shared';

/** Box whose back (+Z) face is narrowed to `backScale` of the width: a trapezoidal PA cabinet. */
function trapezoidGeo(w: number, h: number, d: number, backScale: number) {
  return cachedGeometry(`trap:${w}:${h}:${d}:${backScale}`, () => {
    const g = new THREE.BoxGeometry(w, h, d);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) > 0) pos.setX(i, pos.getX(i) * backScale);
    }
    g.computeVertexNormals();
    return g;
  });
}

/**
 * Loudspeaker: cabinet faces the target (front = −Z, yaw + pitch, no roll).
 * - `speaker`: trapezoidal point-source PA box, perforated grill, waveguide, top handle, pole cup,
 *   U-yoke + flybar when flown (≥ 2.5 m).
 * - `subwoofer`: rectangular box with large port slots.
 * - `wall-speaker`: small install box with a wall bracket behind.
 */
export function SpeakerModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d, family } = dims;
  const aim = useMemo(
    () => computeFaceTargetYawPitch(fixture.position, fixture.target),
    [fixture.position.x, fixture.position.y, fixture.position.z, fixture.target.x, fixture.target.y, fixture.target.z],
  );
  const flown = family === 'speaker' && fixture.position.y >= 2.5;
  const cover = Math.min(140, Math.max(20, fixture.coverageAngleDeg ?? fixture.beamAngleDeg ?? 90));
  const coneLen = useMemo(() => {
    const dist = Math.hypot(
      fixture.target.x - fixture.position.x,
      fixture.target.y - fixture.position.y,
      fixture.target.z - fixture.position.z,
    );
    return Math.max(0.8, Math.min(4.5, dist));
  }, [fixture.position.x, fixture.position.y, fixture.position.z, fixture.target.x, fixture.target.y, fixture.target.z]);

  const body =
    family === 'speaker' ? trapezoidGeo(w, h, d, 0.62) : boxGeo(w, h, d);
  const grill = stdMat({ color: FINISH.grill, metalness: 0.5, roughness: 0.7 });
  const dark = stdMat({ color: FINISH.rubber, roughness: 0.85 });
  const metal = stdMat({ color: FINISH.alloy, metalness: 0.85, roughness: 0.3 });
  const accent = selected ? '#FF7849' : '#2EE6A6';

  return (
    <group
      position={[fixture.position.x, fixture.position.y, fixture.position.z]}
      rotation={[aim.pitchRad, aim.yawRad, 0, 'YXZ']}
      onClick={selectHandler(onSelect)}
    >
      <mesh geometry={body} material={housingMat(selected)} />
      {/* Front grill (slightly proud of the baffle) */}
      <mesh raycast={noRaycast} position={[0, 0, -d / 2 - 0.003]} geometry={boxGeo(w * 0.94, h * 0.94, 0.006)} material={grill} />
      {family === 'speaker' && (
        <>
          {/* Woofer surround + HF waveguide visible through the grill */}
          <mesh raycast={noRaycast} position={[0, -h * 0.14, -d / 2 - 0.007]} geometry={torusGeo(w * 0.38, w * 0.025)} material={dark} />
          <mesh raycast={noRaycast} position={[0, h * 0.3, -d / 2 - 0.007]} geometry={boxGeo(w * 0.5, h * 0.16, 0.004)} material={dark} />
          {/* Top handle + logo strip + pole cup */}
          <mesh raycast={noRaycast} position={[0, h / 2 + 0.01, 0]} rotation={[0, Math.PI / 2, 0]} geometry={torusGeo(Math.min(d * 0.25, 0.08), 0.01, Math.PI)} material={dark} />
          <mesh raycast={noRaycast} position={[0, h * 0.44, -d / 2 - 0.008]} geometry={boxGeo(w * 0.24, h * 0.025, 0.002)} material={stdMat({ color: accent, emissive: accent, emissiveIntensity: 0.6 })} />
          {!flown && (
            <mesh raycast={noRaycast} position={[0, -h / 2 - 0.03, d * 0.05]} geometry={cylGeo(0.019, 0.019, 0.06, 12)} material={metal} />
          )}
        </>
      )}
      {family === 'subwoofer' &&
        [-1, 1].map((s) => (
          <mesh key={s} raycast={noRaycast} position={[s * w * 0.3, -h * 0.38, -d / 2 - 0.007]} geometry={boxGeo(w * 0.22, h * 0.06, 0.004)} material={dark} />
        ))}
      {family === 'wall-speaker' && (
        <group position={[0, 0, d / 2]}>
          <mesh raycast={noRaycast} position={[0, 0, 0.02]} geometry={boxGeo(0.02, h * 0.6, 0.04)} material={metal} />
          <mesh raycast={noRaycast} position={[0, 0, 0.045]} geometry={boxGeo(w * 0.7, h * 0.7, 0.006)} material={metal} />
        </group>
      )}
      {flown && (
        /* U-yoke around the cabinet + flybar with a pipe clamp */
        <group>
          {[-1, 1].map((s) => (
            <mesh key={s} raycast={noRaycast} position={[s * (w / 2 + 0.015), h * 0.28, 0]} geometry={boxGeo(0.01, h * 0.56 + 0.06, 0.05)} material={metal} />
          ))}
          <mesh raycast={noRaycast} position={[0, h / 2 + 0.06, 0]} geometry={boxGeo(w + 0.04, 0.012, 0.05)} material={metal} />
          <mesh raycast={noRaycast} position={[0, h / 2 + 0.1, 0]} geometry={boxGeo(0.06, 0.06, 0.06)} material={metal} />
        </group>
      )}
      {fixture.power && (
        <group rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -d / 2]}>
          <BeamCone lengthM={coneLen} beamAngleDeg={cover} color={accent} opacity={0.12} />
        </group>
      )}
    </group>
  );
}
