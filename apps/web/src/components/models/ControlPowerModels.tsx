import React, { useMemo } from 'react';
import * as THREE from 'three';
import { computeFaceTargetYawPitch } from '@veldlux/core';
import {
  FINISH,
  basicMat,
  boxGeo,
  housingMat,
  mergedBoxes,
  mergedDiscs,
  noRaycast,
  selectHandler,
  stdMat,
  type FixtureModelProps,
  type PartBox,
} from './shared';

/** Rack ears for 19-inch gear (483 mm incl. ears, body 440 mm). */
function RackEars({ w, h, d }: { w: number; h: number; d: number }) {
  const geo = mergedBoxes(`ears:${w}:${h}`, [
    [0.022, h, 0.004, -w / 2 + 0.011, 0, -d / 2 - 0.002],
    [0.022, h, 0.004, w / 2 - 0.011, 0, -d / 2 - 0.002],
  ]);
  return <mesh raycast={noRaycast} geometry={geo} material={stdMat({ color: FINISH.metal, metalness: 0.7, roughness: 0.4 })} />;
}

/** Front-panel connectors (discs) in a row on the −Z face. */
function PortRow({
  keyId,
  count,
  y,
  spanW,
  radius,
  d,
  color,
}: {
  keyId: string;
  count: number;
  y: number;
  spanW: number;
  radius: number;
  d: number;
  color: string;
}) {
  const geo = useMemo(() => {
    const pts: Array<[number, number]> = Array.from({ length: count }, (_, i) => [
      count === 1 ? 0 : -spanW / 2 + (i * spanW) / (count - 1),
      y,
    ]);
    return mergedDiscs(`ports:${keyId}:${count}:${spanW}:${radius}:${y}`, radius, pts, 0, 14);
  }, [keyId, count, y, spanW, radius]);
  return (
    <mesh raycast={noRaycast} position={[0, 0, -d / 2 - 0.002]} rotation={[0, Math.PI, 0]} geometry={geo} material={stdMat({ color, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide })} />
  );
}

function useYaw(fixture: FixtureModelProps['fixture']) {
  return useMemo(
    () => computeFaceTargetYawPitch(fixture.position, { ...fixture.target, y: fixture.position.y }).yawRad,
    [fixture.position.x, fixture.position.y, fixture.position.z, fixture.target.x, fixture.target.z],
  );
}

function Shell({ fixture, children, onSelect }: { fixture: FixtureModelProps['fixture']; children: React.ReactNode; onSelect: () => void }) {
  const yaw = useYaw(fixture);
  return (
    <group position={[fixture.position.x, fixture.position.y, fixture.position.z]} rotation={[0, yaw, 0]} onClick={selectHandler(onSelect)}>
      {children}
    </group>
  );
}

/** Lighting console: desk with a raked fader wing, encoder row and two screens (operator at +Z). */
export function LightingConsoleModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  const faders = useMemo(() => {
    const parts: PartBox[] = [];
    const n = Math.max(8, Math.round((w * 0.55) / 0.03));
    for (let i = 0; i < n; i++) {
      const x = -w * 0.45 + (i * w * 0.55) / (n - 1);
      parts.push([0.004, 0.002, d * 0.2, x, 0, 0]);
      parts.push([0.012, 0.01, 0.018, x, 0.006, (i % 3) * 0.02 - 0.02]);
    }
    return mergedBoxes(`console-faders:${w}:${d}`, parts);
  }, [w, d]);
  const encoders = useMemo(() => {
    const pts: Array<[number, number]> = Array.from({ length: 6 }, (_, i) => [w * 0.18 + i * w * 0.045, 0]);
    return mergedDiscs(`console-enc:${w}`, 0.01, pts, 0, 12);
  }, [w]);
  const on = fixture.power;
  return (
    <Shell fixture={fixture} onSelect={onSelect}>
      {/* Desk body, then raked work surface */}
      <mesh position={[0, -h * 0.25, 0]} geometry={boxGeo(w, h * 0.5, d)} material={housingMat(selected)} />
      <group position={[0, h * 0.02, d * 0.08]} rotation={[-0.18, 0, 0]}>
        <mesh geometry={boxGeo(w * 0.98, h * 0.08, d * 0.8)} material={housingMat(selected, FINISH.bodyLight)} />
        <mesh raycast={noRaycast} position={[0, h * 0.045, d * 0.15]} geometry={faders} material={stdMat({ color: FINISH.alloy, metalness: 0.6, roughness: 0.4 })} />
        <mesh raycast={noRaycast} position={[0, h * 0.045, -d * 0.1]} rotation={[-Math.PI / 2, 0, 0]} geometry={encoders} material={stdMat({ color: FINISH.rubber, roughness: 0.8 })} />
      </group>
      {/* Screen bridge at the back */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * w * 0.22, h * 0.3, -d * 0.36]} rotation={[0.25, 0, 0]}>
          <mesh raycast={noRaycast} geometry={boxGeo(w * 0.4, h * 0.55, 0.02)} material={stdMat({ color: FINISH.rubber, roughness: 0.6 })} />
          <mesh raycast={noRaycast} position={[0, 0, 0.011]} geometry={boxGeo(w * 0.37, h * 0.48, 0.001)} material={basicMat(on ? '#2B5A8C' : '#0E1014')} />
        </group>
      ))}
    </Shell>
  );
}

