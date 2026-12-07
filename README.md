# TreeVerse

Interactive office Christmas tree. Spec: [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md). Decisions: [`docs/decisions/`](docs/decisions/).

**Status: Phase 0.** Cinematic landing + 3D viewer of a *procedural placeholder tree* (not the scanned tree). No accounts, database or persistence yet; nothing user-generated is stored.

## Run

Requires Node 24 and pnpm (`npm i -g pnpm`).

```sh
pnpm install
pnpm dev            # http://localhost:3000  ·  viewer at /e/demo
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
| `components/landing.tsx` | scroll story (Lenis smooth scroll, word reveals, chapters drive the 3D camera) |
| `components/experience.tsx` | viewer UI: dock, display settings, branch card, accessible branch list |
| `components/stage.tsx` | CSS poster (paints before JS) + lazy WebGL stage, WebGL/context-loss fallback |
| `features/tree/geometry.ts` | deterministic tree, garland, baubles, anchor manifest (pure, tested) |
| `features/tree/{Scene,Tree,shaders}.tsx` | R3F scene, camera rigs, GLSL |
| `stores/viewer.ts` | local view state; display prefs persisted to localStorage (non-sensitive only) |
| `tests/unit`, `tests/e2e` | Vitest, Playwright |

## Database (Phase 1 groundwork)

`supabase/migrations/` holds schema, RLS, transactional RPCs and realtime; `supabase/seed.sql` is a **dev-only** demo event
(Team Snowflake theme, 25 Advent days, dev invite token `treeverse-dev-invite`). Design notes: [`docs/decisions/0002-database.md`](docs/decisions/0002-database.md).

`pnpm test` runs the migrations + seed in PGlite (in-process Postgres 17) and checks access rules, idempotency, awards,
Advent gating, challenges, realtime payloads and privacy deletion. It does not replace testing on Supabase itself.

When Supabase is available (Docker + `npx supabase start`, or a hosted dev project):

```sh
npx supabase db reset          # LOCAL ONLY: applies migrations + seed
npx supabase gen types typescript --local > lib/supabase/types.ts
```

Never run `db reset` or the seed against production (spec §11, §15).

Anchors in the seed are generated from the 3D geometry: `node scripts/anchors-sql.mts`, paste between the `@anchors` markers.
