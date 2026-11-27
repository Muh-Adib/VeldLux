# ADR-0002: GPU Projective Receiver Shader, Off-Axis Lens Shift & Depth Shadow Atlas

- **Status**: Accepted
- **Date**: 2026-11-27

## Context
Floating `<planeGeometry>` quads spill outside architectural walls, slice through angled trapezoid walls, double-expose overlapping seams, and fail to cast column or soffit shadows. Meanwhile, real installation projectors (`Epson EB-L630SU`) rely on `Pitch = 0°` with `V-Shift = -50%` off-axis lens shift for zero-keystone wall projection.

## Decision
1. Model `ProjectorHead` optics via an exact off-axis asymmetric perspective matrix (`P[0][2] = +2 * s_h`, `P[1][2] = +2 * s_v`) combined with gimbal-lock-free quaternion basis for `nadir` (`Pitch = -90°`) and `wall` mounts.
2. Evaluate all projections per-fragment inside a unified GLSL `ShaderMaterial` applied directly to `Venue` `receiver` meshes, driven by a packed `DataTexture` uniform table (up to 64 active projectors without shader recompilation) and an $8 \times 8$ tile depth shadow atlas rendered from each projector's frustum.
3. Enforce automatic `>81°` `Fold Mask` normal attenuation, inverse $3\times 3$ `Corner Pin` homography, `Shared Canvas` UV slicing, 4-edge `Soft Edge` curves, feathered `Polygon Mask` evaluation, and false-color `Heatmap` modes inside the same shader.

## Consequences
- **Zero Spill**: Projections clip with sub-millimeter precision at wall corners, ceilings, doorways, and `>81°` wall-floor folds, and cast real shadows behind structural columns (`KOL1..KOL5`).
- **WebGL Resilience**: Uniform-table packing avoids dynamic loop unrolling recompilations when adding/removing projectors, preventing GPU context loss at 60+ projectors.
