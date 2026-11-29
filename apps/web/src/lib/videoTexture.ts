/**
 * Real video media binding for the Studio viewport.
 *
 * Core owns the pure transport logic (`@veldlux/core` media.ts); this module binds
 * it to actual HTMLMediaElement / THREE.VideoTexture instances in the browser.
 */
import * as THREE from 'three';
import { detectMediaKind, type VideoTransportState } from '@veldlux/core';

const IMAGE_TEX_CACHE = new Map<string, THREE.Texture>();
const VIDEO_CACHE = new Map<
  string,
  { texture: THREE.VideoTexture; state: VideoTransportState; element: HTMLVideoElement }
>();

export function getVideoTransport(url: string): VideoTransportState | undefined {
  return VIDEO_CACHE.get(url)?.state;
}

export function getAllVideoTransports(): VideoTransportState[] {
  return [...VIDEO_CACHE.values()].map((v) => v.state);
}

export function playVideoUrl(url: string): void {
  const v = VIDEO_CACHE.get(url);
  if (!v) return;
  v.element.play().catch(() => {});
  v.state.playing = true;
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

/**
 * Loads (and caches) the media texture for a group URL. Images use TextureLoader;
 * `.mp4`/`.webm` URLs create a muted, looping, inline `HTMLVideoElement` +
 * `THREE.VideoTexture` that the projective receiver shader samples every frame.
 */
export function getOrLoadMediaTexture(
  url: string,
  onLoad?: () => void,
  mimeType?: string,
): THREE.Texture {
  // Media-library assets (`media-library://<assetId>`) resolve their blob from
  // IndexedDB via the MediaLibrary (docs/research/BROWSER-MEDIA-PERSISTENCE.md).
  if (url.startsWith('media-library://')) {
    const cached = VIDEO_CACHE.get(url) ?? IMAGE_TEX_CACHE.get(url);
    if (cached) return 'texture' in cached ? cached.texture : (cached as THREE.Texture);
    import('./mediaLibrary')
      .then((m) => m.loadMediaObjectUrl(url.slice('media-library://'.length)))
      .then((objectUrl) => {
        if (objectUrl) getOrLoadMediaTexture(objectUrl, onLoad, mimeType);
      })
      .catch(() => {});
    // Placeholder 1×1 texture until the blob resolves; onLoad re-renders.
    const placeholder = new THREE.Texture();
    placeholder.colorSpace = THREE.SRGBColorSpace;
    return placeholder;
  }

  if (detectMediaKind(url, mimeType) === 'video') {
    const cached = VIDEO_CACHE.get(url);
    if (cached) return cached.texture;

    const element = document.createElement('video');
    element.src = url;
    element.loop = true;
    element.muted = true; // autoplay-safe; UI can unmute on user gesture
    element.playsInline = true;
    element.crossOrigin = 'anonymous';
    element.preload = 'auto';

    const state: VideoTransportState = {
      url,
      playing: false,
      loop: true,
      muted: true,
      currentTime: 0,
      duration: 0,
      readyState: 0,
      playbackRate: 1,
    };

    element.addEventListener('loadeddata', () => {
      state.readyState = element.readyState;
      state.duration = Number.isFinite(element.duration) ? element.duration : 0;
      onLoad?.();
    });
    element.addEventListener('timeupdate', () => {
      state.currentTime = element.currentTime;
    });
    element.addEventListener('play', () => {
      state.playing = true;
    });
    element.addEventListener('pause', () => {
      state.playing = false;
    });
    element.addEventListener('error', () => {
      state.error = `Gagal memuat video: ${url}`;
    });

    const texture = new THREE.VideoTexture(element);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;

    element.play().catch(() => {
      // Autoplay refused (rare for muted inline video); Play Dock can retry on gesture.
    });

    VIDEO_CACHE.set(url, { texture, state, element });
    return texture;
  }

  const cached = IMAGE_TEX_CACHE.get(url);
  if (cached) return cached;

  const loader = new THREE.TextureLoader();
  const tex = loader.load(url, () => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    onLoad?.();
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  IMAGE_TEX_CACHE.set(url, tex);
  return tex;
}
