# ADR-0005: Equipment Catalog Provenance, AV Signal Chain, Direct-Field Acoustics, and 3D Sensor Coverage

- **Status**: Accepted
- **Date**: 2026-12-11

## Context

Prior to `v2.1.0`, PrismLux Studio 2.0 contained several hardware-planning and catalog integrity gaps identified in [`docs/AUDIT-EQUIPMENT.md`](../AUDIT-EQUIPMENT.md):

1. Projectors used synthetic or unverified catalog IDs, silent fallback lookups masked unresolved specs, keystone/digital zoom warping did not surface effective pixel retention losses, and UI/inventory panels lacked Brand Mode filtering and Indonesian store price provenance.
2. BOM exports aggregated projectors and generic fixtures only (`fixturePower`), omitting tracking sensors, media servers, display splitters, AVoIP encoders/decoders, 10GbE switches, cabling, and real pro-audio equipment quotes.
3. No pure-core graph existed for multi-projector AV topology selection (direct HDMI, GPU splitters, Multi-PC sync clusters, SDVoE, distributed BrightSign players, LAN streaming), parallel power control (PJLink TCP 4352, RS-232, Companion), 220V/16A MCB circuit budgeting, direct-field speaker SPL simulation, or 3D sensor BVH occlusion auditing.

## Decision

1. **Strict Provenance & Zero-Fabrication Catalog Contracts (`types.ts`, `catalog.ts`, `equipmentP0.ts`, `priceQueue.ts`, `scripts/catalog-audit.ts`)**:
   - Require `ProvenancedValue<T>` (`datasheet` | `user-provided` | `derived`), `specSources[]` (`https://` URLs with ISO `checkedAt`), structured `ports[]`, `ProjectorLensOption` for body-only interchangeable projectors (`EB-PU1008B` / `EB-PU2010B`), and verified `PriceQuote[]` restricted strictly to opened Indonesian store/distributor pages.
   - Normalize IDR price quotes onto a common VAT basis (`11%` effective PPN per DJP **PMK 131/2024**: 12% tariff × 11/12 DPP Nilai Lain) before computing medians, spread (>25%), or BOM budgets, and flag `singleSource` quotes cleanly.
   - Enforce `validateCatalogProvenance({ requireStrictManifests: true, failOnStaleQuotes: true })` (plus `auditCatalogConsistency` checks for aspect ratio parity, port/control parity, unique SKUs, `https://` URLs, and 30-day freshness) via `bun run catalog:audit --strict` across projectors (`22`), sensors (`8`), audio (`17`), media servers/controllers/AVoIP/10GbE switches/serial gateways/cables/power/rigging/screens (`37`), lighting (`7`), LED walls (`3`), and atmosphere (`4`).
   - Expose explicit `unresolved-spec` and `Harga belum terverifikasi` states instead of silent fallback defaults, and track unquoted or B2B leads in [`docs/data/SOURCING_BACKLOG.md`](../data/SOURCING_BACKLOG.md).

2. **Brand Mode Search & Extended IDR BOM (`catalogSearch.ts`, `equipment.ts`, `bomExport.ts`, `bomXlsx.ts`, `riderDoc.ts`)**:
   - Provide framework-independent Brand Mode faceting (`brands`, `technologies`, `categories`) and token normalization (`EBL210SF` / `V11HA75080`) shared identically between `AddProjectorPopover` and MCP tools (`search_equipment_catalog`, `get_equipment_spec`).
   - Append `unit_price_idr`, `total_price_idr`, and `price_source` columns after `notes` in CSV/XLSX exports while preserving legacy column positions and 7-row empty-rig compatibility.

3. **AV Signal Chain Engine (`signalChain.ts`, `signalChainDiagram.ts`, `ProjectStore.avRig`)**:
   - Model all 6 infrastructure methods plus parallel control planes (`pjlink`, `rs232`, `vendor-software`, `companion`, `manual`) as a per-node port capacity graph (`used <= capacity`), with explicit `displayTech` (`'3LCD' | 'DLP' | 'LCoS' | 'LCD' | 'other'`) blend consistency, catalog link bandwidths + IGMP snooping check, optical TX/RX extenders on `>50 m` runs, dedicated Ethernet-to-RS-232 serial gateways, FFD circuit bin-packing (`220V/230V`, configurable MCB + 3-phase), persistent 3D `rackPosition` (`SET_RACK_POSITION`), manual rig edits & lock guard (`SET_AV_RIG_LOCKED`), accessible color+dash SVG routing diagrams, and schema `2.1` lossless `.flx.json` persistence.

4. **Direct-Field Acoustics & 3D BVH Sensor Coverage (`acoustics.ts`, `sensors.ts`, `catalogs/audio.ts`)**:
   - Compute free-field direct SPL (`sensitivity + 10*log10(P_drive) - 20*log10(max(d, 1))` clamped at peak/continuous max SPL with H×V off-axis rolloff and incoherent summation), per-point `headroomDb` with configurable `crestFactorDb` & `operatingLevelDb`, polygon/zone SPL & named test-point summaries (`summarizeAudienceZoneAcoustics`), 3D `InstancedMesh` SPL heatmap overlay, order-independent per-channel low-Z impedance (`ampChannelId`) and strict 70V/100V tap validation (`amp-no-70v`), per-zone `343 m/s` acoustic delays (`servesZoneId`), and **ITU-R BT.1359** A/V lip-sync detectability (`-45 ms` sound-advanced / `+125 ms` sound-delayed) excluding RT60/early reflections.
   - Evaluate `SensorHead` 3D FOV frustum & panoramic `planar-scan` LiDAR coverage (`pointSpacingMm`), floor/wall target coverage, overlapping IR ToF crosstalk interference, hardware sync requirements, and camera-projector calibration task tracking via `auditSensorCoverage()`.

## Consequences

- `bun run catalog:audit --strict` fails fast if any catalog entry breaks optical bounds, loses provenance URLs, duplicates SKUs, or introduces stale/fabricated prices.
- Every UI panel remains a thin Prism Carbon projection over `@veldlux/core` contracts with parity across all `40` live `veldlux-mcp` tools (enforced automatically by `bun run release:check`).
- Acoustic and sensor simulations carry explicit `limitations[]` metadata so operators understand direct-field (`no RT60`), Manhattan cable estimate, and geometric bounds before field deployment.
