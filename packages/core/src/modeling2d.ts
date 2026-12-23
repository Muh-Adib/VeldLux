import * as THREE from 'three';
import {
  registerFloorPlanHydrator,
  registerVenueMeshBuffers,
  type LayerMeshBuffer,
} from './geometry';
import type {
  Box3Bounds,
  FloorPlanPillar,
  FloorPlanRoomPolygon,
  FloorPlanRuler,
  FloorPlanSpec,
  FloorPlanWallChain,
  RiggingTruss,
  Vec2,
  Venue,
  VenueLayer,
  WalkableFloorZone,
} from './types';

const DEG2RAD = Math.PI / 180;

export type CadLayerRole = 'wall' | 'pillar' | 'opening' | 'annotation' | 'unknown';

export interface ParseDxfOptions {
  wallHeightM?: number;
  wallThicknessM?: number;
  unitScaleM?: number;
  fileName?: string;
  /** Optional per-layer semantic role overrides (e.g. from UI layer manager). */
  layerRoles?: Record<string, CadLayerRole>;
  /** When true, keeps annotation/dimension/grid layers instead of excluding them by default. */
  includeAnnotations?: boolean;
}

/**
 * Semantically classifies a CAD/DXF layer name into architectural roles.
 * Annotations (dimensions, grids, title blocks, hatches, furniture, DEFPOINTS) are
 * excluded from 3D wall extrusion by default unless explicitly overridden.
 */
export function classifyCadLayerName(layerName: string): CadLayerRole {
  const clean = layerName.trim();
  if (!clean || clean === '0') return 'unknown';

  if (
    /(dim|dimension|text|txt|anno|note|label|grid|axis|sumbu|title|kop|border|frame|viewport|vport|defpoints|hatch|arsir|furn|furniture|mebel|sanitary|plumb|elec|mep|hvac|symbol|tag|callout|leader|center|phantom|hidden|plot|sheet|legend|scale|north|^as[-_]|^cl[-_])/i.test(
      clean,
    )
  ) {
    return 'annotation';
  }
  if (/(^|[^a-z])(kol|kolom|col|column|columns|pillar|pillars|pilar|tiang|struct.?col)/i.test(clean)) {
    return 'pillar';
  }
  if (/(door|doors|pintu|win|window|windows|jendela|opening|bukaan|swing|glaz)/i.test(clean)) {
    return 'opening';
  }
  if (
    /(wall|walls|dinding|tembok|partisi|partition|baffle|arch|a-wall|s-wall|room|space|floor|lantai|perimeter|outline|feature)/i.test(
      clean,
    )
  ) {
    return 'wall';
  }
  return 'unknown';
}

/**
 * Classifies a list of CAD layer names into a `{ [layerName]: CadLayerRole }` map
 * for UI inspection and override workflows.
 */
export function classifyDxfLayers(
  layers: string[],
  overrides?: Record<string, CadLayerRole>,
): Record<string, CadLayerRole> {
  const out: Record<string, CadLayerRole> = {};
  for (const l of layers) {
    out[l] = overrides?.[l] ?? classifyCadLayerName(l);
  }
  return out;
}

/**
 * Computes real-world scale factor (meters per drawing unit) from the 2-point Calibration Ruler.
 */
export function computeRulerScale(ruler: FloorPlanRuler): number {
  const du = ruler.p2.u - ruler.p1.u;
  const dv = ruler.p2.v - ruler.p1.v;
  const distUnits = Math.hypot(du, dv);
  if (distUnits < 1e-6) return 1.0;
  return Math.max(1e-5, ruler.realDistanceM / distUnits);
}

/**
 * Maps a 2D drawing coordinate (u, v) to 3D world floor coordinates (x, z) in meters.
 */
export function mapPlanPointToWorldXZ(pt: Vec2, ruler: FloorPlanRuler): { x: number; z: number } {
  const s = computeRulerScale(ruler);
  const a = (ruler.rotationDeg ?? 0) * DEG2RAD;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const du = pt.u - ruler.origin.u;
  const dv = pt.v - ruler.origin.v;
  return {
    x: s * (ca * du - sa * dv),
    z: -s * (sa * du + ca * dv),
  };
}

const INSUNITS_TO_METERS: Record<number, number> = {
  1: 0.0254, // inches
  2: 0.3048, // feet
  4: 0.001, // mm
  5: 0.01, // cm
  6: 1.0, // m
};

interface RawDxfLine {
  kind: 'line';
  layerName: string;
  p1: Vec2;
  p2: Vec2;
}

interface RawDxfPoly {
  kind: 'poly';
  layerName: string;
  points: Vec2[];
  closed: boolean;
  source: 'lwpoly' | 'poly' | 'arc';
}

interface RawDxfCircle {
  kind: 'circle';
  layerName: string;
  center: Vec2;
  radius: number;
}

type RawDxfEntity = RawDxfLine | RawDxfPoly | RawDxfCircle;

interface DxfBlockDef {
  name: string;
  base: Vec2;
  entities: RawDxfEntity[];
}

/**
 * Expands a DXF `LWPOLYLINE` vertex list with optional bulge (group code 42) values
 * into tessellated 2D points.
 */
function expandBulgePolyline(
  verts: Array<{ u: number; v: number; bulge: number }>,
  closed: boolean,
): Vec2[] {
  const n = verts.length;
  if (n < 2) return verts.map((v) => ({ u: v.u, v: v.v }));

  const out: Vec2[] = [];
  const segCount = closed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = verts[i]!;
    const p2 = verts[(i + 1) % n]!;
    out.push({ u: p1.u, v: p1.v });

    if (Math.abs(p1.bulge) > 1e-4) {
      const dx = p2.u - p1.u;
      const dy = p2.v - p1.v;
      const chord = Math.hypot(dx, dy);
      if (chord > 1e-6) {
        const b = p1.bulge;
        const theta = 4 * Math.atan(b);
        const h = ((chord / 2) * (1 - b * b)) / (2 * b);
        const cx = (p1.u + p2.u) / 2 - (dy / chord) * h;
        const cy = (p1.v + p2.v) / 2 + (dx / chord) * h;
        const radius = Math.hypot(p1.u - cx, p1.v - cy);
        const startAngle = Math.atan2(p1.v - cy, p1.u - cx);
        const segs = Math.max(4, Math.min(24, Math.ceil(Math.abs(theta) / (Math.PI / 12))));
        for (let k = 1; k < segs; k++) {
          const ang = startAngle + (theta * k) / segs;
          out.push({ u: cx + radius * Math.cos(ang), v: cy + radius * Math.sin(ang) });
        }
      }
    }
  }
  if (!closed) {
    const last = verts[n - 1]!;
    out.push({ u: last.u, v: last.v });
  }
  return out;
}

