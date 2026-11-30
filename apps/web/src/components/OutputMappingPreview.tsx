import React, { useMemo, useEffect, useState } from 'react';
import { MonitorPlay } from 'lucide-react';
import type { ProjectorHead, ScreenGroup, VeldLuxProject } from '@veldlux/core';
import { loadMediaObjectUrl } from '../lib/mediaLibrary';

/**
 * OutputMappingPreview — per-projector raster preview (Play Dock step 1).
 *
 * Shows exactly what each projector head outputs: its Shared Canvas UV slice
 * of the group's media, proportionally sized by the head's projected surface
 * width so operators see the real on-wall footprint ratio.
 */

interface OutputMappingPreviewProps {
  project: VeldLuxProject;
  onSelectHead: (id: string) => void;
}

/** Renders the visible portion of a shared image for one head's UV slice. */
const SlicePreview: React.FC<{
  url: string;
  slice: { uMin: number; uMax: number; vMin: number; vMax: number };
  aspect: number; // surface width / height
  label: string;
}> = ({ url, slice, aspect, label }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const isLibrary = url.startsWith('media-library://');

  useEffect(() => {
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
  }, [url, isLibrary]);

  const wPct = (slice.uMax - slice.uMin) * 100;
  const hPct = (slice.vMax - slice.vMin) * 100;
  const showImage = url && url !== '__none__' ? (!isLibrary || objectUrl) : false;

  return (
    <figure
      className="overflow-hidden rounded border border-slate-700 bg-[#090d14]"
      style={{ width: `${Math.max(18, Math.min(100, wPct))}%` }}
    >
      <div
        className="relative w-full overflow-hidden bg-slate-950"
        style={{ aspectRatio: `${Math.max(0.1, aspect)}` }}
      >
        {showImage && (isLibrary ? objectUrl : url) ? (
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

  if (rows.length === 0) {
    return (
      <div className="rounded border border-slate-800 bg-[#090d14] p-4 text-center text-xs text-slate-500">
        No projector outputs yet. Add projectors via the Array Placement Tool to
        see their output rasters here.
      </div>
    );
  }

  return (
    <div className="w-full space-y-3 overflow-y-auto rounded border border-slate-800 bg-[#090d14] p-3">
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-400">
        <MonitorPlay className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
        Output Mapping — raster per projector head, sized by projected surface width
      </p>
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
