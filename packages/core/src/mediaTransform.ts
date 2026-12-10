import type {
  MediaSequence,
  MediaSequenceItem,
  MediaTransform,
  ProjectorHead,
  ScreenGroup,
} from './types';

export const DEFAULT_MEDIA_TRANSFORM: MediaTransform = {
  offsetX: 0,
  offsetY: 0,
  scaleX: 1,
  scaleY: 1,
  rotationDeg: 0,
};

export interface MediaUvParams {
  effScaleU: number;
  effScaleV: number;
  offsetU: number;
  offsetV: number;
  cosR: number;
  sinR: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function finiteOr(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeMediaTransform(t?: Partial<MediaTransform> | null): MediaTransform {
  if (!t) return { ...DEFAULT_MEDIA_TRANSFORM };
  const rawAspect =
    typeof t.sourceAspect === 'number' && Number.isFinite(t.sourceAspect) && t.sourceAspect > 0.05
      ? clamp(t.sourceAspect, 0.05, 20)
      : undefined;
  return {
    offsetX: clamp(finiteOr(t.offsetX, 0), -1.5, 1.5),
    offsetY: clamp(finiteOr(t.offsetY, 0), -1.5, 1.5),
    scaleX: clamp(finiteOr(t.scaleX, 1), 0.1, 4.0),
    scaleY: clamp(finiteOr(t.scaleY, 1), 0.1, 4.0),
    rotationDeg: clamp(finiteOr(t.rotationDeg, 0), -180, 180),
    ...(rawAspect !== undefined ? { sourceAspect: rawAspect } : {}),
  };
}

/**
 * Computes normalized GPU/2D-canvas UV parameters combining `fitMode` (`fit` / `fill` / `stretch`),
 * target projection surface aspect, natural media source aspect, and user pan/scale/rotation.
 *
 * When `fitMode === 'stretch'` (or no source aspect is known) and transform is identity,
 * `{ effScaleU: 1, effScaleV: 1, offsetU: 0, offsetV: 0, cosR: 1, sinR: 0 }` maps `[0..1]` 1:1.
 */
export function computeMediaUvParams(
  fitMode: 'fill' | 'fit' | 'stretch' = 'stretch',
  targetAspectInput: number,
  transform?: Partial<MediaTransform> | null,
  liveSourceAspect?: number,
): MediaUvParams {
  const targetAspect = clamp(finiteOr(targetAspectInput, 1.6), 0.08, 25);
  const norm = normalizeMediaTransform(transform);
  const sourceAspect =
    typeof liveSourceAspect === 'number' && Number.isFinite(liveSourceAspect) && liveSourceAspect > 0.05
      ? clamp(liveSourceAspect, 0.05, 20)
      : norm.sourceAspect;

  let baseScaleU = 1;
  let baseScaleV = 1;
  if (sourceAspect && (fitMode === 'fit' || fitMode === 'fill')) {
    if (fitMode === 'fit') {
      if (sourceAspect > targetAspect) {
        baseScaleU = 1;
        baseScaleV = clamp(targetAspect / sourceAspect, 0.05, 1);
      } else {
        baseScaleU = clamp(sourceAspect / targetAspect, 0.05, 1);
        baseScaleV = 1;
      }
    } else {
      // 'fill' (cover / crop while preserving aspect ratio)
      if (sourceAspect > targetAspect) {
        baseScaleU = clamp(sourceAspect / targetAspect, 1, 20);
        baseScaleV = 1;
      } else {
        baseScaleU = 1;
        baseScaleV = clamp(targetAspect / sourceAspect, 1, 20);
      }
    }
  }

  const rad = ((norm.rotationDeg ?? 0) * Math.PI) / 180;
  return {
    effScaleU: Math.max(0.05, baseScaleU * norm.scaleX),
    effScaleV: Math.max(0.05, baseScaleV * norm.scaleY),
    offsetU: norm.offsetX,
    offsetV: norm.offsetY,
    cosR: Math.cos(rad),
    sinR: Math.sin(rad),
  };
}

/**
 * Pure CPU equivalent of the GPU receiver shader's UV mapping so analytical unit tests
 * and 2D interactive canvas previews match WebGL pixels bit-for-bit.
 */
export function transformCanvasUv(
  u: number,
  v: number,
  params: MediaUvParams,
): { u: number; v: number; inside: boolean } {
  const cx = u - 0.5 - params.offsetU;
  const cy = v - 0.5 - params.offsetV;
  const rx = cx * params.cosR + cy * params.sinR;
  const ry = -cx * params.sinR + cy * params.cosR;
  const mu = rx / Math.max(0.05, params.effScaleU) + 0.5;
  const mv = ry / Math.max(0.05, params.effScaleV) + 0.5;
  const inside = mu >= 0 && mu <= 1 && mv >= 0 && mv <= 1;
  return { u: mu, v: mv, inside };
}

export function normalizeMediaSequence(seq?: MediaSequence | null): MediaSequence | undefined {
  if (!seq || !Array.isArray(seq.items)) return undefined;
  const items: MediaSequenceItem[] = seq.items
    .filter((it) => it && typeof it.id === 'string' && it.id.length > 0)
    .map((it) => ({
      id: it.id,
      mediaMode: it.mediaMode ?? 'calibration-1to1',
      mediaUrl: it.mediaUrl,
      mediaName: it.mediaName || (it.mediaMode === 'test-pattern' ? 'Technical Pattern' : '1:1 Grid'),
      mediaKind: it.mediaKind,
      durationSec: clamp(finiteOr(it.durationSec, 8), 0.5, 3600),
      fitMode: it.fitMode,
      ...(it.mediaTransform ? { mediaTransform: normalizeMediaTransform(it.mediaTransform) } : {}),
    }));
  if (items.length === 0) return undefined;
  const activeIndex = clamp(Math.floor(finiteOr(seq.activeIndex, 0)), 0, items.length - 1);
  return {
    items,
    loop: seq.loop !== false,
    autoPlay: Boolean(seq.autoPlay),
    activeIndex,
  };
}

export function advanceSequenceIndex(
  seq: MediaSequence,
  delta: 1 | -1 = 1,
): { nextIndex: number; wrapped: boolean; stopped: boolean } {
  const len = seq.items.length;
  if (len <= 0) return { nextIndex: 0, wrapped: false, stopped: true };
  if (len === 1) {
    return { nextIndex: 0, wrapped: seq.loop, stopped: !seq.loop };
  }
  const cur = clamp(Math.floor(seq.activeIndex), 0, len - 1);
  const candidate = cur + delta;
  if (candidate >= 0 && candidate < len) {
    return { nextIndex: candidate, wrapped: false, stopped: false };
  }
  if (!seq.loop) {
    return {
      nextIndex: candidate < 0 ? 0 : len - 1,
      wrapped: false,
      stopped: true,
    };
  }
  const wrappedIdx = ((candidate % len) + len) % len;
  return { nextIndex: wrappedIdx, wrapped: true, stopped: false };
}

export function reorderSequenceItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  const copy = [...items];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= copy.length ||
    toIndex >= copy.length ||
    fromIndex === toIndex
  ) {
    return copy;
  }
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved!);
  return copy;
}

