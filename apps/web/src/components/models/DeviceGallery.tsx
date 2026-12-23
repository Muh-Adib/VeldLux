import React, { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import {
  hydrateStageFixture,
  resolveFixtureBodyDimensions,
  resolveProjectorModelGeometry,
  type CableSignalKind,
  type LedWallGroup,
  type StageFixture,
} from '@veldlux/core';
import { CableModel } from './CableModel';
import { DeviceModel } from './DeviceModel';
import { LedWallModel } from './LedWallModel';
import { ProjectorModel } from './ProjectorModel';

/**
 * Visual QA page for procedural device models (`/?device-gallery` or `/?device-gallery=<id>`).
 * Loaded lazily from `main.tsx`, so it never ships in the studio's initial chunk.
 */
type GalleryItem = {
  id: string;
  label: string;
  /** Approximate size (m) used to frame the camera when the item is focused. */
  sizeM: number;
  /** Height (m) the camera looks at when focused. */
  centerY?: number;
  source: string;
  render: (x: number) => React.ReactNode;
};

const noop = () => {};

function fx(partial: Partial<StageFixture> & Pick<StageFixture, 'id' | 'kind'>, y: number): StageFixture {
  return hydrateStageFixture({
    name: partial.id,
    position: { x: 0, y, z: 0 },
    target: { x: 0, y: y - 2, z: 2.5 },
    colorHex: '#FF9F5A',
    ...partial,
  } as Parameters<typeof hydrateStageFixture>[0]);
}

function fixtureItem(id: string, label: string, f: StageFixture): GalleryItem {
  const dims = resolveFixtureBodyDimensions(f);
  return {
    id,
    label,
    sizeM: Math.max(dims.wM, dims.hM, dims.dM),
    centerY: f.position.y,
    source: `${(dims.wM * 1000).toFixed(0)}×${(dims.hM * 1000).toFixed(0)}×${(dims.dM * 1000).toFixed(0)} mm · ${dims.provenance}`,
    render: (x) => (
      <DeviceModel
        fixture={{
          ...f,
          position: { ...f.position, x: f.position.x + x },
          target: { ...f.target, x: f.target.x + x },
        }}
        selected={false}
        onSelect={noop}
      />
    ),
  };
}

function projectorItem(id: string, label: string, specId: string, mount?: 'ceiling-inverted'): GalleryItem {
  const g = resolveProjectorModelGeometry(specId);
  return {
    id,
    label,
    sizeM: Math.max(g.wM, g.dM, g.hM),
    centerY: mount ? 1.3 : g.hM / 2,
    source: `${(g.wM * 1000).toFixed(0)}×${(g.hM * 1000).toFixed(0)}×${(g.dM * 1000).toFixed(0)} mm · ${g.provenance}`,
    render: (x) => (
      <group position={[x, mount ? 1.2 : g.hM / 2 + 0.01, 0]} rotation={[0, Math.PI * 0.82, 0]}>
        <ProjectorModel specId={specId} selected={false} powered statusColor="#38bdf8" mountOrientation={mount} />
      </group>
    ),
  };
}

const LED_WALL: LedWallGroup = {
  id: 'gallery-led',
  name: 'LED Wall',
  specId: 'indoor-p26-500x500',
  cols: 4,
  rows: 3,
  origin: { x: 0, y: 0.04, z: 0 },
  rotationDeg: 0,
  processorCount: 1,
  power: true,
};

const CABLE_SIGNALS: CableSignalKind[] = ['video', 'dmx', 'power', 'data', 'audio'];

function buildItems(): GalleryItem[] {
  return [
    projectorItem('projector-epson-l210sf', 'Epson EB-L210SF', 'epson-eb-l210sf'),
    projectorItem('projector-epson-pu1007b', 'Epson EB-PU1007B', 'epson-eb-pu1007b-elplu03s'),
    projectorItem('projector-ceiling', 'Panasonic PT-VMZ51 (ceiling)', 'panasonic-pt-vmz51', 'ceiling-inverted'),
    fixtureItem('led-par', 'LED PAR (hung)', fx({ id: 'par', kind: 'led-par', specId: 'generic-led-par-rgbw' }, 2.0)),
    fixtureItem('moving-head-wash', 'Chauvet Rogue R2X Wash', fx({ id: 'mh-wash', kind: 'moving-head', specId: 'chauvet-rogue-r2x-wash' }, 0.25)),
    fixtureItem('moving-head-spot', 'Moving Head Spot (hung)', fx({ id: 'mh-spot', kind: 'moving-head', specId: 'generic-spot-moving-head' }, 2.0)),
    fixtureItem('flood-wash', 'IP65 Flood Wash', fx({ id: 'flood', kind: 'fountain-wash', specId: 'generic-fountain-wash' }, 0.3)),
    fixtureItem('fog-hazer', 'Look Unique 2.1 Hazer', fx({ id: 'fog', kind: 'fog-machine', specId: 'look-solutions-unique-21' }, 0.14)),
    fixtureItem('speaker-k12', 'QSC K12.2 (pole)', fx({ id: 'spk', kind: 'audio-speaker', specId: 'qsc-k12-2' }, 1.6)),
    fixtureItem('speaker-flown', 'PA Speaker (flown)', fx({ id: 'spk-fly', kind: 'audio-speaker' }, 2.6)),
    fixtureItem('subwoofer', 'Subwoofer', fx({ id: 'sub', kind: 'subwoofer' as StageFixture['kind'] }, 0.34)),
    fixtureItem('wall-speaker', 'JBL Control 25-1 (wall)', fx({ id: 'wall-spk', kind: 'audio-speaker', specId: 'jbl-control-25-1' }, 1.4)),
    {
      id: 'led-wall',
      label: 'LED Wall 4×3 (500×500)',
      sizeM: 2,
      centerY: 0.75,
      source: '500×500×90 mm cabinet · estimated depth',
      render: (x) => (
        <group position={[x, 0, 0]} rotation={[0, -0.5, 0]}>
          <LedWallModel wall={LED_WALL} selected={false} onSelect={noop} />
        </group>
      ),
    },
    {
      id: 'led-wall-back',
      label: 'LED Wall (rear: cards + connectors)',
      sizeM: 2,
      centerY: 0.75,
      source: 'receiving card + 2 connectors per cabinet',
      render: (x) => (
        <group position={[x, 0, 0]} rotation={[0, Math.PI - 0.5, 0]}>
          <LedWallModel wall={LED_WALL} selected={false} onSelect={noop} />
        </group>
      ),
    },
    fixtureItem('led-board', 'LED Board fixture (5.6×1.6 m)', fx({ id: 'board', kind: 'led-board' }, 0.9)),
    fixtureItem('lighting-console', 'Lighting Console', fx({ id: 'console', kind: 'lighting-console' as StageFixture['kind'] }, 0.6)),
    fixtureItem('dmx-node', 'DMX / Art-Net Node', fx({ id: 'node', kind: 'dmx-node' as StageFixture['kind'] }, 0.03)),
    fixtureItem('dmx-splitter', 'DMX Splitter 1U', fx({ id: 'split', kind: 'dmx-splitter' as StageFixture['kind'] }, 0.03)),
    fixtureItem('dimmer-pack', 'Dimmer Pack 3U', fx({ id: 'dim', kind: 'dmx-dimmer' }, 0.07)),
    fixtureItem('power-distro', 'Power Distro 4U', fx({ id: 'distro', kind: 'power-distro' as StageFixture['kind'] }, 0.09)),
    {
      id: 'cables',
      label: 'Cables: video · dmx · power · data · audio',
      sizeM: 1.6,
      centerY: 0.9,
      source: 'sag curve, color per signal',
      render: (x) => (
        <group position={[x, 0, 0]}>
          {CABLE_SIGNALS.map((signal, i) => (
            <CableModel
              key={signal}
              signal={signal}
              from={{ x: -0.7, y: 1.2, z: -0.5 + i * 0.25 }}
              to={{ x: 0.7, y: 0.9, z: -0.5 + i * 0.25 }}
              sagRatio={0.2}
              floorY={0.02}
            />
          ))}
        </group>
      ),
    },
  ];
}

export default function DeviceGallery({ focus }: { focus?: string }) {
  const items = useMemo(buildItems, []);
  const shown = focus ? items.filter((i) => i.id === focus) : items;
  const spacing = 2.4;
  const one = shown.length === 1 ? shown[0] : null;
  const s = one ? Math.max(0.35, one.sizeM) : 0;
  const cy = one?.centerY ?? s * 0.45;
  const camPos: [number, number, number] = one ? [s * 1.7, cy + s * 0.9, s * 2.3] : [0, 5, 22];
  const target: [number, number, number] = one ? [0, cy, 0] : [0, 1, 0];
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0C0D10' }} data-testid="device-gallery">
      <Canvas camera={{ position: camPos, fov: 40, near: 0.01, far: 200 }} gl={{ preserveDrawingBuffer: true }}>
        <color attach="background" args={['#14161B']} />
        <ambientLight intensity={0.55} />
        <hemisphereLight args={['#dfe6f5', '#202228', 0.6]} />
        <directionalLight position={[4, 8, 6]} intensity={2.2} />
        <directionalLight position={[-6, 4, -4]} intensity={0.8} />
        <Grid args={[60, 60]} cellSize={0.1} sectionSize={1} cellColor="#2A2E36" sectionColor="#3A3F48" infiniteGrid fadeDistance={40} />
        {shown.map((item, i) => (
          <group key={item.id}>{item.render(one ? 0 : (i - (shown.length - 1) / 2) * spacing)}</group>
        ))}
        <OrbitControls target={target} makeDefault />
      </Canvas>
      <div
        data-testid="device-gallery-label"
        style={{ position: 'absolute', left: 16, top: 12, color: '#F5F6FA', font: '500 13px ui-sans-serif, system-ui', lineHeight: '18px' }}
      >
        {one ? (
          <>
            <div>{one.label}</div>
            <div style={{ color: '#A6ABB8', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11 }}>{one.source}</div>
          </>
        ) : (
          `PrismLux device models (${shown.length})`
        )}
      </div>
    </div>
  );
}

export const DEVICE_GALLERY_IDS = (): string[] => buildItems().map((i) => i.id);