function parseDxfEntityAt(
  lines: string[],
  startIndex: number,
): { entity: RawDxfEntity | null; insert?: { blockName: string; layerName: string; pos: Vec2; sx: number; sy: number; rotDeg: number }; nextIndex: number } {
  const val = lines[startIndex + 1];
  let i = startIndex + 2;

  if (val === 'LINE') {
    let x1 = 0,
      y1 = 0,
      x2 = 0,
      y2 = 0;
    let layerName = '0';
    while (i < lines.length - 1 && lines[i] !== '0') {
      const c = lines[i];
      const v = Number(lines[i + 1]);
      if (c === '8' && lines[i + 1]) layerName = lines[i + 1]!;
      else if (c === '10') x1 = v;
      else if (c === '20') y1 = v;
      else if (c === '11') x2 = v;
      else if (c === '21') y2 = v;
      i += 2;
    }
    if (Math.hypot(x2 - x1, y2 - y1) > 1e-3) {
      return {
        entity: { kind: 'line', layerName, p1: { u: x1, v: y1 }, p2: { u: x2, v: y2 } },
        nextIndex: i,
      };
    }
    return { entity: null, nextIndex: i };
  }

  if (val === 'LWPOLYLINE') {
    const verts: Array<{ u: number; v: number; bulge: number }> = [];
    let closed = false;
    let layerName = '0';
    let curX: number | null = null;
    while (i < lines.length - 1 && lines[i] !== '0') {
      const c = lines[i];
      const raw = lines[i + 1];
      if (c === '8' && raw) layerName = raw;
      else if (c === '70') closed = (Number(raw) & 1) === 1;
      else if (c === '10') curX = Number(raw);
      else if (c === '20' && curX !== null) {
        verts.push({ u: curX, v: Number(raw), bulge: 0 });
        curX = null;
      } else if (c === '42' && verts.length > 0) {
        const b = Number(raw);
        if (Number.isFinite(b)) verts[verts.length - 1]!.bulge = b;
      }
      i += 2;
    }
    if (verts.length >= 2) {
      const pts = expandBulgePolyline(verts, closed);
      return {
        entity: { kind: 'poly', layerName, points: pts, closed, source: 'lwpoly' },
        nextIndex: i,
      };
    }
    return { entity: null, nextIndex: i };
  }

  if (val === 'POLYLINE') {
    let closed = false;
    let layerName = '0';
    const verts: Array<{ u: number; v: number; bulge: number }> = [];
    while (i < lines.length - 1 && lines[i] !== '0') {
      if (lines[i] === '8' && lines[i + 1]) layerName = lines[i + 1]!;
      if (lines[i] === '70') closed = (Number(lines[i + 1]) & 1) === 1;
      i += 2;
    }
    while (i < lines.length - 1) {
      if (lines[i] === '0' && lines[i + 1] === 'SEQEND') {
        i += 2;
        break;
      }
      if (lines[i] === '0' && lines[i + 1] === 'VERTEX') {
        let vx = 0,
          vy = 0,
          bulge = 0;
        i += 2;
        while (i < lines.length - 1 && lines[i] !== '0') {
          if (lines[i] === '10') vx = Number(lines[i + 1]);
          else if (lines[i] === '20') vy = Number(lines[i + 1]);
          else if (lines[i] === '42') {
            const b = Number(lines[i + 1]);
            if (Number.isFinite(b)) bulge = b;
          }
          i += 2;
        }
        verts.push({ u: vx, v: vy, bulge });
        continue;
      }
      i += 2;
    }
    if (verts.length >= 2) {
      const pts = expandBulgePolyline(verts, closed);
      return {
        entity: { kind: 'poly', layerName, points: pts, closed, source: 'poly' },
        nextIndex: i,
      };
    }
    return { entity: null, nextIndex: i };
  }

  if (val === 'ARC') {
    let cx = 0,
      cy = 0,
      r = 0,
      a0 = 0,
      a1 = 90;
    let layerName = '0';
    while (i < lines.length - 1 && lines[i] !== '0') {
      const c = lines[i];
      const v = Number(lines[i + 1]);
      if (c === '8' && lines[i + 1]) layerName = lines[i + 1]!;
      else if (c === '10') cx = v;
      else if (c === '20') cy = v;
      else if (c === '40') r = v;
      else if (c === '50') a0 = v;
      else if (c === '51') a1 = v;
      i += 2;
    }
    if (r > 1e-3) {
      const span = a1 >= a0 ? a1 - a0 : 360 - a0 + a1;
      const segs = 12;
      const pts: Vec2[] = [];
      for (let s = 0; s <= segs; s++) {
        const rad = (a0 + (span * s) / segs) * DEG2RAD;
        pts.push({ u: cx + r * Math.cos(rad), v: cy + r * Math.sin(rad) });
      }
      return {
        entity: { kind: 'poly', layerName, points: pts, closed: false, source: 'arc' },
        nextIndex: i,
      };
    }
    return { entity: null, nextIndex: i };
  }

  if (val === 'CIRCLE') {
    let cx = 0,
      cy = 0,
      r = 0;
    let layerName = '0';
    while (i < lines.length - 1 && lines[i] !== '0') {
      const c = lines[i];
      const v = Number(lines[i + 1]);
      if (c === '8' && lines[i + 1]) layerName = lines[i + 1]!;
      else if (c === '10') cx = v;
      else if (c === '20') cy = v;
      else if (c === '40') r = v;
      i += 2;
    }
    if (r > 1e-3) {
      return {
        entity: { kind: 'circle', layerName, center: { u: cx, v: cy }, radius: r },
        nextIndex: i,
      };
    }
    return { entity: null, nextIndex: i };
  }

  if (val === 'INSERT') {
    let blockName = '';
    let layerName = '0';
    let ix = 0,
      iy = 0,
      sx = 1,
      sy = 1,
      rotDeg = 0;
    while (i < lines.length - 1 && lines[i] !== '0') {
      const c = lines[i];
      const raw = lines[i + 1] ?? '';
      if (c === '2') blockName = raw;
      else if (c === '8' && raw) layerName = raw;
      else if (c === '10') ix = Number(raw);
      else if (c === '20') iy = Number(raw);
      else if (c === '41') sx = Number(raw) || 1;
      else if (c === '42') sy = Number(raw) || 1;
      else if (c === '50') rotDeg = Number(raw) || 0;
      i += 2;
    }
    if (blockName && !blockName.startsWith('*D') && !blockName.startsWith('*Paper_Space')) {
      return {
        entity: null,
        insert: { blockName, layerName, pos: { u: ix, v: iy }, sx, sy, rotDeg },
        nextIndex: i,
      };
    }
    return { entity: null, nextIndex: i };
  }

  return { entity: null, nextIndex: startIndex + 2 };
}

