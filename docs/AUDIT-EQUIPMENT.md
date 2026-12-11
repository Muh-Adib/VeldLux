# Equipment, Optics, Audio & MCP Audit (Phase 0)

- **Baseline Commit**: `489ae19` (`v2.0.1`)
- **Date**: `2026-12-11`

## 1. Verification of Findings F1–F12

| # | Status | Verified Code Evidence (`file:line`) | Impact / Action |
|---|---|---|---|
| **F1** | **Confirmed** | `packages/core/src/catalog.ts:561-563` (`PROJECTOR_CATALOG[specId] ?? PROJECTOR_CATALOG['epson-eb-l630su']`); `catalog.ts:603` (`'epson-eb-l630su'`); `apps/web/src/components/AddProjectorPopover.tsx:214` | Silent fallback masks unknown/unresolved `specId`. Introduce `DEFAULT_PROJECTOR_SPEC_ID` + `resolveProjectorSpec()` returning `{ spec, resolved, warning }` and propagate unresolved state consistently alongside `computeEquipmentInventory` (`equipment.ts:102,110`) and `computeBomQc` (`bomQc.ts:71-74,112-119`). |
| **F2** | **Confirmed** | `packages/core/src/catalog.ts:3-5` header claims all values come from official datasheets, while only ViewSonic entries (`lines 49-50, 94-95, 137-138`) carry `provenance: 'user-provided'` & `sourceRef`; the remaining 10 catalog entries (`lines 142-558`) omit both `provenance` and `sourceRef`. | Require `provenance`, `sourceRef`, and `specSources` (`https://` URLs for non-generic entries) enforced by `validateCatalogProvenance()`. |
| **F3** | **Confirmed** | `packages/core/src/catalog.ts:44-48, 90-93, 133-136`: `priceIdr`, `connectivity`, `dimensionsMm`, `weightKg` exist ONLY on the 3 ViewSonic entries. | Replace single `priceIdr` reliance with `PriceQuote[]` (`sourceUrl`, `sourceName`, `checkedAt`, `amount`) plus derived `priceIdr` for backwards compat; populate real dimensions, weights, ports, and control protocols across catalog entries. |
| **F4** | **Confirmed** | `packages/core/src/equipmentP0.ts:15-160` (`LIGHTING_CATALOG`, `LED_WALL_CATALOG`, `ATMOSPHERE_CATALOG`): uses `-Class` synthetic brands (`Chauvet-Class`, `Robe-Class`, `Absen-Class`, `ROE-Class`, `MDG-Class`, etc.) with `datasheetUrl: 'in-repo://catalog/...'`, and `validateCatalogProvenance` (`lines 177-209`) only checks truthiness. | Preserve `generic-*` / legacy IDs so existing tests and saved files keep working, clearly marked as generic templates, add real manufacturer product catalogs with verified `https://` datasheet URLs, and enforce `https://` validation for non-generic entries. |
| **F5** | **Confirmed** | `apps/web/src/components/AddProjectorPopover.tsx:299-309`: `filteredSpecs` runs basic lowercase `.includes()` on `brand/model/lens/id` only, with no Brand Mode facets, technology, lumens, throw, price, port, or SKU search. | Build pure `searchCatalog()` in `packages/core/src/catalogSearch.ts` with normalized token matching + brand facets + multi-filter + sort. |
| **F6** | **Confirmed** | `apps/web/src/components/AddProjectorPopover.tsx:350,362-363`: when `useCustomSpec === true`, `specId` becomes `'custom-free-lens'` while `resX` and `resY` are still read from `selectedSpec` (whatever catalog projector happened to be selected). | Give Custom mode explicit resolution inputs defaulting to `'custom-free-lens'` (`1920×1200`). |
| **F7** | **Confirmed** | `apps/web/src/components/AddProjectorPopover.tsx:473-485`: `<select value={specId}>` renders `{filteredSpecs.map(...)}`; when search excludes the current `specId`, `<select>` value points to a non-existent `<option>`. | Auto-sync `specId` to `filteredSpecs[0].id` when filtered out and render a clear empty-results state. |
| **F8** | **Confirmed** | `packages/core/src/catalog.ts:581-585`: `if (isNadir && s.id.includes('pu1007'))` / `if (!isNadir && s.id.includes('l630'))` hardcodes slug substrings. | Replace with SKU/alias normalization + throw/lumens proximity matching and remove hardcoded ID substring checks. |
| **F9** | **Confirmed** | `packages/core/src/equipment.ts:90-155`: `computeEquipmentInventory` only groups `projectorHeads` and `StageFixture[]`; sensors, media servers, display controllers, AV-over-IP, switches, cables, and power distribution are absent. | Expand inventory/BOM pipeline for `avRig` and `sensors` while keeping 2-argument signature backwards compatible. |
| **F10** | **Confirmed** | `packages/core/src/types.ts:169` (`FixtureKind` `'audio-speaker'`); `lighting.ts:26` (`powerWatts: 500` hardcoded guess); `lighting.ts:156` (`simulateStageLightingScenario` short-circuits `'audio-speaker'` as `'planning-only'`); `equipmentP0.ts:285` (`validateDmxPatch` skips `'audio-speaker'`); `types.ts:692-693` (`splDbAt1m` / `coverageAngleDeg` unused by any acoustic solver). | Build real `AUDIO_CATALOG` + `packages/core/src/acoustics.ts` SPL heatmap/cone/impedance/70V-100V/time-alignment solver + `StageFixture` integration. |
| **F11** | **Confirmed** | `packages/core/src/catalog.ts:30-31,76-77` vs `142-231` and `catalog.ts:729-750` (`effectiveHeadVShiftPct`): fixed-lens entries without `projectionOffsetPct`/`nativeVOffsetPct` are treated as `0%` vertical offset. Fixed short-throw projectors like Epson EB-L210SF have a published offset ratio (`11:1`) that must be verified from official specs, not guessed. | Verify EB-L210SF offset and add optical frustum tests covering fixed vertical offset behavior. |
| **F12** | **Confirmed** | `AGENTS.md:7` states `"21 alat veldlux-mcp"`, `ARCHITECTURE.md:14` states `"22 MCP Tools"`, `.agents/skills/veldlux-ops/SKILL.md:7` states `"28 MCP tools"`, whereas `packages/mcp-server/src/server.ts:41` exports `export const MCP_TOOL_COUNT = 29` (confirmed by counting 29 `server.tool(` declarations). | Update all docs to match the exact live `MCP_TOOL_COUNT` after adding the new catalog, signal-chain, acoustic, and sensor MCP tools in Phases 3–8. |

