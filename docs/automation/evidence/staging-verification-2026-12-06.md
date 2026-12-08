# Staging Verification & Asset Licensing Audit — 2026-12-06

## 1. Environment Under Test
- **URL**: `https://staging-veldlux.udp.co.id/`
- **Coolify Application**: `veldlux-staging` (`dvcumch3wwsx6fhq6hppdws5`)
- **Live Commit Verified**: `c4e7727707e0bcf57e5f3cd8eb0317578d9ecd7a` (`c4e7727`, deployment `vdrqey13elb0lxfb8iocbpcw`, `status: "finished"`)
- **Basic Auth**: Disabled (`is_http_basic_auth_enabled: false`, `hasAuthHeader: false`) per explicit owner directive.

## 2. Live Browser Verification Results (Playwright Chromium 1.49.1)
Command: headless Chromium with WebGL/SwiftShader (`viewport: 1440x900`) against `https://staging-veldlux.udp.co.id/`:
- **Root HTTP**: `200 OK`, `/healthz`: `200 OK` (`ok`), `/magic-splash/WAHANA_1.fbx`: `200 OK` (`application/octet-stream`), `failedRequests: []`.
- **WebGL Canvas**: `<canvas>` `864x664` (`hasWebglContext: true`), visual layout, blank studio mesh, and Magic Splash switch (`Magic Splash — The Jungle (VeldLux)`, `5734ms` total under SwiftShader) verified without page crashes (`pageErrors: []`).
- **F-05 Workspace Toggle**: `Design` (`aria-pressed="true"`) -> `Simulate` (`aria-pressed="true"`, `inspector-simulate-notice` visible) -> `Design` (`aria-pressed="true"`).
- **Exports Verified (Real Browser Downloads)**:
  - TopBar `A4 TXT`: `veldlux-blank-studio-rider-a4-r3.txt`
  - TopBar `A3 SVG`: `veldlux-blank-studio-plan-a3-r3.svg`
  - TopBar `ZIP`: `veldlux-blank-studio-handoff-r3.zip`
  - Equipment Inventory `Export BOM CSV`: `equipment-bom-r4.csv`
  - Equipment Inventory `Export BOM XLSX`: `equipment-bom-r4.xlsx`
  - Equipment Inventory `Export Handoff ZIP`: `handoff-r4.zip`
- **Reload & Persistence**: `veldlux-projects` IndexedDB v2 initialized (`save` indicator shown on `Ctrl+S`); reload completed with 0 page errors.

## 3. Defects Found During Staging Verification & Fixes on Integration Branch
1. **LiveSync Console Errors on Public Origin (`11` errors observed on `c4e7727`)**:
   - **Cause**: `apps/web/src/lib/liveSync.ts` unconditionally dialed `ws://127.0.0.1:4310/ws` every 4.5s even on remote HTTPS origins.
   - **Fix**: Added `shouldAutoConnectLiveSync(hostname, search)` so auto-connect runs on `localhost`/`127.0.0.1`/`[::1]` or when `?mcp=1` is passed, preventing spurious console errors on public staging.
2. **Build Revision Traceability Missing (`c4e7727` had no UI/HTTP build SHA endpoint)**:
   - **Fix**: Added `apps/web/src/lib/buildInfo.ts`, Vite `/version.json` + `__VELDLUX_BUILD_SHA__` / `window.__VELDLUX_BUILD__`, `TopBar` revision badge (`build-revision-badge`), `Dockerfile` `ARG SOURCE_COMMIT`, and `nginx.conf` `/version.json` (`Cache-Control: no-store`).
3. **TopBar 1440px Horizontal Clipping**:
   - Tightened horizontal spacing and compact export trigger padding in `TopBar.tsx` so right-side controls stay cleanly reachable at 1440px.

## 4. Static Asset Provenance & License Status on Staging (`c4e7727`)
`Dockerfile` currently copies into `/usr/share/nginx/html/magic-splash/`:
- `/magic-splash/WAHANA_1.fbx` (3.7 MB, source: local `data/magic-splash/WAHANA_1.fbx`)
- `/magic-splash/assets/*` (~97 MB including PNG artwork, `calibration/*.png`, `slices/*.png`)

**License Audit**:
- No open-source / Creative Commons license file exists inside `data/magic-splash/`. These are **internal Magic Splash project assets** supplied by the project team.
- **Status**: Approved ONLY for **private/internal staging & QA verification** under owner authorization; **NOT verified safe for open external redistribution or public demo bundling**.
- **Synthetic / Open Replacement Path**: Multi-venue validation in Tahap 3 adds synthetic deterministic `.obj` venues plus explicitly licensed open-source `.glb` receiver assets recorded in `docs/research/NON-MAGIC-SPLASH-ASSET-REGISTRY.md`.
