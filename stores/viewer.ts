import { create } from "zustand";
import { persist } from "zustand/middleware";

export type LightMode = "warm" | "festive" | "frost";
export type Quality = "auto" | "high" | "low";
export type CamRequest = { id: number; kind: "reset" } | { id: number; kind: "focus"; anchorKey: string };

type Viewer = {
  // persisted, per-device, non-sensitive (spec §7.7)
  snow: boolean;
  lights: LightMode;
  quality: Quality;
  // ephemeral
  tier: "high" | "low";
  showAnchors: boolean;
  listOpen: boolean;
  selected: string | null;
  cam: CamRequest | null;
  ready: boolean;
  contextLost: boolean;
  set: (p: Partial<Omit<Viewer, "set" | "request">>) => void;
  request: (r: { kind: "reset" } | { kind: "focus"; anchorKey: string }) => void;
};

export const useViewer = create<Viewer>()(
  persist(
    (set, get) => ({
      snow: true,
      lights: "warm",
      quality: "auto",
      tier: "high",
      showAnchors: false,
      listOpen: false,
      selected: null,
      cam: null,
      ready: false,
      contextLost: false,
      set: (p) => set(p),
      request: (r) => set({ cam: { ...r, id: (get().cam?.id ?? 0) + 1 } as CamRequest }),
    }),
    {
      name: "tv:view",
      partialize: (s) => ({ snow: s.snow, lights: s.lights, quality: s.quality }),
    },
  ),
);

export const effectiveTier = (s: Pick<Viewer, "quality" | "tier">) => (s.quality === "auto" ? s.tier : s.quality);
