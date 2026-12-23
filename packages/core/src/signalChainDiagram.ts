import { resolveRackPosition } from './signalChain';
import type { AvRigLink, AvRigNode, AvRigState, VeldLuxProject } from './types';

export interface SignalVisualStyle {
  signal: AvRigLink['signal'];
  label: string;
  color: string;
  dashArray: string | null;
}

export const SIGNAL_VISUAL_STYLES: Record<AvRigLink['signal'], SignalVisualStyle> = {
  video: { signal: 'video', label: 'Video (solid)', color: '#67E8F9', dashArray: null },
  audio: { signal: 'audio', label: 'Audio (dashed)', color: '#2EE6A6', dashArray: '6 3' },
  control: { signal: 'control', label: 'Control (dotted)', color: '#FACC15', dashArray: '2 3' },
  sync: { signal: 'sync', label: 'Sync (dash-dot)', color: '#C084FC', dashArray: '8 3 2 3' },
};

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function columnForNode(node: AvRigNode): number {
  switch (node.category) {
    case 'media-server':
    case 'control-device':
      return 0;
    case 'switch':
    case 'display-controller':
      return 1;
    case 'av-over-ip':
      return 2;
    case 'projector-endpoint':
    case 'sensor-endpoint':
    case 'audio-endpoint':
    default:
      return 3;
  }
}

/**
 * Pure deterministic SVG generator for an AV Signal Chain topology diagram.
 * Differentiates signal planes by BOTH color AND stroke-dasharray pattern,
 * exposes `data-node-id` attributes for UI selection, and escapes XML safely.
 */
export function renderSignalChainDiagramSvg(
  rig: AvRigState,
  project?: Pick<VeldLuxProject, 'name' | 'rackPosition' | 'venue'>,
): string {
  const width = 920;
  const legendHeight = 46;

  if (!rig.nodes.length) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 180" width="100%" role="img" aria-label="AV Signal Chain Routing Diagram">`,
      `<rect x="0" y="0" width="${width}" height="180" rx="12" fill="#0C0D10" stroke="#2D313D"/>`,
      `<text x="460" y="94" text-anchor="middle" fill="#A6ABB8" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13">No AV signal nodes in active rig (${escapeXml(rig.method)})</text>`,
      `</svg>`,
    ].join('');
  }

  const columns: AvRigNode[][] = [[], [], [], []];
  for (const n of rig.nodes) {
    columns[columnForNode(n)]!.push(n);
  }
  const activeCols = columns
    .map((items, colIdx) => ({ colIdx, items }))
    .filter((c) => c.items.length > 0);

  const maxRows = Math.max(1, ...activeCols.map((c) => c.items.length));
  const rowStep = 56;
  const nodeW = 176;
  const nodeH = 40;
  const height = Math.max(240, legendHeight + 36 + maxRows * rowStep + 24);
  const colSpacing = activeCols.length > 1 ? (width - 80 - nodeW) / (activeCols.length - 1) : 0;

  const nodePos = new Map<string, { x: number; y: number; cx: number; cy: number; node: AvRigNode }>();
  activeCols.forEach((col, activeIdx) => {
    const x = Math.round(40 + activeIdx * colSpacing);
    col.items.forEach((node, rowIdx) => {
      const y = Math.round(legendHeight + 24 + rowIdx * rowStep);
      nodePos.set(node.id, {
        x,
        y,
        cx: x + nodeW / 2,
        cy: y + nodeH / 2,
        node,
      });
    });
  });

  const rackStr = project ? resolveRackPosition(project as VeldLuxProject) : null;
  const rackText = rackStr
    ? `Rack (${rackStr.x.toFixed(1)}, ${rackStr.y.toFixed(1)}, ${rackStr.z.toFixed(1)}) m`
    : 'Rack origin';

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="AV Signal Chain Routing Diagram">`,
    `<title>${escapeXml(`${project?.name ?? 'VeldLux'} — AV Signal Chain (${rig.method})`)}</title>`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="12" fill="#0C0D10" stroke="#2D313D"/>`,
    `<g class="diagram-legend">`,
    `<text x="20" y="24" fill="#F5F6FA" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="700">Legend · ${escapeXml(rig.method)} · ${escapeXml(rackText)}</text>`,
  ];

  const legendItems = Object.values(SIGNAL_VISUAL_STYLES);
  legendItems.forEach((st, idx) => {
    const lx = 430 + idx * 120;
    const dashAttr = st.dashArray ? ` stroke-dasharray="${st.dashArray}"` : '';
    parts.push(
      `<line x1="${lx}" y1="20" x2="${lx + 24}" y2="20" stroke="${st.color}" stroke-width="2.5"${dashAttr}/>`,
      `<text x="${lx + 30}" y="24" fill="#A6ABB8" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10">${escapeXml(st.label)}</text>`,
    );
  });
  parts.push(`<line x1="16" y1="${legendHeight}" x2="${width - 16}" y2="${legendHeight}" stroke="#1F222A" stroke-width="1"/>`);
  parts.push(`</g>`);

  // Links first (under nodes)
  parts.push(`<g class="diagram-links">`);
  rig.links.forEach((link, idx) => {
    const from = nodePos.get(link.fromNodeId);
    const to = nodePos.get(link.toNodeId);
    if (!from || !to) return;
    const style = SIGNAL_VISUAL_STYLES[link.signal] ?? SIGNAL_VISUAL_STYLES.video;
    const dashAttr = style.dashArray ? ` stroke-dasharray="${style.dashArray}"` : '';
    const offset = ((idx % 5) - 2) * 3;
    const x1 = from.x + nodeW;
    const y1 = from.cy + offset;
    const x2 = to.x;
    const y2 = to.cy + offset;
    const midX = Math.round((x1 + x2) / 2);
    const d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
    parts.push(
      `<path d="${d}" fill="none" stroke="${style.color}" stroke-width="1.8"${dashAttr} data-link-id="${escapeXml(link.id)}" data-signal="${escapeXml(link.signal)}" opacity="0.88">` +
        `<title>${escapeXml(`${link.signal.toUpperCase()} ${link.connectorFrom} -> ${link.connectorTo} (${link.lengthM}m)`)}</title>` +
        `</path>`,
    );
  });
  parts.push(`</g>`);

  // Nodes
  parts.push(`<g class="diagram-nodes">`);
  for (const [, pos] of nodePos) {
    const { x, y, node } = pos;
    const border =
      node.category === 'media-server'
        ? '#FF7849'
        : node.category === 'switch'
          ? '#67E8F9'
          : node.category === 'control-device'
            ? '#FACC15'
            : '#2EE6A6';
    const sub = node.specId ?? node.category;
    const refAttr = node.refEntityId ? ` data-ref-entity-id="${escapeXml(node.refEntityId)}"` : '';
    parts.push(
      `<g class="diagram-node" data-node-id="${escapeXml(node.id)}" data-category="${escapeXml(node.category)}"${refAttr} style="cursor:pointer">` +
        `<title>${escapeXml(`${node.label} (${sub})`)}</title>` +
        `<rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="7" fill="#15171C" stroke="${border}" stroke-width="1.4"/>` +
        `<text x="${x + 8}" y="${y + 16}" fill="#F5F6FA" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10.5" font-weight="600">${escapeXml(node.label.slice(0, 26))}</text>` +
        `<text x="${x + 8}" y="${y + 30}" fill="#A6ABB8" font-family="ui-monospace, SFMono-Regular, monospace" font-size="9">${escapeXml(sub.slice(0, 28))}</text>` +
        `</g>`,
    );
  }
  parts.push(`</g>`);
  parts.push(`</svg>`);
  return parts.join('');
}
