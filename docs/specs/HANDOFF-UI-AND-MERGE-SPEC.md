# BMAD Spec — A04 Slice 9 Handoff UI Wiring & MVP Integration (`main`)

## 1. Brief & Scope
Complete the remaining A04/F-11 UI export surface on top of `origin/automation/veldlux-mvp` (`8888b8e`) and `feat/equipment-p0-data-contract` (`432b757`), verify the integrated MVP branch (`F-04`, `F-05`, `F-07`, `F-08`, `A03`, `A04`), and merge to `main` for staging redeploy on `https://staging-veldlux.udp.co.id`.

## 2. Architecture Seam (Zero Business Logic in UI)
- **Pure Core (`@veldlux/core`)**: owns all aggregation, QC cross-check, XLSX/CSV/TXT/SVG/ZIP serialization (`computeEquipmentInventory`, `computeBomQc`, `inventoryToCsv`, `inventoryToXlsx`, `riderToText`, `planToSvg`, `buildHandoffZip`).
- **Thin UI Adapter (`apps/web/src/lib/handoffExport.ts`)**:
  - `buildProjectHandoffArtifacts(project: VeldLuxProject, nowIso: string)` maps a `VeldLuxProject` snapshot and ISO timestamp directly into `@veldlux/core` calls and returns `{ revision, snapshotDate, xlsxBytes, riderText, planSvg, zipBytes }`.
  - `downloadBinary(filename, bytes, mime)` triggers browser file download using `Blob` + `URL.createObjectURL`.
- **Presentation Surfaces**:
  - `EquipmentInventoryPanel.tsx`: keeps existing `Export BOM CSV` & `Export Handoff ZIP` (preserving `equipmentHandoffZip.test.ts` invariants) and adds `Export BOM XLSX` (`data-testid="equipment-inventory-export-xlsx"`).
  - `TopBar.tsx` & `App.tsx`: exposes top-level export buttons for **A3 Plan SVG** (`topbar-export-plan-svg`), **A4 Rider TXT** (`topbar-export-rider-txt`), and **Handoff ZIP** (`topbar-export-handoff-zip`) with non-blocking status feedback.

## 3. Acceptance Criteria & Test Seams
1. `apps/web/test/handoffExport.test.ts` verifies deterministic `zipBytes` (`PK\x03\x04` + all 6 canonical entries), `xlsxBytes` (`PK\x03\x04`), `riderText` (project name, revision, estimated-only disclaimer), and `planSvg` (`<svg`, `420mm`, `297mm`).
2. `bun run typecheck && bun run test && bun run build` exits `0` with all unit tests passing.
3. Independent `/code-review` on `main..HEAD` reports zero unresolved P0/P1 findings.
4. Browser verification on `https://staging-veldlux.udp.co.id/` confirms passwordless HTTP 200, 0 console errors, 3D venue render, F-05 workspace toggle, Equipment Inventory, and export actions.
