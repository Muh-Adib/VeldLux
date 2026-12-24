import { describe, expect, it } from 'bun:test';
import {
  buildUnifiedTree,
  countItemsByCategory,
  validateGroupRoleChange,
  validateMoveToGroup,
} from '../src/sceneTree';
import { hydrateProjectorHead } from '../src/catalog';
import type { VeldLuxProject } from '../src/types';

function createMockProject(): VeldLuxProject {
  return {
    version: '2.0',
    id: 'test-project',
    name: 'Test Scene',
    displayUnit: 'm',
    ambientLux: 50,
    layoutBrightness: 1.0,
    cameraMode: 'free-3d',
    workspaceMode: 'design',
    activeStep: 'venue',
    venue: {
      id: 'v1',
      name: 'Test Venue',
      fileName: 'test.glb',
      sourceUnit: 'm',
      scaleFactor: 1,
      reflectance: 0.5,
      bounds: { min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 10, z: 10 } },
      layers: [],
      trusses: [],
      soffits: [],
    },
    groups: [
      {
        id: 'proj-grp-1',
        name: 'Screen Group 1',
        orientation: 'wall-left',
        color: '#00ffff',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
        role: 'screen',
      },
      {
        id: 'folder-1',
        name: 'Lighting Rig A',
        orientation: 'custom',
        color: '#ffaa00',
        blendEnabled: false,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
        role: 'folder',
      },
      {
        id: 'subfolder-1',
        name: 'Front Wash',
        parentId: 'folder-1',
        orientation: 'custom',
        color: '#ffaa00',
        blendEnabled: false,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
        role: 'folder',
      },
    ],
    projectors: [
      hydrateProjectorHead({
        id: 'p1',
        name: 'Projector Center',
        position: { x: 0, y: 5, z: 0 },
        power: true,
        groupId: 'proj-grp-1',
      }),
      hydrateProjectorHead({
        id: 'p2',
        name: 'Projector Side',
        position: { x: 5, y: 5, z: 0 },
        groupId: '',
        power: true,
      }),
    ],
    fixtures: [
      {
        id: 'f1',
        name: 'PAR 1',
        kind: 'led-par',
        position: { x: 2, y: 4, z: 1 },
        target: { x: 2, y: 0, z: 1 },
        colorHex: '#ffffff',
        intensity: 100,
        beamAngleDeg: 35,
        powerWatts: 180,
        castsShadow: true,
        power: true,
        groupId: 'folder-1',
      },
      {
        id: 'f2',
        name: 'Hazer 1',
        kind: 'hazer',
        position: { x: -2, y: 0, z: -1 },
        target: { x: -2, y: 0, z: 0 },
        colorHex: '#ffffff',
        intensity: 100,
        beamAngleDeg: 60,
        powerWatts: 1500,
        castsShadow: false,
        power: true,
        groupId: 'subfolder-1',
      },
    ],
    controlDevices: [
      {
        id: 'c1',
        name: 'grandMA3 compact',
        kind: 'lighting-console',
        position: { x: 0, y: 1, z: 10 },
        power: true,
      },
    ],
    ledWalls: [
      {
        id: 'w1',
        name: 'LED Wall Main',
        specId: 'absen-pl25-pro-v10',
        origin: { x: -5, y: 0, z: -10 },
        cols: 4,
        rows: 2,
        rotationDeg: 0,
        processorCount: 1,
        power: true,
      },
    ],
  };
}

describe('sceneTree core module', () => {
  it('counts items by production category correctly including controlDevices and ledWalls', () => {
    const p = createMockProject();
    const counts = countItemsByCategory(p);

    expect(counts.display).toBe(3);
    expect(counts.lighting).toBe(1);
    expect(counts.atmosphere).toBe(1);
    expect(counts['control-power']).toBe(1);
  });

  it('builds unified tree structure with root items and nested folder hierarchy', () => {
    const p = createMockProject();
    const tree = buildUnifiedTree(p, 'all');

    expect(tree.totalItems).toBe(6);
    expect(tree.rootNodes.length).toBe(5);

    const folder1 = tree.rootNodes.find((n) => n.id === 'folder-1');
    expect(folder1).toBeDefined();
    expect(folder1?.type).toBe('group');
    expect(folder1?.children.some((c) => c.id === 'subfolder-1')).toBe(true);
    expect(folder1?.children.some((c) => c.id === 'f1')).toBe(true);
  });

  it('filters unified tree by category', () => {
    const p = createMockProject();
    const lightingTree = buildUnifiedTree(p, 'lighting');

    expect(lightingTree.flatNodes.some((n) => n.id === 'f1')).toBe(true);
    expect(lightingTree.flatNodes.some((n) => n.id === 'folder-1')).toBe(true);
    expect(lightingTree.flatNodes.some((n) => n.id === 'proj-grp-1')).toBe(false);
  });

  it('enforces Projection Group constraints (accepts projector, rejects non-projector)', () => {
    const p = createMockProject();

    const res1 = validateMoveToGroup(p, 'p2', 'item', 'proj-grp-1');
    expect(res1.ok).toBe(true);

    const res2 = validateMoveToGroup(p, 'f1', 'item', 'proj-grp-1');
    expect(res2.ok).toBe(false);
    expect(res2.error).toBe('Grup proyeksi (layar/blend) hanya dapat berisi proyektor.');

    const res3 = validateMoveToGroup(p, 'c1', 'item', 'proj-grp-1');
    expect(res3.ok).toBe(false);
    expect(res3.error).toBe('Grup proyeksi (layar/blend) hanya dapat berisi proyektor.');

    const res4 = validateMoveToGroup(p, 'subfolder-1', 'group', 'proj-grp-1');
    expect(res4.ok).toBe(false);
    expect(res4.error).toBe(
      'Grup proyeksi (layar/blend) hanya dapat berisi proyektor, tidak dapat berisi folder/grup.',
    );
  });

  it('prevents circular nesting when moving groups', () => {
    const p = createMockProject();

    const res1 = validateMoveToGroup(p, 'folder-1', 'group', 'subfolder-1');
    expect(res1.ok).toBe(false);
    expect(res1.error).toBe('Tidak dapat memindahkan grup ke dalam anak grupnya sendiri.');

    const res2 = validateMoveToGroup(p, 'folder-1', 'group', 'folder-1');
    expect(res2.ok).toBe(false);
    expect(res2.error).toBe('Tidak dapat memindahkan grup ke dalam dirinya sendiri.');
  });

  it('validates group role changes', () => {
    const p = createMockProject();

    const res1 = validateGroupRoleChange(p, 'folder-1', 'screen');
    expect(res1.ok).toBe(false);
    expect(res1.error).toBe('Grup proyeksi (layar/blend) tidak dapat berisi folder/grup lain.');

    const res2 = validateGroupRoleChange(p, 'subfolder-1', 'screen');
    expect(res2.ok).toBe(false);
    expect(res2.error).toBe('Grup proyeksi (layar/blend) hanya dapat berisi proyektor.');
  });
});
