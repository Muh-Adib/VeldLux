# Changelog

All notable changes to **PrismLux Studio** (`Muh-Adib/VeldLux`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- _No unreleased changes yet._

## [2.0.1] - 2026-12-11

### Fixed
- Removed Docker `.git` copy that failed in Coolify's stripped build context and added runtime `SOURCE_COMMIT` resolution for `/version.json` and `window.__VELDLUX_BUILD__` in `packages/mcp-server/src/bridge.ts`.

## [2.0.0] - 2026-12-11

### Added
- PrismLux Studio 2.0 **Prism Carbon** design system (`DESIGN.md`) with floating glass capsules, warm amber-coral primary accent (`#FF7849`), mint (`#2EE6A6`), violet (`#C084FC`), accessible contrast, and icon-first tool rails.
- Full-surface workspace panels including Project Switcher modal, Settings & Preferences drawer/modal, Simulation & Calibrated Lux controls, and Login/Account modal flow.
- Release version history and adaptive roadmap governance (`GLOSSARY.md`, `ROADMAP.md`, `ADR-0004`, `RELEASE-VERSIONING-AND-ROADMAP-SPEC.md`).
- Automated release guardrail CLI (`bun run release:check`, `bun run release:cut`) and GitHub Actions CI enforcement.
- Full SemVer (`version`) and 7-char git `sha` exposure in `/version.json`, `window.__VELDLUX_BUILD__`, and `TopBar` badge even inside Coolify Docker builds.

### Changed
- Unified workspace manifests (`package.json`, `@veldlux/core`, `@veldlux/mcp-server`, `@veldlux/web`) from `1.0.0` baseline to SemVer `2.0.0`.
- Upgraded Docker builder context to pass minimal `.git` metadata (`HEAD`, `refs`, `packed-refs`) for deterministic `sha` resolution while keeping `.git` excluded from the runtime image.

### Fixed
- Resolved staging `/version.json` `"sha": "dev"` fallback when Coolify builds images without `SOURCE_COMMIT` or the `git` binary in `builder`.
