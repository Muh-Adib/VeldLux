import { describe, expect, test } from 'bun:test';
import {
  buildProjectInventory,
  collectProjectQualityWarnings,
  createProjectFromPreset,
  hydrateProjectorHead,
  riderToText,
} from '../src';

describe('D12: Project Quality & Sourcing Warnings (UI Badges & Rider)', () => {
  test('collects unresolved-spec, pixel-retention, blend-tech-mix, single-source, stale-quote & embeds in Rider', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.groups = [
      {
        id: 'blend-grp',
        name: 'Mixed Tech Blend Wall',
        orientation: 'wall-front',
        color: '#2ee6a6',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
      },
    ];
    project.projectors = [
      hydrateProjectorHead({
        id: 'pj-3lcd',
        name: 'Epson 3LCD Keystoned',
        groupId: 'blend-grp',
        specId: 'epson-eb-l630su', // singleSource IDR + 3LCD
        position: { x: 2, y: 3, z: 2 },
        digitalZoom: 0.7, // 49% pixel retention (<85%)
      }),
      hydrateProjectorHead({
        id: 'pj-dlp',
        name: 'BenQ DLP',
        groupId: 'blend-grp',
        specId: 'benq-lh820st', // DLP -> 3LCD/DLP blend mix
        position: { x: 5, y: 3, z: 2 },
      }),
      hydrateProjectorHead({
        id: 'pj-unknown',
        name: 'Unknown Projector',
        groupId: '',
        specId: 'vendor-nonexistent-9000', // specResolved === false
        position: { x: 8, y: 3, z: 2 },
      }),
    ];

    const inv = buildProjectInventory(project);
    // Simulate a stale quote on one BOM line to prove stale-quote propagation
    const invWithStale = {
      ...inv,
      lines: inv.lines.map((l, idx) => (idx === 0 ? { ...l, hasStaleQuotes: true } : l)),
    };

    const warnings = collectProjectQualityWarnings(project, invWithStale);
    const categories = new Set(warnings.map((w) => w.category));
    expect(categories.has('unresolved-spec')).toBe(true);
    expect(categories.has('pixel-retention')).toBe(true);
    expect(categories.has('blend-tech-mix')).toBe(true);
    expect(categories.has('single-source')).toBe(true);
    expect(categories.has('stale-quote')).toBe(true);

    const rider = riderToText(project, inv, null, {
      projectName: project.name,
      snapshotDate: '2026-12-11',
      revision: 'r1',
    });
    expect(rider).toContain('## Quality & Sourcing Warnings');
    expect(rider).toContain('unresolved-spec');
    expect(rider).toContain('pixel-retention');
    expect(rider).toContain('blend-tech-mix');
    expect(rider).toContain('single-source');

    // Edge case: empty project returns zero quality warnings cleanly
    const emptyProj = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    expect(collectProjectQualityWarnings(emptyProj)).toEqual([]);
  });
});
