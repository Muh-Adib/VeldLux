import * as THREE from 'three';
import {
  registerFloorPlanHydrator,
  registerVenueMeshBuffers,
  type LayerMeshBuffer,
} from './geometry';
import type {
  Box3Bounds,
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

/**
 * Parses ASCII DXF `$INSUNITS`, `LINE`, `LWPOLYLINE`, `POLYLINE/VERTEX`, `ARC`, and `CIRCLE`
 * entities (with layer names) into `FloorPlanSpec` so architectural CAD drawings can be
 * reviewed by layer and extruded directly into 3D Venues.
 */
export function parseDxfToFloorPlan(
  dxfText: string,
  options?: { wallHeightM?: number; wallThicknessM?: number; unitScaleM?: number; fileName?: string },
): FloorPlanSpec {
  const lines = dxfText.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim());
  const wallHeightM = options?.wallHeightM ?? 4.0;
  const wallThicknessM = options?.wallThicknessM ?? 0.2;

  // Detect $INSUNITS in HEADER if present
  let detectedScale = 0.001;
  for (let h = 0; h < lines.length - 3; h++) {
    if (lines[h] === '9' && lines[h + 1] === '$INSUNITS') {
      for (let k = h + 2; k < Math.min(lines.length - 1, h + 12); k += 2) {
        if (lines[k] === '70') {
          const unitCode = Number(lines[k + 1]);
          if (INSUNITS_TO_METERS[unitCode]) detectedScale = INSUNITS_TO_METERS[unitCode]!;
          break;
        }
        if (lines[k] === '9' || lines[k] === '0') break;
      }
      break;
    }
  }
  const unitScaleM = options?.unitScaleM ?? detectedScale;

  const chains: FloorPlanWallChain[] = [];
  const pillars: NonNullable<FloorPlanSpec['pillars']> = [];
  const layerSet = new Set<string>();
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

  let i = 0;
  while (i < lines.length - 1) {
    const code = lines[i];
    const val = lines[i + 1];
    if (code === '0' && val === 'LINE') {
      let x1 = 0,
        y1 = 0,
        x2 = 0,
        y2 = 0;
      let layerName = '0';
      i += 2;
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
        track(x1, y1);
        track(x2, y2);
        layerSet.add(layerName);
        chains.push({
          id: `dxf-line-${chains.length + 1}`,
          name: `DXF Wall ${chains.length + 1}`,
          layerName,
          points: [
            { u: x1, v: y1 },
            { u: x2, v: y2 },
          ],
          closed: false,
          heightM: wallHeightM,
          baseElevationM: 0,
          thicknessM: wallThicknessM,
        });
      }
      continue;
    }

    if (code === '0' && val === 'LWPOLYLINE') {
      const pts: Vec2[] = [];
      let closed = false;
      let layerName = '0';
      let curX: number | null = null;
      i += 2;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const raw = lines[i + 1];
        if (c === '8' && raw) layerName = raw;
        else if (c === '70') closed = (Number(raw) & 1) === 1;
        else if (c === '10') curX = Number(raw);
        else if (c === '20' && curX !== null) {
          const v = Number(raw);
          track(curX, v);
          pts.push({ u: curX, v });
          curX = null;
        }
        i += 2;
      }
      if (pts.length >= 2) {
        layerSet.add(layerName);
        chains.push({
          id: `dxf-poly-${chains.length + 1}`,
          name: `DXF Polyline ${chains.length + 1}`,
          layerName,
          points: pts,
          closed,
          heightM: wallHeightM,
          baseElevationM: 0,
          thicknessM: wallThicknessM,
        });
      }
      continue;
    }

    if (code === '0' && val === 'POLYLINE') {
      let closed = false;
      let layerName = '0';
      const pts: Vec2[] = [];
      i += 2;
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
            vy = 0;
          i += 2;
          while (i < lines.length - 1 && lines[i] !== '0') {
            if (lines[i] === '10') vx = Number(lines[i + 1]);
            else if (lines[i] === '20') vy = Number(lines[i + 1]);
            i += 2;
          }
          track(vx, vy);
          pts.push({ u: vx, v: vy });
          continue;
        }
        i += 2;
      }
      if (pts.length >= 2) {
        layerSet.add(layerName);
        chains.push({
          id: `dxf-poly3d-${chains.length + 1}`,
          name: `DXF Polyline ${chains.length + 1}`,
          layerName,
          points: pts,
          closed,
          heightM: wallHeightM,
          baseElevationM: 0,
          thicknessM: wallThicknessM,
        });
      }
      continue;
    }

    if (code === '0' && val === 'ARC') {
      let cx = 0,
        cy = 0,
        r = 0,
        a0 = 0,
        a1 = 90;
      let layerName = '0';
      i += 2;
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
          const u = cx + r * Math.cos(rad);
          const v = cy + r * Math.sin(rad);
          track(u, v);
          pts.push({ u, v });
        }
        layerSet.add(layerName);
        chains.push({
          id: `dxf-arc-${chains.length + 1}`,
          name: `DXF Arc ${chains.length + 1}`,
          layerName,
          points: pts,
          closed: false,
          heightM: wallHeightM,
          baseElevationM: 0,
          thicknessM: wallThicknessM,
        });
      }
      continue;
    }

    if (code === '0' && val === 'CIRCLE') {
      let cx = 0,
        cy = 0,
        r = 0;
      let layerName = '0';
      i += 2;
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
        track(cx - r, cy - r);
        track(cx + r, cy + r);
        layerSet.add(layerName);
        const diamM = 2 * r * unitScaleM;
        if (diamM >= 0.15 && diamM <= 2.4) {
          pillars.push({
            id: `dxf-col-${pillars.length + 1}`,
            name: `DXF Column ${pillars.length + 1}`,
            layerName,
            center: { u: cx, v: cy },
            widthM: Math.round(diamM * 100) / 100,
            depthM: Math.round(diamM * 100) / 100,
            heightM: wallHeightM,
          });
        } else {
          const pts: Vec2[] = [];
          for (let s = 0; s < 16; s++) {
            const rad = (s / 16) * Math.PI * 2;
            pts.push({ u: cx + r * Math.cos(rad), v: cy + r * Math.sin(rad) });
          }
          chains.push({
            id: `dxf-circle-${chains.length + 1}`,
            name: `DXF Ring ${chains.length + 1}`,
            layerName,
            points: pts,
            closed: true,
            heightM: wallHeightM,
            baseElevationM: 0,
            thicknessM: wallThicknessM,
          });
        }
      }
      continue;
    }

    i += 2;
  }

  if (!Number.isFinite(minU)) {
    minU = 0;
    maxU = 10000;
    minV = 0;
    maxV = 10000;
  }

  const closedPolys = chains.filter((c) => c.closed && c.points.length >= 3);
  const rooms =
    closedPolys.length > 0
      ? closedPolys.map((c, idx) => ({
          id: `dxf-room-${idx + 1}`,
          name: `Room ${idx + 1}`,
          outer: c.points,
          elevationM: 0,
        }))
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
    layers: Array.from(layerSet).sort(),
    detectedUnitScaleM: unitScaleM,
    ruler: {
      p1: { u: minU, v: minV },
      p2: { u: minU + 1000, v: minV },
      realDistanceM: 1000 * unitScaleM,
      origin: { u: minU, v: minV },
      rotationDeg: 0,
    },
    walls: chains,
    rooms,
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
    const pA = ptsWorld[i];
    const pB = ptsWorld[(i + 1) % n];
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
      nPrev = segNormals[(i - 1 + segCount) % segCount];
      nNext = segNormals[i % segCount];
    } else if (i === 0) {
      nPrev = segNormals[0];
      nNext = segNormals[0];
    } else if (i === n - 1) {
      nPrev = segNormals[segCount - 1];
      nNext = segNormals[segCount - 1];
    } else {
      nPrev = segNormals[i - 1];
      nNext = segNormals[i];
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
    leftRail.push({ x: ptsWorld[i].x + mx * offset, z: ptsWorld[i].z + mz * offset });
    rightRail.push({ x: ptsWorld[i].x - mx * offset, z: ptsWorld[i].z - mz * offset });
  }

  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const l0 = leftRail[i],
      l1 = leftRail[j];
    const r0 = rightRail[i],
      r1 = rightRail[j];

    // Inner & outer vertical faces + top cap
    pushQuad(posOut, normOut, [l0.x, y0, l0.z], [l1.x, y0, l1.z], [l1.x, y1, l1.z], [l0.x, y1, l0.z]);
    pushQuad(posOut, normOut, [r1.x, y0, r1.z], [r0.x, y0, r0.z], [r0.x, y1, r0.z], [r1.x, y1, r1.z]);
    pushQuad(posOut, normOut, [l0.x, y1, l0.z], [l1.x, y1, l1.z], [r1.x, y1, r1.z], [r0.x, y1, r0.z]);
  }

  if (!closed) {
    const sL = leftRail[0],
      sR = rightRail[0];
    const eL = leftRail[n - 1],
      eR = rightRail[n - 1];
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
    const a = allPts[ia];
    const b = allPts[ib];
    const c = allPts[ic];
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
 * Extrudes a calibrated 2D `FloorPlanSpec` into a complete 1:1 `Venue` with indexed/BVH
 * wall, floor, pillar, and overhead truss layers — identical in shape to imported 3D `.fbx` models!
 */
export function extrudeVenueFromFloorPlan(
  spec: FloorPlanSpec,
  options?: { venueId?: string; venueName?: string; trussSpacingM?: number },
): Venue {
  const venueId = options?.venueId ?? 'venue-floorplan-extruded';
  const wallPos: number[] = [];
  const wallNorm: number[] = [];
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

  for (const w of spec.walls) {
    const worldPts = w.points.map((p) => mapPlanPointToWorldXZ(p, spec.ruler));
    for (const wp of worldPts) {
      track(wp.x, w.baseElevationM, wp.z);
      track(wp.x, w.baseElevationM + w.heightM, wp.z);
    }
    extrudeWallChain(
      worldPts,
      w.closed,
      w.baseElevationM,
      w.heightM,
      w.thicknessM,
      wallPos,
      wallNorm,
    );
  }

  const floorZones: WalkableFloorZone[] = [];
  for (const rm of spec.rooms) {
    const outerW = rm.outer.map((p) => mapPlanPointToWorldXZ(p, spec.ruler));
    const holesW = (rm.holes ?? []).map((h) => h.map((p) => mapPlanPointToWorldXZ(p, spec.ruler)));
    triangulateFloorPolygon(outerW, holesW, rm.elevationM, floorPos, floorNorm);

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
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 20;
    minY = 0;
    maxY = 4;
    minZ = -20;
    maxZ = 0;
  }

  const bounds: Box3Bounds = {
    min: { x: Math.round(minX * 100) / 100, y: Math.round(minY * 100) / 100, z: Math.round(minZ * 100) / 100 },
    max: { x: Math.round(maxX * 100) / 100, y: Math.round(maxY * 100) / 100, z: Math.round(maxZ * 100) / 100 },
  };

  const buffers: LayerMeshBuffer[] = [];
  const layers: VenueLayer[] = [];

  if (wallPos.length > 0) {
    buffers.push({
      layerId: 'layer-2d-walls',
      name: 'Extruded Walls',
      positions: new Float32Array(wallPos),
      normals: new Float32Array(wallNorm),
    });
    layers.push({
      id: 'layer-2d-walls',
      name: 'Extruded Walls',
      role: 'receiver',
      visible: true,
      bounds,
      triangleCount: Math.floor(wallPos.length / 9),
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

  if (pillarPos.length > 0) {
    buffers.push({
      layerId: 'layer-2d-pillars',
      name: 'Extruded Pillars',
      positions: new Float32Array(pillarPos),
      normals: new Float32Array(pillarNorm),
    });
    layers.push({
      id: 'layer-2d-pillars',
      name: 'Extruded Pillars',
      role: 'occluder',
      visible: true,
      bounds,
      triangleCount: Math.floor(pillarPos.length / 9),
    });
  }

  // Synthesize regular overhead RiggingTrusses spanning the extruded room
  const spacing = options?.trussSpacingM ?? 4.5;
  const trusses: RiggingTruss[] = [];
  const yBottom = Math.max(3.0, bounds.max.y - 0.15);
  const spanX = Math.max(2, bounds.max.x - bounds.min.x);
  for (let z = bounds.min.z + spacing / 2; z <= bounds.max.z - 0.5; z += spacing) {
    trusses.push({
      id: `truss-2d-${trusses.length + 1}`,
      name: `Truss-${trusses.length + 1}`,
      axis: 'x',
      position: {
        x: Math.round(((bounds.min.x + bounds.max.x) / 2) * 100) / 100,
        y: Math.round(yBottom * 100) / 100,
        z: Math.round(z * 100) / 100,
      },
      spanLength: Math.round(spanX * 100) / 100,
      yBottom: Math.round(yBottom * 100) / 100,
      yRig: Math.round((yBottom - 0.18) * 100) / 100,
    });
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
