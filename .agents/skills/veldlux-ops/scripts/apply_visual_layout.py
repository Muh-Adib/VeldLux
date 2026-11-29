#!/usr/bin/env python3
"""Visually operate FieldLux UI in external Chrome via agent-browser:
- Pins/focuses the app.field-lux.com tab
- Ensures All Settings inspector mode is active (Optics + Transform + Edge Blending)
- Scrolls into view & selects each projector via real pointer click in SCENE LAYERS
- Places each projector via Inspector inputs (Throw Ratio, V/H Shift, Pos X/Y/Z mm, Rot X/Y/Z deg)
- Assigns each projector its matching seamless panoramic slice from cloud Media Library
"""

import argparse
import json
import re
import subprocess
import time


def ab(session: str, *args: str) -> str:
    cmd = ["agent-browser", "--session", session, *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    return res.stdout


def ensure_fieldlux_tab(session: str) -> str:
    tabs = ab(session, "tab")
    for line in tabs.splitlines():
        if "app.field-lux.com" in line:
            m = re.search(r'\[(t\d+)\]', line)
            if m:
                tid = m.group(1)
                ab(session, "tab", tid)
                return tid
    raise RuntimeError("No open app.field-lux.com tab found in external Chrome.")


def get_projector_refs(snap: str) -> list[tuple[str, str]]:
    out = []
    for line in snap.splitlines():
        m = re.search(r'group "([^"]+)" \[ref=(e\d+)\]', line)
        if m:
            name, ref = m.group(1), "@" + m.group(2)
            low = name.lower()
            if low.endswith((".fbx", ".glb", ".obj")) or low.startswith("blend group"):
                continue
            out.append((ref, name))
    return out


def parse_inspector_refs(snap: str) -> dict[str, str]:
    lines = snap.splitlines()
    refs = {}
    for i, line in enumerate(lines):
        if 'slider "Throw Ratio"' in line and i > 0:
            m = re.search(r'ref=(e\d+)', lines[i - 1])
            if m: refs["tr"] = "@" + m.group(1)
        elif 'slider "Vertical Lens Shift"' in line and i > 0:
            m = re.search(r'ref=(e\d+)', lines[i - 1])
            if m: refs["vshift"] = "@" + m.group(1)
        elif 'slider "Horizontal Lens Shift"' in line and i > 0:
            m = re.search(r'ref=(e\d+)', lines[i - 1])
            if m: refs["hshift"] = "@" + m.group(1)
        elif 'button "Lock X position"' in line and i + 1 < len(lines):
            m = re.search(r'ref=(e\d+)', lines[i + 1])
            if m: refs["px"] = "@" + m.group(1)
        elif 'button "Lock Y position"' in line and i + 1 < len(lines):
            m = re.search(r'ref=(e\d+)', lines[i + 1])
            if m: refs["py"] = "@" + m.group(1)
        elif 'button "Lock Z position"' in line and i + 1 < len(lines):
            m = re.search(r'ref=(e\d+)', lines[i + 1])
            if m: refs["pz"] = "@" + m.group(1)
        elif 'button "Lock X rotation"' in line and i + 1 < len(lines):
            m = re.search(r'ref=(e\d+)', lines[i + 1])
            if m: refs["rx"] = "@" + m.group(1)
        elif 'button "Lock Y rotation"' in line and i + 1 < len(lines):
            m = re.search(r'ref=(e\d+)', lines[i + 1])
            if m: refs["ry"] = "@" + m.group(1)
        elif 'button "Lock Z rotation"' in line and i + 1 < len(lines):
            m = re.search(r'ref=(e\d+)', lines[i + 1])
            if m: refs["rz"] = "@" + m.group(1)
    return refs


def fill_enter(session: str, ref: str, val: str) -> None:
    ab(session, "scrollintoview", ref)
    ab(session, "fill", ref, val)
    ab(session, "press", "Enter")


def assign_media_from_library(session: str, snap_main: str, filename: str) -> bool:
    # Find Library button ref directly from main snapshot (or fallback to Media button if tray closed)
    m_lib = re.search(r'button "Library[^"]*" \[ref=(e\d+)\]', snap_main)
    if not m_lib:
        # Open Media tray first
        m_med = re.search(r'button "Media[^"]*" \[ref=(e\d+)\]', snap_main)
        if m_med:
            ab(session, "click", "@" + m_med.group(1))
            time.sleep(0.2)
            snap_main = ab(session, "snapshot", "-i")
            m_lib = re.search(r'button "Library[^"]*" \[ref=(e\d+)\]', snap_main)
    if not m_lib:
        return False
    ab(session, "click", "@" + m_lib.group(1))
    time.sleep(0.25)
    snap = ab(session, "snapshot", "-i")
    m_img = re.search(r'button "Images" \[ref=(e\d+)\]', snap)
    if m_img:
        ab(session, "click", "@" + m_img.group(1))
        time.sleep(0.2)
        snap = ab(session, "snapshot", "-i")
    lines = snap.splitlines()
    sel_ref = None
    close_ref = None
    for i, line in enumerate(lines):
        if 'button "Close" [ref=' in line:
            m = re.search(r'ref=(e\d+)', line)
            if m: close_ref = "@" + m.group(1)
        if filename in line:
            for j in range(i + 1, min(i + 4, len(lines))):
                if 'button "Select" [ref=' in lines[j]:
                    m = re.search(r'ref=(e\d+)', lines[j])
                    if m: sel_ref = "@" + m.group(1)
                    break
    ok = False
    if sel_ref:
        ab(session, "scrollintoview", sel_ref)
        ab(session, "click", sel_ref)
        time.sleep(0.15)
        ok = True
    if close_ref:
        ab(session, "click", close_ref)
        time.sleep(0.15)
    return ok


def main() -> None:
    parser = argparse.ArgumentParser(description="Visually place projectors and assign media in FieldLux UI.")
    parser.add_argument("--plan", required=True, help="Path to cross_projection_plan.json")
    parser.add_argument("--session", default="fieldlux", help="agent-browser session name")
    parser.add_argument("--unit-mult", type=float, default=1000.0, help="1000 for mm UI, 1 for m UI")
    parser.add_argument("--skip-media", action="store_true", help="Skip media assignment")
    args = parser.parse_args()

    with open(args.plan, "r", encoding="utf-8") as f:
        plan = json.load(f)

    tid = ensure_fieldlux_tab(args.session)
    print(f"Pinned to FieldLux tab [{tid}]", flush=True)

    # Select first projector and ensure All Settings view is active
    snap = ab(args.session, "snapshot", "-i")
    projs = get_projector_refs(snap)
    target_n = len(plan)
    print(f"Found {len(projs)} projectors in SCENE LAYERS; target = {target_n}", flush=True)
    if projs:
        ab(args.session, "scrollintoview", projs[0][0])
        ab(args.session, "click", projs[0][0])
        time.sleep(0.2)
        ab(args.session, "find", "role", "button", "click", "--name", "All Settings — Show every section of the projector panel")
        time.sleep(0.2)

    ok_media = 0
    for idx, spec in enumerate(plan):
        ensure_fieldlux_tab(args.session)
        snap = ab(args.session, "snapshot", "-i")
        projs = get_projector_refs(snap)
        if idx >= len(projs):
            print(f"WARNING: Not enough projectors for {spec['id']} (have {len(projs)})", flush=True)
            break
        ref, cur_name = projs[idx]
        ab(args.session, "scrollintoview", ref)
        ab(args.session, "click", ref)
        time.sleep(0.15)
        snap = ab(args.session, "snapshot", "-i")
        irefs = parse_inspector_refs(snap)

        px, py, pz = [int(round(v * args.unit_mult)) for v in spec["pos"]]
        if "tr" in irefs: fill_enter(args.session, irefs["tr"], f"{spec['tr']:.2f}")
        if "vshift" in irefs: fill_enter(args.session, irefs["vshift"], str(spec["vshift"]))
        if "hshift" in irefs: fill_enter(args.session, irefs["hshift"], "0")
        if "px" in irefs: fill_enter(args.session, irefs["px"], str(px))
        if "py" in irefs: fill_enter(args.session, irefs["py"], str(py))
        if "pz" in irefs: fill_enter(args.session, irefs["pz"], str(pz))
        if "rx" in irefs: fill_enter(args.session, irefs["rx"], str(spec["pitch"]))
        if "ry" in irefs: fill_enter(args.session, irefs["ry"], str(spec["yaw"]))
        if "rz" in irefs: fill_enter(args.session, irefs["rz"], "0")

        media_ok = False
        if not args.skip_media and spec.get("slice"):
            media_ok = assign_media_from_library(args.session, snap, spec["slice"])
            if media_ok:
                ok_media += 1

        print(
            f"[{idx+1:2d}/{target_n}] {spec['id']:8s} ({cur_name}) -> "
            f"pos=({px},{py},{pz}) yaw={spec['yaw']} pitch={spec['pitch']} TR={spec['tr']} | "
            f"media={spec.get('slice')} ({'OK' if media_ok else 'MISS'})",
            flush=True,
        )

    print(f"DONE: Placed {min(len(projs), target_n)}/{target_n} projectors; media assigned={ok_media}/{target_n}", flush=True)


if __name__ == "__main__":
    main()
