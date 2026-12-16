"use client";

// A few gentle, synthesized sounds (no audio files): sleigh bells and a music-box carol while Santa flies past (every
// other pass), a chime when you catch him or find a hidden one, a sparkle when his present arrives, a shrine bell when an omikuji opens. Nothing loops or
// plays on its own before you've touched the page (browsers block that anyway), and the Sound switch in display
// settings turns it all off.
import { useViewer } from "@/stores/viewer";

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let carols = 0;

/**
 * Browsers only start audio from a tap/click. iOS doesn't count a touch *start* as one, and suspends the context again
 * after a lock screen or a tab switch, so every tap tries until it's running. "playback" makes iPhones play it like
 * media, through the ring/silent switch (otherwise silent mode mutes web audio entirely).
 */
if (typeof window !== "undefined") {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  const unlock = () => {
    ready(true);
    if (ctx && ctx.state !== "running") void ctx.resume();
  };
  for (const ev of ["pointerdown", "pointerup", "touchend", "click", "keydown"])
    window.addEventListener(ev, unlock, { capture: true, passive: true });
}

function ready(create = false) {
  if (!ctx) {
    if (!create) return null;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = 1;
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

/** music box: bright fundamental, a little octave shimmer and the comb's inharmonic ping */
const BOX: [number, number][] = [
  [1, 1],
  [2, 0.18],
  [4.2, 0.06],
];

// public-domain carols, opening phrase: [MIDI note, beats]
type Tune = [number, number][];
const TUNES: Tune[] = [
  // Jingle Bells
  [[76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
   [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [79, 1], [79, 1], [77, 1], [74, 1], [72, 4]],
  // We Wish You a Merry Christmas
  [[67, 1], [72, 1], [72, 0.5], [74, 0.5], [72, 0.5], [71, 0.5], [69, 1], [69, 1], [69, 1], [74, 1], [74, 0.5], [76, 0.5],
   [74, 0.5], [72, 0.5], [71, 1], [67, 1], [67, 1], [76, 1], [76, 0.5], [77, 0.5], [76, 0.5], [74, 0.5], [72, 1], [69, 1],
   [67, 0.5], [67, 0.5], [69, 1], [74, 1], [71, 1], [72, 3]],
  // Deck the Halls
  [[79, 1.5], [77, 0.5], [76, 1], [74, 1], [72, 1], [74, 1], [76, 1], [72, 1], [74, 0.5], [76, 0.5], [77, 0.5], [74, 0.5],
   [76, 1.5], [74, 0.5], [72, 1], [71, 1], [72, 3]],
];

export const sound = {
  /** a carol on the music box, quietly, starting after `delay` s; each call plays the next one */
  carol(delay: number) {
    const c = on();
    if (!c) return;
    const tune = TUNES[carols++ % TUNES.length];
    let at = c.currentTime + delay;
    for (const [note, beats] of tune) {
      strike(c, at, 440 * 2 ** ((note + 12 - 69) / 12), 0.14, 1.4, BOX); // an octave up: music-box register
      at += beats * 0.3;
    }
  },
  /** sleigh bells, swelling and fading as he passes (seconds); false if sound is off or not unlocked yet */
  bells(seconds: number) {
    const c = on();
    if (!c) return false;
    const t0 = c.currentTime;
    for (let t = 0; t < seconds; t += 0.11 + Math.random() * 0.05) {
      const k = Math.sin((Math.PI * t) / seconds); // quiet at the edges of the sky
      if (k < 0.15) continue;
      const f = 2300 + Math.random() * 900;
      strike(c, t0 + t, f, 0.04 * k * (0.6 + Math.random() * 0.4), 0.18, JINGLE);
    }
    return true;
  },
  /** caught him: a bright little run up */
  caught() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => strike(c, t0 + i * 0.075, f, 0.2, 1.1, BELL));
  },
  /** found a hidden Santa: two notes */
  found() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    strike(c, t0, 1318.5, 0.18, 0.9, BELL);
    strike(c, t0 + 0.11, 1975.5, 0.18, 1.2, BELL);
  },
  /** the present arrives in front of you: a soft sparkle */
  landed() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    strike(c, t0, 2093, 0.1, 0.8, BELL);
    strike(c, t0 + 0.09, 2637, 0.08, 1, BELL);
  },
  /** an omikuji opens: one shrine bell */
  slip() {
    const c = on();
    if (!c) return;
    strike(c, c.currentTime, 659.3, 0.25, 2.8, BELL);
  },
};
