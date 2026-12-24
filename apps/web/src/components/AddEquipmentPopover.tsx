/**
 * "+ Perangkat" — add production equipment by catalog MODEL (specId), grouped
 * by the five ADR-0006 categories. Lists come from @veldlux/core catalogs only.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CONTROL_POWER_CATALOG,
  LED_WALL_CATALOG,
  PROJECTOR_CATALOG,
  listCatalogFixtureOptions,
  type ControlPowerKind,
  type FixtureKind,
  type ProductionCategory,
} from '@veldlux/core';
import { Cpu, Flame, Monitor, Plus, Search, Volume2, Wind, X } from 'lucide-react';

export interface CatalogFixturePick {
  kind: FixtureKind;
  specId: string | null;
  name: string;
}

interface AddEquipmentPopoverProps {
  open: boolean;
  onClose: () => void;
  onAddProjector: (specId: string) => void;
  onAddFixture: (pick: CatalogFixturePick) => void;
  onAddLedWall: (specId: string, name: string) => void;
  onAddControlDevice: (device: { kind: ControlPowerKind; specId: string; name: string }) => void;
}

const TABS: Array<{ id: ProductionCategory; label: string; color: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'display', label: 'Display', color: '#C084FC', icon: Monitor },
  { id: 'lighting', label: 'Lighting', color: '#FACC15', icon: Flame },
  { id: 'atmosphere', label: 'Atmosphere', color: '#2EE6A6', icon: Wind },
  { id: 'audio', label: 'Audio', color: '#FF7849', icon: Volume2 },
  { id: 'control-power', label: 'Control & Power', color: '#F5F6FA', icon: Cpu },
];

const CP_KIND_LABEL: Record<ControlPowerKind, string> = {
  'lighting-console': 'Konsol lighting',
  'dmx-node': 'DMX node',
  'dmx-splitter': 'DMX splitter',
  'dimmer-pack': 'Dimmer pack',
  'power-distro': 'Power distro',
};

interface Row {
  key: string;
  title: string;
  detail: string;
  estimated: boolean;
  onPick: () => void;
}

export const AddEquipmentPopover: React.FC<AddEquipmentPopoverProps> = ({
  open,
  onClose,
  onAddProjector,
  onAddFixture,
  onAddLedWall,
  onAddControlDevice,
}) => {
  const [tab, setTab] = useState<ProductionCategory>('display');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const sections = useMemo((): Array<{ title: string; rows: Row[] }> => {
    const pick = (fn: () => void) => () => {
      fn();
      onClose();
    };
    if (tab === 'display') {
      return [
        {
          title: 'Proyektor (lanjut ke penempatan)',
          rows: Object.values(PROJECTOR_CATALOG)
            .filter((s) => s.id !== 'custom-free-lens')
            .map((s) => ({
              key: s.id,
              title: `${s.brand} ${s.model}`,
              detail: `${s.lumens.toLocaleString('id-ID')} lm · ${s.resX}×${s.resY}`,
              estimated: false,
              onPick: pick(() => onAddProjector(s.id)),
            })),
        },
        {
          title: 'LED Wall (kabinet)',
          rows: Object.values(LED_WALL_CATALOG).map((s) => ({
            key: s.id,
            title: `${s.brand} ${s.model}`,
            detail: `Pitch ${s.pixelPitchMm.value} mm · kabinet ${s.cabinetSizeMm.w}×${s.cabinetSizeMm.h} mm`,
            estimated: false,
            onPick: pick(() => onAddLedWall(s.id, `LED Wall ${s.model}`)),
          })),
        },
      ];
    }
    if (tab === 'control-power') {
      return [
        {
          title: 'Kontrol DMX & distribusi daya',
          rows: Object.values(CONTROL_POWER_CATALOG).map((d) => ({
            key: d.id,
            title: `${d.brand} ${d.model}`,
            detail: [
              CP_KIND_LABEL[d.kind],
              d.dmxOutputPorts ? `${d.dmxOutputPorts}× DMX OUT` : null,
              d.circuits?.length ? `${d.circuits.length} sirkuit` : null,
            ]
              .filter(Boolean)
              .join(' · '),
            estimated: d.provenance === 'estimated',
            onPick: pick(() => onAddControlDevice({ kind: d.kind, specId: d.id, name: d.model.split(' (')[0]! })),
          })),
        },
      ];
    }
    const opts = listCatalogFixtureOptions(tab);
    return [
      {
        title: tab === 'lighting' ? 'Lampu (mode DMX default = mode pertama datasheet)' : tab === 'atmosphere' ? 'Hazer & fog' : 'Speaker & subwoofer',
        rows: opts.map((o) => ({
          key: o.specId ?? `generic-${o.kind}`,
          title: o.label,
          detail: o.detail,
          estimated: o.estimated,
          onPick: pick(() => onAddFixture({ kind: o.kind, specId: o.specId, name: o.label })),
        })),
      },
    ];
  }, [tab, onAddControlDevice, onAddFixture, onAddLedWall, onAddProjector, onClose]);

  if (!open) return null;
  const q = query.trim().toLowerCase();
  const active = TABS.find((t) => t.id === tab)!;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-equipment-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15171C] text-[#F5F6FA] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2">
            <Plus aria-hidden className="h-4 w-4 text-[#FF7849]" />
            <h2 id="add-equipment-title" className="text-sm font-semibold">
              Tambah Perangkat Produksi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div role="tablist" aria-label="Kategori perangkat" className="flex gap-1 overflow-x-auto border-b border-white/[0.08] px-3 pt-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                data-testid={`add-equipment-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`flex min-h-[32px] items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-1.5 text-xs font-medium transition ${
                  on ? 'text-[#F5F6FA]' : 'border-transparent text-[#A6ABB8] hover:text-[#F5F6FA]'
                }`}
                style={on ? { borderColor: t.color } : undefined}
              >
                <span style={{ color: t.color }}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="border-b border-white/[0.08] px-4 py-2">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#A6ABB8]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Cari model"
              placeholder="Cari merek atau model…"
              className="w-full rounded-xl border border-white/[0.08] bg-[#0C0D10] py-1.5 pl-8 pr-2 text-xs text-[#F5F6FA] placeholder:text-[#A6ABB8]/70 focus:border-[#2EE6A6] focus:outline-none"
            />
          </div>
        </div>

        <div role="tabpanel" aria-label={active.label} className="flex-1 space-y-4 overflow-y-auto p-4">
          {sections.map((sec) => {
            const rows = sec.rows.filter((r) => !q || r.title.toLowerCase().includes(q) || r.detail.toLowerCase().includes(q));
            return (
              <div key={sec.title}>
                <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: active.color }}>
                  {sec.title}
                </h3>
                {rows.length === 0 ? (
                  <p className="text-[11px] text-[#A6ABB8]">Tidak ada model yang cocok.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {rows.map((r) => (
                      <button
                        key={r.key}
                        type="button"
                        data-testid={`add-equipment-option-${r.key}`}
                        onClick={r.onPick}
                        className="flex min-h-[44px] flex-col rounded-xl border border-white/[0.08] bg-[#1F222A] p-2.5 text-left text-xs transition hover:border-[#FF7849]/50"
                      >
                        <span className="font-semibold">{r.title}</span>
                        <span className="mt-0.5 text-[11px] text-[#A6ABB8]">
                          {r.detail}
                          {r.estimated && <span className="ml-1 text-[#FACC15]">· estimasi (tanpa datasheet)</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
};
