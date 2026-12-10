/**
 * Real video/image media binding for the Studio viewport.
 *
 * Core owns the pure transport & reference logic (`@veldlux/core` media.ts);
 * this module binds it to actual HTMLMediaElement / THREE.Texture instances
 * in the browser, keyed by stable logical identity (`media-library://<assetId>`
 * or direct URL) rather than transient `blob:` URLs.
 */
import * as THREE from 'three';
import {
  detectMediaKind,
  parseMediaLibraryRef,
  type MediaKind,
  type VideoTransportState,
} from '@veldlux/core';

interface VideoCacheEntry {
  texture: THREE.VideoTexture;
  state: VideoTransportState;
  element: HTMLVideoElement;
  objectUrl?: string;
}

interface ImageCacheEntry {
  texture: THREE.Texture;
  objectUrl?: string;
}

const IMAGE_TEX_CACHE = new Map<string, ImageCacheEntry>();
const VIDEO_CACHE = new Map<string, VideoCacheEntry>();
const PLACEHOLDER_CACHE = new Map<string, THREE.Texture>();
const IN_FLIGHT_RESOLUTIONS = new Map<string, { gen: number; promise: Promise<void> }>();
const PENDING_CALLBACKS = new Map<string, Set<() => void>>();
const MEDIA_CHANGE_LISTENERS = new Set<(url: string) => void>();
const LOAD_GENERATIONS = new Map<string, number>();

export type MediaLoadErrorKind = 'missing' | 'transient' | 'unsupported';

interface MediaErrorEntry {
  kind: MediaLoadErrorKind;
  message: string;
  at: number;
}

const MEDIA_ERROR_RETRY_COOLDOWN_MS = 3000;
const MISSING_MEDIA_ASSETS = new Set<string>();
const MEDIA_ERRORS = new Map<string, MediaErrorEntry>();

function bumpGeneration(url: string): number {
  const next = (LOAD_GENERATIONS.get(url) ?? 0) + 1;
  LOAD_GENERATIONS.set(url, next);
  return next;
}

function getGeneration(url: string): number {
  return LOAD_GENERATIONS.get(url) ?? 0;
}

export function subscribeMediaTextureChanges(listener: (url: string) => void): () => void {
  MEDIA_CHANGE_LISTENERS.add(listener);
  return () => {
    MEDIA_CHANGE_LISTENERS.delete(listener);
  };
}

function notifyLoadCallbacks(url: string): void {
  const cbs = PENDING_CALLBACKS.get(url);
  if (cbs) {
    PENDING_CALLBACKS.delete(url);
    for (const cb of cbs) {
      try {
        cb();
      } catch {
        /* ignore listener errors */
      }
    }
  }
  for (const listener of MEDIA_CHANGE_LISTENERS) {
    try {
      listener(url);
    } catch {
      /* ignore listener errors */
    }
  }
}

function getOrCreatePlaceholder(url: string): THREE.Texture {
  const existing = PLACEHOLDER_CACHE.get(url);
  if (existing) return existing;
  const placeholder = new THREE.Texture();
  placeholder.colorSpace = THREE.SRGBColorSpace;
  PLACEHOLDER_CACHE.set(url, placeholder);
  return placeholder;
}

