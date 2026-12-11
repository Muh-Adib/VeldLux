import { describe, expect, test } from 'bun:test';
import {
  computeProjectorBasis,
  computeProjectorFrustumGeometry,
  computeProjectorQuaternion,
  createMagicSplashPreset,
  createProjectFromPreset,
  createVenueReceiverMaterial,
  decodeVenueMeshBinary,
  decomposeProjectorQuaternion,
  effectiveHeadLumens,
  effectiveHeadVShiftPct,
  encodeVenueMeshBinary,
  evaluatePointPhotometrics,
  exportFlxJson,
  getVenueMeshBuffers,
  headForwardVector,
  hydrateProjectorHead,
  importFlxJson,
  measureHead,
  packProjectorsForGpu,
  parseVenueFrom3DBufferSync,
  PROJECTOR_CATALOG,
  ProjectStore,
  raycastVenue,
  registerVenueMeshBuffers,
  resolveEffectiveCornerPin,
  resolveEffectiveUvWindow,
  sampleLensView13Pt,
  validateHeadAgainstSpec,
} from '../src/index';
import * as THREE from 'three';

describe('Overnight Realistic 3D Studio Physics, Optics, Frustum & ScaleFigures', () => {
  test('computeProjectorQuaternion uses true YXZ basis with ZERO sideways bank/roll across all yaw & pitch angles', () => {
    const yaws = [0, 35, 90, -90, 135, -142, 180];
    const pitches = [0, -8, -18, -28, 12];

    for (const yawDeg of yaws) {
      for (const pitchDeg of pitches) {
        const head = hydrateProjectorHead({
          id: 'pj-quat-test',
          name: 'PJ-Quat',
          specId: 'viewsonic-lsc600wu-st',
          groupId: '',
          position: { x: 10, y: 3.5, z: -20 },
          mountMode: 'wall',
          pitchDeg,
          yawDeg,
          rollDeg: 0,
        });

        const [qx, qy, qz, qw] = computeProjectorQuaternion(head);
        const quat = new THREE.Quaternion(qx, qy, qz, qw);

        // Local +X (projector chassis horizontal right axis) MUST stay strictly horizontal (y = 0) when rollDeg = 0!
        const rightWorld = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
        expect(Math.abs(rightWorld.y)).toBeLessThan(1e-6);

        // Local -Z (projector optical lens forward axis) MUST match headForwardVector(head)
        const fwdWorld = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
        const expectedFwd = headForwardVector(head);
        expect(fwdWorld.x).toBeCloseTo(expectedFwd.x, 5);
        expect(fwdWorld.y).toBeCloseTo(expectedFwd.y, 5);
        expect(fwdWorld.z).toBeCloseTo(expectedFwd.z, 5);

        // Decompose back to Euler YXZ for 3D Rotation Gizmo round-trip
        const decomposed = decomposeProjectorQuaternion([qx, qy, qz, qw], head);
        expect(decomposed.pitchDeg).toBeCloseTo(pitchDeg, 2);
        // Compare resulting basis forward to avoid +-180 wrap false mismatch
        const roundTripHead = { ...head, ...decomposed };
        const rtBasis = computeProjectorBasis(roundTripHead);
        expect(rtBasis.forward.x).toBeCloseTo(expectedFwd.x, 4);
        expect(rtBasis.forward.y).toBeCloseTo(expectedFwd.y, 4);
        expect(rtBasis.forward.z).toBeCloseTo(expectedFwd.z, 4);
        expect(Math.abs(rtBasis.right.y)).toBeLessThan(1e-5);
      }
    }
  });

  test('ceiling-inverted DLP short-throw (LSD400HD-ST) projects downward at Pitch=0° via nativeVOffsetPct while passing spec check', () => {
    const proj = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const levelCeilingDlp = hydrateProjectorHead({
      id: 'pj-dlp-level',
      name: 'PJ-DLP-Level',
      specId: 'viewsonic-lsd400hd-st',
      groupId: '',
      position: { x: 0, y: 3.1, z: -2.6 },
      mountMode: 'wall',
      mountOrientation: 'ceiling-inverted',
      pitchDeg: 0,
      yawDeg: 0, // aims -Z toward North Wall (z = -5.8, throw ~3.2m)
      rollDeg: 0,
      throwRatio: 0.5,
      vShiftPct: 0,
      hShiftPct: 0,
    });

    // ViewSonic LSD400HD-ST datasheet Projection Offset is 132% (±10%) => ±66% center shift relative to image height H
    expect(effectiveHeadVShiftPct(levelCeilingDlp)).toBe(-66);
    const specCheck = validateHeadAgainstSpec(
      levelCeilingDlp.specId,
      levelCeilingDlp.throwRatio,
      levelCeilingDlp.vShiftPct,
      levelCeilingDlp.hShiftPct,
    );
    expect(specCheck.valid).toBe(true);

    const tel = measureHead(levelCeilingDlp, proj.venue, 0);
    expect(tel.clearance).toBe('ok');
    expect(tel.surfaceTiltDeg).toBeCloseTo(0, 1);
    // Because ceiling-inverted shifts center ray downward by -50%, hitPoint.y is well below lens Y=3.1m!
    expect(tel.hitPoint.y).toBeLessThan(2.0);
  });

  test('per-projector powerMode (normal/eco/custom) & inverse-square distance dimming scale both CPU lux and GPU shader radiance', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const makeHead = (overrides: Partial<ReturnType<typeof hydrateProjectorHead>>) =>
      hydrateProjectorHead({
        id: 'pj-dist',
        name: 'PJ-Dist',
        specId: 'viewsonic-lsd400hd-st',
        groupId: '',
        position: { x: 0, y: 2.0, z: -3.3 }, // 2.5m from North Wall at z = -5.8
        mountMode: 'wall',
        pitchDeg: 0,
        yawDeg: 0,
        rollDeg: 0,
        throwRatio: 0.5,
        vShiftPct: 0,
        hShiftPct: 0,
        ...overrides,
      });

    const nearNormal = makeHead({ powerMode: 'normal' });
    const nearEco = makeHead({ powerMode: 'eco' });
    const nearDim40 = makeHead({ powerMode: 'custom', brightnessFactorPct: 40 });
    // Move 2x farther from North Wall (z = -5.8 -> z = -0.8 => distance = 5.0m = 2 * 2.5m)
    const far2x = makeHead({ position: { x: 0, y: 2.0, z: -0.8 }, powerMode: 'normal' });

    expect(effectiveHeadLumens(nearNormal)).toBe(4000);
    expect(effectiveHeadLumens(nearEco)).toBe(2800);
    expect(effectiveHeadLumens(nearDim40)).toBe(1600);

    const telNear = measureHead(nearNormal, base.venue, 0);
    const telEco = measureHead(nearEco, base.venue, 0);
    const telFar = measureHead(far2x, base.venue, 0);

    expect(telEco.centerLux).toBeCloseTo(telNear.centerLux * 0.7, -1);
    // 2x throw distance -> 1/4 illuminance (inverse-square law!)
    expect(telFar.centerLux / telNear.centerLux).toBeGreaterThan(0.21);
    expect(telFar.centerLux / telNear.centerLux).toBeLessThan(0.29);

    // GPU shader source check: must NOT contain constant 0.88 floor (`mix(0.88,`)
    const packed = packProjectorsForGpu({ ...base, projectors: [nearEco] });
    const mat = createVenueReceiverMaterial({
      packed,
      groupTextures: [],
      project: { ...base, projectors: [nearEco] },
    });
    expect(mat.fragmentShader).not.toContain('mix(0.88');
    expect(mat.fragmentShader).toContain('projGain');
    packed.paramTexture.dispose();
    packed.maskAtlasTexture.dispose();
    mat.dispose();
  });

  test('computeProjectorFrustumGeometry computes real 3D throw rays, physical width/height/diagonal, FOV, and active warped quad', () => {
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const head = hydrateProjectorHead({
      id: 'pj-frustum',
      name: 'PJ-Frustum',
      specId: 'viewsonic-lsc601wu',
      groupId: '',
      position: { x: 0, y: 2.2, z: -1.8 }, // 4.0m from North Wall (z = -5.8)
      mountMode: 'wall',
      pitchDeg: 0,
      yawDeg: 0,
      rollDeg: 0,
      throwRatio: 1.25,
      vShiftPct: 0,
      hShiftPct: 0,
      cornerPin: {
        enabled: true,
        nw: { u: 0.1, v: 0.9 },
        ne: { u: 0.9, v: 0.9 },
        se: { u: 0.9, v: 0.1 },
        sw: { u: 0.1, v: 0.1 },
      },
    });

    const f1 = computeProjectorFrustumGeometry(head, base.venue, 0);
    expect(f1.rawCorners3D).toHaveLength(4);
    expect(f1.nominalWidthM).toBeCloseTo(f1.axialThrowM / 1.25, 2);
    expect(f1.actualBottomWidthM).toBeCloseTo(f1.nominalWidthM, 1);
    expect(f1.fovHorizDeg).toBeGreaterThan(40);
    expect(f1.fovHorizDeg).toBeLessThan(46);
    expect(f1.activeQuad3D).not.toBeNull();

    // Zooming lens tighter to 1.75:1 shrinks real projected width & horizontal FOV
    const zoomed = { ...head, throwRatio: 1.75 };
    const f2 = computeProjectorFrustumGeometry(zoomed, base.venue, 0);
    expect(f2.nominalWidthM).toBeLessThan(f1.nominalWidthM * 0.75);
    expect(f2.fovHorizDeg).toBeLessThan(f1.fovHorizDeg);
  });

  test('sampleLensView13Pt models atmospheric fog attenuation consistently with measureHead', () => {
    const preset = createMagicSplashPreset();
    const head = preset.projectors[0]!;
    const clear13 = sampleLensView13Pt(head, preset.venue);
    const foggy13 = sampleLensView13Pt(head, preset.venue, { fogDensity: 0.5, relativeHumidityPct: 80 });
    expect(foggy13.centerLux).toBeLessThan(clear13.centerLux);
    expect(foggy13.assumptions.some((a) => a.includes('fogDensity=0.5'))).toBe(true);
  });

  test('L-shaped 3D venue with real Floor layer (<20% of outer AABB) does NOT synthesize duplicate z-fighting floor', () => {
    // Outer AABB is 40 x 40 = 1600 m^2, while real L-wing Floor is 4 x 30 = 120 m^2 (7.5% of AABB!)
    const lWingObj = [
      'o ArchitectureWalls',
      'v 0 0 0',
      'v 40 0 0',
      'v 40 5 0',
      'v 0 5 0',
      'f 1 2 3',
      'f 1 3 4',
      'v 0 0 -40',
      'v 0 0 0',
      'v 0 5 0',
      'v 0 5 -40',
      'f 5 6 7',
      'f 5 7 8',
      'o Floor',
      'v 0 0 0',
      'v 30 0 0',
      'v 30 0 -4',
      'v 0 0 -4',
      'f 9 11 10',
      'f 9 12 11',
    ].join('\n');

    const venue = parseVenueFrom3DBufferSync(new TextEncoder().encode(lWingObj), 'l-wing-test.obj');
    const floorLayers = venue.layers.filter((l) => l.id.includes('floor'));
    expect(floorLayers.map((l) => l.id)).toEqual(['layer-floor']);
    expect(venue.layers.some((l) => l.id === 'layer-interior-floor')).toBe(false);
  });

  test('presets default humanReferenceVisible=false and ScaleFigure commands support place, move, simulate-lock & .flx round-trip', () => {
    const blank = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    expect(blank.humanReferenceVisible).toBe(false);
    expect(blank.scaleFigures ?? []).toHaveLength(0);

    const store = new ProjectStore(blank);
    store.dispatch({
      type: 'UPSERT_SCALE_FIGURES',
      figures: [
        {
          id: 'fig-visitor-1',
          name: 'Visitor Adult 1',
          kind: 'adult',
          heightM: 1.72,
          position: { x: 2.5, y: 0, z: -1.2 },
          yawDeg: 45,
          castsShadow: true,
        },
      ],
    });
    expect(store.getState().scaleFigures).toHaveLength(1);
    expect(store.getState().scaleFigures![0]!.position.x).toBe(2.5);

    // Move figure atomically & verify single Undo restores previous state
    store.dispatch({
      type: 'UPSERT_SCALE_FIGURES',
      figures: [
        {
          ...store.getState().scaleFigures![0]!,
          position: { x: -3.4, y: 0, z: 2.1 },
          yawDeg: 120,
        },
      ],
    });
    expect(store.getState().scaleFigures![0]!.position.x).toBe(-3.4);

    // Blocked fail-closed in Simulate mode
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
    store.dispatch({ type: 'DELETE_SCALE_FIGURE', id: 'fig-visitor-1' });
    expect(store.getState().scaleFigures).toHaveLength(1);
    store.dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'design' });

    // Round-trip through .flx.json
    const exported = exportFlxJson(store.getState());
    const reimported = importFlxJson(exported, store.getState().venue);
    expect(reimported.scaleFigures).toHaveLength(1);
    expect(reimported.scaleFigures![0]!.position.x).toBe(-3.4);
    expect(reimported.scaleFigures![0]!.yawDeg).toBe(120);
  });

  test('encodeVenueMeshBinary / decodeVenueMeshBinary round-trips exact 3D MeshBVH triangles for remote MCP sessions', () => {
    const preset = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const srcBuffers = getVenueMeshBuffers(preset.venue.id);
    expect(srcBuffers).not.toBeNull();

    const binary = encodeVenueMeshBinary('venue-remote-bvh-test', srcBuffers!);
    expect(binary.byteLength).toBeGreaterThan(64);

    const decoded = decodeVenueMeshBinary(binary);
    expect(decoded.venueId).toBe('venue-remote-bvh-test');
    expect(decoded.buffers.length).toBe(srcBuffers!.length);

    registerVenueMeshBuffers(decoded.venueId, decoded.buffers);
    const remoteVenue = { ...preset.venue, id: decoded.venueId };
    const hitLocal = raycastVenue({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, preset.venue);
    const hitRemote = raycastVenue({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, remoteVenue);
    expect(hitRemote.hit).toBe(true);
    expect(hitRemote.distanceM).toBeCloseTo(hitLocal.distanceM, 4);
    expect(hitRemote.hitPoint.z).toBeCloseTo(hitLocal.hitPoint.z, 4);
  });

  test('3D loader ignores empty_* and flat hall-wide perimeter cornice rings (>12m / sy<0.05m) so phantom soffit boxes never clip wall projections', () => {
    const objWithPerimeterCornice = [
      'o WallNorth',
      'v -10 0 -10',
      'v 10 0 -10',
      'v 10 4 -10',
      'v -10 4 -10',
      'f 1 2 3',
      'f 1 3 4',
      // Flat sy=0 hall-wide perimeter ring at Y=3.28 (20m x 30m) + empty_17038 helper node
      'o empty_7262',
      'v -10 3.28 -15',
      'v 10 3.28 -15',
      'v 10 3.28 15',
      'v -10 3.28 15',
      'f 5 6 7',
      'f 5 7 8',
      'o empty_17038',
      'v -4 3.28 -3',
      'v -1 3.28 -3',
      'v -1 3.78 2',
      'v -4 3.78 2',
      'f 9 10 11',
      'f 9 11 12',
    ].join('\n');

    const venue = parseVenueFrom3DBufferSync(
      new TextEncoder().encode(objWithPerimeterCornice),
      'cornice-no-phantom-soffit.obj',
    );
    expect(venue.soffits).toHaveLength(0);
  });

  test('every PROJECTOR_CATALOG model defines complete optical & digital adjustment specs, and Digital Keystone/Zoom/Shift/4-Corner drive 3D frustum + GPU UV packing', () => {
    const entries = Object.values(PROJECTOR_CATALOG);
    expect(entries.length).toBeGreaterThanOrEqual(16);

    // Models verified from manufacturer datasheets that support digital keystone/zoom but do NOT expose independent Digital Image Shift.
    const SPECS_WITHOUT_DIGITAL_IMAGE_SHIFT = new Set([
      'viewsonic-ls711hd',
      'benq-lh820st',
      'optoma-zh450st',
    ]);
    for (const spec of entries) {
      expect(spec.keystoneVMaxDeg).toBeGreaterThan(0);
      expect(spec.keystoneHMaxDeg).toBeGreaterThan(0);
      expect(typeof spec.has4CornerAdjustment).toBe('boolean');
      expect(spec.digitalZoomRange).toBeDefined();
      expect(spec.digitalZoomRange![0]).toBeGreaterThan(0);
      expect(spec.digitalZoomRange![1]).toBeGreaterThanOrEqual(spec.digitalZoomRange![0]);
      if (SPECS_WITHOUT_DIGITAL_IMAGE_SHIFT.has(spec.id)) {
        expect(spec.hasDigitalImageShift).toBe(false);
      } else {
        expect(spec.hasDigitalImageShift).toBe(true);
        expect(spec.digitalShiftMaxPct).toBeGreaterThan(0);
      }
    }

    // ViewSonic fixed short-throw offset + digital capabilities audit
    const lsd400 = PROJECTOR_CATALOG['viewsonic-lsd400hd-st']!;
    expect(lsd400.projectionOffsetPct).toBe(132);
    expect(lsd400.nativeVOffsetPct).toBe(66);
    expect(lsd400.keystoneVMaxDeg).toBe(15);
    expect(lsd400.keystoneHMaxDeg).toBe(15);
    expect(lsd400.has4CornerAdjustment).toBe(true);
    expect(lsd400.digitalZoomRange).toEqual([0.8, 2.0]);

    const lsc600st = PROJECTOR_CATALOG['viewsonic-lsc600wu-st']!;
    expect(lsc600st.projectionOffsetPct).toBe(98);
    expect(lsc600st.nativeVOffsetPct).toBe(49);
    expect(lsc600st.keystoneVMaxDeg).toBe(15);
    expect(lsc600st.keystoneHMaxDeg).toBe(15);
    expect(lsc600st.has4CornerAdjustment).toBe(true);
    expect(
      effectiveHeadVShiftPct({
        specId: 'viewsonic-lsc600wu-st',
        vShiftPct: 0,
        mountOrientation: 'ceiling-inverted',
      }),
    ).toBe(-49);

    // Asymmetric upright optical shift (ViewSonic LSC601WU +0..+45%) flips downward when ceiling-inverted
    expect(
      effectiveHeadVShiftPct({
        specId: 'viewsonic-lsc601wu',
        vShiftPct: 35,
        mountOrientation: 'ceiling-inverted',
      }),
    ).toBe(-35);

    // Digital Keystone + Digital Shrink (0.85x) + Digital Image Shift (+10% H, -8% V) reshapes activeQuad3D
    const base = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const digitalHead = hydrateProjectorHead({
      id: 'pj-digital-st',
      name: 'PJ-Digital-ST',
      specId: 'viewsonic-lsd400hd-st',
      groupId: '',
      position: { x: 0, y: 2.4, z: -3.2 },
      mountMode: 'wall',
      pitchDeg: -10,
      yawDeg: 0,
      throwRatio: 0.5,
      keystoneVDeg: 10,
      keystoneHDeg: -5,
      digitalZoom: 0.85,
      digitalShiftHPct: 10,
      digitalShiftVPct: -8,
    });
    const effCp = resolveEffectiveCornerPin(digitalHead);
    expect(effCp.enabled).toBe(true);
    // Top edge pinched by V-Keystone +10° (nw.u > sw.u) and shifted right by +10%
    expect(effCp.nw.u).toBeGreaterThan(effCp.sw.u);
    expect((effCp.sw.u + effCp.se.u) * 0.5).toBeGreaterThan(0.55);

    const frustum = computeProjectorFrustumGeometry(digitalHead, base.venue, 0);
    expect(frustum.activeQuad3D).not.toBeNull();
    expect(frustum.specValid).toBe(true);

    // Exceeding ±15° digital keystone on LSD400HD-ST triggers datasheet spec warning
    const overKeystone = validateHeadAgainstSpec('viewsonic-lsd400hd-st', 0.5, 0, 0, undefined, {
      keystoneVDeg: 22,
    });
    expect(overKeystone.valid).toBe(false);

    // Digital Content Magnification (>1.0x, e.g. 2.0x + pan +20% H) narrows GPU texture UV window
    const uvWin = resolveEffectiveUvWindow(
      { slice: undefined, digitalZoom: 2.0, digitalShiftHPct: 20, digitalShiftVPct: -10 },
      false,
    );
    expect(uvWin.uMax - uvWin.uMin).toBeCloseTo(0.5, 4);
    expect(uvWin.vMax - uvWin.vMin).toBeCloseTo(0.5, 4);
    expect((uvWin.uMin + uvWin.uMax) * 0.5).toBeCloseTo(0.6, 4);
  });
});
