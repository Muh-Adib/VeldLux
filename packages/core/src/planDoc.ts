import type { VeldLuxProject } from './types';

/**
 * A04 equipment P0 — slice 7 (b): A3 scaled plan SVG (F-11, pure core).
 *
 * Renders a top-down (plan view) A3-landscape layout drawing as SVG with a
 * scale bar and real meter coordinates taken verbatim from the venue bounds
 * and the placed rig. The 1:1 meter scale is guaranteed by the venue contract
 * itself (1 unit = 1 m); the drawing is printed at a stated print scale
 * (default 1:100) so the sheet can be dimension-checked with a scale rule.
 * Nothing is invented: fixture/projector positions come from the snapshot,
 * unknown fields stay Unknown, all values are planning estimates.
 */

export interface PlanDocMeta {
  /** Human-readable project label (never contains secrets). */
  projectName: string;
  /** ISO date the snapshot was taken (YYYY-MM-DD). */
  snapshotDate: string;
  /** Short revision identifier for traceability. */
  revision: string;
}

/** A3 landscape sheet in millimeters. */
export const A3_LANDSCAPE_MM = { width: 420, height: 297 } as const;

export interface PlanSvgOptions {
  /** Print scale denominator (e.g. 100 for 1:100). Default 100. */
  printScale?: number;
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const n = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '0.00');

const UNKNOWN = 'Unknown';

/**
 * Builds a deterministic A3-landscape plan-view SVG (units: mm on the sheet).
 * The world X/Z plane maps onto the sheet at the given print scale, centered
 * on the venue bounds with a title block, scale bar and legend.
 */