function transformBlockPoint(
  pt: Vec2,
  base: Vec2,
  ins: { pos: Vec2; sx: number; sy: number; rotDeg: number },
): Vec2 {
  const dx = (pt.u - base.u) * ins.sx;
  const dy = (pt.v - base.v) * ins.sy;
  const rad = ins.rotDeg * DEG2RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    u: ins.pos.u + dx * c - dy * s,
    v: ins.pos.v + dx * s + dy * c,
  };
}

function polygonArea2D(pts: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.u * b.v - b.u * a.v;
  }
  return Math.abs(sum) * 0.5;
}

function polygonBounds2D(pts: Vec2[]): { minU: number; maxU: number; minV: number; maxV: number; cx: number; cy: number } {
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity;
  for (const p of pts) {
    minU = Math.min(minU, p.u);
    maxU = Math.max(maxU, p.u);
    minV = Math.min(minV, p.v);
    maxV = Math.max(maxV, p.v);
  }
  return { minU, maxU, minV, maxV, cx: (minU + maxU) / 2, cy: (minV + maxV) / 2 };
}

function entityCenter(e: RawDxfEntity): Vec2 {
  if (e.kind === 'line') {
    return { u: (e.p1.u + e.p2.u) / 2, v: (e.p1.v + e.p2.v) / 2 };
  }
  if (e.kind === 'circle') {
    return e.center;
  }
  const b = polygonBounds2D(e.points);
  return { u: b.cx, v: b.cy };
}

/**
 * Reconstructs closed simple loops from connected `LINE` segments (with endpoint snapping),
 * returning reconstructed polygons and the indices of LINE segments belonging to each loop.
 */
function reconstructClosedLoopsFromLines(
  lineEntries: Array<{ idx: number; p1: Vec2; p2: Vec2; layerName: string }>,
  snapTol: number,
): Array<{ points: Vec2[]; lineIndices: number[]; layerName: string }> {
  if (lineEntries.length < 3) return [];

  const nodes: Vec2[] = [];
  const nodeMap = new Map<string, number>();
  const getNodeId = (pt: Vec2): number => {
    const qx = Math.round(pt.u / snapTol);
    const qy = Math.round(pt.v / snapTol);
    const key = `${qx},${qy}`;
    const existing = nodeMap.get(key);
    if (existing !== undefined) return existing;
    // Also check immediate neighbor cells to avoid boundary-rounding misses
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const nk = `${qx + dx},${qy + dy}`;
        const nId = nodeMap.get(nk);
        if (nId !== undefined) {
          const nPt = nodes[nId]!;
          if (Math.hypot(nPt.u - pt.u, nPt.v - pt.v) <= snapTol * 1.5) {
            return nId;
          }
        }
      }
    }
    const id = nodes.length;
    nodes.push({ u: pt.u, v: pt.v });
    nodeMap.set(key, id);
    return id;
  };

  interface Edge {
    edgeIdx: number;
    lineIdx: number;
    a: number;
    b: number;
    layerName: string;
  }

  const edges: Edge[] = [];
  const adj = new Map<number, Edge[]>();

  for (const le of lineEntries) {
    const a = getNodeId(le.p1);
    const b = getNodeId(le.p2);
    if (a === b) continue;
    const e: Edge = { edgeIdx: edges.length, lineIdx: le.idx, a, b, layerName: le.layerName };
    edges.push(e);
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(e);
    adj.get(b)!.push(e);
  }

  const usedEdge = new Set<number>();
  const loops: Array<{ points: Vec2[]; lineIndices: number[]; layerName: string }> = [];

  for (const startEdge of edges) {
    if (usedEdge.has(startEdge.edgeIdx)) continue;
    // Trace a simple closed chain preferring degree-2 continuations or sharpest left turn
    const visitedNodes = new Map<number, number>();
    const pathNodes: number[] = [startEdge.a, startEdge.b];
    const pathEdges: Edge[] = [startEdge];
    visitedNodes.set(startEdge.a, 0);
    visitedNodes.set(startEdge.b, 1);

    let cur = startEdge.b;
    let prev = startEdge.a;
    let closed = false;

    for (let step = 0; step < 64; step++) {
      const incident = (adj.get(cur) ?? []).filter(
        (e) => !usedEdge.has(e.edgeIdx) && !pathEdges.includes(e),
      );
      if (incident.length === 0) break;

      // Pick the outgoing edge that forms the tightest CCW turn (minimum interior polygon)
      const pCur = nodes[cur]!;
      const pPrev = nodes[prev]!;
      const inAngle = Math.atan2(pPrev.v - pCur.v, pPrev.u - pCur.u);

      let bestEdge: Edge | null = null;
      let bestTurn = Infinity;
      for (const cand of incident) {
        const nxt = cand.a === cur ? cand.b : cand.a;
        const pNxt = nodes[nxt]!;
        const outAngle = Math.atan2(pNxt.v - pCur.v, pNxt.u - pCur.u);
        let turn = outAngle - inAngle;
        while (turn <= 1e-6) turn += Math.PI * 2;
        if (turn < bestTurn) {
          bestTurn = turn;
          bestEdge = cand;
        }
      }
      if (!bestEdge) break;

      const nextNode = bestEdge.a === cur ? bestEdge.b : bestEdge.a;
      if (nextNode === startEdge.a && pathEdges.length >= 2) {
        pathEdges.push(bestEdge);
        closed = true;
        break;
      }
      if (visitedNodes.has(nextNode)) break;
      visitedNodes.set(nextNode, pathNodes.length);
      pathNodes.push(nextNode);
      pathEdges.push(bestEdge);
      prev = cur;
      cur = nextNode;
    }

    if (closed && pathNodes.length >= 3) {
      for (const e of pathEdges) usedEdge.add(e.edgeIdx);
      loops.push({
        points: pathNodes.map((id) => nodes[id]!),
        lineIndices: pathEdges.map((e) => e.lineIdx),
        layerName: startEdge.layerName,
      });
    }
  }

  return loops;
}

/**
 * Parses ASCII DXF `$INSUNITS`, `BLOCKS`/`INSERT`, `LINE`, `LWPOLYLINE` (with bulge arcs),
 * `POLYLINE/VERTEX`, `ARC`, and `CIRCLE` entities into `FloorPlanSpec` with semantic CAD
 * layer filtering, spatial title-block outlier rejection, room loop reconstruction, and
 * automatic small-polygon column/pillar classification.
 */
