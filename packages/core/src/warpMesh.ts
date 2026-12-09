import type {
  CanvasAspectPreset,
  CornerPinWarp,
  SharedCanvasSlice,
  Vec2,
  WarpMeshPoint,
} from './types';

const clamp01 = (v: number) => Math.max(-0.25, Math.min(1.25, v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** Bilinearly interpolates a point inside a 4-corner quad (s: 0..1 left->right, t: 0..1 top->bottom). */
export function bilinearCornerEval(
  nw: Vec2,
  ne: Vec2,
  se: Vec2,
  sw: Vec2,
  s: number,
  t: number,
): Vec2 {
  const topU = nw.u * (1 - s) + ne.u * s;
  const topV = nw.v * (1 - s) + ne.v * s;
  const botU = sw.u * (1 - s) + se.u * s;
  const botV = sw.v * (1 - s) + se.v * s;
  return {
    u: round4(topU * (1 - t) + botU * t),
    v: round4(topV * (1 - t) + botV * t),
  };
}

/**
 * Creates a row-major `gridCols x gridRows` warp mesh from existing 4 corners.
 * Use `3 x 2` for a single projector spanning 2 angled walls (corner fold),
 * or `4 x 3` / `5 x 3` for curved / cylindrical surfaces.
 */
export function createWarpMeshGrid(
  cols: number,
  rows: number,
  base?: Partial<CornerPinWarp>,
  defaultCurveMode: 'linear' | 'bezier' = 'linear',
): CornerPinWarp {
  const gridCols = Math.max(2, Math.min(8, Math.round(cols)));
  const gridRows = Math.max(2, Math.min(8, Math.round(rows)));
  const nw = base?.nw ?? { u: 0, v: 1 };
  const ne = base?.ne ?? { u: 1, v: 1 };
  const se = base?.se ?? { u: 1, v: 0 };
  const sw = base?.sw ?? { u: 0, v: 0 };
  const tension = base?.curveTension ?? 0.33;

  const meshPoints: WarpMeshPoint[] = [];
  for (let r = 0; r < gridRows; r++) {
    const t = r / (gridRows - 1);
    for (let c = 0; c < gridCols; c++) {
      const s = c / (gridCols - 1);
      const pt = bilinearCornerEval(nw, ne, se, sw, s, t);
      meshPoints.push({
        u: pt.u,
        v: pt.v,
        curveMode: defaultCurveMode,
      });
    }
  }

  return computeDefaultBezierHandles({
    enabled: base?.enabled ?? true,
    nw,
    ne,
    se,
    sw,
    mode:
      defaultCurveMode === 'bezier'
        ? 'bezier-mesh'
        : gridCols > 2 || gridRows > 2
          ? 'mesh-grid'
          : '4-corner',
    gridCols,
    gridRows,
    meshPoints,
    curveTension: tension,
  });
}

/** Ensures a CornerPinWarp has a valid `meshPoints` grid matching `gridCols x gridRows`. */
export function ensureWarpMesh(warp?: CornerPinWarp): CornerPinWarp {
  const base: CornerPinWarp = warp ?? {
    enabled: false,
    nw: { u: 0, v: 1 },
    ne: { u: 1, v: 1 },
    se: { u: 1, v: 0 },
    sw: { u: 0, v: 0 },
  };
  const cols = Math.max(2, Math.min(8, Math.round(base.gridCols ?? 2)));
  const rows = Math.max(2, Math.min(8, Math.round(base.gridRows ?? 2)));
  if (base.meshPoints && base.meshPoints.length === cols * rows) {
    return {
      ...base,
      gridCols: cols,
      gridRows: rows,
      curveTension: base.curveTension ?? 0.33,
    };
  }
  return createWarpMeshGrid(cols, rows, base, base.mode === 'bezier-mesh' ? 'bezier' : 'linear');
}

/** Computes smooth default horizontal Bezier handles for points with `curveMode === 'bezier'`. */
export function computeDefaultBezierHandles(warp: CornerPinWarp): CornerPinWarp {
  const cols = Math.max(2, warp.gridCols ?? 2);
  const rows = Math.max(2, warp.gridRows ?? 2);
  const pts = warp.meshPoints;
  if (!pts || pts.length !== cols * rows) return warp;
  const tension = warp.curveTension ?? 0.33;

  const nextPts = pts.map((pt, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const prev = c > 0 ? pts[r * cols + (c - 1)]! : pt;
    const next = c < cols - 1 ? pts[r * cols + (c + 1)]! : pt;
    const tanU = (next.u - prev.u) * (c > 0 && c < cols - 1 ? 0.5 : 1) * tension;
    const tanV = (next.v - prev.v) * (c > 0 && c < cols - 1 ? 0.5 : 1) * tension;
    return {
      ...pt,
      cpIn: pt.cpIn ?? { u: round4(-tanU), v: round4(-tanV) },
      cpOut: pt.cpOut ?? { u: round4(tanU), v: round4(tanV) },
    };
  });

  return syncCornerPinFromMesh({ ...warp, meshPoints: nextPts });
}

/** Keeps outer 4 corners (`nw`, `ne`, `se`, `sw`) synchronized with the mesh grid corners. */
export function syncCornerPinFromMesh(warp: CornerPinWarp): CornerPinWarp {
  const cols = Math.max(2, warp.gridCols ?? 2);
  const rows = Math.max(2, warp.gridRows ?? 2);
  const pts = warp.meshPoints;
  if (!pts || pts.length !== cols * rows) return warp;
  const nw = pts[0]!;
  const ne = pts[cols - 1]!;
  const sw = pts[(rows - 1) * cols]!;
  const se = pts[rows * cols - 1]!;
  const hasBezier = pts.some((p) => p.curveMode === 'bezier');
  return {
    ...warp,
    nw: { u: round4(nw.u), v: round4(nw.v) },
    ne: { u: round4(ne.u), v: round4(ne.v) },
    se: { u: round4(se.u), v: round4(se.v) },
    sw: { u: round4(sw.u), v: round4(sw.v) },
    mode: hasBezier ? 'bezier-mesh' : cols > 2 || rows > 2 ? 'mesh-grid' : '4-corner',
  };
}

/** Subdivides a warp mesh by adding one column (e.g. for 2-wall corner fold) or one row. */
export function subdivideWarpMesh(warp: CornerPinWarp, axis: 'col' | 'row'): CornerPinWarp {
  const ensured = ensureWarpMesh(warp);
  const oldCols = ensured.gridCols ?? 2;
  const oldRows = ensured.gridRows ?? 2;
  const oldPts = ensured.meshPoints!;

  if (axis === 'col' && oldCols >= 8) return ensured;
  if (axis === 'row' && oldRows >= 8) return ensured;

  const newCols = axis === 'col' ? oldCols + 1 : oldCols;
  const newRows = axis === 'row' ? oldRows + 1 : oldRows;
  const newPts: WarpMeshPoint[] = [];

  for (let r = 0; r < newRows; r++) {
    const srcR = (r / (newRows - 1)) * (oldRows - 1);
    const r0 = Math.floor(srcR);
    const r1 = Math.min(oldRows - 1, r0 + 1);
    const tr = srcR - r0;

    for (let c = 0; c < newCols; c++) {
      const srcC = (c / (newCols - 1)) * (oldCols - 1);
      const c0 = Math.floor(srcC);
      const c1 = Math.min(oldCols - 1, c0 + 1);
      const tc = srcC - c0;

      const p00 = oldPts[r0 * oldCols + c0]!;
      const p10 = oldPts[r0 * oldCols + c1]!;
      const p01 = oldPts[r1 * oldCols + c0]!;
      const p11 = oldPts[r1 * oldCols + c1]!;

      const topU = p00.u * (1 - tc) + p10.u * tc;
      const topV = p00.v * (1 - tc) + p10.v * tc;
      const botU = p01.u * (1 - tc) + p11.u * tc;
      const botV = p01.v * (1 - tc) + p11.v * tc;

      const curveMode: 'linear' | 'bezier' =
        p00.curveMode === 'bezier' || p10.curveMode === 'bezier' ? 'bezier' : 'linear';

      newPts.push({
        u: round4(topU * (1 - tr) + botU * tr),
        v: round4(topV * (1 - tr) + botV * tr),
        curveMode,
      });
    }
  }

  return computeDefaultBezierHandles({
    ...ensured,
    enabled: true,
    gridCols: newCols,
    gridRows: newRows,
    meshPoints: newPts,
  });
}

/** Toggles a single mesh point between straight `'linear'` and curved `'bezier'` mode. */
export function toggleWarpPointCurveMode(
  warp: CornerPinWarp,
  pointIndex: number,
  forceMode?: 'linear' | 'bezier',
): CornerPinWarp {
  const ensured = computeDefaultBezierHandles(ensureWarpMesh(warp));
  const pts = ensured.meshPoints!;
  if (pointIndex < 0 || pointIndex >= pts.length) return ensured;
  const cur = pts[pointIndex]!;
  const nextMode: 'linear' | 'bezier' =
    forceMode ?? (cur.curveMode === 'bezier' ? 'linear' : 'bezier');
  const nextPts = pts.map((p, i) => (i === pointIndex ? { ...p, curveMode: nextMode } : p));
  return syncCornerPinFromMesh({
    ...ensured,
    enabled: true,
    meshPoints: nextPts,
  });
}

/** Updates a mesh point's position or Bezier handle offset safely. */
export function updateWarpMeshPoint(
  warp: CornerPinWarp,
  pointIndex: number,
  patch: Partial<WarpMeshPoint>,
): CornerPinWarp {
  const ensured = ensureWarpMesh(warp);
  const pts = ensured.meshPoints!;
  if (pointIndex < 0 || pointIndex >= pts.length) return ensured;
  const nextPts = pts.map((p, i) =>
    i === pointIndex
      ? {
          ...p,
          ...patch,
          u: patch.u !== undefined ? round4(clamp01(patch.u)) : p.u,
          v: patch.v !== undefined ? round4(clamp01(patch.v)) : p.v,
        }
      : p,
  );
  return syncCornerPinFromMesh({
    ...ensured,
    enabled: true,
    meshPoints: nextPts,
  });
}

/** Evaluates a 2D cubic Bezier curve at parameter `t` in `[0, 1]`. */
export function evaluateCubicBezier2D(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
): Vec2 {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    u: uuu * p0.u + 3 * uu * t * p1.u + 3 * u * tt * p2.u + ttt * p3.u,
    v: uuu * p0.v + 3 * uu * t * p1.v + 3 * u * tt * p2.v + ttt * p3.v,
  };
}

/**
 * Samples a segment between two adjacent mesh points as a polyline:
 * straight line when both endpoints are `'linear'`, or smooth cubic Bezier when either is `'bezier'`.
 */
export function sampleWarpSegmentPolyline(
  a: WarpMeshPoint,
  b: WarpMeshPoint,
  steps = 12,
  axis: 'horizontal' | 'vertical' = 'horizontal',
): Vec2[] {
  const useBezier = a.curveMode === 'bezier' || b.curveMode === 'bezier';
  if (!useBezier) {
    return [
      { u: a.u, v: a.v },
      { u: b.u, v: b.v },
    ];
  }
  const du = b.u - a.u;
  const dv = b.v - a.v;
  const c1: Vec2 =
    axis === 'horizontal' && a.curveMode === 'bezier' && a.cpOut
      ? { u: a.u + a.cpOut.u, v: a.v + a.cpOut.v }
      : { u: a.u + du * 0.33, v: a.v + dv * 0.33 };
  const c2: Vec2 =
    axis === 'horizontal' && b.curveMode === 'bezier' && b.cpIn
      ? { u: b.u + b.cpIn.u, v: b.v + b.cpIn.v }
      : { u: b.u - du * 0.33, v: b.v - dv * 0.33 };

  const out: Vec2[] = [];
  const n = Math.max(2, steps);
  for (let i = 0; i <= n; i++) {
    out.push(evaluateCubicBezier2D(a, c1, c2, b, i / n));
  }
  return out;
}

/** Resolves a free-aspect composition canvas ratio (width / height) for Group Input Selection. */
export function resolveCanvasAspectRatio(
  mode?: CanvasAspectPreset,
  widthPx?: number,
  heightPx?: number,
  fallbackAspect = 16 / 9,
): number {
  switch (mode) {
    case '16:9':
      return 16 / 9;
    case '16:10':
      return 16 / 10;
    case '21:9':
      return 21 / 9;
    case '32:9':
      return 32 / 9;
    case '4:3':
      return 4 / 3;
    case '1:1':
      return 1;
    case '9:16':
      return 9 / 16;
    case 'custom':
      if (widthPx && heightPx && widthPx > 0 && heightPx > 0) {
        return Math.max(0.25, Math.min(8, widthPx / heightPx));
      }
      return fallbackAspect;
    default:
      if (widthPx && heightPx && widthPx > 0 && heightPx > 0) {
        return Math.max(0.25, Math.min(8, widthPx / heightPx));
      }
      return Math.max(0.25, Math.min(8, fallbackAspect));
  }
}

/** Computes a human-readable aspect ratio label (e.g. "16:9", "32:10", "9:16", "1:1") for any media dimensions. */
export function computeAspectRatioLabel(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'Free';
  }
  const r = width / height;
  const presets: Array<[number, string]> = [
    [16 / 9, '16:9'],
    [16 / 10, '16:10'],
    [4 / 3, '4:3'],
    [1, '1:1'],
    [9 / 16, '9:16'],
    [21 / 9, '21:9'],
    [32 / 9, '32:9'],
    [32 / 10, '32:10'],
    [3 / 2, '3:2'],
    [2 / 3, '2:3'],
    [4 / 5, '4:5'],
  ];
  for (const [val, label] of presets) {
    if (Math.abs(r - val) / val < 0.03) return label;
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const rw = Math.round(width);
  const rh = Math.round(height);
  const g = gcd(rw, rh);
  const sw = Math.round(rw / g);
  const sh = Math.round(rh / g);
  if (sw <= 64 && sh <= 64) return `${sw}:${sh}`;
  return `${r.toFixed(2)}:1`;
}

/**
 * Evenly distributes `count` projector input slices horizontally across a shared composition canvas
 * with configurable soft-edge overlap percentage (Resolume Arena / MadMapper auto-slice helper).
 */
export function distributeGroupSlicesEvenly(
  count: number,
  overlapPct = 15,
): SharedCanvasSlice[] {
  const n = Math.max(1, Math.round(count));
  if (n === 1) {
    return [
      {
        uMin: 0,
        uMax: 1,
        vMin: 0,
        vMax: 1,
        edgeBlendLeft: 0,
        edgeBlendRight: 0,
        edgeBlendTop: 0,
        edgeBlendBottom: 0,
      },
    ];
  }
  const ovFrac = Math.max(0, Math.min(0.4, overlapPct / 100));
  const sliceW = 1 / (n - (n - 1) * ovFrac);
  const step = sliceW * (1 - ovFrac);
  const blendEdge = round4(ovFrac);

  const out: SharedCanvasSlice[] = [];
  for (let i = 0; i < n; i++) {
    const uMin = round4(Math.max(0, i * step));
    const uMax = round4(i === n - 1 ? 1 : Math.min(1, uMin + sliceW));
    out.push({
      uMin,
      uMax,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: i > 0 ? blendEdge : 0,
      edgeBlendRight: i < n - 1 ? blendEdge : 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    });
  }
  return out;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Exports all project ScreenGroups, ProjectorHead Input Slices, Multi-Point Linear/Bezier Warps,
 * Soft-Edge Blending parameters (Gamma/Power/Luminance/Black Level), and Polygon Masks as a
 * Resolume Arena Advanced Output compatible XML preset.
 */
export function exportResolumeArenaXml(project: {
  name: string;
  groups: Array<{
    id: string;
    name: string;
    blendEnabled: boolean;
    blendGamma?: number;
    blendPower?: number;
    blendLuminance?: number;
    blackLevelPct?: number;
    canvasWidthPx?: number;
    canvasHeightPx?: number;
  }>;
  projectors: Array<{
    id: string;
    name: string;
    groupId: string;
    resX: number;
    resY: number;
    slice?: SharedCanvasSlice;
    cornerPin?: CornerPinWarp;
    outputAdjust?: {
      opacityPct?: number;
      brightnessPct?: number;
      contrastPct?: number;
      gamma?: number;
      blackLevelPct?: number;
      flipH?: boolean;
      flipV?: boolean;
    };
    masks: Array<{
      id: string;
      name: string;
      points: Vec2[];
      invert: boolean;
      featherPct: number;
    }>;
  }>;
}): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<XmlState name="${escapeXml(project.name)} — VeldLux Resolume Arena Output">`,
    '  <versionInfo name="Resolume Arena" majorVersion="7" minorVersion="21" microVersion="0"/>',
    '  <ScreenSetup name="VeldLux Advanced Output">',
    '    <screens>',
  ];

  const groupMap = new Map(project.groups.map((g) => [g.id, g]));

  project.projectors.forEach((head, idx) => {
    const grp = head.groupId ? groupMap.get(head.groupId) : undefined;
    const compW = grp?.canvasWidthPx ?? head.resX;
    const compH = grp?.canvasHeightPx ?? head.resY;
    const sl = head.slice ?? {
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      edgeBlendLeft: 0,
      edgeBlendRight: 0,
      edgeBlendTop: 0,
      edgeBlendBottom: 0,
    };
    const warp = ensureWarpMesh(head.cornerPin);
    const cols = warp.gridCols ?? 2;
    const rows = warp.gridRows ?? 2;
    const pts = warp.meshPoints ?? [];
    const adj = head.outputAdjust ?? {};

    lines.push(`      <Screen name="${escapeXml(head.name)}" uniqueId="vlx-screen-${idx + 1}">`);
    lines.push(`        <Params name="Params">`);
    lines.push(`          <Param name="Width" value="${head.resX}"/>`);
    lines.push(`          <Param name="Height" value="${head.resY}"/>`);
    lines.push(`          <Param name="Opacity" value="${((adj.opacityPct ?? 100) / 100).toFixed(3)}"/>`);
    lines.push(`          <Param name="Brightness" value="${((adj.brightnessPct ?? 100) / 100).toFixed(3)}"/>`);
    lines.push(`          <Param name="Contrast" value="${((adj.contrastPct ?? 100) / 100).toFixed(3)}"/>`);
    lines.push(`          <Param name="Gamma" value="${(adj.gamma ?? 1.0).toFixed(2)}"/>`);
    lines.push(`          <Param name="BlackLevel" value="${((adj.blackLevelPct ?? grp?.blackLevelPct ?? 0) / 100).toFixed(3)}"/>`);
    lines.push(`          <Param name="FlipH" value="${adj.flipH ? '1' : '0'}"/>`);
    lines.push(`          <Param name="FlipV" value="${adj.flipV ? '1' : '0'}"/>`);
    lines.push(`        </Params>`);
    lines.push(`        <layers>`);
    lines.push(`          <Slice name="${escapeXml(head.name)} Slice" uniqueId="vlx-slice-${idx + 1}" enabled="1">`);
    lines.push(`            <InputRect orientation="0">`);
    lines.push(`              <v x="${(sl.uMin * compW).toFixed(1)}" y="${((1 - sl.vMax) * compH).toFixed(1)}"/>`);
    lines.push(`              <v x="${(sl.uMax * compW).toFixed(1)}" y="${((1 - sl.vMax) * compH).toFixed(1)}"/>`);
    lines.push(`              <v x="${(sl.uMax * compW).toFixed(1)}" y="${((1 - sl.vMin) * compH).toFixed(1)}"/>`);
    lines.push(`              <v x="${(sl.uMin * compW).toFixed(1)}" y="${((1 - sl.vMin) * compH).toFixed(1)}"/>`);
    lines.push(`            </InputRect>`);
    lines.push(`            <OutputWarp mode="${warp.mode ?? '4-corner'}" gridCols="${cols}" gridRows="${rows}" enabled="${warp.enabled ? '1' : '0'}">`);
    pts.forEach((pt, pIdx) => {
      const cpAttrs =
        pt.curveMode === 'bezier'
          ? ` cpInU="${(pt.cpIn?.u ?? 0).toFixed(4)}" cpInV="${(pt.cpIn?.v ?? 0).toFixed(4)}" cpOutU="${(pt.cpOut?.u ?? 0).toFixed(4)}" cpOutV="${(pt.cpOut?.v ?? 0).toFixed(4)}"`
          : '';
      lines.push(
        `              <Point index="${pIdx}" x="${(pt.u * head.resX).toFixed(1)}" y="${((1 - pt.v) * head.resY).toFixed(1)}" u="${pt.u.toFixed(4)}" v="${pt.v.toFixed(4)}" curveMode="${pt.curveMode ?? 'linear'}"${cpAttrs}/>`,
      );
    });
    lines.push(`            </OutputWarp>`);
    lines.push(
      `            <SoftEdge enabled="${grp?.blendEnabled ? '1' : '0'}" left="${sl.edgeBlendLeft.toFixed(3)}" right="${sl.edgeBlendRight.toFixed(3)}" top="${sl.edgeBlendTop.toFixed(3)}" bottom="${sl.edgeBlendBottom.toFixed(3)}" gamma="${(grp?.blendGamma ?? 2.2).toFixed(2)}" power="${(grp?.blendPower ?? 2.0).toFixed(2)}" luminance="${(grp?.blendLuminance ?? 0.5).toFixed(2)}"/>`,
    );
    if (head.masks.length > 0) {
      lines.push(`            <PolygonMasks>`);
      head.masks.forEach((m) => {
        lines.push(
          `              <Mask id="${escapeXml(m.id)}" name="${escapeXml(m.name)}" mode="${m.invert ? 'crop' : 'cutout'}" featherPct="${m.featherPct}">`,
        );
        m.points.forEach((p) => {
          lines.push(
            `                <v x="${(p.u * head.resX).toFixed(1)}" y="${((1 - p.v) * head.resY).toFixed(1)}" u="${p.u.toFixed(4)}" v="${p.v.toFixed(4)}"/>`,
          );
        });
        lines.push(`              </Mask>`);
      });
      lines.push(`            </PolygonMasks>`);
    }
    lines.push(`          </Slice>`);
    lines.push(`        </layers>`);
    lines.push(`      </Screen>`);
  });

  lines.push('    </screens>');
  lines.push('  </ScreenSetup>');
  lines.push('</XmlState>');
  return lines.join('\n');
}
