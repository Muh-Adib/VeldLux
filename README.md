# VeldLux — 3D Projection Mapping & Stage Lighting Studio (`v2.0`)

Repository root: `/Users/macprom12020/Code/VeldLux`

VeldLux 2.0 is a 1:1 physical-scale 3D projection mapping, photometric analysis, and stage lighting simulation studio built as a TypeScript/Bun monorepo (`@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`).

## Key Architecture & Engineering Documents
- [docs/SPECIFICATION.md](./docs/SPECIFICATION.md) — Complete 1:1 physical fidelity & Studio 2.0 product specification
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Deep-module architecture map & invariants
- [GLOSSARY.md](./GLOSSARY.md) — Canonical optical, photometric & rigging domain glossary
- [docs/adr/0001-headless-venue-bvh-and-2d-extrusion.md](./docs/adr/0001-headless-venue-bvh-and-2d-extrusion.md) — Headless `MeshBVH` + 2D CAD floor-plan extrusion
- [docs/adr/0002-gpu-projective-receiver-shader-and-off-axis-optics.md](./docs/adr/0002-gpu-projective-receiver-shader-and-off-axis-optics.md) — 64-projector GPU receiver shader, 8×8 depth shadow atlas & asymmetric lens shift
- [docs/adr/0003-atomic-project-store-and-echo-free-livesync.md](./docs/adr/0003-atomic-project-store-and-echo-free-livesync.md) — Deterministic `ProjectStore` Undo/Redo + echo-free MCP LiveSync
- [docs/SESSION-HANDOFF.md](./docs/SESSION-HANDOFF.md) — Session lineage, verified `v2.0` status & operating notes
- [data/magic-splash/](./data/magic-splash/) — Real `WAHANA_1.fbx` (`19,606` triangles), `Magic_Splash.pdf`, `.flx.json` fixtures, and WUXGA show art

## Commands

```bash
cd /Users/macprom12020/Code/VeldLux
bun install
bun run dev          # Launch VeldLux Studio 2.0 at http://127.0.0.1:5175
bun run test         # Run headless @veldlux/core unit & integration suite
bun run typecheck    # Strict TypeScript check across core, mcp-server, and web
bun run build        # Build @veldlux/core, @veldlux/mcp-server, and production Vite bundle
bun run mcp          # Start veldlux-mcp (21 MCP tools over STDIO + LiveSync ws://127.0.0.1:4310/ws)
```

## MCP Client Configuration (`21` Tools)

```json
{
  "mcpServers": {
    "veldlux": {
      "command": "bun",
      "args": ["run", "/Users/macprom12020/Code/VeldLux/packages/mcp-server/src/server.ts"]
    }
  }
}
```
