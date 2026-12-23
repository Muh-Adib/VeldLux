import React, { useEffect, useMemo, useRef } from 'react';
import { TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  computeProjectorQuaternion,
  decomposeProjectorQuaternion,
  effectiveHeadVShiftPct,
  measureHead,
  resolveRackPosition,
  type ProjectorEditSource,
  type ProjectorHead,
  type ScaleFigure,
  type StageFixture,
  type Vec3,
  type VeldLuxProject,
} from '@veldlux/core';

export type GizmoTransformMode = 'translate' | 'rotate' | 'aim';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

function solveAimAnglesToTarget(
  head: ProjectorHead,
  target: Vec3,
): { mountMode: 'wall' | 'nadir'; pitchDeg: number; yawDeg: number } {
  const dx = target.x - head.position.x;
  const dy = target.y - head.position.y;
  const dz = target.z - head.position.z;
  const horiz = Math.hypot(dx, dz);

  // Near-vertical straight down -> clean gimbal-lock-free nadir
  if (horiz < 0.08 && dy < -0.2) {
    return { mountMode: 'nadir', pitchDeg: -90, yawDeg: head.yawDeg };
  }

  // Forward optical axis = (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
  const yawDeg = Math.round(Math.atan2(-dx, -dz) * RAD2DEG * 10) / 10;
  const tr = Math.max(0.15, head.throwRatio);
  const aspect = Math.max(0.25, head.resX / Math.max(1, head.resY));
  const sv = effectiveHeadVShiftPct(head) / 100;
  const rayElevRad = Math.atan2(dy, Math.max(0.05, horiz));
  const shiftElevRad = Math.atan(sv / (tr * aspect));
  const pitchDeg = Math.max(
    -89,
    Math.min(89, Math.round((rayElevRad - shiftElevRad) * RAD2DEG * 10) / 10),
  );

  return { mountMode: 'wall', pitchDeg, yawDeg };
}

/**
 * ProjectionGizmo — 3D Translate (`G`), True-YXZ Rotate (`R`), and Surface Aim Target (`T`) gizmo
 * for Projectors, Stage Fixtures, and Placeable Human Scale Figures.
 *
 * - Live 60 FPS visual preview (`onPreviewProjector`) during drag so projector chassis, frustum lines,
 *   and GPU projection light respond instantaneously.
 * - Commit-on-release (`onMouseUp`): dispatches ONE atomic store command per drag so `Ctrl+Z` stays single-step.
 * - Respects per-axis `lockedAxes` individually (`px/py/pz`, `rx/ry/rz`) in Translate/Rotate instead of hiding
 *   the gizmo. Aim (`T`) is targeting, not a manual transform: it ignores orientation locks (commits with
 *   `source: 'aim'`), and the store still holds locked position axes.
 */
