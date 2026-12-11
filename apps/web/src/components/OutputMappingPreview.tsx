import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MonitorPlay } from 'lucide-react';
import {
  buildCalibrationSpec,
  buildHeadCalibrationSpec,
  detectMediaKind,
  type MediaKind,
  type PolygonMask,
  type ProjectorHead,
  type ScreenGroup,
  type VeldLuxProject,
} from '@veldlux/core';
import {
  createCalibrationTexture,
  createTechnicalPatternTexture,
} from '../lib/calibrationCanvas';
import { loadMediaObjectUrl } from '../lib/mediaLibrary';
import {
  getMediaLoadError,
  getOrLoadMediaTexture,
  getVideoElement,
  isMediaAssetMissing,
} from '../lib/videoTexture';

/**
 * OutputMappingPreview — real per-projector raster preview (Play Dock Steps 2 & 3).
 *
 * Renders exact output frames for:
 * - Procedural `1:1 Metric Calibration Grid` & `Technical Alignment Pattern` (cropped to UV slice)
 * - Custom uploaded / built-in images (`media-library://` or static URLs)
 * - Live shared `HTMLVideoElement` streams (zero duplicate decoders)
 * - Active `PolygonMask` cutouts overlaid on each projector's output raster
 */

interface OutputMappingPreviewProps {
  project: VeldLuxProject;
  selectedId?: string | null;
  onSelectHead: (id: string) => void;
}

type ProceduralPreviewDescriptor =
  | { kind: 'cal-group'; group: ScreenGroup }
  | { kind: 'cal-head'; head: ProjectorHead; index: number }
  | { kind: 'test-pattern'; label: string; color: string };

const ProceduralSliceCanvas: React.FC<{
  descriptor: ProceduralPreviewDescriptor;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number;
  masks?: PolygonMask[];
  label: string;
}> = ({ descriptor, slice, aspect, masks, label }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasW = 240;
  const canvasH = Math.max(68, Math.round(canvasW / Math.max(0.25, aspect)));

  const descriptorKey = useMemo(() => {
    if (descriptor.kind === 'cal-group') {
      return `cg:${descriptor.group.id}:${descriptor.group.name}:${descriptor.group.color}:${descriptor.group.surface?.widthM ?? 0}x${descriptor.group.surface?.heightM ?? 0}`;
    }
    if (descriptor.kind === 'cal-head') {
      return `ch:${descriptor.head.id}:${descriptor.head.name}:${descriptor.head.resX}x${descriptor.head.resY}:${descriptor.index}`;
    }
    return `tp:${descriptor.label}:${descriptor.color}`;
  }, [descriptor]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tex =
      descriptor.kind === 'cal-group'
        ? createCalibrationTexture(buildCalibrationSpec(descriptor.group))
        : descriptor.kind === 'cal-head'
          ? createCalibrationTexture(buildHeadCalibrationSpec(descriptor.head, descriptor.index))
          : createTechnicalPatternTexture(descriptor.label, descriptor.color);

    const src = tex.image as HTMLCanvasElement | undefined;
    if (src && src.width > 0 && src.height > 0) {
      const sx = Math.max(0, slice.uMin) * src.width;
      const sw = Math.max(1, (slice.uMax - slice.uMin) * src.width);
      const sy = Math.max(0, (1 - slice.vMax) * src.height);
      const sh = Math.max(1, (slice.vMax - slice.vMin) * src.height);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    }

    if (masks && masks.length > 0) {
      for (const m of masks) {
        if (!m.points || m.points.length < 3) continue;
        ctx.save();
        ctx.beginPath();
        m.points.forEach((pt, idx) => {
          const px = pt.u * canvas.width;
          const py = (1 - pt.v) * canvas.height;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = m.invert ? 'rgba(34, 211, 238, 0.16)' : 'rgba(9, 13, 20, 0.86)';
        ctx.fill();
        ctx.strokeStyle = m.invert ? '#22d3ee' : '#fb7185';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }

    tex.dispose();
  }, [descriptorKey, slice.uMin, slice.uMax, slice.vMin, slice.vMax, masks, canvasW, canvasH, descriptor]);

  return (
    <canvas
      ref={canvasRef}
      width={canvasW}
      height={canvasH}
      aria-label={`${label} procedural output slice`}
      className="block h-full w-full object-fill"
    />
  );
};

const VideoSliceCanvas: React.FC<{
  url: string;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number;
  label: string;
}> = ({ url, slice, aspect, label }) => {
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
          const sx = Math.max(0, slice.uMin) * vid.videoWidth;
          const sw = Math.max(1, (slice.uMax - slice.uMin) * vid.videoWidth);
          const sy = Math.max(0, (1 - slice.vMax) * vid.videoHeight);
          const sh = Math.max(1, (slice.vMax - slice.vMin) * vid.videoHeight);
          ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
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
  }, [url, slice.uMin, slice.uMax, slice.vMin, slice.vMax]);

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
          {missing ? 'Missing asset' : err ? 'Video error' : 'Decoding video…'}
        </div>
      )}
    </>
  );
};

