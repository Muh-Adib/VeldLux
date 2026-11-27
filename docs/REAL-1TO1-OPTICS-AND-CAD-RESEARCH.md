# VeldLux 1:1 Physical Optics, CAD Extrusion & Architecture Research

> Primary-source audit of `/Users/macprom12020/Code/VeldLux` (`v0.1` prototype) against [GLOSSARY.md](../GLOSSARY.md) and verified real-world projection physics (`fieldlux-ops`).

---

## 1. Reality Check — Why `v0.1` Fails 1:1 Accountability

1. **Projection Spills Outside Walls (`apps/web/src/components/Viewport3D.tsx:203-243`)**:
   - Floor and wall throws are rendered as unclipped floating `<planeGeometry>` quads (`opacity: 0.78 / 0.72`) instead of evaluating projective textures inside the fragment shader of actual 3D `Venue` receiver triangles.
   - Wall throws clamp `axialThrowM` to `7.5 m` (floating in mid-air across the `16.5 m` Main Hall), rotate by projector `yawDeg` instead of wall normal (slicing through angled walls), and ignore `vShiftPct`.
   - Zero depth shadow-map occlusion (`KOL1..KOL5` columns and `2.85 m` soffits never cast shadows) and `foldMaskAngleDeg: 81` (`packages/core/src/blending.ts:84`) is unused.
2. **Disconnected AABB Geometry vs Real Mesh Triangles (`packages/core/src/geometry.ts:140-201`)**:
   - `Venue` holds only bounding boxes (`bounds`) — zero triangle buffers (`Float32Array` / `Uint32Array`) and zero `MeshBVH`.
   - Horizontal rays intersect only the 4 outer planes of `venue.bounds`: in the `6.5 m` Corridor (`Z = -102.8` shooting `+Z` to `-98.2`), `raycastVenueAnalytic` shoots `45.5 m` across exterior void to `Z = -52.7`, producing bogus `56.9 m` beam width and `3 lx` instead of `225 lx`.
   - `TOGGLE_LAYER_VISIBILITY` mutates `venue.layers[i].visible`, which neither `Viewport3D.tsx` nor `geometry.ts` reads.
3. **Missing 2D `Floor Plan` (`PNG/JPG/PDF/DXF`) → 3D Wall Extrusion**:
   - No 2-point ruler scale calibration, no mitered polyline wall extrusion, and no Earcut floor polygon triangulation.
4. **Ignored Off-Axis Lens Shift (`V-Shift`/`H-Shift`), Wall Seams, Homography & Polygon Masks**:
   - `optics.ts` validates `vShiftPct`/`hShiftPct` and then ignores them in ray/footprint math; `solveGroupSeams` (`blending.ts:102`) returns `[]` for all wall `Screen Group`s; `PlayDock` steps `1..5` render identical summary cards; `ProjectorHead.masks` (`PolygonMask`) is never evaluated.
5. **Dead `ambientLux` & Missing Photometric `Heatmap` / Contrast Ratio (`CR`)**:
   - `project.ambientLux` (`types.ts:235`) is never read; no per-point `lux`, `nit`, `mm/px`, ANSI 13-point `Lens View`, or ambient `Contrast Ratio` calculation exists.
6. **Seam Leaks & LiveSync Echo Loop**:
   - `store.ts:118-124` hardcodes Magic Splash `floorZones`; `InspectorPanel.tsx`, `App.tsx`, `optics.ts`, and `mcp-server/src/server.ts` duplicate spec hydration & multi-dispatch choreography; `App.tsx` ↔ `bridge.ts` echoes `COMMAND -> STATE_SYNC -> REPLACE_PROJECT` (duplicating undo history) and drops `UNDO`/`REDO`.

---

## 2. Exact Mathematical Specifications for 1:1 Physical Fidelity

### 2.1 Off-Axis Asymmetric Frustum (`V-Shift` / `H-Shift` Without Tilting Optical Axis)
For throw ratio $TR$, aspect ratio $AR = \text{resX}/\text{resY}$, near/far $n, f$, and fractional lens shifts $s_h = \text{hShiftPct}/100$, $s_v = \text{vShiftPct}/100$:
$$w_0 = \frac{n}{2 \cdot TR}, \quad h_0 = \frac{n}{2 \cdot TR \cdot AR}, \qquad [l, r] = w_0[-1 + 2s_h,\; 1 + 2s_h], \quad [b, t] = h_0[-1 + 2s_v,\; 1 + 2s_v]$$
Using `THREE.Matrix4.makePerspective(l, r, t, b, n, f)` ($P_{02} = +2s_h, P_{12} = +2s_v$), setting `Pitch = 0°` and `V-Shift = -50%` ($s_v = -0.5$) projects $y_v \in [-z_d/(TR \cdot AR),\; 0]$ — straight vertical wall edges with zero keystone!

