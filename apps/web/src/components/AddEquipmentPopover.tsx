import React, { useState } from 'react';
import {
  AUDIO_CATALOG,
  CONTROL_POWER_CATALOG,
  LED_WALL_CATALOG,
  PROJECTOR_CATALOG,
  type ControlPowerDevice,
  type ControlPowerKind,
  type FixtureKind,
  type LedWallGroup,
  type ProductionCategory,
  type ProjectorHead,
  type StageFixture,
} from '@veldlux/core';
import { Plus, X, Monitor, Flame, Wind, Volume2, Cpu } from 'lucide-react';

interface AddEquipmentPopoverProps {
  open: boolean;
  onClose: () => void;
  onAddProjector: (specId: string) => void;
  onAddFixture: (fixture: Partial<StageFixture> & { kind: FixtureKind; name: string }) => void;
  onAddLedWall: (specId: string, name: string) => void;
  onAddControlDevice: (device: Partial<ControlPowerDevice> & { kind: ControlPowerKind; name: string }) => void;
}

const CATEGORY_TABS: Array<{ id: ProductionCategory; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'display', label: 'Display', icon: Monitor },
  { id: 'lighting', label: 'Lighting', icon: Flame },
  { id: 'atmosphere', label: 'Atmosphere', icon: Wind },
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'control-power', label: 'Control & Power', icon: Cpu },
];

