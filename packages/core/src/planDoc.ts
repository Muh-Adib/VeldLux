import { resolveStageDatum } from './datum';
import {
  ensureDefaultMagicSplashMesh,
  getVenueMeshBuffers,
  resolveVenueFloorZones,
} from './geometry';
import { mapPlanPointToWorldXZ } from './modeling2d';
import type { Box3Bounds, VeldLuxProject, Venue } from './types';

/**
 * A04 equipment P0 / F-11 — A3 scaled plan SVG (Floor Plan + Front Elevation + Side Section + Datum + Legend).
 *
 * Renders an A3-landscape layout drawing (420x297 mm) containing:
 *   - Top-Down Plan View (X/Z) at the stated print scale (default 1:100) with real architectural
 *     wall contours (from FloorPlan or 3D MeshBVH horizontal cross-section), floor polygons,
 *     pillars/occluders, trusses, and soffits
 *   - Front Elevation (X/Y) with trusses, soffits, pillars, projectors & fixtures
 *   - Side Section (Z/Y) with trusses, soffits, pillars, projectors & fixtures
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

export interface PlanWallSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface PlanPillarMarker {
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface PlanArchitectureGeometry {
  wallSegments: PlanWallSegment[];
  floorPolygons: Array<{ name: string; points: Array<{ x: number; z: number }> }>;
  pillars: PlanPillarMarker[];
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const n = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '0.00');

const UNKNOWN = 'Unknown';

/**
 * Slices a horizontal plane `y = sliceY` through visible receiver mesh buffers to extract
 * true architectural wall contour line segments in world XZ meters.
 */
function sliceMeshHorizontalContours(
  venue: Venue,
  sliceY: number,
  maxSegments = 1800,
): PlanWallSegment[] {
  ensureDefaultMagicSplashMesh(venue);
  const buffers = getVenueMeshBuffers(venue.id);
  if (!buffers || buffers.length === 0) return [];

  const receiverIds = new Set(
    venue.layers
      .filter((l) => !l.deleted && l.visible && l.role === 'receiver')
      .map((l) => l.id),
  );
  const candidateBuffers =
    receiverIds.size > 0 ? buffers.filter((b) => receiverIds.has(b.layerId)) : buffers;

  const segments: PlanWallSegment[] = [];
  const seen = new Set<string>();
  const q = (v: number) => Math.round(v * 25); // 4cm quantization for clean dedup

  const pushSeg = (x1: number, z1: number, x2: number, z2: number) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.06) return;
    const qx1 = q(x1),
      qz1 = q(z1),
      qx2 = q(x2),
      qz2 = q(z2);
    const key =
      qx1 < qx2 || (qx1 === qx2 && qz1 <= qz2)
        ? `${qx1},${qz1}:${qx2},${qz2}`
        : `${qx2},${qz2}:${qx1},${qz1}`;
    if (seen.has(key)) return;
    seen.add(key);
    segments.push({ x1, z1, x2, z2 });
  };

  for (const buf of candidateBuffers) {
    const p = buf.positions;
    const idx = buf.indices;
    const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(p.length / 9);
    for (let t = 0; t < triCount; t++) {
      if (segments.length >= maxSegments) break;
      const i0 = idx ? idx[t * 3]! * 3 : t * 9;
      const i1 = idx ? idx[t * 3 + 1]! * 3 : t * 9 + 3;
      const i2 = idx ? idx[t * 3 + 2]! * 3 : t * 9 + 6;

      const x0 = p[i0]!,
        y0 = p[i0 + 1]!,
        z0 = p[i0 + 2]!;
      const x1 = p[i1]!,
        y1 = p[i1 + 1]!,
        z1 = p[i1 + 2]!;
      const x2 = p[i2]!,
        y2 = p[i2 + 1]!,
        z2 = p[i2 + 2]!;

      const d0 = y0 - sliceY;
      const d1 = y1 - sliceY;
      const d2 = y2 - sliceY;

      if ((d0 > 0 && d1 > 0 && d2 > 0) || (d0 < 0 && d1 < 0 && d2 < 0)) continue;

      const pts: Array<{ x: number; z: number }> = [];
      const testEdge = (
        ax: number,
        ay: number,
        az: number,
        da: number,
        bx: number,
        by: number,
        bz: number,
        db: number,
      ) => {
        if ((da <= 0 && db > 0) || (db <= 0 && da > 0)) {
          const denom = by - ay;
          if (Math.abs(denom) > 1e-6) {
            const frac = (sliceY - ay) / denom;
            pts.push({ x: ax + (bx - ax) * frac, z: az + (bz - az) * frac });
          }
        }
      };

      testEdge(x0, y0, z0, d0, x1, y1, z1, d1);
      testEdge(x1, y1, z1, d1, x2, y2, z2, d2);
      testEdge(x2, y2, z2, d2, x0, y0, z0, d0);

      if (pts.length >= 2) {
        pushSeg(pts[0]!.x, pts[0]!.z, pts[1]!.x, pts[1]!.z);
      }
    }
  }

  return segments;
}

