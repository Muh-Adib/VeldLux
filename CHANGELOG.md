# Changelog

All notable changes to **PrismLux Studio** (`Muh-Adib/VeldLux`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed (BREAKING — ADR-0006)
- Production taxonomy: five categories (`Display`, `Lighting`, `Atmosphere`, `Audio`, `Control & Power`) via `PRODUCTION_KIND_CATEGORY` / `productionCategoryOf()`. `FixtureKind` is now `led-par | wash | moving-head | fog | hazer | speaker`. Removed `led-panel`, `led-board` (LED Panel = LED Wall cabinet), `fountain-wash` (→ `wash`), `fog-machine` (→ `fog`), `audio-speaker` (→ `speaker`), `dmx-dimmer` (→ `dimmer-pack` control device). `StageFixture.panelSize` removed; the Magic Splash preset loses its LED sign "panel" fixture.
- Schema `2.2`: `importFlxJson` throws `ProjectSchemaError` (`legacy-fixture-kind`) for files with removed kinds; the web snapshot validator rejects them with a clear reason. No data migration (owner decision).
- Lighting & FX quick-add drops `+ Board` and `+ DMX` (control/power devices get their own list later); `+ Audio` adds a `speaker`.
- MCP `lighting_upsert_batch` accepts the new kinds plus optional `specId` / `dmxModeName`; `flx_import_export` returns a JSON error instead of throwing on legacy files.

### Added
- Real DMX and power cables (`project.controlDevices`, `project.cables`, `packages/core/src/productionRig.ts`): port model per datasheet, `auditProductionRig()` (512-slot overflow, address overlap, 32 unit loads / 30 practical per segment, missing or mid-chain 120 Ω terminator, Y-split, 300 m segment, universe mismatch, loops; MCB circuit load and 80% continuous warning, phase supply, connector rating, datasheet power link-through limits), `autoPatchDmx()` (mode footprint, manual overrides kept), `autoChainDmx()` and `autoChainPower()` (nearest neighbour).
- `CONTROL_POWER_CATALOG` (`catalogs/controlPower.ts`): grandMA3 full-size & compact, ChamSys MagicQ MQ80, ENTTEC ODE MK3, ENTTEC D-SPLIT, Chauvet DJ DMX-4 (manufacturer-verified, accessed 2026-12-24) and two `estimated` distro templates. Lighting: Chauvet DJ SlimPAR Q12 BT; Rogue R2X Wash gains all 8 DMX personalities and power-link data (8 @ 230 V). Strict audit covers power-link and control/power entries.
- Store commands `UPSERT_CONTROL_DEVICES`, `DELETE_CONTROL_DEVICES`, `CONNECT_CABLES`, `DISCONNECT_CABLES`, `AUTO_PATCH_DMX`, `AUTO_CHAIN_DMX`, `AUTO_CHAIN_POWER` (undoable, blocked in Simulate); cables to deleted items are pruned.
- Quality warnings categories `dmx` / `power`; BOM lines for control/power devices and production cables.
- MCP tools `manage_production_cabling` and `audit_production_rig` (`MCP_TOOL_COUNT` 40 → 42).
- Docs: `docs/research/dmx-power-production.md`, `docs/adr/0006-real-world-production-model.md`, GLOSSARY production terms. Tests: `packages/core/test/production-rig.test.ts`, `packages/mcp-server/test/mcp-production-rig.test.ts`, `apps/web/test/legacyFixtureKinds.test.ts`.

### Fixed
- Axis locks (`Pos X/Y/Z`, `Pitch`, `Yaw`, `Roll`) blocked projector targeting: `UPSERT_PROJECTORS` applied every lock to every edit, and the Aim (`T`) gizmo held locked Pitch/Yaw (and hid itself when both were locked or the projector was locked). Locks now hold manual transforms only. The command takes `source: 'manual' | 'aim' | 'agent'` (default `'manual'`): aim overwrites Pitch/Yaw/Roll but keeps locked position axes, and MCP projector tools (`source: 'agent'`) are not blocked. The Inspector explains this ("Kunci hanya untuk gerakan manual; aim tetap bisa"). Regression tests in `packages/core/test/axis-lock-targeting.test.ts`.
- Projector screen-size readouts were inconsistent: the viewport HUD showed the nominal frustum (`6.39×3.59 m · 289"`) while the Inspector paired the on-surface footprint width (`7.58×3.95 m`) with the nominal diagonal (`289"`). New pure `resolveProjectedImageSize()` in `@veldlux/core` (with `diagonalInches()`) is now the only source for Inspector and PlayDock; every diagonal equals `round(hypot(w, h))` in inches from the cm-rounded W×H shown. With 4-corner warp on, the on-surface size uses the warp quad. Regression + invariant tests in `packages/core/test/projected-image-size.test.ts`.

### Changed
- Viewport projector HUD is now compact (identity, `DIGITAL WARP`/clearance status, prev/next and Settings actions). Throw, TR/FOV, size, pitch/yaw, lumen, lux and mm/px live only in the Inspector, which now shows `On-Surface Size` plus a `Nominal` line (and top/bottom width when keystoned).
- Default rig synthesis is unchanged (legacy estimated `cable-hdmi2-copper-10m` / `cable-hdmi2-aoc-50m` / `cable-dp14-copper-5m` / `cable-rs232-db9-15m` / `cable-bnc-genlock-50m` remain `provenance: 'estimated'` without reach tiers).

### Added
- Unified scene items: Lighting & FX fixtures (incl. fog/hazer atmosphere) and LED walls now behave like projectors in Scene Layers — select, rename (double-click/F2), duplicate, hide, lock, delete (Delete key or menu, Undo/Redo) and group with projectors via the same `Group Selected` flow. New `sceneItems.ts` in `@veldlux/core` (`listSceneItems`, `findSceneItem`, `planDuplicateSceneItemIds` + per-kind adapters) and store commands `RENAME_SCENE_ITEM`, `DUPLICATE_SCENE_ITEMS`, `DELETE_SCENE_ITEMS`, `SET_SCENE_ITEM_FLAGS`, `SET_SCENE_ITEMS_GROUP` (blocked in Simulate). `CREATE_GROUP_FROM_SELECTION` accepts optional `itemIds`; `DELETE_GROUP` returns fixture/LED members to independent. Locked fixtures/LED walls keep position/target/origin/rotation on edit. New optional fields `groupId`/`locked`/`hidden` on `StageFixture` and `LedWallGroup`, `hidden` on `ProjectorHead` (exported as FieldLux `visible`); no schema bump, `.flx.json` round-trip stays lossless. Each row has a 24 px actions menu button (`aria-haspopup="menu"`, `menuitem` roles, Esc closes) and an eye toggle (`aria-pressed`). `+ LED` quick-add sits in Lighting & FX. Tests: `packages/core/test/unified-scene-items.test.ts`, `apps/web/e2e/unified-scene-items.spec.ts`.
- **Draw Floor** (`packages/core/src/drawFloor.ts`, rail `rail-draw-floor`): draw a floor polygon in meters on the datum plane when a venue has no 3D model file. Pure `validateFloorPolygon` (≥3 finite unique points, area > 0, no self-intersection, CCW-normalized orientation), `snapFloorPoint` (vertex > edge > grid, Shift = ortho), `pointAtLength` (numeric side length) and `drawFloorReducer` (add / Backspace / close / Esc). Drawn floors are stored as `FloorPlanRoomPolygon` with `drawn: true` in `venue.floorPlan` (lossless `.flx.json`), extruded into their own `layer-drawn-floor-*` receiver layer (BVH raycast, lux / mm-per-px), listable, vertex-editable and deletable via the undoable `SET_DRAWN_FLOORS` command. Keyboard-only entry by coordinates + side length/direction.
- **Calibrate** (`packages/core/src/modelCalibration.ts`, rail `rail-calibrate-model`) for imported FBX/GLB/OBJ (and DXF/DWG plans via the plan ruler): (a) two picked points + real distance, (b) real size of one bounding-box axis, (c) source unit `mm`/`cm`/`m`/`inch`/`ft` and source up-axis `Y`/`Z`. Per-model `Venue.calibration` (with loader baseline for Reset) is persisted in `.flx.json` `venueMeta` and replayed on rehydration; undoable `CALIBRATE_VENUE_MODEL` registers transformed buffers under a content-addressed venue id (`@c…`/`@f…`) so Undo/Redo and the MCP BVH stay in sync (browser re-uploads the mesh on id change; server replays the same command). Panel shows W×D×H in meters and warns when the model is < 3 m or > 500 m. No new MCP tools (`MCP_TOOL_COUNT` stays 40).
- E2E `apps/web/e2e/draw-floor-calibration.spec.ts`; unit tests `packages/core/test/draw-floor.test.ts`, `packages/core/test/model-calibration.test.ts`.
- `VERIFIED_CABLE_CATALOG` (`packages/core/src/catalogs/signalPath.ts`, merged into `CABLE_CATALOG`): 11 datasheet-verified cables/connectors (accessed 2026-12-23) — Kramer C-HM/HM/PRO passive HDMI (4K60 4:4:4 ≤ 6.1 m, 4K60 4:2:0 ≤ 12 m, 1080p60 ≤ 19.5 m), Kramer CLS-AOCH/60 HDMI AOC (4K60 4:4:4 ≤ 100 m), VESA DP80 passive (UHBR20 ≤ 1 m) & DP80LL active (≤ 3 m), Canare L-5.5CUHD (12G-SDI ≤ 100 m) & L-2.5CHD (12G-SDI ≤ 38 m), Neutrik powerCON TRUE1 NAC3F-TRUE1-S (16 A), powerCON NAC3FXXA-W-S (16 A EU / 20 A UL), SCHURTER 4782 IEC C13 (10 A), Neutrik speakON NL4FXX-W-S (37 A) and XLR NC3FXX (16 A, < 50 V).
- `SIGNAL_PROCESSOR_CATALOG` with new `signal-processor` category (`SignalProcessorSpec`): Blackmagic ATEM 1 M/E Constellation 4K & HD (video switchers), Videohub 20x20 12G (matrix router), Mini Converter SDI Distribution 4K (1→8 DA), Teranex Mini HDMI to SDI 12G (up/down scaler), Atlona AT-HDR-EX-100CEA TX/RX (HDBaseT 4K60 4:4:4 ≤ 100 m CAT6/6a/7, HDMI input ≤ 5 m @4K / ≤ 10 m @1080p). Three IDR quotes from Tokocamzone (Videohub 20x20 12G Rp59.080.000, ATEM 1 M/E Constellation HD Rp25.497.000, SDI Distribution 4K Rp8.978.000; PPN basis unknown, single source).
- `cableReach.ts`: `resolveCableReach` (datasheet format→length tiers, payload-based coverage, `datasheet`/`derived` provenance, SDI default 4:2:2, HDMI/DP default 4:4:4), `planVideoCableRun` (shortest-adequate verified cable, passive first, else HDBaseT/fiber extender), `checkPowerConnectorCapacity` (load A vs rated A), `estimateCableRunM`.
- `auditSignalChain`: `cable-format-*` errors when a video link exceeds the reach tier for its format (explicit `AvRigLink.videoFormat` or derived from the downstream projector @ 60 Hz), `device-reach-*` errors for extender port limits, and signal-processor input/output capacity checks. `planProjectorCableRuns(project)` placement helper and opt-in `synthesizeAvRigForProject(..., { preferVerifiedCables: true })`.
- `collectProjectQualityWarnings`: new `cable-over-spec` category in group `signal` (also a `signal` filter chip in `EquipmentInventoryPanel`). `validateCatalogProvenance` now runs `auditSignalPathCatalogs` (tiers must cite datasheets, `maxLengthM` = longest tier, processor port/count parity, verified power connectors need `ratedCurrentA`).


## [2.1.0] - 2026-12-11

### Added
- Manufacturer-verified catalogs (`PROJECTOR_CATALOG`, `SENSOR_CATALOG`, `AUDIO_CATALOG`, `MEDIA_SERVER_CATALOG`, `DISPLAY_CONTROLLER_CATALOG`, `AVOIP_CATALOG`, `SWITCH_CATALOG`, `CABLE_CATALOG`, `POWER_CATALOG`) backed by official datasheets and 34 verified Indonesian store IDR quotes (`docs/data/CATALOG_REPORT.md`), enforced by `bun run catalog:audit --strict`.
- Unified `buildProjectInventory(project)` across panel/CSV/XLSX/ZIP/Rider/PDF exports, added `ProjectorLensOption` companion BOM lines for body-only projectors, and added `SUPPORTING_EQUIPMENT_CATALOG` (Chief/Doughty rigging, Da-Lite screen, APC SRT3000XLI UPS, Furman CN-3600SE power sequencer, Klotz speakON).
- Per-node port capacity graph enforcement (`signalChain.ts`), SDVoE source-feed encoder sizing, 10G switch provisioning, Lightware HDMI20-OPTC optical TX/RX extenders on `>50 m` runs, Moxa/Global Cache RS-232 serial gateways, FFD MCB bin-packing, per-link bandwidths, 3D AV Rack marker + `set_rack_position` MCP tool, manual AV rig editor + lock (`update_av_rig` MCP tool), and accessible SVG/PNG routing diagram + Rider section.
- Acoustics & Sensor upgrades: 1 m far-field floor, `operatingLevelDb` & `crestFactorDb` peak headroom, polygon `AudienceZone` + named `AudienceTestPoint` summaries (`manage_audience_zones` MCP tool), ITU-R BT.1359 A/V lip-sync detectability, order-independent low-Z per-channel impedance + strict `amp-no-70v` check, 3D `InstancedMesh` SPL heatmap overlay, panoramic `planar-scan` LiDAR (`pointSpacingMm`), IR ToF crosstalk detection, hardware sync checks, and schema `2.1` lossless `.flx.json` migration (`MCP_TOOL_COUNT = 40` enforced by `release:check`).
- Normalization of IDR price quotes to PMK 131/2024 11% effective PPN basis (`singleSource` flagging, `catalog:price-queue` CLI, UI audit badges, and filterable Quality & Sourcing Warnings in panel & Rider).

### Changed
- **Explicit Test Expectation Updates (PR #28 Review Transparency)**:
  - `packages/core/test/realistic-physics-optics.test.ts`: restored strict `hasDigitalImageShift` coverage with an explicit 3-entry legacy allowlist (`viewsonic-ls711hd`, `benq-lh820st`, `optoma-zh450st`) so newly verified projectors cannot omit digital shift specs.
  - `packages/core/test/signal-chain.test.ts`: updated `multi-pc-cluster` expected `videoLinkCount` from `30` to `38` because 4 cable runs `>50 m` now synthesize 3 links each (`workstation -> TX -> fiber -> RX -> projector`) via `lightware-hdmi20-optc-tx220/rx220`.
  - `packages/core/test/acoustics.test.ts`: updated A/V sync test fixture `videoChainLatencyMs` from `70` to `85` ms because ~30.6 ms acoustic propagation delay kept `70 ms` within ITU-R BT.1359's `[-45 ms, +125 ms]` detectability window.
- Added real manufacturer fixtures, LED panels, and hazers (`Chauvet Rogue R2X Wash`, `Robe Robin LEDBeam 150`, `Absen Polaris PL2.5 Pro`, `MDG ATMe`, `Look Solutions Unique 2.1`) to `equipmentP0.ts`.
- Upgraded `EquipmentInventoryPanel` to Prism Carbon styling with AV Signal Chain selector, IDR budget banner, acoustic SPL summary, and sensor coverage card.

### Fixed
- Replaced silent catalog fallbacks with explicit `DEFAULT_PROJECTOR_SPEC_ID = 'unresolved-spec'` and `resolveProjectorSpec()`, enforced Sutherland–Hodgman raster clipping in `computeKeystonePixelRetention`, filtered non-finite SPL contributors in `sumIncoherentSplDb`, fixed `AUDIO_CATALOG` selection in `InspectorPanel`, completed `AddProjectorPopover` filters & ARIA combobox, and synced F7 `specId` editing state.

## [2.0.1] - 2026-12-11

### Fixed
- Removed Docker `.git` copy that failed in Coolify's stripped build context and added runtime `SOURCE_COMMIT` resolution for `/version.json` and `window.__VELDLUX_BUILD__` in `packages/mcp-server/src/bridge.ts`.

## [2.0.0] - 2026-12-11

### Added
- PrismLux Studio 2.0 **Prism Carbon** design system (`DESIGN.md`) with floating glass capsules, warm amber-coral primary accent (`#FF7849`), mint (`#2EE6A6`), violet (`#C084FC`), accessible contrast, and icon-first tool rails.
- Full-surface workspace panels including Project Switcher modal, Settings & Preferences drawer/modal, Simulation & Calibrated Lux controls, and Login/Account modal flow.
- Release version history and adaptive roadmap governance (`GLOSSARY.md`, `ROADMAP.md`, `ADR-0004`, `RELEASE-VERSIONING-AND-ROADMAP-SPEC.md`).
- Automated release guardrail CLI (`bun run release:check`, `bun run release:cut`) and GitHub Actions CI enforcement.
- Full SemVer (`version`) and 7-char git `sha` exposure in `/version.json`, `window.__VELDLUX_BUILD__`, and `TopBar` badge even inside Coolify Docker builds.

### Changed
- Unified workspace manifests (`package.json`, `@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`) from `1.0.0` baseline to SemVer `2.0.0`.
- Upgraded Docker builder context to pass minimal `.git` metadata (`HEAD`, `refs`, `packed-refs`) for deterministic `sha` resolution while keeping `.git` excluded from the runtime image.

### Fixed
- Resolved staging `/version.json` `"sha": "dev"` fallback when Coolify builds images without `SOURCE_COMMIT` or the `git` binary in `builder`.
