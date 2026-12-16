// Who's playing (remembered on this device so you don't retype your name) and the shared game state
// loaded from the server: your Santa finds and every ornament on the tree.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import * as api from "@/lib/game";
import { sound } from "@/lib/sound";

type Game = {
  player: api.Player | null;
  /** Santas this player has found (1–10), from the server */
  found: number[];
  /** every hung ornament by branch key, from the server */
  ornaments: Record<string, api.Ornament>;
  /** last Santa found here (for the toast), with performance.now() */
  justFound: { santa: number; at: number } | null;
  /** admin passcode for this tab only (never saved); the server checks it on every admin call */
  adminCode: string | null;
  /** chose "Just look around": the name box stays closed until they ask to play (never saved) */
  guest: boolean;
  /** caught the flying Santa (from the server) */
  golden: boolean;
  /** performance.now() when the Golden Santa was just earned here (for the toast) */
  justGolden: number | null;
  /** which set of hidden-Santa spots is live (from the server; admin switches it) */
  layout: 1 | 2;
};

export const useGame = create<Game>()(
  persist(() => ({ player: null, found: [], ornaments: {}, justFound: null, adminCode: null, guest: false, golden: false, justGolden: null, layout: 1 }) as Game, {
    name: "tv:player",
    // only the pointer to your account lives on the device; finds and ornaments always come from the server
    partialize: (s) => ({ player: s.player }),
  }),
);

export async function enterAs(name: string) {
  const p = await api.enter(name);
  useGame.setState({ player: { id: p.id, name: p.name }, found: [], golden: false });
  await refresh();
  return p;
}

/** Guest wants to play after all: bring the name box back. */
export const askName = () => useGame.setState({ guest: false });

export function leave() {
  useGame.setState({ player: null, found: [], golden: false });
}

/** Pull finds + ornaments. Quietly keeps the last good state if the network blips. */
export async function refresh() {
  const { player } = useGame.getState();
  try {
    // separate, so a database without the layout table yet still plays (on set 1)
    const layout = await api.santaLayout().catch(() => 1 as const);
    const [found, list, exists, golden] = await Promise.all([
      player ? api.myFinds(player.id, layout) : Promise.resolve([]),
      api.allOrnaments(),
      player ? api.playerExists(player.id) : Promise.resolve(true),
      player ? api.hasGolden(player.id) : Promise.resolve(false),
    ]);
    // an admin removed this player: forget them here so the name box comes back
    if (!exists && useGame.getState().player?.id === player?.id) leave();
    if (layout !== useGame.getState().layout) useGame.setState({ layout, justFound: null });
    useGame.setState({ found: exists ? found : [], golden: exists && golden, ornaments: Object.fromEntries(list.map((o) => [o.anchor_key, o])) });
  } catch (e) {
    if (e instanceof api.GameError && e.code === "offline") return;
    console.warn("refresh failed", e);
  }
}

export async function foundSanta(santa: number) {
  const { player, found } = useGame.getState();
  // a guest tapping a Santa wants to play: ask for the name instead of ignoring the tap
  if (!player) return void (api.backendReady && askName());
  if (found.includes(santa)) return;
  // show it straight away; the server is the record
  useGame.setState({ found: [...found, santa], justFound: { santa, at: performance.now() } });
  sound.found();
  try {
    await api.findSanta(player.id, santa);
  } catch (e) {
    useGame.setState((s) => ({ found: s.found.filter((n) => n !== santa), justFound: null }));
    throw e;
  }
}

/** Caught the flying Santa: a Golden Santa, once. Guests get the show and the present, not the star. */
export async function catchGolden() {
  const { player, golden } = useGame.getState();
  if (!player || golden || !api.backendReady) return;
  useGame.setState({ golden: true, justGolden: performance.now() });
  try {
    await api.catchGoldenSanta(player.id);
  } catch (e) {
    useGame.setState({ golden: false, justGolden: null });
    console.warn(e);
  }
}

export async function hangOrnament(o: { anchor: string; kind: api.OrnamentKind; color: string; message: string }) {
  const { player } = useGame.getState();
  if (!player) throw new api.GameError("player_unknown");
  try {
    await api.placeOrnament(player.id, o);
  } finally {
    await refresh(); // on success shows it; on "anchor_taken" shows whose it is
  }
}

export const myOrnamentCount = (s: Game) =>
  s.player ? Object.values(s.ornaments).filter((o) => o.player_id === s.player!.id).length : 0;

export async function adminLogin(code: string) {
  await api.adminCheck(code);
  useGame.setState({ adminCode: code });
}

export const adminLogout = () => useGame.setState({ adminCode: null });

/** Run an admin action with the stored passcode, then reload the shared state. */
export async function asAdmin<T>(fn: (code: string) => Promise<T>) {
  const code = useGame.getState().adminCode;
  if (!code) throw new api.GameError("admin_denied");
  try {
    return await fn(code);
  } finally {
    await refresh();
  }
}
