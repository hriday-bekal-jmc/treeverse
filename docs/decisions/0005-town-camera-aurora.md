# 0005 — Street town, creatures, aurora, free camera

**Status:** accepted · 2026-12-08

## Town
- The ring of huts is replaced by a street plan (`features/world/village.ts`): a lamp-lit square (r 7 m) around
  the tree and four bending streets. Main street: bakery, toy shop, cocoa house, gift shop, then Santa's workshop
  closing the street. Market lane: stalls. A stable and fenced reindeer paddock, a skating pond, cottages between
  the streets, pines in the gaps and forest on the hills. Layout stays deterministic (seeded).
- Ground is flattened and tinted as packed snow along streets/square (`pathMask`). Mesh heights are cached in a
  grid once (~0.2 s) so walkers and the ground mesh share exact values.
- Walkers stroll a street out and back (easing to a stop and turning with damped heading), circle the square,
  shop at fronts, skate, carol, build snowmen. Elves (count grows with Advent activity) haul presents on the main
  street, hammer at the workshop, wrap at the gift shop. Five reindeer amble and graze; three polar bears at the pond.
- Chimney smoke: GPU point puffs per chimney, only from lit houses (shops and workshop always).

## Sky
- Aurora curtains in the sky shader, low in the north-east behind the tree. Faint by default, full in the
  "aurora" light mode. Only slow drift; kept under Bloom's threshold so it can't flicker.

## Camera
- OrbitControls → drei `CameraControls`: zoom goes toward the cursor/pinch point, right-drag / two fingers
  pan, smooth damping, target bounded to the tree's volume (so any branch — and later a hidden Santa inside —
  is reachable). Idle turntable resumes after 6 s.
- Inside the tree, point sprites near the lens shrink away (0.3–1.2 m) instead of filling the screen.

## Hidden Santa
- A small Santa (0.17 m) hides inside the foliage at a random spot each visit (`features/tree/santa.ts`):
  42–60 % of the silhouette radius, mid-height. Session state only (nothing persisted; no backend yet).
- From outside, the needles hide him and the tree's invisible tap shell takes taps first, so you have to zoom
  inside the tree to tap him. Clue: his lantern twinkles every ~7 s through the gaps.
- Found → hop + spin + sparkle burst, he keeps waving; a card shows the time and "Hide him again" (new spot).
- `?santa=<seed>` pins the spot (used by the GPU probe; could later power "shared hunts").
- Later (with auth/backend): record finds per person, leaderboard, daily spawn.
