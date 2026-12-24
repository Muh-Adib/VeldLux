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
A placed, aimable non-projection device in the Venue of category `Lighting` (`led-par`, `wash`, `moving-head`), `Atmosphere` (`fog`, `hazer`) or `Audio` (`speaker`), stored in `project.fixtures`. It carries beam/coverage, color, intensity, aim target, and (for DMX devices) its `Patch`. _Avoid: using Stage Fixture for LED walls or control hardware._

### Play Dock
The six-stage engineering workflow governing every VeldLux project: `1 Venue` (3D/CAD import, 2-point `1:1` scale verification, roof cutaway), `2 Projectors` (independent-first rigging & datasheet optical schedule), `3 Mapping` (per-head & shared-group signal routing and calibration grids), `4 Refine` (interactive `Corner Pin` homography, auto-keystone rectification, and custom `Polygon Mask` drawing), `5 Groups (Opt)` (optional `Shared Canvas` UV slicing & `Soft Edge` blending), and `6 Show & Walk` (dynamic venue walkthrough, `Drone Camera`, and production `Show Cue` stack).

### Tech Rider
An exportable engineering handover report summarizing Venue dimensions, hardware bill of materials, projector/fixture coordinates, rigging elevations, seam percentages, and photometric coverage.

### Project Library
The persistent multi-project store (browser IndexedDB) holding every saved `VeldLux Project` snapshot. One saved project = one `Project Record` with name and update time; projects can be opened, renamed, or deleted via the `Projects Modal`.

### Projects Modal
The project-management dialog listing all `Project Library` entries (with `New Project`, `Refresh`, per-project `Open`, `Rename`, `Delete`), mirroring FieldLux's cloud Projects modal locally.

### Axis Lock
Per-axis flags on a `Projector Head` (`lockedAxes`: `px/py/pz` position, `rx/ry/rz` = Pitch/Yaw/Roll) that hold **manual** transforms only: gizmo drag, numeric input and nudge. Aim/targeting (`Aim [T]`, set target, auto-aim) stays allowed and overwrites Pitch/Yaw/Roll as a consequence of the target, while locked position axes are still held (the projector does not move). MCP/agent edits and Undo/Redo are not blocked. Enforced in `UPSERT_PROJECTORS` via `source: 'manual' | 'aim' | 'agent'` (default `'manual'`).

### Transform Gizmo
The interactive 3D manipulation handle attached to the selected `Projector Head`, `Stage Fixture`, or `Scale Figure` in the viewport, supporting three modes: `Translate [G]` (XYZ position with per-axis lock enforcement), `Rotate [R]` (gimbal-free `'YXZ'` `Yaw → Pitch → Roll` attitude), and `Aim Target [T]` (3D surface target point dragging). Streams 60 FPS preview updates during drag and commits one atomic undoable command on pointer release.

### Scale Figure
A user-placed, selectable, gizmo-draggable `1:1` human reference model (`Adult 1.72 m` or `Child 1.20 m`) positioned on walkable floor zones—never hardcoded at the scene origin—that casts physical human occlusion shadows inside projector depth maps.

### Drone Camera
A free-flying 6-DOF editor camera mode (`WASD` planar flight, `Q/E` vertical elevation, `Shift` sprint, pointer-drag `'YXZ'` look) complementing `Free 3D` orbit, six orthographic elevations (`Top`, `Front`, `Right`, `Left`, `Back`, `Section`), `Walkthrough` (`1.65 m` eye level), and `Lens POV` (exact projector optical axis and vertical FOV).

### Chassis Orientation (Native DLP Offset)
The physical mounting posture of a wall-rigged `Projector Head` (`Ceiling Inverted`, `Tabletop Upright`, or `On-Axis`). Base-aligned DLP short-throw projectors carry a built-in upward optical offset (`nativeVOffsetPct`, e.g., `+50%` = `100%` above lens centerline); mounting `Ceiling Inverted` flips this offset downward (`-50%`) so the projector chassis hangs level (`Pitch = 0°`) below the ceiling while illuminating the full wall below.

