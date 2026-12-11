import React, { useEffect, useState } from 'react';
import { HardDrive, Keyboard, Monitor, Settings, Shield, UserCheck, X } from 'lucide-react';
import {
  KEYBOARD_SHORTCUT_REFERENCE,
  createDefaultSettings,
  type GridSnapStep,
  type LocalAccountProfile,
  type VeldLuxSettings,
} from '../lib/localSettings';
import { listProjects, listTrashedProjects } from '../lib/projectLibrary';
import { listMediaAssets, listTrashedMediaAssets } from '../lib/mediaLibrary';

type TabId = 'account' | 'workspace' | 'viewport' | 'shortcuts' | 'storage';

interface AccountSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: VeldLuxSettings;
  onUpdateSettings: (next: VeldLuxSettings) => void;
  profiles: LocalAccountProfile[];
  onSwitchProfile: (id: string) => void;
  onSaveProfiles: (next: LocalAccountProfile[]) => void;
  onOpenProjects: () => void;
  onOpenMediaManager: () => void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  profiles,
  onSwitchProfile,
  onSaveProfiles,
  onOpenProjects,
  onOpenMediaManager,
}) => {
  const [tab, setTab] = useState<TabId>('account');
  const [newName, setNewName] = useState('');
  const [newOrg, setNewOrg] = useState('PrismLux Local Studio');
  const [newRole, setNewRole] = useState<LocalAccountProfile['role']>('Operator');
  const [storageInfo, setStorageInfo] = useState<{
    usageText: string;
    activeProjects: number;
    trashedProjects: number;
    activeMedia: number;
    trashedMedia: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || tab !== 'storage') return;
    let cancelled = false;
    (async () => {
      try {
        const [ap, tp, am, tm] = await Promise.all([
          listProjects().catch(() => []),
          listTrashedProjects().catch(() => []),
          listMediaAssets().catch(() => []),
          listTrashedMediaAssets().catch(() => []),
        ]);
        let usageText = 'Unknown (StorageManager API unavailable)';
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          const uMb = ((est.usage ?? 0) / (1024 * 1024)).toFixed(1);
          const qMb = est.quota ? `${(est.quota / (1024 * 1024)).toFixed(0)} MB` : 'Unknown';
          usageText = `${uMb} MB / ${qMb}`;
        }
        if (!cancelled) {
          setStorageInfo({
            usageText,
            activeProjects: ap.length,
            trashedProjects: tp.length,
            activeMedia: am.length,
            trashedMedia: tm.length,
          });
        }
      } catch {
        // Ignore read error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tab]);

  if (!open) return null;

  const isEn = settings.language === 'en';
  const activeProfile = profiles.find((p) => p.active) ?? profiles[0];

  const handleAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const id = `profile-${Date.now().toString(36)}`;
    const next: LocalAccountProfile[] = [
      ...profiles.map((p) => ({ ...p, active: false })),
      {
        id,
        displayName: trimmed,
        organization: newOrg.trim() || 'Local Studio',
        role: newRole,
        active: true,
      },
    ];
    onSaveProfiles(next);
    setNewName('');
  };

  return (
    <div
      role="dialog"
      aria-label={isEn ? 'Account and Settings' : 'Akun dan Pengaturan Studio'}
      data-testid="settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15171C] text-xs text-[#F5F6FA] shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#FF7849]" />
            <div>
              <h2 className="text-sm font-semibold text-[#F5F6FA]">
                {isEn ? 'Local Account & PrismLux Studio Settings (Offline-First)' : 'Akun Lokal & Pengaturan PrismLux Studio (Offline-First)'}
              </h2>
              <p className="text-[10px] text-[#A6ABB8]">
                {activeProfile?.displayName} · {activeProfile?.role}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close settings dialog"
            onClick={onClose}
            className="rounded-lg p-1 text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <nav role="tablist" className="flex flex-wrap gap-1 border-b border-white/[0.08] bg-[#0C0D10]/70 px-3 py-2">
          {[
            { id: 'account' as const, label: isEn ? 'Account & Profile' : 'Akun & Profil', Icon: UserCheck },
            { id: 'workspace' as const, label: isEn ? 'Workspace & Units' : 'Workspace & Unit', Icon: Monitor },
            { id: 'viewport' as const, label: isEn ? 'Viewport & Defaults' : 'Viewport & Default', Icon: Shield },
            { id: 'shortcuts' as const, label: isEn ? 'Shortcuts' : 'Pintasan', Icon: Keyboard },
            { id: 'storage' as const, label: isEn ? 'Storage & Export' : 'Penyimpanan & Ekspor', Icon: HardDrive },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`settings-tab-${id}`}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition ${
                tab === id
                  ? 'bg-[#FF7849]/18 text-[#FF7849] ring-1 ring-[#FF7849]/45'
                  : 'text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {tab === 'account' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#2EE6A6]/30 bg-[#2EE6A6]/10 p-2.5 text-[11px] text-[#2EE6A6]">
                {isEn
                  ? 'Local Offline Operator Mode (A05): Profiles are scoped to this browser without external cloud auth or billing. Local IndexedDB projects and media remain completely offline-first.'
                  : 'Mode Operator Lokal Offline (A05): Profil tersimpan lokal di browser tanpa autentikasi cloud eksternal atau penagihan. Seluruh proyek & media IndexedDB tetap offline-first.'}
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-[#F5F6FA]">
                  {isEn ? 'Active Local Profiles' : 'Daftar Profil Lokal'}
                </div>
                {profiles.map((p) => {
                  const initials = p.displayName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() ?? '')
                    .join('');
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 transition ${
                        p.active
                          ? 'border-[#FF7849]/55 bg-[#FF7849]/10'
                          : 'border-white/[0.08] bg-[#1F222A]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                            p.active
                              ? 'bg-[#FF7849] text-[#0C0D10]'
                              : 'bg-[#0C0D10] text-[#A6ABB8] ring-1 ring-white/[0.1]'
                          }`}
                        >
                          {initials || 'PL'}
                        </span>
                        <div>
                          <div className="font-medium text-[#F5F6FA]">{p.displayName}</div>
                          <div className="text-[10px] text-[#A6ABB8]">
                            {p.role} · {p.organization}
                          </div>
                        </div>
                      </div>
                      {p.active ? (
                        <span className="rounded-full bg-[#2EE6A6]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#2EE6A6]">
                          {isEn ? 'Active' : 'Aktif'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSwitchProfile(p.id)}
                          className="rounded-full border border-white/[0.1] bg-[#0C0D10] px-2.5 py-1 text-[11px] font-medium text-[#F5F6FA] transition hover:border-[#2EE6A6] hover:text-[#2EE6A6]"
                        >
                          {isEn ? 'Switch' : 'Gunakan'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleAddProfile} className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0C0D10]/70 p-3">
                <div className="font-semibold text-[#F5F6FA]">
                  {isEn ? 'Add Local Operator Profile' : 'Tambah Profil Operator Lokal'}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder={isEn ? 'Display name' : 'Nama tampilan'}
                    aria-label="Profile display name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="rounded-xl border border-white/[0.1] bg-[#15171C] px-2.5 py-1.5 text-[#F5F6FA]"
                  />
                  <input
                    type="text"
                    placeholder={isEn ? 'Organization' : 'Studio / Tim'}
                    aria-label="Profile organization"
                    value={newOrg}
                    onChange={(e) => setNewOrg(e.target.value)}
                    className="rounded-xl border border-white/[0.1] bg-[#15171C] px-2.5 py-1.5 text-[#F5F6FA]"
                  />
                  <select
                    aria-label="Profile role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as LocalAccountProfile['role'])}
                    className="rounded-xl border border-white/[0.1] bg-[#15171C] px-2.5 py-1.5 text-[#F5F6FA]"
                  >
                    <option value="Show Designer">Show Designer</option>
                    <option value="Technical Director">Technical Director</option>
                    <option value="Operator">Operator</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-[#FF7849] px-3 py-1.5 font-semibold text-[#0C0D10] hover:bg-[#ff8a61]"
                >
                  {isEn ? 'Create Local Profile' : 'Simpan Profil Lokal'}
                </button>
              </form>
            </div>
          )}

          {tab === 'workspace' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-slate-400">{isEn ? 'Theme' : 'Tema Tampilan'}</span>
                <select
                  data-testid="settings-theme-select"
                  value={settings.theme}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      theme: e.target.value as VeldLuxSettings['theme'],
                    })
                  }
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="dark">Dark Studio (Default)</option>
                  <option value="high-contrast">High Contrast</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">{isEn ? 'UI Language' : 'Bahasa Antarmuka'}</span>
                <select
                  data-testid="settings-language-select"
                  value={settings.language}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      language: e.target.value as VeldLuxSettings['language'],
                    })
                  }
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="id">Bahasa Indonesia</option>
                  <option value="en">English</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">{isEn ? 'Measurement Unit' : 'Satuan Ukur'}</span>
                <select
                  data-testid="settings-unit-select"
                  value={settings.displayUnit}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      displayUnit: e.target.value as VeldLuxSettings['displayUnit'],
                    })
                  }
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="m">Meters (m)</option>
                  <option value="cm">Centimeters (cm)</option>
                  <option value="mm">Millimeters (mm)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">{isEn ? 'Panel Density' : 'Kepadatan Tata Letak'}</span>
                <select
                  value={settings.layoutDensity}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      layoutDensity: e.target.value as VeldLuxSettings['layoutDensity'],
                    })
                  }
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="comfortable">Comfortable</option>
                  <option value="compact">Compact</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">{isEn ? 'Grid Snap (m)' : 'Snap Grid Koordinat (m)'}</span>
                <select
                  data-testid="settings-gridsnap-select"
                  value={String(settings.gridSnapM)}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      gridSnapM: Number(e.target.value) as GridSnapStep,
                    })
                  }
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="0">Off (Free)</option>
                  <option value="0.1">0.10 m</option>
                  <option value="0.25">0.25 m</option>
                  <option value="0.5">0.50 m</option>
                  <option value="1">1.00 m</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">{isEn ? 'Default New-Project Mode' : 'Mode Default Proyek Baru'}</span>
                <select
                  value={settings.workspaceDefault}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      workspaceDefault: e.target.value as 'design' | 'simulate',
                    })
                  }
                  className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                >
                  <option value="design">Design (Editable)</option>
                  <option value="simulate">Simulate (Read-Only)</option>
                </select>
              </label>
            </div>
          )}

          {tab === 'viewport' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block text-slate-400">{isEn ? '3D Render DPR Quality' : 'Kualitas Render 3D (DPR)'}</span>
                  <select
                    data-testid="settings-render-quality"
                    value={settings.renderQuality}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        renderQuality: e.target.value as VeldLuxSettings['renderQuality'],
                      })
                    }
                    className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                  >
                    <option value="high">High (Native DPR up to 2x)</option>
                    <option value="standard">Standard (DPR 1–1.25x, Faster)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-slate-400">{isEn ? 'Default Ambient Light (lx)' : 'Cahaya Ambien Default (lx)'}</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={settings.projectDefaults.ambientLux}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        projectDefaults: {
                          ...settings.projectDefaults,
                          ambientLux: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-slate-400">{isEn ? 'Default Surface Reflectance' : 'Reflektansi Permukaan Default'}</span>
                  <input
                    type="number"
                    min={0.05}
                    max={0.98}
                    step={0.05}
                    value={settings.projectDefaults.reflectance}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        projectDefaults: {
                          ...settings.projectDefaults,
                          reflectance: Math.max(0.05, Math.min(0.98, Number(e.target.value) || 0.6)),
                        },
                      })
                    }
                    className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded border border-white/[0.08] bg-[#1F222A] p-3">
                {[
                  ['showTrusses', isEn ? 'Show Trusses' : 'Tampilkan Truss'],
                  ['showSoffits', isEn ? 'Show Soffits' : 'Tampilkan Soffit'],
                  ['showBeams', isEn ? 'Show Beam Cones' : 'Tampilkan Kerucut Beam'],
                  ['humanReferenceVisible', isEn ? 'Show Human Scale (1.65m)' : 'Tampilkan Skala Manusia'],
                ].map(([key, label]) => {
                  const k = key as 'showTrusses' | 'showSoffits' | 'showBeams' | 'humanReferenceVisible';
                  return (
                    <label key={k} className="flex cursor-pointer items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={settings.viewportPrefs[k]}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            viewportPrefs: { ...settings.viewportPrefs, [k]: e.target.checked },
                          })
                        }
                        className="accent-[#2EE6A6]"
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="space-y-3">
              <label className="flex cursor-pointer items-center justify-between rounded border border-white/[0.08] bg-[#1F222A] px-3 py-2">
                <span>{isEn ? 'Enable Global Studio Keyboard Shortcuts' : 'Aktifkan Pintasan Keyboard Global Studio'}</span>
                <input
                  type="checkbox"
                  checked={settings.shortcutsEnabled}
                  onChange={(e) => onUpdateSettings({ ...settings, shortcutsEnabled: e.target.checked })}
                  className="accent-[#2EE6A6]"
                />
              </label>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-left text-[10px] uppercase text-slate-400">
                    <th className="py-1.5 pr-3">Keys</th>
                    <th className="py-1.5">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {KEYBOARD_SHORTCUT_REFERENCE.map((s) => (
                    <tr key={s.keys} className="border-b border-white/[0.08]/50">
                      <td className="py-1.5 pr-3 font-mono text-cyan-300">{s.keys}</td>
                      <td className="py-1.5 text-slate-200">{isEn ? s.actionEn : s.actionId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'storage' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2 rounded border border-white/[0.08] bg-[#1F222A] px-3 py-2">
                  <input
                    type="checkbox"
                    data-testid="settings-autosave-checkbox"
                    checked={settings.autosaveEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, autosaveEnabled: e.target.checked })
                    }
                    className="accent-[#2EE6A6]"
                  />
                  <span>{isEn ? 'Enable Periodic Autosave' : 'Aktifkan Autosave Berkala'}</span>
                </label>

                <label className="flex items-center justify-between rounded border border-white/[0.08] bg-[#1F222A] px-3 py-2">
                  <span className="text-slate-400">{isEn ? 'Autosave Interval' : 'Interval Autosave'}</span>
                  <select
                    value={String(settings.autosaveIntervalSec)}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        autosaveIntervalSec: Number(e.target.value) as 30 | 60 | 120,
                      })
                    }
                    className="rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-white"
                  >
                    <option value="30">30s</option>
                    <option value="60">60s</option>
                    <option value="120">120s</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-slate-400">{isEn ? 'Default A3 Plan Print Scale' : 'Skala Cetak Default Denah A3'}</span>
                  <select
                    data-testid="settings-printscale-select"
                    value={String(settings.exportDefaults.printScale)}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        exportDefaults: {
                          ...settings.exportDefaults,
                          printScale: Number(e.target.value) as 50 | 100 | 200,
                        },
                      })
                    }
                    className="w-full rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1.5 text-white"
                  >
                    <option value="50">1:50</option>
                    <option value="100">1:100 (Standard)</option>
                    <option value="200">1:200</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2 rounded border border-white/[0.08] bg-[#1F222A] p-3">
                <div className="font-semibold text-slate-300">
                  {isEn ? 'Browser Local Storage & Safe Management (A03)' : 'Penyimpanan Lokal Browser & Manajemen Aman (A03)'}
                </div>
                <div className="text-slate-300">
                  {isEn ? 'Quota usage: ' : 'Pemakaian kuota: '}
                  <span className="font-mono text-cyan-300">{storageInfo?.usageText ?? 'Loading...'}</span>
                </div>
                {storageInfo && (
                  <div className="text-[11px] text-slate-400">
                    Projects: {storageInfo.activeProjects} active / {storageInfo.trashedProjects} Sampah · Media: {storageInfo.activeMedia} active / {storageInfo.trashedMedia} Sampah
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProjects();
                    }}
                    className="rounded border border-white/[0.1] bg-[#1F222A] px-2.5 py-1 text-slate-200 hover:border-[#2EE6A6]"
                  >
                    {isEn ? 'Open Projects & Sampah' : 'Buka Daftar Proyek & Sampah'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMediaManager();
                    }}
                    className="rounded border border-white/[0.1] bg-[#1F222A] px-2.5 py-1 text-slate-200 hover:border-[#2EE6A6]"
                  >
                    {isEn ? 'Open Media Library' : 'Buka Media Library'}
                  </button>
                </div>
                <p className="text-[10px] text-amber-300">
                  {isEn
                    ? 'A03 safety invariant: automatic deletion is permanently OFF; manage Sampah non-destructively.'
                    : 'Invarian keamanan A03: penghapusan otomatis permanen dimatikan; kelola Sampah secara non-destruktif.'}
                </p>
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-white/[0.08] bg-[#1F222A] px-4 py-2.5">
          <button
            type="button"
            onClick={() => onUpdateSettings(createDefaultSettings())}
            className="rounded border border-white/[0.1] px-2.5 py-1 text-slate-300 hover:border-slate-500"
          >
            {isEn ? 'Reset Defaults' : 'Reset Default'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-[#FF7849] px-3 py-1 font-medium text-[#0C0D10] hover:bg-[#ff8a61]"
          >
            {isEn ? 'Done' : 'Selesai'}
          </button>
        </footer>
      </div>
    </div>
  );
};