export const AddEquipmentPopover: React.FC<AddEquipmentPopoverProps> = ({
  open,
  onClose,
  onAddProjector,
  onAddFixture,
  onAddLedWall,
  onAddControlDevice,
}) => {
  const [activeTab, setActiveTab] = useState<ProductionCategory>('display');

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-equipment-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-neutral-800 bg-neutral-900 shadow-2xl text-neutral-100 flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-cyan-400" />
            <h2 id="add-equipment-title" className="text-lg font-semibold text-white">
              Tambah Perangkat Produksi
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex border-b border-neutral-800 bg-neutral-950/50 px-3 pt-2 gap-1 overflow-x-auto">
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-medium border-b-2 transition-colors min-h-[36px] whitespace-nowrap ${
                  active
                    ? 'border-cyan-400 text-cyan-400 bg-neutral-900'
                    : 'border-transparent text-neutral-400 hover:text-neutral-200 hover:border-neutral-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'display' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-400 mb-2">
                  Proyektor Proyeksi
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Object.values(PROJECTOR_CATALOG).map((spec) => (
                    <button
                      key={spec.id}
                      onClick={() => {
                        onAddProjector(spec.id);
                        onClose();
                      }}
                      className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-cyan-500/50 transition-all text-xs group min-h-[44px]"
                    >
                      <span className="font-semibold text-neutral-100 group-hover:text-cyan-400">
                        {spec.brand} {spec.model}
                      </span>
                      <span className="text-neutral-400 mt-1">
                        {spec.lumens.toLocaleString()} ANSI Lumens | {spec.resX}x{spec.resY}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-400 mb-2">
                  LED Wall System
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Object.values(LED_WALL_CATALOG).map((spec) => (
                    <button
                      key={spec.id}
                      onClick={() => {
                        onAddLedWall(spec.id, `LED Wall ${spec.model}`);
                        onClose();
                      }}
                      className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-cyan-500/50 transition-all text-xs group min-h-[44px]"
                    >
                      <span className="font-semibold text-neutral-100 group-hover:text-cyan-400">
                        {spec.brand} {spec.model}
                      </span>
                      <span className="text-neutral-400 mt-1">
                        Pitch: {spec.pixelPitchMm.value}mm | Cabinet: {spec.cabinetSizeMm.w}x{spec.cabinetSizeMm.h}mm
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'lighting' && (
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-2">
                Lighting Fixtures
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    onAddFixture({ kind: 'led-par', name: 'Chauvet Freedom Par Q4' });
                    onClose();
                  }}
                  className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-amber-500/50 transition-all text-xs group min-h-[44px]"
                >
                  <span className="font-semibold text-neutral-100 group-hover:text-amber-400">
                    Chauvet Freedom Par Q4 (LED PAR)
                  </span>
                  <span className="text-neutral-400 mt-1">4x 5W RGBA LED | DMX 4/10 ch | 180W</span>
                </button>

                <button
                  onClick={() => {
                    onAddFixture({ kind: 'wash', name: 'Martin RUSH MH 6 Wash' });
                    onClose();
                  }}
                  className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-amber-500/50 transition-all text-xs group min-h-[44px]"
                >
                  <span className="font-semibold text-neutral-100 group-hover:text-amber-400">
                    Martin RUSH MH 6 Wash (Wash Fixture)
                  </span>
                  <span className="text-neutral-400 mt-1">12x 10W RGBW | DMX 14 ch | 180W</span>
                </button>

                <button
                  onClick={() => {
                    onAddFixture({ kind: 'moving-head', name: 'Robe BMFL Blade' });
                    onClose();
                  }}
                  className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-amber-500/50 transition-all text-xs group min-h-[44px]"
                >
                  <span className="font-semibold text-neutral-100 group-hover:text-amber-400">
                    Robe BMFL Blade (Moving Head)
                  </span>
                  <span className="text-neutral-400 mt-1">1700W Short Arc | DMX 49 ch | Framing Shutters</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'atmosphere' && (
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-purple-400 mb-2">
                Atmosphere & Special FX
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    onAddFixture({ kind: 'fog', name: 'Antari Z-1500 II Fogger' });
                    onClose();
                  }}
                  className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-purple-500/50 transition-all text-xs group min-h-[44px]"
                >
                  <span className="font-semibold text-neutral-100 group-hover:text-purple-400">
                    Antari Z-1500 II (Fog Machine)
                  </span>
                  <span className="text-neutral-400 mt-1">1500W Heater | Output 20,000 cu.ft/min | DMX 1 ch</span>
                </button>

                <button
                  onClick={() => {
                    onAddFixture({ kind: 'hazer', name: 'Reel EFX Diffusion DF-50' });
                    onClose();
                  }}
                  className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-purple-500/50 transition-all text-xs group min-h-[44px]"
                >
                  <span className="font-semibold text-neutral-100 group-hover:text-purple-400">
                    Reel EFX Diffusion DF-50 (Hazer)
                  </span>
                  <span className="text-neutral-400 mt-1">Continuous Haze | Fluid 35hr/gal | 1500W</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'audio' && (
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-2">
                Audio & Sound Systems
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.values(AUDIO_CATALOG).map((spec) => (
                  <button
                    key={spec.id}
                    onClick={() => {
                      onAddFixture({ kind: 'speaker', name: `${spec.brand} ${spec.model}` });
                      onClose();
                    }}
                    className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-emerald-500/50 transition-all text-xs group min-h-[44px]"
                  >
                    <span className="font-semibold text-neutral-100 group-hover:text-emerald-400">
                      {spec.brand} {spec.model}
                    </span>
                    <span className="text-neutral-400 mt-1">
                      SPL: {spec.maxSplContinuousDb?.value ?? spec.maxSplPeakDb?.value ?? 'N/A'} dB | Power: {spec.powerW?.value ?? 500}W
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'control-power' && (
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-rose-400 mb-2">
                Control & Power Infrastructure
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.values(CONTROL_POWER_CATALOG).map((dev) => (
                  <button
                    key={dev.id}
                    onClick={() => {
                      onAddControlDevice({
                        kind: dev.kind,
                        name: `${dev.brand} ${dev.model}`,
                        specId: dev.id,
                      });
                      onClose();
                    }}
                    className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-900/80 hover:bg-neutral-800 hover:border-rose-500/50 transition-all text-xs group min-h-[44px]"
                  >
                    <span className="font-semibold text-neutral-100 group-hover:text-rose-400">
                      {dev.brand} {dev.model}
                    </span>
                    <span className="text-neutral-400 mt-1">
                      {dev.kind} | DMX Out: {dev.dmxOutputPorts ?? 0} | DMX In: {dev.dmxInputPorts ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
