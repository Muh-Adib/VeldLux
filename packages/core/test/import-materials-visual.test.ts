import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  createVenueReceiverMaterial,
  getVenueMeshBuffers,
  measureHead,
  packProjectorsForGpu,
  parseVenueFrom3DBufferSync,
  ProjectStore,
  updateVenueReceiverUniforms,
} from '../src/index';

describe('Wave 1 — 3D Import Material Extraction, UV Preservation & 3-Mode Studio Visual Lighting', () => {
  test('OBJ import extracts UV coordinates, valid normals, and lifts pitch-black textureless material to readable fallback #cbd5e1', () => {
    const objWithUvs = [
      'mtllib test.mtl',
      'o RoomWall',
      'v -5 0 -5',
      'v 5 0 -5',
      'v 5 4 -5',
      'v -5 4 -5',
      'vt 0 0',
      'vt 1 0',
      'vt 1 1',
      'vt 0 1',
      'f 1/1 2/2 3/3',
      'f 1/1 3/3 4/4',
    ].join('\n');

    const bytes = new TextEncoder().encode(objWithUvs);
    const venue = parseVenueFrom3DBufferSync(bytes, 'black-room.obj', {
      venueId: 'venue-black-obj',
      forceScale: 1,
    });

    const layer = venue.layers.find((l) => l.name.includes('RoomWall'));
    expect(layer).toBeDefined();
    const buffers = getVenueMeshBuffers(venue.id);
    expect(buffers).not.toBeNull();
    const buf = buffers!.find((b) => b.layerId === layer!.id);
    expect(buf).toBeDefined();

    // UV attribute preserved with 2 floats per vertex
    expect(buf!.uvs).toBeInstanceOf(Float32Array);
    expect(buf!.uvs!.length).toBe((buf!.positions.length / 3) * 2);

    // Valid non-zero normals present
    expect(buf!.normals).toBeInstanceOf(Float32Array);
    expect(buf!.normals.length).toBe(buf!.positions.length);
    let maxNormalLenSq = 0;
    for (let i = 0; i < buf!.normals.length; i += 3) {
      const lenSq =
        buf!.normals[i] * buf!.normals[i] +
        buf!.normals[i + 1] * buf!.normals[i + 1] +
        buf!.normals[i + 2] * buf!.normals[i + 2];
      if (lenSq > maxNormalLenSq) maxNormalLenSq = lenSq;
    }
    expect(maxNormalLenSq).toBeGreaterThan(0.5);

    // Source material albedo is never collapsed to black
    expect(buf!.sourceMaterial).toBeDefined();
    expect(buf!.sourceMaterial!.baseColorHex).not.toBe('#000000');
  });

  test('createVenueReceiverMaterial exposes uVisualMode & uViewportBrightness cleanly separated from physical ambientLux', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: false }));
    store.dispatch({
      type: 'ADD_PROJECTOR',
      projectors: [
        {
          id: 'pj-visual-test',
          name: 'Floor Test Head',
          position: { x: 0, y: 3.5, z: 0 },
          mountMode: 'nadir',
          pitchDeg: -90,
          yawDeg: 0,
          rollDeg: 0,
          lumens: 10000,
        },
      ],
    });
    const project = store.getState();
    const packed = packProjectorsForGpu(project);

    const matStudio = createVenueReceiverMaterial({
      packed,
      groupTextures: [],
      project,
      visualMode: 'studio',
      viewportBrightness: 1.2,
      sourceColorHex: '#e2e8f0',
    });
    expect(matStudio.uniforms.uVisualMode.value).toBe(0);
    expect(matStudio.uniforms.uViewportBrightness.value).toBeCloseTo(1.2, 4);
    expect(matStudio.uniforms.uSourceAlbedoColor.value.getHexString()).toBe('e2e8f0');

    // Updating visualMode to 'original' and 'simulation' updates uniforms without mutating physical ambientLux
    const beforeAmbient = project.ambientLux;
    expect(project.projectors[0]).toBeDefined();
    const headBefore = measureHead(project.projectors[0]!, project.venue, project.ambientLux, {
      fogDensity: project.fogDensity ?? 0,
    });
    expect(headBefore.centerLux).toBeGreaterThan(0);

    updateVenueReceiverUniforms(matStudio, packed, project, [], null, {
      visualMode: 'original',
      viewportBrightness: 1.5,
      sourceColorHex: '#94a3b8',
    });
    expect(matStudio.uniforms.uVisualMode.value).toBe(1);
    expect(matStudio.uniforms.uViewportBrightness.value).toBeCloseTo(1.5, 4);
    expect(matStudio.uniforms.uSourceAlbedoColor.value.getHexString()).toBe('94a3b8');

    updateVenueReceiverUniforms(matStudio, packed, project, [], null, {
      visualMode: 'simulation',
    });
    expect(matStudio.uniforms.uVisualMode.value).toBe(2);
    expect(project.ambientLux).toBe(beforeAmbient);

    const headAfter = measureHead(project.projectors[0]!, project.venue, project.ambientLux, {
      fogDensity: project.fogDensity ?? 0,
    });
    expect(headAfter.centerLux).toBeCloseTo(headBefore.centerLux, 5);
  });
});
