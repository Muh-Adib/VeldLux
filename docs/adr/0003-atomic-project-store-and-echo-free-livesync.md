# ADR-0003: Atomic Domain Commands & Revision-Stamped Echo-Free LiveSync

- **Status**: Accepted
- **Date**: 2026-11-27

## Context
In `v0.1`, callers (`App.tsx`, `InspectorPanel.tsx`, `mcp-server/src/server.ts`) duplicated catalog hydration, fixture defaults, and multi-step `dispatch()` choreography (polluting the Undo stack), while `bridge.ts` echoed `COMMAND -> STATE_SYNC -> REPLACE_PROJECT` back to the sender and dropped browser `Undo`/`Redo`.

## Decision
1. Deepen `ProjectStore` so every user or agent intent (`UPSERT_PROJECTORS`, `UPSERT_FIXTURES`, `ENABLE_CALIBRATION_1TO1`, `APPLY_SURFACE_AND_BLEND`, `EXTRUDE_FLOOR_PLAN`, `APPLY_WARP_AND_MASKS`) executes as a single atomic transition that hydrates catalog/fixture invariants and recomputes affected `ScreenGroup` surfaces and UV slices in one undo frame.
2. Stamp `ProjectStore` state with a monotonic `revision` counter and attach `originClientId` + `revision` to all `SyncTransport` messages (`COMMAND`, `UNDO`, `REDO`, `STATE_SYNC`), ignoring self-originated echoes and exposing both a WebSocket adapter (`ws://127.0.0.1:4310/ws`) and a deterministic in-memory duplex adapter for `bun test`.

## Consequences
- **Single-Step Undo/Redo**: Every action in Web UI or MCP is cleanly undoable in one step and stays synchronized across all connected clients.
- **Zero Duplication**: UI and MCP adapters become thin translators over `ProjectStore`.
