# Security & Restricted Asset Access Audit — 2026-12-06

## 1. Staging Access-Control Findings (`https://staging-veldlux.udp.co.id/`)
- **Live commit verified**: `c4e7727` (`veldlux-staging`, Coolify app `dvcumch3wwsx6fhq6hppdws5`).
- **HTTP Basic Auth**: `is_http_basic_auth_enabled: false` (explicitly instructed by owner for staging preview; `curl -sI https://staging-veldlux.udp.co.id/` returned `HTTP/2 200` without `WWW-Authenticate`).
- **Authorized alternative access control**: Neither Basic Auth nor Cloudflare Access / IP allowlist blocked unauthenticated GET requests to `/magic-splash/WAHANA_1.fbx` (`HTTP/2 200`, 3.7 MB) during testing from the workspace network.

## 2. Public vs Private Asset Classification
| Asset Path / Source | License / Provenance | Classification | Repo / Staging / Handoff ZIP Rule |
|---|---|---|---|
| `data/magic-splash/WAHANA_1.fbx` & `data/magic-splash/assets/*` | Internal client/project binaries; no open license file | **Restricted / Internal Only** | Must NOT be bundled by default in public builds (`INCLUDE_INTERNAL_SAMPLES=false`) or distributable handoff ZIPs. |
| `Sample Project Test/*` (16 files: `.mp4`, `.fbx`, `.obj`, `.dxf`, `.skp`, `.pdf`, `.html`, `.csv`) | Internal sample & RAB project data; no open license | **Restricted / Local QA Only** | Git-untracked; never commit to git, never copy into Docker/distributable ZIPs. |
| `packages/core/test/fixtures/*.obj` | Authoring sintetik di repo VeldLux | **Public / Open (Project Repo)** | Safe for repo, CI, staging, and test bundles. |
| `packages/core/test/fixtures/external/Fox.glb` | Khronos glTF-Sample-Assets (`CC0-1.0` model / `CC-BY-4.0` rig) | **Public / Open (Permissive)** | Safe for repo, staging QA, and distributable bundles with attribution. |

## 3. Code-Level Mitigations Added (No Live Deploy Executed)
1. **Handoff ZIP Distribution Guard (`packages/core/src/handoffZip.ts`)**:
   - Added `classifyAssetDistribution(urlOrPath)` so `/magic-splash/*`, `/show-media/*`, `Sample Project Test/`, `.fbx`/`.skp` internal sources are explicitly classified as `restricted-internal` and flagged in `MANIFEST.md`, preventing accidental redistribution inside offline handoff ZIPs.
2. **Docker Safe Default (`Dockerfile`)**:
   - Guarded internal Magic Splash asset copy behind `ARG INCLUDE_INTERNAL_SAMPLES=false` so default container builds emit zero private binaries unless explicitly enabled by an authorized operator.

## 4. Exact Owner Decision Needed (Escalation Only — Development Continues)
Before opening staging publicly or onboarding external testers:
1. Enable **Cloudflare Access / IP Allowlist / Basic Auth** in Coolify/Cloudflare for `staging-veldlux.udp.co.id`, **OR**
2. Rebuild/deploy staging with `INCLUDE_INTERNAL_SAMPLES=false` and replace default public staging fixtures with open CC0/synthetic venues (`Fox.glb` / `box-interior.obj`).
