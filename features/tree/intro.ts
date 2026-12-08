// Entering-the-tree intro, as a pure timeline (seconds since start):
// hold  — the team snowflake spins in front of the camera, tree dark
// fly   — it drifts back, spin slowing, and settles on top of the tree (settle wobble + ring, see Topper)
// light — from the snowflake down: a glowing line pours light down the tree, and the garland
//         bulbs switch on one by one along their wire, starting at the top end
import { TREE } from "./geometry";

export const INTRO = { hold: 1.2, fly: 3.0, pause: 0.35, light: 3.8 } as const;
export const INTRO_END = INTRO.hold + INTRO.fly + INTRO.pause + INTRO.light;

/** fly 0..1 flake travel · lit 0..1 light progress · line = sweep height (lit above it) · strand = garland progress */
export type IntroState = { fly: number; lit: number; line: number; strand: number };
/** No intro / finished: flake home, everything lit, sweep line far below the tree. */
export const INTRO_DONE: IntroState = { fly: 1, lit: 1, line: -99, strand: 1 };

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
  const lit = inOutSine(clamp01((t - (INTRO.hold + INTRO.fly + INTRO.pause)) / INTRO.light));
  return { fly, lit, line: TREE.starY + 0.5 - lit * (TREE.starY + 1.0), strand: lit };
}
