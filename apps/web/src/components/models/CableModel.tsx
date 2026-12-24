import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  CABLE_SIGNAL_COLORS,
  CABLE_SIGNAL_RADIUS_M,
  computeCableSagPoints,
  type CableSignalKind,
  type Vec3,
} from '@veldlux/core';
import { noRaycast, stdMat } from './shared';

/**
 * Generic cable run between two points: a tube along a sagging (catenary-like) curve,
 * jacket color per signal kind. Ready for the cable graph; not pickable by default.
 */
export function CableModel({
  from,
  to,
  signal,
  sagRatio = 0.06,
  floorY,
  radiusM,
  segments = 24,
}: {
  from: Vec3;
  to: Vec3;
  signal: CableSignalKind;
  sagRatio?: number;
  floorY?: number;
  radiusM?: number;
  segments?: number;
}) {
  const r = radiusM ?? CABLE_SIGNAL_RADIUS_M[signal];
  const geo = useMemo(() => {
    const pts = computeCableSagPoints(from, to, { sagRatio, segments, floorY }).map(
      (p) => new THREE.Vector3(p.x, p.y, p.z),
    );
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, segments * 2, r, 6, false);
  }, [from.x, from.y, from.z, to.x, to.y, to.z, sagRatio, floorY, r, segments]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh
      raycast={noRaycast}
      geometry={geo}
      material={stdMat({ color: CABLE_SIGNAL_COLORS[signal], roughness: 0.55, metalness: 0.05 })}
    />
  );
}
