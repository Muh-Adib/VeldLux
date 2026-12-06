import React, { useEffect, useState } from 'react';
import { OutputMappingPreview } from './OutputMappingPreview';
import {
  Check,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  findMissingMediaGroups,
  measureHead,
  parseMediaLibraryRef,
  solveGroupSeams,
  toMediaLibraryRef,
  type CornerPinWarp,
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
  onNotify?: (msg: string) => void;
  onUpdateWarpAndMasks: (id: string, cornerPin?: CornerPinWarp, masks?: PolygonMask[]) => void;
  onApplyAllShowArt: () => void;
  walkthroughProgress: number;
  onWalkthroughProgress: (v: number) => void;
  onCaptureCue?: (name: string, fadeSec: number) => void;
  onTriggerCue?: (id: string) => void;
  onDeleteCue?: (id: string) => void;
}

const STEPS: Array<{ id: PlayDockStep; num: number; label: string }> = [
  { id: 'outputs', num: 1, label: 'Outputs' },
  { id: 'surfaces', num: 2, label: 'Surfaces' },
  { id: 'input', num: 3, label: 'Input Media' },
  { id: 'soft-edge', num: 4, label: 'Soft Edge' },
  { id: 'masks', num: 5, label: 'Warp & Masks' },
  { id: 'show', num: 6, label: 'Show & Walk' },
];