export function planToSvg(
  project: VeldLuxProject,
  meta: PlanDocMeta,
  options: PlanSvgOptions = {},
): string {
  const printScale = options.printScale ?? 100;
  const sheet = A3_LANDSCAPE_MM;
  const margin = 15; // mm
  const titleH = 22; // mm reserved at bottom for title block
  const drawW = sheet.width - 2 * margin;
  const drawH = sheet.height - 2 * margin - titleH;

  const venue = project.venue;
  const b = venue.bounds;
  const wx = b.max.x - b.min.x;
  const wz = b.max.z - b.min.z;

  // mm-per-meter so the whole venue fits inside the drawing area, but not
  // exceeding the exact print scale (the drawing never up-scales past 1:printScale).
  const fitMmPerM = Math.min(drawW / Math.max(wx, 1e-6), drawH / Math.max(wz, 1e-6));
  const exactMmPerM = 1000 / printScale; // e.g. 1:100 -> 10 mm per m
  const mmPerM = Math.min(exactMmPerM, fitMmPerM);
  const actualPrintScale = Math.round(1000 / mmPerM);

  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const originX = margin + drawW / 2;
  const originY = margin + drawH / 2;
  const px = (x: number): number => originX + (x - cx) * mmPerM;
  const py = (z: number): number => originY + (z - cz) * mmPerM;
  const r = (m: number): number => Math.max(m * mmPerM, 1.2); // marker radius, min visible

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.width}mm" height="${sheet.height}mm" viewBox="0 0 ${sheet.width} ${sheet.height}">`,
  );
  parts.push(`<rect x="0" y="0" width="${sheet.width}" height="${sheet.height}" fill="#ffffff"/>`);
  parts.push(
    `<rect x="${margin}" y="${margin}" width="${drawW}" height="${drawH}" fill="none" stroke="#000000" stroke-width="0.4"/>`,
  );

  // Scale bar: a 2 m reference bar drawn in sheet mm at the top-left.
  const barMeters = 2;
  const barLen = barMeters * mmPerM;
  parts.push(
    `<line x1="${margin}" y1="${margin + 6}" x2="${margin + barLen}" y2="${margin + 6}" stroke="#000000" stroke-width="0.8"/>`,
  );
  parts.push(
    `<line x1="${margin}" y1="${margin + 4}" x2="${margin}" y2="${margin + 8}" stroke="#000000" stroke-width="0.8"/>`,
  );
  parts.push(
    `<line x1="${margin + barLen}" y1="${margin + 4}" x2="${margin + barLen}" y2="${margin + 8}" stroke="#000000" stroke-width="0.8"/>`,
  );
  parts.push(
    `<text x="${margin + barLen + 2}" y="${margin + 7}" font-size="3.2" font-family="monospace" fill="#000000">${barMeters} m</text>`,
  );

  // Venue outline (top-down rectangle of the bounds) + label.
  parts.push(
    `<rect x="${n(px(b.min.x))}" y="${n(py(b.min.z))}" width="${n(wx * mmPerM)}" height="${n(wz * mmPerM)}" fill="#f4f4f4" stroke="#555555" stroke-width="0.5"/>`,
  );
  parts.push(
    `<text x="${n(px(b.min.x) + 2)}" y="${n(py(b.min.z) + 5)}" font-size="4" font-family="monospace" fill="#555555">${esc(venue.name)}</text>`,
  );

  // Walkable floor zones (dashed), when present.
  const zones = venue.floorZones ?? [];
  for (const z of zones) {
    parts.push(
      `<rect x="${n(px(z.minX))}" y="${n(py(z.minZ))}" width="${n((z.maxX - z.minX) * mmPerM)}" height="${n((z.maxZ - z.minZ) * mmPerM)}" fill="none" stroke="#888888" stroke-width="0.3" stroke-dasharray="2,1.5"/>`,
    );
    parts.push(
      `<text x="${n(px(z.minX) + 1)}" y="${n(py(z.minZ) + 3.5)}" font-size="2.6" font-family="monospace" fill="#888888">${esc(z.sector)}</text>`,
    );
  }

  // Projector heads: blue squares with labels.
  for (const h of project.projectors) {
    parts.push(
      `<rect x="${n(px(h.position.x) - r(0.4))}" y="${n(py(h.position.z) - r(0.4))}" width="${n(2 * r(0.4))}" height="${n(2 * r(0.4))}" fill="#1a56db" stroke="#000000" stroke-width="0.3"/>`,
    );
    parts.push(
      `<text x="${n(px(h.position.x) + r(0.4) + 1)}" y="${n(py(h.position.z) + 1.2)}" font-size="2.6" font-family="monospace" fill="#1a56db">${esc(h.name ?? UNKNOWN)}</text>`,
    );
  }

  // Stage fixtures: green circles with labels.
  for (const f of project.fixtures) {
    parts.push(
      `<circle cx="${n(px(f.position.x))}" cy="${n(py(f.position.z))}" r="${n(r(0.35))}" fill="#0a7d33" stroke="#000000" stroke-width="0.3"/>`,
    );
    parts.push(
      `<text x="${n(px(f.position.x) + r(0.35) + 1)}" y="${n(py(f.position.z) + 1.2)}" font-size="2.6" font-family="monospace" fill="#0a7d33">${esc(f.name ?? UNKNOWN)}</text>`,
    );
  }

  // Title block.
  const ty = sheet.height - titleH + 6;
  parts.push(`<line x1="${margin}" y1="${sheet.height - titleH}" x2="${sheet.width - margin}" y2="${sheet.height - titleH}" stroke="#000000" stroke-width="0.5"/>`);
  parts.push(
    `<text x="${margin + 2}" y="${ty}" font-size="4" font-family="monospace" fill="#000000">VELDLUX A3 SCALED PLAN (TOP-DOWN) — ${esc(project.name)}</text>`,
  );
  parts.push(
    `<text x="${margin + 2}" y="${ty + 5}" font-size="3" font-family="monospace" fill="#000000">rev ${esc(meta.revision)} — snapshot ${esc(meta.snapshotDate)} — print scale 1:${actualPrintScale} (target 1:${printScale}) — 1 unit = 1 m</text>`,
  );
  parts.push(
    `<text x="${margin + 2}" y="${ty + 9}" font-size="3" font-family="monospace" fill="#000000">scale verified: ${venue.scaleVerified === true ? 'YES' : 'NOT VERIFIED'}${venue.scaleReference ? ` (${esc(venue.scaleReference)})` : ''}</text>`,
  );
  parts.push(
    `<text x="${margin + 2}" y="${ty + 13}" font-size="2.6" font-family="monospace" fill="#444444">Planning estimate, not a measured field result. Validate scale on the printed sheet with a scale rule before site use.</text>`,
  );

  parts.push('</svg>');
  return parts.join('\n');
}
