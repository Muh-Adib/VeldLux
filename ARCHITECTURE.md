# VeldLux Architecture (`/codebase-design`)

VeldLux is structured around **six deep modules** separated by clean **seams**. Each module hides complex 3D mesh/BVH, CAD extrusion, off-axis optical, projective shader, photometric, or protocol logic behind a small, deterministic interface.

## Module Map & Seams

| Module | Package | Interface (Small Surface) | Depth (Hidden Complexity) |
|---|---|---|---|
| **SceneGeometryEngine** | `packages/core/src/geometry.ts`, `loaders.ts`, `modeling2d.ts` | `loadVenueFrom3DAsset()`, `extrudeVenueFromFloorPlan()`, `classifyVenueLayers()`, `raycastVenue()`, `checkClearance()`, `findNearestTruss()` | `FBX`/`GLB`/`OBJ` & `DXF` parsing, `100×` `cm→m` auto-scale, `Group1` slab exclusion, truss/soffit/floor extraction, 2-point ruler calibration, mitered wall extrusion, Earcut floor triangulation, SAH `MeshBVH` |
| **OpticalSolverEngine** | `packages/core/src/optics.ts`, `projectionShader.ts` | `computeProjectorMatrices()`, `measureHead()`, `sampleLensView13Pt()`, `solveFloorGrid()`, `solveWallSpan()`, `createVenueReceiverMaterial()` | Verified manufacturer catalog enforcement, off-axis asymmetric frustum (`V/H-Shift`), gimbal-lock-free nadir basis, 64-projector GPU projective texture shader, `>81°` fold mask, $8\times 8$ depth shadow atlas |
| **BlendAndMaskEngine** | `packages/core/src/blending.ts` | `detectSurfacesAndSlices()`, `solveGroupSeams()`, `solveHomography()`, `evaluatePolygonMasks()`, `buildCalibrationSpec()`, `auditFloorCoverage()`, `auditWallCoverage()` | Wall + floor `Shared Canvas` UV slicing, `Linear`/`Gamma 2.2`/`S-Curve` seam solver, $3\times 3$ DLT `Corner Pin` homography, feathered SDF `Polygon Mask`, `1:1` metric `Calibration Grid` synthesis |
| **PhotometricAndLightingEngine** | `packages/core/src/photometrics.ts`, `lighting.ts` | `evaluateSurfacePhotometrics()`, `evaluatePointPhotometrics()`, `hydrateStageFixture()`, `auditStageFixtures()`, `aimFixtureAt()` | Point-by-point `lux`, `nit`, `mm/px`, Beer-Lambert fog attenuation, ANSI `Contrast Ratio` (`CR`), `Absolute`/`Norm`/`Deviation` heatmap scales, `Stage Fixture` shadow-budget & occlusion validation |
| **ProjectStore** | `packages/core/src/store.ts`, `sync.ts` | `dispatch()`, `undo()`, `redo()`, `importFlxJson()`, `exportFlxJson()`, `exportTechRiderMarkdown()`, `exportTechRiderHtml()`, `createInMemorySyncPair()` | Atomic undoable domain commands, monotonic `revision` + `originClientId` echo-free `LiveSync`, lossless FieldLux `.flx.json` v1.1 round-trip, BOM & engineering report generation |
| **Signal, Acoustics & Sensor Engines** | `packages/core/src/signalChain.ts`, `acoustics.ts`, `sensors.ts`, `catalogSearch.ts` | `synthesizeAvRigForProject()`, `auditSignalChain()`, `sampleAcousticSplGrid()`, `auditAudioChain()`, `auditSensorCoverage()`, `searchCatalog()` | 6 AV topologies, parallel PJLink/RS-232/Companion control, 220V/16A MCB circuit sizing, direct-field SPL + 70V/100V audit, BVH sensor frustum occlusion, strict catalog provenance |
| **McpAgentBridge** | `packages/mcp-server` | 40 MCP Tools over STDIO + HTTP/WebSocket (`ws://127.0.0.1:4310`) | Live bi-directional state & Undo/Redo sync between AI agents and the 3D browser studio, asset serving, batch layout, catalog, signal chain, acoustics & sensor QC |

## Browser Persistence & Local Storage Architecture
- **Media Library (`veldlux-media` IndexedDB)**: Uploaded video/image files are stored as raw `Blob`s keyed by `assetId` and referenced from `VeldLuxProject` via stable logical URIs (`media-library://<assetId>`), never transient `blob:` URLs or base64 strings. `navigator.storage.persist()` is requested best-effort on write.
- **Project Library (`veldlux-projects` IndexedDB)** & **Draft Auto-Save (`localStorage`)**: Named project snapshots live in IndexedDB; the active session draft uses `localStorage` (`veldlux-studio-v2-draft`) for synchronous recovery.
- **Limitations**: Storage is local to the browser origin and bounded by browser quota (`QuotaExceededError` surfaced to UI without crashing). Deleting a Media Library asset is blocked if referenced by the active project, undo/redo history, local draft, or saved projects (or if reference verification fails). Future Version History (`F-04`) must also scan saved version snapshots before deletion.

## Design Invariants
1. **Zero business logic in UI**: `apps/web` renders `Venue` triangle buffers and `ShaderMaterial` from `packages/core` and dispatches atomic commands to `ProjectStore`; all geometry, optics, blending, and photometrics are verified headlessly via `bun test`.
2. **Unified `Venue` geometry**: Imported 3D models (`WAHANA_1.fbx`) and extruded 2D `Floor Plan` drawings produce the exact same indexed triangle + `MeshBVH` structure.
3. **Zero projection spill**: Projections are evaluated exclusively inside the fragment shader of `Venue` `receiver` meshes with frustum clipping, `>81°` fold-masking, and depth shadow occlusion.
4. **Live MCP Parity**: Every studio capability has a deterministic 1:1 MCP tool synchronized live with the browser viewport without echo loops.
