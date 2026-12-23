import React, { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared geometry + material caches for procedural device models.
 * Every device of the same size reuses one BufferGeometry / Material, so a rig of 100 PARs
 * costs ~10 geometries, not 1000. Entries are small and bounded by distinct sizes/colors.
 */
const geometryCache = new Map<string, THREE.BufferGeometry>();
const materialCache = new Map<string, THREE.Material>();

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function cachedGeometry<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geometryCache.get(key);
  if (!g) {
    g = make();
    geometryCache.set(key, g);
  }
  return g as T;
}

export const boxGeo = (w: number, h: number, d: number) =>
  cachedGeometry(`box:${r3(w)}:${r3(h)}:${r3(d)}`, () => new THREE.BoxGeometry(w, h, d));

export const cylGeo = (rTop: number, rBottom: number, h: number, seg = 20, open = false) =>
  cachedGeometry(
    `cyl:${r3(rTop)}:${r3(rBottom)}:${r3(h)}:${seg}:${open}`,
    () => new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open),
  );

export const circleGeo = (r: number, seg = 24) =>
  cachedGeometry(`circle:${r3(r)}:${seg}`, () => new THREE.CircleGeometry(r, seg));

export const sphereGeo = (r: number, seg = 12) =>
  cachedGeometry(`sphere:${r3(r)}:${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(6, seg - 4)));

export const torusGeo = (r: number, tube: number, arc = Math.PI * 2) =>
  cachedGeometry(`torus:${r3(r)}:${r3(tube)}:${r3(arc)}`, () => new THREE.TorusGeometry(r, tube, 8, 24, arc));

export const planeGeo = (w: number, h: number) =>
  cachedGeometry(`plane:${r3(w)}:${r3(h)}`, () => new THREE.PlaneGeometry(w, h));

/** One merged geometry for many small parts (vent slats, faders, sockets): one draw call per part kind. */
export type PartBox = [w: number, h: number, d: number, x: number, y: number, z: number];

export function mergedBoxes(key: string, parts: PartBox[]): THREE.BufferGeometry {
  return cachedGeometry(`mbox:${key}`, () => {
    if (parts.length === 0) return new THREE.BufferGeometry();
    const geos = parts.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const merged = mergeGeometries(geos, false) ?? new THREE.BufferGeometry();
    geos.forEach((g) => g.dispose());
    return merged;
  });
}

/** Merged discs facing +Z (LED emitters, XLR/socket faces) at the given XY centers. */
export function mergedDiscs(key: string, radius: number, centers: Array<[number, number]>, z = 0, seg = 10) {
  return cachedGeometry(`mdisc:${key}`, () => {
    if (centers.length === 0) return new THREE.BufferGeometry();
    const geos = centers.map(([x, y]) => new THREE.CircleGeometry(radius, seg).translate(x, y, z));
    const merged = mergeGeometries(geos, false) ?? new THREE.BufferGeometry();
    geos.forEach((g) => g.dispose());
    return merged;
  });
}

/** Neutral finishes used across families (real gear is mostly black powder-coat + alloy). */
export const FINISH = {
  body: '#1B1D22',
  bodyLight: '#2A2E36',
  metal: '#5B616C',
  alloy: '#8A909B',
  rubber: '#0B0C0E',
  grill: '#3A3F48',
  glass: '#0E1A24',
  label: '#A6ABB8',
  neutralMachine: '#3A3D44',
} as const;

export interface StdMatOpts {
  color: string;
  metalness?: number;
  roughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  map?: THREE.Texture;
}

export function stdMat(o: StdMatOpts): THREE.MeshStandardMaterial {
  const key = `std:${o.color}:${o.metalness ?? 0.3}:${o.roughness ?? 0.6}:${o.emissive ?? ''}:${o.emissiveIntensity ?? 0}:${o.transparent ?? false}:${o.opacity ?? 1}:${o.side ?? 0}:${o.map?.uuid ?? ''}`;
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: o.color,
      metalness: o.metalness ?? 0.3,
      roughness: o.roughness ?? 0.6,
      emissive: o.emissive ?? '#000000',
      emissiveIntensity: o.emissiveIntensity ?? 0,
      transparent: o.transparent ?? false,
      opacity: o.opacity ?? 1,
      side: o.side ?? THREE.FrontSide,
      ...(o.map ? { map: o.map } : {}),
    });
    materialCache.set(key, m);
  }
  return m as THREE.MeshStandardMaterial;
}

export function basicMat(color: string, opacity = 1, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial {
  const key = `basic:${color}:${opacity}:${side}`;
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
      side,
    });
    materialCache.set(key, m);
  }
  return m as THREE.MeshBasicMaterial;
}

/** Selection tint on the main housing (coral accent, DESIGN.md primary). */
export const SELECT_EMISSIVE = '#FF7849';

export const housingMat = (selected: boolean, color: string = FINISH.body) =>
  stdMat({
    color,
    metalness: 0.45,
    roughness: 0.45,
    emissive: selected ? SELECT_EMISSIVE : '#000000',
    emissiveIntensity: selected ? 0.35 : 0,
  });

export const noRaycast = () => null;

/** Translucent beam cone from the local origin along local -Y (rotate the parent to aim). */
export function BeamCone({
  lengthM,
  beamAngleDeg,
  color,
  opacity = 0.12,
}: {
  lengthM: number;
  beamAngleDeg: number;
  color: string;
  opacity?: number;
}) {
  const half = (Math.max(2, Math.min(140, beamAngleDeg)) * Math.PI) / 360;
  const radius = Math.tan(half) * lengthM;
  // Narrow end (+Y) at the lens, wide end at -lengthM.
  const geo = useMemo(() => cylGeo(0.001, radius, lengthM, 18, true), [radius, lengthM]);
  return (
    <mesh
      raycast={noRaycast}
      geometry={geo}
      material={basicMat(color, opacity, THREE.DoubleSide)}
      position={[0, -lengthM / 2, 0]}
    />
  );
}

/** Plain click handler shared by fixture groups: ignore drags (orbit), stop propagation. */
export function selectHandler(onSelect: () => void) {
  return (e: { delta: number; stopPropagation: () => void }) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    onSelect();
  };
}

/** Shared props every fixture-family model receives from the dispatcher. */
export interface FixtureModelProps {
  fixture: import('@veldlux/core').StageFixture;
  dims: import('@veldlux/core').ResolvedBodyDimensions;
  selected: boolean;
  onSelect: () => void;
}

/** LED emitter grid (hex-ish rows) inside a circle of radius `r`, facing +Z. */
export function ledArrayCenters(r: number, pitch: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const rowH = pitch * 0.866;
  const rows = Math.floor(r / rowH);
  for (let j = -rows; j <= rows; j++) {
    const off = Math.abs(j) % 2 === 1 ? pitch / 2 : 0;
    const cols = Math.floor(r / pitch) + 1;
    for (let i = -cols; i <= cols; i++) {
      const x = i * pitch + off;
      const y = j * rowH;
      if (Math.hypot(x, y) <= r - pitch * 0.45) pts.push([x, y]);
    }
  }
  return pts;
}

/** Emitter color for a lit fixture (or dark glass when off). */
export const emitterMat = (on: boolean, colorHex: string) =>
  on
    ? stdMat({ color: colorHex, emissive: colorHex, emissiveIntensity: 1.2, roughness: 0.3, metalness: 0 })
    : stdMat({ color: '#2A2E36', roughness: 0.25, metalness: 0.2 });
