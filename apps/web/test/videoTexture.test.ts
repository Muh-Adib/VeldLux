import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

let resolveQueue: Array<{
  assetId: string;
  resolve: (val: { objectUrl: string; meta: { id: string; name: string; kind: 'video' | 'image'; mimeType: string; sizeBytes: number; addedAt: number } } | null) => void;
  reject: (err: unknown) => void;
}> = [];

const revokedUrls: string[] = [];
let createdUrlCounter = 0;

const actualMediaLibrary = await import('../src/lib/mediaLibrary?actual');

mock.module('../src/lib/mediaLibrary', () => ({
  ...actualMediaLibrary,
  resolveMediaAsset: (assetId: string) =>
    new Promise((resolve, reject) => {
      resolveQueue.push({ assetId, resolve, reject });
    }),
}));

function makeFakeVideoElement() {
  const listeners = new Map<string, Array<() => void>>();
  return {
    src: '',
    loop: false,
    muted: false,
    playsInline: false,
    crossOrigin: '',
    preload: '',
    readyState: 4,
    duration: 12,
    currentTime: 0,
    error: null as null | { code: number },
    addEventListener: (ev: string, cb: () => void) => {
      const list = listeners.get(ev) ?? [];
      list.push(cb);
      listeners.set(ev, list);
    },
    emit: (ev: string) => {
      for (const cb of listeners.get(ev) ?? []) cb();
    },
    play: () => Promise.resolve(),
    pause: () => {},
    removeAttribute: () => {},
    load: () => {},
  };
}

