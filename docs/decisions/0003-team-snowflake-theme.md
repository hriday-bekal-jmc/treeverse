# 0003 — Team Snowflake theme

Status: accepted · 2026-12-07

## Context

The team is "Team Snowflake" (チーム・スノーフレーク). The physical tree has a white 3D
snowflake on top, cotton snow, a white paper-chain garland, paper snowflakes, silver and
pale-blue baubles and a cotton skirt. The digital twin should look like that tree. The palette
is white, ice blue and gold.

## Decision

- **Palette tokens** (`app/globals.css`): night `#01040d`, deep `#0a1830`, snow, snow-dim, ice,
  frost, gold. The old warm-amber/cranberry tokens are gone.
- **Scene**: the snowflake topper replaces the star. The tree also gets cotton snow tufts, an
  instanced paper chain, paper-snowflake ornaments, silver/ice/white/gold baubles, a cotton
  skirt, the team's tent card and a snowman. The light modes are now `frost | gold | aurora`
  (persist key bumped to `tv:view:v2`).
- **Wish = snowflake** (`features/tree/snowflake.ts`): a deterministic generator seeded by
  FNV-1a of the text. The same seed always gives the same flake in SVG (`components/flake.tsx`)
  and in 3D. The landing preview is local only and labelled "preview only", because hanging a
  wish needs sign-in (Phase 1).
- **Advent snow**: tuft coverage = `0.3 + 0.7·day/25` (Tokyo date). It is shown as
  "Advent snow · day N of 25".
- **Snow globe**: a per-device display setting. Shake comes from a dock button or from
  `devicemotion` (iOS permission is asked on the toggle tap). The swirl decays after each shake.
- **Finale**: the topper vanishes, then returns with a burst of gold sparkles while a frost wave
  runs down the tree. It plays from the dock, at the end of the landing scroll, and once per
  session on 25 December.

## Deferred

- Real-vs-digital slider: needs the team's tree photo as a file (`public/real-tree.jpg`).
- Snowman village (user-built snowmen): needs sign-in and the Day 11 builder (Phase 2/3).
- SVG coordinates are rounded to 1e-4. Node's and the browser's trig can differ in the last bit,
  and without rounding hydration fails.
