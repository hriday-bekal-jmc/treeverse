# 0002 — Database, RLS and write path (Phase 1 groundwork)

Date: 2026-12-07 · Status: written and tested on PGlite (Postgres 17 WASM); **not yet applied to a Supabase project**.

## Shape
- `supabase/migrations/0100_schema` tables · `0200_security` helpers, RLS, grants · `0300_rpc` write path · `0400_realtime` broadcast triggers + topic policy.
- Secrets live in schema `private` (invites, unlocked Advent content, answer keys, idempotency receipts, audit log, rate limits). `private` is not in the Data API's exposed schemas, and API roles have no grants on its tables.
- Composite FKs `(x_id, event_id)` make cross-event references impossible. User-owned rows FK to `memberships(event_id, user_id) ON DELETE CASCADE`, so privacy deletion (`delete_my_event_data`) and auth-user deletion are one statement.

## Rules
- API roles can only `SELECT`, filtered by RLS. All writes are `SECURITY DEFINER` functions with `search_path = ''`, identity from `auth.uid()` only, re-checking membership, event status, ownership, limits.
- Errors: SQLSTATE `TVnnn` where `nnn` is the HTTP status; message is a stable code (`anchor_taken`, `day_locked`, …).
- Idempotency: `place_ornament` uses `(user, op, key)` receipts with payload hash under an advisory lock; claims, reactions, reports, challenge attempts rely on natural unique keys; edits/removals/moderation use revision compare-and-swap.
- Points are an append-only ledger with deterministic `award_key` uniques (`day:3:open`, `challenge:<id>`, `first_wish`).
- Advent unlock uses the DB clock only. Locked challenges are invisible through RLS; clue collectibles are visible only once earned.
- Realtime sends only `{type, id, revision}` to private topic `event:{id}`; pending/rejected wish activity is never broadcast; clients cannot publish.

## Deviations from spec §8 (deliberate)
- `events.status` adds `paused` (spec §13 admin pause).
- `ornaments.status` adds `unplaced` (model migration inventory, spec §6.2.7).
- `anchors.capacity` omitted: always 1, enforced by a partial unique index. `anchors` gained `region`/`band` for the accessible list.
- `challenge_attempts.answer` (jsonb, ≤2 KB, own-only) instead of a hash, so the one-shot day-24 deduction can be scored at the finale. Deduction submissions return `submitted`, never correct/incorrect. **Finale scoring function still to write (Phase 3).**
- Entitlements are unlocks, not consumable stock (spec "if finite" — nothing finite yet).
- Joining is invite-only; "approved email membership" not implemented yet.
- `layouts`, `media` tables deferred with their optional features (P1/P2).
- Wish length: API must enforce 240 grapheme clusters; DB caps at 600 code points (Postgres can't count graphemes).
- Rate-limit windows are never purged (tiny table); add cleanup if it grows.

## Not yet verified (needs a real Supabase project)
- Real `auth.uid()`/`auth.jwt()`, PostgREST error mapping, Realtime private-channel authorization and delivery.
- True concurrency (spec: 20 parallel claims, parallel placements on one anchor, member-cap race). PGlite is single-connection; logic relies on unique constraints, row locks and advisory locks that need a multi-connection test.
- `supabase gen types` output.
