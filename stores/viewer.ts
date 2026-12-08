import { create } from "zustand";
import { persist } from "zustand/middleware";

export type LightMode = "frost" | "gold" | "aurora";
export type Quality = "auto" | "high" | "low";
export type CamRequest = { id: number; kind: "reset"; slow?: boolean } | { id: number; kind: "top" } | { id: number; kind: "focus"; anchorKey: string };

type Viewer = {
  // persisted, per-device, non-sensitive (spec §7.7)
  snow: boolean;
  lights: LightMode;
  quality: Quality;
  globe: boolean;
  // ephemeral
  tier: "high" | "low";
  showAnchors: boolean;
  selected: string | null;
  cam: CamRequest | null;
  /** intro start (performance.now()); Infinity = waiting for the first frame; null = not playing */
  introAt: number | null;
  /** performance.now() of the last shake (snow globe swirl) */
  shakeAt: number;
  /** performance.now() when the finale started, or null */
  finaleAt: number | null;
  /** hidden Santa for this visit: where (seed), when the hunt began, when found (performance.now()) */
  santa: { seed: number; since: number; foundAt: number | null };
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
      tier: "high",
      showAnchors: false,
      selected: null,
      cam: null,
      introAt: null,
      shakeAt: -1e9,
      finaleAt: null,
      santa: { seed: 0, since: 0, foundAt: null },
      set: (p) => set(p),
      request: (r) => set({ cam: { ...r, id: (get().cam?.id ?? 0) + 1 } as CamRequest }),
    }),
    {
      name: "tv:view:v2", // v1 had warm/festive light modes
      partialize: (s) => ({ snow: s.snow, lights: s.lights, quality: s.quality, globe: s.globe }),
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

/** Hide Santa somewhere new inside the tree (on entering, and after he's been found). */
export function hideSanta(seed = Math.floor(Math.random() * 2 ** 31) + 1) {
  useViewer.getState().set({ santa: { seed, since: performance.now(), foundAt: null } });
}