export function parseDxfToFloorPlan(
  dxfText: string,
  options?: ParseDxfOptions,
): FloorPlanSpec {
  const lines = dxfText.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim());
  const wallHeightM = options?.wallHeightM ?? 4.0;
  const wallThicknessM = options?.wallThicknessM ?? 0.2;

  // 1. Detect $INSUNITS in HEADER if present
  let explicitHeaderScale: number | null = null;
  for (let h = 0; h < lines.length - 3; h++) {
    if (lines[h] === '9' && lines[h + 1] === '$INSUNITS') {
      for (let k = h + 2; k < Math.min(lines.length - 1, h + 12); k += 2) {
        if (lines[k] === '70') {
          const unitCode = Number(lines[k + 1]);
          if (INSUNITS_TO_METERS[unitCode]) explicitHeaderScale = INSUNITS_TO_METERS[unitCode]!;
          break;
        }
        if (lines[k] === '9' || lines[k] === '0') break;
      }
      break;
    }
  }

  // 2. Parse BLOCKS section (if present) and ENTITIES section (or top-level entities for minimal DXF snippets)
  const blocks = new Map<string, DxfBlockDef>();
  const rawEntities: RawDxfEntity[] = [];
  const allLayers = new Set<string>();

  let section: 'NONE' | 'HEADER' | 'BLOCKS' | 'ENTITIES' | 'OTHER' = 'NONE';
  let hasExplicitSections = false;

  let i = 0;
  while (i < lines.length - 1) {
    const code = lines[i];
    const val = lines[i + 1];

    if (code === '0' && val === 'SECTION') {
      hasExplicitSections = true;
      const secName = lines[i + 2] === '2' ? (lines[i + 3] ?? '').toUpperCase() : '';
      if (secName === 'HEADER' || secName === 'BLOCKS' || secName === 'ENTITIES') {
        section = secName;
      } else {
        section = 'OTHER';
      }
      i += 4;
      continue;
    }
    if (code === '0' && val === 'ENDSEC') {
      section = 'NONE';
      i += 2;
      continue;
    }

    if (section === 'BLOCKS' && code === '0' && val === 'BLOCK') {
      let blockName = '';
      let bx = 0,
        by = 0;
      i += 2;
      while (i < lines.length - 1 && lines[i] !== '0') {
        if (lines[i] === '2' && lines[i + 1]) blockName = lines[i + 1]!;
        else if (lines[i] === '10') bx = Number(lines[i + 1]) || 0;
        else if (lines[i] === '20') by = Number(lines[i + 1]) || 0;
        i += 2;
      }
      const blockEntities: RawDxfEntity[] = [];
      while (i < lines.length - 1) {
        if (lines[i] === '0' && lines[i + 1] === 'ENDBLK') {
          i += 2;
          while (i < lines.length - 1 && lines[i] !== '0') i += 2;
          break;
        }
        if (lines[i] === '0') {
          const parsed = parseDxfEntityAt(lines, i);
          if (parsed.entity) blockEntities.push(parsed.entity);
          i = parsed.nextIndex;
        } else {
          i += 2;
        }
      }
      if (blockName) {
        blocks.set(blockName, { name: blockName, base: { u: bx, v: by }, entities: blockEntities });
      }
      continue;
    }

    if (
      (section === 'ENTITIES' || (!hasExplicitSections && section === 'NONE')) &&
      code === '0'
    ) {
      const parsed = parseDxfEntityAt(lines, i);
      if (parsed.entity) {
        allLayers.add(parsed.entity.layerName);
        rawEntities.push(parsed.entity);
      } else if (parsed.insert) {
        const ins = parsed.insert;
        allLayers.add(ins.layerName);
        const def = blocks.get(ins.blockName);
        if (def) {
          for (const be of def.entities) {
            const effLayer = be.layerName === '0' ? ins.layerName : be.layerName;
            allLayers.add(effLayer);
            if (be.kind === 'line') {
              rawEntities.push({
                kind: 'line',
                layerName: effLayer,
                p1: transformBlockPoint(be.p1, def.base, ins),
                p2: transformBlockPoint(be.p2, def.base, ins),
              });
            } else if (be.kind === 'poly') {
              rawEntities.push({
                kind: 'poly',
                layerName: effLayer,
                points: be.points.map((pt) => transformBlockPoint(pt, def.base, ins)),
                closed: be.closed,
                source: be.source,
              });
            } else if (be.kind === 'circle') {
              const avgScale = (Math.abs(ins.sx) + Math.abs(ins.sy)) / 2;
              rawEntities.push({
                kind: 'circle',
                layerName: effLayer,
                center: transformBlockPoint(be.center, def.base, ins),
                radius: be.radius * avgScale,
              });
            }
          }
        }
      }
      i = parsed.nextIndex;
      continue;
    }

    i += 2;
  }

  // 3. Semantic CAD layer classification & filtering
  const roleMap = classifyDxfLayers(Array.from(allLayers), options?.layerRoles);
  const filteredEntities = rawEntities.filter((e) => {
    const role = roleMap[e.layerName] ?? 'unknown';
    if (role === 'annotation' && !options?.includeAnnotations) return false;
    if (role === 'opening') return false;
    return true;
  });

  // 4. Filter far-away title-block / legend spatial outliers using median + IQR
  let spatialEntities = filteredEntities;
  if (filteredEntities.length >= 6) {
    const centers = filteredEntities.map(entityCenter);
    const us = centers.map((c) => c.u).sort((a, b) => a - b);
    const vs = centers.map((c) => c.v).sort((a, b) => a - b);
    const q1U = us[Math.floor(us.length * 0.25)]!;
    const q3U = us[Math.floor(us.length * 0.75)]!;
    const medU = us[Math.floor(us.length * 0.5)]!;
    const q1V = vs[Math.floor(vs.length * 0.25)]!;
    const q3V = vs[Math.floor(vs.length * 0.75)]!;
    const medV = vs[Math.floor(vs.length * 0.5)]!;
    const iqr = Math.max(q3U - q1U, q3V - q1V, 1);
    const maxAllowedDist = iqr * 6;
    const kept = filteredEntities.filter((_, idx) => {
      const c = centers[idx]!;
      return Math.hypot(c.u - medU, c.v - medV) <= maxAllowedDist;
    });
    if (kept.length >= Math.max(3, Math.floor(filteredEntities.length * 0.5))) {
      spatialEntities = kept;
    }
  }

  // 5. Compute raw span for smart unit estimation when $INSUNITS is missing/0
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity;
  const track = (u: number, v: number) => {
    if (!Number.isFinite(u) || !Number.isFinite(v)) return;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  };

  for (const e of spatialEntities) {
    if (e.kind === 'line') {
      track(e.p1.u, e.p1.v);
      track(e.p2.u, e.p2.v);
    } else if (e.kind === 'poly') {
      for (const p of e.points) track(p.u, p.v);
    } else if (e.kind === 'circle') {
      track(e.center.u - e.radius, e.center.v - e.radius);
      track(e.center.u + e.radius, e.center.v + e.radius);
    }
  }

  if (!Number.isFinite(minU)) {
    minU = 0;
    maxU = 10000;
    minV = 0;
    maxV = 10000;
  }

  let detectedScale: number;
  if (explicitHeaderScale !== null) {
    detectedScale = explicitHeaderScale;
  } else {
    const maxSpan = Math.max(maxU - minU, maxV - minV);
    if (maxSpan > 1500) detectedScale = 0.001; // mm
    else if (maxSpan > 150) detectedScale = 0.01; // cm
    else detectedScale = 1.0; // m
  }
  const unitScaleM = options?.unitScaleM ?? detectedScale;

  // 6. Convert entities into walls, rooms, and pillars (classifying small closed polygons < 2.5 m^2 as pillars)
  const chains: FloorPlanWallChain[] = [];
  const pillars: FloorPlanPillar[] = [];
  const rooms: FloorPlanRoomPolygon[] = [];
  const lineEntriesForLoop: Array<{ idx: number; p1: Vec2; p2: Vec2; layerName: string }> = [];

  for (const e of spatialEntities) {
    const role = roleMap[e.layerName] ?? 'unknown';
    if (e.kind === 'line') {
      const chainIdx = chains.length;
      chains.push({
        id: `dxf-line-${chainIdx + 1}`,
        name: `DXF Wall ${chainIdx + 1}`,
        layerName: e.layerName,
        points: [e.p1, e.p2],
        closed: false,
        heightM: wallHeightM,
        baseElevationM: 0,
        thicknessM: wallThicknessM,
      });
      lineEntriesForLoop.push({ idx: chainIdx, p1: e.p1, p2: e.p2, layerName: e.layerName });
    } else if (e.kind === 'poly') {
      if (e.closed && e.points.length >= 3) {
        const areaM2 = polygonArea2D(e.points) * unitScaleM * unitScaleM;
        const pb = polygonBounds2D(e.points);
        const wM = (pb.maxU - pb.minU) * unitScaleM;
        const dM = (pb.maxV - pb.minV) * unitScaleM;
        const isSmallPillarPoly =
          (areaM2 < 2.5 && wM <= 2.2 && dM <= 2.2 && wM >= 0.08 && dM >= 0.08) ||
          (role === 'pillar' && areaM2 < 6.0 && wM >= 0.08 && dM >= 0.08);

        if (isSmallPillarPoly) {
          pillars.push({
            id: `dxf-col-${pillars.length + 1}`,
            name: `DXF Column ${pillars.length + 1}`,
            layerName: e.layerName,
            center: { u: pb.cx, v: pb.cy },
            widthM: Math.round(wM * 100) / 100,
            depthM: Math.round(dM * 100) / 100,
            heightM: wallHeightM,
          });
          continue;
        }
        rooms.push({
          id: `dxf-room-${rooms.length + 1}`,
          name: `Room ${rooms.length + 1}`,
          outer: e.points,
          elevationM: 0,
        });
      }
      const prefix = e.source === 'arc' ? 'dxf-arc' : e.source === 'poly' ? 'dxf-poly3d' : 'dxf-poly';
      const label = e.source === 'arc' ? 'DXF Arc' : 'DXF Polyline';
      chains.push({
        id: `${prefix}-${chains.length + 1}`,
        name: `${label} ${chains.length + 1}`,
        layerName: e.layerName,
        points: e.points,
        closed: e.closed,
        heightM: wallHeightM,
        baseElevationM: 0,
        thicknessM: wallThicknessM,
      });
    } else if (e.kind === 'circle') {
      const diamM = 2 * e.radius * unitScaleM;
      if ((diamM >= 0.12 && diamM <= 2.4) || (role === 'pillar' && diamM <= 3.0)) {
        pillars.push({
          id: `dxf-col-${pillars.length + 1}`,
          name: `DXF Column ${pillars.length + 1}`,
          layerName: e.layerName,
          center: e.center,
          widthM: Math.round(diamM * 100) / 100,
          depthM: Math.round(diamM * 100) / 100,
          heightM: wallHeightM,
        });
      } else {
        const pts: Vec2[] = [];
        for (let s = 0; s < 16; s++) {
          const rad = (s / 16) * Math.PI * 2;
          pts.push({
            u: e.center.u + e.radius * Math.cos(rad),
            v: e.center.v + e.radius * Math.sin(rad),
          });
        }
        chains.push({
          id: `dxf-circle-${chains.length + 1}`,
          name: `DXF Ring ${chains.length + 1}`,
          layerName: e.layerName,
          points: pts,
          closed: true,
          heightM: wallHeightM,
          baseElevationM: 0,
          thicknessM: wallThicknessM,
        });
        rooms.push({
          id: `dxf-room-${rooms.length + 1}`,
          name: `Room ${rooms.length + 1}`,
          outer: pts,
          elevationM: 0,
        });
      }
    }
  }

  // 7. Reconstruct closed room & pillar polygons from connected LINE segments
  const snapTol = Math.max(1e-3, 0.02 / Math.max(1e-5, unitScaleM));
  const reconstructedLoops = reconstructClosedLoopsFromLines(lineEntriesForLoop, snapTol);
  const removedPillarChainIndices = new Set<number>();

  for (const loop of reconstructedLoops) {
    const areaM2 = polygonArea2D(loop.points) * unitScaleM * unitScaleM;
    const pb = polygonBounds2D(loop.points);
    const wM = (pb.maxU - pb.minU) * unitScaleM;
    const dM = (pb.maxV - pb.minV) * unitScaleM;
    const role = roleMap[loop.layerName] ?? 'unknown';

    if (
      (areaM2 < 2.5 && wM <= 2.2 && dM <= 2.2 && wM >= 0.08 && dM >= 0.08) ||
      (role === 'pillar' && areaM2 < 6.0 && wM >= 0.08 && dM >= 0.08)
    ) {
      pillars.push({
        id: `dxf-col-${pillars.length + 1}`,
        name: `DXF Column ${pillars.length + 1}`,
        layerName: loop.layerName,
        center: { u: pb.cx, v: pb.cy },
        widthM: Math.round(wM * 100) / 100,
        depthM: Math.round(dM * 100) / 100,
        heightM: wallHeightM,
      });
      for (const idx of loop.lineIndices) removedPillarChainIndices.add(idx);
    } else if (areaM2 >= 2.5) {
      rooms.push({
        id: `dxf-room-${rooms.length + 1}`,
        name: `Room ${rooms.length + 1}`,
        outer: loop.points,
        elevationM: 0,
      });
    }
  }

  const finalWalls =
    removedPillarChainIndices.size > 0
      ? chains.filter((_, idx) => !removedPillarChainIndices.has(idx))
      : chains;

  const finalRooms: FloorPlanRoomPolygon[] =
    rooms.length > 0
      ? rooms
      : [
          {
            id: 'dxf-room-bounds',
            name: 'Floor Slab',
            outer: [
              { u: minU, v: minV },
              { u: maxU, v: minV },
              { u: maxU, v: maxV },
              { u: minU, v: maxV },
            ],
            elevationM: 0,
          },
        ];

  return {
    fileName: options?.fileName ?? 'imported.dxf',
    widthUnits: Math.max(1, maxU - minU),
    heightUnits: Math.max(1, maxV - minV),
    layers: Array.from(allLayers).sort(),
    detectedUnitScaleM: unitScaleM,
    ruler: {
      p1: { u: minU, v: minV },
      p2: { u: minU + 1000, v: minV },
      realDistanceM: 1000 * unitScaleM,
      origin: { u: minU, v: minV },
      rotationDeg: 0,
    },
    walls: finalWalls,
    rooms: finalRooms,
    pillars,
  };
}

