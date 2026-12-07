// Procedural paper-cut snowflakes: one arm described as line segments, repeated 6×.
// Pure + deterministic: the same seed (e.g. a wish's text) always gives the same flake,
// in SVG (UI) and in 3D (ornaments, topper). No two seeds look alike.
import { rng } from "./geometry";

/** A stroke in arm space: arm runs from (0,0) to (0,1) along +y. */
export type Seg = { x1: number; y1: number; x2: number; y2: number; w: number };
export type Flake = { segs: Seg[]; hub: number };

/** FNV-1a 32-bit: stable seed from text (wish body, user id, team name). */
export function seedFromText(text: string) {
  let h = 0x811c9dc5;
  for (const ch of text.normalize("NFC")) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function buildFlake(seed: number): Flake {
  const r = rng(seed);
  const segs: Seg[] = [];
  const main = 0.075 + r() * 0.04;
  segs.push({ x1: 0, y1: 0, x2: 0, y2: 1, w: main });

  const angle = ((48 + r() * 22) * Math.PI) / 180; // branch angle off the arm
  const pairs = 2 + Math.floor(r() * 3);
  const taper = r() < 0.5; // longer branches near the hub, or near the tip
  for (let i = 0; i < pairs; i++) {
    const t = 0.22 + (0.68 * (i + 0.5 + (r() - 0.5) * 0.4)) / pairs;
    const k = taper ? 1 - t * 0.7 : 0.45 + t * 0.4;
    const len = Math.min(0.5, (0.14 + r() * 0.24) * k * 1.4);
    const w = main * (0.55 + r() * 0.25);
    const dx = Math.sin(angle) * len;
    const dy = Math.cos(angle) * len;
    for (const s of [-1, 1]) {
      segs.push({ x1: 0, y1: t, x2: s * dx, y2: t + dy, w });
      // occasional twig on the branch, angled back toward the tip
      if (len > 0.2 && r() < 0.55) {
        const u = 0.55;
        const tl = len * 0.35;
        segs.push({
          x1: s * dx * u,
          y1: t + dy * u,
          x2: s * dx * u + s * Math.sin(angle * 0.25) * tl,
          y2: t + dy * u + Math.cos(angle * 0.25) * tl,
          w: w * 0.7,
        });
      }
    }
  }
  // tip: small fork or crossbar
  if (r() < 0.5) {
    for (const s of [-1, 1]) segs.push({ x1: 0, y1: 0.9, x2: s * 0.08, y2: 1.0, w: main * 0.7 });
  } else {
    segs.push({ x1: -0.07, y1: 0.86, x2: 0.07, y2: 0.86, w: main * 0.7 });
  }
  // fit inside the unit disc so every flake has the same footprint
  const ext = Math.max(...segs.flatMap((g) => [Math.hypot(g.x1, g.y1), Math.hypot(g.x2, g.y2)]));
  const k = ext > 1 ? 1 / ext : 1;
  return {
    segs: segs.map((g) => ({ x1: g.x1 * k, y1: g.y1 * k, x2: g.x2 * k, y2: g.y2 * k, w: g.w })),
    hub: 0.1 + r() * 0.12,
  };
}

/** Rotate an arm-space point into arm k of 6. */
export function armPoint(x: number, y: number, k: number): [number, number] {
  const a = (k * Math.PI) / 3;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}
