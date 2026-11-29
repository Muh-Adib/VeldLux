import type { ScreenGroup } from './types';

/**
 * Media kind detection + headless video transport state machine.
 *
 * All of this is pure logic (no DOM), so video behaviour is testable in `bun test`
 * while `apps/web` only binds it to a real `<video>` element / `THREE.VideoTexture`.
 */
export type MediaKind = 'image' | 'video';

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'ogg']);

export function mediaExtension(url: string): string {
  const clean = url.split('?')[0].split('#')[0];
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return '';
  return clean.slice(dot + 1).toLowerCase();
}

export function detectMediaKind(url: string, mimeType?: string): MediaKind {
  if (mimeType) {
    const mime = mimeType.toLowerCase();
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('image/')) return 'image';
  }
  return VIDEO_EXTENSIONS.has(mediaExtension(url)) ? 'video' : 'image';
}

export function isVideoMediaUrl(url: string, mimeType?: string): boolean {
  return detectMediaKind(url, mimeType) === 'video';
}

/** A show media assignment for one of the three main interior surfaces. */
export interface ShowMediaAssignment {
  surface: 'wall-right' | 'wall-left' | 'floor';
  url: string;
  label: string;
}

/**
 * The real show files shipped in `Sample Project Test/` (served by the Studio at
 * `/show-media/<file>`). Right wall = KANAN, left wall = KIRI, floor = Floor.
 */
export const SAMPLE_SHOW_MEDIA: ShowMediaAssignment[] = [
  { surface: 'wall-right', url: '/show-media/LOOPING%20KANAN.mp4', label: 'LOOPING KANAN.mp4' },
  { surface: 'wall-left', url: '/show-media/LOOPING%20KIRI.mp4', label: 'LOOPING KIRI.mp4' },
  { surface: 'floor', url: '/show-media/Floor.mp4', label: 'Floor.mp4' },
];

const SURFACE_ORIENTATION: Record<ShowMediaAssignment['surface'], ScreenGroup['orientation']> = {
  'wall-right': 'wall-right',
  'wall-left': 'wall-left',
  floor: 'floor',
};

/** Applies a single media URL (image or looping video) to one ScreenGroup. */
export function withGroupMedia(
  group: ScreenGroup,
  url: string,
  label: string,
  fitMode?: ScreenGroup['fitMode'],
): ScreenGroup {
  return {
    ...group,
    mediaMode: 'custom-media',
    mediaUrl: url,
    mediaName: label,
    mediaKind: detectMediaKind(url),
    fitMode: fitMode ?? group.fitMode,
  };
}

/**
 * Assigns the real looping show videos to wall-right / wall-left / floor groups.
 * Matching is by orientation first, then by group name, so it works for every
 * imported venue (MagicSplash, Sample 2, floor-plan rooms, …).
 */
export function assignShowMedia(
  groups: ScreenGroup[],
  assignments: ShowMediaAssignment[] = SAMPLE_SHOW_MEDIA,
): ScreenGroup[] {
  const used = new Set<string>();
  const result = groups.map((g) => ({ ...g }));

  for (const a of assignments) {
    const orientation = SURFACE_ORIENTATION[a.surface];
    let target = result.find(
      (g) => !used.has(g.id) && g.orientation === orientation,
    );
    if (!target) {
      const hint = a.surface === 'floor' ? /floor|lantai/i : a.surface === 'wall-left' ? /kiri|left/i : /kanan|right/i;
      target = result.find((g) => !used.has(g.id) && hint.test(g.name));
    }
    if (!target) continue;
    used.add(target.id);
    const patched = withGroupMedia(target, a.url, a.label, 'fill');
    const idx = result.findIndex((g) => g.id === target!.id);
    result[idx] = patched;
  }

  return result;
}

/** Reports which of the three main surfaces still lack media after assignment. */
export function missingShowMediaSurfaces(
  groups: ScreenGroup[],
  assignments: ShowMediaAssignment[] = SAMPLE_SHOW_MEDIA,
): Array<ShowMediaAssignment['surface']> {
  return assignments
    .filter((a) => {
      const orientation = SURFACE_ORIENTATION[a.surface];
      const g = groups.find((x) => x.orientation === orientation);
      return !g || g.mediaMode !== 'custom-media' || !g.mediaUrl;
    })
    .map((a) => a.surface);
}

