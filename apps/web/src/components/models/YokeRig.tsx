import React, { useMemo } from 'react';
import { computeYokePanTilt, type Vec3 } from '@veldlux/core';

/**
 * Pan/tilt rig shared by yoke fixtures (PAR, flood wash, moving head).
 * Model frame: pivot at the origin (= fixture position, where the beam starts), base toward −Y,
 * beam along +Y at tilt 0. Hung fixtures (≥ 1.8 m) are flipped so the base/clamp points up.
 * `base` stays fixed, `yoke` pans, `head` pans + tilts.
 */
export function YokeRig({
  position,
  target,
  base,
  yoke,
  head,
}: {
  position: Vec3;
  target: Vec3;
  base?: React.ReactNode;
  yoke?: React.ReactNode;
  head: React.ReactNode;
}) {
  const aim = useMemo(
    () => computeYokePanTilt(position, target),
    [position.x, position.y, position.z, target.x, target.y, target.z],
  );
  return (
    <group rotation={[0, 0, aim.hung ? Math.PI : 0]}>
      {base}
      <group rotation={[0, aim.panRad, 0]}>
        {yoke}
        <group rotation={[aim.tiltRad, 0, 0]}>{head}</group>
      </group>
    </group>
  );
}

export function useBeamLength(position: Vec3, target: Vec3, maxM = 6): number {
  return useMemo(() => {
    const dist = Math.hypot(target.x - position.x, target.y - position.y, target.z - position.z);
    return Math.max(0.8, Math.min(maxM, dist));
  }, [position.x, position.y, position.z, target.x, target.y, target.z, maxM]);
}
