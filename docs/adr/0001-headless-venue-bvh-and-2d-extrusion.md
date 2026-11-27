# ADR-0001: Unified Triangle `Venue` Mesh & `MeshBVH` Across 3D Imports and 2D Extrusions

- **Status**: Accepted
- **Date**: 2026-11-27

## Context
In `v0.1`, `Venue` stored only axis-aligned bounding boxes (`Box3Bounds`), causing horizontal wall raycasts in interior corridors to shoot across `45 m` of exterior void, ignoring stepped floor elevations (`Y = 0.00 m` vs `1.00 m`), omitting 37 structural columns (`KOL1..KOL5`), and forcing `Viewport3D.tsx` to render 19 hardcoded procedural boxes disconnected from `ProjectStore`. Furthermore, venues without 3D `.fbx` models require calibrated 2D `Floor Plan` extrusion.

## Decision
1. Represent `Venue` geometry canonically as per-layer indexed triangle buffers (`VenueMeshData`: world-baked `positions`, `normals`, `uvs`, `indices`) inside `packages/core`, backed by a cached SAH `MeshBVH` (`three-mesh-bvh`) built over non-excluded layers.
2. Both `loadVenueFrom3DAsset` (`FBX`, `GLB`, `OBJ`) and `extrudeVenueFromFloorPlan` (calibrated 2D `Floor Plan` polylines + Earcut floor polygons) produce the exact same `Venue` structure.
3. Keep `VenueMeshData` attachable via an in-memory registry keyed by `venue.id` (with lightweight JSON summary serialization for WebSocket/file snapshots and automatic hydration from source `.fbx` or `floorPlanSpec`), so JSON state remains fast and compact while `bun test`, `veldlux-mcp`, and `Viewport3D` all raycast and render the exact same triangles.

## Consequences
- **Locality**: One raycaster (`raycastVenue`) and one triangle source govern optical telemetry, clearance checks, floor/wall coverage QC, and WebGL rendering.
- **Leverage**: Any feature built on `Venue` works identically for imported `.fbx`/`.glb` files and extruded 2D drawings.
