/**
 * Lembar Kerja Perangkat — one worksheet tree `Scene → Grup → Item` for every
 * production category (Display, Lighting, Atmosphere, Audio, Control & Power),
 * plus the Venue layers (extruded/imported meshes) as a foldable section below.
 *
 * All rules live in @veldlux/core (buildUnifiedTree, validateMoveToGroup,
 * validateGroupRoleChange, isProjectionGroup); this file only renders and
 * forwards commands.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronRight,
  Cpu,
  Crosshair,
  Eye,
  EyeOff,
  Flame,
  Folder,
  FolderPlus,
  GripVertical,
  Lock,
  Monitor,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Tv,
  Unlink,
  Upload,
  Volume2,
  Wind,
  X,
} from 'lucide-react';
import {
  buildUnifiedTree,
  countItemsByCategory,
  findSceneItem,
  isProjectionGroup,
  validateGroupRoleChange,
  validateMoveToGroup,
  type ControlPowerKind,
  type FixtureKind,
  type LayerRole,
  type ProductionCategory,
  type ProjectorHead,
  type ScreenGroup,
  type UnifiedTreeNode,
  type VeldLuxProject,
} from '@veldlux/core';
import { AddEquipmentPopover, type CatalogFixturePick } from './AddEquipmentPopover';

type GroupRoleChoice = 'screen' | 'folder';

interface LayersPanelProps {
  project: VeldLuxProject;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleLayer?: (layerId: string, visible: boolean) => void;
  onIsolateLayer?: (layerId: string | null) => void;
  onSetLayerRole?: (layerId: string, role: LayerRole) => void;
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
    role?: GroupRoleChoice,
  ) => void;
  /** Legacy quick add by kind (no catalog model). Kept for callers that still use it. */
  onAddQuickFixture?: (kind: FixtureKind) => void;
  onAddCatalogFixture?: (pick: CatalogFixturePick) => void;
  onAddLedWall?: (specId: string, name: string) => void;
  onAddControlDevice?: (pick: { kind: ControlPowerKind; specId: string; name: string }) => void;
  onOpenAddProjector?: (specId?: string) => void;
  onImport3DFile?: (file: File) => void;
  onUngroupProjectors?: (projectorIds: string[]) => void;
  onRemoveGroupMembers?: (groupId: string, projectorIds: string[]) => void;
  onReorderGroupMembers?: (groupId: string, orderedProjectorIds: string[]) => void;
  onUpdateProjector?: (patch: Partial<ProjectorHead> & { id: string }) => void;
  onRenameItem?: (id: string, name: string) => void;
  onDuplicateItems?: (ids: string[]) => void;
  onDeleteItems?: (ids: string[]) => void;
  onSetItemFlags?: (ids: string[], flags: { locked?: boolean; hidden?: boolean }) => void;
  onSetItemsGroup?: (ids: string[], groupId: string) => void;
  onMoveGroupToGroup?: (groupId: string, targetGroupId: string | null) => void;
  onUndo?: () => void;
  widthPx?: number;
}

/** Category look: Prism Carbon tokens + a distinct icon and label (never color alone). */
export const CATEGORY_CONFIG: Record<
  ProductionCategory,
  { label: string; short: string; color: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }> }
> = {
  display: { label: 'Display', short: 'DSP', color: '#C084FC', icon: Monitor },
  lighting: { label: 'Lighting', short: 'LGT', color: '#FACC15', icon: Flame },
  atmosphere: { label: 'Atmosphere', short: 'ATM', color: '#2EE6A6', icon: Wind },
  audio: { label: 'Audio', short: 'AUD', color: '#FF7849', icon: Volume2 },
  'control-power': { label: 'Control & Power', short: 'C&P', color: '#F5F6FA', icon: Cpu },
};

const GROUP_COLORS = ['#22d3ee', '#a78bfa', '#34d399', '#fbbf24', '#fb7185'];
const ORIENTATIONS: Array<{ id: ScreenGroup['orientation']; label: string }> = [
  { id: 'custom', label: 'Custom Wall' },
  { id: 'wall-left', label: 'Wall Left' },
  { id: 'wall-right', label: 'Wall Right' },
  { id: 'floor', label: 'Floor' },
];

const iconBtn =
  'inline-flex min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-lg text-[#A6ABB8] transition hover:bg-white/[0.08] hover:text-[#F5F6FA] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2EE6A6] disabled:opacity-40';
const chipBtn =
  'inline-flex min-h-[24px] items-center gap-1 rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 text-[10px] font-medium text-[#F5F6FA] transition hover:border-[#FF7849]/50 disabled:opacity-40';
const inputCls =
  'w-full rounded-lg border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-xs text-[#F5F6FA] placeholder:text-[#A6ABB8]/70 focus:border-[#2EE6A6] focus:outline-none';
const dialogShell = 'w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 text-[#F5F6FA] shadow-2xl';
const primaryBtn =
  'min-h-[28px] rounded-xl bg-[#FF7849] px-3 py-1.5 text-xs font-semibold text-[#0C0D10] transition hover:bg-[#ff8a61] disabled:opacity-40';
const ghostBtn = 'min-h-[28px] rounded-xl px-3 py-1.5 text-xs text-[#A6ABB8] hover:text-[#F5F6FA]';

const DRAG_MIME = 'application/x-veldlux-tree-node';

