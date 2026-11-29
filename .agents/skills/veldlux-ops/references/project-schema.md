# FieldLux Project Schema Reference (`v1.1`, `.flx.json` / `.json`)

Verified directly from `The Jungle.json` (`app: "FieldLux"`, `version: "1.1"`).

## Top-Level Keys

| Key | Type | Purpose |
|---|---|---|
| `version` | string | Schema version (`"1.1"`) |
| `app` | string | Must be `"FieldLux"` |
| `savedAt` | ISO-8601 string | UTC timestamp of last save |
| `objects` | dict (`id -> object`) | All scene objects (`type: "model"`, `"projector"`, etc.) |
| `blendGroups` | dict | Edge-blending group definitions |
| `bindings` | dict | Media/control bindings |
| `modelFileUrls` | dict (`modelId -> url`) | Cloud URL (Supabase Storage) for 3D models so they auto-load on import |
| `objectMaterials` | dict (`modelId -> mat`) | Surface optical properties (`color`, `reflectance`, `projectionGain`, `preset`) |
| `cameraSnapshot` | dict | Initial viewport camera (`position`, `target`, `up`, `zoom`, `mode`) |
| `settings` | dict | Global simulation, heatmap, ambient, and fog/haze parameters |

## Model Object (`type: "model"`)

Key fields:
- `id`, `type: "model"`, `name`, `fileName`, `fileSize`, `vertexCount`, `visible`
- `position: {x, y, z}`, `rotation: {x, y, z, order: "XYZ"}`, `scale: {x, y, z}`
- `sourceUnit: "m"`, `sourceUpAxis: "Y"`, `preserveSourceOrigin: true`
- `assetCacheKey: "model:<id>"`, `sourceHash: "sha256:..."`
- `boundingBox: {width, height, depth}`
- `coverageMode: "surface"`
- `projectionZone`: `{mode: "auto", autoProjectorFacing: true, autoFacingThreshold: 0.5, ...}`
- `analysisGeometrySnapshot`: `{version: 1, sampleCount, representativePoint, bounds: {min, max}, points}`

> **Important**: Never strip `modelFileUrls[modelId]`, `assetCacheKey`, or `sourceHash` when editing a project derived from an existing scene; FieldLux uses them to auto-download the `.fbx` mesh.

## Projector Object (`type: "projector"`)

Key fields:
- `id`, `type: "projector"`, `name`, `visible`, `isLocked`, `isPoweredOn`, `beamVisible`, `beamConeMode: "imagePlane"`
- `position: {x, y, z}` (meters, Y-up)
- `rotation: {x, y, z, order: "YXZ"}` (radians; `y` is yaw, `x` is pitch, `z` is roll)
- `scale: {x: 1, y: 1, z: 1}`
- `selectedProjector`:
  - `brand`, `model` (e.g. `"Epson EB-L630SU"`), `lumens` (e.g. `6000`), `resolution: "WUXGA"`, `resolutionPixels: "1920x1200"`, `aspect: 1.6`
  - `dimensions: {w, h, d}` (meters), `minTR`, `maxTR`, `lensShiftV: [-100, 100]`, `lensShiftH: [-100, 100]`
- `selectedLens`: lens profile (`id`, `brand`, `name`, `minTR`, `maxTR`, `throwRatioByAspect`, `lensShiftV`, `lensShiftH`)
- `throwRatio`: float (e.g. `0.8` for short-throw `Epson EB-L630SU`)
- `isPortrait`: boolean
- `lensShiftV`, `lensShiftH`: percentage shift (e.g. `50`, `20`, `0`)
- `blendGroupId`: string or `null`
- `edgeBlending`:
  - `enabled`: boolean
  - `overlapPercent`: float (e.g. `10` or `6.25`)
  - `blendCurve`: `"linear"` | `"cosine"` | `"gamma"` (verified: `"linear"`)
  - `edges`: `{left, right, top, bottom}` booleans
  - `edgeOverlaps`: per-edge `{overlapPercent, overlapMeters, neighborId}`
- `warping`: corner pins (`corners: {nw, ne, se, sw}`), `perspective: true`, `grid: {cols, rows, points}`, and mask/blend LUT data.
- `lockedAxes`: `{px, py, pz, rx, ry, rz}` booleans

## Settings Object (`settings`)

Verified keys:
- Lighting/Heatmap: `ambientLux` (`0` = Full Blackout), `ambientPreset` (`"Full Blackout"`), `ambientSkyColor`, `heatmapMaxLux` (`250`), `heatmapMode` (`"absolute"`), `heatmapReferenceLux` (`250`), `heatmapDeviationScalePct` (`20`), `viewportMapMode` (`"lux"`), `projectionRealism` (`"optical"`).
- Viewport: `viewportGridVisible`, `roomCeilingLidVisible`, `faceOrientationOverlay`, `autoExposureEnabled`, `layoutViewMode`, `layoutViewBrightness`, `physicalPreviewMode`, `wireframeOverlay`, `viewportTextScale`.
- Fog / Atmosphere: `fogWindSpeedMps`, `fogWindDirDeg`, `fogWindGust`, `ventilationACH`.
