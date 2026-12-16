import { create } from "zustand";
import { persist } from "zustand/middleware";

/** how far the landing leaderboard list is scrolled, 0..1 (read per frame by the hero camera; not React state) */
export const leaderScroll = { p: 0 };

export type LightMode = "frost" | "gold" | "aurora";
export type Quality = "auto" | "high" | "low";
export type CamRequest = { id: number; kind: "reset"; slow?: boolean } | { id: number; kind: "top" } | { id: number; kind: "focus"; anchorKey: string };

type Viewer = {
  // persisted, per-device, non-sensitive (spec §7.7)
  snow: boolean;
  lights: LightMode;
  quality: Quality;
  globe: boolean;
  /** quiet sound effects (lib/sound.ts) */
  sound: boolean;
  /** soft carols on a music box in the background (lib/sound.ts) */
  music: boolean;
  // ephemeral
  tier: "high" | "low";
  showAnchors: boolean;
  /** the controls info tile is up */
  help: boolean;
  selected: string | null;
  cam: CamRequest | null;
  /** intro start (performance.now()); Infinity = waiting for the first frame; null = not playing */
  introAt: number | null;
  /** performance.now() of the last shake (snow globe swirl) */
  shakeAt: number;
  /** performance.now() when the finale started, or null */
  finaleAt: number | null;
  set: (p: Partial<Omit<Viewer, "set" | "request">>) => void;
  request: (r: { kind: "reset"; slow?: boolean } | { kind: "top" } | { kind: "focus"; anchorKey: string }) => void;
};

export const useViewer = create<Viewer>()(
  persist(
    (set, get) => ({
      snow: true,
      lights: "frost",
      quality: "auto",
      globe: false,
      sound: true,
      music: true,
      tier: "high",
      showAnchors: false,
      help: false,
      selected: null,
      cam: null,
      introAt: null,
      shakeAt: -1e9,
      finaleAt: null,
      set: (p) => set(p),
      request: (r) => set({ cam: { ...r, id: (get().cam?.id ?? 0) + 1 } as CamRequest }),
    }),
    {
      name: "tv:view:v2", // v1 had warm/festive light modes
      partialize: (s) => ({ snow: s.snow, lights: s.lights, quality: s.quality, globe: s.globe, sound: s.sound, music: s.music }),
    },
  ),
);

/** End the entrance now (tap, Skip button) and bring the camera home, even if no frame has rendered yet. */
export function skipIntro() {
  const v = useViewer.getState();
  if (v.introAt === null) return;
  v.set({ introAt: null });
  v.request({ kind: "reset", slow: true });
}

export const effectiveTier = (s: Pick<Viewer, "quality" | "tier">) => (s.quality === "auto" ? s.tier : s.quality);

/** Phones and tablets: same look, lighter on the GPU (no shadow maps, lower pixel ratio, cheaper bloom, fewer points). */
export const isTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** On-screen joystick (phones): x = strafe right, y = walk forward, each -1..1. Read every frame by the camera
 *  rig, so a plain object rather than store state (no re-render per finger move). */
export const stick = { x: 0, y: 0 };
