import { describe, expect, test } from 'bun:test';
import {
  auditSignalChain,
  computeEquipmentInventory,
  createProjectFromPreset,
  diffAvRig,
  exportFlxJson,
  hydrateProjectorHead,
  importFlxJson,
  ProjectStore,
  resolveProjectorSpec,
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

    // Multi-PC cluster (ceil(30/4) = 8 workstations + genlock sync + AOC/optical TX-RX cables):
    // 26 runs <= 50 m (1 video link each) + 4 runs > 50 m (TX->fiber->RX = 3 links each) => 38 video links.
    const clusterRig = synthesizeAvRigForProject(project, 'multi-pc-cluster', { powerControl: 'pjlink' });
    const clusterAudit = auditSignalChain(project, clusterRig);
    expect(clusterAudit.valid).toBe(true);
    expect(clusterRig.nodes.filter((n) => n.specId === 'lightware-hdmi20-optc-tx220').length).toBe(4);
    expect(clusterRig.nodes.filter((n) => n.specId === 'lightware-hdmi20-optc-rx220').length).toBe(4);
    expect(clusterAudit.summary.videoLinkCount).toBe(38);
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

  test('A4: provisions optical TX/RX extenders for >50m runs and errors on bare fiber video links', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.venue = { ...project.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 60, y: 5, z: 20 } } };
    // Rack default is (1,1,1); projector at (55, 1, 3) => (54 + 0 + 2)*1.2 + 1.5 = 68.7 m
    project.projectors = [
      hydrateProjectorHead({
        id: 'long-pj-1',
        name: 'Long Run Projector',
        groupId: 'wall-1',
        specId: 'epson-eb-l210sf',
        position: { x: 55, y: 1, z: 3 },
      }),
    ];

    const rig = synthesizeAvRigForProject(project, 'direct-hdmi');
    const txNodes = rig.nodes.filter((n) => n.specId === 'lightware-hdmi20-optc-tx220');
    const rxNodes = rig.nodes.filter((n) => n.specId === 'lightware-hdmi20-optc-rx220');
    expect(txNodes.length).toBe(1);
    expect(rxNodes.length).toBe(1);

    const fiberVideoLinks = rig.links.filter(
      (l) => l.signal === 'video' && l.cableSpecId === 'cable-fiber-lc-om3-300m',
    );
    expect(fiberVideoLinks.length).toBe(1);
    expect(fiberVideoLinks[0]!.fromNodeId).toBe(txNodes[0]!.id);
    expect(fiberVideoLinks[0]!.toNodeId).toBe(rxNodes[0]!.id);
    expect(fiberVideoLinks[0]!.connectorFrom).toBe('LC-Fiber');
    expect(fiberVideoLinks[0]!.connectorTo).toBe('LC-Fiber');

    const okAudit = auditSignalChain(project, rig);
    expect(okAudit.valid).toBe(true);
    expect(okAudit.findings.some((f) => f.id.startsWith('bare-fiber-video-mismatch'))).toBe(false);

    // Crafted invalid link: DisplayPort -> HDMI using bare OM3 fiber directly
    const badRig = {
      ...rig,
      links: [
        {
          id: 'bad-bare-fiber',
          fromNodeId: 'node-ws-main',
          toNodeId: 'node-proj-long-pj-1',
          signal: 'video' as const,
          connectorFrom: 'DisplayPort',
          connectorTo: 'HDMI',
          cableSpecId: 'cable-fiber-lc-om3-300m',
          lengthM: 68.7,
        },
      ],
    };
    const badAudit = auditSignalChain(project, badRig);
    expect(badAudit.valid).toBe(false);
    expect(
      badAudit.findings.some(
        (f) => f.id.startsWith('bare-fiber-video-mismatch') && f.severity === 'error',
      ),
    ).toBe(true);
  });

  test('A5: routes RS-232 control through dedicated serial gateway nodes and errors if sourced from a switch', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 16, y: 5, z: 12 } } };

    // 18 projectors with RS-232 serial control -> 2x 16-port Moxa NPort 5610-16 serial gateways
    const p18 = {
      ...base,
      projectors: Array.from({ length: 18 }, (_, i) =>
        hydrateProjectorHead({
          id: `rs-pj-${i + 1}`,
          name: `RS PJ ${i + 1}`,
          groupId: 'wall-1',
          specId: 'epson-eb-l210sf',
          position: { x: 1.5 + (i % 6) * 1.4, y: 3, z: 2 },
        }),
      ),
    };

    const rig = synthesizeAvRigForProject(p18, 'mediaserver-gpu', { powerControl: 'rs232' });
    const serialGateways = rig.nodes.filter((n) => n.category === 'control-device');
    expect(serialGateways.length).toBe(2);
    expect(serialGateways.every((gw) => gw.specId === 'moxa-nport-5610-16')).toBe(true);

    const rsLinks = rig.links.filter((l) => l.signal === 'control' && l.connectorFrom === 'RS-232C');
    expect(rsLinks.length).toBe(18);
    const gatewayIds = new Set(serialGateways.map((g) => g.id));
    expect(rsLinks.every((l) => gatewayIds.has(l.fromNodeId))).toBe(true);

    // Every serial gateway must also uplink to Ethernet switch over RJ45
    const uplinks = rig.links.filter(
      (l) => gatewayIds.has(l.fromNodeId) && l.connectorFrom === 'RJ45' && l.toNodeId.startsWith('node-switch-'),
    );
    expect(uplinks.length).toBe(2);

    const inv = computeEquipmentInventory(p18.fixtures, p18.projectors, { avRig: rig });
    expect(inv.lines.some((l) => l.kind === 'moxa-nport-5610-16' && l.count === 2)).toBe(true);
    expect(auditSignalChain(p18, rig).valid).toBe(true);

    // Crafted invalid rig: RS-232C coming directly from an Ethernet switch must fail audit with rs232-no-controller
    const badRig = {
      ...rig,
      links: rig.links.map((l) =>
        l.signal === 'control' && l.connectorFrom === 'RS-232C'
          ? { ...l, fromNodeId: 'node-switch-1' }
          : l,
      ),
    };
    const badAudit = auditSignalChain(p18, badRig);
    expect(badAudit.valid).toBe(false);
    expect(
      badAudit.findings.some((f) => f.id.startsWith('rs232-no-controller') && f.severity === 'error'),
    ).toBe(true);
  });

  test('B6: packs AC loads via First-Fit Decreasing into configurable voltage/breaker circuits and errors on single-device overload', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 5, z: 12 } } };
    const projectors = Array.from({ length: 12 }, (_, i) =>
      hydrateProjectorHead({
        id: `b6-pj-${i + 1}`,
        name: `B6 PJ ${i + 1}`,
        groupId: 'wall-1',
        specId: 'epson-eb-l210sf',
        position: { x: 2 + i * 1.2, y: 3, z: 2 },
      }),
    );

    const p230 = {
      ...base,
      projectors,
      electricalConfig: { voltageV: 230, breakerAmps: 16, phase: '3P' as const },
    };
    const rig = synthesizeAvRigForProject(p230, 'mediaserver-gpu', { powerControl: 'pjlink' });
    const audit = auditSignalChain(p230, rig);
    expect(audit.valid).toBe(true);
    expect(audit.circuits).toBeDefined();
    expect(audit.circuits!.length).toBeGreaterThanOrEqual(2);
    const safe230 = Math.round(230 * 16 * 0.8); // 2944 W
    expect(audit.summary.breakerContinuousSafeW).toBe(safe230);
    for (const c of audit.circuits!) {
      expect(c.safeCeilingW).toBe(safe230);
      expect(c.loadW).toBeLessThanOrEqual(safe230);
      expect(c.marginW).toBe(safe230 - c.loadW);
      expect(c.deviceLabels.length).toBeGreaterThan(0);
      expect(['L1', 'L2', 'L3']).toContain(c.phase!);
    }
    // Epson EB-L210SF uses peak normal 260 W (powerWattsMax) in electrical circuit sizing
    const totalFromCircuits = audit.circuits!.reduce((s, c) => s + c.loadW, 0);
    expect(totalFromCircuits).toBeGreaterThanOrEqual(12 * 260 + 750);

    // Breaker too small for a single 750 W media server (220V x 2A x 0.8 = 352 W) -> error
    const tinyBreaker = {
      ...p230,
      electricalConfig: { voltageV: 220, breakerAmps: 2, phase: '1P' as const },
    };
    const tinyAudit = auditSignalChain(tinyBreaker, rig);
    expect(tinyAudit.valid).toBe(false);
    expect(
      tinyAudit.findings.some(
        (f) => f.id.startsWith('circuit-single-device-overload') && f.severity === 'error',
      ),
    ).toBe(true);
  });

  test('B7: computes per-link catalog bandwidths, returns 0 switch bandwidth on point-to-point HDMI, and requires IGMP snooping on SDVoE', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    base.venue = { ...base.venue, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 5, z: 12 } } };
    const projectors = Array.from({ length: 4 }, (_, i) =>
      hydrateProjectorHead({
        id: `b7-pj-${i + 1}`,
        name: `B7 PJ ${i + 1}`,
        groupId: 'wall-1',
        specId: 'epson-eb-l210sf',
        position: { x: 2 + i * 2, y: 3, z: 2 },
      }),
    );
    const project = { ...base, projectors };

    // Point-to-point HDMI has 0 Gbps AV-over-IP switch traffic (not magic 0.01 * N)
    const directRig = synthesizeAvRigForProject(project, 'direct-hdmi', { powerControl: 'manual' });
    const directAudit = auditSignalChain(project, directRig);
    expect(directAudit.summary.estimatedBandwidthGbps).toBe(0);
    expect(directAudit.igmpSnoopingRequired).toBe(false);

    // SDVoE (2 encoders + 4 decoders @ 9 Gbps datasheet each) -> per-link entries = 6 links * 9 Gbps = 54 Gbps
    const sdvoeRig = synthesizeAvRigForProject(project, 'avoip-sdvoe', { sdvoeFeedCount: 2 });
    const sdvoeAudit = auditSignalChain(project, sdvoeRig);
    expect(sdvoeAudit.igmpSnoopingRequired).toBe(true);
    expect(sdvoeAudit.linkBandwidthsGbps).toBeDefined();
    expect(sdvoeAudit.linkBandwidthsGbps!.some((l) => l.gbps === 9)).toBe(true);
    expect(sdvoeAudit.summary.estimatedBandwidthGbps).toBe(54);

    // Switch missing IGMP snooping support in SDVoE fails audit with igmp-snooping-required error
    const badIgmpRig = {
      ...sdvoeRig,
      nodes: sdvoeRig.nodes.map((n) =>
        n.category === 'switch' ? { ...n, specId: 'unmanaged-dummy-switch' } : n,
      ),
    };
    const badAudit = auditSignalChain(project, badIgmpRig);
    expect(badAudit.valid).toBe(false);
    expect(
      badAudit.findings.some((f) => f.id.startsWith('igmp-snooping-required') && f.severity === 'error'),
    ).toBe(true);
  });

  test('B8: uses displayTech enum and resolveProjectorSpec in blend group audit, flagging unresolved specs', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    project.groups = [
      {
        id: 'b8-blend',
        name: 'B8 Group',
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
        id: 'b8-p1',
        name: 'Valid Epson',
        groupId: 'b8-blend',
        specId: 'epson-eb-l210sf',
        position: { x: 2, y: 2.5, z: 2 },
      }),
      hydrateProjectorHead({
        id: 'b8-p2',
        name: 'Unknown Projector',
        groupId: 'b8-blend',
        specId: 'unknown-pj-xyz',
        position: { x: 5, y: 2.5, z: 2 },
      }),
    ];

    const audit = auditSignalChain(project);
    expect(
      audit.findings.some(
        (f) => f.id === 'blend-unresolved-spec-b8-p2' && f.severity === 'warning',
      ),
    ).toBe(true);
    expect(resolveProjectorSpec('epson-eb-l210sf').spec.displayTech).toBe('3LCD');
    expect(resolveProjectorSpec('viewsonic-ls711hd').spec.displayTech).toBe('DLP');
  });

  test('B9: persists rackPosition with undo/redo & .flx.json round-trip, shortens runs, and documents cableAssumptions', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const store = new ProjectStore({
      ...base,
      projectors: [
        hydrateProjectorHead({
          id: 'b9-pj-1',
          name: 'B9 PJ 1',
          groupId: 'wall-1',
          specId: 'epson-eb-l210sf',
          position: { x: 14, y: 3, z: 8 },
        }),
      ],
    });

    const farRig = synthesizeAvRigForProject(store.getState(), 'direct-hdmi');
    const farVidLen = farRig.links.find((l) => l.signal === 'video')!.lengthM;

    store.dispatch({ type: 'SET_RACK_POSITION', position: { x: 13, y: 1, z: 7 } });
    expect(store.getState().rackPosition).toEqual({ x: 13, y: 1, z: 7 });

    const nearRig = synthesizeAvRigForProject(store.getState(), 'direct-hdmi');
    const nearVidLen = nearRig.links.find((l) => l.signal === 'video')!.lengthM;
    expect(nearVidLen).toBeLessThan(farVidLen);

    const flx = exportFlxJson(store.getState());
    const reopened = importFlxJson(flx, store.getState().venue);
    expect(reopened.rackPosition).toEqual({ x: 13, y: 1, z: 7 });

    store.undo();
    expect(store.getState().rackPosition).toBeUndefined();
    store.redo();
    expect(store.getState().rackPosition).toEqual({ x: 13, y: 1, z: 7 });

    const audit = auditSignalChain(store.getState(), nearRig);
    expect(audit.cableAssumptions ?? '').toContain('1.5');
    expect((audit.cableAssumptions ?? '').toLowerCase()).toContain('orthogonal');
  });

  test('D2: supports manual AV rig node/link editing, rig lock preservation, undo/redo & diffAvRig', () => {
    const store = new ProjectStore(createProjectFromPreset('magic-splash-27pj-xcross'));
    store.dispatch({ type: 'SET_INFRASTRUCTURE_METHOD', method: 'mediaserver-gpu' });
    const initialRig = store.getState().avRig!;
    const msNode = initialRig.nodes.find((n) => n.category === 'media-server')!;
    const firstVideoLink = initialRig.links.find((l) => l.signal === 'video')!;

    // Manual edit marks rig as manually edited and shows up in diffAvRig
    store.dispatch({
      type: 'UPDATE_AV_RIG_NODE',
      nodeId: msNode.id,
      patch: { specId: 'dataton-watchout-server', label: 'Primary Watchout Server' },
    });
    store.dispatch({
      type: 'UPDATE_AV_RIG_LINK',
      linkId: firstVideoLink.id,
      patch: { cableSpecId: 'cable-fiber-lc-om3-300m', connectorFrom: 'SFP+', connectorTo: 'SFP+' },
    });

    const editedRig = store.getState().avRig!;
    expect(editedRig.manualEdits).toBe(true);
    expect(editedRig.nodes.find((n) => n.id === msNode.id)?.specId).toBe('dataton-watchout-server');
    expect(editedRig.links.find((l) => l.id === firstVideoLink.id)?.cableSpecId).toBe(
      'cable-fiber-lc-om3-300m',
    );

    const synthRig = synthesizeAvRigForProject(store.getState(), 'mediaserver-gpu');
    const diff = diffAvRig(editedRig, synthRig);
    expect(diff.hasChanges).toBe(true);
    expect(diff.changedNodes).toContain(msNode.id);
    expect(diff.changedLinks).toContain(firstVideoLink.id);

    // Lock rig and verify SET_INFRASTRUCTURE_METHOD without force preserves custom edits
    store.dispatch({ type: 'SET_AV_RIG_LOCKED', locked: true });
    expect(store.getState().avRig?.locked).toBe(true);

    store.dispatch({ type: 'SET_INFRASTRUCTURE_METHOD', method: 'avoip-sdvoe' });
    expect(store.getState().avRig?.method).toBe('mediaserver-gpu');
    expect(store.getState().avRig?.nodes.find((n) => n.id === msNode.id)?.specId).toBe(
      'dataton-watchout-server',
    );

    // Force overwrite replaces locked rig
    store.dispatch({ type: 'SET_INFRASTRUCTURE_METHOD', method: 'avoip-sdvoe', force: true });
    expect(store.getState().avRig?.method).toBe('avoip-sdvoe');

    // Undo restores locked custom rig
    store.undo();
    expect(store.getState().avRig?.method).toBe('mediaserver-gpu');
    expect(store.getState().avRig?.locked).toBe(true);

    // Edge cases: unknown nodeId/linkId are safe no-ops without bumping revision
    const revBeforeNoop = store.getState().revision;
    store.dispatch({ type: 'UPDATE_AV_RIG_NODE', nodeId: 'non-existent-node', patch: { label: 'X' } });
    store.dispatch({ type: 'UPDATE_AV_RIG_LINK', linkId: 'non-existent-link', patch: { lengthM: 10 } });
    expect(store.getState().revision).toBe(revBeforeNoop);

    // Edge cases: negative/NaN lengthM clamped cleanly
    store.dispatch({ type: 'UPDATE_AV_RIG_LINK', linkId: firstVideoLink.id, patch: { lengthM: -5 } });
    expect(store.getState().avRig?.links.find((l) => l.id === firstVideoLink.id)?.lengthM).toBe(0.1);
    const lenBeforeNan = store.getState().avRig?.links.find((l) => l.id === firstVideoLink.id)?.lengthM;
    store.dispatch({ type: 'UPDATE_AV_RIG_LINK', linkId: firstVideoLink.id, patch: { lengthM: Number.NaN } });
    expect(store.getState().avRig?.links.find((l) => l.id === firstVideoLink.id)?.lengthM).toBe(lenBeforeNan);

    // Edge case: simulate mode blocks AV rig mutations
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    store.dispatch({ type: 'SET_AV_RIG_LOCKED', locked: false });
    expect(store.getState().avRig?.locked).toBe(true);
  });
});
