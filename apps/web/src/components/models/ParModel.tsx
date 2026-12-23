import React, { useMemo } from 'react';
import { isHungFixture } from '@veldlux/core';
import {
  BeamCone,
  FINISH,
  boxGeo,
  circleGeo,
  cylGeo,
  emitterMat,
  housingMat,
  ledArrayCenters,
  mergedDiscs,
  noRaycast,
  selectHandler,
  stdMat,
  torusGeo,
  type FixtureModelProps,
} from './shared';
import { YokeRig, useBeamLength } from './YokeRig';

/**
 * LED PAR: cylindrical can on a U-yoke with tilt lock knobs, optional C-clamp when hung,
 * and a front lens with an LED emitter array. W = yoke span, H = can height, D = can depth.
 */
export function ParModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, dM: d } = dims;
  const rc = w * 0.4;
  const armGap = 0.012;
  const armT = Math.max(0.006, w * 0.03);
  const armX = rc + armGap + armT / 2;
  const back = d * 0.55;
  const front = d * 0.45;
  const barY = -(back + 0.03);
  const on = fixture.power;
  const hung = isHungFixture(fixture.position);
  const beamLen = useBeamLength(fixture.position, fixture.target);

  const leds = useMemo(() => {
    const pitch = Math.max(0.012, rc * 0.36);
    return mergedDiscs(`par-led:${rc}`, pitch * 0.34, ledArrayCenters(rc * 0.88, pitch), 0, 10);
  }, [rc]);

  const yokeMat = stdMat({ color: FINISH.body, metalness: 0.55, roughness: 0.45 });
  return (
    <group position={[fixture.position.x, fixture.position.y, fixture.position.z]} onClick={selectHandler(onSelect)}>
      <YokeRig
        position={fixture.position}
        target={fixture.target}
        yoke={
          <group>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * armX, barY / 2, 0]} geometry={boxGeo(armT, -barY, rc * 0.5)} material={yokeMat} />
            ))}
            <mesh position={[0, barY, 0]} geometry={boxGeo(armX * 2 + armT, armT * 1.4, rc * 0.5)} material={yokeMat} />
            {hung && (
              /* C-clamp on the yoke bar (points up to the pipe when hung) */
              <group position={[0, barY - 0.03, 0]}>
                <mesh raycast={noRaycast} geometry={boxGeo(0.05, 0.05, 0.06)} material={stdMat({ color: FINISH.alloy, metalness: 0.85, roughness: 0.3 })} />
                <mesh raycast={noRaycast} position={[0, -0.045, 0]} rotation={[0, Math.PI / 2, 0]} geometry={torusGeo(0.03, 0.007, Math.PI)} material={stdMat({ color: FINISH.alloy, metalness: 0.85, roughness: 0.3 })} />
              </group>
            )}
          </group>
        }
        head={
          <group>
            {/* Can body (beam along +Y) */}
            <mesh position={[0, (front - back) / 2, 0]} geometry={cylGeo(rc, rc * 0.92, d, 28)} material={housingMat(selected)} />
            {/* Rear cooling fins ring + front bezel */}
            <mesh raycast={noRaycast} position={[0, -back + 0.01, 0]} geometry={cylGeo(rc * 0.94, rc * 0.94, 0.02, 28)} material={stdMat({ color: FINISH.rubber, roughness: 0.9 })} />
            <mesh raycast={noRaycast} position={[0, front, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={torusGeo(rc * 0.97, rc * 0.05)} material={stdMat({ color: FINISH.metal, metalness: 0.7, roughness: 0.35 })} />
            <group position={[0, front + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <mesh raycast={noRaycast} geometry={circleGeo(rc * 0.94, 28)} material={stdMat({ color: FINISH.glass, roughness: 0.15, metalness: 0.3 })} />
              <mesh raycast={noRaycast} position={[0, 0, 0.002]} geometry={leds} material={emitterMat(on, fixture.colorHex)} />
            </group>
            {/* Tilt lock knobs on the pivot axis */}
            {[-1, 1].map((s) => (
              <mesh
                key={`k${s}`}
                raycast={noRaycast}
                position={[s * (armX + armT / 2 + 0.012), 0, 0]}
                rotation={[0, 0, Math.PI / 2]}
                geometry={cylGeo(0.018, 0.018, 0.024, 12)}
                material={stdMat({ color: FINISH.rubber, roughness: 0.8 })}
              />
            ))}
            {on && (
              <group rotation={[Math.PI, 0, 0]} position={[0, front, 0]}>
                <BeamCone lengthM={beamLen} beamAngleDeg={fixture.beamAngleDeg} color={fixture.colorHex} />
              </group>
            )}
          </group>
        }
      />
    </group>
  );
}
