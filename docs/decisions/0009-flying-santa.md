# 0009 — Catching the flying Santa

Date: 2026-12-16 · Status: built.

- Asked for: tapping the sleigh in the sky does something fun — Ho Ho Ho lettering, a present carrying an omikuji
  (admin-editable slips), a light show while it falls, a Golden Santa for whoever caught him, and tasteful sounds.
- Not in the spec; additive. Data: migration `20261216000100_sky_santa.sql` adds `golden_santa` and `omikuji`
  tables, `catch_golden_santa`, `admin_save_omikuji` / `admin_delete_omikuji`; the leaderboard gains a `golden` column
  (tie-break after finds) and `admin_reset_finds` also clears golden stars.
- Guests can catch him and get a slip, but only named players earn the star (needs the game backend).
- If the omikuji table is empty or unreachable, slips come from `DEFAULT_OMIKUJI` in `lib/game.ts` (real slips, not
  placeholders).
- Sounds are synthesized with WebAudio (no audio files). Background music: Jingle Bells, Silent Night, We Wish You a
  Merry Christmas and Deck the Halls on a soft music box with bass and light reverb, in turn, with pauses (all public
  domain; own "BGM" switch). Effects: sleigh bells
  on every other pass, a short chime on catch, a sparkle
  on landing, a shrine bell for the slip, two notes when a hidden Santa is found. Off switch in settings
  (a UI preference, kept in localStorage).
