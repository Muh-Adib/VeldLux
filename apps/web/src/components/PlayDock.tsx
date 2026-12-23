import React, { useEffect, useMemo, useState } from 'react';
import { OutputMappingPreview } from './OutputMappingPreview';
import { RefineWarpEditor } from './RefineWarpEditor';
import { GroupInputCanvasEditor } from './GroupInputCanvasEditor';
import {
  AlertTriangle,
  Anchor,
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Eye,
  FolderPlus,
  Maximize2,
  Minimize2,
  Pause,
  PenTool,
  Play,
  Plus,
  Power,
  RefreshCw,
  Ruler,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  UserPlus,
  Wand2,
} from 'lucide-react';
import {
  computeProjectorBasis,
  computeProjectorFrustumGeometry,
  resolveProjectedImageSize,
  effectiveHeadLumens,
  effectiveHeadVShiftPct,
  exportResolumeArenaXml,
  findMissingMediaGroups,
  isIndependentProjector,
  measureHead,
  normalizePlayDockStep,
  parseMediaLibraryRef,
  resolveProjectorSpec,
  resolveVenueFloorZones,
  solveGroupSeams,
  solveWallRectCornerPin,
  toMediaLibraryRef,
  type CameraMode,
  type CornerPinWarp,
  type EnvironmentPatch,
  type PlayDockStep,
  type PolygonMask,
  type ProjectorHead,
  type ProjectorPatternOverlay,
  type QcAuditReport,
  type ScaleFigure,
  type ScreenGroup,
  type SoftEdgeCurve,
  type Vec2,
  type Vec3,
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
import type { MeasurePoints, ViewportInteractionTool } from './Viewport3D';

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
  onUpdateProjector?: (head: ProjectorHead) => void;
  onSnapProjectorToTruss?: (id: string) => void;
  onOpenAddProjector?: () => void;
  onOpenPlacementTool?: () => void;
  onOpenFeasibilityPlanner?: () => void;
  onOpenFloorPlanStudio?: () => void;
  onOpenMediaManager?: () => void;
  onOpenLensView?: (head: ProjectorHead) => void;
  onImport3DFile?: (file: File) => void;
  onFitCamera?: () => void;
  onFocusSelected?: () => void;
  onCameraMode?: (mode: CameraMode) => void;
  onPatchEnvironment?: (patch: EnvironmentPatch) => void;
  onEnable1to1?: () => void;
  onViewportToolChange?: (tool: ViewportInteractionTool) => void;
  measureMode?: boolean;
  measurePts?: MeasurePoints;
  onRescaleVenueByReference?: (realDistanceM: number, measuredDistanceM: number, note: string) => void;
  onVerifyVenueScale?: (verified: boolean, reference?: string) => void;
  onAddScaleFigure?: (kind: ScaleFigure['kind']) => void;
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
  onCaptureCue?: (name: string, fadeSec: number) => void;
  onTriggerCue?: (id: string) => void;
  onDeleteCue?: (id: string) => void;
}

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
  onUpdateProjector,
  onSnapProjectorToTruss,
  onOpenAddProjector,
  onOpenPlacementTool,
  onOpenFeasibilityPlanner,
  onOpenFloorPlanStudio,
  onOpenMediaManager,
  onOpenLensView,
  onImport3DFile,
  onFitCamera,
  onFocusSelected,
  onCameraMode,
  onPatchEnvironment,
  onEnable1to1,
  onViewportToolChange,
  measureMode = false,
  measurePts,
  onRescaleVenueByReference,
  onVerifyVenueScale,
  onAddScaleFigure,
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
  const [dragCorner, setDragCorner] = useState<'nw' | 'ne' | 'se' | 'sw' | null>(null);
  const [dragMaskVertex, setDragMaskVertex] = useState<{ maskId: string; idx: number } | null>(null);
  const [drawingMaskMode, setDrawingMaskMode] = useState(false);
  const [draftMaskPts, setDraftMaskPts] = useState<Vec2[]>([]);
  const [draftMaskName, setDraftMaskName] = useState('Custom Obstacle Cutout');
  const [libraryAssets, setLibraryAssets] = useState<MediaAssetMeta[]>([]);
  const [uploadingGroupId, setUploadingGroupId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [, setTransportTick] = useState(0);
  const [groupDraftIds, setGroupDraftIds] = useState<string[]>([]);
  const [groupDraftName, setGroupDraftName] = useState('');
  const [groupDraftOrientation, setGroupDraftOrientation] =
    useState<ScreenGroup['orientation']>('custom');
  const [expandedSliceGroupId, setExpandedSliceGroupId] = useState<string | null>(null);
  const [refRealDistM, setRefRealDistM] = useState<string>('6.00');
  const [refScaleNote, setRefScaleNote] = useState<string>('Corridor / bay reference span');

  const normalizedStep = normalizePlayDockStep(project.activeStep);
  const isSimulate = project.workspaceMode === 'simulate';
  const independentHeads = project.projectors.filter((p) =>
    isIndependentProjector(p, project.groups),
  );

  const measured3DDistM = useMemo(() => {
    if (!measurePts?.p1 || !measurePts?.p2) return null;
    const dx = measurePts.p2.x - measurePts.p1.x;
    const dy = measurePts.p2.y - measurePts.p1.y;
    const dz = measurePts.p2.z - measurePts.p1.z;
    return Math.hypot(dx, dy, dz);
  }, [measurePts]);

  const hasVideoSource =
    normalizedStep === 'mapping' &&
    (project.groups.some(
      (g) => g.mediaMode === 'custom-media' && g.mediaKind === 'video' && !!g.mediaUrl,
    ) ||
      project.projectors.some(
        (p) => p.mediaMode === 'custom-media' && p.mediaKind === 'video' && !!p.customMediaUrl,
      ));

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

  // Reset draft mask points if active projector changes
  useEffect(() => {
    setDraftMaskPts([]);
    setDrawingMaskMode(false);
  }, [activeHead?.id]);

  const headSummaries = useMemo(() => {
    return project.projectors.map((pj) => {
      const tel = measureHead(pj, project.venue, project.ambientLux);
      const frustum = computeProjectorFrustumGeometry(pj, project.venue, project.ambientLux);
      const rSpec = resolveProjectorSpec(pj.specId);
      const spec = rSpec.resolved ? rSpec.spec : undefined;
      return { pj, tel, frustum, imgSize: resolveProjectedImageSize(frustum), spec };
    });
  }, [project.projectors, project.venue, project.ambientLux]);

  const headsWithAlertsCount = headSummaries.filter(
    (h) => h.tel.clearance !== 'ok' || !h.frustum.specValid,
  ).length;
  const refinedHeadsCount = project.projectors.filter(
    (p) => Boolean(p.cornerPin?.enabled) || p.masks.length > 0,
  ).length;

  // Dynamic walkthrough waypoints derived from active venue floor zones, groups, or bounds
  const dynamicWaypoints = useMemo(() => {
    const zones = resolveVenueFloorZones(project.venue);
    if (zones.length > 1) {
      const capped = zones.slice(0, 6);
      return capped.map((z, idx) => ({
        label: z.sector?.trim() || `Zone ${idx + 1}`,
        pos:
          capped.length === 1
            ? 0.5
            : Math.round((0.02 + (idx / (capped.length - 1)) * 0.96) * 100) / 100,
      }));
    }
    if (project.groups.length > 0) {
      const cappedGroups = project.groups.slice(0, 4);
      return [
        { label: 'Entry (0%)', pos: 0.02 },
        ...cappedGroups.map((g, idx) => ({
          label: g.name,
          pos: Math.round(((idx + 1) / (cappedGroups.length + 1)) * 100) / 100,
        })),
        { label: 'Exit (98%)', pos: 0.98 },
      ];
    }
    return [
      { label: 'Entry (0%)', pos: 0.02 },
      { label: 'Quarter (25%)', pos: 0.25 },
      { label: 'Center (50%)', pos: 0.5 },
      { label: 'Three-Qtr (75%)', pos: 0.75 },
      { label: 'Exit (98%)', pos: 0.98 },
    ];
  }, [project.venue, project.groups]);

  const handleCornerPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((!dragCorner && !dragMaskVertex) || !activeHead) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(
      0,
      Math.min(1, Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 1000),
    );
    const v = Math.max(
      0,
      Math.min(1, Math.round((1 - (e.clientY - rect.top) / rect.height) * 1000) / 1000),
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

  const handleRasterSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!drawingMaskMode || isSimulate || !activeHead) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(
      0,
      Math.min(1, Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 1000),
    );
    const v = Math.max(
      0,
      Math.min(1, Math.round((1 - (e.clientY - rect.top) / rect.height) * 1000) / 1000),
    );
    setDraftMaskPts((prev) => [...prev, { u, v }]);
  };

  const handleAutoKeystoneActiveHead = () => {
    if (!activeHead || isSimulate) return;
    const tel = measureHead(activeHead, project.venue, project.ambientLux);
    const frustum = computeProjectorFrustumGeometry(activeHead, project.venue, project.ambientLux);
    const center = tel.hitPoint;
    const basis = computeProjectorBasis(activeHead);

    // Derive target planar rectangle orthonormal axes around the surface hit point
    let planeRight: Vec3;
    let planeUp: Vec3;
    if (activeHead.mountMode === 'nadir') {
      planeRight = basis.right;
      planeUp = basis.up;
    } else {
      // Wall plane: horizontal axis perpendicular to optical forward projected on XZ, vertical = +Y
      const fwdX = -basis.backward.x;
      const fwdZ = -basis.backward.z;
      const horizLen = Math.hypot(fwdX, fwdZ) || 1;
      const nx = -fwdX / horizLen;
      const nz = -fwdZ / horizLen;
      // Right from viewer/projector perspective: cross(up=(0,1,0), -normal=(fwdX,0,fwdZ)) -> (-nz, 0, nx)
      planeRight = { x: -nz, y: 0, z: nx };
      planeUp = { x: 0, y: 1, z: 0 };
    }

    // Inset target rectangle slightly (92%) so warped trapezoid fits cleanly inside [0..1]^2 raster
    const halfW = Math.max(0.4, Math.min(frustum.actualBottomWidthM, frustum.actualTopWidthM) * 0.46);
    const halfH = Math.max(0.3, frustum.actualHeightM * 0.46);
    const mkPt = (sx: number, sy: number): Vec3 => ({
      x: center.x + planeRight.x * sx + planeUp.x * sy,
      y: center.y + planeRight.y * sx + planeUp.y * sy,
      z: center.z + planeRight.z * sx + planeUp.z * sy,
    });

    const solved = solveWallRectCornerPin(activeHead, {
      sw: mkPt(-halfW, -halfH),
      se: mkPt(halfW, -halfH),
      ne: mkPt(halfW, halfH),
      nw: mkPt(-halfW, halfH),
    });
    const clampUv = (p: Vec2): Vec2 => ({
      u: Math.max(0.01, Math.min(0.99, Math.round(p.u * 1000) / 1000)),
      v: Math.max(0.01, Math.min(0.99, Math.round(p.v * 1000) / 1000)),
    });
    const nextPin: CornerPinWarp = {
      enabled: true,
      nw: clampUv(solved.cornerPin.nw),
      ne: clampUv(solved.cornerPin.ne),
      se: clampUv(solved.cornerPin.se),
      sw: clampUv(solved.cornerPin.sw),
    };
    onUpdateWarpAndMasks(activeHead.id, nextPin, activeHead.masks);
    onNotify?.(
      `Auto-rectified 3D keystone for ${activeHead.name} (${(halfW * 2).toFixed(2)}×${(halfH * 2).toFixed(2)} m planar frame)`,
    );
  };

  const renderStepStatusBadge = (stepId: (typeof STEPS)[number]['id']) => {
    if (stepId === 'venue') {
      if (project.venue.layers.length === 0) {
        return <span className="font-mono text-[10px] text-slate-500">0L</span>;
      }
      if (project.venue.scaleVerified) {
        return (
          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1 py-0.2 font-mono text-[9px] text-emerald-300">
            1:1
          </span>
        );
      }
      return <Check className="h-3 w-3 text-emerald-400/85" />;
    }
    if (stepId === 'projectors') {
      if (project.projectors.length === 0) {
        return <span className="font-mono text-[10px] text-slate-500">0</span>;
      }
      if (headsWithAlertsCount > 0) {
        return (
          <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-amber-300">
            {project.projectors.length}
            <AlertTriangle className="h-2.5 w-2.5" />
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-emerald-300">
          {project.projectors.length}
          <Check className="h-2.5 w-2.5" />
        </span>
      );
    }
    if (stepId === 'mapping') {
      if (project.projectors.length === 0 && project.groups.length === 0) {
        return <span className="font-mono text-[10px] text-slate-500">—</span>;
      }
      if (missingGroupIds.size > 0) {
        return <AlertTriangle className="h-3 w-3 text-amber-400" />;
      }
      return <Check className="h-3 w-3 text-emerald-400/85" />;
    }
    if (stepId === 'refine') {
      return (
        <span
          className={`font-mono text-[10px] ${
            refinedHeadsCount > 0 ? 'text-cyan-300' : 'text-slate-500'
          }`}
        >
          {refinedHeadsCount}
        </span>
      );
    }
    if (stepId === 'groups') {
      return (
        <span
          className={`font-mono text-[10px] ${
            project.groups.length > 0 ? 'text-purple-300' : 'text-slate-500'
          }`}
        >
          {project.groups.length}
        </span>
      );
    }
    const cueCount = (project.cues ?? []).length;
    return (
      <span className={`font-mono text-[10px] ${cueCount > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
        {cueCount > 0 ? `${cueCount}c` : 'Walk'}
      </span>
    );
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
      className={`flex shrink-0 flex-col rounded-2xl border border-white/[0.09] bg-[#15171C]/92 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all ${
        !dockStyle ? (expanded ? 'h-72' : 'h-48') : ''
      }`}
    >
      {/* 6-Step Header Bar */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-2.5 py-1.5">
        <nav aria-label="Projection mapping workflow" className="flex items-center gap-1 overflow-x-auto">
          {STEPS.map((s) => {
            const active = normalizedStep === s.id;
            const StepIcon =
              s.id === 'venue'
                ? Box
                : s.id === 'projectors'
                  ? Sparkles
                  : s.id === 'mapping'
                    ? PenTool
                    : s.id === 'refine'
                      ? Sliders
                      : s.id === 'groups'
                        ? FolderPlus
                        : Play;
            return (
              <button
                key={s.id}
                type="button"
                data-testid={`playdock-step-${s.id}`}
                onClick={() => onStep(s.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition ${
                  active
                    ? 'bg-[#FF7849]/18 text-[#FF7849] ring-1 ring-[#FF7849]/50'
                    : 'text-[#A6ABB8] hover:bg-white/[0.06] hover:text-[#F5F6FA]'
                }`}
              >
                <StepIcon className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />
                <span className="font-mono text-[10px] opacity-75">{s.num}</span>
                <span>{s.label}</span>
                {renderStepStatusBadge(s.id)}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-[#A6ABB8]">
          <span>
            Heads: <strong className="font-mono text-[#2EE6A6]">{project.projectors.length}</strong>
            {project.groups.length > 0 && (
              <>
                {' '}
                · Seams{' '}
                <strong className="font-mono text-[#2EE6A6]">
                  {healthyCount}/{allSeams.length}
                </strong>
              </>
            )}
          </span>
          <span>
            Floor: <strong className="font-mono text-[#FF7849]">{qc.floorCoveragePct}%</strong>
          </span>
          <button
            type="button"
            onClick={onDetectSurfaces}
            className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#1F222A] px-2.5 py-1 text-[#F5F6FA] transition hover:border-[#2EE6A6]/50"
          >
            <RefreshCw className="h-3 w-3 text-[#2EE6A6]" />
            Refresh Optics
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={expanded ? 'Collapse Play Dock' : 'Expand Play Dock'}
            title="Toggle Play Dock height (Shift+`)"
            className="rounded-full p-1 text-[#A6ABB8] transition hover:bg-white/[0.08] hover:text-[#F5F6FA]"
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
              className="rounded-full p-1 text-[#A6ABB8] transition hover:bg-white/[0.08] hover:text-[#F5F6FA]"
            >
              {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Stage-Specific Body */}
      {!collapsed && (
        <div className="flex flex-1 items-stretch gap-2.5 overflow-x-auto px-2.5 py-2">
          {/* ====================================================================
           * STEP 1: VENUE (3D/CAD Import, 2-Point 1:1 Scale Verification, Cutaway & Figures)
           * ================================================================== */}
          {normalizedStep === 'venue' && (
            <div className="flex w-full items-stretch gap-2.5">
              {/* Card A: Venue Geometry & Import Actions */}
              <div className="flex min-w-[360px] flex-1 flex-col justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0C0D10]/85 p-2.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                    <Box className="h-4 w-4 text-violet-400" />
                    <span>{project.venue.name}</span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      {project.venue.scaleFactor}× ({project.venue.sourceUnit} → m)
                    </span>
                    {project.venue.scaleVerified && (
                      <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-200">
                        ✓ Scale Verified ({project.venue.scaleReference ?? '1:1'})
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Footprint {(project.venue.bounds.max.x - project.venue.bounds.min.x).toFixed(2)}×
                    {(project.venue.bounds.max.z - project.venue.bounds.min.z).toFixed(2)} m · Height{' '}
                    {(project.venue.bounds.max.y - project.venue.bounds.min.y).toFixed(2)} m · Layers{' '}
                    {project.venue.layers.filter((l) => !l.deleted).length} · Trusses{' '}
                    {project.venue.trusses.length}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onImport3DFile && (
                    <label
                      aria-disabled={isSimulate}
                      className={`inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 font-semibold text-cyan-200 ${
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
                  {onOpenFloorPlanStudio && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      onClick={onOpenFloorPlanStudio}
                      className="rounded-md border border-white/[0.1] bg-[#1F222A] px-2.5 py-1.5 font-medium text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
                    >
                      2D Floor Plan
                    </button>
                  )}
                  {onFitCamera && (
                    <button
                      type="button"
                      onClick={onFitCamera}
                      className="rounded-md border border-white/[0.1] bg-[#1F222A] px-2.5 py-1.5 font-medium text-slate-200 hover:border-[#2EE6A6]/40"
                    >
                      Fit Camera
                    </button>
                  )}
                  {onOpenFeasibilityPlanner && (
                    <button
                      type="button"
                      data-testid="playdock-feasibility-btn"
                      onClick={onOpenFeasibilityPlanner}
                      className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/25"
                    >
                      Partisi & Hitung Proyektor
                    </button>
                  )}
                  {onOpenAddProjector && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      onClick={onOpenAddProjector}
                      className="rounded-md bg-[#FF7849] px-2.5 py-1.5 font-semibold text-[#0C0D10] hover:bg-[#ff8a61] disabled:opacity-40"
                    >
                      Next: Add Projectors →
                    </button>
                  )}
                </div>
              </div>

              {/* Card B: 2-Point 3D Scale Verification */}
              <div
                data-testid="venue-scale-calibrator"
                className="flex min-w-[310px] flex-col justify-between gap-1.5 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <Ruler className="h-3.5 w-3.5 text-cyan-400" />
                    1:1 Scale Calibrator
                  </span>
                  <button
                    type="button"
                    onClick={() => onViewportToolChange?.(measureMode ? 'select' : 'measure')}
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                      measureMode
                        ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/50'
                        : 'bg-[#1F222A] text-cyan-200 hover:bg-white/[0.1]'
                    }`}
                  >
                    {measureMode ? 'Measuring in 3D…' : 'Pick 2 Points in 3D'}
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-slate-400">
                    3D Span:{' '}
                    <strong className="font-mono text-white">
                      {measured3DDistM !== null ? `${measured3DDistM.toFixed(3)} m` : 'Click 2 pts'}
                    </strong>
                  </span>
                  <span className="text-slate-600">→</span>
                  <label className="flex items-center gap-1 text-slate-300">
                    Real (m)
                    <input
                      type="number"
                      step="0.01"
                      min="0.05"
                      disabled={isSimulate}
                      value={refRealDistM}
                      onChange={(e) => setRefRealDistM(e.target.value)}
                      className="w-16 rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 font-mono text-white"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    disabled={isSimulate}
                    value={refScaleNote}
                    onChange={(e) => setRefScaleNote(e.target.value)}
                    placeholder="Reference dimension note"
                    className="min-w-0 flex-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[10px] text-slate-200"
                  />
                  <button
                    type="button"
                    disabled={
                      isSimulate ||
                      !onRescaleVenueByReference ||
                      measured3DDistM === null ||
                      measured3DDistM < 0.01
                    }
                    onClick={() => {
                      const realM = Number(refRealDistM);
                      if (!Number.isFinite(realM) || realM <= 0.01 || !measured3DDistM) return;
                      onRescaleVenueByReference?.(realM, measured3DDistM, refScaleNote.trim());
                    }}
                    className="rounded bg-emerald-600/30 px-2 py-1 text-[10px] font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/45 disabled:opacity-40"
                  >
                    Rescale 1:1
                  </button>
                  <button
                    type="button"
                    disabled={isSimulate || !onVerifyVenueScale}
                    onClick={() =>
                      onVerifyVenueScale?.(true, refScaleNote.trim() || '1:1 CAD Verified')
                    }
                    className="rounded bg-[#1F222A] px-2 py-1 text-[10px] text-slate-200 hover:bg-white/[0.1] disabled:opacity-40"
                  >
                    Mark Verified
                  </button>
                </div>
              </div>

              {/* Card C: Roof Cutaway, Surface Reflectance & Placeable Human Figures */}
              <div className="flex min-w-[290px] flex-col justify-between gap-1.5 rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-200">
                    <input
                      type="checkbox"
                      checked={project.venue.ceilingLidHidden !== false}
                      onChange={(e) =>
                        onPatchEnvironment?.({ ceilingLidHidden: e.target.checked })
                      }
                      className="accent-[#2EE6A6]"
                    />
                    Roof Cutaway
                  </label>
                  <span className="font-mono text-[10px] text-cyan-300">
                    Y ≤{' '}
                    {(
                      project.venue.ceilingClipY ??
                      Math.max(2.4, project.venue.bounds.max.y - 0.45)
                    ).toFixed(2)}{' '}
                    m
                  </span>
                </div>

                <input
                  type="range"
                  aria-label="Venue roof cutaway height"
                  min={Math.max(1.5, project.venue.bounds.min.y + 1.5)}
                  max={Math.max(3.5, project.venue.bounds.max.y + 0.2)}
                  step={0.05}
                  disabled={project.venue.ceilingLidHidden === false}
                  value={
                    project.venue.ceilingClipY ??
                    Math.max(2.4, project.venue.bounds.max.y - 0.45)
                  }
                  onChange={(e) =>
                    onPatchEnvironment?.({ ceilingClipY: Number(e.target.value) })
                  }
                  className="w-full accent-[#2EE6A6] disabled:opacity-35"
                />

                <div className="flex items-center justify-between gap-1.5">
                  <select
                    aria-label="Venue surface reflectance preset"
                    disabled={isSimulate}
                    value={String(Math.round(project.venue.reflectance * 100))}
                    onChange={(e) =>
                      onPatchEnvironment?.({ reflectance: Number(e.target.value) / 100 })
                    }
                    className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[10px] text-slate-200"
                  >
                    <option value="85">Projection Paint (85%)</option>
                    <option value="72">Matte White Wall (72%)</option>
                    <option value="65">Standard Plaster (65%)</option>
                    <option value="50">Light Concrete (50%)</option>
                    <option value="32">Dark Themed Wall (32%)</option>
                  </select>

                  {onAddScaleFigure && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isSimulate}
                        data-testid="venue-add-adult-btn"
                        onClick={() => onAddScaleFigure('adult')}
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                      >
                        <UserPlus className="h-3 w-3" />+ Adult 1.72m
                      </button>
                      <button
                        type="button"
                        disabled={isSimulate}
                        onClick={() => onAddScaleFigure('child')}
                        className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[10px] text-slate-200 hover:border-emerald-500/40 disabled:opacity-40"
                      >
                        + Child
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ====================================================================
           * STEP 2: PROJECTORS (Rigging & Datasheet Optical Schedule)
           * ================================================================== */}
          {normalizedStep === 'projectors' && (
            <div className="w-full space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-slate-300">
                  Active Projectors: <strong className="text-white">{project.projectors.length}</strong>{' '}
                  ({independentHeads.length} independent · {project.groups.length} groups
                  {headsWithAlertsCount > 0 && (
                    <span className="ml-1.5 text-amber-300">
                      · {headsWithAlertsCount} spec/clearance warning
                    </span>
                  )}
                  )
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenAddProjector && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      onClick={onOpenAddProjector}
                      className="inline-flex items-center gap-1 rounded bg-[#FF7849] px-2.5 py-1 text-[11px] font-semibold text-[#0C0D10] hover:bg-[#ff8a61] disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Projector
                    </button>
                  )}
                  {onViewportToolChange && (
                    <>
                      <button
                        type="button"
                        disabled={isSimulate}
                        onClick={() => onViewportToolChange('place-1click')}
                        className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
                      >
                        1-Click Surface
                      </button>
                      <button
                        type="button"
                        disabled={isSimulate}
                        onClick={() => onViewportToolChange('place-2click')}
                        className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
                      >
                        2-Click Mount→Aim
                      </button>
                    </>
                  )}
                  {onOpenPlacementTool && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      onClick={onOpenPlacementTool}
                      className="rounded border border-white/[0.1] bg-[#1F222A] px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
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
                  {onFocusSelected && selectedId && (
                    <button
                      type="button"
                      onClick={onFocusSelected}
                      className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-cyan-200 hover:border-[#2EE6A6]/40"
                    >
                      <Crosshair className="h-3 w-3" />
                      Focus (F)
                    </button>
                  )}
                  {onCameraMode && activeHead && (
                    <button
                      type="button"
                      onClick={() => onCameraMode('lens-pov')}
                      className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:border-[#2EE6A6]/40"
                    >
                      Lens POV (P)
                    </button>
                  )}
                </div>
              </div>
              <OutputMappingPreview project={project} onSelectHead={onSelectHead} />
              {project.projectors.length > 0 && (
                <div className="w-full overflow-x-auto overflow-y-auto rounded border border-white/[0.08] bg-[#0C0D10]">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="sticky top-0 bg-[#1F222A] text-slate-400">
                      <tr>
                        <th className="px-2 py-1.5">Head</th>
                        <th className="px-2 py-1.5">Model / Lens</th>
                        <th className="px-2 py-1.5">Mount &amp; XYZ (m)</th>
                        <th className="px-2 py-1.5">Pitch / Yaw / V-Shift</th>
                        <th className="px-2 py-1.5">TR &amp; FOV</th>
                        <th className="px-2 py-1.5">Throw</th>
                        <th className="px-2 py-1.5">Actual W×H &amp; Diag</th>
                        <th className="px-2 py-1.5">Output</th>
                        <th className="px-2 py-1.5">Lux &amp; Pitch</th>
                        <th className="px-2 py-1.5">Status</th>
                        <th className="px-2 py-1.5">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {headSummaries.map(({ pj, tel, frustum, imgSize, spec }) => {
                        const grp = project.groups.find((g) => g.id === pj.groupId);
                        const effLm = effectiveHeadLumens(pj);
                        const effVs = effectiveHeadVShiftPct(pj);
                        const isFixed = Boolean(
                          spec && Math.abs(spec.throwRatioMax - spec.throwRatioMin) < 1e-4,
                        );
                        return (
                          <tr
                            key={pj.id}
                            onClick={() => onSelectHead(pj.id)}
                            className={`cursor-pointer border-t border-white/[0.07] hover:bg-[#1F222A]/50 ${
                              selectedId === pj.id
                                ? 'bg-cyan-500/15 text-cyan-100'
                                : 'text-slate-200'
                            } ${!pj.power ? 'opacity-55' : ''}`}
                          >
                            <td className="px-2 py-1 font-medium">
                              <div>{pj.name}</div>
                              <div className="text-[10px] text-slate-400">
                                {grp ? grp.name : 'Independent'}
                              </div>
                            </td>
                            <td className="px-2 py-1">
                              <div className="truncate max-w-[140px]">
                                {spec ? `${spec.brand} ${spec.model}` : pj.specId}
                              </div>
                              <div className="font-mono text-[10px] text-slate-400">
                                {pj.resX}×{pj.resY} · {isFixed ? 'Fixed' : 'Zoom'}
                              </div>
                            </td>
                            <td className="px-2 py-1 font-mono text-[10px]">
                              <div className="uppercase text-slate-400">
                                {pj.mountMode === 'nadir'
                                  ? 'Nadir'
                                  : pj.mountOrientation === 'ceiling-inverted'
                                    ? 'Wall Inv'
                                    : 'Wall'}
                              </div>
                              <div>
                                ({pj.position.x.toFixed(1)}, {pj.position.y.toFixed(1)},{' '}
                                {pj.position.z.toFixed(1)})
                              </div>
                            </td>
                            <td className="px-2 py-1 font-mono text-[10px]">
                              {frustum.pitchDeg}° / {Math.round(pj.yawDeg)}° /{' '}
                              <span className="text-cyan-300">
                                {effVs >= 0 ? `+${effVs}` : effVs}%
                              </span>
                            </td>
                            <td className="px-2 py-1 font-mono text-[10px]">
                              <div>{pj.throwRatio.toFixed(2)}:1</div>
                              <div className="text-slate-400">
                                {frustum.fovHorizDeg}°×{frustum.fovVertDeg}°
                              </div>
                            </td>
                            <td className="px-2 py-1 font-mono">{tel.axialThrowM.toFixed(2)} m</td>
                            <td className="px-2 py-1 font-mono text-[10px] text-emerald-300">
                              <div>
                                {imgSize.onSurface.widthM.toFixed(2)}×
                                {imgSize.onSurface.heightM.toFixed(2)} m
                              </div>
                              <div className="text-slate-400">{imgSize.onSurface.diagInches}&quot;</div>
                            </td>
                            <td className="px-2 py-1 font-mono text-[10px]">
                              <div className="text-amber-200">{effLm} lm</div>
                              <div className="uppercase text-slate-400">
                                {pj.powerMode ?? 'normal'}
                                {(pj.stackCount ?? 1) > 1 ? ` ×${pj.stackCount}` : ''}
                              </div>
                            </td>
                            <td className="px-2 py-1 font-mono text-[10px]">
                              <div className="text-amber-300">{tel.centerLux} lx</div>
                              <div className="text-slate-400">{tel.pixelDensityMmPerPx} mm/px</div>
                            </td>
                            <td className="px-2 py-1">
                              {tel.clearance === 'ok' &&
                              frustum.specValid &&
                              (tel.offFaceCorners ?? 0) <= 1 ? (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                  SPEC OK
                                </span>
                              ) : (
                                <span
                                  title={
                                    [tel.clearanceNote, ...frustum.specIssues]
                                      .filter(Boolean)
                                      .join(' | ') || undefined
                                  }
                                  className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200"
                                >
                                  {tel.clearance !== 'ok'
                                    ? tel.clearance.toUpperCase()
                                    : !frustum.specValid
                                      ? 'SPEC LIMIT'
                                      : 'CORNER CLIP'}
                                </span>
                              )}
                            </td>
                            <td
                              className="px-2 py-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center gap-1">
                                {onUpdateProjector && (
                                  <button
                                    type="button"
                                    disabled={isSimulate}
                                    title={pj.power ? 'Mute Projector' : 'Power On Projector'}
                                    onClick={() => onUpdateProjector({ ...pj, power: !pj.power })}
                                    className={`rounded p-1 disabled:opacity-40 ${
                                      pj.power
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-[#1F222A] text-slate-500'
                                    }`}
                                  >
                                    <Power className="h-3 w-3" />
                                  </button>
                                )}
                                {onSnapProjectorToTruss && (
                                  <button
                                    type="button"
                                    disabled={isSimulate}
                                    title="Snap to nearest truss"
                                    onClick={() => onSnapProjectorToTruss(pj.id)}
                                    className="rounded bg-[#1F222A] p-1 text-cyan-300 hover:bg-white/[0.1] disabled:opacity-40"
                                  >
                                    <Anchor className="h-3 w-3" />
                                  </button>
                                )}
                                {onOpenLensView && (
                                  <button
                                    type="button"
                                    title="13-Point Lens View Telemetry"
                                    onClick={() => onOpenLensView(pj)}
                                    className="rounded bg-[#1F222A] p-1 text-slate-200 hover:text-cyan-300"
                                  >
                                    <Eye className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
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
           * STEP 3: MAPPING (Master Signal Routing, Live Output Preview & Media Cards)
           * ================================================================== */}
          {normalizedStep === 'mapping' && (
            <div className="flex w-full flex-col gap-2">
              {/* Master Output Routing & Calibration Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#0C0D10] px-2.5 py-1.5">
                <div className="flex items-center gap-2 text-[11px] text-slate-300">
                  <span className="font-semibold text-white">Signal Routing</span>
                  <span className="text-slate-500">|</span>
                  <span>
                    {independentHeads.length} solo output · {project.groups.length} group canvas
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onEnable1to1 && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      onClick={onEnable1to1}
                      className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                    >
                      All → 1:1 Metric Grid
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSimulate}
                    onClick={() => {
                      for (const p of independentHeads) {
                        onSetProjectorMedia?.(p.id, 'test-pattern');
                      }
                      for (const g of project.groups) {
                        onSetGroupMedia(g.id, 'test-pattern');
                      }
                    }}
                    className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
                  >
                    All → Alignment Pattern
                  </button>
                  {hasVideoSource && (
                    <button
                      type="button"
                      onClick={() => {
                        const urls = new Set<string>();
                        for (const g of project.groups) {
                          if (g.mediaMode === 'custom-media' && g.mediaKind === 'video' && g.mediaUrl) {
                            urls.add(g.mediaUrl);
                          }
                        }
                        for (const p of project.projectors) {
                          if (
                            p.mediaMode === 'custom-media' &&
                            p.mediaKind === 'video' &&
                            p.customMediaUrl
                          ) {
                            urls.add(p.customMediaUrl);
                          }
                        }
                        for (const u of urls) seekVideoUrl(u, 0);
                        setTransportTick((t) => t + 1);
                      }}
                      className="rounded bg-[#1F222A] px-2 py-0.5 text-[10px] text-cyan-200 hover:bg-white/[0.1]"
                    >
                      Sync Videos 0:00
                    </button>
                  )}
                  {onOpenMediaManager && (
                    <button
                      type="button"
                      onClick={onOpenMediaManager}
                      className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:border-[#2EE6A6]/40"
                    >
                      Media Library ({libraryAssets.length})
                    </button>
                  )}
                </div>
              </div>

              <OutputMappingPreview project={project} onSelectHead={onSelectHead} />

              <div className="flex w-full items-stretch gap-3 overflow-x-auto">
                {project.projectors.length === 0 && project.groups.length === 0 && (
                  <div className="flex w-full items-center justify-center rounded-md border border-white/[0.08] bg-[#0C0D10] p-4 text-xs text-slate-400">
                    No projectors yet — add a projector in Step 2 to assign calibration grids, test patterns, or show media.
                  </div>
                )}

                {independentHeads.map((pj) => {
                  const mode = pj.mediaMode ?? 'calibration-1to1';
                  const currentInBuiltIn = BUILT_IN_MEDIA_LIBRARY.some(
                    (m) => m.url === pj.customMediaUrl,
                  );
                  const currentInLibrary = libraryAssets.some(
                    (a) => toMediaLibraryRef(a.id) === pj.customMediaUrl,
                  );
                  const isMissing =
                    mode === 'custom-media' &&
                    !!pj.customMediaUrl &&
                    isMediaAssetMissing(pj.customMediaUrl);
                  const loadErrInfo = pj.customMediaUrl
                    ? getMediaLoadErrorInfo(pj.customMediaUrl)
                    : undefined;
                  const loadErr = loadErrInfo?.message;
                  return (
                    <div
                      key={pj.id}
                      className="flex min-w-[295px] flex-1 flex-col justify-between rounded-md border border-cyan-500/30 bg-[#0C0D10] p-2.5"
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
                                  : 'bg-[#1F222A] text-slate-400'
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
                                onSetProjectorMedia?.(
                                  pj.id,
                                  'custom-media',
                                  v,
                                  builtIn.label,
                                  pj.fitMode,
                                  'image',
                                );
                                return;
                              }
                              const libAsset = libraryAssets.find(
                                (a) => toMediaLibraryRef(a.id) === v,
                              );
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
                          className="min-w-0 flex-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-white"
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
                          {mode === 'custom-media' &&
                            pj.customMediaUrl &&
                            !currentInBuiltIn &&
                            !currentInLibrary && (
                              <option value={pj.customMediaUrl}>
                                {pj.mediaName ?? pj.customMediaUrl}
                              </option>
                            )}
                        </select>
                        <label
                          title="Upload custom video or image for this projector"
                          className="flex cursor-pointer items-center gap-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:bg-white/[0.1]"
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
                                setLibraryAssets((prev) => [
                                  meta,
                                  ...prev.filter((x) => x.id !== meta.id),
                                ]);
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
                          Active:{' '}
                          {mode === 'calibration-1to1'
                            ? '1:1 Square Grid'
                            : pj.mediaName ?? mode}
                        </span>
                        {onUpdateProjector && (
                          <select
                            aria-label={`${pj.name} test overlay`}
                            disabled={isSimulate}
                            value={pj.patternOverlay ?? 'none'}
                            onChange={(e) =>
                              onUpdateProjector({
                                ...pj,
                                patternOverlay: e.target.value as ProjectorPatternOverlay,
                              })
                            }
                            className="rounded border border-white/[0.08] bg-[#0d131f] px-1 py-0.5 text-[9px] text-slate-300"
                          >
                            <option value="none">Overlay: Off</option>
                            <option value="border">Border</option>
                            <option value="grid">Grid</option>
                            <option value="crosshair">Crosshair</option>
                            <option value="checkerboard">Checker</option>
                          </select>
                        )}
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
                          const dur =
                            vt && Number.isFinite(vt.duration) && vt.duration > 0
                              ? vt.duration
                              : 0;
                          return (
                            <div className="mt-1 flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={
                                  vt?.playing ? `Pause ${pj.name} video` : `Play ${pj.name} video`
                                }
                                onClick={() => {
                                  toggleVideoUrl(pj.customMediaUrl!);
                                  setTransportTick((t) => t + 1);
                                }}
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1F222A] text-cyan-300"
                              >
                                {vt?.playing ? (
                                  <Pause className="h-2.5 w-2.5" />
                                ) : (
                                  <Play className="h-2.5 w-2.5" />
                                )}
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
                                className="min-w-0 flex-1 accent-[#2EE6A6]"
                              />
                            </div>
                          );
                        })()}
                    </div>
                  );
                })}

                {project.groups.map((grp) => {
                  const isMissing =
                    grp.mediaMode === 'custom-media' &&
                    !!grp.mediaUrl &&
                    (isMediaAssetMissing(grp.mediaUrl) ||
                      (libraryAssets.length > 0 && missingGroupIds.has(grp.id)));
                  const loadErrInfo = grp.mediaUrl
                    ? getMediaLoadErrorInfo(grp.mediaUrl)
                    : undefined;
                  const loadErr = loadErrInfo?.message;
                  const currentLibId = parseMediaLibraryRef(grp.mediaUrl);
                  const currentInBuiltIn = BUILT_IN_MEDIA_LIBRARY.some(
                    (m) => m.url === grp.mediaUrl,
                  );
                  const currentInLibrary = libraryAssets.some(
                    (a) => toMediaLibraryRef(a.id) === grp.mediaUrl,
                  );
                  return (
                    <div
                      key={grp.id}
                      className="flex min-w-[295px] flex-1 flex-col justify-between rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 font-semibold text-white">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: grp.color }}
                          />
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
                                  : 'bg-[#1F222A] text-slate-400'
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
                              const libAsset = libraryAssets.find(
                                (a) => toMediaLibraryRef(a.id) === v,
                              );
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
                          className="min-w-0 flex-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-white"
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
                                {currentLibId
                                  ? `[Missing] ${grp.mediaName ?? currentLibId}`
                                  : grp.mediaName ?? grp.mediaUrl}
                              </option>
                            )}
                        </select>

                        <label
                          title="Upload custom video (MP4/WebM) or image (PNG/JPG/WebP) to Media Library"
                          className="flex cursor-pointer items-center gap-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:bg-white/[0.1]"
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
                                setLibraryAssets((prev) => [
                                  meta,
                                  ...prev.filter((x) => x.id !== meta.id),
                                ]);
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
                                  retryMediaLoad(grp.mediaUrl!, () =>
                                    setTransportTick((t) => t + 1),
                                  );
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
                              title={
                                loadErr ??
                                'Asset hilang dari Media Library — klik untuk reset ke 1:1 Grid'
                              }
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
                          const dur =
                            vt && Number.isFinite(vt.duration) && vt.duration > 0
                              ? vt.duration
                              : 0;
                          const fmt = (s: number) =>
                            `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
                          return (
                            <div className="mt-1 flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={
                                  vt?.playing
                                    ? `Pause ${grp.name} video`
                                    : `Play ${grp.name} video`
                                }
                                onClick={() => {
                                  toggleVideoUrl(grp.mediaUrl!);
                                  setTransportTick((t) => t + 1);
                                }}
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1F222A] text-cyan-300 hover:bg-white/[0.1]"
                              >
                                {vt?.playing ? (
                                  <Pause className="h-2.5 w-2.5" />
                                ) : (
                                  <Play className="h-2.5 w-2.5" />
                                )}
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
                                className="min-w-0 flex-1 accent-[#2EE6A6]"
                              />
                              <span className="shrink-0 font-mono text-[9px] text-slate-400">
                                {fmt(cur)}/{fmt(dur)}
                              </span>
                            </div>
                          );
                        })()}
                    </div>
                  );
                })}
              </div>
              {uploadError && (
                <p className="w-full text-[11px] text-rose-400" role="alert">
                  {uploadError}
                </p>
              )}
            </div>
          )}

          {/* ====================================================================
           * STEP 4: REFINE (2D Homography Warp, Custom Polygon Mask Drawing & Auto-Keystone)
           * ================================================================== */}
          {normalizedStep === 'refine' &&
            (!activeHead ? (
              <div className="flex w-full items-center justify-center rounded-md border border-white/[0.08] bg-[#0C0D10] p-4 text-xs text-slate-400">
                Select or add a projector to adjust Multi-Point Poly / Bezier Mesh Warp, custom polygon cutout masks, and Resolume/MadMapper output controls.
              </div>
            ) : (
              <RefineWarpEditor
                project={project}
                activeHead={activeHead}
                isSimulate={isSimulate}
                onSelectHead={onSelectHead}
                onUpdateWarpAndMasks={onUpdateWarpAndMasks}
                onUpdateHeadOutput={(headId, outputAdjust) => {
                  const target = project.projectors.find((p) => p.id === headId);
                  if (target && onUpdateProjector) {
                    onUpdateProjector({ ...target, outputAdjust });
                  }
                }}
                onAutoKeystone={handleAutoKeystoneActiveHead}
                onCameraMode={onCameraMode}
                onOpenLensView={onOpenLensView}
              />
            ))}

          {/* ====================================================================
           * STEP 5: GROUPS (Optional Multi-Projector Canvas, UV Slices & Soft-Edge Blend)
           * ================================================================== */}
          {normalizedStep === 'groups' && (
            <div className="flex w-full items-stretch gap-3">
              {/* Quick Create Group Card from Independent Projectors */}
              {onCreateGroupFromSelection && (
                <div className="flex w-64 shrink-0 flex-col justify-between rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">Create Optional Group</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {independentHeads.length} solo
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Combine 2+ independent projectors for shared panoramic media &amp; soft-edge seam blending.
                    </p>
                    <div className="mt-1.5 max-h-16 space-y-0.5 overflow-y-auto">
                      {independentHeads.map((pj) => (
                        <label
                          key={pj.id}
                          className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300"
                        >
                          <input
                            type="checkbox"
                            checked={groupDraftIds.includes(pj.id)}
                            onChange={() =>
                              setGroupDraftIds((prev) =>
                                prev.includes(pj.id)
                                  ? prev.filter((x) => x !== pj.id)
                                  : [...prev, pj.id],
                              )
                            }
                            className="accent-purple-400"
                          />
                          <span className="truncate">{pj.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    <div className="flex items-center gap-1">
                      <select
                        aria-label="New group surface orientation"
                        value={groupDraftOrientation}
                        onChange={(e) =>
                          setGroupDraftOrientation(e.target.value as ScreenGroup['orientation'])
                        }
                        className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-1 text-[10px] text-slate-200"
                      >
                        <option value="custom">Auto Surface</option>
                        <option value="floor">Floor</option>
                        <option value="wall-left">Wall Left</option>
                        <option value="wall-right">Wall Right</option>
                      </select>
                      <input
                        type="text"
                        value={groupDraftName}
                        onChange={(e) => setGroupDraftName(e.target.value)}
                        placeholder={`Group ${project.groups.length + 1}`}
                        className="min-w-0 flex-1 rounded border border-white/[0.1] bg-[#1F222A] px-2 py-1 text-[11px] text-white"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isSimulate || groupDraftIds.length < 2}
                      onClick={() => {
                        onCreateGroupFromSelection(
                          groupDraftName.trim() || `Group ${project.groups.length + 1}`,
                          groupDraftIds,
                          groupDraftOrientation,
                          '#22d3ee',
                        );
                        setGroupDraftIds([]);
                        setGroupDraftName('');
                      }}
                      className="inline-flex w-full items-center justify-center gap-1 rounded bg-purple-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
                    >
                      <FolderPlus className="h-3 w-3" />
                      Create Shared Canvas Group
                    </button>
                  </div>
                </div>
              )}

              {project.groups.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-md border border-white/[0.08] bg-[#0C0D10] p-4 text-xs text-slate-400">
                  No optional groups active — every projector renders independently with full 1:1 frames.
                </div>
              ) : (
                project.groups.map((grp) => {
                  const members = project.projectors.filter((p) => p.groupId === grp.id);
                  const grpSeams = solveGroupSeams(grp, project.projectors, project.venue);
                  const showSlices = expandedSliceGroupId === grp.id;
                  return (
                    <div
                      key={grp.id}
                      className="flex min-w-[330px] flex-1 flex-col justify-between rounded-md border border-white/[0.08] bg-[#0C0D10] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-white">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: grp.color }}
                          />
                          <span>{grp.name}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            ({members.length})
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isSimulate}
                            title="Toggle Group Mute"
                            onClick={() => onUpdateGroup({ ...grp, muted: !grp.muted })}
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              grp.muted
                                ? 'bg-rose-500/25 text-rose-200'
                                : 'bg-[#1F222A] text-slate-300'
                            }`}
                          >
                            {grp.muted ? 'Muted' : 'Live'}
                          </button>
                          <label className="flex cursor-pointer items-center gap-1 rounded bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-200">
                            <input
                              type="checkbox"
                              disabled={isSimulate}
                              data-testid={`dock-blend-toggle-${grp.id}`}
                              checked={grp.blendEnabled}
                              onChange={(e) =>
                                onGroupBlend(grp.id, e.target.checked, grp.blendCurve)
                              }
                              className="accent-[#2EE6A6]"
                            />
                            Blend
                          </label>
                          <select
                            aria-label={`${grp.name} blend curve`}
                            disabled={isSimulate}
                            value={grp.blendCurve}
                            onChange={(e) =>
                              onGroupBlend(
                                grp.id,
                                grp.blendEnabled,
                                e.target.value as SoftEdgeCurve,
                              )
                            }
                            className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-200"
                          >
                            <option value="s-curve">S-Curve</option>
                            <option value="gamma22">Gamma 2.2</option>
                            <option value="linear">Linear</option>
                          </select>
                          <button
                            type="button"
                            title="Export Resolume Arena XML (Slices, Bezier Mesh, Soft-Edge & Polygon Masks)"
                            onClick={() => {
                              const xml = exportResolumeArenaXml(project);
                              const blob = new Blob([xml], { type: 'application/xml' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}-resolume-arena.xml`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
                          >
                            Resolume XML
                          </button>
                          <button
                            type="button"
                            title="Visual Input Selection Canvas & Soft-Edge Blending"
                            onClick={() =>
                              setExpandedSliceGroupId((cur) => (cur === grp.id ? null : grp.id))
                            }
                            className={`rounded p-1 ${
                              showSlices
                                ? 'bg-cyan-500/25 text-cyan-200'
                                : 'bg-[#1F222A] text-slate-300 hover:text-cyan-200'
                            }`}
                          >
                            <Sliders className="h-3 w-3" />
                          </button>
                          {onUngroupProjectors && members.length > 0 && (
                            <button
                              type="button"
                              disabled={isSimulate}
                              onClick={() => onUngroupProjectors(members.map((m) => m.id))}
                              title="Ungroup members"
                              className="rounded bg-[#1F222A] p-1 text-slate-300 hover:text-cyan-200 disabled:opacity-40"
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
                              className="rounded bg-[#1F222A] p-1 text-slate-400 hover:text-rose-300 disabled:opacity-40"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Member Reorder + Add/Remove */}
                      <div className="my-1.5 flex flex-wrap gap-1">
                        {members.map((m, idx) => (
                          <span
                            key={m.id}
                            className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-slate-200"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectHead(m.id)}
                              className="hover:text-cyan-300"
                            >
                              {m.name}
                            </button>
                            {m.slice && (
                              <span className="font-mono text-[9px] text-cyan-300/80">
                                [{Math.round(m.slice.uMin * 100)}–{Math.round(m.slice.uMax * 100)}%]
                              </span>
                            )}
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
                            className="rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 text-[10px] text-cyan-300"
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

                      {/* Expandable Visual Input Selection Canvas (Free Aspect Ratio) & Soft-Edge Blending */}
                      {showSlices && onUpdateProjector && members.length > 0 && (
                        <div className="mb-2">
                          <GroupInputCanvasEditor
                            group={grp}
                            members={members}
                            selectedHeadId={selectedId}
                            disabled={isSimulate}
                            onSelectHead={onSelectHead}
                            onUpdateGroup={(groupId, patch) => {
                              const targetGrp = project.groups.find((g) => g.id === groupId);
                              if (targetGrp) onUpdateGroup({ ...targetGrp, ...patch });
                            }}
                            onUpdateHeadSlice={(headId, slice) => {
                              const targetHead = project.projectors.find((p) => p.id === headId);
                              if (targetHead) onUpdateProjector({ ...targetHead, slice });
                            }}
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1 overflow-y-auto max-h-12">
                        {grpSeams.length === 0 ? (
                          <span className="text-[10px] text-slate-500">
                            {grp.blendEnabled
                              ? 'No overlapping pairs detected'
                              : 'Blend OFF (independent output levels)'}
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
                              {sm.headA}↔{sm.headB}: {sm.overlapPct}% ({sm.overlapMeters.toFixed(2)}m)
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
           * STEP 6: SHOW & WALKTHROUGH (Dynamic Waypoints, Drone/POV & Production Cue Stack)
           * ================================================================== */}
          {normalizedStep === 'show' && (
            <div className="w-full space-y-2">
              <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-md border border-white/[0.08] bg-[#0C0D10] px-3 py-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlayingShow((p) => !p)}
                    aria-label={playingShow ? 'Pause walkthrough' : 'Play walkthrough'}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FF7849] text-[#0C0D10] hover:bg-[#ff8a61]"
                  >
                    {playingShow ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <Sparkles className="h-4 w-4 text-cyan-400" />
                  {onCameraMode && (
                    <div className="flex items-center gap-1 rounded border border-white/[0.08] bg-[#0d131f] p-0.5">
                      {(
                        [
                          ['walkthrough', 'Walk 1.65m'],
                          ['drone', 'Drone Fly'],
                          ['free-3d', '3D Orbit'],
                          ['lens-pov', 'Lens POV'],
                        ] as const
                      ).map(([modeId, lbl]) => (
                        <button
                          key={modeId}
                          type="button"
                          onClick={() => onCameraMode(modeId)}
                          className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                            project.cameraMode === modeId
                              ? 'bg-cyan-500/25 text-cyan-200'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="min-w-[210px] flex-1">
                  <div className="flex justify-between text-slate-200">
                    <span className="font-medium">
                      Visitor Path (WASD + Q/E · Shift Sprint)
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
                    className="mt-1 w-full accent-[#2EE6A6]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {dynamicWaypoints.map((wp) => (
                    <button
                      key={`${wp.label}-${wp.pos}`}
                      type="button"
                      onClick={() => onWalkthroughProgress(wp.pos)}
                      className="rounded bg-[#1F222A] px-2 py-1 text-[11px] text-slate-200 hover:bg-white/[0.1]"
                    >
                      {wp.label}
                    </button>
                  ))}
                  {(project.scaleFigures ?? []).map((sf) => (
                    <button
                      key={sf.id}
                      type="button"
                      onClick={() => {
                        onSelectHead(sf.id);
                        onFocusSelected?.();
                      }}
                      className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-200 hover:bg-emerald-500/20"
                    >
                      👤 {sf.name}
                    </button>
                  ))}
                  {project.venue.id === 'venue-wahana' && project.groups.length > 0 && (
                    <button
                      type="button"
                      onClick={onApplyAllShowArt}
                      className="rounded bg-[#FF7849]/25 px-2.5 py-1 font-medium text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-[#FF7849]/35"
                    >
                      Load Magic Splash Show Art
                    </button>
                  )}
                </div>
              </div>

              {/* F-10 Production Show Cue Stack (Step 6) */}
              <div
                data-testid="show-cue-panel"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#0C0D10] px-3 py-1.5"
              >
                <div className="flex flex-wrap items-center gap-2">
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
                      className="w-14 rounded border border-white/[0.1] bg-[#1F222A] px-1.5 py-0.5 font-mono text-white"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="capture-cue-btn"
                    disabled={project.workspaceMode === 'simulate' || !onCaptureCue}
                    onClick={() => {
                      const num = (project.cues ?? []).length + 1;
                      onCaptureCue?.(`Cue ${num} (Lux ${project.ambientLux})`, cueFadeSec);
                    }}
                    className="rounded bg-emerald-600/25 px-2 py-0.5 font-medium text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/35 disabled:opacity-40"
                  >
                    + Capture Look
                  </button>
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
                    className="rounded bg-[#1F222A] px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/[0.1] disabled:opacity-40"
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
                    className="rounded bg-[#1F222A] px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/[0.1] disabled:opacity-40"
                  >
                    Next
                  </button>
                  {onPatchEnvironment && (
                    <button
                      type="button"
                      disabled={isSimulate}
                      onClick={() =>
                        onPatchEnvironment({
                          ambientLux: project.ambientLux === 0 ? 15 : 0,
                          ambientPreset:
                            project.ambientLux === 0 ? 'dark-ride' : 'full-blackout',
                        })
                      }
                      className="rounded border border-white/[0.1] bg-[#1F222A] px-2 py-0.5 text-[10px] text-slate-200 hover:border-[#2EE6A6]/40 disabled:opacity-40"
                    >
                      {project.ambientLux === 0 ? 'Dark Ride 15 lx' : 'Full Blackout 0 lx'}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(project.cues ?? []).length === 0 ? (
                    <span className="text-[11px] text-slate-500">
                      No cues captured yet. Adjust ambient/fog/projectors and click + Capture Look.
                    </span>
                  ) : (
                    (project.cues ?? []).map((cue) => {
                      const active = project.activeCueId === cue.id;
                      return (
                        <span
                          key={cue.id}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] ${
                            active
                              ? 'bg-[#FF7849]/22 font-semibold text-[#FF7849] ring-1 ring-[#FF7849]/50'
                              : 'bg-[#1F222A] text-[#F5F6FA]'
                          }`}
                        >
                          <button
                            type="button"
                            data-testid={`trigger-cue-${cue.id}`}
                            onClick={() => onTriggerCue?.(cue.id)}
                            className="hover:underline"
                          >
                            {cue.name} ({cue.fadeSec}s)
                          </button>
                          {onDeleteCue && project.workspaceMode !== 'simulate' && (
                            <button
                              type="button"
                              aria-label={`Delete ${cue.name}`}
                              onClick={() => onDeleteCue(cue.id)}
                              className="ml-0.5 text-slate-400 hover:text-rose-400"
                            >
                              ×
                            </button>
                          )}
                        </span>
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
