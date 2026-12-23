import { describe, expect, test } from 'bun:test';
import {
  auditSignalChain,
  auditSignalPathCatalogs,
  planProjectorCableRuns,
  buildProjectInventory,
  CABLE_CATALOG,
  checkPowerConnectorCapacity,
  collectProjectQualityWarnings,
  createProjectFromPreset,
  hydrateProjectorHead,
  inventoryToCsv,
  planVideoCableRun,
  resolveCableReach,
  SIGNAL_PROCESSOR_CATALOG,
  synthesizeAvRigForProject,
  validateCatalogProvenance,
  VERIFIED_CABLE_CATALOG,
  type AvRigState,
  type CableSpec,
  type VeldLuxProject,
} from '../src';

const UHD60 = { resX: 3840, resY: 2160, refreshHz: 60 } as const;
const FHD60 = { resX: 1920, resY: 1080, refreshHz: 60 } as const;
const WUXGA60 = { resX: 1920, resY: 1200, refreshHz: 60 } as const;

function projectWithHead(res: { resX: number; resY: number }): VeldLuxProject {
  const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  const head = hydrateProjectorHead({
    id: 'pj-1',
    name: 'PJ 1',
    groupId: undefined as unknown as string,
    specId: 'epson-eb-l210sf',
    position: { x: 2, y: 3, z: 2 },
    resX: res.resX,
    resY: res.resY,
  });
  return { ...base, projectors: [head], groups: [] };
}

function rigFor(links: AvRigState['links'], extraNodes: AvRigState['nodes'] = []): AvRigState {
  return {
    method: 'direct-hdmi',
    powerControl: 'manual',
    standbyCommunicationOn: false,
    nodes: [
      { id: 'ws', label: 'Workstation', category: 'media-server', specId: 'workstation-4dp-sync-node' },
      { id: 'node-proj-pj-1', label: 'PJ 1', category: 'projector-endpoint', specId: 'epson-eb-l210sf', refEntityId: 'pj-1' },
      ...extraNodes,
    ],
    links,
  };
}

