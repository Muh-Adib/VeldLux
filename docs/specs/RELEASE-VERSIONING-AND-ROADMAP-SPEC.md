# Release Versioning & Adaptive Roadmap Specification

- **Status**: Approved
- **ADR**: [ADR-0004](../adr/0004-release-versioning-and-adaptive-roadmap.md)
- **Baseline Release**: `2.0.0`

## 1. Version Single Source of Truth

The following files MUST carry the exact same `MAJOR.MINOR.PATCH` string (`version`):

1. `package.json`
2. `packages/core/package.json`
3. `packages/mcp-server/package.json`
4. `apps/web/package.json`

At build time (`apps/web/vite.config.ts`), `resolveBuildMeta()` reads the root `package.json` `version` and resolves a 7-character git SHA (`sha`) using:

1. `VITE_BUILD_SHA` or `SOURCE_COMMIT` (when set and not `unknown`)
2. `git rev-parse --short=7 HEAD`
3. Pure-FS fallback reading `.git/HEAD` and `.git/refs/*` or `.git/packed-refs` for local workspace builds
4. Runtime Coolify fallback in `packages/mcp-server/src/bridge.ts` (`resolveServedBuildInfo`): when `dist/version.json` has `sha` missing/`'dev'`/`'unknown'`, overrides with `process.env.SOURCE_COMMIT` / `VITE_BUILD_SHA` (7 chars) for both `/version.json` and HTML `window.__VELDLUX_BUILD__` injection
5. `'dev'` only when neither build-time nor runtime commit metadata is present

`BuildInfo` exposed via `/version.json` and `window.__VELDLUX_BUILD__`:

```json
{
  "app": "veldlux",
  "version": "2.0.0",
  "sha": "abc1234",
  "builtAt": "2026-12-11T00:00:00.000Z"
}
```

## 2. TopBar Display Contract

- `TopBar` displays the product release version pill (`v{buildInfo.version}`) alongside `PrismLux Studio` and the revision badge (`data-testid="build-revision-badge"` containing `{buildInfo.sha}`).
- All interactive controls on `TopBar` must remain within `1280px` viewport width without horizontal overflow (`open-settings-btn` right edge `<= 1280`).

## 3. Changelog Standard

`CHANGELOG.md` follows *Keep a Changelog* (`1.1.0`) conventions:

- Top section: `## [Unreleased]`
- Released sections: `## [X.Y.Z] - YYYY-MM-DD` (most recent release immediately below `[Unreleased]`)
- Grouped entries: `Added`, `Changed`, `Fixed`, `Removed`, `Security`, `Deprecated` as applicable.
- Commit and PR titles follow Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `ci:`, `build:`).

## 4. Adaptive Roadmap Standard (`ROADMAP.md`)

Sections required in `ROADMAP.md`:

- `## Now` — Active workstreams (`<= 3` items enforced by `release:check`).
- `## Next` — Queued, scoped candidates ready to swap in.
- `## Later` — Exploratory or longer-horizon initiatives.
- `## Shipped` — Released milestones with SemVer tags (latest release version must match current manifest version when cutting/checking releases).
- `## Dropped` — Explicitly de-scoped ideas with rationale so they are not accidentally re-litigated.

### Governance Rules

1. **WIP Cap**: `Now` contains at most 3 active items (`###` headings or top-level `- [ ]` / `- [x]` items; counted consistently by `release-lib.ts`).
2. **Swap Rule**: Moving a new item into `Now` when `Now` already holds 3 items requires moving an existing `Now` item to `Shipped`, `Next`, or `Dropped` in the same change.
3. **Entry Gate**: An item entering `Now` must have an owning ticket/card and clear acceptance criteria.
4. **Exit Gate**: An item moving to `Shipped` must cite its release tag (`vX.Y.Z`) and verified command/CI evidence.

## 5. CLI Tooling & CI Guardrails

- `bun run release:check`: Validates manifest version parity, SemVer syntax, `CHANGELOG.md` `[Unreleased]` + current version entry, and `ROADMAP.md` required sections + `Now <= 3` WIP limit. Exits non-zero with clear diagnostics on violation.
- `bun run release:cut <patch|minor|major|X.Y.Z> [--dry-run] [--date YYYY-MM-DD]`: Computes the next SemVer version, validates clean prerequisites, updates all 4 `package.json` files, promotes `## [Unreleased]` entries in `CHANGELOG.md` under `## [X.Y.Z] - YYYY-MM-DD`, and updates `ROADMAP.md` (`--dry-run` prints the planned diff/summary without writing files).
- GitHub Actions (`.github/workflows/ci.yml`):
  - Enforces Conventional Commit PR titles on `pull_request` events.
  - Runs `bun install --frozen-lockfile`, `bun run release:check`, `bun run typecheck`, `bun run test`, and `bun run build`.
