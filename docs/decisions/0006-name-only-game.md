# 0006 — Name-only game: Santa hunt, ornaments, leaderboard

Date: 2026-12-08 · Status: built and tested on PGlite; **not yet applied to a Supabase project**.

## What the user asked for (overrides the spec where they differ)
- No sign-in. People type their name and press Enter. The same name later is the same account. Names are unique in the office, so a name *is* the account; the gate tells people to add a surname or team if two people share a name.
- Ten Santas: five inside the tree, one behind the presents, four around the town. They are in the same spots for everyone. Most found wins; on a tie, whoever reached that count first wins.
- Ornaments: pick a free branch, choose bauble/star/bell + colour, write a message. The branch is then locked to you. Others see it as a green pill in the branch list and can tap it on the tree to read it.
- Landing page cut to: Team Snowflake + turning tree, "Let it snow" + way in, leaderboard. The wish preview, Advent doors and story chapters are gone.

## Data (`supabase/migrations/20261208000100_game.sql`)
- Replaces the earlier auth/invite/Advent schema (0002, still in git history). It has three tables:
  - `players`: unique `name_key` = lower(name).
  - `santa_finds`: one row per player per Santa, 1–10.
  - `ornaments`: primary key `anchor_key`, so a branch can only be taken once.
- Read through RLS select-only policies and two views: `leaderboard` (with a rank) and `tree_ornaments` (with the player's name).
- The API roles have no write grants. All writes go through `security definer` RPCs (`enter`, `find_santa`, `place_ornament`). These validate the input and raise stable codes: `name_invalid`, `anchor_taken`, `limit_reached`, …
- Each player can hang at most **3 ornaments** (my default, so one person can't fill all 160 branches; change `ORNAMENT_LIMIT` and the SQL together). A per-player advisory lock enforces this.

## Known, accepted trade-offs
- Anyone who types your name is you. The player id is not a secret, because `enter(name)` returns it. This is fine for an office game and is exactly what was asked. Don't reuse this model for anything that matters.
- A determined person could call `find_santa` without finding anything. The leaderboard is trust-based.
- The device remembers only `{id, name}` (localStorage `tv:player`). Finds and ornaments always come from the server, which is polled every 20 s and when the tab regains focus.
