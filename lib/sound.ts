"use client";

// Synthesized sound, no audio files. Background music: carols on a soft music box with a gentle bass line and a touch
// of room, a pause between songs. Effects: sleigh bells as Santa flies past (every other pass), a chime when you catch
// him or find a hidden one, a sparkle when his present arrives, a shrine bell when an omikuji opens. Nothing plays
// before you've touched the page (browsers block that anyway); Music and Sound effects each have a switch in settings.
import { useViewer } from "@/stores/viewer";

let ctx: AudioContext | null = null;
let out: GainNode | null = null;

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
    if (ctx && ctx.state !== "running") void ctx.resume().then(music);
    else music();
  };
  for (const ev of ["pointerdown", "pointerup", "touchend", "click", "keydown"])
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  // music rests while the page is hidden, and follows its switch
  document.addEventListener("visibilitychange", music);
  useViewer.subscribe((s, prev) => s.music !== prev.music && music());
}

function ready(create = false) {
  if (!ctx) {
    if (!create) return null;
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

type Partials = [number, number][];

/** one struck tone: sine partials (ratio, level) with a fast attack and an exponential ring-out */
function strike(c: AudioContext, at: number, freq: number, gain: number, decay: number, partials: Partials, to: AudioNode = out!) {
  const env = c.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.005);
  env.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  env.connect(to);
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

const BELL: Partials = [
  [1, 1],
  [2.76, 0.45],
  [5.4, 0.22],
  [8.93, 0.1],
];
const JINGLE: Partials = [
  [1, 1],
  [1.51, 0.6],
  [2.33, 0.35],
];
/** music box: bright fundamental, a little octave shimmer and the comb's inharmonic ping */
const BOX: Partials = [
  [1, 1],
  [2, 0.18],
  [4.2, 0.06],
];
/** the bass: rounder, with enough overtones that phone speakers still carry it */
const LOW: Partials = [
  [1, 1],
  [2, 0.45],
  [3, 0.12],
];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// ───────────────────────── background music ─────────────────────────
// Public-domain carols. Melody: [MIDI note, beats], played an octave up (music-box register). Chords: one per bar,
// the bass plays its root then fifth (4/4) or holds the root (3/4). A leading `pickup` beat has no bass.

type Carol = { name: string; beat: number; bar: 3 | 4; pickup?: number; melody: [number, number][]; chords: string };

const ROOT: Record<string, number> = { C: 48, D: 50, E: 52, F: 53, G: 55, A: 57 };

const jingleA: [number, number][] = [[76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4]];
const jingleF: [number, number][] = [[77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5]];
const silentA: [number, number][] = [[67, 1.5], [69, 0.5], [67, 1], [64, 3]];
const silentB: [number, number][] = [[69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1]];
const wishYou: [number, number][] = [
  [67, 1], [72, 1], [72, 0.5], [74, 0.5], [72, 0.5], [71, 0.5], [69, 1], [69, 1], [69, 1], [74, 1], [74, 0.5], [76, 0.5],
  [74, 0.5], [72, 0.5], [71, 1], [67, 1], [67, 1], [76, 1], [76, 0.5], [77, 0.5], [76, 0.5], [74, 0.5], [72, 1], [69, 1],
  [67, 0.5], [67, 0.5], [69, 1], [74, 1], [71, 1], [72, 3],
];
const deck: [number, number][] = [
  [79, 1.5], [77, 0.5], [76, 1], [74, 1], [72, 1], [74, 1], [76, 1], [72, 1],
  [74, 0.5], [76, 0.5], [77, 0.5], [74, 0.5], [76, 1.5], [74, 0.5], [72, 1], [71, 1], [72, 2],
];

export const CAROLS: Carol[] = [
  {
    name: "Jingle Bells",
    beat: 0.32,
    bar: 4,
    melody: [...jingleA, ...jingleF, [76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [79, 2], ...jingleA, ...jingleF, [79, 1], [79, 1], [77, 1], [74, 1], [72, 4]],
    chords: "CCCC FCGG CCCC FCGC",
  },
  { name: "Silent Night", beat: 0.5, bar: 3, melody: [
      ...silentA, ...silentA, [74, 2], [74, 1], [71, 3], [72, 2], [72, 1], [67, 3],
      ...silentB, ...silentA, ...silentB, ...silentA,
      [74, 2], [74, 1], [77, 1.5], [74, 0.5], [71, 1], [72, 3], [76, 3], [72, 1], [67, 1], [64, 1], [67, 1.5], [65, 0.5], [62, 1], [60, 6],
    ], chords: "CCCC GGCC FFCC FFCC GGCC CGCC" },
  { name: "We Wish You a Merry Christmas", beat: 0.34, bar: 3, pickup: 1, melody: [...wishYou.slice(0, -1), [72, 2], [67, 1], ...wishYou.slice(1)], chords: "CFDGEAGC CFDGEAGC" },
  { name: "Deck the Halls", beat: 0.34, bar: 4, melody: [...deck, ...deck], chords: "CCGC CCGC" },
];

/** total beats per carol must match its chords, or the bass drifts off the tune (checked in tests) */
export const carolBeats = (c: Carol) => [c.melody.reduce((n, [, b]) => n + b, 0) - (c.pickup ?? 0), c.chords.replace(/ /g, "").length * c.bar];

let bus: GainNode | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let next = 0;

/** starts or stops the background music to match the switch, the page's visibility and whether audio is unlocked */
function music() {
  const want = useViewer.getState().music && document.visibilityState === "visible" && ready() !== null;
  if (want === (bus !== null)) return;
  clearTimeout(timer);
  if (!want) {
    const old = bus!;
    bus = null;
    old.gain.setTargetAtTime(0, ctx!.currentTime, 0.4); // fade out, then drop whatever was still scheduled
    setTimeout(() => old.disconnect(), 2500);
    return;
  }
  const c = ctx!;
  bus = c.createGain();
  bus.gain.value = 1;
  // a little room: a short decaying-noise reverb
  const room = c.createConvolver();
  const ir = c.createBuffer(2, c.sampleRate * 1.8, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  room.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = 0.35;
  bus.connect(out!);
  bus.connect(room).connect(wet).connect(out!);
  const b = bus;
  const play = (delay: number) => {
    if (bus !== b) return;
    const carol = CAROLS[next++ % CAROLS.length];
    let at = c.currentTime + delay;
    for (const [note, beats] of carol.melody) {
      strike(c, at, hz(note + 12), 0.075, 1.6, BOX, b);
      at += beats * carol.beat;
    }
    at = c.currentTime + delay + (carol.pickup ?? 0) * carol.beat;
    const bar = carol.bar * carol.beat;
    for (const ch of carol.chords.replace(/ /g, "")) {
      const root = ROOT[ch];
      const fifth = root + 7 <= 59 ? root + 7 : root - 5;
      strike(c, at, hz(root), 0.05, carol.bar === 4 ? 1.2 : 2, LOW, b);
      if (carol.bar === 4) strike(c, at + bar / 2, hz(fifth), 0.04, 1.2, LOW, b);
      at += bar;
    }
    // then a quiet pause before the next carol
    timer = setTimeout(() => play(0.2), (at - c.currentTime + 7) * 1000);
  };
  play(1.5);
}

export const sound = {
  /** sleigh bells, swelling and fading as he passes (seconds); false if sound is off or not unlocked yet */
  bells(seconds: number) {
    const c = on();
    if (!c) return false;
    const t0 = c.currentTime;
    for (let t = 0; t < seconds; t += 0.11 + Math.random() * 0.05) {
      const k = Math.sin((Math.PI * t) / seconds); // quiet at the edges of the sky
      if (k < 0.15) continue;
      const f = 2300 + Math.random() * 900;
      strike(c, t0 + t, f, 0.035 * k * (0.6 + Math.random() * 0.4), 0.18, JINGLE);
    }
    return true;
  },
  /** caught him: a bright little run up */
  caught() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => strike(c, t0 + i * 0.075, f, 0.16, 1.1, BELL));
  },
  /** found a hidden Santa: two notes */
  found() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    strike(c, t0, 1318.5, 0.14, 0.9, BELL);
    strike(c, t0 + 0.11, 1975.5, 0.14, 1.2, BELL);
  },
  /** the present arrives in front of you: a soft sparkle */
  landed() {
    const c = on();
    if (!c) return;
    const t0 = c.currentTime;
    strike(c, t0, 2093, 0.08, 0.8, BELL);
    strike(c, t0 + 0.09, 2637, 0.06, 1, BELL);
  },
  /** an omikuji opens: one shrine bell */
  slip() {
    const c = on();
    if (!c) return;
    strike(c, c.currentTime, 659.3, 0.2, 2.8, BELL);
  },
};
