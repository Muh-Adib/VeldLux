import React, { useRef, useMemo } from 'react';
import { TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import type { ProjectorHead, StageFixture, VeldLuxProject } from '@veldlux/core';

/**
 * ProjectionGizmo — 3-axis drag gizmo for the selected projector/fixture.
 *
 * Research basis: docs/research/TRANSFORMCONTROLS-COMMENT-STORE.md
 * - Commit-on-release: snapshot `before` on mouseDown, dispatch ONE atomic
 *   UPSERT_PROJECTORS / UPSERT_FIXTURES command on mouseUp (never per-frame).
 * - Nadir-mount projectors: translate X/Z only (Y via truss snap); wall-mount:
 *   full translate. Locked projectors are not draggable.
 * - Snap: 0.1 m translation, 5° rotation. Diff before/after to skip no-ops.
 */

interface Snap {
  p: [number, number, number];
}

const same = (a: Snap, b: Snap) =>
  a.p[0] === b.p[0] && a.p[1] === b.p[1] && a.p[2] === b.p[2];

const ProjectionGizmo: React.FC<{
  project: VeldLuxProject;
  selectedId: string | null;
  gridSnapM?: number;
  onUpdateProjector: (head: Partial<ProjectorHead> & { id: string }) => void;
  onUpdateFixture: (fixture: Partial<StageFixture> & { id: string }) => void;
}> = ({ project, selectedId, gridSnapM = 0.1, onUpdateProjector, onUpdateFixture }) => {
  const before = useRef<Snap | null>(null);
  const projRef = useRef<THREE.Object3D>(null!);
  const fixRef = useRef<THREE.Object3D>(null!);

  const projector = useMemo(
    () => project.projectors.find((p) => p.id === selectedId) ?? null,
    [project.projectors, selectedId],
  );
  const fixture = useMemo(
    () => project.fixtures.find((f) => f.id === selectedId) ?? null,
    [project.fixtures, selectedId],
  );

  if (projector) {
    const locked = projector.locked === true || projector.lockedAxes != null;
    if (locked) return null;
    return (
      <TransformControls
        object={projRef}
        mode="translate"
        size={1.4}
        translationSnap={gridSnapM > 0 ? gridSnapM : null}
        showY={projector.mountMode !== 'nadir'}
        showZ={true}
        onMouseDown={() => {
          before.current = { p: [projector.position.x, projector.position.y, projector.position.z] };
        }}
        onMouseUp={() => {
          const b = before.current;
          const o = projRef.current;
          if (!b || !o) return;
          const to: Snap = { p: [o.position.x, o.position.y, o.position.z] };
          if (!same(b, to)) {
            onUpdateProjector({
              id: projector.id,
              position: { x: to.p[0], y: to.p[1], z: to.p[2] },
            });
          }
        }}
      >
        <object3D
          ref={projRef}
          position={[projector.position.x, projector.position.y, projector.position.z]}
        />
      </TransformControls>
    );
  }

  if (fixture) {
    return (
      <TransformControls
        object={fixRef}
        mode="translate"
        size={1.4}
        translationSnap={gridSnapM > 0 ? gridSnapM : null}
        onMouseDown={() => {
          before.current = { p: [fixture.position.x, fixture.position.y, fixture.position.z] };
        }}
        onMouseUp={() => {
          const b = before.current;
          const o = fixRef.current;
          if (!b || !o) return;
          const to: Snap = { p: [o.position.x, o.position.y, o.position.z] };
          if (!same(b, to)) {
            onUpdateFixture({
              id: fixture.id,
              position: { x: to.p[0], y: to.p[1], z: to.p[2] },
            });
          }
        }}
      >
        <object3D
          ref={fixRef}
          position={[fixture.position.x, fixture.position.y, fixture.position.z]}
        />
      </TransformControls>
    );
  }

  return null;
};

export default ProjectionGizmo;
