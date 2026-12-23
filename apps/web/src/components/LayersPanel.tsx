import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronRight,
  CloudFog,
  Crosshair,
  Eye,
  EyeOff,
  FolderPlus,
  Lightbulb,
  Lock,
  MoreHorizontal,
  Plus,
  Projector,
  RotateCcw,
  Search,
  Trash2,
  Tv,
  Unlink,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { findSceneItem, listSceneItems } from '@veldlux/core';
import type {
  FixtureKind,
  LayerRole,
  ProjectorHead,
  SceneItem,
  ScreenGroup,
  VeldLuxProject,
} from '@veldlux/core';

interface LayersPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleLayer: (layerId: string, visible: boolean) => void;
  onIsolateLayer: (layerId: string | null) => void;
  onSetLayerRole: (layerId: string, role: LayerRole) => void;
  onDeleteLayer?: (layerId: string) => void;
  onRestoreLayer?: (layerId: string) => void;
  onRestoreAllLayers?: () => void;
  onUpdateGroup: (grp: ScreenGroup) => void;
  onCreateEmptyGroup: (name: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onCreateGroupFromSelection: (
    name: string,
    ids: string[],
    orientation?: ScreenGroup['orientation'],
    color?: string,
  ) => void;
  onAddQuickFixture: (kind: FixtureKind) => void;
  onOpenAddProjector?: () => void;
  onImport3DFile?: (file: File) => void;
  onUngroupProjectors?: (projectorIds: string[]) => void;
  onRemoveGroupMembers?: (groupId: string, projectorIds: string[]) => void;
  onReorderGroupMembers?: (groupId: string, orderedProjectorIds: string[]) => void;
  onUpdateProjector?: (head: Partial<ProjectorHead> & { id: string }) => void;
  /** Unified scene items (projector, Lighting & FX fixture, atmosphere, LED wall). */
  onAddLedWall?: () => void;
  onRenameItem?: (id: string, name: string) => void;
  onDuplicateItems?: (ids: string[]) => void;
  onDeleteItems?: (ids: string[]) => void;
  onSetItemFlags?: (ids: string[], flags: { locked?: boolean; hidden?: boolean }) => void;
  onSetItemsGroup?: (ids: string[], groupId: string) => void;
  widthPx?: number;
}

const GROUP_COLORS = ['#22d3ee', '#a78bfa', '#34d399', '#fbbf24', '#fb7185'];