### 2.2 GPU Projective Receiver Shader, Depth Shadow Occlusion & `>81°` Fold Mask
Evaluated per-fragment on `Venue` receiver meshes (`role === 'receiver'`):
1. **Clip & Raster UV**: $\mathbf{p}_{c,i} = \mathbf{P}_i \mathbf{V}_i \mathbf{p}_w$, $\mathbf{q}_i = \mathbf{p}_{c,i}.\text{xyz} / \mathbf{p}_{c,i}.w$, $(u_i, v_i) = \frac{1}{2}(\mathbf{q}_{i,xy} + \mathbf{1})$. Reject if $\mathbf{p}_{c,i}.w \le 0$ or $\max(|q_{i,x}|, |q_{i,y}|, |q_{i,z}|) > 1$ (zero spill outside walls!).
2. **Fold Mask (`>81°`)**: $w_{\text{fold},g}(\hat{\mathbf{n}}_w) = \operatorname{smoothstep}(\cos 82^\circ, \cos 80^\circ, \hat{\mathbf{n}}_w \cdot \hat{\mathbf{n}}_{\text{surf},g})$.
3. **Depth Shadow Occlusion**: $V_i(\mathbf{p}_w) = 1$ iff $\frac{1}{2}(q_{i,z}+1) - \max(\epsilon_{\min}, \epsilon_0(1-\cos\theta_i)) \le D_i(u_i, v_i)$ against projector $i$'s depth map (`KOL1..KOL5`, trusses, soffits).
4. **Homography, Soft Edge & Polygon Mask**:
   - $\mathbf{u}_{\text{canvas}} = \pi(\mathbf{H}_i^{-1}[u_i, v_i, 1]^\top)$
   - $w_{\text{blend}}(u, v) = f_c(u/\omega_L)\,f_c((1-u)/\omega_R)\,f_c(v/\omega_B)\,f_c((1-v)/\omega_T)$
   - $w_{\text{mask}}(\mathbf{u}) = \prod_m \operatorname{smoothstep}(0, \delta_m, -d_{\mathcal{M}_m}(\mathbf{u}))$

### 2.3 Radiometric Illuminance, Luminance, Pixel Pitch & ANSI Contrast Ratio (`CR`)
- **Illuminance [lux]**:
  $$E_i(\mathbf{x}, \hat{\mathbf{n}}) = \Phi_i \eta_i K_i \cdot TR_i^2 \cdot AR_i \cdot \frac{z_i}{r_i^3} \cdot \max\!\left(0, -\hat{\mathbf{n}}\cdot\frac{\mathbf{r}_i}{r_i}\right) \cdot V_i(\mathbf{x}) \cdot w_{\text{blend},i} \cdot w_{\text{mask},i} \cdot w_{\text{fold},g} \cdot e^{-\beta_{\text{fog}} r_i}$$
- **Luminance [nit]**: $L_{\text{proj}}(\mathbf{x}) = \frac{E_{\text{proj}}(\mathbf{x})\,\rho(\mathbf{x})\,g(\mathbf{x})}{\pi}$
- **Contrast Ratio**: $CR(\mathbf{x}) \approx 1 + \frac{E_{\text{proj}}(\mathbf{x})\,g(\mathbf{x})}{\max(0.5, E_{\text{amb}})}$
- **Pixel Density [mm/px]**: $p(\mathbf{x}) = \min_i \frac{1000 \cdot r_i}{TR_i \cdot \text{Res}_{X,i} \cdot \max(0.1, -\hat{\mathbf{n}}\cdot\hat{\mathbf{r}}_i)}$

### 2.4 2D `Floor Plan` Calibration & Mitered Wall Extrusion
- **2-Point Scale Ruler**: $s = \frac{L_{\text{real}}}{\|\mathbf{u}_2 - \mathbf{u}_1\|_2}$ m/unit, mapping drawing coordinates $\mathbf{u}$ to world $(x, z)$ via rotation $\alpha$ around anchor $\mathbf{u}_0$.
- **Mitered Polyline Extrusion**: Vertex miter $\hat{\mathbf{m}}_i = \operatorname{normalize}(\hat{\mathbf{n}}_{i-1} + \hat{\mathbf{n}}_i)$ with clamped half-offset $l_i = \min(2t, \frac{t/2}{\max(0.15, \hat{\mathbf{m}}_i\cdot\hat{\mathbf{n}}_i)})$ extruded over $[y_0, y_0+h]$, plus Earcut floor polygon triangulation feeding directly into the `Venue` BVH mesh graph.
