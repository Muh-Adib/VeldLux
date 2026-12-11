import type { ViewportVisualMode } from '@veldlux/core';

export type ThemeMode = 'dark' | 'high-contrast';
export type UiLanguage = 'id' | 'en';
export type LayoutDensity = 'comfortable' | 'compact';
export type RenderQuality = 'standard' | 'high';
export type GridSnapStep = 0 | 0.1 | 0.25 | 0.5 | 1.0;

export interface LayoutPrefs {
  leftWidthPx: number;
  rightWidthPx: number;
  dockHeightPx: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  dockCollapsed: boolean;
}

export interface LocalAccountProfile {
  id: string;
  displayName: string;
  organization: string;
  role: 'Show Designer' | 'Technical Director' | 'Operator';
  active: boolean;
}

export interface VeldLuxSettings {
  version: 1;
  theme: ThemeMode;
  language: UiLanguage;
  displayUnit: 'm' | 'cm' | 'mm';
  workspaceDefault: 'design' | 'simulate';
  layoutDensity: LayoutDensity;
  renderQuality: RenderQuality;
  gridSnapM: GridSnapStep;
  shortcutsEnabled: boolean;
  autosaveEnabled: boolean;
  autosaveIntervalSec: 30 | 60 | 120;
  viewportPrefs: {
    showTrusses: boolean;
    showSoffits: boolean;
    showBeams: boolean;
    humanReferenceVisible: boolean;
    visualMode: ViewportVisualMode;
    viewportBrightness: number;
  };
  layoutPrefs: LayoutPrefs;
  recentProjectorSpecs: string[];
  projectDefaults: {
    ambientLux: number;
    reflectance: number;
  };
  exportDefaults: {
    printScale: 50 | 100 | 200;
    includeAssetManifest: boolean;
  };
}

export interface SettingsStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SETTINGS_STORAGE_KEY = 'veldlux_settings_v1';
export const PROFILES_STORAGE_KEY = 'veldlux_profiles_v1';

export const DEFAULT_LOCAL_PROFILES: LocalAccountProfile[] = [
  {
    id: 'profile-designer',
    displayName: 'Lead Designer (Offline)',
    organization: 'PrismLux Local Studio',
    role: 'Show Designer',
    active: true,
  },
  {
    id: 'profile-td',
    displayName: 'Technical Director (Offline)',
    organization: 'PrismLux Local Studio',
    role: 'Technical Director',
    active: false,
  },
];

export const KEYBOARD_SHORTCUT_REFERENCE = [
  { keys: '1..6 / 0', actionId: 'View 3D (1), Top (2), Front (3), Right (4), Left (5), Back (6), Section (0)', actionEn: 'View 3D (1), Top (2), Front (3), Right (4), Left (5), Back (6), Section (0)' },
  { keys: '7 (V) / 8 / 9 (P) / F', actionId: 'Drone Free-Fly (V), Walk 1.65m (8), Lens POV (P), Focus Objek (F)', actionEn: 'Drone Free-Fly (V), Walk 1.65m (8), Lens POV (P), Focus Selected (F)' },
  { keys: 'W A S D / Q E / Shift', actionId: 'Gerak bebas kamera di 3D, Drone & Walk (Shift = 3× cepat)', actionEn: 'Free camera flight in 3D, Drone & Walk (Shift = 3× boost)' },
  { keys: 'G / R / T', actionId: 'Gizmo 3D: Geser Posisi (G), Rotasi Pitch/Yaw/Roll (R), Aim Target (T)', actionEn: '3D Gizmo: Move (G), Rotate Pitch/Yaw/Roll (R), Aim Target (T)' },
  { keys: 'Shift+1 / Shift+2 / Esc', actionId: 'Design <-> Simulate (Esc keluar Simulate)', actionEn: 'Design <-> Simulate (Esc returns Design)' },
  { keys: 'Ctrl+S / Ctrl+Z / Ctrl+Shift+Z', actionId: 'Simpan Proyek & Undo / Redo atomik', actionEn: 'Save Project & Atomic Undo / Redo' },
] as const;

