import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MonitorPlay, Move, RotateCcw } from 'lucide-react';
import {
  computeMediaUvParams,
  DEFAULT_MEDIA_TRANSFORM,
  detectMediaKind,
  type MediaKind,
  type MediaTransform,
  type ProjectorHead,
  type ScreenGroup,
  type VeldLuxProject,
} from '@veldlux/core';
import { loadMediaObjectUrl } from '../lib/mediaLibrary';
import {
  getMediaLoadError,
  getMediaNaturalAspect,
  getOrLoadMediaTexture,
  getVideoElement,
  isMediaAssetMissing,
} from '../lib/videoTexture';

/**
 * OutputMappingPreview — per-projector raster preview + Interactive Canvas Media Positioner.
 *
 * Renders exact UV slice + `MediaTransform` (pan X/Y, non-uniform/uniform scale X/Y, rotation,
 * and fit/fill/stretch aspect handling) matching the GPU projective fragment shader 1:1.
 */

interface OutputMappingPreviewProps {
  project: VeldLuxProject;
  selectedId?: string | null;
  onSelectHead: (id: string) => void;
  onSetProjectorMedia?: (
    projectorId: string,
    mediaMode: NonNullable<ProjectorHead['mediaMode']>,
    mediaUrl?: string,
    mediaName?: string,
    fitMode?: ProjectorHead['fitMode'],
    mediaKind?: ProjectorHead['mediaKind'],
  ) => void;
  onSetGroupMedia?: (
    groupId: string,
    mediaMode: ScreenGroup['mediaMode'],
    mediaUrl?: string,
    mediaName?: string,
    fitMode?: ScreenGroup['fitMode'],
    mediaKind?: ScreenGroup['mediaKind'],
  ) => void;
  onSetProjectorMediaTransform?: (
    projectorId: string,
    transform: Partial<MediaTransform> | null,
  ) => void;
  onSetGroupMediaTransform?: (
    groupId: string,
    transform: Partial<MediaTransform> | null,
  ) => void;
  defaultShowSlices?: boolean;
}