export function applySequenceItemToProjector(head: ProjectorHead, index: number): ProjectorHead {
  const seq = head.mediaSequence;
  if (!seq || seq.items.length === 0) return head;
  const idx = clamp(Math.floor(index), 0, seq.items.length - 1);
  const item = seq.items[idx]!;
  return {
    ...head,
    mediaMode: item.mediaMode,
    customMediaUrl: item.mediaMode === 'custom-media' ? item.mediaUrl : undefined,
    mediaName: item.mediaName,
    mediaKind: item.mediaKind,
    fitMode: item.fitMode ?? head.fitMode ?? 'stretch',
    mediaTransform: item.mediaTransform
      ? normalizeMediaTransform(item.mediaTransform)
      : head.mediaTransform,
    mediaSequence: {
      ...seq,
      activeIndex: idx,
    },
  };
}

export function applySequenceItemToGroup(group: ScreenGroup, index: number): ScreenGroup {
  const seq = group.mediaSequence;
  if (!seq || seq.items.length === 0) return group;
  const idx = clamp(Math.floor(index), 0, seq.items.length - 1);
  const item = seq.items[idx]!;
  return {
    ...group,
    mediaMode: item.mediaMode,
    mediaUrl: item.mediaMode === 'custom-media' ? item.mediaUrl : undefined,
    mediaName: item.mediaName,
    mediaKind: item.mediaKind,
    fitMode: item.fitMode ?? group.fitMode ?? 'stretch',
    mediaTransform: item.mediaTransform
      ? normalizeMediaTransform(item.mediaTransform)
      : group.mediaTransform,
    mediaSequence: {
      ...seq,
      activeIndex: idx,
    },
  };
}
