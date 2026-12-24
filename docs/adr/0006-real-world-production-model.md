# ADR-0006: Real-World Production Model (Taxonomy, DMX Chains, Power Chains)

- **Status**: Accepted
- **Date**: 2026-12-24
- **Research**: [docs/research/dmx-power-production.md](../research/dmx-power-production.md)

## Context

`FixtureKind` (`packages/core/src/types.ts`) mixed unrelated things in one list: lamps (`led-par`, `moving-head`), a video surface (`led-panel`, `led-board`), audio (`audio-speaker`) and control hardware (`dmx-dimmer`). DMX was two numbers on a fixture (`dmxUniverse`, `dmxAddress`) with no cable, no console, no terminator. Power was a per-fixture wattage with no circuit or link-through limit. Real productions are planned the other way round: a console port feeds a universe down a daisy chain, and a distro circuit feeds a powerCON chain.

The owner decided (2026-12-24): five categories, DMX and power as real cables, no data migration (old files rejected with a clear message), and group rules for the later UI work.

## Decision

1. **Taxonomy (one term per thing).** `ProductionCategory = 'display' | 'lighting' | 'atmosphere' | 'audio' | 'control-power'`. Kinds:
   - Display: `projector`, `led-wall` (separate collections, unchanged).
   - Lighting: `led-par`, `wash`, `moving-head` (`FixtureKind`).
   - Atmosphere: `fog`, `hazer` (`FixtureKind`).
   - Audio: `speaker` (`FixtureKind`).
   - Control & Power: `lighting-console`, `dmx-node`, `dmx-splitter`, `dimmer-pack`, `power-distro` (`ControlPowerKind`, stored in `project.controlDevices`).
   - Removed: `led-panel`, `led-board` (LED Panel now means an LED Wall cabinet, owned by the LED Wall module), `fountain-wash` (→ `wash`), `fog-machine` (→ `fog`), `audio-speaker` (→ `speaker`), `dmx-dimmer` (→ `dimmer-pack` control device).
   - `PRODUCTION_KIND_CATEGORY` + `productionCategoryOf()` are the single mapping.

2. **Separate cable graph, not `AvRigLink`.** New `project.cables: ProductionCable[]` with `kind: 'dmx' | 'power'`, `from`/`to` endpoints `{ itemId, port }`, optional `lengthM` and `specId`. Reasons: `avRig` is synthesized and replaced wholesale by `synthesizeAvRigForProject` and guarded by `SET_AV_RIG_LOCKED`; DMX/power cables are hand-made, per-port and undoable one by one. Keeping them apart means synthesis never deletes a user cable and the AV audit stays untouched. Shared parts are reused: `estimateCableRunM` (length when `lengthM` is missing) and `CABLE_CATALOG` connector ratings.

3. **Port names** (strings, validated by `listDevicePorts`):
   - Console / node: `dmx-out-1..N` (N from datasheet). Universe per port in `portUniverses`.
   - Splitter: `dmx-in`, `dmx-thru`, `dmx-out-1..N`. Each output starts a new segment (same universe).
   - Fixture / dimmer pack: `dmx-in`, `dmx-thru`; `power-in`, `power-out` (only when the datasheet lists a power output).
   - Power distro: `circuit-1..N` (MCB rating + phase per circuit).

4. **Patch stays on the receiver.** `dmxUniverse`/`dmxAddress` remain fixture attributes. `dmxPatchManual: true` marks a manual override; `autoPatchDmx` keeps those and fills the gaps, and the validator warns when a manual patch disagrees with the chain universe. Channel count comes from the DMX mode (`dmxModeName`, else first datasheet mode).

5. **Validators** (`auditProductionRig`, pure): universe overflow (> 512), address overlap, receivers per segment (> 32 unit loads error, > 30 practical warning), missing terminator, terminator mid-chain, Y-split (one port, many cables), segment length > 300 m, universe mismatch, loops, invalid ports; circuit current > MCB (error) or > continuous factor (warning), link current > connector rating, chain units > datasheet link-through limit, unverified limits (warning). Every number cites the research doc or is marked `estimated`.

6. **Auto functions** (pure): `autoPatchDmx` (sequential, no overlap, respects manual patches), `autoChainDmx` and `autoChainPower` (nearest-neighbour order from the source; power chains split when the link limit or the circuit rating would be exceeded).

7. **Catalog.** `CONTROL_POWER_CATALOG` (`catalogs/controlPower.ts`) follows the provenance pattern and passes `catalog:audit --strict`: grandMA3 full-size & compact, ChamSys MagicQ MQ80, ENTTEC ODE MK3, ENTTEC D-SPLIT, Chauvet DJ DMX-4 (all manufacturer-verified), and two `estimated` distro templates (no branded distro datasheet could be opened). Fixtures gain an optional `powerLink` (connectors, link limit per voltage, current per voltage).

8. **Schema.** `CURRENT_SCHEMA_VERSION = '2.2'`. `importFlxJson` throws `ProjectSchemaError` (code `legacy-fixture-kind`) when a file carries removed kinds. No migration. Callers catch it and show the message; nothing crashes.

9. **Group rules** (for the UI agent, recorded here): a general group is a nested folder that may mix categories; a Projection Group is a `ScreenGroup` with role `screen` (shared blend/canvas) and accepts projectors only. The core does not enforce this yet.

## Consequences

- Store commands `UPSERT_CONTROL_DEVICES`, `DELETE_CONTROL_DEVICES`, `CONNECT_CABLES`, `DISCONNECT_CABLES`, `AUTO_PATCH_DMX`, `AUTO_CHAIN_DMX`, `AUTO_CHAIN_POWER` are undoable and blocked in Simulate. Deleting a fixture or device also deletes its cables.
- `collectProjectQualityWarnings` gains `dmx` and `power` categories; BOM lists control/power devices and cables by spec.
- MCP: `manage_production_cabling` and `audit_production_rig` (`MCP_TOOL_COUNT` 40 → 42).
- Old `.flx.json` files with legacy kinds stop opening. This is intended (owner decision 4).
- Known gaps (see research §11): ANSI primary texts not opened, several datasheet limits unverified, no branded distro yet.