const VideoSliceCanvas: React.FC<{
  url: string;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number;
  canvasAspect?: number;
  fitMode: 'fill' | 'fit' | 'stretch';
  mediaTransform?: MediaTransform;
  label: string;
}> = ({ url, slice, aspect, canvasAspect, fitMode, mediaTransform, label }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [, setLoadTick] = useState(0);
  const [hasFrame, setHasFrame] = useState(false);

  useEffect(() => {
    setHasFrame(false);
    getOrLoadMediaTexture(url, () => setLoadTick((t) => t + 1), undefined, 'video');

    let rafId = 0;
    let active = true;
    const draw = () => {
      if (!active) return;
      const vid = getVideoElement(url);
      const canvas = canvasRef.current;
      if (vid && canvas && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const naturalAspect = vid.videoWidth / Math.max(1, vid.videoHeight);
          const uv = computeMediaUvParams(
            fitMode,
            canvasAspect ?? aspect,
            mediaTransform,
            naturalAspect,
          );
          ctx.fillStyle = '#03060c';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Render video inside full normalized canvas coordinate system, then project slice window
          const sliceW = Math.max(0.01, slice.uMax - slice.uMin);
          const sliceH = Math.max(0.01, slice.vMax - slice.vMin);
          ctx.save();
          // Convert normalized [0..1] full canvas point to pixel coords in this head's slice canvas
          const fullPxW = canvas.width / sliceW;
          const fullPxH = canvas.height / sliceH;
          const origX = -slice.uMin * fullPxW;
          const origY = -(1 - slice.vMax) * fullPxH;
          ctx.translate(
            origX + (0.5 + uv.offsetU) * fullPxW,
            origY + (0.5 - uv.offsetV) * fullPxH,
          );
          if (Math.abs(uv.sinR) > 1e-4) {
            ctx.rotate(-Math.atan2(uv.sinR, uv.cosR));
          }
          const drawW = fullPxW * uv.effScaleU;
          const drawH = fullPxH * uv.effScaleV;
          ctx.drawImage(vid, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
          setHasFrame((prev) => (prev ? prev : true));
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };
    rafId = window.requestAnimationFrame(draw);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [
    url,
    slice.uMin,
    slice.uMax,
    slice.vMin,
    slice.vMax,
    aspect,
    canvasAspect,
    fitMode,
    mediaTransform?.offsetX,
    mediaTransform?.offsetY,
    mediaTransform?.scaleX,
    mediaTransform?.scaleY,
    mediaTransform?.rotationDeg,
  ]);

  const missing = isMediaAssetMissing(url);
  const err = getMediaLoadError(url);
  const canvasW = 240;
  const canvasH = Math.max(60, Math.round(canvasW / Math.max(0.2, aspect)));

  return (
    <>
      <canvas
        ref={canvasRef}
        width={canvasW}
        height={canvasH}
        aria-label={`${label} video output slice`}
        className={`h-full w-full object-fill ${hasFrame ? 'block' : 'hidden'}`}
      />
      {!hasFrame && (
        <div className="flex h-full items-center justify-center px-1 text-center text-[10px] text-slate-500">
          {missing ? 'Missing asset' : err ? 'Video error' : 'loading video…'}
        </div>
      )}
    </>
  );
};

/** Renders the visible portion of a shared/independent image or video with exact canvas transform. */
const SlicePreview: React.FC<{
  url: string;
  mediaKind?: MediaKind;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number;
  canvasAspect?: number;
  fitMode?: 'fill' | 'fit' | 'stretch';
  mediaTransform?: MediaTransform;
  label: string;
  selected?: boolean;
  fillStage?: boolean;
}> = ({
  url,
  mediaKind,
  slice,
  aspect,
  canvasAspect,
  fitMode = 'stretch',
  mediaTransform,
  label,
  selected = false,
  fillStage = false,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [naturalAspect, setNaturalAspect] = useState<number | undefined>(() =>
    url && url !== '__none__' ? getMediaNaturalAspect(url) : undefined,
  );
  const [missing, setMissing] = useState(false);
  const isLibrary = url.startsWith('media-library://');
  const isDataImage = url.startsWith('data:image/');
  const isVideo =
    url !== '__none__' &&
    !isDataImage &&
    (mediaKind === 'video' ||
      !!getVideoElement(url) ||
      (!isLibrary && detectMediaKind(url) === 'video'));

  useEffect(() => {
    if (isVideo || url === '__none__') {
      setObjectUrl(null);
      setMissing(false);
      return;
    }
    let revoked: string | null = null;
    let cancelled = false;
    setMissing(false);
    if (isLibrary) {
      loadMediaObjectUrl(url.slice('media-library://'.length))
        .then((u) => {
          if (cancelled) {
            if (u) URL.revokeObjectURL(u);
            return;
          }
          if (u) {
            setObjectUrl(u);
            revoked = u;
          } else {
            setObjectUrl(null);
            setMissing(true);
          }
        })
        .catch(() => {
          if (!cancelled) setMissing(true);
        });
    } else {
      setObjectUrl(url);
    }
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [url, isLibrary, isVideo]);

  const wPct = Math.max(1, (slice.uMax - slice.uMin) * 100);
  const hPct = Math.max(1, (slice.vMax - slice.vMin) * 100);
  const showImage = !isVideo && url && url !== '__none__' ? (!isLibrary || objectUrl) : false;

  const uvParams = computeMediaUvParams(
    fitMode,
    canvasAspect ?? aspect,
    mediaTransform,
    naturalAspect ?? (url !== '__none__' ? getMediaNaturalAspect(url) : undefined),
  );
  const rotDegFloat = (Math.atan2(uvParams.sinR, uvParams.cosR) * 180) / Math.PI;

  return (
    <figure
      className={
        fillStage
          ? 'pointer-events-none h-full w-full overflow-hidden bg-black'
          : `overflow-hidden rounded border bg-[#05080f] ${
              selected ? 'border-cyan-400 ring-1 ring-cyan-400/50' : 'border-slate-700'
            }`
      }
      style={fillStage ? undefined : { width: `${Math.max(18, Math.min(100, wPct))}%` }}
    >
      <div
        className={fillStage ? 'relative h-full w-full overflow-hidden bg-black' : 'relative w-full overflow-hidden bg-black'}
        style={fillStage ? undefined : { aspectRatio: `${Math.max(0.1, aspect)}` }}
      >
        {isVideo ? (
          <VideoSliceCanvas
            url={url}
            slice={slice}
            aspect={aspect}
            canvasAspect={canvasAspect}
            fitMode={fitMode}
            mediaTransform={mediaTransform}
            label={label}
          />
        ) : showImage && (isLibrary ? objectUrl : url) ? (
          <div
            className="relative h-full w-full overflow-hidden"
            style={{
              width: `${(100 / wPct) * 100}%`,
              height: `${(100 / hPct) * 100}%`,
              left: `${-slice.uMin * 100 * (100 / wPct)}%`,
              top: `${-(1 - slice.vMax) * 100 * (100 / hPct)}%`,
            }}
          >
            <img
              src={isLibrary ? (objectUrl ?? undefined) : url}
              alt={`${label} output slice`}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setNaturalAspect(el.naturalWidth / el.naturalHeight);
                }
              }}
              className="pointer-events-none absolute max-w-none select-none"
              style={{
                width: `${uvParams.effScaleU * 100}%`,
                height: `${uvParams.effScaleV * 100}%`,
                left: `${(0.5 + uvParams.offsetU) * 100}%`,
                top: `${(0.5 - uvParams.offsetV) * 100}%`,
                transform: `translate(-50%, -50%) rotate(${-rotDegFloat}deg)`,
              }}
            />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-[10px] text-slate-500">
            {missing ? 'Missing asset' : 'No custom media'}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-cyan-400/35" />
      </div>
      {!fillStage && (
        <figcaption className="truncate px-1.5 py-1 text-[9px] text-slate-400">
          {label} · U[{slice.uMin.toFixed(2)}–{slice.uMax.toFixed(2)}]
        </figcaption>
      )}
    </figure>
  );
};

export const OutputMappingPreview: React.FC<OutputMappingPreviewProps> = ({
  project,
  selectedId,
  onSelectHead,
  onSetProjectorMedia,
  onSetGroupMedia,
  onSetProjectorMediaTransform,
  onSetGroupMediaTransform,
  defaultShowSlices = true,
}) => {
  const isSimulate = project.workspaceMode === 'simulate';
  const [showSlices, setShowSlices] = useState(defaultShowSlices);
  const groupIds = useMemo(
    () => new Set(project.groups.map((g: ScreenGroup) => g.id)),
    [project.groups],
  );
  const independentHeads = useMemo(
    () =>
      project.projectors.filter(
        (p: ProjectorHead) => !p.groupId || !groupIds.has(p.groupId),
      ),
    [project.projectors, groupIds],
  );
  const rows = useMemo(() => {
    return project.groups
      .map((grp: ScreenGroup) => {
        const members = project.projectors.filter(
          (p: ProjectorHead) => p.groupId === grp.id,
        );
        return { grp, members };
      })
      .filter((r) => r.members.length > 0);
  }, [project.groups, project.projectors]);

  const [editTarget, setEditTarget] = useState<{ kind: 'projector' | 'group'; id: string } | null>(
    null,
  );
  const [lockAspectScale, setLockAspectScale] = useState(true);

  const prevSelectedIdRef = useRef<string | null | undefined>(selectedId);
  // Sync editTarget ONLY when external scene selection actually changes, preserving direct pill clicks
  useEffect(() => {
    if (prevSelectedIdRef.current === selectedId) return;
    prevSelectedIdRef.current = selectedId;
    if (!selectedId) return;
    const selPj = project.projectors.find((p) => p.id === selectedId);
    if (!selPj) return;
    if (selPj.groupId && groupIds.has(selPj.groupId)) {
      setEditTarget({ kind: 'group', id: selPj.groupId });
    } else {
      setEditTarget({ kind: 'projector', id: selPj.id });
    }
  }, [selectedId, project.projectors, groupIds]);

  // Prioritize explicit user click (editTarget) before falling back to first available target
  const resolvedTarget = useMemo((): { kind: 'projector' | 'group'; id: string } | null => {
    if (editTarget) {
      if (editTarget.kind === 'projector' && independentHeads.some((p) => p.id === editTarget.id)) {
        return editTarget;
      }
      if (editTarget.kind === 'group' && project.groups.some((g) => g.id === editTarget.id)) {
        return editTarget;
      }
    }
    if (selectedId) {
      const selPj = project.projectors.find((p) => p.id === selectedId);
      if (selPj) {
        if (selPj.groupId && groupIds.has(selPj.groupId)) {
          return { kind: 'group', id: selPj.groupId };
        }
        return { kind: 'projector', id: selPj.id };
      }
    }
    if (independentHeads[0]) return { kind: 'projector', id: independentHeads[0].id };
    if (rows[0]) return { kind: 'group', id: rows[0].grp.id };
    return null;
  }, [selectedId, editTarget, project.projectors, project.groups, groupIds, independentHeads, rows]);

  const activeData = useMemo(() => {
    if (!resolvedTarget) return null;
    if (resolvedTarget.kind === 'projector') {
      const pj = project.projectors.find((p) => p.id === resolvedTarget.id);
      if (!pj) return null;
      return {
        kind: 'projector' as const,
        id: pj.id,
        name: pj.name,
        mediaMode: pj.mediaMode ?? 'calibration-1to1',
        mediaUrl: pj.customMediaUrl,
        mediaName: pj.mediaName,
        mediaKind: pj.mediaKind,
        fitMode: pj.fitMode ?? 'stretch',
        aspect: pj.resX / Math.max(1, pj.resY),
        transform: pj.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM,
        sliceCount: 1,
      };
    }
    const grp = project.groups.find((g) => g.id === resolvedTarget.id);
    if (!grp) return null;
    const members = project.projectors.filter((p) => p.groupId === grp.id);
    const surfaceW = grp.surface?.widthM ?? ((members[0]?.resX ?? 1920) / 100);
    const surfaceH = grp.surface?.heightM ?? surfaceW * 0.6;
    return {
      kind: 'group' as const,
      id: grp.id,
      name: grp.name,
      mediaMode: grp.mediaMode,
      mediaUrl: grp.mediaUrl,
      mediaName: grp.mediaName,
      mediaKind: grp.mediaKind,
      fitMode: grp.fitMode,
      aspect: surfaceW / Math.max(0.1, surfaceH),
      transform: grp.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM,
      sliceCount: Math.max(1, members.length),
    };
  }, [resolvedTarget, project.projectors, project.groups]);

  // Pointer drag state with global window listeners for smooth canvas pan & corner resize
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const patchRef = useRef<(patch: Partial<MediaTransform> | null) => void>(() => {});
  const lockAspectRef = useRef(lockAspectScale);
  lockAspectRef.current = lockAspectScale;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const patchActiveTransform = (patch: Partial<MediaTransform> | null) => {
    if (!activeData || isSimulate) return;
    if (activeData.kind === 'projector') {
      onSetProjectorMediaTransform?.(activeData.id, patch);
    } else {
      onSetGroupMediaTransform?.(activeData.id, patch);
    }
  };
  patchRef.current = patchActiveTransform;

  const startStageDrag = (mode: 'pan' | 'resize', clientX: number, clientY: number) => {
    if (!activeData || isSimulate) return;
    dragCleanupRef.current?.();
    const orig = activeData.transform;
    const onMove = (ev: MouseEvent) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxNorm = (ev.clientX - clientX) / rect.width;
      const dyNorm = (ev.clientY - clientY) / rect.height;
      if (mode === 'pan') {
        patchRef.current({
          offsetX: Math.round(Math.max(-1.2, Math.min(1.2, orig.offsetX + dxNorm)) * 1000) / 1000,
          offsetY: Math.round(Math.max(-1.2, Math.min(1.2, orig.offsetY - dyNorm)) * 1000) / 1000,
        });
      } else {
        const nextScaleX =
          Math.round(Math.max(0.15, Math.min(4.0, orig.scaleX + dxNorm * 2)) * 100) / 100;
        const nextScaleY = lockAspectRef.current
          ? nextScaleX
          : Math.round(Math.max(0.15, Math.min(4.0, orig.scaleY + dyNorm * 2)) * 100) / 100;
        patchRef.current({ scaleX: nextScaleX, scaleY: nextScaleY });
      }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('mouseup', cleanup);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('mouseup', cleanup);
  };

  if (independentHeads.length === 0 && rows.length === 0) {
    return (
      <div className="rounded border border-slate-800 bg-[#090d14] p-4 text-center text-xs text-slate-500">
        No projector outputs yet. Click + Add Projector to add standalone projectors cleanly.
      </div>
    );
  }

  return (
    <div className="w-full space-y-3 overflow-y-auto rounded border border-slate-800 bg-[#090d14] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-400">
          <MonitorPlay className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
          Output Mapping — Individual Projector & Group Canvas Preview
        </p>
        {(independentHeads.length > 0 || rows.length > 0) && (
          <div className="flex flex-wrap items-center gap-1">
            {independentHeads.map((pj) => (
              <button
                key={pj.id}
                type="button"
                onClick={() => {
                  setEditTarget({ kind: 'projector', id: pj.id });
                  onSelectHead(pj.id);
                }}
                className={`rounded px-2 py-0.5 text-[10px] ${
                  activeData?.kind === 'projector' && activeData.id === pj.id
                    ? 'bg-cyan-500/25 font-semibold text-cyan-200 ring-1 ring-cyan-400/50'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {pj.name}
              </button>
            ))}
            {rows.map(({ grp }) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => setEditTarget({ kind: 'group', id: grp.id })}
                className={`rounded px-2 py-0.5 text-[10px] ${
                  activeData?.kind === 'group' && activeData.id === grp.id
                    ? 'bg-emerald-500/25 font-semibold text-emerald-200 ring-1 ring-emerald-400/50'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Grp: {grp.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowSlices((s) => !s)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white"
            >
              {showSlices ? 'Hide Output Grid' : `Show Output Grid (${independentHeads.length + rows.length})`}
            </button>
          </div>
        )}
      </div>

      {/* Interactive Canvas Media Positioner & Resizer */}
      {activeData && (onSetProjectorMediaTransform || onSetGroupMediaTransform) && (
        <div
          data-testid="canvas-media-editor"
          className="flex flex-wrap items-center gap-3 rounded-md border border-cyan-500/25 bg-[#070a10] p-2.5"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-300">
              <span className="flex items-center gap-1 font-semibold text-cyan-200">
                <Move className="h-3 w-3" />
                Canvas Stage: {activeData.name}
              </span>
              <span className="font-mono text-[9px] text-slate-400">
                Drag = Geser · Sudut = Ubah Ukuran
              </span>
            </div>
            <div
              ref={stageRef}
              data-testid="canvas-media-stage"
              onMouseDown={(e) => startStageDrag('pan', e.clientX, e.clientY)}
              className="relative w-56 max-h-36 cursor-move overflow-hidden rounded border border-cyan-500/40 bg-black select-none touch-none"
              style={{ aspectRatio: `${Math.max(0.6, Math.min(3.5, activeData.aspect))}` }}
            >
              <SlicePreview
                url={
                  activeData.mediaMode === 'custom-media' && activeData.mediaUrl
                    ? activeData.mediaUrl
                    : '__none__'
                }
                mediaKind={activeData.mediaKind}
                slice={{ uMin: 0, uMax: 1, vMin: 0, vMax: 1 }}
                aspect={activeData.aspect}
                fitMode={activeData.fitMode}
                mediaTransform={activeData.transform}
                label={activeData.name}
                selected
                fillStage
              />
              {/* Bottom-right resize handle */}
              {!isSimulate && (
                <button
                  type="button"
                  data-testid="canvas-media-resize-handle"
                  aria-label="Resize media in canvas"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    startStageDrag('resize', e.clientX, e.clientY);
                  }}
                  className="absolute bottom-1 right-1 z-10 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-cyan-200 bg-cyan-500/80 hover:bg-cyan-400"
                  title="Tarik untuk mengubah ukuran gambar pada proyektor"
                />
              )}
            </div>
          </div>

          <div className="min-w-[260px] flex-1 space-y-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-slate-400">Fit:</span>
                {(['fit', 'fill', 'stretch'] as const).map((fm) => (
                  <button
                    key={fm}
                    type="button"
                    disabled={isSimulate}
                    data-testid={`canvas-fit-${fm}`}
                    onClick={() => {
                      if (activeData.kind === 'projector') {
                        onSetProjectorMedia?.(
                          activeData.id,
                          activeData.mediaMode,
                          activeData.mediaUrl,
                          activeData.mediaName,
                          fm,
                          activeData.mediaKind,
                        );
                      } else {
                        onSetGroupMedia?.(
                          activeData.id,
                          activeData.mediaMode,
                          activeData.mediaUrl,
                          activeData.mediaName,
                          fm,
                          activeData.mediaKind,
                        );
                      }
                    }}
                    className={`rounded px-2 py-0.5 text-[10px] uppercase disabled:opacity-40 ${
                      activeData.fitMode === fm
                        ? 'bg-cyan-500/25 font-semibold text-cyan-200 ring-1 ring-cyan-500/40'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {fm}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={lockAspectScale}
                    onChange={(e) => setLockAspectScale(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  Lock Scale
                </label>
                <button
                  type="button"
                  disabled={isSimulate}
                  data-testid="canvas-media-reset-btn"
                  onClick={() => patchActiveTransform(null)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Center
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4">
              <label className="block">
                <span className="flex justify-between text-[10px] text-slate-400">
                  <span>Geser X</span>
                  <span className="font-mono text-cyan-200">
                    {Math.round(activeData.transform.offsetX * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  data-testid="canvas-offset-x"
                  min={-1}
                  max={1}
                  step={0.01}
                  disabled={isSimulate}
                  value={activeData.transform.offsetX}
                  onChange={(e) => patchActiveTransform({ offsetX: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="block">
                <span className="flex justify-between text-[10px] text-slate-400">
                  <span>Geser Y</span>
                  <span className="font-mono text-cyan-200">
                    {Math.round(activeData.transform.offsetY * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  data-testid="canvas-offset-y"
                  min={-1}
                  max={1}
                  step={0.01}
                  disabled={isSimulate}
                  value={activeData.transform.offsetY}
                  onChange={(e) => patchActiveTransform({ offsetY: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="block">
                <span className="flex justify-between text-[10px] text-slate-400">
                  <span>Ukuran W</span>
                  <span className="font-mono text-cyan-200">
                    {Math.round(activeData.transform.scaleX * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  data-testid="canvas-scale-x"
                  min={0.15}
                  max={3}
                  step={0.01}
                  disabled={isSimulate}
                  value={activeData.transform.scaleX}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    patchActiveTransform(
                      lockAspectScale ? { scaleX: v, scaleY: v } : { scaleX: v },
                    );
                  }}
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="block">
                <span className="flex justify-between text-[10px] text-slate-400">
                  <span>Ukuran H</span>
                  <span className="font-mono text-cyan-200">
                    {Math.round(activeData.transform.scaleY * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  data-testid="canvas-scale-y"
                  min={0.15}
                  max={3}
                  step={0.01}
                  disabled={isSimulate || lockAspectScale}
                  value={activeData.transform.scaleY}
                  onChange={(e) => patchActiveTransform({ scaleY: Number(e.target.value) })}
                  className="w-full accent-cyan-400 disabled:opacity-50"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {showSlices && independentHeads.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-cyan-300">
            Independent Projectors · {independentHeads.length} head{independentHeads.length > 1 ? 's' : ''}
          </p>
          <div className="flex flex-wrap items-start gap-2">
            {independentHeads.map((pj) => {
              const aspect = pj.resX / Math.max(1, pj.resY);
              const mediaUrl = pj.customMediaUrl ?? '';
              const hasMedia = pj.mediaMode === 'custom-media' && mediaUrl.length > 0;
              return (
                <button
                  key={pj.id}
                  type="button"
                  onClick={() => {
                    setEditTarget({ kind: 'projector', id: pj.id });
                    onSelectHead(pj.id);
                  }}
                  className="text-left"
                  title={`Select ${pj.name}`}
                >
                  <SlicePreview
                    url={hasMedia ? mediaUrl : '__none__'}
                    mediaKind={pj.mediaKind}
                    slice={{ uMin: 0, uMax: 1, vMin: 0, vMax: 1 }}
                    aspect={aspect}
                    fitMode={pj.fitMode ?? 'stretch'}
                    mediaTransform={pj.mediaTransform}
                    selected={activeData?.kind === 'projector' && activeData.id === pj.id}
                    label={`${pj.name} (${pj.mediaMode ?? 'calibration-1to1'})`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {showSlices && rows.map(({ grp, members }) => {
        const surfaceW = grp.surface?.widthM ?? members[0].resX / 100;
        const surfaceH = grp.surface?.heightM ?? surfaceW * 0.6;
        const aspect = surfaceW / Math.max(0.1, surfaceH);
        const mediaUrl = grp.mediaUrl ?? '';
        const hasMedia = grp.mediaMode === 'custom-media' && mediaUrl.length > 0;
        return (
          <div key={grp.id} className="space-y-1.5">
            <button
              type="button"
              onClick={() => setEditTarget({ kind: 'group', id: grp.id })}
              className="text-left text-[11px] font-semibold hover:underline"
              style={{ color: grp.color }}
            >
              {grp.name} · {surfaceW.toFixed(1)}×{surfaceH.toFixed(1)} m ·{' '}
              {members.length} heads
            </button>
            <div className="flex flex-wrap items-start gap-2">
              {members.map((pj) => (
                <button
                  key={pj.id}
                  type="button"
                  onClick={() => {
                    setEditTarget({ kind: 'group', id: grp.id });
                    onSelectHead(pj.id);
                  }}
                  className="text-left"
                  title={`Select ${pj.name}`}
                >
                  <SlicePreview
                    url={hasMedia ? mediaUrl : '__none__'}
                    mediaKind={grp.mediaKind}
                    slice={
                      pj.slice ?? { uMin: 0, uMax: 1, vMin: 0, vMax: 1 }
                    }
                    aspect={aspect / Math.max(1, members.length)}
                    canvasAspect={aspect}
                    fitMode={grp.fitMode}
                    mediaTransform={grp.mediaTransform}
                    selected={activeData?.kind === 'group' && activeData.id === grp.id}
                    label={pj.name}
                  />
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
