import { describe, expect, test } from 'bun:test';
import {
  buildProjectInventory,
  createProjectFromPreset,
  renderSignalChainDiagramSvg,
  riderToText,
  synthesizeAvRigForProject,
  type AvRigState,
} from '../src';

describe('D3: AV Signal Chain Routing Diagram SVG & Rider inclusion', () => {
  test('renders accessible SVG with distinct colors + stroke-dasharray per signal, node data-ids & legend', () => {
    const project = createProjectFromPreset('magic-splash-27pj-xcross');
    const baseRig = synthesizeAvRigForProject(project, 'mediaserver-gpu', { powerControl: 'pjlink' });
    const rigWithAudio: AvRigState = {
      ...baseRig,
      nodes: [
        ...baseRig.nodes,
        {
          id: 'node-audio-1',
          label: 'Main PA <L&R> "FOH"',
          category: 'audio-endpoint',
        },
      ],
      links: [
        ...baseRig.links,
        {
          id: 'link-audio-1',
          fromNodeId: 'node-ms-1',
          toNodeId: 'node-audio-1',
          signal: 'audio',
          connectorFrom: 'XLR',
          connectorTo: 'XLR',
          lengthM: 12,
        },
      ],
    };

    const svg = renderSignalChainDiagramSvg(rigWithAudio, project);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox=');
    // Node attributes + XSS/XML escaping
    expect(svg).toContain('data-node-id="node-ms-1"');
    expect(svg).toContain('data-node-id="node-audio-1"');
    expect(svg).toContain('Main PA &lt;L&amp;R&gt; &quot;FOH&quot;');
    expect(svg).not.toContain('<L&R>');
    // Distinct stroke-dasharray patterns per signal type
    expect(svg).toContain('data-signal="video"');
    expect(svg).toContain('data-signal="audio"');
    expect(svg).toContain('data-signal="control"');
    expect(svg).toContain('stroke-dasharray="6 3"'); // audio dashed
    expect(svg).toContain('stroke-dasharray="2 3"'); // control dotted
    if (rigWithAudio.links.some((l) => l.signal === 'sync')) {
      expect(svg).toContain('data-signal="sync"');
      expect(svg).toContain('stroke-dasharray="8 3 2 3"'); // sync dash-dot
    }
    expect(svg).toContain('Legend');
  });

  test('handles empty rig gracefully and integrates routing section into Rider output', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const emptyRig: AvRigState = {
      method: 'direct-hdmi',
      powerControl: 'manual',
      standbyCommunicationOn: false,
      nodes: [],
      links: [],
    };
    const emptySvg = renderSignalChainDiagramSvg(emptyRig, project);
    expect(emptySvg.startsWith('<svg')).toBe(true);
    expect(emptySvg).toContain('No AV signal nodes');

    const withRig = {
      ...project,
      avRig: synthesizeAvRigForProject(project, 'direct-hdmi'),
    };
    const inv = buildProjectInventory(withRig);
    const rider = riderToText(withRig, inv, null, {
      projectName: withRig.name,
      snapshotDate: '2026-12-11',
      revision: 'r1',
    });
    expect(rider).toContain('## AV Signal Chain Routing');
    expect(rider).toContain('direct-hdmi');
  });
});
