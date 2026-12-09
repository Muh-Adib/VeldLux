import { describe, expect, test } from 'bun:test';
import {
  computeAspectRatioLabel,
  createWarpMeshGrid,
  distributeGroupSlicesEvenly,
  exportResolumeArenaXml,
  resolveCanvasAspectRatio,
  sampleWarpSegmentPolyline,
  subdivideWarpMesh,
  toggleWarpPointCurveMode,
  updateWarpMeshPoint,
} from '../src/warpMesh';

describe('Resolume Arena / MadMapper Multi-Point Poly Warp, Bezier Curves & Input Slices', () => {
  test('createWarpMeshGrid 3x2 (2-Wall Corner Fold) creates 6 points and preserves outer corners', () => {
    const warp = createWarpMeshGrid(3, 2, { enabled: true }, 'linear');
    expect(warp.gridCols).toBe(3);
    expect(warp.gridRows).toBe(2);
    expect(warp.meshPoints?.length).toBe(6);
    expect(warp.mode).toBe('mesh-grid');
    // Middle top column point sits at u=0.5, v=1.0 for 2-wall corner crease
    expect(warp.meshPoints![1]!.u).toBeCloseTo(0.5, 3);
    expect(warp.meshPoints![1]!.v).toBeCloseTo(1.0, 3);
  });

  test('subdivideWarpMesh adds columns/rows and toggleWarpPointCurveMode switches per-point Linear <-> Bezier', () => {
    let warp = createWarpMeshGrid(2, 2, { enabled: true }, 'linear');
    warp = subdivideWarpMesh(warp, 'col');
    expect(warp.gridCols).toBe(3);
    expect(warp.meshPoints?.length).toBe(6);

    // Toggle center point (#1) to Bezier curve while leaving others Linear
    warp = toggleWarpPointCurveMode(warp, 1, 'bezier');
    expect(warp.mode).toBe('bezier-mesh');
    expect(warp.meshPoints![1]!.curveMode).toBe('bezier');
    expect(warp.meshPoints![0]!.curveMode).toBe('linear');

    // Drag center point slightly upward to fold across 2 walls
    warp = updateWarpMeshPoint(warp, 1, { v: 0.85, cpOut: { u: 0.18, v: -0.08 } });
    const curvedSeg = sampleWarpSegmentPolyline(warp.meshPoints![1]!, warp.meshPoints![2]!, 10, 'horizontal');
    expect(curvedSeg.length).toBe(11);
    const linearSeg = sampleWarpSegmentPolyline(warp.meshPoints![3]!, warp.meshPoints![4]!, 10, 'horizontal');
    expect(linearSeg.length).toBe(2);
  });

  test('resolveCanvasAspectRatio & computeAspectRatioLabel support all media aspect ratios', () => {
    expect(resolveCanvasAspectRatio('16:9')).toBeCloseTo(16 / 9, 4);
    expect(resolveCanvasAspectRatio('9:16')).toBeCloseTo(9 / 16, 4);
    expect(resolveCanvasAspectRatio('32:9')).toBeCloseTo(32 / 9, 4);
    expect(resolveCanvasAspectRatio('custom', 3840, 1200)).toBeCloseTo(3.2, 4);

    expect(computeAspectRatioLabel(1920, 1080)).toBe('16:9');
    expect(computeAspectRatioLabel(1080, 1920)).toBe('9:16');
    expect(computeAspectRatioLabel(3840, 1200)).toBe('32:10');
    expect(computeAspectRatioLabel(1080, 1080)).toBe('1:1');
  });

  test('distributeGroupSlicesEvenly & exportResolumeArenaXml emit valid Resolume XML with slices, Bezier warp, soft-edge, and polygon masks', () => {
    const slices = distributeGroupSlicesEvenly(3, 18);
    expect(slices.length).toBe(3);
    expect(slices[0]!.edgeBlendLeft).toBe(0);
    expect(slices[0]!.edgeBlendRight).toBeCloseTo(0.18, 3);
    expect(slices[1]!.edgeBlendLeft).toBeCloseTo(0.18, 3);
    expect(slices[2]!.uMax).toBe(1);

    let warp = createWarpMeshGrid(3, 2, { enabled: true }, 'linear');
    warp = toggleWarpPointCurveMode(warp, 1, 'bezier');

    const xml = exportResolumeArenaXml({
      name: 'Universal Stage Event',
      groups: [
        {
          id: 'grp-1',
          name: 'Main Panoramic Wall',
          blendEnabled: true,
          blendGamma: 2.4,
          blendPower: 2.2,
          blendLuminance: 0.55,
          blackLevelPct: 4,
          canvasWidthPx: 5760,
          canvasHeightPx: 1080,
        },
      ],
      projectors: [
        {
          id: 'pj-1',
          name: 'PJ-Left',
          groupId: 'grp-1',
          resX: 1920,
          resY: 1080,
          slice: slices[0],
          cornerPin: warp,
          outputAdjust: { opacityPct: 95, brightnessPct: 105, gamma: 1.1, flipH: true },
          masks: [
            {
              id: 'm1',
              name: 'Pillar Cutout',
              points: [
                { u: 0.4, v: 0.0 },
                { u: 0.6, v: 0.0 },
                { u: 0.6, v: 1.0 },
                { u: 0.4, v: 1.0 },
              ],
              invert: false,
              featherPct: 5,
            },
          ],
        },
      ],
    });

    expect(xml).toContain('<XmlState name="Universal Stage Event — VeldLux Resolume Arena Output">');
    expect(xml).toContain('gridCols="3" gridRows="2"');
    expect(xml).toContain('curveMode="bezier"');
    expect(xml).toContain('gamma="2.40" power="2.20" luminance="0.55"');
    expect(xml).toContain('<PolygonMasks>');
    expect(xml).toContain('name="Pillar Cutout" mode="cutout" featherPct="5"');
  });
});
