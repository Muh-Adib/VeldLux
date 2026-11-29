# Integrating three.js/drei TransformControls with an Atomic Command Store (R3F)

Research findings — primary sources. Written 2026-11-28.

## 1. Official three.js TransformControls API

Source: https://threejs.org/docs/#examples/en/controls/TransformControls
Source (implementation): https://github.com/mrdoob/three.js/blob/dev/examples/jsm/controls/TransformControls.js
Official example: https://threejs.org/examples/#misc_controls_transform

- **Events**: `change`, `mouseDown`, `mouseUp`, `objectChange`, and `dragging-changed` (with `event.value` = `true` on drag start, `false` on drag end). `objectChange` fires only when the attached object is actually transformed; `change` fires on any control state update.
- **Modes**: `mode` = `'translate' | 'rotate' | 'scale'` (or `setMode()`).
- **Space**: `space` = `'world' | 'local'` — world aligns gizmo to world axes, local to the object's quaternion.
- **Snapping**: `translationSnap`, `rotationSnap`, `scaleSnap` (values in radians for rotationSnap; `null` disables).
- **Key methods/props**: `attach(obj)`, `detach()`, `reset()`, `getHelper()`, `size`, `showX/Y/Z`, `enabled`, `axis` (read during drag to know which axis is active).
- **r169+ refactor**: `TransformControls` is a `Controls` subclass; the gizmo must be added via `scene.add(controls.getHelper())`. Missing this is the top cause of "dragging-changed never fires" (https://discourse.threejs.org/t/transformcontrols-dragging-changed-not-firing).
- Canonical OrbitControls integration:
  ```js
  tControls.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value })
  ```

## 2. drei `<TransformControls>` wrapper

Source: https://drei.docs.pmnd.rs/controls/transform-controls
Source (code): https://github.com/pmndrs/drei/blob/master/src/core/TransformControls.tsx
OrbitControls conflict issue: https://github.com/pmndrs/drei/issues/147

- Wraps three-stdlib's `TransformControls` (so `getHelper()` handling is done for you) and forwards all three.js props (`object`, `mode`, `space`, `size`, `showX/Y/Z`, `enabled`, `translationSnap`, `rotationSnap`, `scaleSnap`, `axis`).
- Event props: `onMouseDown`, `onMouseUp`, `onObjectChange`, `onChange` — each receives the raw three.js event (`e.target.object` is the controlled object). Use the `on*` prop names; lowercase names are not forwarded.
- **OrbitControls auto-disable**: drei listens to `dragging-changed` internally and disables the controls found in `useThree(state => state.controls)`. This works automatically when your `<OrbitControls />` has **`makeDefault`**. If you instantiate OrbitControls manually, drei cannot find it and both will react simultaneously (drei#147). Manual fallback:
  ```jsx
  controls.addEventListener('dragging-changed', (e) => { orbitRef.current.enabled = !e.value })
  ```
- Also calls `invalidate()` on drag toggles, so it is frameloop=`demand`-safe.

## 3. Commit-on-release pattern (atomic command, no history flooding)

Consensus from drei discussions/issues, r3f Redux threads, and the three.js Editor itself (`three/editor/js/Command.js`, `SetPositionCommand` — the reference command-pattern implementation):

1. **On `mouseDown` (drag start)**: snapshot the object's transform into plain serializable data — `position.toArray()`, `quaternion.toArray()`, `scale.toArray()` → `before`.
2. **During `onObjectChange`**: mutate the Object3D directly (three already does this) and optionally dispatch ephemeral "live" state for UI readouts — do **not** touch undo history here. Never dispatch per-frame into the store; `objectChange` fires hundreds of times per drag.
3. **On `mouseUp` (drag end)**: capture `after` and dispatch **one** command:
   ```js
   dispatch({ type: 'MOVE_OBJECT', payload: { id, from: before, to: after } })
   // history reducer pushes { from, to } onto the undo stack
   ```
   Undo/redo simply swaps `from`/`to` and writes the tuple back to the mesh via ref — this mirrors the three.js Editor's `SetPositionCommand`/`SetRotationCommand`/`SetScaleCommand` design.
4. **Keep Three objects out of Redux**: store plain `{x,y,z}` / quaternion tuples. Object3D/Vector3 are non-serializable (breaks devtools, time-travel, and persist) and r3f discussions consistently recommend applying store data to the Three object through refs, one-way (store → scene). During drag, let three mutate the scene directly and reconcile on commit.
5. Deselect/detach side effects: if selection is store-driven, committing on `mouseUp` can trigger re-render loops; commit outside the render phase and avoid detaching controls in the same tick.

Sketch:

```jsx
function Gizmo({ targetRef }) {
  const dispatch = useDispatch()
  const before = useRef(null)
  const snap = (o) => ({
    p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray(),
  })
  return (
    <TransformControls
      object={targetRef}
      mode="translate"
      onMouseUp={() => {
        const o = targetRef.current
        const to = snap(o)
        if (JSON.stringify(to) !== JSON.stringify(before.current)) {
          dispatch({ type: 'MOVE_OBJECT', payload: { id: o.uuid, from: before.current, to } })
        }
      }}
      onMouseDown={() => { before.current = snap(targetRef.current) }}
      onObjectChange={() => {/* optional live UI readout only */}}
    />
  )
}
```

## 4. Known pitfalls

- **Euler / gimbal issues**: rotation is stored as Euler (default `XYZ` order); once X ≠ 0, reported Y/Z angles no longer match visual axes, and near ±90° pitch you hit gimbal lock (angles swing wildly). The gizmo works in quaternions internally — store `quaternion` in commands, convert to Euler only for UI display with an explicit order (`new THREE.Euler().setFromQuaternion(q, 'YXZ')`).
- **OrbitControls conflicts**: without `makeDefault` (or a manual `dragging-changed` listener), camera orbits while you drag the gizmo; conversely, your own selection click-handler must be suppressed during drag — gate it on `dragging-changed`/`mouseDown` state or check `controls.axis !== null`.
- **Gizmo vs mesh selection**: the gizmo itself is raycastable. Exclude the helper/gizmo subtree from your pick raycast (filter by `userData.isGizmo`, separate layer, or intersect `controls.gizmo` first and short-circuit), otherwise clicks pass through or double-select.
- **Gizmo scale in large scenes**: `size` is roughly screen-space; in very large (1:1 meter) scenes the gizmo can look disproportionate. Tune `size` dynamically from camera distance (e.g. clamp `dist * 0.05`), or use a proxy object.
- **Non-uniform / negative scale**: scaling the controlled object distorts rotation rings; non-uniform scale on ancestors breaks gizmo math. Bake scale into geometry where possible; avoid negative scales (mirror geometry instead).
- **r169+ three.js**: must `scene.add(controls.getHelper())`; drei handles this internally but raw three.js usage often misses it.
- **Space mode UX**: `world` space is stable for alignment; `local` matches rotated object axes and feels more predictable near gimbal-lock states — expose a toggle.
- **Snapping**: `rotationSnap` is in radians (e.g. `Math.PI / 12` for 15°); snapping also reduces tiny no-op commands — still diff `from`/`to` before dispatching.

## Recommendation summary

- **Commit-on-release**: snapshot `before` on `mouseDown`, dispatch exactly one serializable command (`MOVE_OBJECT { from, to }` with position/quaternion/scale tuples) on `mouseUp` via drei's `onMouseDown`/`onMouseUp` props — never dispatch in `onObjectChange`.
- **Keep Three.js objects out of the store**: store plain tuples; apply store → scene via refs (one-way data flow); let three mutate the Object3D directly during the drag and reconcile on commit.
- **Use drei for both controls with `<OrbitControls makeDefault />`** so OrbitControls auto-disables during drag; gate your own selection handler on drag state and exclude the gizmo from pick raycasts.
- **Store rotation as quaternions** in commands (Euler only for display with explicit order) to avoid gimbal-lock instability; skip dispatching when `from`/`to` are identical.
- **Tune gizmo for large 1:1 scenes**: adjust `size` from camera distance, add `translationSnap`/`rotationSnap` (radians), prefer baked geometry scale over non-uniform object scale, and remember `getHelper()` if ever using raw three.js (r169+).

## Citations

- three.js TransformControls docs — https://threejs.org/docs/#examples/en/controls/TransformControls
- three.js source (TransformControls) — https://github.com/mrdoob/three.js/blob/dev/examples/jsm/controls/TransformControls.js
- three.js official example — https://threejs.org/examples/#misc_controls_transform
- three.js Editor command pattern — https://github.com/mrdoob/three.js/tree/dev/editor/js (Command.js, History.js)
- drei TransformControls docs — https://drei.docs.pmnd.rs/controls/transform-controls
- drei TransformControls source — https://github.com/pmndrs/drei/blob/master/src/core/TransformControls.tsx
- drei#147 (OrbitControls disable) — https://github.com/pmndrs/drei/issues/147
- dragging-changed not firing (r169 refactor) — https://discourse.threejs.org/t/transformcontrols-dragging-changed-not-firing
- OrbitControls docs — https://threejs.org/docs/#examples/en/controls/OrbitControls
