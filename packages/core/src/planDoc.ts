import { resolveStageDatum } from './datum';
import type { VeldLuxProject } from './types';

/**
 * A04 equipment P0 / F-11 — A3 scaled plan SVG (Floor Plan + Front Elevation + Side Section + Datum + Legend).
 *
 * Renders an A3-landscape layout drawing (420x297 mm) containing:
 *   - Top-Down Plan View (X/Z) at the stated print scale (default 1:100)
 *   - Front Elevation (X/Y)
 *   - Side Section (Z/Y)
 *   - Stage Datum origin marker & coordinates
 *   - Legend, scale bar, rig markers, and title block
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

export function planToSvg(
  project: VeldLuxProject,
  meta: PlanDocMeta,
  options: PlanSvgOptions = {},
): string {
  const printScale = options.printScale ?? 100;
  const sheet = A3_LANDSCAPE_MM;
  const margin = 15; // mm
  const titleH = 24; // mm reserved at bottom for title block
  const totalDrawW = sheet.width - 2 * margin;
  const drawH = sheet.height - 2 * margin - titleH;

  // Split drawing sheet cleanly: Plan view on left (65%), Elevation + Section + Legend on right (33%).
  const gapMm = 6;
  const planW = Math.round(totalDrawW * 0.64);
  const sideX = margin + planW + gapMm;
  const sideW = totalDrawW - planW - gapMm;
  const elevH = 85;
  const sectY = margin + elevH + gapMm;
  const sectH = 85;
  const legendY = sectY + sectH + gapMm;
  const legendH = Math.max(30, drawH - (elevH + sectH + 2 * gapMm));

  const venue = project.venue;
  const b = venue.bounds;
  const wx = Math.max(b.max.x - b.min.x, 1e-6);
  const wy = Math.max(b.max.y - b.min.y, 1e-6);
  const wz = Math.max(b.max.z - b.min.z, 1e-6);

  const fitMmPerM = Math.min(planW / wx, drawH / wz);
  const exactMmPerM = 1000 / printScale; // 1:100 -> 10 mm/m
  const mmPerM = Math.min(exactMmPerM, fitMmPerM);
  const actualPrintScale = Math.round(1000 / mmPerM);

  const cx = (b.min.x + b.max.x) / 2;
  const cy = (b.min.y + b.max.y) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const originX = margin + planW / 2;
  const originY = margin + drawH / 2;
  const px = (x: number): number => originX + (x - cx) * mmPerM;
  const py = (z: number): number => originY + (z - cz) * mmPerM;
  const r = (m: number): number => Math.max(m * mmPerM, 1.2);

  const datum = resolveStageDatum(project);
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.width}mm" height="${sheet.height}mm" viewBox="0 0 ${sheet.width} ${sheet.height}">`,
  );
  parts.push(`<rect x="0" y="0" width="${sheet.width}" height="${sheet.height}" fill="#ffffff"/>`);

  // Main Plan Border
  parts.push(
    `<rect x="${margin}" y="${margin}" width="${planW}" height="${drawH}" fill="none" stroke="#000000" stroke-width="0.4"/>`,
  );

  // Scale bar (top-left of Plan)
  const barMeters = 2;
  const barLen = barMeters * mmPerM;
  parts.push(
    `<line x1="${margin + 4}" y1="${margin + 8}" x2="${margin + 4 + barLen}" y2="${margin + 8}" stroke="#000000" stroke-width="0.8"/>`,
  );
  parts.push(
    `<line x1="${margin + 4}" y1="${margin + 6}" x2="${margin + 4}" y2="${margin + 10}" stroke="#000000" stroke-width="0.8"/>`,
  );
  parts.push(
    `<line x1="${margin + 4 + barLen}" y1="${margin + 6}" x2="${margin + 4 + barLen}" y2="${margin + 10}" stroke="#000000" stroke-width="0.8"/>`,
  );
  parts.push(
    `<text x="${margin + 4 + barLen + 2}" y="${margin + 9}" font-size="3.2" font-family="monospace" fill="#000000">${barMeters} m</text>`,
  );

  // Venue footprint & label
  parts.push(
    `<rect x="${n(px(b.min.x))}" y="${n(py(b.min.z))}" width="${n(wx * mmPerM)}" height="${n(wz * mmPerM)}" fill="#f4f4f4" stroke="#555555" stroke-width="0.5"/>`,
  );
  parts.push(
    `<text x="${n(px(b.min.x) + 2)}" y="${n(py(b.min.z) + 5)}" font-size="4" font-family="monospace" fill="#333333">${esc(venue.name)}</text>`,
  );

  for (const z of venue.floorZones ?? []) {
    parts.push(
      `<rect x="${n(px(z.minX))}" y="${n(py(z.minZ))}" width="${n((z.maxX - z.minX) * mmPerM)}" height="${n((z.maxZ - z.minZ) * mmPerM)}" fill="none" stroke="#888888" stroke-width="0.3" stroke-dasharray="2,1.5"/>`,
    );
    parts.push(
      `<text x="${n(px(z.minX) + 1)}" y="${n(py(z.minZ) + 3.5)}" font-size="2.6" font-family="monospace" fill="#888888">${esc(z.sector)}</text>`,
    );
  }

  // Stage Datum Crosshair in Plan
  const dx = px(datum.originM.x);
  const dz = py(datum.originM.z);
  parts.push(`<line x1="${n(dx - 3)}" y1="${n(dz)}" x2="${n(dx + 3)}" y2="${n(dz)}" stroke="#b91c1c" stroke-width="0.5"/>`);
  parts.push(`<line x1="${n(dx)}" y1="${n(dz - 3)}" x2="${n(dx)}" y2="${n(dz + 3)}" stroke="#b91c1c" stroke-width="0.5"/>`);
  parts.push(`<circle cx="${n(dx)}" cy="${n(dz)}" r="1.5" fill="none" stroke="#b91c1c" stroke-width="0.4"/>`);
  parts.push(
    `<text x="${n(dx + 2.5)}" y="${n(dz - 1.5)}" font-size="2.6" font-family="monospace" fill="#b91c1c">${esc(datum.label)}</text>`,
  );

  // Projectors & Fixtures in Plan
  for (const h of project.projectors) {
    parts.push(
      `<rect x="${n(px(h.position.x) - r(0.4))}" y="${n(py(h.position.z) - r(0.4))}" width="${n(2 * r(0.4))}" height="${n(2 * r(0.4))}" fill="#1a56db" stroke="#000000" stroke-width="0.3"/>`,
    );
    parts.push(
      `<text x="${n(px(h.position.x) + r(0.4) + 1)}" y="${n(py(h.position.z) + 1.2)}" font-size="2.5" font-family="monospace" fill="#1a56db">${esc(h.name ?? UNKNOWN)}</text>`,
    );
  }
  for (const f of project.fixtures) {
    parts.push(
      `<circle cx="${n(px(f.position.x))}" cy="${n(py(f.position.z))}" r="${n(r(0.35))}" fill="#0a7d33" stroke="#000000" stroke-width="0.3"/>`,
    );
    parts.push(
      `<text x="${n(px(f.position.x) + r(0.35) + 1)}" y="${n(py(f.position.z) + 1.2)}" font-size="2.5" font-family="monospace" fill="#0a7d33">${esc(f.name ?? UNKNOWN)}</text>`,
    );
  }

  // FRONT ELEVATION (X vs Y)
  const elevScale = Math.min((sideW - 14) / wx, (elevH - 18) / wy);
  const ex = (x: number) => sideX + sideW / 2 + (x - cx) * elevScale;
  const ey = (y: number) => margin + 12 + (elevH - 18) / 2 - (y - cy) * elevScale;
  parts.push(`<rect x="${sideX}" y="${margin}" width="${sideW}" height="${elevH}" fill="none" stroke="#000000" stroke-width="0.4"/>`);
  parts.push(`<text x="${sideX + 3}" y="${margin + 5.5}" font-size="3" font-family="monospace" fill="#000000">FRONT ELEVATION (X / Y) 1:${Math.round(1000 / elevScale)}</text>`);
  parts.push(
    `<rect x="${n(ex(b.min.x))}" y="${n(ey(b.max.y))}" width="${n(wx * elevScale)}" height="${n(wy * elevScale)}" fill="#f9fafb" stroke="#555555" stroke-width="0.4"/>`,
  );
  for (const t of venue.trusses) {
    parts.push(`<line x1="${n(ex(b.min.x))}" y1="${n(ey(t.yRig))}" x2="${n(ex(b.max.x))}" y2="${n(ey(t.yRig))}" stroke="#9ca3af" stroke-width="0.3" stroke-dasharray="1.5,1"/>`);
  }
  for (const h of project.projectors) {
    parts.push(`<rect x="${n(ex(h.position.x) - 1.2)}" y="${n(ey(h.position.y) - 1.2)}" width="2.4" height="2.4" fill="#1a56db"/>`);
  }
  for (const f of project.fixtures) {
    parts.push(`<circle cx="${n(ex(f.position.x))}" cy="${n(ey(f.position.y))}" r="1.2" fill="#0a7d33"/>`);
  }

  // SIDE SECTION (Z vs Y)
  const sectScale = Math.min((sideW - 14) / wz, (sectH - 18) / wy);
  const sx = (z: number) => sideX + sideW / 2 + (z - cz) * sectScale;
  const sy = (y: number) => sectY + 12 + (sectH - 18) / 2 - (y - cy) * sectScale;
  parts.push(`<rect x="${sideX}" y="${sectY}" width="${sideW}" height="${sectH}" fill="none" stroke="#000000" stroke-width="0.4"/>`);
  parts.push(`<text x="${sideX + 3}" y="${sectY + 5.5}" font-size="3" font-family="monospace" fill="#000000">SIDE SECTION (Z / Y) 1:${Math.round(1000 / sectScale)}</text>`);
  parts.push(
    `<rect x="${n(sx(b.min.z))}" y="${n(sy(b.max.y))}" width="${n(wz * sectScale)}" height="${n(wy * sectScale)}" fill="#f9fafb" stroke="#555555" stroke-width="0.4"/>`,
  );
  for (const h of project.projectors) {
    parts.push(`<rect x="${n(sx(h.position.z) - 1.2)}" y="${n(sy(h.position.y) - 1.2)}" width="2.4" height="2.4" fill="#1a56db"/>`);
  }
  for (const f of project.fixtures) {
    parts.push(`<circle cx="${n(sx(f.position.z))}" cy="${n(sy(f.position.y))}" r="1.2" fill="#0a7d33"/>`);
  }

  // LEGEND & DATUM SUMMARY
  parts.push(`<rect x="${sideX}" y="${legendY}" width="${sideW}" height="${legendH}" fill="none" stroke="#000000" stroke-width="0.4"/>`);
  parts.push(`<text x="${sideX + 3}" y="${legendY + 5.5}" font-size="3" font-family="monospace" fill="#000000">LEGEND &amp; STAGE DATUM</text>`);
  parts.push(`<rect x="${sideX + 4}" y="${legendY + 8}" width="2.5" height="2.5" fill="#1a56db"/><text x="${sideX + 9}" y="${legendY + 10.2}" font-size="2.6" font-family="monospace" fill="#111111">Projector (${project.projectors.length})</text>`);
  parts.push(`<circle cx="${sideX + 5.2}" cy="${legendY + 15}" r="1.3" fill="#0a7d33"/><text x="${sideX + 9}" y="${legendY + 16}" font-size="2.6" font-family="monospace" fill="#111111">Stage Fixture (${project.fixtures.length})</text>`);
  parts.push(`<circle cx="${sideX + 5.2}" cy="${legendY + 20.5}" r="1.3" fill="none" stroke="#b91c1c" stroke-width="0.5"/><text x="${sideX + 9}" y="${legendY + 21.5}" font-size="2.6" font-family="monospace" fill="#b91c1c">Datum: ${esc(datum.label)} (${datum.originM.x.toFixed(1)}, ${datum.originM.y.toFixed(1)}, ${datum.originM.z.toFixed(1)} m)</text>`);
  parts.push(`<text x="${sideX + 4}" y="${legendY + 27}" font-size="2.5" font-family="monospace" fill="#444444">LED Walls: ${(project.ledWalls ?? []).length} | Trusses: ${venue.trusses.length} | Unit: ${datum.displayUnit}</text>`);

  // TITLE BLOCK
  const ty = sheet.height - titleH + 6;
  parts.push(`<line x1="${margin}" y1="${sheet.height - titleH}" x2="${sheet.width - margin}" y2="${sheet.height - titleH}" stroke="#000000" stroke-width="0.5"/>`);
  parts.push(
    `<text x="${margin + 2}" y="${ty}" font-size="4" font-family="monospace" fill="#000000">VELDLUX A3 SCALED PLAN (PLAN + ELEVATION + SECTION) — ${esc(project.name)}</text>`,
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
