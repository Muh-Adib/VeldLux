# Evidence Report — GitHub Issue #4 & Independent Review Remediation (`38d83ec`)

- **Date**: 2026-12-08
- **Branch**: `feat/veldlux-p0-consolidation`
- **Draft PR**: [#2](https://github.com/Muh-Adib/VeldLux/pull/2) (`base: main` @ `c4e7727`)
- **GitHub Issue**: [#4 — `[P1] Independent projector media correctness and GPU capacity`](https://github.com/Muh-Adib/VeldLux/issues/4)
- **ERP UDP Card**: `cmx61s9e4008dp70178q9m13z` (*Lengkapi Play Dock, pemetaan output dan cue preview (F-10)* — `Review & QA`)
- **Base SHA**: `8cd24d5`
- **Verified Code SHA**: `38d83ec8f4b03c1ba54d72a2d0906c7052e6d021` (`38d83ec`)
- **Independent Reviewer**: Research subagent `5ce24b27-96aa-4892-b720-f7a905354ef2` — Verdict: **`APPROVE`** (0 P0, 0 P1, 0 P2, 4 non-blocking Notes)

---

## 1. Root Causes & Scope Resolved

### A. GitHub Issue #4 — Independent Projector Media & 12-Slot GPU Capacity
1. **Accurate 12-Slot Allocation & Fail-Closed Overflow (`packages/core/src/projectionShader.ts`)**:
   - Exported `MAX_GPU_TEXTURE_SLOTS = 12` and `UNMAPPED_MEDIA_SLOT = -1` along with `ProjectorMediaSlotResolution`.
   - `resolveProjectorMediaSlots` filters inactive heads (`!head.power`, muted group, non-solo when any group is solo) in `isHeadActive` before allocating the 12 GPU slots, so empty/muted/non-solo groups and powered-off projectors never steal slots from active heads.
   - Removed silent modulo aliasing (`idx % MAX_GPU_TEXTURE_SLOTS`) and fallback (`gSlot ?? 0`). Unmapped active heads beyond the 12-slot budget receive `UNMAPPED_MEDIA_SLOT` (`-1`) in `headSlotMap`, `unmappedProjectorIds`, `unmappedGroupIds`, `capacityExceeded`, and `paramData[rowBase + 44]`.
   - Deduplicates identical active `custom-media` URLs to one GPU slot while preserving each head's own `fitMode` and `patternOverlay` (`paramData[rowBase + 46]`), and assigns `calibration-1to1` heads with leftover `customMediaUrl` values to distinct calibration slots.
2. **Shader Hazard Fallback & `gl_FrontFacing` Floor Fix (`packages/core/src/projectionShader.ts`)**:
   - Stays strictly within WebGL2's minimum `MAX_TEXTURE_IMAGE_UNITS = 16` budget (`uProjTable`, `uMaskAtlas`, `uShadowAtlas`, `uGroupTex0`..`uGroupTex11`, `uSourceTex`).
   - Renders diagonal amber/charcoal hazard stripes in `FRAGMENT_SHADER` whenever `int(floor(meta.x + 0.5)) < 0 || >= 12` instead of sampling the wrong slot texture.
   - Added a zero-normal guard before `normalize(vWorldNormal)` and forced upward normals on horizontal floors when viewed from above (`if (uIsFloor > 0.5 && nW.y < 0.0 && cameraPosition.y > vWorldPos.y) nW = -nW;`), resolving a Chromium ANGLE/SwiftShader `gl_FrontFacing == false` flip on `blank-studio` `layer-2d-floor` triangles.
3. **Viewport Slot Alignment & Overflow Alert (`apps/web/src/components/Viewport3D.tsx`)**:
   - Removed `.filter()` from `groupTextures` construction so sparse indices align 1:1 with `slotIdx` (`0..11`).
   - Added `data-testid="gpu-capacity-warning"` alert (`role="alert"`) displaying `uniqueSourcesRequired/maxSlots` and affected head names when `capacityExceeded` is true.

### B. Prior Independent Review (`b6569188`) Findings
- **P1-1 (Referential Buffer & Material Stability)**: Added `cachedBuffers` to `VenueMeshRuntime` (`packages/core/src/geometry.ts`), hoisted `EMPTY_LAYER_BUFFERS`, removed `project.revision` from `layerGeometries` dependencies, and keyed `layerMaterials` on serialized `layerMatKey` (`apps/web/src/components/Viewport3D.tsx`), lifting acceptance WebGL FPS from `31.1` to `52.5`.
- **P1-2 (Procedural Texture Memoization & StrictMode GPU Lifecycle)**: Added serialized `proceduralSlotSignature` memoization with `.dispose()` cleanup and `gpuEpoch = contextEpoch * 1024 + strictRev` in `Viewport3D.tsx` to avoid post-dispose GPU resource retention under React 19 StrictMode.
- **P1-3 (`ADD_PROJECTOR` & `PlacementToolModal` Toast)**: `ADD_PROJECTOR` preserves valid explicit `raw.groupId` matching `state.groups` (`packages/core/src/store.ts`); `App.tsx` `onApplyHeads` toast accurately differentiates grouped, independent, and mixed head placements.
- **P2-1..P2-4**:
  - `PlayDock.tsx`: Rejects `meta.kind === 'model'` before emitting success `onNotify` in Step 3 independent upload and moves `{uploadError && ...}` outside `project.groups.map()`.
  - `App.tsx` & `PlayDock.tsx`: Disables Step 1 3D/DXF import and guards `importBanner.onAdjustScale` while `workspaceMode === 'simulate'`.
  - `MediaManagerPanel.tsx`: Filters independent assign targets via `isIndependentProjector({ groupId: pj.groupId ?? '' }, groups)`.
  - `store.ts`: `importFlxJson` maps `blendGroupId: null` cleanly to `''` instead of `"null"`.
- **Review Notes**: Added non-null nadir projector `measureHead` invariance assertions in `packages/core/test/import-materials-visual.test.ts`, Undo/Redo group-deletion verification in `apps/web/e2e/studio-refinement-acceptance.spec.ts`, and CCW upward floor normal verification in `packages/core/test/media-capacity-slots.test.ts`.

---

## 2. Verification & Pixel Readback Evidence (`38d83ec`)

### Automated Release Gate
Command executed on code SHA `38d83ec` (`VLX_E2E_PORT=5176`):
```bash
bun install --frozen-lockfile && bun run typecheck && bun run test && bun run build && VLX_E2E_PORT=5176 VLX_E2E_BASE=http://127.0.0.1:5176 bunx playwright test
```
- `bun install --frozen-lockfile`: exit `0` (244 installs checked, 0 changes)
- `bun run typecheck`: exit `0` (`0` errors across `@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`)
- `bun run test`: exit `0` — **`243 pass, 0 fail`**, **`2038 expect()` calls across 35 files** (`4.53s`), including `packages/core/test/media-capacity-slots.test.ts` covering 13-head overflow, >12 groups, empty/powered-off non-consumption, mixed groups + independent heads, shared-URL deduplication + `calibration-1to1` separation, and floor winding.
- `bun run build`: exit `0` (`vite build` transformed 2281 modules in `8.15s`, done in `9.13s`)
- `bunx playwright test`: exit `0` — **`23 passed` (`2.3m`)** including `apps/web/e2e/media-capacity-pixels.spec.ts` (isolated `chromium.launch()` worker context) and `apps/web/e2e/studio-refinement-acceptance.spec.ts` (`[PERF A-H] initialLoadMs=89 importObjMs=456 webglFps=52.5`).

### WebGL Canvas PNG Pixel-Readback & Screenshots
Saved under `docs/automation/evidence/screenshots-2026-12-06/`:
- `issue4-3head-rgb.png` — 3 independent nadir projectors projecting pure Red, Green, and Blue custom PNG textures onto the floor without bleeding (`redPxLeft > 200`, `greenPxCenter > 200`, `bluePxRight > 200`, no `gpu-capacity-warning`).
- `issue4-12head-full.png` — 12 unique active textures alongside 4 empty groups cleanly mapped to slots `0..11` without slot theft (`gpu-capacity-warning` absent, dominant R/G/B check `> 150`).
- `issue4-13head-overflow-hazard.png` — 13th overflow independent head (`PJ-13-OVERFLOW`) triggers `gpu-capacity-warning` (`13/12`, naming `PJ-13-OVERFLOW`) and renders diagonal amber/charcoal hazard stripes in WebGL PNG readback (`amberHazardPx > 80`, `darkStripePx > 80`, `aliasedBluePx === 0`, `silentMagentaPx === 0`, `webglErrors = []`, `pageErrors = []`).

---

## 3. Independent Review Verdict & Non-Blocking Follow-up Notes

Subagent `5ce24b27-96aa-4892-b720-f7a905354ef2` audited `git diff 8cd24d5..38d83ec8f4b03c1ba54d72a2d0906c7052e6d021` plus `bun run typecheck && bun test` (`243 pass, 0 fail`) and returned **`APPROVE`** (0 P0, 0 P1, 0 P2). Non-blocking Notes logged for future hardening:
1. Add explicit unit test cases in `media-capacity-slots.test.ts` for `muted: true` and `solo: true` groups not consuming slots ahead of 12 independent heads (runtime logic already verified in `isHeadActive`).
2. `PlayDock.tsx` Step 3 horizontal group row (`overflow-x-auto` without `flex-wrap`) places `uploadError` at the right end of the scroll row, and the pre-existing group file upload handler (`PlayDock.tsx:857-867`) lacks the `meta.kind === 'model'` rejection guard added to the independent upload handler.
3. `Viewport3D.tsx` (`gpu-capacity-warning`, `measureDistM`) and `App.tsx` (`missingAssets`) share `left-3 top-12` positioning if triggered concurrently.
4. `Viewport3D.tsx` `packedRef` DataTextures rely on page unload cleanup rather than an explicit permanent-unmount `.dispose()`.

---

## 4. Boundaries Maintained
- Issue `#4` kept **OPEN** (pending final PR merge to `main`).
- Draft PR `#2` kept **Draft**; not merged to `main` and not deployed (`A02`/`A08`/owner gate).
- ERP UDP Troupe automation remains **SUSPENDED** (`A01`); card `cmx61s9e4008dp70178q9m13z` kept in `Review & QA`.
