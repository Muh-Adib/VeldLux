# ADR-002: Independent-First Projectors and Optional User-Controlled Grouping

- **Status**: Accepted (Wave 1, 2026-12-06)
- **Context**: VeldLux Studio 2.0 originally assumed every `ProjectorHead` lived inside a shared `ScreenGroup`, so `ADD` or array placement immediately bound projectors into panoramic UV slicing and soft-edge blending even when operators wanted unrelated full-frame images on the same wall or floor.

## Decision

1. **First-Class Independent Projection on `ProjectorHead`**:
   - Newly added projectors default to `groupId: ''` (independent) and store their own individual media configuration directly on `ProjectorHead`:
     - `mediaMode?: 'calibration-1to1' | 'custom-media' | 'test-pattern'`
     - `customMediaUrl?: string`
     - `mediaName?: string`
     - `mediaKind?: 'image' | 'video'`
     - `fitMode?: 'fill' | 'fit' | 'stretch'`
     - `targetSurface?: string`
     - `independentBackup?: { mediaMode; customMediaUrl?; mediaName?; mediaKind?; fitMode? }`
   - Independent projectors always project a full `[0..1] × [0..1]` UV raster with zero edge blending (`[0, 0, 0, 0]`) and never receive implicit grouping during `detectSurfacesAndSlices` or surface detection.

2. **Unified GPU Texture Table (`resolveProjectorMediaSlots`)**:
   - The receiver shader evaluates a unified `MAX_GPU_TEXTURE_SLOTS = 12` texture array (`uGroupTex0..uGroupTex11`) instead of group-only slots.
   - `resolveProjectorMediaSlots(project)` assigns every grouped projector to its `ScreenGroup`'s slot and every independent projector to its own deduplicated slot (sharing GPU textures automatically when URLs match).

3. **Explicit Optional Grouping & Reversible Ungrouping**:
   - `CREATE_GROUP_FROM_SELECTION` captures each member's current individual settings into `independentBackup` and initializes `blendEnabled: false` (unless explicitly opted in).
   - `UNGROUP_PROJECTORS` and `DELETE_GROUP` restore `independentBackup`, reset `slice` to `[0..1]` with `0` blend, set `groupId: ''`, and **never** silently move orphaned heads to another remaining group unless explicitly requested via `reassignToGroupId`.
   - Deleting the final group cleanly leaves `groups: []` while preserving every projector.

4. **Visual Mode Separation (`Studio` / `Original Material` / `Simulation`)**:
   - Viewport visualization mode and studio brightness operate solely on base surface shading in the receiver shader and never modify physical `ambientLux`, `evaluateSurfacePhotometrics`, `measureHead`, contrast ratio, or exported engineering riders/plans.

## Alternatives Considered

- **Hidden singleton `ScreenGroup` per projector**: Rejected because hidden groups leak into serialization, `LayersPanel`, `MediaManager`, Handoff manifests, and delete-group logic, recreating the confusing mental model we are eliminating.

## Compatibility Guarantees

- Existing grouped projects, `.flx.json`, ZIP handoff packages, IndexedDB snapshots, LiveSync, and `collectAllMediaReferences` media-delete guards continue operating seamlessly. `collectAllMediaReferences` protects `independentBackup.customMediaUrl` alongside active projector and group URLs.
