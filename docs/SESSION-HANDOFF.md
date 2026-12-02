# VeldLux Project Session Handoff & Verified Status (`v2.0`)

- **Origin Conversation**: [Magic Splash → VeldLux Session](conversation://e9984db8-4133-4864-91e0-b6ce88b2172b)
- **Implementation & Verification Session**: [VeldLux 2.0 Full Build](conversation://bc7ac4df-f3cd-4daf-b9d3-d0aee7f12641)
- **Project Root**: `/Users/macbook/code/VeldLux`
- **ERP UDP Board**: `VeldLux` (`cmwyt2gg500ifki01m7eu86rr`)

## Completed 1:1 Physical Fidelity Deep Modules (`v2.0`)

1. **Real 3D Mesh Loader (`FBX`/`GLB`/`OBJ`) + `three-mesh-bvh` Raycasting (`loaders.ts`, `geometry.ts`)**:
   - Auto-normalizes `100×` cm-as-m FBX scale (`scaleFactor = 0.01`), auto-excludes outlier exterior ground slabs (`Group1`), classifies `Group3` steel trusses and `KOL1..KOL5` columns, synthesizes a tightly clipped `InteriorFloor (Auto-Clipped)` receiver mesh for open-bottomed architectural walls, and runs sub-millisecond triangle `MeshBVH` raycasts headlessly and in WebGL.
2. **2D CAD Floor-Plan Calibration & Mitered 3D Extrusion (`modeling2d.ts`, `FloorPlanStudioModal`)**:
   - Supports raster underlays (`PNG`/`JPG`/`WebP`) and ASCII `DXF` (`LINE`/`LWPOLYLINE`), 2-point real-world scale ruler calibration, interactive wall/room/pillar tracing, Earcut floor triangulation, and automatic JSON `STATE_SYNC` mesh re-hydration.
3. **True Off-Axis Asymmetric Lens Shift, Homography & GPU Projective Receiver Shader (`optics.ts`, `blending.ts`, `projectionShader.ts`, `Viewport3D.tsx`)**:
   - Asymmetric frustum shifts (`Pitch = 0°, V-Shift = -50%` shifts image down with `0°` keystone), 4-corner inverse homography warp, feathered polygon masks (pillars/doors), S-curve wall+floor seam solver, and a 64-projector GLSL receiver shader with an `8×8` (`2048×2048`) depth shadow atlas, back-projection rejection, and `3.65 m` horizontal roof-lid clipping.
4. **Flux-Conserving Radiometric Heatmap, Contrast Ratio & 13-Point Lens View (`photometrics.ts`)**:
   - Evaluates exact surface illuminance (`lx`), luminance (`nit`), pixel pitch (`mm/px`), ambient Contrast Ratio (`CR`), and 13-point optical lens views (`4×3` + center) in both headless MCP audits and live GPU false-color overlays.
5. **Atomic `ProjectStore`, Echo-Free Duplex LiveSync & 22 MCP Tools (`store.ts`, `sync.ts`, `packages/mcp-server`)**:
   - Single-step `Undo`/`Redo` across compound actions (`ENABLE_CALIBRATION_1TO1`, `EXTRUDE_FLOOR_PLAN`), echo-free WebSocket LiveSync (`clientId` + monotonic `revision`), lossless FieldLux `v1.1` `.flx.json` import/export, printable HTML/Markdown Tech Rider generation, and 22 registered MCP tools (`server.ts`).
6. **Browser Persistence (`veldlux-media` & `veldlux-projects` IndexedDB)**:
   - Uploaded video/image blobs persist in IndexedDB (`veldlux-media`) via stable `media-library://<assetId>` references (with `navigator.storage.persist()` best-effort, origin quota limits, and cross-project/draft/undo-history delete protection).

## Batch 1 & Parity Status Separation (`fix/batch1-media-persistence`)

| Scope | Implementation | Unit Tests | Browser Verification | Merge Status |
|---|---|---|---|---|
| **Batch 1 (`F-01`, `F-02`, `F-03` + Final Acceptance Closure)** | Implemented (`mediaLibrary.ts` recoverable soft delete `deletedAt` + `restoreMediaAsset`, `mediaDeleteGuard.ts` fail-safe + post-delete revision rollback, `videoTexture.ts` `subscribeMediaTextureChanges` + `Viewport3D` `texTick` sync on Retry, `MediaManagerPanel.tsx` `hasLoadedAssets` guard for missing-asset warning, `OutputMappingPreview.tsx` `VideoSliceCanvas`) | Passed (`39 pass, 0 fail` across `packages/core/test` + `apps/web/test`) | Verified on `http://127.0.0.1:5175` (`OutputMappingPreview` image & MP4, `MediaManagerPanel` states/delete guard, direct Step 3 group upload, Media Manager 2-step Assign); explicit follow-ups: real `.webm` E2E, manual Chrome DevTools `QuotaExceededError` simulation, and permanent deletion + GC in Batch 2 (`F-04`) | On `fix/batch1-media-persistence` (GO for merge; not merged to `main`) |
| **Placement Tool (`solveFloorGrid`, `solveWallSpan`, `solveCircularArray`, `solveMirrorArray`)** | Implemented | Passed (`placement.test.ts`) | Needs edge-case/empty-project check | On `main` |
| **Exclude Layer (`LayersPanel` + `SET_LAYER_ROLE`)** | Implemented | Covered in `core.test.ts` | Verified in Studio UI | On `main` |
| **PDF Tech Rider (`exportTechRiderHtml`/`Md` + `window.print()`)** | Partial (no A3 2D/XLSX/CSV/MVR yet) | Covered in `core.test.ts` | Partial | On `main` |
| **Dual Workspace (`Ctrl+1`/`Ctrl+2`)** | Partial (switches `cameraMode` only; editing lock queued in Batch 3 `F-05`) | Not yet | Partial | On `main` |
| **Version History (`F-04`, Batch 2)** | Not started | — | — | Queued (must extend media reference safety to `versions` snapshots) |
