# Local Account, Profiles & Settings Architecture (A05)

- **Scope**: 100% offline-first workspace preferences and local operator profiles backed by `localStorage` (`veldlux_settings_v1`, `veldlux_profiles_v1`) paired with IndexedDB project/media inspection (`veldlux-projects`, `veldlux-media`).
- **Explicit Boundaries (A05)**:
  - No fake authentication screens, no external OAuth/JWT providers, no cloud sync server, and no billing/subscription logic.
  - Cloud multi-user collaboration (`cmwytr7hu00mcki01lv5eszh3`) remains separated in Backlog until a dedicated backend/auth design is approved.
- **Runtime Behavior**:
  - `theme` (`dark` | `high-contrast`), `language` (`id` | `en`), and `layoutDensity` (`comfortable` | `compact`) apply to `document.documentElement`.
  - `renderQuality` controls WebGL `<Canvas dpr>`.
  - `gridSnapM` snaps interactive coordinate adjustments cleanly.
  - `autosaveEnabled` & `autosaveIntervalSec` drive a real non-destructive autosave loop into IndexedDB (`saveProjectWithVersion`).
  - `projectDefaults` (`ambientLux`, `reflectance`) and `exportDefaults` (`printScale`) configure new blank studio defaults and A3 export scale.
