# TreeVerse

Interactive office Christmas tree. Spec: [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md). Decisions: [`docs/decisions/`](docs/decisions/).

**Status:** landing (Team Snowflake, turning tree, leaderboard) + 3D tree page with a name-only game: find 10 hidden Santas,
hang an ornament with a message on a free branch. Data lives in Supabase; see [decision 0006](docs/decisions/0006-name-only-game.md).
The tree is a *procedural placeholder*, not the scanned tree.

## Run

Requires Node 24 and pnpm (`npm i -g pnpm`).

```sh
pnpm install
cp .env.example .env.local   # then fill in your Supabase URL + publishable key (without them the game is off)
pnpm dev            # http://localhost:3000  ·  tree at /e/demo
```

## Check

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm exec playwright install chromium   # once
pnpm e2e            # runs against `pnpm start` on :3200, needs a prior build
node scripts/shots.mjs http://localhost:3000 ./shots   # desktop + mobile screenshots for visual review
```

## Layout

| Path | What |
|---|---|
| `app/` | routes: `/` landing, `/e/[slug]` viewer |
| `components/landing.tsx` | team title over the turning tree, "Let it snow", leaderboard |
| `components/experience.tsx` | tree UI: name gate, dock, settings, Santa counter, branch card (read / hang an ornament), branch list |
| `lib/game.ts`, `stores/game.ts` | Supabase calls (RPC writes, view reads) and the game state |
| `features/tree/{santa.ts,HiddenSantas.tsx,Ornaments.tsx}` | the ten Santa spots + figures, hung ornaments |
| `components/stage.tsx` | CSS poster (paints before JS) + lazy WebGL stage, WebGL/context-loss fallback |
| `features/tree/geometry.ts` | deterministic tree, garland, baubles, anchor manifest (pure, tested) |
| `features/tree/{Scene,Tree,shaders}.tsx` | R3F scene, camera rigs, GLSL |
| `stores/viewer.ts` | local view state; display prefs persisted to localStorage (non-sensitive only) |
| `tests/unit`, `tests/e2e` | Vitest, Playwright |

## Database

Migrations: `supabase/migrations/*_game.sql` (players, finds, ornaments) and `*_admin.sql` (passcode-gated admin
tools; type the name `HRIDAYBEKALADMIN` in the app to get the passcode prompt — decision 0007). `pnpm test` runs it in PGlite (in-process Postgres 17) as
the `anon` role and checks accounts, Santa finds, leaderboard order and ornament locking. It does not replace testing on Supabase itself.

### Set up Supabase (free)

1. Create a project at [supabase.com](https://supabase.com) (Free plan; region close to the office, e.g. Tokyo).
2. **SQL Editor → New query**: paste each file in `supabase/migrations/` (in name order) and run it once.
   (Or with the CLI: `npx supabase login`, `npx supabase link --project-ref <ref>`, `npx supabase db push`.)
   Then set the admin passcode (12+ characters, keep it out of Git and chat):
   `select private.set_admin_passcode('your long passcode');`
3. **Project Settings → API Keys**: copy the project URL and the **publishable** key (`sb_publishable_…`, or the legacy
   `anon` key) into `.env.local` (and into your host's env vars when deploying). Never use the secret / service_role key here.
4. Restart `pnpm dev`. The tree page now asks for a name.

Free projects pause after about a week without database activity; resume from the dashboard if that happens.