/** Renders the visible portion of a shared image, video, or procedural pattern for one head's UV slice. */
const SlicePreview: React.FC<{
  url: string;
  mediaKind?: MediaKind;
  procedural?: ProceduralPreviewDescriptor;
  masks?: PolygonMask[];
  selected?: boolean;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number;
  label: string;
}> = ({ url, mediaKind, procedural, masks, selected, slice, aspect, label }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const isLibrary = url.startsWith('media-library://');
  const isVideo =
    url !== '__none__' &&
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

  const wPct = Math.max(5, (slice.uMax - slice.uMin) * 100);
  const hPct = Math.max(5, (slice.vMax - slice.vMin) * 100);
  const showImage = !isVideo && url && url !== '__none__' ? (!isLibrary || objectUrl) : false;

  return (
    <figure
      className={`overflow-hidden rounded border bg-[#0C0D10] transition ${
        selected
          ? 'border-cyan-400 ring-1 ring-cyan-400/50'
          : 'border-white/[0.1] hover:border-slate-500'
      }`}
      style={{ width: '132px' }}
    >
      <div
        className="relative w-full overflow-hidden bg-[#0C0D10]"
        style={{ aspectRatio: `${Math.max(0.45, Math.min(3.2, aspect))}` }}
      >
        {url === '__none__' && procedural ? (
          <ProceduralSliceCanvas
            descriptor={procedural}
            slice={slice}
            aspect={aspect}
            masks={masks}
            label={label}
          />
        ) : isVideo ? (
          <VideoSliceCanvas url={url} slice={slice} aspect={aspect} label={label} />
        ) : showImage && (isLibrary ? objectUrl : url) ? (
          <img
            src={isLibrary ? (objectUrl ?? undefined) : url}
            alt={`${label} output slice`}
            className="absolute"
            style={{
              width: `${(100 / wPct) * 100}%`,
              height: `${(100 / hPct) * 100}%`,
              left: `${-slice.uMin * 100 * (100 / wPct)}%`,
              top: `${-(1 - slice.vMax) * 100 * (100 / hPct)}%`,
              maxWidth: 'none',
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-[10px] text-slate-500">
            {missing ? 'Missing asset' : 'Loading media…'}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-cyan-400/30" />
      </div>
      <figcaption className="truncate px-1.5 py-1 font-mono text-[9px] text-slate-300">
        {label} · U[{slice.uMin.toFixed(2)}–{slice.uMax.toFixed(2)}]
      </figcaption>
    </figure>
  );
};

export const OutputMappingPreview: React.FC<OutputMappingPreviewProps> = ({
  project,
  selectedId,
  onSelectHead,
}) => {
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

  if (independentHeads.length === 0 && rows.length === 0) {
    return (
      <div className="rounded border border-white/[0.08] bg-[#0C0D10] p-3 text-center text-xs text-slate-500">
        No projector outputs yet. Click + Add Projector to add standalone projectors cleanly.
      </div>
    );
  }

  return (
    <div className="w-full space-y-2.5 overflow-y-auto rounded border border-white/[0.08] bg-[#0C0D10] p-2.5">
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-400">
        <MonitorPlay className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
        Live Output Raster Strip — actual per-projector frames, slices & cutout masks
      </p>
      {independentHeads.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-cyan-300">
            Independent Projectors · {independentHeads.length} head{independentHeads.length > 1 ? 's' : ''}
          </p>
          <div className="flex flex-wrap items-start gap-2">
            {independentHeads.map((pj, idx) => {
              const aspect = pj.resX / Math.max(1, pj.resY);
              const mode = pj.mediaMode ?? (pj.customMediaUrl ? 'custom-media' : 'calibration-1to1');
              const mediaUrl = pj.customMediaUrl ?? '';
              const hasMedia = mode === 'custom-media' && mediaUrl.length > 0;
              const procedural: ProceduralPreviewDescriptor =
                mode === 'test-pattern'
                  ? { kind: 'test-pattern', label: pj.name, color: '#22d3ee' }
                  : { kind: 'cal-head', head: pj, index: idx };
              return (
                <button
                  key={pj.id}
                  type="button"
                  onClick={() => onSelectHead(pj.id)}
                  className="text-left"
                  title={`Select ${pj.name} (${pj.resX}×${pj.resY})`}
                >
                  <SlicePreview
                    url={hasMedia ? mediaUrl : '__none__'}
                    mediaKind={pj.mediaKind}
                    procedural={procedural}
                    masks={pj.masks}
                    selected={selectedId === pj.id}
                    slice={{ uMin: 0, uMax: 1, vMin: 0, vMax: 1 }}
                    aspect={aspect}
                    label={pj.name}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {rows.map(({ grp, members }) => {
        const surfaceW = grp.surface?.widthM ?? members[0]!.resX / 100;
        const surfaceH = grp.surface?.heightM ?? surfaceW * 0.6;
        const mediaUrl = grp.mediaUrl ?? '';
        const hasMedia = grp.mediaMode === 'custom-media' && mediaUrl.length > 0;
        const procedural: ProceduralPreviewDescriptor =
          grp.mediaMode === 'test-pattern'
            ? { kind: 'test-pattern', label: grp.name, color: grp.color }
            : { kind: 'cal-group', group: grp };
        return (
          <div key={grp.id} className="space-y-1.5">
            <p className="text-[11px] font-semibold" style={{ color: grp.color }}>
              {grp.name} · {surfaceW.toFixed(1)}×{surfaceH.toFixed(1)} m · {members.length} heads
            </p>
            <div className="flex flex-wrap items-start gap-2">
              {members.map((pj) => (
                <button
                  key={pj.id}
                  type="button"
                  onClick={() => onSelectHead(pj.id)}
                  className="text-left"
                  title={`Select ${pj.name}`}
                >
                  <SlicePreview
                    url={hasMedia ? mediaUrl : '__none__'}
                    mediaKind={grp.mediaKind}
                    procedural={procedural}
                    masks={pj.masks}
                    selected={selectedId === pj.id}
                    slice={pj.slice ?? { uMin: 0, uMax: 1, vMin: 0, vMax: 1 }}
                    aspect={pj.resX / Math.max(1, pj.resY)}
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