function createVideoEntry(
  logicalUrl: string,
  playableSrc: string,
  opts?: { label?: string; objectUrl?: string; onLoad?: () => void },
): VideoCacheEntry {
  const element = document.createElement('video');
  element.src = playableSrc;
  element.loop = true;
  element.muted = true; // autoplay-safe; UI can unmute on user gesture
  element.playsInline = true;
  element.crossOrigin = 'anonymous';
  element.preload = 'auto';

  const gen = getGeneration(logicalUrl);
  const state: VideoTransportState = {
    url: logicalUrl,
    label: opts?.label,
    playing: false,
    loop: true,
    muted: true,
    currentTime: 0,
    duration: 0,
    readyState: 0,
    playbackRate: 1,
  };

  element.addEventListener('loadedmetadata', () => {
    if (getGeneration(logicalUrl) !== gen) return;
    state.duration = Number.isFinite(element.duration) ? element.duration : state.duration;
    notifyLoadCallbacks(logicalUrl);
  });
  element.addEventListener('loadeddata', () => {
    if (getGeneration(logicalUrl) !== gen) return;
    state.readyState = element.readyState;
    state.duration = Number.isFinite(element.duration) ? element.duration : 0;
    state.error = undefined;
    MEDIA_ERRORS.delete(logicalUrl);
    opts?.onLoad?.();
    notifyLoadCallbacks(logicalUrl);
  });
  element.addEventListener('timeupdate', () => {
    if (getGeneration(logicalUrl) !== gen) return;
    state.currentTime = element.currentTime;
  });
  element.addEventListener('play', () => {
    if (getGeneration(logicalUrl) !== gen) return;
    state.playing = true;
  });
  element.addEventListener('pause', () => {
    if (getGeneration(logicalUrl) !== gen) return;
    state.playing = false;
  });
  element.addEventListener('error', () => {
    if (getGeneration(logicalUrl) !== gen) return;
    const code = element.error?.code;
    const isUnsupported = code === 4;
    const msg = isUnsupported
      ? `Format atau codec video tidak didukung browser (${opts?.label ?? logicalUrl})`
      : `Gagal decode video (${opts?.label ?? logicalUrl})`;
    state.error = msg;
    state.playing = false;
    MEDIA_ERRORS.set(logicalUrl, {
      kind: isUnsupported ? 'unsupported' : 'transient',
      message: msg,
      at: Date.now(),
    });
    notifyLoadCallbacks(logicalUrl);
  });

  const texture = new THREE.VideoTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  element.play().catch((err) => {
    if (getGeneration(logicalUrl) !== gen) return;
    state.playing = false;
    // NotAllowedError / AbortError are normal when autoplay is blocked or source switches rapidly
    if (err instanceof Error && err.name !== 'NotAllowedError' && err.name !== 'AbortError') {
      const isUnsupported = err.name === 'NotSupportedError';
      state.error = `Playback error: ${err.message}`;
      MEDIA_ERRORS.set(logicalUrl, {
        kind: isUnsupported ? 'unsupported' : 'transient',
        message: state.error,
        at: Date.now(),
      });
    }
  });

  const entry: VideoCacheEntry = {
    texture,
    state,
    element,
    objectUrl: opts?.objectUrl,
  };
  VIDEO_CACHE.set(logicalUrl, entry);
  return entry;
}

