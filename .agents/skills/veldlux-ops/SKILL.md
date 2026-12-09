---
name: veldlux-ops
description: >-
  Operate, automate, inspect, and verify VeldLux Studio 2.0
  (http://127.0.0.1:5175 + veldlux-mcp ws://127.0.0.1:4310/ws), including
  headless @veldlux/core BVH/optics/photometrics APIs, 22 MCP tools, real
  3D mesh imports (.fbx/.glb/.obj), 2D CAD floor-plan extrusion (.dxf/.dwg),
  browser verification via agent-browser, and multi-asset Sample Project Test QA.
---

# VeldLux Studio 2.0 Operations & Simulation Skill (`veldlux-ops`)

> Adapted from `fieldlux-ops` specifically for **VeldLux Studio 2.0** (`@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`).

## 1. Starting & Connecting to VeldLux Studio 2.0

VeldLux runs locally as a Bun monorepo with **zero cloud lock-in**:

```bash
bun install
bun run typecheck   # Strict tsc --noEmit across core, mcp-server, and web
bun run test        # Headless @veldlux/core unit & integration suite (bun test)
bun run build       # Build core, mcp-server, and production Vite bundle
bun run dev         # Studio 2.0 Web UI at http://127.0.0.1:5175
bun run mcp         # 22-tool veldlux-mcp server + LiveSync ws://127.0.0.1:4310/ws
```

- **Headless / CLI / MCP First**: All geometry (`MeshBVH`), 2D extrusion, optics (`Pitch=0, V-Shift=-50%`, `Nadir -90°`), seam blending, 13-point `Lens View`, and photometric `lux`/`nit`/`CR` live in `@veldlux/core` and `veldlux-mcp` (22 tools).
- **Live Browser Verification**: Attach Chrome via `agent-browser --session veldlux2 open http://127.0.0.1:5175/` (verify `0` console/page errors and `MCP` badge green when `bun run mcp` is active).

## 2. Pre-Flight Checklist (1:1 Physical Scale & Venue Geometry)

1. **1:1 Meter Normalization (`detectScaleFactor`)**:
   - `1 unit = 1.000 meter` (right-handed `Y-up`).
   - `loadVenueFrom3DAsset()` automatically detects `cm → m` (`0.01×`, e.g. `WAHANA_1.fbx`) and `mm → m` (`0.001×`, e.g. `wahana_3d_v3_mm.obj`).
2. **Layer Classification (`classifyVenueLayers`)**:
   - Oversized site slabs (`Group1`, `>5000 m²` flat) → `excluded` (`visible = false`).
   - Structural trusses (`Group3`, `truss`, `rangka`, `besi`) → `truss`.
   - Structural pillars/columns (`KOL*`, `KOLOM`, `pillar`, `tiang`) → `occluder` (or `receiver` if targeted for pillar wrap mapping).
   - Interior walls/floors/props (`TEMBOK_SAMPING`, `Group158`, `PINTU`, `KOMPONEN_ISI`, `ASEMU`) → `receiver`, plus auto-synthesized `InteriorFloor (Auto-Clipped)` for open-bottom shells.
3. **CAD Floor Plans (`.dxf` / `.dwg`)**:
   - Use `parseDxfToFloorPlan()` + `extrudeVenueFromFloorPlan()` or `floorplan_extrude_2d` MCP tool.
   - If given binary `.dwg`, convert first via `/opt/homebrew/bin/dwg2dxf` (on host Mac) before parsing DXF `LINE` / `LWPOLYLINE`.

## 3. Mapping & 6-Step Play Dock Pipeline

1. **Mount Clearances & Gimbal-Lock Safety**:
   - Hang projectors directly beneath overhead `Rigging Truss` chords (`0.18–0.30 m` drop) and clear of `Soffit Obstacle` drops (`axialThrowM >= 1.5 m`).
   - **Cross-room walls**: `Pitch = 0°`, `V-Shift = -50%` (zero keystone, straight vertical edges).
   - **Nadir floors**: `mountMode: 'nadir'` (`Pitch = -90°`, `Heading ∈ {0°, 90°}`), zero Euler gimbal lock.
2. **6-Step Independent-First Play Dock (`PlayDock.tsx`)**:
   - **Independent-First Default**: New/blank studio scenes start with `0` mandatory Screen Groups (`startWithoutGroups: true`). Projectors operate independently by default (`groupId: ''`, full `[0,1,0,1]` frame, `0` blend edges, per-projector `mediaMode`/`fitMode`/`customMediaUrl`).
   - **`1 Venue`**: Import `.fbx`/`.glb`/`.gltf`/`.obj`/`.dxf` (with unit confirmation `m`/`cm`/`mm` and explicit `.dwg` conversion warning), Fit camera, verify trusses/scale.
   - **`2 Projectors`**: Add standalone projector(s) (`+ Projector` / `ADD_PROJECTOR`) or array layouts (`+ Array`), inspect on-face throw & lux readiness without mandatory grouping.
   - **`3 Mapping`**: Assign individual projector media (`Grid 1:1`, `Pattern`, built-in show art, or `Media Library` `.mp4`/`.webm`/image) and optional group master media (`resolveProjectorMediaSlots`, `MAX_GPU_TEXTURE_SLOTS = 12`).
   - **`4 Refine`**: Apply 4-corner `Corner Pin` homography, feathered `Polygon Mask` cutouts for pillars/doorways/soffits, and check `Lens 13-Pt`.
   - **`5 Groups (Opt)`**: User-controlled optional grouping (`CREATE_GROUP_FROM_SELECTION`, `blendEnabled: false` by default). Add/remove/reorder members, explicitly toggle Soft-Edge `Blend` (`15–25%` green seams, `S-Curve`, luminance sum `0.9–1.1×`), or `Ungroup`/`Delete Group` (restores `independentBackup`).
   - **`6 Show & Walk`**: Verify in `Walk` (`WASD` + `Q/E`), `Top`, `Sec`, `Heat` (`lux`, `nit`, `mm-per-px`, `contrast-ratio`), cues, and `Studio` / `Original` / `Sim` visual viewport modes cleanly separated from physical radiometry.

## 4. Multi-Asset QA Rules (`Sample Project Test/`)

When testing `.fbx`, `.obj`, and `.dxf`/`.dwg` assets:
1. **Zero Holes (`0% gap`)**: Verify `qc_audit` reports `floorCoveragePct = 100%` and healthy wall+floor seams, including behind pillars (`KOLOM` / `KOL*`).
2. **Video Playback**: Ensure target media (`.mp4`/`.webm` + calibration images) plays smoothly across `Dinding Kanan`, `Dinding Kiri`, `Lantai`, and any mapped additional objects (`0` console errors).
3. **Proactive Additional Object Response**: Identify extra interior elements (`KOLOM`, `PINTU`, `KOMPONEN_ISI`, `ASEMU`, rotunda, soffit bridges) and either target them for creative projection mapping or protect/mask them with optimal projector placement.
4. **1:1 CAD Alignment**: Cross-check 3D `Venue` bounding boxes in meters against `.dwg`/`.dxf` dimensions.

## 5. 3D Spatial Reasoning & Visual Critique Loop (Adapted from `3dviz-pro-max`, `blender-skills`, `dream-loop`)

Before placing a single projector on ANY real 3D venue (never assume a mockup or rectangular box):
1. **Spatial World-Frame Audit (`venue_smart_analyze`)**:
   - Verify 1:1 meter scale (`m`/`cm`/`mm`), `Y-up` orientation (`size.y` vs horizontal footprint), and `spatialAreas` (connected floor clusters with exact `minX..maxX`, `minZ..maxZ`, `floorY`).
   - Distinguish **primary projection surfaces** (`areaM2 >= 8 m²`, `heightM >= 2.0 m`) from decorative trim/ornament fragments, and read each wall's true 3D `normal`, `center`, `bounds`, `shape` (`planar` vs `cylinder`), `mountY` (clamped to local wall top, not a distant roof spire), and `availableThrowM`.
2. **Coordinate-Accurate Placement & Physics Check**:
   - Place projectors strictly inside the local room's `spatialAreas` bounds with optical axis opposing `partition.normal` (`-dot(forward, normal) > 0.7`), clear of detected pillars (`occluder`) and overhead `soffit` drops.
   - Verify every head against `validateHeadAgainstSpec` (`vShiftMinPct..vShiftMaxPct`, `screenSizeDiagInchRange`, `throwRatioMin..Max`) and `qc_audit` (`0` off-face spills, honest BVH ray hits).
3. **Iterative Multi-View Visual Critique (`dream-loop` / `3dviz-pro-max` capture pattern)**:
   - Never judge a 3D scene from JSON numbers alone: inspect rendered frames from at least 3 cameras (**Orbit 3D**, **Top Plan**, and **Walk / Eye-level**) via `agent-browser` to verify that beams land cleanly on real walls/floors without clipping, floating outside the shell, or leaving dark gaps behind pillars.

## 6. Self-Updating Protocol (`/learn`) & References

- Canonical domain terms: [GLOSSARY.md](./GLOSSARY.md)
- Feature map & UI parity: [feature-map.md](./references/feature-map.md)
- Master index: [index.md](./references/index.md)
- Engineering handbook & formulas: [installation-handbook.md](./references/installation-handbook.md) & [projection-mapping-guide.md](./references/projection-mapping-guide.md)
- WAHANA coordinate reference: [wahana-coordinate-map.md](./references/wahana-coordinate-map.md)
- Living learnings log: [learnings.md](./references/learnings.md)