export const LayersPanel: React.FC<LayersPanelProps> = (props) => {
  const {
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
    onCreateFolder,
    onDeleteGroup,
    onCreateGroupFromSelection,
    onAddQuickFixture,
    onAddCatalogFixture,
    onAddLedWall,
    onAddControlDevice,
    onOpenAddProjector,
    onImport3DFile,
    onUngroupProjectors,
    onRemoveGroupMembers,
    onReorderGroupMembers,
    onUpdateProjector,
    onRenameItem,
    onDuplicateItems,
    onDeleteItems,
    onSetItemFlags,
    onSetItemsGroup,
    onMoveGroupToGroup,
    onUndo,
    widthPx,
  } = props;

  const isSimulate = project.workspaceMode === 'simulate';
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ProductionCategory | 'all'>('all');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [multiIds, setMultiIds] = useState<string[]>([]);
  const [addEquipmentOpen, setAddEquipmentOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{ id: string; type: 'item' | 'group'; x: number; y: number } | null>(null);
  const [configGroupId, setConfigGroupId] = useState<string | null>(null);
  const [moveModal, setMoveModal] = useState<{ id: string; type: 'item' | 'group'; name: string } | null>(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [moveError, setMoveError] = useState<string | null>(null);
  const [folderModal, setFolderModal] = useState<{ parentId: string } | null>(null);
  const [folderName, setFolderName] = useState('');
  const [groupModal, setGroupModal] = useState<{ role: GroupRoleChoice } | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupOrientation, setGroupOrientation] = useState<ScreenGroup['orientation']>('custom');
  const [groupColor, setGroupColor] = useState(GROUP_COLORS[0]!);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState<ScreenGroup | null>(null);
  const [toast, setToast] = useState<{ text: string; undo: boolean; tone: 'info' | 'error' } | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; ok: boolean } | null>(null);
  const dragRef = useRef<{ id: string; type: 'item' | 'group' } | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const q = query.trim().toLowerCase();
  const tree = useMemo(() => buildUnifiedTree(project, categoryFilter), [project, categoryFilter]);
  const categoryTotals = useMemo(() => countItemsByCategory(project), [project]);
  const groupById = useMemo(() => new Map(project.groups.map((g) => [g.id, g])), [project.groups]);
  const projectorIds = useMemo(() => new Set(project.projectors.map((p) => p.id)), [project.projectors]);

  // Sector / zone chips derived from projectors (sectorId, else their group).
  const sectorChips = useMemo(() => {
    const counts = new Map<string, { key: string; label: string; count: number }>();
    for (const p of project.projectors) {
      const raw = p.sectorId?.trim();
      const key = raw ? `sector:${raw}` : p.groupId && groupById.has(p.groupId) ? `group:${p.groupId}` : null;
      const label = raw ? raw : p.groupId ? groupById.get(p.groupId)?.name : undefined;
      if (!key || !label) continue;
      const e = counts.get(key);
      if (e) e.count += 1;
      else counts.set(key, { key, label, count: 1 });
    }
    return Array.from(counts.values());
  }, [project.projectors, groupById]);

  useEffect(() => {
    if (sectorFilter !== 'ALL' && !sectorChips.some((c) => c.key === sectorFilter)) setSectorFilter('ALL');
  }, [sectorFilter, sectorChips]);

  const passesSector = (node: UnifiedTreeNode): boolean => {
    if (sectorFilter === 'ALL' || node.type !== 'item' || !projectorIds.has(node.id)) return true;
    const p = project.projectors.find((x) => x.id === node.id)!;
    if (sectorFilter.startsWith('sector:')) return (p.sectorId?.trim() ?? '') === sectorFilter.slice(7);
    return p.groupId === sectorFilter.slice(6);
  };

  const visibleNodes = useMemo(() => {
    const result: UnifiedTreeNode[] = [];
    const matches = (n: UnifiedTreeNode): boolean => {
      if (n.type === 'item') {
        if (!passesSector(n)) return false;
        return !q || n.name.toLowerCase().includes(q) || (n.item?.subKind ?? '').toLowerCase().includes(q);
      }
      if (!q && sectorFilter === 'ALL') return true;
      return (!!q && n.name.toLowerCase().includes(q) && sectorFilter === 'ALL') || n.children.some(matches);
    };
    const walk = (nodes: UnifiedTreeNode[]) => {
      for (const n of nodes) {
        if (!matches(n)) continue;
        result.push(n);
        if (n.type === 'group' && !collapsed[n.id]) walk(n.children);
      }
    };
    walk(tree.rootNodes);
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, q, collapsed, sectorFilter, project.projectors]);

  const flash = (text: string, tone: 'info' | 'error' = 'info', undo = false) => setToast({ text, tone, undo });

  const toggleMulti = (id: string) =>
    setMultiIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // ---------- actions ----------
  const startRename = (id: string, name: string) => {
    if (isSimulate) return;
    setEditingId(id);
    setEditingName(name);
  };

  const commitRename = (id: string) => {
    const name = editingName.trim();
    setEditingId(null);
    if (!name) return;
    const grp = groupById.get(id);
    if (grp) {
      if (name !== grp.name) onUpdateGroup({ ...grp, name });
    } else if (onRenameItem) {
      const it = findSceneItem(project, id);
      if (it && it.name !== name) onRenameItem(id, name);
    }
  };

  const deleteItem = (id: string) => {
    if (isSimulate || !onDeleteItems) return;
    const it = findSceneItem(project, id);
    onDeleteItems([id]);
    setMultiIds((m) => m.filter((x) => x !== id));
    flash(`"${it?.name ?? id}" dihapus.`, 'info', Boolean(onUndo));
  };

  const requestDeleteGroup = (id: string) => {
    if (isSimulate) return;
    const g = groupById.get(id);
    if (g) setConfirmDeleteGroup(g);
  };

  const moveNode = (subject: { id: string; type: 'item' | 'group' }, target: string | null): boolean => {
    const val = validateMoveToGroup(project, subject.id, subject.type, target);
    if (!val.ok) {
      flash(val.error ?? 'Tidak bisa dipindahkan ke sana.', 'error');
      return false;
    }
    if (subject.type === 'item') {
      onSetItemsGroup?.([subject.id], target ?? '');
    } else if (onMoveGroupToGroup) {
      onMoveGroupToGroup(subject.id, target);
    } else {
      const grp = groupById.get(subject.id);
      if (grp) onUpdateGroup({ ...grp, parentId: target ?? undefined });
    }
    return true;
  };

  const parentLabel = (g: ScreenGroup) =>
    g.parentId && groupById.has(g.parentId) ? `folder "${groupById.get(g.parentId)!.name}"` : 'akar Scene';

  // ---------- keyboard (WCAG 2.2 tree pattern) ----------
  const focusedIndex = Math.max(0, visibleNodes.findIndex((n) => n.id === (focusedId ?? selectedId)));
  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (editingId || visibleNodes.length === 0) return;
    const cur = visibleNodes[focusedIndex];
    const go = (i: number) => {
      const n = visibleNodes[Math.max(0, Math.min(visibleNodes.length - 1, i))];
      if (n) {
        setFocusedId(n.id);
        onSelect(n.id);
      }
    };
    let handled = true;
    if (e.key === 'ArrowDown') go(focusedIndex + 1);
    else if (e.key === 'ArrowUp') go(focusedIndex - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(visibleNodes.length - 1);
    else if (e.key === 'ArrowRight' && cur?.type === 'group') setCollapsed((c) => ({ ...c, [cur.id]: false }));
    else if (e.key === 'ArrowLeft' && cur?.type === 'group' && !collapsed[cur.id]) setCollapsed((c) => ({ ...c, [cur.id]: true }));
    else if (e.key === 'ArrowLeft' && cur?.parentId) go(visibleNodes.findIndex((n) => n.id === cur.parentId));
    else if (e.key === ' ' && cur) toggleMulti(cur.id);
    else if (e.key === 'F2' && cur) startRename(cur.id, cur.name);
    else if ((e.key === 'm' || e.key === 'M') && cur && !e.metaKey && !e.ctrlKey) {
      setMoveModal({ id: cur.id, type: cur.type, name: cur.name });
      setMoveTarget(cur.parentId ?? '');
      setMoveError(null);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && cur) {
      if (cur.type === 'item') deleteItem(cur.id);
      else requestDeleteGroup(cur.id);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && cur?.type === 'item') onDuplicateItems?.([cur.id]);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // ---------- drag & drop ----------
  const onDragStartNode = (e: React.DragEvent, node: UnifiedTreeNode) => {
    if (isSimulate) {
      e.preventDefault();
      return;
    }
    dragRef.current = { id: node.id, type: node.type };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(dragRef.current));
    e.dataTransfer.setData('text/plain', node.name);
  };
  const dropCheck = (targetGroupId: string | null) => {
    const d = dragRef.current;
    if (!d || d.id === targetGroupId) return { ok: false, error: 'Tidak dapat memindahkan grup ke dalam dirinya sendiri.' };
    return validateMoveToGroup(project, d.id, d.type, targetGroupId);
  };
  const onDragOverTarget = (e: React.DragEvent, targetGroupId: string | null) => {
    if (!dragRef.current) return;
    const v = dropCheck(targetGroupId);
    const key = targetGroupId ?? '__root__';
    if (dropTarget?.id !== key || dropTarget.ok !== v.ok) setDropTarget({ id: key, ok: v.ok });
    if (v.ok) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    } else {
      e.dataTransfer.dropEffect = 'none';
    }
  };
  const onDropTarget = (e: React.DragEvent, targetGroupId: string | null) => {
    e.preventDefault();
    const d = dragRef.current;
    dragRef.current = null;
    setDropTarget(null);
    if (!d) return;
    moveNode(d, targetGroupId);
  };
  const onDragEnd = () => {
    const d = dragRef.current;
    if (d && dropTarget && !dropTarget.ok) {
      const v = dropCheck(dropTarget.id === '__root__' ? null : dropTarget.id);
      flash(v.error ?? 'Tidak bisa dipindahkan ke sana.', 'error');
    }
    dragRef.current = null;
    setDropTarget(null);
  };

  // ---------- selection → group ----------
  const selectedNonProjectors = multiIds.filter((id) => !projectorIds.has(id));
  const openGroupModal = (role: GroupRoleChoice) => {
    setGroupName(role === 'screen' ? `Projection Group ${project.groups.length + 1}` : `Grup ${project.groups.length + 1}`);
    setGroupOrientation('custom');
    setGroupColor(GROUP_COLORS[project.groups.length % GROUP_COLORS.length]!);
    setGroupModal({ role });
  };
  const confirmGroup = () => {
    if (!groupModal) return;
    const name = groupName.trim() || `Grup ${project.groups.length + 1}`;
    if (groupModal.role === 'screen') {
      if (selectedNonProjectors.length > 0) return;
      if (multiIds.length === 0) onCreateEmptyGroup(name);
      else onCreateGroupFromSelection(name, multiIds, groupOrientation, groupColor, 'screen');
    } else {
      onCreateGroupFromSelection(name, multiIds, 'custom', groupColor, 'folder');
    }
    setMultiIds([]);
    setGroupModal(null);
  };

  // ---------- rendering helpers ----------
  const renderCategoryIcon = (node: UnifiedTreeNode, dim: boolean) => {
    if (node.type === 'group') {
      const screen = node.group && isProjectionGroup(node.group);
      const Icon = screen ? Tv : Folder;
      return (
        <Icon
          aria-hidden
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: node.group?.color ?? (screen ? CATEGORY_CONFIG.display.color : '#A6ABB8') }}
        />
      );
    }
    const cfg = CATEGORY_CONFIG[node.category ?? 'display'];
    const Icon = cfg.icon;
    return <Icon aria-hidden className={`h-3.5 w-3.5 shrink-0${dim ? ' opacity-50' : ''}`} style={{ color: cfg.color }} />;
  };

  const renderRow = (node: UnifiedTreeNode) => {
    const isGroup = node.type === 'group';
    const grp = node.group;
    const screen = Boolean(isGroup && grp && isProjectionGroup(grp));
    const isColl = isGroup && Boolean(collapsed[node.id]);
    const isSelected = selectedId === node.id;
    const isFocused = (focusedId ?? selectedId) === node.id;
    const it = node.item;
    const dropKey = node.id;
    const dropState = isGroup && dropTarget?.id === dropKey ? (dropTarget.ok ? 'ok' : 'bad') : null;
    const catCfg = node.category ? CATEGORY_CONFIG[node.category] : null;
    const pjIndexInGroup = (() => {
      if (!it || it.kind !== 'projector' || !node.parentId) return null;
      const members = project.projectors.filter((p) => p.groupId === node.parentId).map((p) => p.id);
      return { ids: members, pos: members.indexOf(node.id) };
    })();

    return (
      <div
        key={node.id}
        id={`tree-node-${node.id}`}
        role="treeitem"
        aria-level={node.depth + 1}
        aria-selected={isSelected}
        aria-expanded={isGroup ? !isColl : undefined}
        data-testid={`tree-item-${node.id}`}
        data-node-type={node.type}
        data-category={node.category ?? (screen ? 'projection-group' : 'folder')}
        draggable={!isSimulate && editingId !== node.id}
        onDragStart={(e) => onDragStartNode(e, node)}
        onDragEnd={onDragEnd}
        onDragOver={isGroup ? (e) => onDragOverTarget(e, node.id) : undefined}
        onDragLeave={isGroup ? () => setDropTarget((d) => (d?.id === dropKey ? null : d)) : undefined}
        onDrop={isGroup ? (e) => onDropTarget(e, node.id) : undefined}
        onClick={() => {
          setFocusedId(node.id);
          setCtxMenu(null);
          onSelect(node.id);
        }}
        onDoubleClick={() => startRename(node.id, node.name)}
        onContextMenu={(e) => {
          e.preventDefault();
          onSelect(node.id);
          setCtxMenu({ id: node.id, type: node.type, x: e.clientX, y: e.clientY });
        }}
        className={`group/row relative my-px flex min-h-[30px] cursor-pointer items-center gap-1 rounded-lg pr-1 transition ${
          isSelected
            ? 'bg-[#FF7849]/18 text-[#FF7849]'
            : isFocused
              ? 'bg-white/[0.06] text-[#F5F6FA]'
              : 'text-[#F5F6FA] hover:bg-white/[0.04]'
        } ${it?.hidden ? 'opacity-60' : ''} ${
          dropState === 'ok' ? 'ring-1 ring-[#2EE6A6]' : dropState === 'bad' ? 'ring-1 ring-[#FB7185]' : ''
        }`}
        style={{ paddingLeft: `${node.depth * 14 + 2}px` }}
      >
        {catCfg && (
          <span aria-hidden className="absolute bottom-1 left-0 top-1 w-[2px] rounded-full" style={{ backgroundColor: catCfg.color }} />
        )}
        <GripVertical aria-hidden className="h-3 w-3 shrink-0 cursor-grab text-[#A6ABB8]/40 group-hover/row:text-[#A6ABB8]" />
        <label
          className="inline-flex min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            aria-label={`Pilih ${node.name}`}
            data-testid={`scene-item-select-${node.id}`}
            checked={multiIds.includes(node.id)}
            onChange={() => toggleMulti(node.id)}
            className="h-3.5 w-3.5 accent-[#C084FC]"
          />
        </label>
        {isGroup ? (
          <button
            type="button"
            aria-label={`${isColl ? 'Buka' : 'Tutup'} ${node.name}`}
            data-testid={`tree-toggle-${node.id}`}
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed((c) => ({ ...c, [node.id]: !isColl }));
            }}
            className={iconBtn}
          >
            {isColl ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        ) : (
          <span aria-hidden className="w-1 shrink-0" />
        )}
        {renderCategoryIcon(node, Boolean(it && !it.power))}

        {editingId === node.id ? (
          <input
            type="text"
            autoFocus
            aria-label={`Ubah nama ${node.name}`}
            data-testid={`scene-item-rename-${node.id}`}
            value={editingName}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setEditingName(e.target.value)}
            onBlur={() => commitRename(node.id)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commitRename(node.id);
              if (e.key === 'Escape') setEditingId(null);
            }}
            className="min-w-0 flex-1 rounded-lg border border-[#2EE6A6] bg-[#0C0D10] px-1.5 py-0.5 text-[11px] text-[#F5F6FA] outline-none"
          />
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5" data-testid={`scene-item-name-${node.id}`}>
            <span className="truncate text-[11px] font-medium">{node.name}</span>
            {isGroup ? (
              <span
                className="shrink-0 rounded-full border border-white/[0.08] bg-[#1F222A] px-1.5 font-mono text-[9px] text-[#A6ABB8]"
                title={screen ? 'Projection Group: hanya proyektor (blend & media bersama)' : 'Grup umum: boleh campur kategori'}
              >
                {screen ? 'Projection' : 'Grup'} · {node.itemCount}
              </span>
            ) : (
              catCfg && (
                <span
                  className="shrink-0 rounded px-1 font-mono text-[9px] font-semibold"
                  style={{ color: catCfg.color, backgroundColor: `${catCfg.color}1f` }}
                  title={catCfg.label}
                >
                  {catCfg.short}
                </span>
              )
            )}
            {it?.locked && (
              <span role="img" aria-label="Locked" title="Terkunci" className="inline-flex shrink-0">
                <Lock aria-hidden className="h-2.5 w-2.5 text-[#A6ABB8]" />
              </span>
            )}
          </span>
        )}

        <span className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
          {pjIndexInGroup && onReorderGroupMembers && pjIndexInGroup.ids.length > 1 && (
            <>
              <button
                type="button"
                disabled={isSimulate || pjIndexInGroup.pos <= 0}
                aria-label={`Naikkan ${node.name}`}
                onClick={() => {
                  const ids = [...pjIndexInGroup.ids];
                  const p = pjIndexInGroup.pos;
                  [ids[p - 1], ids[p]] = [ids[p]!, ids[p - 1]!];
                  onReorderGroupMembers(node.parentId!, ids);
                }}
                className={`${iconBtn} ${isSelected ? "" : "hidden group-hover/row:inline-flex"}`}
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={isSimulate || pjIndexInGroup.pos >= pjIndexInGroup.ids.length - 1}
                aria-label={`Turunkan ${node.name}`}
                onClick={() => {
                  const ids = [...pjIndexInGroup.ids];
                  const p = pjIndexInGroup.pos;
                  [ids[p + 1], ids[p]] = [ids[p]!, ids[p + 1]!];
                  onReorderGroupMembers(node.parentId!, ids);
                }}
                className={`${iconBtn} ${isSelected ? "" : "hidden group-hover/row:inline-flex"}`}
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </>
          )}
          {!isGroup && it && node.parentId && (
            <button
              type="button"
              disabled={isSimulate}
              data-testid={`layers-ungroup-member-${node.id}`}
              aria-label={`Keluarkan ${node.name} dari grup`}
              title="Keluarkan dari grup"
              onClick={() => {
                if (it.kind === 'projector' && onRemoveGroupMembers) onRemoveGroupMembers(node.parentId!, [node.id]);
                else onSetItemsGroup?.([node.id], '');
              }}
              className={`${iconBtn} ${isSelected ? "" : "hidden group-hover/row:inline-flex"}`}
            >
              <Unlink className="h-3 w-3" />
            </button>
          )}
          {!isGroup && it && onSetItemFlags && (
            <button
              type="button"
              disabled={isSimulate}
              data-testid={`scene-item-visibility-${node.id}`}
              aria-label={`${it.hidden ? 'Tampilkan' : 'Sembunyikan'} ${node.name}`}
              aria-pressed={it.hidden}
              onClick={() => onSetItemFlags([node.id], { hidden: !it.hidden })}
              className={iconBtn}
            >
              {it.hidden ? <EyeOff className="h-3 w-3 text-[#FB7185]" /> : <Eye className="h-3 w-3" />}
            </button>
          )}
          {isGroup && grp && (
            <button
              type="button"
              data-testid={`group-config-btn-${node.id}`}
              aria-label={`Atur grup ${node.name}`}
              aria-expanded={configGroupId === node.id}
              onClick={() => setConfigGroupId((c) => (c === node.id ? null : node.id))}
              className={iconBtn}
            >
              <Settings2 className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            data-testid={`scene-item-menu-${node.id}`}
            aria-label={`Aksi lain untuk ${node.name}`}
            aria-haspopup="menu"
            aria-expanded={ctxMenu?.id === node.id}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onSelect(node.id);
              setCtxMenu({ id: node.id, type: node.type, x: r.left, y: r.bottom + 4 });
            }}
            className={iconBtn}
          >
            <MoreHorizontal className="h-3 w-3" />
          </button>
        </span>
      </div>
    );
  };

  const renderGroupConfig = (g: ScreenGroup) => {
    const screen = isProjectionGroup(g);
    const members = project.projectors.filter((p) => p.groupId === g.id);
    return (
      <div
        key={`${g.id}-config`}
        data-testid={`group-config-${g.id}`}
        className="mx-1 mb-1 space-y-1.5 rounded-xl border border-[#C084FC]/30 bg-[#0C0D10]/80 p-2 text-[11px]"
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#E9D5FF]">Atur "{g.name}"</span>
          <button type="button" aria-label="Tutup pengaturan grup" onClick={() => setConfigGroupId(null)} className={iconBtn}>
            <X className="h-3 w-3" />
          </button>
        </div>
        <label className="flex items-center justify-between gap-2">
          <span className="text-[#A6ABB8]">Jenis</span>
          <select
            aria-label={`Jenis grup ${g.name}`}
            data-testid={`group-role-${g.id}`}
            disabled={isSimulate}
            value={screen ? 'screen' : 'folder'}
            onChange={(e) => {
              const role = e.target.value as GroupRoleChoice;
              const v = validateGroupRoleChange(project, g.id, role);
              if (!v.ok) {
                flash(v.error ?? 'Tidak bisa diubah.', 'error');
                return;
              }
              onUpdateGroup({ ...g, role });
            }}
            className="rounded-lg border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[11px] text-[#F5F6FA]"
          >
            <option value="screen">Projection Group (hanya proyektor)</option>
            <option value="folder">Grup umum (campur kategori)</option>
          </select>
        </label>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#A6ABB8]">Warna</span>
          <span className="flex gap-1">
            {GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Warna ${c}`}
                aria-pressed={g.color === c}
                disabled={isSimulate}
                onClick={() => onUpdateGroup({ ...g, color: c })}
                className={`h-6 w-6 rounded-full ${g.color === c ? 'ring-2 ring-[#F5F6FA]' : ''}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </span>
        </div>
        {screen && (
          <>
            <label className="flex items-center justify-between gap-2">
              <span className="text-[#A6ABB8]">Orientasi</span>
              <select
                aria-label={`Orientasi ${g.name}`}
                disabled={isSimulate}
                value={g.orientation}
                onChange={(e) => onUpdateGroup({ ...g, orientation: e.target.value as ScreenGroup['orientation'] })}
                className="rounded-lg border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[11px] text-[#F5F6FA]"
              >
                {ORIENTATIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-[24px] items-center justify-between gap-2">
              <span className="text-[#A6ABB8]">Soft-edge blend</span>
              <input
                type="checkbox"
                data-testid={`group-blend-${g.id}`}
                disabled={isSimulate}
                checked={g.blendEnabled}
                onChange={(e) => onUpdateGroup({ ...g, blendEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#2EE6A6]"
              />
            </label>
            {g.blendEnabled && (
              <label className="flex items-center justify-between gap-2">
                <span className="text-[#A6ABB8]">Kurva blend</span>
                <select
                  aria-label={`Kurva blend ${g.name}`}
                  disabled={isSimulate}
                  value={g.blendCurve}
                  onChange={(e) => onUpdateGroup({ ...g, blendCurve: e.target.value as ScreenGroup['blendCurve'] })}
                  className="rounded-lg border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[11px] text-[#F5F6FA]"
                >
                  <option value="s-curve">S-curve</option>
                  <option value="linear">Linear</option>
                  <option value="gamma22">Gamma 2.2</option>
                </select>
              </label>
            )}
            <div className="flex gap-1">
              <button
                type="button"
                aria-pressed={Boolean(g.solo)}
                onClick={() => onUpdateGroup({ ...g, solo: !g.solo })}
                className={`${chipBtn} ${g.solo ? 'border-[#FACC15] text-[#FACC15]' : ''}`}
              >
                Solo
              </button>
              <button
                type="button"
                aria-pressed={Boolean(g.muted)}
                onClick={() => onUpdateGroup({ ...g, muted: !g.muted })}
                className={`${chipBtn} ${g.muted ? 'border-[#FB7185] text-[#FB7185]' : ''}`}
              >
                Mute
              </button>
              {onUngroupProjectors && members.length > 0 && (
                <button
                  type="button"
                  disabled={isSimulate}
                  data-testid={`layers-ungroup-all-${g.id}`}
                  onClick={() => onUngroupProjectors(members.map((m) => m.id))}
                  className={chipBtn}
                >
                  <Unlink className="h-3 w-3" /> Ungroup semua
                </button>
              )}
            </div>
            <p className="text-[10px] text-[#A6ABB8]">
              Urutan anggota: tombol ▲▼ di baris proyektor. Hanya proyektor yang bisa masuk grup ini.
            </p>
          </>
        )}
      </div>
    );
  };

  // ---------- venue layers ----------
  const venueLayers = project.venue.layers.filter((l) => !l.deleted && (!q || l.name.toLowerCase().includes(q)));
  const deletedLayers = project.venue.layers.filter((l) => l.deleted);
  const venueCounts = useMemo(() => {
    const active = project.venue.layers.filter((l) => !l.deleted);
    return {
      receivers: active.filter((l) => l.role === 'receiver').length,
      occluders: active.filter((l) => l.role === 'occluder').length,
      trusses: Math.max(active.filter((l) => l.role === 'truss').length, project.venue.trusses.length),
      soffits: project.venue.soffits.length,
    };
  }, [project.venue.layers, project.venue.trusses.length, project.venue.soffits.length]);

  const ctxTarget = ctxMenu ? (ctxMenu.type === 'group' ? null : findSceneItem(project, ctxMenu.id)) : null;
  const ctxGroup = ctxMenu?.type === 'group' ? groupById.get(ctxMenu.id) : undefined;
  const menuItemCls =
    'flex min-h-[28px] w-full items-center justify-between px-3 py-1.5 text-left hover:bg-white/[0.06] focus-visible:bg-white/[0.06] disabled:opacity-40';
  const closeMenu = () => setCtxMenu(null);

  return (
    <aside
      id="scene-layers-panel"
      tabIndex={-1}
      aria-label="Lembar kerja perangkat"
      data-testid="unified-worksheet-panel"
      style={widthPx ? { width: `${widthPx}px` } : undefined}
      className="flex h-full w-72 shrink-0 select-none flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#15171C]/92 text-xs text-[#F5F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2">
        <h2 data-testid="layers-panel-title" className="truncate text-[11px] font-semibold uppercase tracking-wider">
          Lembar Kerja Perangkat
        </h2>
        <span className="shrink-0 rounded-full border border-white/[0.08] bg-[#1F222A] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[#A6ABB8]">
          {tree.totalItems} item
        </span>
      </div>

      <div className="space-y-1.5 border-b border-white/[0.08] p-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={isSimulate}
            data-testid="add-equipment-btn"
            onClick={() => setAddEquipmentOpen(true)}
            className="flex min-h-[28px] flex-1 items-center justify-center gap-1 rounded-xl bg-[#FF7849] px-2 py-1 font-semibold text-[#0C0D10] transition hover:bg-[#ff8a61] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> + Perangkat
          </button>
          {onImport3DFile && (
            <label
              className={`flex min-h-[28px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-white/[0.09] bg-[#1F222A] px-2.5 py-1 font-medium transition hover:border-[#C084FC]/50 ${
                isSimulate ? 'pointer-events-none opacity-40' : ''
              }`}
              title="Import 3D Venue (.fbx, .glb, .gltf, .obj, .dxf)"
            >
              <Upload aria-hidden className="h-3.5 w-3.5" />
              <span>3D</span>
              <input
                type="file"
                aria-label="Import 3D venue"
                accept=".fbx,.glb,.gltf,.obj,.dxf,.dwg"
                disabled={isSimulate}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) onImport3DFile(f);
                }}
              />
            </label>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={isSimulate}
            data-testid="create-folder-btn"
            onClick={() => {
              const sel = selectedId ? groupById.get(selectedId) : undefined;
              setFolderName('');
              setFolderModal({ parentId: sel && !isProjectionGroup(sel) ? sel.id : '' });
            }}
            className={chipBtn}
          >
            <FolderPlus aria-hidden className="h-3 w-3 text-[#A6ABB8]" /> + Grup
          </button>
          <button
            type="button"
            disabled={isSimulate}
            data-testid="create-projection-group-btn"
            onClick={() => openGroupModal('screen')}
            className={chipBtn}
          >
            <Tv aria-hidden className="h-3 w-3 text-[#C084FC]" /> + Projection Group
          </button>
        </div>

        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#A6ABB8]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari item, model, mesh…"
            aria-label="Filter scene layers"
            className="w-full rounded-xl border border-white/[0.08] bg-[#0C0D10]/90 py-1.5 pl-8 pr-2.5 text-xs text-[#F5F6FA] placeholder:text-[#A6ABB8]/70 focus:border-[#2EE6A6] focus:outline-none"
          />
        </div>

        <div data-testid="filter-chips-bar" role="group" aria-label="Filter kategori" className="flex flex-wrap gap-1">
          <button
            type="button"
            data-testid="filter-chip-all"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[24px] rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
              categoryFilter === 'all'
                ? 'border-[#FF7849]/60 bg-[#FF7849]/20 text-[#FF7849]'
                : 'border-white/[0.08] bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
            }`}
          >
            Semua <span className="font-mono tabular-nums">{tree.totalItems}</span>
          </button>
          {(Object.keys(CATEGORY_CONFIG) as ProductionCategory[]).map((cat) => {
            const cfg = CATEGORY_CONFIG[cat];
            const active = categoryFilter === cat;
            const Icon = cfg.icon;
            return (
              <button
                key={cat}
                type="button"
                data-testid={`filter-chip-${cat}`}
                aria-pressed={active}
                aria-label={`${cfg.label} (${categoryTotals[cat]})`}
                onClick={() => setCategoryFilter(active ? 'all' : cat)}
                className={`inline-flex min-h-[24px] items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                  active ? 'bg-white/[0.08]' : 'border-white/[0.08] bg-[#1F222A] text-[#A6ABB8] hover:text-[#F5F6FA]'
                }`}
                style={active ? { color: cfg.color, borderColor: `${cfg.color}99` } : undefined}
              >
                <Icon aria-hidden className="h-3 w-3" style={{ color: cfg.color }} />
                {cfg.label} <span className="font-mono tabular-nums">{categoryTotals[cat]}</span>
              </button>
            );
          })}
        </div>

        {sectorChips.length > 1 && (
          <div
            data-testid="layers-sector-filter"
            role="group"
            aria-label="Filter projectors by sector or zone"
            className="flex flex-wrap gap-1"
          >
            <span className="self-center text-[10px] text-[#A6ABB8]">Sektor:</span>
            <button
              type="button"
              data-testid="sector-filter-all"
              aria-pressed={sectorFilter === 'ALL'}
              onClick={() => setSectorFilter('ALL')}
              className={`min-h-[24px] rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                sectorFilter === 'ALL' ? 'bg-[#FF7849]/20 text-[#FF7849] ring-1 ring-[#FF7849]/50' : 'bg-[#1F222A] text-[#A6ABB8]'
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
                title={`${chip.label} (${chip.count})`}
                className={`min-h-[24px] max-w-[120px] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  sectorFilter === chip.key ? 'bg-[#FF7849]/20 text-[#FF7849] ring-1 ring-[#FF7849]/50' : 'bg-[#1F222A] text-[#A6ABB8]'
                }`}
              >
                {chip.label} ({chip.count})
              </button>
            ))}
          </div>
        )}

        {multiIds.length > 0 && (
          <div
            data-testid="layers-selection-bar"
            className="flex flex-wrap items-center gap-1 rounded-xl border border-[#C084FC]/40 bg-[#C084FC]/10 p-1.5"
          >
            <span className="mr-auto text-[11px] font-semibold text-[#E9D5FF]">{multiIds.length} dipilih</span>
            <button
              type="button"
              disabled={isSimulate}
              data-testid="layers-group-selected-btn"
              onClick={() => openGroupModal('folder')}
              className={chipBtn}
            >
              <FolderPlus aria-hidden className="h-3 w-3" /> Jadikan grup
            </button>
            <button
              type="button"
              disabled={isSimulate}
              data-testid="layers-projection-from-selection-btn"
              onClick={() => openGroupModal('screen')}
              className={chipBtn}
            >
              <Tv aria-hidden className="h-3 w-3 text-[#C084FC]" /> Projection Group
            </button>
            <button type="button" aria-label="Kosongkan pilihan" onClick={() => setMultiIds([])} className={iconBtn}>
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-1.5 py-1.5">
        {/* Worksheet tree */}
        <div
          ref={treeRef}
          role="tree"
          aria-label="Scene layers"
          aria-multiselectable="true"
          aria-activedescendant={visibleNodes[focusedIndex] ? `tree-node-${visibleNodes[focusedIndex]!.id}` : undefined}
          tabIndex={0}
          onKeyDown={onTreeKeyDown}
          data-testid="unified-tree-container"
          className="rounded-xl focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2EE6A6]"
        >
          {visibleNodes.length === 0 ? (
            <p className="px-3 py-3 text-center text-[11px] text-[#A6ABB8]">
              {tree.totalItems === 0
                ? 'Belum ada perangkat. Klik "+ Perangkat" untuk menambah dari katalog.'
                : 'Tidak ada item yang cocok dengan filter.'}
            </p>
          ) : (
            visibleNodes.map((n) => (
              <React.Fragment key={n.id}>
                {renderRow(n)}
                {n.type === 'group' && configGroupId === n.id && n.group && renderGroupConfig(n.group)}
              </React.Fragment>
            ))
          )}
        </div>
        <div
          data-testid="tree-root-drop"
          onDragOver={(e) => onDragOverTarget(e, null)}
          onDragLeave={() => setDropTarget((d) => (d?.id === '__root__' ? null : d))}
          onDrop={(e) => onDropTarget(e, null)}
          className={`mx-1 mt-1 rounded-lg border border-dashed px-2 py-1.5 text-center text-[10px] ${
            dropTarget?.id === '__root__' ? 'border-[#2EE6A6] text-[#2EE6A6]' : 'border-white/[0.08] text-[#A6ABB8]/70'
          }`}
        >
          Seret ke sini untuk keluar dari grup · Keyboard: M = pindah, Spasi = pilih
        </div>

        {/* Venue layers (extruded / imported meshes) */}
        <section
          data-testid="layers-venue-section"
          aria-label="Venue layers"
          className="mt-2 rounded-xl border border-white/[0.08] bg-[#0C0D10]/75"
        >
          <div className="flex items-center justify-between gap-1 px-1.5 py-1">
            <button
              type="button"
              aria-expanded={!collapsed.__venue}
              onClick={() => setCollapsed((c) => ({ ...c, __venue: !c.__venue }))}
              className="flex min-h-[24px] min-w-0 flex-1 items-center gap-1.5 text-left font-semibold"
            >
              {collapsed.__venue ? (
                <ChevronRight aria-hidden className="h-3.5 w-3.5 text-[#A6ABB8]" />
              ) : (
                <ChevronDown aria-hidden className="h-3.5 w-3.5 text-[#A6ABB8]" />
              )}
              <Box aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#C084FC]" />
              <span className="truncate">Venue · {project.venue.fileName}</span>
            </button>
            <span className="font-mono text-[10px] text-[#2EE6A6]">1:1 m</span>
          </div>
          {!collapsed.__venue && (
            <>
              <div
                data-testid="venue-semantic-badges"
                aria-label="Venue structural layer counts"
                className="flex flex-wrap gap-1 border-t border-white/[0.06] px-2 py-1.5 font-mono text-[9px]"
              >
                <span className="rounded-full bg-[#2EE6A6]/15 px-1.5 py-0.5 text-[#2EE6A6]">Receivers {venueCounts.receivers}</span>
                <span className="rounded-full bg-[#FACC15]/15 px-1.5 py-0.5 text-[#FACC15]">Pillars {venueCounts.occluders}</span>
                <span className="rounded-full bg-[#C084FC]/15 px-1.5 py-0.5 text-[#E9D5FF]">Trusses {venueCounts.trusses}</span>
                <span className="rounded-full bg-[#FB7185]/15 px-1.5 py-0.5 text-[#FB7185]">Soffits {venueCounts.soffits}</span>
              </div>
              <div className="space-y-px border-t border-white/[0.06] py-1">
                {venueLayers.length === 0 && (
                  <p className="px-3 py-1 text-[11px] text-[#A6ABB8]">Tidak ada mesh venue aktif.</p>
                )}
                {venueLayers.map((l) => (
                  <div
                    key={l.id}
                    data-testid={`layer-row-${l.id}`}
                    className={`mx-1 flex min-h-[28px] items-center gap-1 rounded-lg px-1.5 ${
                      selectedId === l.id ? 'bg-[#FF7849]/18 text-[#FF7849]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(l.id)}
                      title={`${l.name} (${l.triangleCount} tris)`}
                      className={`min-h-[24px] min-w-0 flex-1 truncate text-left text-[11px] ${l.visible ? '' : 'text-[#A6ABB8]/60'}`}
                    >
                      {l.name}
                    </button>
                    {onSetLayerRole && (
                      <select
                        aria-label={`${l.name} layer role`}
                        data-testid={`layer-role-${l.id}`}
                        disabled={isSimulate}
                        value={l.role}
                        onChange={(e) => onSetLayerRole(l.id, e.target.value as LayerRole)}
                        className="min-h-[24px] rounded-lg border border-white/[0.1] bg-[#1F222A] px-1 text-[9px] uppercase text-[#F5F6FA] disabled:opacity-40"
                      >
                        <option value="receiver">receiver</option>
                        <option value="truss">truss</option>
                        <option value="occluder">occluder</option>
                        <option value="excluded">exclude</option>
                      </select>
                    )}
                    {onIsolateLayer && (
                      <button
                        type="button"
                        aria-label={`Isolate ${l.name}`}
                        aria-pressed={Boolean(l.isolated)}
                        data-testid={`layer-isolate-${l.id}`}
                        onClick={() => onIsolateLayer(l.isolated ? null : l.id)}
                        className={`${iconBtn} ${l.isolated ? 'bg-[#2EE6A6]/20 text-[#2EE6A6]' : ''}`}
                      >
                        <Crosshair className="h-3 w-3" />
                      </button>
                    )}
                    {onToggleLayer && (
                      <button
                        type="button"
                        aria-label={`Toggle ${l.name} visibility`}
                        aria-pressed={!l.visible}
                        data-testid={`layer-visibility-${l.id}`}
                        onClick={() => onToggleLayer(l.id, !l.visible)}
                        className={iconBtn}
                      >
                        {l.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3 text-[#A6ABB8]/50" />}
                      </button>
                    )}
                    {onDeleteLayer && (
                      <button
                        type="button"
                        disabled={isSimulate}
                        data-testid={`delete-layer-${l.id}`}
                        aria-label={`Delete ${l.name} 3D object`}
                        title="Hapus objek 3D (bisa di-undo / dipulihkan)"
                        onClick={() => onDeleteLayer(l.id)}
                        className={`${iconBtn} hover:bg-[#FB7185]/20 hover:text-[#FB7185]`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {deletedLayers.length > 0 && (
                <div data-testid="layers-deleted-section" className="border-t border-white/[0.06] px-2 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-[#A6ABB8]">
                    <button
                      type="button"
                      aria-expanded={!collapsed.__deleted}
                      onClick={() => setCollapsed((c) => ({ ...c, __deleted: !c.__deleted }))}
                      className="flex min-h-[24px] items-center gap-1 hover:text-[#F5F6FA]"
                    >
                      {collapsed.__deleted ? <ChevronRight aria-hidden className="h-3 w-3" /> : <ChevronDown aria-hidden className="h-3 w-3" />}
                      Sampah · objek 3D dihapus ({deletedLayers.length})
                    </button>
                    {onRestoreAllLayers && (
                      <button
                        type="button"
                        disabled={isSimulate}
                        data-testid="restore-all-layers-btn"
                        onClick={onRestoreAllLayers}
                        className="min-h-[24px] rounded-full bg-[#1F222A] px-2 py-0.5 text-[10px] text-[#2EE6A6] hover:bg-white/[0.1] disabled:opacity-40"
                      >
                        Restore All
                      </button>
                    )}
                  </div>
                  {!collapsed.__deleted && (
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
                              className="inline-flex min-h-[24px] items-center gap-1 rounded-full bg-[#1F222A] px-2 py-0.5 text-[10px] text-[#2EE6A6] hover:bg-white/[0.1] disabled:opacity-40"
                            >
                              <RotateCcw aria-hidden className="h-2.5 w-2.5" /> Restore
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {toast && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          data-testid="layers-toast"
          className={`m-2 flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] ${
            toast.tone === 'error'
              ? 'border-[#FB7185]/50 bg-[#FB7185]/12 text-[#FB7185]'
              : 'border-white/[0.1] bg-[#1F222A] text-[#F5F6FA]'
          }`}
        >
          <span className="flex-1">{toast.text}</span>
          {toast.undo && onUndo && (
            <button
              type="button"
              data-testid="layers-undo-btn"
              onClick={() => {
                onUndo();
                setToast(null);
              }}
              className="min-h-[24px] rounded-full bg-[#FF7849] px-2 text-[10px] font-semibold text-[#0C0D10]"
            >
              Urungkan
            </button>
          )}
          <button type="button" aria-label="Tutup pesan" onClick={() => setToast(null)} className={iconBtn}>
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Context menu (portal: the glass aside is a containing block for fixed elements) */}
      {ctxMenu && (ctxTarget || ctxGroup) && createPortal(
        <div
          data-testid="projector-context-menu"
          role="menu"
          aria-label={`Aksi untuk ${ctxTarget?.name ?? ctxGroup?.name}`}
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - 280) }}
          className="fixed z-50 w-48 rounded-2xl border border-white/[0.1] bg-[#15171C]/98 py-1.5 text-xs text-[#F5F6FA] shadow-2xl backdrop-blur-xl"
          onMouseLeave={closeMenu}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              closeMenu();
            }
          }}
        >
          <button
            type="button"
            role="menuitem"
            autoFocus
            disabled={isSimulate}
            onClick={() => {
              startRename(ctxMenu.id, ctxTarget?.name ?? ctxGroup!.name);
              closeMenu();
            }}
            className={menuItemCls}
          >
            <span>Rename</span>
            <span className="font-mono text-[10px] text-[#A6ABB8]">F2</span>
          </button>
          {ctxTarget && onDuplicateItems && (
            <button
              type="button"
              role="menuitem"
              disabled={isSimulate}
              onClick={() => {
                onDuplicateItems([ctxTarget.id]);
                closeMenu();
              }}
              className={menuItemCls}
            >
              Duplicate
            </button>
          )}
          {ctxTarget?.kind === 'projector' && onUpdateProjector && (
            <button
              type="button"
              role="menuitem"
              disabled={isSimulate}
              onClick={() => {
                onUpdateProjector({ id: ctxTarget.id, power: !ctxTarget.power });
                closeMenu();
              }}
              className={menuItemCls}
            >
              {ctxTarget.power ? 'Power Off' : 'Power On'}
            </button>
          )}
          {ctxTarget && onSetItemFlags && (
            <>
              <button
                type="button"
                role="menuitem"
                disabled={isSimulate}
                data-testid="scene-item-menu-lock"
                onClick={() => {
                  onSetItemFlags([ctxTarget.id], { locked: !ctxTarget.locked });
                  closeMenu();
                }}
                className={menuItemCls}
              >
                {ctxTarget.locked ? 'Unlock' : 'Lock'}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isSimulate}
                data-testid="scene-item-menu-visibility"
                onClick={() => {
                  onSetItemFlags([ctxTarget.id], { hidden: !ctxTarget.hidden });
                  closeMenu();
                }}
                className={menuItemCls}
              >
                {ctxTarget.hidden ? 'Show' : 'Hide'}
              </button>
            </>
          )}
          {ctxGroup && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setConfigGroupId(ctxGroup.id);
                  closeMenu();
                }}
                className={menuItemCls}
              >
                Atur grup…
              </button>
              {!isProjectionGroup(ctxGroup) && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSimulate}
                  data-testid="group-menu-add-subgroup"
                  onClick={() => {
                    setFolderName('');
                    setFolderModal({ parentId: ctxGroup.id });
                    closeMenu();
                  }}
                  className={menuItemCls}
                >
                  + Sub-grup di sini
                </button>
              )}
            </>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={isSimulate}
            data-testid="scene-item-menu-move"
            onClick={() => {
              setMoveModal({ id: ctxMenu.id, type: ctxMenu.type, name: ctxTarget?.name ?? ctxGroup!.name });
              setMoveTarget(ctxTarget ? ctxTarget.groupId : (ctxGroup!.parentId ?? ''));
              setMoveError(null);
              closeMenu();
            }}
            className={menuItemCls}
          >
            <span>Pindah ke…</span>
            <span className="font-mono text-[10px] text-[#A6ABB8]">M</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={isSimulate}
            data-testid="scene-item-menu-delete"
            onClick={() => {
              if (ctxTarget) deleteItem(ctxTarget.id);
              else requestDeleteGroup(ctxGroup!.id);
              closeMenu();
            }}
            className={`${menuItemCls} text-[#FB7185] hover:bg-[#FB7185]/15`}
          >
            {ctxGroup ? 'Hapus grup…' : 'Delete'}
          </button>
        </div>,
        document.body,
      )}

      <AddEquipmentPopover
        open={addEquipmentOpen}
        onClose={() => setAddEquipmentOpen(false)}
        onAddProjector={(specId) => onOpenAddProjector?.(specId)}
        onAddFixture={(pick) => {
          if (onAddCatalogFixture) onAddCatalogFixture(pick);
          else onAddQuickFixture?.(pick.kind);
        }}
        onAddLedWall={(specId, name) => onAddLedWall?.(specId, name)}
        onAddControlDevice={(dev) => onAddControlDevice?.(dev)}
      />

      {/* New (nested) general group */}
      {folderModal && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="new-folder-title" className={dialogShell}>
            <h3 id="new-folder-title" className="mb-1 text-sm font-semibold">
              Buat grup
            </h3>
            <p className="mb-3 text-[11px] text-[#A6ABB8]">Grup umum boleh berisi item dari kategori mana pun dan bisa bersarang.</p>
            <label className="mb-2 block text-[11px] text-[#A6ABB8]">
              Nama
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="Nama Folder (mis. Rig Lampu A)"
                className={`${inputCls} mt-0.5`}
                autoFocus
              />
            </label>
            <label className="mb-4 block text-[11px] text-[#A6ABB8]">
              Di dalam
              <select
                aria-label="Induk grup"
                data-testid="new-folder-parent"
                value={folderModal.parentId}
                onChange={(e) => setFolderModal({ parentId: e.target.value })}
                className={`${inputCls} mt-0.5`}
              >
                <option value="">(Akar Scene)</option>
                {project.groups
                  .filter((g) => !isProjectionGroup(g))
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFolderModal(null)} className={ghostBtn}>
                Batal
              </button>
              <button
                type="button"
                data-testid="confirm-create-folder-btn"
                disabled={!folderName.trim()}
                onClick={() => {
                  const name = folderName.trim();
                  if (onCreateFolder) onCreateFolder(name, folderModal.parentId || undefined);
                  else onCreateEmptyGroup(name);
                  setFolderModal(null);
                }}
                className={primaryBtn}
              >
                Buat Folder
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Group from selection / new Projection Group */}
      {groupModal && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="new-group-title" className={dialogShell}>
            <h3 id="new-group-title" className="mb-1 text-sm font-semibold">
              {groupModal.role === 'screen' ? 'Buat Projection Group' : 'Jadikan grup'}
            </h3>
            <p className="mb-3 text-[11px] text-[#A6ABB8]">
              {groupModal.role === 'screen'
                ? `Projection Group hanya berisi proyektor (blend & media bersama). ${multiIds.length} item dipilih.`
                : `${multiIds.length} item dipilih akan masuk grup umum baru.`}
            </p>
            {groupModal.role === 'screen' && selectedNonProjectors.length > 0 && (
              <p
                role="alert"
                data-testid="projection-group-reject"
                className="mb-3 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 p-2 text-[11px] text-[#FB7185]"
              >
                Projection Group hanya untuk proyektor.{' '}
                {selectedNonProjectors.map((id) => findSceneItem(project, id)?.name ?? groupById.get(id)?.name ?? id).join(', ')} bukan
                proyektor — hapus centangnya, atau pilih "Jadikan grup".
              </p>
            )}
            <label className="mb-2 block text-[11px] text-[#A6ABB8]">
              Nama
              <input
                type="text"
                data-testid="layers-new-group-name"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Nama Layar (mis. Dinding Utama)"
                className={`${inputCls} mt-0.5`}
                autoFocus
              />
            </label>
            {groupModal.role === 'screen' && (
              <label className="mb-2 block text-[11px] text-[#A6ABB8]">
                Orientasi
                <select
                  aria-label="Group orientation"
                  value={groupOrientation}
                  onChange={(e) => setGroupOrientation(e.target.value as ScreenGroup['orientation'])}
                  className={`${inputCls} mt-0.5`}
                >
                  {ORIENTATIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="mb-3 flex items-center gap-1">
              <span className="mr-1 text-[11px] text-[#A6ABB8]">Warna</span>
              {GROUP_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={groupColor === c}
                  onClick={() => setGroupColor(c)}
                  className={`h-6 w-6 rounded-full ${groupColor === c ? 'ring-2 ring-[#F5F6FA]' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            {groupModal.role === 'screen' && (
              <p className="mb-3 text-[10px] text-[#A6ABB8]">
                Soft-edge blending mulai <strong className="text-[#F5F6FA]">OFF</strong> — aktifkan di "Atur grup".
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGroupModal(null)} className={ghostBtn}>
                Batal
              </button>
              <button
                type="button"
                data-testid="layers-confirm-group-btn"
                disabled={groupModal.role === 'screen' && selectedNonProjectors.length > 0}
                onClick={confirmGroup}
                className={primaryBtn}
              >
                {groupModal.role === 'screen' ? 'Buat Layar' : 'Buat Grup'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Move dialog (keyboard alternative to drag & drop) */}
      {moveModal && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="move-title" className={dialogShell}>
            <h3 id="move-title" className="mb-2 text-sm font-semibold">
              Pindahkan "{moveModal.name}"
            </h3>
            {moveError && (
              <p role="alert" className="mb-3 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 p-2 text-[11px] text-[#FB7185]">
                {moveError}
              </p>
            )}
            <label className="mb-4 block text-[11px] text-[#A6ABB8]">
              Tujuan
              <select
                aria-label="Grup tujuan"
                data-testid="move-target-select"
                value={moveTarget}
                onChange={(e) => {
                  setMoveTarget(e.target.value);
                  setMoveError(null);
                }}
                className={`${inputCls} mt-0.5`}
              >
                <option value="">(Akar Scene — tanpa grup)</option>
                {project.groups
                  .filter((g) => g.id !== moveModal.id)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} [{isProjectionGroup(g) ? 'Projection Group' : 'Grup'}]
                    </option>
                  ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveModal(null)} className={ghostBtn}>
                Batal
              </button>
              <button
                type="button"
                data-testid="confirm-move-btn"
                onClick={() => {
                  const v = validateMoveToGroup(project, moveModal.id, moveModal.type, moveTarget || null);
                  if (!v.ok) {
                    setMoveError(v.error ?? 'Tidak bisa dipindahkan.');
                    return;
                  }
                  moveNode(moveModal, moveTarget || null);
                  setMoveModal(null);
                }}
                className={primaryBtn}
              >
                <ArrowRight aria-hidden className="mr-1 inline h-3 w-3" />
                Simpan Perpindahan
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Group delete confirmation */}
      {confirmDeleteGroup && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="del-group-title" aria-describedby="del-group-desc" className={dialogShell}>
            <h3 id="del-group-title" className="mb-1 text-sm font-semibold">
              Hapus grup "{confirmDeleteGroup.name}"?
            </h3>
            <p id="del-group-desc" className="mb-4 text-[11px] text-[#A6ABB8]">
              Perangkat dan sub-grup di dalamnya <strong className="text-[#F5F6FA]">tidak dihapus</strong>; semuanya pindah ke{' '}
              {parentLabel(confirmDeleteGroup)}. Bisa di-undo (Ctrl+Z).
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setConfirmDeleteGroup(null)} className={ghostBtn}>
                Batal
              </button>
              <button
                type="button"
                data-testid="confirm-delete-group-btn"
                onClick={() => {
                  onDeleteGroup(confirmDeleteGroup.id);
                  flash(`Grup "${confirmDeleteGroup.name}" dihapus.`, 'info', Boolean(onUndo));
                  setConfirmDeleteGroup(null);
                }}
                className="min-h-[28px] rounded-xl bg-[#FB7185] px-3 py-1.5 text-xs font-semibold text-[#0C0D10] hover:bg-[#fda4af]"
              >
                Hapus grup
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </aside>
  );
};
