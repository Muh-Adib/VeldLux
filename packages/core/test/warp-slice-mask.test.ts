import { describe, expect, it } from 'bun:test';
import {
  applyHomographyUV,
  createProjectFromPreset,
  detectSurfacesAndSlices,
  hydrateProjectorHead,
  MASK_TILE_PX,
  packProjectorsForGpu,
  ProjectStore,
  solveInverseHomography,
  solveWallRectCornerPin,
} from '../src';

describe('3D projection mapping homography morphing, viewer-order slicing & hi-res masks', () => {
  it('orders SharedCanvas UV slices strictly left-to-right from viewer perspective on +Z (South) walls', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const heads = [-5, -1.5, 1.5, 5].map((x, idx) =>
      hydrateProjectorHead({
        id: `ws-${idx + 1}`,
        name: `WS-${idx + 1}`,
        specId: 'viewsonic-lsd400hd-st',
        groupId: 'grp-south',
        mountMode: 'wall',
        position: { x, y: 3.2, z: -3.2 },
        pitchDeg: -20,
        yawDeg: 0,
        throwRatio: 0.5,
      }),
    );
    const groups = [
      {
        id: 'grp-south',
        name: 'South Wall',
        orientation: 'wall-left' as const,
        color: '#f59e0b',
        blendEnabled: true,
        blendCurve: 's-curve' as const,
        mediaMode: 'calibration-1to1' as const,
        fitMode: 'stretch' as const,
      },
    ];
    const res = detectSurfacesAndSlices(groups, heads, base.venue);
    const uMins = res.projectors.map((p) => p.slice?.uMin ?? 0);
    expect(uMins[0]).toBeLessThan(uMins[1]!);
    expect(uMins[1]).toBeLessThan(uMins[2]!);
    expect(uMins[2]).toBeLessThan(uMins[3]!);
    expect(res.projectors[0]!.slice?.edgeBlendLeft).toBe(0);
    expect(res.projectors[0]!.slice?.edgeBlendRight).toBeGreaterThan(0);
    expect(res.projectors[3]!.slice?.edgeBlendRight).toBe(0);
  });

  it('solves exact 3D-to-raster CornerPinWarp homography for tilted 0%-shift short-throw wall heads', () => {
    const head = hydrateProjectorHead({
      id: 'st-1',
      name: 'ST-1',
      specId: 'viewsonic-lsc600wu-st',
      groupId: 'g1',
      mountMode: 'wall',
      position: { x: 0, y: 3.12, z: -3.0 },
      pitchDeg: -22,
      yawDeg: 0,
      throwRatio: 0.44,
    });
    const rect3D = {
      sw: { x: -2.4, y: 0.4, z: -6.0 },
      se: { x: 2.4, y: 0.4, z: -6.0 },
      ne: { x: 2.4, y: 2.90, z: -6.0 },
      nw: { x: -2.4, y: 2.90, z: -6.0 },
    };
    const { cornerPin, inFrustum } = solveWallRectCornerPin(head, rect3D);
    expect(inFrustum).toBe(true);
    expect(cornerPin.enabled).toBe(true);
    const invH = solveInverseHomography(cornerPin);
    const swMapped = applyHomographyUV(invH, cornerPin.sw.u, cornerPin.sw.v);
    const neMapped = applyHomographyUV(invH, cornerPin.ne.u, cornerPin.ne.v);
    expect(swMapped.u).toBeCloseTo(0, 3);
    expect(swMapped.v).toBeCloseTo(0, 3);
    expect(neMapped.u).toBeCloseTo(1, 3);
    expect(neMapped.v).toBeCloseTo(1, 3);
  });

  it('hydrates projector catalog fields on REPLACE_PROJECT and packs 128x128 mask tiles', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const store = new ProjectStore(base);
    store.dispatch({
      type: 'REPLACE_PROJECT',
      project: {
        ...base,
        projectors: [
          {
            id: 'raw-1',
            name: 'Raw-1',
            specId: 'viewsonic-lsd400hd-st',
            groupId: '',
            mountMode: 'wall',
            position: { x: 0, y: 3, z: 0 },
            pitchDeg: -15,
            yawDeg: 0,
            throwRatio: 0.5,
            vShiftPct: 0,
            hShiftPct: 0,
            power: true,
            masks: [
              {
                id: 'm1',
                name: 'Cutout',
                points: [
                  { u: 0.4, v: 0.2 },
                  { u: 0.6, v: 0.2 },
                  { u: 0.6, v: 0.8 },
                  { u: 0.4, v: 0.8 },
                ],
                invert: false,
                featherPct: 2,
              },
            ],
          } as any,
        ],
      },
    });
    const hydrated = store.getState().projectors[0]!;
    expect(hydrated.lumens).toBe(4000);
    expect(hydrated.resX).toBe(1920);
    expect(hydrated.resY).toBe(1080);

    expect(MASK_TILE_PX).toBe(128);
    const packed = packProjectorsForGpu(store.getState());
    expect(packed.maskAtlasTexture.image.width).toBe(1024);
    expect(packed.maskAtlasTexture.image.height).toBe(1024);
  });
});