## 2. Audio Playback Audit (`PlayDock.tsx`, `Viewport3D.tsx`, `videoTexture.ts`, `media.ts`)

- **Findings**:
  1. `apps/web/src/lib/videoTexture.ts:104`: `element.muted = true; // autoplay-safe; UI can unmute on user gesture` permanently mutes every `<video>` texture element at creation time (`state.muted = true` at line 115), and no UI control or Web `AudioContext` unmute/routing handler adjusts `HTMLVideoElement.muted` or `volume`.
  2. `apps/web/src/components/PlayDock.tsx:1949-1956`: `grp.muted` (`{grp.muted ? 'Muted' : 'Live'}`) toggles visual group blackout (`prepareActiveProjectors` in `photometrics.ts:44` skips muted groups), NOT HTMLVideoElement audio output.
  3. **Memory cleanup**: `videoTexture.ts:445` properly calls `URL.revokeObjectURL(resolved.objectUrl)` on stale async loads, so no leaked blob URL bug was observed in the loader path.
  4. **Summary**: There is currently no audio playback mixer / Web Audio node / unmute button for video elements in `PlayDock`/`Viewport3D` — recorded here for transparency before implementing the physical Sound System catalog & acoustic SPL planner (`AUDIO_CATALOG` + `acoustics.ts`).

## 3. Web Scraping Tooling Check (`nginjen-scrape`)

