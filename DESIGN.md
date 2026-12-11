---
version: alpha
name: PrismLux Prism Carbon
description: Floating dark-glass studio design system for PrismLux Studio 2.0, calibrated for 3D projection mapping and stage lighting readability.
colors:
  primary: "#FF7849"
  canvas: "#0C0D10"
  surface-glass: "#15171C"
  surface-raised: "#1F222A"
  ink: "#F5F6FA"
  ink-muted: "#A6ABB8"
  accent-coral: "#FF7849"
  accent-mint: "#2EE6A6"
  accent-orchid: "#C084FC"
  status-warn: "#FACC15"
  status-danger: "#FB7185"
typography:
  sans:
    fontFamily: ui-sans-serif, system-ui, sans-serif
    fontSize: 12px
    lineHeight: 16px
    fontWeight: 500
  mono:
    fontFamily: ui-monospace, SFMono-Regular, Menlo, monospace
    fontSize: 11px
    lineHeight: 16px
    fontWeight: 500
rounded:
  island: 1rem
  card: 0.75rem
  pill: 9999px
spacing:
  shell: 0.375rem
  panel: 0.625rem
---

## Overview

**PrismLux Studio 2.0** uses the **Prism Carbon** floating-island interface so the 1:1 meter 3D projection viewport remains the visual anchor while tools, inspectors, and modals sit in crisp, low-glare obsidian capsules around it. Every color choice preserves dark-adapted contrast on set without washed-out slate fills.

## Colors

- `{colors.canvas}` frames the outer viewport and recessed input wells so translucent islands stand apart clearly.
- `{colors.surface-glass}` acts as the primary panel and modal shell surface; `{colors.surface-raised}` distinguishes buttons, chips, and hoverable rows.
- `{colors.accent-coral}` drives primary creation actions (`+ Projector`, `Design` mode, active workflow steps).
- `{colors.accent-mint}` signals focus rings, verified telemetry (`QC`, `SPEC OK`, `MCP Live`), sliders, and 1:1 optical status.
- `{colors.accent-orchid}` highlights `Simulate` mode, 3D plan feasibility, warp handles, and multi-projector grouping controls.
- `{colors.status-warn}` and `{colors.status-danger}` remain reserved for cautions, DMX overlap warnings, and destructive removals.

## Typography

- `{typography.sans}` governs panel headers, action buttons, and compact metadata labels at `10px` to `12px`.
- `{typography.mono}` with `tabular-nums` is mandatory on numeric inputs, throw ratios, lux/nit readouts, angles, coordinates, and badge counts so live updates never jitter horizontally.

## Layout

- Surround the workspace with `{spacing.shell}` outer gaps between independent floating islands (`TopBar`, `LeftToolRail`, `LayersPanel`, `main#main-viewport`, `InspectorPanel`, and `PlayDock`).
- Keep `TopBar` within a single horizontal row (`<= 44px` height) of three capsules so it fits cleanly inside both `1280×800` and `1440×900` viewports without clipping or overlapping `<canvas>`.
- Wrap dense tool rows (such as `Lighting & FX` fixture creators inside narrow sidebars) onto their own flex-wrap sub-row so no button overflows a `256px` panel.
- Leave outer `PlayDock` containers free of `overflow-hidden` so taller warp and mask canvases remain accessible.

## Elevation & Depth

- Use translucent glass panels (`bg-[#15171C]/92` with `backdrop-blur-md`), fine `1px` specular borders (`border-white/[0.09]`), and deep soft shadows instead of harsh solid `border-slate-*` dividers.

## Shapes

- Apply `{rounded.island}` (`rounded-2xl`) to floating sidebars, docks, viewports, and dialogs.
- Apply `{rounded.card}` (`rounded-xl`) to nested cards, form inputs, and secondary buttons.
- Apply `{rounded.pill}` (`rounded-full`) to TopBar capsules, status chips, step pills, and viewport overlay bars.

## Components

- **TopBar**: Three floating pills containing (1) PrismLux logo + build badge + project switcher + history/file icons, (2) `Design`/`Simulate` toggle + camera preset pills, and (3) `+ Projector`, `3D`, `Plan`, unit toggle, `QC`, `MCP`, `Open`, `Export`, and `Settings`.
- **LeftToolRail**: Vertical `44px` floating icon rail with `32×32px` hit targets grouped into Transform, Create & Plan, and Inspect.
- **Viewport HUDs & Inspectors**: Floating pills inside `<main>` and `InspectorPanel` must maintain at least `24×24px` clickable hit targets and visible `2px` `{colors.accent-mint}` focus outlines.

## Do's and Don'ts

- **Do** reference Prism Carbon semantic colors and rounded tokens consistently across outer shells, inner cards, inputs, and modals.
- **Do** keep every existing `data-testid`, accessible label, and Playwright selector class (`bg-amber-500` on active gizmo modes, `bg-cyan-500` on active camera preset pills) intact when restyling.
- **Don't** introduce legacy dark-blue slate surfaces (`#090d14`, `#0d121b`, `#0f141e`, `#0b0e14`, `#0a0f18`, or `bg-cyan-600`) in new or updated components.
- **Don't** rename internal `@veldlux/*` workspace packages, `buildInfo.ts` `app` slug, IndexedDB database names, or localStorage persistence keys when updating user-facing PrismLux UI copy.