export const PlayDock: React.FC<PlayDockProps> = ({
  project,
  qc,
  selectedId,
  expanded,
  onToggleExpand,
  onSelectHead,
  onStep,
  onDetectSurfaces,
  onUpdateGroup,
  onGroupBlend,
  onSetGroupMedia,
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
  const [libraryAssets, setLibraryAssets] = useState<MediaAssetMeta[]>([]);
  const [uploadingGroupId, setUploadingGroupId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [, setTransportTick] = useState(0);

  const hasVideoGroup =
    project.activeStep === 'input' &&
    project.groups.some((g) => g.mediaMode === 'custom-media' && g.mediaKind === 'video' && !!g.mediaUrl);

  useEffect(() => {
    if (!hasVideoGroup) return;
    const id = window.setInterval(() => setTransportTick((t) => t + 1), 250);
    return () => window.clearInterval(id);
  }, [hasVideoGroup]);

  useEffect(() => {
    if (project.activeStep !== 'input') return;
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
  }, [project.activeStep, project.id]);

  const missingGroupIds = new Set(
    findMissingMediaGroups(project, new Set(libraryAssets.map((a) => a.id))).map((m) => m.groupId),
  );

  // Solve seams across ALL ScreenGroups (walls + floor!)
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
    if (!dragCorner || !activeHead) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, Math.round(((e.clientX - rect.left) / rect.width) * 100) / 100));
    const v = Math.max(
      0,
      Math.min(1, Math.round((1 - (e.clientY - rect.top) / rect.height) * 100) / 100),
    );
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

  return (
    <section
      aria-label="Play Dock mapping pipeline"
      className={`flex shrink-0 flex-col border-t border-slate-800 bg-[#0d121b] text-xs transition-all ${
        expanded ? 'h-72' : 'h-48'
      }`}
    >
      {/* 6-Step Header Bar */}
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
                <Check className="h-3 w-3 text-emerald-400/80" />
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 text-[11px] text-slate-300">
          <span>
            Wall+Floor Seams:{' '}
            <strong className="font-mono text-emerald-300">
              {healthyCount}/{allSeams.length} healthy
            </strong>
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
            Detect & Slice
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
        </div>
      </div>

      {/* Stage-Specific Body */}
      <div className="flex flex-1 items-stretch gap-3 overflow-x-auto px-3 py-2">
        {/* ====================================================================
         * STEP 1: OUTPUTS (Projector Roster & On-Face Diagnostics)
         * ================================================================== */}
        {project.activeStep === 'outputs' && (
          <div className="w-full space-y-2">
            <OutputMappingPreview project={project} onSelectHead={onSelectHead} />
          <div className="w-full overflow-y-auto rounded border border-slate-800 bg-[#090d14]">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="sticky top-0 bg-[#0f141e] text-slate-400">
                <tr>
                  <th className="px-2.5 py-1.5">Output Head</th>
                  <th className="px-2.5 py-1.5">Group</th>
                  <th className="px-2.5 py-1.5">Signal</th>
                  <th className="px-2.5 py-1.5">Throw</th>
                  <th className="px-2.5 py-1.5">Center Lux</th>
                  <th className="px-2.5 py-1.5">Pitch</th>
                  <th className="px-2.5 py-1.5">Shared UV Slice</th>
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
                      <td className="px-2.5 py-1">{grp?.name ?? pj.groupId}</td>
                      <td className="px-2.5 py-1 font-mono">
                        {pj.resX}×{pj.resY}
                      </td>
                      <td className="px-2.5 py-1 font-mono">{tel.axialThrowM.toFixed(2)} m</td>
                      <td className="px-2.5 py-1 font-mono text-amber-300">{tel.centerLux} lx</td>
                      <td className="px-2.5 py-1 font-mono">{tel.pixelDensityMmPerPx} mm/px</td>
                      <td className="px-2.5 py-1 font-mono text-slate-400">
                        {pj.slice ? `U[${pj.slice.uMin.toFixed(2)}..${pj.slice.uMax.toFixed(2)}]` : '0..1'}
                      </td>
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
          </div>
        )}

        {/* ====================================================================
         * STEP 2: SURFACES (Planar / Cylinder Surface Detection & UV Slicing)
         * ================================================================== */}
        {project.activeStep === 'surfaces' &&
          project.groups.map((grp) => {
            const count = project.projectors.filter((p) => p.groupId === grp.id).length;
            return (
              <div
                key={grp.id}
                className="flex min-w-[275px] flex-1 flex-col justify-between rounded-md border border-slate-800 bg-[#090d14] p-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: grp.color }} />
                    <span>{grp.name}</span>
                  </div>
                  <span className="font-mono text-[11px] text-cyan-300">
                    {grp.surface ? `${grp.surface.widthM} × ${grp.surface.heightM} m` : 'Unbound'}
                  </span>
                </div>

                <div className="my-1.5 text-[11px] text-slate-400">
                  {count} Projector Heads · Fold Mask &gt;
                  {grp.surface?.foldMaskAngleDeg ?? 81}° · Shared Canvas Active
                </div>

                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label={`${grp.name} canvas geometry`}
                    value={grp.canvasShape ?? 'planar'}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...grp,
                        canvasShape: e.target.value as 'planar' | 'cylinder',
                      })
                    }
                    className="rounded border border-slate-700 bg-[#0f141e] px-2 py-1 text-[11px] text-slate-200"
                  >
                    <option value="planar">Planar Surface</option>
                    <option value="cylinder">Curved / Cylinder Canvas</option>
                  </select>

                  <button
                    type="button"
                    onClick={onDetectSurfaces}
                    className="rounded bg-cyan-500/20 px-2.5 py-1 text-[11px] font-medium text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
                  >
                    Re-Slice UVs
                  </button>
                </div>
              </div>
            );
          })}

        {/* ====================================================================
         * STEP 3: INPUT MEDIA LIBRARY (Built-in Magic Splash Art + Media Library)
         * ================================================================== */}
        {project.activeStep === 'input' &&
          project.groups.map((grp) => {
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
                {uploadError && (
                  <p className="mt-1 truncate text-[10px] text-rose-400" role="alert">
                    {uploadError}
                  </p>
                )}
              </div>
            );
          })}

        {/* ====================================================================
         * STEP 4: SOFT EDGE (Wall + Floor Seam Matrix & Transfer Curves)
         * ================================================================== */}
        {project.activeStep === 'soft-edge' &&
          project.groups.map((grp) => {
            const grpSeams = solveGroupSeams(grp, project.projectors, project.venue);
            return (
              <div
                key={grp.id}
                className="flex min-w-[295px] flex-1 flex-col justify-between rounded-md border border-slate-800 bg-[#090d14] p-2.5"
              >
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 font-semibold text-white">
                    <input
                      type="checkbox"
                      checked={grp.blendEnabled}
                      onChange={(e) => onGroupBlend(grp.id, e.target.checked, grp.blendCurve)}
                      className="accent-cyan-400"
                    />
                    <span>{grp.name}</span>
                  </label>

                  <select
                    aria-label={`${grp.name} blend curve`}
                    value={grp.blendCurve}
                    onChange={(e) =>
                      onGroupBlend(grp.id, grp.blendEnabled, e.target.value as SoftEdgeCurve)
                    }
                    className="rounded border border-slate-700 bg-[#0f141e] px-2 py-0.5 text-[11px] text-slate-200"
                  >
                    <option value="s-curve">S-Curve (1.00× Sum)</option>
                    <option value="gamma22">Gamma 2.2</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>

                <div className="mt-1.5 flex flex-wrap gap-1 overflow-y-auto max-h-20">
                  {grpSeams.length === 0 ? (
                    <span className="text-[11px] text-slate-500">No overlapping pairs</span>
                  ) : (
                    grpSeams.map((sm) => (
                      <span
                        key={sm.id}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          sm.status === 'healthy'
                            ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/30'
                        }`}
                        title={`${sm.headA} ↔ ${sm.headB} (${sm.overlapMeters}m, lum sum ${sm.luminanceSumMin}..${sm.luminanceSumMax}x)`}
                      >
                        {sm.headA}↔{sm.headB}: {sm.overlapPct}%
                      </span>
                    ))
                  )}
                </div>
              </div>
            );
          })}

        {/* ====================================================================
         * STEP 5: WARP & MASKS (Interactive 2D Corner-Pin & Polygon Mask Editor)
         * ================================================================== */}
        {project.activeStep === 'masks' && activeHead && (
          <div className="flex w-full items-center gap-4 rounded-md border border-slate-800 bg-[#090d14] p-2.5">
            {/* Interactive Raster SVG */}
            <svg
              viewBox="0 0 320 200"
              onPointerMove={handleCornerPointerMove}
              onPointerUp={() => setDragCorner(null)}
              onPointerLeave={() => setDragCorner(null)}
              className="h-full w-64 shrink-0 rounded border border-slate-700 bg-[#05080e] select-none"
              aria-label={`Corner Pin and Polygon Mask canvas for ${activeHead.name}`}
            >
              {/* Raster Grid */}
              {[1, 2, 3].map((i) => (
                <g key={i}>
                  <line x1={i * 80} y1={0} x2={i * 80} y2={200} stroke="#1e293b" />
                  <line x1={0} y1={i * 50} x2={320} y2={i * 50} stroke="#1e293b" />
                </g>
              ))}

              {/* Active Polygon Masks */}
              {activeHead.masks.map((m) => (
                <polygon
                  key={m.id}
                  points={m.points.map((p) => `${p.u * 320},${(1 - p.v) * 200}`).join(' ')}
                  fill={m.invert ? 'rgba(34, 211, 238, 0.25)' : 'rgba(244, 63, 94, 0.48)'}
                  stroke={m.invert ? '#22d3ee' : '#fb7185'}
                  strokeWidth="2"
                />
              ))}

              {/* Corner Pin Quad */}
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

            {/* Mask & Warp Controls */}
            <div className="flex flex-1 flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-semibold text-white">
                    Raster Warp & Cutout Masks — {activeHead.name}
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Drag cyan Corner-Pin handles (`NW/NE/SE/SW`) on the raster preview or add
                    feathered blackout masks for structural pillars & doorways.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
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
                  className="flex items-center gap-1 rounded bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/30"
                >
                  <Scissors className="h-3.5 w-3.5" />+ Pillar Mask
                </button>

                <button
                  type="button"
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
                  className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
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
                  className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
                >
                  Reset Warp & Masks ({activeHead.masks.length})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
         * STEP 6: SHOW & WALKTHROUGH (Timeline + Sector Cues + WASD Eye-Level)
         * ================================================================== */}
        {project.activeStep === 'show' && (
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
                  className="w-14 rounded border border-slate-700 bg-[#0f141e] px-1.5 py-0.5 font-mono text-white"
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
                (project.cues ?? []).map((cue) => {
                  const active = project.activeCueId === cue.id;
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
                        title={`Go "${cue.name}" (fade ${cue.fadeSec}s)`}
                      >
                        Go: {cue.name} ({cue.fadeSec}s)
                      </button>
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
    </section>
  );
};
