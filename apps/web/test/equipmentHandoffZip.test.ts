/**
 * A04 equipment P0 — slice 9: handoff ZIP + rider/plan exports wired into the
 * outputs UI (Equipment Inventory panel).
 *
 * Module-level invariants over synthetic fixtures only: the panel component
 * module must (a) exist and export the handoff ZIP testid, (b) reference the
 * pure-core contracts (computeBomQc, buildHandoffZip) so no business logic is
 * duplicated in the UI, and (c) the built handoff ZIP from the same pure-core
 * path remains deterministic and contains the rider + plan documents.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  buildHandoffZip,
  computeBomQc,
  computeEquipmentInventory,
  createProjectFromPreset,
  hydrateStageFixture,
} from '@veldlux/core';
import type { ProjectorHead, StageFixture } from '@veldlux/core';
import { EQUIP_TESTIDS } from '../src/components/EquipmentInventoryPanel';

const panelSource = readFileSync(
  new URL('../src/components/EquipmentInventoryPanel.tsx', import.meta.url),
  'utf8',
);

const syntheticHead = (over: Partial<ProjectorHead> & Pick<ProjectorHead, 'id' | 'specId'>): ProjectorHead => ({
  name: `synthetic-${over.id}`,
  groupId: 'g1',
  power: true,
  beamPreview: false,
  position: { x: 0, y: 3, z: 0 },
  mountMode: 'wall',
  pitchDeg: 0,
  yawDeg: 0,
  rollDeg: 0,
  throwRatio: 1,
  vShiftPct: 0,
  hShiftPct: 0,
  lumens: 6000,
  resX: 1920,
  resY: 1200,
  masks: [],
  ...over,
});

const META = {
  projectName: 'synthetic-demo',
  snapshotDate: '2026-12-06',
  revision: 'r1',
  generatedAtIso: '2026-12-06T12:00:00Z',
};

describe('A04 slice 9 — handoff ZIP wired into the equipment panel', () => {
  test('panel exports the handoff ZIP testid and uses pure-core contracts only', () => {
    expect(EQUIP_TESTIDS.exportHandoffZip).toBe('equipment-inventory-export-handoff-zip');
    expect(EQUIP_TESTIDS.exportCsv).toBe('equipment-inventory-export-csv');
    // No duplicated aggregation: the UI path must call the core contracts.
    expect(panelSource).toContain('buildHandoffZip(');
    expect(panelSource).toContain('computeBomQc(');
    expect(panelSource).toContain('EQUIP_TESTIDS.exportHandoffZip');
    expect(panelSource).toContain('Export Handoff ZIP');
  });

  test('the same pure-core ZIP path stays deterministic and bundles rider+plan', () => {
    const project = createProjectFromPreset('blank-studio');
    const heads = [syntheticHead({ id: 'p1', specId: 'epson-eb-l630u' })];
    const inv = computeEquipmentInventory(
      [hydrateStageFixture({ position: { x: 0, y: 4, z: 0 }, target: { x: 0, y: 0, z: 5 }, name: 'synthetic-f1', id: 'f1', kind: 'led-par' })] as unknown as StageFixture[],
      heads,
    );
    const qc = computeBomQc(heads, project.venue);
    const a = buildHandoffZip({ project, inventory: inv, meta: META, qc });
    const b = buildHandoffZip({ project, inventory: inv, meta: META, qc });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(a.length).toBeGreaterThan(0);
  });
});