export function createDefaultSettings(): VeldLuxSettings {
  return {
    version: 1,
    theme: 'dark',
    language: 'id',
    displayUnit: 'm',
    workspaceDefault: 'design',
    layoutDensity: 'comfortable',
    renderQuality: 'high',
    gridSnapM: 0.25,
    shortcutsEnabled: true,
    autosaveEnabled: false,
    autosaveIntervalSec: 60,
    viewportPrefs: {
      showTrusses: true,
      showSoffits: false,
      showBeams: true,
      humanReferenceVisible: false,
      visualMode: 'studio',
      viewportBrightness: 1.0,
    },
    layoutPrefs: {
      leftWidthPx: 272,
      rightWidthPx: 320,
      dockHeightPx: 250,
      leftCollapsed: false,
      rightCollapsed: false,
      dockCollapsed: false,
    },
    recentProjectorSpecs: ['epson-eb-l630su', 'epson-eb-pu1007b-elplu03s'],
    projectDefaults: {
      ambientLux: 10,
      reflectance: 0.6,
    },
    exportDefaults: {
      printScale: 100,
      includeAssetManifest: true,
    },
  };
}

function getStorage(storage?: SettingsStorageLike | null): SettingsStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function loadLocalSettings(storage?: SettingsStorageLike | null): VeldLuxSettings {
  const s = getStorage(storage);
  const def = createDefaultSettings();
  if (!s) return def;
  try {
    const raw = s.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<VeldLuxSettings>;
    if (!parsed || typeof parsed !== 'object') return def;
    return {
      version: 1,
      theme: parsed.theme === 'high-contrast' ? 'high-contrast' : 'dark',
      language: parsed.language === 'en' ? 'en' : 'id',
      displayUnit:
        parsed.displayUnit === 'mm' || parsed.displayUnit === 'cm' || parsed.displayUnit === 'm'
          ? parsed.displayUnit
          : 'm',
      workspaceDefault: parsed.workspaceDefault === 'simulate' ? 'simulate' : 'design',
      layoutDensity: parsed.layoutDensity === 'compact' ? 'compact' : 'comfortable',
      renderQuality: parsed.renderQuality === 'standard' ? 'standard' : 'high',
      gridSnapM: ([0, 0.1, 0.25, 0.5, 1.0].includes(Number(parsed.gridSnapM))
        ? Number(parsed.gridSnapM)
        : 0.25) as GridSnapStep,
      shortcutsEnabled: parsed.shortcutsEnabled !== false,
      autosaveEnabled: Boolean(parsed.autosaveEnabled),
      autosaveIntervalSec: ([30, 60, 120].includes(Number(parsed.autosaveIntervalSec))
        ? Number(parsed.autosaveIntervalSec)
        : 60) as 30 | 60 | 120,
      viewportPrefs: {
        showTrusses: parsed.viewportPrefs?.showTrusses ?? def.viewportPrefs.showTrusses,
        showSoffits: parsed.viewportPrefs?.showSoffits ?? def.viewportPrefs.showSoffits,
        showBeams: parsed.viewportPrefs?.showBeams ?? def.viewportPrefs.showBeams,
        humanReferenceVisible:
          parsed.viewportPrefs?.humanReferenceVisible ?? def.viewportPrefs.humanReferenceVisible,
        visualMode:
          parsed.viewportPrefs?.visualMode === 'original' ||
          parsed.viewportPrefs?.visualMode === 'simulation'
            ? parsed.viewportPrefs.visualMode
            : 'studio',
        viewportBrightness:
          typeof parsed.viewportPrefs?.viewportBrightness === 'number' &&
          Number.isFinite(parsed.viewportPrefs.viewportBrightness)
            ? Math.max(0.4, Math.min(1.8, parsed.viewportPrefs.viewportBrightness))
            : def.viewportPrefs.viewportBrightness,
      },
      layoutPrefs: {
        leftWidthPx:
          typeof parsed.layoutPrefs?.leftWidthPx === 'number' &&
          Number.isFinite(parsed.layoutPrefs.leftWidthPx)
            ? Math.max(220, Math.min(440, Math.round(parsed.layoutPrefs.leftWidthPx)))
            : def.layoutPrefs.leftWidthPx,
        rightWidthPx:
          typeof parsed.layoutPrefs?.rightWidthPx === 'number' &&
          Number.isFinite(parsed.layoutPrefs.rightWidthPx)
            ? Math.max(260, Math.min(480, Math.round(parsed.layoutPrefs.rightWidthPx)))
            : def.layoutPrefs.rightWidthPx,
        dockHeightPx:
          typeof parsed.layoutPrefs?.dockHeightPx === 'number' &&
          Number.isFinite(parsed.layoutPrefs.dockHeightPx)
            ? Math.max(180, Math.min(460, Math.round(parsed.layoutPrefs.dockHeightPx)))
            : def.layoutPrefs.dockHeightPx,
        leftCollapsed: Boolean(parsed.layoutPrefs?.leftCollapsed),
        rightCollapsed: Boolean(parsed.layoutPrefs?.rightCollapsed),
        dockCollapsed: Boolean(parsed.layoutPrefs?.dockCollapsed),
      },
      recentProjectorSpecs: Array.isArray(parsed.recentProjectorSpecs)
        ? parsed.recentProjectorSpecs
            .filter((x): x is string => typeof x === 'string' && x.length > 0)
            .slice(0, 6)
        : [...def.recentProjectorSpecs],
      projectDefaults: {
        ambientLux:
          typeof parsed.projectDefaults?.ambientLux === 'number' &&
          Number.isFinite(parsed.projectDefaults.ambientLux)
            ? Math.max(0, parsed.projectDefaults.ambientLux)
            : def.projectDefaults.ambientLux,
        reflectance:
          typeof parsed.projectDefaults?.reflectance === 'number' &&
          Number.isFinite(parsed.projectDefaults.reflectance)
            ? Math.max(0.05, Math.min(0.98, parsed.projectDefaults.reflectance))
            : def.projectDefaults.reflectance,
      },
      exportDefaults: {
        printScale: ([50, 100, 200].includes(Number(parsed.exportDefaults?.printScale))
          ? Number(parsed.exportDefaults?.printScale)
          : 100) as 50 | 100 | 200,
        includeAssetManifest: parsed.exportDefaults?.includeAssetManifest !== false,
      },
    };
  } catch {
    return def;
  }
}

