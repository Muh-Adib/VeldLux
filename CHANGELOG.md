# Changelog

All notable changes to **PrismLux Studio** (`Muh-Adib/VeldLux`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- _No unreleased changes yet._

## [2.1.0] - 2026-12-11

### Added
- Manufacturer-verified catalogs (`PROJECTOR_CATALOG`, `SENSOR_CATALOG`, `AUDIO_CATALOG`, `MEDIA_SERVER_CATALOG`, `DISPLAY_CONTROLLER_CATALOG`, `AVOIP_CATALOG`, `SWITCH_CATALOG`, `CABLE_CATALOG`, `POWER_CATALOG`) backed by official datasheets and 34 verified Indonesian store IDR quotes (`docs/data/CATALOG_REPORT.md`), enforced by `bun run catalog:audit --strict`.
- Pure-core Brand Mode search (`searchCatalog`) and Prism Carbon `AddProjectorPopover` brand facets, normalized token matching (`EBL210SF` / `V11HA75080`), verified/price badges, and optical shift/LAN indicators.
- Keystone & digital-zoom effective pixel retention telemetry (`computeKeystonePixelRetention`, `effectiveMmPerPx`) in `optics.ts`.
- Extended BOM IDR pricing & store provenance across `computeEquipmentInventory`, `bomExport.ts`, `bomXlsx.ts`, `riderDoc.ts`, and `EquipmentInventoryPanel`.
- AV Signal Chain Engine (`signalChain.ts`) supporting all 6 topologies, parallel PJLink/RS-232/Companion control, 220V/16A MCB circuit sizing, mixed 3LCD/DLP blend alerts, and `SET_AV_RIG` / `SET_INFRASTRUCTURE_METHOD` store commands.
- Direct-field Acoustic SPL simulator & 70V/100V + low-Z audio chain auditor (`acoustics.ts`), `'spl'` heatmap mode, speaker dispersion cones in `Viewport3D`, and `AUDIO_CATALOG` integration in `StageFixture` (`audio-speaker`).
- 3D Sensor Coverage & BVH occlusion engine (`sensors.ts`) using `raycastVenue()`, point density metrics, USB cable limit checks, and `UPSERT_SENSORS` / `DELETE_SENSOR` store commands.
- 8 new MCP tools (`search_equipment_catalog`, `get_equipment_spec`, `get_signal_chain`, `set_infrastructure_method`, `audit_signal_chain`, `simulate_acoustics`, `audit_audio_chain`, `audit_sensor_coverage`) bringing `MCP_TOOL_COUNT` to `37`, plus ADR-0005.

### Changed
- Added real manufacturer fixtures, LED panels, and hazers (`Chauvet Rogue R2X Wash`, `Robe Robin LEDBeam 150`, `Absen Polaris PL2.5 Pro`, `MDG ATMe`, `Look Solutions Unique 2.1`) to `equipmentP0.ts`.
- Upgraded `EquipmentInventoryPanel` to Prism Carbon styling with AV Signal Chain selector, IDR budget banner, acoustic SPL summary, and sensor coverage card.

### Fixed
- Replaced silent catalog fallbacks with explicit `DEFAULT_PROJECTOR_SPEC_ID = 'unresolved-spec'` and `resolveProjectorSpec()`, fixed F6 custom resolution inputs, and synced F7 `specId` editing state.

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
