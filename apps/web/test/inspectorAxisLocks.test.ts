/**
 * F-07 slice 2 (Batch 4) — per-axis lockedAxes UI wiring in InspectorPanel.
 *
 * The store already enforces lockedAxes in UPSERT_PROJECTORS (packages/core/src/store.ts).
 * This slice adds the Inspector checkbox surface and verifies the wiring contract:
 *   1. store enforcement: a locked-axis field is not changed by an upsert
 *   2. a lock-toggle upsert (payload shape used in InspectorPanel onChange)
 *      does not disturb other locked-axis values
 *
 * Synthetic fixture (Magic Splash preset) only — no real client data.
 */
import { describe, expect, test } from 'bun:test';
import { ProjectStore, createMagicSplashPreset } from '@veldlux/core';

describe('F-07 slice 2 — per-axis lockedAxes (UI wiring contract)', () => {
  const makeStore = () => {
    const store = new ProjectStore(createMagicSplashPreset());
    const head = store.state.projectors[0];
    return { store, id: head.id };
  };

  test('locked position axis ignores upsert position change (store enforcement)', () => {
    const { store, id } = makeStore();
    const orig = store.state.projectors.find((p) => p.id === id)!.position;
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ id, name: 'x', groupId: 'g', position: orig, lockedAxes: { px: true } }],
    });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ id, name: 'x', groupId: 'g', position: { x: 99, y: 5, z: 99 } }],
    });
    const head = store.state.projectors.find((p) => p.id === id)!;
    expect(head.position.x).toBe(orig.x);
    expect(head.position.y).toBe(5);
    expect(head.position.z).toBe(99);
  });

  test('locked rotation axes ignore pitch/yaw changes, roll free (store enforcement)', () => {
    const { store, id } = makeStore();
    const orig = store.state.projectors.find((p) => p.id === id)!.position;
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ id, name: 'x', groupId: 'g', position: orig, lockedAxes: { rx: true, ry: true } }],
    });
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ id, name: 'x', groupId: 'g', position: orig, pitchDeg: 30, yawDeg: 45, rollDeg: 12 }],
    });
    const head = store.state.projectors.find((p) => p.id === id)!;
    expect(head.pitchDeg).not.toBe(30);
    expect(head.yawDeg).not.toBe(45);
    expect(head.rollDeg).toBe(12);
  });

  test('axis-lock checkbox payload (partial lockedAxes merge) preserves prior axes', () => {
    const { store, id } = makeStore();
    const head0 = store.state.projectors.find((p) => p.id === id)!;
    // First checkbox tick, exactly as InspectorPanel dispatches it:
    // { ...pj, lockedAxes: { ...pj.lockedAxes, px: true } }
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ ...head0, lockedAxes: { ...(head0.lockedAxes ?? {}), px: true } }],
    });
    const head1 = store.state.projectors.find((p) => p.id === id)!;
    expect(head1.lockedAxes?.px).toBe(true);
    // Second tick adds a rotation lock; position lock must survive.
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ ...head1, lockedAxes: { ...(head1.lockedAxes ?? {}), ry: true } }],
    });
    const head2 = store.state.projectors.find((p) => p.id === id)!;
    expect(head2.lockedAxes?.px).toBe(true);
    expect(head2.lockedAxes?.ry).toBe(true);
    // Unchecking merges false, not undefined.
    store.dispatch({
      type: 'UPSERT_PROJECTORS',
      projectors: [{ ...head2, lockedAxes: { ...head2.lockedAxes, px: false } }],
    });
    const head3 = store.state.projectors.find((p) => p.id === id)!;
    expect(head3.lockedAxes?.px).toBe(false);
    expect(head3.lockedAxes?.ry).toBe(true);
  });
});
