# VeldLux — 3D Projection Mapping & Stage Lighting Studio

Repository root: `/Users/macprom12020/Code/VeldLux`

## Key Documents & Data
- [GLOSSARY.md](./GLOSSARY.md) — Canonical domain glossary (`/domain-modeling`)
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Module map & seams (`/codebase-design`)
- [docs/FIELDLUX-TRACE-AND-BLUEPRINT.md](./docs/FIELDLUX-TRACE-AND-BLUEPRINT.md) — FieldLux runtime trace & blueprint
- [docs/SESSION-HANDOFF.md](./docs/SESSION-HANDOFF.md) — Full session context, conversation link, and remaining 1:1 fidelity gaps
- [data/magic-splash/](./data/magic-splash/) — Real `WAHANA_1.fbx`, `WAHANA.skp`, `Magic_Splash.pdf`, extracted pages, and calibration/show assets

## Commands

```bash
cd /Users/macprom12020/Code/VeldLux
bun install
bun run dev          # Launch VeldLux Studio at http://127.0.0.1:5175
bun run test         # Run headless core test suite
bun run typecheck    # Strict TypeScript check across all packages
bun run build        # Production Vite build
bun run mcp          # Start veldlux-mcp STDIO + WebSocket bridge (ws://127.0.0.1:4310)
```

## MCP Client Configuration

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