export const LayersPanel: React.FC<LayersPanelProps> = ({
  project,
  selectedId,
  onSelect,
  onToggleLayer,
  onIsolateLayer,
  onSetLayerRole,
  onDeleteLayer,
  onRestoreLayer,
  onRestoreAllLayers,
  onUpdateGroup,
  onCreateEmptyGroup,
  onDeleteGroup,
  onCreateGroupFromSelection,
  onAddQuickFixture,
  onOpenAddProjector,
  onImport3DFile,
  onUngroupProjectors,
  onRemoveGroupMembers,
  onReorderGroupMembers,
  onUpdateProjector,
  onAddLedWall,
  onRenameItem,
  onDuplicateItems,
  onDeleteItems,
  onSetItemFlags,
  onSetItemsGroup,
  widthPx,
}) => {
  const [query, setQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [multiIds, setMultiIds] = useState<string[]>([]);
  const [groupPopoverOpen, setGroupPopoverOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupOrientation, setNewGroupOrientation] =
    useState<ScreenGroup['orientation']>('custom');
  const [newGroupColor, setNewGroupColor] = useState('#22d3ee');

  const isSimulate = project.workspaceMode === 'simulate';
  const q = query.trim().toLowerCase();

  const groupNameMap = useMemo(
    () => new Map(project.groups.map((g) => [g.id, g.name])),
    [project.groups],
  );

  // Dynamically derive sector/zone chips from active projectors (sectorId or groupId)
  const sectorChips = useMemo(() => {
    const counts = new Map<string, { key: string; label: string; count: number }>();
    for (const p of project.projectors) {
      const rawSector = p.sectorId?.trim();
      let key: string | null = null;
      let label: string | null = null;
      if (rawSector) {
        key = `sector:${rawSector}`;
        label = rawSector;
      } else if (p.groupId && groupNameMap.has(p.groupId)) {
        key = `group:${p.groupId}`;
        label = groupNameMap.get(p.groupId)!;
      }
      if (!key || !label) continue;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { key, label, count: 1 });
    }
    return Array.from(counts.values());
  }, [project.projectors, groupNameMap]);

  useEffect(() => {
    if (sectorFilter !== 'ALL' && !sectorChips.some((c) => c.key === sectorFilter)) {
      setSectorFilter('ALL');
    }
  }, [sectorFilter, sectorChips]);

  const matchesSector = (p: ProjectorHead): boolean => {
    if (sectorFilter === 'ALL') return true;
    if (sectorFilter.startsWith('sector:')) {
      return (p.sectorId?.trim() ?? '') === sectorFilter.slice('sector:'.length);
    }
    if (sectorFilter.startsWith('group:')) {
      return p.groupId === sectorFilter.slice('group:'.length);
    }
    return true;
  };

  const venueSemanticCounts = useMemo(() => {
    const active = project.venue.layers.filter((l) => !l.deleted);
    const receivers = active.filter((l) => l.role === 'receiver').length;
    const occluders = active.filter((l) => l.role === 'occluder').length;
    const trussLayers = active.filter((l) => l.role === 'truss').length;
    const trusses = Math.max(trussLayers, project.venue.trusses.length);
    const soffits = project.venue.soffits.length;
    return { receivers, occluders, trusses, soffits };
  }, [project.venue.layers, project.venue.trusses.length, project.venue.soffits.length]);

  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));
  const groupIdsSet = new Set(project.groups.map((g) => g.id));
  const independentProjectors = project.projectors.filter(
    (p) =>
      (!p.groupId || !groupIdsSet.has(p.groupId)) &&
      matchesSector(p) &&
      (!q || p.name.toLowerCase().includes(q)),
  );

  const sceneItems = listSceneItems(project);
  const fxItems = sceneItems.filter(
    (it) =>
      it.kind !== 'projector' &&
      (!it.groupId || !groupIdsSet.has(it.groupId)) &&
      (!q || it.name.toLowerCase().includes(q)),
  );

  const startRename = (id: string, name: string) => {
    if (isSimulate || !onRenameItem) return;
    setRenamingId(id);
    setRenameDraft(name);
  };

  const commitRename = (id: string, prevName: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== prevName && onRenameItem && !isSimulate) {
      onRenameItem(id, trimmed);
    }
    setRenamingId(null);
  };

  const openItemMenu = (id: string, anchor: HTMLElement) => {
    const r = anchor.getBoundingClientRect();
    onSelect(id);
    setCtxMenu({ id, x: r.left, y: r.bottom + 4 });
  };

  const itemIcon = (it: SceneItem) => {
    const dim = it.power ? '' : ' opacity-50';
    if (it.kind === 'led-wall') return <Tv aria-hidden className={`h-3 w-3 shrink-0 text-[#C084FC]${dim}`} />;
    if (it.subKind === 'fog-machine') return <CloudFog aria-hidden className={`h-3 w-3 shrink-0 text-[#2EE6A6]${dim}`} />;
    return <Lightbulb aria-hidden className={`h-3 w-3 shrink-0 text-[#FACC15]${dim}`} />;
  };

  /** Shared row for Lighting & FX fixtures, atmosphere and LED walls (same affordances as projectors). */
  const renderSceneItemRow = (it: SceneItem) => (
    <div
      key={it.id}
      data-testid={`scene-item-row-${it.id}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onSelect(it.id);
        setCtxMenu({ id: it.id, x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (e.key === 'F2') {
          e.preventDefault();
          startRename(it.id, it.name);
        }
      }}
      className={`mx-1 flex items-center gap-1 rounded-lg px-1.5 py-0.5 transition ${
        selectedId === it.id ? 'bg-[#FF7849]/18 text-[#FF7849]' : 'text-[#F5F6FA] hover:bg-white/[0.06]'
      } ${it.hidden ? 'opacity-60' : ''}`}
    >
      <label className="inline-flex min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center">
        <input
          type="checkbox"
          aria-label={`Select ${it.name} for grouping`}
          data-testid={`scene-item-select-${it.id}`}
          checked={multiIds.includes(it.id)}
          onChange={() => toggleMulti(it.id)}
          className="h-3.5 w-3.5 shrink-0 accent-[#C084FC]"
        />
      </label>
      {renamingId === it.id ? (
        <input
          type="text"
          autoFocus
          aria-label={`Rename ${it.name}`}
          data-testid={`scene-item-rename-${it.id}`}
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onBlur={() => commitRename(it.id, it.name)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename(it.id, it.name);
            if (e.key === 'Escape') setRenamingId(null);
          }}
          className="min-w-0 flex-1 rounded-lg border border-[#2EE6A6] bg-[#0C0D10] px-1.5 py-0.5 text-[11px] text-[#F5F6FA] outline-none"
        />
      ) : (
        <button
          type="button"
          data-testid={`scene-item-name-${it.id}`}
          onClick={(e) => {
            setCtxMenu(null);
            handleProjectorClick(e, it.id);
          }}
          onDoubleClick={() => startRename(it.id, it.name)}
          className="flex min-h-[26px] min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {itemIcon(it)}
          <span className="truncate">{it.name}</span>
          {it.locked && (
            <span role="img" aria-label="Locked" title="Locked" className="inline-flex shrink-0">
              <Lock aria-hidden className="h-2.5 w-2.5 text-[#A6ABB8]" />
            </span>
          )}
          {it.kind === 'fixture' && (
            <span
              aria-hidden
              className="ml-auto h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: project.fixtures.find((f) => f.id === it.id)?.colorHex }}
            />
          )}
        </button>
      )}
      {onSetItemFlags && (
        <button
          type="button"
          disabled={isSimulate}
          data-testid={`scene-item-visibility-${it.id}`}
          aria-label={`${it.hidden ? 'Show' : 'Hide'} ${it.name}`}
          aria-pressed={it.hidden}
          title={it.hidden ? 'Show in viewport' : 'Hide in viewport'}
          onClick={() => onSetItemFlags([it.id], { hidden: !it.hidden })}
          className="inline-flex min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-lg text-[#A6ABB8] hover:text-[#F5F6FA] disabled:opacity-40"
        >
          {it.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
        </button>
      )}
      <button
        type="button"
        data-testid={`scene-item-menu-${it.id}`}
        aria-label={`More actions for ${it.name}`}
        aria-haspopup="menu"
        aria-expanded={ctxMenu?.id === it.id}
        onClick={(e) => openItemMenu(it.id, e.currentTarget)}
        className="inline-flex min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-lg text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
      >
        <MoreHorizontal className="h-3 w-3" />
      </button>
    </div>
  );

  const toggleMulti = (id: string) => {
    setMultiIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleProjectorClick = (e: React.MouseEvent, id: string) => {
    onSelect(id);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      toggleMulti(id);
    }
  };

  return (
    <aside
      id="scene-layers-panel"
      tabIndex={-1}
      aria-label="Scene layers"
      style={widthPx ? { width: `${widthPx}px` } : undefined}
      className="flex h-full w-64 shrink-0 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#15171C]/92 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2">
        <span className="font-semibold uppercase tracking-wider text-[#F5F6FA]">Scene Layers</span>
        <span className="rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 font-mono text-[10px] text-[#A6ABB8]">
          {project.projectors.length} PJ · {project.fixtures.length} FX
          {(project.ledWalls ?? []).length > 0 ? ` · ${(project.ledWalls ?? []).length} LED` : ''}
        </span>
      </div>

      <div className="space-y-1.5 border-b border-white/[0.08] p-2">
        <div className="flex gap-1.5">
          {onOpenAddProjector && (
            <button
              type="button"
              disabled={isSimulate}
              data-testid="layers-add-projector-btn"
              onClick={onOpenAddProjector}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#FF7849] py-1.5 font-semibold text-[#0C0D10] transition hover:bg-[#ff8a61] disabled:opacity-40"
              title="Add Independent Projector (no group required)"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Projector
            </button>
          )}
          {onImport3DFile && (
            <label
              className={`flex cursor-pointer items-center justify-center gap-1 rounded-xl border border-white/[0.09] bg-[#1F222A] px-2.5 py-1.5 font-medium text-[#F5F6FA] transition hover:border-[#C084FC]/50 hover:text-[#E9D5FF] ${
                isSimulate ? 'pointer-events-none opacity-40' : ''
              }`}
              title="Import 3D Venue (.fbx, .glb, .gltf, .obj, .dxf)"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>3D</span>
              <input
                type="file"
                accept=".fbx,.glb,.gltf,.obj,.dxf,.dwg"
                disabled={isSimulate}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) onImport3DFile(f);
                }}
              />
            </label>
          )}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#A6ABB8]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projectors, lights, meshes..."
            aria-label="Filter scene layers"
            className="w-full rounded-xl border border-white/[0.08] bg-[#0C0D10]/90 py-1.5 pl-8 pr-2.5 text-xs text-[#F5F6FA] placeholder:text-[#A6ABB8]/70 focus:border-[#2EE6A6]"
          />
        </div>

        {sectorChips.length > 1 && (
          <div
            data-testid="layers-sector-filter"
            role="group"
            aria-label="Filter projectors by sector or zone"
            className="flex flex-wrap gap-1 pt-0.5"
          >
            <button
              type="button"
              data-testid="sector-filter-all"
              aria-pressed={sectorFilter === 'ALL'}
              onClick={() => setSectorFilter('ALL')}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                sectorFilter === 'ALL'
                  ? 'bg-[#FF7849]/20 text-[#FF7849] ring-1 ring-[#FF7849]/50'
                  : 'bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
              }`}
            >
              All ({project.projectors.length})
            </button>
            {sectorChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                data-testid={`sector-filter-${chip.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                aria-pressed={sectorFilter === chip.key}
                onClick={() => setSectorFilter(chip.key)}
                className={`max-w-[120px] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                  sectorFilter === chip.key
                    ? 'bg-[#FF7849]/20 text-[#FF7849] ring-1 ring-[#FF7849]/50'
                    : 'bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
                }`}
                title={`${chip.label} (${chip.count})`}
              >
                {chip.label} ({chip.count})
              </button>
            ))}
          </div>
        )}

        {multiIds.length >= 2 && (
          <div className="space-y-1.5 rounded-xl border border-[#C084FC]/40 bg-[#C084FC]/10 p-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#E9D5FF]">
                {multiIds.length} selected
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isSimulate}
                  data-testid="layers-group-selected-btn"
                  onClick={() => {
                    setNewGroupName(`Group ${project.groups.length + 1}`);
                    setGroupPopoverOpen((o) => !o);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#C084FC] px-2 py-0.5 text-[11px] font-semibold text-[#0C0D10] hover:bg-[#d8b4fe] disabled:opacity-40"
                >
                  <FolderPlus className="h-3 w-3" />
                  Group Selected
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMultiIds([]);
                    setGroupPopoverOpen(false);
                  }}
                  className="rounded px-1.5 py-0.5 text-[10px] text-[#A6ABB8] hover:text-[#F5F6FA]"
                >
                  Clear
                </button>
              </div>
            </div>

            {groupPopoverOpen && (
              <div className="space-y-1.5 border-t border-[#C084FC]/25 pt-1.5">
                <input
                  type="text"
                  data-testid="layers-new-group-name"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Group Name"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-xs text-[#F5F6FA]"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Group orientation"
                    value={newGroupOrientation}
                    onChange={(e) =>
                      setNewGroupOrientation(e.target.value as ScreenGroup['orientation'])
                    }
                    className="rounded-lg border border-white/[0.1] bg-[#0C0D10] px-1.5 py-1 text-[11px] text-[#F5F6FA]"
                  >
                    <option value="custom">Custom Wall</option>
                    <option value="wall-left">Wall Left</option>
                    <option value="wall-right">Wall Right</option>
                    <option value="floor">Floor</option>
                  </select>
                  <div className="flex items-center gap-1">
                    {GROUP_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        aria-pressed={newGroupColor === c}
                        onClick={() => setNewGroupColor(c)}
                        className={`h-6 w-6 min-h-[24px] min-w-[24px] rounded-full ${
                          newGroupColor === c ? 'ring-2 ring-white' : ''
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <p className="text-[10px] text-[#A6ABB8]">
                  Soft-edge blending starts <strong className="text-[#F5F6FA]">OFF</strong> — toggle explicitly later.
                </p>
                <button
                  type="button"
                  data-testid="layers-confirm-group-btn"
                  onClick={() => {
                    onCreateGroupFromSelection(
                      newGroupName.trim() || `Group ${project.groups.length + 1}`,
                      multiIds,
                      newGroupOrientation,
                      newGroupColor,
                    );
                    setMultiIds([]);
                    setGroupPopoverOpen(false);
                  }}
                  className="w-full rounded-xl bg-[#FF7849] py-1 text-[11px] font-semibold text-[#0C0D10] hover:bg-[#ff8a61]"
                >
                  Create Optional Group
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-2 py-2">
        {/* Section 1: Independent Projectors (Default Primary Section) */}
        <div
          data-testid="layers-independent-section"
          className="rounded-xl border border-white/[0.08] bg-[#0C0D10]/75"
        >
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => toggle('independent')}
              className="flex items-center gap-1.5 text-left font-semibold text-[#F5F6FA]"
            >
              {collapsed.independent ? (
                <ChevronRight className="h-3.5 w-3.5 text-[#A6ABB8]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#A6ABB8]" />
              )}
              <Projector className="h-3.5 w-3.5 text-[#FF7849]" />
              <span>Independent Projectors</span>
            </button>
            <span className="font-mono text-[10px] text-[#A6ABB8]">
              {independentProjectors.length}
            </span>
          </div>

          {!collapsed.independent && (
            <div className="border-t border-white/[0.06] py-1">
              {independentProjectors.length === 0 ? (
                <div className="px-3 py-1.5 text-[11px] text-[#A6ABB8]/80">
                  No standalone projectors. Click + Add Projector above.
                </div>
              ) : (
                independentProjectors.map((pj) => {
                  const isMulti = multiIds.includes(pj.id);
                  return (
                    <div
                      key={pj.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onSelect(pj.id);
                        setCtxMenu({ id: pj.id, x: e.clientX, y: e.clientY });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'F2') {
                          e.preventDefault();
                          startRename(pj.id, pj.name);
                        }
                      }}
                      className={`mx-1 flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition ${
                        selectedId === pj.id
                          ? 'bg-[#FF7849]/18 text-[#FF7849]'
                          : 'text-[#F5F6FA] hover:bg-white/[0.06]'
                      }`}
                    >
                      <label className="inline-flex min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label={`Select ${pj.name} for grouping`}
                          data-testid={`independent-select-${pj.id}`}
                          checked={isMulti}
                          onChange={() => toggleMulti(pj.id)}
                          className="h-3.5 w-3.5 shrink-0 accent-[#C084FC]"
                        />
                      </label>
                      {renamingId === pj.id ? (
                        <input
                          type="text"
                          autoFocus
                          aria-label={`Rename ${pj.name}`}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(pj.id, pj.name)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(pj.id, pj.name);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-[#2EE6A6] bg-[#0C0D10] px-1.5 py-0.5 text-[11px] text-[#F5F6FA] outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            setCtxMenu(null);
                            handleProjectorClick(e, pj.id);
                          }}
                          onDoubleClick={() => startRename(pj.id, pj.name)}
                          className="flex min-h-[26px] min-w-0 flex-1 items-center justify-between text-left"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate">
                            <Projector
                              className={`h-3 w-3 shrink-0 ${
                                pj.power ? 'text-[#2EE6A6]' : 'text-[#A6ABB8]/50'
                              }`}
                            />
                            <span className="truncate">{pj.name}</span>
                          </span>
                          <span className="ml-1 shrink-0 font-mono text-[10px] text-[#A6ABB8]">
                            {pj.throwRatio.toFixed(2)}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`scene-item-menu-${pj.id}`}
                        aria-label={`More actions for ${pj.name}`}
                        aria-haspopup="menu"
                        aria-expanded={ctxMenu?.id === pj.id}
                        onClick={(e) => openItemMenu(pj.id, e.currentTarget)}
                        className="inline-flex min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-lg text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#F5F6FA]"
                      >
                        <MoreHorizontal className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Section 2: Optional Projection Groups */}
        <div
          data-testid="layers-groups-section"
          className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#0C0D10]/75 p-2"
        >
          <div className="flex items-center justify-between px-0.5 py-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A6ABB8]">
              Projection Groups ({project.groups.length})
            </span>
            <button
              type="button"
              disabled={isSimulate}
              onClick={() => onCreateEmptyGroup(`Group ${project.groups.length + 1}`)}
              title="Create optional empty Projection Group"
              className="inline-flex min-h-[24px] items-center gap-1 rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] text-[#F5F6FA] hover:border-[#C084FC]/50 disabled:opacity-40"
            >
              <FolderPlus className="h-2.5 w-2.5 text-[#C084FC]" />
              New
            </button>
          </div>

          {project.groups.length === 0 && (
            <p className="px-1 pb-0.5 text-[10px] text-[#A6ABB8]/75">
              Optional — select 2+ independent projectors above to group for blending or shared playback.
            </p>
          )}

          {project.groups.map((grp) => {
            const members = project.projectors.filter(
              (p) =>
                p.groupId === grp.id &&
                matchesSector(p) &&
                (!q || p.name.toLowerCase().includes(q)),
            );
            const allGroupMembers = project.projectors.filter((p) => p.groupId === grp.id);
            const itemMembers = sceneItems.filter(
              (it) =>
                it.kind !== 'projector' &&
                it.groupId === grp.id &&
                (!q || it.name.toLowerCase().includes(q)),
            );
            const isCol = !!collapsed[grp.id];
            return (
              <div key={grp.id} className="rounded-xl border border-white/[0.07] bg-[#15171C]/90">
                <div className="flex items-center justify-between px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => toggle(grp.id)}
                    className="flex min-h-[24px] min-w-0 flex-1 items-center gap-1.5 text-left font-semibold text-[#F5F6FA]"
                  >
                    {isCol ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#A6ABB8]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#A6ABB8]" />
                    )}
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: grp.color }}
                    />
                    <span className="truncate">{grp.name}</span>
                  </button>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onUpdateGroup({ ...grp, solo: !grp.solo })}
                      aria-label={`Solo ${grp.name}`}
                      aria-pressed={grp.solo}
                      title="Solo this Group"
                      className={`inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-lg px-1 font-mono text-[9px] font-bold ${
                        grp.solo ? 'bg-[#FACC15] text-[#0C0D10]' : 'bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
                      }`}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateGroup({ ...grp, muted: !grp.muted })}
                      aria-label={`Mute ${grp.name}`}
                      aria-pressed={grp.muted}
                      title="Mute/Blackout Group"
                      className={`inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-lg p-0.5 ${
                        grp.muted ? 'bg-[#FB7185]/22 text-[#FB7185]' : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
                      }`}
                    >
                      {grp.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                    </button>
                    {onUngroupProjectors && allGroupMembers.length > 0 && (
                      <button
                        type="button"
                        disabled={isSimulate}
                        data-testid={`layers-ungroup-all-${grp.id}`}
                        onClick={() => onUngroupProjectors(allGroupMembers.map((m) => m.id))}
                        aria-label={`Ungroup all in ${grp.name}`}
                        title="Ungroup members back to Independent (keep empty group or delete)"
                        className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-lg p-0.5 text-[#A6ABB8] hover:bg-white/[0.08] hover:text-[#2EE6A6] disabled:opacity-40"
                      >
                        <Unlink className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isSimulate}
                      data-testid={`layers-delete-group-${grp.id}`}
                      onClick={() => onDeleteGroup(grp.id)}
                      aria-label={`Delete ${grp.name}`}
                      title="Delete Group (returns all members cleanly to Independent)"
                      className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-lg p-0.5 text-[#A6ABB8] hover:bg-[#FB7185]/18 hover:text-[#FB7185] disabled:opacity-40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                    <span className="ml-0.5 font-mono text-[10px] text-[#A6ABB8]">
                      {members.length + itemMembers.length}
                    </span>
                  </div>
                </div>

                {!isCol && (
                  <div className="border-t border-white/[0.06] py-1">
                    {members.map((pj, idx) => (
                      <div
                        key={pj.id}
                        className={`mx-1 flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 transition ${
                          selectedId === pj.id
                            ? 'bg-[#FF7849]/18 text-[#FF7849]'
                            : 'text-[#F5F6FA] hover:bg-white/[0.06]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelect(pj.id)}
                          className="flex min-h-[26px] min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <Projector
                            className={`h-3 w-3 shrink-0 ${
                              pj.power ? 'text-[#2EE6A6]' : 'text-[#A6ABB8]/50'
                            }`}
                          />
                          <span className="truncate">{pj.name}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {onReorderGroupMembers && members.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={isSimulate || idx === 0}
                                aria-label={`Move ${pj.name} up`}
                                onClick={() => {
                                  const ids = allGroupMembers.map((m) => m.id);
                                  const pos = ids.indexOf(pj.id);
                                  if (pos > 0) {
                                    [ids[pos - 1], ids[pos]] = [ids[pos]!, ids[pos - 1]!];
                                    onReorderGroupMembers(grp.id, ids);
                                  }
                                }}
                                className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded p-0.5 text-[#A6ABB8] hover:text-[#F5F6FA] disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isSimulate || idx === members.length - 1}
                                aria-label={`Move ${pj.name} down`}
                                onClick={() => {
                                  const ids = allGroupMembers.map((m) => m.id);
                                  const pos = ids.indexOf(pj.id);
                                  if (pos >= 0 && pos < ids.length - 1) {
                                    [ids[pos], ids[pos + 1]] = [ids[pos + 1]!, ids[pos]!];
                                    onReorderGroupMembers(grp.id, ids);
                                  }
                                }}
                                className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded p-0.5 text-[#A6ABB8] hover:text-[#F5F6FA] disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </>
                          )}
                          {onRemoveGroupMembers && (
                            <button
                              type="button"
                              disabled={isSimulate}
                              data-testid={`layers-ungroup-member-${pj.id}`}
                              aria-label={`Ungroup ${pj.name}`}
                              title="Return to Independent"
                              onClick={() => onRemoveGroupMembers(grp.id, [pj.id])}
                              className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded p-0.5 text-[#A6ABB8] hover:text-[#2EE6A6] disabled:opacity-40"
                            >
                              <Unlink className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {itemMembers.map((it) => (
                      <div
                        key={it.id}
                        data-testid={`group-item-member-${it.id}`}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onSelect(it.id);
                          setCtxMenu({ id: it.id, x: e.clientX, y: e.clientY });
                        }}
                        className={`mx-1 flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 transition ${
                          selectedId === it.id
                            ? 'bg-[#FF7849]/18 text-[#FF7849]'
                            : 'text-[#F5F6FA] hover:bg-white/[0.06]'
                        } ${it.hidden ? 'opacity-60' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelect(it.id)}
                          className="flex min-h-[26px] min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {itemIcon(it)}
                          <span className="truncate">{it.name}</span>
                        </button>
                        {onSetItemsGroup && (
                          <button
                            type="button"
                            disabled={isSimulate}
                            data-testid={`layers-ungroup-member-${it.id}`}
                            aria-label={`Ungroup ${it.name}`}
                            title="Return to Lighting & FX"
                            onClick={() => onSetItemsGroup([it.id], '')}
                            className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded p-0.5 text-[#A6ABB8] hover:text-[#2EE6A6] disabled:opacity-40"
                          >
                            <Unlink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Lighting & FX: fixtures, atmosphere (fog/hazer) and LED walls as unified scene items */}
        <div data-testid="layers-fx-section" className="rounded-xl border border-white/[0.08] bg-[#0C0D10]/75">
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => toggle('fixtures')}
              className="flex items-center gap-1.5 text-left font-semibold text-[#F5F6FA]"
            >
              {collapsed.fixtures ? (
                <ChevronRight className="h-3.5 w-3.5 text-[#A6ABB8]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#A6ABB8]" />
              )}
              <Lightbulb className="h-3.5 w-3.5 text-[#FACC15]" />
              <span>Lighting & FX</span>
            </button>
            <span className="font-mono text-[10px] text-[#A6ABB8]">
              {fxItems.length}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1 border-t border-white/[0.06] px-2 py-1.5">
            <button
              type="button"
              onClick={() => onAddQuickFixture('led-par')}
              title="Add LED PAR Fixture"
              aria-label="Add LED PAR Fixture"
              className="inline-flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#FACC15] transition hover:border-[#FACC15]/50"
            >
              <Plus className="inline h-2.5 w-2.5" /> PAR
            </button>
            <button
              type="button"
              onClick={() => onAddQuickFixture('fog-machine')}
              title="Add Fog Machine"
              aria-label="Add Fog Machine"
              className="inline-flex items-center rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#2EE6A6] transition hover:border-[#2EE6A6]/50"
            >
              + Fog
            </button>
            <button
              type="button"
              onClick={() => onAddQuickFixture('led-board')}
              title="Add LED Board"
              aria-label="Add LED Board"
              className="inline-flex items-center rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#C084FC] transition hover:border-[#C084FC]/50"
            >
              + Board
            </button>
            <button
              type="button"
              onClick={() => onAddQuickFixture('audio-speaker')}
              title="Add Audio Speaker"
              aria-label="Add Audio Speaker"
              className="inline-flex items-center rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#E9D5FF] transition hover:border-[#C084FC]/50"
            >
              + Audio
            </button>
            <button
              type="button"
              onClick={() => onAddQuickFixture('dmx-dimmer')}
              title="Add DMX Dimmer Pack"
              aria-label="Add DMX Dimmer Pack"
              className="inline-flex items-center rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#FB7185] transition hover:border-[#FB7185]/50"
            >
              + DMX
            </button>
            {onAddLedWall && (
              <button
                type="button"
                disabled={isSimulate}
                onClick={onAddLedWall}
                data-testid="layers-add-led-wall-btn"
                title="Add LED Wall"
                aria-label="Add LED Wall"
                className="inline-flex items-center rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#C084FC] transition hover:border-[#C084FC]/50 disabled:opacity-40"
              >
                + LED
              </button>
            )}
          </div>

          {!collapsed.fixtures && (
            <div className="border-t border-white/[0.06] py-1">
              {fxItems.length === 0 ? (
                <div className="px-3 py-1.5 text-[11px] text-[#A6ABB8]/80">
                  No lights, atmosphere or LED walls yet. Use the + buttons above.
                </div>
              ) : (
                fxItems.map(renderSceneItemRow)
              )}
            </div>
          )}
        </div>

        {/* Venue 3D Structural Layers */}
        <div className="rounded-xl border border-white/[0.08] bg-[#0C0D10]/75">
          <div className="flex items-center justify-between px-2.5 py-1.5 font-semibold text-[#F5F6FA]">
            <span className="flex min-w-0 items-center gap-1.5">
              <Box className="h-3.5 w-3.5 shrink-0 text-[#C084FC]" />
              <span className="truncate">{project.venue.fileName}</span>
            </span>
            <span className="font-mono text-[10px] text-[#2EE6A6]">1:1 m</span>
          </div>
          <div
            data-testid="venue-semantic-badges"
            aria-label="Venue structural layer counts"
            className="flex flex-wrap gap-1 border-t border-white/[0.06] px-2 py-1.5 font-mono text-[9px]"
          >
            <span
              className="rounded-full bg-[#2EE6A6]/15 px-1.5 py-0.5 text-[#2EE6A6]"
              title="Projection receiver surfaces (walls, floors, props)"
            >
              Receivers {venueSemanticCounts.receivers}
            </span>
            <span
              className="rounded-full bg-[#FACC15]/15 px-1.5 py-0.5 text-[#FACC15]"
              title="Structural pillars and shadow-casting occluders"
            >
              Pillars {venueSemanticCounts.occluders}
            </span>
            <span
              className="rounded-full bg-[#C084FC]/15 px-1.5 py-0.5 text-[#E9D5FF]"
              title="Overhead rigging trusses"
            >
              Trusses {venueSemanticCounts.trusses}
            </span>
            <span
              className="rounded-full bg-[#FB7185]/15 px-1.5 py-0.5 text-[#FB7185]"
              title="Ceiling drops and soffit obstacles"
            >
              Soffits {venueSemanticCounts.soffits}
            </span>
          </div>
          <div className="space-y-0.5 border-t border-white/[0.06] py-1">
            {project.venue.layers
              .filter((l) => !l.deleted && (!q || l.name.toLowerCase().includes(q)))
              .map((l) => (
                <div
                  key={l.id}
                  data-testid={`layer-row-${l.id}`}
                  className={`mx-1 flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 text-[#F5F6FA] ${
                    selectedId === l.id ? 'bg-[#FF7849]/18 text-[#FF7849]' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(l.id)}
                    className="min-w-0 flex-1 truncate text-left text-[11px] hover:text-[#FF7849]"
                    title={`${l.name} (${l.triangleCount} tris)`}
                  >
                    {l.name}
                  </button>

                  <select
                    aria-label={`${l.name} layer role`}
                    disabled={isSimulate}
                    value={l.role}
                    onChange={(e) => onSetLayerRole(l.id, e.target.value as LayerRole)}
                    className="rounded-lg border border-white/[0.1] bg-[#1F222A] px-1 py-0.5 text-[9px] uppercase text-[#F5F6FA] disabled:opacity-40"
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
                    className={`rounded-lg p-0.5 ${
                      l.isolated ? 'bg-[#2EE6A6]/20 text-[#2EE6A6]' : 'text-[#A6ABB8] hover:text-[#F5F6FA]'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleLayer(l.id, !l.visible)}
                    aria-label={`Toggle ${l.name} visibility`}
                    className="text-[#A6ABB8] hover:text-[#F5F6FA]"
                  >
                    {l.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-[#A6ABB8]/40" />
                    )}
                  </button>

                  {onDeleteLayer && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      data-testid={`delete-layer-${l.id}`}
                      onClick={() => onDeleteLayer(l.id)}
                      aria-label={`Delete ${l.name} 3D object`}
                      title="Delete 3D object from scene (Undoable)"
                      className="rounded-lg p-0.5 text-[#A6ABB8] hover:bg-[#FB7185]/20 hover:text-[#FB7185] disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
          </div>

          {(() => {
            const deletedLayers = project.venue.layers.filter((l) => l.deleted);
            if (deletedLayers.length === 0) return null;
            return (
              <div data-testid="layers-deleted-section" className="border-t border-white/[0.06] px-2 py-1.5">
                <div className="flex items-center justify-between text-[10px] text-[#A6ABB8]">
                  <button
                    type="button"
                    onClick={() => toggle('deletedLayers')}
                    className="flex items-center gap-1 hover:text-[#F5F6FA]"
                  >
                    {collapsed.deletedLayers ? (
                      <ChevronRight className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                    <span>Deleted 3D Objects ({deletedLayers.length})</span>
                  </button>
                  {onRestoreAllLayers && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      data-testid="restore-all-layers-btn"
                      onClick={onRestoreAllLayers}
                      className="rounded-full bg-[#1F222A] px-2 py-0.5 text-[10px] text-[#2EE6A6] hover:bg-white/[0.1] disabled:opacity-40"
                    >
                      Restore All
                    </button>
                  )}
                </div>
                {!collapsed.deletedLayers && (
                  <div className="mt-1 space-y-1">
                    {deletedLayers.map((dl) => (
                      <div
                        key={dl.id}
                        className="flex items-center justify-between rounded-lg bg-[#FB7185]/10 px-2 py-1 text-[11px] text-[#A6ABB8]"
                      >
                        <span className="truncate line-through">{dl.name}</span>
                        {onRestoreLayer && (
                          <button
                            type="button"
                            disabled={isSimulate}
                            data-testid={`restore-layer-${dl.id}`}
                            onClick={() => onRestoreLayer(dl.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#1F222A] px-2 py-0.5 text-[10px] text-[#2EE6A6] hover:bg-white/[0.1] disabled:opacity-40"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            Restore
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {ctxMenu && (() => {
        const target = findSceneItem(project, ctxMenu.id);
        if (!target) return null;
        const close = () => setCtxMenu(null);
        const itemCls =
          'flex min-h-[28px] w-full items-center justify-between px-3 py-1.5 text-left hover:bg-white/[0.06] focus-visible:bg-white/[0.06] disabled:opacity-40';
        return (
          <div
            data-testid="projector-context-menu"
            role="menu"
            aria-label={`Actions for ${target.name}`}
            style={{ left: Math.min(ctxMenu.x, 220), top: Math.min(ctxMenu.y, 640) }}
            className="fixed z-50 w-44 rounded-2xl border border-white/[0.1] bg-[#15171C]/98 py-1.5 text-xs text-[#F5F6FA] shadow-2xl backdrop-blur-xl"
            onMouseLeave={close}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
          >
            {onRenameItem && (
              <button
                type="button"
                role="menuitem"
                autoFocus
                disabled={isSimulate}
                onClick={() => {
                  startRename(target.id, target.name);
                  close();
                }}
                className={itemCls}
              >
                <span>Rename</span>
                <span className="font-mono text-[10px] text-[#A6ABB8]">F2</span>
              </button>
            )}
            {onDuplicateItems && (
              <button
                type="button"
                role="menuitem"
                disabled={isSimulate}
                onClick={() => {
                  onDuplicateItems([target.id]);
                  close();
                }}
                className={itemCls}
              >
                {target.kind === 'projector' ? 'Duplicate Projector' : 'Duplicate'}
              </button>
            )}
            {target.kind === 'projector' && onUpdateProjector && (
              <button
                type="button"
                role="menuitem"
                disabled={isSimulate}
                onClick={() => {
                  onUpdateProjector({ id: target.id, power: !target.power });
                  close();
                }}
                className={itemCls}
              >
                {target.power ? 'Power Off' : 'Power On'}
              </button>
            )}
            {onSetItemFlags && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSimulate}
                  data-testid="scene-item-menu-lock"
                  onClick={() => {
                    onSetItemFlags([target.id], { locked: !target.locked });
                    close();
                  }}
                  className={itemCls}
                >
                  {target.locked ? 'Unlock' : 'Lock'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSimulate}
                  data-testid="scene-item-menu-visibility"
                  onClick={() => {
                    onSetItemFlags([target.id], { hidden: !target.hidden });
                    close();
                  }}
                  className={itemCls}
                >
                  {target.hidden ? 'Show' : 'Hide'}
                </button>
              </>
            )}
            {onDeleteItems && (
              <button
                type="button"
                role="menuitem"
                disabled={isSimulate}
                data-testid="scene-item-menu-delete"
                onClick={() => {
                  onDeleteItems([target.id]);
                  close();
                }}
                className={`${itemCls} text-[#FB7185] hover:bg-[#FB7185]/15`}
              >
                Delete
              </button>
            )}
          </div>
        );
      })()}
    </aside>
  );
};
