# BOARD-SYNC durable queue — pointer

Durable queue file lives on the isolated automation host at
`/Users/macbook/.veldlux-automation/BOARD-SYNC.json` (schema
`veldlux-board-sync/2`, idempotency key `(card_id, candidate_sha,
proposed_status)`; status change on same card+SHA supersedes the prior
entry). A sanitized snapshot of the queue is committed to
`docs/automation/evidence/board-sync-snapshot.json` after each run.
No secrets, tokens or private sample data are stored in either location.
