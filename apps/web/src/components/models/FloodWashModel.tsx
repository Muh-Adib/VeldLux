import React, { useMemo } from 'react';
import {
  BeamCone,
  FINISH,
  boxGeo,
  cylGeo,
  emitterMat,
  housingMat,
  mergedDiscs,
  noRaycast,
  selectHandler,
  stdMat,
  type FixtureModelProps,
} from './shared';
import { YokeRig, useBeamLength } from './YokeRig';

/**
 * IP65 architectural flood / wash: flat rectangular housing with a gridded LED front,
 * cooling fins on the back, U-bracket with tilt knobs and a floor/wall mounting plate.
 * W × H = front face, D = housing depth (along the beam).
 */
export function FloodWashModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  const on = fixture.power;
  const beamLen = useBeamLength(fixture.position, fixture.target);
  const back = d * 0.6;
  const front = d * 0.4;
  const plateY = -(back + 0.05);
  const leds = useMemo(() => {
    const cols = Math.max(3, Math.round(w / 0.05));
    const rows = Math.max(2, Math.round(h / 0.05));
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++)
        pts.push([-w * 0.42 + ((i + 0.5) * w * 0.84) / cols, -h * 0.4 + ((j + 0.5) * h * 0.8) / rows]);
    return mergedDiscs(`flood-led:${w}:${h}`, Math.min(w / cols, h / rows) * 0.3, pts, 0, 10);
  }, [w, h]);
  const fins = useMemo(() => {
    const n = Math.max(4, Math.round(w / 0.03));
    return Array.from({ length: n }, (_, i) => -w * 0.44 + (i * w * 0.88) / (n - 1));
  }, [w]);
  const bracket = stdMat({ color: FINISH.body, metalness: 0.55, roughness: 0.45 });
  return (
    <group position={[fixture.position.x, fixture.position.y, fixture.position.z]} onClick={selectHandler(onSelect)}>
      <YokeRig
        position={fixture.position}
        target={fixture.target}
        yoke={
          <group>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * (w / 2 + 0.012), plateY / 2, 0]} geometry={boxGeo(0.008, -plateY, h * 0.3)} material={bracket} />
            ))}
            <mesh position={[0, plateY, 0]} geometry={boxGeo(w + 0.03, 0.01, h * 0.3)} material={bracket} />
            <mesh raycast={noRaycast} position={[0, plateY - 0.01, 0]} geometry={boxGeo(w * 0.5, 0.008, h * 0.45)} material={stdMat({ color: FINISH.alloy, metalness: 0.85, roughness: 0.3 })} />
          </group>
        }
        head={
          <group>
            {/* Housing: X = width, Y = depth (beam), Z = height */}
            <mesh position={[0, (front - back) / 2, 0]} geometry={boxGeo(w, d, h)} material={housingMat(selected)} />
            {fins.map((x) => (
              <mesh key={x} raycast={noRaycast} position={[x, -back - 0.012, 0]} geometry={boxGeo(0.004, 0.024, h * 0.86)} material={stdMat({ color: FINISH.body, metalness: 0.6, roughness: 0.5 })} />
            ))}
            <group position={[0, front + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <mesh raycast={noRaycast} geometry={boxGeo(w * 0.92, h * 0.88, 0.002)} material={stdMat({ color: FINISH.glass, roughness: 0.1, metalness: 0.3 })} />
              <mesh raycast={noRaycast} position={[0, 0, 0.002]} geometry={leds} material={emitterMat(on, fixture.colorHex)} />
            </group>
            {[-1, 1].map((s) => (
              <mesh key={`k${s}`} raycast={noRaycast} position={[s * (w / 2 + 0.03), 0, 0]} rotation={[0, 0, Math.PI / 2]} geometry={cylGeo(0.02, 0.02, 0.026, 12)} material={stdMat({ color: FINISH.rubber, roughness: 0.8 })} />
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
