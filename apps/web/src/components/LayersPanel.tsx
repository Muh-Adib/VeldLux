import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Box,
  ChevronDown,
  ChevronRight,
  CloudFog,
  Cpu,
  Eye,
  EyeOff,
  Flame,
  Folder,
  FolderPlus,
  Lightbulb,
  Lock,
  Monitor,
  MoreHorizontal,
  Plus,
  Projector,
  RotateCcw,
  Search,
  Trash2,
  Tv,
  Volume2,
  Wind,
  X,
} from 'lucide-react';
import {
  buildUnifiedTree,
  countItemsByCategory,
  isProjectionGroup,
  itemCategoryOf,
  validateMoveToGroup,
    type ProductionCategory,
  type SceneItem,
  type ScreenGroup,
  type UnifiedTreeNode,
  type VeldLuxProject,
} from '@veldlux/core';
import { AddEquipmentPopover } from './AddEquipmentPopover';

interface LayersPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleLayer?: (layerId: string, visible: boolean) => void;
  onIsolateLayer?: (layerId: string | null) => void;
  onSetLayerRole?: (layerId: string, role: any) => void;
  onDeleteLayer?: (layerId: string) => void;
  onRestoreLayer?: (layerId: string) => void;
  onRestoreAllLayers?: () => void;
  onUpdateGroup: (grp: ScreenGroup) => void;
  onCreateEmptyGroup: (name: string) => void;
  onCreateFolder?: (name: string, parentId?: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onCreateGroupFromSelection: (
    name: string,
    ids: string[],
    orientation?: ScreenGroup['orientation'],
    color?: string,
  ) => void;
  onAddQuickFixture: (kind: any) => void;
  onAddLedWall?: (specId: string, name: string) => void;
  onAddControlDevice?: (device: any) => void;
  onOpenAddProjector?: () => void;
  onImport3DFile?: (file: File) => void;
  onUngroupProjectors?: (projectorIds: string[]) => void;
  onRemoveGroupMembers?: (groupId: string, projectorIds: string[]) => void;
  onReorderGroupMembers?: (groupId: string, orderedProjectorIds: string[]) => void;
  onUpdateProjector?: (patch: any) => void;
  onRenameItem?: (id: string, name: string) => void;
  onDuplicateItems?: (ids: string[]) => void;
  onDeleteItems?: (ids: string[]) => void;
  onSetItemFlags?: (ids: string[], flags: { locked?: boolean; hidden?: boolean }) => void;
  onSetItemsGroup?: (ids: string[], groupId: string) => void;
  onMoveGroupToGroup?: (groupId: string, targetGroupId: string | null) => void;
  widthPx?: number;
}

const CATEGORY_CONFIG: Record<
  ProductionCategory,
  { label: string; colorClass: string; badgeClass: string; icon: React.FC<{ className?: string }> }
> = {
  display: {
    label: 'Display',
    colorClass: 'text-cyan-400',
    badgeClass: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
    icon: Monitor,
  },
  lighting: {
    label: 'Lighting',
    colorClass: 'text-amber-400',
    badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    icon: Flame,
  },
  atmosphere: {
    label: 'Atmosphere',
    colorClass: 'text-purple-400',
    badgeClass: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    icon: Wind,
  },
  audio: {
    label: 'Audio',
    colorClass: 'text-emerald-400',
    badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    icon: Volume2,
  },
  'control-power': {
    label: 'Control & Power',
    colorClass: 'text-rose-400',
    badgeClass: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
    icon: Cpu,
  },
};