describe('Verified cable catalog & mapping signal processors (datasheet provenance)', () => {
  test('every new cable and signal processor carries official https source + access date and passes strict audit', () => {
    const entries = [...Object.values(VERIFIED_CABLE_CATALOG), ...Object.values(SIGNAL_PROCESSOR_CATALOG)];
    expect(entries.length).toBeGreaterThanOrEqual(15);
    for (const e of entries) {
      expect(e.provenance).toBe('manufacturer-verified');
      expect(e.specSources.length).toBeGreaterThan(0);
      for (const s of e.specSources) {
        expect(s.url.startsWith('https://')).toBe(true);
        expect(s.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
    for (const c of Object.values(VERIFIED_CABLE_CATALOG)) {
      // merged into the canonical CABLE_CATALOG so signalChain / BOM resolve them
      expect(CABLE_CATALOG[c.id]).toBe(c);
      for (const r of c.reachRules ?? []) {
        expect(r.maxLengthM.provenance).toBe('datasheet');
        expect(r.maxLengthM.sourceRef?.length ?? 0).toBeGreaterThan(0);
      }
      if (c.reachRules?.length) {
        const maxRule = Math.max(...c.reachRules.map((r) => r.maxLengthM.value ?? 0));
        expect(c.maxLengthM.value).toBe(maxRule);
      }
    }
    for (const p of Object.values(SIGNAL_PROCESSOR_CATALOG)) {
      const vin = p.ports.filter((x) => x.signal === 'video' && x.direction === 'in').reduce((s, x) => s + x.count, 0);
      const vout = p.ports.filter((x) => x.signal === 'video' && x.direction === 'out').reduce((s, x) => s + x.count, 0);
      expect(vin).toBe(p.inputCount);
      expect(vout).toBe(p.outputCount);
    }
    const audit = validateCatalogProvenance({ requireStrictManifests: true, failOnStaleQuotes: true });
    expect(audit.errors).toEqual([]);
  });

  test('Kramer C-HM/HM/PRO passive HDMI reach follows the published length/resolution table', () => {
    const k = VERIFIED_CABLE_CATALOG['cable-kramer-c-hm-hm-pro']!;
    expect(resolveCableReach(k, { ...UHD60, chroma: '444' }).maxLengthM).toBe(6.1);
    expect(resolveCableReach(k, { ...UHD60, chroma: '420' }).maxLengthM).toBe(12);
    expect(resolveCableReach(k, { ...FHD60, chroma: '444' }).maxLengthM).toBe(19.5);
    // unknown chroma on HDMI is treated conservatively as 4:4:4
    expect(resolveCableReach(k, UHD60).maxLengthM).toBe(6.1);
    // WUXGA60 is not a published tier: covered by the next higher tier → derived
    const wuxga = resolveCableReach(k, WUXGA60);
    expect(wuxga.maxLengthM).toBe(12);
    expect(wuxga.provenance).toBe('derived');
    // 8K60 exceeds every rated tier → not covered
    const eightK = resolveCableReach(k, { resX: 7680, resY: 4320, refreshHz: 60 });
    expect(eightK.covered).toBe(false);
    expect(eightK.maxLengthM).toBeNull();
  });

  test('spec-sensitivity: editing a datasheet reach value changes the resolved limit', () => {
    const k = VERIFIED_CABLE_CATALOG['cable-kramer-c-hm-hm-pro']!;
    const edited: CableSpec = {
      ...k,
      reachRules: k.reachRules!.map((r) =>
        r.label.includes('4:4:4') && r.format.resX === 3840 ? { ...r, maxLengthM: { ...r.maxLengthM, value: 3 } } : r,
      ),
    };
    expect(resolveCableReach(k, { ...UHD60, chroma: '444' }).maxLengthM).toBe(6.1);
    expect(resolveCableReach(edited, { ...UHD60, chroma: '444' }).maxLengthM).toBe(3);

    const canare = VERIFIED_CABLE_CATALOG['cable-canare-l-5-5cuhd-12gsdi']!;
    const canareShort: CableSpec = {
      ...canare,
      reachRules: canare.reachRules!.map((r) => ({ ...r, maxLengthM: { ...r.maxLengthM, value: 50 } })),
    };
    expect(resolveCableReach(canare, UHD60).maxLengthM).toBe(100);
    expect(resolveCableReach(canareShort, UHD60).maxLengthM).toBe(50);
  });

  test('12G-SDI coax: 2160p60 4:2:2 is rated, explicit 4:4:4 at 2160p60 exceeds single-link 12G', () => {
    const l55 = VERIFIED_CABLE_CATALOG['cable-canare-l-5-5cuhd-12gsdi']!;
    const l25 = VERIFIED_CABLE_CATALOG['cable-canare-l-2-5chd-12gsdi']!;
    expect(resolveCableReach(l55, UHD60).maxLengthM).toBe(100); // SDI default chroma = 4:2:2
    expect(resolveCableReach(l25, UHD60).maxLengthM).toBe(38);
    expect(resolveCableReach(l55, { ...UHD60, chroma: '444' }).covered).toBe(false);
  });

  test('planVideoCableRun picks the shortest-adequate verified cable or demands an extender', () => {
    expect(planVideoCableRun({ lengthM: 5, format: UHD60 }).cableSpecId).toBe('cable-kramer-c-hm-hm-pro');
    expect(planVideoCableRun({ lengthM: 15, format: UHD60 }).cableSpecId).toBe('cable-kramer-cls-aoch-60');
    expect(planVideoCableRun({ lengthM: 15, format: FHD60 }).cableSpecId).toBe('cable-kramer-c-hm-hm-pro');
    const longRun = planVideoCableRun({ lengthM: 140, format: UHD60 });
    expect(longRun.cableSpecId).toBeUndefined();
    expect(longRun.status).toBe('extender-required');
    expect(longRun.message).toMatch(/fiber|optical/i);
  });

  test('signalChain flags HDMI run exceeding format-specific reach (4K vs 1080p sensitivity)', () => {
    const link = {
      id: 'l1',
      fromNodeId: 'ws',
      toNodeId: 'node-proj-pj-1',
      signal: 'video' as const,
      connectorFrom: 'HDMI',
      connectorTo: 'HDMI',
      cableSpecId: 'cable-kramer-c-hm-hm-pro',
      lengthM: 10,
    };
    const p4k = projectWithHead({ resX: 3840, resY: 2160 });
    const a4k = auditSignalChain(p4k, rigFor([link]));
    const f4k = a4k.findings.find((f) => f.id === 'cable-format-l1');
    expect(f4k?.severity).toBe('error');
    expect(f4k?.message).toContain('6.1');

    const p1080 = projectWithHead({ resX: 1920, resY: 1080 });
    const a1080 = auditSignalChain(p1080, rigFor([link]));
    expect(a1080.findings.some((f) => f.id === 'cable-format-l1')).toBe(false);

    // explicit 4:2:0 format on the link relaxes the 4K limit to 12 m
    const a420 = auditSignalChain(p4k, rigFor([{ ...link, videoFormat: { ...UHD60, chroma: '420' } }]));
    expect(a420.findings.some((f) => f.id === 'cable-format-l1')).toBe(false);

    const warnings = collectProjectQualityWarnings({ ...p4k, avRig: rigFor([link]) });
    expect(warnings.some((w) => w.category === 'cable-over-spec' && w.group === 'signal')).toBe(true);
  });

  test('HDBaseT extender (Atlona) enforces its datasheet HDMI-input and Cat6a link reach', () => {
    const nodes: AvRigState['nodes'] = [
      { id: 'tx', label: 'HDBT TX', category: 'signal-processor', specId: 'atlona-at-hdr-ex-100cea-tx' },
      { id: 'rx', label: 'HDBT RX', category: 'signal-processor', specId: 'atlona-at-hdr-ex-100cea-rx' },
    ];
    const mk = (hdmiLen: number, catLen: number): AvRigState['links'] => [
      { id: 'in', fromNodeId: 'ws', toNodeId: 'tx', signal: 'video', connectorFrom: 'HDMI', connectorTo: 'HDMI', cableSpecId: 'cable-kramer-cls-aoch-60', lengthM: hdmiLen },
      { id: 'hdbt', fromNodeId: 'tx', toNodeId: 'rx', signal: 'video', connectorFrom: 'HDBaseT', connectorTo: 'HDBaseT', cableSpecId: 'cable-cat6a-stp-100m', lengthM: catLen, videoFormat: UHD60 },
      { id: 'out', fromNodeId: 'rx', toNodeId: 'node-proj-pj-1', signal: 'video', connectorFrom: 'HDMI', connectorTo: 'HDMI', cableSpecId: 'cable-kramer-c-hm-hm-pro', lengthM: 2 },
    ];
    const p = projectWithHead({ resX: 3840, resY: 2160 });
    const ok = auditSignalChain(p, rigFor(mk(3, 95), nodes));
    expect(ok.findings.filter((f) => f.id.startsWith('device-reach-'))).toEqual([]);

    const bad = auditSignalChain(p, rigFor(mk(8, 95), nodes));
    expect(bad.findings.some((f) => f.id === 'device-reach-in-tx' && f.severity === 'error')).toBe(true);

    const badCat = auditSignalChain(p, rigFor(mk(3, 105), nodes));
    expect(badCat.findings.some((f) => f.id.startsWith('device-reach-hdbt') || f.id === 'cable-len-hdbt')).toBe(true);
  });

  test('distribution amplifier output capacity is enforced from catalog outputCount', () => {
    const nodes: AvRigState['nodes'] = [
      { id: 'da', label: 'SDI DA', category: 'signal-processor', specId: 'bmd-mini-converter-sdi-distribution-4k' },
    ];
    const links: AvRigState['links'] = Array.from({ length: 9 }, (_, i) => ({
      id: `da-out-${i}`,
      fromNodeId: 'da',
      toNodeId: 'node-proj-pj-1',
      signal: 'video' as const,
      connectorFrom: 'BNC',
      connectorTo: 'BNC',
      lengthM: 5,
    }));
    const audit = auditSignalChain(projectWithHead({ resX: 1920, resY: 1080 }), rigFor(links, nodes));
    expect(audit.findings.some((f) => f.id === 'out-cap-da')).toBe(true);
    const ok = auditSignalChain(projectWithHead({ resX: 1920, resY: 1080 }), rigFor(links.slice(0, 8), nodes));
    expect(ok.findings.some((f) => f.id === 'out-cap-da')).toBe(false);
  });

  test('BOM includes signal processors with verified IDR quote and verified cables', () => {
    const p = projectWithHead({ resX: 1920, resY: 1080 });
    const rig = rigFor(
      [
        { id: 'a', fromNodeId: 'ws', toNodeId: 'vh', signal: 'video', connectorFrom: 'BNC', connectorTo: 'BNC', cableSpecId: 'cable-canare-l-5-5cuhd-12gsdi', lengthM: 20 },
      ],
      [{ id: 'vh', label: 'Router', category: 'signal-processor', specId: 'bmd-videohub-20x20-12g' }],
    );
    const inv = buildProjectInventory({ ...p, avRig: rig });
    const vh = inv.lines.find((l) => l.kind === 'bmd-videohub-20x20-12g');
    expect(vh?.category).toBe('signal-processor');
    expect(vh?.unitPriceIdr).toBe(59080000);
    expect(vh?.unitPowerWatts).toBe(27.5);
    expect(vh?.source).toContain('signalPath.ts');
    expect(inv.lines.some((l) => l.kind === 'cable-canare-l-5-5cuhd-12gsdi')).toBe(true);
    const csv = inventoryToCsv(inv, { projectName: 'T', snapshotDate: '2026-12-23', revision: 'r1' });
    expect(csv).toContain('59080000');
  });

  test('power connector ampacity check uses datasheet current (sensitivity to load & voltage)', () => {
    const ok = checkPowerConnectorCapacity('conn-neutrik-nac3f-true1-s', 3000, 230);
    expect(ok.ok).toBe(true);
    expect(ok.ratedCurrentA).toBe(16);
    const over = checkPowerConnectorCapacity('conn-neutrik-nac3f-true1-s', 4000, 230);
    expect(over.ok).toBe(false);
    expect(over.loadCurrentA).toBeCloseTo(17.39, 1);
    const c13 = checkPowerConnectorCapacity('conn-schurter-4782-c13', 2500, 230);
    expect(c13.ok).toBe(false);
    expect(c13.ratedCurrentA).toBe(10);
    // lower voltage → higher current for same load
    expect(checkPowerConnectorCapacity('conn-schurter-4782-c13', 2000, 230).ok).toBe(true);
    expect(checkPowerConnectorCapacity('conn-schurter-4782-c13', 2000, 110).ok).toBe(false);
    expect(checkPowerConnectorCapacity('unknown-conn', 100, 230).ok).toBe(false);
  });

  test('synthesizer opt-in preferVerifiedCables routes runs over verified cables without format errors', () => {
    const project = createProjectFromPreset('magic-splash-27pj-xcross');
    const rig = synthesizeAvRigForProject(project, 'direct-hdmi', { preferVerifiedCables: true });
    const videoCables = rig.links.filter((l) => l.signal === 'video' && l.toNodeId.startsWith('node-proj-')).map((l) => l.cableSpecId);
    expect(videoCables.length).toBeGreaterThan(0);
    expect(videoCables.every((id) => id === 'cable-kramer-c-hm-hm-pro' || id === 'cable-kramer-cls-aoch-60' || id === 'cable-hdmi2-copper-10m')).toBe(true);
    const audit = auditSignalChain(project, rig);
    expect(audit.findings.filter((f) => f.id.startsWith('cable-format-'))).toEqual([]);
    // default synthesizer output is unchanged (backwards compatible)
    const legacy = synthesizeAvRigForProject(project, 'direct-hdmi');
    expect(legacy.links.some((l) => l.cableSpecId === 'cable-kramer-c-hm-hm-pro')).toBe(false);
  });

  test('catalog validator rejects tampered reach tiers, unsourced tiers, and port/count mismatch', () => {
    const k = VERIFIED_CABLE_CATALOG['cable-kramer-c-hm-hm-pro']!;
    const vh = SIGNAL_PROCESSOR_CATALOG['bmd-videohub-20x20-12g']!;
    expect(auditSignalPathCatalogs({ [k.id]: k }, { [vh.id]: vh })).toEqual([]);
    const errs = auditSignalPathCatalogs(
      {
        [k.id]: {
          ...k,
          maxLengthM: { ...k.maxLengthM, value: 30 },
          reachRules: [{ ...k.reachRules![0]!, maxLengthM: { value: 6.1, provenance: 'derived' } }],
        },
      },
      { [vh.id]: { ...vh, outputCount: 24 } },
    );
    expect(errs.some((e) => e.includes('must equal longest reach tier'))).toBe(true);
    expect(errs.some((e) => e.includes('must cite a datasheet sourceRef'))).toBe(true);
    expect(errs.some((e) => e.includes('mismatch video ports'))).toBe(true);
  });

  test('planProjectorCableRuns estimates rack→projector distance and picks a cable per native raster', () => {
    const near = projectWithHead({ resX: 1920, resY: 1080 });
    const nearPlan = planProjectorCableRuns({ ...near, rackPosition: { x: 2, y: 1, z: 2 } });
    expect(nearPlan[0]!.estimatedLengthM).toBeCloseTo(3.9, 1); // (|0|+|2|+|0|)*1.2 + 1.5
    expect(nearPlan[0]!.cableSpecId).toBe('cable-kramer-c-hm-hm-pro');
    const far = planProjectorCableRuns({ ...near, rackPosition: { x: 80, y: 1, z: 60 } });
    expect(far[0]!.estimatedLengthM).toBeGreaterThan(100);
    expect(far[0]!.status).toBe('extender-required');
  });
});
