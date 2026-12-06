# Batch 2 — Storage-Integrity Review & Remediation (2026-12-03)

## Review flow
- Independent storage-integrity reviewer (subagent, 118 tool uses) audited F-04 persistence at a17df4d and reported 2 P1 + 5 P2.
- Every finding was adversarially verified by a separate skeptic agent (default stance: refute). Both P1s received a second independent vote confirming reproduction with bun tests against the real modules.
- Verdict: F1, F2, F3, F4, F5, F6 REAL (reproduced); F7 STALE (already fixed at a17df4d — Aktif/Sampah tab exists in ProjectsModal).

## Findings → fixes (commit 626d26c)
| ID | Sev | Temuan | Fix |
|---|---|---|---|
| F1 | P1 | Preset factories hardcoded ids → Ctrl+S menimpa proyek lain + riwayat versi tercampur (direproduksi 2× independen) | unique `vlx-<ts>-<rand>` instance id per preset; `presetId` slug baru di types |
| F2 | P1 | Snapshot tanpa groups/projectors / berisi null lolos validasi → runQcAudit throw saat render, layar putih, proyek aktif sudah tertimpa (direproduksi 2×) | fail-closed: required groups/projectors, elemen array harus object |
| F3 | P2 | withCoordinationLock membungkus error body (quota/conflict/corrupt) jadi CoordinationLockError('failed') — hanya terlihat di browser asli, tidak di bun test | body error ditangkap dan dilempar verbatim; hanya lock-boundary yang rewrap |
| F4 | P2 | save/restore-version membuang trashedAt → proyek di-trash dihidupkan kembali diam-diam | trashedAt dipertahankan di saveProject/saveProjectWithVersion/restoreProjectVersion |
| F5 | P2 | readActiveOtherTabs menghapus presence >3×TTL saat baca; delete guard membaca 2× → tab suspended kehilangan proteksi | read side-effect free |
| F6 | P2 | rename >500 char → loadProject 'corrupt', proyek terkunci | validateProjectName shared gate + maxLength input |
| F7 | — | Sampah tab tidak berfungsi | STALE — sudah diimplementasi di a17df4d |

## Verification at 626d26c
- `bun run typecheck`: 0 error (core, mcp-server, web)
- `bun run test`: 86 pass, 0 fail (69 lama + 17 regression baru; 1 test optional skip bila FBX fixture tidak ada — sample asli tidak diubah)
- `bun run build`: exit 0
- `bunx playwright test`: 8 passed (f04-persistence 4, crosstab-media 2, webm-playback 2) — 41.3s, real Chromium
- Pushed non-force ke `automation/veldlux-mvp` (4e862f5..626d26c)

## Catatan
- Commit F-05 wip 4e862f5 (workspaceMode core state) berada di bawah commit fix; diff fix tidak menyentuh logika F-05.
- Reviewer concurrency masih berjalan; hasilnya akan ditindaklanjuti terpisah.
