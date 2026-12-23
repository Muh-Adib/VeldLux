/**
 * Axis locks vs projection targeting (fix/axis-lock-targeting).
 *
 * Policy: `lockedAxes` holds MANUAL transforms only (gizmo drag, numeric input, nudge).
 *  - source 'manual' (default): every locked axis is held.
 *  - source 'aim': aim/target may overwrite orientation (pitch/yaw/roll, mountMode) as a
 *    consequence of the target; locked position axes are still held (projector does not move).
 *  - source 'agent' (MCP/automation): locks are not applied.
 *  - undo/redo restore snapshots and are never blocked by locks.
 *
 * Synthetic fixture (Magic Splash preset) only.
 */
import { describe, expect, test } from 'bun:test';
import { ProjectStore, createMagicSplashPreset } from '../src/index';

const setup = (lockedAxes: Record<string, boolean>) => {
  const store = new ProjectStore(createMagicSplashPreset());
  const head = store.getState().projectors[0]!;
  store.dispatch({ type: 'UPSERT_PROJECTORS', projectors: [{ ...head, lockedAxes }] });
  return { store, id: head.id, orig: store.getState().projectors[0]! };
};
const get = (store: ProjectStore, id: string) => store.getState().projectors.find((p) => p.id === id)!;

describe('axis locks only hold manual transforms; targeting still works', () => {
  test('Yaw locked, then set target (aim) → yaw/pitch follow target, position unchanged', () => {
    const { store, id, orig } = setup({ ry: true });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      source: 'aim',
      projectors: [{ ...orig, mountMode: 'wall', yawDeg: orig.yawDeg + 37, pitchDeg: -12 }],
    });
    const h = get(store, id);
    expect(h.yawDeg).toBe(orig.yawDeg + 37);
    expect(h.pitchDeg).toBe(-12);
    expect(h.position).toEqual(orig.position);
    expect(h.lockedAxes?.ry).toBe(true);
  });

  test('Pos locked, then aim → orientation applied, locked position axes held', () => {
    const { store, id, orig } = setup({ px: true, py: true, pz: true });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      source: 'aim',
      projectors: [
        {
          ...orig,
          mountMode: 'wall',
          position: { x: orig.position.x + 3, y: orig.position.y + 1, z: orig.position.z - 2 },
          yawDeg: 90,
          pitchDeg: -20,
        },
      ],
    });
    const h = get(store, id);
    expect(h.position).toEqual(orig.position);
    expect(h.yawDeg).toBe(90);
    expect(h.pitchDeg).toBe(-20);
  });

  test('all rotation axes locked, aim still overwrites pitch/yaw/roll', () => {
    const { store, id, orig } = setup({ rx: true, ry: true, rz: true });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      source: 'aim',
      projectors: [{ id, name: orig.name, groupId: orig.groupId, position: orig.position, mountMode: 'wall', yawDeg: 15, pitchDeg: 5, rollDeg: 0 }],
    });
    const h = get(store, id);
    expect([h.yawDeg, h.pitchDeg, h.rollDeg]).toEqual([15, 5, 0]);
  });

  test('manual edit (default source) still holds locked axes (regression)', () => {
    const { store, id, orig } = setup({ px: true, ry: true });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ ...orig, position: { ...orig.position, x: orig.position.x + 5 }, yawDeg: orig.yawDeg + 10 }],
    });
    const h = get(store, id);
    expect(h.position.x).toBe(orig.position.x);
    expect(h.yawDeg).toBe(orig.yawDeg);
  });

  test('agent/MCP source is not blocked by locks', () => {
    const { store, id, orig } = setup({ px: true, ry: true });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      source: 'agent',
      projectors: [{ ...orig, position: { ...orig.position, x: orig.position.x + 5 }, yawDeg: orig.yawDeg + 10 }],
    });
    const h = get(store, id);
    expect(h.position.x).toBe(orig.position.x + 5);
    expect(h.yawDeg).toBe(orig.yawDeg + 10);
  });

  test('undo/redo of a locked-axis aim is not blocked', () => {
    const { store, id, orig } = setup({ ry: true, px: true });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      source: 'aim',
      projectors: [{ ...orig, mountMode: 'wall', yawDeg: orig.yawDeg + 45 }],
    });
    expect(get(store, id).yawDeg).toBe(orig.yawDeg + 45);
    store.undo();
    expect(get(store, id).yawDeg).toBe(orig.yawDeg);
    store.redo();
    expect(get(store, id).yawDeg).toBe(orig.yawDeg + 45);
  });
});
