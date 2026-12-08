// Entering-the-tree intro, as a pure timeline (seconds since start):
// appear — camera looks up at the dark treetop; the team snowflake materialises there, spinning fast
//          and slowing as its glow builds, then is "placed": a flare, a ring and a gentle settle (Topper)
// pause  — a breath
// light  — the camera eases back while light pours down from the snowflake and the garland bulbs
//          switch on one by one along their wire, starting at the top end
import { TREE } from "./geometry";

export const INTRO = { appear: 2.8, pause: 0.6, light: 3.8 } as const;
export const INTRO_END = INTRO.appear + INTRO.pause + INTRO.light;

/** appear 0..1 snowflake spin-in · lit 0..1 light progress · line = sweep height (lit above it) · strand = garland progress */
export type IntroState = { appear: number; lit: number; line: number; strand: number };
/** No intro / finished: snowflake placed, everything lit, sweep line far below the tree. */
export const INTRO_DONE: IntroState = { appear: 1, lit: 1, line: -99, strand: 1 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const outCubic = (t: number) => 1 - (1 - t) ** 3;
const inOutSine = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/** store value -> seconds: null = no intro, Infinity = waiting for the first frame (held at 0). */
export function introSeconds(at: number | null, now: number): number | null {
  if (at === null) return null;
  return at === Infinity ? 0 : Math.max(0, (now - at) / 1000);
}

export function introState(t: number | null): IntroState {
  if (t === null || t >= INTRO_END) return INTRO_DONE;
  const appear = outCubic(clamp01(t / INTRO.appear));
  const lit = inOutSine(clamp01((t - INTRO.appear - INTRO.pause) / INTRO.light));
  return { appear, lit, line: TREE.starY + 0.5 - lit * (TREE.starY + 1.0), strand: lit };
}
