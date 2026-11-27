# VeldLux Project Session Handoff & Context

- **Origin Conversation**: [Magic Splash → VeldLux Session](conversation://e9984db8-4133-4864-91e0-b6ce88b2172b)
- **Full Conversation Transcript**: `/Users/macprom12020/.gemini/antigravity/brain/e9984db8-4133-4864-91e0-b6ce88b2172b/.system_generated/logs/transcript.jsonl`
- **Project Root**: `/Users/macprom12020/Code/VeldLux`
- **Resume / Attach CLI Command**:
  ```bash
  cd /Users/macprom12020/Code/VeldLux
  agy --new-project --resume e9984db8-4133-4864-91e0-b6ce88b2172b
  ```

## Suggested Skills for Agents Working in `VeldLux`
- `/improve-codebase-architecture` + `/codebase-design` — deepening shallow modules behind clean, testable interfaces
- `/domain-modeling` — maintaining [GLOSSARY.md](../GLOSSARY.md) and ADRs under `docs/adr/`
- `/grilling` / `/grill-with-docs` — resolving design decisions stateful-first
- `/tdd` — red-green-refactor slices against `packages/core` and `apps/web`
- `/better-interface` — cross-discipline UI review (accessibility, layout, writing, typography, color, polish)
- `fieldlux-ops` (`/Users/macprom12020/.gemini/config/skills/fieldlux-ops/SKILL.md`) — domain optics, 1:1 calibration grids, truss/soffit rules, and FieldLux compatibility

## Honest Status of Current Prototype (`v0.1`) — What Still Must Be Built for True 1:1 Physical Fidelity
1. **True GPU Projective Texture Receiver Shader + Shadow Occlusion**:
   - Currently `apps/web/src/components/Viewport3D.tsx` renders floating `<planeGeometry>` rectangles that spill past walls instead of projecting textures per-fragment onto actual 3D `Venue` triangles via asymmetric `projectionMatrix * viewMatrix * worldPos` + depth shadow maps + `>81°` fold clipping.
2. **Real 3D Mesh Loader (`FBX`/`GLB`/`OBJ`) + `three-mesh-bvh` Raycasting**:
   - Currently `Viewport3D.tsx` uses a hardcoded `WahanaArchitecture` box approximation and `geometry.ts` uses AABB plane hits instead of loading `data/magic-splash/WAHANA_1.fbx` (`58,818` vertices) and running real triangle BVH raycasts against angled walls, pillars (`KOL1..KOL5`), trusses (`Group3`), and floor slabs.
3. **2D Drawing / Floor-Plan (`PNG`/`JPG`/`PDF`/`DXF`) → 3D Wall Extrusion (`Modeling`)**:
   - Missing 2D floorplan import, 2-point real-world scale ruler calibration, and interactive polyline wall/room extrusion to 3D geometry.
4. **True Off-Axis Asymmetric Lens Shift (`V-Shift` / `H-Shift`), Corner-Pin Homography & Polygon Raster Masks**:
   - Optical frustum must shift asymmetrically (`makePerspective`) when `vShiftPct` / `hShiftPct` is non-zero without tilting the optical axis, and support 4-corner homography + polygon blackout masks.
5. **Real Photometric Heatmap & Contrast Ratio Mode**:
   - Per-surface `lux`, `nit`, `mm/px`, uniformity, and ambient-light contrast ratio (`CR`) visualization directly on the 3D receiver surfaces.
