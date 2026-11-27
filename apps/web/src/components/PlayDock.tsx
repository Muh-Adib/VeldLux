import React from 'react';
import { Check, RefreshCw, Sparkles } from 'lucide-react';
import {
  solveGroupSeams,
  type PlayDockStep,
  type QcAuditReport,
  type SoftEdgeCurve,
  type VeldLuxProject,
} from '@veldlux/core';

interface PlayDockProps {
  project: VeldLuxProject;
  qc: QcAuditReport;
  onStep: (step: PlayDockStep) => void;
  onDetectSurfaces: () => void;
  onGroupBlend: (groupId: string, enabled: boolean, curve: SoftEdgeCurve) => void;
  onGroupMediaMode: (groupId: string, mode: 'calibration-1to1' | 'custom-media') => void;
  walkthroughProgress: number;
  onWalkthroughProgress: (v: number) => void;
}

const STEPS: Array<{ id: PlayDockStep; num: number; label: string }> = [
  { id: 'outputs', num: 1, label: 'Outputs' },
  { id: 'surfaces', num: 2, label: 'Surfaces' },
  { id: 'input', num: 3, label: 'Input' },
  { id: 'soft-edge', num: 4, label: 'Soft Edge' },
  { id: 'masks', num: 5, label: 'Masks' },
  { id: 'show', num: 6, label: 'Show & Walk' },
];

export const PlayDock: React.FC<PlayDockProps> = ({
  project,
  qc,
  onStep,
  onDetectSurfaces,
  onGroupBlend,
  onGroupMediaMode,
  walkthroughProgress,
  onWalkthroughProgress,
}) => {
  const floorGroup = project.groups.find((g) => g.orientation === 'floor') ?? project.groups[0];
  const floorSeams = floorGroup ? solveGroupSeams(floorGroup, project.projectors) : [];
  const healthyCount = floorSeams.filter((s) => s.status === 'healthy').length;

  return (
    <section
      aria-label="Play Dock mapping pipeline"
      className="flex h-44 shrink-0 flex-col border-t border-slate-800 bg-[#0d121b] text-xs"
    >
      {/* 6-Step Bar */}
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <nav aria-label="Projection mapping workflow" className="flex items-center gap-1">
          {STEPS.map((s) => {
            const active = project.activeStep === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onStep(s.id)}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <span className="font-mono text-[10px] opacity-75">{s.num}</span>
                <span>{s.label}</span>
                {s.num <= 4 && <Check className="h-3 w-3 text-emerald-400" />}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 text-[11px] text-slate-400">
          <span>
            Seams: <strong className="text-emerald-300">{healthyCount}/{floorSeams.length} healthy</strong>
          </span>
          <span>
            Coverage: <strong className="text-cyan-300">{qc.floorCoveragePct}%</strong>
          </span>
          <button
            type="button"
            onClick={onDetectSurfaces}
            className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3 w-3" />
            Detect & Recalculate
          </button>
        </div>
      </div>

      {/* Step Content */}
      <div className="flex flex-1 items-center gap-4 overflow-x-auto px-4 py-2">
        {project.activeStep === 'show' ? (
          <div className="flex w-full max-w-2xl items-center gap-4">
            <Sparkles className="h-5 w-5 shrink-0 text-cyan-400" />
            <div className="flex-1">
              <div className="flex justify-between text-slate-200">
                <span className="font-medium">Visitor Walkthrough (1.65 m Eye-Level)</span>
                <span className="font-mono text-cyan-300">
                  {Math.round(walkthroughProgress * 100)}% (Entrance → Exit)
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={walkthroughProgress}
                onChange={(e) => onWalkthroughProgress(Number(e.target.value))}
                className="mt-2 w-full accent-cyan-400"
              />
            </div>
          </div>
        ) : (
          project.groups.map((grp) => {
            const count = project.projectors.filter((p) => p.groupId === grp.id).length;
            return (
              <div
                key={grp.id}
                className="flex min-w-[260px] flex-col justify-between rounded-md border border-slate-800 bg-[#090d14] p-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: grp.color }} />
                    <span>{grp.name}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {count} PJ · {grp.surface ? `${grp.surface.widthM}×${grp.surface.heightM}m` : '—'}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => onGroupMediaMode(grp.id, 'calibration-1to1')}
                      className={`rounded px-2 py-1 text-[11px] font-medium ${
                        grp.mediaMode === 'calibration-1to1'
                          ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                          : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      1:1 Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => onGroupMediaMode(grp.id, 'custom-media')}
                      className={`rounded px-2 py-1 text-[11px] font-medium ${
                        grp.mediaMode === 'custom-media'
                          ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                          : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Show Art
                    </button>
                  </div>

                  <select
                    aria-label={`${grp.name} blend curve`}
                    value={grp.blendCurve}
                    onChange={(e) =>
                      onGroupBlend(grp.id, grp.blendEnabled, e.target.value as SoftEdgeCurve)
                    }
                    className="rounded border border-slate-700 bg-[#0f141e] px-2 py-1 text-[11px] text-slate-200"
                  >
                    <option value="s-curve">S-Curve</option>
                    <option value="gamma22">Gamma 2.2</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
