import { describe, expect, test } from 'bun:test';
import {
  CABLE_SIGNAL_COLORS,
  computeCableSagPoints,
  computeFaceTargetYawPitch,
  computeLedWallModelLayout,
  computeYokePanTilt,
  FAMILY_FALLBACK_DIMENSIONS_MM,
  LED_WALL_MAX_RENDERED_CABINETS,
  resolveDeviceModelFamily,
  resolveFixtureBodyDimensions,
  resolveProjectorModelGeometry,
  validateCatalogProvenance,
} from '../src';

describe('device model family dispatch', () => {
  test('maps current FixtureKind values', () => {
    expect(resolveDeviceModelFamily('led-par')).toBe('led-par');
    expect(resolveDeviceModelFamily('moving-head')).toBe('moving-head');
    expect(resolveDeviceModelFamily('fountain-wash')).toBe('flood-wash');
    expect(resolveDeviceModelFamily('fog-machine')).toBe('fog-machine');
    expect(resolveDeviceModelFamily('audio-speaker')).toBe('speaker');
    expect(resolveDeviceModelFamily('led-panel')).toBe('led-panel');
    expect(resolveDeviceModelFamily('led-board')).toBe('led-panel');
    expect(resolveDeviceModelFamily('dmx-dimmer')).toBe('dimmer-pack');
  });

  test('tolerates new / unknown kinds with a safe default', () => {
    expect(resolveDeviceModelFamily('lighting-console')).toBe('lighting-console');
    expect(resolveDeviceModelFamily('dmx-node')).toBe('dmx-node');
    expect(resolveDeviceModelFamily('dmx-splitter')).toBe('dmx-splitter');
    expect(resolveDeviceModelFamily('power-distro')).toBe('power-distro');
    expect(resolveDeviceModelFamily('atmosphere-hazer')).toBe('fog-machine');
    expect(resolveDeviceModelFamily('totally-new-thing')).toBe('generic-box');
    expect(resolveDeviceModelFamily('')).toBe('generic-box');
  });

  test('speaker specs pick wall-speaker models for install boxes', () => {
    expect(resolveDeviceModelFamily('audio-speaker', 'jbl-control-25-1')).toBe('wall-speaker');
    expect(resolveDeviceModelFamily('audio-speaker', 'qsc-k12-2')).toBe('speaker');
  });
});

describe('real body dimensions', () => {
  test('datasheet dimensions win over class estimates', () => {
    const k12 = resolveFixtureBodyDimensions({ kind: 'audio-speaker', specId: 'qsc-k12-2' });
    expect(k12.provenance).toBe('datasheet');
    expect([k12.wM, k12.hM, k12.dM]).toEqual([0.356, 0.602, 0.35]);
    const r2x = resolveFixtureBodyDimensions({ kind: 'moving-head', specId: 'chauvet-rogue-r2x-wash' });
    expect(r2x.provenance).toBe('datasheet');
    expect(r2x.hM).toBeCloseTo(0.398, 6);
    const unique = resolveFixtureBodyDimensions({ kind: 'fog-machine', specId: 'look-solutions-unique-21' });
    expect([unique.wM, unique.hM, unique.dM]).toEqual([0.25, 0.25, 0.47]);
  });

  test('missing datasheet falls back to an estimated family size', () => {
    const par = resolveFixtureBodyDimensions({ kind: 'led-par', specId: 'generic-led-par-rgbw' });
    expect(par.provenance).toBe('estimated');
    expect(par.wM).toBe(FAMILY_FALLBACK_DIMENSIONS_MM['led-par'].w / 1000);
    const panel = resolveFixtureBodyDimensions({ kind: 'led-panel', panelSize: { widthM: 3, heightM: 2 } });
    expect([panel.wM, panel.hM]).toEqual([3, 2]);
  });

  test('projector chassis uses catalog [W, D, H] tuple', () => {
    const pu = resolveProjectorModelGeometry('epson-eb-pu1007b-elplu03s');
    expect([pu.wM, pu.dM, pu.hM]).toEqual([0.545, 0.436, 0.164]);
    expect(pu.provenance).toBe('datasheet');
    expect(pu.largeVenue).toBe(true);
    const unknown = resolveProjectorModelGeometry('does-not-exist');
    expect(unknown.provenance).toBe('estimated');
    for (const g of [pu, unknown]) expect(g.lensRadiusM).toBeLessThan(g.hM / 2);
  });

  test('catalog audit still passes in strict mode with dimension fields', () => {
    const audit = validateCatalogProvenance({ requireStrictManifests: true, failOnStaleQuotes: true });
    expect(audit.errors).toEqual([]);
  });
});

