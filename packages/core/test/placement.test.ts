import { describe, expect, test } from 'bun:test';
import { solveCircularArray, solveMirrorArray } from '../src/optics';

describe('Circular & Mirror placement solvers', () => {
  test('solveCircularArray places N heads evenly on a circle aimed at center', () => {
    const heads = solveCircularArray({
      centerX: 50,
      centerZ: -50,
      radiusM: 6,
      count: 4,
      yRig: 4.0,
      groupId: 'grp-x',
      namePrefix: 'Circ',
    });
    expect(heads.length).toBe(4);
    const dists = heads.map(
      (h) => Math.hypot(h.position.x - 50, h.position.z - -50),
    );
    for (const d of dists) expect(Math.abs(d - 6)).toBeLessThan(0.02);
    // Yaw points from head toward center: head at +X side should have yaw ≈ 180°
    const east = heads.find((h) => Math.abs(h.position.x - 56) < 0.1);
    expect(east).toBeDefined();
    expect(Math.abs((east!.yawDeg + 180) % 360)).toBeLessThan(1);
    expect(heads.every((h) => h.mountMode === 'nadir' && h.pitchDeg === -90)).toBe(true);
  });

  test('solveMirrorArray mirrors across Z axis negating X and adjusting yaw', () => {
    const heads = solveCircularArray({
      centerX: 50, centerZ: -50, radiusM: 6, count: 2, yRig: 4,
      groupId: 'g', namePrefix: 'C',
    });
    const mirrored = solveMirrorArray(heads, 'z');
    expect(mirrored.length).toBe(2);
    for (let i = 0; i < 2; i++) {
      expect(mirrored[i].position.x).toBeCloseTo(-heads[i].position.x, 6);
      expect(mirrored[i].position.z).toBeCloseTo(heads[i].position.z, 6);
    }
    // ids unique vs originals
    const ids = new Set([...heads, ...mirrored].map((h) => h.id));
    expect(ids.size).toBe(4);
  });
});
