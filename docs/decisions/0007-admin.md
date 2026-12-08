# 0007 — Admin controls

Date: 2026-12-08 · Status: built, tested on PGlite.

- Asked for: admin controls for the name `HRIDAYBEKALADMIN`. Names carry no password (0006), so the name alone would
  make anyone admin. The name therefore only opens a **passcode** prompt; the passcode is what grants admin.
- Passcode: set in the Supabase SQL Editor with `private.set_admin_passcode(...)` (12+ chars). Stored salted
  (sha256) in schema `private`, which the API roles cannot read. Never in Git or the app bundle.
- Every admin RPC re-checks the passcode. A wrong try is logged; 5 wrong tries in 15 minutes lock admin out for the
  rest of that window (also locks out the real admin — accepted for an office game). Admin RPCs return
  `{"error": "admin_denied"}` instead of raising, so the failed-try log is not rolled back.
- The admin name cannot be registered as a player (`name_reserved`).
- Tools: list players (finds, ornaments, joined), reset one player's finds or everyone's, delete a player (cascades
  their finds + ornaments), remove any ornament (also from the branch card). Every action asks to confirm.
- The passcode lives only in the tab's memory; reload = enter it again.
