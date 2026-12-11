# ADR-0005: Equipment Catalog Provenance, AV Signal Chain, Direct-Field Acoustics, and 3D Sensor Coverage

- **Status**: Accepted
- **Date**: 2026-12-11

## Context

Prior to `v2.1.0`, PrismLux Studio 2.0 contained several hardware-planning and catalog integrity gaps identified in [`docs/AUDIT-EQUIPMENT.md`](../AUDIT-EQUIPMENT.md):

1. Projectors used synthetic or unverified catalog IDs, silent fallback lookups masked unresolved specs, keystone/digital zoom warping did not surface effective pixel retention losses, and UI/inventory panels lacked Brand Mode filtering and Indonesian store price provenance.
2. BOM exports aggregated projectors and generic fixtures only (`fixturePower`), omitting tracking sensors, media servers, display splitters, AVoIP encoders/decoders, 10GbE switches, cabling, and real pro-audio equipment quotes.
3. No pure-core graph existed for multi-projector AV topology selection (direct HDMI, GPU splitters, Multi-PC sync clusters, SDVoE, distributed BrightSign players, LAN streaming), parallel power control (PJLink TCP 4352, RS-232, Companion), 220V/16A MCB circuit budgeting, direct-field speaker SPL simulation, or 3D sensor BVH occlusion auditing.

## Decision

1. **Strict Provenance & Zero-Fabrication Catalog Contracts (`types.ts`, `catalog.ts`, `equipmentP0.ts`, `scripts/catalog-audit.ts`)**:
   - Require `ProvenancedValue<T>` (`datasheet` | `user-provided` | `derived`), `specSources[]` (`https://` URLs with ISO `checkedAt`), structured `ports[]`, and verified `PriceQuote[]` restricted strictly to opened Indonesian store/distributor pages.
   - Enforce `validateCatalogProvenance({ requireStrictManifests: true })` via `bun run catalog:audit --strict` across projectors (`22`), sensors (`8`), audio (`17`), media servers/controllers/AVoIP/switches/cables/power (`24`), lighting (`7`), LED walls (`3`), and atmosphere (`4`).
   - Expose explicit `unresolved-spec` and `Harga belum terverifikasi` states instead of silent fallback defaults, and track unquoted or rejected leads in [`docs/data/SOURCING_BACKLOG.md`](../data/SOURCING_BACKLOG.md).

2. **Brand Mode Search & Extended IDR BOM (`catalogSearch.ts`, `equipment.ts`, `bomExport.ts`, `bomXlsx.ts`, `riderDoc.ts`)**:
   - Provide framework-independent Brand Mode faceting (`brands`, `technologies`, `categories`) and token normalization (`EBL210SF` / `V11HA75080`) shared identically between `AddProjectorPopover` and MCP tools (`search_equipment_catalog`, `get_equipment_spec`).
   - Append `unit_price_idr`, `total_price_idr`, and `price_source` columns after `notes` in CSV/XLSX exports while preserving legacy column positions and 7-row empty-rig compatibility.

3. **AV Signal Chain Engine (`signalChain.ts`, `ProjectStore.avRig`)**:
   - Model all 6 infrastructure methods plus parallel control planes (`pjlink`, `rs232`, `vendor-software`, `companion`, `manual`) as undoable `ProjectStore` state (`SET_AV_RIG`, `SET_INFRASTRUCTURE_METHOD`) persisted losslessly in `.flx.json`.
   - Validate passive copper distance bounds, GPU/splitter output capacities, switch port counts, 10GbE SDVoE bandwidth, 220V/16A MCB circuits (`3520 W` peak / `2816 W` 80% continuous ceiling), mixed `3LCD` vs `DLP` blend groups, and PJLink/LAN gaps.

4. **Direct-Field Acoustics & 3D BVH Sensor Coverage (`acoustics.ts`, `sensors.ts`, `catalogs/audio.ts`)**:
   - Compute free-field direct SPL (`sensitivity + 10*log10(P) - 20*log10(d)` clamped at continuous max SPL with H×V off-axis rolloff and incoherent summation), `'spl'` heatmap telemetry, low-Z impedance / headroom, 70V/100V tap sum <= 80% amp ceiling, `343 m/s` acoustic alignment delays, and A/V lip-sync budget with explicit `limitations[]` excluding room modes/RT60.
   - Evaluate `SensorHead` 3D FOV frustum coverage, `raycastVenue()` BVH pillar/wall occlusion, distance-dependent spatial density (`mm/px`), and USB/PoE cable limits via `auditSensorCoverage()`.

## Consequences

- `bun run catalog:audit --strict` fails fast if any catalog entry breaks optical bounds, loses provenance URLs, or introduces fabricated prices.
- Every UI panel remains a thin Prism Carbon projection over `@veldlux/core` contracts with parity across all `37` live `veldlux-mcp` tools.
- Acoustic and sensor simulations carry explicit `limitations[]` metadata so operators understand direct-field and geometric bounds before field deployment.