function createImageEntry(
  logicalUrl: string,
  playableSrc: string,
  opts?: { objectUrl?: string; onLoad?: () => void },
): ImageCacheEntry {
  const gen = getGeneration(logicalUrl);
  const loader = new THREE.TextureLoader();
  const tex = loader.load(
    playableSrc,
    () => {
      if (getGeneration(logicalUrl) !== gen) return;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      MEDIA_ERRORS.delete(logicalUrl);
      opts?.onLoad?.();
      notifyLoadCallbacks(logicalUrl);
    },
    undefined,
    () => {
      if (getGeneration(logicalUrl) !== gen) return;
      MEDIA_ERRORS.set(logicalUrl, {
        kind: 'transient',
        message: `Gagal memuat gambar (${logicalUrl})`,
        at: Date.now(),
      });
      notifyLoadCallbacks(logicalUrl);
    },
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  const entry: ImageCacheEntry = { texture: tex, objectUrl: opts?.objectUrl };
  IMAGE_TEX_CACHE.set(logicalUrl, entry);
  return entry;
}

export function getVideoTransport(url: string): VideoTransportState | undefined {
  return VIDEO_CACHE.get(url)?.state;
}

export function getVideoElement(url: string): HTMLVideoElement | undefined {
  return VIDEO_CACHE.get(url)?.element;
}

export function getMediaNaturalAspect(url: string): number | undefined {
  const vid = VIDEO_CACHE.get(url)?.element;
  if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
    return vid.videoWidth / vid.videoHeight;
  }
  const imgEntry = IMAGE_TEX_CACHE.get(url);
  const img = imgEntry?.texture?.image as
    | { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
    | undefined;
  const w = img?.naturalWidth ?? img?.width ?? 0;
  const h = img?.naturalHeight ?? img?.height ?? 0;
  return w > 0 && h > 0 ? w / h : undefined;
}

export function getAllVideoTransports(): VideoTransportState[] {
  return [...VIDEO_CACHE.values()].map((v) => v.state);
}

export function playVideoUrl(url: string): void {
  const v = VIDEO_CACHE.get(url);
  if (!v) return;
  v.state.playing = true;
  v.element.play().catch(() => {
    v.state.playing = false;
  });
}

export function pauseVideoUrl(url: string): void {
  const v = VIDEO_CACHE.get(url);
  if (!v) return;
  v.element.pause();
  v.state.playing = false;
}

export function toggleVideoUrl(url: string): void {
  const v = VIDEO_CACHE.get(url);
  if (!v) return;
  if (v.state.playing) pauseVideoUrl(url);
  else playVideoUrl(url);
}

export function toggleAllVideos(play: boolean): void {
  for (const v of VIDEO_CACHE.values()) {
    if (play) playVideoUrl(v.state.url);
    else pauseVideoUrl(v.state.url);
  }
}

export function seekVideoUrl(url: string, timeSec: number): void {
  const v = VIDEO_CACHE.get(url);
  if (!v) return;
  if (Number.isFinite(v.element.duration) && v.element.duration > 0) {
    v.element.currentTime = Math.max(0, Math.min(timeSec, v.element.duration));
  }
  v.state.currentTime = v.element.currentTime;
}

/** Syncs every cached video to the leader's wall-clock timeline. */
export function syncAllVideosToLeader(leaderUrl?: string): void {
  const entries = [...VIDEO_CACHE.values()];
  if (entries.length === 0) return;
  const leader = entries.find((v) => v.state.url === leaderUrl) ?? entries[0];
  const t = leader.element.currentTime;
  const playing = leader.state.playing;
  for (const v of entries) {
    if (v !== leader) {
      v.element.currentTime = Math.min(t, v.element.duration || t);
    }
    v.state.currentTime = v.element.currentTime;
    if (playing && v.state.url !== leaderUrl) playVideoUrl(v.state.url);
  }
}

export function isMediaAssetMissing(url: string): boolean {
  return MISSING_MEDIA_ASSETS.has(url);
}

export function getMediaLoadError(url: string): string | undefined {
  return MEDIA_ERRORS.get(url)?.message;
}

export function getMediaLoadErrorInfo(
  url: string,
): { kind: MediaLoadErrorKind; message: string } | undefined {
  const entry = MEDIA_ERRORS.get(url);
  if (!entry) return undefined;
  return { kind: entry.kind, message: entry.message };
}

export function clearMediaLoadError(url: string): void {
  MISSING_MEDIA_ASSETS.delete(url);
  MEDIA_ERRORS.delete(url);
}

/**
 * Controlled user-triggered retry for transient media load/decode failures.
 * Clears cached error/broken entries once and initiates a fresh load without
 * forcing a reset to calibration grid.
 */
export function retryMediaLoad(url: string, onLoad?: () => void): void {
  const info = MEDIA_ERRORS.get(url);
  if (info?.kind === 'unsupported') return;
  invalidateMediaTexture(url);
  getOrLoadMediaTexture(url, onLoad);
}

export function getMediaTextureDebugStats(): {
  imageCount: number;
  videoCount: number;
  inFlightCount: number;
  placeholderCount: number;
  missingCount: number;
} {
  return {
    imageCount: IMAGE_TEX_CACHE.size,
    videoCount: VIDEO_CACHE.size,
    inFlightCount: IN_FLIGHT_RESOLUTIONS.size,
    placeholderCount: PLACEHOLDER_CACHE.size,
    missingCount: MISSING_MEDIA_ASSETS.size,
  };
}

/** Disposes cached texture, video element, and object URL for one logical URL. */
export function invalidateMediaTexture(url: string): void {
  bumpGeneration(url);
  IN_FLIGHT_RESOLUTIONS.delete(url);
  PENDING_CALLBACKS.delete(url);
  MISSING_MEDIA_ASSETS.delete(url);
  MEDIA_ERRORS.delete(url);

  const v = VIDEO_CACHE.get(url);
  if (v) {
    VIDEO_CACHE.delete(url);
    try {
      v.element.pause();
      v.element.removeAttribute('src');
      v.element.load();
    } catch {
      /* ignore DOM cleanup issues */
    }
    v.texture.dispose();
    if (v.objectUrl) URL.revokeObjectURL(v.objectUrl);
  }

  const img = IMAGE_TEX_CACHE.get(url);
  if (img) {
    IMAGE_TEX_CACHE.delete(url);
    img.texture.dispose();
    if (img.objectUrl) URL.revokeObjectURL(img.objectUrl);
  }

  const ph = PLACEHOLDER_CACHE.get(url);
  if (ph) {
    PLACEHOLDER_CACHE.delete(url);
    ph.dispose();
  }
}

/**
 * Disposes only textures/object URLs no longer referenced by any active Screen Group.
 * Shared assets used by multiple Screen Groups remain alive.
 */
export function releaseUnusedMediaTextures(activeLogicalUrls: ReadonlySet<string>): void {
  const cachedUrls = new Set<string>([
    ...VIDEO_CACHE.keys(),
    ...IMAGE_TEX_CACHE.keys(),
    ...PLACEHOLDER_CACHE.keys(),
  ]);
  for (const url of cachedUrls) {
    if (!activeLogicalUrls.has(url)) {
      invalidateMediaTexture(url);
    }
  }
}

/**
 * Loads (and caches) the media texture for a group URL keyed by its stable logical
 * identity (`media-library://<assetId>` or direct URL). Concurrent resolutions are
 * deduplicated and stale async loads are discarded safely.
 */
export function getOrLoadMediaTexture(
  url: string,
  onLoad?: () => void,
  mimeType?: string,
  kindHint?: MediaKind,
): THREE.Texture {
  const assetId = parseMediaLibraryRef(url);
  if (assetId !== null) {
    const cachedVideo = VIDEO_CACHE.get(url);
    if (cachedVideo) return cachedVideo.texture;
    const cachedImage = IMAGE_TEX_CACHE.get(url);
    if (cachedImage) return cachedImage.texture;

    const placeholder = getOrCreatePlaceholder(url);
    if (MISSING_MEDIA_ASSETS.has(url)) {
      return placeholder;
    }

    const recentErr = MEDIA_ERRORS.get(url);
    if (recentErr && Date.now() - recentErr.at < MEDIA_ERROR_RETRY_COOLDOWN_MS) {
      return placeholder;
    }
    if (recentErr) {
      MEDIA_ERRORS.delete(url);
    }

    if (onLoad) {
      let set = PENDING_CALLBACKS.get(url);
      if (!set) {
        set = new Set();
        PENDING_CALLBACKS.set(url, set);
      }
      set.add(onLoad);
    }

    const gen = getGeneration(url);
    const inFlight = IN_FLIGHT_RESOLUTIONS.get(url);
    if (inFlight && inFlight.gen === gen) {
      return placeholder;
    }

    const promise = import('./mediaLibrary')
      .then((m) => m.resolveMediaAsset(assetId))
      .then((resolved) => {
        if (getGeneration(url) !== gen) {
          if (resolved?.objectUrl) URL.revokeObjectURL(resolved.objectUrl);
          return;
        }
        if (!resolved) {
          MISSING_MEDIA_ASSETS.add(url);
          MEDIA_ERRORS.set(url, {
            kind: 'missing',
            message: `Media asset tidak ditemukan di Media Library (${assetId})`,
            at: Date.now(),
          });
          notifyLoadCallbacks(url);
          return;
        }

        MISSING_MEDIA_ASSETS.delete(url);
        MEDIA_ERRORS.delete(url);
        const metaKind = resolved.meta.kind === 'model' ? undefined : resolved.meta.kind;
        const resolvedKind: MediaKind =
          metaKind ??
          kindHint ??
          detectMediaKind(resolved.meta.name, resolved.meta.mimeType || mimeType);

        if (resolvedKind === 'video') {
          createVideoEntry(url, resolved.objectUrl, {
            label: resolved.meta.name,
            objectUrl: resolved.objectUrl,
          });
        } else {
          createImageEntry(url, resolved.objectUrl, {
            objectUrl: resolved.objectUrl,
          });
        }

        const ph = PLACEHOLDER_CACHE.get(url);
        if (ph) {
          PLACEHOLDER_CACHE.delete(url);
          ph.dispose();
        }
        notifyLoadCallbacks(url);
      })
      .catch((err) => {
        if (getGeneration(url) !== gen) return;
        MEDIA_ERRORS.set(url, {
          kind: 'transient',
          message: `Gagal membuka Media Library: ${String(err)}`,
          at: Date.now(),
        });
        notifyLoadCallbacks(url);
      })
      .finally(() => {
        if (IN_FLIGHT_RESOLUTIONS.get(url)?.gen === gen) {
          IN_FLIGHT_RESOLUTIONS.delete(url);
        }
      });

    IN_FLIGHT_RESOLUTIONS.set(url, { gen, promise });
    return placeholder;
  }

  const effectiveKind: MediaKind =
    kindHint ?? detectMediaKind(url, mimeType);

  if (effectiveKind === 'video') {
    const cached = VIDEO_CACHE.get(url);
    if (cached) return cached.texture;
    return createVideoEntry(url, url, { onLoad }).texture;
  }

  const cached = IMAGE_TEX_CACHE.get(url);
  if (cached) return cached.texture;
  return createImageEntry(url, url, { onLoad }).texture;
}
