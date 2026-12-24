import React, { useMemo } from 'react';
import { LIGHTING_CATALOG, isHungFixture } from '@veldlux/core';
import {
  BeamCone,
  FINISH,
  basicMat,
  boxGeo,
  circleGeo,
  cylGeo,
  emitterMat,
  housingMat,
  ledArrayCenters,
  mergedDiscs,
  noRaycast,
  selectHandler,
  sphereGeo,
  stdMat,
  torusGeo,
  type FixtureModelProps,
} from './shared';
import { YokeRig, useBeamLength } from './YokeRig';

/**
 * Moving head: fixed base (display, handles, omega brackets when hung), yoke that pans,
 * head that tilts toward `fixture.target`. Wash/beam heads show an LED lens array,
 * spot heads a single front lens. W = yoke width, H = overall height, D = base depth.
 */
export function MovingHeadModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  const pivotH = h * 0.58;
  const baseH = h * 0.2;
  const baseTop = -pivotH + baseH;
  const rh = Math.min(w * 0.32, (h - pivotH) * 0.9);
  const lh = rh * 1.6;
  const front = lh * 0.55;
  const armT = Math.max(0.012, w * 0.07);
  const armX = rh + 0.014 + armT / 2;
  const on = fixture.power;
  const hung = isHungFixture(fixture.position);
  const beamLen = useBeamLength(fixture.position, fixture.target, 8);
  const model = (fixture.specId && LIGHTING_CATALOG[fixture.specId]?.model) || '';
  const arrayLens = /wash|ledbeam|\d+\s*x\s*\d+\s*W/i.test(model) || fixture.beamAngleDeg >= 20;

  const leds = useMemo(() => {
    const pitch = Math.max(0.016, rh * (/ledbeam/i.test(model) ? 0.62 : 0.4));
    return mergedDiscs(`mh-led:${rh}:${pitch}`, pitch * 0.42, ledArrayCenters(rh * 0.86, pitch), 0, 14);
  }, [rh, model]);

  const shell = housingMat(selected);
  const dark = stdMat({ color: FINISH.rubber, roughness: 0.85 });
  return (
    <group position={[fixture.position.x, fixture.position.y, fixture.position.z]} onClick={selectHandler(onSelect)}>
      <YokeRig
        position={fixture.position}
        target={fixture.target}
        base={
          <group position={[0, -pivotH + baseH / 2, 0]}>
            <mesh geometry={boxGeo(w * 0.92, baseH, d)} material={shell} />
            <mesh raycast={noRaycast} position={[0, baseH * 0.1, d / 2 + 0.001]} geometry={boxGeo(w * 0.28, baseH * 0.35, 0.002)} material={basicMat(on ? '#2EE6A6' : '#1F222A')} />
            {[-1, 1].map((s) => (
              <mesh key={s} raycast={noRaycast} position={[s * (w * 0.46 + 0.004), 0, 0]} rotation={[0, Math.PI / 2, 0]} geometry={torusGeo(baseH * 0.28, 0.006, Math.PI)} material={dark} />
            ))}
            {hung &&
              [-1, 1].map((s) => (
                <mesh key={`o${s}`} raycast={noRaycast} position={[0, -baseH / 2 - 0.008, s * d * 0.28]} geometry={boxGeo(w * 0.85, 0.016, 0.05)} material={stdMat({ color: FINISH.alloy, metalness: 0.85, roughness: 0.3 })} />
              ))}
          </group>
        }
        yoke={
          <group>
            <mesh raycast={noRaycast} position={[0, baseTop + 0.012, 0]} geometry={cylGeo(w * 0.22, w * 0.24, 0.024, 24)} material={dark} />
            <mesh position={[0, baseTop + 0.035, 0]} geometry={boxGeo(armX * 2 + armT, 0.03, rh * 0.9)} material={shell} />
            {[-1, 1].map((s) => (
              <group key={s}>
                <mesh position={[s * armX, (baseTop + 0.05) / 2, 0]} geometry={boxGeo(armT, -(baseTop + 0.05), rh * 0.9)} material={shell} />
                <mesh raycast={noRaycast} position={[s * armX, 0, 0]} rotation={[0, 0, Math.PI / 2]} geometry={cylGeo(rh * 0.45, rh * 0.45, armT, 20)} material={shell} />
              </group>
            ))}
          </group>
        }
        head={
          <group>
            <mesh position={[0, front - lh / 2, 0]} geometry={cylGeo(rh, rh * 0.9, lh, 28)} material={shell} />
            <mesh raycast={noRaycast} position={[0, front - lh, 0]} geometry={sphereGeo(rh * 0.9, 20)} material={shell} />
            <mesh raycast={noRaycast} position={[0, front, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={torusGeo(rh * 0.96, rh * 0.06)} material={stdMat({ color: FINISH.metal, metalness: 0.7, roughness: 0.3 })} />
            <group position={[0, front + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <mesh raycast={noRaycast} geometry={circleGeo(rh * 0.93, 28)} material={stdMat({ color: FINISH.glass, roughness: 0.1, metalness: 0.3 })} />
              {arrayLens ? (
                <mesh raycast={noRaycast} position={[0, 0, 0.002]} geometry={leds} material={emitterMat(on, fixture.colorHex)} />
              ) : (
                <>
                  <mesh raycast={noRaycast} position={[0, 0, 0.002]} geometry={circleGeo(rh * 0.62, 28)} material={emitterMat(on, fixture.colorHex)} />
                  <mesh raycast={noRaycast} position={[0, 0, 0.003]} geometry={torusGeo(rh * 0.66, rh * 0.03)} material={dark} />
                </>
              )}
            </group>
            {on && (
              <group rotation={[Math.PI, 0, 0]} position={[0, front, 0]}>
                <BeamCone lengthM={beamLen} beamAngleDeg={fixture.beamAngleDeg} color={fixture.colorHex} opacity={0.1} />
              </group>
            )}
          </group>
        }
      />
    </group>
  );
}