describe('aiming', () => {
  const pos = { x: 0, y: 4, z: 0 };
  const aimDir = (panRad: number, tiltRad: number, hung: boolean) => {
    // beam +Y, rotate about X by tilt, then about Y by pan, then hung flip (x,y,z)->(-x,-y,z)
    let x = Math.sin(tiltRad) * Math.sin(panRad);
    let y = Math.cos(tiltRad);
    const z = Math.sin(tiltRad) * Math.cos(panRad);
    if (hung) {
      x = -x;
      y = -y;
    }
    return { x, y, z };
  };
  for (const target of [
    { x: 0, y: 0, z: 0 },
    { x: 3, y: 0, z: -2 },
    { x: -1, y: 5, z: 4 },
  ]) {
    test(`yoke pan/tilt reproduces direction to ${JSON.stringify(target)}`, () => {
      const r = computeYokePanTilt(pos, target);
      expect(r.hung).toBe(true);
      const d = aimDir(r.panRad, r.tiltRad, r.hung);
      const len = Math.hypot(target.x - pos.x, target.y - pos.y, target.z - pos.z);
      expect(d.x).toBeCloseTo((target.x - pos.x) / len, 6);
      expect(d.y).toBeCloseTo((target.y - pos.y) / len, 6);
      expect(d.z).toBeCloseTo((target.z - pos.z) / len, 6);
    });
  }
  test('floor fixtures stand upright', () => {
    expect(computeYokePanTilt({ x: 0, y: 0.2, z: 0 }, { x: 0, y: 3, z: -3 }).hung).toBe(false);
  });
  test('face-target yaw turns -Z front toward +X target', () => {
    const r = computeFaceTargetYawPitch({ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 });
    // -Z rotated by yaw about Y: (-sin(yaw), 0, -cos(yaw))
    expect(-Math.sin(r.yawRad)).toBeCloseTo(1, 6);
    expect(r.pitchRad).toBeCloseTo(0, 6);
  });
});

describe('LED wall layout', () => {
  test('uses cabinetSizeMm and centers grid on bottom-center origin', () => {
    const l = computeLedWallModelLayout({ cols: 4, rows: 3, specId: 'outdoor-p39-500x1000' });
    expect(l.widthM).toBe(2);
    expect(l.heightM).toBe(3);
    expect(l.centers).toHaveLength(12);
    expect(l.centers[0]).toEqual({ x: -0.75, y: 0.5 });
    expect(l.provenance).toBe('estimated');
  });
  test('unknown spec and bad grid stay renderable', () => {
    const l = computeLedWallModelLayout({ cols: 0, rows: Number.NaN, specId: 'nope' });
    expect(l.centers).toHaveLength(1);
  });
  test('rendered cabinets are capped', () => {
    const l = computeLedWallModelLayout({ cols: 100, rows: 100, specId: 'indoor-p26-500x500' });
    expect(l.centers.length).toBe(LED_WALL_MAX_RENDERED_CABINETS);
  });
});

describe('cables', () => {
  test('sag curve keeps endpoints and drops at midpoint', () => {
    const a = { x: 0, y: 3, z: 0 };
    const b = { x: 10, y: 3, z: 0 };
    const pts = computeCableSagPoints(a, b, { sagRatio: 0.05, segments: 10 });
    expect(pts[0]).toEqual(a);
    expect(pts[10]).toEqual(b);
    expect(pts[5].y).toBeCloseTo(2.5, 6);
    const floored = computeCableSagPoints(a, b, { sagRatio: 1, segments: 10, floorY: 0 });
    expect(Math.min(...floored.map((p) => p.y))).toBe(0);
  });
  test('every signal has a color', () => {
    expect(Object.keys(CABLE_SIGNAL_COLORS).sort()).toEqual(['audio', 'data', 'dmx', 'power', 'video']);
  });
});