const ProjectionGizmo: React.FC<{
  project: VeldLuxProject;
  selectedId: string | null;
  gizmoMode?: GizmoTransformMode;
  gridSnapM?: number;
  onPreviewProjector?: (head: ProjectorHead | null) => void;
  onUpdateProjector: (
    head: Partial<ProjectorHead> & { id: string },
    opts?: { source?: ProjectorEditSource },
  ) => void;
  onUpdateFixture: (fixture: Partial<StageFixture> & { id: string }) => void;
  onUpdateScaleFigure?: (figure: ScaleFigure) => void;
  onUpdateRackPosition?: (position: Vec3) => void;
  onDraggingChange?: (dragging: boolean) => void;
}> = ({
  project,
  selectedId,
  gizmoMode = 'translate',
  gridSnapM = 0.25,
  onPreviewProjector,
  onUpdateProjector,
  onUpdateFixture,
  onUpdateScaleFigure,
  onUpdateRackPosition,
  onDraggingChange,
}) => {
  const isDraggingRef = useRef(false);
  const objRef = useRef<THREE.Object3D>(null!);
  const pendingPatchRef = useRef<Partial<ProjectorHead> | null>(null);
  const startVecRef = useRef<[number, number, number] | null>(null);

  const projector = useMemo(
    () => project.projectors.find((p) => p.id === selectedId) ?? null,
    [project.projectors, selectedId],
  );
  const fixture = useMemo(
    () => project.fixtures.find((f) => f.id === selectedId) ?? null,
    [project.fixtures, selectedId],
  );
  const scaleFigure = useMemo(
    () => (project.scaleFigures ?? []).find((s) => s.id === selectedId) ?? null,
    [project.scaleFigures, selectedId],
  );
  const isRackSelected = selectedId === '__av_rack__';
  const rackPosition = useMemo(
    () => (isRackSelected ? resolveRackPosition(project) : null),
    [isRackSelected, project],
  );

  const aimHitPoint = useMemo(() => {
    if (!projector || gizmoMode !== 'aim') return null;
    return measureHead(projector, project.venue, project.ambientLux).hitPoint;
  }, [projector, gizmoMode, project.venue, project.ambientLux]);

  // Keep proxy Object3D synchronized with authoritative state whenever not actively dragging
  useEffect(() => {
    if (isDraggingRef.current || !objRef.current) return;
    const o = objRef.current;

    if (projector) {
      if (gizmoMode === 'aim' && aimHitPoint) {
        o.position.set(aimHitPoint.x, aimHitPoint.y, aimHitPoint.z);
        o.quaternion.identity();
      } else {
        o.position.set(projector.position.x, projector.position.y, projector.position.z);
        const [qx, qy, qz, qw] = computeProjectorQuaternion(projector);
        o.quaternion.set(qx, qy, qz, qw);
      }
      o.updateMatrixWorld();
      return;
    }

    if (fixture) {
      const pt = gizmoMode === 'aim' ? fixture.target : fixture.position;
      o.position.set(pt.x, pt.y, pt.z);
      o.quaternion.identity();
      o.updateMatrixWorld();
      return;
    }

    if (scaleFigure) {
      o.position.set(scaleFigure.position.x, scaleFigure.position.y, scaleFigure.position.z);
      o.quaternion.setFromEuler(new THREE.Euler(0, scaleFigure.yawDeg * DEG2RAD, 0, 'YXZ'));
      o.updateMatrixWorld();
      return;
    }

    if (rackPosition) {
      o.position.set(rackPosition.x, rackPosition.y, rackPosition.z);
      o.quaternion.identity();
      o.updateMatrixWorld();
    }
  }, [projector, fixture, scaleFigure, rackPosition, gizmoMode, aimHitPoint]);

  useEffect(() => {
    return () => {
      onPreviewProjector?.(null);
      onDraggingChange?.(false);
    };
  }, [selectedId, gizmoMode, onPreviewProjector, onDraggingChange]);

  /* ==========================================================================
   * 1. Projector Gizmo (Translate / Rotate YXZ / Surface Aim Target)
   * ======================================================================== */
  if (projector) {
    const la = projector.lockedAxes;

    // Aim is targeting, not a manual transform: `locked` / `lockedAxes` only hold manual
    // moves, so aim stays available and overwrites orientation as a consequence of the
    // target. Position is never changed here (store also holds locked position axes).
    if (gizmoMode === 'aim') {
      const targetPt = aimHitPoint ?? projector.position;
      return (
        <>
          <object3D ref={objRef} position={[targetPt.x, targetPt.y, targetPt.z]} />
          <TransformControls
            object={objRef}
            mode="translate"
            size={1.05}
            translationSnap={gridSnapM > 0 ? Math.min(0.1, gridSnapM) : null}
            onMouseDown={() => {
              isDraggingRef.current = true;
              pendingPatchRef.current = null;
              onDraggingChange?.(true);
            }}
            onObjectChange={() => {
              const o = objRef.current;
              if (!o || !isDraggingRef.current) return;
              const solved = solveAimAnglesToTarget(projector, {
                x: o.position.x,
                y: o.position.y,
                z: o.position.z,
              });
              const patch: Partial<ProjectorHead> = {
                mountMode: solved.mountMode,
                pitchDeg: solved.pitchDeg,
                yawDeg: solved.yawDeg,
              };
              pendingPatchRef.current = patch;
              onPreviewProjector?.({ ...projector, ...patch });
            }}
            onMouseUp={() => {
              isDraggingRef.current = false;
              onDraggingChange?.(false);
              onPreviewProjector?.(null);
              const patch = pendingPatchRef.current;
              pendingPatchRef.current = null;
              if (patch) {
                onUpdateProjector({ id: projector.id, ...patch }, { source: 'aim' });
              }
            }}
          />
        </>
      );
    }

    if (projector.locked === true) return null;

    if (gizmoMode === 'rotate') {
      if (la?.rx && la?.ry && la?.rz) return null;
      return (
        <>
          <object3D
            ref={objRef}
            position={[projector.position.x, projector.position.y, projector.position.z]}
          />
          <TransformControls
            object={objRef}
            mode="rotate"
            space="local"
            size={1.15}
            rotationSnap={gridSnapM > 0 ? 5 * DEG2RAD : null}
            showX={!la?.rx}
            showY={!la?.ry}
            showZ={!la?.rz}
            onMouseDown={() => {
              isDraggingRef.current = true;
              pendingPatchRef.current = null;
              onDraggingChange?.(true);
            }}
            onObjectChange={() => {
              const o = objRef.current;
              if (!o || !isDraggingRef.current) return;
              const dec = decomposeProjectorQuaternion(
                [o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w],
                projector,
              );
              const patch: Partial<ProjectorHead> = {
                mountMode: la?.rx && projector.mountMode === 'nadir' ? 'nadir' : dec.mountMode,
                pitchDeg: la?.rx ? projector.pitchDeg : dec.pitchDeg,
                yawDeg: la?.ry ? projector.yawDeg : dec.yawDeg,
                rollDeg: la?.rz ? projector.rollDeg : dec.rollDeg,
              };
              pendingPatchRef.current = patch;
              onPreviewProjector?.({ ...projector, ...patch });
            }}
            onMouseUp={() => {
              isDraggingRef.current = false;
              onDraggingChange?.(false);
              onPreviewProjector?.(null);
              const patch = pendingPatchRef.current;
              pendingPatchRef.current = null;
              if (
                patch &&
                (patch.pitchDeg !== projector.pitchDeg ||
                  patch.yawDeg !== projector.yawDeg ||
                  patch.rollDeg !== projector.rollDeg ||
                  patch.mountMode !== projector.mountMode)
              ) {
                onUpdateProjector({ id: projector.id, ...patch });
              }
            }}
          />
        </>
      );
    }

    // Default: Translate (X/Y/Z) respecting individual axis locks
    if (la?.px && la?.py && la?.pz) return null;
    return (
      <>
        <object3D
          ref={objRef}
          position={[projector.position.x, projector.position.y, projector.position.z]}
        />
        <TransformControls
          object={objRef}
          mode="translate"
          space="world"
          size={1.2}
          translationSnap={gridSnapM > 0 ? gridSnapM : null}
          showX={!la?.px}
          showY={!la?.py}
          showZ={!la?.pz}
          onMouseDown={() => {
            isDraggingRef.current = true;
            pendingPatchRef.current = null;
            startVecRef.current = [projector.position.x, projector.position.y, projector.position.z];
            onDraggingChange?.(true);
          }}
          onObjectChange={() => {
            const o = objRef.current;
            if (!o || !isDraggingRef.current) return;
            const nextPos: Vec3 = {
              x: la?.px ? projector.position.x : Math.round(o.position.x * 1000) / 1000,
              y: la?.py ? projector.position.y : Math.round(o.position.y * 1000) / 1000,
              z: la?.pz ? projector.position.z : Math.round(o.position.z * 1000) / 1000,
            };
            pendingPatchRef.current = { position: nextPos };
            onPreviewProjector?.({ ...projector, position: nextPos });
          }}
          onMouseUp={() => {
            isDraggingRef.current = false;
            onDraggingChange?.(false);
            onPreviewProjector?.(null);
            const patch = pendingPatchRef.current;
            const start = startVecRef.current;
            pendingPatchRef.current = null;
            if (
              patch?.position &&
              (!start ||
                patch.position.x !== start[0] ||
                patch.position.y !== start[1] ||
                patch.position.z !== start[2])
            ) {
              onUpdateProjector({ id: projector.id, position: patch.position });
            }
          }}
        />
      </>
    );
  }

  /* ==========================================================================
   * 2. Stage Fixture Gizmo (Translate Mount or Aim Target)
   * ======================================================================== */
  if (fixture) {
    const isAim = gizmoMode === 'aim';
    const curPt = isAim ? fixture.target : fixture.position;
    return (
      <>
        <object3D ref={objRef} position={[curPt.x, curPt.y, curPt.z]} />
        <TransformControls
          object={objRef}
          mode="translate"
          size={1.15}
          translationSnap={gridSnapM > 0 ? gridSnapM : null}
          onMouseDown={() => {
            isDraggingRef.current = true;
            startVecRef.current = [curPt.x, curPt.y, curPt.z];
            onDraggingChange?.(true);
          }}
          onMouseUp={() => {
            isDraggingRef.current = false;
            onDraggingChange?.(false);
            const o = objRef.current;
            const start = startVecRef.current;
            if (!o || !start) return;
            const nx = Math.round(o.position.x * 1000) / 1000;
            const ny = Math.round(o.position.y * 1000) / 1000;
            const nz = Math.round(o.position.z * 1000) / 1000;
            if (nx !== start[0] || ny !== start[1] || nz !== start[2]) {
              onUpdateFixture(
                isAim
                  ? { id: fixture.id, target: { x: nx, y: ny, z: nz } }
                  : { id: fixture.id, position: { x: nx, y: ny, z: nz } },
              );
            }
          }}
        />
      </>
    );
  }

  /* ==========================================================================
   * 3. Placeable Human ScaleFigure Gizmo (Move X/Y/Z or Rotate Heading)
   * ======================================================================== */
  if (scaleFigure && onUpdateScaleFigure) {
    const isRot = gizmoMode === 'rotate';
    return (
      <>
        <object3D
          ref={objRef}
          position={[scaleFigure.position.x, scaleFigure.position.y, scaleFigure.position.z]}
        />
        <TransformControls
          object={objRef}
          mode={isRot ? 'rotate' : 'translate'}
          size={1.0}
          translationSnap={gridSnapM > 0 ? gridSnapM : null}
          rotationSnap={gridSnapM > 0 ? 15 * DEG2RAD : null}
          showX={!isRot}
          showY={true}
          showZ={!isRot}
          onMouseDown={() => {
            isDraggingRef.current = true;
            startVecRef.current = [
              scaleFigure.position.x,
              scaleFigure.position.y,
              scaleFigure.position.z,
            ];
            onDraggingChange?.(true);
          }}
          onMouseUp={() => {
            isDraggingRef.current = false;
            onDraggingChange?.(false);
            const o = objRef.current;
            if (!o) return;
            if (isRot) {
              const eul = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ');
              const nextYaw = Math.round(eul.y * RAD2DEG * 10) / 10;
              if (nextYaw !== scaleFigure.yawDeg) {
                onUpdateScaleFigure({ ...scaleFigure, yawDeg: nextYaw });
              }
            } else {
              const nx = Math.round(o.position.x * 1000) / 1000;
              const ny = Math.round(o.position.y * 1000) / 1000;
              const nz = Math.round(o.position.z * 1000) / 1000;
              onUpdateScaleFigure({
                ...scaleFigure,
                position: { x: nx, y: ny, z: nz },
              });
            }
          }}
        />
      </>
    );
  }

  /* ==========================================================================
   * 4. AV Rack Coordinate Gizmo (`__av_rack__`)
   * ======================================================================== */
  if (rackPosition && onUpdateRackPosition) {
    return (
      <>
        <object3D ref={objRef} position={[rackPosition.x, rackPosition.y, rackPosition.z]} />
        <TransformControls
          object={objRef}
          mode="translate"
          size={1.0}
          translationSnap={gridSnapM > 0 ? gridSnapM : null}
          onMouseDown={() => {
            isDraggingRef.current = true;
            startVecRef.current = [rackPosition.x, rackPosition.y, rackPosition.z];
            onDraggingChange?.(true);
          }}
          onMouseUp={() => {
            isDraggingRef.current = false;
            onDraggingChange?.(false);
            const o = objRef.current;
            const start = startVecRef.current;
            if (!o || !start) return;
            const nx = Math.round(o.position.x * 1000) / 1000;
            const ny = Math.round(o.position.y * 1000) / 1000;
            const nz = Math.round(o.position.z * 1000) / 1000;
            if (nx !== start[0] || ny !== start[1] || nz !== start[2]) {
              onUpdateRackPosition({ x: nx, y: ny, z: nz });
            }
          }}
        />
      </>
    );
  }

  return null;
};

export default ProjectionGizmo;
