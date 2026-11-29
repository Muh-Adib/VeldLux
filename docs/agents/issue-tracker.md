# Issue Tracker — ERP UDP Board (Source of Truth)

All feature specs, work tickets, bug findings, and operational knowledge for **VeldLux** live on the **ERP UDP Board** (`erp-udp` MCP) as the single source of truth, readable and editable by both AI agents and humans.

## Board & Lists

- **Board**: Look up the matching board via `erp-udp__list_boards` (e.g., `VeldLux` / `FieldLux` / `viledflx`).
- **Standard Lists**:
  - `Todo`: Agreed work packages/tickets not yet started.
  - `On Progress`: Work currently being implemented.
  - `Done`: Completed **and verified** with real command/test output.
  - `Backlog`: Findings (bugs, tech debt, risks, ideas) not yet scheduled.
  - `Knowledge`: Human-readable repository knowledge (architecture, setup, conventions, deploy).

## Card Format (Agent & Human Friendly)

### 1. Work Cards (`Todo` / `On Progress` / `Done`)
- **Title**: Short imperative summary + Work Package or Difference ID if applicable (e.g., `[WP-1] Cloud Project Drafts & Autosave`).
- **Body**:
  - **Tujuan / Scope**: Clear user/technical outcome and spec reference (e.g., `docs/specs/FIELDLUX-PARITY-SPEC.md`).
  - **Acceptance Criteria**: Checklist of verifiable requirements + testing seam (`bun test`, `veldlux-mcp`, or `agent-browser`).
  - **Status & Bukti**: Updated on every transition; never move to `Done` without actual command/test output.

### 2. Backlog Findings (`Backlog`)
One finding = one card, using four sections:
- **Masalah**
- **Lokasi** (file / line)
- **Dampak**
- **Saran perbaikan**

### 3. Knowledge Cards (`Knowledge`)
One topic = one card:
- **Tujuan**
- **Struktur**
- **Cara pakai** (exact commands)
- **Konvensi & gotcha**

## Workflow Rules for Engineering Skills

- **Triage / Intake**: Check existing cards on the ERP UDP board first to avoid duplicates (`erp-udp__get_board` / `erp-udp__search_cards`).
- **Publishing Specs (`to-spec` / `to-tickets`)**: Create or update cards in `Todo` with the triage label vocabulary in `docs/agents/triage-labels.md` (`ready-for-agent`, `needs-info`, etc.) and link back to `docs/specs/*.md`.
- **Code & PR Hosting**: Source code lives on GitHub (`Muh-Adib/VeldLux`), while task/issue state remains anchored to ERP UDP cards.
