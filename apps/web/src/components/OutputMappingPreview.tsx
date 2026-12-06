import React, { useMemo, useEffect, useRef, useState } from 'react';
import { MonitorPlay } from 'lucide-react';
import {
  detectMediaKind,
  type MediaKind,
  type ProjectorHead,
  type ScreenGroup,
  type VeldLuxProject,
} from '@veldlux/core';
import { loadMediaObjectUrl } from '../lib/mediaLibrary';
import {
  getMediaLoadError,
  getOrLoadMediaTexture,
  getVideoElement,
  isMediaAssetMissing,
} from '../lib/videoTexture';

/**
 * OutputMappingPreview — per-projector raster preview (Play Dock step 1).
 *
 * Shows exactly what each projector head outputs: its Shared Canvas UV slice
 * of the group's media, proportionally sized by the head's projected surface
 * width so operators see the real on-wall footprint ratio.
 *
 * Video groups reuse the single shared HTMLVideoElement from `videoTexture.ts`
 * (zero duplicate decoders per projector) by blitting each head's UV slice to
 * a lightweight <canvas>.
 */

interface OutputMappingPreviewProps {
  project: VeldLuxProject;
  onSelectHead: (id: string) => void;
}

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
          {missing ? 'Missing asset' : err ? 'Video error' : 'loading video…'}
        </div>
      )}
    </>
  );
};

/** Renders the visible portion of a shared image or video for one head's UV slice. */
const SlicePreview: React.FC<{
  url: string;
  mediaKind?: MediaKind;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number; // surface width / height
  label: string;
}> = ({ url, mediaKind, slice, aspect, label }) => {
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

  const wPct = (slice.uMax - slice.uMin) * 100;
  const hPct = (slice.vMax - slice.vMin) * 100;
  const showImage = !isVideo && url && url !== '__none__' ? (!isLibrary || objectUrl) : false;

  return (
    <figure
      className="overflow-hidden rounded border border-slate-700 bg-[#090d14]"
      style={{ width: `${Math.max(18, Math.min(100, wPct))}%` }}
    >
      <div
        className="relative w-full overflow-hidden bg-slate-950"
        style={{ aspectRatio: `${Math.max(0.1, aspect)}` }}
      >
        {isVideo ? (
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
            {missing ? 'Missing asset' : 'loading…'}
          </div>
        )}
        {/* Slice bounds overlay */}
        <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-cyan-400/40" />
      </div>
      <figcaption className="truncate px-1.5 py-1 text-[9px] text-slate-400">
        {label} · U[{slice.uMin.toFixed(2)}–{slice.uMax.toFixed(2)}]
      </figcaption>
    </figure>
  );
};

export const OutputMappingPreview: React.FC<OutputMappingPreviewProps> = ({
  project,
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
      <div className="rounded border border-slate-800 bg-[#090d14] p-4 text-center text-xs text-slate-500">
        No projector outputs yet. Click + Add Projector to add standalone projectors cleanly.
      </div>
    );
  }

  return (
    <div className="w-full space-y-3 overflow-y-auto rounded border border-slate-800 bg-[#090d14] p-3">
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-400">
        <MonitorPlay className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
        Output Mapping — individual projector frames and optional group slices
      </p>
      {independentHeads.length > 0 && (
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
                  onClick={() => onSelectHead(pj.id)}
                  className="text-left"
                  title={`Select ${pj.name}`}
                >
                  <SlicePreview
                    url={hasMedia ? mediaUrl : '__none__'}
                    mediaKind={pj.mediaKind}
                    slice={{ uMin: 0, uMax: 1, vMin: 0, vMax: 1 }}
                    aspect={aspect}
                    label={`${pj.name} (${pj.mediaMode ?? 'calibration-1to1'})`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {rows.map(({ grp, members }) => {
        const surfaceW = grp.surface?.widthM ?? members[0].resX / 100;
        const surfaceH = grp.surface?.heightM ?? surfaceW * 0.6;
        const aspect = surfaceW / Math.max(0.1, surfaceH);
        const mediaUrl = grp.mediaUrl ?? '';
        const hasMedia = grp.mediaMode === 'custom-media' && mediaUrl.length > 0;
        return (
          <div key={grp.id} className="space-y-1.5">
            <p className="text-[11px] font-semibold" style={{ color: grp.color }}>
              {grp.name} · {surfaceW.toFixed(1)}×{surfaceH.toFixed(1)} m ·{' '}
              {members.length} heads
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
                    slice={
                      pj.slice ?? { uMin: 0, uMax: 1, vMin: 0, vMax: 1 }
                    }
                    aspect={aspect / Math.max(1, members.length)}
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
