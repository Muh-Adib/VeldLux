# ADR-0004: Release Versioning and Adaptive Roadmap

- Status: Accepted
- Date: 2026-12-11

## Context

PrismLux Studio 2.0 (`Muh-Adib/VeldLux`) is a monorepo (`package.json`, `packages/core`, `packages/mcp-server`, `apps/web`) deployed continuously to staging (`https://staging-veldlux.udp.co.id`) via Coolify on merges to `main`, while also tracked in ERP UDP (`VeldLux` board). Previously:

1. Workspace `package.json` manifests carried `1.0.0` while the UI branded `2.0`, and `/version.json` on Coolify returned `"sha": "dev"` because `.dockerignore` excluded `.git` and `Dockerfile` received no commit SHA fallback.
2. There was no `CHANGELOG.md`, no release tag (`v2.0.0`) discipline, and no automated parity check between repository manifests, release notes, and roadmap commitments.
3. Development work needed a lightweight, adaptive roadmap (`Now` / `Next` / `Later` / `Shipped` / `Dropped`) linked cleanly to ERP UDP execution cards without heavyweight release bureaucracy.

## Decision

1. **Single-Source SemVer (`2.0.0` baseline)**:
   - Keep `@veldlux/*` package names and `/version.json` `app: "veldlux"` stable for backwards compatibility, while aligning all four workspace `package.json` versions on `2.0.0` and surfacing `version` in `/version.json` and the `TopBar` badge (`v{version}` + 7-char `sha`).
   - Separate continuous **Staging** (auto-deployed from `main`) from **Verified Releases** (annotated git tags `vX.Y.Z` + GitHub Release notes generated/verified against `CHANGELOG.md`).
2. **Real Build Revision in Docker / Coolify**:
   - Resolve the 7-character git SHA in `apps/web/vite.config.ts` from `VITE_BUILD_SHA` / `SOURCE_COMMIT`, `git rev-parse --short=7 HEAD`, or pure-FS `.git/HEAD` inspection when building locally, AND augment `packages/mcp-server/src/bridge.ts` (`resolveServedBuildInfo`) at runtime to resolve Coolify's runtime `SOURCE_COMMIT` into both `/version.json` and injected `window.__VELDLUX_BUILD__` HTML bootstrap whenever `dist/version.json` carries `'dev'` or `'unknown'`.
3. **Automated Release Guardrails (`release:check` & `release:cut`)**:
   - Enforce version parity across all manifests, `CHANGELOG.md` (*Keep a Changelog* format), `ROADMAP.md` (`Now <= 3` WIP limit and `Shipped` alignment), via `bun run release:check`, run in GitHub Actions CI alongside `typecheck`, `test`, and `build`.
   - Automate SemVer bumps (`patch` / `minor` / `major` / explicit `X.Y.Z`) with `--dry-run` support via `bun run release:cut`.
4. **Two-Layer Adaptive Roadmap**:
   - `ROADMAP.md` in git owns strategic horizons (`Now`, `Next`, `Later`, `Shipped`, `Dropped`), the `Now <= 3` WIP limit, and the **Swap Rule**.
   - ERP UDP (`VeldLux` board) owns active execution cards (`Todo` / `Doing` / `Review` / `Done`) and repository `Knowledge`, synchronized manually at release/milestone boundaries.

## Consequences

- Every staging and release deploy exposes verifiable `version` and 7-char `sha` in both `/version.json` and the UI top bar.
- CI fails fast if package versions, `CHANGELOG.md`, or `ROADMAP.md` drift out of sync or exceed `Now <= 3`.
- Re-evaluating priorities only requires applying the Swap Rule in `ROADMAP.md` rather than rewriting fixed sprint schedules.
