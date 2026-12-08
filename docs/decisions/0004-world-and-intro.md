# 0004 — The world around the tree, and the entrance

Status: accepted · 2026-12-08

## Entrance
The snowflake materialises at the top of the tree, spinning fast and slowing as its glow builds. It is
then "placed" with a flare, a ring, gold sparkles and a gentle settle. After a pause, light pours down
from the top and the garland bulbs switch on one by one along the wire. The camera starts on the
treetop and eases back as the light comes. The timeline is a pure module, `features/tree/intro.ts`.

We dropped an earlier version where the flake flew in from the camera, because up close the low-poly
cut edges looked rough.

## World (`features/world/`)
- **Layout** (`village.ts`): a pure, seeded layout. It holds 360° of huts, a market (gingerbread, cocoa,
  ornaments), a skating pond, lamps on a path ring, pines and distant cabin lights. It also defines
  the ground height field and the footprints. Each villager index keeps its role and parameters, so
  a busier day only *adds* villagers.
- **Advent liveliness**: `activity(day)` rises from 0.15 on 1 Dec, peaks at 1.0 on 15–18 Dec, then
  settles at 0.75. It drives the villager count (6 → 48), how many windows and eave lights are on, and
  (through `snowCoverage`) how hard it snows.
- **Rendering budget**: the town is merged into three draw calls (solid, window glass, glow points).
  Villagers are instanced. The world adds about 18 draw calls. On the AMD iGPU it measured 165 fps at
  1280×760@1.5x and 61 fps at 390×844@3x. The low tier halves pines and villagers and drops fog
  layers, bokeh and shadows.
- **Light**: a visible moon low in the sky (~12°, so it stays in frame) and a separate, higher
  moonlight for shadows, so shadows don't swallow the foreground. Image lighting is kept at 0.6 so the
  snow reads blue at night rather than daylight white.
- **Santa** flies past the moon for 15 s every 90 s, the first time 18 s after load.
- **Frost** builds up in the screen corners through Advent. It is CSS/SVG, painted once and animated
  only with opacity and transform.

## Rules this added
- No `pow()` of a value that can dip below 0 (NaN on D3D). A unit test checks `sqrt` and `pow` in the
  tree shaders.
- Tests that are about structure, not animation, run with `reducedMotion: "reduce"`. Under
  SwiftShader in CI, continuous rendering starves Playwright's stability checks.