- Checked `~/.agents/skills/nginjen-scrape/SKILL.md` and `scripts/nginjen.py`: requires `NGINJEN_API_KEY` env var or `~/.config/nginjen/api_key`. Both are unset in the current environment (`NGINJEN_API_KEY=UNSET`).
- Sourcing therefore uses verified live web access (`search_web` + direct `curl` page/datasheet downloads opened and inspected directly) without bypassing credentials or inventing values. Unreachable or unverified retailer prices are explicitly left as `prices: []` and logged in `docs/data/SOURCING_BACKLOG.md`.

## 4. Audit Lanjutan (E1–E3 Hardening PR #28)

### E1 — UI (`EquipmentInventoryPanel`, `Viewport3D`, `InspectorPanel`, `AddProjectorPopover`)
- **Findings fixed**:
  1. `Viewport3D.tsx:414` retained a legacy hex `ctx.fillStyle = '#090d14'` when clearing static atlas tiles; updated to Prism Carbon `#0C0D10` (`DESIGN.md`).
  2. `InspectorPanel.tsx:2502` previously showed `LIGHTING_CATALOG` and DMX fields for `audio-speaker` fixtures; fixed in `4535c90` to populate `AUDIO_CATALOG` and expose `ampChannelId`, `tapW`, and `servesZoneId`.
  3. Verified `Viewport3D.tsx` GPU cleanup (`layerGeometries`, `proceduralTextures`, `staticAtlasObj`, `packedRef`, `shadowAtlasRT`, `depthMat`, `layerMaterials`, `partitionHighlightGeos`, and `AcousticSplGridOverlay` `InstancedMesh` all invoke `.dispose()` inside `useEffect` cleanups) and window/canvas event listener teardown.
  4. Verified `AddProjectorPopover.tsx` ARIA combobox semantics (`role="dialog"`, `role="combobox"`, `aria-controls`, ArrowUp/ArrowDown/Escape keyboard navigation), full filter set, and synchronous `<select>` option synchronization.

### E2 — `ProjectStore` & `LiveSync`
- **Verified**: `avRig`, `sensors`, `rackPosition`, `audienceZones`, `audienceTestPoints`, and manual rig edits (`SET_AV_RIG_LOCKED`, `UPDATE_AV_RIG_NODE`, `UPDATE_AV_RIG_LINK`) all transition atomically through `ProjectStore.dispatch()` with 60-frame `past`/`future` undo/redo stacks and monotonic `revision` increments.
- **Verified**: `SIMULATE_BLOCKED_COMMANDS` blocks all geometry/equipment/rig mutators when `workspaceMode === 'simulate'`.
- **Verified**: `sync.ts` (`createInMemorySyncPair` + `applyRemoteState`) prevents `STATE_SYNC` echo loops using `originClientId` & `suppressBroadcast`, and `importFlxJson` / `exportFlxJson` preserves unknown top-level and `veldluxExtensions` fields losslessly with `schemaVersion: '2.1'`.
- **Browser Draft Boundary**: `localStorage` draft persistence (`veldlux_studio_v2_saved_snapshot`) relies on browser quota (`try/catch` guarded); oversized binary blobs remain isolated in `veldlux-media` IndexedDB via `media-library://<assetId>`.

### E3 — MCP Server Input Validation & Tool Parity (`packages/mcp-server/src/server.ts`)
- **Hardened**: Added explicit `.max()` string lengths and `.finite().min().max()` numeric bounds to `search_equipment_catalog`, `get_equipment_spec`, `simulate_acoustics`, `audit_audio_chain`, and `audit_sensor_coverage` (alongside existing bounded schemas on `set_rack_position`, `manage_audience_zones`, and `update_av_rig`).
- **Verified**: Unknown catalog IDs and unknown node/link IDs return structured `{ found: false }` / `{ error }` JSON responses without mutating state or leaking stack traces; automated integration tests cover all 11 equipment/signal/acoustic/sensor/rack/zone/rig tools (`MCP_TOOL_COUNT = 40`).
