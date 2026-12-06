# Cross-Tab & LiveSync Media Coordination Contract

## Tujuan
Menjamin tidak ada aset media di `veldlux-media` (IndexedDB) yang hilang atau rusak akibat operasi paralel antar tab browser, penulisan proyek/versi, atau pembaruan agen MCP melalui LiveSync.

## Writer Lock Tunggal
Semua mutasi penyimpanan proyek, versi, dan media harus berjalan di bawah lock koordinasi bernama `veldlux:media-project-coordination` (`apps/web/src/lib/crossTabCoordinator.ts`):
- **Operasi hapus (`verifyAndDeleteMediaAsset`)**: `requireLock: true` (**fail-closed**). Jika `navigator.locks` tidak tersedia atau gagal memperoleh lock, penghapusan dibatalkan.
- **Operasi tulis non-destruktif** (`saveMediaAsset`, `restoreMediaAsset`, `saveProject`, `saveProjectWithVersion`, `restoreProjectVersion`, `renameProject`, `deleteProject`): menggunakan lock eksklusif ketika tersedia dan re-entrant dalam tab yang sama (`activeLockDepth`), sehingga tidak terjadi deadlock saat guard memanggil store.

## Sumber Referensi Wajib Sebelum Hapus
`verifyAndDeleteMediaAsset` (`apps/web/src/lib/mediaDeleteGuard.ts`) memeriksa semua sumber melalui `collectAllMediaReferences` (`packages/core/src/media.ts`):
1. Proyek aktif (`current-project`) + identitas `project.id` & `project.revision` terbaru.
2. Riwayat Undo/Redo (`undo-history`).
3. Draft lokal di `localStorage` (`local-draft`).
4. Seluruh proyek tersimpan di `veldlux-projects` (`saved-project`).
5. Seluruh snapshot riwayat versi di store `versions` (`project-version`).
6. Seluruh tab browser lain yang masih hidup (`other-tab`) melalui registry `veldlux:tab-presence:<tabId>` (heartbeat 5 detik, TTL 20 detik, dibersihkan saat `beforeunload`/`pagehide`).

**Aturan fail-closed:** Jika salah satu sumber gagal dibaca atau di-parse (termasuk `localStorage`, `readActiveOtherTabs`, `listSavedProjects`, atau `listProjectVersions`), penghapusan dibatalkan.

## LiveSync & Rollback
- Revisi dan ID proyek aktif diperiksa sebelum membaca, sesudah membaca, dan sesudah `deleteAsset`.
- Jika LiveSync (`connectLiveSync`) atau edit UI mengubah revisi selama transaksi hapus, `restoreAsset` otomatis memulihkan aset dari Sampah.
- Jika `restoreAsset` gagal atau melempar error, guard mengembalikan `rollbackFailed: true` dengan peringatan `KRITIS` agar pengguna segera memulihkan dari tab Sampah.

## Notifikasi Lintas Tab (`BroadcastChannel`)
Channel `veldlux:sync-channel` dipakai **khusus untuk notifikasi invalidasi cache & refresh UI** (`media-changed`, `project-changed`, `version-changed`), bukan sebagai pengganti lock transaksi. `MediaManagerPanel` dan `ProjectsModal` berlangganan event ini saat terbuka, termasuk memanggil `invalidateMediaTexture` untuk aset yang berubah di tab lain.

## Status Permanent Deletion (GC)
Penghapusan permanen (hard delete / orphan GC) tetap **nonaktif** hingga kartu ini dan verifikasi browser nyata selesai.
