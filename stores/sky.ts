// The flying Santa's surprise: catching him (a tap while he's in the sky) makes him loop, drops a present that
// parachutes into the plaza while the town's lights ripple, and earns a Golden Santa. The present holds an omikuji.
import { create } from "zustand";
import * as api from "@/lib/game";
import { catchGolden } from "./game";
import { sound } from "@/lib/sound";

export type Vec3 = [number, number, number];
export type Gift = { from: Vec3; to: Vec3; at: number };

type Sky = {
  /** performance.now() of the last catch */
  caughtAt: number | null;
  /** the present: falling, or waiting in the plaza to be opened */
  gift: Gift | null;
  /** the open omikuji slip */
  slip: api.Omikuji | null;
};

export const useSky = create<Sky>()(() => ({ caughtAt: null, gift: null, slip: null }));

/** seconds from the sleigh to the snow */
export const GIFT_FALL = 6.5;

export function catchSanta(from: Vec3, to: Vec3) {
  const now = performance.now();
  const { caughtAt, gift } = useSky.getState();
  if (caughtAt !== null && now - caughtAt < 4000) return; // one celebration at a time
  sound.caught();
  // one present at a time: an unopened one stays where it is
  useSky.setState({ caughtAt: now, gift: gift ?? { from, to, at: now } });
  void catchGolden();
}

export async function openGift() {
  if (!useSky.getState().gift) return;
  useSky.setState({ gift: null });
  sound.slip();
  const slips = await loadSlips();
  useSky.setState({ slip: slips[Math.floor(Math.random() * slips.length)] });
}

export const closeSlip = () => useSky.setState({ slip: null });

async function loadSlips() {
  if (!api.backendReady) return api.DEFAULT_OMIKUJI;
  try {
    const list = await api.omikujiList(); // fresh each time: admin may have just changed them
    return list.length ? list : api.DEFAULT_OMIKUJI;
  } catch {
    return api.DEFAULT_OMIKUJI;
  }
}