/**
 * Extracts real architectural wall contours, floor polygons, and pillars/occluders
 * from a Venue's `floorPlan` or registered 3D mesh buffers for scaled A3 plan rendering.
 */
export function extractPlanArchitecture(venue: Venue): PlanArchitectureGeometry {
  const b = venue.bounds;
  const wy = Math.max(b.max.y - b.min.y, 0.5);
  const wallSegments: PlanWallSegment[] = [];
  const floorPolygons: Array<{ name: string; points: Array<{ x: number; z: number }> }> = [];
  const pillars: PlanPillarMarker[] = [];

  // 1. Wall contours: prefer exact FloorPlan walls, else horizontal cross-section slice of 3D mesh
  if (venue.floorPlan && venue.floorPlan.walls.length > 0) {
    for (const w of venue.floorPlan.walls) {
      const worldPts = w.points.map((pt) => mapPlanPointToWorldXZ(pt, venue.floorPlan!.ruler));
      const count = w.closed ? worldPts.length : worldPts.length - 1;
      for (let i = 0; i < count; i++) {
        const a = worldPts[i]!;
        const c = worldPts[(i + 1) % worldPts.length]!;
        if (Math.hypot(c.x - a.x, c.z - a.z) >= 0.05) {
          wallSegments.push({ x1: a.x, z1: a.z, x2: c.x, z2: c.z });
        }
      }
    }
  } else {
    const sliceY = Math.min(b.max.y - 0.25, Math.max(b.min.y + 0.5, b.min.y + wy * 0.45));
    wallSegments.push(...sliceMeshHorizontalContours(venue, sliceY));
  }

  // 2. Floor polygons: prefer FloorPlan rooms, else resolved walkable floor zones
  if (venue.floorPlan && venue.floorPlan.rooms.length > 0) {
    for (const rm of venue.floorPlan.rooms) {
      if (rm.outer.length < 3) continue;
      floorPolygons.push({
        name: rm.sectorHint ?? rm.name,
        points: rm.outer.map((pt) => mapPlanPointToWorldXZ(pt, venue.floorPlan!.ruler)),
      });
    }
  } else {
    const zones = resolveVenueFloorZones(venue);
    for (const z of zones) {
      floorPolygons.push({
        name: z.sector,
        points: [
          { x: z.minX, z: z.minZ },
          { x: z.maxX, z: z.minZ },
          { x: z.maxX, z: z.maxZ },
          { x: z.minX, z: z.maxZ },
        ],
      });
    }
  }

  // 3. Pillars / occluders: from FloorPlan pillars or visible occluder layers
  if (venue.floorPlan?.pillars && venue.floorPlan.pillars.length > 0) {
    for (const pil of venue.floorPlan.pillars) {
      const c = mapPlanPointToWorldXZ(pil.center, venue.floorPlan.ruler);
      const y0 = pil.baseElevationM ?? b.min.y;
      pillars.push({
        name: pil.name,
        minX: c.x - pil.widthM / 2,
        maxX: c.x + pil.widthM / 2,
        minZ: c.z - pil.depthM / 2,
        maxZ: c.z + pil.depthM / 2,
        minY: y0,
        maxY: y0 + pil.heightM,
      });
    }
  } else {
    const occluderLayers = venue.layers.filter(
      (l) => !l.deleted && l.visible && l.role === 'occluder',
    );
    for (const ol of occluderLayers) {
      const ob: Box3Bounds = ol.bounds;
      const ox = ob.max.x - ob.min.x;
      const oz = ob.max.z - ob.min.z;
      // Only draw compact individual column boxes directly; wide merged column layers are sliced
      if (ox <= 2.5 && oz <= 2.5) {
        pillars.push({
          name: ol.name,
          minX: ob.min.x,
          maxX: ob.max.x,
          minZ: ob.min.z,
          maxZ: ob.max.z,
          minY: ob.min.y,
          maxY: ob.max.y,
        });
      }
    }
  }

  return { wallSegments, floorPolygons, pillars };
}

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

  // Split drawing sheet cleanly: Plan view on left (64%), Elevation + Section + Legend on right (34%).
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

  const fitMmPerM = Math.min((planW - 12) / wx, (drawH - 18) / wz);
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
  const arch = extractPlanArchitecture(venue);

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

  // Venue Floor Polygons (or fallback outer bounds if meshless & no rooms)
  if (arch.floorPolygons.length > 0) {
    parts.push('<g id="plan-floors">');
    for (const fp of arch.floorPolygons) {
      const ptsStr = fp.points.map((pt) => `${n(px(pt.x))},${n(py(pt.z))}`).join(' ');
      parts.push(
        `<polygon points="${ptsStr}" fill="#f1f5f9" stroke="#94a3b8" stroke-width="0.25"/>`,
      );
    }
    parts.push('</g>');
  } else {
    parts.push(
      `<rect x="${n(px(b.min.x))}" y="${n(py(b.min.z))}" width="${n(wx * mmPerM)}" height="${n(wz * mmPerM)}" fill="#f4f4f4" stroke="#555555" stroke-width="0.5"/>`,
    );
  }

  // Venue label
  parts.push(
    `<text x="${n(px(b.min.x) + 2)}" y="${n(py(b.min.z) + 5)}" font-size="4" font-family="monospace" fill="#333333">${esc(venue.name)}</text>`,
  );

  // Explicit Floor Zone overlays (dashed sector labels)
  for (const z of venue.floorZones ?? []) {
    parts.push(
      `<rect x="${n(px(z.minX))}" y="${n(py(z.minZ))}" width="${n((z.maxX - z.minX) * mmPerM)}" height="${n((z.maxZ - z.minZ) * mmPerM)}" fill="none" stroke="#94a3b8" stroke-width="0.25" stroke-dasharray="2,1.5"/>`,
    );
    parts.push(
      `<text x="${n(px(z.minX) + 1)}" y="${n(py(z.minZ) + 3.5)}" font-size="2.4" font-family="monospace" fill="#64748b">${esc(z.sector)}</text>`,
    );
  }

  // Architectural Wall Contours in Plan View
  if (arch.wallSegments.length > 0) {
    parts.push('<g id="plan-walls" stroke="#0f172a" stroke-width="0.65" stroke-linecap="round">');
    for (const seg of arch.wallSegments) {
      parts.push(
        `<line x1="${n(px(seg.x1))}" y1="${n(py(seg.z1))}" x2="${n(px(seg.x2))}" y2="${n(py(seg.z2))}"/>`,
      );
    }
    parts.push('</g>');
  }

  // Overhead Trusses in Plan View
  if (venue.trusses.length > 0) {
    parts.push('<g id="plan-trusses" stroke="#64748b" stroke-width="0.3" stroke-dasharray="2,1.2">');
    for (const t of venue.trusses) {
      const half = t.spanLength / 2;
      if (t.axis === 'x') {
        parts.push(
          `<line x1="${n(px(t.position.x - half))}" y1="${n(py(t.position.z))}" x2="${n(px(t.position.x + half))}" y2="${n(py(t.position.z))}"/>`,
        );
      } else {
        parts.push(
          `<line x1="${n(px(t.position.x))}" y1="${n(py(t.position.z - half))}" x2="${n(px(t.position.x))}" y2="${n(py(t.position.z + half))}"/>`,
        );
      }
    }
    parts.push('</g>');
  }

  // Soffit Obstacles in Plan View
  if (venue.soffits.length > 0) {
    parts.push('<g id="plan-soffits">');
    for (const s of venue.soffits) {
      const sw = (s.bounds.max.x - s.bounds.min.x) * mmPerM;
      const sd = (s.bounds.max.z - s.bounds.min.z) * mmPerM;
      parts.push(
        `<rect x="${n(px(s.bounds.min.x))}" y="${n(py(s.bounds.min.z))}" width="${n(sw)}" height="${n(sd)}" fill="#fef3c7" fill-opacity="0.45" stroke="#b45309" stroke-width="0.35" stroke-dasharray="1.8,1.2"/>`,
      );
      parts.push(
        `<text x="${n(px(s.bounds.min.x) + 1)}" y="${n(py(s.bounds.min.z) + 3.2)}" font-size="2.2" font-family="monospace" fill="#92400e">SOFFIT Y=${s.undersideY.toFixed(2)}m</text>`,
      );
    }
    parts.push('</g>');
  }

  // Structural Pillars / Occluders in Plan View
  if (arch.pillars.length > 0) {
    parts.push('<g id="plan-pillars">');
    for (const pil of arch.pillars) {
      const pw = Math.max(0.8, (pil.maxX - pil.minX) * mmPerM);
      const pd = Math.max(0.8, (pil.maxZ - pil.minZ) * mmPerM);
      parts.push(
        `<rect x="${n(px(pil.minX))}" y="${n(py(pil.minZ))}" width="${n(pw)}" height="${n(pd)}" fill="#334155" stroke="#0f172a" stroke-width="0.35"/>`,
      );
    }
    parts.push('</g>');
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
  for (const pil of arch.pillars) {
    parts.push(
      `<rect x="${n(ex(pil.minX))}" y="${n(ey(pil.maxY))}" width="${n(Math.max(0.6, (pil.maxX - pil.minX) * elevScale))}" height="${n(Math.max(0.6, (pil.maxY - pil.minY) * elevScale))}" fill="#cbd5e1" stroke="#475569" stroke-width="0.25"/>`,
    );
  }
  for (const s of venue.soffits) {
    parts.push(
      `<rect x="${n(ex(s.bounds.min.x))}" y="${n(ey(s.bounds.max.y))}" width="${n(Math.max(0.8, (s.bounds.max.x - s.bounds.min.x) * elevScale))}" height="${n(Math.max(0.6, (s.bounds.max.y - s.bounds.min.y) * elevScale))}" fill="#fef3c7" stroke="#b45309" stroke-width="0.3"/>`,
    );
  }
  for (const t of venue.trusses) {
    const x1 = t.axis === 'x' ? t.position.x - t.spanLength / 2 : t.position.x - 0.25;
    const x2 = t.axis === 'x' ? t.position.x + t.spanLength / 2 : t.position.x + 0.25;
    parts.push(`<line x1="${n(ex(x1))}" y1="${n(ey(t.yRig))}" x2="${n(ex(x2))}" y2="${n(ey(t.yRig))}" stroke="#64748b" stroke-width="0.35" stroke-dasharray="1.5,1"/>`);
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
  for (const pil of arch.pillars) {
    parts.push(
      `<rect x="${n(sx(pil.minZ))}" y="${n(sy(pil.maxY))}" width="${n(Math.max(0.6, (pil.maxZ - pil.minZ) * sectScale))}" height="${n(Math.max(0.6, (pil.maxY - pil.minY) * sectScale))}" fill="#cbd5e1" stroke="#475569" stroke-width="0.25"/>`,
    );
  }
  for (const s of venue.soffits) {
    parts.push(
      `<rect x="${n(sx(s.bounds.min.z))}" y="${n(sy(s.bounds.max.y))}" width="${n(Math.max(0.8, (s.bounds.max.z - s.bounds.min.z) * sectScale))}" height="${n(Math.max(0.6, (s.bounds.max.y - s.bounds.min.y) * sectScale))}" fill="#fef3c7" stroke="#b45309" stroke-width="0.3"/>`,
    );
  }
  for (const t of venue.trusses) {
    const z1 = t.axis === 'z' ? t.position.z - t.spanLength / 2 : t.position.z - 0.25;
    const z2 = t.axis === 'z' ? t.position.z + t.spanLength / 2 : t.position.z + 0.25;
    parts.push(`<line x1="${n(sx(z1))}" y1="${n(sy(t.yRig))}" x2="${n(sx(z2))}" y2="${n(sy(t.yRig))}" stroke="#64748b" stroke-width="0.35" stroke-dasharray="1.5,1"/>`);
  }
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
  parts.push(`<text x="${sideX + 4}" y="${legendY + 27}" font-size="2.5" font-family="monospace" fill="#444444">LED Walls: ${(project.ledWalls ?? []).length} | Trusses: ${venue.trusses.length} | Pillars: ${arch.pillars.length} | Soffits: ${venue.soffits.length}</text>`);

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