### Power Mode
The per-projector light-source output setting (`Normal 100%`, `Eco`, or `Custom Dimmer %`) combined with `stackCount` (`1–4×`) to determine `effectiveHeadLumens`. Directly drives physical inverse-square (`1/d²`), cosine incidence (`cos θ`), and Beer-Lambert fog illuminance in both `Throw Telemetry` and the real-time WebGL projection shader.

### Media Library
The persistent media asset store (`veldlux-media` browser IndexedDB) holding uploaded videos and images as blobs, referenced from `Screen Group` media via `media-library://<assetId>` URLs and rehydrated through object URLs. Bounded by browser origin storage quota; deletion is blocked while referenced by the active project, undo/redo history, local draft, saved projects, or (once Batch 2 Version History lands) saved version snapshots.

### Circular Array
A batch-placement pattern placing N `Projector Head` units evenly on a circle of a given radius around a center point, each aimed nadir at the center. Solved by the Placement Tool.

### Mirror Array
A batch-placement operation reflecting existing `Projector Head` positions across the X or Z axis to build symmetric second arrays without manual re-positioning.

## Production Model (ADR-0006)

### Production Category
One of five equipment categories: `Display`, `Lighting`, `Atmosphere`, `Audio`, `Control & Power`. Every placeable kind maps to exactly one category (`productionCategoryOf`).

### LED Processor
The sending box / processor (`LedProcessorSpec`, e.g. NovaStar MCTRL4K, Brompton Tessera SX40 + XD) that takes HDMI/DP/SDI from the source and drives cabinets over 1G data ports, each with a datasheet pixel capacity (e.g. 650,000 px at 8-bit). A port's cabinets form one serpentine data chain.

### Display
Category for image-producing surfaces: `Projector Head` (`projector`) and `LED Wall` (`led-wall`).

### Lighting
Category for luminaires: `led-par`, `wash`, `moving-head`. New kinds are added only with a real datasheet.

### Atmosphere
Category for fog and haze generators: `fog`, `hazer`.

### Audio
Category for show loudspeakers: `speaker` (SPL at 1 m and coverage angle). _Avoid: "audio-speaker"._

### Control & Power
Category for show-control and power hardware stored in `project.controlDevices`: `lighting-console`, `dmx-node` (Art-Net/sACN ⇄ DMX), `dmx-splitter` (opto-isolated), `dimmer-pack`, `power-distro`. These are never Stage Fixtures.

### LED Wall
The only LED-screen scene object (`LedWallGroup`): a cols × rows stack of `LED Cabinet`s with an `LED Processor`, a video source (computer / media server), serpentine data ports and power chains. Origin = bottom-centre of the wall face. _Avoid "LED Board" for new work._ _Avoid: "LED Board" (removed term)._

### LED Panel (LED Cabinet)
One physical LED module (`LedWallSpec`) stacked into an `LED Wall`: brand, model, pixel pitch, cabinet size (mm), pixels per cabinet, weight, max/average power, brightness, max rigging qty — each value `datasheet`, `derived` or `estimated`. "LED Panel" in user language means this cabinet. It is not a lamp.

### DMX Universe
One DMX512 frame of 512 slots (channels). A console or node output port carries exactly one universe (`portUniverses`).

### DMX Chain
The physical daisy chain on one universe: source port → `dmx-in`/`dmx-thru` of each receiver → `Terminator`. A splitter output starts a new segment of the same universe. Max 32 unit loads (30 devices in practice) and about 300 m per segment. No Y-split.

### Terminator
A 120 Ω resistor across Data+ and Data− plugged into the last `dmx-thru` of a segment (`dmxTerminated: true` on that device).

