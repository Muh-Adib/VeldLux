import { describe, expect, test } from 'bun:test';
import {
  auditSignalChain,
  computeEquipmentInventory,
  createProjectFromPreset,
  exportFlxJson,
  hydrateProjectorHead,
  importFlxJson,
  ProjectStore,
  synthesizeAvRigForProject,
  type InfrastructureMethod,
} from '../src';

describe('Phase 5 — AV signal chain engine, MCB power circuits & 30-projector stress scenario', () => {
  test('supports all 6 infrastructure methods cleanly on a real projector rig', () => {
    const project = createProjectFromPreset('magic-splash-27pj-xcross');
    const methods: InfrastructureMethod[] = [
      'direct-hdmi',
      'mediaserver-gpu',
      'multi-pc-cluster',
      'avoip-sdvoe',
      'distributed-player',
      'lan-streaming',
    ];
    for (const m of methods) {
      const rig = synthesizeAvRigForProject(project, m);
      expect(rig.method).toBe(m);
      expect(rig.nodes.length).toBeGreaterThan(project.projectors.length);
      expect(rig.links.some((l) => l.signal === 'video')).toBe(true);
      expect(rig.links.some((l) => l.signal === 'control')).toBe(true);
    }
  });

  test('mandatory 30-projector long-wall (15-20% overlap) scenario verifies ports, 220V/16A MCB circuits & SDVoE vs cluster trade-offs', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    // Build a 45 m × 12 m × 5 m long hall with 30 edge-blended Epson EB-L210SF projectors
    base.venue = {
      ...base.venue,
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 45, y: 5, z: 12 } },
    };
    const projectors = Array.from({ length: 30 }, (_, i) =>
      hydrateProjectorHead({
        id: `pj-${i + 1}`,
        name: `Wall PJ ${i + 1}`,
        groupId: 'long-wall',
        specId: 'epson-eb-l210sf', // 260 W max, 3LCD, 1080p, RJ45 LAN + PJLink Class 2
        position: { x: 1.5 + i * 1.45, y: 3.4, z: 2.2 },
        yawDeg: 0,
        pitchDeg: 0,
        mountMode: 'wall',
      }),
    );
    const project = {
      ...base,
      groups: [
        {
          id: 'long-wall',
          name: '45m Long Wall (~18% blend)',
          orientation: 'wall-front' as const,
          color: '#2ee6a6',
          blendEnabled: true,
          blendCurve: 's-curve' as const,
          mediaMode: 'calibration-1to1' as const,
          fitMode: 'stretch' as const,
        },
      ],
      projectors,
    };

    // Direct workstation with forced passive copper over 45m hall must trigger BOTH cable-length & output-capacity errors
    const badDirect = synthesizeAvRigForProject(project, 'direct-hdmi', { preferCopperDirect: true });
    const badAudit = auditSignalChain(project, badDirect);
    expect(badAudit.valid).toBe(false);
    expect(badAudit.findings.some((f) => f.category === 'cable-length' && f.severity === 'error')).toBe(true);
    expect(badAudit.findings.some((f) => f.category === 'output-capacity' && f.severity === 'error')).toBe(true);

    // Multi-PC cluster (ceil(30/4) = 8 workstations + genlock sync + AOC cables) passes cleanly and sizes 220V/16A MCBs
    const clusterRig = synthesizeAvRigForProject(project, 'multi-pc-cluster', { powerControl: 'pjlink' });
    const clusterAudit = auditSignalChain(project, clusterRig);
    expect(clusterAudit.valid).toBe(true);
    expect(clusterAudit.summary.videoLinkCount).toBe(30);
    expect(clusterAudit.summary.controlLinkCount).toBeGreaterThanOrEqual(30);
    expect(clusterAudit.summary.syncLinkCount).toBe(8); // 7 BNC genlock + 1 fiber switch trunk
    // 30 × 260W = 7800W + 8 × 650W = 5200W + 165W switch = 13,165 W -> ceil(13165 / 2816) = 5× 16A circuits
    expect(clusterAudit.summary.circuits220v16a).toBeGreaterThanOrEqual(4);

    // AVoIP SDVoE provisions 10G switches for all endpoints so 30-projector SDVoE passes 10G bandwidth/port audit
    const sdvoeRig = synthesizeAvRigForProject(project, 'avoip-sdvoe');
    const sdvoeAudit = auditSignalChain(project, sdvoeRig);
    expect(sdvoeAudit.valid).toBe(true);
    expect(sdvoeAudit.findings.some((f) => f.id === 'sdvoe-10g-bottleneck')).toBe(false);

    // Infrastructure BOM counts nodes + cables
    const inv = computeEquipmentInventory(project.fixtures, project.projectors, { avRig: clusterRig });
    expect(inv.infrastructureCount).toBeGreaterThan(30);
  });

  test('detects mixed 3LCD/DLP blend groups and PJLink on LAN-less projectors (LS711HD)', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.groups = [
      {
        id: 'blend-a',
        name: 'Mixed Tech Wall',
        orientation: 'wall-front',
        color: '#2ee6a6',
        blendEnabled: true,
        blendCurve: 's-curve',
        mediaMode: 'calibration-1to1',
        fitMode: 'stretch',
      },
    ];
    project.projectors = [
      hydrateProjectorHead({ id: 'p1', name: 'Epson 3LCD', groupId: 'blend-a', specId: 'epson-eb-l210sf', position: { x: 2, y: 2.5, z: 2 } }),
      hydrateProjectorHead({ id: 'p2', name: 'ViewSonic DLP no-LAN', groupId: 'blend-a', specId: 'viewsonic-ls711hd', position: { x: 4, y: 2.5, z: 2 } }),
    ];

    const rig = synthesizeAvRigForProject(project, 'mediaserver-gpu', { powerControl: 'pjlink' });
    const audit = auditSignalChain(project, rig);
    expect(audit.findings.some((f) => f.category === 'blend-consistency')).toBe(true);
    expect(audit.findings.some((f) => f.category === 'power-control' && f.affectedIds?.includes('p2'))).toBe(true);
  });

  test('ProjectStore SET_INFRASTRUCTURE_METHOD supports undo/redo and lossless .flx.json round-trip', () => {
    const store = new ProjectStore(createProjectFromPreset('magic-splash-27pj-xcross'));
    store.dispatch({ type: 'SET_INFRASTRUCTURE_METHOD', method: 'distributed-player', powerControl: 'companion' });
    expect(store.getState().avRig?.method).toBe('distributed-player');
    expect(store.getState().avRig?.powerControl).toBe('companion');

    const flx = exportFlxJson(store.getState());
    const reopened = importFlxJson(flx, store.getState().venue);
    expect(reopened.avRig?.method).toBe('distributed-player');
    expect(reopened.avRig?.nodes.length).toBe(store.getState().avRig?.nodes.length);

    store.undo();
    expect(store.getState().avRig).toBeUndefined();
    store.redo();
    expect(store.getState().avRig?.method).toBe('distributed-player');
  });

  test('A1: enforces per-node GPU/splitter output capacity and scales workstations on mediaserver-gpu', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 5, z: 12 } } };

    // 4 projectors -> 1 workstation + 1 Fx4 controller
    const p4 = {
      ...base,
      projectors: Array.from({ length: 4 }, (_, i) =>
        hydrateProjectorHead({
          id: `pj4-${i + 1}`,
          name: `PJ ${i + 1}`,
          groupId: 'g1',
          specId: 'epson-eb-l210sf',
          position: { x: 2 + i * 2, y: 3, z: 2 },
        }),
      ),
    };
    const rig4 = synthesizeAvRigForProject(p4, 'mediaserver-gpu');
    expect(rig4.nodes.filter((n) => n.category === 'media-server').length).toBe(1);
    expect(rig4.nodes.filter((n) => n.category === 'display-controller').length).toBe(1);
    expect(auditSignalChain(p4, rig4).valid).toBe(true);

    // 30 projectors -> 8 Fx4 controllers -> >= 2 workstations (max 4 outputs each) + genlock sync
    const p30 = {
      ...base,
      projectors: Array.from({ length: 30 }, (_, i) =>
        hydrateProjectorHead({
          id: `pj30-${i + 1}`,
          name: `PJ ${i + 1}`,
          groupId: 'g1',
          specId: 'epson-eb-l210sf',
          position: { x: 1 + (i % 15) * 1.2, y: 3, z: 2 },
        }),
      ),
    };
    const rig30 = synthesizeAvRigForProject(p30, 'mediaserver-gpu');
    const msNodes = rig30.nodes.filter((n) => n.category === 'media-server');
    expect(msNodes.length).toBeGreaterThanOrEqual(2);
    for (const ms of msNodes) {
      const outVideoLinks = rig30.links.filter((l) => l.fromNodeId === ms.id && l.signal === 'video');
      expect(outVideoLinks.length).toBeLessThanOrEqual(4);
    }
    expect(rig30.links.some((l) => l.signal === 'sync')).toBe(true);
    expect(auditSignalChain(p30, rig30).valid).toBe(true);

    // Crafted invalid topology: 1 workstation driving 5 Fx4 controllers (20 projectors) MUST fail audit
    const p20 = { ...base, projectors: p30.projectors.slice(0, 20) };
    const overloadedRig = synthesizeAvRigForProject(p20, 'mediaserver-gpu');
    const brokenRig = {
      ...overloadedRig,
      nodes: overloadedRig.nodes.filter((n) => n.id === 'node-ms-1' || n.category !== 'media-server'),
      links: overloadedRig.links.map((l) =>
        l.signal === 'video' && l.toNodeId.startsWith('node-ctrl-')
          ? { ...l, fromNodeId: 'node-ms-1' }
          : l,
      ),
    };
    const brokenAudit = auditSignalChain(p20, brokenRig);
    expect(brokenAudit.valid).toBe(false);
    expect(brokenAudit.findings.some((f) => f.category === 'output-capacity' && f.severity === 'error')).toBe(true);
  });

  test('A2: avoip-sdvoe sizes encoders by source feeds rather than projector count', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 5, z: 12 } } };
    const makeHeads = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        hydrateProjectorHead({
          id: `sdvoe-pj-${i + 1}`,
          name: `PJ ${i + 1}`,
          groupId: i < Math.ceil(n / 2) ? 'wall-a' : 'wall-b',
          specId: 'epson-eb-l210sf',
          position: { x: 1 + (i % 15) * 1.2, y: 3, z: 2 },
        }),
      );

    const p10 = { ...base, projectors: makeHeads(10) };
    const p30 = { ...base, projectors: makeHeads(30) };

    const rig10 = synthesizeAvRigForProject(p10, 'avoip-sdvoe', { sdvoeFeedCount: 2 });
    const rig30 = synthesizeAvRigForProject(p30, 'avoip-sdvoe', { sdvoeFeedCount: 2 });

    const enc10 = rig10.nodes.filter((n) => n.specId === 'zeevee-zyper4k-xs-enc');
    const enc30 = rig30.nodes.filter((n) => n.specId === 'zeevee-zyper4k-xs-enc');
    const dec30 = rig30.nodes.filter((n) => n.specId === 'zeevee-zyper4k-xs-dec');

    expect(enc10.length).toBe(2);
    expect(enc30.length).toBe(2);
    expect(dec30.length).toBe(30);
  });

  test('A3: provisions 10G switches dynamically for SDVoE and errors when 10G ports are exhausted', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 5, z: 12 } } };
    const p30 = {
      ...base,
      projectors: Array.from({ length: 30 }, (_, i) =>
        hydrateProjectorHead({
          id: `a3-pj-${i + 1}`,
          name: `PJ ${i + 1}`,
          groupId: 'wall-1',
          specId: 'epson-eb-l210sf',
          position: { x: 1 + (i % 15) * 1.2, y: 3, z: 2 },
        }),
      ),
    };

    const sdvoeRig = synthesizeAvRigForProject(p30, 'avoip-sdvoe', { sdvoeFeedCount: 2 });
    const switches = sdvoeRig.nodes.filter((n) => n.category === 'switch');
    expect(switches.every((s) => s.specId !== 'netgear-m4350-24g4xf')).toBe(true);
    expect(auditSignalChain(p30, sdvoeRig).valid).toBe(true);

    // Forcing 1G M4350-24G4XF switch for SDVoE must fail audit with error `sdvoe-10g-bottleneck`
    const legacy1GRig = {
      ...sdvoeRig,
      nodes: sdvoeRig.nodes.map((n) =>
        n.category === 'switch' ? { ...n, specId: 'netgear-m4350-24g4xf' } : n,
      ),
    };
    const badAudit = auditSignalChain(p30, legacy1GRig);
    expect(badAudit.valid).toBe(false);
    expect(
      badAudit.findings.some((f) => f.id === 'sdvoe-10g-bottleneck' && f.severity === 'error'),
    ).toBe(true);
  });
});