function pushQuad(
  pos: number[],
  norm: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
) {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2];
  const vx = d[0] - a[0],
    vy = d[1] - a[1],
    vz = d[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;

  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  for (let k = 0; k < 6; k++) norm.push(nx, ny, nz);
}

/**
 * Extrudes a mitered 3D wall polyline in world XZ coordinates.
 */
function extrudeWallChain(
  ptsWorld: Array<{ x: number; z: number }>,
  closed: boolean,
  y0: number,
  heightM: number,
  thicknessM: number,
  posOut: number[],
  normOut: number[],
) {
  const n = ptsWorld.length;
  if (n < 2) return;
  const y1 = y0 + Math.max(0.2, heightM);
  const halfT = Math.max(0.04, thicknessM / 2);

  const segCount = closed ? n : n - 1;
  const segNormals: Array<{ nx: number; nz: number }> = [];
  for (let i = 0; i < segCount; i++) {
    const pA = ptsWorld[i]!;
    const pB = ptsWorld[(i + 1) % n]!;
    const dx = pB.x - pA.x;
    const dz = pB.z - pA.z;
    const len = Math.hypot(dx, dz) || 1;
    segNormals.push({ nx: -dz / len, nz: dx / len });
  }

  const leftRail: Array<{ x: number; z: number }> = [];
  const rightRail: Array<{ x: number; z: number }> = [];

  for (let i = 0; i < n; i++) {
    let nPrev: { nx: number; nz: number };
    let nNext: { nx: number; nz: number };
    if (closed) {
      nPrev = segNormals[(i - 1 + segCount) % segCount]!;
      nNext = segNormals[i % segCount]!;
    } else if (i === 0) {
      nPrev = segNormals[0]!;
      nNext = segNormals[0]!;
    } else if (i === n - 1) {
      nPrev = segNormals[segCount - 1]!;
      nNext = segNormals[segCount - 1]!;
    } else {
      nPrev = segNormals[i - 1]!;
      nNext = segNormals[i]!;
    }

    let mx = nPrev.nx + nNext.nx;
    let mz = nPrev.nz + nNext.nz;
    const mLen = Math.hypot(mx, mz);
    if (mLen < 1e-4) {
      mx = nNext.nx;
      mz = nNext.nz;
    } else {
      mx /= mLen;
      mz /= mLen;
    }

    const dot = Math.max(0.2, mx * nNext.nx + mz * nNext.nz);
    const offset = Math.min(thicknessM * 2, halfT / dot);
    leftRail.push({ x: ptsWorld[i]!.x + mx * offset, z: ptsWorld[i]!.z + mz * offset });
    rightRail.push({ x: ptsWorld[i]!.x - mx * offset, z: ptsWorld[i]!.z - mz * offset });
  }

  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const l0 = leftRail[i]!,
      l1 = leftRail[j]!;
    const r0 = rightRail[i]!,
      r1 = rightRail[j]!;

    // Inner & outer vertical faces + top cap
    pushQuad(posOut, normOut, [l0.x, y0, l0.z], [l1.x, y0, l1.z], [l1.x, y1, l1.z], [l0.x, y1, l0.z]);
    pushQuad(posOut, normOut, [r1.x, y0, r1.z], [r0.x, y0, r0.z], [r0.x, y1, r0.z], [r1.x, y1, r1.z]);
    pushQuad(posOut, normOut, [l0.x, y1, l0.z], [l1.x, y1, l1.z], [r1.x, y1, r1.z], [r0.x, y1, r0.z]);
  }

  if (!closed) {
    const sL = leftRail[0]!,
      sR = rightRail[0]!;
    const eL = leftRail[n - 1]!,
      eR = rightRail[n - 1]!;
    pushQuad(posOut, normOut, [sR.x, y0, sR.z], [sL.x, y0, sL.z], [sL.x, y1, sL.z], [sR.x, y1, sR.z]);
    pushQuad(posOut, normOut, [eL.x, y0, eL.z], [eR.x, y0, eR.z], [eR.x, y1, eR.z], [eL.x, y1, eL.z]);
  }
}

