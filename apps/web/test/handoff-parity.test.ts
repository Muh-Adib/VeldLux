import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  buildProjectInventory,
  createProjectFromPreset,
  hydrateProjectorHead,
  hydrateStageFixture,
  inventoryToCsv,
  synthesizeAvRigForProject,
  type SensorHead,
} from '@veldlux/core';
import {
  buildProjectHandoffArtifacts,
  exportBomXlsxBytes,
  exportHandoffZipBytes,
  exportRiderPdfBytes,
  exportRiderText,
} from '../src/lib/handoffExport';

const panelSource = readFileSync(
  new URL('../src/components/EquipmentInventoryPanel.tsx', import.meta.url),
  'utf8',
);
const handoffSource = readFileSync(
  new URL('../src/lib/handoffExport.ts', import.meta.url),
  'utf8',
);

describe('A10 — unified buildProjectInventory parity across UI panel, CSV, XLSX, ZIP, Rider & PDF', () => {
  test('all handoff exports and UI panel use buildProjectInventory and match on full rig (projectors + audio + sensor + avRig)', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const heads = [
      hydrateProjectorHead({
        id: 'pj-a10',
        name: 'A10 Projector',
        groupId: 'g1',
        specId: 'epson-eb-l210sf',
        position: { x: 4, y: 3, z: 2 },
      }),
    ];
    const speakers = [
      hydrateStageFixture({
        id: 'sp-a10',
        name: 'A10 JBL AM5212',
        kind: 'audio-speaker',
        specId: 'jbl-am5212-95',
        position: { x: 2, y: 3, z: 2 },
        target: { x: 5, y: 1.5, z: 6 },
      }),
    ];
    const sensors: SensorHead[] = [
      {
        id: 'sen-a10',
        name: 'A10 Femto Bolt',
        specId: 'orbbec-femto-bolt',
        position: { x: 5, y: 2.4, z: 1.5 },
        yawDeg: 180,
        pitchDeg: 0,
        power: true,
        mountMode: 'wall',
        cableLengthM: 2.0,
      },
    ];
    const withRigBase = { ...project, projectors: heads, fixtures: speakers, sensors };
    const avRig = synthesizeAvRigForProject(withRigBase, 'mediaserver-gpu', { powerControl: 'pjlink' });
    const fullProject = { ...withRigBase, avRig };

    const inv = buildProjectInventory(fullProject);
    expect(inv.sensorCount).toBe(1);
    expect(inv.infrastructureCount).toBeGreaterThan(0);
    expect(inv.lines.some((l) => l.category === 'sensor' && l.kind === 'orbbec-femto-bolt')).toBe(true);
    expect(inv.lines.some((l) => l.category === 'audio' && l.kind === 'jbl-am5212-95')).toBe(true);
    expect(inv.lines.some((l) => l.category === 'media-server')).toBe(true);

    const nowIso = '2026-12-11T12:00:00Z';
    const expectedCsv = inventoryToCsv(inv, {
      projectName: fullProject.name,
      snapshotDate: '2026-12-11',
      revision: `r${fullProject.revision ?? 1}`,
    });

    const { xlsxBytes } = exportBomXlsxBytes(fullProject, nowIso);
    const xlsxText = new TextDecoder().decode(xlsxBytes);
    expect(xlsxText).toContain('Orbbec Femto Bolt');
    expect(xlsxText).toContain('Datapath Fx4');

    const { riderText } = exportRiderText(fullProject, nowIso);
    expect(riderText).toContain('Orbbec Femto Bolt');
    expect(riderText).toContain(
      `- totals: projectors ${inv.projectorCount}, fixtures ${inv.fixtureCount}, total power ${inv.totalPowerWatts} W (estimated)`,
    );

    const { zipBytes } = exportHandoffZipBytes(fullProject, nowIso);
    const zipText = new TextDecoder().decode(zipBytes);
    expect(zipText).toContain(expectedCsv);

    const artifacts = buildProjectHandoffArtifacts(fullProject, nowIso);
    expect(artifacts.riderText).toBe(riderText);
    expect(new TextDecoder().decode(artifacts.xlsxBytes)).toBe(xlsxText);
    expect(new TextDecoder().decode(artifacts.zipBytes)).toBe(zipText);

    const { pdfBytes } = exportRiderPdfBytes(fullProject, nowIso);
    const pdfText = new TextDecoder().decode(pdfBytes);
    expect(pdfText).toContain('Femto Bolt');

    expect(panelSource).toContain('buildProjectInventory(');
    expect(handoffSource).toContain('buildProjectInventory(');
    expect(handoffSource).not.toContain('computeEquipmentInventory(');
  });
});
