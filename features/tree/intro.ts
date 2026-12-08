// Entering-the-tree intro, as a pure timeline (seconds since start):
// hold — the big team snowflake spins in front of the camera, tree dark
// fly  — it drifts back, spin slowing, and settles on top of the tree
// light — a glowing line sweeps up the tree from the trunk to the top, lighting it as it goes
import { TREE } from "./geometry";

export const INTRO = { hold: 1.4, fly: 2.8, light: 3.4 } as const;
/** the light sweep starts this many seconds before the flake lands, so the two overlap */
const OVERLAP = 0.5;
export const INTRO_END = INTRO.hold + INTRO.fly - OVERLAP + INTRO.light;

export type IntroState = { fly: number; lit: number; line: number };
/** No intro / finished: flake home, tree fully lit, sweep line far above the tree. */
export const INTRO_DONE: IntroState = { fly: 1, lit: 1, line: 99 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const inOutSine = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/** store value -> seconds: null = no intro, Infinity = waiting for the first frame (held at 0). */
export function introSeconds(at: number | null, now: number): number | null {
  if (at === null) return null;
  return at === Infinity ? 0 : Math.max(0, (now - at) / 1000);
}

export function introState(t: number | null): IntroState {
  if (t === null || t >= INTRO_END) return INTRO_DONE;
  const fly = inOutCubic(clamp01((t - INTRO.hold) / INTRO.fly));
  const lit = inOutSine(clamp01((t - (INTRO.hold + INTRO.fly - OVERLAP)) / INTRO.light));
  return { fly, lit, line: -0.4 + lit * (TREE.starY + 1.0) };
}
