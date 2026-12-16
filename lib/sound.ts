"use client";

// A few quiet, synthesized sounds (no audio files): sleigh bells while Santa flies past, a chime when you catch him
// or find a hidden one, a sparkle when his present arrives, a shrine bell when an omikuji opens. Nothing loops or
// plays on its own before you've touched the page (browsers block that anyway), and the Sound switch in display
// settings turns it all off.
import { useViewer } from "@/stores/viewer";

let ctx: AudioContext | null = null;
let out: GainNode | null = null;

/** Browsers only start audio from a tap/click: unlock on the first one. */
if (typeof window !== "undefined") {
  const unlock = () => {
    ready();
    void ctx?.resume();
  };
  window.addEventListener("pointerdown", unlock, { once: true, capture: true });
  window.addEventListener("keydown", unlock, { once: true, capture: true });
}

function ready() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = 0.5;
    const soft = ctx.createDynamicsCompressor(); // keeps overlapping sounds from ever getting harsh
    out.connect(soft).connect(ctx.destination);
  }
  return ctx.state === "running" ? ctx : null;
}

const on = () => (useViewer.getState().sound ? ready() : null);

/** one struck tone: sine partials (ratio, level) with a fast attack and an exponential ring-out */
function strike(c: AudioContext, at: number, freq: number, gain: number, decay: number, partials: [number, number][]) {
  const env = c.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.005);
  env.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  env.connect(out!);
  for (const [ratio, level] of partials) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = freq * ratio;
    g.gain.value = level;
    o.connect(g).connect(env);
    o.start(at);
    o.stop(at + decay + 0.05);
  }
}

const BELL: [number, number][] = [
  [1, 1],
  [2.76, 0.45],
  [5.4, 0.22],
  [8.93, 0.1],
];
const JINGLE: [number, number][] = [
  [1, 1],
  [1.51, 0.6],
  [2.33, 0.35],
];

export const sound = {
  /** sleigh bells, swelling and fading as he passes (seconds) */
  bells(seconds: number) {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    for (let t = 0; t < seconds; t += 0.11 + Math.random() * 0.05) {
      const k = Math.sin((Math.PI * t) / seconds); // quiet at the edges of the sky
      if (k < 0.15) continue;
      const f = 2300 + Math.random() * 900;
      strike(c, t0 + t, f, 0.018 * k * (0.6 + Math.random() * 0.4), 0.18, JINGLE);
    }
  },
  /** caught him: a bright little run up */
  caught() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => strike(c, t0 + i * 0.075, f, 0.09, 1.1, BELL));
  },
  /** found a hidden Santa: two notes */
  found() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    strike(c, t0, 1318.5, 0.08, 0.9, BELL);
    strike(c, t0 + 0.11, 1975.5, 0.08, 1.2, BELL);
  },
  /** the present arrives in front of you: a soft sparkle */
  landed() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    strike(c, t0, 2093, 0.04, 0.8, BELL);
    strike(c, t0 + 0.09, 2637, 0.03, 1, BELL);
  },
  /** an omikuji opens: one shrine bell */
  slip() {
    const c = on();
    if (!c) return;
    strike(c, c.currentTime, 659.3, 0.12, 2.8, BELL);
  },
};
