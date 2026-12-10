import React, { useEffect, useState } from 'react';
import { OutputMappingPreview } from './OutputMappingPreview';
import {
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  FolderPlus,
  ListVideo,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
} from 'lucide-react';
import {
  findMissingMediaGroups,
  isIndependentProjector,
  measureHead,
  normalizePlayDockStep,
  parseMediaLibraryRef,
  reorderSequenceItems,
  solveGroupSeams,
  toMediaLibraryRef,
  type CornerPinWarp,
  type MediaSequence,
  type MediaSequenceItem,
  type MediaTransform,
  type PlayDockStep,
  type PolygonMask,
  type ProjectorHead,
  type QcAuditReport,
  type ScreenGroup,
  type SoftEdgeCurve,
  type VeldLuxProject,
} from '@veldlux/core';
import { BUILT_IN_MEDIA_LIBRARY } from '../lib/calibrationCanvas';
import { listMediaAssets, saveMediaAsset, type MediaAssetMeta } from '../lib/mediaLibrary';
import {
  getMediaLoadErrorInfo,
  getVideoTransport,
  isMediaAssetMissing,
  retryMediaLoad,
  seekVideoUrl,
  toggleVideoUrl,
} from '../lib/videoTexture';

interface PlayDockProps {
  project: VeldLuxProject;
  qc: QcAuditReport;
  selectedId: string | null;
  expanded: boolean;
  onToggleExpand: () => void;
  heightPx?: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onSelectHead: (id: string) => void;
  onStep: (step: PlayDockStep) => void;
  onDetectSurfaces: () => void;
  onUpdateGroup: (grp: ScreenGroup) => void;
  onGroupBlend: (groupId: string, enabled: boolean, curve: SoftEdgeCurve) => void;
  onSetGroupMedia: (
    groupId: string,
    mediaMode: ScreenGroup['mediaMode'],
    mediaUrl?: string,
    mediaName?: string,
    fitMode?: ScreenGroup['fitMode'],
    mediaKind?: ScreenGroup['mediaKind'],
  ) => void;
  onSetProjectorMedia?: (
    projectorId: string,
    mediaMode: NonNullable<ProjectorHead['mediaMode']>,
    mediaUrl?: string,
    mediaName?: string,
    fitMode?: ProjectorHead['fitMode'],
    mediaKind?: ProjectorHead['mediaKind'],
  ) => void;
  onSetProjectorMediaTransform?: (
    projectorId: string,
    transform: Partial<MediaTransform> | null,
  ) => void;
  onSetGroupMediaTransform?: (
    groupId: string,
    transform: Partial<MediaTransform> | null,
  ) => void;
  onSetProjectorMediaSequence?: (
    projectorId: string,
    sequence: MediaSequence | undefined,
  ) => void;
  onSetGroupMediaSequence?: (
    groupId: string,
    sequence: MediaSequence | undefined,
  ) => void;
  onStepMediaSequence?: (
    targetKind: 'projector' | 'group',
    targetId: string,
    opts?: { index?: number; delta?: 1 | -1 },
  ) => void;
  onReorderCues?: (fromIndex: number, toIndex: number) => void;
  cueSequencePlaying?: boolean;
  cueSequenceLoop?: boolean;
  onToggleCueSequence?: () => void;
  onToggleCueLoop?: () => void;
  onOpenAddProjector?: () => void;
  onOpenPlacementTool?: () => void;
  onOpenFeasibilityPlanner?: () => void;
  onOpenLensView?: (head: ProjectorHead) => void;
  onImport3DFile?: (file: File) => void;
  onFitCamera?: () => void;
  onCreateGroupFromSelection?: (
    name: string,
    ids: string[],
    orientation?: ScreenGroup['orientation'],
    color?: string,
  ) => void;
  onAddGroupMembers?: (groupId: string, projectorIds: string[]) => void;
  onRemoveGroupMembers?: (groupId: string, projectorIds: string[]) => void;
  onReorderGroupMembers?: (groupId: string, orderedProjectorIds: string[]) => void;
  onUngroupProjectors?: (projectorIds: string[]) => void;
  onDeleteGroup?: (groupId: string) => void;
  onNotify?: (msg: string) => void;
  onUpdateWarpAndMasks: (id: string, cornerPin?: CornerPinWarp, masks?: PolygonMask[]) => void;
  onApplyAllShowArt: () => void;
  walkthroughProgress: number;
  onWalkthroughProgress: (v: number) => void;
  onCaptureCue?: (name: string, fadeSec: number, holdSec?: number) => void;
  onTriggerCue?: (id: string) => void;
  onDeleteCue?: (id: string) => void;
}

