#!/usr/bin/env python3
"""Programmatically build or modify a FieldLux (.flx.json) simulation project.

Clones a valid projector template from a base FieldLux v1.1 project so all
optical/lens/warping structures stay 100% schema-compatible, preserves
modelFileUrls and materials, and writes a clean validated .flx.json file.
"""

import argparse
import copy
import datetime
import json
import math
import uuid
from typing import Any, Dict, List


def make_projector(
    template: Dict[str, Any],
    *,
    name: str,
    position: List[float],
    yaw_deg: float,
    pitch_deg: float = 0.0,
    roll_deg: float = 0.0,
    throw_ratio: float = 0.8,
    lens_shift_v: float = 25.0,
    lens_shift_h: float = 0.0,
    lumens: int = 6000,
    model_name: str = "Epson EB-L630SU",
    edge_blend: bool = False,
    overlap_pct: float = 12.0,
    blend_edges: Dict[str, bool] | None = None,
    blend_group_id: str | None = None,
    is_portrait: bool = False,
) -> Dict[str, Any]:
    proj = copy.deepcopy(template)
    short_id = uuid.uuid4().hex[:6]
    pid = f"proj_sim_{short_id}"
    proj["id"] = pid
    proj["name"] = name
    proj["position"] = {"x": position[0], "y": position[1], "z": position[2]}
    proj["rotation"] = {
        "x": math.radians(pitch_deg),
        "y": math.radians(yaw_deg),
        "z": math.radians(roll_deg),
        "order": "YXZ",
    }
    proj["throwRatio"] = throw_ratio
    proj["lensShiftV"] = lens_shift_v
    proj["lensShiftH"] = lens_shift_h
    proj["isPortrait"] = is_portrait
    proj["isPoweredOn"] = True
    proj["beamVisible"] = True
    proj["blendGroupId"] = blend_group_id

    if "selectedProjector" in proj:
        proj["selectedProjector"]["id"] = f"custom-{pid}"
        proj["selectedProjector"]["model"] = model_name
        proj["selectedProjector"]["lumens"] = lumens

    if "edgeBlending" in proj:
        proj["edgeBlending"]["enabled"] = edge_blend
        proj["edgeBlending"]["overlapPercent"] = overlap_pct
        if blend_edges is not None:
            proj["edgeBlending"]["edges"] = {
                "left": bool(blend_edges.get("left", False)),
                "right": bool(blend_edges.get("right", False)),
                "top": bool(blend_edges.get("top", False)),
                "bottom": bool(blend_edges.get("bottom", False)),
            }

    # Reset custom warping to clean neutral rectangle for fresh simulation
    if "warping" in proj and isinstance(proj["warping"], dict):
        proj["warping"]["corners"] = {
            "nw": {"x": 0.0, "y": 0.0},
            "ne": {"x": 1.0, "y": 0.0},
            "se": {"x": 1.0, "y": 1.0},
            "sw": {"x": 0.0, "y": 1.0},
        }
        proj["warping"]["perspective"] = True
        if "grid" in proj["warping"]:
            proj["warping"]["grid"] = {
                "cols": 2,
                "rows": 1,
                "points": [
                    {"x": 0.0, "y": 0.0},
                    {"x": 0.5, "y": 0.0},
                    {"x": 1.0, "y": 0.0},
                    {"x": 0.0, "y": 1.0},
                    {"x": 0.5, "y": 1.0},
                    {"x": 1.0, "y": 1.0},
                ],
            }
    return proj


def build_from_spec(base_path: str, spec_path: str, out_path: str) -> None:
    with open(base_path, "r", encoding="utf-8") as f:
        base = json.load(f)
    with open(spec_path, "r", encoding="utf-8") as f:
        spec = json.load(f)

    # Extract template projector & preserve all non-projector objects (models)
    objects = base.get("objects", {})
    proj_template = next((o for o in objects.values() if o.get("type") == "projector"), None)
    if proj_template is None:
        raise ValueError("Base project must contain at least one projector object as template.")

    new_objects = {k: v for k, v in objects.items() if v.get("type") != "projector"}

    if spec.get("keepBaseProjectors", False):
        for k, v in objects.items():
            if v.get("type") == "projector":
                new_objects[k] = v

    for p_spec in spec.get("projectors", []):
        p = make_projector(
            proj_template,
            name=p_spec["name"],
            position=p_spec["position"],
            yaw_deg=p_spec.get("yawDeg", 0.0),
            pitch_deg=p_spec.get("pitchDeg", 0.0),
            roll_deg=p_spec.get("rollDeg", 0.0),
            throw_ratio=p_spec.get("throwRatio", 0.8),
            lens_shift_v=p_spec.get("lensShiftV", 25.0),
            lens_shift_h=p_spec.get("lensShiftH", 0.0),
            lumens=p_spec.get("lumens", 6000),
            model_name=p_spec.get("model", "Epson EB-L630SU"),
            edge_blend=p_spec.get("edgeBlend", False),
            overlap_pct=p_spec.get("overlapPercent", 12.0),
            blend_edges=p_spec.get("blendEdges"),
            blend_group_id=p_spec.get("blendGroupId"),
            is_portrait=p_spec.get("isPortrait", False),
        )
        new_objects[p["id"]] = p

    out = copy.deepcopy(base)
    out["savedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    out["objects"] = new_objects

    if "cameraSnapshot" in spec:
        out["cameraSnapshot"] = spec["cameraSnapshot"]
    if "settings" in spec:
        out.setdefault("settings", {}).update(spec["settings"])
    if "blendGroups" in spec:
        out["blendGroups"] = spec["blendGroups"]

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
    print(f"Wrote {out_path} with {len(new_objects)} objects.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a FieldLux .flx.json project from a base file and JSON spec.")
    parser.add_argument("--base", required=True, help="Path to base FieldLux .json / .flx.json file")
    parser.add_argument("--spec", required=True, help="Path to scene specification JSON")
    parser.add_argument("--out", required=True, help="Output .flx.json path")
    args = parser.parse_args()
    build_from_spec(args.base, args.spec, args.out)


if __name__ == "__main__":
    main()
