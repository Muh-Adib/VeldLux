import { resolveStageDatum } from './datum';
import type { EquipmentInventory } from './equipment';
import type { BomQcReport } from './bomQc';
import { planToSvg, type PlanDocMeta, type PlanSvgOptions } from './planDoc';
import { riderToText, type RiderDocMeta } from './riderDoc';
import type { VeldLuxProject } from './types';

/**
 * F-11 Zero-Dependency Vector PDF 1.4 Writer (pure core).
 *
 * Produces deterministic, offline PDF 1.4 files:
 *  - `riderToPdf`: A4 Portrait ([0 0 595.28 841.89]) Technical Rider
 *  - `planToPdf`:  A3 Landscape ([0 0 1190.55 841.89]) Scaled Floor Plan, Elevation & Section
 *
 * Standard Type1 Helvetica / Helvetica-Bold fonts + WinAnsi/ASCII escaping ensure
 * zero external binary/font dependencies and byte-exact deterministic exports.
 */

const PT_PER_MM = 72 / 25.4;
export const A4_MEDIABOX = [0, 0, 595.28, 841.89] as const;
export const A3_MEDIABOX = [0, 0, 1190.55, 841.89] as const;

const enc = new TextEncoder();

function toAscii(s: string): string {
  return s
    .replace(/×/g, 'x')
    .replace(/·/g, '|')
    .replace(/→/g, '->')
    .replace(/±/g, '+/-')
    .replace(/[—–]/g, '-')
    .replace(/°/g, ' deg')
    .replace(/Ø/g, 'Dia ')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function pdfEscape(s: string): string {
  return toAscii(s)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function finiteOr(v: number | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function fmtPt(v: number): string {
  return Number.isFinite(v) ? v.toFixed(2) : '0.00';
}

interface PdfPageSpec {
  width: number;
  height: number;
  stream: string;
}

function assemblePdf(pages: PdfPageSpec[]): Uint8Array {
  // Object map (1-based IDs):
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold,
  // then pairs of (Page obj, Content stream obj) per page.
  const pageIds: number[] = [];
  const bodies: string[] = new Array(4 + pages.length * 2).fill('');

  bodies[2] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  bodies[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';

  pages.forEach((pg, i) => {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    pageIds.push(pageId);

    const streamBytes = enc.encode(pg.stream);
    bodies[pageId - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmtPt(pg.width)} ${fmtPt(pg.height)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    bodies[contentId - 1] =
      `<< /Length ${streamBytes.length} >>\nstream\n${pg.stream}\nendstream`;
  });

  bodies[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  bodies[1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`;

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    cursor += b.length;
  };

  pushStr('%PDF-1.4\n');
  for (let i = 0; i < bodies.length; i++) {
    offsets.push(cursor);
    pushStr(`${i + 1} 0 obj\n${bodies[i]}\nendobj\n`);
  }

  const xrefStart = cursor;
  pushStr(`xref\n0 ${bodies.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (const off of offsets) {
    pushStr(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  const out = new Uint8Array(cursor);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function wrapLine(line: string, maxChars: number): string[] {
  const ascii = toAscii(line);
  if (ascii.length <= maxChars) return [ascii];
  const indent = ascii.match(/^\s*/)?.[0] ?? '';
  const words = ascii.trim().split(/\s+/);
  const out: string[] = [];
  let current = indent;
  for (const w of words) {
    if (current.length + w.length + 1 > maxChars && current.trim().length > 0) {
      out.push(current);
      current = `${indent}  ${w}`;
    } else {
      current = current.trim().length === 0 ? `${indent}${w}` : `${current} ${w}`;
    }
  }
  if (current.trim().length > 0) out.push(current);
  return out.length > 0 ? out : [''];
}

/**
 * Renders deterministic A4 Portrait Technical Rider PDF from the canonical `riderToText` contract.
 */
export function riderToPdf(
  project: VeldLuxProject,
  inventory: EquipmentInventory,
  qc: BomQcReport | null,
  meta: RiderDocMeta,
): Uint8Array {
  const [, , pageW, pageH] = A4_MEDIABOX;
  const rawText = riderToText(project, inventory, qc, meta);
  const wrappedLines = rawText.split('\n').flatMap((line) => wrapLine(line, 94));

  const topY = pageH - 72;
  const bottomY = 58;
  const lineH = 12;
  const linesPerPage = Math.max(10, Math.floor((topY - bottomY) / lineH));

  const chunks: string[][] = [];
  for (let i = 0; i < wrappedLines.length; i += linesPerPage) {
    chunks.push(wrappedLines.slice(i, i + linesPerPage));
  }
  if (chunks.length === 0) chunks.push(['VeldLux Technical Rider']);

  const pages: PdfPageSpec[] = chunks.map((lines, pageIdx) => {
    const ops: string[] = [];
    // Header bar
    ops.push('0.06 0.08 0.12 rg');
    ops.push(`36 ${fmtPt(pageH - 54)} ${fmtPt(pageW - 72)} 34 re f`);
    ops.push('1 1 1 rg');
    ops.push(
      `BT /F2 11 Tf 44 ${fmtPt(pageH - 34)} Td (${pdfEscape(`VELDLUX TECHNICAL RIDER (A4) - ${meta.projectName}`)}) Tj ET`,
    );
    ops.push('0.65 0.85 0.95 rg');
    ops.push(
      `BT /F1 8 Tf 44 ${fmtPt(pageH - 46)} Td (${pdfEscape(`Rev: ${meta.revision} | Date: ${meta.snapshotDate} | Provenance: ${inventory.provenance}`)}) Tj ET`,
    );

    // Body lines
    let y = topY;
    for (const line of lines) {
      const isHeading = line.startsWith('#') || (line.endsWith(':') && !line.startsWith('-'));
      const font = isHeading ? 'F2' : 'F1';
      const size = line.startsWith('# ') ? 10 : isHeading ? 9 : 8.2;
      if (isHeading) {
        ops.push('0.05 0.15 0.30 rg');
      } else {
        ops.push('0.12 0.14 0.18 rg');
      }
      ops.push(`BT /${font} ${size} Tf 40 ${fmtPt(y)} Td (${pdfEscape(line)}) Tj ET`);
      y -= lineH;
    }

    // Footer + Disclaimer + Page count
    ops.push('0.78 0.82 0.88 RG 0.5 w');
    ops.push(`36 42 m ${fmtPt(pageW - 36)} 42 l S`);
    ops.push('0.35 0.40 0.48 rg');
    ops.push(
      `BT /F1 7.5 Tf 40 30 Td (${pdfEscape('Estimated planning output only (NOT measured field results). Verify on site before rigging.')}) Tj ET`,
    );
    ops.push(
      `BT /F2 8 Tf ${fmtPt(pageW - 86)} 30 Td (${pdfEscape(`Page ${pageIdx + 1}/${chunks.length}`)}) Tj ET`,
    );

    return { width: pageW, height: pageH, stream: ops.join('\n') };
  });

  return assemblePdf(pages);
}

/**
 * Renders deterministic A3 Landscape Scaled Engineering Plan PDF
 * containing true vector Floor Plan (X/Z), Front Elevation (X/Y), Side Section (Z/Y),
 * Stage Datum marker, scale bar, legend, and title block.
 */
export function planToPdf(
  project: VeldLuxProject,
  meta: PlanDocMeta,
  options: PlanSvgOptions = {},
): Uint8Array {
  const [, , pageW, pageH] = A3_MEDIABOX; // 420 x 297 mm in points
  const mm = (vMm: number) => vMm * PT_PER_MM;
  // Flip top-down mm Y coordinates into bottom-up PDF user-space points:
  const ptX = (xMm: number) => mm(xMm);
  const ptY = (yMm: number) => pageH - mm(yMm);

  // Also ensure consistency with SVG metadata calculation
  void planToSvg(project, meta, options);

  const rawPrintScale = options.printScale;
  const printScale =
    typeof rawPrintScale === 'number' && Number.isFinite(rawPrintScale) && rawPrintScale > 0
      ? rawPrintScale
      : 100;
  const margin = 15;
  const titleH = 24;
  const sheetW = 420;
  const sheetH = 297;
  const totalDrawW = sheetW - 2 * margin;
  const drawH = sheetH - 2 * margin - titleH;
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
  const rawB = venue.bounds;
  const minX = finiteOr(rawB?.min?.x, -10);
  const maxX = Math.max(minX + 0.1, finiteOr(rawB?.max?.x, 10));
  const minY = finiteOr(rawB?.min?.y, 0);
  const maxY = Math.max(minY + 0.1, finiteOr(rawB?.max?.y, 6));
  const minZ = finiteOr(rawB?.min?.z, -10);
  const maxZ = Math.max(minZ + 0.1, finiteOr(rawB?.max?.z, 10));
  const b = { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
  const wx = Math.max(b.max.x - b.min.x, 1e-6);
  const wy = Math.max(b.max.y - b.min.y, 1e-6);
  const wz = Math.max(b.max.z - b.min.z, 1e-6);

  const fitMmPerM = Math.min(planW / wx, drawH / wz);
  const exactMmPerM = 1000 / printScale;
  const mmPerM = Math.min(exactMmPerM, fitMmPerM);
  const actualPrintScale = Math.round(1000 / mmPerM);

  const cx = (b.min.x + b.max.x) / 2;
  const cy = (b.min.y + b.max.y) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const originX = margin + planW / 2;
  const originY = margin + drawH / 2;
  const mapX = (x: number) => originX + (x - cx) * mmPerM;
  const mapZ = (z: number) => originY + (z - cz) * mmPerM;
  const datum = resolveStageDatum(project);

  const ops: string[] = [];
  const drawRectMm = (xMm: number, yMm: number, wMm: number, hMm: number, mode: 'S' | 'f' | 'B' = 'S') => {
    ops.push(`${fmtPt(ptX(xMm))} ${fmtPt(pageH - mm(yMm + hMm))} ${fmtPt(mm(wMm))} ${fmtPt(mm(hMm))} re ${mode}`);
  };
  const drawLineMm = (x1: number, y1: number, x2: number, y2: number) => {
    ops.push(`${fmtPt(ptX(x1))} ${fmtPt(ptY(y1))} m ${fmtPt(ptX(x2))} ${fmtPt(ptY(y2))} l S`);
  };
  const drawTextMm = (xMm: number, yMm: number, text: string, sizePt = 7.5, bold = false) => {
    ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${sizePt} Tf ${fmtPt(ptX(xMm))} ${fmtPt(ptY(yMm))} Td (${pdfEscape(text)}) Tj ET`,
    );
  };

  // Sheet border + framing
  ops.push('1 1 1 rg');
  drawRectMm(0, 0, sheetW, sheetH, 'f');
  ops.push('0.10 0.14 0.22 RG 0.8 w');
  drawRectMm(margin / 2, margin / 2, sheetW - margin, sheetH - margin, 'S');
  ops.push('0.55 0.62 0.72 RG 0.5 w');
  drawRectMm(margin, margin, planW, drawH, 'S');
  drawRectMm(sideX, margin, sideW, elevH, 'S');
  drawRectMm(sideX, sectY, sideW, sectH, 'S');
  drawRectMm(sideX, legendY, sideW, legendH, 'S');

  // Panel headers
  ops.push('0.05 0.12 0.24 rg');
  drawTextMm(margin + 2, margin + 5, `FLOOR PLAN (X/Z) - Scale 1:${actualPrintScale} (target 1:${printScale})`, 8.5, true);
  drawTextMm(sideX + 2, margin + 5, 'FRONT ELEVATION (X/Y)', 8, true);
  drawTextMm(sideX + 2, sectY + 5, 'SIDE SECTION (Z/Y)', 8, true);
  drawTextMm(sideX + 2, legendY + 5, 'LEGEND & RIG SUMMARY', 8, true);

  // Venue Floor Outline
  const vx1 = mapX(b.min.x);
  const vz1 = mapZ(b.min.z);
  ops.push('0.94 0.96 0.98 rg 0.08 0.30 0.55 RG 1.1 w');
  drawRectMm(vx1, vz1, wx * mmPerM, wz * mmPerM, 'B');

  // Stage Datum Crosshair in Floor Plan
  const dxMm = mapX(datum.originM.x);
  const dzMm = mapZ(datum.originM.z);
  ops.push('0.85 0.15 0.15 RG 1.2 w');
  drawLineMm(dxMm - 4, dzMm, dxMm + 4, dzMm);
  drawLineMm(dxMm, dzMm - 4, dxMm, dzMm + 4);
  ops.push('0.70 0.08 0.08 rg');
  drawTextMm(dxMm + 3, dzMm - 2, `DATUM (${datum.label})`, 6.5, true);

  // LED Walls in Floor Plan
  for (const wall of project.ledWalls ?? []) {
    const wxMm = mapX(wall.origin.x);
    const wzMm = mapZ(wall.origin.z);
    ops.push('0.05 0.65 0.85 RG 1.8 w');
    drawLineMm(wxMm - 3, wzMm, wxMm + 3, wzMm);
    ops.push('0.02 0.35 0.50 rg');
    drawTextMm(wxMm + 2, wzMm + 3, `LED:${wall.name}(${wall.cols}x${wall.rows})`, 6, false);
  }

  // Projectors + optical aim rays in Floor Plan
  for (const pj of project.projectors) {
    const pxMm = mapX(pj.position.x);
    const pzMm = mapZ(pj.position.z);
    const yaw = (pj.yawDeg * Math.PI) / 180;
    const throwM = Math.max(2, Math.min(8, wz * 0.4));
    const txMm = mapX(pj.position.x + Math.sin(yaw) * throwM);
    const tzMm = mapZ(pj.position.z + Math.cos(yaw) * throwM);
    ops.push('0.05 0.55 0.75 RG 0.6 w [2 2] 0 d');
    drawLineMm(pxMm, pzMm, txMm, tzMm);
    ops.push('[] 0 d 0.02 0.25 0.45 RG 0.10 0.50 0.85 rg');
    drawRectMm(pxMm - 1.5, pzMm - 1.5, 3, 3, 'B');
    ops.push('0.05 0.10 0.20 rg');
    drawTextMm(pxMm + 2.2, pzMm + 1, pj.name, 5.8, false);
  }

  // Stage Fixtures in Floor Plan
  for (const fx of project.fixtures) {
    const fxMm = mapX(fx.position.x);
    const fzMm = mapZ(fx.position.z);
    ops.push('0.85 0.45 0.05 rg 0.55 0.25 0.02 RG 0.7 w');
    drawRectMm(fxMm - 1.1, fzMm - 1.1, 2.2, 2.2, 'B');
  }

  // Elevation & Section boxes (vector scaled X/Y and Z/Y silhouettes + projectors/fixtures)
  const drawOrthoSide = (
    boxX: number,
    boxY: number,
    boxW: number,
    boxH: number,
    spanU: number,
    minU: number,
    getPos: (p: { x: number; y: number; z: number }) => { u: number; v: number },
    label: string,
  ) => {
    const pad = 8;
    const scaleOrtho = Math.min((boxW - 2 * pad) / Math.max(spanU, 1e-6), (boxH - 18) / wy);
    const u0 = boxX + pad;
    const baseYMm = boxY + boxH - 8;
    const mapU = (u: number) => u0 + (u - minU) * scaleOrtho;
    const mapV = (y: number) => baseYMm - (y - b.min.y) * scaleOrtho;

    ops.push('0.96 0.97 0.99 rg 0.20 0.32 0.50 RG 0.8 w');
    const venH = wy * scaleOrtho;
    drawRectMm(u0, baseYMm - venH, spanU * scaleOrtho, venH, 'B');
    for (const pj of project.projectors) {
      const { u, v } = getPos(pj.position);
      ops.push('0.10 0.50 0.85 rg');
      drawRectMm(mapU(u) - 1, mapV(v) - 1, 2, 2, 'f');
    }
    for (const fx of project.fixtures) {
      const { u, v } = getPos(fx.position);
      ops.push('0.85 0.45 0.05 rg');
      drawRectMm(mapU(u) - 0.9, mapV(v) - 0.9, 1.8, 1.8, 'f');
    }
    ops.push('0.25 0.30 0.38 rg');
    drawTextMm(boxX + 3, boxY + boxH - 2, `${label} (H=${wy.toFixed(2)} m)`, 6.5, false);
  };

  drawOrthoSide(
    sideX,
    margin,
    sideW,
    elevH,
    wx,
    b.min.x,
    (p) => ({ u: p.x, v: p.y }),
    `Width=${wx.toFixed(2)} m`,
  );
  drawOrthoSide(
    sideX,
    sectY,
    sideW,
    sectH,
    wz,
    b.min.z,
    (p) => ({ u: p.z, v: p.y }),
    `Depth=${wz.toFixed(2)} m`,
  );

  // Legend details
  ops.push('0.15 0.20 0.28 rg');
  drawTextMm(sideX + 4, legendY + 13, `Projectors: ${project.projectors.length} | Fixtures: ${project.fixtures.length} | LED Walls: ${(project.ledWalls ?? []).length}`, 7, false);
  drawTextMm(sideX + 4, legendY + 21, `Scale Verified: ${venue.scaleVerified === true ? 'YES (1:1 m)' : 'NOT VERIFIED'}`, 7, false);
  drawTextMm(sideX + 4, legendY + 29, `Datum: ${datum.label} (${datum.originM.x}, ${datum.originM.y}, ${datum.originM.z}) m`, 7, false);
  drawTextMm(sideX + 4, legendY + 37, `Markers: Blue Sq = Projector | Orange Sq = Fixture | Red Cross = Stage Datum`, 6.5, false);

  // Scale Bar at bottom of Floor Plan
  const barMeters = 5;
  const barMm = barMeters * mmPerM;
  ops.push('0.08 0.12 0.18 rg');
  drawRectMm(margin + 6, margin + drawH - 9, barMm, 2.2, 'f');
  drawTextMm(margin + 6, margin + drawH - 11.5, `0m                    ${barMeters}m (1:${actualPrintScale})`, 6.8, true);

  // Title Block
  const titleY = margin + drawH + 4;
  ops.push('0.96 0.97 0.99 rg 0.15 0.22 0.34 RG 0.9 w');
  drawRectMm(margin, titleY, totalDrawW, titleH - 4, 'B');
  ops.push('0.05 0.12 0.24 rg');
  drawTextMm(margin + 4, titleY + 7, `VELDLUX ENGINEERING PLAN (A3) - ${meta.projectName} | Venue: ${venue.name}`, 9, true);
  ops.push('0.22 0.28 0.36 rg');
  drawTextMm(margin + 4, titleY + 13, `Revision: ${meta.revision} | Date: ${meta.snapshotDate} | Units: 1:1 Meter | Display: ${project.displayUnit} | Stage Datum: ${datum.label}`, 7.5, false);
  ops.push('0.45 0.12 0.12 rg');
  drawTextMm(margin + 4, titleY + 18, `DISCLAIMER: Estimated planning values only (NOT measured field results). Coordinate center (${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}) m.`, 6.8, false);

  return assemblePdf([{ width: pageW, height: pageH, stream: ops.join('\n') }]);
}
