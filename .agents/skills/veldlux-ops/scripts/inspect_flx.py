#!/usr/bin/env python3
"""Inspect and validate a FieldLux (.flx.json / .json) project file."""

import json
import os
import sys


def inspect_project(path: str) -> int:
    if not os.path.exists(path):
        print(f"ERROR: File not found: {path}", file=sys.stderr)
        return 1

    size = os.path.getsize(path)
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as exc:
        print(f"ERROR: Invalid JSON: {exc}", file=sys.stderr)
        return 1

    print(f"File: {path} ({size:,} bytes)")
    print(f"App: {data.get('app')} | Version: {data.get('version')} | SavedAt: {data.get('savedAt')}")

    objects = data.get("objects", {})
    models = [o for o in objects.values() if o.get("type") == "model"]
    projectors = [o for o in objects.values() if o.get("type") == "projector"]
    others = [o for o in objects.values() if o.get("type") not in ("model", "projector")]

    print(f"\nObjects: {len(objects)} total ({len(models)} models, {len(projectors)} projectors, {len(others)} other)")
    print(f"BlendGroups: {len(data.get('blendGroups', {}))} | Bindings: {len(data.get('bindings', {}))}")

    model_urls = data.get("modelFileUrls", {})
    if models:
        print("\n--- 3D Models ---")
        for m in models:
            mid = m.get("id")
            bb = m.get("boundingBox", {})
            bounds = m.get("analysisGeometrySnapshot", {}).get("bounds", {})
            has_url = mid in model_urls
            print(
                f"  - {m.get('name')} ({mid}): {m.get('vertexCount')} verts, "
                f"unit={m.get('sourceUnit')}, up={m.get('sourceUpAxis')}, "
                f"bbox={bb.get('width')}x{bb.get('height')}x{bb.get('depth')}, "
                f"bounds={bounds}, cloudUrl={'YES' if has_url else 'NO'}"
            )

    if projectors:
        print("\n--- Projectors ---")
        for i, p in enumerate(projectors, 1):
            sp = p.get("selectedProjector", {})
            pos = p.get("position", {})
            rot = p.get("rotation", {})
            eb = p.get("edgeBlending", {})
            print(
                f"  {i:2d}. {p.get('name')} ({p.get('id')}) | "
                f"{sp.get('model')} {sp.get('lumens')}lm {sp.get('resolutionPixels') or sp.get('resolution')} | "
                f"TR={p.get('throwRatio')} shift=({p.get('lensShiftH')},{p.get('lensShiftV')}) | "
                f"pos=({pos.get('x', 0):.2f}, {pos.get('y', 0):.2f}, {pos.get('z', 0):.2f}) | "
                f"rotY={rot.get('y', 0):.2f}rad | blend={'ON' if eb.get('enabled') else 'off'}"
            )

    cam = data.get("cameraSnapshot", {})
    if cam:
        cp = cam.get("position", {})
        ct = cam.get("target", {})
        print(
            f"\nCamera ({cam.get('mode')}): "
            f"pos=({cp.get('x', 0):.2f}, {cp.get('y', 0):.2f}, {cp.get('z', 0):.2f}) -> "
            f"target=({ct.get('x', 0):.2f}, {ct.get('y', 0):.2f}, {ct.get('z', 0):.2f})"
        )

    settings = data.get("settings", {})
    print(
        f"Settings: ambientPreset={settings.get('ambientPreset')!r}, ambientLux={settings.get('ambientLux')}, "
        f"heatmapMaxLux={settings.get('heatmapMaxLux')}, mapMode={settings.get('viewportMapMode')!r}, "
        f"layoutView={settings.get('layoutViewMode')} (brightness={settings.get('layoutViewBrightness')}), "
        f"realism={settings.get('projectionRealism')!r}"
    )

    # Basic validation warnings
    warnings = []
    if data.get("app") != "FieldLux":
        warnings.append("app field is not 'FieldLux'")
    for m in models:
        if m.get("id") not in model_urls:
            warnings.append(f"Model {m.get('name')} has no modelFileUrls entry (must be uploaded manually)")
    if warnings:
        print("\nWarnings:")
        for w in warnings:
            print(f"  ! {w}")
    else:
        print("\nValidation: OK")
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: inspect_flx.py <project.flx.json>", file=sys.stderr)
        sys.exit(2)
    sys.exit(inspect_project(sys.argv[1]))
