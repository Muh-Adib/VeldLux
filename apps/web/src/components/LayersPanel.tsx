import React, { useState } from 'react';
import {
  X,
  Box,
  ChevronDown,
  ChevronRight,
  CloudFog,
  Crosshair,
  Eye,
  EyeOff,
  FolderPlus,
  Lightbulb,
  Plus,
  Projector,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { FixtureKind, LayerRole, ScreenGroup, StageFixture, VeldLuxProject } from '@veldlux/core';

interface LayersPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleLayer: (layerId: string, visible: boolean) => void;
  onIsolateLayer: (layerId: string | null) => void;
  onSetLayerRole: (layerId: string, role: LayerRole) => void;
  onUpdateGroup: (grp: ScreenGroup) => void;
  onCreateEmptyGroup: (name: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onCreateGroupFromSelection: (name: string, ids: string[]) => void;
  onAddQuickFixture: (kind: FixtureKind) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  project,
  selectedId,
  onSelect,
  onToggleLayer,
  onIsolateLayer,
  onSetLayerRole,
  onUpdateGroup,
  onCreateEmptyGroup,
  onDeleteGroup,
  onCreateGroupFromSelection,
  onAddQuickFixture,
}) => {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [multiIds, setMultiIds] = useState<string[]>([]);

  const q = query.trim().toLowerCase();
  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));

  const handleProjectorClick = (e: React.MouseEvent, id: string) => {
    onSelect(id);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      setMultiIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
      );
    } else {
      setMultiIds([]);
    }
  };

  return (
    <aside
      aria-label="Scene layers"
      className="flex h-full w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0d121b] text-xs"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
        <span className="font-semibold uppercase tracking-wider text-slate-300">Scene Layers</span>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
          {project.projectors.length} PJ · {project.fixtures.length} FX
        </span>
      </div>

      <div className="border-b border-slate-800 p-2 space-y-1.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projectors, lights, meshes..."
            aria-label="Filter scene layers"
            className="w-full rounded-md border border-slate-800 bg-[#090d14] py-1.5 pl-8 pr-2.5 text-xs text-slate-200 placeholder:text-slate-400 focus:border-cyan-500"
          />
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => onCreateEmptyGroup(`Screen Group ${project.groups.length + 1}`)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded bg-slate-800 py-1 font-medium text-slate-200 hover:bg-slate-700"
            title="Create an empty Screen Group — assign projectors to it afterwards"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Screen Group
          </button>
          {multiIds.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                onCreateGroupFromSelection(`Group ${project.groups.length + 1}`, multiIds);
                setMultiIds([]);
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded bg-cyan-600/25 py-1 font-medium text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-600/35"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Group {multiIds.length} Selected
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-2 py-2">
        {/* Screen Groups */}
        {project.groups.map((grp) => {
          const members = project.projectors.filter(
            (p) => p.groupId === grp.id && (!q || p.name.toLowerCase().includes(q)),
          );
          const isCol = !!collapsed[grp.id];
          return (
            <div key={grp.id} className="rounded-md border border-slate-800/80 bg-[#0a0f18]">
              <div className="flex items-center justify-between px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => toggle(grp.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-semibold text-slate-200"
                >
                  {isCol ? (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: grp.color }}
                  />
                  <span className="truncate">{grp.name}</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdateGroup({ ...grp, solo: !grp.solo })}
                    aria-label={`Solo ${grp.name}`}
                    aria-pressed={grp.solo}
                    title="Solo this Screen Group"
                    className={`min-h-[24px] min-w-[24px] rounded px-1 font-mono text-[9px] font-bold ${
                      grp.solo ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    S
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateGroup({ ...grp, muted: !grp.muted })}
                    aria-label={`Mute ${grp.name}`}
                    aria-pressed={grp.muted}
                    title="Mute/Blackout this Screen Group"
                    className={`min-h-[24px] min-w-[24px] rounded p-0.5 ${
                      grp.muted ? 'bg-rose-500/25 text-rose-300' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {grp.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteGroup(grp.id)}
                    aria-label={`Delete ${grp.name}`}
                    title="Delete this Screen Group (projectors return to the first remaining group)"
                    className="min-h-[24px] min-w-[24px] rounded text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <span className="ml-0.5 font-mono text-[10px] text-slate-400">{members.length}</span>
                </div>
              </div>

              {!isCol && (
                <div className="border-t border-slate-800/60 py-1">
                  {members.map((pj) => {
                    const isMulti = multiIds.includes(pj.id);
                    return (
                      <button
                        key={pj.id}
                        type="button"
                        onClick={(e) => handleProjectorClick(e, pj.id)}
                        className={`flex w-full items-center justify-between px-3 py-1 text-left transition ${
                          selectedId === pj.id || isMulti
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : 'text-slate-300 hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Projector
                            className={`h-3 w-3 shrink-0 ${
                              pj.power ? 'text-cyan-400' : 'text-slate-600'
                            }`}
                          />
                          <span className="truncate">{pj.name}</span>
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {pj.throwRatio.toFixed(2)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Stage Fixtures (LED PAR, LED Panel, Fountain, Fog) */}
        <div className="rounded-md border border-slate-800/80 bg-[#0a0f18]">
          <div className="flex items-center justify-between px-2 py-1.5">
            <button
              type="button"
              onClick={() => toggle('fixtures')}
              className="flex items-center gap-1.5 text-left font-semibold text-slate-200"
            >
              {collapsed.fixtures ? (
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              )}
              <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
              <span>Lighting & FX</span>
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onAddQuickFixture('led-par')}
                title="Add LED PAR Fixture"
                aria-label="Add LED PAR Fixture"
                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-slate-700"
              >
                <Plus className="inline h-2.5 w-2.5" /> PAR
              </button>
              <button
                type="button"
                onClick={() => onAddQuickFixture('fog-machine')}
                title="Add Fog Machine"
                aria-label="Add Fog Machine"
                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-emerald-300 hover:bg-slate-700"
              >
                + Fog
              </button>
              <button
                type="button"
                onClick={() => onAddQuickFixture('led-board')}
                title="Add LED Board"
                aria-label="Add LED Board"
                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-slate-700"
              >
                + Board
              </button>
              <button
                type="button"
                onClick={() => onAddQuickFixture('audio-speaker')}
                title="Add Audio Speaker"
                aria-label="Add Audio Speaker"
                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-violet-300 hover:bg-slate-700"
              >
                + Audio
              </button>
              <button
                type="button"
                onClick={() => onAddQuickFixture('dmx-dimmer')}
                title="Add DMX Dimmer Pack"
                aria-label="Add DMX Dimmer Pack"
                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-slate-700"
              >
                + DMX
              </button>
            </div>
          </div>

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
            <span className="flex min-w-0 items-center gap-1.5">
              <Box className="h-3.5 w-3.5 shrink-0 text-violet-400" />
              <span className="truncate">{project.venue.fileName}</span>
            </span>
            <span className="font-mono text-[10px] text-emerald-400">1:1 m</span>
          </div>
          <div className="border-t border-slate-800/60 py-1 space-y-0.5">
            {project.venue.layers
              .filter((l) => !q || l.name.toLowerCase().includes(q))
              .map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-1 px-2 py-1 text-slate-300"
                >
                  <span className="min-w-0 flex-1 truncate text-[11px]" title={`${l.name} (${l.triangleCount} tris)`}>
                    {l.name}
                  </span>

                  <select
                    aria-label={`${l.name} layer role`}
                    value={l.role}
                    onChange={(e) => onSetLayerRole(l.id, e.target.value as LayerRole)}
                    className="rounded border border-slate-700 bg-[#090d14] px-1 py-0.5 text-[9px] uppercase text-slate-300"
                  >
                    <option value="receiver">receiver</option>
                    <option value="truss">truss</option>
                    <option value="occluder">occluder</option>
                    <option value="excluded">exclude</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => onIsolateLayer(l.isolated ? null : l.id)}
                    aria-label={`Isolate ${l.name}`}
                    title="Isolate this 3D layer"
                    className={`rounded p-0.5 ${
                      l.isolated ? 'bg-cyan-500/30 text-cyan-200' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleLayer(l.id, !l.visible)}
                    aria-label={`Toggle ${l.name} visibility`}
                    className="text-slate-300 hover:text-white"
                  >
                    {l.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-600" />
                    )}
                  </button>
                </div>
              ))}
          </div>
        </div>
      </div>
    </aside>
  );
};