describe('videoTexture F-01 resolver & lifecycle', () => {
  const origDoc = (globalThis as { document?: unknown }).document;
  const origRevoke = URL.revokeObjectURL;

  beforeEach(() => {
    resolveQueue = [];
    revokedUrls.length = 0;
    createdUrlCounter = 0;
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => {
        if (tag === 'video') return makeFakeVideoElement();
        return {};
      },
    };
    URL.revokeObjectURL = (u: string) => {
      revokedUrls.push(u);
    };
  });

  afterEach(async () => {
    const mod = await import('../src/lib/videoTexture');
    mod.releaseUnusedMediaTextures(new Set());
    (globalThis as { document?: unknown }).document = origDoc;
    URL.revokeObjectURL = origRevoke;
  });

  test('deduplicates concurrent media-library:// resolutions and caches by logical identity', async () => {
    const {
      getOrLoadMediaTexture,
      getVideoTransport,
      playVideoUrl,
      pauseVideoUrl,
      seekVideoUrl,
      releaseUnusedMediaTextures,
      getMediaTextureDebugStats,
    } = await import('../src/lib/videoTexture');

    const logicalUrl = 'media-library://asset-dedup-1';
    let cb1Calls = 0;
    let cb2Calls = 0;

    const ph1 = getOrLoadMediaTexture(logicalUrl, () => {
      cb1Calls++;
    });
    const ph2 = getOrLoadMediaTexture(logicalUrl, () => {
      cb2Calls++;
    });

    // Same placeholder returned, only 1 in-flight IndexedDB lookup
    expect(ph1).toBe(ph2);
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(1);
    expect(getMediaTextureDebugStats().inFlightCount).toBe(1);

    const objUrl = `blob:http://localhost:5175/${++createdUrlCounter}`;
    resolveQueue[0].resolve({
      objectUrl: objUrl,
      meta: {
        id: 'asset-dedup-1',
        name: 'Loop.webm',
        kind: 'video',
        mimeType: 'video/webm',
        sizeBytes: 1024,
        addedAt: Date.now(),
      },
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(cb1Calls).toBe(1);
    expect(cb2Calls).toBe(1);

    // Subsequent call returns real VideoTexture keyed by logicalUrl (never blob:)
    const realTex = getOrLoadMediaTexture(logicalUrl);
    expect(realTex).not.toBe(ph1);

    // Transport works with logicalUrl
    const transport = getVideoTransport(logicalUrl);
    expect(transport).toBeDefined();
    expect(transport?.url).toBe(logicalUrl);
    playVideoUrl(logicalUrl);
    expect(getVideoTransport(logicalUrl)?.playing).toBe(true);
    seekVideoUrl(logicalUrl, 5);
    expect(getVideoTransport(logicalUrl)?.currentTime).toBe(5);
    pauseVideoUrl(logicalUrl);
    expect(getVideoTransport(logicalUrl)?.playing).toBe(false);

    // Shared ownership: keeping logicalUrl in active set does NOT dispose it
    releaseUnusedMediaTextures(new Set([logicalUrl]));
    expect(revokedUrls).toEqual([]);
    expect(getVideoTransport(logicalUrl)).toBeDefined();

    // Removing from active set disposes texture and revokes objectUrl
    releaseUnusedMediaTextures(new Set());
    expect(revokedUrls).toEqual([objUrl]);
    expect(getVideoTransport(logicalUrl)).toBeUndefined();
  });

  test('marks missing asset cleanly and discards stale resolution after invalidation', async () => {
    const {
      getOrLoadMediaTexture,
      invalidateMediaTexture,
      isMediaAssetMissing,
      getMediaLoadError,
    } = await import('../src/lib/videoTexture');

    const missingUrl = 'media-library://asset-missing-9';
    let reRenderCalls = 0;
    const onMissingLoad = () => {
      reRenderCalls += 1;
      // Simulate Viewport3D setTexTick -> useMemo re-running getOrLoadMediaTexture
      getOrLoadMediaTexture(missingUrl, onMissingLoad);
    };
    getOrLoadMediaTexture(missingUrl, onMissingLoad);
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(1);
    resolveQueue[0].resolve(null);
    await new Promise((r) => setTimeout(r, 15));

    expect(isMediaAssetMissing(missingUrl)).toBe(true);
    expect(getMediaLoadError(missingUrl)).toContain('asset-missing-9');
    expect(reRenderCalls).toBe(1);
    // Must short-circuit subsequent calls without starting another IndexedDB lookup
    expect(resolveQueue).toHaveLength(1);

    // Stale async resolution after invalidateMediaTexture must revoke its objectUrl and not cache
    const staleUrl = 'media-library://asset-stale-2';
    getOrLoadMediaTexture(staleUrl);
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(2);
    invalidateMediaTexture(staleUrl);

    const staleBlob = `blob:http://localhost:5175/${++createdUrlCounter}`;
    resolveQueue[1].resolve({
      objectUrl: staleBlob,
      meta: {
        id: 'asset-stale-2',
        name: 'Stale.mp4',
        kind: 'video',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
        addedAt: Date.now(),
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(revokedUrls).toContain(staleBlob);
  });

  test('transient resolveMediaAsset failure can recover via clearMediaLoadError and retry', async () => {
    const {
      getOrLoadMediaTexture,
      clearMediaLoadError,
      getMediaLoadError,
      isMediaAssetMissing,
    } = await import('../src/lib/videoTexture');

    const transientUrl = 'media-library://asset-transient-1';
    getOrLoadMediaTexture(transientUrl);
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(1);
    resolveQueue[0].reject(new Error('IndexedDB temporary lock'));
    await new Promise((r) => setTimeout(r, 15));

    expect(isMediaAssetMissing(transientUrl)).toBe(false);
    expect(getMediaLoadError(transientUrl)).toContain('IndexedDB temporary lock');

    // Immediate call within cooldown short-circuits (no extra IndexedDB lookup)
    getOrLoadMediaTexture(transientUrl);
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(1);

    // Clearing error (or waiting past cooldown) allows clean retry and recovery
    clearMediaLoadError(transientUrl);
    let recovered = false;
    getOrLoadMediaTexture(transientUrl, () => {
      recovered = true;
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(2);
    const recoveredBlob = `blob:http://localhost:5175/${++createdUrlCounter}`;
    resolveQueue[1].resolve({
      objectUrl: recoveredBlob,
      meta: {
        id: 'asset-transient-1',
        name: 'Recovered.mp4',
        kind: 'video',
        mimeType: 'video/mp4',
        sizeBytes: 4096,
        addedAt: Date.now(),
      },
    });
    await new Promise((r) => setTimeout(r, 15));
    expect(recovered).toBe(true);
    expect(getMediaLoadError(transientUrl)).toBeUndefined();
  });

  test('P2-01: rapid media switching A -> B -> A starts fresh resolution and revokes stale gen-0 blob', async () => {
    const {
      getOrLoadMediaTexture,
      invalidateMediaTexture,
      getVideoTransport,
      getMediaTextureDebugStats,
    } = await import('../src/lib/videoTexture');

    const urlA = 'media-library://asset-rapid-A';
    let aLoadedCount = 0;

    // 1. Select A (starts gen 0)
    const ph0 = getOrLoadMediaTexture(urlA, () => {
      aLoadedCount++;
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(1);

    // 2. Switch to B -> A is invalidated before gen 0 settles
    invalidateMediaTexture(urlA);

    // 3. Switch back to A -> must start a NEW gen-1 resolution immediately
    const ph1 = getOrLoadMediaTexture(urlA, () => {
      aLoadedCount++;
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(2);
    expect(getMediaTextureDebugStats().inFlightCount).toBe(1);

    // 4. Stale gen-0 settles first: must be revoked and NOT wipe gen-1 in-flight!
    const staleBlobA = `blob:http://localhost:5175/${++createdUrlCounter}`;
    resolveQueue[0].resolve({
      objectUrl: staleBlobA,
      meta: {
        id: 'asset-rapid-A',
        name: 'A.mp4',
        kind: 'video',
        mimeType: 'video/mp4',
        sizeBytes: 1000,
        addedAt: Date.now(),
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(revokedUrls).toContain(staleBlobA);
    expect(getVideoTransport(urlA)).toBeUndefined();
    expect(getMediaTextureDebugStats().inFlightCount).toBe(1);

    // 5. Fresh gen-1 settles: must cache and notify callback!
    const freshBlobA = `blob:http://localhost:5175/${++createdUrlCounter}`;
    resolveQueue[1].resolve({
      objectUrl: freshBlobA,
      meta: {
        id: 'asset-rapid-A',
        name: 'A.mp4',
        kind: 'video',
        mimeType: 'video/mp4',
        sizeBytes: 1000,
        addedAt: Date.now(),
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(aLoadedCount).toBe(1);
    expect(getVideoTransport(urlA)).toBeDefined();
    expect(getOrLoadMediaTexture(urlA)).not.toBe(ph0);
    expect(getOrLoadMediaTexture(urlA)).not.toBe(ph1);
  });

  test('P2-02: classifies missing vs transient vs unsupported and supports controlled retryMediaLoad', async () => {
    const {
      getOrLoadMediaTexture,
      getMediaLoadErrorInfo,
      retryMediaLoad,
      subscribeMediaTextureChanges,
    } = await import('../src/lib/videoTexture');

    const url = 'media-library://asset-retry-ctrl';
    // Simulate Viewport3D holding the placeholder and subscribing to texture changes
    let viewportTexTick = 0;
    const unsub = subscribeMediaTextureChanges((changedUrl) => {
      if (changedUrl === url) viewportTexTick++;
    });

    const placeholder = getOrLoadMediaTexture(url);
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(1);
    resolveQueue[0].reject(new Error('Transient IDB error'));
    await new Promise((r) => setTimeout(r, 10));

    expect(getMediaLoadErrorInfo(url)?.kind).toBe('transient');
    expect(getOrLoadMediaTexture(url)).toBe(placeholder);
    const ticksBeforeRetry = viewportTexTick;

    let retried = false;
    retryMediaLoad(url, () => {
      retried = true;
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(resolveQueue).toHaveLength(2);

    const blobUrl = `blob:http://localhost:5175/${++createdUrlCounter}`;
    resolveQueue[1].resolve({
      objectUrl: blobUrl,
      meta: {
        id: 'asset-retry-ctrl',
        name: 'Clip.mp4',
        kind: 'video',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
        addedAt: Date.now(),
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(retried).toBe(true);
    expect(getMediaLoadErrorInfo(url)).toBeUndefined();
    expect(viewportTexTick).toBeGreaterThan(ticksBeforeRetry);
    // Viewport3D re-reading the same logicalUrl now gets the real VideoTexture, not placeholder
    const updatedTex = getOrLoadMediaTexture(url);
    expect(updatedTex).not.toBe(placeholder);
    unsub();
  });
});
