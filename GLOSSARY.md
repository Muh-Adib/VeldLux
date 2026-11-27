# VeldLux Domain Glossary

Canonical domain language for **VeldLux** (3D Projection Mapping & Stage Lighting Studio). Every module, UI label, and MCP tool uses these exact terms.

---

### Venue
The physical architectural space represented as a 3D mesh (`FBX`, `GLB`, `OBJ`) or extruded from a calibrated `Floor Plan`, normalized to a right-handed `Y-up` coordinate system at `1:1` real-world meters. A Venue is composed of classified structural layers (`Receiver`, `Truss`, `Occluder`, `Excluded`).

### Floor Plan
A 2D architectural drawing (`PNG`, `JPG`, `PDF`, `DXF`) calibrated to real-world meters using a two-point reference ruler and traced into mitered 3D walls and closed floor polygons to form a `Venue`.

### Excluded Layer
A non-projection mesh inside a Venue—such as an oversized site ground slab (`Group1`)—explicitly omitted from bounding-box focus, surface detection, and photometric raycasting.

### Rigging Truss
A load-bearing overhead structural beam or purlin inside a Venue with a measured bottom-chord elevation (`Y_bot`). Projectors and stage fixtures mount directly below a Rigging Truss at `Y_rig = Y_bot - bracketDrop`.

### Soffit Obstacle
Any overhead architectural drop, concrete bridge, partition header, or cross-beam whose underside sits lower than the main ceiling trusses and can occlude a projector or light beam if mounted above it.

### Sector
A logical visitor experience zone along a Venue's walkthrough path (e.g., `Sektor 1` through `Sektor 5`). The visitor's walking vector through a Sector uniquely defines which interior wall is `Dinding Kiri` (Left Wall), `Dinding Kanan` (Right Wall), and `Lantai` (Floor).

### Screen Group
A named collection of `Projector Head` units that share one continuous `Projection Surface`, one `Soft Edge` blend profile, and one media or calibration source (for example: `Dinding Kiri`, `Dinding Kanan`, `Lantai`).

### Projection Surface
The physical receiving canvas derived from where a `Screen Group`'s beams strike the Venue (`Width × Height` in meters, plane or cylindrical normal, and world-space bounds).

### Shared Canvas
A continuous panoramic master UV coordinate space (`[0..1]²`) spanning an entire `Screen Group`'s `Projection Surface`, automatically sliced into per-projector UV windows (`[uMin..uMax, vMin..vMax]`) so multi-projector walls and floors display one seamless image.

### Corner Pin
A four-corner projective homography (`3×3` matrix mapping normalized `NW`, `NE`, `SE`, `SW` handles) applied in a `Projector Head`'s output raster for sub-pixel geometric alignment without moving physical rigging.

### Lens View
An optical inspection view rendered from a `Projector Head`'s perspective reporting a 13-point illuminance distribution (`Center`, `Average`, `Uniformity`, 9 ANSI zones, 4 extreme corners, and `off-face` miss flags).

### Contrast Ratio
The ANSI/InfoComm ambient-light contrast ratio (`CR`) on a `Projection Surface`, computed from projected luminance, `Venue` reflectance/screen gain, and ambient stray illuminance (`ambientLux`).

### Projector Head
A single physical projector and lens assembly backed by verified manufacturer specifications (`Brand`, `Model`, `Lens`, `Lumens`, `Resolution`, `Throw Ratio` range, `V-Shift` and `H-Shift` limits), placed in Venue coordinates with a tilt-safe orientation.

### Nadir Orientation
A straight-down floor projection orientation (`Pitch = -90°`, `Surface Tilt = 0°`) parameterized by a single horizontal `Heading` angle (`0°–360°`) around the vertical `Y` axis to prevent Euler gimbal lock.

### Throw Telemetry
Live optical measurements for a `Projector Head` against the Venue: `Axial Throw` (`mm`), `Beam Width × Height` (`mm`), `Center Illuminance` (`lux`), `Luminance` (`nit`), `Pixel Density` (`mm/px`), `Surface Tilt` (`°`), and `Clearance Status` (`ok` or `blocked`).

### Seam
The overlapping region where two adjacent `Projector Head` footprints intersect on the same `Projection Surface`. A healthy Seam falls within `15%–25%` overlap width and sums to `0.9–1.1×` uniform luminance after blending.

### Soft Edge
The luminance attenuation feather applied across a `Seam` using a selectable transfer curve (`Linear`, `Gamma 2.2`, or `S-Curve`) so overlapping projections merge without bright or dark bands.

### Fold Mask
An automatic geometric blackout mask that suppresses projected light striking any surface angled more than `81°` away from a `Screen Group`'s `Projection Surface` normal (preventing floor projections from bleeding onto vertical walls and vice versa).

### Polygon Mask
A user- or agent-defined 2D blackout or cutout mask in a `Projector Head`'s output raster used to clip curved arches, doorways, or structural pillars.

### Calibration Grid
A procedurally generated, high-contrast, `1:1` physical-aspect test pattern (`m × m` squares, perfect circles, cell coordinates, color-coded per `Screen Group`, with zero dark tiles) used to expose uncovered gaps, stretch distortion, or cross-surface spill during QC.

### Heatmap
A false-color radiometric surface overlay displaying point-by-point `Illuminance` (`lux`), `Luminance` (`nit`), `Pixel Density` (`mm/px`), or ambient `Contrast Ratio` (`CR`) across a `Venue`.

### Stage Fixture
A non-projection show lighting or atmospheric device mounted in the Venue—specifically `LED PAR`, `LED Panel`, `Fountain Wash`, `Moving Head`, or `Fog Machine`—with photometric beam angle, color, intensity, and occlusion-verified aim target.

### Play Dock
The six-stage show-preparation workflow governing every `Screen Group`: `1 Outputs`, `2 Surfaces`, `3 Input`, `4 Soft Edge`, `5 Masks`, and `6 Show`.

### Tech Rider
An exportable engineering handover report summarizing Venue dimensions, hardware bill of materials, projector/fixture coordinates, rigging elevations, seam percentages, and photometric coverage.
