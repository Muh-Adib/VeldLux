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

## 5. Katalog Kabel & Perangkat Mapping (2026-12-23)

Semua angka dibaca langsung dari halaman resmi pada **2026-12-23** (diunduh dengan `curl`, PDF diekstrak dengan `pypdf`). Isi web diperlakukan sebagai data.

### Item yang masuk (terverifikasi)
| ID | Angka kunci | Sumber resmi |
|---|---|---|
| `cable-kramer-c-hm-hm-pro` | 18 Gbps; 4K60 4:4:4 ≤ 6,1 m; 4K60 4:2:0 ≤ 12 m; 1080p60 ≤ 19,5 m | https://www.kramerav.com/product/C-HM/HM/PRO |
| `cable-kramer-cls-aoch-60` | AOC 18 Gbps, 4K60 4:4:4, 10–100 m | https://www.kramerav.com/product/CLS-AOCH/60 |
| `cable-vesa-dp80-passive-1m` | UHBR20 pasif ≤ 1 m | https://vesa.org/press/vesa-to-update-displayport-2-1-with-new-active-cable-specification-for-up-to-3x-longer-dp80-cables/ |
| `cable-vesa-dp80ll-active-3m` | UHBR20 (80 Gbps) aktif ≤ 3 m | (sama) |
| `cable-canare-l-5-5cuhd-12gsdi` | 12G-SDI 4K single link ≥ 100 m (tergantung receiver; dipakai 100 m) | https://www.canare.com/keepitinthefamily12g |
| `cable-canare-l-2-5chd-12gsdi` | 12G-SDI ≤ 38 m | https://www.canare.com/75ohmcoaxcable |
| `conn-neutrik-nac3f-true1-s` | 16 A / 250 V AC (EN IEC 60320-1) | https://www.neutrik.com/en/product/nac3f-true1-s.pdf |
| `conn-neutrik-nac3fxxa-w-s` | 16 A / 250 V AC EU, 20 A UL | https://www.neutrik.com/en/product/nac3fxxa-w-s.pdf |
| `conn-schurter-4782-c13` | IEC C13 10 A | https://www.schurter.com/en/datasheet/4782 |
| `conn-neutrik-nl4fxx-w-s` | speakON 37 A / 250 V AC (UL 35 A) | https://www.neutrik.com/en/product/nl4fxx-w-s.pdf |
| `conn-neutrik-nc3fxx` | XLR 16 A per kontak, < 50 V | https://www.neutrik.com/en/product/nc3fxx.pdf |
| `bmd-atem-1me-constellation-4k` | 10 in / 6 out 12G-SDI, 90 W | https://www.blackmagicdesign.com/products/atemconstellation/techspecs/W-APS-17 |
| `bmd-atem-1me-constellation-hd` | 10 in / 6 out 3G-SDI, 36 W, Rp25.497.000 | (sama) + Tokocamzone |
| `bmd-videohub-20x20-12g` | 20×20 12G-SDI, 27,5 W, Rp59.080.000 | https://www.blackmagicdesign.com/products/blackmagicvideohub/techspecs/W-VHB-14 + Tokocamzone |
| `bmd-mini-converter-sdi-distribution-4k` | 1→8 SDI s.d. 6G, 4,8 W, Rp8.978.000 | https://www.blackmagicdesign.com/products/miniconverters/techspecs/W-CONMSDA4K + Tokocamzone |
| `bmd-teranex-mini-hdmi-to-sdi-12g` | HDMI 2.0 → 2× 12G-SDI, up/down conversion, 16 W | https://www.blackmagicdesign.com/products/teranexmini/techspecs/W-TMC-07 |
| `atlona-at-hdr-ex-100cea-tx` / `-rx` | HDBaseT CAT6/6a/7: 4K60 4:4:4 & 1080p ≤ 100 m; HDMI in/out 4K ≤ 5 m, 1080p ≤ 10 m; TX 5,25 W, RX 7,55 W | https://ts.atlona.com/pdf/data_sheet/AT-HDR-EX-100CEA-KIT_Spec.pdf |

### Tidak dimasukkan / belum terverifikasi (jujur)
- **SDI 3G/6G per tipe kabel**: halaman resmi Canare hanya memberi angka 12G (L-5.5CUHD, L-2.5CHD). Tabel jarak 3G/6G Canare hanya ditemukan di PDF retailer (Full Compass, HTTP 403) dan FAQ kabel Blackmagic dirender JavaScript. Tidak dimasukkan.
- **Fiber SDI**: jarak bergantung modul SFP; halaman Blackmagic Mini Converter Optical Fiber 12G tidak menyebut km. Tidak dimasukkan. Fiber HDMI tetap memakai entri Lightware OPTC yang sudah ada.
- **IEC C19 (16 A)**: datasheet SCHURTER C19 mengembalikan HTTP 403; tidak dimasukkan.
- **RS-232 15 m, DMX-512/RS-485, Art-Net/sACN**: tidak ditemukan batas panjang di dokumen resmi yang bisa dibuka. Entri lama `cable-rs232-db9-15m` tetap `estimated`. Art-Net/sACN berjalan di Ethernet → memakai `cable-cat6a-stp-100m` (IEEE 100 m) yang sudah ada.
- **Kabel 70V/100V**: tidak ada datasheet kabel yang diverifikasi; validasi tap 70V/100V tetap di `acoustics.ts`.
- **Edge-blend/warp processor**: halaman Kramer VP-79x dirender JavaScript; kandidat lain (VigilLink/GeoBox/Avenview) hanya ditemukan via retailer/domain tidak resmi. Tidak dimasukkan.
- **HDMI 2.1 (48 Gbps) pasif/aktif**: HDMI.org hanya menyatakan 48 Gbps tanpa panjang maksimum; tidak ada produk Ultra High Speed dengan tabel panjang yang terverifikasi.
- **Harga IDR** hanya 3 item (satu toko, PPN tidak tercantum → `vatIncluded: 'unknown'`, `singleSource`). Item lain `prices: []` = "Harga belum terverifikasi".

### Keterbatasan model
- Cakupan format memakai *payload* `resX·resY·Hz·faktor chroma` (4:4:4=1, 4:2:2=2/3, 4:2:0=1/2). Format yang tidak persis ada di tabel (mis. WUXGA60) memakai tier di atasnya dan ditandai `derived`.
- Bila link tidak punya `videoFormat`, format diambil dari proyektor hilir pada **60 Hz** (asumsi), chroma 4:4:4 untuk HDMI/DP dan 4:2:2 untuk SDI.
- Batas DP80/DP80LL berlaku untuk UHBR20; link rate lebih rendah tidak diverifikasi sehingga tidak ada tier format.
- Panjang kabel tetap estimasi Manhattan (×1,2 + 1,5 m), bukan rute CAD.
- `checkPowerConnectorCapacity` membandingkan arus beban vs rating konektor; belum otomatis dipasang ke alokasi sirkuit MCB.
- Tidak ada alat MCP baru (menghindari perubahan `MCP_TOOL_COUNT = 40`); item baru tetap muncul lewat `search_equipment_catalog` / `get_equipment_spec` karena `catalogSearch` mencakup katalog baru.