const MediaSequenceBar: React.FC<{
  ownerKind: 'projector' | 'group';
  ownerId: string;
  sequence?: MediaSequence;
  isSimulate: boolean;
  currentMedia: Omit<MediaSequenceItem, 'id' | 'durationSec'>;
  onSetSequence?: (ownerId: string, seq: MediaSequence | undefined) => void;
  onStepSequence?: (
    targetKind: 'projector' | 'group',
    targetId: string,
    opts?: { index?: number; delta?: 1 | -1 },
  ) => void;
}> = ({
  ownerKind,
  ownerId,
  sequence,
  isSimulate,
  currentMedia,
  onSetSequence,
  onStepSequence,
}) => {
  const items = sequence?.items ?? [];
  const activeIdx = sequence?.activeIndex ?? 0;

  const updateSeq = (nextItems: MediaSequenceItem[], patch?: Partial<MediaSequence>) => {
    if (nextItems.length === 0) {
      onSetSequence?.(ownerId, undefined);
      return;
    }
    onSetSequence?.(ownerId, {
      items: nextItems,
      loop: patch?.loop ?? sequence?.loop ?? true,
      autoPlay: patch?.autoPlay ?? sequence?.autoPlay ?? false,
      activeIndex: Math.min(
        Math.max(0, patch?.activeIndex ?? activeIdx),
        nextItems.length - 1,
      ),
    });
  };

  const addCurrentItem = () => {
    const item: MediaSequenceItem = {
      id: `seq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      ...currentMedia,
      durationSec: 6,
    };
    const next = [...items, item];
    updateSeq(next, { activeIndex: items.length === 0 ? 0 : activeIdx });
  };

  return (
    <div
      data-testid={`seq-panel-${ownerKind}-${ownerId}`}
      className="mt-2 rounded border border-slate-800/80 bg-[#060910] p-1.5 text-[10px]"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 font-semibold text-slate-300">
          <ListVideo className="h-3 w-3 text-cyan-400" />
          Sequence ({items.length})
        </span>
        <div className="flex items-center gap-1">
          {items.length > 0 && (
            <>
              <button
                type="button"
                data-testid={`seq-prev-${ownerId}`}
                onClick={() => onStepSequence?.(ownerKind, ownerId, { delta: -1 })}
                aria-label="Previous sequence item"
                className="rounded bg-slate-800 p-0.5 text-slate-200 hover:bg-slate-700"
              >
                <SkipBack className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                data-testid={`seq-play-${ownerId}`}
                disabled={isSimulate}
                onClick={() => updateSeq(items, { autoPlay: !(sequence?.autoPlay ?? false) })}
                className={`rounded px-1.5 py-0.5 text-[9px] font-semibold disabled:opacity-40 ${
                  sequence?.autoPlay
                    ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-500/40'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {sequence?.autoPlay ? 'Pause' : 'Play Seq'}
              </button>
              <button
                type="button"
                data-testid={`seq-next-${ownerId}`}
                onClick={() => onStepSequence?.(ownerKind, ownerId, { delta: 1 })}
                aria-label="Next sequence item"
                className="rounded bg-slate-800 p-0.5 text-slate-200 hover:bg-slate-700"
              >
                <SkipForward className="h-2.5 w-2.5" />
              </button>
              <label className="flex cursor-pointer items-center gap-0.5 text-[9px] text-slate-400">
                <input
                  type="checkbox"
                  disabled={isSimulate}
                  checked={sequence?.loop !== false}
                  onChange={(e) => updateSeq(items, { loop: e.target.checked })}
                  className="accent-cyan-400"
                />
                Loop
              </label>
            </>
          )}
          <button
            type="button"
            disabled={isSimulate}
            data-testid={`seq-add-${ownerId}`}
            onClick={addCurrentItem}
            className="rounded bg-cyan-600/25 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-600/35 disabled:opacity-40"
            title="Tambahkan media aktif saat ini ke dalam sequence"
          >
            + Add Current
          </button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="mt-1.5 space-y-1">
          {items.map((it, idx) => {
            const active = idx === activeIdx;
            return (
              <div
                key={it.id}
                data-testid={`seq-item-${ownerId}-${idx}`}
                className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${
                  active ? 'bg-cyan-500/15 text-cyan-100 ring-1 ring-cyan-500/30' : 'bg-slate-900/70 text-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onStepSequence?.(ownerKind, ownerId, { index: idx })}
                  className="min-w-0 flex-1 truncate text-left font-mono text-[9px] hover:underline"
                >
                  {idx + 1}. {it.mediaName}
                </button>
                <input
                  type="number"
                  min={0.5}
                  max={3600}
                  step={0.5}
                  disabled={isSimulate}
                  aria-label={`Duration seconds item ${idx + 1}`}
                  value={it.durationSec}
                  onChange={(e) => {
                    const d = Math.max(0.5, Number(e.target.value) || 1);
                    updateSeq(items.map((x, j) => (j === idx ? { ...x, durationSec: d } : x)));
                  }}
                  className="w-11 rounded border border-slate-700 bg-[#0d121b] px-1 py-0.5 font-mono text-[9px] text-white"
                />
                <span className="text-[8px] text-slate-500">s</span>
                <button
                  type="button"
                  disabled={isSimulate || idx === 0}
                  onClick={() =>
                    updateSeq(reorderSequenceItems(items, idx, idx - 1), {
                      activeIndex: active ? idx - 1 : activeIdx,
                    })
                  }
                  aria-label={`Move sequence item ${idx + 1} up`}
                  className="rounded p-0.5 text-slate-400 hover:text-white disabled:opacity-30"
                >
                  <ArrowUp className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  disabled={isSimulate || idx === items.length - 1}
                  onClick={() =>
                    updateSeq(reorderSequenceItems(items, idx, idx + 1), {
                      activeIndex: active ? idx + 1 : activeIdx,
                    })
                  }
                  aria-label={`Move sequence item ${idx + 1} down`}
                  className="rounded p-0.5 text-slate-400 hover:text-white disabled:opacity-30"
                >
                  <ArrowDown className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  disabled={isSimulate}
                  onClick={() => updateSeq(items.filter((_, j) => j !== idx))}
                  aria-label={`Remove sequence item ${idx + 1}`}
                  className="rounded p-0.5 text-slate-400 hover:text-rose-300 disabled:opacity-30"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const STEPS: Array<{
  id: 'venue' | 'projectors' | 'mapping' | 'refine' | 'groups' | 'show';
  num: number;
  label: string;
}> = [
  { id: 'venue', num: 1, label: 'Venue' },
  { id: 'projectors', num: 2, label: 'Projectors' },
  { id: 'mapping', num: 3, label: 'Mapping' },
  { id: 'refine', num: 4, label: 'Refine' },
  { id: 'groups', num: 5, label: 'Groups (Opt)' },
  { id: 'show', num: 6, label: 'Show & Walk' },
];

export const PlayDock: React.FC<PlayDockProps> = ({
  project,
  qc,
  selectedId,
  expanded,
  onToggleExpand,
  heightPx,
  collapsed = false,
  onToggleCollapse,
  onSelectHead,
  onStep,
  onDetectSurfaces,
  onUpdateGroup,
  onGroupBlend,
  onSetGroupMedia,
  onSetProjectorMedia,
  onSetProjectorMediaTransform,
  onSetGroupMediaTransform,
  onSetProjectorMediaSequence,
  onSetGroupMediaSequence,
  onStepMediaSequence,
  onReorderCues,
  cueSequencePlaying = false,
  cueSequenceLoop = true,
  onToggleCueSequence,
  onToggleCueLoop,
  onOpenAddProjector,
  onOpenPlacementTool,
  onOpenFeasibilityPlanner,
  onOpenLensView,
  onImport3DFile,
  onFitCamera,
  onCreateGroupFromSelection,
  onAddGroupMembers,
  onRemoveGroupMembers,
  onReorderGroupMembers,
  onUngroupProjectors,
  onDeleteGroup,
  onNotify,
  onUpdateWarpAndMasks,
  onApplyAllShowArt,
  walkthroughProgress,
  onWalkthroughProgress,
  onCaptureCue,
  onTriggerCue,
  onDeleteCue,
}) => {
  const [playingShow, setPlayingShow] = useState(false);
  const [cueFadeSec, setCueFadeSec] = useState(1.5);
  const [cueHoldSec, setCueHoldSec] = useState(5);
  const [dragCorner, setDragCorner] = useState<'nw' | 'ne' | 'se' | 'sw' | null>(null);
  const [dragMaskVertex, setDragMaskVertex] = useState<{ maskId: string; idx: number } | null>(null);
  const [libraryAssets, setLibraryAssets] = useState<MediaAssetMeta[]>([]);
  const [uploadingGroupId, setUploadingGroupId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [, setTransportTick] = useState(0);
  const [groupDraftIds, setGroupDraftIds] = useState<string[]>([]);
  const [groupDraftName, setGroupDraftName] = useState('');

  const normalizedStep = normalizePlayDockStep(project.activeStep);
  const isSimulate = project.workspaceMode === 'simulate';
  const independentHeads = project.projectors.filter((p) =>
    isIndependentProjector(p, project.groups),
  );

  const hasVideoSource =
    normalizedStep === 'mapping' &&
    (project.groups.some((g) => g.mediaMode === 'custom-media' && g.mediaKind === 'video' && !!g.mediaUrl) ||
      project.projectors.some((p) => p.mediaMode === 'custom-media' && p.mediaKind === 'video' && !!p.customMediaUrl));

  useEffect(() => {
    if (!hasVideoSource) return;
    const id = window.setInterval(() => setTransportTick((t) => t + 1), 250);
    return () => window.clearInterval(id);
  }, [hasVideoSource]);

  useEffect(() => {
    if (normalizedStep !== 'mapping') return;
    let cancelled = false;
    listMediaAssets()
      .then((list) => {
        if (!cancelled) setLibraryAssets(list);
      })
      .catch(() => {
        if (!cancelled) setLibraryAssets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [normalizedStep, project.id]);

  const missingGroupIds = new Set(
    findMissingMediaGroups(project, new Set(libraryAssets.map((a) => a.id))).map((m) => m.groupId),
  );

  // Solve seams across ALL explicit ScreenGroups (walls + floor!)
  const allSeams = project.groups.flatMap((g) =>
    solveGroupSeams(g, project.projectors, project.venue),
  );
  const healthyCount = allSeams.filter((s) => s.status === 'healthy').length;

  useEffect(() => {
    if (!playingShow) return;
    const id = window.setInterval(() => {
      onWalkthroughProgress(walkthroughProgress >= 0.995 ? 0 : walkthroughProgress + 0.004);
    }, 50);
    return () => window.clearInterval(id);
  }, [playingShow, walkthroughProgress, onWalkthroughProgress]);

  const activeHead: ProjectorHead | undefined =
    project.projectors.find((p) => p.id === selectedId) ?? project.projectors[0];

  const handleCornerPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((!dragCorner && !dragMaskVertex) || !activeHead) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, Math.round(((e.clientX - rect.left) / rect.width) * 100) / 100));
    const v = Math.max(
      0,
      Math.min(1, Math.round((1 - (e.clientY - rect.top) / rect.height) * 100) / 100),
    );
    if (dragMaskVertex) {
      const nextMasks = activeHead.masks.map((m) =>
        m.id === dragMaskVertex.maskId
          ? {
              ...m,
              points: m.points.map((pt, idx) => (idx === dragMaskVertex.idx ? { u, v } : pt)),
            }
          : m,
      );
      onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, nextMasks);
      return;
    }
    if (!dragCorner) return;
    const base: CornerPinWarp = activeHead.cornerPin ?? {
      enabled: true,
      nw: { u: 0, v: 1 },
      ne: { u: 1, v: 1 },
      se: { u: 1, v: 0 },
      sw: { u: 0, v: 0 },
    };
    onUpdateWarpAndMasks(activeHead.id, {
      ...base,
      enabled: true,
      [dragCorner]: { u, v },
    });
  };

  const dockStyle = collapsed
    ? { height: '38px' }
    : heightPx
      ? { height: `${expanded ? Math.min(460, heightPx + 96) : heightPx}px` }
      : undefined;

  return (
    <section
      aria-label="Play Dock mapping pipeline"
      style={dockStyle}
      className={`flex shrink-0 flex-col border-t border-slate-800 bg-[#0d121b] text-xs transition-all ${
        !dockStyle ? (expanded ? 'h-72' : 'h-48') : ''
      }`}
    >
      {/* 6-Step Header Bar */}
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <nav aria-label="Projection mapping workflow" className="flex items-center gap-1 overflow-x-auto">
          {STEPS.map((s) => {
            const active = normalizedStep === s.id;
            return (
              <button
                key={s.id}
                type="button"
                data-testid={`playdock-step-${s.id}`}
                onClick={() => onStep(s.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <span className="font-mono text-[10px] opacity-75">{s.num}</span>
                <span>{s.label}</span>
                <Check className="h-3 w-3 text-emerald-400/80" />
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-3 text-[11px] text-slate-300">
          <span>
            Heads: <strong className="font-mono text-cyan-300">{project.projectors.length}</strong>
            {project.groups.length > 0 && (
              <>
                {' '}· Seams{' '}
                <strong className="font-mono text-emerald-300">
                  {healthyCount}/{allSeams.length}
                </strong>
              </>
            )}
          </span>
          <span>
            Floor: <strong className="font-mono text-cyan-300">{qc.floorCoveragePct}%</strong>
          </span>
          <button
            type="button"
            onClick={onDetectSurfaces}
            className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh Optics
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={expanded ? 'Collapse Play Dock' : 'Expand Play Dock'}
            title="Toggle Play Dock height (Shift+`)"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              data-testid="toggle-dock-panel"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Show Play Dock content' : 'Hide Play Dock content'}
              title={collapsed ? 'Expand Play Dock' : 'Collapse Play Dock'}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Stage-Specific Body */}
      {!collapsed && (
      <div className="flex flex-1 items-stretch gap-3 overflow-x-auto px-3 py-2">
        {/* ====================================================================
         * STEP 1: VENUE (3D Model Import, 1:1 Scale & Fit)
         * ================================================================== */}
        {normalizedStep === 'venue' && (
          <div className="flex w-full items-center justify-between gap-4 rounded-md border border-slate-800 bg-[#090d14] p-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Box className="h-4 w-4 text-violet-400" />
                <span>{project.venue.name}</span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  {project.venue.scaleFactor}× ({project.venue.sourceUnit} → m)
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Footprint {(project.venue.bounds.max.x - project.venue.bounds.min.x).toFixed(1)}×
                {(project.venue.bounds.max.z - project.venue.bounds.min.z).toFixed(1)} m · Height{' '}
                {(project.venue.bounds.max.y - project.venue.bounds.min.y).toFixed(1)} m · Layers{' '}
                {project.venue.layers.length} · Trusses {project.venue.trusses.length}
              </p>
              <p className="text-[10px] text-slate-500">
                Drag and drop `.fbx`, `.glb`, `.gltf`, `.obj`, or `.dxf` onto the 3D viewport anytime.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {onImport3DFile && (
                <label
                  aria-disabled={isSimulate}
                  className={`inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-200 ${
                    isSimulate
                      ? 'cursor-not-allowed opacity-40'
                      : 'cursor-pointer hover:bg-cyan-500/25'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import 3D / DXF
                  <input
                    type="file"
                    accept=".fbx,.glb,.gltf,.obj,.dxf,.dwg"
                    disabled={isSimulate}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f && !isSimulate) onImport3DFile(f);
                    }}
                  />
                </label>
              )}
              {onFitCamera && (
                <button
                  type="button"
                  onClick={onFitCamera}
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:border-cyan-500/40"
                >
                  Fit Camera
                </button>
              )}
              {onOpenFeasibilityPlanner && (
                <button
                  type="button"
                  data-testid="playdock-feasibility-btn"
                  onClick={onOpenFeasibilityPlanner}
                  className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/25"
                >
                  Partisi & Hitung Proyektor
                </button>
              )}
              {onOpenAddProjector && (
                <button
                  type="button"
                  disabled={isSimulate}
                  onClick={onOpenAddProjector}
                  className="rounded-md bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                >
                  Next: Add Projectors →
                </button>
              )}
            </div>
          </div>
        )}

        {/* ====================================================================
         * STEP 2: PROJECTORS (Independent-First Roster & Quick Add)
         * ================================================================== */}
        {normalizedStep === 'projectors' && (
          <div className="w-full space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-300">
                Active Projectors: <strong className="text-white">{project.projectors.length}</strong>{' '}
                ({independentHeads.length} independent · {project.groups.length} groups)
              </div>
              <div className="flex items-center gap-1.5">
                {onOpenAddProjector && (
                  <button
                    type="button"
                    disabled={isSimulate}
                    onClick={onOpenAddProjector}
                    className="inline-flex items-center gap-1 rounded bg-cyan-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Projector
                  </button>
                )}
                {onOpenPlacementTool && (
                  <button
                    type="button"
                    disabled={isSimulate}
                    onClick={onOpenPlacementTool}
                    className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/40 disabled:opacity-40"
                  >
                    + Array Solver
                  </button>
                )}
                {onOpenFeasibilityPlanner && (
                  <button
                    type="button"
                    onClick={onOpenFeasibilityPlanner}
                    className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                  >
                    Partisi & Hitung Proyektor
                  </button>
                )}
              </div>
            </div>
            <OutputMappingPreview project={project} onSelectHead={onSelectHead} />
            {project.projectors.length > 0 && (
              <div className="w-full overflow-y-auto rounded border border-slate-800 bg-[#090d14]">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 bg-[#0f141e] text-slate-400">
                    <tr>
                      <th className="px-2.5 py-1.5">Output Head</th>
                      <th className="px-2.5 py-1.5">Mode</th>
                      <th className="px-2.5 py-1.5">Signal</th>
                      <th className="px-2.5 py-1.5">Throw</th>
                      <th className="px-2.5 py-1.5">Center Lux</th>
                      <th className="px-2.5 py-1.5">Pitch</th>
                      <th className="px-2.5 py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.projectors.map((pj) => {
                      const tel = measureHead(pj, project.venue, project.ambientLux);
                      const grp = project.groups.find((g) => g.id === pj.groupId);
                      return (
                        <tr
                          key={pj.id}
                          onClick={() => onSelectHead(pj.id)}
                          className={`cursor-pointer border-t border-slate-800/70 hover:bg-slate-800/50 ${
                            selectedId === pj.id ? 'bg-cyan-500/15 text-cyan-100' : 'text-slate-200'
                          }`}
                        >
                          <td className="px-2.5 py-1 font-medium">{pj.name}</td>
                          <td className="px-2.5 py-1">{grp ? grp.name : 'Independent'}</td>
                          <td className="px-2.5 py-1 font-mono">
                            {pj.resX}×{pj.resY}
                          </td>
                          <td className="px-2.5 py-1 font-mono">{tel.axialThrowM.toFixed(2)} m</td>
                          <td className="px-2.5 py-1 font-mono text-amber-300">{tel.centerLux} lx</td>
                          <td className="px-2.5 py-1 font-mono">{tel.pixelDensityMmPerPx} mm/px</td>
                          <td className="px-2.5 py-1">
                            {tel.clearance === 'ok' && (tel.offFaceCorners ?? 0) <= 1 ? (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                ON-FACE
                              </span>
                            ) : (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200">
                                {tel.clearance !== 'ok' ? tel.clearance.toUpperCase() : 'CORNER CLIP'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
         * STEP 3: MAPPING (Individual Projector Media, Canvas Pan/Scale & Sequences)
         * ================================================================== */}
        {normalizedStep === 'mapping' && (
          <div className="flex w-full flex-col gap-2.5">
            {(independentHeads.length > 0 || project.groups.length > 0) && (
              <OutputMappingPreview
                project={project}
                selectedId={selectedId}
                onSelectHead={onSelectHead}
                onSetProjectorMedia={onSetProjectorMedia}
                onSetGroupMedia={onSetGroupMedia}
                onSetProjectorMediaTransform={onSetProjectorMediaTransform}
                onSetGroupMediaTransform={onSetGroupMediaTransform}
                defaultShowSlices={false}
              />
            )}
            <div className="flex flex-wrap items-stretch gap-3">
            {project.projectors.length === 0 && project.groups.length === 0 && (
              <div className="flex w-full items-center justify-center rounded-md border border-slate-800 bg-[#090d14] p-4 text-xs text-slate-400">
                No projectors yet — add a projector first to assign media or patterns.
              </div>
            )}
            {independentHeads.map((pj) => {
              const mode = pj.mediaMode ?? 'calibration-1to1';
              const currentInBuiltIn = BUILT_IN_MEDIA_LIBRARY.some((m) => m.url === pj.customMediaUrl);
              const currentInLibrary = libraryAssets.some((a) => toMediaLibraryRef(a.id) === pj.customMediaUrl);
              const isMissing =
                mode === 'custom-media' &&
                !!pj.customMediaUrl &&
                isMediaAssetMissing(pj.customMediaUrl);
              const loadErrInfo = pj.customMediaUrl ? getMediaLoadErrorInfo(pj.customMediaUrl) : undefined;
              const loadErr = loadErrInfo?.message;
              return (
                <div
                  key={pj.id}
                  className="flex min-w-[295px] flex-1 flex-col justify-between rounded-md border border-cyan-500/30 bg-[#090d14] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectHead(pj.id)}
                      className="flex items-center gap-1.5 font-semibold text-cyan-200 hover:underline"
                    >
                      <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
                      {pj.name} (Solo)
                    </button>
                    <div className="flex gap-1">
                      {(['fill', 'fit', 'stretch'] as const).map((fm) => (
                        <button
                          key={fm}
                          type="button"
                          disabled={isSimulate || !onSetProjectorMedia}
                          onClick={() =>
                            onSetProjectorMedia?.(
                              pj.id,
                              mode,
                              pj.customMediaUrl,
                              pj.mediaName,
                              fm,
                              pj.mediaKind,
                            )
                          }
                          className={`rounded px-1.5 py-0.5 text-[10px] uppercase disabled:opacity-40 ${
                            (pj.fitMode ?? 'stretch') === fm
                              ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-500/40'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {fm}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="my-1.5 flex items-center gap-1.5">
                    <select
                      aria-label={`${pj.name} content source`}
                      disabled={isSimulate || !onSetProjectorMedia}
                      value={
                        mode === 'calibration-1to1'
                          ? 'cal-1to1'
                          : mode === 'test-pattern'
                            ? 'tech-pattern'
                            : pj.customMediaUrl ?? 'cal-1to1'
                      }
                      onChange={(e) => {
                        const v = e.target.value;
                        setUploadError(null);
                        if (v === 'cal-1to1') {
                          onSetProjectorMedia?.(pj.id, 'calibration-1to1');
                        } else if (v === 'tech-pattern') {
                          onSetProjectorMedia?.(pj.id, 'test-pattern');
                        } else {
                          const builtIn = BUILT_IN_MEDIA_LIBRARY.find((m) => m.url === v);
                          if (builtIn) {
                            onSetProjectorMedia?.(pj.id, 'custom-media', v, builtIn.label, pj.fitMode, 'image');
                            return;
                          }
                          const libAsset = libraryAssets.find((a) => toMediaLibraryRef(a.id) === v);
                          if (libAsset) {
                            onSetProjectorMedia?.(
                              pj.id,
                              'custom-media',
                              v,
                              libAsset.name,
                              pj.fitMode,
                              libAsset.kind === 'model' ? undefined : libAsset.kind,
                            );
                          }
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-slate-700 bg-[#0f141e] px-2 py-1 text-[11px] text-white"
                    >
                      <option value="cal-1to1">1:1 Metric Calibration Grid</option>
                      <option value="tech-pattern">Technical Alignment Pattern</option>
                      {BUILT_IN_MEDIA_LIBRARY.map((item) => (
                        <option key={item.id} value={item.url}>
                          {item.label}
                        </option>
                      ))}
                      {libraryAssets
                        .filter((a) => a.kind !== 'model')
                        .map((a) => (
                          <option key={a.id} value={toMediaLibraryRef(a.id)}>
                            {a.kind === 'video' ? '🎬' : '🖼'} {a.name}
                          </option>
                        ))}
                      {mode === 'custom-media' && pj.customMediaUrl && !currentInBuiltIn && !currentInLibrary && (
                        <option value={pj.customMediaUrl}>{pj.mediaName ?? pj.customMediaUrl}</option>
                      )}
                    </select>
                    <label
                      title="Upload custom video or image for this projector"
                      className="flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                    >
                      <Upload className="h-3 w-3" />
                      File
                      <input
                        type="file"
                        accept="video/*,image/*"
                        disabled={isSimulate || !onSetProjectorMedia}
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f || !onSetProjectorMedia) return;
                          try {
                            const meta = await saveMediaAsset(f);
                            setLibraryAssets((prev) => [meta, ...prev.filter((x) => x.id !== meta.id)]);
                            if (meta.kind === 'model') {
                              const msg = `"${meta.name}" is a 3D model — import it onto the 3D viewport instead of projector media.`;
                              setUploadError(msg);
                              onNotify?.(msg);
                              return;
                            }
                            setUploadError(null);
                            onSetProjectorMedia(
                              pj.id,
                              'custom-media',
                              toMediaLibraryRef(meta.id),
                              meta.name,
                              pj.fitMode,
                              meta.kind,
                            );
                            onNotify?.(`Assigned "${meta.name}" to ${pj.name}`);
                          } catch (err) {
                            setUploadError(String(err));
                          }
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2 truncate font-mono text-[10px] text-slate-400">
                    <span className="truncate">
                      Active: {mode === 'calibration-1to1' ? '1:1 Square Grid' : pj.mediaName ?? mode}
                    </span>
                    {(isMissing || loadErrInfo) && onSetProjectorMedia && (
                      <button
                        type="button"
                        onClick={() => onSetProjectorMedia(pj.id, 'calibration-1to1')}
                        className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] text-amber-200"
                      >
                        Reset 1:1
                      </button>
                    )}
                  </div>
                  {mode === 'custom-media' &&
                    pj.mediaKind === 'video' &&
                    pj.customMediaUrl &&
                    !isMissing &&
                    !loadErr &&
                    (() => {
                      const vt = getVideoTransport(pj.customMediaUrl);
                      const cur = vt?.currentTime ?? 0;
                      const dur = vt && Number.isFinite(vt.duration) && vt.duration > 0 ? vt.duration : 0;
                      return (
                        <div className="mt-1 flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={vt?.playing ? `Pause ${pj.name} video` : `Play ${pj.name} video`}
                            onClick={() => {
                              toggleVideoUrl(pj.customMediaUrl!);
                              setTransportTick((t) => t + 1);
                            }}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 text-cyan-300"
                          >
                            {vt?.playing ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={dur}
                            step={0.1}
                            value={Math.min(cur, dur || 0)}
                            disabled={dur <= 0}
                            onChange={(e) => {
                              seekVideoUrl(pj.customMediaUrl!, Number(e.target.value));
                              setTransportTick((t) => t + 1);
                            }}
                            className="min-w-0 flex-1 accent-cyan-400"
                          />
                        </div>
                      );
                    })()}
                  <MediaSequenceBar
                    ownerKind="projector"
                    ownerId={pj.id}
                    sequence={pj.mediaSequence}
                    isSimulate={isSimulate}
                    currentMedia={{
                      mediaMode: mode,
                      mediaUrl: pj.customMediaUrl,
                      mediaName:
                        mode === 'calibration-1to1'
                          ? '1:1 Grid'
                          : mode === 'test-pattern'
                            ? 'Technical Pattern'
                            : pj.mediaName ?? 'Media',
                      mediaKind: pj.mediaKind,
                      fitMode: pj.fitMode ?? 'stretch',
                      mediaTransform: pj.mediaTransform,
                    }}
                    onSetSequence={onSetProjectorMediaSequence}
                    onStepSequence={onStepMediaSequence}
                  />
                </div>
              );
            })}

            {project.groups.map((grp) => {
            const isMissing =
              grp.mediaMode === 'custom-media' &&
              !!grp.mediaUrl &&
              (isMediaAssetMissing(grp.mediaUrl) ||
                (libraryAssets.length > 0 && missingGroupIds.has(grp.id)));
            const loadErrInfo = grp.mediaUrl ? getMediaLoadErrorInfo(grp.mediaUrl) : undefined;
            const loadErr = loadErrInfo?.message;
            const currentLibId = parseMediaLibraryRef(grp.mediaUrl);
            const currentInBuiltIn = BUILT_IN_MEDIA_LIBRARY.some((m) => m.url === grp.mediaUrl);
            const currentInLibrary = libraryAssets.some(
              (a) => toMediaLibraryRef(a.id) === grp.mediaUrl,
            );
            return (
              <div
                key={grp.id}
                className="flex min-w-[295px] flex-1 flex-col justify-between rounded-md border border-slate-800 bg-[#090d14] p-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: grp.color }} />
                    {grp.name}
                  </span>
                  <div className="flex gap-1">
                    {(['fill', 'fit', 'stretch'] as const).map((fm) => (
                      <button
                        key={fm}
                        type="button"
                        onClick={() =>
                          onSetGroupMedia(
                            grp.id,
                            grp.mediaMode,
                            grp.mediaUrl,
                            grp.mediaName,
                            fm,
                            grp.mediaKind,
                          )
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          grp.fitMode === fm
                            ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-500/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {fm}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="my-1.5 flex items-center gap-1.5">
                  <select
                    aria-label={`${grp.name} content source`}
                    value={
                      grp.mediaMode === 'calibration-1to1'
                        ? 'cal-1to1'
                        : grp.mediaMode === 'test-pattern'
                          ? 'tech-pattern'
                          : grp.mediaUrl ?? 'cal-1to1'
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      setUploadError(null);
                      if (v === 'cal-1to1') {
                        onSetGroupMedia(grp.id, 'calibration-1to1');
                      } else if (v === 'tech-pattern') {
                        onSetGroupMedia(grp.id, 'test-pattern');
                      } else {
                        const builtIn = BUILT_IN_MEDIA_LIBRARY.find((m) => m.url === v);
                        if (builtIn) {
                          onSetGroupMedia(
                            grp.id,
                            'custom-media',
                            v,
                            builtIn.label,
                            grp.fitMode,
                            'image',
                          );
                          return;
                        }
                        const libAsset = libraryAssets.find((a) => toMediaLibraryRef(a.id) === v);
                        if (libAsset) {
                          onSetGroupMedia(
                            grp.id,
                            'custom-media',
                            v,
                            libAsset.name,
                            grp.fitMode,
                            libAsset.kind === 'model' ? undefined : libAsset.kind,
                          );
                          return;
                        }
                        onSetGroupMedia(
                          grp.id,
                          'custom-media',
                          v,
                          grp.mediaName ?? 'Show Media',
                          grp.fitMode,
                          grp.mediaKind,
                        );
                      }
                    }}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#0f141e] px-2 py-1 text-[11px] text-white"
                  >
                    <option value="cal-1to1">1:1 Metric Calibration Grid (Square)</option>
                    <option value="tech-pattern">WUXGA Technical Alignment Pattern</option>
                    {BUILT_IN_MEDIA_LIBRARY.map((item) => (
                      <option key={item.id} value={item.url}>
                        {item.label}
                      </option>
                    ))}
                    {libraryAssets
                      .filter((a) => a.kind !== 'model')
                      .map((a) => (
                        <option key={a.id} value={toMediaLibraryRef(a.id)}>
                          {a.kind === 'video' ? '🎬' : '🖼'} {a.name}
                        </option>
                      ))}
                    {grp.mediaMode === 'custom-media' &&
                      grp.mediaUrl &&
                      !currentInBuiltIn &&
                      !currentInLibrary && (
                        <option value={grp.mediaUrl}>
                          {currentLibId ? `[Missing] ${grp.mediaName ?? currentLibId}` : grp.mediaName ?? grp.mediaUrl}
                        </option>
                      )}
                  </select>

                  <label
                    title="Upload custom video (MP4/WebM) or image (PNG/JPG/WebP) to Media Library"
                    className="flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    <Upload className="h-3 w-3" />
                    {uploadingGroupId === grp.id ? 'Saving…' : 'File'}
                    <input
                      type="file"
                      accept="video/*,image/*"
                      aria-label={`Upload media for ${grp.name}`}
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setUploadingGroupId(grp.id);
                        setUploadError(null);
                        try {
                          const meta = await saveMediaAsset(f);
                          setLibraryAssets((prev) => [meta, ...prev.filter((x) => x.id !== meta.id)]);
                          if (meta.kind !== 'model') {
                            onSetGroupMedia(
                              grp.id,
                              'custom-media',
                              toMediaLibraryRef(meta.id),
                              meta.name,
                              grp.fitMode,
                              meta.kind,
                            );
                          }
                          onNotify?.(`Uploaded "${meta.name}" (${meta.kind}) ke Media Library`);
                        } catch (err) {
                          const msg = `Gagal menyimpan media "${f.name}": ${err instanceof Error ? err.message : String(err)}`;
                          setUploadError(msg);
                          onNotify?.(msg);
                        } finally {
                          setUploadingGroupId(null);
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 truncate font-mono text-[10px] text-slate-400">
                  <span className="truncate">
                    Active:{' '}
                    {grp.mediaMode === 'calibration-1to1'
                      ? '1:1 Square Grid'
                      : `${grp.mediaName ?? grp.mediaMode}${grp.mediaKind ? ` (${grp.mediaKind})` : ''}`}
                  </span>
                  {(isMissing || loadErrInfo) && (
                    <div className="flex shrink-0 items-center gap-1">
                      {!isMissing && loadErrInfo?.kind === 'transient' && grp.mediaUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            retryMediaLoad(grp.mediaUrl!, () => setTransportTick((t) => t + 1));
                            setTransportTick((t) => t + 1);
                          }}
                          className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
                          title={loadErr ?? 'Error sementara — klik untuk coba muat ulang'}
                        >
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSetGroupMedia(grp.id, 'calibration-1to1')}
                        className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-500/30"
                        title={loadErr ?? 'Asset hilang dari Media Library — klik untuk reset ke 1:1 Grid'}
                      >
                        {isMissing || loadErrInfo?.kind === 'missing'
                          ? 'Missing · Reset 1:1'
                          : loadErrInfo?.kind === 'unsupported'
                            ? 'Codec Unsupported · Reset 1:1'
                            : 'Error · Reset 1:1'}
                      </button>
                    </div>
                  )}
                </div>
                {grp.mediaMode === 'custom-media' &&
                  grp.mediaKind === 'video' &&
                  grp.mediaUrl &&
                  !isMissing &&
                  !loadErr &&
                  (() => {
                    const vt = getVideoTransport(grp.mediaUrl);
                    const cur = vt?.currentTime ?? 0;
                    const dur = vt && Number.isFinite(vt.duration) && vt.duration > 0 ? vt.duration : 0;
                    const fmt = (s: number) =>
                      `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
                    return (
                      <div className="mt-1 flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={vt?.playing ? `Pause ${grp.name} video` : `Play ${grp.name} video`}
                          onClick={() => {
                            toggleVideoUrl(grp.mediaUrl!);
                            setTransportTick((t) => t + 1);
                          }}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 text-cyan-300 hover:bg-slate-700"
                        >
                          {vt?.playing ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
                        </button>
                        <input
                          type="range"
                          aria-label={`${grp.name} video seek`}
                          min={0}
                          max={dur}
                          step={0.1}
                          value={Math.min(cur, dur || 0)}
                          disabled={dur <= 0}
                          onChange={(e) => {
                            seekVideoUrl(grp.mediaUrl!, Number(e.target.value));
                            setTransportTick((t) => t + 1);
                          }}
                          className="min-w-0 flex-1 accent-cyan-400"
                        />
                        <span className="shrink-0 font-mono text-[9px] text-slate-400">
                          {fmt(cur)}/{fmt(dur)}
                        </span>
                      </div>
                    );
                  })()}
                <MediaSequenceBar
                  ownerKind="group"
                  ownerId={grp.id}
                  sequence={grp.mediaSequence}
                  isSimulate={isSimulate}
                  currentMedia={{
                    mediaMode: grp.mediaMode,
                    mediaUrl: grp.mediaUrl,
                    mediaName:
                      grp.mediaMode === 'calibration-1to1'
                        ? '1:1 Grid'
                        : grp.mediaMode === 'test-pattern'
                          ? 'Technical Pattern'
                          : grp.mediaName ?? 'Group Media',
                    mediaKind: grp.mediaKind,
                    fitMode: grp.fitMode,
                    mediaTransform: grp.mediaTransform,
                  }}
                  onSetSequence={onSetGroupMediaSequence}
                  onStepSequence={onStepMediaSequence}
                />
              </div>
            );
          })}
          {uploadError && (
            <p className="w-full basis-full text-[11px] text-rose-400" role="alert">
              {uploadError}
            </p>
          )}
            </div>
          </div>
        )}

        {/* ====================================================================
         * STEP 4: REFINE (2D Corner-Pin, Feathered Cutout Masks & Lens View)
         * ================================================================== */}
        {normalizedStep === 'refine' && (
          !activeHead ? (
            <div className="flex w-full items-center justify-center rounded-md border border-slate-800 bg-[#090d14] p-4 text-xs text-slate-400">
              Select or add a projector to adjust Corner-Pin warp, cutout masks, and lens alignment.
            </div>
          ) : (
            <div className="flex w-full items-center gap-4 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
              {/* Interactive Raster SVG */}
              <svg
                viewBox="0 0 320 200"
                onPointerMove={handleCornerPointerMove}
                onPointerUp={() => { setDragCorner(null); setDragMaskVertex(null); }}
                onPointerLeave={() => { setDragCorner(null); setDragMaskVertex(null); }}
                className="h-full w-64 shrink-0 rounded border border-slate-700 bg-[#05080e] select-none"
                aria-label={`Corner Pin and Polygon Mask canvas for ${activeHead.name}`}
              >
                {[1, 2, 3].map((i) => (
                  <g key={i}>
                    <line x1={i * 80} y1={0} x2={i * 80} y2={200} stroke="#1e293b" />
                    <line x1={0} y1={i * 50} x2={320} y2={i * 50} stroke="#1e293b" />
                  </g>
                ))}
                {activeHead.masks.map((m) => (
                  <g key={m.id}>
                    <polygon
                      points={m.points.map((p) => `${p.u * 320},${(1 - p.v) * 200}`).join(' ')}
                      fill={m.invert ? 'rgba(34, 211, 238, 0.25)' : 'rgba(244, 63, 94, 0.48)'}
                      stroke={m.invert ? '#22d3ee' : '#fb7185'}
                      strokeWidth="2"
                    />
                    {!isSimulate &&
                      m.points.map((p, idx) => (
                        <circle
                          key={`${m.id}-pt-${idx}`}
                          cx={p.u * 320}
                          cy={(1 - p.v) * 200}
                          r="5"
                          fill={m.invert ? '#22d3ee' : '#fb7185'}
                          stroke="#0f172a"
                          strokeWidth="1.5"
                          className="cursor-grab"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragMaskVertex({ maskId: m.id, idx });
                          }}
                        />
                      ))}
                  </g>
                ))}
                {(() => {
                  const cp = activeHead.cornerPin ?? {
                    enabled: false,
                    nw: { u: 0, v: 1 },
                    ne: { u: 1, v: 1 },
                    se: { u: 1, v: 0 },
                    sw: { u: 0, v: 0 },
                  };
                  const pts = [cp.nw, cp.ne, cp.se, cp.sw]
                    .map((p) => `${p.u * 320},${(1 - p.v) * 200}`)
                    .join(' ');
                  return (
                    <g>
                      <polygon
                        points={pts}
                        fill="rgba(56, 189, 248, 0.08)"
                        stroke="#38bdf8"
                        strokeWidth="2"
                        strokeDasharray="4 3"
                      />
                      {(['nw', 'ne', 'se', 'sw'] as const).map((k) => {
                        const pt = cp[k];
                        return (
                          <circle
                            key={k}
                            cx={pt.u * 320}
                            cy={(1 - pt.v) * 200}
                            r="7"
                            fill="#22d3ee"
                            stroke="#0f172a"
                            strokeWidth="2"
                            className="cursor-grab"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setDragCorner(k);
                            }}
                          />
                        );
                      })}
                    </g>
                  );
                })()}
              </svg>

              <div className="flex flex-1 flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-white">
                      Raster Warp & Cutout Masks — {activeHead.name}
                    </span>
                    <p className="text-[11px] text-slate-400">
                      Drag cyan Corner-Pin handles (`NW/NE/SE/SW`) or add feathered blackout masks.
                    </p>
                  </div>
                  {onOpenLensView && (
                    <button
                      type="button"
                      onClick={() => onOpenLensView(activeHead)}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Lens 13-Pt
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSimulate}
                    onClick={() => {
                      const nextMask: PolygonMask = {
                        id: `mask-pillar-${Date.now()}`,
                        name: 'Center Pillar Cutout',
                        points: [
                          { u: 0.43, v: 0.0 },
                          { u: 0.57, v: 0.0 },
                          { u: 0.57, v: 1.0 },
                          { u: 0.43, v: 1.0 },
                        ],
                        invert: false,
                        featherPct: 3,
                      };
                      onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, [
                        ...activeHead.masks,
                        nextMask,
                      ]);
                    }}
                    className="flex items-center gap-1 rounded bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/30 disabled:opacity-40"
                  >
                    <Scissors className="h-3.5 w-3.5" />+ Pillar Mask
                  </button>

                  <button
                    type="button"
                    disabled={isSimulate}
                    onClick={() => {
                      const archMask: PolygonMask = {
                        id: `mask-arch-${Date.now()}`,
                        name: 'Doorway Arch Cutout',
                        points: [
                          { u: 0.3, v: 0.0 },
                          { u: 0.7, v: 0.0 },
                          { u: 0.65, v: 0.68 },
                          { u: 0.5, v: 0.78 },
                          { u: 0.35, v: 0.68 },
                        ],
                        invert: false,
                        featherPct: 4,
                      };
                      onUpdateWarpAndMasks(activeHead.id, activeHead.cornerPin, [
                        ...activeHead.masks,
                        archMask,
                      ]);
                    }}
                    className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    + Doorway Mask
                  </button>

                  {activeHead.masks.length > 0 && (
                    <label className="flex items-center gap-1.5 text-slate-300">
                      <span>Feather %</span>
                      <input
                        type="number"
                        min={0}
                        max={25}
                        disabled={isSimulate}
                        value={activeHead.masks[0].featherPct}
                        onChange={(e) => {
                          const f = Number(e.target.value);
                          onUpdateWarpAndMasks(
                            activeHead.id,
                            activeHead.cornerPin,
                            activeHead.masks.map((m) => ({ ...m, featherPct: f })),
                          );
                        }}
                        className="w-14 rounded border border-slate-700 bg-[#0f141e] px-1.5 py-0.5 font-mono text-white"
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={isSimulate}
                    onClick={() =>
                      onUpdateWarpAndMasks(
                        activeHead.id,
                        {
                          enabled: false,
                          nw: { u: 0, v: 1 },
                          ne: { u: 1, v: 1 },
                          se: { u: 1, v: 0 },
                          sw: { u: 0, v: 0 },
                        },
                        [],
                      )
                    }
                    className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                  >
                    Reset Warp & Masks ({activeHead.masks.length})
                  </button>
                </div>
              </div>
            </div>
          )
        )}

        {/* ====================================================================
         * STEP 5: GROUPS (Optional Multi-Projector Canvas & Soft-Edge Blend)
         * ================================================================== */}
        {normalizedStep === 'groups' && (
          <div className="flex w-full items-stretch gap-3">
            {/* Quick Create Group Card from Independent Projectors */}
            {onCreateGroupFromSelection && (
              <div
                data-testid="dock-create-group-card"
                className="flex w-64 shrink-0 flex-col justify-between rounded-md border border-slate-800 bg-[#090d14] p-2.5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Create Optional Group</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {independentHeads.length} solo
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-400">
                    Combine 2+ independent projectors only when shared playback or soft-edge blending is needed.
                  </p>
                  <div className="mt-1.5 max-h-16 space-y-0.5 overflow-y-auto">
                    {independentHeads.map((pj) => (
                      <label key={pj.id} className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={groupDraftIds.includes(pj.id)}
                          onChange={() =>
                            setGroupDraftIds((prev) =>
                              prev.includes(pj.id) ? prev.filter((x) => x !== pj.id) : [...prev, pj.id],
                            )
                          }
                          className="accent-purple-400"
                        />
                        <span className="truncate">{pj.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-1">
                  <input
                    type="text"
                    value={groupDraftName}
                    onChange={(e) => setGroupDraftName(e.target.value)}
                    placeholder={`Group ${project.groups.length + 1}`}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#0f141e] px-2 py-1 text-[11px] text-white"
                  />
                  <button
                    type="button"
                    disabled={isSimulate || groupDraftIds.length < 2}
                    onClick={() => {
                      onCreateGroupFromSelection(
                        groupDraftName.trim() || `Group ${project.groups.length + 1}`,
                        groupDraftIds,
                        'custom',
                        '#22d3ee',
                      );
                      setGroupDraftIds([]);
                      setGroupDraftName('');
                    }}
                    className="inline-flex items-center gap-1 rounded bg-purple-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
                  >
                    <FolderPlus className="h-3 w-3" />
                    Group
                  </button>
                </div>
              </div>
            )}

            {project.groups.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-md border border-slate-800 bg-[#090d14] p-4 text-xs text-slate-400">
                No optional groups active — every projector renders independently with full 1:1 frames.
              </div>
            ) : (
              project.groups.map((grp) => {
                const members = project.projectors.filter((p) => p.groupId === grp.id);
                const grpSeams = solveGroupSeams(grp, project.projectors, project.venue);
                return (
                  <div
                    key={grp.id}
                    className="flex min-w-[300px] flex-1 flex-col justify-between rounded-md border border-slate-800 bg-[#090d14] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-white">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: grp.color }} />
                        <span>{grp.name}</span>
                        <span className="font-mono text-[10px] text-slate-400">({members.length})</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <label className="flex cursor-pointer items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200">
                          <input
                            type="checkbox"
                            disabled={isSimulate}
                            data-testid={`dock-blend-toggle-${grp.id}`}
                            checked={grp.blendEnabled}
                            onChange={(e) => onGroupBlend(grp.id, e.target.checked, grp.blendCurve)}
                            className="accent-cyan-400"
                          />
                          Blend
                        </label>
                        <select
                          aria-label={`${grp.name} blend curve`}
                          disabled={isSimulate}
                          value={grp.blendCurve}
                          onChange={(e) =>
                            onGroupBlend(grp.id, grp.blendEnabled, e.target.value as SoftEdgeCurve)
                          }
                          className="rounded border border-slate-700 bg-[#0f141e] px-1.5 py-0.5 text-[10px] text-slate-200"
                        >
                          <option value="s-curve">S-Curve</option>
                          <option value="gamma22">Gamma 2.2</option>
                          <option value="linear">Linear</option>
                        </select>
                        {onUngroupProjectors && members.length > 0 && (
                          <button
                            type="button"
                            disabled={isSimulate}
                            onClick={() => onUngroupProjectors(members.map((m) => m.id))}
                            title="Ungroup members"
                            className="rounded bg-slate-800 p-1 text-slate-300 hover:text-cyan-200 disabled:opacity-40"
                          >
                            <Unlink className="h-3 w-3" />
                          </button>
                        )}
                        {onDeleteGroup && (
                          <button
                            type="button"
                            disabled={isSimulate}
                            data-testid={`dock-delete-group-${grp.id}`}
                            onClick={() => onDeleteGroup(grp.id)}
                            title="Delete group cleanly (returns members to independent)"
                            className="rounded bg-slate-800 p-1 text-slate-400 hover:text-rose-300 disabled:opacity-40"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Member Reorder + Add/Remove + Slices */}
                    <div className="my-1.5 flex flex-wrap gap-1">
                      {members.map((m, idx) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 text-[10px] text-slate-200"
                        >
                          <button type="button" onClick={() => onSelectHead(m.id)} className="hover:text-cyan-300">
                            {m.name}
                          </button>
                          {onReorderGroupMembers && members.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={isSimulate || idx === 0}
                                onClick={() => {
                                  const ids = members.map((x) => x.id);
                                  [ids[idx - 1], ids[idx]] = [ids[idx]!, ids[idx - 1]!];
                                  onReorderGroupMembers(grp.id, ids);
                                }}
                                className="text-slate-400 hover:text-white disabled:opacity-30"
                              >
                                <ArrowUp className="h-2.5 w-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isSimulate || idx === members.length - 1}
                                onClick={() => {
                                  const ids = members.map((x) => x.id);
                                  [ids[idx], ids[idx + 1]] = [ids[idx + 1]!, ids[idx]!];
                                  onReorderGroupMembers(grp.id, ids);
                                }}
                                className="text-slate-400 hover:text-white disabled:opacity-30"
                              >
                                <ArrowDown className="h-2.5 w-2.5" />
                              </button>
                            </>
                          )}
                          {onRemoveGroupMembers && (
                            <button
                              type="button"
                              disabled={isSimulate}
                              onClick={() => onRemoveGroupMembers(grp.id, [m.id])}
                              title="Remove from group"
                              className="text-slate-400 hover:text-amber-300 disabled:opacity-40"
                            >
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                      {onAddGroupMembers && independentHeads.length > 0 && (
                        <select
                          aria-label={`Add independent projector to ${grp.name}`}
                          disabled={isSimulate}
                          value=""
                          onChange={(e) => {
                            if (e.target.value) onAddGroupMembers(grp.id, [e.target.value]);
                          }}
                          className="rounded border border-slate-700 bg-[#0f141e] px-1.5 py-0.5 text-[10px] text-cyan-300"
                        >
                          <option value="">+ Add Head…</option>
                          {independentHeads.map((ih) => (
                            <option key={ih.id} value={ih.id}>
                              {ih.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1 overflow-y-auto max-h-12">
                      {grpSeams.length === 0 ? (
                        <span className="text-[10px] text-slate-500">
                          {grp.blendEnabled ? 'No overlapping pairs detected' : 'Blend OFF (independent output levels)'}
                        </span>
                      ) : (
                        grpSeams.map((sm) => (
                          <span
                            key={sm.id}
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                              sm.status === 'healthy'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-200'
                            }`}
                          >
                            {sm.headA}↔{sm.headB}: {sm.overlapPct}%
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ====================================================================
         * STEP 6: SHOW & WALKTHROUGH (Timeline + Sector Cues + WASD Eye-Level)
         * ================================================================== */}
        {normalizedStep === 'show' && (
          <div className="w-full space-y-2">
            <div className="flex w-full items-center justify-between gap-4 rounded-md border border-slate-800 bg-[#090d14] px-3 py-2">
              <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setPlayingShow((p) => !p)}
                aria-label={playingShow ? 'Pause walkthrough' : 'Play walkthrough'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-cyan-600 text-white hover:bg-cyan-500"
              >
                {playingShow ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <Sparkles className="h-4 w-4 text-cyan-400" />
            </div>

            <div className="min-w-[240px] flex-1">
              <div className="flex justify-between text-slate-200">
                <span className="font-medium">
                  Visitor Walkthrough (1.65 m Eye-Level · Keys: `WASD` + `Q/E`)
                </span>
                <span className="font-mono text-cyan-300">
                  {Math.round(walkthroughProgress * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Walkthrough progress"
                min={0}
                max={1}
                step={0.005}
                value={walkthroughProgress}
                onChange={(e) => onWalkthroughProgress(Number(e.target.value))}
                className="mt-1.5 w-full accent-cyan-400"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                ['Entrance', 0.02],
                ['Pool', 0.14],
                ['Main Hall', 0.34],
                ['Trapezoid', 0.52],
                ['L-Bend', 0.65],
                ['Corridor', 0.88],
              ].map(([lbl, pos]) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => onWalkthroughProgress(pos as number)}
                  className="rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                onClick={onApplyAllShowArt}
                className="rounded bg-cyan-600/25 px-2.5 py-1 font-medium text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-600/35"
              >
                Load Magic Splash Show Art
              </button>
            </div>
          </div>

          {/* F-10 Production Show Cue Stack (Step 6) */}
          <div
            data-testid="show-cue-panel"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 bg-[#090d14] px-3 py-1.5"
          >
            <div className="flex items-center gap-2">
              <span className="font-semibold uppercase tracking-wider text-slate-300">
                Cues ({(project.cues ?? []).length})
              </span>
              <label className="flex items-center gap-1 text-[11px] text-slate-400">
                Fade(s)
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={0.5}
                  data-testid="cue-fade-input"
                  value={cueFadeSec}
                  onChange={(e) => setCueFadeSec(Math.max(0, Number(e.target.value) || 0))}
                  className="w-12 rounded border border-slate-700 bg-[#0f141e] px-1 py-0.5 font-mono text-white"
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-slate-400">
                Hold(s)
                <input
                  type="number"
                  min={0.5}
                  max={600}
                  step={0.5}
                  data-testid="cue-hold-input"
                  value={cueHoldSec}
                  onChange={(e) => setCueHoldSec(Math.max(0.5, Number(e.target.value) || 1))}
                  className="w-12 rounded border border-slate-700 bg-[#0f141e] px-1 py-0.5 font-mono text-white"
                />
              </label>
              <button
                type="button"
                data-testid="capture-cue-btn"
                disabled={project.workspaceMode === 'simulate' || !onCaptureCue}
                onClick={() => {
                  const num = (project.cues ?? []).length + 1;
                  onCaptureCue?.(`Cue ${num} (Lux ${project.ambientLux})`, cueFadeSec, cueHoldSec);
                }}
                className="rounded bg-emerald-600/25 px-2 py-0.5 font-medium text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/35 disabled:opacity-40"
              >
                + Capture Look
              </button>
              {onToggleCueSequence && (
                <>
                  <button
                    type="button"
                    data-testid="play-cue-sequence-btn"
                    disabled={(project.cues ?? []).length === 0}
                    onClick={onToggleCueSequence}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold disabled:opacity-40 ${
                      cueSequencePlaying
                        ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-500/40'
                        : 'bg-cyan-600/25 text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-600/35'
                    }`}
                  >
                    {cueSequencePlaying ? 'Stop Sequence' : 'Play Sequence'}
                  </button>
                  {onToggleCueLoop && (
                    <label className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-400">
                      <input
                        type="checkbox"
                        checked={cueSequenceLoop}
                        onChange={onToggleCueLoop}
                        className="accent-cyan-400"
                      />
                      Loop
                    </label>
                  )}
                </>
              )}
              <button
                type="button"
                disabled={(project.cues ?? []).length === 0}
                onClick={() => {
                  const cues = project.cues ?? [];
                  if (cues.length === 0) return;
                  const curIdx = cues.findIndex((c) => c.id === project.activeCueId);
                  const prevIdx = curIdx <= 0 ? cues.length - 1 : curIdx - 1;
                  onTriggerCue?.(cues[prevIdx]!.id);
                }}
                className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={(project.cues ?? []).length === 0}
                onClick={() => {
                  const cues = project.cues ?? [];
                  if (cues.length === 0) return;
                  const curIdx = cues.findIndex((c) => c.id === project.activeCueId);
                  const nextIdx = curIdx < 0 || curIdx >= cues.length - 1 ? 0 : curIdx + 1;
                  onTriggerCue?.(cues[nextIdx]!.id);
                }}
                className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(project.cues ?? []).length === 0 ? (
                <span className="text-[11px] text-slate-500">
                  No cues captured yet. Adjust ambient/fog/fixtures and click + Capture Look.
                </span>
              ) : (
                (project.cues ?? []).map((cue, idx) => {
                  const active = project.activeCueId === cue.id;
                  const cueCount = (project.cues ?? []).length;
                  return (
                    <div
                      key={cue.id}
                      data-testid={`cue-item-${cue.id}`}
                      className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                          : 'border-slate-700 bg-slate-800/70 text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`trigger-cue-${cue.id}`}
                        onClick={() => onTriggerCue?.(cue.id)}
                        className="font-medium hover:text-cyan-300"
                        title={`Go "${cue.name}" (fade ${cue.fadeSec}s, hold ${cue.holdSec ?? 5}s)`}
                      >
                        {idx + 1}. Go: {cue.name} ({cue.fadeSec}s / {cue.holdSec ?? 5}s)
                      </button>
                      {project.workspaceMode !== 'simulate' && onReorderCues && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onReorderCues(idx, idx - 1)}
                            aria-label={`Move ${cue.name} earlier`}
                            className="rounded p-0.5 text-slate-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === cueCount - 1}
                            onClick={() => onReorderCues(idx, idx + 1)}
                            aria-label={`Move ${cue.name} later`}
                            className="rounded p-0.5 text-slate-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </>
                      )}
                      {project.workspaceMode !== 'simulate' && onDeleteCue && (
                        <button
                          type="button"
                          aria-label={`Delete ${cue.name}`}
                          onClick={() => onDeleteCue(cue.id)}
                          className="rounded p-0.5 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
          </div>
        )}
      </div>
      )}
    </section>
  );
};