/** DMX / Art-Net node: small box, XLR-5 outputs + RJ45 on the front, status LEDs. */
export function DmxNodeModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  return (
    <Shell fixture={fixture} onSelect={onSelect}>
      <mesh geometry={boxGeo(w, h, d)} material={housingMat(selected)} />
      <PortRow keyId="node-xlr" count={2} y={0} spanW={w * 0.45} radius={Math.min(0.012, h * 0.32)} d={d} color={FINISH.alloy} />
      <mesh raycast={noRaycast} position={[w * 0.36, 0, -d / 2 - 0.002]} geometry={boxGeo(0.016, 0.013, 0.004)} material={stdMat({ color: FINISH.rubber })} />
      <mesh raycast={noRaycast} position={[-w * 0.38, h * 0.25, -d / 2 - 0.002]} geometry={boxGeo(0.012, 0.004, 0.002)} material={basicMat(fixture.power ? '#2EE6A6' : '#334155')} />
    </Shell>
  );
}

/** DMX splitter (1U 19-inch): input + 8 XLR outputs, per-port LEDs, rack ears. */
export function DmxSplitterModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  return (
    <Shell fixture={fixture} onSelect={onSelect}>
      <mesh geometry={boxGeo(w - 0.044, h, d)} material={housingMat(selected)} />
      <RackEars w={w} h={h} d={d} />
      <PortRow keyId="split-xlr" count={9} y={-h * 0.05} spanW={w * 0.7} radius={Math.min(0.011, h * 0.3)} d={d} color={FINISH.alloy} />
      <PortRow keyId="split-led" count={9} y={h * 0.36} spanW={w * 0.7} radius={0.002} d={d} color={fixture.power ? '#2EE6A6' : '#334155'} />
    </Shell>
  );
}

/** Dimmer pack (3U 19-inch): 6 output sockets, per-channel faders/LEDs, vents, rack ears. */
export function DimmerPackModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  const vents = useMemo(() => {
    const parts: PartBox[] = [];
    for (let i = 0; i < 6; i++) parts.push([0.004, h * 0.5, 0.003, -w * 0.43 + i * 0.009, 0, -d / 2 - 0.001]);
    return mergedBoxes(`dim-vents:${w}:${h}:${d}`, parts);
  }, [w, h, d]);
  return (
    <Shell fixture={fixture} onSelect={onSelect}>
      <mesh geometry={boxGeo(w - 0.044, h, d)} material={housingMat(selected)} />
      <RackEars w={w} h={h} d={d} />
      <mesh raycast={noRaycast} geometry={vents} material={stdMat({ color: FINISH.rubber, roughness: 0.9 })} />
      <PortRow keyId="dim-sock" count={6} y={-h * 0.18} spanW={w * 0.45} radius={Math.min(0.022, h * 0.17)} d={d} color={FINISH.alloy} />
      <PortRow keyId="dim-led" count={6} y={h * 0.3} spanW={w * 0.45} radius={0.003} d={d} color={fixture.power ? '#FACC15' : '#334155'} />
    </Shell>
  );
}

/** Power distro (4U 19-inch): input connector, breaker row and a grid of output sockets. */
export function PowerDistroModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  const { wM: w, hM: h, dM: d } = dims;
  const breakers = useMemo(() => {
    const parts: PartBox[] = [];
    for (let i = 0; i < 12; i++) parts.push([0.016, h * 0.16, 0.01, -w * 0.32 + i * 0.03, h * 0.28, -d / 2 - 0.005]);
    return mergedBoxes(`distro-brk:${w}:${h}:${d}`, parts);
  }, [w, h, d]);
  return (
    <Shell fixture={fixture} onSelect={onSelect}>
      <mesh geometry={boxGeo(w - 0.044, h, d)} material={housingMat(selected)} />
      <RackEars w={w} h={h} d={d} />
      <mesh raycast={noRaycast} geometry={breakers} material={stdMat({ color: '#D9DCE2', roughness: 0.6 })} />
      <PortRow keyId="distro-a" count={6} y={-h * 0.02} spanW={w * 0.6} radius={Math.min(0.02, h * 0.1)} d={d} color={FINISH.alloy} />
      <PortRow keyId="distro-b" count={6} y={-h * 0.3} spanW={w * 0.6} radius={Math.min(0.02, h * 0.1)} d={d} color={FINISH.alloy} />
      <mesh raycast={noRaycast} position={[w * 0.4, -h * 0.15, -d / 2 - 0.01]} rotation={[Math.PI / 2, 0, 0]} geometry={boxGeo(0.04, 0.02, 0.04)} material={stdMat({ color: '#2A6FDB', roughness: 0.5 })} />
    </Shell>
  );
}

/** Unknown kind: a plain neutral box at the real size, still selectable. */
export function GenericBoxModel({ fixture, dims, selected, onSelect }: FixtureModelProps) {
  return (
    <Shell fixture={fixture} onSelect={onSelect}>
      <mesh geometry={boxGeo(dims.wM, dims.hM, dims.dM)} material={housingMat(selected, FINISH.neutralMachine)} />
    </Shell>
  );
}
