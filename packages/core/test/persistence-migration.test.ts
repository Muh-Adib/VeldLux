import { describe, expect, test } from 'bun:test';
import {
  createProjectFromPreset,
  CURRENT_SCHEMA_VERSION,
  exportFlxJson,
  importFlxJson,
  ProjectStore,
} from '../src';

describe('D8: Schema v2.1 Migration, Lossless Unknown Field Preservation & Atomic Undo/Redo', () => {
  test('migrates legacy 2.0.x .flx.json without v2.1 fields and preserves unknown fields losslessly across round-trip', () => {
    const legacyVenue = createProjectFromPreset('blank-studio', { startWithoutGroups: true }).venue;
    const legacyFlx: Record<string, unknown> = {
      version: '1.1',
      app: 'FieldLux',
      projectId: 'legacy-20x',
      name: 'Legacy 2.0.4 Venue Show',
      customStudioMetadata: { client: 'Museum Nusantara', ticket: 'VLX-200' },
      vendorPluginBlob: [1, 2, 3],
      objects: {
        pj_1: {
          id: 'pj_1',
          type: 'projector',
          name: 'Legacy Wall PJ',
          position: { x: 4, y: 3, z: 2 },
          rotation: { x: 0, y: 0, z: 0 },
          throwRatio: 0.8,
          selectedProjector: { model: 'Epson EB-L630SU', lumens: 6000 },
        },
      },
      blendGroups: {
        grp_main: { id: 'grp_main', name: 'Main Wall', blendCurve: 'cosine' },
      },
      settings: { ambientLux: 35, customLightingNote: 'Preserved custom setting' },
      veldluxExtensions: {
        displayUnit: 'm',
        schemaVersion: '2.0.4',
        thirdPartyExtensionFlag: { enabled: true, profile: 'd3-net' },
      },
    };

    const migrated = importFlxJson(legacyFlx, legacyVenue);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.projectors.length).toBe(1);
    expect(migrated.avRig).toBeUndefined();
    expect(migrated.sensors).toBeUndefined();
    expect(migrated.rackPosition).toBeUndefined();
    expect(migrated.audienceZones).toBeUndefined();
    expect(migrated.audienceTestPoints).toBeUndefined();
    expect(migrated.electricalConfig).toBeUndefined();

    // Round-trip export must stamp v2.1 AND preserve unknown top-level / settings / extension keys
    const exported = exportFlxJson(migrated);
    expect(exported.customStudioMetadata).toEqual({ client: 'Museum Nusantara', ticket: 'VLX-200' });
    expect(exported.vendorPluginBlob).toEqual([1, 2, 3]);
    expect((exported.settings as Record<string, unknown>).customLightingNote).toBe(
      'Preserved custom setting',
    );
    const ext = exported.veldluxExtensions as Record<string, unknown>;
    expect(ext.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(ext.thirdPartyExtensionFlag).toEqual({ enabled: true, profile: 'd3-net' });

    // Re-importing the v2.1 snapshot keeps unknown fields intact across double round-trip
    const reimported = importFlxJson(exported, legacyVenue);
    const reexported = exportFlxJson(reimported);
    expect(reexported.customStudioMetadata).toEqual({ client: 'Museum Nusantara', ticket: 'VLX-200' });
  });

  test('atomic ProjectStore mutations for avRig, sensors, rackPosition, zones & testPoints support multi-step undo/redo', () => {
    const store = new ProjectStore(createProjectFromPreset('blank-studio', { startWithoutGroups: true }));
    store.dispatch({ type: 'SET_RACK_POSITION', position: { x: 2, y: 1, z: 3 } });
    store.dispatch({
      type: 'UPSERT_SENSORS',
      sensors: [
        {
          id: 's1',
          name: 'LiDAR 1',
          specId: 'hokuyo-ust-10lx',
          position: { x: 4, y: 1.2, z: 4 },
          yawDeg: 0,
          pitchDeg: 0,
          power: true,
          mountMode: 'floor',
        },
      ],
    });
    store.dispatch({ type: 'SET_INFRASTRUCTURE_METHOD', method: 'avoip-sdvoe' });
    store.dispatch({
      type: 'UPSERT_AUDIENCE_ZONES',
      zones: [
        {
          id: 'z1',
          name: 'Floor',
          polygonXZ: [
            { x: 0, z: 0 },
            { x: 6, z: 0 },
            { x: 6, z: 6 },
          ],
        },
      ],
    });
    store.dispatch({
      type: 'UPSERT_TEST_POINTS',
      testPoints: [{ id: 'tp1', name: 'Center', position: { x: 3, y: 1.5, z: 3 } }],
    });

    expect(store.getState().audienceTestPoints?.length).toBe(1);
    store.undo();
    expect(store.getState().audienceTestPoints).toBeUndefined();
    store.undo();
    expect(store.getState().audienceZones).toBeUndefined();
    store.undo();
    expect(store.getState().avRig).toBeUndefined();
    store.undo();
    expect(store.getState().sensors).toBeUndefined();
    store.undo();
    expect(store.getState().rackPosition).toBeUndefined();

    store.redo();
    store.redo();
    store.redo();
    store.redo();
    store.redo();
    expect(store.getState().rackPosition).toEqual({ x: 2, y: 1, z: 3 });
    expect(store.getState().sensors?.length).toBe(1);
    expect(store.getState().avRig?.method).toBe('avoip-sdvoe');
    expect(store.getState().audienceZones?.length).toBe(1);
    expect(store.getState().audienceTestPoints?.length).toBe(1);
  });
});
