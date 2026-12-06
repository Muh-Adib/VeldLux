import { describe, expect, test } from 'bun:test';
import {
  applySettingsToDocument,
  createDefaultSettings,
  DEFAULT_LOCAL_PROFILES,
  loadLocalProfiles,
  loadLocalSettings,
  saveLocalProfiles,
  saveLocalSettings,
  snapToGrid,
  switchLocalProfile,
  type SettingsStorageLike,
} from '../src/lib/localSettings';

function memoryStorage(): SettingsStorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('Workstream D (A05) — Offline-First Account, Profiles & Functional Settings', () => {
  test('loadLocalSettings / saveLocalSettings persist versioned settings and reject malformed overrides cleanly', () => {
    const store = memoryStorage();
    const initial = loadLocalSettings(store);
    expect(initial.theme).toBe('dark');
    expect(initial.language).toBe('id');
    expect(initial.gridSnapM).toBe(0.25);

    const updated = {
      ...initial,
      theme: 'high-contrast' as const,
      language: 'en' as const,
      renderQuality: 'high' as const,
      gridSnapM: 0.5 as const,
      autosaveEnabled: true,
      autosaveIntervalSec: 30 as const,
      exportDefaults: { printScale: 50 as const, includeAssetManifest: true },
    };
    saveLocalSettings(updated, store);

    const reloaded = loadLocalSettings(store);
    expect(reloaded.theme).toBe('high-contrast');
    expect(reloaded.language).toBe('en');
    expect(reloaded.renderQuality).toBe('high');
    expect(reloaded.gridSnapM).toBe(0.5);
    expect(reloaded.autosaveEnabled).toBe(true);
    expect(reloaded.exportDefaults.printScale).toBe(50);

    // Corrupt JSON fails safe back to defaults without crashing
    store.setItem('veldlux_settings_v1', '{broken-json');
    expect(loadLocalSettings(store)).toEqual(createDefaultSettings());
  });

  test('local profile registry switches and updates isolated local profiles without cloud auth', () => {
    const store = memoryStorage();
    const initial = loadLocalProfiles(store);
    expect(initial.length).toBeGreaterThanOrEqual(DEFAULT_LOCAL_PROFILES.length);
    expect(initial.some((p) => p.active)).toBe(true);

    const switched = switchLocalProfile('profile-td', store);
    expect(switched.find((p) => p.id === 'profile-td')?.active).toBe(true);
    expect(switched.filter((p) => p.active)).toHaveLength(1);

    const added = [
      ...switched.map((p) => ({ ...p, active: false })),
      {
        id: 'profile-guest-crew',
        displayName: 'FOH Tech',
        organization: 'Stage Crew',
        role: 'Operator' as const,
        active: true,
      },
    ];
    saveLocalProfiles(added, store);
    const reloaded = loadLocalProfiles(store);
    expect(reloaded.find((p) => p.active)?.displayName).toBe('FOH Tech');
  });

  test('snapToGrid & applySettingsToDocument enforce real coordinate snap & DOM theme attributes', () => {
    expect(snapToGrid(3.14, 0)).toBe(3.14);
    expect(snapToGrid(3.14, 0.25)).toBeCloseTo(3.25, 5);
    expect(snapToGrid(3.38, 0.5)).toBeCloseTo(3.5, 5);

    const attrs = new Map<string, string>();
    const fakeDoc = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
      },
    };
    applySettingsToDocument(
      { ...createDefaultSettings(), theme: 'high-contrast', language: 'en', layoutDensity: 'compact' },
      fakeDoc as unknown as Document,
    );
    expect(attrs.get('data-theme')).toBe('high-contrast');
    expect(attrs.get('lang')).toBe('en');
    expect(attrs.get('data-density')).toBe('compact');
  });
});
