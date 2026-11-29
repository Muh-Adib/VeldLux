# Projector Output Accuracy: How Pro Tools Validate Output & What a WebGL Studio Can Trustfully Simulate

*Research compiled 2026-11-28. Primary sources: official manuals (Resolume, MadMapper, HeavyM), peer-reviewed calibration literature.*

---

## 1. Corner-Pin / Homography Calibration

Corner pinning is a **2D projective transform (homography, 3×3 matrix, 8 DOF)** mapping the composition's rectangle onto the observed quad of the projected surface. It is exact only for planar surfaces viewed from any position — it cannot correct curvature.

**Resolume Arena** ([Advanced Output manual](https://www.resolume.com/manual/en/r4/advanced-output))
- Output is organized as *Screens → Slices*; each slice has a Transform panel with scale/position/rotation plus **corner pinning / warp** per slice (Arena 6+ per-slice corner pin, Arena 7 Output Setup).
- Workflow: Output menu → Advanced Output, select slice, Transform tab, drag 4 corner handles against the physical surface. "Virtual screens" decouple the composition from physical projector assignment ([screen setup](https://www.resolume.com/manual/en/r4/screen-setup)).
- Crosswires, feathering and soft-edge blends are handled per-slice ([edge blend](https://www.resolume.com/manual/en/r4/edge-blend)). Arena deliberately ships **no camera-based auto-calibration** — alignment is always human-visual against projected test patterns.

**MadMapper** ([docs hub](https://madmapper.com/documentation), [manual](https://madmapper.com/manual/))
- Every *Surface* (quad) has 4 draggable corner points (Edit tool / `E`); the quad is a homography applied in the output stage, independent of the media's UV space.
- Also offers full **Mesh Warp**: subdivide a surface into a grid (up to ~64×64) with per-point and Bezier adjustment for curved/uneven geometry — going beyond a single homography.
- **Spatial Scanner** ([madmapper.com/spatial-scanner](https://madmapper.com/spatial-scanner/)): photogrammetry (SfM from 50–200 overlapping photos) reconstructs a textured 3D mesh of the real surface; a virtual projector with matched position/FOV then re-projects content with correct perspective — the only consumer-grade tool with built-in camera-derived 3D calibration.

**HeavyM** ([projector setup docs](https://www.heavy-m.net/support/docs/projector-setup))
- Simpler model: per-projector **4-corner keystone** (output-stage trapezoid correction) plus per-shape quad warp for the mapped surfaces themselves. Guidance distinguishes projector-level keystone vs. software warp ([keystone vs warp](https://support.heavy-m.net/hc/articles/keystone-vs-warp)). No grid warp or camera calibration; calibration profiles are saved/recalled per setup.

## 2. Grid-Based 1:1 Calibration Workflows

All three tools converge on the same human-in-the-loop pattern; none offers automatic 1:1 metric registration:

1. **Output a known test pattern** (grid, crosshairs, colored guides) sized exactly to a known physical dimension.
2. **Warp in the output stage** (Resolume slice warp; MadMapper mesh warp grid; HeavyM quad warp) until grid lines land on physical structure lines (window frames, panel joints, measured chalk lines).
3. **Iterate at fine granularity**: MadMapper exposes grid density up to 64×64 with sub-pixel alignment; Resolume uses slices + crosswires to stitch LED panels and blend zones; HeavyM stays at quad level.
4. **Metric accuracy comes from the operator, not the software**: the software only guarantees that the warp transform is preserved and reproducible. "1:1 meter" is established by the user measuring the physical surface and matching a pattern of that exact size. MadMapper's Spatial Scanner is the exception — metric 3D comes from photogrammetry scale references.
5. Multi-projector rigs add **soft-edge/wedge blending** (luminance feather + gamma matching between overlapping outputs) — covered by Resolume's edge-blend docs and MadMapper's masking/feathering chapters.

## 3. Camera-Based Projector Calibration (Research, Brief)

Academic projection-mapping auto-calibration replaces the human eye with a camera observing the projection:

- **Foundations**: Raskar et al., *Shader Lamps* (EGWR 2001) — project onto arbitrary 3D objects using a calibrated projector-camera pair ([pdf](https://www.cs.uic.edu/~murad/Project/pdf/shader_lamps.pdf)); Raskar et al., *Pixel-to-Pixel Calibration* (MERL TR2001-05) — camera-based geometric + photometric alignment for tiled displays ([pdf](https://merl.com/publications/docs/TR2001-05.pdf)).
- **Canonical method**: Moreno & Taubin, *Simple, Accurate, and Robust Projector-Camera Calibration* (CVPRW 2012) — project Gray-code / phase-shift structured light onto a plane, solve camera intrinsics and projector "inverse camera" model to sub-pixel accuracy ([pdf](https://www.ece.uvic.ca/~mdadams/papers/moreno_taubin_camera_proj_cal.pdf)).
- **Generalized surfaces**: phase-shifting structured light on surfaces of unknown geometry (Optics Express 31, 2023, [paper](https://opg.optica.org/oe/viewmedia.cfm?uri=oe-31-12-19783&seq=0)); camera-based calibration for large flat/curved screens (Sensors, MDPI 2025, [paper](https://www.mdpi.com/1424-8220/25/11/3550)).
- **Modern end-to-end**: Sicara (IEEE TVCG/VR 2023) and structured-light auto-calibration (arXiv 2408.04922, 2024) — full pipeline from capture to display-corrected output ([arXiv](https://arxiv.org/html/2408.04922v1)); survey: ACM TIST 2023 ([doi](https://dl.acm.org/doi/10.1145/3567189)).
- **Practice**: open-source tooling exists (Kyle McDonald's [ProCamToolkit](https://github.com/kylemcdonald/ProCamToolkit), ProCamCalLib MATLAB toolbox). Commercial show tools (Resolume, HeavyM) still rely on manual alignment; MadMapper's Spatial Scanner is the closest shipping product. The core insight: **with a camera, the projector becomes a calibratable "inverse camera", and the projected image can be pre-warped so that what the camera sees is geometrically exact.**

## 4. Making a WebGL Studio's Simulated Output Trustworthy

### Computable without any hardware
| Aspect | How it's made trustworthy |
|---|---|
| **Geometry / throw** | Throw ratio (distance ÷ width), lens-shift %, zoom range, FOV from manufacturer lens specs are pure math; a 1:1-meter scene (Y-up, meter units) with a raycast/BVH receiver gives exact footprint, keystoning, and occlusion. This is fully deterministic — no projector needed. |
| **sRGB correctness** | Render the whole pipeline in linear light and convert to sRGB only at the final output (standard linear-workflow). sRGB gamma ≈ 2.2 (segmented curve; video reference BT.1886 = 2.4). Color-management correctness is verifiable in software with test patterns. |
| **Exposure / photometrics (approximate)** | Illuminance (lux) at the surface = lumens ÷ illuminated area × cosine factors; use ANSI lumens (9-zone average, ANSI IT7.228) rather than marketing lumens, derate 20–30% for zoom/shift/uniformity loss (edges typically 10–25% dimmer), and model screen gain (matte white = 1.0). This yields trustworthy *relative* and order-of-magnitude *absolute* predictions (contrast ratios, whether a fixture "reads"). Standards: IEC 61947-2-1, ANSI IT7.228, SMPTE RP 428 (48 cd/m² / 14 fL cinema reference). |
| **Edge blending / masks** | Wedge masks, gamma-matched feathers and fold masks are entirely simulated — identical math to Resolume/MadMapper. |
| **Grid registration preview** | Because the virtual scene is metrically true, a simulated projected grid can be validated against the CAD model of the venue — the software-side half of the pro 1:1 workflow, with the physical projector later only confirming it. |

### Fundamentally needs a physical projector
- **True radiometry of the unit**: actual ANSI lumens, CLO color brightness, spectrum, uniformity falloff, iris/dynamic modes — spec sheets vary ±20% and calibration typically yields only 70–80% of spec at D65.
- **Lens distortion & convergence**: real lenses have distortion, chromatic aberration, and focus-field curvature that no spec sheet fully captures.
- **Screen/surface interaction**: gain vs. viewing angle, ALR behavior, texture, ambient light rejection and room wash.
- **Perceptual verification**: the final homography against real-world imperfections (walls not perfectly planar, mounts slightly off) — exactly what corner-pin workflows exist for. A camera-in-the-loop (Section 3 methods) is the only way to close this loop automatically.

**Bottom line**: geometry, color-space math, blending, and first-order photometrics are computable without hardware if lens/throw specs and ANSI-lumen data are used honestly and the scene is truly 1:1. What remains hardware-bound is the real projector's photometric truth and the physical surface's imperfection — which is precisely what an on-site corner-pin/mesh-warp pass (or camera calibration) resolves.

## Recommendation Summary

- **Ship metrically-true simulation**: keep the venue 1:1 meter (Y-up), drive projector frustums from real lens specs (throw ratio, lens shift, zoom) so the simulated footprint is deterministic and trustworthy without hardware.
- **Render in linear light, output sRGB (~2.2 gamma / BT.1886 option)** — color correctness is a software property, verifiable with test patterns; never bake gamma into intermediate passes.
- **Use honest photometrics**: ANSI lumens (not marketing lumens), 20–30% real-world derate, modeled screen gain and edge-uniformity falloff; present lux predictions as ranges, not guarantees.
- **Provide Resolume/MadMapper-grade calibration UX**: per-surface corner-pin homography + subdivided mesh-warp grid (up to ~64×64), saved calibration profiles, and wedge/soft-edge blending with gamma matching.
- **Plan a camera-in-the-loop for on-site truth**: a structured-light or checkerboard camera pass (Moreno & Taubin-style) can auto-refine the final homography; until then, export the simulated grid so operators can confirm the projection matches the CAD model in minutes.
