# 0010 — Two sets of hidden-Santa spots, switched by the admin

Date: 2026-12-17 · Status: built.

- Asked for: new Santa spots for a contest (some people already played the first set), with a mix of easy, medium
  and hard; an admin control to switch to them that resets only the count.
- The spots stay in code (`features/tree/santa.ts`: set 1 = the first hunt, set 2 = the contest), so they can be
  checked by tests and screenshots. The database only stores which set is live (`game_settings.santa_layout`,
  migration `20261217000100_santa_layout.sql`).
- `admin_set_santa_layout` switches the set and deletes every Santa find. Players, ornaments, messages and Golden
  Santas stay. Players with 0 finds drop off the leaderboard until they find one again (the leaderboard lists finders).
- A database without the new table still plays, on set 1.
- `?debug&santas=2` previews set 2 locally without the server (for screenshots).