/**
 * Triangulates a closed 2D room polygon (with optional column cutout holes) using
 * Three.js built-in Earcut (`ShapeUtils.triangulateShape`).
 */
function triangulateFloorPolygon(
  outer: Array<{ x: number; z: number }>,
  holes: Array<Array<{ x: number; z: number }>>,
  y: number,
  posOut: number[],
  normOut: number[],
) {
  if (outer.length < 3) return;
  const contour = outer.map((p) => new THREE.Vector2(p.x, p.z));
  const holeVecs = holes.filter((h) => h.length >= 3).map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
  const faces = THREE.ShapeUtils.triangulateShape(contour, holeVecs);
  const allPts = [...contour, ...holeVecs.flat()];

  for (const [ia, ib, ic] of faces) {
    const a = allPts[ia]!;
    const b = allPts[ib]!;
    const c = allPts[ic]!;
    // Ensure upward-facing normal (0, 1, 0)
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cross <= 0) {
      posOut.push(a.x, y, a.y, b.x, y, b.y, c.x, y, c.y);
    } else {
      posOut.push(a.x, y, a.y, c.x, y, c.y, b.x, y, b.y);
    }
    normOut.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
}

/**
 * Intersects a horizontal scanline `Z = z` with a closed 2D polygon and returns
 * sorted interior `[xStart, xEnd]` intervals so trusses clip strictly to room interiors.
 */
