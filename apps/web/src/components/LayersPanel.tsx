import React, { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  CloudFog,
  Eye,
  EyeOff,
  Lightbulb,
  Projector,
  Search,
} from 'lucide-react';
import type { VeldLuxProject } from '@veldlux/core';

interface LayersPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleLayer: (layerId: string, visible: boolean) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  project,
  selectedId,
  onSelect,
  onToggleLayer,
}) => {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const q = query.trim().toLowerCase();
  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));

  return (
    <aside
      aria-label="Scene layers"
      className="flex h-full w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0d121b] text-xs"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
        <span className="font-semibold uppercase tracking-wider text-slate-400">Scene Layers</span>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
          {project.projectors.length} PJ · {project.fixtures.length} FX
        </span>
      </div>

      <div className="border-b border-slate-800 p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projectors, lights..."
            aria-label="Filter scene layers"
            className="w-full rounded-md border border-slate-800 bg-[#090d14] py-1.5 pl-8 pr-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-2">
        {/* Screen Groups (Dinding Kiri, Dinding Kanan, Lantai) */}
        {project.groups.map((grp) => {
          const members = project.projectors.filter(
            (p) => p.groupId === grp.id && (!q || p.name.toLowerCase().includes(q)),
          );
          const isCol = !!collapsed[grp.id];
          return (
            <div key={grp.id} className="rounded-md border border-slate-800/80 bg-[#0a0f18]">
              <button
                type="button"
                onClick={() => toggle(grp.id)}
                className="flex w-full items-center justify-between px-2 py-1.5 text-left font-semibold text-slate-200 hover:bg-slate-800/50"
              >
                <span className="flex items-center gap-1.5">
                  {isCol ? (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: grp.color }}
                  />
                  <span>{grp.name}</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400">{members.length} PJ</span>
              </button>

              {!isCol && (
                <div className="border-t border-slate-800/60 py-1">
                  {members.map((pj) => (
                    <button
                      key={pj.id}
                      type="button"
                      onClick={() => onSelect(pj.id)}
                      className={`flex w-full items-center justify-between px-3 py-1 text-left transition ${
                        selectedId === pj.id
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Projector className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{pj.name}</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {pj.throwRatio.toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {/* Stage Fixtures (LED PAR, LED Panel, Fountain, Fog) */}
        <div className="rounded-md border border-slate-800/80 bg-[#0a0f18]">
          <button
            type="button"
            onClick={() => toggle('fixtures')}
            className="flex w-full items-center justify-between px-2 py-1.5 text-left font-semibold text-slate-200 hover:bg-slate-800/50"
          >
            <span className="flex items-center gap-1.5">
              {collapsed.fixtures ? (
                <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              )}
              <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
              <span>Lighting & FX</span>
            </span>
            <span className="font-mono text-[10px] text-slate-400">{project.fixtures.length}</span>
          </button>
          {!collapsed.fixtures && (
            <div className="border-t border-slate-800/60 py-1">
              {project.fixtures
                .filter((f) => !q || f.name.toLowerCase().includes(q))
                .map((fx) => (
                  <button
                    key={fx.id}
                    type="button"
                    onClick={() => onSelect(fx.id)}
                    className={`flex w-full items-center justify-between px-3 py-1 text-left transition ${
                      selectedId === fx.id
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {fx.kind === 'fog-machine' ? (
                        <CloudFog className="h-3 w-3 shrink-0 text-emerald-400" />
                      ) : (
                        <Lightbulb className="h-3 w-3 shrink-0 text-amber-300" />
                      )}
                      <span className="truncate">{fx.name}</span>
                    </span>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: fx.colorHex }} />
                  </button>
                ))}
            </div>
          )}
        </div>

        {/* Venue 3D Structural Layers */}
        <div className="rounded-md border border-slate-800/80 bg-[#0a0f18]">
          <div className="flex items-center justify-between px-2 py-1.5 font-semibold text-slate-200">
            <span className="flex items-center gap-1.5">
              <Box className="h-3.5 w-3.5 text-violet-400" />
              <span className="truncate">{project.venue.fileName}</span>
            </span>
            <span className="font-mono text-[10px] text-emerald-400">1:1 m</span>
          </div>
          <div className="border-t border-slate-800/60 py-1">
            {project.venue.layers.map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between px-3 py-1 text-slate-300"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span className="truncate">{l.name}</span>
                  <span
                    className={`rounded px-1 py-0.5 text-[9px] uppercase ${
                      l.role === 'excluded'
                        ? 'bg-rose-500/15 text-rose-300'
                        : l.role === 'truss'
                          ? 'bg-cyan-500/15 text-cyan-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {l.role}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onToggleLayer(l.id, !l.visible)}
                  aria-label={`Toggle ${l.name} visibility`}
                  className="text-slate-400 hover:text-white"
                >
                  {l.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-slate-600" />}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
};
