# FieldLux UI Controls & Automation Reference

Verified on `https://app.field-lux.com/?editor=1` (FieldLux BETA V.2, external Chrome via `agent-browser --auto-connect`).

## Top Menu Bar

`File` | `Edit` | `View` | `Modeling` | `Projector` | `Lighting` | `Tools` | `Appearance` | `Share` | `Settings` | `Help`

### `File` Menu Items (Verified)
- `New Project`
- `Open...` (`Ctrl+O`) — opens cloud **Projects** modal (lists saved cloud projects, `New Project`, `Open FieldLux Test Scene`, `Open Play Dock Demo`, `Trash`, `Refresh`).
- `Import 3D Model...` (`.fbx .glb .obj`, `Ctrl+I`)
- `Import Floor Plan...` (`.dwg .pdf .png .jpg`)
- `Save` (`Ctrl+S`)
- `Save As...` (`Ctrl+Shift+S`)
- `Revert to Saved`
- `Version history...`
- `Export PDF Tech Rider`
- `Report Builder...` (disabled in open beta)
- `Export Project File .flx.json`
- `Open Project File... .flx.json` — opens local `.flx.json` or `.json` via `window.showOpenFilePicker`.

## Viewport & Side Panels

- **Left Panel (`SCENE LAYERS`)**: Search box, object list (projectors + 3D models with expandable sub-layer tree), per-item actions (`Isolate`, `Lock`, `Hide`, `Delete`, `Exclude from analysis`).
- **Right Panel (`Inspector`)**: `Measurement target` selector (e.g. `WAHANA (1).fbx`) and selected object inspector (for 3D models: `SOURCE ORIENTATION` Y/Z/X-up, `Center on bbox`, `MATERIAL`, `TRANSFORM`, `HANDOFF ORIENTATION`, `Delete Model`).
- **Viewport Floating Toolbar**: `Heatmap`, `Walk mode` (`Esc` or `G` to exit), `Viewport Sensitivity`, `Measure`, `Grid On`.
- **Bottom Play Dock**:
  - `PLAY DOCK` → `Media ▾`, `Output Setup…`
  - Built-in test patterns: `Full HD`, `WUXGA`, `4K UHD`
  - `Library…` (upload/manage media textures & videos; hidden file inputs accept `image/*` and `.fbx,.obj,.glb,.gltf,.dae,.stl,.ply,.bin,image/*`).

## Browser Automation Gotchas

1. **Built-in webview fails**: Always use external Chrome (`agent-browser --session fieldlux --auto-connect`).
2. **Dynamic file picker**: `Open Project File...` uses `window.showOpenFilePicker`, so `DOM.setFileInputFiles` (`agent-browser upload`) cannot target the menu button directly; user interaction in the OS picker or Drag & Drop / Play Dock `<input type="file">` is needed depending on the target action.
3. **Stale refs**: Closing any modal or clicking canvas invalidates `@eN` refs. Always re-run `agent-browser --session fieldlux snapshot -i` before clicking subsequent elements.