function clipHorizontalSpanToPolygon(
  poly: Array<{ x: number; z: number }>,
  z: number,
): Array<[number, number]> {
  const xs: number[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    if ((a.z <= z && b.z > z) || (b.z <= z && a.z > z)) {
      const t = (z - a.z) / (b.z - a.z);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  xs.sort((a, b) => a - b);
  const spans: Array<[number, number]> = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const x0 = xs[i]!;
    const x1 = xs[i + 1]!;
    if (x1 - x0 >= 1.2) spans.push([x0, x1]);
  }
  return spans;
}

/**
 * Extrudes a calibrated 2D `FloorPlanSpec` into a complete 1:1 `Venue` with indexed/BVH
 * per-CAD-layer wall, floor, pillar, and room-clipped overhead truss layers.
 */
export function extrudeVenueFromFloorPlan(
  spec: FloorPlanSpec,
  options?: { venueId?: string; venueName?: string; trussSpacingM?: number },
): Venue {
  const venueId = options?.venueId ?? 'venue-floorplan-extruded';
  const floorPos: number[] = [];
  const floorNorm: number[] = [];
  const pillarPos: number[] = [];
  const pillarNorm: number[] = [];

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;

  const track = (x: number, y: number, z: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };

  // Preserve separate wall layers per CAD layer name instead of collapsing all walls into one layer
  interface WallGroupBucket {
    layerName: string;
    pos: number[];
    norm: number[];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  }

  const wallGroups = new Map<string, WallGroupBucket>();
  for (const w of spec.walls) {
    const key = (w.layerName || '0').trim() || '0';
    let grp = wallGroups.get(key);
    if (!grp) {
      grp = {
        layerName: key,
        pos: [],
        norm: [],
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
      };
      wallGroups.set(key, grp);
    }
    const worldPts = w.points.map((p) => mapPlanPointToWorldXZ(p, spec.ruler));
    for (const wp of worldPts) {
      track(wp.x, w.baseElevationM, wp.z);
      track(wp.x, w.baseElevationM + w.heightM, wp.z);
      grp.minX = Math.min(grp.minX, wp.x);
      grp.maxX = Math.max(grp.maxX, wp.x);
      grp.minY = Math.min(grp.minY, w.baseElevationM);
      grp.maxY = Math.max(grp.maxY, w.baseElevationM + w.heightM);
      grp.minZ = Math.min(grp.minZ, wp.z);
      grp.maxZ = Math.max(grp.maxZ, wp.z);
    }
    extrudeWallChain(
      worldPts,
      w.closed,
      w.baseElevationM,
      w.heightM,
      w.thicknessM,
      grp.pos,
      grp.norm,
    );
  }

  const floorZones: WalkableFloorZone[] = [];
  const worldRoomPolys: Array<{ name: string; poly: Array<{ x: number; z: number }> }> = [];

  const drawnFloorBuckets: Array<{ room: FloorPlanRoomPolygon; pos: number[]; norm: number[]; outer: Array<{ x: number; z: number }> }> = [];
  for (const rm of spec.rooms) {
    const outerW = rm.outer.map((p) => mapPlanPointToWorldXZ(p, spec.ruler));
    const holesW = (rm.holes ?? []).map((h) => h.map((p) => mapPlanPointToWorldXZ(p, spec.ruler)));
    if (rm.drawn) {
      const bucket = { room: rm, pos: [] as number[], norm: [] as number[], outer: outerW };
      triangulateFloorPolygon(outerW, holesW, rm.elevationM, bucket.pos, bucket.norm);
      drawnFloorBuckets.push(bucket);
    } else {
      triangulateFloorPolygon(outerW, holesW, rm.elevationM, floorPos, floorNorm);
    }
    if (outerW.length >= 3) {
      worldRoomPolys.push({ name: rm.sectorHint ?? rm.name, poly: outerW });
    }

    let rMinX = Infinity,
      rMaxX = -Infinity,
      rMinZ = Infinity,
      rMaxZ = -Infinity;
    for (const p of outerW) {
      track(p.x, rm.elevationM, p.z);
      rMinX = Math.min(rMinX, p.x);
      rMaxX = Math.max(rMaxX, p.x);
      rMinZ = Math.min(rMinZ, p.z);
      rMaxZ = Math.max(rMaxZ, p.z);
    }
    if (Number.isFinite(rMinX)) {
      floorZones.push({
        minX: Math.round((rMinX + 0.25) * 100) / 100,
        maxX: Math.round((rMaxX - 0.25) * 100) / 100,
        minZ: Math.round((rMinZ + 0.25) * 100) / 100,
        maxZ: Math.round((rMaxZ - 0.25) * 100) / 100,
        floorY: rm.elevationM,
        sector: rm.sectorHint ?? rm.name,
      });
    }
  }

  let pilMinX = Infinity,
    pilMaxX = -Infinity,
    pilMinY = Infinity,
    pilMaxY = -Infinity,
    pilMinZ = Infinity,
    pilMaxZ = -Infinity;

  for (const pil of spec.pillars ?? []) {
    const c = mapPlanPointToWorldXZ(pil.center, spec.ruler);
    const y0 = pil.baseElevationM ?? 0;
    const hw = pil.widthM / 2;
    const hd = pil.depthM / 2;
    extrudeWallChain(
      [
        { x: c.x - hw, z: c.z - hd },
        { x: c.x + hw, z: c.z - hd },
        { x: c.x + hw, z: c.z + hd },
        { x: c.x - hw, z: c.z + hd },
      ],
      true,
      y0,
      pil.heightM,
      0.08,
      pillarPos,
      pillarNorm,
    );
    track(c.x - hw, y0, c.z - hd);
    track(c.x + hw, y0 + pil.heightM, c.z + hd);
    pilMinX = Math.min(pilMinX, c.x - hw);
    pilMaxX = Math.max(pilMaxX, c.x + hw);
    pilMinY = Math.min(pilMinY, y0);
    pilMaxY = Math.max(pilMaxY, y0 + pil.heightM);
    pilMinZ = Math.min(pilMinZ, c.z - hd);
    pilMaxZ = Math.max(pilMaxZ, c.z + hd);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 20;
    minY = 0;
    maxY = 4;
    minZ = -20;
    maxZ = 0;
  }

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const bounds: Box3Bounds = {
    min: { x: round2(minX), y: round2(minY), z: round2(minZ) },
    max: { x: round2(maxX), y: round2(maxY), z: round2(maxZ) },
  };

  const buffers: LayerMeshBuffer[] = [];
  const layers: VenueLayer[] = [];

  const nonEmptyWallGroups = Array.from(wallGroups.values()).filter((g) => g.pos.length > 0);
  const singleDefaultWallLayer =
    nonEmptyWallGroups.length === 1 && nonEmptyWallGroups[0]!.layerName === '0';

  for (const wg of nonEmptyWallGroups) {
    const slug = wg.layerName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || '0';
    const layerId = singleDefaultWallLayer ? 'layer-2d-walls' : `layer-2d-walls-${slug}`;
    const layerName = singleDefaultWallLayer ? 'Extruded Walls' : `Walls — ${wg.layerName}`;
    const gBounds: Box3Bounds = {
      min: { x: round2(wg.minX), y: round2(wg.minY), z: round2(wg.minZ) },
      max: { x: round2(wg.maxX), y: round2(wg.maxY), z: round2(wg.maxZ) },
    };
    buffers.push({
      layerId,
      name: layerName,
      positions: new Float32Array(wg.pos),
      normals: new Float32Array(wg.norm),
    });
    layers.push({
      id: layerId,
      name: layerName,
      role: 'receiver',
      visible: true,
      bounds: gBounds,
      triangleCount: Math.floor(wg.pos.length / 9),
    });
  }

  if (floorPos.length > 0) {
    const fBounds: Box3Bounds = {
      min: { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z },
      max: { x: bounds.max.x, y: bounds.min.y + 0.1, z: bounds.max.z },
    };
    buffers.push({
      layerId: 'layer-2d-floor',
      name: 'Extruded Floor',
      positions: new Float32Array(floorPos),
      normals: new Float32Array(floorNorm),
    });
    layers.push({
      id: 'layer-2d-floor',
      name: 'Extruded Floor',
      role: 'receiver',
      visible: true,
      bounds: fBounds,
      triangleCount: Math.floor(floorPos.length / 9),
    });
  }

  for (const df of drawnFloorBuckets) {
    if (df.pos.length === 0) continue;
    const xs = df.outer.map((p) => p.x);
    const zs = df.outer.map((p) => p.z);
    const layerId = `layer-${df.room.id}`;
    buffers.push({
      layerId,
      name: df.room.name,
      positions: new Float32Array(df.pos),
      normals: new Float32Array(df.norm),
    });
    layers.push({
      id: layerId,
      name: df.room.name,
      role: 'receiver',
      visible: true,
      bounds: {
        min: { x: round2(Math.min(...xs)), y: round2(df.room.elevationM), z: round2(Math.min(...zs)) },
        max: { x: round2(Math.max(...xs)), y: round2(df.room.elevationM + 0.1), z: round2(Math.max(...zs)) },
      },
      triangleCount: Math.floor(df.pos.length / 9),
    });
  }

  if (pillarPos.length > 0) {
    const pCount = (spec.pillars ?? []).length;
    const pName = `Extruded Pillars (${pCount})`;
    const pBounds: Box3Bounds = Number.isFinite(pilMinX)
      ? {
          min: { x: round2(pilMinX), y: round2(pilMinY), z: round2(pilMinZ) },
          max: { x: round2(pilMaxX), y: round2(pilMaxY), z: round2(pilMaxZ) },
        }
      : bounds;
    buffers.push({
      layerId: 'layer-2d-pillars',
      name: pName,
      positions: new Float32Array(pillarPos),
      normals: new Float32Array(pillarNorm),
    });
    layers.push({
      id: 'layer-2d-pillars',
      name: pName,
      role: 'occluder',
      visible: true,
      bounds: pBounds,
      triangleCount: Math.floor(pillarPos.length / 9),
    });
  }

  // Synthesize overhead RiggingTrusses clipped strictly to actual room polygons
  const spacing = options?.trussSpacingM ?? 4.5;
  const trusses: RiggingTruss[] = [];
  const yBottom = Math.max(3.0, bounds.max.y - 0.15);

  for (let z = bounds.min.z + spacing / 2; z <= bounds.max.z - 0.5; z += spacing) {
    if (worldRoomPolys.length > 0) {
      for (const rp of worldRoomPolys) {
        const spans = clipHorizontalSpanToPolygon(rp.poly, z);
        for (const [x0, x1] of spans) {
          const spanLen = x1 - x0;
          if (spanLen < 1.5) continue;
          trusses.push({
            id: `truss-2d-${trusses.length + 1}`,
            name: `Truss-${trusses.length + 1}`,
            axis: 'x',
            position: {
              x: round2((x0 + x1) / 2),
              y: round2(yBottom),
              z: round2(z),
            },
            spanLength: round2(spanLen),
            yBottom: round2(yBottom),
            yRig: round2(yBottom - 0.18),
            sectorId: rp.name,
          });
        }
      }
    } else {
      const spanX = Math.max(2, bounds.max.x - bounds.min.x);
      trusses.push({
        id: `truss-2d-${trusses.length + 1}`,
        name: `Truss-${trusses.length + 1}`,
        axis: 'x',
        position: {
          x: round2((bounds.min.x + bounds.max.x) / 2),
          y: round2(yBottom),
          z: round2(z),
        },
        spanLength: round2(spanX),
        yBottom: round2(yBottom),
        yRig: round2(yBottom - 0.18),
      });
    }
  }

  registerVenueMeshBuffers(venueId, buffers);

  return {
    id: venueId,
    name: options?.venueName ?? (spec.fileName ? `Floor Plan — ${spec.fileName}` : 'Extruded 2D Venue'),
    fileName: spec.fileName ?? 'floorplan-2d.json',
    sourceKind: 'floor-plan',
    sourceUnit: 'm',
    scaleFactor: computeRulerScale(spec.ruler),
    reflectance: 0.6,
    screenGain: 1.0,
    ceilingLidHidden: true,
    bounds,
    layers,
    trusses,
    soffits: [],
    floorZones,
    floorPlan: spec,
  };
}

registerFloorPlanHydrator((venue) => {
  if (venue.floorPlan) {
    extrudeVenueFromFloorPlan(venue.floorPlan, {
      venueId: venue.id,
      venueName: venue.name,
    });
  }
});
