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

## Next: Phase 1

Needs either Docker (local `supabase start`) or a hosted Supabase dev project. See spec §15.