export const LayersPanel: React.FC<LayersPanelProps> = ({
  project,
  selectedId,
  onSelect,
  onUpdateGroup,
  onCreateEmptyGroup,
  onCreateFolder,
  onDeleteGroup,
  onCreateGroupFromSelection,
  onAddQuickFixture,
  onAddLedWall,
  onAddControlDevice,
  onOpenAddProjector,
  onRenameItem,
  onDuplicateItems,
  onDeleteItems,
  onSetItemFlags,
  onSetItemsGroup,
  onMoveGroupToGroup,
  widthPx,
}) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ProductionCategory | 'all'>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [addEquipmentOpen, setAddEquipmentOpen] = useState(false);
  const [moveModalItem, setMoveModalItem] = useState<{ id: string; type: 'item' | 'group'; name: string } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [targetGroupId, setTargetGroupId] = useState<string>('');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const tree = useMemo(
    () => buildUnifiedTree(project, categoryFilter),
    [project, categoryFilter],
  );

  const categoryTotals = useMemo(() => countItemsByCategory(project), [project]);

  // Filter flat nodes for query search & collapsed state
  const visibleNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const result: UnifiedTreeNode[] = [];

    function isNodeVisible(node: UnifiedTreeNode): boolean {
      if (!q) return true;
      if (node.name.toLowerCase().includes(q)) return true;
      if (node.item) {
        if (node.item.subKind.toLowerCase().includes(q)) return true;
      }
      return node.children.some(isNodeVisible);
    }

    function collect(nodes: UnifiedTreeNode[]) {
      for (const node of nodes) {
        if (!isNodeVisible(node)) continue;
        result.push(node);
        if (node.type === 'group' && !collapsed[node.id]) {
          collect(node.children);
        }
      }
    }

    collect(tree.rootNodes);
    return result;
  }, [tree, query, collapsed]);

  const treeContainerRef = useRef<HTMLDivElement>(null);

  // Keyboard navigation for WCAG 2.2 AA tree role
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (visibleNodes.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => {
        const next = Math.min(prev + 1, visibleNodes.length - 1);
        const node = visibleNodes[next];
        if (node) onSelect(node.id);
        return next;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => {
        const next = Math.max(prev - 1, 0);
        const node = visibleNodes[next];
        if (node) onSelect(node.id);
        return next;
      });
    } else if (e.key === 'ArrowRight') {
      const current = visibleNodes[focusedIndex];
      if (current && current.type === 'group') {
        e.preventDefault();
        setCollapsed((prev) => ({ ...prev, [current.id]: false }));
      }
    } else if (e.key === 'ArrowLeft') {
      const current = visibleNodes[focusedIndex];
      if (current && current.type === 'group' && !collapsed[current.id]) {
        e.preventDefault();
        setCollapsed((prev) => ({ ...prev, [current.id]: true }));
      }
    } else if (e.key === 'F2') {
      const current = visibleNodes[focusedIndex];
      if (current) {
        e.preventDefault();
        setEditingId(current.id);
        setEditingName(current.name);
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      const current = visibleNodes[focusedIndex];
      if (current) {
        e.preventDefault();
        if (current.type === 'item') {
          onDeleteItems?.([current.id]);
        } else {
          onDeleteGroup(current.id);
        }
      }
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
      const current = visibleNodes[focusedIndex];
      if (current && current.type === 'item') {
        e.preventDefault();
        onDuplicateItems?.([current.id]);
      }
    }
  };

  const handleToggleHide = (node: UnifiedTreeNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (node.type === 'item' && node.item) {
      onSetItemFlags?.([node.id], { hidden: !node.item.hidden });
    }
  };

  const handleToggleLock = (node: UnifiedTreeNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (node.type === 'item' && node.item) {
      onSetItemFlags?.([node.id], { locked: !node.item.locked });
    }
  };

  const handleSaveRename = (id: string) => {
    if (editingName.trim()) {
      const node = visibleNodes.find((n) => n.id === id);
      if (node?.type === 'item') {
        onRenameItem?.(id, editingName.trim());
      } else if (node?.type === 'group' && node.group) {
        onUpdateGroup({ ...node.group, name: editingName.trim() });
      }
    }
    setEditingId(null);
  };

  const handleExecuteMove = () => {
    if (!moveModalItem) return;
    const target = targetGroupId.trim() || null;
    const val = validateMoveToGroup(project, moveModalItem.id, moveModalItem.type, target);
    if (!val.ok) {
      setMoveError(val.error ?? 'Gagal memindahkan.');
      return;
    }

    if (moveModalItem.type === 'item') {
      onSetItemsGroup?.([moveModalItem.id], target ?? '');
    } else {
      if (onMoveGroupToGroup) {
        onMoveGroupToGroup(moveModalItem.id, target);
      } else {
        const grp = project.groups.find((g) => g.id === moveModalItem.id);
        if (grp) {
          onUpdateGroup({ ...grp, parentId: target ?? undefined });
        }
      }
    }
    setMoveModalItem(null);
    setMoveError(null);
  };

  return (
    <div
      className="flex h-full flex-col bg-neutral-900 border-r border-neutral-800 text-neutral-100 select-none overflow-hidden"
      style={{ width: widthPx ? `${widthPx}px` : '320px' }}
      data-testid="unified-worksheet-panel"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-neutral-800 bg-neutral-950/40">
        <div className="flex items-center gap-2">
          <Folder className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-200" data-testid="layers-panel-title">
            Lembar Kerja Perangkat
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setAddEquipmentOpen(true)}
            className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30 border border-cyan-500/30 transition-colors min-h-[28px]"
            title="Tambah Perangkat"
            data-testid="add-equipment-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>+ Perangkat</span>
          </button>
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-neutral-800 bg-neutral-900/60">
        <button
          onClick={() => setNewFolderOpen(true)}
          className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium text-neutral-300 hover:bg-neutral-800 border border-neutral-700 transition-colors min-h-[26px]"
          title="Buat Folder Bersarang"
          data-testid="create-folder-btn"
        >
          <FolderPlus className="h-3 w-3 text-amber-400" />
          <span>+ Folder</span>
        </button>
        <button
          onClick={() => setNewGroupOpen(true)}
          className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium text-neutral-300 hover:bg-neutral-800 border border-neutral-700 transition-colors min-h-[26px]"
          title="Buat Projection Group (Screen)"
          data-testid="create-projection-group-btn"
        >
          <Tv className="h-3 w-3 text-cyan-400" />
          <span>+ Projection Group</span>
        </button>
      </div>

      {/* Search Input */}
      <div className="px-3 py-2 border-b border-neutral-800">
        <div className="relative flex items-center">
          <Search className="absolute left-2.5 h-3.5 w-3.5 text-neutral-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari item atau model..."
            className="w-full rounded bg-neutral-950/80 pl-8 pr-7 py-1 text-xs text-neutral-200 placeholder-neutral-500 border border-neutral-800 focus:border-cyan-500 focus:outline-hidden"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-2 text-neutral-400 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Chips Bar */}
      <div className="flex items-center gap-1 overflow-x-auto px-3 py-2 border-b border-neutral-800 bg-neutral-950/30 scrollbar-none" data-testid="filter-chips-bar">
        <button
          onClick={() => setCategoryFilter('all')}
          className={`px-2 py-1 text-[10px] font-semibold rounded-full border transition-colors whitespace-nowrap min-h-[24px] ${
            categoryFilter === 'all'
              ? 'bg-neutral-100 text-neutral-900 border-neutral-100'
              : 'bg-neutral-800/60 text-neutral-400 border-neutral-700 hover:text-neutral-200'
          }`}
          data-testid="filter-chip-all"
        >
          Semua ({tree.totalItems})
        </button>
        {(Object.keys(CATEGORY_CONFIG) as ProductionCategory[]).map((cat) => {
          const cfg = CATEGORY_CONFIG[cat];
          const count = categoryTotals[cat];
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-2 py-1 text-[10px] font-semibold rounded-full border transition-colors whitespace-nowrap min-h-[24px] ${
                active
                  ? `${cfg.badgeClass} border-current font-bold`
                  : 'bg-neutral-800/60 text-neutral-400 border-neutral-700 hover:text-neutral-200'
              }`}
              data-testid={`filter-chip-${cat}`}
            >
              {cfg.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Tree View Section */}
      <div
        ref={treeContainerRef}
        role="tree"
        aria-label="Hierarki Lembar Kerja Scene"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        className="flex-1 overflow-y-auto p-1 focus:outline-hidden"
        data-testid="unified-tree-container"
      >
        {visibleNodes.length === 0 ? (
          <div className="p-4 text-center text-xs text-neutral-500">
            Tidak ada perangkat atau folder yang cocok.
          </div>
        ) : (
          visibleNodes.map((node, idx) => {
            const isFocused = focusedIndex === idx;
            const isSelected = selectedId === node.id;
            const isGroup = node.type === 'group';
            const isScreenGrp = isGroup && node.group && isProjectionGroup(node.group);
            const isColl = isGroup ? Boolean(collapsed[node.id]) : false;

            const category = node.category ?? (isScreenGrp ? 'display' : undefined);
            const catCfg = category ? CATEGORY_CONFIG[category] : null;
            const CatIcon = catCfg?.icon ?? (isScreenGrp ? Tv : Folder);

            return (
              <div
                key={node.id}
                role="treeitem"
                aria-expanded={isGroup ? !isColl : undefined}
                aria-level={node.depth + 1}
                tabIndex={isSelected || isFocused ? 0 : -1}
                onClick={() => {
                  setFocusedIndex(idx);
                  onSelect(node.id);
                }}
                className={`group flex items-center justify-between rounded px-2 py-1.5 text-xs transition-colors cursor-pointer min-h-[30px] my-0.5 ${
                  isSelected
                    ? 'bg-cyan-950/60 text-cyan-200 border-l-2 border-cyan-400'
                    : isFocused
                    ? 'bg-neutral-800/80 text-neutral-100'
                    : 'hover:bg-neutral-800/40 text-neutral-300'
                }`}
                style={{ paddingLeft: `${node.depth * 14 + 8}px` }}
                data-testid={`tree-item-${node.id}`}
              >
                {/* Left side: Expand arrow + Icon + Name + Subkind */}
                <div className="flex items-center gap-1.5 overflow-hidden flex-1 mr-2">
                  {isGroup ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsed((prev) => ({ ...prev, [node.id]: !isColl }));
                      }}
                      className="p-0.5 text-neutral-400 hover:text-white rounded"
                    >
                      {isColl ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  ) : (
                    <div className="w-3.5 shrink-0" />
                  )}

                  <CatIcon className={`h-4 w-4 shrink-0 ${catCfg ? catCfg.colorClass : 'text-neutral-400'}`} />

                  {editingId === node.id ? (
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => handleSaveRename(node.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveRename(node.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="rounded bg-neutral-950 px-1 py-0.5 text-xs text-neutral-100 border border-cyan-500 focus:outline-hidden"
                    />
                  ) : (
                    <div className="flex items-center gap-1.5 overflow-hidden">
                      <span className="font-medium truncate text-neutral-100">{node.name}</span>
                      {isGroup && (
                        <span className={`text-[9px] px-1.5 py-0.2 rounded border font-semibold ${
                          isScreenGrp ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' : 'bg-neutral-800 text-neutral-400 border-neutral-700'
                        }`}>
                          {isScreenGrp ? 'Layar' : 'Folder'} ({node.itemCount})
                        </span>
                      )}
                      {node.type === 'item' && node.item && (
                        <span className="text-[10px] text-neutral-500 truncate hidden sm:inline">
                          ({node.item.subKind})
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Right side: Quick status & action buttons */}
                <div className="flex items-center gap-1 shrink-0">
                  {node.type === 'item' && node.item && (
                    <>
                      <button
                        onClick={(e) => handleToggleHide(node, e)}
                        className={`p-1 rounded hover:bg-neutral-700 transition-colors ${
                          node.item.hidden ? 'text-neutral-500' : 'text-neutral-400 hover:text-white'
                        }`}
                        title={node.item.hidden ? 'Tampilkan' : 'Sembunyikan'}
                      >
                        {node.item.hidden ? <EyeOff className="h-3.5 w-3.5 text-rose-400" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>

                      <button
                        onClick={(e) => handleToggleLock(node, e)}
                        className={`p-1 rounded hover:bg-neutral-700 transition-colors ${
                          node.item.locked ? 'text-amber-400' : 'text-neutral-500 hover:text-white'
                        }`}
                        title={node.item.locked ? 'Buka Kunci' : 'Kunci Position'}
                      >
                        <Lock className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {/* Context Move / Action Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setMoveModalItem({ id: node.id, type: node.type, name: node.name });
                      setTargetGroupId(node.parentId ?? '');
                      setMoveError(null);
                    }}
                    className="p-1 text-neutral-400 hover:text-cyan-400 hover:bg-neutral-800 rounded transition-colors"
                    title="Pindah ke grup/folder..."
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingId(node.id);
                      setEditingName(node.name);
                    }}
                    className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition-colors"
                    title="Rename (F2)"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Equipment Popover Modal */}
      <AddEquipmentPopover
        open={addEquipmentOpen}
        onClose={() => setAddEquipmentOpen(false)}
        onAddProjector={(specId) => {
          if (onOpenAddProjector) onOpenAddProjector();
        }}
        onAddFixture={(fx) => {
          onAddQuickFixture(fx.kind);
        }}
        onAddLedWall={(specId, name) => {
          if (onAddLedWall) onAddLedWall(specId, name);
        }}
        onAddControlDevice={(dev) => {
          if (onAddControlDevice) onAddControlDevice(dev);
        }}
      />

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-lg border border-neutral-800 bg-neutral-900 p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-neutral-100 mb-3">Buat Folder Bersarang Baru</h3>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nama Folder (mis. Lighting Rig A)"
              className="w-full rounded bg-neutral-950 p-2 text-xs text-neutral-100 border border-neutral-700 mb-4 focus:border-cyan-500 focus:outline-hidden"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setNewFolderOpen(false)}
                className="px-3 py-1.5 text-xs text-neutral-400 hover:text-white"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (newFolderName.trim()) {
                    if (onCreateFolder) {
                      onCreateFolder(newFolderName.trim());
                    } else {
                      onCreateEmptyGroup(newFolderName.trim());
                    }
                  }
                  setNewFolderName('');
                  setNewFolderOpen(false);
                }}
                className="rounded bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Buat Folder
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Projection Group (Screen) Modal */}
      {newGroupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-lg border border-neutral-800 bg-neutral-900 p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-neutral-100 mb-3">Buat Projection Group (Screen)</h3>
            <p className="text-xs text-neutral-400 mb-3">
              Grup layar/blend khusus proyektor untuk soft-edge blending dan media bersama.
            </p>
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Nama Layar (mis. Dinding Utama)"
              className="w-full rounded bg-neutral-950 p-2 text-xs text-neutral-100 border border-neutral-700 mb-4 focus:border-cyan-500 focus:outline-hidden"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setNewGroupOpen(false)}
                className="px-3 py-1.5 text-xs text-neutral-400 hover:text-white"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (newGroupName.trim()) {
                    onCreateGroupFromSelection(newGroupName.trim(), []);
                  }
                  setNewGroupName('');
                  setNewGroupOpen(false);
                }}
                className="rounded bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Buat Layar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move Item / Group Modal */}
      {moveModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-neutral-800 bg-neutral-900 p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-neutral-100 mb-2">
              Pindahkan {moveModalItem.type === 'item' ? 'Perangkat' : 'Grup/Folder'} "{moveModalItem.name}"
            </h3>
            <p className="text-xs text-neutral-400 mb-3">
              Pilih folder atau Projection Group tujuan:
            </p>

            {moveError && (
              <div className="p-2 mb-3 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {moveError}
              </div>
            )}

            <select
              value={targetGroupId}
              onChange={(e) => setTargetGroupId(e.target.value)}
              className="w-full rounded bg-neutral-950 p-2 text-xs text-neutral-100 border border-neutral-700 mb-4 focus:border-cyan-500 focus:outline-hidden"
            >
              <option value="">(Akar / Akar Scene - Tanpa Grup)</option>
              {project.groups.map((g) => {
                const isProjGroup = isProjectionGroup(g);
                return (
                  <option key={g.id} value={g.id}>
                    {g.name} [{isProjGroup ? 'Grup Proyeksi (Layar)' : 'Folder'}]
                  </option>
                );
              })}
            </select>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setMoveModalItem(null);
                  setMoveError(null);
                }}
                className="px-3 py-1.5 text-xs text-neutral-400 hover:text-white"
              >
                Batal
              </button>
              <button
                onClick={handleExecuteMove}
                className="rounded bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Simpan Perpindahan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
