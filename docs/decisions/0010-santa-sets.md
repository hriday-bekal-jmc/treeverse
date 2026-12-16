# 0010 — Two sets of hidden-Santa spots, switched by the admin

Date: 2026-12-17 · Status: built.

- Asked for: new Santa spots for a contest (some people already played the first set), with a mix of easy, medium
  and hard; an admin control to switch to them that resets only the count.
- The spots stay in code (`features/tree/santa.ts`: set 1 = the first hunt, set 2 = the contest), so they can be
  checked by tests and screenshots. The database only stores which set is live (`game_settings.santa_layout`,
  migration `20261217000100_santa_layout.sql`).
- Changed after: each set keeps its own finds (`santa_finds.layout`, migration `20261218000100_finds_per_layout.sql`).
  Switching deletes nothing; the game, the leaderboard and the admin list show the live set's count, and switching
  back brings that set's counts back. Players with 0 finds in the live set aren't on the leaderboard.
- "Restart hunt" clears the live set's finds only (plus Golden Santas, as before).
- The leaderboard lists everyone, not a top 10 (company event); the list scrolls.
- A database without the new table still plays, on set 1.
- `?debug&santas=2` previews set 2 locally without the server (for screenshots).