export function saveLocalSettings(
  settings: VeldLuxSettings,
  storage?: SettingsStorageLike | null,
): VeldLuxSettings {
  const s = getStorage(storage);
  if (s) {
    try {
      s.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors in localStorage settings
    }
  }
  return settings;
}

export function loadLocalProfiles(storage?: SettingsStorageLike | null): LocalAccountProfile[] {
  const s = getStorage(storage);
  if (!s) return DEFAULT_LOCAL_PROFILES.map((p) => ({ ...p }));
  try {
    const raw = s.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCAL_PROFILES.map((p) => ({ ...p }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_LOCAL_PROFILES.map((p) => ({ ...p }));
    }
    const valid = parsed.filter(
      (p): p is LocalAccountProfile =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as LocalAccountProfile).id === 'string' &&
        typeof (p as LocalAccountProfile).displayName === 'string',
    );
    if (valid.length === 0) return DEFAULT_LOCAL_PROFILES.map((p) => ({ ...p }));
    if (!valid.some((p) => p.active)) valid[0] = { ...valid[0], active: true };
    return valid;
  } catch {
    return DEFAULT_LOCAL_PROFILES.map((p) => ({ ...p }));
  }
}

export function saveLocalProfiles(
  profiles: LocalAccountProfile[],
  storage?: SettingsStorageLike | null,
): LocalAccountProfile[] {
  const normalized =
    profiles.length > 0 ? profiles : DEFAULT_LOCAL_PROFILES.map((p) => ({ ...p }));
  if (!normalized.some((p) => p.active)) {
    normalized[0] = { ...normalized[0], active: true };
  }
  const s = getStorage(storage);
  if (s) {
    try {
      s.setItem(PROFILES_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota error
    }
  }
  return normalized;
}

export function switchLocalProfile(
  profileId: string,
  storage?: SettingsStorageLike | null,
): LocalAccountProfile[] {
  const current = loadLocalProfiles(storage);
  const exists = current.some((p) => p.id === profileId);
  if (!exists) return current;
  const next = current.map((p) => ({ ...p, active: p.id === profileId }));
  return saveLocalProfiles(next, storage);
}

export function snapToGrid(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
}

export function applySettingsToDocument(
  settings: VeldLuxSettings,
  doc: Pick<Document, 'documentElement'> | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc?.documentElement) return;
  doc.documentElement.setAttribute('data-theme', settings.theme);
  doc.documentElement.setAttribute('data-density', settings.layoutDensity);
  doc.documentElement.setAttribute('lang', settings.language);
}