/**
 * Transport state for one video surface. Mirrors the HTMLMediaElement fields we
 * care about, so Play/Pause/Sync can be reasoned about without a browser.
 */
export interface VideoTransportState {
  url: string;
  label?: string;
  playing: boolean;
  loop: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  readyState: number;
  playbackRate: number;
  error?: string;
}

export function createVideoTransport(
  url: string,
  opts?: { label?: string; duration?: number; muted?: boolean; loop?: boolean },
): VideoTransportState {
  return {
    url,
    label: opts?.label,
    playing: false,
    loop: opts?.loop ?? true,
    muted: opts?.muted ?? true,
    currentTime: 0,
    duration: opts?.duration ?? 0,
    readyState: 0,
    playbackRate: 1,
  };
}

export function playVideo(state: VideoTransportState): VideoTransportState {
  if (state.error) return { ...state };
  return { ...state, playing: true };
}

export function pauseVideo(state: VideoTransportState): VideoTransportState {
  return { ...state, playing: false };
}

export function toggleVideo(state: VideoTransportState): VideoTransportState {
  return state.playing ? pauseVideo(state) : playVideo(state);
}

export function seekVideo(state: VideoTransportState, timeSec: number): VideoTransportState {
  const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  return {
    ...state,
    currentTime: state.duration > 0 && state.loop ? t % state.duration : Math.min(t, state.duration || t),
  };
}

/** Advances the clock of every playing transport, honouring `loop`. */
export function tickVideos(
  states: VideoTransportState[],
  deltaSec: number,
): VideoTransportState[] {
  return states.map((s) => {
    if (!s.playing) return s;
    let t = s.currentTime + Math.max(0, deltaSec) * s.playbackRate;
    if (s.duration > 0) {
      if (s.loop) {
        t = t % s.duration;
      } else if (t >= s.duration) {
        t = s.duration;
        return { ...s, currentTime: t, playing: false };
      }
    }
    return { ...s, currentTime: t };
  });
}

/**
 * Syncs every video to the leader's timeline (the `Sync` button in Play Dock).
 * Also forces the same loop / play state so walls and floor stay in step.
 */
export function syncVideos(
  states: VideoTransportState[],
  leaderUrl?: string,
): VideoTransportState[] {
  if (states.length === 0) return [];
  const leader = states.find((s) => s.url === leaderUrl) ?? states[0];
  return states.map((s) => ({
    ...s,
    currentTime: leader.currentTime,
    playing: leader.playing,
    loop: leader.loop,
    playbackRate: leader.playbackRate,
  }));
}

export interface VideoPlaybackAudit {
  totalVideos: number;
  playingCount: number;
  pausedCount: number;
  errors: string[];
  passed: boolean;
  summary: string;
}

/**
 * Gate used by the multi-asset QA loop: every video-backed group must exist in
 * the transport map, be playing, be looped, and report `readyState >= 2`.
 */
export function auditVideoPlayback(
  groups: ScreenGroup[],
  states: VideoTransportState[],
): VideoPlaybackAudit {
  const videoGroups = groups.filter(
    (g) => g.mediaMode === 'custom-media' && !!g.mediaUrl && detectMediaKind(g.mediaUrl) === 'video',
  );
  const byUrl = new Map(states.map((s) => [s.url, s]));
  const errors: string[] = [];
  let playingCount = 0;
  let pausedCount = 0;

  for (const g of videoGroups) {
    const s = byUrl.get(g.mediaUrl!);
    if (!s) {
      errors.push(`${g.name}: no transport state for ${g.mediaUrl}`);
      continue;
    }
    if (s.error) errors.push(`${g.name}: ${s.error}`);
    if (!s.playing) {
      pausedCount++;
      errors.push(`${g.name}: video is paused`);
    } else {
      playingCount++;
    }
    if (s.readyState < 2) errors.push(`${g.name}: readyState ${s.readyState} < 2`);
    if (!s.loop) errors.push(`${g.name}: loop disabled`);
  }

  const passed = videoGroups.length > 0 && errors.length === 0;
  return {
    totalVideos: videoGroups.length,
    playingCount,
    pausedCount,
    errors,
    passed,
    summary: passed
      ? `${playingCount}/${videoGroups.length} looping videos playing (readyState >= 2)`
      : `${errors.length} video issue(s): ${errors.slice(0, 4).join('; ')}`,
  };
}