### Patch
The DMX universe + start address of one receiver (`dmxUniverse`, `dmxAddress`). Its footprint is the channel count of the selected DMX mode. Auto-patch fills addresses without overlap; `dmxPatchManual` marks an operator override.

### Power Chain
The mains feed from one distro `Circuit` through `power-in`/`power-out` (powerCON TRUE1, IEC, …) of each device. Limited by the datasheet link-through count at the project voltage and by connector current rating.

### Circuit
One protected outlet group of a `power-distro`, with MCB rating (A) and phase (`L1`/`L2`/`L3`). Its load is the sum of currents of every device in its Power Chain.

### Scale Verification
The mandatory confirmation that an imported Venue's geometry is truly 1:1 meters (source unit detected, scale factor applied, and the operator confirmed a real-world reference dimension before the venue is used for production calculations).

### Stage Datum
A project-locked reference coordinate origin `(0, 0, 0)`—defaulting to front-center stage at stage floor elevation with `X` right/left, `Y` depth, and `Z` elevation for field rigging documents—mapped losslessly onto VeldLux's internal `Y-up` `1:1 m` core coordinates.

### Device Profile
An immutable hardware specification record for a projector, lighting fixture, LED cabinet, or fog machine (manufacturer, model, dimensions, weight, max power, photometric rating), distinct from physical inventory units and placed scene instances.

### Lens Profile
A standalone optical specification (`part number`, `throwRatioByAspect`, `V-Shift`/`H-Shift` envelope, UST/folded optical offset) linked many-to-many with compatible `Device Profile` projector models.

### Device Instance
A placed physical unit in a `Venue` referencing a `Device Profile` (and optional `Lens Profile` or `Physical Inventory` serial/asset ID), carrying world/datum coordinates, orientation, DMX/IP/power patch, and target.

### Output Quads
Independent rectangular/four-corner output slices (up to 8 per `Projector Head`) allowing a single projector raster to feed multiple separate architectural surfaces or pillars alongside `Shared Canvas`.

### Mesh Grid Warp
A configurable non-linear control-point lattice (`3×3` or higher) evaluated in the projection shader to align imagery onto curved, domed, or irregular surfaces, stored separately from media assets.

### Show Readiness Checklist
The 15-point pre-show verification gate covering venue datum, lens compatibility, rigging approval, clearance/occlusion, DMX/IP/power checks, luminance measurement, local media checksums, cue rehearsal, offline recovery, and Technical Lead / Show Caller sign-off.

## Release & Roadmap Governance

### Release Version
The public SemVer (`MAJOR.MINOR.PATCH`) identifier assigned to a shipped build of PrismLux Studio, shared across workspace package manifests, `CHANGELOG.md`, `/version.json`, and annotated git tags (`vX.Y.Z`). _Avoid calling a raw commit hash or an internal saved-scene number a release version._

### Build Revision
The 7-character git commit SHA (plus build timestamp) embedded into runtime artifacts (`/version.json` and the top-bar badge) to trace a live staging or release deployment back to an exact source revision. _Avoid using `dev` or `unknown` on deployed artifacts or conflating build revision with SemVer._

### Project Snapshot Version
A user-authored or auto-saved checkpoint inside a project scene file (`.flx` / LiveSync history) capturing projection state rollback points within a single show. _Avoid confusing scene-level snapshots with application release tags._

### Roadmap Horizon
The time-and-commitment bucket organizing planned work in `ROADMAP.md` (`Now`, `Next`, `Later`, `Shipped`, `Dropped`), bounded by explicit WIP limits and entry/exit gates. _Avoid treating uncommitted `Later` ideas as scheduled release promises._

### Swap Rule
The capacity-control discipline requiring one active `Now` item to finish (`Shipped`) or pause (`Next`/`Dropped`) before another item may enter `Now` when the `Now` WIP limit (`<= 3`) is reached. _Avoid silent scope expansion in the `Now` horizon._
