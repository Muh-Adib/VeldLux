# PrismLux Studio Roadmap

Adaptive product & engineering roadmap following [ADR-0004](./docs/adr/0004-release-versioning-and-adaptive-roadmap.md) and the [Release Versioning & Roadmap Spec](./docs/specs/RELEASE-VERSIONING-AND-ROADMAP-SPEC.md).

- **Current Baseline**: `v2.1.0`
- **Live Staging**: `https://staging-veldlux.udp.co.id` (auto-deployed from `main`)
- **Execution Board**: ERP UDP (`VeldLux`)

## Governance Rules

1. **WIP Cap (`Now <= 3`)**: At most **3** active items may sit in `## Now` at any time (enforced by `bun run release:check`).
2. **Swap Rule**: No new initiative enters `## Now` while 3 items are active unless one active item moves to `## Shipped`, `## Next`, or `## Dropped`.
3. **Entry Gate**: Every `## Now` item has clear scope, verification criteria, and a tracked card in ERP UDP.
4. **Exit Gate**: Moving to `## Shipped` requires passing CI/checks and a recorded SemVer tag or merged PR.

---

## Now

- **In-App Project Snapshot History & Diff Viewer** — Expose explicit named checkpoints, revision timeline UI, and rollback preview on top of atomic LiveSync project storage (`Next` -> `Now` candidate ready in ERP UDP `Todo`).
- **Staging Release Smoke & E2E Reliability Gate** — Keep PlayWright responsive/handoff verification and `/version.json` SHA telemetry green across every release candidate.

## Next

- **Live Projector Calibrated Photometrics & Lux Contour Presets** — Preset target lux bands and quick-compare solver modes for multi-projector overlap zones.
- **Role-Based Auth & Team Workspace Session Flows** — Complete login/session UI flows backing team access control on shared cloud workspaces.
- **Automated Tag-Triggered GitHub Release Pipeline** — Trigger GitHub Release notes directly from `CHANGELOG.md` on `v*` tag push.

## Later

- **Multi-Operator Concurrent Cursor Presence** — Live viewport cursors and soft entity locking for simultaneous stage designers.
- **Offline Venue Bundle Export** — Self-contained desktop/archive export with checksummed media and PDF show readiness report.

## Shipped



- **`v2.1.0` (2026-12-11) — Equipment Catalog Integrity, AV Signal Chain, Direct-Field Acoustics & 3D Sensors (`ADR-0005`)**
  - Replaced unverified/mock hardware data with strict datasheet-backed catalogs (`22` projectors, `8` sensors, `17` pro-audio models, `24` AV infrastructure items, plus real lighting/LED/atmosphere specs), `34` opened Indonesian store IDR quotes (`catalog:audit --strict`), Brand Mode search, and keystone pixel retention telemetry.
  - Added pure-core AV Signal Chain Engine (6 topologies, parallel PJLink/RS-232 control, 220V/16A MCB sizing), direct-field Acoustic SPL simulator (`'spl'` heatmap + 70V/100V audit), 3D Sensor BVH occlusion audit, extended BOM IDR pricing, and `37` live MCP tools.
- **`v2.0.1` (2026-12-11) — Release Cut**
- **`v2.0.0` (2026-12-11) — PrismLux Studio 2.0 Rebrand, Full UI System & Release Governance**
  - Rebranded UI to PrismLux Studio 2.0 with updated `DESIGN.md` tokens, full icon-based toolbar, settings, project controls, and Playwright responsive layout verification.
  - Added single-source SemVer (`2.0.0`), `CHANGELOG.md`, `ROADMAP.md`, `release:check` / `release:cut` CLI guardrails, GitHub Actions CI, and Coolify/Docker build SHA injection into `/version.json`.

## Dropped

- *None recorded yet.*
