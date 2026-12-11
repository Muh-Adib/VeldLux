# CLAUDE.md — PrismLux Studio 2.0 (VeldLux Repo)

Ikuti seluruh aturan pada [AGENTS.md](./AGENTS.md), sistem desain pada [DESIGN.md](./DESIGN.md), dan panduan operasional di [.agents/skills/veldlux-ops/SKILL.md](./.agents/skills/veldlux-ops/SKILL.md).

Ringkasan perintah wajib:
- `bun run release:check && bun run typecheck && bun run test && bun run build`
- Peta jalan adaptif & batas WIP: [ROADMAP.md](./ROADMAP.md)
- Riwayat rilis SemVer: [CHANGELOG.md](./CHANGELOG.md)
- Sistem desain & token UI (`Prism Carbon`): [DESIGN.md](./DESIGN.md)
- Istilah domain kanonik: [GLOSSARY.md](./GLOSSARY.md)
- Arsitektur & ADR: [ARCHITECTURE.md](./ARCHITECTURE.md), [docs/SPECIFICATION.md](./docs/SPECIFICATION.md), [docs/adr/](./docs/adr/) ([ADR-0004](./docs/adr/0004-release-versioning-and-adaptive-roadmap.md))

## Agent skills

### Issue tracker

Issues and work cards are tracked on the ERP UDP board as the single source of truth (code hosted on GitHub `Muh-Adib/VeldLux`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role triage vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at repo root). See `docs/agents/domain.md`.
