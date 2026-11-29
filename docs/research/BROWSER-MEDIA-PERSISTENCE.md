# Browser Media Persistence: IndexedDB vs OPFS vs File System Access API

Research for VeldLux: how to persist user-uploaded video/image files (tens to hundreds of MB) so they survive reload. Primary sources: MDN, web.dev / Chrome Developers, WHATWG File System spec.

> [!NOTE]
> Written 2026-11-28. Browser storage behavior changes frequently; verify with `navigator.storage.estimate()` at runtime.

## 1. IndexedDB Blob Storage

### Capacity & quota
- There is **no single enforced size limit** ([MDN: IndexedDB API](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)). Quotas are a fraction of disk: Chrome historically ~⅓ of free disk (up to ~80% for installed PWAs); Firefox up to ~50% of disk with per-origin eTLD+1 groups capped at ~10%; Safari uses a smaller, less-documented fraction ([MDN: Storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)).
- **Safari/iOS caveats**: older versions capped per-origin storage (~50 MB historically, later raised) and could purge `best-effort` storage after **7 days of non-use** for non-home-screen sites. Safari 16.4+ supports `navigator.storage.persist()`.
- Query at runtime with `navigator.storage.estimate()` ([MDN: estimate](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate)); call `navigator.storage.persist()` ([MDN: persist](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist)) so media is only evicted by explicit user action.

### Performance & structuredClone
- **Blobs are cheap to clone**: a Blob is a reference to immutable data. `structuredClone(blob)` — and storing a Blob in IndexedDB — does **not** copy the underlying bytes; IndexedDB stores large Blobs file-backed, not serialized. Cloning a 2 GB video Blob is near-instant.
- **Never** convert large media to `ArrayBuffer`/base64 before storing (`blob.arrayBuffer()`, `FileReader.readAsDataURL`) — that materializes the whole file in memory and multiplies cost.
- Store the original `File` object directly (it inherits from `Blob`); IndexedDB handles it identically.
- Historical gotchas: some older WebKit versions had trouble with very large per-entry Blobs (chunking was a workaround, generally unnecessary now); `QuotaExceededError` can fire even with free disk — wrap writes in try/catch.

## 2. Origin Private File System (OPFS)

- A private, sandboxed, origin-scoped file system; no permission prompts, invisible to the user ([MDN: File System API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API), [WHATWG File System spec](https://fs.spec.whatwg.org/), [Chrome Developers: private file system](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)).
- **Support**: Chrome/Edge 102+, Firefox 111+, Safari 15.2+ (basic OPFS + sync handles in Workers); async `createWritable()` from Chrome 121+ / Safari 16.4+ / Firefox 111+. Broader than `showOpenFilePicker`, which is Chromium-only.
- **Sync access handles** (`createSyncAccessHandle()`) are the fastest storage path in the platform — near in-memory throughput, ~3–10× faster than IndexedDB for large sequential I/O ([web.dev: How fast is the OPFS?](https://web.dev/articles/how-fast-is-the-origin-private-file-system)) — but **worker-only** and exclusive (one handle per file; must `close()`).
- On the main thread use async `FileSystemFileHandle.createWritable()` (slower, still fine for hundreds of MB).
- Same quota/eviction regime as IndexedDB; pair with `navigator.storage.persist()`.

## 3. File System Access API (`showOpenFilePicker`)

- Returns a `FileSystemFileHandle` for a real user-visible file; Chromium-only ([Chrome Developers: File System Access API](https://web.dev/articles/file-system-access)) — **no Firefox or Safari support**, so it can't be the sole store.
- **Permission does not survive reload by default**: the handle itself can be stored in IndexedDB, but after reload `queryPermission()` returns `'prompt'` and `requestPermission()` requires a fresh user gesture ([web.dev: faster, more powerful file opening](https://web.dev/articles/fs-access-api-faster-more-powerful-file-opening), [web.dev: persistent permissions](https://web.dev/articles/persistent-file-permissions)). Chrome 122+ ships persistent permissions (flag/heuristics), but it is not portable.
- Consequently it is a **session-oriented API**: good for "export/import to disk" and read-only viewing of user-chosen files, but every reload risks a permission prompt — unusable as the only persistence layer.

## 4. Recommendation for VeldLux

Replace the localStorage-only snapshot (localStorage is ~5 MB and string-only — unsuitable for media) with a tiered store:

- **Media library (videos/images): OPFS, with IndexedDB metadata manifest.** Store the actual media bytes in OPFS (async `createWritable()` on the main thread is sufficient; use sync handles in a Worker when you need fast sequential I/O, e.g. transcoding/caching). Keep a manifest in IndexedDB (or OPFS JSON) mapping asset IDs → file names, dimensions, codec, checksums. OPFS is cross-browser (Chrome 102+, Firefox 111+, Safari 15.2+), prompt-free, and fastest for large files.
  - *Simpler alternative*: store Blobs directly in IndexedDB — one fewer API surface, universally supported, and Blob-clone is near-free. If VeldLux wants minimal code over maximum I/O speed, this is acceptable.
- **Never put media in localStorage**, and never base64 media into JSON snapshots — keep the project snapshot (mapping/layout state) in localStorage/IndexedDB with only asset *references*, not bytes.
- **Rehydration**: on load, get the `FileHandle`/`Blob` from storage, then `const url = URL.createObjectURL(blob)` (or `URL.createObjectURL(await fileHandle.getFile())`) and set `videoEl.src = url`. Object URLs are free mappings — playback and seeking stream from the file-backed Blob. Revoke with `URL.revokeObjectURL()` on teardown to avoid leaks.
- **Call `navigator.storage.persist()`** on first meaningful use so the browser won't evict the media library under disk pressure; surface `navigator.storage.estimate()` quota in the UI.
- **Use the File System Access API only as an optional enhancement** (Chromium-only): "Import from folder…" / "Export project + media to disk" flows, with `queryPermission()`/`requestPermission()` re-confirmation per session. It is not a persistence store.
- **Seeking caveat**: for HTTP-style Range/seek behavior over stored blobs, a Service Worker streaming `Response(blob, {status: 200})` is an option, but plain `src = objectURL` already supports seeking in modern browsers.

## Recommendation summary (5 bullets)

- **Store media bytes in OPFS** (async `createWritable()` from main thread; sync handles in a Worker for heavy I/O) — supported across Chrome 102+/Firefox 111+/Safari 15.2+, no permission prompts, fastest large-file I/O. IndexedDB-with-Blobs is the acceptable simpler fallback.
- **Keep metadata/manifest (asset ID → OPFS path, dims, codec) in IndexedDB**, and keep the project snapshot JSON-free of media — never base64 media into localStorage.
- **Rehydrate `<video>`/`<img>` via `URL.createObjectURL(blobOrFile)`**, then `URL.revokeObjectURL()` on teardown; playback and seeking stream from the file-backed Blob.
- **Call `navigator.storage.persist()`** early and monitor `navigator.storage.estimate()` so the media library survives disk pressure and Safari's best-effort eviction.
- **Treat the File System Access API as a Chromium-only import/export enhancement only** — handle permissions don't survive reload without a re-prompt, so it cannot be the sole persistence layer.
