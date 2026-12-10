import type { ScreenGroup, VeldLuxProject } from './types';

/**
 * Media kind detection + headless video transport state machine.
 *
 * All of this is pure logic (no DOM), so video behaviour is testable in `bun test`
 * while `apps/web` only binds it to a real `<video>` element / `THREE.VideoTexture`.
 */
export type MediaKind = 'image' | 'video';

export const MEDIA_LIBRARY_PREFIX = 'media-library://';

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'ogg']);

export function isMediaLibraryRef(url: string | undefined | null): url is string {
  return typeof url === 'string' && url.startsWith(MEDIA_LIBRARY_PREFIX);
}

export function parseMediaLibraryRef(url: string | undefined | null): string | null {
  if (!isMediaLibraryRef(url)) return null;
  const id = url.slice(MEDIA_LIBRARY_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

export function toMediaLibraryRef(assetId: string): string {
  return `${MEDIA_LIBRARY_PREFIX}${assetId}`;
}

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

/**
 * Resolves `ScreenGroup.mediaKind` safely without overwriting an existing `video`
 * kind when `mediaUrl` is an extensionless `media-library://` reference (e.g. when
 * the user changes `fitMode` or `mediaName`).
 */
export function resolveGroupMediaKind(opts: {
  explicitKind?: MediaKind;
  mediaMode: ScreenGroup['mediaMode'];
  mediaUrl?: string;
  previousUrl?: string;
  previousKind?: MediaKind;
  mimeType?: string;
}): MediaKind | undefined {
  if (opts.mediaMode !== 'custom-media') return undefined;
  if (opts.explicitKind) return opts.explicitKind;
  if (opts.mimeType) return detectMediaKind(opts.mediaUrl ?? '', opts.mimeType);
  if (opts.mediaUrl && opts.mediaUrl === opts.previousUrl && opts.previousKind) {
    return opts.previousKind;
  }
  if (opts.mediaUrl) {
    if (isMediaLibraryRef(opts.mediaUrl)) {
      return undefined;
    }
    return detectMediaKind(opts.mediaUrl);
  }
  return opts.previousKind;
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

export type MediaReferenceSource =
  | 'current-project'
  | 'saved-project'
  | 'project-version'
  | 'local-draft'
  | 'undo-history'
  | 'other-tab';

export interface MediaAssetReference {
  assetId: string;
  sourceKind: MediaReferenceSource;
  projectId?: string;
  projectName?: string;
  location: string;
}

function isProjectLike(value: unknown): value is Partial<VeldLuxProject> {
  return typeof value === 'object' && value !== null;
}

/**
 * Collects all `media-library://<assetId>` references in a project snapshot
 * across `ScreenGroup.mediaUrl` and `ProjectorHead.customMediaUrl`.
 */
export function collectProjectMediaReferences(
  project: unknown,
  sourceKind: MediaReferenceSource = 'current-project',
  meta?: { projectId?: string; projectName?: string },
): MediaAssetReference[] {
  if (!isProjectLike(project)) return [];
  const refs: MediaAssetReference[] = [];
  const seen = new Set<string>();
  const projectId = meta?.projectId ?? (typeof project.id === 'string' ? project.id : undefined);
  const projectName = meta?.projectName ?? (typeof project.name === 'string' ? project.name : undefined);

  const pushRef = (assetId: string | null, location: string) => {
    if (!assetId) return;
    const key = `${assetId}|${sourceKind}|${projectId ?? ''}|${location}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({ assetId, sourceKind, projectId, projectName, location });
  };

  if (Array.isArray(project.groups)) {
    for (const g of project.groups) {
      if (g && typeof g === 'object') {
        const grpObj = g as ScreenGroup & {
          mediaSequence?: { items?: Array<{ mediaUrl?: string; mediaMode?: string }> };
        };
        if (grpObj.mediaMode === 'custom-media') {
          const assetId = parseMediaLibraryRef(grpObj.mediaUrl);
          if (assetId) {
            pushRef(assetId, `Screen Group "${grpObj.name ?? grpObj.id}"`);
          }
        }
        if (Array.isArray(grpObj.mediaSequence?.items)) {
          for (const item of grpObj.mediaSequence.items) {
            const seqId = parseMediaLibraryRef(item?.mediaUrl);
            if (seqId) {
              pushRef(seqId, `Screen Group "${grpObj.name ?? grpObj.id}" (sequence)`);
            }
          }
        }
      }
    }
  }

  if (Array.isArray(project.projectors)) {
    for (const p of project.projectors) {
      if (p && typeof p === 'object') {
        const pjObj = p as {
          id?: string;
          name?: string;
          customMediaUrl?: string;
          independentBackup?: { customMediaUrl?: string };
          mediaSequence?: { items?: Array<{ mediaUrl?: string }> };
        };
        const label = `Projector "${pjObj.name ?? pjObj.id ?? 'unknown'}"`;
        const assetId = parseMediaLibraryRef(pjObj.customMediaUrl);
        if (assetId) {
          pushRef(assetId, label);
        }
        const backupId = parseMediaLibraryRef(pjObj.independentBackup?.customMediaUrl);
        if (backupId) {
          pushRef(backupId, `${label} (independent backup)`);
        }
        if (Array.isArray(pjObj.mediaSequence?.items)) {
          for (const item of pjObj.mediaSequence.items) {
            const seqId = parseMediaLibraryRef(item?.mediaUrl);
            if (seqId) {
              pushRef(seqId, `${label} (sequence)`);
            }
          }
        }
      }
    }
  }

  if (Array.isArray(project.cues)) {
    for (const c of project.cues) {
      if (!c || typeof c !== 'object') continue;
      const cueObj = c as {
        name?: string;
        groupMediaStates?: Record<string, { mediaUrl?: string }>;
        projectorMediaStates?: Record<string, { customMediaUrl?: string }>;
      };
      const cueLabel = `Show Cue "${cueObj.name ?? 'Cue'}"`;
      if (cueObj.groupMediaStates && typeof cueObj.groupMediaStates === 'object') {
        for (const st of Object.values(cueObj.groupMediaStates)) {
          const aid = parseMediaLibraryRef(st?.mediaUrl);
          if (aid) pushRef(aid, cueLabel);
        }
      }
      if (cueObj.projectorMediaStates && typeof cueObj.projectorMediaStates === 'object') {
        for (const st of Object.values(cueObj.projectorMediaStates)) {
          const aid = parseMediaLibraryRef(st?.customMediaUrl);
          if (aid) pushRef(aid, cueLabel);
        }
      }
    }
  }

  if (project.venue && typeof project.venue === 'object') {
    const venue = project.venue as { name?: string; modelUrl?: string; floorPlan?: { imageUrl?: string } };
    const modelAssetId = parseMediaLibraryRef(venue.modelUrl);
    if (modelAssetId) {
      pushRef(modelAssetId, `Venue 3D Model "${venue.name ?? 'venue'}"`);
    }
    const floorPlanAssetId = parseMediaLibraryRef(venue.floorPlan?.imageUrl);
    if (floorPlanAssetId) {
      pushRef(floorPlanAssetId, `Venue Floor Plan "${venue.name ?? 'venue'}"`);
    }
  }

  return refs;
}

export function collectAllMediaReferences(opts: {
  currentProject?: VeldLuxProject | null;
  undoSnapshots?: VeldLuxProject[];
  savedProjects?: Array<{ id: string; name: string; snapshot: unknown }>;
  versionSnapshots?: Array<{ id: string; projectId: string; label?: string; snapshot: unknown }>;
  otherTabProjects?: Array<{
    tabId: string;
    projectId?: string;
    projectName?: string;
    snapshot: unknown;
  }>;
  localDraft?: unknown | null;
}): MediaAssetReference[] {
  const refs: MediaAssetReference[] = [];
  if (opts.currentProject) {
    refs.push(...collectProjectMediaReferences(opts.currentProject, 'current-project'));
  }
  if (Array.isArray(opts.undoSnapshots)) {
    for (const snap of opts.undoSnapshots) {
      refs.push(...collectProjectMediaReferences(snap, 'undo-history'));
    }
  }
  if (Array.isArray(opts.savedProjects)) {
    for (const saved of opts.savedProjects) {
      refs.push(
        ...collectProjectMediaReferences(saved.snapshot, 'saved-project', {
          projectId: saved.id,
          projectName: saved.name,
        }),
      );
    }
  }
  if (Array.isArray(opts.versionSnapshots)) {
    for (const ver of opts.versionSnapshots) {
      refs.push(
        ...collectProjectMediaReferences(ver.snapshot, 'project-version', {
          projectId: ver.projectId,
          projectName: ver.label ? `Versi "${ver.label}"` : ver.id,
        }),
      );
    }
  }
  if (Array.isArray(opts.otherTabProjects)) {
    for (const tab of opts.otherTabProjects) {
      refs.push(
        ...collectProjectMediaReferences(tab.snapshot, 'other-tab', {
          projectId: tab.projectId ?? tab.tabId,
          projectName: tab.projectName ?? `Tab ${tab.tabId.slice(0, 6)}`,
        }),
      );
    }
  }
  if (opts.localDraft) {
    refs.push(...collectProjectMediaReferences(opts.localDraft, 'local-draft'));
  }
  return refs;
}

export interface MediaDeleteCheck {
  allowed: boolean;
  references: MediaAssetReference[];
  reason?: string;
}

/**
 * Determines whether a Media Library asset can be deleted safely.
 * Blocks deletion whenever references exist OR reference verification failed.
 */
export function canDeleteMediaAsset(
  assetId: string,
  references: MediaAssetReference[],
  verificationError?: string | null,
): MediaDeleteCheck {
  if (verificationError) {
    return {
      allowed: false,
      references: [],
      reason: `Tidak dapat memverifikasi referensi proyek (${verificationError}). Penghapusan dibatalkan demi keamanan data.`,
    };
  }
  const matching = references.filter((r) => r.assetId === assetId);
  if (matching.length === 0) {
    return { allowed: true, references: [] };
  }
  const labels = Array.from(
    new Set(
      matching.map((m) => {
        const scope =
          m.sourceKind === 'current-project'
            ? 'Proyek aktif'
            : m.sourceKind === 'saved-project'
              ? `Proyek tersimpan "${m.projectName ?? m.projectId ?? 'Tanpa nama'}"`
              : m.sourceKind === 'project-version'
                ? `Riwayat versi (${m.projectName ?? m.projectId ?? 'snapshot'})`
                : m.sourceKind === 'other-tab'
                  ? `Tab browser lain ("${m.projectName ?? m.projectId ?? 'aktif'}")`
                  : m.sourceKind === 'local-draft'
                    ? 'Draft lokal'
                    : 'Riwayat Undo/Redo';
        return `${scope} (${m.location})`;
      }),
    ),
  );
  return {
    allowed: false,
    references: matching,
    reason: `Aset masih digunakan oleh: ${labels.slice(0, 4).join(', ')}${labels.length > 4 ? ` (+${labels.length - 4} lainnya)` : ''}.`,
  };
}

export interface MissingMediaGroupInfo {
  groupId: string;
  groupName: string;
  assetId: string;
  mediaUrl: string;
  mediaName?: string;
}

export interface MissingMediaProjectorInfo {
  headId: string;
  headName: string;
  assetId: string;
  mediaUrl: string;
}

export function findMissingMediaProjectors(
  project: VeldLuxProject,
  availableAssetIds: ReadonlySet<string>,
): MissingMediaProjectorInfo[] {
  const missing: MissingMediaProjectorInfo[] = [];
  for (const p of project.projectors) {
    if (!p.customMediaUrl) continue;
    const assetId = parseMediaLibraryRef(p.customMediaUrl);
    if (!assetId) continue;
    if (!availableAssetIds.has(assetId)) {
      missing.push({
        headId: p.id,
        headName: p.name,
        assetId,
        mediaUrl: p.customMediaUrl,
      });
    }
  }
  return missing;
}

export function findMissingMediaGroups(
  project: VeldLuxProject,
  availableAssetIds: ReadonlySet<string>,
): MissingMediaGroupInfo[] {
  const missing: MissingMediaGroupInfo[] = [];
  for (const g of project.groups) {
    if (g.mediaMode !== 'custom-media' || !g.mediaUrl) continue;
    const assetId = parseMediaLibraryRef(g.mediaUrl);
    if (!assetId) continue;
    if (!availableAssetIds.has(assetId)) {
      missing.push({
        groupId: g.id,
        groupName: g.name,
        assetId,
        mediaUrl: g.mediaUrl,
        mediaName: g.mediaName,
      });
    }
  }
  return missing;
}
